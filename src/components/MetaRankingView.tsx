import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  Crown,
  Flame,
  Home,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Store,
  Swords,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import kantoMetaRaw from "../data/kanto-meta.json";
import {
  getDailyLegendaryInfo,
  getEndgameAdvisor,
  getRocketInvasionInfo,
  getSeasonalSkinsSchedule,
  getTypeOfDayInfo,
} from "../engine/eventsCalendar";
import { aggregateMostUsedPokemon, valuePlayerBox } from "../engine/liveMeta";
import type {
  CompactMarketListing,
  LiveMetaState,
  PlacarCategory,
} from "../engine/liveMetaTypes";
import {
  DB,
  PASSIVE_SHORT_PT,
  TYPE_PT,
  calcAttackIntervalMs,
  getLiveEvolutions,
  getRequiredEvolutionStone,
  getSpecies,
  getSpriteUrl,
  tierOf,
} from "../engine/pokehuntMath";
import {
  computeLevelTierList,
  computeShapleyBenchTierList,
  scorePokemon0to10,
} from "../engine/pokemonScore";
import type { PlayerState, PokemonTier, PokeMon } from "../engine/types";
import { TIER_COLORS, formatDec, formatInt, formatXpCompact, getTypeTheme } from "../utils/format";
import { PokemonScoreCard } from "./PokemonScoreCard";

interface KantoCarryEntry {
  id: string;
  dex: number;
  name: string;
  types: string[];
  isLegendary: boolean;
  passive: string | null;
  score: number;
  s40: number;
  s70: number;
  s100: number;
  xp40: number;
  xp70: number;
  xp100: number;
  hunt40: string;
  hunt70: string;
  hunt100: string;
  intervalMs: number;
  ehp100: number;
  force100: number;
  aoe8: string[];
}

interface KantoBossEntry {
  id: string;
  dex: number;
  name: string;
  types: string[];
  isLegendary: boolean;
  passive: string | null;
  force100: number;
  trueBossForce100: number;
  singleDps100: number;
  ehp100: number;
  intervalMs: number;
  bestMoves: string[];
}

interface KantoBenchEntry {
  id: string;
  dex: number;
  name: string;
  types: string[];
  isLegendary: boolean;
  passive: string | null;
  benchStat: string | null;
  benchPct: number;
  combos: string[];
  perks: string[];
  score: number;
}

interface KantoBracketEntry {
  level: number;
  huntId: string;
  huntName: string;
  calcLv: number;
  packAvg: number;
  domTypes: string[];
  bestCarry: { id: string; name: string; xpPerHour: number; risk: string };
  topCarry100: { id: string; name: string; xpPerHour: number; risk: string } | null;
  runnerUp: { huntId: string; huntName: string; calcLv: number; xpPerHour: number } | null;
}

interface KantoMetaData {
  baseline: string;
  topHuntCarries: KantoCarryEntry[];
  legendaries: KantoCarryEntry[];
  topBossCarries: KantoBossEntry[];
  topBenchSupports: KantoBenchEntry[];
  benchTemplates: { name: string; summary: string; slots: string[]; bonusHighlight: string }[];
  brackets: KantoBracketEntry[];
  typeCounters: Record<
    string,
    {
      huntsCount: number;
      topHunts: string[];
      counters: {
        id: string;
        name: string;
        types: string[];
        passive: string | null;
        aoeDps2x: number;
        has2xAoe8: boolean;
        superMoves: string[];
      }[];
    }
  >;
}

const KANTO_META = kantoMetaRaw as unknown as KantoMetaData;

interface Props {
  player: PlayerState;
  liveMeta: LiveMetaState;
  inExt: boolean;
  onFetchPlacar: (cats: PlacarCategory[]) => Promise<void>;
  onSelectHunt: (huntId: string) => void;
  onHuntWithMon?: (uid: number) => void;
  onClearMarket?: () => void;
}

type SubTab = "leaderboard" | "tierlist" | "market" | "events" | "species" | "calc";
type TierSubMode = "byLevel" | "carries" | "boss" | "bench" | "brackets" | "types";
type MarketSortMode = "nota" | "preco" | "custo_beneficio" | "pechincha";

const PLACAR_CATS: { id: PlacarCategory; label: string }[] = [
  { id: "time", label: "Time DPS" },
  { id: "xph", label: "XP/h" },
  { id: "forte", label: "Mais Forte" },
  { id: "lv", label: "Nível" },
  { id: "tier", label: "Tier S" },
  { id: "shiny", label: "Shinies" },
  { id: "chefe", label: "Chefe" },
];

function formatDurationMs(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}min` : `${m}min`;
}

export const MetaRankingView: React.FC<Props> = ({
  player,
  liveMeta,
  inExt,
  onFetchPlacar,
  onSelectHunt,
  onHuntWithMon,
  onClearMarket,
}) => {
  const [sub, setSub] = useState<SubTab>("tierlist");
  const [placarCat, setPlacarCat] = useState<PlacarCategory>("time");
  const [tierMode, setTierMode] = useState<TierSubMode>("byLevel");
  const [tierRole, setTierRole] = useState<"field" | "bench">("field");
  const [tierLevelOverride, setTierLevelOverride] = useState<number | null>(null);
  const [tierOwnedOnly, setTierOwnedOnly] = useState(false);
  const [marketSort, setMarketSort] = useState<MarketSortMode>("nota");
  const [marketFilter, setMarketFilter] = useState("");
  const [speciesSearch, setSpeciesSearch] = useState("");
  const [speciesTypeFilter, setSpeciesTypeFilter] = useState("all");
  const [speciesSort, setSpeciesSort] = useState<"dex" | "atk" | "spa" | "spe" | "hp" | "bst">("dex");
  const [inspectedMarketMon, setInspectedMarketMon] = useState<{
    mon: PokeMon;
    title: string;
    price?: number;
    verdictLabel?: string;
  } | null>(null);
  const [manualSp, setManualSp] = useState<string>("alakazam");
  const [manualLv, setManualLv] = useState<number>(Math.min(100, Math.max(10, player.trainerLevel)));
  const [manualTier, setManualTier] = useState<PokemonTier>("A");
  const [selectedTypeCounter, setSelectedTypeCounter] = useState<string>("psychic");
  const [loadingLb, setLoadingLb] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());

  // Refresh real-time event countdowns & Market 5-min TTL every 30s while open
  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Owned species quick-lookup (best copy per species in player's party + box + 0-10 score!)
  const ownedBySpecies = useMemo(() => {
    const rank: Record<PokemonTier, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };
    const map = new Map<
      string,
      { mon: PokeMon; tier: PokemonTier; tierRank: number; score: number; nota: number }
    >();
    for (const m of [...player.party, ...player.box]) {
      const t = tierOf(m);
      const tRank = rank[t];
      const nota = scorePokemon0to10(m).overall;
      const score = tRank * 1000 + nota * 40 + (m.sh ? 250 : 0) + (m.fu ?? 0) * 80 + m.lv;
      const prev = map.get(m.sp);
      if (!prev || score > prev.score) {
        map.set(m.sp, { mon: m, tier: t, tierRank: tRank, score, nota });
      }
    }
    return map;
  }, [player.party, player.box]);

  const mostUsed = useMemo(() => aggregateMostUsedPokemon(liveMeta, player), [liveMeta, player]);
  const boxVal = useMemo(
    () => valuePlayerBox(player, liveMeta.marketBuckets, clockTick),
    [player, liveMeta.marketBuckets, clockTick]
  );

  const effectiveTierLv = Math.min(100, Math.max(5, tierLevelOverride ?? player.trainerLevel));
  const levelTierList = useMemo(
    () => (sub === "tierlist" && tierMode === "byLevel" && tierRole === "field" ? computeLevelTierList(player, effectiveTierLv) : null),
    [sub, tierMode, tierRole, player, effectiveTierLv]
  );

  const shapleyBenchList = useMemo(
    () =>
      sub === "tierlist" && tierMode === "byLevel" && tierRole === "bench"
        ? computeShapleyBenchTierList(player, effectiveTierLv)
        : null,
    [sub, tierMode, tierRole, player, effectiveTierLv]
  );

  // Live Market Listings Evaluator (multi-page accumulator + sort pills + comparison vs your best copy!)
  const marketOverview = useMemo(() => {
    const tierRank: Record<PokemonTier, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };
    const seenIds = new Set<number>();
    let totalPagesSeen = 0;
    const out: {
      listing: CompactMarketListing;
      mon: PokeMon;
      score: ReturnType<typeof scorePokemon0to10>;
      refPricePg: number | null;
      diffPct: number | null;
      dealTag: "pechincha" | "bom" | "justo" | "caro" | "sem_ref";
      ownerCompare: "novo" | "melhor" | "igual_ou_pior";
      ownedBestLabel: string | null;
      valuePerPrice: number;
    }[] = [];

    for (const bucket of Object.values(liveMeta.marketBuckets)) {
      if (bucket.cur !== "gold") continue;
      if (bucket.rows.length > 0) {
        totalPagesSeen += Math.max(1, bucket.pagesSeen ?? 1);
      }
      const validPrices = bucket.rows
        .filter((r) => !r.mine && r.price > 0)
        .map((r) => r.price)
        .sort((a, b) => a - b);
      const med = validPrices.length >= 2 ? validPrices[Math.floor(validPrices.length / 2)] : null;
      const refPricePg =
        bucket.hist && bucket.hist.n >= 2 && bucket.hist.avg > 0
          ? Math.round(bucket.hist.avg)
          : med;

      for (const row of bucket.rows) {
        if (seenIds.has(row.id) || row.price <= 0) continue;
        seenIds.add(row.id);
        const mon: PokeMon = {
          uid: row.id,
          sp: row.sp,
          lv: row.lv,
          tier: row.tier,
          tr: row.tier,
          iv:
            row.iv && row.iv.length === 6
              ? ([row.iv[0], row.iv[1], row.iv[2], row.iv[3], row.iv[4], row.iv[5]] as [
                  number,
                  number,
                  number,
                  number,
                  number,
                  number,
                ])
              : undefined,
          sh: row.sh,
          fu: row.fu,
          rf: row.rf,
          ms: row.hasSkin ? true : undefined,
        };
        const score = scorePokemon0to10(mon);
        const diffPct =
          refPricePg && refPricePg > 0
            ? Math.round(((row.price - refPricePg) / refPricePg) * 100)
            : null;
        const dealTag: "pechincha" | "bom" | "justo" | "caro" | "sem_ref" =
          diffPct === null
            ? "sem_ref"
            : diffPct <= -18
              ? "pechincha"
              : diffPct <= -5
                ? "bom"
                : diffPct <= 15
                  ? "justo"
                  : "caro";

        const owned = ownedBySpecies.get(row.sp);
        const rowRank = tierRank[row.tier] ?? 2;
        const ownerCompare: "novo" | "melhor" | "igual_ou_pior" = !owned
          ? "novo"
          : rowRank > owned.tierRank ||
              (rowRank === owned.tierRank && score.overall > owned.nota + 0.15)
            ? "melhor"
            : "igual_ou_pior";
        const ownedBestLabel = owned ? `${owned.tier} · nota ${formatDec(owned.nota)}` : null;
        const valuePerPrice = score.overall / Math.log10(Math.max(100, row.price));

        out.push({
          listing: row,
          mon,
          score,
          refPricePg,
          diffPct,
          dealTag,
          ownerCompare,
          ownedBestLabel,
          valuePerPrice,
        });
      }
    }

    const filterNorm = marketFilter
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    const filtered = filterNorm
      ? out.filter((item) => {
          const sp = getSpecies(item.listing.sp);
          const hay = `${sp.name} ${item.listing.sp} ${item.listing.tier}`
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
          return hay.includes(filterNorm);
        })
      : out;

    const sorted = [...filtered].sort((a, b) => {
      if (marketSort === "preco") {
        return a.listing.price - b.listing.price || b.score.overall - a.score.overall;
      }
      if (marketSort === "custo_beneficio") {
        return b.valuePerPrice - a.valuePerPrice || a.listing.price - b.listing.price;
      }
      if (marketSort === "pechincha") {
        return (a.diffPct ?? 999) - (b.diffPct ?? 999) || b.score.overall - a.score.overall;
      }
      // Default: "nota"
      return b.score.overall - a.score.overall || a.listing.price - b.listing.price;
    });

    return {
      totalCount: out.length,
      totalPagesSeen,
      rows: sorted.slice(0, 120),
    };
  }, [liveMeta.marketBuckets, ownedBySpecies, marketSort, marketFilter]);

  const analyzedMarketListings = marketOverview.rows;

  // Events & Calendar (refreshed live via clockTick)
  const typeOfDay = useMemo(() => getTypeOfDayInfo(player, clockTick), [player, clockTick]);
  const dailyLegend = useMemo(() => getDailyLegendaryInfo(player, clockTick), [player, clockTick]);
  const rocketInfo = useMemo(() => getRocketInvasionInfo(player, clockTick), [player, clockTick]);
  const seasonalSkins = useMemo(() => getSeasonalSkinsSchedule(player, clockTick), [player, clockTick]);
  const endgame = useMemo(() => getEndgameAdvisor(player), [player]);

  const currentPlacar = liveMeta.placar[placarCat] ?? null;

  const handleRefreshLeaderboard = async () => {
    if (loadingLb) return;
    setLoadingLb(true);
    try {
      const cats: PlacarCategory[] = Array.from(
        new Set<PlacarCategory>([placarCat, "time", "xph", "forte", "lv"])
      ).slice(0, 5);
      await onFetchPlacar(cats);
    } finally {
      setLoadingLb(false);
    }
  };

  const handleSwitchPlacarCat = async (cat: PlacarCategory) => {
    if (loadingLb) return;
    setPlacarCat(cat);
    if (inExt && player.source === "live" && !liveMeta.placar[cat]) {
      setLoadingLb(true);
      try {
        await onFetchPlacar([cat]);
      } finally {
        setLoadingLb(false);
      }
    }
  };

  const renderOwnedPill = (speciesId: string) => {
    const owned = ownedBySpecies.get(speciesId);
    if (!owned) {
      return (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
          Falta pegar
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
        <CheckCircle2 className="h-3 w-3" />
        Nv {owned.mon.lv} · {owned.tier}
        {owned.mon.sh ? " ★" : ""}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1">
          {[
            { id: "tierlist" as const, label: "Tier List p/ Nível", icon: <Crown className="h-3.5 w-3.5" /> },
            { id: "market" as const, label: "Análise Mercado", icon: <Store className="h-3.5 w-3.5" /> },
            { id: "leaderboard" as const, label: "Leaderboard ao Vivo", icon: <Trophy className="h-3.5 w-3.5" /> },
            { id: "events" as const, label: "Eventos & Hoje", icon: <Calendar className="h-3.5 w-3.5" /> },
            { id: "species" as const, label: "Espécies (V0.57)", icon: <BookOpen className="h-3.5 w-3.5" /> },
            { id: "calc" as const, label: "Cálculo", icon: <Calculator className="h-3.5 w-3.5" /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSub(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                sub === t.id ? "bg-white text-slate-950 shadow-2xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {liveMeta.serverTrainers !== null && (
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-700">
            {formatInt(liveMeta.serverTrainers)} treinadores no servidor
          </span>
        )}
      </div>

      {/* ================= 1. LEADERBOARD AO VIVO ================= */}
      {sub === "leaderboard" && (
        <div className="space-y-4">
          {/* Top Bar: Fetch Action + Server Counters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-slate-950">
                Ranking ao Vivo & Pokémon Mais Usados no Servidor
              </h2>
              <p className="text-xs text-slate-500">
                Consulta HTTP somente leitura (zero tráfego WebSocket). Chefe da Semana e Shinies sincronizam automaticamente quando você abre o Ranking no jogo.
              </p>
            </div>
            <button
              onClick={handleRefreshLeaderboard}
              disabled={loadingLb || !inExt}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLb ? "animate-spin" : ""}`} />
              {loadingLb ? "Carregando placar..." : "Atualizar Ranking do Servidor"}
            </button>
          </div>

          {!inExt && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              Para puxar o Leaderboard em tempo real da sua conta, abra o Analisador pela <strong>Extensão do Chrome</strong> dentro de <code>pokehunt.com.br/game</code>. Enquanto isso, a aba <strong>Tier List Kanto</strong> e <strong>Eventos & Hoje</strong> já funcionam 100%!
            </div>
          )}

          {/* Server Shiny Counter + Your Rank Strip (Boolean() prevents stray "0" & reveals Chefe da Semana!) */}
          {Boolean(
            liveMeta.boards?.shinyConta ||
              liveMeta.boards?.desafio ||
              (currentPlacar?.eu?.length ?? 0) > 0
          ) && (
            <div className="grid gap-3 sm:grid-cols-3">
              {currentPlacar?.eu?.[0] && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                  <div className="text-[11px] font-bold uppercase text-blue-700">Sua Posição ({placarCat})</div>
                  <div className="mt-0.5 text-xl font-black text-slate-950">
                    #{formatInt(currentPlacar.eu[0].n)}
                    {currentPlacar.total > 0 && (
                      <span className="ml-1.5 text-xs font-semibold text-slate-500">
                        de {formatInt(currentPlacar.total)}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {liveMeta.boards?.shinyConta && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <div className="text-[11px] font-bold uppercase text-amber-700">Shinies no Servidor</div>
                  <div className="mt-0.5 text-xl font-black text-slate-950">
                    {formatInt(liveMeta.boards.shinyConta.pegos)}{" "}
                    <span className="text-xs font-semibold text-slate-500">
                      capturados / {formatInt(liveMeta.boards.shinyConta.apareceram)} vistos
                    </span>
                  </div>
                </div>
              )}
              {liveMeta.boards?.desafio && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                  <div className="text-[11px] font-bold uppercase text-rose-700">Chefe da Semana</div>
                  <div className="mt-0.5 text-base font-black text-slate-950">
                    {getSpecies(liveMeta.boards.desafio.boss).name}
                  </div>
                  {liveMeta.boards.desafio.me && (
                    <div className="text-xs font-semibold text-rose-800">
                      Você: #{liveMeta.boards.desafio.me.n} ({formatInt(liveMeta.boards.desafio.me.v)} dano)
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Most-Used Pokémon on the Live Server */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-orange-500" />
                <h3 className="text-sm font-extrabold text-slate-950">
                  Pokémon Mais Usados no Top Ranking (ao Vivo)
                </h3>
              </div>
              <span className="text-xs font-semibold text-slate-500">{mostUsed.sourceLabel}</span>
            </div>

            {mostUsed.stats.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                Clique em <strong>Atualizar Ranking do Servidor</strong> acima para analisar os 6 Pokémon de cada treinador no Top DPS e descobrir exatamente quais espécies dominam o servidor hoje.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {mostUsed.stats.slice(0, 15).map((st, idx) => (
                  <div
                    key={st.speciesId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 shrink-0 text-xs font-black text-slate-400">#{idx + 1}</span>
                      <img
                        src={getSpriteUrl(st.speciesId)}
                        alt={st.name}
                        className="h-9 w-9 shrink-0 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-slate-900">{st.name}</div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {st.teamUsagePct > 0 ? `${formatDec(st.teamUsagePct)}% dos times` : `${st.forteCount}× Mais Forte`} · Nv ~{st.avgLevel} · {st.topTier}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">{renderOwnedPill(st.speciesId)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Category Tabs + Live Leaderboard Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {PLACAR_CATS.map((c) => (
                <button
                  key={c.id}
                  disabled={loadingLb}
                  onClick={() => handleSwitchPlacarCat(c.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition disabled:opacity-50 ${
                    placarCat === c.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {!currentPlacar || currentPlacar.linhas.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500">
                Nenhum dado carregado para <strong>{PLACAR_CATS.find((c) => c.id === placarCat)?.label}</strong> ainda. Clique em <strong>Atualizar Ranking do Servidor</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-3">Treinador</th>
                      <th className="py-2 pr-3 text-right">Valor</th>
                      <th className="py-2">Time / Destaque</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {currentPlacar.linhas.slice(0, 25).map((row) => {
                      const isMe = row.nome.toLowerCase() === player.trainerName.toLowerCase();
                      return (
                        <tr key={`${row.n}-${row.nome}`} className={isMe ? "bg-blue-50/70" : ""}>
                          <td className="py-2 pr-2 font-black text-slate-500">#{row.n}</td>
                          <td className="py-2 pr-3 font-bold text-slate-900">
                            {row.nome}
                            {isMe && (
                              <span className="ml-1.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                                Você
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-right font-extrabold tabular-nums text-slate-900">
                            {placarCat === "xph" ? `${formatXpCompact(row.v)}/h` : formatInt(row.v)}
                          </td>
                          <td className="py-2">
                            {Array.isArray(row.tm) && row.tm.length > 0 ? (
                              <div className="flex items-center gap-1">
                                {row.tm.slice(0, 6).map((m, i) => (
                                  <div
                                    key={`${m.sp}-${i}`}
                                    title={`${getSpecies(m.sp).name} Nv ${m.lv} ${m.t ?? ""}`}
                                    className="flex items-center rounded bg-slate-100 px-1 py-0.5"
                                  >
                                    <img
                                      src={getSpriteUrl(m.sp, Boolean(m.sh))}
                                      alt={m.sp}
                                      className="h-6 w-6 object-contain"
                                      style={{ imageRendering: "pixelated" }}
                                    />
                                  </div>
                                ))}
                              </div>
                            ) : row.m?.sp ? (
                              <div className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-0.5">
                                <img
                                  src={getSpriteUrl(row.m.sp, Boolean(row.m.sh))}
                                  alt={row.m.sp}
                                  className="h-6 w-6 object-contain"
                                  style={{ imageRendering: "pixelated" }}
                                />
                                <span className="font-bold text-slate-800">
                                  {getSpecies(row.m.sp).name} Nv {row.m.lv}
                                </span>
                                {row.m.t && (
                                  <span className="rounded bg-slate-800 px-1 text-[10px] font-bold text-white">
                                    {row.m.t}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 2. TIER LIST KANTO (EXACT An LEARNSETS) ================= */}
      {sub === "tierlist" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-slate-950">
                Tier List Científica de Kanto (Fórmulas & Golpes Oficiais do Jogo)
              </h2>
              <p className="text-xs text-slate-500">
                Simulada sobre todas as 151 espécies e 239 caçadas usando os golpes reais (<code>An</code>), cooldowns e velocidade <code>U0</code>. Verde = você já tem!
              </p>
            </div>
            <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {[
                { id: "byLevel" as const, label: `Seu Nível (Nv ${effectiveTierLv})` },
                { id: "carries" as const, label: "Top Caçadas (XP/h)" },
                { id: "boss" as const, label: "Chefes & Ginásios" },
                { id: "bench" as const, label: "Banco & Combos" },
                { id: "brackets" as const, label: "Rota Nv 10→100" },
                { id: "types" as const, label: "Counters por Tipo" },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => setTierMode(m.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    tierMode === m.id ? "bg-white text-slate-950 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {tierMode === "byLevel" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold text-slate-950">
                      {tierRole === "field"
                        ? `Em Campo · Quem rende mais no Nível ${effectiveTierLv}`
                        : `No Banco (Valor de Shapley) · Nível ${effectiveTierLv}`}
                    </h3>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setTierRole("field")}
                        className={`rounded-md px-2.5 py-0.5 transition ${
                          tierRole === "field" ? "bg-white text-slate-950 shadow-2xs" : "text-slate-600"
                        }`}
                      >
                        Em Campo
                      </button>
                      <button
                        type="button"
                        onClick={() => setTierRole("bench")}
                        className={`rounded-md px-2.5 py-0.5 transition ${
                          tierRole === "bench" ? "bg-white text-slate-950 shadow-2xs" : "text-slate-600"
                        }`}
                      >
                        No Banco (Shapley)
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {tierRole === "field" ? (
                      <>
                        O <strong>número grande</strong> é a nota no seu nível (base 100). Entre parênteses <strong>(ex.: 106)</strong>, a nota se ele fosse <strong>Tier S</strong>.
                      </>
                    ) : (
                      <>
                        <strong>Valor de Shapley exato:</strong> mede a contribuição marginal real de cada Pokémon no banco em todas as ordens de entrada (resolvendo teto de passivas e combos!).
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
                    <span>Nível: {effectiveTierLv}</span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={effectiveTierLv}
                      onChange={(e) => setTierLevelOverride(Number(e.target.value))}
                      className="w-24 accent-blue-600"
                    />
                    {tierLevelOverride !== null && (
                      <button
                        type="button"
                        onClick={() => setTierLevelOverride(null)}
                        className="text-[10px] font-extrabold text-blue-600 hover:underline"
                      >
                        Meu ({player.trainerLevel})
                      </button>
                    )}
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={tierOwnedOnly}
                      onChange={(e) => setTierOwnedOnly(e.target.checked)}
                      className="accent-blue-600"
                    />
                    Só meus / evoluíveis
                  </label>
                </div>
              </div>

              {tierRole === "field" && levelTierList && (
              <div className="space-y-3">
                {levelTierList.tiers.map((bucket) => {
                  const items = tierOwnedOnly
                    ? bucket.entries.filter((e) => e.ownership !== "none")
                    : bucket.entries;
                  if (items.length === 0) return null;
                  const railStyle =
                    bucket.tier === 1
                      ? "bg-rose-700 text-white"
                      : bucket.tier === 2
                        ? "bg-amber-600 text-white"
                        : bucket.tier === 3
                          ? "bg-sky-600 text-white"
                          : "bg-slate-500 text-white";
                  return (
                    <div
                      key={bucket.tier}
                      className="flex overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs"
                    >
                      <div
                        className={`flex w-14 shrink-0 flex-col items-center justify-center px-2 py-3 text-center sm:w-16 ${railStyle}`}
                      >
                        <span className="text-[10px] font-bold uppercase opacity-90">Tier</span>
                        <span className="text-2xl font-black leading-none">{bucket.tier}</span>
                      </div>

                      <div className="min-w-0 flex-1 p-3.5">
                        <div className="mb-2.5 text-xs font-bold text-slate-500">
                          {bucket.label} ({items.length})
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {items.map((entry) => {
                            const theme = getTypeTheme(entry.species.types[0]);
                            const highlighted = entry.ownership !== "none";
                            return (
                              <button
                                key={entry.speciesId}
                                type="button"
                                onClick={() => {
                                  if (entry.ownership === "owned" && entry.ownedUid != null && onHuntWithMon) {
                                    onHuntWithMon(entry.ownedUid);
                                  } else if (entry.bestHuntId) {
                                    onSelectHunt(entry.bestHuntId);
                                  }
                                }}
                                title={
                                  entry.ownership === "owned"
                                    ? `Clique para caçar com seu ${entry.species.name}`
                                    : entry.ownership === "evolve"
                                      ? `Você tem ${entry.evolveFromName} — evolua para ${entry.species.name}`
                                      : entry.bestHuntName
                                        ? `Melhor caçada: ${entry.bestHuntName}`
                                        : undefined
                                }
                                className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition hover:shadow-xs ${
                                  highlighted
                                    ? "border-blue-400 bg-blue-50/35 hover:bg-blue-50/70"
                                    : "border-slate-200 bg-white hover:border-slate-300"
                                }`}
                              >
                                <div
                                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                                  style={{ backgroundColor: theme.cardBg }}
                                >
                                  <img
                                    src={getSpriteUrl(entry.speciesId, Boolean(entry.ownedMon?.sh))}
                                    alt={entry.species.name}
                                    className="pixel-sprite h-9 w-9 object-contain"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-extrabold text-slate-900">
                                    {entry.species.name}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-baseline gap-1">
                                    <span className="text-base font-black leading-none text-slate-950">
                                      {entry.score}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-500">
                                      ({entry.scoreTierS})
                                    </span>
                                    {entry.ownership === "owned" && (
                                      <span className="ml-0.5 text-[11px] font-bold text-blue-600">
                                        você tem
                                      </span>
                                    )}
                                    {entry.ownership === "evolve" && (
                                      <span className="ml-0.5 text-[11px] font-bold text-emerald-700">
                                        só evoluir
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}

              {tierRole === "bench" && shapleyBenchList && (
                <div className="space-y-3">
                  {shapleyBenchList.tiers.map((bucket) => {
                    const items = tierOwnedOnly
                      ? bucket.entries.filter((e) => e.ownership !== "none")
                      : bucket.entries;
                    if (items.length === 0) return null;
                    const railStyle =
                      bucket.tier === 1
                        ? "bg-emerald-700 text-white"
                        : bucket.tier === 2
                          ? "bg-blue-600 text-white"
                          : bucket.tier === 3
                            ? "bg-amber-600 text-white"
                            : "bg-slate-500 text-white";
                    return (
                      <div
                        key={bucket.tier}
                        className="flex overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs"
                      >
                        <div
                          className={`flex w-14 shrink-0 flex-col items-center justify-center px-2 py-3 text-center sm:w-16 ${railStyle}`}
                        >
                          <span className="text-[10px] font-bold uppercase opacity-90">Tier</span>
                          <span className="text-2xl font-black leading-none">{bucket.tier}</span>
                        </div>
                        <div className="min-w-0 flex-1 p-3.5">
                          <div className="mb-2.5 text-xs font-bold text-slate-500">
                            {bucket.label} ({items.length})
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {items.map((entry) => {
                              const theme = getTypeTheme(entry.species.types[0]);
                              const highlighted = entry.ownership !== "none";
                              return (
                                <div
                                  key={entry.speciesId}
                                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 ${
                                    highlighted
                                      ? "border-emerald-400 bg-emerald-50/35"
                                      : "border-slate-200 bg-white"
                                  }`}
                                >
                                  <div
                                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                                    style={{ backgroundColor: theme.cardBg }}
                                  >
                                    <img
                                      src={getSpriteUrl(entry.speciesId)}
                                      alt={entry.species.name}
                                      className="pixel-sprite h-9 w-9 object-contain"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-extrabold text-slate-900">
                                      {entry.species.name}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                                      <span className="text-sm font-black text-emerald-700">
                                        +{entry.marginalPct.toFixed(1).replace(".", ",")}%
                                      </span>
                                      <span className="text-[11px] font-semibold text-slate-500">
                                        nota {entry.score}
                                      </span>
                                      {entry.ownership === "owned" && (
                                        <span className="text-[10px] font-bold text-blue-600">você tem</span>
                                      )}
                                      {entry.ownership === "evolve" && (
                                        <span className="text-[10px] font-bold text-emerald-700">
                                          evoluir {entry.evolveFromName}
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 truncate text-[10px] text-slate-500">
                                      {entry.species.types.map((t) => TYPE_PT[t] ?? t).join(" / ")}
                                      {entry.species.passive
                                        ? ` · ${PASSIVE_SHORT_PT[entry.species.passive.k] ?? entry.species.passive.k} +${entry.species.passive.v}%`
                                        : ""}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tierMode === "carries" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-950">
                <strong>Descoberta do código-fonte:</strong> a fórmula <code>Ro(golpe)</code> tem piso de 76 de poder, então Pokémon rápidos (<code>U0</code> baixo) com golpes STAB de <strong>3 alvos</strong> (ex.: <strong>Alakazam, Dodrio, Aerodactyl, Arcanine, Scyther</strong>) limpam bandos mais rápido que tanques lentos!
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Pokémon</th>
                      <th className="px-3 py-2.5 text-right">Nota</th>
                      <th className="px-3 py-2.5 text-right">XP/h Nv 40</th>
                      <th className="px-3 py-2.5 text-right">XP/h Nv 100</th>
                      <th className="px-3 py-2.5">Melhor Caçada (Nv 40 / 100)</th>
                      <th className="px-3 py-2.5 text-right">No seu PC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {KANTO_META.topHuntCarries.map((c, idx) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-black text-slate-400">#{idx + 1}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <img
                              src={getSpriteUrl(c.id)}
                              alt={c.name}
                              className="h-8 w-8 object-contain"
                              style={{ imageRendering: "pixelated" }}
                            />
                            <div>
                              <div className="font-extrabold text-slate-900">{c.name}</div>
                              <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                {c.types.map((t) => TYPE_PT[t] ?? t).join(" / ")} · {c.intervalMs}ms
                                {c.passive ? ` · ${c.passive}` : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-black ${
                              c.score >= 85
                                ? "bg-amber-100 text-amber-800"
                                : c.score >= 80
                                  ? "bg-violet-100 text-violet-800"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {formatDec(c.score)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800">
                          {formatXpCompact(c.xp40)}
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800">
                          {formatXpCompact(c.xp100)}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">
                          <div>40: {c.hunt40}</div>
                          <div className="text-slate-400">100: {c.hunt100}</div>
                        </td>
                        <td className="px-3 py-2 text-right">{renderOwnedPill(c.id)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Legendaries note */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                  <Sparkles className="h-4 w-4" />
                  Lendários de Kanto (Meta Futuro — ainda não capturáveis na caçada normal)
                </div>
                <div className="grid gap-2 sm:grid-cols-5">
                  {KANTO_META.legendaries.map((l) => (
                    <div key={l.id} className="flex items-center gap-2 rounded-xl bg-white/80 p-2">
                      <img
                        src={getSpriteUrl(l.id)}
                        alt={l.name}
                        className="h-8 w-8 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-slate-900">{l.name}</div>
                        <div className="text-[10px] font-bold text-amber-700">
                          Nota {formatDec(l.score)} · {formatXpCompact(l.xp100)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tierMode === "boss" && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">Pokémon (Chefes, Ginásios & Liga)</th>
                    <th className="px-3 py-2.5 text-right">Força Nv 100</th>
                    <th className="px-3 py-2.5 text-right">DPS 1-Alvo</th>
                    <th className="px-3 py-2.5 text-right">HP Efetivo</th>
                    <th className="px-3 py-2.5">Melhores Golpes</th>
                    <th className="px-3 py-2.5 text-right">No seu PC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {KANTO_META.topBossCarries.map((b, idx) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-black text-slate-400">#{idx + 1}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <img
                            src={getSpriteUrl(b.id)}
                            alt={b.name}
                            className="h-8 w-8 object-contain"
                            style={{ imageRendering: "pixelated" }}
                          />
                          <div>
                            <div className="font-extrabold text-slate-900">{b.name}</div>
                            <div className="text-[10px] font-semibold text-slate-500">
                              {b.types.map((t) => TYPE_PT[t] ?? t).join(" / ")}
                              {b.passive ? ` · ${b.passive}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-black tabular-nums text-slate-950">
                        {formatInt(b.force100)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-rose-700">
                        {formatInt(b.singleDps100)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-700">
                        {formatInt(b.ehp100)}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-600">{b.bestMoves.slice(0, 2).join(", ")}</td>
                      <td className="px-3 py-2 text-right">{renderOwnedPill(b.id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tierMode === "bench" && (
            <div className="space-y-4">
              {/* 3 Optimal Bench Templates */}
              <div className="grid gap-3 md:grid-cols-3">
                {KANTO_META.benchTemplates.map((tpl) => (
                  <div key={tpl.name} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                    <div className="text-xs font-extrabold text-slate-950">{tpl.name}</div>
                    <div className="mt-1 text-[11px] font-bold text-emerald-700">{tpl.bonusHighlight}</div>
                    <p className="mt-1 text-[11px] text-slate-500">{tpl.summary}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {tpl.slots.map((id) => {
                        const owned = ownedBySpecies.has(id);
                        return (
                          <div
                            key={id}
                            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                              owned
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-slate-200 bg-slate-50 text-slate-600"
                            }`}
                          >
                            <img
                              src={getSpriteUrl(id)}
                              alt={id}
                              className="h-5 w-5 object-contain"
                              style={{ imageRendering: "pixelated" }}
                            />
                            <span>{getSpecies(id).name}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Top 12 Bench Supports */}
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {KANTO_META.topBenchSupports.map((b, idx) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xs font-black text-slate-400">#{idx + 1}</span>
                      <img
                        src={getSpriteUrl(b.id)}
                        alt={b.name}
                        className="h-9 w-9 shrink-0 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-slate-900">{b.name}</div>
                        <div className="truncate text-[11px] font-semibold text-blue-700">
                          Banco: +{b.benchPct}% {b.benchStat ?? "sinergia"}
                        </div>
                        <div className="truncate text-[10px] text-slate-500">
                          {b.combos.length > 0 ? b.combos.join(" · ") : b.perks.join(" · ")}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">{renderOwnedPill(b.id)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tierMode === "brackets" && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5">Seu Nível</th>
                    <th className="px-3 py-2.5">Melhor Caçada Meta</th>
                    <th className="px-3 py-2.5">Melhor Carry Realista</th>
                    <th className="px-3 py-2.5 text-right">XP/h Solo (Tier A)</th>
                    <th className="px-3 py-2.5">2ª Opção</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {KANTO_META.brackets.map((br) => {
                    const isNearMe = Math.abs(br.level - player.trainerLevel) <= 5;
                    return (
                      <tr key={br.level} className={isNearMe ? "bg-blue-50/70" : "hover:bg-slate-50/60"}>
                        <td className="px-3 py-2.5 font-black text-slate-900">
                          Nv {br.level}
                          {isNearMe && (
                            <span className="ml-1.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                              Sua faixa
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            onClick={() => onSelectHunt(br.huntId)}
                            className="text-left font-bold text-blue-700 hover:underline"
                          >
                            {br.huntName}
                          </button>
                          <div className="text-[10px] text-slate-500">
                            Nv {br.calcLv} · bandos de ~{br.packAvg}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <img
                              src={getSpriteUrl(br.bestCarry.id)}
                              alt={br.bestCarry.name}
                              className="h-6 w-6 object-contain"
                              style={{ imageRendering: "pixelated" }}
                            />
                            <span className="font-bold text-slate-900">{br.bestCarry.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-extrabold tabular-nums text-emerald-700">
                          {formatXpCompact(br.bestCarry.xpPerHour)}/h
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-500">
                          {br.runnerUp ? `${br.runnerUp.huntName} (${formatXpCompact(br.runnerUp.xpPerHour)}/h)` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tierMode === "types" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(KANTO_META.typeCounters).map((t) => {
                  const theme = getTypeTheme(t);
                  const active = selectedTypeCounter === t;
                  return (
                    <button
                      key={t}
                      onClick={() => setSelectedTypeCounter(t)}
                      style={active ? { backgroundColor: theme.cardBg, color: theme.cardText } : undefined}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        active ? "shadow-xs" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      Caçadas {TYPE_PT[t] ?? t}
                    </button>
                  );
                })}
              </div>

              {KANTO_META.typeCounters[selectedTypeCounter] && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-950">
                        Melhores Counters 2× contra Caçadas de {TYPE_PT[selectedTypeCounter] ?? selectedTypeCounter}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Principais mapas: {KANTO_META.typeCounters[selectedTypeCounter].topHunts.join(" · ")}
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {KANTO_META.typeCounters[selectedTypeCounter].counters.map((c, idx) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-xs font-black text-slate-400">#{idx + 1}</span>
                          <img
                            src={getSpriteUrl(c.id)}
                            alt={c.name}
                            className="h-9 w-9 shrink-0 object-contain"
                            style={{ imageRendering: "pixelated" }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-slate-900">{c.name}</div>
                            <div className="text-[11px] font-bold text-blue-700">
                              AoE DPS 2×: {formatInt(c.aoeDps2x)}
                            </div>
                            <div className="truncate text-[10px] text-slate-500">{c.superMoves.join(", ")}</div>
                          </div>
                        </div>
                        <div className="shrink-0">{renderOwnedPill(c.id)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= 3. MERCADO (VALUATION DO MEU PC) ================= */}
      {sub === "market" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-slate-950">
                Avaliação Passiva do Mercado (Líquido pós-taxa 15% & Nota 0–10)
              </h2>
              <p className="text-xs text-slate-500">
                100% somente leitura: abra o <strong>Mercado</strong> dentro do PokéHunt e filtre os Pokémon que quiser consultar — os preços, média de vendas (<code>hist</code>) e Nota 0–10 aparecem aqui automaticamente!
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Sincronização passiva (0 envio WS)
            </span>
          </div>

          {/* KPI Strip */}
          {!inExt && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              Para consultar preços reais do Mercado da sua conta, abra o Analisador pela <strong>Extensão do Chrome</strong> dentro de <code>pokehunt.com.br/game</code>.
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="text-[11px] font-bold uppercase text-emerald-700">
                Vendáveis no Mercado (Líquido -15%)
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums text-emerald-950">
                {formatInt(boxVal.totalMarketNetPg)} PG
              </div>
              <div className="text-xs font-semibold text-emerald-800">
                {boxVal.sellableCount} Pokémon cotados (bruto {formatInt(boxVal.totalMarketGrossPg)} PG)
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">Piso Prof. Oak (Sem Taxa)</div>
              <div className="mt-1 text-2xl font-black tabular-nums text-slate-900">
                {formatInt(boxVal.totalOakPg)} PG
              </div>
              <div className="text-xs font-semibold text-slate-500">
                {boxVal.oakCount} Pokémon D/C/comuns no PC
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="text-[11px] font-bold uppercase text-amber-800">Aguardando Cotação</div>
              <div className="mt-1 text-2xl font-black tabular-nums text-amber-950">
                {boxVal.unpricedHighValueCount}
              </div>
              <div className="text-xs font-semibold text-amber-800">
                Tier A/S, Shinies ou Fusões (exclui Time e Favoritos ★)
              </div>
            </div>
          </div>

          {/* Table of High-Value & Quoted Box Pokémon */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                  <th className="px-3 py-2.5">Pokémon no PC</th>
                  <th className="px-3 py-2.5 text-right">Piso / Mediana</th>
                  <th className="px-3 py-2.5 text-right">Média Vendas</th>
                  <th className="px-3 py-2.5 text-right">Líquido (-15%)</th>
                  <th className="px-3 py-2.5 text-right">Veredito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {boxVal.items
                  .filter((i) => i.channel !== "oak" || i.listingCount > 0)
                  .slice(0, 40)
                  .map((item) => (
                    <tr key={item.mon.uid} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <img
                            src={getSpriteUrl(item.mon.sp, Boolean(item.mon.sh))}
                            alt={item.speciesName}
                            className="h-8 w-8 object-contain"
                            style={{ imageRendering: "pixelated" }}
                          />
                          <div>
                            <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                              <span>{item.speciesName}</span>
                              <span className={`rounded px-1.5 py-0.5 text-[10px] leading-none font-black ${TIER_COLORS[item.tier]}`}>
                                {item.tier}
                              </span>
                              {item.mon.sh && <span className="text-amber-500">★</span>}
                              {(item.mon.fu ?? 0) > 0 && (
                                <span className="rounded bg-blue-100 px-1 text-[10px] font-bold text-blue-700">
                                  +{item.mon.fu}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              Nv {item.mon.lv} · Oak: {formatInt(item.oakPayoutPg)} PG
                              {item.fusionEstimated ? " · fusão estimada" : ""}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                        {item.floorPg !== null ? (
                          <>
                            <div className="font-bold">{formatInt(item.floorPg)} PG</div>
                            {item.medianPg !== null && (
                              <div className="text-[10px] text-slate-400">med {formatInt(item.medianPg)}</div>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                        {item.histAvgPg !== null ? (
                          <>
                            <div className="font-bold">{formatInt(item.histAvgPg)} PG</div>
                            <div className="text-[10px] text-slate-400">{item.histSoldCount} vendas</div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-black tabular-nums text-emerald-700">
                        {item.channel === "unpriced" ? (
                          <span className="font-semibold text-amber-600">Sem cotação</span>
                        ) : item.channel === "no_market_data" ? (
                          <span className="font-semibold text-slate-500">Sem anúncios</span>
                        ) : (
                          `${formatInt(item.netPg)} PG`
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {item.channel === "market" ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                            Vender no Mercado
                          </span>
                        ) : item.channel === "oak" ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Prof. Oak
                          </span>
                        ) : item.channel === "no_market_data" ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                            Sem histórico
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Busque no Mercado
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {boxVal.items.filter((i) => i.channel !== "oak" || i.listingCount > 0).length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                Nenhum Pokémon Tier A/S/Shiny/Fusão solto no PC para cotar (seus favoritos ★ e time ativo ficam protegidos).
              </div>
            )}
          </div>

          {/* LIVE MARKET LISTINGS ANALYZER (Multi-Page Accumulator + Sort Pills + Owner Comparison!) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-slate-950">
                  <Search className="h-4 w-4 text-blue-600" />
                  Análise dos Pokémon à Venda no Mercado (Nota 0–10 & Custo-Benefício)
                  {marketOverview.totalCount > 0 && (
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-800">
                      {marketOverview.totalCount} anúncio{marketOverview.totalCount > 1 ? "s" : ""}
                      {marketOverview.totalPagesSeen > 1
                        ? ` · ${marketOverview.totalPagesSeen} págs. juntas`
                        : ""}
                    </span>
                  )}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  <strong>1.</strong> Abra o Mercado no jogo, filtre o Pokémon e clique em{" "}
                  <strong>Ver ofertas</strong>. <strong>2.</strong> As notas aparecem aqui sozinhas
                  — se tiver mais de uma página, vá passando que elas se juntam aqui!
                </p>
              </div>
              {marketOverview.totalCount > 0 && onClearMarket && (
                <button
                  type="button"
                  onClick={onClearMarket}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 hover:text-rose-600"
                >
                  Limpar anúncios
                </button>
              )}
            </div>

            {marketOverview.totalCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[11px] font-bold text-slate-500">Ordem:</span>
                  {(
                    [
                      { id: "nota", label: "Melhor Nota" },
                      { id: "preco", label: "Menor Preço" },
                      { id: "custo_beneficio", label: "Custo-Benefício" },
                      { id: "pechincha", label: "Pechincha" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMarketSort(opt.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        marketSort === opt.id
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={marketFilter}
                  onChange={(e) => setMarketFilter(e.target.value)}
                  placeholder="Filtrar espécie ou tier..."
                  className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 outline-none focus:border-blue-500"
                />
              </div>
            )}

            {analyzedMarketListings.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {analyzedMarketListings.map(
                  ({ listing, mon, score, diffPct, dealTag, ownerCompare, ownedBestLabel }) => {
                    const dealBadge =
                      dealTag === "pechincha"
                        ? { txt: `Pechincha ${diffPct}%`, cls: "bg-emerald-100 text-emerald-800" }
                        : dealTag === "bom"
                          ? { txt: `Bom preço ${diffPct}%`, cls: "bg-sky-100 text-sky-800" }
                          : dealTag === "justo"
                            ? { txt: "Preço justo", cls: "bg-slate-100 text-slate-700" }
                            : dealTag === "caro"
                              ? { txt: `Caro +${diffPct}%`, cls: "bg-rose-100 text-rose-700" }
                              : { txt: "Sem média", cls: "bg-slate-100 text-slate-500" };
                    const ownerBadge =
                      ownerCompare === "novo"
                        ? { txt: "🆕 Você não tem", cls: "bg-blue-100 text-blue-800" }
                        : ownerCompare === "melhor"
                          ? { txt: "⬆️ Melhor que o seu", cls: "bg-emerald-100 text-emerald-800" }
                          : { txt: "Já tem igual ou melhor", cls: "bg-slate-100 text-slate-500" };
                    return (
                      <button
                        key={listing.id}
                        type="button"
                        onClick={() =>
                          setInspectedMarketMon({
                            mon,
                            title: `${getSpecies(listing.sp).name} (Anúncio #${listing.id})`,
                            price: listing.price,
                            verdictLabel: `${dealBadge.txt} · ${ownerBadge.txt}${ownedBestLabel ? ` (seu: ${ownedBestLabel})` : ""}`,
                          })
                        }
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-left transition hover:border-blue-400 hover:bg-blue-50/40"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={getSpriteUrl(listing.sp, listing.sh)}
                            alt={listing.sp}
                            className="pixel-sprite h-9 w-9 shrink-0 object-contain"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 truncate text-xs font-extrabold text-slate-900">
                              <span className="truncate">{getSpecies(listing.sp).name}</span>
                              <span className={`rounded px-1 py-0.5 text-[9px] font-black ${TIER_COLORS[listing.tier]}`}>
                                {listing.tier}
                              </span>
                              {listing.sh && <span className="text-amber-500">★</span>}
                            </div>
                            <div className="text-[11px] font-bold text-slate-700">
                              {formatInt(listing.price)} PG · Nv {listing.lv}
                              {listing.fu > 0 ? ` +${listing.fu}` : ""}
                            </div>
                            <span
                              title={ownedBestLabel ? `Seu melhor atual: ${ownedBestLabel}` : undefined}
                              className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[9px] font-extrabold ${ownerBadge.cls}`}
                            >
                              {ownerBadge.txt}
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0 text-right space-y-1">
                          <div className="text-xs font-black text-blue-700">
                            {score.overallInt}/10{" "}
                            <span className="text-[10px] font-semibold text-slate-400">
                              ({formatDec(score.overall)})
                            </span>
                          </div>
                          <span className={`inline-block rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${dealBadge.cls}`}>
                            {dealBadge.txt}
                          </span>
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs text-slate-600">
                {marketOverview.totalCount > 0
                  ? "Nenhum anúncio acumulado bate com esse filtro."
                  : "Abra a janela do Mercado dentro do PokéHunt para avaliar automaticamente os anúncios ao vivo — ou teste qualquer Pokémon abaixo antes de comprar:"}
              </div>
            )}

            {/* Quick On-Demand Market Listing Evaluator */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="font-bold text-slate-600">Avaliar compra rápida:</span>
              <select
                value={manualSp}
                onChange={(e) => setManualSp(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800"
              >
                {DB.species.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={100}
                value={manualLv}
                onChange={(e) => setManualLv(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                title="Nível do Pokémon no anúncio"
              />
              <select
                value={manualTier}
                onChange={(e) => setManualTier(e.target.value as PokemonTier)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800"
              >
                {(["S", "A", "B", "C", "D"] as const).map((t) => (
                  <option key={t} value={t}>
                    Tier {t}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  setInspectedMarketMon({
                    mon: { uid: -1, sp: manualSp, lv: manualLv, tier: manualTier, tr: manualTier },
                    title: `${getSpecies(manualSp).name} (Simulação de Compra)`,
                  })
                }
                className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-700"
              >
                Ver Nota 0–10 & Radar
              </button>
            </div>
          </div>

          {/* Market Listing Score & Radar Modal */}
          {inspectedMarketMon && (
            <div
              onClick={() => setInspectedMarketMon(null)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md space-y-3 rounded-2xl bg-slate-50 p-4 shadow-2xl"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <img
                      src={getSpriteUrl(inspectedMarketMon.mon.sp, Boolean(inspectedMarketMon.mon.sh))}
                      alt=""
                      className="pixel-sprite h-9 w-9 object-contain"
                    />
                    <div>
                      <div className="text-sm font-extrabold text-slate-950">
                        {inspectedMarketMon.title}
                      </div>
                      {inspectedMarketMon.price !== undefined && (
                        <div className="text-xs font-bold text-emerald-700">
                          {formatInt(inspectedMarketMon.price)} PG
                          {inspectedMarketMon.verdictLabel ? ` · ${inspectedMarketMon.verdictLabel}` : ""}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedMarketMon(null)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <PokemonScoreCard mon={inspectedMarketMon.mon} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 4. EVENTOS, SKINS SAZONAIS, CASAS & REFINO ================= */}
      {sub === "events" && (
        <div className="space-y-4">
          {/* Top 3 Real-Time Daily Cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Tipo do Dia (+25% XP Pokémon — 1 ou 2 tipos exatos!) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-blue-700">
                  <Zap className="h-4 w-4" /> Tipo do Dia (+25% XP)
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  vira em {formatDurationMs(typeOfDay.msUntilNext)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {typeOfDay.types.map((t) => (
                  <span
                    key={t}
                    style={{
                      backgroundColor: getTypeTheme(t).cardBg,
                      color: getTypeTheme(t).cardText,
                    }}
                    className="rounded-lg px-3 py-1 text-sm font-black"
                  >
                    {TYPE_PT[t] ?? t}
                  </span>
                ))}
                <span className="ml-1 text-xs text-slate-500">
                  Amanhã:{" "}
                  <strong>
                    {typeOfDay.nextTypes.map((t) => TYPE_PT[t] ?? t).join(" + ")}
                  </strong>
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Apenas o Pokémon ganha +25% XP (XP do treinador não muda).
              </p>
              <div className="mt-2.5 text-[11px] font-bold text-slate-600">Seus Pokémon com +25% XP hoje:</div>
              {typeOfDay.matchingOwned.length === 0 ? (
                <div className="mt-1 text-xs text-slate-400">Você não tem Pokémon desse tipo no PC ainda.</div>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {typeOfDay.matchingOwned.map((m) => (
                    <span
                      key={m.mon.uid}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-800"
                    >
                      <img
                        src={getSpriteUrl(m.mon.sp, Boolean(m.mon.sh))}
                        alt={m.name}
                        className="h-5 w-5 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                      {m.name} Nv {m.mon.lv}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Lendário de Hoje */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-amber-700">
                  <Crown className="h-4 w-4" /> Lendário de Hoje
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                  +{formatInt(dailyLegend.rewardGold)} PG
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <img
                  src={getSpriteUrl(dailyLegend.speciesId)}
                  alt={dailyLegend.name}
                  className="h-12 w-12 object-contain"
                  style={{ imageRendering: "pixelated" }}
                />
                <div>
                  <div className="text-base font-black text-slate-950">
                    {dailyLegend.name} <span className="text-xs font-bold text-slate-500">Nv 50</span>
                  </div>
                  <div
                    className={`text-[11px] font-bold ${
                      dailyLegend.eligible ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    {dailyLegend.eligibilityReason}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-600">{dailyLegend.hint}</p>
              {dailyLegend.bestCounters.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                    <Swords className="h-3.5 w-3.5 text-amber-600" />
                    Melhores counters (monte no jogo):
                  </div>
                  <div className="mt-1 font-semibold text-slate-600">
                    {dailyLegend.bestCounters
                      .slice(0, 6)
                      .map((c, idx) => `${idx + 1}. ${c.name}`)
                      .join(" · ")}
                  </div>
                </div>
              )}
            </div>

            {/* Invasão Equipe Rocket (prefers live server invasion status when captured!) */}
            {(() => {
              const liveInv = liveMeta.events?.invasion ?? null;
              const isOpen = liveInv ? liveInv.open && !liveInv.won : rocketInfo.isOpenNow;
              const statusTxt = liveInv
                ? liveInv.won
                  ? "Invasão de hoje já foi derrotada!"
                  : liveInv.open
                    ? `AO VIVO! HP do servidor: ${formatInt(liveInv.hp)} / ${formatInt(liveInv.max)} (seu dano: ${formatInt(liveInv.mine)})`
                    : rocketInfo.statusLabel
                : rocketInfo.statusLabel;
              return (
                <div
                  className={`rounded-2xl border p-4 shadow-2xs ${
                    isOpen ? "border-rose-400 bg-rose-50" : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-rose-700">
                      <Shield className="h-4 w-4" /> Invasão Rocket (20h BRT)
                    </span>
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-800">
                      +{formatInt(rocketInfo.rewardGold)} PG
                    </span>
                  </div>
                  <div className="mt-2 text-xs font-extrabold text-slate-900">{statusTxt}</div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    5 de 6 são <strong>Veneno</strong> (Arbok, Weezing, Golbat, Muk, Nidoking + Persian). Leve <strong>Psíquico</strong> e <strong>Terra</strong>!
                  </p>
                  {rocketInfo.bestCounters.length > 0 && (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-white/80 px-3 py-2 text-[11px] text-rose-950">
                      <div className="flex items-center gap-1.5 font-extrabold text-rose-800">
                        <Swords className="h-3.5 w-3.5 text-rose-600" />
                        Time anti-Rocket recomendado (monte no jogo):
                      </div>
                      <div className="mt-1 font-semibold text-slate-700">
                        {rocketInfo.bestCounters
                          .slice(0, 6)
                          .map((c, idx) => `${idx + 1}. ${c.name}`)
                          .join(" · ")}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Seasonal Skins Schedule (+3% permanent ms stats) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-500" />
                <h3 className="text-sm font-extrabold text-slate-950">
                  Calendário de Skins Sazonais (+3% stats permanentes)
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                Drop: 1/6.900 · Nunca voltam depois que acaba!
              </span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {seasonalSkins
                .filter((s) => s.status !== "ended")
                .map((s) => (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-3 ${
                      s.status === "active"
                        ? "border-amber-300 bg-amber-50/70"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-950">{s.name}</span>
                      {s.status === "active" ? (
                        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          ATIVA · {s.daysLeftOrUntil}d restantes
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          em {s.daysLeftOrUntil}d
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold text-slate-500">
                      {s.totalSpecies} espécies · Meta em destaque:
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {s.metaSpecies.slice(0, 6).map((id) => (
                        <span
                          key={id}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            s.ownedMetaSpecies.includes(id)
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-white text-slate-600"
                          }`}
                        >
                          {getSpecies(id).name}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Houses & Lv 100 Refine vs Fusion */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-2 flex items-center gap-2">
                <Home className="h-4 w-4 text-blue-600" />
                <h3 className="text-sm font-extrabold text-slate-950">Casas (Exp. Share 35% → 100%)</h3>
              </div>
              <p className="mb-3 text-xs text-slate-500">
                <strong>Regra de ouro:</strong> ocupe os <strong>5 slots ativos</strong> antes de craftar <code>5 → 1</code>! 5 Casas Comuns (+50% líquido) rendem o dobro de 1 Incomum (+25%).
              </p>
              <div className="mb-3 overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400">
                      <th className="py-1">Raridade</th>
                      <th className="py-1 text-right">XP Banco</th>
                      <th className="py-1 text-right">Slots</th>
                      <th className="py-1 text-right">Craft</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {endgame.houseTable.map((h) => (
                      <tr key={h.rarity}>
                        <td className="py-1 font-bold text-slate-900">{h.rarity}</td>
                        <td className="py-1 text-right font-extrabold text-blue-700">{h.sharePct}%</td>
                        <td className="py-1 text-right">{h.slots}</td>
                        <td className="py-1 text-right text-slate-500">{h.craft}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {endgame.houseTargets.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold text-slate-600">Melhores Pokémon seus para colocar na Casa:</div>
                  <div className="mt-1.5 space-y-1">
                    {endgame.houseTargets.slice(0, 3).map((ht) => (
                      <div key={ht.mon.uid} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                        <img
                          src={getSpriteUrl(ht.mon.sp, Boolean(ht.mon.sh))}
                          alt={ht.name}
                          className="h-6 w-6 object-contain"
                          style={{ imageRendering: "pixelated" }}
                        />
                        <div className="min-w-0">
                          <span className="font-extrabold text-slate-900">
                            {ht.name} (Nv {ht.mon.lv} · {ht.tier})
                          </span>
                          <span className="ml-1.5 text-slate-500">— {ht.reason}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-2 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-violet-600" />
                <h3 className="text-sm font-extrabold text-slate-950">Refino Nv 100 (n³ Candies) vs Fusão</h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-600">
                <li>
                  • <strong>Refino (+3 base em tudo, exceto Vel.):</strong> custo total para +N é <code>N³</code> Rare Candies (<strong>+1 = 1 candy</strong>, <strong>+2 = 8</strong>, <strong>+3 = 27</strong>). Sempre faça +1 e +2 antes de arriscar fusões +4/+5!
                </li>
                <li>
                  • <strong>Fusão (+5% multiplicativo):</strong> chances 50% (+1), 40% (+2), 30% (+3), 20% (+4), 15% (+5), 10% (+6 a +10). Na <strong>V0.57</strong>, a fusão vai até <strong>+10 em todos os Tiers</strong>!
                </li>
                <li>
                  • <strong>Ticket Místico (1/100k):</strong> só abra com <strong>Master Ball (100%)</strong> — Ultra Ball tem apenas <strong>2%</strong> de chance!
                </li>
                <li>
                  • <strong>Revanches de Ginásio (Nv 100 + 8 Insígnias):</strong> vencer os 8 a cada 20h acumula <strong>+24% Stun e +24% Captura</strong> por 24h!
                </li>
              </ul>
              {endgame.refineTargets.length > 0 && (
                <div className="mt-3 space-y-1">
                  <div className="text-[11px] font-bold text-violet-700">Seus candidatos a Refino (Nv 90+):</div>
                  {endgame.refineTargets.map((r) => (
                    <div key={r.mon.uid} className="flex items-center justify-between rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-[11px]">
                      <span className="font-bold text-slate-900">
                        {r.name} Nv {r.mon.lv} ({r.tier}) · Refino +{r.currentRefine}
                      </span>
                      <span className="font-extrabold text-violet-800">
                        Próximo: {r.nextRefineCandy} RC
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= 5. ESPÉCIES KANTO (V0.57) ================= */}
      {sub === "species" && (() => {
        const qNorm = speciesSearch
          .trim()
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const list = DB.species
          .filter((s) => {
            if (speciesTypeFilter !== "all" && !s.types.includes(speciesTypeFilter)) return false;
            if (!qNorm) return true;
            const hay = `${s.name} ${s.id} #${s.dex} ${s.types.map((t) => `${t} ${TYPE_PT[t] ?? ""}`).join(" ")} ${s.passive ? PASSIVE_SHORT_PT[s.passive.k] ?? s.passive.k : ""}`
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "");
            return hay.includes(qNorm);
          })
          .sort((a, b) => {
            if (speciesSort === "atk") return b.atk - a.atk || b.spe - a.spe;
            if (speciesSort === "spa") return b.spa - a.spa || b.spe - a.spe;
            if (speciesSort === "spe") return b.spe - a.spe || Math.max(b.atk, b.spa) - Math.max(a.atk, a.spa);
            if (speciesSort === "hp") return b.hp - a.hp;
            if (speciesSort === "bst") return (b.hp + b.atk + b.def + b.spa + b.spd + b.spe) - (a.hp + a.atk + a.def + a.spa + a.spd + a.spe);
            return a.dex - b.dex;
          });

        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-950">
                    Espécies de Kanto — Dados Oficiais V0.57 ({list.length}/151)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Inclui os 60 Pokémon rebalanceados na V0.57, a nova velocidade de ataque (2,3 s − 5 ms/Vel) e as passivas atualizadas (incl. Ouro no Meowth/Persian e Dreno no Parasect).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={speciesSearch}
                    onChange={(e) => setSpeciesSearch(e.target.value)}
                    placeholder="Buscar nome, tipo ou passiva..."
                    className="w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  />
                  <select
                    value={speciesTypeFilter}
                    onChange={(e) => setSpeciesTypeFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">Todos os tipos</option>
                    {Object.entries(TYPE_PT).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={speciesSort}
                    onChange={(e) => setSpeciesSort(e.target.value as typeof speciesSort)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="dex">Ordem: #Dex</option>
                    <option value="spa">Maior SpA</option>
                    <option value="atk">Maior Atk</option>
                    <option value="spe">Maior Vel</option>
                    <option value="hp">Maior HP</option>
                    <option value="bst">Maior Total</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Espécie</th>
                      <th className="px-2 py-2">Tipos</th>
                      <th className="px-2 py-2 text-right">HP</th>
                      <th className="px-2 py-2 text-right">Atk</th>
                      <th className="px-2 py-2 text-right">SpA</th>
                      <th className="px-2 py-2 text-right">Vel (Atq)</th>
                      <th className="px-2 py-2">Passiva</th>
                      <th className="px-2 py-2">Evolução</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {list.map((s) => {
                      const owned = ownedBySpecies.get(s.id);
                      const intSec = calcAttackIntervalMs({ uid: -1, sp: s.id, lv: 50 }) / 1000;
                      const evos = getLiveEvolutions(s.id);
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/80">
                          <td className="px-2.5 py-1.5">
                            <div className="flex items-center gap-2">
                              <img
                                src={getSpriteUrl(s.id)}
                                alt={s.name}
                                className="pixel-sprite h-7 w-7 shrink-0 object-contain"
                                loading="lazy"
                              />
                              <div className="flex items-center gap-1 font-extrabold text-slate-900">
                                <span className="text-[10px] font-semibold text-slate-400">#{s.dex}</span>
                                <span>{s.name}</span>
                                {owned && (
                                  <span className={`rounded px-1 py-0.5 text-[9px] font-black ${TIER_COLORS[owned.tier]}`}>
                                    {owned.tier}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex flex-wrap gap-1">
                              {s.types.map((t) => {
                                const th = getTypeTheme(t);
                                return (
                                  <span
                                    key={t}
                                    style={{ backgroundColor: th.badgeBg, color: th.badgeText }}
                                    className="rounded px-1.5 py-0.5 text-[10px] font-extrabold"
                                  >
                                    {TYPE_PT[t] ?? t}
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold text-slate-700">{s.hp}</td>
                          <td className={`px-2 py-1.5 text-right font-bold ${s.atk >= 110 ? "text-blue-700" : "text-slate-700"}`}>{s.atk}</td>
                          <td className={`px-2 py-1.5 text-right font-bold ${s.spa >= 110 ? "text-indigo-700" : "text-slate-700"}`}>{s.spa}</td>
                          <td className="px-2 py-1.5 text-right whitespace-nowrap text-slate-700">
                            <span className="font-bold">{s.spe}</span>{" "}
                            <span className="text-[10px] text-slate-400">({formatDec(intSec, 2)}s)</span>
                          </td>
                          <td className="px-2 py-1.5 text-[11px] font-semibold text-slate-700">
                            {s.passive
                              ? `${PASSIVE_SHORT_PT[s.passive.k] ?? s.passive.k}${s.passive.k === "fantasma" ? "" : ` +${s.passive.v}%`}`
                              : "—"}
                          </td>
                          <td className="px-2 py-1.5 text-[11px] text-slate-600">
                            {evos.length === 0
                              ? "Final"
                              : evos
                                  .map((e) => {
                                    const stone = getRequiredEvolutionStone(e.to);
                                    const tName = getSpecies(e.to).name;
                                    return stone
                                      ? `${tName} (${stone === "token" ? "Token" : `Pedra ${stone}`})`
                                      : `${tName} (Nv ${e.level ?? "?"})`;
                                  })
                                  .join(", ")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= 6. CÁLCULO — DE ONDE SAEM OS NÚMEROS ================= */}
      {sub === "calc" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div>
              <h2 className="text-lg font-black text-slate-950">
                De onde saem os números (Motor V0.57 — v4.0.0)
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Transparência total: todas as fórmulas seguem exatamente o registro de combate V0.57 do PokéHunt (29/12/2026) com <strong>23 mapas reais medidos</strong> (15 medições diretas + 8 mapas endgame calibrados em 34h+ de jogo real), 100% grátis e 100% somente leitura.
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5 text-xs text-slate-700">
                <h3 className="font-extrabold text-slate-950">⚔️ A luta é simulada golpe a golpe (determinística)</h3>
                <p>• Simula <strong>480 bandos em sequência</strong> com PRNG determinístico, recarga contínua durante a caminhada entre bandos e <strong>otimizador automático da ordem dos golpes</strong> (incluindo regra <code>só quando sobrar 1 selvagem</code>).</p>
                <p>• <strong>Estabilidade 100% / 97%:</strong> média do dano cheio e com −3%, evitando que times que só matam por um fio pareçam melhores do que times com folga.</p>
                <p>• <strong>1º golpe em área</strong> pega menos alvos (bando espalhado); do 2º em diante atinge <strong>91%</strong> do bando.</p>
                <p>• <strong>Alfas (1 em 22):</strong> 2,5× HP e 2× XP · <strong>Chefe (a cada 300 abates):</strong> 5,83× HP e 4× XP, pausando a volta.</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5 text-xs text-slate-700">
                <h3 className="font-extrabold text-slate-950">👟 Degrau de velocidade (50 ms) & volta de 60 s</h3>
                <p>• <strong>O treinador anda em degraus:</strong> quantização de 50 ms por tile — com 0–2% de velocidade ele demora <strong>+21% a mais</strong> entre bandos; com <strong>3–4%</strong> (1 Arcanine/Dodrio/Jolteon/Pidgeot ou 2 Voador/Normal) entra no passo rápido.</p>
                <p>• <strong>Sigmoide de volta vazia (60–73 s):</strong> calcula a fração exata de voltas que encontram pontos vazios antes do respawn — explicando por que times rápidos demais em mapas curtos (ex.: Pokémon Mansion 2F) rendem menos XP/h!</p>
                <p>• <strong>Defesa separada V0.57:</strong> ataques físicos usam <code>Def</code> e especiais usam <code>SpD</code>; seu ataque sai a cada <code>2,3 s − 5 ms × Vel</code>.</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5 text-xs text-slate-700">
                <h3 className="font-extrabold text-slate-950">🗺️ 23 mapas medidos + suas sessões ensinam o mapa</h3>
                <p>• <strong>15 mapas diretos</strong> + <strong>8 mapas endgame</strong> (Sevault Canyon Entrance, Mt. Moon B2F Fundo, Berry Forest, Drefia, etc. — mais de <strong>2.000 minutos</strong> de sessões V0.57!) já vêm calibrados de fábrica, junto com spawns V0.57 verificados em todas as 239 caçadas.</p>
                <p>• Quando você caça ≥ 3 min ao vivo ou usa <strong>Acertar com o jogo</strong>, o algoritmo aprende o caminho físico do mapa localmente e aplica para <strong>qualquer outro time seu</strong>.</p>
                <p>• <strong>Valor de Shapley (Banco):</strong> na Tier List, mede a contribuição marginal real de cada Pokémon no banco em todas as ordens de entrada.</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5 text-xs text-slate-700">
                <h3 className="font-extrabold text-slate-950">📈 Rotas Nv→Nv, Reforços & 100% Somente Leitura</h3>
                <p>• <strong>Rotas & Previsão 15 níveis:</strong> projeta sua caixa subindo de nível com evoluções automáticas por nível, margem de 5% e filtro anti-oscilação de 1 nível.</p>
                <p>• <strong>Reforços & Próximo ponto da Árvore:</strong> calcula em milissegundos quais 5 capturas/evoluções mais aumentam sua XP/h na caçada atual e qual nó da Árvore paga mais no próximo ponto.</p>
                <p>• <strong>Bestiário V0.57:</strong> taxa exata de tonto, Tier A/S/Shiny por hora, fila mais barata em PokeGold e melhor caçada sem largar XP (margem de 3%).</p>
                <p>• <strong>100% Grátis & Somente Leitura:</strong> zero VIP, zero telemetria externa, zero comandos enviados ao jogo.</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
