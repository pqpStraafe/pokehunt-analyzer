import { BESTIARY_HUNT_RITMO, BESTIARY_HUNT_RITMO_NEW } from "../data/bestiaryTables";
import { getCompiledHunt } from "./huntdexCore";
import {
  DB,
  TREE_NODE_MAP,
  bestiaryClaimCost,
  bestiaryCumulative,
  calcCombatLevelScale,
  calcOakPayout,
  calcPokehuntForce,
  calcTrainerTreeBonuses,
  calcXpLevelMult,
  getRequiredBadgeForHunt,
  getSpecies,
  rawTypeEffectiveness,
  tierOf,
} from "./pokehuntMath";
import type {
  BallId,
  BestiaryHuntPlan,
  BestiarySpeciesRate,
  EqRule,
  HuntAnalysis,
  HuntData,
  PlayerState,
  PokeMon,
  PokemonTier,
  PotionId,
  PotionRule,
  TrainerTreeNode,
} from "./types";

// =========================================================================
// 1. EXACT 8 KANTO GYMS & 15 ROUTE CHALLENGERS (verified from chunk-core.js)
// =========================================================================
export interface GymDef {
  id: string;
  city: string;
  leader: string;
  type: string;
  badge: string;
  recLv: number;
  feeGold: number;
  statusNote: string | null;
  team: { sp: string; lv: number; tier: PokemonTier; fu?: number }[];
}

export const GYM_DEFS: GymDef[] = [
  {
    id: "pewter",
    city: "Pewter",
    leader: "Brock",
    type: "rock",
    badge: "Boulder",
    recLv: 20,
    feeGold: 1500,
    statusNote: null,
    team: [
      { sp: "geodude", lv: 22, tier: "C" },
      { sp: "onix", lv: 24, tier: "C" },
    ],
  },
  {
    id: "cerulean",
    city: "Cerulean",
    leader: "Misty",
    type: "water",
    badge: "Cascade",
    recLv: 30,
    feeGold: 3000,
    statusNote: "Confusão 20%",
    team: [
      { sp: "staryu", lv: 33, tier: "C" },
      { sp: "starmie", lv: 36, tier: "C" },
    ],
  },
  {
    id: "vermilion",
    city: "Vermilion",
    leader: "Lt. Surge",
    type: "electric",
    badge: "Thunder",
    recLv: 40,
    feeGold: 5000,
    statusNote: "Paralisia 30%",
    team: [
      { sp: "voltorb", lv: 39, tier: "B", fu: 3 },
      { sp: "pikachu", lv: 36, tier: "B", fu: 3 },
      { sp: "raichu", lv: 42, tier: "B", fu: 3 },
    ],
  },
  {
    id: "celadon",
    city: "Celadon",
    leader: "Erika",
    type: "grass",
    badge: "Rainbow",
    recLv: 50,
    feeGold: 8000,
    statusNote: "Sono 20%",
    team: [
      { sp: "victreebel", lv: 47, tier: "B", fu: 2 },
      { sp: "tangela", lv: 42, tier: "B", fu: 2 },
      { sp: "vileplume", lv: 47, tier: "B", fu: 2 },
    ],
  },
  {
    id: "fuchsia",
    city: "Fuchsia",
    leader: "Koga",
    type: "poison",
    badge: "Soul",
    recLv: 60,
    feeGold: 12000,
    statusNote: "Veneno 35%",
    team: [
      { sp: "koffing", lv: 58, tier: "B", fu: 2 },
      { sp: "muk", lv: 60, tier: "B", fu: 2 },
      { sp: "koffing", lv: 58, tier: "B", fu: 2 },
      { sp: "weezing", lv: 64, tier: "B", fu: 2 },
    ],
  },
  {
    id: "saffron",
    city: "Saffron",
    leader: "Sabrina",
    type: "psychic",
    badge: "Marsh",
    recLv: 70,
    feeGold: 16000,
    statusNote: "Confusão 25%",
    team: [
      { sp: "kadabra", lv: 54, tier: "B", fu: 1 },
      { sp: "mr_mime", lv: 53, tier: "B", fu: 1 },
      { sp: "venomoth", lv: 54, tier: "B", fu: 1 },
      { sp: "alakazam", lv: 71, tier: "B", fu: 1 },
    ],
  },
  {
    id: "cinnabar",
    city: "Cinnabar",
    leader: "Blaine",
    type: "fire",
    badge: "Volcano",
    recLv: 90,
    feeGold: 22000,
    statusNote: "Queimadura 25%",
    team: [
      { sp: "growlithe", lv: 69, tier: "B", fu: 2 },
      { sp: "ponyta", lv: 67, tier: "B", fu: 2 },
      { sp: "rapidash", lv: 69, tier: "B", fu: 2 },
      { sp: "arcanine", lv: 92, tier: "B", fu: 2 },
    ],
  },
  {
    id: "viridian",
    city: "Viridian",
    leader: "Giovanni",
    type: "ground",
    badge: "Earth",
    recLv: 100,
    feeGold: 30000,
    statusNote: null,
    team: [
      { sp: "rhyhorn", lv: 90, tier: "C" },
      { sp: "dugtrio", lv: 92, tier: "C" },
      { sp: "nidoqueen", lv: 94, tier: "C" },
      { sp: "nidoking", lv: 96, tier: "C" },
      { sp: "rhydon", lv: 100, tier: "C" },
    ],
  },
];

export interface ChallengerDef {
  id: string;
  name: string;
  minLv: number;
  gold: number;
  xp: number;
  candy: number;
  team: { sp: string; lv: number }[];
}

export const CHALLENGER_DEFS: ChallengerDef[] = [
  { id: "ben", name: "Ben", minLv: 4, gold: 4000, xp: 3100, candy: 1, team: [{ sp: "rattata", lv: 6 }, { sp: "ekans", lv: 7 }] },
  { id: "rick", name: "Rick", minLv: 6, gold: 6000, xp: 5200, candy: 1, team: [{ sp: "caterpie", lv: 9 }, { sp: "weedle", lv: 9 }, { sp: "metapod", lv: 10 }] },
  { id: "liam", name: "Liam", minLv: 7, gold: 7000, xp: 6200, candy: 1, team: [{ sp: "geodude", lv: 7 }, { sp: "sandshrew", lv: 8 }] },
  { id: "janice", name: "Janice", minLv: 10, gold: 10000, xp: 8800, candy: 3, team: [{ sp: "pidgey", lv: 12 }, { sp: "nidoran_f", lv: 13 }, { sp: "oddish", lv: 12 }] },
  { id: "marcos", name: "Marcos", minLv: 15, gold: 15000, xp: 14000, candy: 3, team: [{ sp: "geodude", lv: 17 }, { sp: "machop", lv: 18 }, { sp: "onix", lv: 19 }] },
  { id: "ned", name: "Ned", minLv: 20, gold: 20000, xp: 18700, candy: 4, team: [{ sp: "poliwag", lv: 22 }, { sp: "goldeen", lv: 23 }, { sp: "magikarp", lv: 20 }, { sp: "tentacool", lv: 24 }] },
  { id: "nancy", name: "Nancy", minLv: 25, gold: 25000, xp: 23400, candy: 4, team: [{ sp: "pikachu", lv: 27 }, { sp: "meowth", lv: 28 }, { sp: "clefairy", lv: 28 }] },
  { id: "edmond", name: "Edmond", minLv: 30, gold: 30000, xp: 28600, candy: 5, team: [{ sp: "machop", lv: 32 }, { sp: "shellder", lv: 33 }, { sp: "tentacruel", lv: 35 }] },
  { id: "hitoshi", name: "Hitoshi", minLv: 40, gold: 40000, xp: 38000, candy: 6, team: [{ sp: "mankey", lv: 42 }, { sp: "primeape", lv: 44 }, { sp: "machoke", lv: 45 }] },
  { id: "johan", name: "Johan", minLv: 50, gold: 50000, xp: 47300, candy: 8, team: [{ sp: "abra", lv: 50 }, { sp: "kadabra", lv: 53 }, { sp: "drowzee", lv: 52 }, { sp: "hypno", lv: 55 }] },
  { id: "benny", name: "Benny", minLv: 60, gold: 60000, xp: 57700, candy: 9, team: [{ sp: "pidgeotto", lv: 62 }, { sp: "fearow", lv: 64 }, { sp: "dodrio", lv: 65 }, { sp: "pidgeot", lv: 65 }] },
  { id: "lola", name: "Lola", minLv: 70, gold: 70000, xp: 67600, candy: 10, team: [{ sp: "ninetales", lv: 72 }, { sp: "persian", lv: 72 }, { sp: "wigglytuff", lv: 74 }, { sp: "cloyster", lv: 75 }] },
  { id: "thomas", name: "Thomas", minLv: 80, gold: 80000, xp: 77000, candy: 11, team: [{ sp: "growlithe", lv: 80 }, { sp: "arcanine", lv: 85 }, { sp: "tauros", lv: 84 }, { sp: "snorlax", lv: 85 }] },
  { id: "gaven", name: "Gaven", minLv: 90, gold: 90000, xp: 86300, candy: 13, team: [{ sp: "nidoking", lv: 92 }, { sp: "exeggutor", lv: 92 }, { sp: "dewgong", lv: 92 }, { sp: "gyarados", lv: 95 }] },
  { id: "nicolas", name: "Nicolas", minLv: 100, gold: 100000, xp: 96200, candy: 15, team: [{ sp: "dratini", lv: 98 }, { sp: "dragonair", lv: 100 }, { sp: "aerodactyl", lv: 102 }, { sp: "dragonite", lv: 105 }] },
];

export interface GymReadiness {
  gym: GymDef;
  beaten: boolean;
  isNext: boolean;
  verdict: "pronto" | "arriscado" | "falta_nivel";
  ratio: number; // your team effective power / gym team power
  counterTeam: { mon: PokeMon; effectiveScore: number; typeEdge: number }[];
  note: string;
}

function gymMatchupScore(
  mon: PokeMon,
  enemyTeam: { sp: string; lv: number }[],
  recLv: number,
  trainerCap: number
): { score: number; edge: number } {
  const sp = getSpecies(mon.sp);
  // Gyms cap effective Pokémon level at min(100, trainerLevel) and apply D1 under-level penalty!
  const cap = Math.min(100, trainerCap);
  const effLv = Math.min(cap, mon.lv);
  const nf = effLv < recLv ? calcCombatLevelScale(recLv, effLv) : 1;
  let outAvg = 0;
  let inAvg = 0;
  for (const foe of enemyTeam) {
    const fsp = getSpecies(foe.sp);
    // Gyms use FULL GBA type chart (4x, 2x, 0.5x, 0.25x, 0x!)
    const bestOut = Math.max(...sp.types.map((t) => rawTypeEffectiveness(t, fsp.types)));
    const worstIn = Math.max(...fsp.types.map((t) => rawTypeEffectiveness(t, sp.types)));
    outAvg += Math.max(0.25, bestOut);
    inAvg += Math.max(0.25, worstIn);
  }
  outAvg /= enemyTeam.length;
  inAvg /= enemyTeam.length;
  const edge = Math.sqrt(outAvg / inAvg);
  const baseForce = calcPokehuntForce(mon, [], undefined, cap);
  return { score: Math.round((baseForce * edge) / nf), edge: Math.round(edge * 100) / 100 };
}

export function evaluateGyms(player: PlayerState): GymReadiness[] {
  const allMons = [...player.party, ...player.box];
  const cap = Math.min(100, player.trainerLevel);
  // Deduplicate by species keeping strongest effective copy for Gym battles
  const bySpecies = new Map<string, PokeMon>();
  for (const m of allMons) {
    const prev = bySpecies.get(m.sp);
    if (!prev || calcPokehuntForce(m, [], undefined, cap) > calcPokehuntForce(prev, [], undefined, cap)) {
      bySpecies.set(m.sp, m);
    }
  }
  const uniqueMons = [...bySpecies.values()];

  const hasExplicitBadgeIds = player.badgeIds.length > 0;
  let foundNext = false;
  return GYM_DEFS.map((gym, idx) => {
    const beaten = hasExplicitBadgeIds
      ? player.badgeIds.includes(gym.id) || player.badgeIds.includes(gym.badge.toLowerCase())
      : player.badges > idx;
    const isNext = !beaten && !foundNext;
    if (isNext) foundNext = true;

    const slots = gym.team.length;
    const ranked = uniqueMons
      .map((mon) => {
        const res = gymMatchupScore(mon, gym.team, gym.recLv, cap);
        return { mon, effectiveScore: res.score, typeEdge: res.edge };
      })
      .sort((a, b) => b.effectiveScore - a.effectiveScore)
      .slice(0, slots);

    const yourPower = ranked.reduce((a, b) => a + b.effectiveScore, 0);
    const gymPower = gym.team.reduce((a, foe, i) => {
      const fakeMon: PokeMon = { uid: -i - 1, sp: foe.sp, lv: foe.lv, tier: foe.tier, fu: foe.fu ?? 0 };
      return a + calcPokehuntForce(fakeMon);
    }, 0);

    const ratio = gymPower > 0 ? Math.round((yourPower / gymPower) * 100) / 100 : 0;
    const verdict: GymReadiness["verdict"] =
      ratio >= 1.05 ? "pronto" : ratio >= 0.78 ? "arriscado" : "falta_nivel";

    const note =
      verdict === "pronto"
        ? `Time tem vantagem sólida (${Math.round(ratio * 100)}% do poder do líder). Passivas e combos NÃO valem em Ginásios — só Nível, Tier, Fusão e tabela GBA completa!`
        : verdict === "arriscado"
          ? `Luta apertada (${Math.round(ratio * 100)}%). Subir seus ${slots} counters para perto do Nv ${gym.recLv} elimina a penalidade de nível.`
          : `Falta nível/poder (${Math.round(ratio * 100)}%). Abaixo do Nv ${gym.recLv} você sofre penalidade pesada de dano causado e recebido.`;

    return { gym, beaten, isNext, verdict, ratio, counterTeam: ranked, note };
  });
}

export interface ChallengerOpportunity {
  challenger: ChallengerDef;
  beaten: boolean;
  unlocked: boolean;
  beatableNow: boolean;
}

export function evaluateChallengers(player: PlayerState): ChallengerOpportunity[] {
  const beatenSet = new Set(player.beatenChallengers);
  const maxPartyLv = [...player.party, ...player.box].reduce((m, p) => Math.max(m, p.lv), 1);

  return CHALLENGER_DEFS.map((c) => {
    const beaten = beatenSet.has(c.id);
    const unlocked = player.trainerLevel >= c.minLv;
    const bossMaxLv = Math.max(...c.team.map((t) => t.lv));
    const beatableNow = !beaten && unlocked && maxPartyLv >= bossMaxLv - 4;
    return { challenger: c, beaten, unlocked, beatableNow };
  });
}

// =========================================================================
// 2. TRAINER TREE v2 OPTIMAL BUILD PLANNER
// =========================================================================
export interface TreeRecommendation {
  node: TrainerTreeNode;
  currentLv: number;
  maxLv: number;
  unlocked: boolean;
  priorityRank: number;
  reason: string;
}

const META_TREE_ORDER: { id: string; reason: string }[] = [
  { id: "dano", reason: "Desbloqueia o ramo Caçada (+0,3% dano/nv, pré-requisito para XP I e II)" },
  { id: "xp", reason: "Maior ROI do jogo: +0,4% XP permanente por ponto (até +4%)" },
  { id: "xp2", reason: "Empilha +0,4% XP permanente por ponto (total +8% XP no ramo Caçada)" },
  { id: "dano2", reason: "Fecha o ramo Caçada com +3% de dano extra em todas as hunts" },
  { id: "crit", reason: "Ramo Pokédex: +0,3% chance de crítico/nv (escala forte com DPS)" },
  { id: "crit2", reason: "Empilha +3% crítico extra (total +6% crítico) e desbloqueia direto XP III" },
  { id: "xp3", reason: "Fecha o teto de +10% XP da Árvore do Treinador (só precisa de Crítico II)!" },
  { id: "banco", reason: "Ramo Ouro: +5% Exp. Share para upar seu banco passivamente" },
  { id: "banco2", reason: "Empilha +10% Exp. Share total no banco" },
  { id: "bolas", reason: "Ramo Ouro: -5% no custo de todas as Pokébolas (melhora Lucro/h)" },
  { id: "bolas2", reason: "Fecha -10% no custo de Pokébolas (excelente p/ Bestiário e Tier S)" },
  { id: "pocoes", reason: "Ramo Equipe: -0,2s no cooldown das poções por ponto (até -2s)" },
  { id: "pocoes2", reason: "Empilha mais -2s no cooldown das poções (de 10s até 6s!)" },
  { id: "aviso", reason: "Ramo Pokédex: +50 PG/nv por espécie nova registrada na Pokédex" },
  { id: "cura", reason: "Ramo Equipe: +0,1%/nv de cura passiva fora de combate" },
  { id: "cura2", reason: "Ramo Equipe: +0,05%/nv extra de cura passiva" },
  { id: "revive", reason: "Ramo Equipe: reduz cooldown do Revive em -6s/nv" },
  { id: "revive2", reason: "Ramo Equipe: reduz cooldown do Revive em mais -9s/nv" },
];

export function evaluateTrainerTree(player: PlayerState) {
  const bonuses = calcTrainerTreeBonuses(player.trainerTree);
  const totalPoints = Math.min(180, Math.floor(Math.max(0, player.trainerLevel)));
  const unspent = Math.max(0, totalPoints - bonuses.spent);
  const levels = player.trainerTree.n ?? {};

  const recommendations: TreeRecommendation[] = [];
  META_TREE_ORDER.forEach((item, idx) => {
    const node = TREE_NODE_MAP.get(item.id);
    if (!node) return;
    const currentLv = levels[node.id] ?? 0;
    if (currentLv >= node.niveis) return;
    const unlocked = node.pede.every((req) => (levels[req] ?? 0) >= (TREE_NODE_MAP.get(req)?.niveis ?? 10));
    recommendations.push({
      node,
      currentLv,
      maxLv: node.niveis,
      unlocked,
      priorityRank: idx + 1,
      reason: item.reason,
    });
  });

  // Sort unlocked first in meta order
  recommendations.sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || a.priorityRank - b.priorityRank);

  return {
    bonuses,
    totalPoints,
    spent: bonuses.spent,
    unspent,
    recommendations: recommendations.slice(0, 6),
  };
}

// =========================================================================
// 3. BESTIARY ARBITRAGE & DAY CARE BREEDING
// =========================================================================
export interface BestiaryOpportunity {
  speciesId: string;
  name: string;
  catches: number;
  claimedRank: number;
  nextRank: number;
  nextThreshold: number;
  progressPct: number;
  claimCostGold: number;
  readyToClaim: boolean;
  bonusLabel: string;
}

export function evaluateBestiary(player: PlayerState) {
  let totalClaimedRanks = 0;
  let totalTierBonusPct = 0;
  let totalStunBonusPct = 0;

  for (const [, rank] of Object.entries(player.bestiaryClaimed)) {
    for (let r = 1; r <= rank; r++) {
      totalClaimedRanks++;
      if (r % 4 === 0) totalStunBonusPct += 1;
      else totalTierBonusPct += 1;
    }
  }

  const opportunities: BestiaryOpportunity[] = [];
  const allSpeciesKeys = new Set([
    ...Object.keys(player.bestiary),
    ...Object.keys(DB.bestiaryTargets),
  ]);

  for (const spId of allSpeciesKeys) {
    const sp = getSpecies(spId);
    if (sp.dex > 151) continue;
    const catches = player.bestiary[spId] ?? 0;
    const claimedRank = player.bestiaryClaimed[spId] ?? 0;
    const nextRank = claimedRank + 1;
    if (nextRank > 40) continue;
    const nextThreshold = bestiaryCumulative(nextRank);
    const claimCostGold = bestiaryClaimCost(spId, nextRank);
    const readyToClaim = catches >= nextThreshold;
    const progressPct = Math.min(100, Math.round((catches / nextThreshold) * 100));

    // Surface ready-to-claim OR close (>=30%) OR ultra-cheap 2,500 PG arbitrage targets!
    if (readyToClaim || progressPct >= 30 || (claimCostGold <= 5000 && catches > 0)) {
      opportunities.push({
        speciesId: spId,
        name: sp.name,
        catches,
        claimedRank,
        nextRank,
        nextThreshold,
        progressPct,
        claimCostGold,
        readyToClaim,
        bonusLabel: nextRank % 4 === 0 ? "+1% Tonto global" : "+1% A/S/Shiny global",
      });
    }
  }

  // Sort: Ready to claim (cheapest gold first!) -> Highest progress / cheapest gold arbitrage
  opportunities.sort((a, b) => {
    if (a.readyToClaim !== b.readyToClaim) return a.readyToClaim ? -1 : 1;
    if (a.readyToClaim) return a.claimCostGold - b.claimCostGold;
    return b.progressPct / Math.log10(b.claimCostGold + 10) - a.progressPct / Math.log10(a.claimCostGold + 10);
  });

  // Also list top 4 cheapest 2,500 PG Kanto species for Bestiary Arbitrage!
  const cheapArbitrage = Object.entries(DB.bestiaryTargets)
    .filter(([id, w]) => w <= 5 && getSpecies(id).dex <= 151)
    .slice(0, 6)
    .map(([id]) => ({
      speciesId: id,
      name: getSpecies(id).name,
      costRank1: bestiaryClaimCost(id, 1),
      catches: player.bestiary[id] ?? 0,
    }));

  return {
    totalClaimedRanks,
    totalTierBonusPct,
    totalStunBonusPct,
    readyCount: opportunities.filter((o) => o.readyToClaim).length,
    opportunities: opportunities.slice(0, 8),
    cheapArbitrage,
  };
}

// =========================================================================
// 3B. EXACT V0.56/V0.57 BESTIARY PLANNER (`criarBestiario` from HuntDex)
// =========================================================================
const BESTIARY_PRIMEIRO = 250;
const BESTIARY_MAX_RANK = 40;
const BESTIARY_SHINY_BASE = 10 / 3 / (355 * 24); // 1 in 2,556
const BESTIARY_BALL_RATE: Record<BallId, number> = {
  free: 0.2,
  poke: 0.4,
  great: 0.5,
  ultra: 0.6,
  master: 1.0,
};

export function bestiaryExpectedHuntKph(hunt: HuntData): number {
  const exact = BESTIARY_HUNT_RITMO[hunt.id] ?? BESTIARY_HUNT_RITMO_NEW[hunt.id];
  if (exact) return exact[1];
  const vals = Object.values(BESTIARY_HUNT_RITMO);
  const dist = (x: [number, number]) => Math.abs(x[0] - hunt.calcLv);
  const minDist = Math.min(...vals.map(dist));
  const near = vals
    .filter((x) => dist(x) <= Math.max(5, minDist))
    .map((x) => x[1])
    .sort((a, b) => a - b);
  const mid = near.length >> 1;
  return near.length % 2 ? near[mid] : (near[mid - 1] + near[mid]) / 2;
}

export function bestiaryStunChance(hunt: HuntData): number {
  // Exact PokéHunt stun calibration: ~1 Tier S per 168h at 75% ball catch rate
  return Math.min(1, 4096 / 168 / (bestiaryExpectedHuntKph(hunt) * 0.75));
}

function bestiaryRankForCatches(n: number): number {
  let r = 0;
  while (r < BESTIARY_MAX_RANK && n >= bestiaryCumulative(r + 1)) r++;
  return r;
}

function bestiaryRankAdvance(fromN: number, toN: number): { rare: number; stun: number } {
  const out = { rare: 0, stun: 0 };
  for (let k = bestiaryRankForCatches(fromN) + 1; k <= BESTIARY_MAX_RANK; k++) {
    const start = Math.max(fromN, bestiaryCumulative(k - 1));
    const end = Math.min(toN, bestiaryCumulative(k));
    if (end <= start) break;
    const size = BESTIARY_PRIMEIRO * 2 ** (k - 1);
    const frac = (end - start) / size;
    if (k % 4 === 0) out.stun += frac;
    else out.rare += frac;
  }
  return out;
}

export interface BestiaryPlannerSummary {
  totalClaimedRanks: number;
  rareBonusPct: number;
  stunBonusPct: number;
  readyQueue: {
    sp: string;
    name: string;
    rank: number;
    costGold: number;
    gives: "raro" | "tonto";
    cumulativeGold: number;
  }[];
  totalReadyGold: number;
  bestBalancedHunt: BestiaryHuntPlan | null;
  topHuntsByRanks: BestiaryHuntPlan[];
  almostThere: {
    sp: string;
    name: string;
    catches: number;
    remaining: number;
    nextRank: number;
    gives: "raro" | "tonto";
    costGold: number;
    bestHuntName: string | null;
    bestHuntId: string | null;
    hoursAtBestHunt: number | null;
  }[];
}

export function evaluateBestiaryPlanner(
  player: PlayerState,
  analyses: HuntAnalysis[],
  ballId: BallId = "poke",
  hours = 24
): BestiaryPlannerSummary {
  const catchRate = BESTIARY_BALL_RATE[ballId] ?? 0.4;
  let rareRanks = 0;
  let stunRanks = 0;

  const readyItems: { sp: string; name: string; rank: number; costGold: number; gives: "raro" | "tonto" }[] = [];
  const nearItems: {
    sp: string;
    name: string;
    catches: number;
    remaining: number;
    nextRank: number;
    gives: "raro" | "tonto";
    costGold: number;
  }[] = [];

  for (const sp of DB.species) {
    const catches = Math.max(0, Math.floor(player.bestiary[sp.id] ?? 0));
    const reached = bestiaryRankForCatches(catches);
    const claimed = Math.min(reached, Math.max(0, Math.floor(player.bestiaryClaimed[sp.id] ?? 0)));
    const st = Math.floor(claimed / 4);
    stunRanks += st;
    rareRanks += claimed - st;

    for (let r = claimed + 1; r <= reached; r++) {
      readyItems.push({
        sp: sp.id,
        name: sp.name,
        rank: r,
        costGold: bestiaryClaimCost(sp.id, r),
        gives: r % 4 === 0 ? "tonto" : "raro",
      });
    }
    if (reached < BESTIARY_MAX_RANK && catches > 0) {
      const nextR = reached + 1;
      const rem = bestiaryCumulative(nextR) - catches;
      nearItems.push({
        sp: sp.id,
        name: sp.name,
        catches,
        remaining: rem,
        nextRank: nextR,
        gives: nextR % 4 === 0 ? "tonto" : "raro",
        costGold: bestiaryClaimCost(sp.id, nextR),
      });
    }
  }

  readyItems.sort((a, b) => a.costGold - b.costGold || a.rank - b.rank);
  let runningGold = 0;
  const readyQueue = readyItems.map((it) => {
    runningGold += it.costGold;
    return { ...it, cumulativeGold: runningGold };
  });

  const rareFrac = rareRanks * 0.01;
  const stunFrac = stunRanks * 0.01;
  const analysisByHunt = new Map(analyses.map((a) => [a.hunt.id, a]));

  const huntPlans: BestiaryHuntPlan[] = [];
  const bestHuntForSpecies = new Map<string, { huntId: string; huntName: string; rate: number }>();

  for (const h of DB.hunts) {
    const locked = getRequiredBadgeForHunt(h.listLv, player.badgeIds, player.badges, player.source === "live");
    if (locked !== null) continue;
    const ha = analysisByHunt.get(h.id);
    if (!ha && h.calcLv > player.trainerLevel + 5) continue;

    const kph = ha?.killsPerHour ?? bestiaryExpectedHuntKph(h);
    if (!(kph > 0)) continue;

    const shinyProb = Math.min(1, BESTIARY_SHINY_BASE * (1 + rareFrac));
    const stunBase = bestiaryStunChance(h);
    const stunProb = Math.min(1, stunBase * (1 + stunFrac));
    const ballsPerHour = kph * (shinyProb + (1 - shinyProb) * stunProb);
    const catchesPerHour = ballsPerHour * catchRate;

    const tierAProb = h.calcLv >= 26 ? Math.min(1, (1 / 256) * (1 + rareFrac)) : 0;
    const tierSProb = h.calcLv >= 41 ? Math.min(1, (1 / 4096) * (1 + rareFrac)) : 0;

    const ch = getCompiledHunt(h);
    let rareDay = 0;
    let stunDay = 0;
    const speciesRates: BestiarySpeciesRate[] = [];

    for (const a of ch.alvos) {
      const spObj = getSpecies(a.sp);
      const catches = Math.max(0, Math.floor(player.bestiary[a.sp] ?? 0));
      const reached = bestiaryRankForCatches(catches);
      const claimed = Math.min(reached, Math.max(0, Math.floor(player.bestiaryClaimed[a.sp] ?? 0)));
      const nextR = Math.min(BESTIARY_MAX_RANK, reached + 1);
      const rem = reached < BESTIARY_MAX_RANK ? bestiaryCumulative(nextR) - catches : 0;
      const rate = spObj.isLegendary ? 0 : catchesPerHour * a.p;
      const adv = bestiaryRankAdvance(catches, catches + rate * hours);
      rareDay += adv.rare;
      stunDay += adv.stun;

      if (rate > 0) {
        const prevBest = bestHuntForSpecies.get(a.sp);
        if (!prevBest || rate > prevBest.rate) {
          bestHuntForSpecies.set(a.sp, { huntId: h.id, huntName: h.name, rate });
        }
      }

      speciesRates.push({
        sp: a.sp,
        name: spObj.name,
        rank: reached,
        claimedRank: claimed,
        readyRanks: Math.max(0, reached - claimed),
        catches,
        remainingForNext: rem,
        nextGives: nextR % 4 === 0 ? "tonto" : "raro",
        sharePct: Math.round(a.p * 100),
        catchesPerHour: Math.round(rate * 10) / 10,
        hoursToNextRank: rate > 0 ? Math.round((rem / rate) * 10) / 10 : 9999,
      });
    }

    speciesRates.sort((a, b) => a.hoursToNextRank - b.hoursToNextRank);
    huntPlans.push({
      hunt: h,
      killsPerHour: Math.round(kph),
      catchesPerHour: Math.round(catchesPerHour * 10) / 10,
      stunPct: Math.round(stunProb * 10000) / 100,
      ballsPerHour: Math.round(ballsPerHour * 10) / 10,
      ranksPerDay: Math.round((rareDay + stunDay) * 100) / 100,
      rareRanksPerDay: Math.round(rareDay * 100) / 100,
      stunRanksPerDay: Math.round(stunDay * 100) / 100,
      tierAPerHour: Math.round(ballsPerHour * tierAProb * 1000) / 1000,
      tierSPerHour: Math.round(ballsPerHour * tierSProb * 10000) / 10000,
      shinyPerHour: Math.round(kph * shinyProb * 1000) / 1000,
      trainerXpPerHour: ha?.trainerXpPerHour ?? 0,
      fastestSpecies: speciesRates[0] ?? null,
      species: speciesRates,
    });
  }

  huntPlans.sort(
    (a, b) =>
      b.ranksPerDay - a.ranksPerDay ||
      (a.fastestSpecies?.hoursToNextRank ?? 9999) - (b.fastestSpecies?.hoursToNextRank ?? 9999)
  );

  const topXp = Math.max(0, ...huntPlans.map((x) => x.trainerXpPerHour));
  const bestBalancedHunt =
    topXp > 0
      ? huntPlans
          .filter((x) => x.trainerXpPerHour >= topXp * 0.97)
          .reduce<BestiaryHuntPlan | null>((best, x) => (!best || x.ranksPerDay > best.ranksPerDay ? x : best), null)
      : huntPlans[0] ?? null;

  nearItems.sort((a, b) => a.remaining - b.remaining);
  const almostThere = nearItems.slice(0, 14).map((it) => {
    const spot = bestHuntForSpecies.get(it.sp);
    return {
      ...it,
      bestHuntName: spot?.huntName ?? null,
      bestHuntId: spot?.huntId ?? null,
      hoursAtBestHunt: spot && spot.rate > 0 ? Math.round((it.remaining / spot.rate) * 10) / 10 : null,
    };
  });

  return {
    totalClaimedRanks: rareRanks + stunRanks,
    rareBonusPct: rareRanks,
    stunBonusPct: stunRanks,
    readyQueue,
    totalReadyGold: runningGold,
    bestBalancedHunt,
    topHuntsByRanks: huntPlans.slice(0, 15),
    almostThere,
  };
}

export function evaluateDayCare(player: PlayerState) {
  const frags = player.dayCare?.frag ?? 0;
  const shinyChancePct = Math.min(100, Math.round((1 / 60 + Math.min(20, frags) * 0.05) * 1000) / 10);
  const fragsFor100 = Math.max(0, 20 - frags);

  // Find best Tier S/A breeding pairs in Box+Party!
  const all = [...player.party, ...player.box].filter((m) => getSpecies(m.sp).dex <= 151);
  const dittos = all
    .filter((m) => m.sp === "ditto")
    .sort((a, b) => (tierOf(b) === "S" ? 4 : tierOf(b) === "A" ? 3 : 1) - (tierOf(a) === "S" ? 4 : tierOf(a) === "A" ? 3 : 1));
  const highTiers = all
    .filter((m) => m.sp !== "ditto" && (tierOf(m) === "S" || tierOf(m) === "A"))
    .sort((a, b) => calcPokehuntForce(b) - calcPokehuntForce(a));

  let bestPairText = "Coloque dois Pokémon da mesma família (ou + Ditto) de Tier A ou S para não reduzir o teto do ovo!";
  if (dittos[0] && highTiers[0]) {
    bestPairText = `Melhor casal: ${getSpecies(highTiers[0].sp).name} (${tierOf(highTiers[0])}) + Ditto (${tierOf(dittos[0])}) — teto do filhote será o menor Tier entre os dois.`;
  } else if (highTiers.length > 0) {
    bestPairText = `Busque um par ${tierOf(highTiers[0])}+ ou Ditto ${tierOf(highTiers[0])}+ para cruzar com seu ${getSpecies(highTiers[0].sp).name} (${tierOf(highTiers[0])}).`;
  }

  return {
    frags,
    shinyChancePct,
    fragsFor100,
    hatchHours: player.premium ? 8 : 20,
    bestPairText,
    activeEggs: Object.entries(player.dayCare?.ovos ?? {}).filter(([, v]) => Boolean(v)),
  };
}

// =========================================================================
// 4. ECONOMY & POKÉBALL PROFIT OPTIMIZER (Fixes negative Lucro/h!)
// =========================================================================
export interface BallProfitRow {
  ball: "free" | "poke" | "great" | "ultra";
  label: string;
  price: number;
  estCostPerCatch: number;
  avgOakReturn: number;
  netPerCatch: number;
  verdict: string;
  recommendedRule: string;
}

export function evaluateEconomy(player: PlayerState, bestHunt?: HuntAnalysis) {
  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const ballDiscount = Math.max(0.9, 1 - tree.bolas);
  const huntLv = bestHunt?.hunt.calcLv ?? player.trainerLevel;

  // Expected average Oak payout per caught wild at huntLv
  const avgOak =
    huntLv >= 41
      ? Math.round(0.683 * calcOakPayout("D") + 0.25 * calcOakPayout("C") + 0.0625 * calcOakPayout("B") + 0.004 * calcOakPayout("A") + 0.00024 * calcOakPayout("S"))
      : huntLv >= 26
        ? Math.round(0.683 * calcOakPayout("D") + 0.25 * calcOakPayout("C") + 0.0625 * calcOakPayout("B") + 0.004 * calcOakPayout("A"))
        : Math.round(0.567 * calcOakPayout("D") + 0.333 * calcOakPayout("C") + 0.1 * calcOakPayout("B"));

  const rows: BallProfitRow[] = [
    {
      ball: "free",
      label: "Free Ball",
      price: 0,
      estCostPerCatch: 0,
      avgOakReturn: avgOak,
      netPerCatch: avgOak,
      verdict: "100% Lucro",
      recommendedRule: "Slot 3 (Direita): SEMPRE LIGADA sem condição (imprime +60~75 PG por D/C!)",
    },
    {
      ball: "poke",
      label: "Poké Ball",
      price: Math.floor(10 * ballDiscount),
      estCostPerCatch: Math.round((10 * ballDiscount) / (huntLv <= 20 ? 0.4 : 0.22)),
      avgOakReturn: avgOak,
      netPerCatch: avgOak - Math.round((10 * ballDiscount) / (huntLv <= 20 ? 0.4 : 0.22)),
      verdict: huntLv <= 20 ? "Lucrativa (≤ Nv 20)" : "Fraca > Nv 20",
      recommendedRule: huntLv <= 20 ? "Slot 2: Usar em hunts até Nv 20 (bom lucro)" : "Dispensável acima do Nv 20",
    },
    {
      ball: "great",
      label: "Great Ball",
      price: Math.floor(45 * ballDiscount),
      estCostPerCatch: Math.round((45 * ballDiscount) / 0.5),
      avgOakReturn: avgOak,
      netPerCatch: avgOak - Math.round((45 * ballDiscount) / 0.5),
      verdict: "Prejuízo em D/C!",
      recommendedRule: "Slot 2 (Meio): SOMENTE Tier ≥ B ou Espécie Nova (nunca em D/C!)",
    },
    {
      ball: "ultra",
      label: "Ultra Ball",
      price: Math.floor(200 * ballDiscount),
      estCostPerCatch: Math.round((200 * ballDiscount) / 0.6),
      avgOakReturn: avgOak,
      netPerCatch: avgOak - Math.round((200 * ballDiscount) / 0.6),
      verdict: "Prejuízo no Oak!",
      recommendedRule: "Slot 1 (Esquerda): SOMENTE Tier ≥ A, Shiny ou Espécie Rara de Mercado",
    },
  ];

  // Expected Oak profit/h with optimal Free+Conditional bar on bestHunt
  const kph = bestHunt?.killsPerHour ?? 800;
  const estCatchesPerHour = Math.round(kph * 0.2 * 0.25); // ~20% dizzy * ~25% effective catch with Free/cond
  const estOptimalProfitPerHour = estCatchesPerHour * avgOak;

  return {
    ballDiscountPct: Math.round(tree.bolas * 1000) / 10,
    avgOakReturn: avgOak,
    estOptimalProfitPerHour,
    rows,
    isLosingMoneyNow: (player.liveSession?.profitPerHour ?? 0) < 0,
  };
}

// =========================================================================
// 5. ANTI-WIPE AUTO-SWITCH (`eq`) GENERATOR
// =========================================================================
export function generateOptimalAutoSwitch(analysis: HuntAnalysis, player?: PlayerState): EqRule[] {
  const weakSet = new Set(analysis.weaknessSummary.weakTypes);
  // Pick the strongest non-low-level bench backup, prioritizing counters to the hunt's weaknesses!
  const backup = [...analysis.bench]
    .filter((b) => !b.isLowLevel)
    .sort((a, b) => {
      const aCounter = a.species.types.some((t) => weakSet.has(t)) ? 1.35 : 1;
      const bCounter = b.species.types.some((t) => weakSet.has(t)) ? 1.35 : 1;
      return b.force * bCounter - a.force * aCounter;
    })[0];

  if (!backup) return [];

  // PokéHunt evaluates `eq` left-to-right ("first card that fits goes in", default `vida > 70` checks candidate's own HP).
  // Put Lead (vida > 28%) first so it stays in when healthy, Backup (vida > 28%) second to take over when Lead drops <= 28%,
  // mark remaining party mons `off: true`, and preserve existing non-party rules (capped at 12 per PokéHunt nv=12).
  const partyUids = new Set([analysis.lead.uid, ...analysis.bench.map((b) => b.mon.uid)]);
  const partyRules: EqRule[] = [
    { uid: analysis.lead.uid, se: [{ se: "vida", op: ">", v: 28 }] },
    { uid: backup.mon.uid, se: [{ se: "vida", op: ">", v: 28 }] },
    ...analysis.bench
      .filter((b) => b.mon.uid !== backup.mon.uid)
      .map((b) => ({ uid: b.mon.uid, off: true as const })),
  ];
  const preserved = (player?.eqRules ?? []).filter((r) => !partyUids.has(r.uid));
  return [...partyRules, ...preserved].slice(0, 12);
}

// =========================================================================
// 6. LEVELING ROADMAP (Current Level → +25, capped cleanly at Lv 100)
// =========================================================================
export interface RoadmapMilestone {
  fromLv: number;
  toLv: number;
  huntId: string;
  huntName: string;
  huntLv: number;
  leadName: string;
  estXpPerHour: number;
  note: string;
}

export function buildLevelingRoadmap(player: PlayerState, analyses: HuntAnalysis[]): RoadmapMilestone[] {
  if (analyses.length === 0) return [];
  const startLv = Math.min(100, player.trainerLevel);
  const endLv = Math.min(100, startLv + 25);
  const safePool = analyses.filter((a) => a.risk !== "alto").slice(0, 20);
  if (safePool.length === 0) return [];

  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const serverBonusPct = Math.max(
    (player.premiumBonusPercent ?? (player.premium ? 50 : 0)) +
      (player.scrollBonusPercent ?? (player.xpScrollActive ? 50 : 0)) +
      (player.guildBonusPercent ?? 0) +
      (player.levelBonusPercent ?? 0) +
      (player.bestiaryBonusPercent ?? 0),
    player.hudXpBonusPercent ?? 0
  );
  const bonusMult = (1 + serverBonusPct / 100) * (1 + tree.xp);

  const steps: RoadmapMilestone[] = [];
  for (let lv = startLv; lv <= endLv; lv++) {
    let bestId = "";
    let bestName = "";
    let bestListLv = lv;
    let bestCalcLv = lv;
    let bestLeadName = safePool[0].leadSpecies.name;
    let bestXp = 0;

    // 1. Check current safe analyzed hunts that still yield > 0 XP at `lv`
    for (const h of safePool) {
      if (h.hunt.calcLv > lv + 5) continue;
      const mNow = calcXpLevelMult(h.hunt.calcLv, player.trainerLevel);
      const mFuture = calcXpLevelMult(h.hunt.calcLv, lv);
      const xp = mNow > 0 && mFuture > 0 ? (h.trainerXpPerHour / mNow) * mFuture : 0;
      if (xp > bestXp) {
        bestXp = xp;
        bestId = h.hunt.id;
        bestName = h.hunt.name;
        bestListLv = h.hunt.listLv;
        bestCalcLv = h.hunt.calcLv;
        bestLeadName = h.leadSpecies.name;
      }
    }

    // 2. Also scan higher-level DB hunts in [lv - 5, lv + 5] for future milestones (eliminates 0 XP/h decay!)
    if (lv > startLv + 2) {
      for (const h of DB.hunts) {
        if (!h.bench || h.calcLv < lv - 6 || h.calcLv > lv + 4) continue;
        const mFuture = calcXpLevelMult(h.calcLv, lv);
        if (mFuture <= 0) continue;
        const estFutureXp = h.bench.xp[1] * mFuture * bonusMult * 1.05;
        if (estFutureXp > bestXp) {
          bestXp = estFutureXp;
          bestId = h.id;
          bestName = h.name;
          bestListLv = h.listLv;
          bestCalcLv = h.calcLv;
          bestLeadName = "Counter 2× da rota";
        }
      }
    }

    if (!bestId || bestXp <= 0) continue;

    const last = steps[steps.length - 1];
    if (last && last.huntId === bestId) {
      last.toLv = lv;
    } else {
      const note =
        bestCalcLv > lv
          ? `+${Math.min(20, (bestCalcLv - lv) * 4)}% bônus acima do nível (jogo aberto)`
          : `Rota segura (100% XP até Nv ${bestCalcLv + 10})`;
      steps.push({
        fromLv: lv,
        toLv: lv,
        huntId: bestId,
        huntName: bestName,
        huntLv: bestListLv,
        leadName: bestLeadName,
        estXpPerHour: Math.round(bestXp),
        note,
      });
    }
  }
  return steps.slice(0, 6);
}

// =========================================================================
// 7. POTION AUTO-HEAL ANALYZER & 1-CLICK OPTIMIZER (`pokeState.pocoes`)
// =========================================================================
export const POTION_META: Record<
  PotionId,
  { name: string; healPct: number; price: number; pgPer100Hp: number }
> = {
  free: { name: "Free Potion", healPct: 20, price: 0, pgPer100Hp: 0 },
  potion: { name: "Potion", healPct: 30, price: 20, pgPer100Hp: 67 },
  super: { name: "Super Potion", healPct: 40, price: 90, pgPer100Hp: 225 },
  hyper: { name: "Hyper Potion", healPct: 50, price: 380, pgPer100Hp: 760 },
  max: { name: "Max Potion", healPct: 60, price: 1600, pgPer100Hp: 2667 },
  revive: { name: "Revive", healPct: 50, price: 2500, pgPer100Hp: 5000 },
};

const DEFAULT_POTION_RULES: PotionRule[] = [
  { pocao: "super", on: false, ou: [[{ t: "vida", v: 50 }]] },
  { pocao: "potion", on: true, ou: [[{ t: "vida", v: 60 }]] },
  { pocao: "free", on: false, ou: [[{ t: "vida", v: 80 }]] },
  { pocao: "max", on: false, ou: [[{ t: "vida", v: 30 }]] },
  { pocao: "hyper", on: false, ou: [[{ t: "vida", v: 40 }]] },
  { pocao: "revive", on: false, ou: [] },
];

export interface PotionIssue {
  severity: "alta" | "média" | "dica";
  title: string;
  detail: string;
}

export interface PotionAudit {
  hasLiveData: boolean;
  currentRules: PotionRule[];
  activeBar: {
    slot: number;
    rule: PotionRule;
    name: string;
    healPct: number;
    price: number;
    vidaThreshold: number | null;
  }[];
  recommendedRules: PotionRule[];
  recommendedSummary: string;
  cooldownSec: number;
  freeSustainPctPerSec: number;
  issues: PotionIssue[];
  needsAdjustment: boolean;
  status: "otimo" | "ajustar" | "critico";
}

function extractVidaThreshold(rule: PotionRule): number | null {
  if (!Array.isArray(rule.ou) || rule.ou.length === 0) return null;
  let maxV: number | null = null;
  for (const group of rule.ou) {
    if (!Array.isArray(group)) continue;
    for (const cond of group) {
      if (cond?.t === "vida" && typeof cond.v === "number") {
        maxV = maxV === null ? cond.v : Math.max(maxV, cond.v);
      }
    }
  }
  return maxV;
}

function extractUnconditionalVidaThreshold(rule: PotionRule): number | null {
  if (!Array.isArray(rule.ou) || rule.ou.length === 0) return null;
  let maxV: number | null = null;
  for (const group of rule.ou) {
    if (!Array.isArray(group) || group.length !== 1) continue;
    const cond = group[0];
    if (cond?.t === "vida" && typeof cond.v === "number") {
      maxV = maxV === null ? cond.v : Math.max(maxV, cond.v);
    }
  }
  return maxV;
}

function rulesAreEquivalent(a: PotionRule[], b: PotionRule[]): boolean {
  // Compare the ordered ACTIVE (on: true) potions in the 3-slot HUD bar using UNCONDITIONAL thresholds
  // so restrictive AND rules (e.g. [vida<=78, vivos<=1]) are NEVER falsely treated as optimal!
  const activeA = a.slice(0, 3).filter((r) => r.on);
  const activeB = b.slice(0, 3).filter((r) => r.on);
  if (activeA.length !== activeB.length) return false;
  for (let i = 0; i < activeA.length; i++) {
    const ra = activeA[i];
    const rb = activeB[i];
    if (ra.pocao !== rb.pocao) return false;
    const va = extractUnconditionalVidaThreshold(ra);
    const vb = extractUnconditionalVidaThreshold(rb);
    if (va === null || vb === null || Math.abs(va - vb) > 6) return false;
  }
  const extraOnA = a.slice(3).some((r) => r.on);
  const extraOnB = b.slice(3).some((r) => r.on);
  return extraOnA === extraOnB;
}

export function buildOptimalPotionRules(
  risk: "baixo" | "médio" | "alto",
  hasFaints: boolean
): { rules: PotionRule[]; summary: string } {
  const effectiveRisk = risk === "baixo" && hasFaints ? "médio" : risk;

  if (effectiveRisk === "alto") {
    return {
      rules: [
        { pocao: "hyper", on: true, ou: [[{ t: "vida", v: 32 }]] },
        { pocao: "super", on: true, ou: [[{ t: "vida", v: 52 }]] },
        { pocao: "free", on: true, ou: [[{ t: "vida", v: 80 }]] },
        { pocao: "potion", on: false, ou: [[{ t: "vida", v: 60 }]] },
        { pocao: "max", on: false, ou: [[{ t: "vida", v: 22 }]] },
        { pocao: "revive", on: false, ou: [] },
      ],
      summary: "Caçada pesada: Hyper (≤32%) → Super (≤52%) → Free (≤80% grátis)",
    };
  }

  if (effectiveRisk === "médio") {
    return {
      rules: [
        { pocao: "super", on: true, ou: [[{ t: "vida", v: 35 }]] },
        { pocao: "potion", on: true, ou: [[{ t: "vida", v: 58 }]] },
        { pocao: "free", on: true, ou: [[{ t: "vida", v: 80 }]] },
        { pocao: "hyper", on: false, ou: [[{ t: "vida", v: 25 }]] },
        { pocao: "max", on: false, ou: [[{ t: "vida", v: 20 }]] },
        { pocao: "revive", on: false, ou: [] },
      ],
      summary: "Anti-desmaio econômico: Super (≤35%) → Potion (≤58%, 20 PG) → Free (≤80%, 0 PG)",
    };
  }

  return {
    rules: [
      { pocao: "super", on: false, ou: [[{ t: "vida", v: 35 }]] },
      { pocao: "potion", on: true, ou: [[{ t: "vida", v: 45 }]] },
      { pocao: "free", on: true, ou: [[{ t: "vida", v: 78 }]] },
      { pocao: "hyper", on: false, ou: [[{ t: "vida", v: 25 }]] },
      { pocao: "max", on: false, ou: [[{ t: "vida", v: 20 }]] },
      { pocao: "revive", on: false, ou: [] },
    ],
    summary: "Máximo lucro (0 PG/h): Potion backup (≤45%, 20 PG) → Free Potion (≤78%, 0 PG)",
  };
}

export function evaluatePotions(
  player: PlayerState,
  activeAnalysis?: HuntAnalysis | null
): PotionAudit {
  const hasLiveData = Array.isArray(player.potions) && player.potions.length > 0;
  const currentRules: PotionRule[] = hasLiveData ? player.potions! : DEFAULT_POTION_RULES;

  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const cdMs = Math.max(4000, 10_000 - tree.pocoesMs);
  const cooldownSec = Math.round((cdMs / 1000) * 10) / 10;
  const freeSustainPctPerSec = Math.round((20 / cooldownSec) * 10) / 10;

  const risk = activeAnalysis?.risk ?? "baixo";
  const hasFaints = (player.liveSession?.faints ?? 0) > 0;
  const { rules: recommendedRules, summary: recommendedSummary } = buildOptimalPotionRules(
    risk,
    hasFaints
  );

  const top3 = currentRules.slice(0, 3);
  const activeBar = top3.map((rule, idx) => {
    const meta = POTION_META[rule.pocao] ?? POTION_META.potion;
    return {
      slot: idx + 1,
      rule,
      name: meta.name,
      healPct: meta.healPct,
      price: meta.price,
      vidaThreshold: extractVidaThreshold(rule),
    };
  });

  const issues: PotionIssue[] = [];

  const freeSlot = activeBar.find((s) => s.rule.pocao === "free");
  if (!freeSlot) {
    issues.push({
      severity: "alta",
      title: "Free Potion (0 PG) está fora dos 3 slots ativos!",
      detail: `No PokéHunt, só os 3 primeiros slots funcionam. Sem a Free Potion neles, você perde 20% de cura grátis a cada ${cooldownSec}s e queima PokeGold.`,
    });
  } else if (!freeSlot.rule.on) {
    issues.push({
      severity: "alta",
      title: "Free Potion (0 PG) está DESLIGADA!",
      detail: `Ligar a Free Potion em HP ≤ 78% cura 20% da vida a cada ${cooldownSec}s de graça e evita gastar poções pagas.`,
    });
  } else if (freeSlot.vidaThreshold !== null && freeSlot.vidaThreshold > 86) {
    issues.push({
      severity: "média",
      title: `Free Potion em HP ≤ ${freeSlot.vidaThreshold}% desperdiça cooldown (overheal)`,
      detail: `Ela cura 20% da vida — disparar acima de 85% joga cura fora e trava o cooldown de ${cooldownSec}s. Ideal: 78%–80%.`,
    });
  }

  const activeOn = activeBar.filter((s) => s.rule.on && s.rule.pocao !== "revive");
  for (let i = 0; i < activeOn.length; i++) {
    const left = activeOn[i];
    const lv = left.vidaThreshold;
    if (lv === null) {
      issues.push({
        severity: "alta",
        title: `${left.name} (Slot ${left.slot}) sem condição de HP!`,
        detail: "Defina 'vida ≤ X%' para controlar exatamente quando ela dispara.",
      });
      continue;
    }

    const maxNoOverheal = 100 - left.healPct + 8;
    if (left.price > 0 && lv > maxNoOverheal) {
      issues.push({
        severity: left.price >= 90 ? "alta" : "média",
        title: `${left.name} (${left.price} PG) com gatilho muito alto (≤ ${lv}%)`,
        detail: `Ela cura ${left.healPct}% — usar acima de ${maxNoOverheal}% desperdiça cura e pode queimar até ${Math.round((left.price * 3_600_000) / cdMs).toLocaleString("pt-BR")} PG/h.`,
      });
    }

    // Only flag left-to-right shadowing when the left rule has an UNCONDITIONAL `vida` trigger (no extra AND guards like `vivos <= 1`)
    const leftUncondV = extractUnconditionalVidaThreshold(left.rule);
    if (leftUncondV !== null) {
      for (let j = i + 1; j < activeOn.length; j++) {
        const right = activeOn[j];
        const rv = right.vidaThreshold;
        if (rv === null) continue;

        if (leftUncondV >= rv) {
          if (left.price > right.price) {
            issues.push({
              severity: "alta",
              title: `${left.name} (${left.price} PG) dispara ANTES da ${right.name} (${right.price} PG)!`,
              detail: `O jogo lê da esquerda pra direita: como ${left.name} (≤${leftUncondV}%) vem antes com HP ≥ ${right.name} (≤${rv}%), você paga ${left.price} PG toda vez que poderia curar barato/grátis!`,
            });
          } else {
            issues.push({
              severity: "alta",
              title: `${left.name} (≤${leftUncondV}%) está bloqueando a emergência ${right.name} (≤${rv}%)!`,
              detail: "Coloque sempre a poção de emergência (HP menor, ex.: ≤35–45%) à ESQUERDA e a Free Potion (≤78–80%) à DIREITA.",
            });
          }
        }
      }
    }
  }

  if (risk === "baixo" && !hasFaints) {
    const wasteful = activeBar.filter(
      (s) =>
        s.rule.on &&
        (s.rule.pocao === "super" ||
          s.rule.pocao === "hyper" ||
          s.rule.pocao === "max" ||
          s.rule.pocao === "revive")
    );
    for (const w of wasteful) {
      if (w.rule.pocao === "super" && w.vidaThreshold !== null && w.vidaThreshold <= 35) continue;
      issues.push({
        severity: w.price >= 380 ? "alta" : "média",
        title: `${w.name} (${w.price} PG) ligada em caçada segura!`,
        detail: "Nesta rota segura, Free Potion (0 PG) + Potion de backup (20 PG em ≤45%) já seguram sem queimar PokeGold.",
      });
    }
  }

  if ((risk !== "baixo" || hasFaints) && activeOn.length === 0) {
    issues.push({
      severity: "alta",
      title: "Todas as poções estão desligadas enquanto o time toma dano!",
      detail: hasFaints
        ? `Você já teve ${player.liveSession?.faints} desmaio(s) nesta sessão! Ative o preset anti-desmaio para parar de perder XP e PokeGold.`
        : `Esta caçada tem risco ${risk} — ative Free Potion (≤80%) + emergência à esquerda.`,
    });
  } else if ((risk !== "baixo" || hasFaints) && !activeOn.some((s) => s.price >= 20)) {
    issues.push({
      severity: "alta",
      title: "Só Free Potion ligada em caçada com risco de desmaio!",
      detail: `Free Potion cura só 20% a cada ${cooldownSec}s. Ative Potion (≤58%, 20 PG) + Super Potion (≤35%, 90 PG) à esquerda dela.`,
    });
  }

  const hiddenOn = currentRules.slice(3).filter((r) => r.on);
  if (hiddenOn.length > 0) {
    issues.push({
      severity: "média",
      title: `${hiddenOn.map((r) => POTION_META[r.pocao]?.name ?? r.pocao).join(", ")} ligada(s) fora dos 3 slots ativos`,
      detail: "Apenas os 3 primeiros slots da barra funcionam em combate.",
    });
  }

  const needsAdjustment =
    issues.length > 0 || !rulesAreEquivalent(currentRules, recommendedRules);
  const status: PotionAudit["status"] = issues.some((i) => i.severity === "alta")
    ? "critico"
    : needsAdjustment
      ? "ajustar"
      : "otimo";

  return {
    hasLiveData,
    currentRules,
    activeBar,
    recommendedRules,
    recommendedSummary,
    cooldownSec,
    freeSustainPctPerSec,
    issues,
    needsAdjustment,
    status,
  };
}
