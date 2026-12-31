import { getDayTypes } from "./eventsCalendar";
import { getHuntCalibration } from "./liveCalibration";
import {
  DB,
  PASSIVE_PT,
  SPECIES_MAP,
  calcAttackIntervalMs,
  calcCombatLevelScale,
  calcDefMitigation,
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
  HuntSpawn,
  MoveRecommendation,
  MoveRule,
  OptimizeGoal,
  PlayerState,
  PokeMon,
  RiskLevel,
  SpeciesData,
} from "./types";

interface SimCoreOutput {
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
  effectiveDps: number;
  moveRecommendations: MoveRecommendation[];
}

interface CachedHuntStats {
  wildLevelRange: [number, number];
  avgWildLv: number;
  avgWildHp: number;
  avgWildAtk: number;
  xpPerKillBase: number;
  packAvg: number;
  baselineDps: number;
  walkSecBase: number;
  combatFloorSec: number;
  combatScalableSec: number;
  spawnSpecies: { sp: SpeciesData; weight: number; wildHp: number }[];
  spawnIds: string[];
  weakTypes: string[]; // attack types with >= 1.65x weighted effectiveness against this hunt
}

// Exact PokéHunt wild damage multiplier curve (`Ms` in chunk-core-full.mjs)
const WILD_DMG_CURVE: [number, number][] = [
  [10, 0.087],
  [12, 0.112],
  [15, 0.127],
  [19, 0.13],
  [20, 0.081],
  [39, 0.082],
  [40, 0.064],
  [55, 0.072],
  [69, 0.074],
  [70, 0.061],
  [80, 0.055],
  [90, 0.063],
  [100, 0.068],
];

// Exact PokéHunt wild HP multiplier curve (`zs` in chunk-core-full.mjs)
const WILD_HP_CURVE: [number, number][] = [
  [10, 11.2],
  [15, 10.67],
  [20, 10.6],
  [25, 10.69],
  [29, 7.78],
  [35, 8.02],
  [40, 10.46],
  [45, 8.12],
  [50, 7.73],
  [60, 8.85],
  [70, 10.14],
  [80, 10.77],
  [90, 9.21],
  [100, 12.28],
];

function interpCurve(pts: [number, number][], x: number): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (x > x1) continue;
    const [x0, y0] = pts[i - 1];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}

const KANTO_REF_SPECIES = DB.species.filter((s) => s.dex <= 151);
const AVG_KANTO = {
  hp: KANTO_REF_SPECIES.reduce((a, s) => a + s.hp, 0) / Math.max(1, KANTO_REF_SPECIES.length),
  top:
    KANTO_REF_SPECIES.reduce((a, s) => a + Math.max(s.atk, s.spa), 0) /
    Math.max(1, KANTO_REF_SPECIES.length),
  intervalMs:
    KANTO_REF_SPECIES.reduce(
      (a, s) => a + Math.round(Math.max(1200, Math.min(2400, 2700 - s.spe * 10))),
      0
    ) / Math.max(1, KANTO_REF_SPECIES.length),
};

// Exact PokéHunt wild HP (`mg()` * `Pa(zs, huntCalcLv)`)
function calcExactWildHp(spId: string, wildLv: number, huntCalcLv: number): number {
  const sp = getSpecies(spId);
  const o = Math.min(wildLv, 45) / 45;
  const s = wildLv <= 100 ? wildLv : 100 + (wildLv - 100) / 2;
  const l = (Math.floor((2 * AVG_KANTO.hp * s) / 100) + s + 10) * 6;
  const d = Math.round(Math.max(1200, Math.min(2400, 2700 - sp.spe * 10)));
  const c = sp.hp / AVG_KANTO.hp;
  const p = (Math.max(sp.atk, sp.spa) / AVG_KANTO.top) * (AVG_KANTO.intervalMs / d);
  const b = Math.sqrt(Math.max(0.01, c * p));
  const v = Math.pow(Math.max(0.01, c / b), 0.5);
  const baseHp = Math.max(1, Math.round(l * o * v));
  return Math.max(20, Math.round(baseHp * interpCurve(WILD_HP_CURVE, huntCalcLv)));
}

// Smooth cubic overkill efficiency matching PokéHunt's [0.7, 1.0] damage roll:
// stays ~95% linear below 0.75× wildHp (so +15% mono-type dmg is NOT artificially crushed!) and smoothly caps at 1× wildHp.
function applyOverkill(dmg: number, wildHp: number): number {
  if (wildHp <= 0) return dmg;
  const r = dmg / wildHp;
  return dmg / Math.cbrt(1 + r * r * r);
}

// 15-species balanced Kanto reference roster for apples-to-apples Xo baselineDps
const BASELINE_REF_ROSTER = [
  "charizard",
  "blastoise",
  "venusaur",
  "raichu",
  "pidgeot",
  "nidoking",
  "alakazam",
  "machamp",
  "gengar",
  "rhydon",
  "gyarados",
  "snorlax",
  "lapras",
  "dragonite",
  "arcanine",
];

function simReferenceRosterDps(
  spawnSpecies: { sp: SpeciesData; weight: number; wildHp: number }[],
  packAvg: number,
  lv: number
): number {
  let totalDps = 0;
  for (const spId of BASELINE_REF_ROSTER) {
    const mon: PokeMon = { uid: 0, sp: spId, lv, tier: "B" };
    const moves = getPokemonMoves(mon);
    const intervalMs = Math.max(850, calcAttackIntervalMs(mon));
    const evals = moves.map((mv) => {
      const acc = mv.acc === 0 || mv.acc >= 100 ? 1 : Math.max(0.5, mv.acc / 100);
      const critE =
        1 + (mv.highCrit ? DB.constants.highCrit : DB.constants.baseCrit) * (DB.constants.critMult - 1);
      let weightedEffDmg = 0;
      for (const { sp, weight, wildHp } of spawnSpecies) {
        const raw = calcMoveDamage(mon, mv, sp.types, 0) * critE;
        weightedEffDmg += applyOverkill(raw, wildHp) * acc * weight;
      }
      const avgTargetsHit =
        mv.targets === 1
          ? 1
          : Math.min(mv.targets, Math.max(1, packAvg * (mv.targets === 8 ? 0.68 : 0.82)));
      return {
        id: mv.id,
        totalCastDmg: weightedEffDmg * avgTargetsHit,
        cdMs: Math.max(intervalMs, mv.cdSec * 1000),
      };
    });
    const nonTackle = evals.filter((m) => m.id !== "tackle").sort((a, b) => b.totalCastDmg - a.totalCastDmg);
    const tackle = evals.find((m) => m.id === "tackle");
    const ord = tackle ? [...nonTackle, tackle] : nonTackle;
    const ready = new Array(ord.length).fill(0);
    let tot = 0;
    for (let t = 0; t < 60_000; t += intervalMs) {
      let picked = -1;
      for (let i = 0; i < ord.length; i++) {
        if (ready[i] <= t) {
          picked = i;
          break;
        }
      }
      if (picked >= 0) {
        tot += ord[picked].totalCastDmg;
        ready[picked] = t + ord[picked].cdMs;
      }
    }
    totalDps += Math.max(1, tot / 60);
  }
  return Math.max(1, totalDps / BASELINE_REF_ROSTER.length);
}

// Precompute static hunt stats ONCE per hunt (~45ms total across all 239 hunts!)
const HUNT_SIM_CACHE = new Map<string, CachedHuntStats>();

/**
 * Merges live server `hunt-catalog` / `instance-enter` spawn overrides onto a static HuntData entry.
 * Uses exact rare-star weighting: regular spawns = 1.0, starred rare spawn = 0.25 (normalized to sum 1.0).
 */
export function resolveLiveHunt(hunt: HuntData, player?: PlayerState): HuntData {
  const ov = player?.liveHuntOverrides?.[hunt.id];
  if (!ov || !Array.isArray(ov.species) || ov.species.length === 0) return hunt;
  const validSpecies = ov.species.filter((sp) => SPECIES_MAP.has(sp));
  if (validSpecies.length === 0) return hunt;

  const rareId = ov.rare ?? null;
  if (rareId && SPECIES_MAP.has(rareId) && !validSpecies.includes(rareId)) {
    validSpecies.push(rareId);
  }
  const rawWeights = validSpecies.map((sp) => (rareId && sp === rareId ? 0.25 : 1));
  const totalW = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const spawns: HuntSpawn[] = validSpecies.map((sp, i) => ({
    sp,
    weight: Math.round((rawWeights[i] / totalW) * 1000) / 1000,
    isRare: Boolean(rareId && sp === rareId),
  }));
  return {
    ...hunt,
    name: ov.name || hunt.name,
    listLv: typeof ov.level === "number" && ov.level > 0 ? ov.level : hunt.listLv,
    spawns,
  };
}

function getCachedHuntStats(hunt: HuntData): CachedHuntStats {
  const cacheKey = `${hunt.id}|${hunt.spawns.map((s) => `${s.sp}:${s.weight}`).join(",")}`;
  const cached = HUNT_SIM_CACHE.get(cacheKey);
  if (cached) return cached;

  const maxLv = Math.max(1, hunt.calcLv + hunt.nvOffset);
  const minLv = Math.max(1, maxLv - 5);
  const avgLv = (minLv + maxLv) / 2;
  const packAvg = (hunt.juntos[0] + hunt.juntos[1]) / 2;

  const spawnSpecies = hunt.spawns
    .map((s) => ({
      sp: getSpecies(s.sp),
      weight: s.weight,
      wildHp: calcExactWildHp(s.sp, avgLv, hunt.calcLv),
    }))
    .filter((x) => Boolean(x.sp));

  let hp = 0;
  let atk = 0;
  let weightedExpYield = 0;

  const wildDmgFactor = interpCurve(WILD_DMG_CURVE, hunt.calcLv);
  for (const { sp, weight, wildHp } of spawnSpecies) {
    const rawAtk = Math.max(
      4,
      Math.round(((Math.max(sp.atk, sp.spa) * avgLv) / 50 + 4) * 3.2 * wildDmgFactor)
    );
    hp += wildHp * weight;
    atk += rawAtk * weight;
    weightedExpYield += sp.expYield * weight;
  }

  let xpPerKillBase = Math.max(12, Math.round((weightedExpYield * avgLv) / 45));
  if (hunt.bench && hunt.bench.kills[0] > 0 && hunt.bench.xp[0] > 0) {
    const samples: number[] = [];
    for (let i = 0; i < 3; i++) {
      if (hunt.bench.kills[i] > 0 && hunt.bench.xp[i] > 0) {
        samples.push(hunt.bench.xp[i] / hunt.bench.kills[i]);
      }
    }
    if (samples.length > 0) {
      xpPerKillBase = samples.reduce((a, b) => a + b, 0) / samples.length;
    }
  }

  const baselineDps = simReferenceRosterDps(spawnSpecies, packAvg, hunt.calcLv);
  const baselineDps15 = simReferenceRosterDps(spawnSpecies, packAvg, hunt.calcLv + 15);

  // Derive each hunt's true walk + respawn/map floor directly from PokéHunt's Xo [+0 lv, +15 lv] benchmarks!
  let walkSecBase = 0.85;
  let combatFloorSec = 0.4;
  let combatScalableSec = 2.0;
  if (hunt.bench && hunt.bench.kills[0] > 0) {
    const [k0, , k2] = hunt.bench.kills;
    const t0 = 3600 / k0;
    const t2 = k2 > k0 ? 3600 / k2 : t0 * 0.72;
    walkSecBase = Math.max(0.7, Math.min(1.3, t0 * 0.19));
    const r15 = Math.max(1.22, (baselineDps15 / baselineDps) * 1.28);
    const impliedFloor = t0 - (t0 - t2) / (1 - 1 / r15);
    const totalFloor = Math.max(walkSecBase, Math.min(t0 * 0.55, impliedFloor));
    combatFloorSec = Math.max(0, totalFloor - walkSecBase);
    combatScalableSec = Math.max(0.7, t0 - walkSecBase - combatFloorSec);
  }

  // Precompute all attack types with >= 1.65x weighted effectiveness (true majority weakness!)
  const weakTypes = Object.keys(DB.typeChart)
    .map((atkType) => {
      let avgMult = 0;
      for (const { sp, weight } of spawnSpecies) {
        avgMult += pokehuntTypeMult(atkType, sp.types) * weight;
      }
      return { atkType, avgMult };
    })
    .filter((x) => x.avgMult >= 1.65)
    .sort((a, b) => b.avgMult - a.avgMult)
    .map((x) => x.atkType);

  const entry: CachedHuntStats = {
    wildLevelRange: [minLv, maxLv],
    avgWildLv: avgLv,
    avgWildHp: Math.max(40, hp),
    avgWildAtk: Math.max(4, atk),
    xpPerKillBase,
    packAvg,
    baselineDps,
    walkSecBase,
    combatFloorSec,
    combatScalableSec,
    spawnSpecies,
    spawnIds: hunt.spawns.map((s) => s.sp),
    weakTypes,
  };
  HUNT_SIM_CACHE.set(cacheKey, entry);
  return entry;
}

export function simulateTeamOnHunt(
  hunt: HuntData,
  party: PokeMon[],
  activeIndex: number,
  player: PlayerState,
  overrideTrainerLevel?: number,
  precomputedTree?: ReturnType<typeof calcTrainerTreeBonuses>
): SimCoreOutput {
  const liveHunt = resolveLiveHunt(hunt, player);
  const lead = party[activeIndex] ?? party[0];
  if (!lead) {
    return {
      trainerXpPerHour: 0,
      rawXpPerHour: 0,
      pokemonXpPerHour: 0,
      killsPerHour: 0,
      secPerKill: 0,
      walkSecPerKill: 0,
      fightSecPerKill: 0,
      risk: "alto",
      riskScore: 100,
      respawnCapped: false,
      effectiveDps: 0,
      moveRecommendations: [],
    };
  }
  const trainerLv = overrideTrainerLevel ?? player.trainerLevel;
  const effLeadLv = effectiveLevelOf(lead, trainerLv);
  const leadSp = getSpecies(lead.sp);
  const synergy = evaluateTeamSynergies(party, activeIndex);
  const tree = precomputedTree ?? calcTrainerTreeBonuses(player.trainerTree);

  const wild = getCachedHuntStats(liveHunt);
  const packAvg = wild.packAvg;
  const combatScale = calcCombatLevelScale(liveHunt.calcLv, effLeadLv);
  // Exact PokéHunt level-gap damage rule (`1 / Math.max(1, D1)`): ONLY penalizes underleveled mons; zero phantom overlevel buff!
  const levelOffenseMult = combatScale <= 1 ? 1.0 : 1 / combatScale;

  // Exact Crit expectation (no double-counting! Ro() already normalized highCrit so using highCrit 25% vs base 12.5% is exact!)
  const extraCrit = synergy.totalCritBonus + tree.crit;
  const critExpectation = (isHighCrit: boolean) => {
    const c = Math.min(0.95, (isHighCrit ? DB.constants.highCrit : DB.constants.baseCrit) + extraCrit);
    return 1 + c * (DB.constants.critMult - 1);
  };

  // Wild Pokémon in PokéHunt (`mg()`) have ZERO defense mitigation!
  // `efeito` only boosts secondary status proc chance (minor impact on fast kills vs direct dmg/crit)
  const effectDmgFactor = 1 + synergy.totalEffectBonus * 0.06;
  const globalDmgMult =
    (1 + synergy.totalDamageBonus + tree.dano) * effectDmgFactor * levelOffenseMult;

  const moves = getPokemonMoves(lead);
  // Exact PokéHunt rule (verified in chunk-2J7QOYK4.js): `veloz` ONLY increases trainer walking speed, NEVER attack speed!
  const intervalMs = Math.max(850, calcAttackIntervalMs(lead));

  const evaluatedMoves = moves.map((move) => {
    const typeBonus = synergy.typeMoveBonuses[move.type] ?? 0;
    const accMult = move.acc === 0 || move.acc >= 100 ? 1 : Math.max(0.5, move.acc / 100);
    const critMult = critExpectation(move.highCrit);
    let weightedRawDmg = 0;
    let weightedEffDmg = 0;
    let weightedEff = 0;
    for (const { sp, weight, wildHp } of wild.spawnSpecies) {
      const rawHit = calcMoveDamage(lead, move, sp.types, typeBonus, trainerLv) * globalDmgMult * critMult;
      const eff = pokehuntTypeMult(move.type, sp.types);
      weightedRawDmg += rawHit * accMult * weight;
      weightedEffDmg += applyOverkill(rawHit, wildHp) * accMult * weight;
      weightedEff += eff * weight;
    }
    const perTargetDmg = weightedRawDmg;
    const avgTargetsHit =
      move.targets === 1
        ? 1
        : Math.min(move.targets, Math.max(1, packAvg * (move.targets === 8 ? 0.68 : 0.82)));
    const totalCastDmg = weightedEffDmg * avgTargetsHit;
    const cdMs = Math.max(intervalMs, move.cdSec * 1000);
    return {
      move,
      perTargetDmg,
      avgTargetsHit,
      totalCastDmg,
      cdMs,
      weightedEff,
      isStab: leadSp.types.includes(move.type),
    };
  });

  const nonTackle = evaluatedMoves
    .filter((m) => m.move.id !== "tackle")
    .sort((a, b) => b.totalCastDmg - a.totalCastDmg);
  const tackle = evaluatedMoves.find((m) => m.move.id === "tackle");
  const ordered = tackle ? [...nonTackle, tackle] : nonTackle;

  // 60-second combat rotation simulation
  const simMs = 60_000;
  const readyAt = new Array(ordered.length).fill(0);
  let totalDamage60s = 0;
  for (let t = 0; t < simMs; t += intervalMs) {
    let picked = -1;
    for (let i = 0; i < ordered.length; i++) {
      if (readyAt[i] <= t) {
        picked = i;
        break;
      }
    }
    if (picked >= 0) {
      totalDamage60s += ordered[picked].totalCastDmg;
      readyAt[picked] = t + ordered[picked].cdMs;
    }
  }

  const effectiveDps = Math.max(1, totalDamage60s / 60);

  // Incoming damage & Survivability (now includes active `cura` passive & `fantasma` wall-pierce!)
  let avgIncomingTypeMult = 0;
  for (const { sp, weight } of wild.spawnSpecies) {
    const worstEnemyType = Math.max(...sp.types.map((t) => pokehuntTypeMult(t, leadSp.types)));
    avgIncomingTypeMult += worstEnemyType * weight;
  }
  const leadHp = calcHuntHp(lead, trainerLv);
  const leadMit = calcDefMitigation(lead, trainerLv);
  const duroMult = Math.max(0.5, 1 - synergy.totalDefenseBonus);
  const dodgeMult = Math.max(0.75, 1 - synergy.totalDodgeBonus);
  const incomingDps =
    (wild.avgWildAtk * Math.min(packAvg, 5) * avgIncomingTypeMult * combatScale * (1 - leadMit) * duroMult * dodgeMult) /
    2.1;

  const ownCura = synergy.leadPassive?.k === "cura" ? synergy.leadPassive.v / 100 : 0;
  const sustainDps =
    effectiveDps * (synergy.totalDrainBonus * 0.25) +
    leadHp * (0.015 + ownCura * 0.35 + synergy.totalRegenBonus * 0.025 + tree.cura * 0.4);

  const netDrainDps = Math.max(0, incomingDps - sustainDps);
  const survivalSec = netDrainDps > 0.1 ? leadHp / netDrainDps : 9999;

  // Anchor kill speed to PokéHunt's official Xo server benchmark
  // Exact PokéHunt `veloz` passive: "your trainer walks {n}% faster" -> applies 100% to walkSecPerKill!
  const ghostWalkBoost = synergy.leadPassive?.k === "fantasma" ? 0.08 : 0; // Gengar hits through walls -> less pathing!
  const walkSpeedBonus = synergy.totalSpeedBonus + ghostWalkBoost;
  let walkSecPerKill: number;
  let fightSecPerKill: number;
  let respawnCapped = false;

  if (liveHunt.bench && liveHunt.bench.kills[0] > 0) {
    // Smooth, unclamped dpsRatio + hunt-specific walk & respawn floor from Xo [+0, +15]!
    const dpsRatio = Math.max(0.28, effectiveDps / wild.baselineDps);
    walkSecPerKill = wild.walkSecBase / (1 + walkSpeedBonus);
    const scalableSec = wild.combatScalableSec / dpsRatio;
    fightSecPerKill = wild.combatFloorSec + scalableSec;
    respawnCapped = scalableSec <= (walkSecPerKill + wild.combatFloorSec) * 0.35;
  } else {
    const packTotalHp = wild.avgWildHp * packAvg;
    const fightSecPerPack = Math.max(intervalMs / 1000, packTotalHp / effectiveDps);
    fightSecPerKill = fightSecPerPack / packAvg;
    const walkSecPerPack = (6.8 / (1 + walkSpeedBonus)) * (0.85 + 0.03 * Math.min(10, packAvg));
    walkSecPerKill = walkSecPerPack / packAvg;
    respawnCapped = fightSecPerKill <= walkSecPerKill * 0.35;
  }

  // Smooth Risk Model (respects survivalSec, pack size, effective level delta, and Xo danger!)
  const lvDiff = liveHunt.calcLv - effLeadLv; // positive when underleveled
  const overLv = effLeadLv - liveHunt.calcLv; // positive when overleveled (matches PokéHunt $o)
  const fightSecPerPack = fightSecPerKill * packAvg;
  const xoDanger = liveHunt.bench
    ? overLv >= 15
      ? liveHunt.bench.risk[2]
      : overLv >= 6
        ? Math.max(liveHunt.bench.risk[1], liveHunt.bench.risk[2])
        : overLv >= 0
          ? Math.max(liveHunt.bench.risk[0], liveHunt.bench.risk[1], liveHunt.bench.risk[2])
          : 0
    : 0;

  let riskScore = 0;
  if (survivalSec < fightSecPerPack * 1.2 || (lvDiff >= 8 && survivalSec < fightSecPerPack * 4)) {
    riskScore = 82;
  } else if (
    survivalSec < fightSecPerPack * 2.5 ||
    lvDiff >= 4 ||
    (lvDiff >= 3 && packAvg >= 8 && survivalSec < fightSecPerPack * 6) ||
    xoDanger > 30
  ) {
    riskScore = 48;
  } else {
    riskScore = Math.max(
      5,
      Math.min(28, Math.round((fightSecPerPack / Math.max(1, survivalSec)) * 55 + Math.max(0, lvDiff) * 5))
    );
  }

  const risk: RiskLevel = riskScore >= 65 ? "alto" : riskScore >= 35 ? "médio" : "baixo";

  const downtimeMult = risk === "alto" ? 0.75 : risk === "médio" ? 0.9 : 1.0;
  const secPerKill = (walkSecPerKill + fightSecPerKill) / downtimeMult;
  const killsPerHour = 3600 / secPerKill;

  // Optional personal browser-local calibration multiplier learned from real >=3m sessions on this hunt
  const cal = player.source === "live" ? getHuntCalibration(liveHunt.id) : null;
  const calFactor = cal?.factor ?? 1;

  // Raw XP/h (before trainer bonuses, WITH level-difference scaling)
  const trainerLvXpMult = calcXpLevelMult(liveHunt.calcLv, trainerLv);
  const monLvXpMult = calcXpLevelMult(liveHunt.calcLv, lead.lv);
  const rawXpPerHour = killsPerHour * wild.xpPerKillBase * trainerLvXpMult * calFactor;

  // Exact PokéHunt XP bonus stack (`kh(n, o)` in chunk-game.js):
  // Server bonus = Bestiary + Scroll + Guild + Premium + Level (additive!), multiplied by Tree + Team Passive XP
  const premiumPct = player.premiumBonusPercent ?? (player.premium ? 50 : 0);
  const scrollPct = player.scrollBonusPercent ?? (player.xpScrollActive ? 50 : 0);
  const guildPct = player.guildBonusPercent ?? 0;
  const levelPct = player.levelBonusPercent ?? 0;
  const bestiaryPct = player.bestiaryBonusPercent ?? 0;
  const hudTotalPct = player.hudXpBonusPercent ?? 0;
  const serverBonusPct = Math.max(
    premiumPct + scrollPct + guildPct + levelPct + bestiaryPct,
    hudTotalPct
  );

  const xpBonusMult = (1 + serverBonusPct / 100) * (1 + tree.xp + synergy.totalXpBonus);

  // Exact PokéHunt Type of the Day (+25% Pokémon XP ONLY — trainer XP stays the same!)
  const dayTypes = getDayTypes();
  const monDayTypeMult = leadSp.types.some((t) => dayTypes.includes(t)) ? 1.25 : 1.0;

  const trainerXpPerHour = rawXpPerHour * xpBonusMult;
  const pokemonXpPerHour =
    killsPerHour * wild.xpPerKillBase * monLvXpMult * xpBonusMult * monDayTypeMult * calFactor;

  // Optimal Move Priority & Conditions (gr)
  const bestSingleTargetDmg = Math.max(...ordered.map((m) => m.perTargetDmg), 1);
  const moveRecommendations: MoveRecommendation[] = ordered.map((m, idx) => {
    const needsMultiCond =
      m.move.targets >= 8 && m.perTargetDmg < bestSingleTargetDmg * 0.78 && packAvg >= 3;
    const suggestedRule: MoveRule = needsMultiCond
      ? { id: m.move.id, se: [{ se: "alvos", op: ">=", v: 2 }] }
      : { id: m.move.id };

    const conditionLabel =
      m.move.id === "tackle"
        ? "Fallback quando outros em recarga"
        : needsMultiCond
          ? "Usar se alvos ≥ 2 (AoE em bando)"
          : m.move.targets >= 8
            ? `Prioridade #${idx + 1} · Área (${m.move.targets} alvos)`
            : m.move.targets === 3
              ? `Prioridade #${idx + 1} · Médio (3 alvos)`
              : `Prioridade #${idx + 1} · Alvo único`;

    return {
      move: m.move,
      avgDamagePerHit: Math.round(m.perTargetDmg),
      avgTargetsHit: Math.round(m.avgTargetsHit * 10) / 10,
      effectiveDps: Math.round(m.totalCastDmg / (m.cdMs / 1000)),
      typeMult: Math.round(m.weightedEff * 100) / 100,
      isStab: m.isStab,
      suggestedRule,
      conditionLabel,
      priority: idx + 1,
    };
  });

  return {
    trainerXpPerHour: Math.round(trainerXpPerHour),
    rawXpPerHour: Math.round(rawXpPerHour),
    pokemonXpPerHour: Math.round(pokemonXpPerHour),
    killsPerHour: Math.round(killsPerHour),
    secPerKill: Math.round(secPerKill * 10) / 10,
    walkSecPerKill: Math.round(walkSecPerKill * 10) / 10,
    fightSecPerKill: Math.round(fightSecPerKill * 10) / 10,
    risk,
    riskScore,
    respawnCapped,
    effectiveDps: Math.round(effectiveDps),
    moveRecommendations,
  };
}

function scoreSim(sim: SimCoreOutput, goal: OptimizeGoal): number {
  const riskPenalty =
    goal === "safe"
      ? sim.risk === "alto"
        ? 0.2
        : sim.risk === "médio"
          ? 0.45
          : 1
      : sim.risk === "alto"
        ? 0.35
        : sim.risk === "médio"
          ? 0.68
          : 1;

  if (goal === "pokemon_xp") return sim.pokemonXpPerHour * riskPenalty;
  if (goal === "kills") return sim.killsPerHour * riskPenalty;
  return sim.trainerXpPerHour * riskPenalty;
}

function tierRankNum(mon: PokeMon): number {
  const t = tierOf(mon);
  return t === "S" ? 4 : t === "A" ? 3 : t === "B" ? 2 : t === "C" ? 1 : 0;
}

function benchQualityTieBreaker(mon: PokeMon, trainerLevel: number): number {
  const evos = getLiveEvolutions(mon.sp);
  const lvRatio = Math.min(1, mon.lv / Math.max(1, trainerLevel));
  const evoBonus = evos.length === 0 ? 1 : 0;
  return lvRatio * 10 + evoBonus * 3 + tierRankNum(mon) * 1.5 + (mon.fu ?? 0) * 0.5;
}

function getBenchUpgradeHint(mon: PokeMon, trainerLevel: number): string | null {
  const sp = getSpecies(mon.sp);
  const evos = getLiveEvolutions(mon.sp);
  if (evos.length === 0) return null;
  const evo = evos[0];
  const target = SPECIES_MAP.get(evo.to);
  if (!target) return null;

  const curVal = sp.passive?.v ?? 0;
  const nextVal = target.passive?.v ?? 0;
  if (nextVal <= curVal) return null;

  const deltaBenchPct = Math.round((nextVal - curVal) * 0.5 * 10) / 10;
  const reqLv = evo.level ?? mon.lv;
  const candies = Math.max(0, reqLv - mon.lv);
  const tokenNote = evo.original === "trade" ? " + Token" : "";
  if (candies === 0) {
    return `✨ Evoluir → ${target.name}${tokenNote} (+${deltaBenchPct}% banco)`;
  }
  if (reqLv <= trainerLevel) {
    return `🍬 +${candies} candy → ${target.name}${tokenNote} (+${deltaBenchPct}% banco)`;
  }
  return `Evolui Nv ${reqLv} → ${target.name}`;
}

// Strict UNIQUE-SPECIES bench candidate pruning (NEVER duplicates species, preserves lead-type & counter-type synergies!)
function pruneBenchPool(
  lead: PokeMon,
  allPokemon: PokeMon[],
  trainerLevel: number,
  benchPolicy: BenchPolicy,
  huntWeakTypes: string[] = []
): PokeMon[] {
  const bestBySpecies = new Map<string, PokeMon>();
  for (const m of allPokemon) {
    if (m.uid === lead.uid || m.sp === lead.sp) continue;
    const prev = bestBySpecies.get(m.sp);
    const mEffLv = effectiveLevelOf(m, trainerLevel);
    const prevEffLv = prev ? effectiveLevelOf(prev, trainerLevel) : -1;
    if (
      !prev ||
      mEffLv > prevEffLv ||
      (mEffLv === prevEffLv && tierRankNum(m) > tierRankNum(prev)) ||
      (mEffLv === prevEffLv && tierRankNum(m) === tierRankNum(prev) && (m.fu ?? 0) > (prev.fu ?? 0))
    ) {
      bestBySpecies.set(m.sp, m);
    }
  }

  let uniqueSpecies = [...bestBySpecies.values()];
  if (uniqueSpecies.length <= 5) return uniqueSpecies;

  if (benchPolicy === "high_level") {
    const strict10 = uniqueSpecies.filter((m) => m.lv >= Math.max(1, trainerLevel - 10));
    const strict16 = uniqueSpecies.filter((m) => m.lv >= Math.max(1, trainerLevel - 16));
    if (strict10.length >= 6) {
      uniqueSpecies = strict10;
    } else if (strict16.length >= 5) {
      uniqueSpecies = strict16;
    } else {
      uniqueSpecies = [...uniqueSpecies]
        .sort((a, b) => b.lv - a.lv || tierRankNum(b) - tierRankNum(a))
        .slice(0, Math.max(8, strict16.length));
    }
  }

  if (uniqueSpecies.length <= 28) return uniqueSpecies;

  const picked = new Map<string, PokeMon>();
  const add = (m: PokeMon | undefined) => {
    if (m && !picked.has(m.sp)) picked.set(m.sp, m);
  };

  const passivePriority = (m: PokeMon): number => {
    const sp = getSpecies(m.sp);
    const p = sp.passive;
    let score = 0;
    if (p) {
      const w =
        p.k === "xp"
          ? 16
          : p.k === "forca"
            ? 10
            : p.k === "critico" || p.k === "veloz"
              ? 8
              : p.k === "duro" || p.k === "drena"
                ? 5
                : 2;
      score += p.v * w;
    }
    // Dual-type Kanto bridges (Exeggutor, Charizard, Gyarados, Starmie, etc.) get priority!
    if (sp.dex <= 151 && sp.types.length === 2) score += 18;
    return score;
  };

  // 1. Lead's own types & hunt counter types FIRST (keep up to 5 bench mons of lead types so 6× Mono-Type +15% dmg is ALWAYS reachable!)
  const leadTypes = getSpecies(lead.sp).types;
  const priorityTypes = Array.from(new Set([...leadTypes, ...huntWeakTypes.slice(0, 3)]));
  for (const t of priorityTypes) {
    const sameType = uniqueSpecies
      .filter((m) => getSpecies(m.sp).types.includes(t))
      .sort(
        (a, b) =>
          passivePriority(b) - passivePriority(a) ||
          benchQualityTieBreaker(b, trainerLevel) - benchQualityTieBreaker(a, trainerLevel)
      );
    const keepCount = leadTypes.includes(t) ? 5 : 4;
    for (const m of sameType.slice(0, keepCount)) add(m);
  }

  // 2. ALL unique XP passive holders + up to 5 Psychic types (allows 6x Psychic!)
  const xpHolders = uniqueSpecies
    .filter((m) => getSpecies(m.sp).passive?.k === "xp")
    .sort((a, b) => (getSpecies(b.sp).passive?.v ?? 0) - (getSpecies(a.sp).passive?.v ?? 0) || b.lv - a.lv);
  for (const m of xpHolders.slice(0, 5)) add(m);

  const psychics = uniqueSpecies
    .filter((m) => getSpecies(m.sp).types.includes("psychic"))
    .sort((a, b) => passivePriority(b) - passivePriority(a) || b.lv - a.lv);
  for (const m of psychics.slice(0, 5)) add(m);

  // 3. Top 2 unique evo lines for each combat passive
  for (const stat of ["forca", "critico", "veloz", "duro", "drena"] as const) {
    const seenRoots = new Set<string>();
    const byStat = uniqueSpecies
      .filter((m) => getSpecies(m.sp).passive?.k === stat)
      .sort((a, b) => (getSpecies(b.sp).passive?.v ?? 0) - (getSpecies(a.sp).passive?.v ?? 0) || b.lv - a.lv);
    let count = 0;
    for (const m of byStat) {
      const r = evoRoot(m.sp);
      if (seenRoots.has(r)) continue;
      seenRoots.add(r);
      add(m);
      if (++count >= 2) break;
    }
  }

  // 4. Gen-1 combo enablers for ALL 6 combos (including Ghost x3, Flying x3, Rock+Ground!)
  const gen1 = uniqueSpecies.filter((m) => getSpecies(m.sp).dex <= 151);
  for (const t of ["fire", "water", "grass", "electric", "psychic", "ghost", "flying", "rock", "ground"]) {
    const matches = gen1
      .filter((m) => getSpecies(m.sp).types.includes(t))
      .sort(
        (a, b) =>
          passivePriority(b) - passivePriority(a) ||
          benchQualityTieBreaker(b, trainerLevel) - benchQualityTieBreaker(a, trainerLevel)
      );
    add(matches[0]);
    if (["electric", "psychic", "ghost", "flying"].includes(t)) add(matches[1]);
    if (["ghost", "flying"].includes(t)) add(matches[2]);
  }

  return [...picked.values()].slice(0, 36);
}

// Fast bench optimizer with ALL 6 Gen-1 combo seeds + XP Stack seed + 1-swap refinement!
export function optimizeBenchForHunt(
  hunt: HuntData,
  lead: PokeMon,
  allPokemon: PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal,
  benchPolicy: BenchPolicy = "max_xp"
): PokeMon[] {
  const liveHunt = resolveLiveHunt(hunt, player);
  const wild = getCachedHuntStats(liveHunt);
  const pool = pruneBenchPool(lead, allPokemon, player.trainerLevel, benchPolicy, wild.weakTypes);
  if (pool.length <= 5) return pool;

  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const leadSp = getSpecies(lead.sp);
  const leadTypes = new Set(leadSp.types);
  const isLeadGen1 = leadSp.dex <= 151;

  const comboSeeds: PokeMon[][] = [[]];
  const gen1Pool = pool.filter((m) => getSpecies(m.sp).dex <= 151 && m.sp !== lead.sp);

  // Seed 0: Mono-Type & Super-Effective Type Synergy (2× / 4× / 6× = +5% / +10% / +15% move dmg + Tier 1/2/3 type perk!)
  // ALWAYS seeds lead's own types (even on neutral hunts!) AND hunt counter types so 6× Mono-Type (e.g. 6× Electric = +15% dmg + 6% crit) competes head-to-head!
  const superEffTypes = wild.weakTypes.filter(
    (t) => leadTypes.has(t) || getPokemonMoves(lead).some((mv) => mv.type === t)
  );
  const monoCandidateTypes = Array.from(new Set([...superEffTypes, ...leadSp.types])).slice(0, 3);
  for (const mType of monoCandidateTypes) {
    const typeMatches = pool
      .filter((m) => getSpecies(m.sp).types.includes(mType))
      .sort((a, b) => {
        const pa = getSpecies(a.sp).passive;
        const pb = getSpecies(b.sp).passive;
        const sa =
          pa && ["xp", "forca", "critico", "veloz"].includes(pa.k)
            ? pa.v * (pa.k === "xp" ? 2.5 : 1.2)
            : 0;
        const sb =
          pb && ["xp", "forca", "critico", "veloz"].includes(pb.k)
            ? pb.v * (pb.k === "xp" ? 2.5 : 1.2)
            : 0;
        return (
          sb - sa ||
          benchQualityTieBreaker(b, player.trainerLevel) -
            benchQualityTieBreaker(a, player.trainerLevel)
        );
      });
    const hasLead = leadTypes.has(mType) ? 1 : 0;
    for (const targetCount of [2, 4, 6]) {
      const need = Math.max(0, targetCount - hasLead);
      if (need > 0 && need <= 5 && typeMatches.length >= need) {
        comboSeeds.push(typeMatches.slice(0, need));
      }
    }
  }

  const pickBestOfType = (t: string, exclude: Set<string>) =>
    gen1Pool
      .filter((m) => !exclude.has(m.sp) && getSpecies(m.sp).types.includes(t))
      .sort((a, b) => {
        const spA = getSpecies(a.sp);
        const spB = getSpecies(b.sp);
        const pa = spA.passive;
        const pb = spB.passive;
        const sa =
          (pa && ["xp", "forca", "critico", "veloz"].includes(pa.k) ? pa.v * (pa.k === "xp" ? 2.5 : 1) : 0) +
          (spA.types.length === 2 ? 4 : 0);
        const sb =
          (pb && ["xp", "forca", "critico", "veloz"].includes(pb.k) ? pb.v * (pb.k === "xp" ? 2.5 : 1) : 0) +
          (spB.types.length === 2 ? 4 : 0);
        return (
          sb - sa ||
          benchQualityTieBreaker(b, player.trainerLevel) - benchQualityTieBreaker(a, player.trainerLevel)
        );
      })[0];

  // Seed 1: Pure XP Stack (Alakazam / Kadabra / Exeggutor / Starmie / Ditto + Psychic 2x/4x/6x synergy!)
  const psychicMatches = pool
    .filter((m) => getSpecies(m.sp).types.includes("psychic"))
    .sort((a, b) => {
      const pa = getSpecies(a.sp).passive;
      const pb = getSpecies(b.sp).passive;
      const sa = pa?.k === "xp" ? pa.v * 4 : pa && ["forca", "critico", "veloz"].includes(pa.k) ? pa.v : 0;
      const sb = pb?.k === "xp" ? pb.v * 4 : pb && ["forca", "critico", "veloz"].includes(pb.k) ? pb.v : 0;
      return sb - sa || benchQualityTieBreaker(b, player.trainerLevel) - benchQualityTieBreaker(a, player.trainerLevel);
    });
  const leadHasPsychic = leadTypes.has("psychic") ? 1 : 0;
  for (const targetPsychic of [2, 4, 6]) {
    const needPsy = Math.max(0, targetPsychic - leadHasPsychic);
    if (needPsy > 0 && needPsy <= 5 && psychicMatches.length >= needPsy) {
      comboSeeds.push(psychicMatches.slice(0, needPsy));
    }
  }
  const xpSeed = pool
    .filter(
      (m) =>
        getSpecies(m.sp).passive?.k === "xp" || getSpecies(m.sp).types.includes("psychic")
    )
    .sort((a, b) => {
      const pa = getSpecies(a.sp).passive?.k === "xp" ? (getSpecies(a.sp).passive?.v ?? 0) * 3 : 0;
      const pb = getSpecies(b.sp).passive?.k === "xp" ? (getSpecies(b.sp).passive?.v ?? 0) * 3 : 0;
      return pb - pa || benchQualityTieBreaker(b, player.trainerLevel) - benchQualityTieBreaker(a, player.trainerLevel);
    })
    .slice(0, 4);
  if (xpSeed.length >= 2) comboSeeds.push(xpSeed);

  // Hybrid Seed: 2x LeadType + 2x/4x Psychic XP (direct % XP + lead type dmg + Mente +6%!)
  for (const lType of leadSp.types) {
    if (lType === "psychic") continue;
    const partner = pool.find((m) => getSpecies(m.sp).types.includes(lType));
    if (partner && psychicMatches.length >= 2) {
      const psy2 = psychicMatches.filter((m) => m.sp !== partner.sp).slice(0, 2);
      if (psy2.length === 2) comboSeeds.push([partner, ...psy2]);
      const psy4 = psychicMatches.filter((m) => m.sp !== partner.sp).slice(0, 4);
      if (psy4.length === 4) comboSeeds.push([partner, ...psy4]);
    }
  }

  // Veloz Walk-Speed Seed (crushes overkill / respawn-capped hunts where walking time is the bottleneck!)
  const velozSeed = pool
    .filter((m) => {
      const sp = getSpecies(m.sp);
      return sp.passive?.k === "veloz" || sp.types.includes("normal") || sp.types.includes("flying");
    })
    .sort((a, b) => {
      const sa = getSpecies(a.sp).passive?.k === "veloz" ? (getSpecies(a.sp).passive?.v ?? 0) * 2 : 0;
      const sb = getSpecies(b.sp).passive?.k === "veloz" ? (getSpecies(b.sp).passive?.v ?? 0) * 2 : 0;
      return sb - sa || benchQualityTieBreaker(b, player.trainerLevel) - benchQualityTieBreaker(a, player.trainerLevel);
    })
    .slice(0, 4);
  if (velozSeed.length >= 2) comboSeeds.push(velozSeed);

  // Seed 2: Starter Trio (+10%)
  const needTrio = ["fire", "water", "grass"].filter((t) => !(isLeadGen1 && leadTypes.has(t)));
  let trioSeed: PokeMon[] = [];
  if (needTrio.length <= 3) {
    const trioPick: PokeMon[] = [];
    const ex = new Set<string>([lead.sp]);
    for (const t of needTrio) {
      const m = pickBestOfType(t, ex);
      if (m) {
        trioPick.push(m);
        ex.add(m.sp);
      }
    }
    if (trioPick.length === needTrio.length) {
      trioSeed = trioPick;
      comboSeeds.push(trioPick);
    }
  }

  // Helper to seed any single-type or multi-type combo & pair it with Trio
  const addComboSeed = (reqTypes: string[]) => {
    const pick: PokeMon[] = [];
    const ex = new Set<string>([lead.sp]);
    for (const t of reqTypes) {
      const m = pickBestOfType(t, ex);
      if (m) {
        pick.push(m);
        ex.add(m.sp);
      }
    }
    if (pick.length === reqTypes.length && pick.length > 0 && pick.length <= 5) {
      comboSeeds.push(pick);
      if (trioSeed.length > 0) {
        const combined = [...trioSeed];
        const usedSp = new Set(combined.map((m) => m.sp));
        for (const p of pick) {
          if (!usedSp.has(p.sp) && combined.length < 5) {
            combined.push(p);
            usedSp.add(p.sp);
          }
        }
        comboSeeds.push(combined);
      }
    }
  };

  // Seed 3: Electric (2x), Seed 4: Mind (2x Psychic), Seed 5: Rock & Ground, Seed 6: Haunting (3x Ghost), Seed 7: Sky (3x Flying)
  const needCount = (t: string, target: number) =>
    Math.max(0, target - (isLeadGen1 && leadTypes.has(t) ? 1 : 0));

  addComboSeed(Array(needCount("electric", 2)).fill("electric"));
  addComboSeed(Array(needCount("psychic", 2)).fill("psychic"));
  const rgNeed = ["rock", "ground"].filter((t) => !(isLeadGen1 && leadTypes.has(t)));
  if (rgNeed.length > 0) addComboSeed(rgNeed);
  addComboSeed(Array(needCount("ghost", 3)).fill("ghost"));
  addComboSeed(Array(needCount("flying", 3)).fill("flying"));

  let bestBench: PokeMon[] = [];
  let bestScore = -1;

  for (const seed of comboSeeds) {
    const cur = [...seed.slice(0, 5)];
    const curSpecies = new Set<string>([lead.sp, ...cur.map((m) => m.sp)]);

    while (cur.length < 5) {
      let bestCand: PokeMon | null = null;
      let bestCandScore = -1;
      for (const cand of pool) {
        if (curSpecies.has(cand.sp)) continue;
        const sim = simulateTeamOnHunt(hunt, [lead, ...cur, cand], 0, player, undefined, tree);
        // Subtle tie-breaker prefers high-level bench mons that ALSO counter this hunt's weaknesses!
        const candSp = getSpecies(cand.sp);
        const isCounterBackup = candSp.types.some((t) => wild.weakTypes.includes(t)) ? 1 : 0;
        const qBonus =
          1 + benchQualityTieBreaker(cand, player.trainerLevel) * 0.0005 + isCounterBackup * 0.002;
        const s = scoreSim(sim, goal) * qBonus;
        if (s > bestCandScore) {
          bestCandScore = s;
          bestCand = cand;
        }
      }
      if (!bestCand) break;
      cur.push(bestCand);
      curSpecies.add(bestCand.sp);
    }

    const finalSim = simulateTeamOnHunt(hunt, [lead, ...cur], 0, player, undefined, tree);
    const avgQuality =
      cur.reduce((acc, m) => acc + benchQualityTieBreaker(m, player.trainerLevel), 0) /
      Math.max(1, cur.length);
    const finalScore = scoreSim(finalSim, goal) * (1 + avgQuality * 0.0005);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestBench = cur;
    }
  }

  // Multi-pass 1-swap local refinement until convergence (escapes greedy local optima in <0.5ms!)
  if (bestBench.length === 5 && pool.length > 5) {
    const usedSp = new Set<string>([lead.sp, ...bestBench.map((m) => m.sp)]);
    for (let pass = 0; pass < 3; pass++) {
      let improved = false;
      for (let slot = 0; slot < 5; slot++) {
        const currentMon = bestBench[slot];
        let bestSwapCand: PokeMon | null = null;
        let bestSwapScore = bestScore * 1.001;
        for (const cand of pool) {
          if (usedSp.has(cand.sp)) continue;
          const trial = [...bestBench];
          trial[slot] = cand;
          const sim = simulateTeamOnHunt(hunt, [lead, ...trial], 0, player, undefined, tree);
          const avgQ =
            trial.reduce((acc, m) => acc + benchQualityTieBreaker(m, player.trainerLevel), 0) / 5;
          const s = scoreSim(sim, goal) * (1 + avgQ * 0.0005);
          if (s > bestSwapScore) {
            bestSwapScore = s;
            bestSwapCand = cand;
          }
        }
        if (bestSwapCand) {
          usedSp.delete(currentMon.sp);
          usedSp.add(bestSwapCand.sp);
          bestBench = bestBench.map((m, i) => (i === slot ? bestSwapCand! : m));
          bestScore = bestSwapScore;
          improved = true;
        }
      }
      if (!improved) break;
    }
  }

  return bestBench;
}

function explainBenchMember(
  fullParty: PokeMon[],
  benchIdxInParty: number,
  hunt: HuntData,
  player: PlayerState,
  fullXp: number,
  tree: ReturnType<typeof calcTrainerTreeBonuses>,
  spawnIds: string[],
  respawnCapped = false
): BenchContribution {
  const mon = fullParty[benchIdxInParty];
  const species = getSpecies(mon.sp);
  const withoutParty = fullParty.filter((_, idx) => idx !== benchIdxInParty);
  const simWithout = simulateTeamOnHunt(hunt, withoutParty, 0, player, undefined, tree);
  const upliftPct =
    simWithout.trainerXpPerHour > 0
      ? Math.round(((fullXp - simWithout.trainerXpPerHour) / simWithout.trainerXpPerHour) * 1000) / 10
      : 0;

  const synFull = evaluateTeamSynergies(fullParty, 0);
  const synWithout = evaluateTeamSynergies(withoutParty, 0);

  const reasons: string[] = [];
  const withoutComboIds = new Set(synWithout.combos.map((c) => c.id));
  for (const c of synFull.combos) {
    if (!withoutComboIds.has(c.id)) {
      reasons.push(`combo ${c.name}`);
    }
  }

  if (species.passive && species.passive.k !== "fantasma" && species.passive.k !== "cura") {
    const k = species.passive.k;
    const before = synWithout.benchPassives[k] ?? 0;
    const after = synFull.benchPassives[k] ?? 0;
    if (after > before + 0.0001) {
      reasons.push(PASSIVE_PT[k] ?? "passiva de banco");
    }
  }

  for (const t of species.types) {
    const before = synWithout.typeMoveBonuses[t] ?? 0;
    const after = synFull.typeMoveBonuses[t] ?? 0;
    const perk = DB.constants.typePerks[t];
    const perkGain = perk ? (synFull.typePerks[perk.k] ?? 0) - (synWithout.typePerks[perk.k] ?? 0) : 0;
    if (after > before + 0.0001 || perkGain > 0.0001) {
      reasons.push("sinergia de tipo");
      break;
    }
  }

  if (reasons.length === 0) {
    reasons.push(species.passive ? (PASSIVE_PT[species.passive.k] ?? "suporte") : "suporte de banco");
  }

  const contributesXpOrSpeed =
    synFull.totalXpBonus > synWithout.totalXpBonus + 0.0001 ||
    synFull.totalSpeedBonus > synWithout.totalSpeedBonus + 0.0001;
  const isRespawnCapped = respawnCapped && upliftPct <= 0.2 && !contributesXpOrSpeed;

  const reasonText = isRespawnCapped
    ? "sobra dano: aqui o time espera os selvagens renascerem (prefira XP ou Veloz)"
    : reasons.length === 1
      ? reasons[0]
      : `${reasons.slice(0, -1).join(", ")} e ${reasons[reasons.length - 1]}`;

  return {
    mon,
    species,
    tier: tierOf(mon),
    force: calcPokehuntForce(mon, spawnIds, undefined, player.trainerLevel),
    upliftPct: Math.max(0, upliftPct),
    reasons,
    reasonText,
    isLowLevel: mon.lv < Math.max(1, Math.min(100, player.trainerLevel) - 10),
    isRespawnCapped,
    upgradeHint: getBenchUpgradeHint(mon, Math.min(100, player.trainerLevel)),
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
  while (lv < effectiveCap && xpForPokemonLevel(growth, lv + 1) <= xpAfter1h) {
    lv++;
  }
  const baseCur = xpForPokemonLevel(growth, lv);
  const nextReq = Math.max(1, xpForPokemonLevel(growth, lv + 1) - baseCur);
  const frac = lv < effectiveCap ? (xpAfter1h - baseCur) / nextReq : 0;
  const gained = Math.round((lv + frac - lead.lv) * 10) / 10;

  return {
    leadIsCapped: false,
    leadLevelsPerHour: gained,
    headline: `+${gained.toFixed(1).replace(".", ",")} nv/h`,
    subtext: `chega ao Nv ${Math.min(effectiveCap, Math.floor(lead.lv + gained))} em 1h · ${effectiveCap - lead.lv} candies p/ teto`,
  };
}

function areMovesOutOfSync(lead: PokeMon, recs: MoveRecommendation[]): boolean {
  // PokéHunt's Et() ALWAYS strips "tackle" from mon.gr (tackle is implicit fallback)!
  const nonBasicRecs = recs.filter((r) => r.move.id !== "tackle");
  if (!lead.gr || lead.gr.length === 0) return nonBasicRecs.length > 0;
  if (lead.gr.length !== nonBasicRecs.length) return true;
  for (let i = 0; i < nonBasicRecs.length; i++) {
    const cur = lead.gr[i];
    const rec = nonBasicRecs[i].suggestedRule;
    if (!cur || cur.id !== rec.id || Boolean(cur.off)) return true;
    const curSe = JSON.stringify(cur.se ?? []);
    const recSe = JSON.stringify(rec.se ?? []);
    if (curSe !== recSe) return true;
  }
  return false;
}

export function buildHuntAnalysis(
  hunt: HuntData,
  lead: PokeMon,
  bench: PokeMon[],
  player: PlayerState
): HuntAnalysis {
  const liveHunt = resolveLiveHunt(hunt, player);
  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const wild = getCachedHuntStats(liveHunt);
  const fullParty = [lead, ...bench];
  const simFull = simulateTeamOnHunt(liveHunt, fullParty, 0, player, undefined, tree);
  const simSolo = simulateTeamOnHunt(liveHunt, [lead], 0, player, undefined, tree);

  const benchContributions = bench
    .map((_, i) =>
      explainBenchMember(
        fullParty,
        i + 1,
        liveHunt,
        player,
        simFull.trainerXpPerHour,
        tree,
        wild.spawnIds,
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
  const leadForce = calcPokehuntForce(lead, wild.spawnIds, undefined, player.trainerLevel);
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

  // Compute lead matchup summary against this hunt's weaknesses
  const bestNonTackleMove =
    simFull.moveRecommendations.find((r) => r.move.id !== "tackle") ??
    simFull.moveRecommendations[0];
  let leadBestMult = bestNonTackleMove?.typeMult ?? 1;
  let leadBestMoveType = bestNonTackleMove?.move.type ?? leadSpecies.types[0] ?? "normal";
  for (const r of simFull.moveRecommendations) {
    if (r.move.id !== "tackle" && r.typeMult > leadBestMult) {
      leadBestMult = r.typeMult;
      leadBestMoveType = r.move.type;
    }
  }
  let leadIncomingMult = 0;
  for (const { sp, weight } of wild.spawnSpecies) {
    const worstIn = Math.max(...sp.types.map((t) => pokehuntTypeMult(t, leadSpecies.types)));
    leadIncomingMult += worstIn * weight;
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
    wildLevelRange: wild.wildLevelRange,
    levelDelta: liveHunt.calcLv - player.trainerLevel,
    synergy: evaluateTeamSynergies(fullParty, 0),
    moveRecommendations: simFull.moveRecommendations,
    movesOutOfSync: areMovesOutOfSync(lead, simFull.moveRecommendations),
    weaknessSummary: {
      weakTypes: wild.weakTypes,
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

/**
 * Evaluates the player's EXACT current live team (active lead + current 5 bench) on their current hunt (or fallback hunt)
 * for the "Ver o meu de agora" side-by-side comparison mode!
 */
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

// Populate "Até quando ficar" forecast for any single HuntAnalysis (used by analyzeAllHunts & analyzeSingleHunt)
export function populateSingleForecast(
  item: HuntAnalysis,
  analyses: HuntAnalysis[],
  player: PlayerState
): HuntAnalysis {
  const bestNow = analyses[0] ?? item;
  const effTrainerLv = Math.min(100, player.trainerLevel);
  const horizon = Math.min(100, effTrainerLv + 15);
  const topPool = analyses.slice(0, 12);
  const dropStart = item.hunt.calcLv + 11;
  const zeroLv = item.hunt.calcLv + 20;
  const isBest = item.hunt.id === bestNow.hunt.id;
  const pctBehind =
    item.trainerXpPerHour > 0
      ? Math.round(((bestNow.trainerXpPerHour - item.trainerXpPerHour) / item.trainerXpPerHour) * 100)
      : 0;

  const comparePool = topPool.some((x) => x.hunt.id === item.hunt.id) ? topPool : [...topPool, item];
  let bestFrom: number | null = null;
  let bestUntil: number | null = null;

  for (let lv = effTrainerLv; lv <= horizon; lv++) {
    let topXpAtLv = -1;
    let topIdAtLv = "";
    for (const h of comparePool) {
      const multNow = calcXpLevelMult(h.hunt.calcLv, player.trainerLevel);
      const multFuture = calcXpLevelMult(h.hunt.calcLv, lv);
      const xpAtLv = multNow > 0 ? (h.trainerXpPerHour / multNow) * multFuture : 0;
      if (xpAtLv > topXpAtLv) {
        topXpAtLv = xpAtLv;
        topIdAtLv = h.hunt.id;
      }
    }
    if (topIdAtLv === item.hunt.id) {
      if (bestFrom === null) bestFrom = lv;
      bestUntil = lv;
    }
  }

  let summaryHeadline = "";
  let summaryDetail = "";

  if (isBest) {
    summaryHeadline =
      bestUntil && bestUntil >= horizon
        ? `Melhor caçada agora e segue no topo até pelo menos o nível ${horizon}.`
        : `Melhor caçada agora — compensa ficar até o nível ${bestUntil ?? player.trainerLevel}.`;
    summaryDetail = `Pelo nível dela (${item.hunt.calcLv}), a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  } else if (bestFrom === null) {
    summaryHeadline = `Não compensa em nenhum nível até o ${horizon}.`;
    summaryDetail = `Hoje ${bestNow.hunt.name}, com ${bestNow.leadSpecies.name} em campo, rende ${Math.max(1, pctBehind)}% a mais. Pelo nível dela, a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  } else {
    summaryHeadline = `Passa a compensar a partir do nível ${bestFrom}${bestUntil && bestUntil > bestFrom ? ` até o ${bestUntil}` : ""}.`;
    summaryDetail = `Hoje ${bestNow.hunt.name}, com ${bestNow.leadSpecies.name} em campo, rende ${Math.max(1, pctBehind)}% a mais. Pelo nível dela, a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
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

// On-demand single hunt full optimization (0ms click without recomputing all 239 hunts!)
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
    : selectDiverseCandidateLeads(allPokemon, liveHunt, player.trainerLevel);
  const tree = calcTrainerTreeBonuses(player.trainerTree);

  let bestLead = leads[0] ?? allPokemon[0];
  let bestScore = -1;
  for (const cand of leads) {
    const sim = simulateTeamOnHunt(hunt, [cand], 0, player, undefined, tree);
    const s = scoreSim(sim, goal);
    if (s > bestScore) {
      bestScore = s;
      bestLead = cand;
    }
  }
  const bench = optimizeBenchForHunt(hunt, bestLead, allPokemon, player, goal, benchPolicy);
  const ha = buildHuntAnalysis(hunt, bestLead, bench, player);
  return existingAnalyses && existingAnalyses.length > 0
    ? populateSingleForecast(ha, existingAnalyses, player)
    : ha;
}

// Type-aware, deduplicated candidate leads: ALWAYS tests top raw carries PLUS the strongest counter of EVERY type!
function selectDiverseCandidateLeads(
  allPokemon: PokeMon[],
  specificHunt?: HuntData,
  trainerLevel?: number
): PokeMon[] {
  const bestPerSpecies = new Map<string, { mon: PokeMon; score: number; sp: SpeciesData }>();
  for (const m of allPokemon) {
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

  // 1. Top 10 overall strongest carries
  for (const r of ranked.slice(0, 10)) add(r);

  // 2. Top #1 carry of EVERY elemental type (guarantees 2x super-effective counters for ALL 17 types!)
  const bestByType = new Map<string, { mon: PokeMon; score: number }>();
  for (const r of ranked) {
    for (const t of r.sp.types) {
      if (!bestByType.has(t)) bestByType.set(t, r);
    }
    // Also index non-STAB 2x move coverage on strong carries (e.g. Starmie/Alakazam/Snorlax)
    for (const mv of getPokemonMoves(r.mon)) {
      if (mv.id === "tackle") continue;
      if (!bestByType.has(mv.type)) bestByType.set(mv.type, r);
    }
  }
  for (const r of bestByType.values()) add(r);

  // 3. When inspecting a specific hunt, also include top 4 species that hit its exact weaknesses for 2x!
  if (specificHunt) {
    const wild = getCachedHuntStats(specificHunt);
    if (wild.weakTypes.length > 0) {
      const weakSet = new Set(wild.weakTypes);
      let added = 0;
      for (const r of ranked) {
        if (picked.has(r.mon.sp)) continue;
        const hitsWeak =
          r.sp.types.some((t) => weakSet.has(t)) ||
          getPokemonMoves(r.mon).some((mv) => mv.id !== "tackle" && weakSet.has(mv.type));
        if (hitsWeak) {
          add(r);
          if (++added >= 4) break;
        }
      }
    }
  }

  return [...picked.values()];
}

export function analyzeAllHunts(
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  includeAllHunts = false,
  benchPolicy: BenchPolicy = "high_level",
  forcedLeadUid?: number | null
): HuntAnalysis[] {
  const allPokemon = [...player.party, ...player.box];
  if (allPokemon.length === 0) return [];

  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const forcedMon =
    forcedLeadUid != null ? allPokemon.find((m) => m.uid === forcedLeadUid) ?? null : null;
  const candidateLeads = forcedMon
    ? [forcedMon]
    : selectDiverseCandidateLeads(allPokemon, undefined, player.trainerLevel);

  const effLv = Math.min(100, player.trainerLevel);
  const monEffLv = forcedMon ? effectiveLevelOf(forcedMon, player.trainerLevel) : effLv;
  const minHuntLv = Math.max(1, Math.min(effLv, monEffLv) - 19);
  const maxHuntLv = Math.max(effLv, monEffLv) + 12;
  const targetHunts = includeAllHunts
    ? DB.hunts
    : DB.hunts.filter((h) => {
        if (h.id === player.currentHuntId) return true;
        if (player.liveHuntOverrides?.[h.id]?.disabled) return false;
        if (h.calcLv < minHuntLv || h.calcLv > maxHuntLv) return false;
        const locked = getRequiredBadgeForHunt(
          h.listLv,
          player.badgeIds,
          player.badges,
          player.source === "live"
        );
        return locked === null;
      });

  // Pass 1: Fast solo scoring to pick top 2 leads per hunt
  const prelim: { hunt: HuntData; topLeads: PokeMon[]; soloScore: number }[] = [];
  for (const hunt of targetHunts) {
    let lead1 = candidateLeads[0];
    let score1 = -1;
    let lead2: PokeMon | null = null;
    let score2 = -1;

    for (const cand of candidateLeads) {
      const sim = simulateTeamOnHunt(hunt, [cand], 0, player, undefined, tree);
      const s = scoreSim(sim, goal);
      if (s > score1) {
        score2 = score1;
        lead2 = lead1;
        score1 = s;
        lead1 = cand;
      } else if (s > score2) {
        score2 = s;
        lead2 = cand;
      }
    }
    prelim.push({
      hunt,
      topLeads: lead2 ? [lead1, lead2] : [lead1],
      soloScore: score1,
    });
  }

  prelim.sort((a, b) => b.soloScore - a.soloScore);

  // Pass 2: Full bench optimization on top 18 hunts + current hunt (testing top 2 leads on top 8 hunts!)
  const cachedBenchByLead = new Map<number, PokeMon[]>();
  const mustFullOptimize = new Set<string>(prelim.slice(0, 18).map((p) => p.hunt.id));
  const dualLeadCheck = new Set<string>(prelim.slice(0, 8).map((p) => p.hunt.id));
  if (player.currentHuntId) mustFullOptimize.add(player.currentHuntId);

  const analyses: HuntAnalysis[] = [];
  for (const { hunt, topLeads } of prelim) {
    const leadsToTry = dualLeadCheck.has(hunt.id) ? topLeads : [topLeads[0]];
    let winner: HuntAnalysis | null = null;
    let winnerScore = -1;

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
      const ha = buildHuntAnalysis(hunt, lead, bench, player);
      const rPen =
        goal === "safe"
          ? ha.risk === "alto"
            ? 0.2
            : ha.risk === "médio"
              ? 0.45
              : 1
          : ha.risk === "alto"
            ? 0.35
            : ha.risk === "médio"
              ? 0.68
              : 1;
      const sc =
        (goal === "pokemon_xp"
          ? ha.pokemonXpPerHour
          : goal === "kills"
            ? ha.killsPerHour
            : ha.trainerXpPerHour) * rPen;
      if (sc > winnerScore) {
        winnerScore = sc;
        winner = ha;
      }
    }
    if (winner) analyses.push(winner);
  }

  analyses.sort((a, b) => {
    const score = (x: HuntAnalysis) => {
      const rPen =
        goal === "safe"
          ? x.risk === "alto"
            ? 0.2
            : x.risk === "médio"
              ? 0.45
              : 1
          : x.risk === "alto"
            ? 0.35
            : x.risk === "médio"
              ? 0.68
              : 1;
      if (goal === "pokemon_xp") return x.pokemonXpPerHour * rPen;
      if (goal === "kills") return x.killsPerHour * rPen;
      return x.trainerXpPerHour * rPen;
    };
    return score(b) - score(a);
  });

  // Populate accurate "Até quando ficar" forecast (tracking BOTH bestFromLevel and bestUntilLevel!)
  if (analyses.length > 0) {
    for (const item of analyses) {
      populateSingleForecast(item, analyses, player);
    }
  }

  return analyses;
}
