import rawDb from "../data/pokehunt-db.json";
import { BESTIARY_SPECIES_LEVEL } from "../data/bestiaryTables";
import type {
  ComboActive,
  ComboDef,
  EvolutionRule,
  EvolutionStoneKey,
  EvolutionStoneMap,
  HuntData,
  MoveData,
  PassiveKey,
  PokeMon,
  PokemonTier,
  SpeciesData,
  TeamSynergySummary,
  TrainerTreeNode,
  TrainerTreeState,
} from "./types";

interface PokehuntDB {
  meta: {
    source: string;
    extractedAt: string;
    speciesCount: number;
    movesCount: number;
    huntsCount: number;
  };
  constants: {
    tierBonus: Record<PokemonTier, number>;
    maxFusion: Record<PokemonTier, number>;
    fusionStep: number;
    shinyMult: number;
    skinBonus: number;
    hpMult: number;
    atkMult: number;
    moveDmgMult: number;
    baseCrit: number;
    highCrit: number;
    critMult: number;
    comboCap: number;
    comboMaxDex: number;
    synergyRules: {
      degraus: { n: number; bonus: number }[];
      banco: number;
      teto: number;
    };
    typePerks: Record<string, { k: PassiveKey; v: [number, number, number] }>;
    xpDecayStart: number;
    xpDecayEnd: number;
    xpAboveBonusPerLv: number;
    xpAboveMaxLv: number;
  };
  typeChart: Record<string, { x2: string[]; half: string[]; zero: string[] }>;
  combos: ComboDef[];
  trainerTree: TrainerTreeNode[];
  bestiaryTargets: Record<string, number>;
  species: SpeciesData[];
  moves: Record<string, MoveData>;
  hunts: HuntData[];
}

export const DB = rawDb as unknown as PokehuntDB;

export const RARE_CANDY_GOLD_PRICE = 2500; // Verified from chunk-core.js (F5 = 2500)
export const MAX_LIVE_KANTO_DEX = 151; // PokéHunt live Kanto dex cap

export const SPECIES_MAP = new Map<string, SpeciesData>(
  DB.species.map((s) => [s.id, s])
);
export const HUNT_MAP = new Map<string, HuntData>(
  DB.hunts.map((h) => [h.id, h])
);
export const TREE_NODE_MAP = new Map<string, TrainerTreeNode>(
  DB.trainerTree.map((n) => [n.id, n])
);

const FALLBACK_SPECIES: SpeciesData = {
  id: "unknown",
  dex: 999,
  name: "Desconhecido",
  types: ["normal"],
  hp: 60,
  atk: 60,
  def: 60,
  spa: 60,
  spd: 60,
  spe: 60,
  catchRate: 45,
  expYield: 100,
  growth: "medium-fast",
  evolves: [],
  from: null,
  passive: null,
  learnset: [[1, "tackle"]],
};

// Safe species lookup (NEVER crashes on unknown/new event species!)
export function getSpecies(speciesId: string): SpeciesData {
  return SPECIES_MAP.get(speciesId) ?? { ...FALLBACK_SPECIES, id: speciesId, name: speciesId };
}

export const TYPE_PT: Record<string, string> = {
  normal: "Normal",
  fire: "Fogo",
  water: "Água",
  electric: "Elétrico",
  grass: "Planta",
  ice: "Gelo",
  fighting: "Lutador",
  poison: "Veneno",
  ground: "Terra",
  flying: "Voador",
  psychic: "Psíquico",
  bug: "Inseto",
  rock: "Pedra",
  ghost: "Fantasma",
  dragon: "Dragão",
  dark: "Sombrio",
  steel: "Aço",
  fairy: "Fada",
};

export const PASSIVE_PT: Record<PassiveKey, string> = {
  forca: "passiva de dano",
  critico: "passiva de crítico",
  veloz: "passiva de velocidade",
  duro: "passiva de defesa",
  drena: "passiva de dreno",
  xp: "passiva de XP",
  ouro: "passiva de PokeGold (+ouro/captura/chefe)",
  efeito: "passiva de efeito",
  regen: "passiva de regeneração",
  esquiva: "passiva de esquiva",
  cura: "passiva de cura",
  fantasma: "passiva fantasma (atravessa paredes)",
  doce: "passiva de Rare Candy (+chance)",
  anda: "passiva de movimento",
};

export const PASSIVE_SHORT_PT: Record<PassiveKey, string> = {
  forca: "Dano",
  critico: "Crítico",
  veloz: "Velocidade",
  duro: "Defesa",
  drena: "Dreno",
  xp: "XP",
  ouro: "Ouro",
  efeito: "Efeito",
  regen: "Regen",
  esquiva: "Esquiva",
  cura: "Cura",
  fantasma: "Fantasma",
  doce: "Rare Candy",
  anda: "Passos",
};

// Excluded self-KO / non-repeatable moves (verified from chunk-core.js Cu table)
export const EXCLUDED_COMBAT_MOVES = new Set([
  "self_destruct",
  "explosion",
  "mind_blown",
  "dream_eater",
  "snore",
  "fake_out",
  "last_resort",
  "focus_punch",
  "belch",
  "synchronoise",
]);

// Kanto-live evolutions only (filters out Gen 2-4 evolutions like Magnezone/Scizor not yet live in Kanto!)
export function getLiveEvolutions(speciesId: string): EvolutionRule[] {
  const sp = SPECIES_MAP.get(speciesId);
  if (!sp || !sp.evolves.length) return [];
  return sp.evolves.filter((e) => {
    const target = SPECIES_MAP.get(e.to);
    return Boolean(target && target.dex <= MAX_LIVE_KANTO_DEX);
  });
}

// Exact 6d32 IV distribution CDF from chunk-PUQMWZ7K.js for tierOf()
const IV_DIST_CDF: number[] = (() => {
  let dp = [1];
  for (let i = 0; i < 6; i++) {
    const next = new Array(dp.length + 31).fill(0);
    for (let s = 0; s < dp.length; s++) {
      for (let v = 0; v <= 31; v++) {
        next[s + v] += dp[s];
      }
    }
    dp = next;
  }
  const total = 32 ** 6;
  const cdf: number[] = [];
  let acc = 0;
  for (let s = 0; s < dp.length; s++) {
    acc += dp[s];
    cdf.push(acc / total);
  }
  return cdf;
})();

// Exact PokéHunt cumulative tier cutoffs (`oa, ta, na, no` in chunk-core-full.mjs)
const TIER_CUT_S = 1 - 1 / 4096;
const TIER_CUT_A = TIER_CUT_S - 1 / 256;
const TIER_CUT_B = TIER_CUT_A - 1 / 16;
const TIER_CUT_C = TIER_CUT_B - 1 / 4;

export function calcIvQuantile(
  iv: readonly number[] | undefined,
  tb?: number
): number | null {
  if (!iv || iv.length !== 6) return null;
  const sum = iv.reduce((a, b) => a + b, 0);
  const clamped = Math.max(0, Math.min(186, Math.round(sum)));
  const prev = clamped > 0 ? IV_DIST_CDF[clamped - 1] : 0;
  const curr = IV_DIST_CDF[clamped];
  const tbFrac = ((tb ?? 32768) + 0.5) / 65536;
  return prev + (curr - prev) * tbFrac;
}

export function tierOf(mon: PokeMon): PokemonTier {
  if (mon.tr) return mon.tr;
  if (mon.tier) return mon.tier;
  const quantile = calcIvQuantile(mon.iv, mon.tb);
  if (quantile === null) return "C";
  if (quantile >= TIER_CUT_S) return "S";
  if (quantile >= TIER_CUT_A) return "A";
  if (quantile >= TIER_CUT_B) return "B";
  if (quantile >= TIER_CUT_C) return "C";
  return "D";
}

// Exact PokéHunt badge-gate table (`Vk` / `gp` in chunk-ROYBPCOJ.js):
// Hunts of level L require the highest Gym Badge with `recLv <= L && recLv < 100`.
export const BADGE_GATES = [
  { id: "pewter", leader: "Brock", city: "Pewter", recLv: 20 },
  { id: "cerulean", leader: "Misty", city: "Cerulean", recLv: 30 },
  { id: "vermilion", leader: "Lt. Surge", city: "Vermilion", recLv: 40 },
  { id: "celadon", leader: "Erika", city: "Celadon", recLv: 50 },
  { id: "fuchsia", leader: "Koga", city: "Fuchsia", recLv: 60 },
  { id: "saffron", leader: "Sabrina", city: "Saffron", recLv: 70 },
  { id: "cinnabar", leader: "Blaine", city: "Cinnabar", recLv: 90 },
] as const;

export function getRequiredBadgeForHunt(
  huntLv: number,
  badgeIds: readonly string[],
  badgeCount = 0,
  isLive = false
): { id: string; leader: string; city: string; recLv: number } | null {
  let req: (typeof BADGE_GATES)[number] | null = null;
  for (const g of BADGE_GATES) {
    if (g.recLv <= huntLv) req = g;
  }
  if (!req) return null;

  // Use authoritative `badgeIds` when available; gracefully infer from numeric `badges` on legacy/demo snapshots
  if (badgeIds.length > 0) {
    return badgeIds.includes(req.id) ? null : { ...req };
  }
  if (badgeCount > 0) {
    const reqIdx = BADGE_GATES.findIndex((g) => g.id === req!.id);
    return badgeCount > reqIdx ? null : { ...req };
  }
  return isLive ? { ...req } : null;
}

export function ivPercent(mon: PokeMon): number {
  if (!mon.iv || mon.iv.length !== 6) {
    const t = tierOf(mon);
    return t === "S" ? 96 : t === "A" ? 86 : t === "B" ? 74 : t === "C" ? 58 : 42;
  }
  const sum = mon.iv.reduce((a, b) => a + b, 0);
  return Math.round((sum / 186) * 1000) / 10;
}

// Effective IV% weights the Pokémon's primary attacking stat + Speed + HP/Def (ignores unused Atk/SpA!)
export function effectiveIvPercent(mon: PokeMon): { pct: number; verdict: "elite" | "bom" | "mediano" | "fraco" } {
  const sp = getSpecies(mon.sp);
  if (!mon.iv || mon.iv.length !== 6) {
    const base = ivPercent(mon);
    return {
      pct: base,
      verdict: base >= 85 ? "elite" : base >= 70 ? "bom" : base >= 55 ? "mediano" : "fraco",
    };
  }
  const [hp, atk, def, spa, spd, spe] = mon.iv;
  const offIv = sp.spa > sp.atk ? spa : atk;
  const weighted = (offIv * 3 + spe * 2.5 + hp * 1.5 + def + spd) / (31 * 9);
  const pct = Math.round(weighted * 1000) / 10;
  const verdict = pct >= 84 ? "elite" : pct >= 68 ? "bom" : pct >= 52 ? "mediano" : "fraco";
  return { pct, verdict };
}

const IV_TYPICAL_BY_TIER: Record<PokemonTier, number> = {
  D: 13.6,
  C: 19,
  B: 22.5,
  A: 26,
  S: 28.5,
};

export function ivStatBonus(mon: PokeMon | undefined, idx: number): number {
  if (!mon) return 0;
  if (mon.iv && mon.iv[idx] !== undefined) return (mon.iv[idx] - 15) / 2;
  if (!mon.tr && !mon.tier) return 0;
  const typ = IV_TYPICAL_BY_TIER[tierOf(mon)] ?? 15;
  return (typ - 15) / 2;
}

export function maxFusionOf(_mon?: PokeMon): number {
  // PokéHunt V0.57: Fusion goes up to +10 in ALL Tiers (D, C, B, A, S)!
  return 10;
}

export function effectiveLevel(lv: number): number {
  return lv <= 100 ? lv : 100 + (lv - 100) / 2;
}

export function combinedMultiplier(mon: PokeMon): number {
  const t = tierOf(mon);
  const tierVal = DB.constants.tierBonus[t] ?? 0;
  const skinVal = mon.ms || mon.sk ? DB.constants.skinBonus : 0;
  const shinyMult = mon.sh ? DB.constants.shinyMult : 1;
  const fu = Math.max(0, Math.min(10, mon.fu ?? 0));
  const fusionMult = 1 + DB.constants.fusionStep * fu;
  return (1 + tierVal + skinVal) * shinyMult * fusionMult;
}

// Exact PokéHunt `la` stone/token table (`chunk-core.js` / `chunk-game.js`, `$g` / `h3`):
// Both item evolutions AND trade evolutions ("token") consume a specific key from `pokeState.pedras`!
export const EVOLUTION_STONE_MAP: Record<string, EvolutionStoneKey> = {
  raichu: "thunder",
  jolteon: "thunder",
  nidoqueen: "moon",
  nidoking: "moon",
  clefable: "moon",
  wigglytuff: "moon",
  ninetales: "fire",
  arcanine: "fire",
  flareon: "fire",
  vileplume: "leaf",
  victreebel: "leaf",
  exeggutor: "leaf",
  poliwrath: "water",
  cloyster: "water",
  starmie: "water",
  vaporeon: "water",
  alakazam: "token",
  machamp: "token",
  golem: "token",
  gengar: "token",
};

export const STONE_LABEL_PT: Record<EvolutionStoneKey, string> = {
  fire: "Fire Stone",
  water: "Water Stone",
  thunder: "Thunder Stone",
  leaf: "Leaf Stone",
  moon: "Moon Stone",
  token: "Magic Token",
};

export function getRequiredEvolutionStone(toSpeciesId: string): EvolutionStoneKey | null {
  return EVOLUTION_STONE_MAP[toSpeciesId] ?? null;
}

export function checkRequiredStones(
  stones: EvolutionStoneKey[],
  pedras?: EvolutionStoneMap
): { ok: boolean; missing: EvolutionStoneKey[] } {
  if (stones.length === 0 || pedras === undefined) return { ok: true, missing: [] };
  const neededCounts: Partial<Record<EvolutionStoneKey, number>> = {};
  for (const s of stones) neededCounts[s] = (neededCounts[s] ?? 0) + 1;
  const missing: EvolutionStoneKey[] = [];
  for (const [k, qty] of Object.entries(neededCounts) as [EvolutionStoneKey, number][]) {
    if ((pedras[k] ?? 0) < qty) missing.push(k);
  }
  return { ok: missing.length === 0, missing };
}

// Exact PokéHunt O5() fodder protection: never sacrifice shiny, favorite, seasonal/custom skin,
// refined, nicknamed, foldered, tier-locked, or market-listed Pokémon!
export function isProtectedFusionFodder(
  mon: PokeMon,
  listedUids?: ReadonlySet<number>
): boolean {
  return Boolean(
    mon.sh ||
      mon.fv ||
      mon.ms !== undefined && mon.ms !== false ||
      mon.sk !== undefined && mon.sk !== "" ||
      (mon.rf ?? 0) > 0 ||
      (typeof mon.nk === "string" && mon.nk.trim().length > 0) ||
      Boolean(mon.fd) ||
      Boolean(mon.lockTier) ||
      listedUids?.has(mon.uid)
  );
}

// Exact PokéHunt fusion costs (`x5`, `P5`, `w5` in `chunk-core.js`)
const FUSION_CHANCE_TABLE = [0.5, 0.4, 0.3, 0.2, 0.15, 0.1] as const;

export function calcFusionCost(nextFu: number): { candies: number; gold: number; chancePct: number } {
  const n = Math.max(1, Math.floor(nextFu));
  const chance = FUSION_CHANCE_TABLE[Math.min(FUSION_CHANCE_TABLE.length - 1, n - 1)];
  return {
    candies: 10 * n,
    gold: 1000 * n,
    chancePct: Math.round(chance * 100),
  };
}

export function calcHuntHp(mon: PokeMon, trainerLevel?: number): number {
  const sp = getSpecies(mon.sp);
  const base = sp.hp + (mon.rf ?? 0) * 3 + ivStatBonus(mon, 0);
  const lvEff = effectiveLevel(effectiveLevelOf(mon, trainerLevel));
  return Math.floor(
    (Math.floor((2 * base * lvEff) / 100) + lvEff + 10) *
      DB.constants.hpMult *
      combinedMultiplier(mon)
  );
}

export function calcHuntAtkStat(mon: PokeMon, isPhysical?: boolean, trainerLevel?: number): number {
  const sp = getSpecies(mon.sp);
  const atk = sp.atk;
  const spa = sp.spa;
  let stat: number;
  if (isPhysical === undefined) {
    stat = Math.max(atk, spa) + (mon.rf ?? 0) * 3 + ivStatBonus(mon, spa > atk ? 3 : 1);
  } else {
    stat = (isPhysical ? atk : spa) + (mon.rf ?? 0) * 3 + ivStatBonus(mon, isPhysical ? 1 : 3);
  }
  const lvEff = effectiveLevel(effectiveLevelOf(mon, trainerLevel));
  const maxVal = Math.max(
    4,
    Math.round(((stat * lvEff) / 50 + 4) * DB.constants.atkMult * combinedMultiplier(mon))
  );
  return (Math.round(maxVal * 0.7) + maxVal) / 2;
}

// V0.57 Player Pokémon attack interval (`s1` in chunk-ROYBPCOJ.js): 2300 - spe * 5, clamped [1200, 2400] ms
export function calcAttackIntervalMs(mon: PokeMon): number {
  const sp = getSpecies(mon.sp);
  const spe = sp.spe + ivStatBonus(mon, 5);
  return Math.round(Math.max(1200, Math.min(2400, 2300 - spe * 5)));
}

// Wild Pokémon attack interval (`yo` in chunk-ROYBPCOJ.js): still uses 2700 - spe * 10, clamped [1200, 2400] ms
export function calcWildAttackIntervalMs(spe: number): number {
  return Math.round(Math.max(1200, Math.min(2400, 2700 - spe * 10)));
}

export function calcDefMitigation(
  mon: PokeMon,
  trainerLevel?: number,
  side?: "physical" | "special"
): number {
  const sp = getSpecies(mon.sp);
  const baseDef =
    side === "physical"
      ? sp.def + (mon.rf ?? 0) * 3 + ivStatBonus(mon, 2)
      : side === "special"
        ? sp.spd + (mon.rf ?? 0) * 3 + ivStatBonus(mon, 4)
        : (sp.def + sp.spd) / 2 +
          (mon.rf ?? 0) * 3 +
          (ivStatBonus(mon, 2) + ivStatBonus(mon, 4)) / 2;
  const r = baseDef * (effectiveLevel(effectiveLevelOf(mon, trainerLevel)) / 50) * combinedMultiplier(mon);
  return Math.min(0.6, r / (r + 100));
}

// Full GBA type effectiveness (used in GYMS — includes 4x, 0.25x, and 0x immunities!)
export function rawTypeEffectiveness(moveType: string, targetTypes: string[]): number {
  const chart = DB.typeChart[moveType];
  if (!chart) return 1;
  let mult = 1;
  for (const t of targetTypes) {
    if (chart.zero.includes(t)) mult *= 0;
    else if (chart.x2.includes(t)) mult *= 2;
    else if (chart.half.includes(t)) mult *= 0.5;
  }
  return mult;
}

// PokéHunt HUNT type chart sa(): >1 -> 2x, <1 (including 0x!) -> 0.5x, else 1x (verified from Wiki & chunk-core.js!)
export function pokehuntTypeMult(moveType: string, targetTypes: string[]): number {
  if (!targetTypes.length) return 1;
  const raw = rawTypeEffectiveness(moveType, targetTypes);
  if (raw > 1) return 2;
  if (raw < 1) return 0.5;
  return 1;
}

export function targetPowerScale(targets: number): number {
  if (targets === 3) return 1;
  if (targets === 8) return 0.6;
  const o = Math.log(1 / 0.6) / Math.log(8 / 3);
  return Math.round(Math.pow(3, o) * 20) / 20;
}

// Exact V0.57 Ro(move): high-crit moves (25% vs 12.5% base, 2.0x crit multiplier in hunts) normalize by 1.125 / 1.25 = 0.90!
export function moveEffectivePower(move: MoveData): number {
  if (move.id === "tackle") return move.power;
  const base = (76 + 0.3 * move.power) * 0.511 * targetPowerScale(move.targets);
  if (move.highCrit) {
    return (base * 1.125) / 1.25;
  }
  return base;
}

export function calcMoveDamage(
  mon: PokeMon,
  move: MoveData,
  targetTypes: string[],
  typeMoveBonus = 0,
  trainerLevel?: number
): number {
  const sp = getSpecies(mon.sp);
  const atk = calcHuntAtkStat(mon, move.isPhysical, trainerLevel);
  const stab = sp.types.includes(move.type) ? 1.5 : 1;
  const eff = pokehuntTypeMult(move.type, targetTypes);
  return Math.round(
    atk *
      (moveEffectivePower(move) / 40) *
      stab *
      eff *
      DB.constants.moveDmgMult *
      (1 + typeMoveBonus)
  );
}

export function getPokemonMoves(mon: PokeMon, forBattle = false): MoveData[] {
  const sp = getSpecies(mon.sp);
  const isValid = (id: string) =>
    Boolean(DB.moves[id]) &&
    id !== "tackle" &&
    (!forBattle || !EXCLUDED_COMBAT_MOVES.has(id));

  // Exact PokéHunt `as(e)` + `O1(e)` + `C1(sp, lv, list)` (`chunk-ROYBPCOJ.js`, T1 = true, pe = 5):
  // In live PokéHunt, `mon.gb` ONLY stores the 2 base moves (`xa = 3` incl. tackle) while `as(e)`
  // ALWAYS merges the species' unlocked learnset (`W(sp, lv)`) + `mon.gk` on top of `mon.gb`,
  // then caps to 5 non-tackle moves (`pe = 5`) prioritizing the species' current learnset!
  const srcLearnset = sp.huntLearnset ?? sp.learnset ?? [];
  const learnsetIds: string[] = [];
  for (const [lv, id] of [...srcLearnset].sort((a, b) => a[0] - b[0])) {
    if (lv <= mon.lv && isValid(id) && !learnsetIds.includes(id)) {
      learnsetIds.push(id);
    }
  }
  const learnsetSet = new Set(learnsetIds);

  const nonTackle: string[] = [];
  const addNonTackle = (id: string) => {
    if (isValid(id) && !nonTackle.includes(id)) nonTackle.push(id);
  };

  // 1. Base moves from mon.gb (Le(e))
  if (mon.gb && mon.gb.length > 0) {
    for (const id of mon.gb) addNonTackle(id);
  }
  // 2. All species learnset moves unlocked up to mon.lv (O1(e) -> W(sp, lv))
  for (const id of learnsetIds) addNonTackle(id);
  // 3. Any extra/rerolled moves in mon.gk (O1(e) -> e.gk)
  if (mon.gk && mon.gk.length > 0) {
    for (const id of mon.gk) addNonTackle(id);
  }

  // 4. Exact PokéHunt C1() 5-move cap (`pe = 5`): prioritize current learnset over stale legacy gb/gk
  let capped = nonTackle;
  if (nonTackle.length > 5) {
    const keep = new Set(
      nonTackle
        .map((id, idx) => ({ id, idx, rank: learnsetSet.has(id) ? 1 : 2 }))
        .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
        .slice(0, 5)
        .map((x) => x.id)
    );
    capped = nonTackle.filter((id) => keep.has(id));
  }

  const ids = DB.moves["tackle"] ? ["tackle", ...capped] : [...capped];
  const list = ids.map((id) => DB.moves[id]).filter(Boolean);

  // 5. Exact Ge(..., mon.og) custom bar order
  if (mon.og && mon.og.length > 0) {
    const orderMap = new Map(mon.og.map((id, i) => [id, i]));
    list.sort((a, b) => {
      if (a.id === "tackle") return 1;
      if (b.id === "tackle") return -1;
      return (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99);
    });
  }
  return list;
}

export function evoRoot(speciesId: string): string {
  let curr = speciesId;
  for (let i = 0; i < 8; i++) {
    const parent = SPECIES_MAP.get(curr)?.from;
    if (!parent) break;
    curr = parent;
  }
  return curr;
}

function matchesCombo(typeLists: string[][], need: [string, number][], distinct: boolean): boolean {
  if (!distinct) {
    return need.every(([type, count]) => typeLists.filter((tl) => tl.includes(type)).length >= count);
  }
  const reqs = need.flatMap(([type, count]) => Array.from({ length: count }, () => type));
  const used = new Array(typeLists.length).fill(false);
  const dfs = (idx: number): boolean => {
    if (idx >= reqs.length) return true;
    for (let i = 0; i < typeLists.length; i++) {
      if (!used[i] && typeLists[i].includes(reqs[idx])) {
        used[i] = true;
        if (dfs(idx + 1)) return true;
        used[i] = false;
      }
    }
    return false;
  };
  return dfs(0);
}

export function evaluateTeamSynergies(party: PokeMon[], activeIndex = 0): TeamSynergySummary {
  const speciesIds = party.map((m) => m.sp);

  // 1. Gen-1 unique-species Combos (Oe)
  const uniqueGen1Types = [...new Set(speciesIds)]
    .map((id) => SPECIES_MAP.get(id))
    .filter((s): s is SpeciesData => Boolean(s && s.dex >= 1 && s.dex <= DB.constants.comboMaxDex))
    .map((s) => s.types);

  const combos: ComboActive[] = DB.combos
    .filter((c) => matchesCombo(uniqueGen1Types, c.need, c.distinct))
    .map((c) => ({ id: c.id, name: c.name, pct: c.pct }));

  const comboPct = Math.min(
    DB.constants.comboCap,
    combos.reduce((acc, c) => acc + c.pct, 0)
  );

  // 2. Repeated-Type counts across the 6 slots (Nt)
  const typeCounts = new Map<string, number>();
  for (const id of speciesIds) {
    const types = new Set(SPECIES_MAP.get(id)?.types ?? []);
    for (const t of types) {
      typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
    }
  }

  const typeMoveBonuses: Record<string, number> = {};
  const typePerksRaw: Record<string, number> = {};
  for (const [type, count] of typeCounts.entries()) {
    for (const step of DB.constants.synergyRules.degraus) {
      if (count >= step.n) {
        typeMoveBonuses[type] = step.bonus;
        break;
      }
    }
    const perk = DB.constants.typePerks[type];
    if (perk && count >= 2) {
      const bonusVal = count >= 6 ? perk.v[2] : count >= 4 ? perk.v[1] : perk.v[0];
      typePerksRaw[perk.k] = (typePerksRaw[perk.k] ?? 0) + bonusVal;
    }
  }
  const typePerks: Record<string, number> = {};
  for (const [k, pct] of Object.entries(typePerksRaw)) {
    const cap = k === "regen" ? 0.3 : 0.15;
    typePerks[k] = Math.min(cap, pct / 100);
  }

  // 3. Bench passives (`Xl` in chunk-ROYBPCOJ.js): 50% of max passive per unique evo line, capped at 10% per stat (`fantasma`, `cura`, `ouro` do NOT lend!)
  const benchByStatAndRoot = new Map<string, Map<string, number>>();
  party.forEach((mon, idx) => {
    if (idx === activeIndex) return;
    const passive = SPECIES_MAP.get(mon.sp)?.passive;
    if (!passive || passive.k === "fantasma" || passive.k === "cura" || passive.k === "ouro") return;
    const root = evoRoot(mon.sp);
    if (!benchByStatAndRoot.has(passive.k)) benchByStatAndRoot.set(passive.k, new Map());
    const rootMap = benchByStatAndRoot.get(passive.k)!;
    rootMap.set(root, Math.max(rootMap.get(root) ?? 0, passive.v));
  });

  const benchPassives: Record<string, number> = {};
  for (const [stat, rootMap] of benchByStatAndRoot.entries()) {
    let sumPct = 0;
    for (const v of rootMap.values()) sumPct += v;
    benchPassives[stat] = Math.min(
      DB.constants.synergyRules.teto,
      (sumPct * DB.constants.synergyRules.banco) / 100
    );
  }

  const leadPassive = party[activeIndex]
    ? SPECIES_MAP.get(party[activeIndex].sp)?.passive ?? null
    : null;

  const statTotal = (k: PassiveKey): number => {
    const own = leadPassive && leadPassive.k === k ? leadPassive.v / 100 : 0;
    return own + (benchPassives[k] ?? 0) + (typePerks[k] ?? 0);
  };

  return {
    combos,
    comboPct,
    typeMoveBonuses,
    typePerks,
    benchPassives,
    leadPassive,
    totalDamageBonus: statTotal("forca") + comboPct / 100,
    totalCritBonus: statTotal("critico"),
    totalSpeedBonus: statTotal("veloz"),
    totalDefenseBonus: Math.min(0.5, statTotal("duro")),
    totalDrainBonus: statTotal("drena"),
    totalXpBonus: statTotal("xp"),
    totalRegenBonus: statTotal("regen"),
    totalDodgeBonus: statTotal("esquiva"),
    totalEffectBonus: statTotal("efeito"),
    totalCandyBonus: statTotal("doce"),
  };
}

export function calcCombatLevelScale(huntCalcLv: number, monLv: number): number {
  const o = Math.min(huntCalcLv, 100) - Math.min(monLv, 100);
  if (o <= 0) return Math.pow(1.07, Math.max(-10, o));
  const t = Math.min(o, 15);
  return Math.pow(1.1, Math.min(t, 5)) * Math.pow(1.35, Math.max(0, t - 5));
}

export function calcXpLevelMult(huntCalcLv: number, level: number): number {
  const o = level - huntCalcLv;
  if (o < 0) return 1 + DB.constants.xpAboveBonusPerLv * Math.min(DB.constants.xpAboveMaxLv, -o);
  if (o <= DB.constants.xpDecayStart) return 1;
  if (o >= DB.constants.xpDecayEnd) return 0;
  return (DB.constants.xpDecayEnd - o) / (DB.constants.xpDecayEnd - DB.constants.xpDecayStart);
}

export function xpForPokemonLevel(growth: string, lv: number): number {
  if (lv <= 1) return 0;
  if (lv > 100) return Math.floor(xpForPokemonLevel(growth, 100) * Math.pow(lv / 100, 3));
  const cube = lv ** 3;
  switch (growth) {
    case "fast":
      return Math.floor((4 * cube) / 5);
    case "medium-fast":
      return cube;
    case "medium-slow":
      return Math.max(0, Math.floor((6 / 5) * cube - 15 * lv * lv + 100 * lv - 140));
    case "slow":
      return Math.floor((5 * cube) / 4);
    case "erratic":
      return lv < 50
        ? Math.floor((cube * (100 - lv)) / 50)
        : lv < 68
          ? Math.floor((cube * (150 - lv)) / 100)
          : lv < 98
            ? Math.floor((cube * Math.floor((1911 - 10 * lv) / 3)) / 500)
            : Math.floor((cube * (160 - lv)) / 100);
    case "fluctuating":
      return lv < 15
        ? Math.floor((cube * (Math.floor((lv + 1) / 3) + 24)) / 50)
        : lv < 36
          ? Math.floor((cube * (lv + 14)) / 50)
          : Math.floor((cube * (Math.floor(lv / 2) + 32)) / 50);
    default:
      return cube;
  }
}

// Exact PokéHunt effective level in field/party (`X1(e, trainerLv)` in chunk-PUQMWZ7K.js)
export function effectiveLevelOf(mon: PokeMon, trainerLevel?: number): number {
  if (trainerLevel == null || !Number.isFinite(trainerLevel)) return mon.lv;
  return Math.max(1, Math.min(mon.lv, Math.floor(trainerLevel)));
}

// Exact PokéHunt Pokémon XP bar progress (`ag(e)` / `id(Sn)` in chunk-PUQMWZ7K.js)
export function xpProgressOf(mon: PokeMon): {
  pct: number;
  xpInLevel: number;
  xpForNext: number;
  xpRemaining: number;
  isMax: boolean;
} | null {
  if (typeof mon.xp !== "number" || !Number.isFinite(mon.xp)) return null;
  if (mon.lv >= 100) {
    return { pct: 100, xpInLevel: 0, xpForNext: 0, xpRemaining: 0, isMax: true };
  }
  const sp = getSpecies(mon.sp);
  const curFloor = xpForPokemonLevel(sp.growth, mon.lv);
  const nextFloor = xpForPokemonLevel(sp.growth, mon.lv + 1);
  const span = Math.max(1, nextFloor - curFloor);
  const xpInLevel = Math.max(0, Math.min(span, Math.floor(mon.xp - curFloor)));
  const xpRemaining = Math.max(0, Math.ceil(nextFloor - mon.xp));
  const pct = Math.max(0, Math.min(100, Math.round((xpInLevel / span) * 1000) / 10));
  return { pct, xpInLevel, xpForNext: span, xpRemaining, isMax: false };
}

export function calcTrainerTreeBonuses(tree: TrainerTreeState | undefined) {
  const res = { dano: 0, xp: 0, crit: 0, cura: 0, bolas: 0, banco: 0, aviso: 0, pocoesMs: 0, spent: 0 };
  if (!tree?.n) return res;
  for (const [id, lv] of Object.entries(tree.n)) {
    const node = TREE_NODE_MAP.get(id);
    if (!node || lv <= 0) continue;
    const clamped = Math.min(node.niveis, lv);
    res.spent += clamped * node.custo;
    if (node.ef === "dano") res.dano += clamped * node.passo;
    else if (node.ef === "xp") res.xp += clamped * node.passo;
    else if (node.ef === "crit") res.crit += clamped * node.passo;
    else if (node.ef === "cura") res.cura += clamped * node.passo;
    else if (node.ef === "bolas") res.bolas += clamped * node.passo;
    else if (node.ef === "banco") res.banco += clamped * node.passo;
    else if (node.ef === "aviso") res.aviso += clamped * node.passo;
    else if (node.ef === "pocoes") res.pocoesMs += clamped * node.passo;
  }
  return res;
}

// Exact Prof. Oak payout (up() from chunk-core.js)
const OAK_TIER_WEIGHT: Record<PokemonTier, number> = { D: 1, C: 1.25, B: 1.5, A: 2, S: 3 };
export function calcOakPayout(tier: PokemonTier, shiny = false, hasSkin = false): number {
  return Math.max(1, Math.round(Math.min(333, 60 * OAK_TIER_WEIGHT[tier] * (shiny ? 3 : 1) * (hasSkin ? 2 : 1))));
}

// Exact Bestiary cumulative catches for rank r (1..40): 250 * (2^r - 1)
export function bestiaryCumulative(rank: number): number {
  return rank <= 0 ? 0 : 250 * (Math.pow(2, rank) - 1);
}

// Exact Bestiary Gold claim cost for rank r (V0.56/V0.57 NIVEL table)
export function bestiaryClaimCost(speciesId: string, rank: number): number {
  const w = BESTIARY_SPECIES_LEVEL[speciesId] ?? DB.bestiaryTargets[speciesId] ?? 30;
  const base = Math.max(2500, Math.round((40 * w * w + 750 * w) / 100) * 100);
  return base * Math.pow(2, Math.max(0, rank - 1));
}

export function getSpriteUrl(speciesId: string, shiny = false): string {
  return `https://pokehunt.com.br/assets/pokemon/gba/front/${shiny ? "shiny/" : ""}${encodeURIComponent(speciesId)}.png`;
}

export function formatMonLabel(mon: PokeMon): string {
  const sp = SPECIES_MAP.get(mon.sp);
  return mon.nk || sp?.name || mon.sp;
}

// Exact PokéHunt 60-second single-target DPS loop ug(mon)
export function calcExactSingleDps(
  mon: PokeMon,
  targetTypes: string[] = [],
  trainerLevel?: number
): number {
  const intervalMs = calcAttackIntervalMs(mon);
  const moves = getPokemonMoves(mon);
  const dmgs = moves.map((m) => calcMoveDamage(mon, m, targetTypes, 0, trainerLevel));
  const cds = moves.map((m) => (m.id === "tackle" ? 0 : Math.max(intervalMs, m.cdSec * 1000)));
  const readyAt = moves.map(() => 0);
  const tackleIdx = moves.findIndex((m) => m.id === "tackle");

  let total = 0;
  for (let t = 0; t < 60_000; t += intervalMs) {
    let bestIdx = -1;
    let bestDmg = -1;
    for (let i = 0; i < moves.length; i++) {
      if (i === tackleIdx || readyAt[i] > t) continue;
      if (dmgs[i] > bestDmg) {
        bestDmg = dmgs[i];
        bestIdx = i;
      }
    }
    const pick = bestIdx >= 0 ? bestIdx : tackleIdx >= 0 && readyAt[tackleIdx] <= t ? tackleIdx : -1;
    if (pick >= 0) {
      total += dmgs[pick];
      readyAt[pick] = t + cds[pick];
    }
  }
  return total / 60;
}

// Exact PokéHunt "Força" score (de / me from chunk-TNG22N4M.js)
export function calcPokehuntForce(
  mon: PokeMon,
  wildSpeciesIds: string[] = [],
  precomputedDps?: number,
  trainerLevel?: number
): number {
  const sp = getSpecies(mon.sp);
  const ownForca = sp.passive?.k === "forca" ? 1 + sp.passive.v / 100 : 1;
  const critMult = 1 + DB.constants.baseCrit * (DB.constants.critMult - 1);
  const rawDps = precomputedDps ?? calcExactSingleDps(mon, [], trainerLevel);
  const dps = Math.round(rawDps * ownForca * critMult);
  const hp = calcHuntHp(mon, trainerLevel);
  const mit = calcDefMitigation(mon, trainerLevel);
  const ehp = hp / (1 - mit);
  const baseForce = Math.sqrt(ehp * Math.max(1, dps));

  if (wildSpeciesIds.length === 0) return Math.round(baseForce);

  let outSum = 0;
  let inSum = 0;
  for (const wid of wildSpeciesIds) {
    const wsp = SPECIES_MAP.get(wid);
    if (!wsp) continue;
    const outM = Math.max(...sp.types.map((t) => pokehuntTypeMult(t, wsp.types)));
    const inM = Math.max(...wsp.types.map((t) => pokehuntTypeMult(t, sp.types)));
    outSum += outM;
    inSum += inM;
  }
  const typeFactor = inSum > 0 && outSum > 0 ? Math.sqrt(outSum / inSum) : 1;
  return Math.round(baseForce * typeFactor);
}
