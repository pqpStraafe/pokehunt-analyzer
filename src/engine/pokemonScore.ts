import {
  DB,
  SPECIES_MAP,
  calcAttackIntervalMs,
  calcHuntAtkStat,
  calcHuntHp,
  calcMoveDamage,
  calcPokehuntForce,
  combinedMultiplier,
  effectiveLevelOf,
  getLiveEvolutions,
  getPokemonMoves,
  getSpecies,
  moveEffectivePower,
  tierOf,
} from "./pokehuntMath";
import type { PlayerState, PokeMon, PokemonTier, SpeciesData } from "./types";

export interface PokemonScoreBreakdown {
  /** Final 0.0–10.0 score (rounded to 1 decimal, e.g. 7.4 or 8.9) */
  overall: number;
  /** Integer display score 0..10 */
  overallInt: number;
  verdict: "Excelente" | "Muito bom" | "Bom" | "Mediano" | "Fraco";
  tier: PokemonTier;
  /** 0.0–10.0: Species base combat stats compared against all 151 Kanto species */
  speciesStatsScore: number;
  /** 0.0–10.0: Moveset DPS quality compared against the best moveset in Kanto */
  movesScore: number;
  /** 0.0–10.0: IV quality weighted heavily toward the offensive stat(s) used by moves */
  ivsScore: number;
  hasRealIvs: boolean;
  /** Which offensive stats the Pokémon's actual non-tackle moves use */
  usesAtk: boolean;
  usesSpa: boolean;
  /** [HP, ATK, DEF, SpA, SpD, SPE] — true when highlighted in blue on the radar */
  highlightedAxes: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** [HP, ATK, DEF, SpA, SpD, SPE] — 0..31 IVs (or tier-estimated if missing) */
  ivValues: [number, number, number, number, number, number];
  /** [HP, ATK, DEF, SpA, SpD, SPE] — base stats of the species */
  speciesValues: [number, number, number, number, number, number];
}

export interface LevelTierEntry {
  speciesId: string;
  species: SpeciesData;
  tierBucket: 1 | 2 | 3 | 4;
  /** Big headline number normalized so #1 at this level ≈ 100 */
  score: number;
  /** Parenthesized score if this species were Tier S at this level */
  scoreTierS: number;
  ownership: "owned" | "evolve" | "none";
  ownedUid: number | null;
  ownedMon: PokeMon | null;
  evolveFromName: string | null;
  bestHuntId: string | null;
  bestHuntName: string | null;
}

export interface LevelTierListResult {
  level: number;
  tiers: {
    tier: 1 | 2 | 3 | 4;
    label: string;
    entries: LevelTierEntry[];
  }[];
  allEntries: LevelTierEntry[];
}

const TIER_DEFAULT_IV: Record<PokemonTier, number> = {
  S: 29,
  A: 25,
  B: 20,
  C: 15,
  D: 10,
};

// Precompute Kanto species stats & moveset benchmark distributions ONCE (~3ms)
interface SpeciesBenchCache {
  statScoreBySp: Map<string, number>;
  moveScoreBySp: Map<string, number>;
}

let SPECIES_BENCH_CACHE: SpeciesBenchCache | null = null;

function computeMovesetIndexForMon(mon: PokeMon, sp: SpeciesData): number {
  const moves = getPokemonMoves(mon);
  const nonTackle = moves.filter((m) => m.id !== "tackle");
  const evalList = nonTackle.length > 0 ? nonTackle : moves;
  const intervalMs = Math.max(850, calcAttackIntervalMs(mon));

  // Standardized neutral 5-target pack rotation over 60s with normalized offensive stat = 100
  const packAvg = 5;
  const scored = evalList
    .map((m) => {
      const stab = sp.types.includes(m.type) ? 1.5 : 1.0;
      const acc = m.acc === 0 || m.acc >= 100 ? 1 : Math.max(0.55, m.acc / 100);
      const effPow = moveEffectivePower(m);
      const avgTargets =
        m.targets === 1
          ? 1
          : Math.min(m.targets, Math.max(1, packAvg * (m.targets === 8 ? 0.68 : 0.82)));
      const critE =
        1 +
        (m.highCrit ? DB.constants.highCrit : DB.constants.baseCrit) *
          (DB.constants.critMult - 1);
      const castVal = effPow * stab * acc * critE * avgTargets;
      const cdMs = Math.max(intervalMs, m.cdSec * 1000);
      return { castVal, cdMs };
    })
    .sort((a, b) => b.castVal - a.castVal);

  const ready = new Array(scored.length).fill(0);
  let total = 0;
  for (let t = 0; t < 60_000; t += intervalMs) {
    let picked = -1;
    for (let i = 0; i < scored.length; i++) {
      if (ready[i] <= t) {
        picked = i;
        break;
      }
    }
    if (picked >= 0) {
      total += scored[picked].castVal;
      ready[picked] = t + scored[picked].cdMs;
    }
  }
  return total / 60;
}

function getSpeciesBenchCache(): SpeciesBenchCache {
  if (SPECIES_BENCH_CACHE) return SPECIES_BENCH_CACHE;

  const statRaws: { id: string; raw: number }[] = [];
  const moveRaws: { id: string; raw: number }[] = [];

  for (const sp of DB.species) {
    const refMon: PokeMon = { uid: 0, sp: sp.id, lv: 50, tier: "B" };
    const moves = getPokemonMoves(refMon).filter((m) => m.id !== "tackle");
    const physCount = moves.filter((m) => m.isPhysical).length;
    const specCount = moves.length - physCount;
    const offStat =
      moves.length > 0
        ? (sp.atk * physCount + sp.spa * specCount) / moves.length
        : Math.max(sp.atk, sp.spa);
    const avgDef = (sp.def + sp.spd) / 2;
    const speedFactor = 2000 / Math.max(1200, Math.min(2400, 2700 - sp.spe * 10));
    const statRaw = offStat * speedFactor * 0.56 + sp.hp * 0.24 + avgDef * 0.2;
    statRaws.push({ id: sp.id, raw: statRaw });

    const moveRaw = computeMovesetIndexForMon(refMon, sp);
    moveRaws.push({ id: sp.id, raw: moveRaw });
  }

  const normalize10 = (items: { id: string; raw: number }[], floor = 1.5) => {
    const sorted = [...items].sort((a, b) => a.raw - b.raw);
    const maxVal = sorted[sorted.length - 1]?.raw || 1;
    const minVal = sorted[0]?.raw || 0;
    const span = Math.max(1e-6, maxVal - minVal);
    const out = new Map<string, number>();
    sorted.forEach((it, idx) => {
      const pctRank = sorted.length > 1 ? idx / (sorted.length - 1) : 1;
      const linear = (it.raw - minVal) / span;
      // Blend 60% linear ratio + 40% percentile rank so top meta Pokémon shine clearly at 8.5-10.0
      const score = floor + (linear * 0.6 + pctRank * 0.4) * (10 - floor);
      out.set(it.id, Math.round(score * 10) / 10);
    });
    return out;
  };

  SPECIES_BENCH_CACHE = {
    statScoreBySp: normalize10(statRaws, 1.8),
    moveScoreBySp: normalize10(moveRaws, 2.0),
  };
  return SPECIES_BENCH_CACHE;
}

export function scorePokemon0to10(mon: PokeMon): PokemonScoreBreakdown {
  const sp = getSpecies(mon.sp);
  const tier = tierOf(mon);
  const cache = getSpeciesBenchCache();

  const moves = getPokemonMoves(mon).filter((m) => m.id !== "tackle");
  let usesAtk = moves.some((m) => m.isPhysical);
  let usesSpa = moves.some((m) => !m.isPhysical);
  if (!usesAtk && !usesSpa) {
    usesAtk = sp.atk >= sp.spa;
    usesSpa = sp.spa > sp.atk;
  }

  const hasRealIvs = Array.isArray(mon.iv) && mon.iv.length === 6;
  const defIv = TIER_DEFAULT_IV[tier];
  const ivValues: [number, number, number, number, number, number] = hasRealIvs
    ? [mon.iv![0], mon.iv![1], mon.iv![2], mon.iv![3], mon.iv![4], mon.iv![5]]
    : [defIv, defIv, defIv, defIv, defIv, defIv];

  const speciesValues: [number, number, number, number, number, number] = [
    sp.hp,
    sp.atk,
    sp.def,
    sp.spa,
    sp.spd,
    sp.spe,
  ];

  // Weighted IV score (0..10): heavily prioritizes the offensive stat(s) used by the Pokémon's moves!
  let wAtk = 0.05;
  let wSpa = 0.05;
  if (usesAtk && usesSpa) {
    wAtk = 0.25;
    wSpa = 0.25;
  } else if (usesAtk) {
    wAtk = 0.45;
    wSpa = 0.05;
  } else {
    wAtk = 0.05;
    wSpa = 0.45;
  }
  const weightedIv =
    ivValues[0] * 0.18 +
    ivValues[1] * wAtk +
    ivValues[2] * 0.09 +
    ivValues[3] * wSpa +
    ivValues[4] * 0.09 +
    ivValues[5] * 0.14;
  const ivsScore = Math.round(Math.min(10, Math.max(0.5, (weightedIv / 31) * 10)) * 10) / 10;

  const speciesStatsScore = cache.statScoreBySp.get(sp.id) ?? 5.0;

  // Evaluate moveset at this Pokémon's actual level/gb (clamped to max reference!)
  const refMaxMoves = cache.moveScoreBySp.get(sp.id) ?? 5.0;
  let movesScore = refMaxMoves;
  if (mon.lv < 30 || (mon.gb && mon.gb.length > 0)) {
    const actualMoveRaw = computeMovesetIndexForMon(mon, sp);
    const fullLv50Raw = computeMovesetIndexForMon({ uid: 0, sp: sp.id, lv: 50, tier: "B" }, sp);
    const ratio = fullLv50Raw > 0 ? Math.min(1.05, actualMoveRaw / fullLv50Raw) : 1;
    movesScore = Math.round(Math.min(10, Math.max(1.5, refMaxMoves * ratio)) * 10) / 10;
  }

  // Tier/Fusion/Refinement adjustment (matches in-game reality: Tier S or high Fusion boosts final grade)
  const multBonus = Math.min(1.2, Math.max(-0.8, (combinedMultiplier(mon) - 1.1) * 2.2));
  const rawOverall =
    speciesStatsScore * 0.36 + movesScore * 0.28 + ivsScore * 0.36 + multBonus;
  const overall = Math.round(Math.min(10, Math.max(1, rawOverall)) * 10) / 10;
  const overallInt = Math.min(10, Math.max(1, Math.round(overall)));

  const verdict: PokemonScoreBreakdown["verdict"] =
    overall >= 8.5
      ? "Excelente"
      : overall >= 7.0
        ? "Muito bom"
        : overall >= 5.5
          ? "Bom"
          : overall >= 4.0
            ? "Mediano"
            : "Fraco";

  return {
    overall,
    overallInt,
    verdict,
    tier,
    speciesStatsScore,
    movesScore,
    ivsScore,
    hasRealIvs,
    usesAtk,
    usesSpa,
    highlightedAxes: [false, usesAtk, false, usesSpa, false, false],
    ivValues,
    speciesValues,
  };
}

// =========================================================================
// TIER LIST BY TRAINER LEVEL (4 Tiers, 100-pt normalized scale + (Tier S) + Ownership)
// =========================================================================

function canEvolveToTarget(
  fromSp: string,
  targetSp: string,
  atLevel: number,
  depth = 0
): boolean {
  if (depth > 3) return false;
  for (const e of getLiveEvolutions(fromSp)) {
    if (e.level && e.level > atLevel) continue;
    if (e.to === targetSp) return true;
    if (canEvolveToTarget(e.to, targetSp, atLevel, depth + 1)) return true;
  }
  return false;
}

function evalSpeciesHuntScore(
  mon: PokeMon,
  hunts: typeof DB.hunts,
  atLevel: number
): { score: number; bestHuntId: string | null; bestHuntName: string | null } {
  const sp = getSpecies(mon.sp);
  const moves = getPokemonMoves(mon).filter((m) => m.id !== "tackle");
  const evalMoves = moves.length > 0 ? moves : getPokemonMoves(mon);
  const intervalSec = Math.max(0.85, calcAttackIntervalMs(mon) / 1000);
  const hp = calcHuntHp(mon, atLevel);
  const passiveDpsMult =
    sp.passive?.k === "forca"
      ? 1 + sp.passive.v / 100
      : sp.passive?.k === "critico"
        ? 1 + (sp.passive.v / 100) * 0.85
        : sp.passive?.k === "xp"
          ? 1 + sp.passive.v / 100
          : sp.passive?.k === "veloz"
            ? 1 + (sp.passive.v / 100) * 0.25
            : 1;

  let bestScore = 0;
  let bestHuntId: string | null = null;
  let bestHuntName: string | null = null;

  for (const h of hunts) {
    const packAvg = (h.juntos[0] + h.juntos[1]) / 2;
    let bestMoveDps = 1;
    for (const mv of evalMoves) {
      let avgDmg = 0;
      for (const s of h.spawns) {
        const wSp = SPECIES_MAP.get(s.sp);
        if (!wSp) continue;
        avgDmg += calcMoveDamage(mon, mv, wSp.types, 0, atLevel) * s.weight;
      }
      const acc = mv.acc === 0 || mv.acc >= 100 ? 1 : Math.max(0.55, mv.acc / 100);
      const targets =
        mv.targets === 1
          ? 1
          : Math.min(mv.targets, Math.max(1, packAvg * (mv.targets === 8 ? 0.68 : 0.82)));
      const cdSec = Math.max(intervalSec, mv.cdSec);
      const dps = (avgDmg * acc * targets) / cdSec;
      if (dps > bestMoveDps) bestMoveDps = dps;
    }
    // Weight by hunt base XP yield and survivability so glass cannons don't falsely dominate dangerous hunts
    const survBonus = Math.pow(Math.max(200, hp) / 600, 0.14);
    const huntXpWeight = h.bench?.xp?.[0] ? Math.pow(h.bench.xp[0] / 50000, 0.28) : 1;
    const sc = bestMoveDps * passiveDpsMult * survBonus * huntXpWeight;
    if (sc > bestScore) {
      bestScore = sc;
      bestHuntId = h.id;
      bestHuntName = h.name;
    }
  }

  return { score: bestScore, bestHuntId, bestHuntName };
}

export function computeLevelTierList(
  player: PlayerState,
  targetLevel?: number
): LevelTierListResult {
  const lv = Math.min(100, Math.max(5, Math.floor(targetLevel ?? player.trainerLevel)));
  const allOwned = [...player.party, ...player.box];

  // Index player's best owned copy per species (by combat force at `lv`)
  const bestOwnedBySp = new Map<string, PokeMon>();
  for (const m of allOwned) {
    const prev = bestOwnedBySp.get(m.sp);
    if (
      !prev ||
      calcPokehuntForce({ ...m, lv }, undefined, undefined, lv) >
        calcPokehuntForce({ ...prev, lv }, undefined, undefined, lv)
    ) {
      bestOwnedBySp.set(m.sp, m);
    }
  }

  // Relevant hunts around `lv` (top 14 by benchmark XP)
  const nearHunts = DB.hunts
    .filter((h) => h.calcLv >= Math.max(1, lv - 8) && h.calcLv <= lv + 6)
    .sort((a, b) => (b.bench?.xp?.[0] ?? 0) - (a.bench?.xp?.[0] ?? 0))
    .slice(0, 14);
  const evalHunts = nearHunts.length > 0 ? nearHunts : DB.hunts.slice(0, 12);

  // Include all final Kanto species + strong mid-stages obtainable at `lv` (skip unevolved weak babies unless owned)
  const candidateSpecies = DB.species.filter((sp) => {
    const evos = getLiveEvolutions(sp.id);
    if (evos.length === 0) return true; // Final evolution or standalone
    // Also include mid-stage if its next evolution requires a level higher than `lv` (e.g. Kadabra/Dragonair/Haunter at lower lv)
    if (evos.every((e) => (e.level ?? 0) > lv) && sp.hp + sp.atk + sp.spa >= 180) return true;
    return false;
  });

  const rawRows: {
    sp: SpeciesData;
    rawMain: number;
    rawTierS: number;
    ownership: "owned" | "evolve" | "none";
    ownedMon: PokeMon | null;
    evolveFromName: string | null;
    bestHuntId: string | null;
    bestHuntName: string | null;
  }[] = [];

  for (const sp of candidateSpecies) {
    const exactOwned = bestOwnedBySp.get(sp.id) ?? null;
    let ownership: "owned" | "evolve" | "none" = exactOwned ? "owned" : "none";
    let refMon: PokeMon | null = exactOwned;
    let evolveFromName: string | null = null;

    if (!exactOwned) {
      // Check if player owns a pre-evolution that can evolve into `sp.id` at `lv`
      let bestPre: PokeMon | null = null;
      for (const m of bestOwnedBySp.values()) {
        if (m.sp === sp.id) continue;
        if (canEvolveToTarget(m.sp, sp.id, lv)) {
          if (
            !bestPre ||
            combinedMultiplier(m) > combinedMultiplier(bestPre) ||
            (combinedMultiplier(m) === combinedMultiplier(bestPre) && m.lv > bestPre.lv)
          ) {
            bestPre = m;
          }
        }
      }
      if (bestPre) {
        ownership = "evolve";
        refMon = bestPre;
        evolveFromName = getSpecies(bestPre.sp).name;
      }
    }

    // Main score uses Tier B baseline (or player's actual owned/pre-evo Tier+IV projected at `lv`!)
    const mainMon: PokeMon = refMon
      ? {
          uid: refMon.uid,
          sp: sp.id,
          lv: Math.min(lv, Math.max(effectiveLevelOf(refMon, lv), Math.min(lv, 30))),
          iv: refMon.iv,
          tier: refMon.tier,
          tr: refMon.tr,
          fu: refMon.fu,
          rf: refMon.rf,
          sh: refMon.sh,
          ms: refMon.ms,
        }
      : { uid: 0, sp: sp.id, lv, tier: "B", iv: [20, 20, 20, 20, 20, 20] };

    // Wait: for fair apples-to-apples species ranking at `lv`, evaluate `mainMon` AT `lv` (so a Lv 15 Abra you own shows what Alakazam achieves at your trainer level!)
    const mainAtLv: PokeMon = { ...mainMon, lv };
    const tierSAtLv: PokeMon = {
      uid: 0,
      sp: sp.id,
      lv,
      tier: "S",
      tr: "S",
      iv: [29, 29, 29, 29, 29, 29],
    };

    const evalMain = evalSpeciesHuntScore(mainAtLv, evalHunts, lv);
    const evalS = evalSpeciesHuntScore(tierSAtLv, evalHunts, lv);

    rawRows.push({
      sp,
      rawMain: evalMain.score,
      rawTierS: evalS.score,
      ownership,
      ownedMon: refMon,
      evolveFromName,
      bestHuntId: evalMain.bestHuntId,
      bestHuntName: evalMain.bestHuntName,
    });
  }

  rawRows.sort((a, b) => b.rawMain - a.rawMain || b.rawTierS - a.rawTierS);
  const topRaw = rawRows[0]?.rawMain || 1;

  const allEntries: LevelTierEntry[] = rawRows.map((r) => {
    const score = Math.max(10, Math.round((r.rawMain / topRaw) * 100));
    const scoreTierS = Math.max(score, Math.round((r.rawTierS / topRaw) * 100));
    const tierBucket: 1 | 2 | 3 | 4 =
      score >= 90 ? 1 : score >= 78 ? 2 : score >= 64 ? 3 : 4;
    return {
      speciesId: r.sp.id,
      species: r.sp,
      tierBucket,
      score,
      scoreTierS,
      ownership: r.ownership,
      ownedUid: r.ownedMon?.uid ?? null,
      ownedMon: r.ownedMon,
      evolveFromName: r.evolveFromName,
      bestHuntId: r.bestHuntId,
      bestHuntName: r.bestHuntName,
    };
  });

  const tiers: LevelTierListResult["tiers"] = [
    { tier: 1, label: "Muito acima da média", entries: allEntries.filter((e) => e.tierBucket === 1) },
    { tier: 2, label: "Acima da média", entries: allEntries.filter((e) => e.tierBucket === 2) },
    { tier: 3, label: "Na média", entries: allEntries.filter((e) => e.tierBucket === 3) },
    { tier: 4, label: "Abaixo da média", entries: allEntries.filter((e) => e.tierBucket === 4) },
  ];

  return { level: lv, tiers, allEntries };
}
