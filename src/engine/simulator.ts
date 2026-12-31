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
  calcWildAttackIntervalMs,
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
  walkStepActive: boolean;
  walkSecBetweenPacks: number;
  lapTimeSec: number;
  respawnSec: number;
  fightSecPerPack: number;
  bossSecPerPack: number;
  walkStepMult: number;
  xpPerKillEff: number;
  packAvg: number;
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
  baseWalkSecPerPack: number;
  packsPerLap: number;
  respawnSec: number;
  measuredInGame: boolean;
  spawnSpecies: { sp: SpeciesData; weight: number; wildHp: number }[];
  spawnIds: string[];
  weakTypes: string[]; // attack types with >= 1.65x weighted effectiveness against this hunt
}

// Official V0.57 glowing spots average XP boost ("pontos que acendem: 8% a 12% de XP a mais")
const GLOWING_SPOTS_XP_MULT = 1.09;

// Real-game measured fast-step walking seconds between packs (V0.57, 36 sessions / 6h12m)
export const MEASURED_V057_WALK_SEC: Record<string, number> = {
  "bonelord-hunt": 7.93, // Silph Co. 3F (275 min)
  "cyclops-hunt": 8.50, // Pokémon Mansion 2F (19 min)
  "green-djinn-hunt-folhas": 7.24, // Route 7 no outono (14 min)
  "swampling-hunt-folhas": 21.64, // Route 6 no outono (5 min)
  "blue-djinn-hunt-noite": 11.27, // Sevault Canyon à noite (4 min)
  "yalahar-elf-hunt": 13.33, // Route 25 (4 min)
  "scarab-hunt-folhas": 8.54, // Safari Zone North no outono (16 min)
  "tortoise-hunt-aurora": 14.53, // Treasure Beach ao amanhecer (4 min)
  "amazon-hunt-folhas": 7.93, // Five Isle Meadow no outono (5 min)
  "orc-hunt-nevoa": 15.21, // Route 4 na névoa (3 min)
  "gloom-ghost-wolf-hunt": 11.20, // Route 24 (4 min)
  "scarab-hunt": 12.21, // Safari Zone North (6 min)
  "mutated-human-hunt": 13.93, // Seafoam Islands B1F (3 min)
  "minotaur-hunt-nevoa": 13.72, // Safari Zone na névoa (3 min)
};

export function isHuntMeasuredInGame(huntId: string): boolean {
  return huntId in MEASURED_V057_WALK_SEC;
}

// Exact PokéHunt wild damage multiplier curve (`Ki` in chunk-ROYBPCOJ.js)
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

// Official V0.57 wild HP multiplier curve (`Ii` in chunk-ROYBPCOJ.js)
const WILD_HP_CURVE: [number, number][] = [
  [10, 11.2],
  [15, 10.67],
  [20, 10.6],
  [25, 10.69],
  [29, 7.78],
  [35, 8.02],
  [40, 10.46],
  [44, 8.59],
  [45, 6.6],
  [50, 6.5],
  [60, 7.63],
  [70, 8.88],
  [80, 10.12],
  [90, 7.87],
  [100, 11.2],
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
    KANTO_REF_SPECIES.reduce((a, s) => a + calcWildAttackIntervalMs(s.spe), 0) /
    Math.max(1, KANTO_REF_SPECIES.length),
};

// Exact PokéHunt V0.57 wild HP (`Sk()` * `Ia(Ii, huntCalcLv)`)
function calcExactWildHp(spId: string, wildLv: number, huntCalcLv: number): number {
  const sp = getSpecies(spId);
  const o = Math.min(wildLv, 45) / 45;
  const s = wildLv <= 100 ? wildLv : 100 + (wildLv - 100) / 2;
  const l = (Math.floor((2 * AVG_KANTO.hp * s) / 100) + s + 10) * 6;
  const d = calcWildAttackIntervalMs(sp.spe);
  const c = sp.hp / AVG_KANTO.hp;
  const p = (Math.max(sp.atk, sp.spa) / AVG_KANTO.top) * (AVG_KANTO.intervalMs / d);
  const b = Math.sqrt(Math.max(0.01, c * p));
  const v = Math.pow(Math.max(0.01, c / b), 0.5);
  const baseHp = Math.max(1, Math.round(l * o * v));
  return Math.max(20, Math.round(baseHp * interpCurve(WILD_HP_CURVE, huntCalcLv)));
}

/**
 * Exact PokéHunt trainer walk-speed step function ("O treinador anda em degraus"):
 * - 0%–2% team walk speed: walks ~21% slower between packs (`1.21×`)
 * - >= 3% team walk speed (e.g. 2 Flying, 2 Normal, or 1 Arcanine/Dodrio/Pidgeot/Dugtrio/Fearow/Jolteon/Rapidash/Aerodactyl):
 *   snaps into fast walk (`1.00×`); stacking up to 25% barely changes speed further (~3.5% max extra).
 */
export function calcWalkStepMult(
  teamWalkBonus: number,
  hasGhostLead = false
): { mult: number; fastStep: boolean } {
  const ghost = hasGhostLead ? 0.05 : 0;
  if (teamWalkBonus < 0.025) {
    const slow = 1.21 - teamWalkBonus * 1.2;
    return { mult: slow * (1 - ghost), fastStep: false };
  }
  const extra = Math.min(0.035, Math.max(0, teamWalkBonus - 0.03) * 0.14);
  return { mult: (1.0 - extra) * (1 - ghost), fastStep: true };
}

// 10-species balanced Kanto reference squad for back-solving per-map walkSec from V0.57 `vt`
const BASELINE_REF_ROSTER = [
  "charizard",
  "blastoise",
  "venusaur",
  "raichu",
  "pidgeot",
  "nidoking",
  "alakazam",
  "machamp",
  "gyarados",
  "arcanine",
];

// Hit-by-hit pack simulation core (exact V0.57 rules: fixed dmg, crit doubles, 1st AoE cast hits fewer,
// averaged over 1.00x & 0.97x damage, plus 1/22 Alpha 2.5x HP and 1/300 Hunt Boss 6.5x HP!)
interface MoveSimSpec {
  id: string;
  perTarget: number;
  targets: number;
  cdSec: number;
  isTackle: boolean;
}

function runPackKillSec(
  hpArray: number[],
  nonTackle: MoveSimSpec[],
  tackle: MoveSimSpec | undefined,
  intervalSec: number,
  dmgScale: number,
  spreadFirstCast: boolean
): number {
  const hps = [...hpArray];
  const readyAt = new Array(nonTackle.length).fill(0);
  let t = 0;
  let castNum = 0;
  while (t < 120) {
    const alive: number[] = [];
    for (let i = 0; i < hps.length; i++) {
      if (hps[i] > 0) alive.push(i);
    }
    if (alive.length === 0) break;

    let bestI = -1;
    let bestScore = -1;
    for (let i = 0; i < nonTackle.length; i++) {
      if (readyAt[i] > t + 1e-6) continue;
      const m = nonTackle[i];
      const hits =
        m.targets === 1
          ? 1
          : spreadFirstCast && castNum === 0
            ? Math.max(
                1,
                Math.min(m.targets, Math.round(alive.length * (m.targets === 8 ? 0.62 : 0.72)))
              )
            : Math.min(m.targets, alive.length);
      const total = m.perTarget * dmgScale * hits;
      if (total > bestScore) {
        bestScore = total;
        bestI = i;
      }
    }

    if (bestI >= 0) {
      const m = nonTackle[bestI];
      const hits =
        m.targets === 1
          ? 1
          : spreadFirstCast && castNum === 0
            ? Math.max(
                1,
                Math.min(m.targets, Math.round(alive.length * (m.targets === 8 ? 0.62 : 0.72)))
              )
            : Math.min(m.targets, alive.length);
      const dmg = m.perTarget * dmgScale;
      for (let k = 0; k < hits && k < alive.length; k++) {
        hps[alive[k]] -= dmg;
      }
      readyAt[bestI] = t + m.cdSec;
    } else if (tackle) {
      hps[alive[0]] -= tackle.perTarget * dmgScale;
    }

    castNum++;
    if (hps.every((h) => h <= 0)) return t + 0.4;
    t += intervalSec;
  }
  return t;
}

function simReferenceFightAndBoss(
  spawnSpecies: { sp: SpeciesData; weight: number; wildHp: number }[],
  avgWildHp: number,
  packAvg: number,
  huntCalcLv: number,
  refLv: number
): { fightSecPerPack: number; bossSec: number } {
  const packCount = Math.max(1, Math.round(packAvg));
  const normalPack = new Array(packCount).fill(avgWildHp);
  const alphaPack = [avgWildHp * 2.5, ...new Array(Math.max(0, packCount - 1)).fill(avgWildHp)];
  const pAlpha = Math.min(1, packCount / 22);
  const lvMult = 1 / calcCombatLevelScale(huntCalcLv, refLv);

  let sumFight = 0;
  let sumBoss = 0;
  for (const spId of BASELINE_REF_ROSTER) {
    const mon: PokeMon = { uid: 0, sp: spId, lv: refLv, tier: "B" };
    const intervalSec = Math.max(1.2, calcAttackIntervalMs(mon) / 1000);
    const moves = getPokemonMoves(mon);
    const specs: MoveSimSpec[] = moves.map((mv) => {
      const acc = mv.acc === 0 || mv.acc >= 100 ? 1 : Math.max(0.5, mv.acc / 100);
      const critE =
        1 +
        (mv.highCrit ? DB.constants.highCrit : DB.constants.baseCrit) *
          (DB.constants.critMult - 1);
      let perTarget = 0;
      for (const { sp, weight } of spawnSpecies) {
        perTarget += calcMoveDamage(mon, mv, sp.types, 0, refLv) * lvMult * critE * acc * weight;
      }
      return {
        id: mv.id,
        perTarget,
        targets: mv.targets,
        cdSec: mv.id === "tackle" ? 0 : Math.max(intervalSec, mv.cdSec),
        isTackle: mv.id === "tackle",
      };
    });
    const nonTackle = specs.filter((m) => !m.isTackle);
    const tackle = specs.find((m) => m.isTackle);
    const nSec =
      (runPackKillSec(normalPack, nonTackle, tackle, intervalSec, 1.0, true) +
        runPackKillSec(normalPack, nonTackle, tackle, intervalSec, 0.97, true)) /
      2;
    const aSec =
      (runPackKillSec(alphaPack, nonTackle, tackle, intervalSec, 1.0, true) +
        runPackKillSec(alphaPack, nonTackle, tackle, intervalSec, 0.97, true)) /
      2;
    sumFight += nSec * (1 - pAlpha) + aSec * pAlpha;
    sumBoss +=
      (runPackKillSec([avgWildHp * 6.5], nonTackle, tackle, intervalSec, 1.0, false) +
        runPackKillSec([avgWildHp * 6.5], nonTackle, tackle, intervalSec, 0.97, false)) /
      2;
  }
  return {
    fightSecPerPack: sumFight / BASELINE_REF_ROSTER.length,
    bossSec: sumBoss / BASELINE_REF_ROSTER.length,
  };
}

// Precompute static hunt stats ONCE per hunt (~55ms total across all 239 hunts!)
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

  // Exact V0.57 wild level range: 85% to 100% of max wild level
  const maxLv = Math.max(1, hunt.calcLv + hunt.nvOffset);
  const minLv = Math.max(1, Math.round(maxLv * 0.85));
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

  const avgWildHp = Math.max(40, hp);

  // Per-map physical fast-step walking time between packs:
  // 1. Measured directly in-game (V0.57 36 real sessions), OR
  // 2. Back-solved cleanly from official V0.57 server `vt` benchmark at +6 lv & +15 lv!
  const measuredInGame = hunt.id in MEASURED_V057_WALK_SEC;
  let baseWalkSecPerPack = measuredInGame ? MEASURED_V057_WALK_SEC[hunt.id] : 8.2;
  if (!measuredInGame && hunt.bench && hunt.bench.kills[1] > 0 && hunt.bench.kills[2] > 0) {
    const ref1 = simReferenceFightAndBoss(
      spawnSpecies,
      avgWildHp,
      packAvg,
      hunt.calcLv,
      Math.min(100, hunt.calcLv + 6)
    );
    const ref2 = simReferenceFightAndBoss(
      spawnSpecies,
      avgWildHp,
      packAvg,
      hunt.calcLv,
      Math.min(100, hunt.calcLv + 15)
    );
    const w1 = (3600 / hunt.bench.kills[1]) * packAvg - ref1.fightSecPerPack - (ref1.bossSec * packAvg) / 300;
    const w2 = (3600 / hunt.bench.kills[2]) * packAvg - ref2.fightSecPerPack - (ref2.bossSec * packAvg) / 300;
    const impliedSlowWalk = Math.max(4.8, 0.35 * w1 + 0.65 * w2);
    // Server benchmark uses slow step (~1.15x average) -> convert to fast-step baseWalkSecPerPack
    baseWalkSecPerPack = Math.max(4.8, Math.min(20.0, impliedSlowWalk / 1.15));
  }

  // Open routes & Safari have wider sightlines so packs take 63–73s to respawn vs ~60s indoors
  const isOpenOutdoor = /route|safari|beach|meadow|forest|path|island/i.test(hunt.nameEn || hunt.name);
  const respawnSec = isOpenOutdoor ? 66 : 60;
  const packsPerLap = 8;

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
    avgWildHp,
    avgWildAtk: Math.max(4, atk),
    xpPerKillBase,
    packAvg,
    baseWalkSecPerPack,
    packsPerLap,
    respawnSec,
    measuredInGame,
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
      walkStepActive: false,
      walkSecBetweenPacks: 8,
      lapTimeSec: 60,
      respawnSec: 60,
      fightSecPerPack: 4,
      bossSecPerPack: 0,
      walkStepMult: 1.21,
      xpPerKillEff: 0,
      packAvg: 3,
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
  const packCount = Math.max(1, Math.round(packAvg));

  // Exact V0.57 level advantage/disadvantage (`1 / np(huntCalcLv, effLeadLv)`):
  // +7%/lv up to +10 levels above wild; ~-9%/lv below for first 5 levels, steep drop from level 6+!
  const combatScale = calcCombatLevelScale(liveHunt.calcLv, effLeadLv);
  const levelOffenseMult = 1 / combatScale;

  // Exact Crit expectation (crit doubles the whole hit; Ro() already normalized highCrit)
  const extraCrit = synergy.totalCritBonus + tree.crit;
  const critExpectation = (isHighCrit: boolean) => {
    const c = Math.min(0.95, (isHighCrit ? DB.constants.highCrit : DB.constants.baseCrit) + extraCrit);
    return 1 + c * (DB.constants.critMult - 1);
  };

  const effectDmgFactor = 1 + synergy.totalEffectBonus * 0.05;
  const globalDmgMult =
    (1 + synergy.totalDamageBonus + tree.dano) * effectDmgFactor * levelOffenseMult;

  const moves = getPokemonMoves(lead);
  // Exact V0.57 player Pokémon attack interval (`2300 - spe * 5`, clamped [1200, 2400] ms)
  const intervalMs = Math.max(1200, calcAttackIntervalMs(lead));
  const intervalSec = intervalMs / 1000;

  const evaluatedMoves = moves.map((move) => {
    const typeBonus = synergy.typeMoveBonuses[move.type] ?? 0;
    const accMult = move.acc === 0 || move.acc >= 100 ? 1 : Math.max(0.5, move.acc / 100);
    const critMult = critExpectation(move.highCrit);
    let weightedRawDmg = 0;
    let weightedEff = 0;
    for (const { sp, weight } of wild.spawnSpecies) {
      const rawHit =
        calcMoveDamage(lead, move, sp.types, typeBonus, trainerLv) * globalDmgMult * critMult;
      const eff = pokehuntTypeMult(move.type, sp.types);
      weightedRawDmg += rawHit * accMult * weight;
      weightedEff += eff * weight;
    }
    const perTargetDmg = weightedRawDmg;
    const avgTargetsHit =
      move.targets === 1
        ? 1
        : Math.min(move.targets, Math.max(1, packAvg * (move.targets === 8 ? 0.72 : 0.85)));
    const totalCastDmg = perTargetDmg * avgTargetsHit;
    const cdSec = move.id === "tackle" ? 0 : Math.max(intervalSec, move.cdSec);
    return {
      move,
      perTargetDmg,
      avgTargetsHit,
      totalCastDmg,
      cdSec,
      weightedEff,
      isStab: leadSp.types.includes(move.type),
    };
  });

  const nonTackleEval = evaluatedMoves
    .filter((m) => m.move.id !== "tackle")
    .sort((a, b) => b.totalCastDmg - a.totalCastDmg);
  const tackleEval = evaluatedMoves.find((m) => m.move.id === "tackle");
  const ordered = tackleEval ? [...nonTackleEval, tackleEval] : nonTackleEval;

  // Hit-by-hit pack simulation: average of 1.00x and 0.97x damage (prevents knife-edge 1-shot illusions!)
  const nonTackleSpecs: MoveSimSpec[] = nonTackleEval.map((m) => ({
    id: m.move.id,
    perTarget: m.perTargetDmg,
    targets: m.move.targets,
    cdSec: m.cdSec,
    isTackle: false,
  }));
  const tackleSpec: MoveSimSpec | undefined = tackleEval
    ? {
        id: tackleEval.move.id,
        perTarget: tackleEval.perTargetDmg,
        targets: 1,
        cdSec: 0,
        isTackle: true,
      }
    : undefined;

  const normalPackHps = new Array(packCount).fill(wild.avgWildHp);
  const normalPackSec =
    (runPackKillSec(normalPackHps, nonTackleSpecs, tackleSpec, intervalSec, 1.0, true) +
      runPackKillSec(normalPackHps, nonTackleSpecs, tackleSpec, intervalSec, 0.97, true)) /
    2;

  // 1 in 22 wilds is Alpha (2.5x HP, 2x XP)
  const alphaPackHps = [
    wild.avgWildHp * 2.5,
    ...new Array(Math.max(0, packCount - 1)).fill(wild.avgWildHp),
  ];
  const alphaPackSec =
    (runPackKillSec(alphaPackHps, nonTackleSpecs, tackleSpec, intervalSec, 1.0, true) +
      runPackKillSec(alphaPackHps, nonTackleSpecs, tackleSpec, intervalSec, 0.97, true)) /
    2;
  const pAlphaInPack = Math.min(1, packCount / 22);
  const fightSecPerPack = normalPackSec * (1 - pAlphaInPack) + alphaPackSec * pAlphaInPack;

  // 1 Hunt Boss every 300 kills (~6.5x HP, 4x XP, pauses lap until defeated!)
  const bossSec =
    (runPackKillSec([wild.avgWildHp * 6.5], nonTackleSpecs, tackleSpec, intervalSec, 1.0, false) +
      runPackKillSec([wild.avgWildHp * 6.5], nonTackleSpecs, tackleSpec, intervalSec, 0.97, false)) /
    2;
  const bossSecPerPack = (bossSec * packAvg) / 300;

  const effectiveDps = Math.max(1, (wild.avgWildHp * packAvg) / Math.max(0.5, fightSecPerPack));

  // Incoming damage & Survivability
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
    (wild.avgWildAtk *
      Math.min(packAvg, 5) *
      avgIncomingTypeMult *
      combatScale *
      (1 - leadMit) *
      duroMult *
      dodgeMult) /
    2.1;

  const ownCura = synergy.leadPassive?.k === "cura" ? synergy.leadPassive.v / 100 : 0;
  const sustainDps =
    effectiveDps * (synergy.totalDrainBonus * 0.25) +
    leadHp * (0.015 + ownCura * 0.35 + synergy.totalRegenBonus * 0.025 + tree.cura * 0.4);

  const netDrainDps = Math.max(0, incomingDps - sustainDps);
  const survivalSec = netDrainDps > 0.1 ? leadHp / netDrainDps : 9999;

  // Step-function trainer walk speed + physical per-map walk time (user calibration > measured > vt)
  const cal = player.source === "live" ? getHuntCalibration(liveHunt.id) : null;
  const baseFastWalkSec = cal?.learnedWalkSecPerPack ?? wild.baseWalkSecPerPack;
  const hasGhostLead = synergy.leadPassive?.k === "fantasma";
  const walkStep = calcWalkStepMult(synergy.totalSpeedBonus, hasGhostLead);
  const walkSecBetweenPacks = baseFastWalkSec * walkStep.mult;

  // Exact 60s Loop Respawn Cap ("O mapa é uma volta, e o selvagem demora 60 s"):
  // Finishing an 8-pack lap faster than respawnSec hits empty spawns and wastes walking time!
  const lapTimeSec = wild.packsPerLap * (fightSecPerPack + walkSecBetweenPacks);
  let respawnCapped = false;
  let packCycleSec = fightSecPerPack + walkSecBetweenPacks + bossSecPerPack;
  if (lapTimeSec < wild.respawnSec) {
    respawnCapped = true;
    const minCycleAtCap = wild.respawnSec / wild.packsPerLap + bossSecPerPack;
    // Small overshoot penalty when significantly faster than respawn (empty-spawn lap trap)
    const overshootRatio = Math.max(0, (wild.respawnSec - lapTimeSec) / wild.respawnSec);
    packCycleSec = Math.max(packCycleSec, minCycleAtCap * (1 + overshootRatio * 0.18));
  }

  const fightSecPerKill = (fightSecPerPack + bossSecPerPack) / packAvg;
  const walkSecPerKill = (packCycleSec - fightSecPerPack - bossSecPerPack) / packAvg;

  // Smooth Risk Model (respects survivalSec, pack size, effective level delta, and Xo danger!)
  const lvDiff = liveHunt.calcLv - effLeadLv;
  const overLv = effLeadLv - liveHunt.calcLv;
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
  const secPerKill = (packCycleSec / packAvg) / downtimeMult;
  const killsPerHour = 3600 / secPerKill;

  // Fallback ratio multiplier ONLY if legacy calibration has no physical learnedWalkSecPerPack
  const legacyRatioMult = cal && cal.learnedWalkSecPerPack == null ? cal.factor : 1;

  // Pure Raw XP/h (local wilds + alphas + bosses + glowing spots, BEFORE bonuses & BEFORE level-delta mult!)
  const xpPerKillWithGlow = wild.xpPerKillBase * GLOWING_SPOTS_XP_MULT * legacyRatioMult;
  const rawXpPerHour = killsPerHour * xpPerKillWithGlow;

  // Exact PokéHunt XP bonus stack:
  // Server bonus = Bestiary + Scroll + Guild + Premium + Level (additive!), multiplied by Tree + Team Passive XP
  const trainerLvXpMult = calcXpLevelMult(liveHunt.calcLv, trainerLv);
  const monLvXpMult = calcXpLevelMult(liveHunt.calcLv, lead.lv);

  const premiumPct = player.premiumBonusPercent ?? (player.premium ? 50 : 0);
  const scrollPct = player.scrollBonusPercent ?? (player.xpScrollActive ? 100 : 0);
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

  const xpPerKillEff = xpPerKillWithGlow * trainerLvXpMult * xpBonusMult;
  const trainerXpPerHour = killsPerHour * xpPerKillEff;
  const pokemonXpPerHour = killsPerHour * xpPerKillWithGlow * monLvXpMult * xpBonusMult * monDayTypeMult;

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
      effectiveDps: Math.round(m.totalCastDmg / Math.max(1, m.cdSec)),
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
    walkStepActive: walkStep.fastStep,
    walkSecBetweenPacks: Math.round(walkSecBetweenPacks * 10) / 10,
    lapTimeSec: Math.round(lapTimeSec),
    respawnSec: wild.respawnSec,
    fightSecPerPack: Math.round(fightSecPerPack * 100) / 100,
    bossSecPerPack: Math.round(bossSecPerPack * 100) / 100,
    walkStepMult: Math.round(walkStep.mult * 1000) / 1000,
    xpPerKillEff,
    packAvg,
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

  // Step-Threshold Walk-Speed Hybrid Seeds ("O treinador anda em degraus"):
  // Crossing >= 3% team walk speed unlocks a massive +21% walking jump!
  // Seed 1 single `veloz >= 6%` enabler (e.g. Arcanine/Dodrio/Pidgeot/Jolteon/Rapidash/Dugtrio/Fearow/Aerodactyl)
  // OR 2 Flying / 2 Normal paired with Psychic XP + LeadType/Dano — without wasting extra slots on speed!
  const fastStepEnabler = pool
    .filter((m) => {
      const p = getSpecies(m.sp).passive;
      return p?.k === "veloz" && p.v >= 6;
    })
    .sort((a, b) => {
      const spA = getSpecies(a.sp);
      const spB = getSpecies(b.sp);
      const matchA = spA.types.some((t) => leadTypes.has(t)) ? 10 : 0;
      const matchB = spB.types.some((t) => leadTypes.has(t)) ? 10 : 0;
      return (
        matchB + (spB.passive?.v ?? 0) - (matchA + (spA.passive?.v ?? 0)) ||
        benchQualityTieBreaker(b, player.trainerLevel) -
          benchQualityTieBreaker(a, player.trainerLevel)
      );
    })[0];

  if (fastStepEnabler) {
    comboSeeds.push([fastStepEnabler]);
    const psyNoEnabler = psychicMatches.filter((m) => m.sp !== fastStepEnabler.sp);
    if (psyNoEnabler.length >= 2) {
      comboSeeds.push([fastStepEnabler, ...psyNoEnabler.slice(0, 2)]);
      if (psyNoEnabler.length >= 4) {
        comboSeeds.push([fastStepEnabler, ...psyNoEnabler.slice(0, 4)]);
      }
    }
    for (const lType of leadSp.types) {
      if (lType === "psychic") continue;
      const partner = pool.find(
        (m) => m.sp !== fastStepEnabler.sp && getSpecies(m.sp).types.includes(lType)
      );
      if (partner && psyNoEnabler.length >= 2) {
        const psy2 = psyNoEnabler.filter((m) => m.sp !== partner.sp).slice(0, 2);
        if (psy2.length === 2) comboSeeds.push([fastStepEnabler, partner, ...psy2]);
      }
    }
  }

  // Also seed 2 Flying or 2 Normal (each gives +4% team walk speed -> fast step!) + 2 Psychic XP
  for (const walkType of ["flying", "normal"] as const) {
    const needW = Math.max(0, 2 - (leadTypes.has(walkType) ? 1 : 0));
    const wMatches = pool.filter((m) => getSpecies(m.sp).types.includes(walkType));
    if (needW > 0 && wMatches.length >= needW) {
      const wPick = wMatches.slice(0, needW);
      comboSeeds.push(wPick);
      const wSet = new Set(wPick.map((m) => m.sp));
      const psy2 = psychicMatches.filter((m) => !wSet.has(m.sp)).slice(0, 2);
      if (psy2.length === 2 && wPick.length + 2 <= 5) {
        comboSeeds.push([...wPick, ...psy2]);
      }
    }
  }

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
    calibratedSource: cal?.source,
    walkStepActive: simFull.walkStepActive,
    walkSecBetweenPacks: simFull.walkSecBetweenPacks,
    lapTimeSec: simFull.lapTimeSec,
    respawnSec: simFull.respawnSec,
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

// Project a Pokémon forward to `futureLv`, auto-evolving ONLY along pure level-up evolutions (no stones/tokens assumed!)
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

/**
 * Helper for physical map calibration ("As suas sessões ensinam o mapa" & "Acertar com o jogo"):
 * computes the exact fight/boss/walkStep physics for a specific hunt & team (WITHOUT existing calibration applied!).
 */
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
  // Simulate with `source: "demo"` so we get the UNCALIBRATED baseline projection + exact fight/boss physics
  const uncalPlayer: PlayerState = { ...player, source: "demo" };
  const sim = simulateTeamOnHunt(hunt, party, activeIndex, uncalPlayer);
  return {
    projectedXpPerHour: sim.trainerXpPerHour,
    packAvg: sim.packAvg,
    fightSecPerPack: sim.fightSecPerPack,
    bossSecPerPack: sim.bossSecPerPack,
    walkStepMult: sim.walkStepMult,
    xpPerKillEff: sim.xpPerKillEff,
  };
}

interface FutureForecastMatrix {
  effTrainerLv: number;
  horizon: number;
  topXpByLv: Map<number, number>;
  huntXpByLv: Map<string, Map<number, number>>;
}

function buildFutureForecastMatrix(
  analyses: HuntAnalysis[],
  player: PlayerState
): FutureForecastMatrix {
  const effTrainerLv = Math.min(100, player.trainerLevel);
  const horizon = Math.min(100, effTrainerLv + 15);
  const topPool = analyses.slice(0, 14);
  const tree = calcTrainerTreeBonuses(player.trainerTree);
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
        const sim = simulateTeamOnHunt(h.hunt, projParty, 0, player, lv, tree);
        const rPen = sim.risk === "alto" ? 0.35 : sim.risk === "médio" ? 0.68 : 1;
        xpAtLv = sim.trainerXpPerHour * rPen;
      }
      huntXpByLv.get(h.hunt.id)!.set(lv, xpAtLv);
      if (xpAtLv > topAtLv) topAtLv = xpAtLv;
    }
    topXpByLv.set(lv, topAtLv);
  }

  return { effTrainerLv, horizon, topXpByLv, huntXpByLv };
}

// Populate "Até quando ficar" forecast: re-evaluates next 15 levels with projected level-only evolutions,
// assumes Gym Badges earned at `recLv`, and stays on the current hunt while no other hunt beats it by > 5%!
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
  let bestFrom: number | null = null;
  let bestUntil: number | null = null;

  for (let lv = effTrainerLv; lv <= horizon; lv++) {
    const topXpAtLv = topXpByLv.get(lv) ?? 0;
    let itemXpAtLv: number;
    if (preItemMap && preItemMap.has(lv)) {
      itemXpAtLv = preItemMap.get(lv)!;
    } else if (lv === effTrainerLv) {
      itemXpAtLv = item.trainerXpPerHour;
    } else {
      // Fast scaling fallback for lower-ranked hunts outside top-14 matrix (keeps 239-hunt build instant!)
      const multFuture = calcXpLevelMult(item.hunt.calcLv, lv);
      itemXpAtLv = multNow > 0 ? (item.trainerXpPerHour / multNow) * multFuture : 0;
    }
    const maxAtLv = Math.max(topXpAtLv, itemXpAtLv);
    // 5% margin rule: worth staying while no other hunt yields > 5% above!
    if (maxAtLv > 0 && itemXpAtLv >= maxAtLv / 1.05) {
      if (bestFrom === null) bestFrom = lv;
      bestUntil = lv;
    }
  }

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
    summaryDetail = `Hoje ${bestNow.hunt.name}, com ${bestNow.leadSpecies.name} em campo, rende ${Math.max(1, pctBehind)}% a mais. Pelo nível dela, a XP cai a partir do ${dropStart} e acaba no ${zeroLv}.`;
  } else {
    summaryHeadline = `Passa a valer a pena a partir do nível ${bestFrom}${bestUntil && bestUntil > bestFrom ? ` até o ${bestUntil}` : ""}.`;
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

  // Populate accurate "Até quando ficar" forecast (precomputes 15-level matrix ONCE for blazing speed!)
  if (analyses.length > 0) {
    const matrix = buildFutureForecastMatrix(analyses, player);
    for (const item of analyses) {
      populateSingleForecast(item, analyses, player, matrix);
    }
  }

  return analyses;
}
