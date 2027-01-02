export type PokemonTier = "S" | "A" | "B" | "C" | "D";

export type PassiveKey =
  | "drena"
  | "forca"
  | "duro"
  | "efeito"
  | "critico"
  | "veloz"
  | "xp"
  | "ouro"
  | "regen"
  | "esquiva"
  | "cura"
  | "fantasma"
  | "doce"
  | "anda";

export interface EvolutionRule {
  to: string;
  level?: number;
  original?: string;
  item?: string;
}

export interface SpeciesData {
  id: string;
  dex: number;
  name: string;
  types: string[];
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
  catchRate: number;
  expYield: number;
  growth: string;
  growthCurve?: "r" | "m" | "d" | "l";
  isLegendary?: boolean;
  evolves: EvolutionRule[];
  from: string | null;
  passive: { k: PassiveKey; v: number } | null;
  learnset: [number, string][];
  huntLearnset?: [number, string][];
}

export interface MoveData {
  id: string;
  en: string;
  type: string;
  power: number;
  acc: number;
  targets: number; // 1, 3, or 8
  cdSec: number;
  isPhysical: boolean;
  highCrit: boolean;
}

export interface HuntSpawn {
  sp: string;
  weight: number;
  isRare?: boolean;
}

export interface LiveHuntOverride {
  id: string;
  name?: string;
  level?: number;
  species: string[];
  rare?: string | null;
  disabled?: boolean;
}

export interface HuntData {
  id: string;
  name: string;
  nameEn: string;
  calcLv: number;
  listLv: number;
  order: number;
  mood: string | null;
  base: string | null;
  juntos: [number, number];
  nvOffset: number;
  wildMaxLv?: number;
  wildHpMult: number;
  wildDmgMult: number;
  xpPerKill?: number;
  reqBadge?: string | null;
  fixedSpawns?: string[] | null;
  spawnVerified?: boolean;
  hasWeights?: boolean;
  spawns: HuntSpawn[];
  bench: {
    risk: [number, number, number];
    xp: [number, number, number];
    kills: [number, number, number];
  } | null;
}

export interface ComboDef {
  id: string;
  name: string;
  pct: number;
  need: [string, number][];
  distinct: boolean;
}

export interface TrainerTreeNode {
  id: string;
  ramo: string;
  ef: string;
  niveis: number;
  custo: number;
  passo: number;
  pede: string[];
}

export interface MoveCondition {
  se: "alvos" | "tela" | "vida" | "alvo";
  op: "<" | "<=" | "=" | ">=" | ">";
  v: number;
}

export interface MoveRule {
  id: string;
  off?: boolean;
  se?: MoveCondition[];
}

export type PotionId = "free" | "potion" | "super" | "hyper" | "max" | "revive";

export interface PotionCond {
  t: "vida" | "vivos" | "poke" | "nunca";
  v?: number;
  op?: "le" | "ge";
  sps?: string[];
}

export interface PotionRule {
  pocao: PotionId;
  on: boolean;
  ou: PotionCond[][];
}

export interface EqCondition {
  se: "vida" | "alvo" | "tela";
  op: "<" | "<=" | "=" | ">=" | ">";
  v: number;
}

export interface EqRule {
  uid: number;
  off?: true;
  tipos?: string[];
  perto?: string[];
  se?: EqCondition[];
}

export type EvolutionStoneKey = "fire" | "water" | "thunder" | "leaf" | "moon" | "token";
export type EvolutionStoneMap = Partial<Record<EvolutionStoneKey, number>>;

export type BallId = "free" | "poke" | "great" | "ultra" | "master";

export type BallCond =
  | { t: "shiny" }
  | { t: "nova" }
  | { t: "tier"; v: 0 | 1 | 2 | 3 | 4 }
  | { t: "rar"; v: number }
  | { t: "nv"; op: "ge" | "le"; v: number }
  | { t: "so"; sp: string[] }
  | { t: "nao"; sp: string[] };

export interface BallRule {
  bola: BallId;
  on: boolean;
  ou: BallCond[][];
}

export interface PokeMon {
  uid: number;
  sp: string;
  lv: number;
  xp?: number;
  hp?: number;
  ball?: string;
  sh?: boolean; // shiny
  rf?: number; // refine
  fu?: number; // fusion level
  iv?: [number, number, number, number, number, number]; // [hp,atk,def,spa,spd,spe] 0..31
  tb?: number; // tiebreaker 0..65535
  tr?: PokemonTier; // locked legacy tier from PokéHunt server wire format
  tier?: PokemonTier; // optional explicit override for manual/demo
  nk?: string; // nickname
  fv?: boolean; // favorite
  fd?: boolean | string; // folder / protected flag from server O5()
  lockTier?: boolean | string; // locked tier flag from server O5()
  ms?: string | boolean; // seasonal skin
  sk?: string; // custom skin
  gb?: string[]; // learned moves
  gk?: string[]; // extra/rerolled moves
  og?: string[]; // move order
  gr?: MoveRule[]; // move priority rules
}

export interface TrainerTreeState {
  n: Record<string, number>;
  d?: string[];
  v?: number;
}

export interface BestiaryState {
  p: Record<string, number>; // species -> total catches/progress
  c: Record<string, number>; // species -> claimed rank (0..40)
}

export interface DayCareEgg {
  sp: string;
  teto: PokemonTier;
  frag: number;
  desde: number;
  ate: number;
}

export interface DayCareState {
  ovos?: { lenta?: DayCareEgg; rapida?: DayCareEgg; loja?: DayCareEgg };
  compradas?: number;
  frag: number;
  chocados?: number;
}

export interface LiveSessionStats {
  huntId?: string;
  huntName?: string;
  elapsedMs: number;
  trainerXpPerHour: number;
  isTrainerXp?: boolean;
  profitPerHour: number;
  oakPerHour?: number;
  spendPerHour?: number;
  catchRatePct?: number;
  kills: number;
  killsPerHour: number;
  faints: number;
  caught: number;
  throws: number;
  shiny: number;
}

export interface LiveLevelUpInfo {
  fromLv: number;
  toLv: number;
  evolvedFrom?: string;
  evolvedTo?: string;
  at: number;
}

export interface PlayerState {
  source: "demo" | "live" | "import";
  trainerName: string;
  trainerLevel: number;
  trainerXp?: number;
  trainerXpNeeded?: number;
  trainerXpPct?: number;
  currentHuntId: string | null;
  activeUid: number | null;
  party: PokeMon[];
  box: PokeMon[];
  trainerTree: TrainerTreeState;
  bestiary: Record<string, number>; // legacy/progress map species -> catches
  bestiaryClaimed: Record<string, number>; // species -> claimed rank
  gold: number;
  rareCandies: number;
  premium: boolean;
  xpScrollActive: boolean;
  premiumBonusPercent?: number;
  scrollBonusPercent?: number;
  guildBonusPercent?: number;
  levelBonusPercent?: number;
  bestiaryBonusPercent?: number;
  hudXpBonusPercent?: number;
  xphTabelaRatio?: number | null;
  badges: number;
  badgeIds: string[];
  beatenChallengers: string[];
  dayCare?: DayCareState;
  eqRules?: EqRule[];
  potions?: PotionRule[];
  pedras?: EvolutionStoneMap;
  ballRules?: BallRule[];
  ballBag?: Partial<Record<BallId, number>>;
  giftedBalls?: Partial<Record<BallId, number>>;
  liveSession?: LiveSessionStats | null;
  dsWeek?: string | number;
  dsBest?: number;
  listedUids?: number[];
  offlineHuntId?: string | null;
  liveHuntOverrides?: Record<string, LiveHuntOverride>;
  updatedAt: number;
}

export interface ComboActive {
  id: string;
  name: string;
  pct: number;
}

export interface TeamSynergySummary {
  combos: ComboActive[];
  comboPct: number; // 0..15
  typeMoveBonuses: Record<string, number>; // type -> 0.05 | 0.10 | 0.15
  typePerks: Record<string, number>; // stat -> fraction (0..0.15, regen 0..0.30)
  benchPassives: Record<string, number>; // stat -> fraction (0..0.10)
  leadPassive: { k: PassiveKey; v: number } | null;
  totalDamageBonus: number;
  totalCritBonus: number;
  totalSpeedBonus: number;
  totalDefenseBonus: number;
  totalDrainBonus: number;
  totalXpBonus: number;
  totalRegenBonus: number;
  totalDodgeBonus: number;
  totalEffectBonus: number;
  totalCandyBonus: number;
}

export type BenchPolicy = "high_level" | "max_xp";

export interface BenchContribution {
  mon: PokeMon;
  species: SpeciesData;
  tier: PokemonTier;
  force: number;
  upliftPct: number;
  reasons: string[];
  reasonText: string;
  isLowLevel: boolean;
  isRespawnCapped?: boolean;
  upgradeHint: string | null;
}

export interface MoveRecommendation {
  move: MoveData;
  avgDamagePerHit: number;
  avgTargetsHit: number;
  effectiveDps: number;
  typeMult: number;
  isStab: boolean;
  suggestedRule: MoveRule;
  conditionLabel: string;
  priority: number;
}

export type RiskLevel = "baixo" | "médio" | "alto";

export interface HuntForecast {
  isBestNow: boolean;
  bestNowHuntId: string;
  bestNowHuntName: string;
  bestNowLeadName: string;
  pctBehindBest: number;
  bestFromLevel: number | null;
  bestUntilLevel: number | null;
  xpDropStartLevel: number;
  xpZeroLevel: number;
  summaryHeadline: string;
  summaryDetail: string;
}

export interface HuntAnalysis {
  hunt: HuntData;
  lead: PokeMon;
  leadSpecies: SpeciesData;
  leadTier: PokemonTier;
  leadForce: number;
  teamForce: number;
  bench: BenchContribution[];
  soloXpPerHour: number;
  benchTotalUpliftPct: number;
  trainerXpPerHour: number;
  rawXpPerHour: number;
  pokemonXpPerHour: number;
  leadIsCapped: boolean;
  leadLevelsPerHour: number;
  leadCapHeadline: string;
  leadCapSubtext: string;
  killsPerHour: number;
  secPerKill: number;
  walkSecPerKill: number;
  fightSecPerKill: number;
  risk: RiskLevel;
  riskScore: number;
  respawnCapped?: boolean;
  lockedByBadge?: { id: string; leader: string; city: string; recLv: number } | null;
  calibratedMinutes?: number;
  calibratedRatio?: number;
  calibratedSource?: "auto" | "manual";
  walkStepActive?: boolean;
  walkStepPenaltyPct?: number;
  walkSecBetweenPacks?: number;
  lapTimeSec?: number;
  respawnSec?: number;
  emptyLapPct?: number;
  mapSource?: "measured" | "crowd" | "table" | "media";
  crowdSessions?: number;
  crowdMinutes?: number;
  packsPerLap?: number;
  bossSecPerSpawn?: number;
  bossKillRate?: number;
  moveOrderLossXpPerHour?: number;
  moveOrderLossPct?: number;
  leadActualMoveOrderSummary?: string;
  wildLevelRange: [number, number];
  levelDelta: number;
  synergy: TeamSynergySummary;
  moveRecommendations: MoveRecommendation[];
  movesOutOfSync: boolean;
  weaknessSummary: {
    weakTypes: string[];
    leadBestMult: number;
    leadBestMoveType: string;
    leadIncomingMult: number;
    isSuperEffective: boolean;
    isPartialSuperEffective: boolean;
  };
  forecast: HuntForecast;
  teamDiff: {
    entering: PokeMon[];
    leaving: PokeMon[];
    sameTeam: boolean;
    sameLead: boolean;
    sameHunt: boolean;
  };
}

export interface HuntReinforcement {
  sp: string;
  species: SpeciesData;
  gainPct: number;
  role: "campo" | "banco";
  replacesSp: string | null;
  fromSp: string | null;
  lv: number;
  whereToCatch: {
    huntId: string;
    huntName: string;
    huntLv: number;
    sharePct: number;
  } | null;
}

export interface TreePointGain {
  key: "dano" | "xp" | "xp3" | "crit" | "banco";
  label: string;
  full: boolean;
  gainPct: number;
}

export interface RouteMemberStatus {
  sp: string;
  name: string;
  role: "campo" | "banco";
  how: "tem" | "evolui" | "falta";
  fromMon: PokeMon | null;
  steps: { to: string; lv: number; how: string }[];
  worthPct: number | null;
  whereToCatch: { huntId: string; huntName: string; huntLv: number } | null;
}

export interface RouteLevelPlan {
  lv: number;
  hunt: HuntData;
  lead: PokeMon;
  bench: PokeMon[];
  trainerXpPerHour: number;
  rawXpPerHour: number;
  risk: RiskLevel;
  members: RouteMemberStatus[];
  withoutPrepXpPerHour: number | null;
  prepGainPct: number | null;
  tierUpgrades: { tier: "B" | "A" | "S"; gainPct: number }[];
  altHunts: { huntId: string; huntName: string; trainerXpPerHour: number }[];
}

export interface ShapleyBenchEntry {
  speciesId: string;
  species: SpeciesData;
  tierBucket: 1 | 2 | 3 | 4;
  score: number;
  marginalPct: number;
  ownership: "owned" | "evolve" | "none";
  evolveFromName: string | null;
}

export interface BestiarySpeciesRate {
  sp: string;
  name: string;
  rank: number;
  claimedRank: number;
  readyRanks: number;
  catches: number;
  remainingForNext: number;
  nextGives: "raro" | "tonto";
  sharePct: number;
  catchesPerHour: number;
  hoursToNextRank: number;
}

export interface BestiaryHuntPlan {
  hunt: HuntData;
  killsPerHour: number;
  catchesPerHour: number;
  stunPct: number;
  ballsPerHour: number;
  ranksPerDay: number;
  rareRanksPerDay: number;
  stunRanksPerDay: number;
  tierAPerHour: number;
  tierSPerHour: number;
  shinyPerHour: number;
  trainerXpPerHour: number;
  fastestSpecies: BestiarySpeciesRate | null;
  species: BestiarySpeciesRate[];
}

export interface PokemonEvaluation {
  mon: PokeMon;
  species: SpeciesData;
  tier: PokemonTier;
  ivPct: number;
  effectiveIvPct: number;
  ivVerdict: "elite" | "bom" | "mediano" | "fraco";
  combinedMult: number;
  huntHp: number;
  huntAtk: number;
  intervalMs: number;
  mitigation: number;
  baseDps: number;
  ehp: number;
  powerScore: number;
  benchScore: number;
  inParty: boolean;
  isActive: boolean;
  bestHuntId: string | null;
  bestHuntName: string | null;
  bestHuntXpPerHour: number;
  canEvolveTo: {
    species: SpeciesData;
    ready: boolean;
    reqLevel?: number;
    needsToken?: boolean;
    needsStone?: boolean;
    stoneKey?: EvolutionStoneKey | null;
    missingStone?: boolean;
  } | null;
  fusionDuplicates: PokeMon[];
  maxFusion: number;
  roles: string[];
}

export type AdvicePriority = "alta" | "média" | "dica";
export type AdviceCategory =
  | "hunt"
  | "fusao"
  | "evolucao"
  | "combo"
  | "nivel"
  | "bestiario"
  | "arvore"
  | "golpes"
  | "economia"
  | "ginasio";

export interface ActionableAdvice {
  id: string;
  category: AdviceCategory;
  priority: AdvicePriority;
  title: string;
  description: string;
  impactBadge: string;
  targetHuntId?: string;
  targetMonUid?: number;
  actionPayload?: {
    kind:
      | "equip-hunt"
      | "equip-team"
      | "apply-moves"
      | "apply-potions"
      | "apply-bolas"
      | "execute-upgrade"
      | "evolve-mon"
      | "fuse-mon"
      | "open-hunt"
      | "open-pokemon"
      | "open-progress";
    huntId?: string;
    monUid?: number;
    toSpeciesId?: string;
    copyUid?: number;
    upgradeStep?: HyperXpStep;
    ballRules?: BallRule[];
  };
}

export type OptimizeGoal = "trainer_xp" | "pokemon_xp" | "kills" | "safe";

export type HyperUpgradeKind =
  | "carry_candy"
  | "level_up"
  | "bench_evolve"
  | "fusion_power"
  | "refine_power"
  | "overlevel_hunt"
  | "missing_xp_mon";

export type UpgradeCategory = "nivel" | "evolucao" | "fusao" | "refino" | "banco";

export interface HyperXpStep {
  id: string;
  kind: HyperUpgradeKind;
  category?: UpgradeCategory;
  title: string;
  subtitle: string;
  mon?: PokeMon;
  fromSpeciesId?: string;
  toSpeciesId?: string;
  fromLv?: number;
  targetLv?: number;
  fromFu?: number;
  targetFu?: number;
  fromRf?: number;
  targetRf?: number;
  fusionChancePct?: number;
  fodderMissing?: boolean;
  /** Average candies actually spent until success (fusion attempts can fail). */
  expectedCandies?: number;
  trainHoursFree?: number | null;
  unlocksNote?: string;
  forCurrentHunt?: boolean;
  evolveChain?: string[];
  requiredStones?: EvolutionStoneKey[];
  fodderUid?: number | null;
  fusionCandies?: number;
  fusionGold?: number;
  candiesNeeded: number;
  candiesOwned: number;
  goldCostToBuyCandies: number;
  needsToken?: boolean;
  needsStone?: boolean;
  recommendedTeamUids?: number[];
  recommendedLeadUid?: number;
  targetHuntId: string;
  targetHuntName: string;
  beforeXpPerHour: number;
  afterXpPerHour: number;
  gainXpPerHour: number;
  gainPct: number;
  roiPerCandy: number;
  steps: string[];
}

export interface HyperXpPlan {
  currentBestXpPerHour: number;
  projectedMaxXpPerHour: number;
  totalGainPct: number;
  bestOverlevelHunt: {
    huntId: string;
    huntName: string;
    huntLv: number;
    bonusXpPct: number;
    leadName: string;
    xpPerHour: number;
    risk: RiskLevel;
  } | null;
  topUpgrades: HyperXpStep[];
  allUpgrades?: HyperXpStep[];
  missingXpTargets: {
    speciesId: string;
    name: string;
    why: string;
    estimatedGainPct: number;
  }[];
}
