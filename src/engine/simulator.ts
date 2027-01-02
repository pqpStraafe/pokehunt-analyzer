// PokéHunt Analyzer v4.0.0 — Exact V0.57 Hunt Simulator & Optimizer
// Powered by `huntdexCore.ts` (exact hit-by-hit pack & boss simulation, 60s sigmoid respawn loop,
// 50ms tile-quantized walk-step, 23 real measured/crowd maps, and multi-seed + 8-pass exact bench optimizer).

import { MEASURED_MAPS } from "../data/measuredMaps";
import {
  COMPILED_HUNT_MAP,
  RENASCE_DEFAULT,
  applyMapObservations,
  avaliarExato,
  buscaBancoExato,
  buscaReforcosExato,
  getCompiledHunt,
  isMapMeasuredOrCrowd,
  notaObjetivo,
  penaRisco,
  pontosArvoreExato,
  rascunhoScore,
  ritmoDe,
  triagemLeads,
  type CompiledHunt,
} from "./huntdexCore";
import { getAllCalibratedMaps, getHuntCalibration } from "./liveCalibration";
import {
  DB,
  PASSIVE_PT,
  SPECIES_MAP,
  calcAttackIntervalMs,
  calcHuntAtkStat,
  calcHuntHp,
  calcMoveDamage,
  calcPokehuntForce,
  calcTrainerTreeBonuses,
  calcXpLevelMult,
  effectiveLevelOf,
  evaluateTeamSynergies,
  evoRoot,
  getLiveEvolutions,
  getPokemonMoves,
  getRequiredBadgeForHunt,
  getSpecies,
  pokehuntTypeMult,
  tierOf,
  xpForPokemonLevel,
} from "./pokehuntMath";
import type {
  BenchContribution,
  BenchPolicy,
  HuntAnalysis,
  HuntData,
  HuntReinforcement,
  HuntSpawn,
  MoveRecommendation,
  MoveRule,
  OptimizeGoal,
  PlayerState,
  PokeMon,
  RiskLevel,
  SpeciesData,
  TreePointGain,
} from "./types";

export interface SimCoreOutput {
  trainerXpPerHour: number;
  rawXpPerHour: number;
  pokemonXpPerHour: number;
  killsPerHour: number;
  secPerKill: number;
  walkSecPerKill: number;
  fightSecPerKill: number;
  risk: RiskLevel;
  riskScore: number;
  respawnCapped: boolean;
  walkStepActive: boolean;
  walkStepPenaltyPct: number;
  walkSecBetweenPacks: number;
  lapTimeSec: number;
  respawnSec: number;
  emptyLapPct: number;
  packsPerLap: number;
  bossSecPerSpawn: number;
  bossKillRate: number;
  mapSource: "measured" | "crowd" | "table" | "media";
  crowdSessions: number;
  crowdMinutes: number;
  fightSecPerPack: number;
  bossSecPerPack: number;
  walkStepMult: number;
  xpPerKillEff: number;
  packAvg: number;
  effectiveDps: number;
  moveRecommendations: MoveRecommendation[];
}

// Backwards-compatible measured map walk-sec lookup (all 15 direct V0.57 maps + 8 crowd-measured maps!)
export const MEASURED_V057_WALK_SEC: Record<string, number> = Object.fromEntries(
  Object.entries(MEASURED_MAPS).map(([id, m]) => [id, m.vao])
);

export function isHuntMeasuredInGame(huntId: string): boolean {
  return isMapMeasuredOrCrowd(huntId);
}

/**
 * Exact PokéHunt V0.57 tile-quantized trainer walk-speed step (`ritmoDe`):
 * - 0%–2% team walk speed: ~21% slower between packs at Lv 35–36
 * - >= 3% team walk speed (2 Flying, 2 Normal, or Arcanine/Dodrio/Jolteon/Pidgeot/etc.): fast step (`~1.00×`)
 */
export function calcWalkStepMult(
  teamWalkBonus: number,
  hasGhostLead = false,
  trainerLv = 35.5,
  premium = true
): { mult: number; fastStep: boolean } {
  const ghost = hasGhostLead ? 0.05 : 0;
  const baseSoma = 1 + (premium ? 0.05 : 0);
  const fastRef = ritmoDe(trainerLv, baseSoma + 0.04);
  const curVal = ritmoDe(trainerLv, baseSoma + Math.max(0, teamWalkBonus));
  const rel = fastRef > 0 ? curVal / fastRef : 1;
  return {
    mult: rel * (1 - ghost),
    fastStep: teamWalkBonus >= 0.025,
  };
}

/**
 * Feeds user's local calibrated sessions (auto-learned or manual "Acertar com o jogo") directly
 * into the V0.57 map learner alongside the 32 built-in crowd observations.
 */
export function syncUserCalibrationToCore(): void {
  const recs = getAllCalibratedMaps();
  const extra = recs
    .filter((r) => r.learnedWalkSecPerPack && r.lastKills && r.totalMinutes >= 3)
    .map((r) => {
      const ch = COMPILED_HUNT_MAP.get(r.huntId);
      const bando = ch?.bando ?? 4;
      const kph = (r.lastKills! / Math.max(1, r.totalMinutes)) * 60;
      return {
        h: r.huntId,
        e: Math.floor(r.updatedAt / 1000),
        lv: ch?.lv ?? 35,
        min: r.totalMinutes,
        bando,
        L: Math.max(1.5, (3600 / Math.max(100, kph)) * bando - (r.learnedWalkSecPerPack ?? 6.7)),
        passo: 1,
        chefe: 0.05,
        abates: kph,
        porAbate: r.lastRealXpPerHour / Math.max(1, kph),
      };
    });
  applyMapObservations(extra);
}

/**
 * Resolves live passive overrides from S2C 42 `hunt-catalog` / S2C 54 `instance-enter`
 * (rare star species receives 0.25x relative weight, normal species 1.0x).
 */
export function resolveLiveHunt(hunt: HuntData, player?: PlayerState): HuntData {
  const ov = player?.liveHuntOverrides?.[hunt.id];
  if (!ov || !ov.species || ov.species.length === 0) return hunt;
  const combined = [...ov.species];
  if (ov.rare && !combined.includes(ov.rare)) combined.push(ov.rare);
  const validSpecies = [...new Set(combined.filter((sp) => SPECIES_MAP.has(sp)))];
  if (validSpecies.length === 0) return hunt;

  // HARD GUARD (v4.2.3): If any monster in S2C 42 failed to resolve to a Kanto species (e.g. legacy Tibia bestiaryId)
  // OR the override is a subset of our verified/weighted V0.57 spawns (e.g. omitted rare or unresolved spawn),
  // NEVER drop monsters or throw away exact server spawn weights!
  const hadUnresolved = validSpecies.length < new Set(combined).size;
  if (hunt.hasWeights || hunt.spawnVerified) {
    const curIds = new Set(hunt.spawns.map((s) => s.sp));
    const allInCur = validSpecies.every((sp) => curIds.has(sp));
    if (allInCur) return hunt;
    if (hadUnresolved && validSpecies.length < hunt.spawns.length) return hunt;
  }

  const raw = validSpecies.map((sp) => ({
    sp,
    rawW: ov.rare && sp === ov.rare ? 0.25 : 1.0,
    isRare: Boolean(ov.rare && sp === ov.rare),
  }));
  const sum = raw.reduce((a, b) => a + b.rawW, 0) || 1;
  const spawns: HuntSpawn[] = raw.map((x) => ({
    sp: x.sp,
    weight: Math.round((x.rawW / sum) * 1000) / 1000,
    ...(x.isRare ? { isRare: true } : {}),
  }));
  // Keep our clean PT-BR hunt.name & authoritative V0.57 listLv instead of raw English catalog strings!
  return {
    ...hunt,
    fixedSpawns: validSpecies,
    spawnVerified: true,
    hasWeights: false,
    spawns,
  };
}

/** True when the player can enter this hunt: already there, or enabled and with the required badge. */
export function isHuntAccessible(hunt: HuntData, player: PlayerState): boolean {
  if (hunt.id === player.currentHuntId) return true;
  if (player.liveHuntOverrides?.[hunt.id]?.disabled) return false;
  return (
    getRequiredBadgeForHunt(hunt.listLv, player.badgeIds, player.badges, player.source === "live") === null
  );
}

function buildMoveRecommendationsFromOrder(
  lead: PokeMon,
  ch: CompiledHunt,
  ordem: readonly number[],
  synergy: ReturnType<typeof evaluateTeamSynergies>,
  trainerLevel: number,
  moves: readonly { id: string }[]
): MoveRecommendation[] {
  const leadSp = getSpecies(lead.sp);
  const allMoves = getPokemonMoves(lead, false);
  const byId = new Map(allMoves.map((m) => [m.id, m]));
  const intervalSec = calcAttackIntervalMs(lead) / 1000;
  const totalDmgBonus = 1 + synergy.totalDamageBonus;
  const critFactor = 1 + (0.125 + synergy.totalCritBonus);

  const recs: MoveRecommendation[] = [];
  const usedIds = new Set<string>();
  let prio = 1;

  for (const code of ordem) {
    const idx = code >= 100 ? code - 100 : code;
    const onlyOne = code >= 100;
    const id = moves[idx]?.id;
    if (!id || id === "tackle" || usedIds.has(id)) continue;
    const mv = byId.get(id);
    if (!mv) continue;
    usedIds.add(id);

    let avgDmg = 0;
    let avgMult = 0;
    for (const a of ch.alvos) {
      const typeBonus = synergy.typeMoveBonuses[mv.type] ?? 0;
      avgDmg += calcMoveDamage(lead, mv, a.t, typeBonus, trainerLevel) * totalDmgBonus * critFactor * a.p;
      avgMult += pokehuntTypeMult(mv.type, a.t) * a.p;
    }
    const avgTargets = onlyOne
      ? 1
      : mv.targets === 1
        ? 1
        : Math.min(mv.targets, Math.max(1, ch.bando * (mv.targets === 8 ? 0.78 : 0.88)));
    const cdEff = Math.max(intervalSec, mv.cdSec);
    const effectiveDps = (avgDmg * avgTargets) / cdEff;
    const suggestedRule: MoveRule = onlyOne
      ? { id: mv.id, se: [{ se: "alvos", op: "=", v: 1 }] }
      : { id: mv.id };
    const conditionLabel = onlyOne
      ? "Usar quando: Selvagens na tela = 1 (ou ≤ 1)"
      : mv.targets >= 8
        ? "Sempre (AoE total)"
        : mv.targets >= 3
          ? "Sempre (AoE 3 alvos)"
          : "Sempre (foco único)";

    recs.push({
      move: mv,
      avgDamagePerHit: Math.round(avgDmg),
      avgTargetsHit: Math.round(avgTargets * 10) / 10,
      effectiveDps: Math.round(effectiveDps),
      typeMult: Math.round(avgMult * 100) / 100,
      isStab: leadSp.types.includes(mv.type),
      suggestedRule,
      conditionLabel,
      priority: prio++,
    });
  }

  // Append any remaining non-tackle moves not in ordem (defensive fallback)
  for (const mv of allMoves) {
    if (mv.id === "tackle" || usedIds.has(mv.id)) continue;
    usedIds.add(mv.id);
    recs.push({
      move: mv,
      avgDamagePerHit: 0,
      avgTargetsHit: mv.targets === 1 ? 1 : Math.min(mv.targets, ch.bando),
      effectiveDps: 0,
      typeMult: 1,
      isStab: leadSp.types.includes(mv.type),
      suggestedRule: { id: mv.id },
      conditionLabel: "Sempre",
      priority: prio++,
    });
  }

  return recs;
}

export function simulateTeamOnHunt(
  hunt: HuntData,
  party: PokeMon[],
  activeIndex: number,
  player: PlayerState,
  overrideTrainerLv?: number,
  _treeOverride?: ReturnType<typeof calcTrainerTreeBonuses>,
  forcedOrderNames?: string[]
): SimCoreOutput {
  if (!party || party.length === 0) {
    return {
      trainerXpPerHour: 0,
      rawXpPerHour: 0,
      pokemonXpPerHour: 0,
      killsPerHour: 0,
      secPerKill: 0,
      walkSecPerKill: 0,
      fightSecPerKill: 0,
      risk: "baixo",
      riskScore: 0,
      respawnCapped: false,
      walkStepActive: false,
      walkStepPenaltyPct: 0,
      walkSecBetweenPacks: 0,
      lapTimeSec: 0,
      respawnSec: RENASCE_DEFAULT,
      emptyLapPct: 0,
      packsPerLap: 7,
      bossSecPerSpawn: 0,
      bossKillRate: 0,
      mapSource: "media",
      crowdSessions: 0,
      crowdMinutes: 0,
      fightSecPerPack: 0,
      bossSecPerPack: 0,
      walkStepMult: 1,
      xpPerKillEff: 0,
      packAvg: 1,
      effectiveDps: 0,
      moveRecommendations: [],
    };
  }
  const liveHunt = resolveLiveHunt(hunt, player);
  const { h, k, r, b } = avaliarExato(
    liveHunt,
    party,
    activeIndex,
    player,
    overrideTrainerLv,
    forcedOrderNames
  );
  const lead = party[activeIndex] ?? party[0];
  const trainerLv = overrideTrainerLv ?? player.trainerLevel;
  const synergy = evaluateTeamSynergies(party, activeIndex);

  // Local user live calibration adjustment (strictly physical walk-time scaling — NEVER a blind factor multiplier!)
  const cal = player.source === "live" && overrideTrainerLv == null ? getHuntCalibration(liveHunt.id) : null;
  let trainerXpPerHour = r.treinador;
  let rawXpPerHour = r.rawXpPerHour;
  let pokemonXpPerHour = r.ritmo;
  let killsPerHour = r.abates;

  if (cal?.learnedWalkSecPerPack && (h.fonte === "media" || cal.source === "manual")) {
    // Re-scale kph cleanly using the user's physically back-solved walk gap
    const stepMult = r.passo / 100;
    const baseSecPerPack = h.vao * stepMult + r.luta * h.bando;
    const calSecPerPack = cal.learnedWalkSecPerPack * stepMult + r.luta * h.bando;
    if (calSecPerPack > 1 && baseSecPerPack > 1) {
      const kScale = Math.max(0.75, Math.min(1.30, baseSecPerPack / calSecPerPack));
      trainerXpPerHour *= kScale;
      rawXpPerHour *= kScale;
      pokemonXpPerHour *= kScale;
      killsPerHour *= kScale;
    }
  }

  const secPerKill = killsPerHour > 0 ? 3600 / killsPerHour : 60;
  const fightSecPerKill = r.luta;
  const walkSecPerKill = Math.max(0, secPerKill - fightSecPerKill);
  const packsPerLap = h.pontos || Math.round(h.geo.reduce((s, g) => s + g[0] * (g[3] ?? 1), 0) / Math.max(1e-9, h.geo.reduce((s, g) => s + (g[3] ?? 1), 0)));
  const respawnSec = Math.round(
    h.geo.reduce((s, g) => s + (g[2] ?? RENASCE_DEFAULT) * (g[3] ?? 1), 0) /
      Math.max(1e-9, h.geo.reduce((s, g) => s + (g[3] ?? 1), 0))
  );
  const walkStepMult = r.passo / 100;
  const walkSecBetweenPacks = h.vao * walkStepMult;
  const fightSecPerPack = r.luta * h.bando;
  const lapTimeSec = packsPerLap * (walkSecBetweenPacks + fightSecPerPack);
  const bossSecPerPack = r.chefeSec * k.chefe * h.bando;
  const xpPerKillEff = killsPerHour > 0 ? trainerXpPerHour / killsPerHour : 0;

  const moveRecommendations = buildMoveRecommendationsFromOrder(
    lead,
    h,
    r.ordem,
    synergy,
    trainerLv,
    k.c?.q.moves ?? []
  );

  // Average wild HP divided by fightSecPerKill approximates effective DPS
  const avgWildHp = h.celas.reduce((s, c) => s + c.vida * c.p, 0);
  const effectiveDps = fightSecPerKill > 0 ? avgWildHp / fightSecPerKill : 0;

  // Exact real walk-step penalty at `trainerLv` (e.g. +21% at Lv 35-36, only ~2% at Lv 45!)
  const hasPrem = player.premium || (player.premiumBonusPercent ?? 0) > 0;
  const baseSoma = 1 + (hasPrem ? 0.05 : 0);
  const fastRef = ritmoDe(trainerLv, baseSoma + 0.04);
  const curRef = ritmoDe(trainerLv, baseSoma + Math.max(0, b.veloz));
  const walkStepPenaltyPct = fastRef > 0 ? Math.max(0, Math.round((curRef / fastRef - 1) * 100)) : 0;
  const walkStepActive = b.veloz >= 0.025 || walkStepPenaltyPct < 6;

  return {
    trainerXpPerHour: Math.round(trainerXpPerHour),
    rawXpPerHour: Math.round(rawXpPerHour),
    pokemonXpPerHour: Math.round(pokemonXpPerHour),
    killsPerHour: Math.round(killsPerHour),
    secPerKill: Math.round(secPerKill * 100) / 100,
    walkSecPerKill: Math.round(walkSecPerKill * 100) / 100,
    fightSecPerKill: Math.round(fightSecPerKill * 100) / 100,
    risk: r.risco,
    riskScore: Math.round(Math.max(r.porBando, r.susto * 2.5) * 100) / 100,
    respawnCapped: r.saturada || r.vazias >= 0.15,
    walkStepActive,
    walkStepPenaltyPct,
    walkSecBetweenPacks: Math.round(walkSecBetweenPacks * 100) / 100,
    lapTimeSec: Math.round(lapTimeSec * 10) / 10,
    respawnSec,
    emptyLapPct: Math.round(r.vazias * 1000) / 10,
    packsPerLap,
    bossSecPerSpawn: Math.round(r.chefeSec * 10) / 10,
    bossKillRate: Math.round(r.chefeVence * 100),
    mapSource: h.fonte,
    crowdSessions: h.crowdSessions,
    crowdMinutes: h.crowdMinutes,
    fightSecPerPack: Math.round(fightSecPerPack * 100) / 100,
    bossSecPerPack: Math.round(bossSecPerPack * 100) / 100,
    walkStepMult: Math.round(walkStepMult * 1000) / 1000,
    xpPerKillEff,
    packAvg: h.bando,
    effectiveDps: Math.round(effectiveDps),
    moveRecommendations,
  };
}

export function optimizeBenchForHunt(
  hunt: HuntData,
  lead: PokeMon,
  allPokemon: PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  benchPolicy: BenchPolicy = "max_xp"
): PokeMon[] {
  const liveHunt = resolveLiveHunt(hunt, player);
  const effTrainerLv = Math.min(100, player.trainerLevel);

  // Deduplicate species, picking highest level copy of each species
  let candidates = allPokemon.filter((m) => m.uid !== lead.uid && m.sp !== lead.sp && SPECIES_MAP.has(m.sp));
  if (benchPolicy === "high_level") {
    const minHighLv = Math.max(1, effTrainerLv - 15);
    const highOnly = candidates.filter((m) => m.lv >= minHighLv);
    if (highOnly.length >= 5) candidates = highOnly;
  }

  const { bench } = buscaBancoExato(liveHunt, lead, candidates, player, goal, 5);
  return bench;
}

function explainBenchMember(
  fullParty: PokeMon[],
  benchIdx: number,
  hunt: HuntData,
  player: PlayerState,
  fullXpPerHour: number,
  spawnIds: string[],
  isRespawnCapped?: boolean
): BenchContribution {
  const mon = fullParty[benchIdx];
  const sp = getSpecies(mon.sp);
  const withoutParty = fullParty.filter((_, i) => i !== benchIdx);
  const simWithout = simulateTeamOnHunt(hunt, withoutParty, 0, player);
  const upliftPct =
    simWithout.trainerXpPerHour > 0
      ? Math.round(((fullXpPerHour - simWithout.trainerXpPerHour) / simWithout.trainerXpPerHour) * 1000) / 10
      : 0;

  const synWith = evaluateTeamSynergies(fullParty, 0);
  const synWithout = evaluateTeamSynergies(withoutParty, 0);
  const reasons: string[] = [];

  for (const c of synWith.combos) {
    if (!synWithout.combos.some((w) => w.id === c.id)) {
      reasons.push(`Ativa combo ${c.name} (+${c.pct}% dano)`);
    }
  }
  for (const [t, val] of Object.entries(synWith.typeMoveBonuses)) {
    const prev = synWithout.typeMoveBonuses[t] ?? 0;
    if (val > prev + 0.001) {
      reasons.push(`+${Math.round((val - prev) * 100)}% dano em golpes ${t.toUpperCase()}`);
    }
  }
  if (synWith.totalSpeedBonus >= 0.025 && synWithout.totalSpeedBonus < 0.025) {
    reasons.push(`Ativa passo rápido do treinador (+21% velocidade entre bandos!)`);
  } else if (synWith.totalSpeedBonus > synWithout.totalSpeedBonus + 0.005) {
    reasons.push(`+${Math.round((synWith.totalSpeedBonus - synWithout.totalSpeedBonus) * 100)}% passo`);
  }
  if (sp.passive && sp.passive.k !== "fantasma" && sp.passive.k !== "cura" && sp.passive.k !== "ouro") {
    const lendVal = sp.passive.v / 2;
    reasons.push(`Banco: +${lendVal}% ${PASSIVE_PT[sp.passive.k] ?? sp.passive.k}`);
  }
  if (reasons.length === 0) reasons.push("Mantém sinergia e equilíbrio do time");

  const isLowLevel = mon.lv < Math.max(1, Math.min(100, player.trainerLevel) - 15);
  const nextEvo = getLiveEvolutions(mon.sp)[0];
  const upgradeHint = nextEvo
    ? `Evolua para ${getSpecies(nextEvo.to).name} para reforçar a passiva de banco`
    : null;

  return {
    mon,
    species: sp,
    tier: tierOf(mon),
    force: calcPokehuntForce(mon, spawnIds, undefined, player.trainerLevel),
    upliftPct,
    reasons,
    reasonText: reasons.slice(0, 2).join(" · "),
    isLowLevel,
    isRespawnCapped,
    upgradeHint,
  };
}

function computeLeadCapProgress(
  lead: PokeMon,
  growth: string,
  pokemonXpPerHour: number,
  trainerLevel: number,
  speciesName: string
): { leadIsCapped: boolean; leadLevelsPerHour: number; headline: string; subtext: string } {
  const effectiveCap = Math.min(100, trainerLevel);
  if (lead.lv >= effectiveCap) {
    return {
      leadIsCapped: true,
      leadLevelsPerHour: 0,
      headline: "no teto",
      subtext:
        lead.lv >= 100
          ? `${speciesName} já está no nível máximo (100)`
          : `${speciesName} já está no seu nível`,
    };
  }
  const curXp = Math.max(lead.xp ?? xpForPokemonLevel(growth, lead.lv), xpForPokemonLevel(growth, lead.lv));
  const capXp = xpForPokemonLevel(growth, effectiveCap);
  const xpToCap = Math.max(1, capXp - curXp);

  if (pokemonXpPerHour <= 0) {
    return {
      leadIsCapped: false,
      leadLevelsPerHour: 0,
      headline: "0 nv/h",
      subtext: "Sem ganho de XP nesta rota",
    };
  }

  if (pokemonXpPerHour >= xpToCap) {
    const mins = Math.max(1, Math.round((xpToCap / pokemonXpPerHour) * 60));
    const candiesToCap = effectiveCap - lead.lv;
    return {
      leadIsCapped: false,
      leadLevelsPerHour: candiesToCap,
      headline: `teto em ${mins} min`,
      subtext: `${speciesName} (Nv ${lead.lv} → ${effectiveCap}) ou ${candiesToCap} Rare Candies`,
    };
  }

  const xpAfter1h = curXp + pokemonXpPerHour;
  let lv = lead.lv;
  while (lv < effectiveCap && xpForPokemonLevel(growth, lv + 1) <= xpAfter1h) lv++;
  const baseCur = xpForPokemonLevel(growth, lv);
  const nextReq = Math.max(1, xpForPokemonLevel(growth, lv + 1) - baseCur);
  const frac = lv < effectiveCap ? (xpAfter1h - baseCur) / nextReq : 0;
  const gained = Math.round((lv + frac - lead.lv) * 10) / 10;

  return {
    leadIsCapped: false,
    leadLevelsPerHour: gained,
    headline: `+${gained.toFixed(1).replace(".", ",")} nv/h`,
    subtext: `chega ao Nv ${Math.min(effectiveCap, Math.floor(lead.lv + gained))} em 1h · ${
      effectiveCap - lead.lv
    } candies p/ teto`,
  };
}

function isOnlyOneTargetRule(se?: MoveRule["se"]): boolean {
  return Boolean(
    se?.some(
      (c) =>
        (c.se === "alvos" || c.se === "tela") &&
        ((c.v === 1 && (c.op === "=" || c.op === "<=")) || (c.v === 2 && c.op === "<"))
    )
  );
}

function areMovesOutOfSync(lead: PokeMon, recs: MoveRecommendation[]): boolean {
  const nonBasicRecs = recs.filter((r) => r.move.id !== "tackle");
  if (!lead.gr || lead.gr.length === 0) {
    // If no custom rules exist and recommendations don't need any condition, check `og` order
    const needsCondition = nonBasicRecs.some(
      (r) => Boolean(r.suggestedRule.off) || Boolean(r.suggestedRule.se?.length)
    );
    if (needsCondition) return true;
    const actualIds = getPokemonMoves(lead, false)
      .filter((m) => m.id !== "tackle")
      .map((m) => m.id);
    return nonBasicRecs.some((r, i) => actualIds[i] !== r.move.id);
  }
  const activeRules = lead.gr.filter((r) => r.id && r.id !== "tackle");
  if (activeRules.length < nonBasicRecs.length) return true;
  for (let i = 0; i < nonBasicRecs.length; i++) {
    const cur = activeRules[i];
    const rec = nonBasicRecs[i].suggestedRule;
    if (!cur || cur.id !== rec.id || Boolean(cur.off) !== Boolean(rec.off)) return true;
    const recOnlyOne = isOnlyOneTargetRule(rec.se);
    const curOnlyOne = isOnlyOneTargetRule(cur.se);
    if (recOnlyOne !== curOnlyOne) return true;
    if (!recOnlyOne && (cur.se?.length ?? 0) !== (rec.se?.length ?? 0)) return true;
  }
  return false;
}

function extractLeadActualOrderNames(lead: PokeMon): string[] {
  const allNonTackle = getPokemonMoves(lead, false)
    .filter((m) => m.id !== "tackle")
    .map((m) => m.id);
  if (lead.gr && lead.gr.length > 0) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of lead.gr) {
      if (!r.id || r.id === "tackle") continue;
      seen.add(r.id);
      if (r.off) continue;
      out.push(isOnlyOneTargetRule(r.se) ? `${r.id}=1` : r.id);
    }
    // Exact PokéHunt Qt() rule: any unlocked move not listed in lead.gr runs right after lead.gr!
    for (const id of allNonTackle) {
      if (!seen.has(id)) out.push(id);
    }
    if (out.length > 0) return out;
  }
  return allNonTackle;
}

function formatActualMoveOrderSummary(lead: PokeMon, actualOrd: string[]): string {
  const hasCustomRules = Boolean(lead.gr && lead.gr.length > 0);
  return actualOrd
    .map((tok, idx) => {
      const [id, onlyOne] = tok.split("=");
      const mv = DB.moves[id];
      const name = mv?.en ?? id;
      if (onlyOne) return `${idx + 1}. ${name} (Selvagens na tela = 1)`;
      if (idx === 0 && mv && mv.targets === 1) {
        return `${idx + 1}. ${name} (${hasCustomRules ? "sem regra 'Selvagens na tela = 1'!" : "sem regra"})`;
      }
      return `${idx + 1}. ${name}`;
    })
    .join(" → ");
}

export function buildHuntAnalysis(
  hunt: HuntData,
  lead: PokeMon,
  bench: PokeMon[],
  player: PlayerState
): HuntAnalysis {
  const liveHunt = resolveLiveHunt(hunt, player);
  const ch = getCompiledHunt(liveHunt);
  const fullParty = [lead, ...bench];
  const simFull = simulateTeamOnHunt(liveHunt, fullParty, 0, player);
  const simSolo = simulateTeamOnHunt(liveHunt, [lead], 0, player);
  const spawnIds = ch.alvos.map((a) => a.sp);
  const movesOut = areMovesOutOfSync(lead, simFull.moveRecommendations);

  // Measure real XP/h lost when the lead's in-game move order differs from `melhorOrdem`!
  let moveOrderLossXpPerHour = 0;
  let moveOrderLossPct = 0;
  let leadActualMoveOrderSummary: string | undefined;
  if (movesOut && simFull.trainerXpPerHour > 0) {
    const actualOrd = extractLeadActualOrderNames(lead);
    if (actualOrd.length > 0) {
      const simActual = simulateTeamOnHunt(liveHunt, fullParty, 0, player, undefined, undefined, actualOrd);
      if (simActual.trainerXpPerHour > 0 && simFull.trainerXpPerHour > simActual.trainerXpPerHour) {
        moveOrderLossXpPerHour = simFull.trainerXpPerHour - simActual.trainerXpPerHour;
        moveOrderLossPct = Math.round((moveOrderLossXpPerHour / simFull.trainerXpPerHour) * 1000) / 10;
        leadActualMoveOrderSummary = formatActualMoveOrderSummary(lead, actualOrd);
      }
    }
  }

  const benchContributions = bench
    .map((_, i) =>
      explainBenchMember(
        fullParty,
        i + 1,
        liveHunt,
        player,
        simFull.trainerXpPerHour,
        spawnIds,
        simFull.respawnCapped
      )
    )
    .sort((a, b) => b.upliftPct - a.upliftPct);

  const lockedByBadge = getRequiredBadgeForHunt(
    liveHunt.listLv,
    player.badgeIds,
    player.badges,
    player.source === "live"
  );
  const cal = player.source === "live" ? getHuntCalibration(liveHunt.id) : null;
  const benchTotalUpliftPct =
    simSolo.trainerXpPerHour > 0
      ? Math.round(((simFull.trainerXpPerHour - simSolo.trainerXpPerHour) / simSolo.trainerXpPerHour) * 100)
      : 0;

  const leadSpecies = getSpecies(lead.sp);
  const leadForce = calcPokehuntForce(lead, spawnIds, undefined, player.trainerLevel);
  const teamForce = leadForce + benchContributions.reduce((acc, b) => acc + b.force, 0);
  const capProg = computeLeadCapProgress(
    lead,
    leadSpecies.growth,
    simFull.pokemonXpPerHour,
    player.trainerLevel,
    leadSpecies.name
  );

  const curPartyUids = new Set(player.party.map((m) => m.uid));
  const newPartyUids = new Set(fullParty.map((m) => m.uid));
  const entering = fullParty.filter((m) => !curPartyUids.has(m.uid));
  const leaving = player.party.filter((m) => !newPartyUids.has(m.uid));

  const bestNonTackleMove =
    simFull.moveRecommendations.find((r) => r.move.id !== "tackle") ?? simFull.moveRecommendations[0];
  let leadBestMult = bestNonTackleMove?.typeMult ?? 1;
  let leadBestMoveType = bestNonTackleMove?.move.type ?? leadSpecies.types[0] ?? "normal";
  for (const r of simFull.moveRecommendations) {
    if (r.move.id !== "tackle" && r.typeMult > leadBestMult) {
      leadBestMult = r.typeMult;
      leadBestMoveType = r.move.type;
    }
  }
  let leadIncomingMult = 0;
  for (const a of ch.alvos) {
    const worstIn = Math.max(...a.t.map((t) => pokehuntTypeMult(t, leadSpecies.types)));
    leadIncomingMult += worstIn * a.p;
  }
  leadIncomingMult = Math.round(leadIncomingMult * 100) / 100;

  return {
    hunt: liveHunt,
    lead,
    leadSpecies,
    leadTier: tierOf(lead),
    leadForce,
    teamForce,
    bench: benchContributions,
    soloXpPerHour: simSolo.trainerXpPerHour,
    benchTotalUpliftPct: Math.max(0, benchTotalUpliftPct),
    trainerXpPerHour: simFull.trainerXpPerHour,
    rawXpPerHour: simFull.rawXpPerHour,
    pokemonXpPerHour: simFull.pokemonXpPerHour,
    leadIsCapped: capProg.leadIsCapped,
    leadLevelsPerHour: capProg.leadLevelsPerHour,
    leadCapHeadline: capProg.headline,
    leadCapSubtext: capProg.subtext,
    killsPerHour: simFull.killsPerHour,
    secPerKill: simFull.secPerKill,
    walkSecPerKill: simFull.walkSecPerKill,
    fightSecPerKill: simFull.fightSecPerKill,
    risk: simFull.risk,
    riskScore: simFull.riskScore,
    respawnCapped: simFull.respawnCapped,
    lockedByBadge,
    calibratedMinutes: cal?.minutes,
    calibratedRatio: cal?.rawRatio,
    calibratedSource: cal?.source,
    walkStepActive: simFull.walkStepActive,
    walkStepPenaltyPct: simFull.walkStepPenaltyPct,
    walkSecBetweenPacks: simFull.walkSecBetweenPacks,
    lapTimeSec: simFull.lapTimeSec,
    respawnSec: simFull.respawnSec,
    emptyLapPct: simFull.emptyLapPct,
    mapSource: simFull.mapSource,
    crowdSessions: simFull.crowdSessions,
    crowdMinutes: simFull.crowdMinutes,
    packsPerLap: simFull.packsPerLap,
    bossSecPerSpawn: simFull.bossSecPerSpawn,
    bossKillRate: simFull.bossKillRate,
    moveOrderLossXpPerHour: moveOrderLossXpPerHour > 0 ? moveOrderLossXpPerHour : undefined,
    moveOrderLossPct: moveOrderLossPct > 0 ? moveOrderLossPct : undefined,
    leadActualMoveOrderSummary,
    wildLevelRange: ch.niveis,
    levelDelta: liveHunt.calcLv - player.trainerLevel,
    synergy: evaluateTeamSynergies(fullParty, 0),
    moveRecommendations: simFull.moveRecommendations,
    movesOutOfSync: movesOut,
    weaknessSummary: {
      weakTypes: ch.weakTypes,
      leadBestMult,
      leadBestMoveType,
      leadIncomingMult,
      isSuperEffective: leadBestMult >= 1.75,
      isPartialSuperEffective: leadBestMult >= 1.35 && leadBestMult < 1.75,
    },
    forecast: {
      isBestNow: false,
      bestNowHuntId: liveHunt.id,
      bestNowHuntName: liveHunt.name,
      bestNowLeadName: leadSpecies.name,
      pctBehindBest: 0,
      bestFromLevel: null,
      bestUntilLevel: null,
      xpDropStartLevel: liveHunt.calcLv + 11,
      xpZeroLevel: liveHunt.calcLv + 20,
      summaryHeadline: "",
      summaryDetail: "",
    },
    teamDiff: {
      entering,
      leaving,
      sameTeam: entering.length === 0 && leaving.length === 0,
      sameLead: player.activeUid === lead.uid,
      sameHunt: player.currentHuntId === liveHunt.id,
    },
  };
}

export function analyzeCurrentTeamAndHunt(
  player: PlayerState,
  existingAnalyses: HuntAnalysis[] = []
): HuntAnalysis | null {
  if (player.party.length === 0) return null;
  const activeMon =
    (player.activeUid != null ? player.party.find((m) => m.uid === player.activeUid) : null) ??
    player.party[0];
  const bench = player.party.filter((m) => m.uid !== activeMon.uid);
  const hunt =
    (player.currentHuntId ? DB.hunts.find((h) => h.id === player.currentHuntId) : null) ??
    existingAnalyses[0]?.hunt ??
    DB.hunts[0];
  if (!hunt) return null;
  const ha = buildHuntAnalysis(hunt, activeMon, bench, player);
  return existingAnalyses.length > 0 ? populateSingleForecast(ha, existingAnalyses, player) : ha;
}

export function computeHuntSessionPhysics(
  huntId: string,
  party: PokeMon[],
  activeIndex: number,
  player: PlayerState
): {
  projectedXpPerHour: number;
  packAvg: number;
  fightSecPerPack: number;
  bossSecPerPack: number;
  walkStepMult: number;
  xpPerKillEff: number;
} | null {
  const hunt = DB.hunts.find((h) => h.id === huntId);
  if (!hunt || party.length === 0) return null;
  const uncalPlayer: PlayerState = { ...player, source: "demo" };
  const lead = party[activeIndex] ?? party[0];
  const actualOrd = lead ? extractLeadActualOrderNames(lead) : undefined;
  const sim = simulateTeamOnHunt(
    hunt,
    party,
    activeIndex,
    uncalPlayer,
    undefined,
    undefined,
    actualOrd && actualOrd.length > 0 ? actualOrd : undefined
  );
  return {
    projectedXpPerHour: sim.trainerXpPerHour,
    packAvg: sim.packAvg,
    fightSecPerPack: sim.fightSecPerPack,
    bossSecPerPack: sim.bossSecPerPack,
    walkStepMult: sim.walkStepMult,
    xpPerKillEff: sim.xpPerKillEff,
  };
}

// On-demand Top-5 Reinforcements ("Reforços pra esta caçada") + Next Trainer Tree Point marginal gain
export function computeHuntReinforcements(
  analysis: HuntAnalysis,
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  limit = 5
): HuntReinforcement[] {
  const allPokemon = [...player.party, ...player.box];
  return buscaReforcosExato(
    analysis.hunt,
    analysis.lead,
    analysis.bench.map((b) => b.mon),
    allPokemon,
    player,
    goal,
    limit
  );
}

export function computeTreeNextPoints(
  analysis: HuntAnalysis,
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp"
): TreePointGain[] {
  return pontosArvoreExato(analysis.hunt, [analysis.lead, ...analysis.bench.map((b) => b.mon)], player, goal);
}

// ===================== 15-LEVEL FORECAST (`ateQuando` with 5% margin + 1-level blip smoothing) =====================

function projectMonToFutureLevel(mon: PokeMon, futureLv: number): PokeMon {
  const targetLv = Math.min(100, Math.max(mon.lv, futureLv));
  let curSp = mon.sp;
  for (let step = 0; step < 3; step++) {
    const evos = getLiveEvolutions(curSp);
    const levelEvo = evos.find(
      (e) => e.original === "level" && typeof e.level === "number" && targetLv >= e.level
    );
    if (!levelEvo) break;
    curSp = levelEvo.to;
  }
  return { ...mon, sp: curSp, lv: targetLv };
}

interface FutureForecastMatrix {
  effTrainerLv: number;
  horizon: number;
  topXpByLv: Map<number, number>;
  huntXpByLv: Map<string, Map<number, number>>;
}

function buildFutureForecastMatrix(analyses: HuntAnalysis[], player: PlayerState): FutureForecastMatrix {
  const effTrainerLv = Math.min(100, player.trainerLevel);
  const horizon = Math.min(100, effTrainerLv + 15);
  const topPool = analyses.slice(0, 12);
  const topXpByLv = new Map<number, number>();
  const huntXpByLv = new Map<string, Map<number, number>>();

  for (const h of topPool) {
    const byLv = new Map<number, number>();
    byLv.set(effTrainerLv, h.trainerXpPerHour);
    huntXpByLv.set(h.hunt.id, byLv);
  }

  for (let lv = effTrainerLv; lv <= horizon; lv++) {
    let topAtLv = -1;
    for (const h of topPool) {
      let xpAtLv: number;
      if (lv === effTrainerLv) {
        xpAtLv = h.trainerXpPerHour;
      } else {
        const projParty = [
          projectMonToFutureLevel(h.lead, lv),
          ...h.bench.map((b) => projectMonToFutureLevel(b.mon, lv)),
        ];
        const { r } = avaliarExato(h.hunt, projParty, 0, player, lv);
        xpAtLv = r.treinador * penaRisco(r.porBando, r.susto);
      }
      huntXpByLv.get(h.hunt.id)!.set(lv, xpAtLv);
      if (xpAtLv > topAtLv) topAtLv = xpAtLv;
    }
    topXpByLv.set(lv, topAtLv);
  }

  return { effTrainerLv, horizon, topXpByLv, huntXpByLv };
}

export function populateSingleForecast(
  item: HuntAnalysis,
  analyses: HuntAnalysis[],
  player: PlayerState,
  precomputedMatrix?: FutureForecastMatrix
): HuntAnalysis {
  const bestNow = analyses[0] ?? item;
  const matrix = precomputedMatrix ?? buildFutureForecastMatrix(analyses, player);
  const { effTrainerLv, horizon, topXpByLv, huntXpByLv } = matrix;
  const dropStart = item.hunt.calcLv + 11;
  const zeroLv = item.hunt.calcLv + 20;
  const isBest = item.hunt.id === bestNow.hunt.id;
  const pctBehind =
    item.trainerXpPerHour > 0
      ? Math.round(((bestNow.trainerXpPerHour - item.trainerXpPerHour) / item.trainerXpPerHour) * 100)
      : 0;

  const preItemMap = huntXpByLv.get(item.hunt.id);
  const multNow = calcXpLevelMult(item.hunt.calcLv, player.trainerLevel);
  const lvs: number[] = [];
  const parte: number[] = [];
  for (let lv = effTrainerLv; lv <= horizon; lv++) {
    lvs.push(lv);
    const topXpAtLv = topXpByLv.get(lv) ?? 0;
    let itemXpAtLv: number;
    if (preItemMap && preItemMap.has(lv)) {
      itemXpAtLv = preItemMap.get(lv)!;
    } else if (lv === effTrainerLv) {
      itemXpAtLv = item.trainerXpPerHour;
    } else {
      const multFuture = calcXpLevelMult(item.hunt.calcLv, lv);
      itemXpAtLv = multNow > 0 ? (item.trainerXpPerHour / multNow) * multFuture : 0;
    }
    const maxAtLv = Math.max(topXpAtLv, itemXpAtLv);
    parte.push(maxAtLv > 0 ? itemXpAtLv / maxAtLv : 0);
  }

  // Exact HuntDex 5% stay-margin + 1-level blip smoothing (avoids hopping out for a single level!)
  const PERTO = 0.05;
  const bom = parte.map((v) => v >= 1 - PERTO - 1e-9);
  for (let i = 1; i < bom.length - 1; i++) {
    if (!bom[i] && bom[i - 1] && parte[i + 1] >= 1 - PERTO && parte[i] >= 1 - 2 * PERTO) {
      bom[i] = true;
    }
  }
  const trechos: [number, number][] = [];
  for (let i = 0; i < bom.length; i++) {
    if (bom[i]) {
      const last = trechos[trechos.length - 1];
      if (last && last[1] === i - 1) last[1] = i;
      else trechos.push([i, i]);
    }
  }
  const chosen =
    trechos[0]?.[0] === 0
      ? trechos[0]
      : trechos.reduce<[number, number] | null>((a, b) => (!a || b[1] - b[0] > a[1] - a[0] ? b : a), null);

  const bestFrom = chosen ? lvs[chosen[0]] : null;
  const bestUntil = chosen ? lvs[chosen[1]] : null;

  let summaryHeadline = "";
  let summaryDetail = "";

  if (isBest) {
    summaryHeadline =
      bestUntil && bestUntil >= horizon
        ? `Melhor caçada agora e vale ficar até pelo menos o nível ${horizon} (margem de 5%).`
        : `Melhor caçada agora — vale ficar até o nível ${bestUntil ?? player.trainerLevel} (nenhuma passa >5%).`;
    summaryDetail = `Pelo nível dela (${item.hunt.calcLv}), a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  } else if (bestFrom === null) {
    summaryHeadline = `Não compensa em nenhum nível até o ${horizon}.`;
    summaryDetail = `Hoje ${bestNow.hunt.name}, com ${bestNow.leadSpecies.name} em campo, rende ${Math.max(
      1,
      pctBehind
    )}% a mais. Pelo nível dela, a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  } else {
    summaryHeadline = `Passa a valer a pena a partir do nível ${bestFrom}${
      bestUntil && bestUntil > bestFrom ? ` até o ${bestUntil}` : ""
    }.`;
    summaryDetail = `Hoje ${bestNow.hunt.name}, com ${bestNow.leadSpecies.name} em campo, rende ${Math.max(
      1,
      pctBehind
    )}% a mais. Pelo nível dela, a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  }

  item.forecast = {
    isBestNow: isBest,
    bestNowHuntId: bestNow.hunt.id,
    bestNowHuntName: bestNow.hunt.name,
    bestNowLeadName: bestNow.leadSpecies.name,
    pctBehindBest: Math.max(0, pctBehind),
    bestFromLevel: bestFrom,
    bestUntilLevel: bestUntil,
    xpDropStartLevel: dropStart,
    xpZeroLevel: zeroLv,
    summaryHeadline,
    summaryDetail,
  };
  return item;
}

// ===================== LEAD CANDIDATE SELECTION + FULL HUNT RANKING =====================

function selectDiverseCandidateLeads(
  allPokemon: PokeMon[],
  specificHunt?: HuntData,
  trainerLevel?: number
): PokeMon[] {
  const bestPerSpecies = new Map<string, { mon: PokeMon; score: number; sp: SpeciesData }>();
  for (const m of allPokemon) {
    if (!SPECIES_MAP.has(m.sp)) continue;
    const atk = calcHuntAtkStat(m, undefined, trainerLevel);
    const hp = calcHuntHp(m, trainerLevel);
    const speFactor = 2000 / calcAttackIntervalMs(m);
    const score = atk * Math.sqrt(hp) * speFactor;
    const prev = bestPerSpecies.get(m.sp);
    if (!prev || score > prev.score) {
      bestPerSpecies.set(m.sp, { mon: m, score, sp: getSpecies(m.sp) });
    }
  }
  const ranked = [...bestPerSpecies.values()].sort((a, b) => b.score - a.score);
  const picked = new Map<string, PokeMon>();
  const add = (entry: { mon: PokeMon } | undefined) => {
    if (entry && !picked.has(entry.mon.sp)) picked.set(entry.mon.sp, entry.mon);
  };
  for (const r of ranked.slice(0, 12)) add(r);

  const bestByType = new Map<string, { mon: PokeMon; score: number }>();
  for (const r of ranked) {
    for (const t of r.sp.types) if (!bestByType.has(t)) bestByType.set(t, r);
    for (const mv of getPokemonMoves(r.mon, false)) {
      if (mv.id !== "tackle" && !bestByType.has(mv.type)) bestByType.set(mv.type, r);
    }
  }
  for (const r of bestByType.values()) add(r);

  if (specificHunt) {
    const ch = getCompiledHunt(specificHunt);
    if (ch.weakTypes.length > 0) {
      const weakSet = new Set(ch.weakTypes);
      let added = 0;
      for (const r of ranked) {
        if (picked.has(r.mon.sp)) continue;
        const hitsWeak =
          r.sp.types.some((t) => weakSet.has(t)) ||
          getPokemonMoves(r.mon, false).some((mv) => mv.id !== "tackle" && weakSet.has(mv.type));
        if (hitsWeak) {
          add(r);
          if (++added >= 4) break;
        }
      }
    }
  }
  return [...picked.values()];
}

export function analyzeSingleHunt(
  hunt: HuntData,
  player: PlayerState,
  goal: OptimizeGoal,
  benchPolicy: BenchPolicy,
  existingAnalyses?: HuntAnalysis[],
  forcedLeadUid?: number | null
): HuntAnalysis | null {
  const liveHunt = resolveLiveHunt(hunt, player);
  const allPokemon = [...player.party, ...player.box];
  if (allPokemon.length === 0) return null;
  const forcedMon =
    forcedLeadUid != null ? allPokemon.find((m) => m.uid === forcedLeadUid) ?? null : null;
  const leads = forcedMon
    ? [forcedMon]
    : triagemLeads(
        liveHunt,
        selectDiverseCandidateLeads(allPokemon, liveHunt, player.trainerLevel),
        player,
        goal,
        6
      );

  let winner: HuntAnalysis | null = null;
  let winnerScore = -Infinity;
  for (const cand of leads) {
    const bench = optimizeBenchForHunt(liveHunt, cand, allPokemon, player, goal, benchPolicy);
    const { r } = avaliarExato(liveHunt, [cand, ...bench], 0, player);
    const sc = notaObjetivo(r, goal);
    if (sc > winnerScore) {
      winnerScore = sc;
      winner = buildHuntAnalysis(liveHunt, cand, bench, player);
    }
  }
  if (!winner) return null;
  return existingAnalyses && existingAnalyses.length > 0
    ? populateSingleForecast(winner, existingAnalyses, player)
    : winner;
}

export function analyzeAllHunts(
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  includeAllHunts = false,
  benchPolicy: BenchPolicy = "max_xp",
  forcedLeadUid?: number | null
): HuntAnalysis[] {
  const allPokemon = [...player.party, ...player.box];
  if (allPokemon.length === 0) return [];

  const forcedMon =
    forcedLeadUid != null ? allPokemon.find((m) => m.uid === forcedLeadUid) ?? null : null;
  const candidateLeads = forcedMon
    ? [forcedMon]
    : selectDiverseCandidateLeads(allPokemon, undefined, player.trainerLevel);

  const effLv = Math.min(100, player.trainerLevel);
  const monEffLv = forcedMon ? effectiveLevelOf(forcedMon, player.trainerLevel) : effLv;
  const minHuntLv = Math.max(1, Math.min(effLv, monEffLv) - 19);
  const maxHuntLv = Math.max(effLv, monEffLv) + 8;

  const targetHunts = includeAllHunts
    ? DB.hunts
    : DB.hunts.filter((h) => {
        if (h.id === player.currentHuntId) return true;
        if (h.calcLv < minHuntLv || h.calcLv > maxHuntLv) return false;
        return isHuntAccessible(h, player);
      });

  // Pass 1: Fast V0.57 draft screening (`triagemLeads` + `rascunhoScore`) with equalized walk step!
  const prelim: { hunt: HuntData; topLeads: PokeMon[]; draftScore: number }[] = [];
  for (const hunt of targetHunts) {
    const liveHunt = resolveLiveHunt(hunt, player);
    const topLeads = forcedMon ? [forcedMon] : triagemLeads(liveHunt, candidateLeads, player, goal, 3);
    if (topLeads.length === 0) continue;
    prelim.push({
      hunt: liveHunt,
      topLeads,
      draftScore: rascunhoScore(liveHunt, topLeads[0], player, goal),
    });
  }
  prelim.sort((a, b) => b.draftScore - a.draftScore);

  // Pass 2: Full HuntDex multi-seed + 8-pass exact bench optimizer on top 14 hunts + current hunt!
  const cachedBenchByLead = new Map<number, PokeMon[]>();
  const mustFullOptimize = new Set<string>(prelim.slice(0, 14).map((p) => p.hunt.id));
  const multiLeadCheck = new Set<string>(prelim.slice(0, 8).map((p) => p.hunt.id));
  if (player.currentHuntId) mustFullOptimize.add(player.currentHuntId);

  const analyses: HuntAnalysis[] = [];
  const scoreMap = new Map<string, number>();

  for (const { hunt, topLeads } of prelim) {
    const leadsToTry = multiLeadCheck.has(hunt.id) ? topLeads : [topLeads[0]];
    let winner: HuntAnalysis | null = null;
    let winnerScore = -Infinity;

    for (const lead of leadsToTry) {
      let bench: PokeMon[];
      if (mustFullOptimize.has(hunt.id)) {
        bench = optimizeBenchForHunt(hunt, lead, allPokemon, player, goal, benchPolicy);
        if (!cachedBenchByLead.has(lead.uid)) cachedBenchByLead.set(lead.uid, bench);
      } else {
        bench =
          cachedBenchByLead.get(lead.uid) ??
          optimizeBenchForHunt(hunt, lead, allPokemon, player, goal, benchPolicy);
        cachedBenchByLead.set(lead.uid, bench);
      }
      const { r } = avaliarExato(hunt, [lead, ...bench], 0, player);
      const sc = notaObjetivo(r, goal);
      if (sc > winnerScore) {
        winnerScore = sc;
        winner = buildHuntAnalysis(hunt, lead, bench, player);
      }
    }
    if (winner) {
      analyses.push(winner);
      scoreMap.set(winner.hunt.id, winnerScore);
    }
  }

  analyses.sort((a, b) => (scoreMap.get(b.hunt.id) ?? 0) - (scoreMap.get(a.hunt.id) ?? 0));

  if (analyses.length > 0) {
    const matrix = buildFutureForecastMatrix(analyses, player);
    for (const item of analyses) {
      populateSingleForecast(item, analyses, player, matrix);
    }
  }
  return analyses;
}
