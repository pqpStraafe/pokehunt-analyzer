// Exact PokéHunt V0.57 Pokémon 0–10 Analysis (`criarAnalise`) + Level Tier List (Em Campo + Shapley Value Banco)
// 100% free & read-only — includes both Field Tier List (4 tiers + Tier S projection) and Shapley Bench Tier List!

import {
  avaliarExato,
  bonusRapido,
  buscaBancoExato,
  getCompiledHunt,
  penaRisco,
  poolIdealPorNivel,
  rascunhoScore,
} from "./huntdexCore";
import {
  DB,
  SPECIES_MAP,
  calcAttackIntervalMs,
  calcDefMitigation,
  calcHuntHp,
  calcMoveDamage,
  combinedMultiplier,
  getLiveEvolutions,
  getPokemonMoves,
  getRequiredBadgeForHunt,
  getSpecies,
  tierOf,
} from "./pokehuntMath";
import type {
  PlayerState,
  PokeMon,
  PokemonTier,
  ShapleyBenchEntry,
  SpeciesData,
} from "./types";

export interface PokemonScoreBreakdown {
  /** Final 0.0–10.0 score (exact HuntDex 4-pillar weighted average, rounded to 1 decimal) */
  overall: number;
  /** Integer display score 0..10 */
  overallInt: number;
  verdict: "Excelente" | "Muito bom" | "Bom" | "Mediano" | "Fraco";
  tier: PokemonTier;
  /** 0.0–10.0: Species base combat stats compared against all 151 Kanto species */
  speciesStatsScore: number;
  /** 0.0–10.0: Moveset DPS in a neutral [80,100,80,100,80,80] body vs best Kanto moveset */
  movesScore: number;
  /** 0.0–10.0: IV quality via exact 0.8*DPS + 0.2*EHP [0..31] interpolation */
  ivsScore: number;
  /** 0.0–10.0: Force pillar (Tier + 0.5*Fusion + 0.5*Shiny, capped at 10) */
  forceScore: number;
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
  /** Big headline number normalized so #1 at this level == 100 */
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

export interface ShapleyBenchTierListResult {
  level: number;
  tiers: {
    tier: 1 | 2 | 3 | 4;
    label: string;
    entries: ShapleyBenchEntry[];
  }[];
  allEntries: ShapleyBenchEntry[];
}

const TIER_DEFAULT_IV: Record<PokemonTier, number> = {
  S: 29,
  A: 26,
  B: 22,
  C: 19,
  D: 14,
};

const NOTA_TIER: Record<PokemonTier, number> = {
  D: 2,
  C: 4,
  B: 6,
  A: 8,
  S: 10,
};

const PESO_ANALISE = { status: 0.3, golpes: 0.2, ivs: 0.2, forca: 0.3 };
const BANDO_REF = 4;

// Exact 60-second V0.57 rotation DPS (optionally in a neutral [80,100,80,100,80,80] body!)
function rotacaoDps60s(mon: PokeMon, neutralBody: boolean, packSize = BANDO_REF): number {
  const sp = getSpecies(mon.sp);
  const moves = getPokemonMoves(mon, false);
  const intervalMs = neutralBody
    ? Math.round(Math.max(1200, Math.min(2400, 2300 - 80 * 5)))
    : calcAttackIntervalMs(mon);

  const dmgs = moves.map((g) => {
    const alvos = Math.min(g.targets, Math.max(1, packSize));
    if (!neutralBody) {
      return calcMoveDamage(mon, g, []) * alvos;
    }
    // Neutral body: stat=100, lv=mon.lv, force=1.0 (Tier C, IV 15)
    const topo = Math.max(4, Math.round(((100 * mon.lv) / 50 + 4) * 3.2));
    const medio = (Math.round(topo * 0.7) + topo) / 2;
    const stab = sp.types.includes(g.type) ? 1.5 : 1;
    const fAlvo = g.targets === 1 ? 1.75 : g.targets === 8 ? 0.6 : 1;
    const pow =
      g.id === "tackle"
        ? g.power
        : (76 + 0.3 * g.power) * 0.511 * fAlvo * (g.highCrit ? 1.125 / 1.25 : 1);
    return Math.round(medio * (pow / 40) * stab * 1.4) * alvos;
  });

  const espera = moves.map((g) => (g.id === "tackle" ? intervalMs : Math.max(intervalMs, g.cdSec * 1000)));
  const pronto = new Array(moves.length).fill(0);
  let total = 0;

  for (let agora = 0; agora < 60_000; agora += intervalMs) {
    let u = -1;
    let fraco = -1;
    for (let i = 1; i < moves.length; i++) {
      if (pronto[i] > agora) continue;
      if (dmgs[i] < dmgs[0]) {
        if (fraco < 0 || pronto[i] < pronto[fraco]) fraco = i;
        continue;
      }
      if (u < 0 || pronto[i] < pronto[u]) u = i;
    }
    if (u < 0) u = Math.max(0, fraco);
    pronto[u] = agora + espera[u];
    total += dmgs[u];
  }
  return total / 60;
}

// Physical damage share weighted by DPS per move (`fisico(sp, lv)` in HuntDex)
function physicalShare(mon: PokeMon): number {
  const moves = getPokemonMoves(mon, false);
  const tSec = calcAttackIntervalMs(mon) / 1000;
  let phys = 0;
  let total = 0;
  for (const g of moves) {
    if (g.id === "tackle" && moves.length > 1) continue;
    const v = (calcMoveDamage(mon, g, []) * Math.min(g.targets, BANDO_REF)) / Math.max(tSec, g.cdSec);
    total += v;
    if (g.isPhysical) phys += v;
  }
  return total > 0 ? phys / total : 1;
}

interface CruSpec {
  f: number;
  atq: number;
  vel: number;
  corpo: number;
  rende: number;
}

const CRU_CACHE = new Map<string, CruSpec>();
const FILA_CACHE = new Map<number, { atq: number[]; vel: number[]; corpo: number[]; rende: number[] }>();

function getCru(spId: string, lv: number, customGb?: string[]): CruSpec {
  const L = Math.max(1, Math.min(30, lv));
  const key = `${spId}|${L}|${customGb ? customGb.join("+") : ""}`;
  let r = CRU_CACHE.get(key);
  if (!r) {
    const s = getSpecies(spId);
    const refMon: PokeMon = { uid: 0, sp: spId, lv: L, tier: "C", iv: [15, 15, 15, 15, 15, 15], gb: customGb };
    const f = physicalShare(refMon);
    const atq = f * s.atk + (1 - f) * s.spa;
    const vel = Math.min(150, s.spe);
    const corpo = (s.hp * (s.def + s.spd)) / 2;
    const rende = rotacaoDps60s(refMon, true, BANDO_REF);
    r = { f, atq, vel, corpo, rende };
    CRU_CACHE.set(key, r);
  }
  return r;
}

function getFila(lv: number) {
  const L = Math.max(1, Math.min(30, lv));
  let r = FILA_CACHE.get(L);
  if (!r) {
    const all = DB.species.map((s) => getCru(s.id, L));
    r = {
      atq: all.map((x) => x.atq).sort((a, b) => a - b),
      vel: all.map((x) => x.vel).sort((a, b) => a - b),
      corpo: all.map((x) => x.corpo).sort((a, b) => a - b),
      rende: all.map((x) => x.rende).sort((a, b) => a - b),
    };
    FILA_CACHE.set(L, r);
  }
  return r;
}

function percentileAbove(sorted: readonly number[], v: number): number {
  let menor = 0;
  let igual = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] < v - 1e-9) menor++;
    else if (sorted[i] <= v + 1e-9) igual++;
  }
  return (menor + Math.max(0, igual - 1) / 2) / Math.max(1, sorted.length - 1);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function valeIvExact(mon: PokeMon, ivs: [number, number, number, number, number, number]): number {
  const evalPair = (iv: [number, number, number, number, number, number]): [number, number] => {
    const z: PokeMon = { uid: 0, sp: mon.sp, lv: mon.lv, tier: "C", iv, gb: mon.gb };
    return [rotacaoDps60s(z, false, BANDO_REF), calcHuntHp(z) / (1 - calcDefMitigation(z))];
  };
  const a = evalPair([0, 0, 0, 0, 0, 0]);
  const b = evalPair([31, 31, 31, 31, 31, 31]);
  const c = evalPair(ivs);
  const p0 = clamp01((c[0] - a[0]) / (b[0] - a[0] || 1));
  const p1 = clamp01((c[1] - a[1]) / (b[1] - a[1] || 1));
  return 0.8 * p0 + 0.2 * p1;
}

export function scorePokemon0to10(mon: PokeMon): PokemonScoreBreakdown {
  const sp = getSpecies(mon.sp);
  const tier = tierOf(mon);
  const c = getCru(sp.id, mon.lv, mon.gb);
  const l = getFila(mon.lv);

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

  // Exact HuntDex 4 pillars (`status`, `golpes`, `ivs`, `forca`)
  const speciesStatsScore =
    Math.round(
      10 *
        (0.5 * percentileAbove(l.atq, c.atq) +
          0.25 * percentileAbove(l.vel, c.vel) +
          0.25 * percentileAbove(l.corpo, c.corpo)) *
        10
    ) / 10;

  const topRende = l.rende[l.rende.length - 1] || 1;
  const movesScore = Math.round(10 * clamp01((c.rende / topRende - 0.4) / 0.6) * 10) / 10;
  const ivsScore = Math.round(10 * valeIvExact(mon, ivValues) * 10) / 10;
  const forceScore =
    Math.round(
      Math.min(10, (NOTA_TIER[tier] ?? 4) + 0.5 * Math.min(10, mon.fu ?? 0) + (mon.sh ? 0.5 : 0)) * 10
    ) / 10;

  // Weighted final score (when IVs aren't read yet, re-normalize over the remaining 3 pillars!)
  let s =
    speciesStatsScore * PESO_ANALISE.status +
    movesScore * PESO_ANALISE.golpes +
    forceScore * PESO_ANALISE.forca;
  let q = PESO_ANALISE.status + PESO_ANALISE.golpes + PESO_ANALISE.forca;
  if (hasRealIvs) {
    s += ivsScore * PESO_ANALISE.ivs;
    q += PESO_ANALISE.ivs;
  }
  const overall = Math.round((s / q) * 10) / 10;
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

  // Blue radar highlight: pure Physical (>=65% phys), pure Special (<=35% phys), or Mixed (both!)
  const usesAtk = c.f >= 0.35;
  const usesSpa = c.f <= 0.65;

  return {
    overall,
    overallInt,
    verdict,
    tier,
    speciesStatsScore,
    movesScore,
    ivsScore,
    forceScore,
    hasRealIvs,
    usesAtk,
    usesSpa,
    highlightedAxes: [false, usesAtk, false, usesSpa, false, true],
    ivValues,
    speciesValues,
  };
}

// ===================== LEVEL TIER LIST — EM CAMPO (`tierCampo` + `notasSe`) =====================

function getEvolvablePreEvos(targetSpId: string): string[] {
  const out: string[] = [];
  let cur: string | null = getSpecies(targetSpId).from;
  let guard = 0;
  while (cur && guard++ < 4) {
    out.push(cur);
    cur = SPECIES_MAP.get(cur)?.from ?? null;
  }
  return out;
}

function finalFormsOnly(list: PokeMon[]): PokeMon[] {
  const has = new Set(list.map((m) => m.sp));
  return list.filter((m) => {
    const queue = [m.sp];
    for (let i = 0; i < queue.length; i++) {
      for (const e of getLiveEvolutions(queue[i])) {
        if (has.has(e.to)) return false;
        if (!queue.includes(e.to)) queue.push(e.to);
      }
    }
    return true;
  });
}

const TIER_LIST_CACHE = new Map<string, LevelTierListResult>();

export function computeLevelTierList(player: PlayerState, targetLevel?: number): LevelTierListResult {
  const lv = Math.max(1, Math.min(100, Math.round(targetLevel ?? player.trainerLevel)));
  const allOwned = [...player.party, ...player.box];
  const ownedKey = `${lv}|${player.badges}|${allOwned.map((m) => `${m.sp}:${tierOf(m)}:${m.fu ?? 0}`).join(",")}`;
  const cached = TIER_LIST_CACHE.get(ownedKey);
  if (cached) return cached;
  if (TIER_LIST_CACHE.size > 12) TIER_LIST_CACHE.clear();

  const ownedBestBySp = new Map<string, PokeMon>();
  for (const m of allOwned) {
    const prev = ownedBestBySp.get(m.sp);
    if (!prev || combinedMultiplier(m) > combinedMultiplier(prev)) ownedBestBySp.set(m.sp, m);
  }

  // Available species at this level (final forms only, like HuntDex `finais(poolIdeal(lv))`)
  const idealPool = poolIdealPorNivel(lv, "B");
  const finalPool = finalFormsOnly(idealPool);
  const synPlayer: PlayerState = {
    ...player,
    source: "demo",
    trainerLevel: lv,
    premium: true,
    premiumBonusPercent: 50,
    xpScrollActive: false,
    scrollBonusPercent: 0,
    hudXpBonusPercent: 50,
  };

  // Candidate hunts unlocked near this level
  const candidateHunts = DB.hunts.filter(
    (h) =>
      h.calcLv >= Math.max(1, lv - 16) &&
      h.calcLv <= lv + 5 &&
      getRequiredBadgeForHunt(h.listLv, player.badgeIds, player.badges, false) === null
  );
  const huntsToTest = candidateHunts.length > 0 ? candidateHunts : DB.hunts.slice(0, 12);

  // Representative 5-mon balanced synergy bench (fast step + Trio/Mente baseline)
  const stdBench = ["arcanine", "gyarados", "venusaur", "alakazam", "hitmonlee"].map((sp, i) => ({
    uid: -50 - i,
    sp,
    lv,
    tier: "C" as const,
  }));

  const rawRows: {
    sp: SpeciesData;
    v: number;
    vTierS: number;
    bestHuntId: string | null;
    bestHuntName: string | null;
  }[] = [];

  for (const m of finalPool) {
    const sp = getSpecies(m.sp);
    const benchForM = stdBench.filter((b) => b.sp !== sp.id).slice(0, 5);
    const ownedCopy = ownedBestBySp.get(sp.id);
    const refMon: PokeMon = ownedCopy
      ? { ...ownedCopy, lv }
      : { uid: -1, sp: sp.id, lv, tier: "C" };
    const refMonS: PokeMon = { uid: -2, sp: sp.id, lv, tier: "S" };

    // Fast draft screen across candidate hunts (`rascunhoScore`), then exact `avaliarExato` on top 5 hunts!
    const draftRanked = huntsToTest
      .map((h) => ({ h, sc: rascunhoScore(h, refMon, synPlayer, "trainer_xp", lv) }))
      .filter((x) => x.sc > 0)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 5);

    const huntScores: { id: string; name: string; val: number }[] = [];
    for (const { h } of draftRanked) {
      const { r } = avaliarExato(h, [refMon, ...benchForM], 0, synPlayer, lv);
      const v = r.treinador * penaRisco(r.porBando, r.susto);
      if (v > 0) huntScores.push({ id: h.id, name: h.name, val: v });
    }
    huntScores.sort((a, b) => b.val - a.val);
    const top3 = huntScores.slice(0, 3);
    const v =
      top3.length > 0
        ? 0.95 * top3[0].val + 0.05 * (top3.reduce((s, x) => s + x.val, 0) / top3.length)
        : 0;

    // Exact Tier S evaluation on its top 2 hunts (`notasSe`)
    let vTierS = v;
    for (const th of top3.slice(0, 2)) {
      const hObj = huntsToTest.find((x) => x.id === th.id);
      if (!hObj) continue;
      const { r } = avaliarExato(hObj, [refMonS, ...benchForM], 0, synPlayer, lv);
      const vs = r.treinador * penaRisco(r.porBando, r.susto);
      if (vs > vTierS) vTierS = vs;
    }

    rawRows.push({
      sp,
      v,
      vTierS: Math.max(v, vTierS),
      bestHuntId: top3[0]?.id ?? null,
      bestHuntName: top3[0]?.name ?? null,
    });
  }

  rawRows.sort((a, b) => b.v - a.v);
  const maxV = rawRows[0]?.v || 1;
  const norms = rawRows.map((x) => (x.v / maxV) * 100);
  const mean = norms.reduce((a, b) => a + b, 0) / Math.max(1, norms.length);
  const std = Math.sqrt(norms.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, norms.length));

  const allEntries: LevelTierEntry[] = rawRows.map((row, idx) => {
    const scoreExact = norms[idx];
    const score = Math.max(1, Math.round(scoreExact));
    const scoreTierS = Math.max(score, Math.round((row.vTierS / maxV) * 100));
    const tierBucket: 1 | 2 | 3 | 4 =
      scoreExact >= Math.min(99.5, mean + 1.4 * std)
        ? 1
        : scoreExact >= mean + 0.6 * std
          ? 2
          : scoreExact >= mean - 0.4 * std
            ? 3
            : 4;

    const ownedMon = ownedBestBySp.get(row.sp.id) ?? null;
    let ownership: LevelTierEntry["ownership"] = ownedMon ? "owned" : "none";
    let evolveFromName: string | null = null;
    if (!ownedMon) {
      for (const preId of getEvolvablePreEvos(row.sp.id)) {
        if (ownedBestBySp.has(preId)) {
          ownership = "evolve";
          evolveFromName = getSpecies(preId).name;
          break;
        }
      }
    }

    return {
      speciesId: row.sp.id,
      species: row.sp,
      tierBucket,
      score,
      scoreTierS,
      ownership,
      ownedUid: ownedMon?.uid ?? null,
      ownedMon,
      evolveFromName,
      bestHuntId: row.bestHuntId,
      bestHuntName: row.bestHuntName,
    };
  });

  const LABELS: Record<1 | 2 | 3 | 4, string> = {
    1: "Muito acima da média",
    2: "Acima da média",
    3: "Na média",
    4: "Abaixo da média",
  };
  const tiers = ([1, 2, 3, 4] as const).map((t) => ({
    tier: t,
    label: LABELS[t],
    entries: allEntries.filter((e) => e.tierBucket === t),
  }));

  const result: LevelTierListResult = { level: lv, tiers, allEntries };
  TIER_LIST_CACHE.set(ownedKey, result);
  return result;
}

// ===================== SHAPLEY VALUE BENCH TIER LIST (`tierBanco`) =====================

const FAT = [1, 1, 2, 6, 24, 120];
const SHAPLEY_WEIGHTS = [1, 2, 3, 4, 5].map((n) =>
  Array.from({ length: n }, (_, k) => (FAT[k] * FAT[n - 1 - k]) / FAT[n])
);

const SHAPLEY_CACHE = new Map<string, ShapleyBenchTierListResult>();

/**
 * Exact Shapley Value bench tier list (`tierBanco` from HuntDex):
 * For each top lead on its best hunt at `targetLevel`, places each unique `(types, passive)` bench archetype
 * into its optimal 5-slot bench and averages its marginal XP/h contribution across ALL 2^4 = 16 subset entry orders!
 * Solves combo synergy credit and passive cap distortion cleanly.
 */
export function computeShapleyBenchTierList(
  player: PlayerState,
  targetLevel?: number
): ShapleyBenchTierListResult {
  const lv = Math.max(1, Math.min(100, Math.round(targetLevel ?? player.trainerLevel)));
  const allOwned = [...player.party, ...player.box];
  const ownedSet = new Set(allOwned.map((m) => m.sp));
  const key = `${lv}|${player.badges}|${[...ownedSet].sort().join(",")}`;
  const cached = SHAPLEY_CACHE.get(key);
  if (cached) return cached;
  if (SHAPLEY_CACHE.size > 8) SHAPLEY_CACHE.clear();

  const fieldList = computeLevelTierList(player, lv);
  const pool = finalFormsOnly(poolIdealPorNivel(lv, "C"));
  const synPlayer: PlayerState = {
    ...player,
    source: "demo",
    trainerLevel: lv,
    premium: true,
    premiumBonusPercent: 50,
    xpScrollActive: false,
    scrollBonusPercent: 0,
    hudXpBonusPercent: 50,
  };

  // Pick top 3 distinct-archetype leads at this level with their best hunts
  const topContexts: { hunt: (typeof DB.hunts)[number]; lead: PokeMon; optBench: PokeMon[] }[] = [];
  for (const entry of fieldList.allEntries.slice(0, 4)) {
    if (!entry.bestHuntId) continue;
    const hunt = DB.hunts.find((h) => h.id === entry.bestHuntId);
    if (!hunt) continue;
    const lead: PokeMon = { uid: -1, sp: entry.speciesId, lv, tier: "C" };
    const { bench } = buscaBancoExato(hunt, lead, pool, synPlayer, "trainer_xp", 5, lv);
    topContexts.push({ hunt, lead, optBench: bench });
    if (topContexts.length >= 3) break;
  }

  // Group species with identical (sorted types + passive) — they have identical Shapley bench value!
  const groupMap = new Map<string, PokeMon[]>();
  for (const m of pool) {
    const s = getSpecies(m.sp);
    const gk = `${[...s.types].sort().join(",")}|${s.passive ? `${s.passive.k}:${s.passive.v}` : ""}`;
    let arr = groupMap.get(gk);
    if (!arr) {
      arr = [];
      groupMap.set(gk, arr);
    }
    arr.push(m);
  }
  const groups = [...groupMap.values()];
  const sums = new Map<PokeMon[], number[]>(groups.map((g) => [g, []]));

  for (const { hunt, lead, optBench } of topContexts) {
    const ch = getCompiledHunt(hunt);
    const soloVal = (() => {
      const { r } = avaliarExato(hunt, [lead], 0, synPlayer, lv);
      return r.treinador * penaRisco(r.porBando, r.susto);
    })();
    if (!(soloVal > 0)) continue;

    // Cache fast subset values per bench species-set
    const subMemo = new Map<string, number>();
    const evalSub = (ban: PokeMon[]): number => {
      const ck = ban.map((x) => x.sp).sort().join(",");
      let v = subMemo.get(ck);
      if (v === undefined) {
        const { r } = avaliarExato(hunt, [lead, ...ban], 0, synPlayer, lv);
        v = r.treinador * penaRisco(r.porBando, r.susto);
        subMemo.set(ck, v);
      }
      return v;
    };

    for (const g of groups) {
      const rep = g.find((x) => optBench.some((z) => z.sp === x.sp)) ?? g.find((x) => x.sp !== lead.sp);
      if (!rep) continue;

      let ban = [...optBench];
      let idx = ban.findIndex((x) => x.sp === rep.sp);
      if (idx < 0) {
        // Place `rep` into the best slot of optBench using fast bonus score
        let bestJ = 0;
        let bestScore = -Infinity;
        for (let j = 0; j < ban.length; j++) {
          const testBan = ban.map((z, k) => (k === j ? rep : z));
          const b = bonusRapido(
            lead.sp,
            testBan.map((z) => z.sp),
            false
          );
          const sc = (1 + b.forca) * (1 + b.combo) * (b.veloz >= 0.025 ? 1.2 : 1) * (1 + b.critico);
          if (sc > bestScore) {
            bestScore = sc;
            bestJ = j;
          }
        }
        ban[bestJ] = rep;
        idx = bestJ;
      }

      const resto = ban.filter((_, j) => j !== idx);
      const weights = SHAPLEY_WEIGHTS[resto.length] ?? SHAPLEY_WEIGHTS[0];
      let shapley = 0;
      const subsets = 1 << resto.length;
      for (let mask = 0; mask < subsets; mask++) {
        const sub: PokeMon[] = [];
        for (let j = 0; j < resto.length; j++) if ((mask >> j) & 1) sub.push(resto[j]);
        shapley += weights[sub.length] * (evalSub([...sub, rep]) - evalSub(sub));
      }
      sums.get(g)!.push(shapley / soloVal);
    }
    void ch;
  }

  const flat = [...sums.entries()]
    .filter(([, vals]) => vals.length > 0)
    .flatMap(([g, vals]) => {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      return g.map((m) => ({ sp: m.sp, v: avg }));
    })
    .sort((a, b) => b.v - a.v);

  const topo = Math.max(1e-6, flat[0]?.v ?? 0);
  const allEntries: ShapleyBenchEntry[] = flat.map((row) => {
    const sp = getSpecies(row.sp);
    const tierBucket: 1 | 2 | 3 | 4 =
      row.v >= 0.75 * topo ? 1 : row.v >= 0.5 * topo ? 2 : row.v >= 0.3 * topo ? 3 : 4;
    let ownership: ShapleyBenchEntry["ownership"] = ownedSet.has(row.sp) ? "owned" : "none";
    let evolveFromName: string | null = null;
    if (ownership === "none") {
      for (const preId of getEvolvablePreEvos(row.sp)) {
        if (ownedSet.has(preId)) {
          ownership = "evolve";
          evolveFromName = getSpecies(preId).name;
          break;
        }
      }
    }
    return {
      speciesId: row.sp,
      species: sp,
      tierBucket,
      score: Math.max(0, Math.round((row.v / topo) * 100)),
      marginalPct: Math.round(row.v * 1000) / 10,
      ownership,
      evolveFromName,
    };
  });

  const LABELS: Record<1 | 2 | 3 | 4, string> = {
    1: "Essenciais no banco",
    2: "Fortes no banco",
    3: "Úteis por sinergia",
    4: "Situacionais",
  };
  const tiers = ([1, 2, 3, 4] as const).map((t) => ({
    tier: t,
    label: LABELS[t],
    entries: allEntries.filter((e) => e.tierBucket === t),
  }));

  const result: ShapleyBenchTierListResult = { level: lv, tiers, allEntries };
  SHAPLEY_CACHE.set(key, result);
  return result;
}
