import type {
  BoxValuationSummary,
  LiveMetaState,
  MarketBucketQuote,
  MarketCurrency,
  MarketQueryKey,
  MostUsedPokemonStat,
  ValuedBoxMon,
} from "./liveMetaTypes";
import { calcOakPayout, getSpecies, tierOf } from "./pokehuntMath";
import type { PlayerState, PokemonTier, PokeMon } from "./types";

export const EMPTY_LIVE_META: LiveMetaState = {
  placar: {},
  boards: null,
  glRank: null,
  events: null,
  marketBuckets: {},
  marketFeedAt: null,
  serverTrainers: null,
  captures: [],
};

export function marketBucketKey(
  sp: string,
  shiny: boolean,
  tier?: PokemonTier | null,
  cur: MarketCurrency = "gold"
): string {
  return `${sp}|${shiny ? 1 : 0}|${tier ?? ""}|${cur}`;
}

export function netAfterMarketTax(grossPrice: number): number {
  if (grossPrice <= 0) return 0;
  return Math.max(0, grossPrice - Math.ceil(grossPrice * 0.15));
}

const TIER_RANK: Record<string, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };

/**
 * Aggregates live server Most-Used Pokémon from authenticated /api/poke/placar
 * (`cat=time` full 6-mon teams + `cat=forte` strongest single mon) + Hall of Fame + Gym Leaders.
 */
export function aggregateMostUsedPokemon(
  liveMeta: LiveMetaState,
  player: PlayerState
): {
  stats: MostUsedPokemonStat[];
  teamsSampled: number;
  sourceLabel: string;
} {
  const timeRows = liveMeta.placar.time?.linhas ?? [];
  const forteRows = liveMeta.placar.forte?.linhas ?? [];
  const hallRows = liveMeta.boards?.hall ?? [];
  const glRows = liveMeta.glRank?.rows ?? [];

  // Map player's owned best copy per species
  const ownedMap = new Map<string, { mon: PokeMon; tier: PokemonTier; score: number }>();
  for (const m of [...player.party, ...player.box]) {
    const t = tierOf(m);
    const score = (TIER_RANK[t] ?? 0) * 1000 + (m.sh ? 250 : 0) + (m.fu ?? 0) * 80 + m.lv;
    const prev = ownedMap.get(m.sp);
    if (!prev || score > prev.score) {
      ownedMap.set(m.sp, { mon: m, tier: t, score });
    }
  }

  interface Acc {
    teamCount: number;
    forteCount: number;
    glCount: number;
    levelSum: number;
    levelSamples: number;
    tierCounts: Record<string, number>;
    shinyCount: number;
  }
  const accMap = new Map<string, Acc>();
  const touch = (sp: string): Acc => {
    let a = accMap.get(sp);
    if (!a) {
      a = { teamCount: 0, forteCount: 0, glCount: 0, levelSum: 0, levelSamples: 0, tierCounts: {}, shinyCount: 0 };
      accMap.set(sp, a);
    }
    return a;
  };

  let teamsSampled = 0;
  for (const row of timeRows) {
    if (!Array.isArray(row.tm) || row.tm.length === 0) continue;
    teamsSampled++;
    const seenInTeam = new Set<string>();
    for (const mon of row.tm) {
      if (!mon?.sp) continue;
      const a = touch(mon.sp);
      if (!seenInTeam.has(mon.sp)) {
        a.teamCount++;
        seenInTeam.add(mon.sp);
      }
      if (typeof mon.lv === "number" && mon.lv > 0) {
        a.levelSum += mon.lv;
        a.levelSamples++;
      }
      const tier = mon.t || "A";
      a.tierCounts[tier] = (a.tierCounts[tier] ?? 0) + 1;
      if (mon.sh) a.shinyCount++;
    }
  }

  // Fallback to Hall of Fame teams if cat=time wasn't fetched yet
  if (teamsSampled === 0 && hallRows.length > 0) {
    for (const row of hallRows) {
      if (!Array.isArray(row.team) || row.team.length === 0) continue;
      teamsSampled++;
      const seen = new Set<string>();
      for (const mon of row.team) {
        if (!mon?.sp) continue;
        const a = touch(mon.sp);
        if (!seen.has(mon.sp)) {
          a.teamCount++;
          seen.add(mon.sp);
        }
        if (typeof mon.lv === "number") {
          a.levelSum += mon.lv;
          a.levelSamples++;
        }
        if (mon.t) a.tierCounts[mon.t] = (a.tierCounts[mon.t] ?? 0) + 1;
        if (mon.sh) a.shinyCount++;
      }
    }
  }

  for (const row of forteRows) {
    if (!row.m?.sp) continue;
    const a = touch(row.m.sp);
    a.forteCount++;
    if (typeof row.m.lv === "number" && row.m.lv > 0) {
      a.levelSum += row.m.lv;
      a.levelSamples++;
    }
    if (row.m.t) a.tierCounts[row.m.t] = (a.tierCounts[row.m.t] ?? 0) + 1;
    if (row.m.sh) a.shinyCount++;
  }

  for (const row of glRows) {
    if (!row.mon?.sp) continue;
    const a = touch(row.mon.sp);
    a.glCount++;
    if (typeof row.mon.lv === "number" && row.mon.lv > 0) {
      a.levelSum += row.mon.lv;
      a.levelSamples++;
    }
    if (row.mon.sh) a.shinyCount++;
  }

  const denom = Math.max(1, teamsSampled);
  const stats: MostUsedPokemonStat[] = [];

  for (const [speciesId, a] of accMap.entries()) {
    const sp = getSpecies(speciesId);
    let topTier = "A";
    let topTierN = -1;
    for (const [t, n] of Object.entries(a.tierCounts)) {
      if (n > topTierN) {
        topTierN = n;
        topTier = t;
      }
    }
    const owned = ownedMap.get(speciesId);
    stats.push({
      speciesId,
      name: sp.name,
      types: sp.types,
      teamCount: a.teamCount,
      teamUsagePct: teamsSampled > 0 ? Math.round((a.teamCount / denom) * 1000) / 10 : 0,
      forteCount: a.forteCount,
      glCount: a.glCount,
      avgLevel: a.levelSamples > 0 ? Math.round(a.levelSum / a.levelSamples) : 0,
      topTier,
      shinyCount: a.shinyCount,
      ownedBest: owned ? { mon: owned.mon, tier: owned.tier } : null,
    });
  }

  stats.sort(
    (a, b) =>
      b.teamCount - a.teamCount ||
      b.forteCount - a.forteCount ||
      b.glCount - a.glCount ||
      b.avgLevel - a.avgLevel
  );

  const sourceLabel =
    timeRows.length > 0
      ? `Top ${teamsSampled} times do ranking DPS ao vivo`
      : hallRows.length > 0
        ? `Hall da Fama (${teamsSampled} times)`
        : forteRows.length > 0
          ? `Top ${forteRows.length} Pokémon Mais Fortes`
          : "Sem dados ao vivo ainda";

  return { stats, teamsSampled, sourceLabel };
}

const QUOTE_TTL_MS = 5 * 60 * 1000;
const META_SPECIES_PRIORITY = new Set([
  "alakazam",
  "kadabra",
  "abra",
  "dodrio",
  "aerodactyl",
  "arcanine",
  "growlithe",
  "scyther",
  "charizard",
  "charmander",
  "machamp",
  "dragonite",
  "dratini",
  "dragonair",
  "snorlax",
  "gyarados",
  "magikarp",
  "gengar",
  "starmie",
  "exeggutor",
  "porygon",
  "magneton",
  "vileplume",
  "lapras",
  "eevee",
  "jolteon",
  "vaporeon",
  "golem",
  "rhydon",
  "tauros",
]);

function medianOf(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Outlier-safe Box Market Valuation (15% tax, snipe protection, hist sales anchoring, Oak floor).
 */
export function valuePlayerBox(
  player: PlayerState,
  marketBuckets: Record<string, MarketBucketQuote>,
  now = Date.now()
): BoxValuationSummary {
  const partySet = new Set(player.party.map((m) => m.uid));
  const listedSet = new Set(player.listedUids ?? []);

  const items: ValuedBoxMon[] = [];
  let totalMarketNetPg = 0;
  let totalMarketGrossPg = 0;
  let totalOakPg = 0;
  let sellableCount = 0;
  let oakCount = 0;
  let listedCount = 0;
  let unpricedHighValueCount = 0;
  let staleQuoteCount = 0;

  // Priority map for missing/stale market queries (hard-capped at 12 keys)
  const missingKeyScore = new Map<string, { key: MarketQueryKey; score: number }>();

  const registerMissing = (sp: string, shiny: boolean, tier: PokemonTier, score: number) => {
    const k = marketBucketKey(sp, shiny, tier, "gold");
    const prev = missingKeyScore.get(k);
    if (!prev || score > prev.score) {
      missingKeyScore.set(k, { key: { sp, shiny, tier, cur: "gold" }, score });
    }
  };

  for (const mon of player.box) {
    if (partySet.has(mon.uid)) continue;
    if (listedSet.has(mon.uid)) {
      listedCount++;
      continue;
    }
    if (mon.fv) continue; // favorited/locked mons excluded from sellable pool

    const sp = getSpecies(mon.sp);
    const tier = tierOf(mon);
    const sh = Boolean(mon.sh);
    const fu = mon.fu ?? 0;
    const hasSkinMark = Boolean(mon.ms);
    const hasEquippedSkin = Boolean(mon.sk);
    // PokéHunt `up(e)` pays 2x at Oak for equipped skin `sk`, NOT seasonal stat mark `ms`!
    const oakPayoutPg = calcOakPayout(tier, sh, hasEquippedSkin);

    const isHighValue =
      tier === "S" ||
      sh ||
      tier === "A" ||
      fu >= 1 ||
      hasSkinMark ||
      hasEquippedSkin ||
      (tier === "B" && (mon.lv >= 45 || META_SPECIES_PRIORITY.has(mon.sp)));

    if (!isHighValue) {
      // Unfused non-shiny D/C (or low-level B) -> instant Oak floor (never waste market queries!)
      oakCount++;
      totalOakPg += oakPayoutPg;
      items.push({
        mon,
        speciesName: sp.name,
        tier,
        channel: "oak",
        confidence: "high",
        floorPg: null,
        medianPg: null,
        histAvgPg: null,
        histSoldCount: 0,
        grossEstimatePg: oakPayoutPg,
        netPg: oakPayoutPg,
        oakPayoutPg,
        listingCount: 0,
        fusionEstimated: false,
      });
      continue;
    }

    const exactKey = marketBucketKey(mon.sp, sh, tier, "gold");
    const bucket = marketBuckets[exactKey] ?? null;

    // Priority score for quoting
    const queryPriority =
      (tier === "S" ? 1000 : tier === "A" ? 500 : 180) +
      (sh ? 800 : 0) +
      fu * 160 +
      (hasSkinMark || hasEquippedSkin ? 350 : 0) +
      (META_SPECIES_PRIORITY.has(mon.sp) ? 120 : 0) +
      mon.lv;

    if (!bucket) {
      unpricedHighValueCount++;
      registerMissing(mon.sp, sh, tier, queryPriority);
      items.push({
        mon,
        speciesName: sp.name,
        tier,
        channel: "unpriced",
        confidence: "none",
        floorPg: null,
        medianPg: null,
        histAvgPg: null,
        histSoldCount: 0,
        grossEstimatePg: 0,
        netPg: oakPayoutPg,
        oakPayoutPg,
        listingCount: 0,
        fusionEstimated: false,
      });
      continue;
    }

    if (now - bucket.fetchedAt > QUOTE_TTL_MS) {
      staleQuoteCount++;
      registerMissing(mon.sp, sh, tier, queryPriority * 0.6);
    }

    // Filter clean listings
    const cleanAll = bucket.rows.filter((r) => !r.mine && !r.held && r.rf === 0 && r.cur === "gold");
    const fusedMatches = fu > 0 ? cleanAll.filter((r) => r.fu >= fu) : [];
    const baseListings = cleanAll.filter((r) => r.fu === 0);
    const activeSet = fusedMatches.length > 0 ? fusedMatches : baseListings.length > 0 ? baseListings : cleanAll;
    const fusionEstimated = fu > 0 && fusedMatches.length === 0;

    const prices = activeSet.map((r) => r.price).filter((p) => p > 0).sort((a, b) => a - b);
    const rawMin = prices[0] ?? null;
    // Snipe protection: if lowest listing is <50% of 2nd lowest (with >=3 listings), ignore typo/snipe
    const safeFloor =
      prices.length >= 3 && prices[0] < prices[1] * 0.5 ? prices[1] : rawMin;
    // Trimmed median: drop top 15% troll asks if >=5 listings
    const trimmed =
      prices.length >= 5 ? prices.slice(0, Math.max(1, Math.floor(prices.length * 0.85))) : prices;
    const medianPg = medianOf(trimmed);
    const hist = bucket.hist && bucket.hist.n > 0 ? bucket.hist : null;

    let grossBase = 0;
    let confidence: ValuedBoxMon["confidence"] = "none";

    if (hist && hist.n >= 3) {
      confidence = "high";
      grossBase =
        safeFloor !== null
          ? Math.min(safeFloor, Math.round(hist.avg * 1.05))
          : Math.round(hist.avg);
    } else if (prices.length >= 2 && safeFloor !== null) {
      confidence = "medium";
      grossBase = Math.round(safeFloor * 0.92);
    } else if (prices.length === 1 && rawMin !== null) {
      confidence = "low";
      grossBase = Math.round(rawMin * 0.75);
    } else if (hist && hist.n >= 1) {
      confidence = "low";
      grossBase = Math.round(hist.avg * 0.9);
    }

    if (grossBase <= 0) {
      // Bucket WAS already queried on the server, but had 0 active listings & 0 sales history
      items.push({
        mon,
        speciesName: sp.name,
        tier,
        channel: "no_market_data",
        confidence: "none",
        floorPg: safeFloor,
        medianPg,
        histAvgPg: hist ? Math.round(hist.avg) : null,
        histSoldCount: hist?.n ?? 0,
        grossEstimatePg: 0,
        netPg: oakPayoutPg,
        oakPayoutPg,
        listingCount: prices.length,
        fusionEstimated,
      });
      continue;
    }

    const grossEstimatePg = fusionEstimated
      ? Math.round(grossBase * (1 + 0.45 * fu))
      : grossBase;
    const netMarketPg = netAfterMarketTax(grossEstimatePg);

    if (netMarketPg <= oakPayoutPg) {
      oakCount++;
      totalOakPg += oakPayoutPg;
      items.push({
        mon,
        speciesName: sp.name,
        tier,
        channel: "oak",
        confidence,
        floorPg: safeFloor,
        medianPg,
        histAvgPg: hist ? Math.round(hist.avg) : null,
        histSoldCount: hist?.n ?? 0,
        grossEstimatePg,
        netPg: oakPayoutPg,
        oakPayoutPg,
        listingCount: prices.length,
        fusionEstimated,
      });
    } else {
      sellableCount++;
      totalMarketGrossPg += grossEstimatePg;
      totalMarketNetPg += netMarketPg;
      items.push({
        mon,
        speciesName: sp.name,
        tier,
        channel: "market",
        confidence,
        floorPg: safeFloor,
        medianPg,
        histAvgPg: hist ? Math.round(hist.avg) : null,
        histSoldCount: hist?.n ?? 0,
        grossEstimatePg,
        netPg: netMarketPg,
        oakPayoutPg,
        listingCount: prices.length,
        fusionEstimated,
      });
    }
  }

  items.sort((a, b) => {
    const chOrder = (c: ValuedBoxMon["channel"]) =>
      c === "market" ? 3 : c === "unpriced" ? 2 : c === "no_market_data" ? 1 : 0;
    return chOrder(b.channel) - chOrder(a.channel) || b.netPg - a.netPg;
  });

  const missingQueryKeys = Array.from(missingKeyScore.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.key);

  const topHighlights = items.filter((i) => i.channel === "market").slice(0, 5);

  return {
    totalMarketNetPg,
    totalMarketGrossPg,
    totalOakPg,
    sellableCount,
    oakCount,
    listedCount,
    unpricedHighValueCount,
    staleQuoteCount,
    missingQueryKeys,
    items,
    topHighlights,
  };
}
