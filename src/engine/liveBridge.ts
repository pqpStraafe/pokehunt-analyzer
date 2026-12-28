import type { MarketQueryKey, PlacarCategory } from "./liveMetaTypes";
import type {
  BallId,
  BallRule,
  DayCareState,
  EqRule,
  EvolutionStoneKey,
  EvolutionStoneMap,
  LiveSessionStats,
  MoveRule,
  PlayerState,
  PokeMon,
  PotionRule,
} from "./types";

const VALID_STONE_KEYS: EvolutionStoneKey[] = ["fire", "water", "thunder", "leaf", "moon", "token"];

function parsePedras(raw: unknown): EvolutionStoneMap | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: EvolutionStoneMap = {};
  for (const k of VALID_STONE_KEYS) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
}

export interface RawLiveSnapshot {
  pokeState?: {
    party?: PokeMon[];
    box?: PokeMon[];
    active?: number;
    titular?: number;
    ad?: { n?: Record<string, number>; d?: string[]; v?: number };
    av?: Record<string, unknown>;
    be?: { p?: Record<string, number>; c?: Record<string, number> };
    badges?: number | string[];
    rt?: string[];
    cr?: DayCareState;
    eq?: EqRule[];
    pocoes?: PotionRule[];
    bolas?: BallRule[];
    balls?: Partial<Record<BallId, number>>;
    ganhas?: Partial<Record<BallId, number>>;
    pedras?: EvolutionStoneMap;
    dsWeek?: string | number;
    dsBest?: number;
    listed?: (number | { uid?: number })[];
    fora?: string | null;
    pcGold?: number;
    candy?: number;
    rc?: number;
    premium?: boolean;
    premiumUntil?: number;
    xpScroll?: boolean;
  };
  playerStats?: {
    level?: number;
    name?: string;
    experience?: number;
    experienceNeeded?: number;
    hudTrainerXpPct?: number;
    gold?: number;
    premium?: boolean;
    premiumBonusPercent?: number;
    scrollBonusPercent?: number;
    guildBonusPercent?: number;
    levelBonusPercent?: number;
    bestiaryBonusPercent?: number;
    hudXpBonusPercent?: number;
    xpScrollMs?: number;
  };
  domSession?: {
    elapsedMs: number;
    trainerXpPerHour: number;
    profitPerHour: number;
    kills: number;
    faints: number;
    caught: number;
    throws: number;
    shiny?: number;
    isTrainerXp: boolean;
  } | null;
  huntAnalyzer?: {
    startedAt?: number;
    durationMs?: number;
    kills?: number;
    experience?: number;
    lootValue?: number;
    waste?: number;
  } | null;
  estaSessao?: {
    hunt?: string;
    run?: {
      from?: number;
      ate?: number;
      xp?: number;
      txp?: number;
      balls?: number;
      oak?: number;
      caught?: number;
      shiny?: number;
      down?: number;
      kills?: number;
      throws?: number;
    };
  } | null;
  currentHuntId?: string | null;
  trainerName?: string | null;
  trainerLevel?: number | null;
  xphTabela?: Record<string, number> | null;
}

function parseLiveSession(raw: RawLiveSnapshot): LiveSessionStats | null {
  const ds = raw.domSession;
  const run = raw.estaSessao?.run;
  const hasRun = Boolean(run && typeof run.from === "number" && run.from > 0);
  const runEnd = hasRun && run!.ate && run!.ate > 0 ? run!.ate : Date.now();
  const runElapsedMs = hasRun ? Math.max(10_000, runEnd - run!.from!) : 0;
  const runHrs = runElapsedMs > 0 ? runElapsedMs / 3_600_000 : 0;
  const runOakPerHour = hasRun && runHrs > 0 ? Math.round((run!.oak ?? 0) / runHrs) : undefined;
  const runSpendPerHour = hasRun && runHrs > 0 ? Math.round((run!.balls ?? 0) / runHrs) : undefined;

  if (ds && (ds.trainerXpPerHour > 0 || ds.kills > 0)) {
    const elapsedMs = hasRun ? Math.max(runElapsedMs, ds.elapsedMs) : ds.elapsedMs;
    const hrs = Math.max(1 / 60, elapsedMs / 3_600_000);
    const throwsCount = Math.max(ds.throws, run?.throws ?? 0);
    const caughtCount = Math.max(ds.caught, run?.caught ?? 0);
    return {
      huntName: raw.estaSessao?.hunt,
      elapsedMs,
      trainerXpPerHour: ds.trainerXpPerHour,
      isTrainerXp: ds.isTrainerXp,
      profitPerHour: ds.profitPerHour,
      oakPerHour: runOakPerHour,
      spendPerHour: runSpendPerHour,
      catchRatePct: throwsCount > 0 ? Math.round((caughtCount / throwsCount) * 1000) / 10 : undefined,
      kills: Math.max(ds.kills, run?.kills ?? 0),
      killsPerHour: Math.round(Math.max(ds.kills, run?.kills ?? 0) / hrs),
      faints: Math.max(ds.faints, run?.down ?? 0),
      caught: caughtCount,
      throws: throwsCount,
      shiny: Math.max(ds.shiny ?? 0, run?.shiny ?? 0),
    };
  }

  if (hasRun && run) {
    const txp = run.txp ?? run.xp ?? 0;
    const oak = run.oak ?? 0;
    const balls = run.balls ?? 0;
    const kills = run.kills ?? 0;
    const throwsCount = run.throws ?? 0;
    const caughtCount = run.caught ?? 0;
    return {
      huntName: raw.estaSessao?.hunt,
      elapsedMs: runElapsedMs,
      trainerXpPerHour: Math.round(txp / runHrs),
      isTrainerXp: true,
      profitPerHour: Math.round((oak - balls) / runHrs),
      oakPerHour: runOakPerHour,
      spendPerHour: runSpendPerHour,
      catchRatePct: throwsCount > 0 ? Math.round((caughtCount / throwsCount) * 1000) / 10 : undefined,
      kills,
      killsPerHour: Math.round(kills / runHrs),
      faints: run.down ?? 0,
      caught: caughtCount,
      throws: throwsCount,
      shiny: run.shiny ?? 0,
    };
  }

  const ha = raw.huntAnalyzer;
  if (ha && typeof ha.durationMs === "number" && ha.durationMs >= 10_000) {
    const hrs = ha.durationMs / 3_600_000;
    return {
      elapsedMs: ha.durationMs,
      trainerXpPerHour: Math.round((ha.experience ?? 0) / hrs),
      isTrainerXp: true,
      profitPerHour: Math.round(((ha.lootValue ?? 0) - (ha.waste ?? 0)) / hrs),
      kills: ha.kills ?? 0,
      killsPerHour: Math.round((ha.kills ?? 0) / hrs),
      faints: 0,
      caught: 0,
      throws: 0,
      shiny: 0,
    };
  }

  return null;
}

export function normalizeRawSnapshot(raw: RawLiveSnapshot, prev?: PlayerState): PlayerState | null {
  const ps = raw.pokeState;
  if (!ps && !raw.playerStats) return null;

  // NEVER inherit demo fields when switching into a real live account!
  const prevLive = prev && prev.source === "live" ? prev : undefined;

  const party: PokeMon[] = Array.isArray(ps?.party)
    ? ps!.party
    : prevLive?.party ?? [];

  const box: PokeMon[] = Array.isArray(ps?.box)
    ? ps!.box
    : prevLive?.box ?? [];

  // Prioritize live active slot `ps.active` over pinned `ps.titular` (fixes wrong activeUid after swaps/auto-switch!)
  const activeUid =
    typeof ps?.active === "number" && ps.active >= 0 && party[ps.active]
      ? party[ps.active].uid
      : typeof ps?.titular === "number" && party.some((m) => m.uid === ps.titular)
        ? ps.titular
        : prevLive?.activeUid != null && party.some((m) => m.uid === prevLive.activeUid)
          ? prevLive.activeUid
          : party[0]?.uid ?? null;

  const maxMonLv = [...party, ...box].reduce((m, p) => Math.max(m, p.lv || 1), 1);
  const trainerLevel =
    raw.trainerLevel ??
    raw.playerStats?.level ??
    prevLive?.trainerLevel ??
    maxMonLv;

  const sameTrainerLv = prevLive !== undefined && prevLive.trainerLevel === trainerLevel;
  const trainerXp =
    typeof raw.playerStats?.experience === "number" && Number.isFinite(raw.playerStats.experience)
      ? raw.playerStats.experience
      : sameTrainerLv
        ? prevLive?.trainerXp
        : undefined;
  const trainerXpNeeded =
    typeof raw.playerStats?.experienceNeeded === "number" &&
    Number.isFinite(raw.playerStats.experienceNeeded) &&
    raw.playerStats.experienceNeeded > 0
      ? raw.playerStats.experienceNeeded
      : sameTrainerLv
        ? prevLive?.trainerXpNeeded
        : undefined;
  const trainerXpPct =
    trainerXp !== undefined && trainerXpNeeded !== undefined && trainerXpNeeded > 0
      ? Math.max(0, Math.min(100, Math.round((trainerXp / trainerXpNeeded) * 1000) / 10))
      : typeof raw.playerStats?.hudTrainerXpPct === "number" &&
          Number.isFinite(raw.playerStats.hudTrainerXpPct)
        ? Math.max(0, Math.min(100, raw.playerStats.hudTrainerXpPct))
        : sameTrainerLv
          ? prevLive?.trainerXpPct
          : undefined;

  const badgeIds: string[] = Array.isArray(ps?.badges)
    ? ps!.badges.filter((b): b is string => typeof b === "string")
    : prevLive?.badgeIds ?? [];
  const badgesCount =
    badgeIds.length > 0
      ? badgeIds.length
      : typeof ps?.badges === "number"
        ? ps.badges
        : prevLive?.badges ?? 0;

  const premiumUntilActive =
    typeof ps?.premiumUntil === "number" && ps.premiumUntil > Date.now();
  const hasStatsPremium = typeof raw.playerStats?.premiumBonusPercent === "number";
  const premiumPct = hasStatsPremium
    ? raw.playerStats!.premiumBonusPercent!
    : premiumUntilActive
      ? 50
      : prevLive?.premiumBonusPercent ?? 0;

  const hasStatsScroll = typeof raw.playerStats?.scrollBonusPercent === "number";
  const scrollPct = hasStatsScroll
    ? raw.playerStats!.scrollBonusPercent!
    : prevLive?.scrollBonusPercent ?? 0;

  const guildPct =
    raw.playerStats?.guildBonusPercent ?? prevLive?.guildBonusPercent ?? 0;
  const levelPct =
    raw.playerStats?.levelBonusPercent ?? prevLive?.levelBonusPercent ?? 0;
  const bestiaryPct =
    raw.playerStats?.bestiaryBonusPercent ?? prevLive?.bestiaryBonusPercent ?? 0;
  const hudXpPct =
    typeof raw.playerStats?.hudXpBonusPercent === "number"
      ? raw.playerStats.hudXpBonusPercent
      : prevLive?.hudXpBonusPercent ?? 0;

  // Non-sticky: cleanly resets to false if Premium / Scroll expires!
  const isPremium = Boolean(premiumPct > 0 || premiumUntilActive);
  const xpScrollActive = Boolean(
    scrollPct > 0 || (typeof raw.playerStats?.xpScrollMs === "number" && raw.playerStats.xpScrollMs > 0)
  );

  // Bestiary lives in state.be = { p, c } (state.av is fog-of-war discovery!)
  const bestiaryProgress = ps?.be?.p ?? prevLive?.bestiary ?? {};
  const bestiaryClaimed = ps?.be?.c ?? prevLive?.bestiaryClaimed ?? {};

  const trainerName =
    raw.trainerName || raw.playerStats?.name || prevLive?.trainerName || "Sua Conta";
  const currentHuntId =
    raw.currentHuntId !== undefined ? raw.currentHuntId : prevLive?.currentHuntId ?? null;

  // Prevent stale liveSession after leaving or switching hunts
  const huntChanged = prevLive !== undefined && currentHuntId !== prevLive.currentHuntId;
  const parsedSession = parseLiveSession(raw);
  const liveSession =
    currentHuntId === null
      ? null
      : parsedSession ?? (huntChanged ? null : prevLive?.liveSession ?? null);

  // Look up player's own `pokehunt:xph-tabela` calibration ratio (`Oa / Da`)
  let xphTabelaRatio: number | null = prevLive?.xphTabelaRatio ?? null;
  if (raw.xphTabela && typeof raw.xphTabela === "object") {
    const exact = raw.xphTabela[trainerName];
    const fallbackKey =
      exact === undefined
        ? Object.keys(raw.xphTabela).find((k) => k.toLowerCase() === trainerName.toLowerCase())
        : undefined;
    const candidate = exact ?? (fallbackKey ? raw.xphTabela[fallbackKey] : undefined);
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0.05 && candidate < 50) {
      xphTabelaRatio = candidate;
    }
  }

  const listedUids = Array.isArray(ps?.listed)
    ? ps!.listed
        .map((x) => (typeof x === "number" ? x : typeof x?.uid === "number" ? x.uid : null))
        .filter((x): x is number => x !== null)
    : prevLive?.listedUids ?? [];

  // NEVER use `ps.pcGold` as PokeGold (pcGold is the 0..4 PC box expansion slot count in PokéHunt!)
  const parsedPedras = ps?.pedras !== undefined ? parsePedras(ps.pedras) ?? {} : prevLive?.pedras;

  return {
    source: "live",
    trainerName,
    trainerLevel,
    trainerXp,
    trainerXpNeeded,
    trainerXpPct,
    currentHuntId,
    activeUid,
    party,
    box,
    trainerTree: ps?.ad
      ? { n: ps.ad.n ?? {}, d: ps.ad.d, v: ps.ad.v }
      : prevLive?.trainerTree ?? { n: {} },
    bestiary: bestiaryProgress,
    bestiaryClaimed,
    gold: raw.playerStats?.gold ?? prevLive?.gold ?? 0,
    rareCandies: ps?.candy ?? ps?.rc ?? prevLive?.rareCandies ?? 0,
    premium: isPremium,
    xpScrollActive,
    premiumBonusPercent: premiumPct,
    scrollBonusPercent: scrollPct,
    guildBonusPercent: guildPct,
    levelBonusPercent: levelPct,
    bestiaryBonusPercent: bestiaryPct,
    hudXpBonusPercent: hudXpPct,
    xphTabelaRatio,
    badges: badgesCount,
    badgeIds,
    beatenChallengers: Array.isArray(ps?.rt) ? ps!.rt : prevLive?.beatenChallengers ?? [],
    dayCare: ps?.cr ?? prevLive?.dayCare,
    eqRules: Array.isArray(ps?.eq) ? ps!.eq : prevLive?.eqRules,
    potions: Array.isArray(ps?.pocoes) ? ps!.pocoes : prevLive?.potions,
    pedras: parsedPedras,
    ballRules: Array.isArray(ps?.bolas) ? ps!.bolas : prevLive?.ballRules,
    ballBag: ps?.balls && typeof ps.balls === "object" ? ps.balls : prevLive?.ballBag,
    giftedBalls: ps?.ganhas && typeof ps.ganhas === "object" ? ps.ganhas : prevLive?.giftedBalls,
    liveSession,
    dsWeek: ps?.dsWeek ?? prevLive?.dsWeek,
    dsBest: typeof ps?.dsBest === "number" ? ps.dsBest : prevLive?.dsBest,
    listedUids,
    offlineHuntId: ps?.fora !== undefined ? ps.fora : prevLive?.offlineHuntId ?? null,
    updatedAt: Date.now(),
  };
}

export function isRunningInExtension(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.parent !== window || new URLSearchParams(window.location.search).get("mode") === "ext")
  );
}

export interface LiveActionResult {
  ok: boolean;
  message: string;
}

export type LiveCommand =
  | { kind: "equip-and-hunt"; huntId: string; uids: number[]; leadUid: number; moveRules?: MoveRule[]; inHuntNow: boolean }
  | { kind: "equip-team"; uids: number[]; leadUid: number; moveRules?: MoveRule[] }
  | { kind: "apply-moves"; leadUid: number; moveRules: MoveRule[] }
  | { kind: "apply-eq"; eq: EqRule[] }
  | { kind: "apply-potions"; pocoes: PotionRule[] }
  | { kind: "apply-bolas"; bolas: BallRule[] }
  | { kind: "set-offline-hunt"; hunt: string }
  | {
      kind: "execute-upgrade";
      uid: number;
      fuseCopyUid?: number;
      buyCandies?: number;
      useCandies?: number;
      targetLv?: number;
      evolveChain?: string[];
      requiredStones?: EvolutionStoneKey[];
      equipPartyUids?: number[];
      equipLeadUid?: number;
      moveRules?: MoveRule[];
      huntId?: string;
    }
  | { kind: "poke-op"; action: Record<string, unknown> }
  | { kind: "request-snapshot" }
  | { kind: "fetch-placar"; cats?: PlacarCategory[] }
  | { kind: "fetch-boards" }
  | { kind: "fetch-market-quotes"; keys: MarketQueryKey[] }
  | { kind: "cancel-market-quotes" }
  | { kind: "reload-app"; version: string }
  | { kind: "close-drawer" }
  | { kind: "toggle-dock" };

export function sendLiveCommand(command: LiveCommand): Promise<LiveActionResult> {
  return new Promise((resolve) => {
    if (!isRunningInExtension()) {
      resolve({
        ok: false,
        message: "Abra pelo botão Analisador dentro de pokehunt.com.br/game (via Extensão) para aplicar direto no jogo.",
      });
      return;
    }

    if (command.kind === "close-drawer" || command.kind === "toggle-dock" || command.kind === "reload-app") {
      window.parent.postMessage({ channel: "pokehunt-analyzer-ui", reqId: "ui", command }, "*");
      resolve({ ok: true, message: "OK" });
      return;
    }

    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timeoutMs =
      command.kind === "execute-upgrade"
        ? 25_000
        : command.kind === "fetch-placar" || command.kind === "fetch-market-quotes"
          ? 12_000
          : 4_000;
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", handler);
      resolve({ ok: false, message: "Sem resposta da aba do PokéHunt. Verifique se você está logado no jogo." });
    }, timeoutMs);

    const handler = (ev: MessageEvent) => {
      if (ev.data?.channel === "pokehunt-analyzer-bridge" && ev.data?.reqId === reqId) {
        window.clearTimeout(timer);
        window.removeEventListener("message", handler);
        resolve({
          ok: Boolean(ev.data.ok),
          message: ev.data.message || (ev.data.ok ? "Comando enviado ao jogo!" : "Falha ao enviar comando."),
        });
      }
    };

    window.addEventListener("message", handler);
    window.parent.postMessage(
      {
        channel: "pokehunt-analyzer-ui",
        reqId,
        command,
      },
      "*"
    );
  });
}

function sanitizeMons(raw: unknown): PokeMon[] {
  if (!Array.isArray(raw)) return [];
  const out: PokeMon[] = [];
  for (let i = 0; i < raw.length; i++) {
    const m = raw[i];
    if (!m || typeof m !== "object") continue;
    const obj = m as Record<string, unknown>;
    if (typeof obj.sp !== "string" || !obj.sp) continue;
    const lv = typeof obj.lv === "number" && Number.isFinite(obj.lv) && obj.lv >= 1 ? Math.floor(obj.lv) : 1;
    const uid = typeof obj.uid === "number" && Number.isFinite(obj.uid) ? obj.uid : 100_000 + i;
    out.push({ ...(obj as unknown as PokeMon), uid, lv });
  }
  return out;
}

export function parseImportedState(text: string): PlayerState | null {
  try {
    const parsed = JSON.parse(text);
    if (parsed && Array.isArray(parsed.party) && typeof parsed.trainerLevel === "number") {
      const party = sanitizeMons(parsed.party);
      const box = sanitizeMons(parsed.box);
      const trainerLevel =
        Number.isFinite(parsed.trainerLevel) && parsed.trainerLevel >= 1
          ? Math.floor(parsed.trainerLevel)
          : 1;
      const treeN =
        parsed.trainerTree && typeof parsed.trainerTree === "object" && parsed.trainerTree.n && typeof parsed.trainerTree.n === "object"
          ? parsed.trainerTree.n
          : {};
      return {
        ...parsed,
        source: "import",
        trainerName:
          typeof parsed.trainerName === "string" && parsed.trainerName.trim()
            ? parsed.trainerName.trim()
            : "Importado",
        trainerLevel,
        currentHuntId: typeof parsed.currentHuntId === "string" ? parsed.currentHuntId : null,
        activeUid: typeof parsed.activeUid === "number" ? parsed.activeUid : party[0]?.uid ?? null,
        party,
        box,
        trainerTree: { n: treeN, d: parsed.trainerTree?.d, v: parsed.trainerTree?.v },
        bestiary: parsed.bestiary && typeof parsed.bestiary === "object" ? parsed.bestiary : {},
        bestiaryClaimed:
          parsed.bestiaryClaimed && typeof parsed.bestiaryClaimed === "object"
            ? parsed.bestiaryClaimed
            : {},
        gold: typeof parsed.gold === "number" && Number.isFinite(parsed.gold) ? parsed.gold : 0,
        rareCandies:
          typeof parsed.rareCandies === "number" && Number.isFinite(parsed.rareCandies)
            ? parsed.rareCandies
            : 0,
        premium: Boolean(parsed.premium),
        xpScrollActive: Boolean(parsed.xpScrollActive),
        badges: typeof parsed.badges === "number" && Number.isFinite(parsed.badges) ? parsed.badges : 0,
        badgeIds: Array.isArray(parsed.badgeIds)
          ? parsed.badgeIds.filter((x: unknown): x is string => typeof x === "string")
          : [],
        beatenChallengers: Array.isArray(parsed.beatenChallengers)
          ? parsed.beatenChallengers.filter((x: unknown): x is string => typeof x === "string")
          : [],
        updatedAt: Date.now(),
      };
    }
    const norm = normalizeRawSnapshot(parsed);
    if (norm) return { ...norm, source: "import" };
    if (parsed && (Array.isArray(parsed.party) || Array.isArray(parsed.box))) {
      const n2 = normalizeRawSnapshot({ pokeState: parsed });
      if (n2) return { ...n2, source: "import" };
    }
    return null;
  } catch {
    return null;
  }
}
