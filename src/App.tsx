import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Check,
  Compass,
  Download,
  FlaskConical,
  Lightbulb,
  Loader2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  RefreshCw,
  Sparkles,
  Sun,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { DEMO_PLAYER_STATE } from "./data/demoState";
import { evaluateRoster, generateActionableAdvice } from "./engine/advisor";
import { getDayTypes } from "./engine/eventsCalendar";
import { computeHyperXpPlan } from "./engine/hyperXp";
import {
  isRunningInExtension,
  normalizeRawSnapshot,
  sendLiveCommand,
} from "./engine/liveBridge";
import {
  APP_VERSION,
  checkForUpdates,
  dismissUpdateVersion,
  isVersionDismissed,
  type UpdateCheckResult,
} from "./engine/updater";
import { EMPTY_LIVE_META } from "./engine/liveMeta";
import { recordLiveHuntSample } from "./engine/liveCalibration";
import type {
  CaptureEventRecord,
  LiveBoardsState,
  LiveEventsState,
  LiveGlRankState,
  LiveMetaState,
  MarketBucketQuote,
  PlacarCategory,
  PlacarSnapshot,
} from "./engine/liveMetaTypes";
import {
  HUNT_MAP,
  TYPE_PT,
  formatMonLabel,
  getSpecies,
} from "./engine/pokehuntMath";
import { getTypeTheme } from "./utils/format";
import {
  analyzeAllHunts,
  analyzeCurrentTeamAndHunt,
  analyzeSingleHunt,
  computeHuntSessionPhysics,
  syncUserCalibrationToCore,
} from "./engine/simulator";
import type {
  ActionableAdvice,
  BenchPolicy,
  LiveLevelUpInfo,
  OptimizeGoal,
  PlayerState,
  PokeMon,
} from "./engine/types";
import { HuntView } from "./components/HuntView";

// P1: Code-split non-initial tabs & modal so cold open of Caçada stays minimal
const RosterView = React.lazy(() =>
  import("./components/RosterView").then((m) => ({ default: m.RosterView }))
);
const MetaRankingView = React.lazy(() =>
  import("./components/MetaRankingView").then((m) => ({ default: m.MetaRankingView }))
);
const ProgressView = React.lazy(() =>
  import("./components/ProgressView").then((m) => ({ default: m.ProgressView }))
);
const AdvisorView = React.lazy(() =>
  import("./components/AdvisorView").then((m) => ({ default: m.AdvisorView }))
);
const SimulatorView = React.lazy(() =>
  import("./components/SimulatorView").then((m) => ({ default: m.SimulatorView }))
);
const ConnectModal = React.lazy(() =>
  import("./components/ConnectModal").then((m) => ({ default: m.ConnectModal }))
);

type TabId = "hunts" | "roster" | "meta" | "progress" | "advisor" | "simulator";

const TAB_ORDER: TabId[] = ["hunts", "roster", "meta", "progress", "advisor", "simulator"];

export interface SessionHistoryPoint {
  at: number;
  xph: number;
}

function hashStr(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

function hashMons(list: PokeMon[], includeXp: boolean): number {
  let h = list.length * 31;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    h =
      (h * 33 +
        (m.uid ?? 0) +
        hashStr(m.sp ?? "") +
        (m.lv ?? 0) * 7 +
        (m.fu ?? 0) * 19 +
        (m.rf ?? 0) * 37 +
        (m.sh ? 53 : 0) +
        (m.ms ? 67 : 0) +
        (m.fv ? 101 : 0) +
        (m.fd ? 131 : 0) +
        (m.lockTier ? 157 : 0) +
        (m.nk ? hashStr(m.nk) : 0) +
        (m.og?.length ? hashStr(m.og.join(".")) : 0) +
        (m.gr?.length ? hashStr(JSON.stringify(m.gr)) : 0) +
        (includeXp ? Math.floor((m.xp ?? 0) / 25) * 13 : 0)) |
      0;
  }
  return h;
}

/**
 * F6B: Complete UI state fingerprint (includes eqRules, xpScrollActive, pedras, ballRules,
 * offlineHuntId, and sh/ms/fv/nk/fd/lockTier so NO real state update is ever dropped).
 */
function computeStateFingerprint(p: PlayerState): string {
  const bestiaryTotal = Object.values(p.bestiary).reduce((a, b) => a + b, 0);
  return [
    p.source,
    p.trainerName,
    p.trainerLevel,
    Math.round((p.trainerXpPct ?? -1) * 10),
    p.trainerXp ?? -1,
    p.currentHuntId ?? "",
    p.offlineHuntId ?? "",
    p.activeUid ?? "",
    p.gold,
    p.rareCandies,
    p.premiumBonusPercent ?? 0,
    p.scrollBonusPercent ?? 0,
    p.guildBonusPercent ?? 0,
    p.levelBonusPercent ?? 0,
    p.bestiaryBonusPercent ?? 0,
    p.hudXpBonusPercent ?? 0,
    p.xphTabelaRatio ?? 0,
    p.premium ? "1" : "0",
    p.xpScrollActive ? "1" : "0",
    p.badges,
    p.beatenChallengers.length,
    p.party
      .map(
        (m) =>
          `${m.uid}:${m.sp}:${m.lv}:${Math.floor((m.xp ?? 0) / 25)}:${m.fu ?? 0}:${m.rf ?? 0}:${m.sh ? 1 : 0}:${m.ms ? 1 : 0}:${m.fv ? 1 : 0}:${m.fd ? 1 : 0}:${m.lockTier ? 1 : 0}:${m.nk ?? ""}:${(m.gb ?? []).join(".")}:${(m.og ?? []).join(".")}:${JSON.stringify(m.gr ?? [])}`
      )
      .join(","),
    hashMons(p.box, false),
    JSON.stringify(p.trainerTree.n),
    JSON.stringify(p.bestiaryClaimed),
    bestiaryTotal,
    JSON.stringify(p.eqRules ?? []),
    JSON.stringify(p.potions ?? []),
    JSON.stringify(p.pedras ?? {}),
    JSON.stringify(p.ballRules ?? []),
    JSON.stringify(p.ballBag ?? {}),
    JSON.stringify(p.giftedBalls ?? {}),
    p.listedUids?.length ?? 0,
    p.dayCare?.frag ?? 0,
    p.liveSession?.kills ?? 0,
    p.liveSession?.trainerXpPerHour ?? 0,
    p.liveSession?.profitPerHour ?? 0,
    p.liveSession?.oakPerHour ?? 0,
    p.liveSession?.spendPerHour ?? 0,
    p.liveSession?.faints ?? 0,
    p.liveSession?.caught ?? 0,
    p.liveSession?.throws ?? 0,
    p.liveSession?.isTrainerXp === false ? "P" : "T",
  ].join("|");
}

/**
 * F5: Structural simulation key — excludes high-frequency combat ticks (gold, trainerXp,
 * party[].xp, liveSession, bestiary kill counts, updatedAt) so 239-hunt simulation NEVER
 * recomputes on routine kills/XP ticks!
 */
function computeSimStructuralKey(p: PlayerState): string {
  return [
    p.source,
    p.trainerName,
    p.trainerLevel,
    p.currentHuntId ?? "",
    p.activeUid ?? "",
    p.rareCandies,
    p.premiumBonusPercent ?? 0,
    p.scrollBonusPercent ?? 0,
    p.guildBonusPercent ?? 0,
    p.levelBonusPercent ?? 0,
    p.bestiaryBonusPercent ?? 0,
    p.hudXpBonusPercent ?? 0,
    p.xphTabelaRatio ?? 0,
    p.premium ? "1" : "0",
    p.xpScrollActive ? "1" : "0",
    p.badges,
    p.badgeIds.join(","),
    Object.keys(p.liveHuntOverrides ?? {}).length,
    p.party
      .map(
        (m) =>
          `${m.uid}:${m.sp}:${m.lv}:${m.fu ?? 0}:${m.rf ?? 0}:${m.sh ? 1 : 0}:${m.ms ? 1 : 0}:${m.fv ? 1 : 0}:${m.fd ? 1 : 0}:${m.lockTier ? 1 : 0}:${m.nk ?? ""}:${(m.gb ?? []).join(".")}:${(m.og ?? []).join(".")}:${JSON.stringify(m.gr ?? [])}`
      )
      .join(","),
    hashMons(p.box, false),
    JSON.stringify(p.trainerTree.n),
    JSON.stringify(p.bestiaryClaimed),
    JSON.stringify(p.pedras ?? {}),
    JSON.stringify(p.eqRules ?? []),
    p.listedUids?.join(",") ?? "",
  ].join("|");
}

const LazyFallback = () => (
  <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-xs font-bold text-slate-500">
    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
    Carregando módulo...
  </div>
);

export function App() {
  const inExt = isRunningInExtension();

  const [player, setPlayer] = useState<PlayerState>(DEMO_PLAYER_STATE);
  const [simPlayer, setSimPlayer] = useState<PlayerState>(DEMO_PLAYER_STATE);
  const [awaitingLive, setAwaitingLive] = useState<boolean>(() => inExt);
  const [liveMeta, setLiveMeta] = useState<LiveMetaState>(EMPTY_LIVE_META);
  const [tab, setTab] = useState<TabId>("hunts");
  const [goal, setGoal] = useState<OptimizeGoal>("trainer_xp");
  // Default to `max_xp` (full PC synergy optimization): bench Pokémon NEVER attack/take damage,
  // and their passives/type synergies/combos give 100% full XP/h bonus at any level!
  const [benchPolicy, setBenchPolicy] = useState<BenchPolicy>("max_xp");
  const [showAllHunts, setShowAllHunts] = useState(false);
  const [selectedHuntId, setSelectedHuntId] = useState<string | null>(null);
  const [pinnedLeadUid, setPinnedLeadUid] = useState<number | null>(null);
  const [selectedMonUid, setSelectedMonUid] = useState<number | null>(null);
  const [rosterSheetSeq, setRosterSheetSeq] = useState(0);
  const [connectOpen, setConnectOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = window.localStorage.getItem("pokehunt_analyzer_theme");
      if (saved === "dark" || saved === "light") return saved;
      if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
    } catch {
      // ignore
    }
    return "light";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("pokehunt_analyzer_theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const dayTypes = useMemo(() => getDayTypes(), []);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [lastSyncDiag, setLastSyncDiag] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [recentLevelUps, setRecentLevelUps] = useState<Record<number, LiveLevelUpInfo>>({});
  const [trainerLevelUpBadge, setTrainerLevelUpBadge] = useState<{
    fromLv: number;
    toLv: number;
    at: number;
  } | null>(null);
  const [sessionHistory, setSessionHistory] = useState<{
    huntId: string | null;
    points: SessionHistoryPoint[];
  }>({ huntId: null, points: [] });
  const [calRev, setCalRev] = useState(0);
  const [rolling15mXpPerHour, setRolling15mXpPerHour] = useState<number | null>(null);
  const xpDecayBufRef = useRef<{ sig: string; samples: { ts: number; rem: number }[] }>({
    sig: "",
    samples: [],
  });

  // F2: Refs kept synchronized outside React state updaters (React 19 StrictMode pure!)
  const playerRef = useRef<PlayerState>(player);
  const lastFpRef = useRef<string>("");
  const lastSimKeyRef = useRef<string>(computeSimStructuralKey(DEMO_PLAYER_STATE));
  const toastTimerRef = useRef<number | null>(null);

  const applyLocalPlayer = useCallback((next: PlayerState) => {
    playerRef.current = next;
    lastFpRef.current = computeStateFingerprint(next);
    lastSimKeyRef.current = computeSimStructuralKey(next);
    setPlayer(next);
    setSimPlayer(next);
    setAwaitingLive(false);
  }, []);

  const showToast = useCallback((msg: string, ok = true) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, ok });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  // P2: Fallback timeout so extension mode never hangs on "Sincronizando..." if user is logged out
  useEffect(() => {
    if (!awaitingLive) return;
    const t = window.setTimeout(() => {
      setAwaitingLive(false);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [awaitingLive]);

  // Auto-expire recent level-up highlights after 30 seconds
  useEffect(() => {
    const hasMonBadges = Object.keys(recentLevelUps).length > 0;
    if (!hasMonBadges && !trainerLevelUpBadge) return;
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 30_000;
      setRecentLevelUps((prev) => {
        let changed = false;
        const next: Record<number, LiveLevelUpInfo> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.at >= cutoff) next[Number(k)] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
      setTrainerLevelUpBadge((prev) => (prev && prev.at < cutoff ? null : prev));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [recentLevelUps, trainerLevelUpBadge]);

  // Listen for live state & dock updates from the Chrome Extension / Userscript bridge
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.channel !== "pokehunt-analyzer-bridge") return;
      if (ev.data.type === "dock-state") {
        setDocked(Boolean(ev.data.docked));
        return;
      }
      if (ev.data.type === "meta-update") {
        const { section, data } = ev.data;
        setLiveMeta((prev) => {
          if (section === "placar" && data && typeof data === "object") {
            const d = data as {
              placar?: Partial<Record<PlacarCategory, PlacarSnapshot>>;
              serverTrainers?: number | null;
            };
            return {
              ...prev,
              placar: { ...prev.placar, ...(d.placar ?? {}) },
              serverTrainers: d.serverTrainers ?? prev.serverTrainers,
            };
          }
          if (section === "boards" && data) {
            return { ...prev, boards: data as LiveBoardsState };
          }
          if (section === "glRank" && data) {
            return { ...prev, glRank: data as LiveGlRankState };
          }
          if (section === "events" && data) {
            return { ...prev, events: data as LiveEventsState };
          }
          if (section === "marketBucket" && data && typeof data === "object") {
            const b = data as MarketBucketQuote;
            if (!b.key) return prev;
            return {
              ...prev,
              marketBuckets: { ...prev.marketBuckets, [b.key]: b },
              marketFeedAt: Date.now(),
            };
          }
          if (section === "marketBuckets" && data && typeof data === "object") {
            return {
              ...prev,
              marketBuckets: {
                ...prev.marketBuckets,
                ...(data as Record<string, MarketBucketQuote>),
              },
              marketFeedAt: Date.now(),
            };
          }
          if (section === "captureEvent" && data && typeof data === "object") {
            const evRec = data as CaptureEventRecord;
            if (!evRec.id) return prev;
            if (prev.captures.some((c) => c.id === evRec.id)) return prev;
            return {
              ...prev,
              captures: [evRec, ...prev.captures].slice(0, 100),
            };
          }
          if (section === "captures" && Array.isArray(data)) {
            return {
              ...prev,
              captures: (data as CaptureEventRecord[]).slice(0, 100),
            };
          }
          return prev;
        });
        return;
      }
      if (ev.data.type === "snapshot") {
        // F2: Pure diffing outside React setState updater (React 19 safe!)
        const prev = playerRef.current;
        if (prev.source === "import") return;
        const next = normalizeRawSnapshot(ev.data.payload, prev);
        if (!next) return;

        const fp = computeStateFingerprint(next);
        if (fp === lastFpRef.current && prev.source === "live") return;
        lastFpRef.current = fp;
        playerRef.current = next;

        const switchedToLive = prev.source !== "live";
        let detectedTrainerUp: { fromLv: number; toLv: number } | null = null;
        const detectedMonUps: {
          uid: number;
          mon: PokeMon;
          fromLv: number;
          toLv: number;
          evolvedFrom?: string;
          inParty: boolean;
        }[] = [];

        if (!switchedToLive && prev.trainerName === next.trainerName) {
          if (next.trainerLevel > prev.trainerLevel) {
            detectedTrainerUp = { fromLv: prev.trainerLevel, toLv: next.trainerLevel };
          }
          const prevByUid = new Map<number, PokeMon>();
          for (const m of prev.party) prevByUid.set(m.uid, m);
          for (const m of prev.box) prevByUid.set(m.uid, m);
          const partyUidSet = new Set(next.party.map((m) => m.uid));
          for (const m of [...next.party, ...next.box]) {
            const old = prevByUid.get(m.uid);
            if (!old) continue;
            const lvUp = m.lv > old.lv;
            const evolved = m.sp !== old.sp;
            if (lvUp || evolved) {
              detectedMonUps.push({
                uid: m.uid,
                mon: m,
                fromLv: old.lv,
                toLv: m.lv,
                evolvedFrom: evolved ? old.sp : undefined,
                inParty: partyUidSet.has(m.uid),
              });
            }
          }
        }

        // Commit fast UI state
        setAwaitingLive(false);
        setPlayer(next);

        // F5: Only update heavy simulation state when structural fields actually changed!
        const nextSimKey = computeSimStructuralKey(next);
        if (nextSimKey !== lastSimKeyRef.current) {
          lastSimKeyRef.current = nextSimKey;
          setSimPlayer(next);
        }

        // P2: Ring-buffer live XP/h samples (max 20 points per hunt) for pure-SVG sparkline
        if (next.liveSession && next.liveSession.trainerXpPerHour > 0) {
          const now = Date.now();
          const xph = Math.round(next.liveSession.trainerXpPerHour);
          const huntId = next.currentHuntId ?? null;
          setSessionHistory((hist) => {
            const sameHunt = hist.huntId === huntId;
            const pts = sameHunt ? hist.points : [];
            const last = pts[pts.length - 1];
            if (last && now - last.at < 4500 && last.xph === xph) return hist;
            const updated = [...pts, { at: now, xph }].slice(-20);
            return { huntId, points: updated };
          });
        }

        if (switchedToLive) {
          setSelectedHuntId(null);
          setPinnedLeadUid(null);
          setSelectedMonUid(null);
          setRecentLevelUps({});
          setTrainerLevelUpBadge(null);
        } else {
          const now = Date.now();
          if (detectedTrainerUp !== null) {
            setTrainerLevelUpBadge({
              fromLv: detectedTrainerUp.fromLv,
              toLv: detectedTrainerUp.toLv,
              at: now,
            });
            showToast(`Treinador subiu para Nv ${detectedTrainerUp.toLv}!`);
          }
          if (detectedMonUps.length > 0) {
            setRecentLevelUps((prevUps) => {
              const nextUps = { ...prevUps };
              for (const u of detectedMonUps) {
                const existing = prevUps[u.uid];
                nextUps[u.uid] = {
                  fromLv: existing && now - existing.at < 30_000 ? existing.fromLv : u.fromLv,
                  toLv: u.toLv,
                  evolvedFrom: u.evolvedFrom ?? existing?.evolvedFrom,
                  evolvedTo: u.evolvedFrom ? u.mon.sp : existing?.evolvedTo,
                  at: now,
                };
              }
              return nextUps;
            });
            const evo = detectedMonUps.find((u) => u.evolvedFrom);
            const partyUps = detectedMonUps.filter((u) => u.inParty);
            if (evo && evo.evolvedFrom) {
              showToast(
                `${getSpecies(evo.evolvedFrom).name} evoluiu para ${getSpecies(evo.mon.sp).name}!`
              );
            } else if (partyUps.length === 1 && detectedTrainerUp === null) {
              showToast(`${formatMonLabel(partyUps[0].mon)} subiu para Nv ${partyUps[0].toLv}!`);
            } else if (partyUps.length > 1 && detectedTrainerUp === null) {
              showToast(`${partyUps.length} Pokémon do time subiram de nível!`);
            }
          }
        }
      }
    };
    window.addEventListener("message", onMessage);

    if (inExt) {
      sendLiveCommand({ kind: "request-snapshot" });
    }
    return () => window.removeEventListener("message", onMessage);
  }, [inExt, showToast]);

  // Auto-retry live snapshot handshake while still on Demo in extension/userscript mode
  useEffect(() => {
    if (!inExt || player.source !== "demo") return;
    let tries = 0;
    const retry = () => {
      if (playerRef.current.source !== "demo") return;
      sendLiveCommand({ kind: "request-snapshot" }).then((res) => {
        if (!res.ok && res.message) setLastSyncDiag(res.message);
      });
    };
    const timer = window.setInterval(() => {
      tries++;
      retry();
      if (tries >= 5) window.clearInterval(timer);
    }, 1800);
    window.addEventListener("focus", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", retry);
    };
  }, [inExt, player.source]);

  // Cleanup toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Silent background update check (cached 6h, never fails UI)
  useEffect(() => {
    let alive = true;
    checkForUpdates(false).then((res) => {
      if (!alive || !res) return;
      setUpdateInfo(res);
      if (res.hasUpdate && isVersionDismissed(res.latestVersion)) {
        setUpdateDismissed(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleManualUpdateCheck = useCallback(async () => {
    const res = await checkForUpdates(true);
    if (!res) {
      showToast("URL de atualizações ainda não publicada (configure GitHub Pages).", false);
      return null;
    }
    setUpdateInfo(res);
    setUpdateDismissed(false);
    if (res.hasUpdate) {
      showToast(`Nova versão v${res.latestVersion} disponível!`);
    } else {
      showToast(`Você já está na versão mais recente (v${res.currentVersion})!`);
    }
    return res;
  }, [showToast]);

  const handleReloadApp = useCallback(
    async (version: string) => {
      showToast(`Atualizando painel para v${version}...`);
      await sendLiveCommand({ kind: "reload-app", version });
    },
    [showToast]
  );

  // Keyboard shortcuts: 1-6 switch tabs (never on Ctrl/Alt/Meta or while modal is open), Esc closes modal or drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "Escape") {
        if (connectOpen) setConnectOpen(false);
        else if (inExt) sendLiveCommand({ kind: "close-drawer" });
        return;
      }
      if (connectOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const num = Number(e.key);
      if (num >= 1 && num <= TAB_ORDER.length) {
        setTab(TAB_ORDER[num - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [connectOpen, inExt]);

  // F5: Heavy simulations depend ONLY on `simPlayer` (structural changes only — 0ms on XP/gold ticks!)
  // Keep global `autoAnalyses` for Plano/Roster/Advice, and compute dedicated `huntAnalyses` when a lead is pinned!
  const autoAnalyses = useMemo(
    () => analyzeAllHunts(simPlayer, goal, showAllHunts, benchPolicy),
    [simPlayer, goal, showAllHunts, benchPolicy, calRev]
  );

  const effectivePinnedLeadUid = useMemo(() => {
    if (pinnedLeadUid == null) return null;
    const exists =
      simPlayer.party.some((m) => m.uid === pinnedLeadUid) ||
      simPlayer.box.some((m) => m.uid === pinnedLeadUid);
    return exists ? pinnedLeadUid : null;
  }, [pinnedLeadUid, simPlayer.party, simPlayer.box]);

  const analyses = useMemo(
    () =>
      effectivePinnedLeadUid != null
        ? analyzeAllHunts(simPlayer, goal, showAllHunts, benchPolicy, effectivePinnedLeadUid)
        : autoAnalyses,
    [effectivePinnedLeadUid, simPlayer, goal, showAllHunts, benchPolicy, autoAnalyses, calRev]
  );

  const activeAnalysis = useMemo(() => {
    if (analyses.length === 0) return null;
    if (!selectedHuntId) return analyses[0];
    const existing = analyses.find((a) => a.hunt.id === selectedHuntId);
    if (existing) return existing;
    const hunt = HUNT_MAP.get(selectedHuntId);
    return hunt
      ? analyzeSingleHunt(
          hunt,
          simPlayer,
          goal,
          benchPolicy,
          analyses,
          effectivePinnedLeadUid
        ) ?? analyses[0]
      : analyses[0];
  }, [analyses, selectedHuntId, simPlayer, goal, benchPolicy, effectivePinnedLeadUid]);

  const currentSetupAnalysis = useMemo(
    () => analyzeCurrentTeamAndHunt(simPlayer, autoAnalyses),
    [simPlayer, autoAnalyses, calRev]
  );

  // Rolling 15-minute real trainer XP decay tracker (resets cleanly on hunt, team, level, or bonus change!)
  useEffect(() => {
    if (
      player.source !== "live" ||
      typeof player.trainerXp !== "number" ||
      typeof player.trainerXpNeeded !== "number" ||
      player.trainerXpNeeded <= player.trainerXp
    ) {
      setRolling15mXpPerHour(null);
      return;
    }
    const sig = [
      player.currentHuntId ?? "",
      player.trainerLevel,
      player.activeUid ?? "",
      player.party.map((m) => m.uid).join(","),
      player.premiumBonusPercent ?? 0,
      player.scrollBonusPercent ?? 0,
      player.hudXpBonusPercent ?? 0,
    ].join("|");
    const now = Date.now();
    const rem = player.trainerXpNeeded - player.trainerXp;
    const buf = xpDecayBufRef.current;
    if (buf.sig !== sig) {
      xpDecayBufRef.current = { sig, samples: [{ ts: now, rem }] };
      setRolling15mXpPerHour(null);
      return;
    }
    const cutoff = now - 15 * 60_000;
    const nextSamples = buf.samples.filter((s) => s.ts >= cutoff);
    const last = nextSamples[nextSamples.length - 1];
    if (!last || now - last.ts >= 15_000 || last.rem !== rem) {
      nextSamples.push({ ts: now, rem });
    }
    xpDecayBufRef.current = { sig, samples: nextSamples };
    const first = nextSamples[0];
    const newest = nextSamples[nextSamples.length - 1];
    const spanMs = newest.ts - first.ts;
    const drop = first.rem - newest.rem;
    if (spanMs >= 60_000 && drop > 0) {
      const measured = (drop / spanMs) * 3_600_000;
      const baseRate =
        player.liveSession &&
        player.liveSession.isTrainerXp !== false &&
        player.liveSession.trainerXpPerHour > 0
          ? player.liveSession.trainerXpPerHour
          : currentSetupAnalysis?.trainerXpPerHour ?? measured;
      const blendW = Math.min(1, spanMs / (5 * 60_000));
      setRolling15mXpPerHour(Math.round(baseRate * (1 - blendW) + measured * blendW));
    }
  }, [
    player.source,
    player.currentHuntId,
    player.trainerLevel,
    player.trainerXp,
    player.trainerXpNeeded,
    player.activeUid,
    player.party,
    player.premiumBonusPercent,
    player.scrollBonusPercent,
    player.hudXpBonusPercent,
    player.liveSession,
    currentSetupAnalysis,
  ]);

  // Physical per-map self-calibration (v4.2.2):
  // ONLY learns when the exact same hunt + team + buffs have been continuously stable >= 8 min,
  // `sess.huntId === player.currentHuntId`, >= 120 kills, 0 faints, and move order isn't tanking DPS!
  const lastCalRecordedRef = useRef<Record<string, number>>({});
  const stableSetupRef = useRef<{ sig: string; since: number }>({ sig: "", since: 0 });
  useEffect(() => {
    if (player.source !== "live" || !player.currentHuntId) {
      stableSetupRef.current = { sig: "", since: 0 };
      return;
    }
    const setupSig = [
      player.currentHuntId,
      player.trainerLevel,
      player.activeUid ?? "",
      player.party.map((m) => `${m.uid}:${m.sp}:${m.lv}`).join(","),
      player.premium ? "1" : "0",
      player.xpScrollActive ? "1" : "0",
      player.hudXpBonusPercent ?? 0,
    ].join("|");
    const now = Date.now();
    if (stableSetupRef.current.sig !== setupSig) {
      stableSetupRef.current = { sig: setupSig, since: now };
      return;
    }
    const sess = player.liveSession;
    if (
      !sess ||
      sess.huntId !== player.currentHuntId ||
      sess.isTrainerXp === false ||
      sess.elapsedMs < 480_000 ||
      now - stableSetupRef.current.since < 480_000 ||
      sess.kills < 120 ||
      sess.faints > 0 ||
      sess.trainerXpPerHour <= 0
    ) {
      return;
    }
    if (
      !currentSetupAnalysis ||
      currentSetupAnalysis.hunt.id !== player.currentHuntId ||
      (currentSetupAnalysis.moveOrderLossPct ?? 0) >= 8
    ) {
      return;
    }
    const lastAt = lastCalRecordedRef.current[player.currentHuntId] ?? 0;
    if (now - lastAt < 180_000) return;

    const activeIdx = Math.max(
      0,
      player.party.findIndex((m) => m.uid === player.activeUid)
    );
    const phys = computeHuntSessionPhysics(player.currentHuntId, player.party, activeIdx, player);
    if (!phys) return;

    if (
      recordLiveHuntSample({
        huntId: player.currentHuntId,
        leadSp: currentSetupAnalysis.lead.sp,
        elapsedMinutes: sess.elapsedMs / 60_000,
        kills: sess.kills,
        realXpPerHour: sess.trainerXpPerHour,
        projectedXpPerHour: phys.projectedXpPerHour,
        packAvg: phys.packAvg,
        fightSecPerPack: phys.fightSecPerPack,
        bossSecPerPack: phys.bossSecPerPack,
        walkStepMult: phys.walkStepMult,
        xpPerKillEff: phys.xpPerKillEff,
      })
    ) {
      syncUserCalibrationToCore();
      lastCalRecordedRef.current[player.currentHuntId] = now;
      setCalRev((r) => r + 1);
    }
  }, [
    player.source,
    player.currentHuntId,
    player.trainerLevel,
    player.liveSession,
    player.party,
    player.activeUid,
    player.premium,
    player.xpScrollActive,
    player.hudXpBonusPercent,
    currentSetupAnalysis,
  ]);

  const hyperPlan = useMemo(
    () => computeHyperXpPlan(simPlayer, autoAnalyses, benchPolicy),
    [simPlayer, autoAnalyses, benchPolicy]
  );

  const baseRoster = useMemo(() => evaluateRoster(simPlayer, autoAnalyses), [simPlayer, autoAnalyses]);

  // F5: Cheap O(N) live XP/fav/party overlay so RosterView bars stay real-time without recalculating DPS/power
  const roster = useMemo(() => {
    if (player === simPlayer) return baseRoster;
    const liveByUid = new Map<number, PokeMon>();
    const partySet = new Set<number>();
    for (const m of player.party) {
      liveByUid.set(m.uid, m);
      partySet.add(m.uid);
    }
    for (const m of player.box) {
      liveByUid.set(m.uid, m);
    }
    return baseRoster.map((ev) => {
      const liveMon = liveByUid.get(ev.mon.uid);
      if (!liveMon) return ev;
      if (
        liveMon.xp === ev.mon.xp &&
        liveMon.fv === ev.mon.fv &&
        partySet.has(ev.mon.uid) === ev.inParty &&
        (player.activeUid === ev.mon.uid) === ev.isActive
      ) {
        return ev;
      }
      return {
        ...ev,
        mon: liveMon,
        inParty: partySet.has(ev.mon.uid),
        isActive: player.activeUid === ev.mon.uid,
      };
    });
  }, [baseRoster, player, simPlayer]);

  const advice = useMemo(
    () => generateActionableAdvice(player, autoAnalyses, baseRoster, hyperPlan),
    [player, autoAnalyses, baseRoster, hyperPlan]
  );

  const highAdviceCount = advice.filter((a) => a.priority === "alta").length;

  // Read-only HTTP Placar refresh (zero WebSocket packets)
  const handleFetchPlacar = async (cats: PlacarCategory[]) => {
    const res = await sendLiveCommand({ kind: "fetch-placar", cats });
    showToast(res.message, res.ok);
  };

  // Strictly read-only navigation inside the analyzer (never sends game actions!)
  const handleAdviceAction = (item: ActionableAdvice) => {
    const payload = item.actionPayload;
    if (!payload) return;

    if (payload.kind === "open-progress") {
      setTab("progress");
      return;
    }
    if (payload.kind === "execute-upgrade" && payload.upgradeStep) {
      setPinnedLeadUid(null);
      setSelectedHuntId(payload.upgradeStep.targetHuntId);
      setTab("hunts");
      return;
    }
    if (payload.huntId) {
      setPinnedLeadUid(null);
      setSelectedHuntId(payload.huntId);
      setTab("hunts");
      return;
    }
    if (payload.monUid) {
      setSelectedMonUid(payload.monUid);
      setRosterSheetSeq((n) => n + 1);
      setTab("roster");
      return;
    }
    if (payload.kind === "apply-potions" || payload.kind === "apply-bolas") {
      setTab("hunts");
    }
  };

  return (
    <div className="min-h-screen transition-colors duration-150" style={{ backgroundColor: "var(--ph-canvas)", color: "var(--ph-text)" }}>
      {/* Sleek Pokédex-Inspired Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 shadow-2xs backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-5">
          {/* Left: Pokédex Brand + Micro-LEDs + Trainer Status + Tipo do Dia */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-600 to-red-700 text-white shadow-sm ring-1 ring-inset ring-white/25 sm:h-9 sm:w-9">
              <Sparkles className="h-4 w-4" />
              <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-sky-400 ring-2 ring-white dark:ring-slate-900 sm:h-3 sm:w-3" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-tight text-slate-950">
                <span className="hidden sm:inline">PokéHunt Analyzer</span>
                <span className="num sm:hidden">Nv {player.trainerLevel}</span>
                <span className="hidden rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold text-slate-500 sm:inline">
                  v{APP_VERSION}
                </span>
                <span className="hidden items-center gap-0.5 sm:inline-flex" aria-hidden="true">
                  <i className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                  <i className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  <i className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                </span>
                {trainerLevelUpBadge && (
                  <span className="rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-extrabold text-emerald-700">
                    ↑ Nv {trainerLevelUpBadge.toLv}!
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <span className="hidden sm:inline">
                  {player.trainerName} · <strong className="num text-slate-700">Nv {player.trainerLevel}</strong>
                </span>
                {player.trainerXpPct !== undefined && (
                  <span
                    title={`XP do Treinador: ${player.trainerXpPct}% para o Nv ${player.trainerLevel + 1} · v${APP_VERSION}`}
                    className="num inline-flex items-center gap-1 text-[9px] font-bold text-blue-600"
                  >
                    <span className="inline-block h-1.5 w-8 overflow-hidden rounded-full bg-slate-200 sm:w-9">
                      <span
                        className="block h-full rounded-full bg-blue-500 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, player.trainerXpPct))}%` }}
                      />
                    </span>
                    <span className="hidden sm:inline">{Math.floor(player.trainerXpPct)}%</span>
                  </span>
                )}
                {dayTypes.length > 0 && !docked && (
                  <span
                    title="Tipo do Dia (+25% XP para Pokémon desses tipos em campo)"
                    className="hidden items-center gap-1 pl-1 lg:inline-flex"
                  >
                    <span className="text-[9px] text-slate-400">· Hoje +25%:</span>
                    {dayTypes.map((t) => {
                      const th = getTypeTheme(t);
                      return (
                        <span
                          key={t}
                          style={{ backgroundColor: th.cardBg, color: th.cardText }}
                          className="rounded-full px-1.5 py-0.2 text-[9px] font-extrabold leading-tight"
                        >
                          {TYPE_PT[t] ?? t}
                        </span>
                      );
                    })}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Center: 6 Clean Segmented Tabs — Fits 100% Without Clipping in 560px Dock Mode */}
          <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-100 p-0.5 sm:p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { id: "hunts" as const, label: "Caçar", shortLabel: "Caçar", icon: <Compass className="h-3.5 w-3.5" /> },
              { id: "roster" as const, label: "Meus", shortLabel: "Meus", icon: <Users className="h-3.5 w-3.5" /> },
              { id: "meta" as const, label: "Meta & Tiers", shortLabel: "Meta", icon: <Trophy className="h-3.5 w-3.5" /> },
              { id: "progress" as const, label: "Progresso", shortLabel: "Prog.", icon: <Award className="h-3.5 w-3.5" /> },
              {
                id: "advisor" as const,
                label: "Plano",
                shortLabel: "Plano",
                icon: <Lightbulb className="h-3.5 w-3.5" />,
                badge: highAdviceCount,
              },
              { id: "simulator" as const, label: "Simulador", shortLabel: "Sim", icon: <FlaskConical className="h-3.5 w-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                title={t.label}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all sm:gap-1.5 sm:px-3 sm:text-xs ${
                  tab === t.id
                    ? "bg-white text-slate-950 shadow-xs ring-1 ring-slate-200/80"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span className={tab === t.id ? "text-blue-600" : ""}>{t.icon}</span>
                <span className={tab === t.id ? "inline sm:hidden" : "hidden"}>{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="num rounded-full bg-rose-500 px-1 py-0.5 text-[9px] leading-none font-extrabold text-white sm:px-1.5 sm:text-[10px]">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Right: Theme Toggle + Compact Live Pill + Dock + Close */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Mudar para Tema Claro" : "Mudar para Modo Noturno"}
              aria-label="Alternar tema claro/escuro"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 sm:h-8 sm:w-8"
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-400 sm:h-4 sm:w-4" /> : <Moon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
            </button>

            <button
              onClick={() => setConnectOpen(true)}
              title={`PokéHunt Analyzer v${APP_VERSION} · 100% somente leitura · Conectar / Compartilhar / JSON`}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition sm:h-8 sm:px-2.5 ${
                player.source === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  player.source === "live"
                    ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
                    : player.source === "import"
                      ? "bg-blue-500"
                      : "bg-amber-400"
                }`}
              />
              {!inExt && <Plug className="h-3 w-3" />}
              <span className={player.source === "demo" ? "inline text-[11px]" : "hidden md:inline"}>
                {player.source === "live"
                  ? "Ao vivo"
                  : player.source === "import"
                    ? "JSON"
                    : "Demo"}
              </span>
            </button>

            {inExt && (
              <>
                <button
                  onClick={() => sendLiveCommand({ kind: "toggle-dock" })}
                  title={
                    docked
                      ? "Expandir painel (1080px)"
                      : "Modo Dock lateral (560px — ver jogo ao vivo · Alt+A abre/fecha)"
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:h-8 sm:w-8"
                >
                  {docked ? <PanelRightOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <PanelRightClose className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
                </button>
                <button
                  onClick={() => sendLiveCommand({ kind: "close-drawer" })}
                  title="Fechar Analisador (Esc ou Alt+A)"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 sm:h-8 sm:w-8"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Auto-Update Banner (P6: In-place reload for Tampermonkey HTTPS UI updates!) */}
      {updateInfo?.hasUpdate && !updateDismissed && (
        <div className="border-b border-blue-200 bg-blue-50/90 px-3 py-2 text-xs text-blue-950">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                <Download className="h-3 w-3" />
                v{updateInfo.latestVersion}
              </span>
              <span className="font-bold">
                {updateInfo.needsBridgeUpdate
                  ? "Atualização do script Tampermonkey disponível!"
                  : `Nova versão do PokéHunt Analyzer disponível!`}
              </span>
              {updateInfo.changelog[0] && (
                <span className="hidden text-blue-800 md:inline">· {updateInfo.changelog[0]}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {updateInfo.canInPlaceReload ? (
                <button
                  onClick={() => handleReloadApp(updateInfo.latestVersion)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  <RefreshCw className="h-3 w-3" />
                  Aplicar v{updateInfo.latestVersion} agora
                </button>
              ) : (
                updateInfo.actionUrl && (
                  <a
                    href={updateInfo.actionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                  >
                    {updateInfo.channel === "userscript"
                      ? "Atualizar em 1 clique"
                      : "Baixar atualização (.zip)"}
                  </a>
                )
              )}
              <button
                onClick={() => {
                  dismissUpdateVersion(updateInfo.latestVersion);
                  setUpdateDismissed(true);
                }}
                title="Dispensar aviso desta versão"
                className="rounded p-1 text-blue-700 hover:bg-blue-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unmissable Demo Mode Warning when running inside PokéHunt without live WebSocket sync */}
      {inExt && !awaitingLive && player.source === "demo" && (
        <div className="border-b border-amber-300 bg-amber-50/95 px-3 py-2.5 text-xs text-amber-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <strong className="font-extrabold">
                ⚠️ Modo Demo (Treinador fictício Nv 43) — sua conta real ainda não sincronizou!
              </strong>{" "}
              <span className="opacity-90">
                Os Pokémon abaixo (Arcanine, Gyarados, Exeggutor…) são apenas de demonstração. Se
                você atualizou a extensão ou o jogo já estava aberto, dê <strong>Ctrl+F5 na aba do PokéHunt</strong>{" "}
                para ler seus Pokémon reais.
              </span>
              {lastSyncDiag && (
                <div className="mt-1 font-mono text-[10px] font-semibold text-amber-900/90">
                  Diagnóstico: {lastSyncDiag}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await sendLiveCommand({ kind: "request-snapshot" });
                if (!res.ok && res.message) setLastSyncDiag(res.message);
                showToast(
                  res.ok
                    ? "Sincronizando sua conta..."
                    : res.message || "Aba conectada antes da extensão — dê Ctrl+F5 no PokéHunt para sincronizar!",
                  res.ok
                );
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-amber-700"
            >
              <RefreshCw className="h-3 w-3" />
              Tentar sincronizar
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-5">
        {awaitingLive && player.source !== "live" ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
            <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            <div className="text-sm font-extrabold text-slate-900">
              Sincronizando sua conta do PokéHunt ao vivo...
            </div>
            <p className="max-w-sm text-xs text-slate-500">
              Lendo Time, PC, Nível, Pedras, Poções e Pokébolas direto da aba do jogo (sem mostrar dados falsos).
            </p>
            <button
              onClick={() => setAwaitingLive(false)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Abrir modo Demo agora
            </button>
          </div>
        ) : (
          <>
            {tab === "hunts" && (
              <HuntView
                player={player}
                analyses={analyses}
                autoBestAnalysis={autoAnalyses[0] ?? null}
                currentSetupAnalysis={currentSetupAnalysis}
                activeAnalysis={activeAnalysis}
                hyperPlan={hyperPlan}
                captures={liveMeta.captures}
                recentLevelUps={recentLevelUps}
                docked={docked}
                sessionHistory={sessionHistory.points}
                rolling15mXpPerHour={rolling15mXpPerHour}
                pinnedLeadUid={effectivePinnedLeadUid}
                onPinLead={(uid) => {
                  setPinnedLeadUid(uid);
                  setSelectedHuntId(null);
                }}
                onCalibrationChanged={(msg) => {
                  setCalRev((r) => r + 1);
                  if (msg) showToast(msg);
                }}
                onSelectHunt={(id) => setSelectedHuntId(id)}
                goal={goal}
                onGoalChange={setGoal}
                benchPolicy={benchPolicy}
                onBenchPolicyChange={setBenchPolicy}
                showAllHunts={showAllHunts}
                onToggleShowAll={setShowAllHunts}
                onOpenPlanTab={() => setTab("advisor")}
                onSimulateMon={(uid, huntId) => {
                  setSelectedMonUid(uid);
                  if (huntId) setSelectedHuntId(huntId);
                  setTab("simulator");
                }}
              />
            )}

            {tab === "roster" && (
              <Suspense fallback={<LazyFallback />}>
                <RosterView
                  roster={roster}
                  trainerLevel={player.trainerLevel}
                  recentLevelUps={recentLevelUps}
                  selectedMonUid={selectedMonUid}
                  openSheetSeq={rosterSheetSeq}
                  onSelectMon={setSelectedMonUid}
                  onOpenHunt={(huntId) => {
                    setPinnedLeadUid(null);
                    setSelectedHuntId(huntId);
                    setTab("hunts");
                  }}
                  onHuntWithMon={(uid) => {
                    setPinnedLeadUid(uid);
                    setSelectedHuntId(null);
                    setTab("hunts");
                  }}
                  onSimulateMon={(uid) => {
                    setSelectedMonUid(uid);
                    setTab("simulator");
                  }}
                />
              </Suspense>
            )}

            {tab === "meta" && (
              <Suspense fallback={<LazyFallback />}>
                <MetaRankingView
                  player={player}
                  liveMeta={liveMeta}
                  inExt={inExt}
                  onFetchPlacar={handleFetchPlacar}
                  onClearMarket={() => {
                    setLiveMeta((prev) => ({ ...prev, marketBuckets: {}, marketFeedAt: null }));
                    showToast("Lista de anúncios vistos do Mercado limpa.");
                  }}
                  onSelectHunt={(huntId) => {
                    setPinnedLeadUid(null);
                    setSelectedHuntId(huntId);
                    setTab("hunts");
                  }}
                  onHuntWithMon={(uid) => {
                    setPinnedLeadUid(uid);
                    setSelectedHuntId(null);
                    setTab("hunts");
                  }}
                />
              </Suspense>
            )}

            {tab === "progress" && (
              <Suspense fallback={<LazyFallback />}>
                <ProgressView
                  player={player}
                  analyses={autoAnalyses}
                  onSelectHunt={(huntId) => {
                    setPinnedLeadUid(null);
                    setSelectedHuntId(huntId);
                    setTab("hunts");
                  }}
                />
              </Suspense>
            )}

            {tab === "advisor" && (
              <Suspense fallback={<LazyFallback />}>
                <AdvisorView
                  player={player}
                  analyses={autoAnalyses}
                  advice={advice}
                  hyperPlan={hyperPlan}
                  onAction={handleAdviceAction}
                  onSelectHunt={(huntId) => {
                    setPinnedLeadUid(null);
                    setSelectedHuntId(huntId);
                    setTab("hunts");
                  }}
                  onOpenPokemon={(uid) => {
                    setSelectedMonUid(uid);
                    setRosterSheetSeq((n) => n + 1);
                    setTab("roster");
                  }}
                  onSimulateMon={(uid, huntId) => {
                    setSelectedMonUid(uid);
                    if (huntId) setSelectedHuntId(huntId);
                    setTab("simulator");
                  }}
                />
              </Suspense>
            )}

            {tab === "simulator" && (
              <Suspense fallback={<LazyFallback />}>
                <SimulatorView
                  player={player}
                  benchPolicy={benchPolicy}
                  initialMonUid={selectedMonUid}
                  initialHuntId={selectedHuntId ?? analyses[0]?.hunt.id ?? null}
                />
              </Suspense>
            )}
          </>
        )}
      </main>

      {/* Fixed Bottom-Right Toast Snackbar */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex max-w-md items-center gap-2 rounded-xl px-4 py-3 text-xs font-bold shadow-lg ${
            toast.ok ? "bg-slate-900 text-white" : "bg-rose-600 text-white"
          }`}
        >
          {toast.ok ? (
            <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <X className="h-4 w-4 shrink-0 text-rose-100" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {connectOpen && (
        <Suspense fallback={null}>
          <ConnectModal
            open={connectOpen}
            onClose={() => setConnectOpen(false)}
            player={player}
            inExt={inExt}
            updateInfo={updateInfo}
            onCheckUpdates={handleManualUpdateCheck}
            onReloadApp={handleReloadApp}
            onImportState={(st) => {
              applyLocalPlayer(st);
              setSelectedHuntId(null);
              setPinnedLeadUid(null);
              setSelectedMonUid(null);
              showToast("Snapshot importado com sucesso!");
            }}
            onResetDemo={() => {
              applyLocalPlayer(DEMO_PLAYER_STATE);
              setSelectedHuntId(null);
              setPinnedLeadUid(null);
              setSelectedMonUid(null);
              showToast("Conta Demo restaurada.");
            }}
            onResumeLive={() => {
              const next: PlayerState = { ...player, source: "demo" };
              playerRef.current = next;
              lastFpRef.current = "";
              setPlayer(next);
              setAwaitingLive(true);
              setSelectedHuntId(null);
              setPinnedLeadUid(null);
              setSelectedMonUid(null);
              sendLiveCommand({ kind: "request-snapshot" });
              showToast("Reconectando à conta ao vivo...");
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
