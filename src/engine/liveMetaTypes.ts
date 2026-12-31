import type { PokemonTier, PokeMon } from "./types";

export type MarketCurrency = "gold" | "coin";

export type PlacarCategory = "time" | "xph" | "forte" | "lv" | "tier" | "shiny" | "chefe";

export interface PlacarMonSummary {
  sp: string;
  lv: number;
  t?: string;
  sh?: number | boolean;
  q?: number;
  d?: number;
}

export interface PlacarRow {
  n: number;
  nome: string;
  o?: number;
  v: number;
  x?: number;
  m?: PlacarMonSummary;
  e?: string[];
  tm?: PlacarMonSummary[];
}

export interface PlacarSnapshot {
  cat: PlacarCategory;
  at: number;
  total: number;
  linhas: PlacarRow[];
  eu?: { nome: string; n: number; v: number }[];
  lideres?: Record<string, PlacarRow>;
}

export interface CompactMarketListing {
  id: number;
  sp: string;
  lv: number;
  tier: PokemonTier;
  iv?: number[];
  ivSum?: number;
  sh: boolean;
  fu: number;
  rf: number;
  hasSkin: boolean;
  price: number;
  cur: MarketCurrency;
  mine: boolean;
  held: boolean;
}

export interface MarketSalesHist {
  n: number;
  avg: number;
  min: number;
  max: number;
  last?: { price: number; at: number };
}

export interface MarketQueryKey {
  sp: string;
  shiny: boolean;
  tier?: PokemonTier;
  cur?: MarketCurrency;
}

export interface MarketBucketQuote {
  key: string;
  sp: string;
  shiny: boolean;
  tier: PokemonTier | null;
  cur: MarketCurrency;
  rows: CompactMarketListing[];
  hist: MarketSalesHist | null;
  pagesSeen?: number;
  fetchedAt: number;
}

export interface CaptureEventRecord {
  id: string;
  at: number;
  sp: string;
  ball: string;
  chance: number;
  caught: boolean;
  shiny: boolean;
  iv?: [number, number, number, number, number, number];
  tb?: number;
  tier?: PokemonTier;
  auto?: boolean;
  huntId?: string | null;
}

export interface LeaderboardEntry {
  name: string;
  v: number;
  npc?: boolean;
}

export interface WeeklyDesafioBoard {
  boss: string;
  since: number;
  rows: { name: string; v: number }[];
  me?: { n: number; v: number };
}

export interface LiveBoardsState {
  boards: Partial<Record<"lv" | "dex" | "shiny" | "tower" | "catch", LeaderboardEntry[]>>;
  month?: string | number;
  shinyConta?: { apareceram: number; pegos: number };
  week?: { rows: { name: string; sp: string; sh?: boolean; at: number; lv?: number }[] };
  me?: Record<string, { n: number; v: number }>;
  hall?: { name: string; at: number; lv: number; team: { sp: string; lv: number; t?: string; sh?: boolean }[] }[];
  hallMe?: number;
  desafio: WeeklyDesafioBoard | null;
  updatedAt: number;
}

export interface LiveGlRankEntry {
  name: string;
  gym: string;
  liga: number;
  slot: number;
  since: number;
  imuneAte?: number;
  meu?: boolean;
  mon: { sp: string; lv?: number; sh?: boolean; tier?: PokemonTier };
}

export interface LiveGlRankState {
  rows: LiveGlRankEntry[];
  me?: { n: number; row: LiveGlRankEntry };
  left: number;
  updatedAt: number;
}

export interface LiveEventsState {
  invasion: {
    day: string;
    open: boolean;
    start: number;
    hp: number;
    max: number;
    won: boolean;
    mine: number;
  } | null;
  dailyRewardAvailable?: boolean;
  updatedAt: number;
}

export interface LiveMetaState {
  placar: Partial<Record<PlacarCategory, PlacarSnapshot>>;
  boards: LiveBoardsState | null;
  glRank: LiveGlRankState | null;
  events: LiveEventsState | null;
  marketBuckets: Record<string, MarketBucketQuote>;
  marketFeedAt: number | null;
  serverTrainers: number | null;
  captures: CaptureEventRecord[];
}

export interface MostUsedPokemonStat {
  speciesId: string;
  name: string;
  types: string[];
  teamCount: number;
  teamUsagePct: number;
  forteCount: number;
  glCount: number;
  avgLevel: number;
  topTier: string;
  shinyCount: number;
  ownedBest: { mon: PokeMon; tier: PokemonTier } | null;
}

export interface ValuedBoxMon {
  mon: PokeMon;
  speciesName: string;
  tier: PokemonTier;
  channel: "market" | "oak" | "unpriced" | "no_market_data";
  confidence: "high" | "medium" | "low" | "none";
  floorPg: number | null;
  medianPg: number | null;
  histAvgPg: number | null;
  histSoldCount: number;
  grossEstimatePg: number;
  netPg: number;
  oakPayoutPg: number;
  listingCount: number;
  fusionEstimated: boolean;
}

export interface BoxValuationSummary {
  totalMarketNetPg: number;
  totalMarketGrossPg: number;
  totalOakPg: number;
  sellableCount: number;
  oakCount: number;
  listedCount: number;
  unpricedHighValueCount: number;
  staleQuoteCount: number;
  missingQueryKeys: MarketQueryKey[];
  items: ValuedBoxMon[];
  topHighlights: ValuedBoxMon[];
}
