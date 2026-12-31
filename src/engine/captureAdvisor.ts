import type { CaptureEventRecord } from "./liveMetaTypes";
import {
  calcIvQuantile,
  calcOakPayout,
  evoRoot,
  getSpecies,
  maxFusionOf,
  tierOf,
} from "./pokehuntMath";
import { scorePokemon0to10 } from "./pokemonScore";
import type { PlayerState, PokemonTier, PokeMon } from "./types";

const TIER_RANK: Record<PokemonTier, number> = { D: 0, C: 1, B: 2, A: 3, S: 4 };

export const BALL_LABEL_PT: Record<string, string> = {
  free: "Free Ball",
  poke: "Poké Ball",
  great: "Great Ball",
  ultra: "Ultra Ball",
  master: "Master Ball",
};

/**
 * Formats exact statistical IV rarity from 6d32 quantile, matching PokéHunt's wording:
 * - Upper half (`q >= 0.5`): "1 em 2 nasce assim", "1 em 6 nasce assim", "1 em 4.096 nasce assim"
 * - Lower half (`q < 0.5`): "top 69%", "top 75%", "top 90%"
 */
export function formatIvRarityLabel(quantile: number | null): string | null {
  if (quantile === null || !Number.isFinite(quantile)) return null;
  if (quantile >= 0.5) {
    const tail = Math.max(1 / 1_000_000, 1 - quantile);
    const oneIn = Math.max(2, Math.floor(1 / tail));
    return `1 em ${oneIn.toLocaleString("pt-BR")} nasce assim`;
  }
  const topPct = Math.max(51, Math.min(99, Math.round((1 - quantile) * 100)));
  return `top ${topPct}%`;
}

export type CaptureVerdict = "shiny" | "nova" | "melhor" | "fusao" | "repetido" | "escapou";

export interface EvaluatedCapture {
  event: CaptureEventRecord;
  speciesName: string;
  ballLabel: string;
  tier: PokemonTier | null;
  ivSum: number | null;
  rarityLabel: string | null;
  score0to10: number | null;
  scoreInt: number | null;
  oakPayout: number;
  verdict: CaptureVerdict;
  verdictText: string;
  comparedBestLabel: string | null;
}

export interface SessionCaptureSummary {
  items: EvaluatedCapture[];
  totalThrows: number;
  totalCaught: number;
  totalMissed: number;
  totalShiny: number;
  highlightsCount: number;
  catchRatePct: number;
  perSpecies: {
    sp: string;
    name: string;
    caught: number;
    throws: number;
    catchPct: number;
    bestTier: PokemonTier | null;
  }[];
}

export function evaluateCaptureEvent(
  event: CaptureEventRecord,
  player: PlayerState
): EvaluatedCapture {
  const sp = getSpecies(event.sp);
  const ballLabel = BALL_LABEL_PT[event.ball] ?? event.ball;

  if (!event.caught) {
    return {
      event,
      speciesName: sp.name,
      ballLabel,
      tier: null,
      ivSum: null,
      rarityLabel: null,
      score0to10: null,
      scoreInt: null,
      oakPayout: 0,
      verdict: "escapou",
      verdictText: `Escapou da ${ballLabel} (${Math.round(event.chance * 100)}%)`,
      comparedBestLabel: null,
    };
  }

  const pseudoMon: PokeMon = {
    uid: -1,
    sp: event.sp,
    lv: Math.min(100, Math.max(1, player.trainerLevel)),
    iv: event.iv,
    tb: event.tb,
    tr: event.tier,
    sh: event.shiny,
  };
  const tier = event.tier ?? tierOf(pseudoMon);
  const quantile = calcIvQuantile(event.iv, event.tb);
  const rarityLabel = formatIvRarityLabel(quantile);
  const ivSum = event.iv ? event.iv.reduce((a, b) => a + b, 0) : null;
  const sc = scorePokemon0to10(pseudoMon);
  const oakPayout = calcOakPayout(tier, event.shiny, false);

  // Compare against all owned copies of the same species (excluding exact newly captured clone if already in box!)
  const allOwned = [...player.party, ...player.box];
  const sameSp = allOwned.filter((m) => m.sp === event.sp);
  const sameLine = allOwned.filter((m) => evoRoot(m.sp) === evoRoot(event.sp));

  // Ignore 1 matching newly-added identical copy so we compare against PREVIOUSLY owned copies!
  let skippedSelf = false;
  const existingSameSp = sameSp.filter((m) => {
    if (
      !skippedSelf &&
      event.iv &&
      m.iv &&
      m.iv.every((v, idx) => v === event.iv![idx]) &&
      Boolean(m.sh) === event.shiny
    ) {
      skippedSelf = true;
      return false;
    }
    return true;
  });

  const bestExisting = existingSameSp
    .map((m) => ({
      mon: m,
      tier: tierOf(m),
      score: scorePokemon0to10(m).overall,
    }))
    .sort(
      (a, b) =>
        (b.mon.sh ? 1 : 0) - (a.mon.sh ? 1 : 0) ||
        TIER_RANK[b.tier] - TIER_RANK[a.tier] ||
        b.score - a.score
    )[0];

  const hasOpenFusionCarrier = existingSameSp.some(
    (m) => (m.fu ?? 0) < maxFusionOf(m) && TIER_RANK[tierOf(m)] >= 2
  );

  let verdict: CaptureVerdict;
  let verdictText: string;
  let comparedBestLabel: string | null = bestExisting
    ? `${sp.name} ${bestExisting.tier} (nota ${bestExisting.score.toFixed(1).replace(".", ",")})`
    : null;

  if (event.shiny) {
    verdict = "shiny";
    verdictText = "✨ SHINY capturado — guarde e favorite!";
  } else if (existingSameSp.length === 0 && sameLine.length === 0) {
    verdict = "nova";
    verdictText = "🆕 Primeira cópia da linha na conta!";
    comparedBestLabel = null;
  } else if (
    !bestExisting ||
    TIER_RANK[tier] > TIER_RANK[bestExisting.tier] ||
    (TIER_RANK[tier] === TIER_RANK[bestExisting.tier] && sc.overall > bestExisting.score + 0.15)
  ) {
    verdict = "melhor";
    verdictText = bestExisting
      ? `🏆 Novo melhor ${sp.name}! Supera seu ${bestExisting.tier}`
      : `🏆 Novo melhor ${sp.name} da conta!`;
  } else if (hasOpenFusionCarrier && TIER_RANK[tier] >= 1) {
    verdict = "fusao";
    verdictText = "🔀 Útil como cópia de fusão no Laboratório";
  } else {
    verdict = "repetido";
    verdictText = "Você já tem um igual ou melhor";
  }

  return {
    event,
    speciesName: sp.name,
    ballLabel,
    tier,
    ivSum,
    rarityLabel,
    score0to10: sc.overall,
    scoreInt: sc.overallInt,
    oakPayout,
    verdict,
    verdictText,
    comparedBestLabel,
  };
}

export function summarizeSessionCaptures(
  captures: readonly CaptureEventRecord[],
  player: PlayerState
): SessionCaptureSummary {
  const items = captures.map((ev) => evaluateCaptureEvent(ev, player));
  let totalCaught = 0;
  let totalMissed = 0;
  let totalShiny = 0;
  let highlightsCount = 0;

  const bySp = new Map<
    string,
    { sp: string; name: string; caught: number; throws: number; bestTier: PokemonTier | null }
  >();

  for (const item of items) {
    if (item.event.caught) {
      totalCaught++;
      if (item.event.shiny) totalShiny++;
      if (item.verdict === "shiny" || item.verdict === "nova" || item.verdict === "melhor") {
        highlightsCount++;
      }
    } else {
      totalMissed++;
    }
    const prev = bySp.get(item.event.sp) ?? {
      sp: item.event.sp,
      name: item.speciesName,
      caught: 0,
      throws: 0,
      bestTier: null,
    };
    prev.throws++;
    if (item.event.caught) {
      prev.caught++;
      if (item.tier && (!prev.bestTier || TIER_RANK[item.tier] > TIER_RANK[prev.bestTier])) {
        prev.bestTier = item.tier;
      }
    }
    bySp.set(item.event.sp, prev);
  }

  const totalThrows = items.length;
  const catchRatePct = totalThrows > 0 ? Math.round((totalCaught / totalThrows) * 1000) / 10 : 0;
  const perSpecies = [...bySp.values()]
    .map((s) => ({
      ...s,
      catchPct: s.throws > 0 ? Math.round((s.caught / s.throws) * 100) : 0,
    }))
    .sort((a, b) => b.throws - a.throws);

  return {
    items,
    totalThrows,
    totalCaught,
    totalMissed,
    totalShiny,
    highlightsCount,
    catchRatePct,
    perSpecies,
  };
}
