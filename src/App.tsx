import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Check,
  Compass,
  Download,
  FlaskConical,
  Lightbulb,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  Sparkles,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { DEMO_PLAYER_STATE } from "./data/demoState";
import { evaluateRoster, generateActionableAdvice } from "./engine/advisor";
import { computeHyperXpPlan } from "./engine/hyperXp";
import {
  isRunningInExtension,
  normalizeRawSnapshot,
  sendLiveCommand,
} from "./engine/liveBridge";
import {
  checkForUpdates,
  dismissUpdateVersion,
  isVersionDismissed,
  type UpdateCheckResult,
} from "./engine/updater";
import { EMPTY_LIVE_META } from "./engine/liveMeta";
import type {
  LiveBoardsState,
  LiveEventsState,
  LiveGlRankState,
  LiveMetaState,
  MarketBucketQuote,
  MarketQueryKey,
  PlacarCategory,
  PlacarSnapshot,
} from "./engine/liveMetaTypes";
import { HUNT_MAP, formatMonLabel, getSpecies } from "./engine/pokehuntMath";
import { evaluatePotions, generateOptimalAutoSwitch } from "./engine/progression";
import { analyzeAllHunts, analyzeSingleHunt } from "./engine/simulator";
import type {
  ActionableAdvice,
  BenchPolicy,
  HuntAnalysis,
  HyperXpStep,
  LiveLevelUpInfo,
  OptimizeGoal,
  PlayerState,
  PokeMon,
} from "./engine/types";
import { AdvisorView } from "./components/AdvisorView";
import { ConnectModal } from "./components/ConnectModal";
import { HuntView } from "./components/HuntView";
import { MetaRankingView } from "./components/MetaRankingView";
import { ProgressView } from "./components/ProgressView";
import { RosterView } from "./components/RosterView";
import { SimulatorView } from "./components/SimulatorView";

type TabId = "hunts" | "roster" | "meta" | "progress" | "advisor" | "simulator";

const TAB_ORDER: TabId[] = ["hunts", "roster", "meta", "progress", "advisor", "simulator"];

export function App() {
  const [player, setPlayer] = useState<PlayerState>(DEMO_PLAYER_STATE);
  const [liveMeta, setLiveMeta] = useState<LiveMetaState>(EMPTY_LIVE_META);
  const [tab, setTab] = useState<TabId>("hunts");
  const [goal, setGoal] = useState<OptimizeGoal>("trainer_xp");
  const [benchPolicy, setBenchPolicy] = useState<BenchPolicy>("high_level");
  const [showAllHunts, setShowAllHunts] = useState(false);
  const [selectedHuntId, setSelectedHuntId] = useState<string | null>(null);
  const [selectedMonUid, setSelectedMonUid] = useState<number | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [recentLevelUps, setRecentLevelUps] = useState<Record<number, LiveLevelUpInfo>>({});
  const [trainerLevelUpBadge, setTrainerLevelUpBadge] = useState<{
    fromLv: number;
    toLv: number;
    at: number;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const inExt = isRunningInExtension();

  const showToast = useCallback((msg: string, ok = true) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, ok });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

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

  // Listen for live state & dock updates from the Chrome Extension bridge
  useEffect(() => {
    let lastFp = "";
    const hashStr = (s: string) => {
      let h = 5381;
      for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
      return h;
    };
    const stateFingerprint = (p: PlayerState) => {
      let boxHash = p.box.length * 31;
      for (let i = 0; i < p.box.length; i++) {
        const m = p.box[i];
        boxHash =
          (boxHash * 33 +
            (m.uid ?? 0) +
            hashStr(m.sp ?? "") +
            (m.lv ?? 0) * 7 +
            (m.fu ?? 0) * 19 +
            (m.rf ?? 0) * 37 +
            (m.fv ? 101 : 0)) |
          0;
      }
      const bestiaryTotal = Object.values(p.bestiary).reduce((a, b) => a + b, 0);
      return [
        p.trainerName,
        p.trainerLevel,
        Math.round((p.trainerXpPct ?? -1) * 10),
        p.currentHuntId ?? "",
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
        p.badges,
        p.beatenChallengers.length,
        p.party
          .map(
            (m) =>
              `${m.uid}:${m.sp}:${m.lv}:${Math.floor((m.xp ?? 0) / 25)}:${m.fu ?? 0}:${m.rf ?? 0}:${JSON.stringify(m.gr ?? [])}`
          )
          .join(","),
        boxHash,
        JSON.stringify(p.trainerTree.n),
        JSON.stringify(p.bestiaryClaimed),
        bestiaryTotal,
        JSON.stringify(p.potions ?? []),
        p.listedUids?.length ?? 0,
        p.dayCare?.frag ?? 0,
        p.liveSession?.kills ?? 0,
        p.liveSession?.trainerXpPerHour ?? 0,
        p.liveSession?.profitPerHour ?? 0,
        p.liveSession?.faints ?? 0,
        p.liveSession?.isTrainerXp === false ? "P" : "T",
      ].join("|");
    };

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
            const d = data as { placar?: Partial<Record<PlacarCategory, PlacarSnapshot>>; serverTrainers?: number | null };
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
              marketBuckets: { ...prev.marketBuckets, ...(data as Record<string, MarketBucketQuote>) },
              marketFeedAt: Date.now(),
            };
          }
          return prev;
        });
        return;
      }
      if (ev.data.type === "snapshot") {
        let switchedToLive = false;
        let detectedTrainerUp: { fromLv: number; toLv: number } | null = null;
        const detectedMonUps: { uid: number; mon: PokeMon; fromLv: number; toLv: number; evolvedFrom?: string; inParty: boolean }[] = [];

        setPlayer((prev) => {
          // Do NOT overwrite an explicitly imported JSON snapshot until user clicks "Voltar ao Vivo"
          if (prev.source === "import") return prev;
          const next = normalizeRawSnapshot(ev.data.payload, prev);
          if (!next) return prev;
          const fp = stateFingerprint(next);
          if (fp === lastFp && prev.source === "live") return prev;
          lastFp = fp;
          if (prev.source !== "live") {
            switchedToLive = true;
          } else if (prev.trainerName === next.trainerName) {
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
          return next;
        });

        if (switchedToLive) {
          setSelectedHuntId(null);
          setSelectedMonUid(null);
          setRecentLevelUps({});
          setTrainerLevelUpBadge(null);
        } else {
          const now = Date.now();
          if (detectedTrainerUp !== null) {
            const tu = detectedTrainerUp as { fromLv: number; toLv: number };
            setTrainerLevelUpBadge({ fromLv: tu.fromLv, toLv: tu.toLv, at: now });
            showToast(`Treinador subiu para Nv ${tu.toLv}!`);
          }
          if (detectedMonUps.length > 0) {
            setRecentLevelUps((prev) => {
              const next = { ...prev };
              for (const u of detectedMonUps) {
                const existing = prev[u.uid];
                next[u.uid] = {
                  fromLv: existing && now - existing.at < 30_000 ? existing.fromLv : u.fromLv,
                  toLv: u.toLv,
                  evolvedFrom: u.evolvedFrom ?? existing?.evolvedFrom,
                  evolvedTo: u.evolvedFrom ? u.mon.sp : existing?.evolvedTo,
                  at: now,
                };
              }
              return next;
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
              showToast(
                `${partyUps.length} Pokémon do time subiram de nível!`
              );
            }
          }
        }
      }
    };
    window.addEventListener("message", onMessage);

    if (inExt) sendLiveCommand({ kind: "request-snapshot" });
    return () => window.removeEventListener("message", onMessage);
  }, [inExt, showToast]);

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

  // Decoupled heavy memos: clicking a hunt in the list NEVER recomputes all 239 hunts!
  const analyses = useMemo(
    () => analyzeAllHunts(player, goal, showAllHunts, benchPolicy),
    [player, goal, showAllHunts, benchPolicy]
  );

  // Instant 0ms active hunt lookup (with on-demand single-hunt optimization + full forecast if outside main slice)
  const activeAnalysis = useMemo(() => {
    if (analyses.length === 0) return null;
    if (!selectedHuntId) return analyses[0];
    const existing = analyses.find((a) => a.hunt.id === selectedHuntId);
    if (existing) return existing;
    const hunt = HUNT_MAP.get(selectedHuntId);
    return hunt ? analyzeSingleHunt(hunt, player, goal, benchPolicy, analyses) ?? analyses[0] : analyses[0];
  }, [analyses, selectedHuntId, player, goal, benchPolicy]);

  const hyperPlan = useMemo(
    () => computeHyperXpPlan(player, analyses, benchPolicy),
    [player, analyses, benchPolicy]
  );

  const roster = useMemo(() => evaluateRoster(player, analyses), [player, analyses]);

  const advice = useMemo(
    () => generateActionableAdvice(player, analyses, roster, hyperPlan),
    [player, analyses, roster, hyperPlan]
  );

  const highAdviceCount = advice.filter((a) => a.priority === "alta").length;

  // Live / Demo Action Handlers (strip "tackle" before sending `golpe-regras`, matching PokéHunt Et()!)
  const handleEquipAndGo = async (analysis: HuntAnalysis) => {
    const newParty = [analysis.lead, ...analysis.bench.map((b) => b.mon)];
    const uids = newParty.map((m) => m.uid);
    const moveRules = analysis.moveRecommendations
      .filter((r) => r.move.id !== "tackle")
      .map((r) => r.suggestedRule);

    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({
        kind: "equip-and-hunt",
        huntId: analysis.hunt.id,
        uids,
        leadUid: analysis.lead.uid,
        moveRules,
        inHuntNow: Boolean(player.currentHuntId),
      });
      showToast(res.message, res.ok);
      return;
    }

    const all = [...player.party, ...player.box];
    const uidSet = new Set(uids);
    setPlayer({
      ...player,
      party: uids
        .map((id) => all.find((m) => m.uid === id))
        .filter((m): m is PokeMon => Boolean(m))
        .map((m) => (m.uid === analysis.lead.uid ? { ...m, gr: moveRules } : m)),
      box: all.filter((m) => !uidSet.has(m.uid)),
      activeUid: analysis.lead.uid,
      currentHuntId: analysis.hunt.id,
      liveSession: analysis.hunt.id === player.currentHuntId ? player.liveSession : null,
    });
    showToast(`Demo: equipado ${analysis.leadSpecies.name} e movido para ${analysis.hunt.name}!`);
  };

  const handleEquipTeamOnly = async (analysis: HuntAnalysis) => {
    const newParty = [analysis.lead, ...analysis.bench.map((b) => b.mon)];
    const uids = newParty.map((m) => m.uid);
    const moveRules = analysis.moveRecommendations
      .filter((r) => r.move.id !== "tackle")
      .map((r) => r.suggestedRule);

    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({
        kind: "equip-team",
        uids,
        leadUid: analysis.lead.uid,
        moveRules,
      });
      showToast(res.message, res.ok);
      return;
    }

    const all = [...player.party, ...player.box];
    const uidSet = new Set(uids);
    setPlayer({
      ...player,
      party: uids
        .map((id) => all.find((m) => m.uid === id))
        .filter((m): m is PokeMon => Boolean(m))
        .map((m) => (m.uid === analysis.lead.uid ? { ...m, gr: moveRules } : m)),
      box: all.filter((m) => !uidSet.has(m.uid)),
      activeUid: analysis.lead.uid,
    });
    showToast(`Demo: time trocado com ${analysis.leadSpecies.name} em campo!`);
  };

  const handleApplyMoves = async (analysis: HuntAnalysis) => {
    const moveRules = analysis.moveRecommendations
      .filter((r) => r.move.id !== "tackle")
      .map((r) => r.suggestedRule);
    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({
        kind: "apply-moves",
        leadUid: analysis.lead.uid,
        moveRules,
      });
      showToast(res.message, res.ok);
      return;
    }
    setPlayer({
      ...player,
      party: player.party.map((m) => (m.uid === analysis.lead.uid ? { ...m, gr: moveRules } : m)),
      box: player.box.map((m) => (m.uid === analysis.lead.uid ? { ...m, gr: moveRules } : m)),
    });
    showToast(`Prioridades de golpes sincronizadas em ${analysis.leadSpecies.name}!`);
  };

  const handleApplyAutoSwitch = async (analysis: HuntAnalysis) => {
    const eq = generateOptimalAutoSwitch(analysis, player);
    if (eq.length === 0) {
      showToast("Nenhum reserva de nível alto disponível para Auto-Switch.", false);
      return;
    }
    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({ kind: "apply-eq", eq });
      showToast(res.message, res.ok);
      return;
    }
    setPlayer({ ...player, eqRules: eq });
    showToast("Auto-Switch anti-wipe configurado (mantém titular > 28% HP e troca p/ reserva)!");
  };

  const handleApplyPotions = async (analysis?: HuntAnalysis | null) => {
    const audit = evaluatePotions(player, analysis ?? activeAnalysis);
    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({ kind: "apply-potions", pocoes: audit.recommendedRules });
      showToast(res.message, res.ok);
      return;
    }
    setPlayer({ ...player, potions: audit.recommendedRules });
    showToast(`Poções ajustadas: ${audit.recommendedSummary}`);
  };

  const handleEquipGymTeam = async (mons: PokeMon[], gymName: string) => {
    const uids = mons.map((m) => m.uid);
    if (uids.length === 0) return;
    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({
        kind: "equip-team",
        uids,
        leadUid: uids[0],
      });
      showToast(res.ok ? `Contra-time equipado para ${gymName}!` : res.message, res.ok);
      return;
    }
    const all = [...player.party, ...player.box];
    const uidSet = new Set(uids);
    setPlayer({
      ...player,
      party: uids.map((id) => all.find((m) => m.uid === id)).filter((m): m is PokeMon => Boolean(m)),
      box: all.filter((m) => !uidSet.has(m.uid)),
      activeUid: uids[0],
    });
    showToast(`Demo: contra-time equipado para ${gymName}!`);
  };

  const handlePokeOp = async (action: Record<string, unknown>, label: string) => {
    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({ kind: "poke-op", action });
      showToast(res.ok ? label : res.message, res.ok);
      return;
    }
    showToast(`${label} (conecte a extensão ao vivo para executar no jogo).`);
  };

  const handleFetchPlacar = async (cats: PlacarCategory[]) => {
    const res = await sendLiveCommand({ kind: "fetch-placar", cats });
    showToast(res.message, res.ok);
  };

  const handleFetchBoards = async () => {
    await sendLiveCommand({ kind: "fetch-boards" });
  };

  const handleFetchMarketQuotes = async (keys: MarketQueryKey[]) => {
    const res = await sendLiveCommand({ kind: "fetch-market-quotes", keys });
    showToast(res.message, res.ok);
  };

  const handleExecuteUpgrade = async (step: HyperXpStep) => {
    if (!step.mon) return;
    const targetMon = [...player.party, ...player.box].find((m) => m.uid === step.mon!.uid) ?? step.mon;
    const capLv = Math.min(100, player.trainerLevel);
    const targetLv = Math.min(capLv, step.targetLv ?? capLv);
    const useCandies = Math.max(0, targetLv - targetMon.lv);
    const missingCandies = Math.max(0, useCandies - player.rareCandies);
    const goldCost = missingCandies * 2500;
    if (missingCandies > 0 && player.gold < goldCost) {
      showToast(
        `Ouro insuficiente: faltam ${missingCandies} Rare Candies (${goldCost.toLocaleString("pt-BR")} PG), você tem ${player.gold.toLocaleString("pt-BR")} PG.`,
        false
      );
      return;
    }

    const evolveChain =
      step.evolveChain && step.evolveChain.length > 0
        ? step.evolveChain
        : step.toSpeciesId && step.toSpeciesId !== targetMon.sp
          ? [step.toSpeciesId]
          : [];

    if (player.source === "live" && inExt) {
      const res = await sendLiveCommand({
        kind: "execute-upgrade",
        uid: targetMon.uid,
        fuseCopyUid: typeof step.fodderUid === "number" ? step.fodderUid : undefined,
        buyCandies: missingCandies > 0 ? missingCandies : undefined,
        useCandies: useCandies > 0 ? useCandies : undefined,
        targetLv,
        evolveChain: evolveChain.length > 0 ? evolveChain : undefined,
        equipPartyUids: step.recommendedTeamUids,
        equipLeadUid: step.recommendedLeadUid,
        huntId: step.targetHuntId,
      });
      showToast(res.message, res.ok);
      return;
    }

    // Demo / local preview mode execution
    const all = [...player.party, ...player.box]
      .filter((m) => step.fodderUid == null || m.uid !== step.fodderUid)
      .map((m) => {
        if (m.uid !== targetMon.uid) return m;
        const nextSp = evolveChain[evolveChain.length - 1] ?? m.sp;
        return {
          ...m,
          sp: nextSp,
          lv: Math.max(m.lv, targetLv),
          fu: (m.fu ?? 0) + (step.fodderUid != null ? 1 : 0),
          gb: nextSp !== m.sp ? undefined : m.gb,
          og: nextSp !== m.sp ? undefined : m.og,
          gr: nextSp !== m.sp ? undefined : m.gr,
        };
      });
    const uids = step.recommendedTeamUids?.length ? step.recommendedTeamUids : player.party.map((m) => m.uid);
    const uidSet = new Set(uids);
    setPlayer({
      ...player,
      party: uids.map((id) => all.find((m) => m.uid === id)).filter((m): m is PokeMon => Boolean(m)),
      box: all.filter((m) => !uidSet.has(m.uid)),
      activeUid: step.recommendedLeadUid ?? player.activeUid,
      currentHuntId: step.targetHuntId || player.currentHuntId,
      rareCandies: Math.max(0, player.rareCandies + missingCandies - useCandies),
      gold: Math.max(0, player.gold - goldCost),
    });
    showToast(`Demo: ${step.title} executado e equipado em ${step.targetHuntName}!`);
  };

  const handleAdviceAction = async (item: ActionableAdvice) => {
    const payload = item.actionPayload;
    if (!payload) return;

    if (payload.kind === "execute-upgrade" && payload.upgradeStep) {
      await handleExecuteUpgrade(payload.upgradeStep);
      return;
    }
    if (payload.kind === "equip-hunt" && payload.huntId) {
      const target =
        analyses.find((a) => a.hunt.id === payload.huntId) ??
        (HUNT_MAP.has(payload.huntId)
          ? analyzeSingleHunt(HUNT_MAP.get(payload.huntId)!, player, goal, benchPolicy, analyses)
          : null);
      if (target) await handleEquipAndGo(target);
      return;
    }
    if (payload.kind === "equip-team" && payload.huntId) {
      const target =
        analyses.find((a) => a.hunt.id === payload.huntId) ??
        (HUNT_MAP.has(payload.huntId)
          ? analyzeSingleHunt(HUNT_MAP.get(payload.huntId)!, player, goal, benchPolicy, analyses)
          : null);
      if (target) await handleEquipTeamOnly(target);
      return;
    }
    if (payload.kind === "apply-moves" && payload.huntId) {
      const target = analyses.find((a) => a.hunt.id === payload.huntId) ?? analyses[0];
      if (target) await handleApplyMoves(target);
      return;
    }
    if (payload.kind === "apply-potions") {
      // Matches advisor.ts which evaluates potions against analyses[0] (bestHunt)!
      await handleApplyPotions(analyses[0] ?? activeAnalysis);
      return;
    }
    if (payload.kind === "evolve-mon" && typeof payload.monUid === "number" && payload.toSpeciesId) {
      if (player.source === "live" && inExt) {
        const res = await sendLiveCommand({
          kind: "execute-upgrade",
          uid: payload.monUid,
          evolveChain: [payload.toSpeciesId],
        });
        showToast(res.message, res.ok);
        return;
      }
      const nextSp = payload.toSpeciesId;
      const updateList = (list: PokeMon[]) =>
        list.map((m) =>
          m.uid === payload.monUid ? { ...m, sp: nextSp, gb: undefined, og: undefined, gr: undefined } : m
        );
      setPlayer({ ...player, party: updateList(player.party), box: updateList(player.box) });
      showToast(`Demo: evoluído para ${getSpecies(nextSp).name}!`);
      return;
    }
    if (payload.kind === "fuse-mon" && typeof payload.monUid === "number" && typeof payload.copyUid === "number") {
      if (player.source === "live" && inExt) {
        const res = await sendLiveCommand({
          kind: "execute-upgrade",
          uid: payload.monUid,
          fuseCopyUid: payload.copyUid,
        });
        showToast(res.message, res.ok);
        return;
      }
      const bump = (list: PokeMon[]) =>
        list
          .filter((m) => m.uid !== payload.copyUid)
          .map((m) => (m.uid === payload.monUid ? { ...m, fu: (m.fu ?? 0) + 1 } : m));
      setPlayer({ ...player, party: bump(player.party), box: bump(player.box) });
      showToast("Demo: fusão aplicada!");
      return;
    }
    if (payload.kind === "open-progress") {
      setTab("progress");
    } else if (payload.huntId) {
      setSelectedHuntId(payload.huntId);
      setTab("hunts");
    } else if (payload.monUid) {
      setSelectedMonUid(payload.monUid);
      setTab("roster");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Single-Row Sticky 56px Header (Never wraps or overlaps at 1080px!) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-4">
          {/* Left: Brand */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="hidden leading-tight sm:block">
              <div className="flex items-center gap-1.5 text-xs font-extrabold tracking-tight text-slate-950">
                <span>PokéHunt</span>
                {trainerLevelUpBadge && (
                  <span className="rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-extrabold text-emerald-700">
                    ↑ Nv {trainerLevelUpBadge.toLv}!
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <span>
                  {player.trainerName} · Nv {player.trainerLevel}
                </span>
                {player.trainerXpPct !== undefined && (
                  <span
                    title={`XP do Treinador: ${player.trainerXpPct}% para o Nv ${player.trainerLevel + 1}`}
                    className="inline-flex items-center gap-1 text-[9px] font-bold text-blue-600"
                  >
                    <span className="inline-block h-1.5 w-8 overflow-hidden rounded-full bg-slate-200">
                      <span
                        className="block h-full rounded-full bg-blue-500 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, player.trainerXpPct))}%` }}
                      />
                    </span>
                    {Math.floor(player.trainerXpPct)}%
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Center: 6 Compact Tabs (fits cleanly at 560px dock mode without clipping Simulador!) */}
          <nav className="flex items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-100 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { id: "hunts" as const, label: "Caçada", icon: <Compass className="h-3.5 w-3.5" /> },
              { id: "roster" as const, label: "Pokémon", icon: <Users className="h-3.5 w-3.5" /> },
              { id: "meta" as const, label: "Meta", icon: <Trophy className="h-3.5 w-3.5" /> },
              { id: "progress" as const, label: "Progresso", icon: <Award className="h-3.5 w-3.5" /> },
              { id: "advisor" as const, label: "Plano", icon: <Lightbulb className="h-3.5 w-3.5" />, badge: highAdviceCount },
              { id: "simulator" as const, label: "Simulador", icon: <FlaskConical className="h-3.5 w-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                title={t.label}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition sm:px-2.5 ${
                  tab === t.id
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.icon}
                <span className={tab === t.id ? "inline" : "hidden sm:inline"}>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Right: Compact Live Pill + Dock Toggle + Integrated Close */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => setConnectOpen(true)}
              title="Conectar ao jogo / Importar ou Exportar JSON"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                player.source === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  player.source === "live"
                    ? "bg-emerald-500"
                    : player.source === "import"
                      ? "bg-blue-500"
                      : "bg-amber-400"
                }`}
              />
              {!inExt && <Plug className="h-3 w-3" />}
              <span className="hidden md:inline">
                {player.source === "live" ? "Ao vivo" : player.source === "import" ? "JSON" : "Demo"}
              </span>
            </button>

            {inExt && (
              <>
                <button
                  onClick={() => sendLiveCommand({ kind: "toggle-dock" })}
                  title={docked ? "Expandir painel (1080px)" : "Modo Dock lateral (560px — ver jogo ao vivo)"}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  {docked ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => sendLiveCommand({ kind: "close-drawer" })}
                  title="Fechar Analisador (Esc)"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Auto-Update Banner (when a newer release is published on GitHub Pages) */}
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
              {updateInfo.actionUrl && (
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

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-3 py-5 sm:px-4">
        {tab === "hunts" && (
          <HuntView
            player={player}
            analyses={analyses}
            activeAnalysis={activeAnalysis}
            hyperPlan={hyperPlan}
            recentLevelUps={recentLevelUps}
            onSelectHunt={(id) => setSelectedHuntId(id)}
            goal={goal}
            onGoalChange={setGoal}
            benchPolicy={benchPolicy}
            onBenchPolicyChange={setBenchPolicy}
            showAllHunts={showAllHunts}
            onToggleShowAll={setShowAllHunts}
            onEquipAndGo={handleEquipAndGo}
            onEquipTeamOnly={handleEquipTeamOnly}
            onApplyMoves={handleApplyMoves}
            onApplyAutoSwitch={handleApplyAutoSwitch}
            onApplyPotions={handleApplyPotions}
            onOpenPlanTab={() => setTab("advisor")}
          />
        )}

        {tab === "roster" && (
          <RosterView
            roster={roster}
            trainerLevel={player.trainerLevel}
            recentLevelUps={recentLevelUps}
            selectedMonUid={selectedMonUid}
            onSelectMon={setSelectedMonUid}
            onOpenHunt={(huntId) => {
              setSelectedHuntId(huntId);
              setTab("hunts");
            }}
            onSimulateMon={(uid) => {
              setSelectedMonUid(uid);
              setTab("simulator");
            }}
          />
        )}

        {tab === "meta" && (
          <MetaRankingView
            player={player}
            liveMeta={liveMeta}
            inExt={inExt}
            onFetchPlacar={handleFetchPlacar}
            onFetchBoards={handleFetchBoards}
            onFetchMarketQuotes={handleFetchMarketQuotes}
            onEquipCounterTeam={handleEquipGymTeam}
            onSelectHunt={(huntId) => {
              setSelectedHuntId(huntId);
              setTab("hunts");
            }}
          />
        )}

        {tab === "progress" && (
          <ProgressView
            player={player}
            onEquipGymTeam={handleEquipGymTeam}
            onPokeOp={handlePokeOp}
          />
        )}

        {tab === "advisor" && (
          <AdvisorView
            player={player}
            analyses={analyses}
            advice={advice}
            hyperPlan={hyperPlan}
            onAction={handleAdviceAction}
            onExecuteUpgrade={handleExecuteUpgrade}
            onSelectHunt={(huntId) => {
              setSelectedHuntId(huntId);
              setTab("hunts");
            }}
            onOpenPokemon={(uid) => {
              setSelectedMonUid(uid);
              setTab("roster");
            }}
            onSimulateMon={(uid, huntId) => {
              setSelectedMonUid(uid);
              if (huntId) setSelectedHuntId(huntId);
              setTab("simulator");
            }}
          />
        )}

        {tab === "simulator" && (
          <SimulatorView
            player={player}
            benchPolicy={benchPolicy}
            initialMonUid={selectedMonUid}
            initialHuntId={selectedHuntId ?? analyses[0]?.hunt.id ?? null}
          />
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

      <ConnectModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        player={player}
        inExt={inExt}
        updateInfo={updateInfo}
        onCheckUpdates={handleManualUpdateCheck}
        onImportState={(st) => {
          setPlayer(st);
          setSelectedHuntId(null);
          setSelectedMonUid(null);
          showToast("Snapshot importado com sucesso!");
        }}
        onResetDemo={() => {
          setPlayer(DEMO_PLAYER_STATE);
          setSelectedHuntId(null);
          setSelectedMonUid(null);
          showToast("Conta Demo restaurada.");
        }}
        onResumeLive={() => {
          setPlayer((prev) => ({ ...prev, source: "demo" }));
          setSelectedHuntId(null);
          setSelectedMonUid(null);
          sendLiveCommand({ kind: "request-snapshot" });
          showToast("Reconectando à conta ao vivo...");
        }}
      />
    </div>
  );
}

export default App;
