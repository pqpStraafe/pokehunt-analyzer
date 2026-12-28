import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Clock,
  Flame,
  HeartPulse,
  Lock,
  Moon,
  Repeat,
  Search,
  ShieldCheck,
  Sparkles,
  Swords,
  Unlock,
  Zap,
} from "lucide-react";
import { evaluateBalls } from "../engine/ballAdvisor";
import {
  HUNT_MAP,
  SPECIES_MAP,
  TYPE_PT,
  calcPokehuntForce,
  effectiveLevelOf,
  formatMonLabel,
  getSpriteUrl,
  tierOf,
  xpProgressOf,
} from "../engine/pokehuntMath";
import { POTION_META, evaluatePotions } from "../engine/progression";
import type {
  BallRule,
  BenchPolicy,
  HuntAnalysis,
  HyperXpPlan,
  LiveLevelUpInfo,
  OptimizeGoal,
  PlayerState,
  PokeMon,
} from "../engine/types";
import {
  formatDec,
  formatInt,
  formatPct,
  formatXpCompact,
  getTypeTheme,
} from "../utils/format";
import { TypeWatermark } from "./TypeWatermark";

interface Props {
  player: PlayerState;
  analyses: HuntAnalysis[];
  autoBestAnalysis?: HuntAnalysis | null;
  activeAnalysis: HuntAnalysis | null;
  hyperPlan: HyperXpPlan;
  recentLevelUps?: Record<number, LiveLevelUpInfo>;
  docked?: boolean;
  sessionHistory?: { at: number; xph: number }[];
  pinnedLeadUid?: number | null;
  onPinLead?: (uid: number | null) => void;
  onSelectHunt: (huntId: string) => void;
  goal: OptimizeGoal;
  onGoalChange: (goal: OptimizeGoal) => void;
  benchPolicy: BenchPolicy;
  onBenchPolicyChange: (policy: BenchPolicy) => void;
  showAllHunts: boolean;
  onToggleShowAll: (show: boolean) => void;
  onEquipAndGo: (analysis: HuntAnalysis) => void;
  onEquipTeamOnly: (analysis: HuntAnalysis) => void;
  onApplyMoves: (analysis: HuntAnalysis) => void;
  onApplyAutoSwitch: (analysis: HuntAnalysis) => void;
  onApplyPotions: (analysis?: HuntAnalysis | null) => void;
  onApplyBolas: (rules: BallRule[], label?: string) => Promise<void> | void;
  onSetOfflineHunt: (huntId: string) => Promise<void> | void;
  onOpenPlanTab: () => void;
}

const GOAL_LABELS: { id: OptimizeGoal; label: string }[] = [
  { id: "trainer_xp", label: "XP Treinador" },
  { id: "pokemon_xp", label: "XP Pokémon" },
  { id: "kills", label: "Abates/h" },
  { id: "safe", label: "Mais Segura" },
];

const MOOD_LABELS: Record<string, string> = {
  all: "Todos os climas",
  base: "Padrão",
  folhas: "Outono",
  noite: "Noite",
  chuva: "Chuva",
  neve: "Neve",
  nevoa: "Névoa",
  areia: "Tempestade de Areia",
  aurora: "Amanhecer",
  funda: "Fundo",
};

function formatEtaMinutes(mins: number): string {
  if (mins < 60) return `~${Math.max(1, Math.round(mins))}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h >= 24) return `~${Math.round(h / 24)}d`;
  return m > 0 ? `~${h}h ${m}m` : `~${h}h`;
}

const MiniSparkline: React.FC<{ points: { at: number; xph: number }[] }> = ({ points }) => {
  if (points.length < 2) return null;
  const vals = points.map((p) => p.xph);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1, max - min);
  const coords = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * 56 + 2;
      const y = 16 - ((v - min) / span) * 12;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const trendUp = vals[vals.length - 1] >= vals[0];
  return (
    <svg
      width="60"
      height="18"
      viewBox="0 0 60 18"
      aria-label="Tendência de XP/h na sessão"
      className="shrink-0"
    >
      <polyline
        fill="none"
        stroke={trendUp ? "#059669" : "#d97706"}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
};

export const HuntView: React.FC<Props> = ({
  player,
  analyses,
  autoBestAnalysis = null,
  activeAnalysis,
  hyperPlan,
  recentLevelUps = {},
  docked = false,
  sessionHistory = [],
  pinnedLeadUid = null,
  onPinLead,
  onSelectHunt,
  goal,
  onGoalChange,
  benchPolicy,
  onBenchPolicyChange,
  showAllHunts,
  onToggleShowAll,
  onEquipAndGo,
  onEquipTeamOnly,
  onApplyMoves,
  onApplyAutoSwitch,
  onApplyPotions,
  onApplyBolas,
  onSetOfflineHunt,
  onOpenPlanTab,
}) => {
  const [browsingList, setBrowsingList] = useState(false);
  const [search, setSearch] = useState("");
  const [moodFilter, setMoodFilter] = useState("all");
  const [listLimit, setListLimit] = useState(80);
  const [footerTab, setFooterTab] = useState<"moves" | "potions" | "bolas" | "spawns">("moves");
  const [confirmBallPresetId, setConfirmBallPresetId] = useState<string | null>(null);
  const [busyBalls, setBusyBalls] = useState(false);
  const [busyOffline, setBusyOffline] = useState(false);

  const potionAudit = useMemo(
    () => evaluatePotions(player, activeAnalysis),
    [player, activeAnalysis]
  );

  const ballAudit = useMemo(
    () => evaluateBalls(player, activeAnalysis),
    [player, activeAnalysis]
  );

  // F5 live overlay: read real-time XP/HP/lv from `player` even when `activeAnalysis` comes from `simPlayer`
  const liveMonByUid = useMemo(() => {
    const map = new Map<number, PokeMon>();
    for (const m of player.party) map.set(m.uid, m);
    for (const m of player.box) map.set(m.uid, m);
    return map;
  }, [player.party, player.box]);

  // Lead Lock selector options: party first, then strongest box Pokémon (grouped cleanly!)
  const leadPickerOptions = useMemo(() => {
    const scoreOf = (m: PokeMon) => calcPokehuntForce(m, undefined, undefined, player.trainerLevel);
    const partyList = [...player.party].sort((a, b) => scoreOf(b) - scoreOf(a));
    // Deduplicate identical weak box copies by species+lv+tier to keep dropdown clean, always keeping top 60
    const boxSorted = [...player.box].sort((a, b) => scoreOf(b) - scoreOf(a));
    const bestBox: PokeMon[] = [];
    const seenBoxKey = new Set<string>();
    for (const m of boxSorted) {
      const key = `${m.sp}:${m.lv}:${tierOf(m)}:${m.fu ?? 0}:${m.sh ? 1 : 0}`;
      if (m.uid !== pinnedLeadUid && seenBoxKey.has(key)) continue;
      seenBoxKey.add(key);
      bestBox.push(m);
      if (bestBox.length >= 60) break;
    }
    if (
      pinnedLeadUid != null &&
      !partyList.some((m) => m.uid === pinnedLeadUid) &&
      !bestBox.some((m) => m.uid === pinnedLeadUid)
    ) {
      const found = player.box.find((m) => m.uid === pinnedLeadUid);
      if (found) bestBox.unshift(found);
    }
    const activeMon =
      player.activeUid != null
        ? player.party.find((m) => m.uid === player.activeUid) ?? player.party[0] ?? null
        : player.party[0] ?? null;
    return { partyList, bestBox, activeMon };
  }, [player.party, player.box, player.activeUid, player.trainerLevel, pinnedLeadUid]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analyses.filter((a) => {
      if (moodFilter === "base" && a.hunt.mood !== null) return false;
      if (moodFilter !== "all" && moodFilter !== "base" && a.hunt.mood !== moodFilter)
        return false;
      if (!q) return true;
      return (
        a.hunt.name.toLowerCase().includes(q) ||
        a.leadSpecies.name.toLowerCase().includes(q) ||
        a.hunt.spawns.some(
          (s) => s.sp.includes(q) || (SPECIES_MAP.get(s.sp)?.name.toLowerCase().includes(q) ?? false)
        )
      );
    });
  }, [analyses, search, moodFilter]);

  if (!activeAnalysis) {
    const hasAnyMons = player.party.length + player.box.length > 0;
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        {hasAnyMons ? (
          <div className="space-y-3">
            <p className="text-sm font-medium">
              Nenhuma caçada encontrada na faixa padrão do seu nível (Nv {player.trainerLevel}).
            </p>
            <button
              onClick={() => onToggleShowAll(true)}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              Mostrar todas as 239 caçadas
            </button>
          </div>
        ) : (
          "Nenhum Pokémon disponível para analisar caçadas."
        )}
      </div>
    );
  }

  // HUNT LIST VIEW ("Ver as outras caçadas")
  if (browsingList) {
    const metricOf = (a: HuntAnalysis) =>
      goal === "pokemon_xp"
        ? a.pokemonXpPerHour
        : goal === "kills"
          ? a.killsPerHour
          : a.trainerXpPerHour;
    const bestMetric = Math.max(0, ...analyses.map(metricOf));
    const shown = filteredList.slice(0, listLimit);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setBrowsingList(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar para {activeAnalysis.hunt.name}
            </button>
            <h2 className="text-lg font-bold text-slate-900">
              Todas as caçadas ({filteredList.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setListLimit(80);
                }}
                placeholder="Buscar rota, Pokémon..."
                className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={moodFilter}
              onChange={(e) => {
                setMoodFilter(e.target.value);
                setListLimit(80);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 outline-none focus:border-blue-500"
            >
              {Object.entries(MOOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={showAllHunts}
                onChange={(e) => onToggleShowAll(e.target.checked)}
                className="accent-blue-600"
              />
              Mostrar todas (239)
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Ordenar por:
          </span>
          {GOAL_LABELS.map((g) => (
            <button
              key={g.id}
              onClick={() => onGoalChange(g.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                goal === g.id
                  ? "bg-blue-600 text-white"
                  : "bg-slate-200/70 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Caçada</th>
                  <th className="px-4 py-3">Nível</th>
                  <th className="px-4 py-3">Melhor em campo</th>
                  <th className="px-4 py-3 text-right">
                    {goal === "pokemon_xp" ? "XP/h Pokémon" : "XP/h Treinador"}
                  </th>
                  <th className="px-4 py-3 text-right">Abates/h</th>
                  <th className="px-4 py-3 text-center">Risco</th>
                  <th className="px-4 py-3 text-right">vs #1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">
                      Nenhuma caçada encontrada para esse filtro.
                    </td>
                  </tr>
                ) : (
                  shown.map((item, idx) => {
                    const pctOfBest =
                      bestMetric > 0
                        ? Math.min(100, Math.round((metricOf(item) / bestMetric) * 100))
                        : 0;
                    const isCurrent = item.hunt.id === player.currentHuntId;
                    const isSelected = item.hunt.id === activeAnalysis.hunt.id;
                    return (
                      <tr
                        key={item.hunt.id}
                        onClick={() => {
                          onSelectHunt(item.hunt.id);
                          setBrowsingList(false);
                        }}
                        className={`cursor-pointer transition hover:bg-blue-50/60 ${
                          isSelected ? "bg-blue-50/40" : ""
                        }`}
                      >
                        <td className="px-4 py-3 font-semibold text-slate-400">
                          {idx === 0 ? (
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-700">
                              1
                            </span>
                          ) : (
                            idx + 1
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">{item.hunt.name}</span>
                            {isCurrent && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Atual
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            Bandos de {item.hunt.juntos[0]}
                            {item.hunt.juntos[1] !== item.hunt.juntos[0]
                              ? `–${item.hunt.juntos[1]}`
                              : ""}{" "}
                            ·{" "}
                            {item.hunt.spawns
                              .slice(0, 4)
                              .map((s) => SPECIES_MAP.get(s.sp)?.name ?? s.sp)
                              .join(", ")}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                          <span className="font-semibold">{item.hunt.listLv}</span>
                          {item.hunt.listLv !== item.hunt.calcLv && (
                            <span className="ml-1 text-xs text-slate-400">
                              (calc {item.hunt.calcLv})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <img
                              src={getSpriteUrl(item.lead.sp, item.lead.sh)}
                              alt={item.leadSpecies.name}
                              className="pixel-sprite h-8 w-8 object-contain"
                            />
                            <div>
                              <div className="font-semibold text-slate-800">
                                {item.leadSpecies.name}
                              </div>
                              <div className="text-xs text-slate-500">
                                Nv {item.lead.lv} · {item.leadTier}
                                {item.benchTotalUpliftPct > 0
                                  ? ` · +${item.benchTotalUpliftPct}% banco`
                                  : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">
                          ≈{" "}
                          {formatXpCompact(
                            goal === "pokemon_xp" ? item.pokemonXpPerHour : item.trainerXpPerHour
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-slate-700">
                          {formatInt(item.killsPerHour)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              item.risk === "baixo"
                                ? "bg-emerald-100 text-emerald-700"
                                : item.risk === "médio"
                                  ? "bg-amber-100 text-amber-700"
                                  : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {item.risk}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`text-xs font-bold ${
                              pctOfBest >= 98
                                ? "text-emerald-600"
                                : pctOfBest >= 80
                                  ? "text-blue-600"
                                  : "text-slate-500"
                            }`}
                          >
                            {pctOfBest}%
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredList.length > shown.length && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              <span>
                Mostrando {shown.length} de {filteredList.length} caçadas
              </span>
              <button
                onClick={() => setListLimit((l) => l + 80)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-bold text-slate-800 hover:bg-slate-50"
              >
                Carregar mais (+80)
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // MAIN HERO HUNT VIEW
  const { hunt, lead, leadSpecies, leadTier, bench, forecast, teamDiff, moveRecommendations } =
    activeAnalysis;
  const liveLead = liveMonByUid.get(lead.uid) ?? lead;
  const leadTheme = getTypeTheme(leadSpecies.types[0]);

  const deltaText =
    activeAnalysis.levelDelta === 0
      ? "no seu nível"
      : activeAnalysis.levelDelta < 0
        ? `${Math.abs(activeAnalysis.levelDelta)} abaixo do seu`
        : `${activeAnalysis.levelDelta} acima do seu`;

  const packText =
    hunt.juntos[0] === hunt.juntos[1]
      ? `Bandos de ${hunt.juntos[0]}`
      : `Bandos de ${hunt.juntos[0]} a ${hunt.juntos[1]}`;

  const currentHuntName = player.currentHuntId
    ? HUNT_MAP.get(player.currentHuntId)?.name ?? player.currentHuntId
    : "nenhuma caçada";

  const formatMonDiff = (m: typeof lead) => {
    const sp = SPECIES_MAP.get(m.sp)?.name ?? m.sp;
    const t = tierOf(m);
    const sameSpeciesCount = [...teamDiff.entering, ...teamDiff.leaving].filter(
      (x) => x.sp === m.sp
    ).length;
    return sameSpeciesCount > 1 ? `${sp} Nv ${m.lv} ${t}` : sp;
  };

  // F8B: Always report lead swap even when entering/leaving are also non-empty!
  const diffSentence = (() => {
    if (teamDiff.sameTeam && teamDiff.sameLead) {
      return `Seu time já está exatamente assim. Você está em ${currentHuntName}.`;
    }
    const parts: string[] = [];
    if (teamDiff.entering.length > 0)
      parts.push(`Entram ${teamDiff.entering.map(formatMonDiff).join(" e ")}`);
    if (teamDiff.leaving.length > 0)
      parts.push(`saem ${teamDiff.leaving.map(formatMonDiff).join(" e ")}`);
    if (!teamDiff.sameLead) parts.push(`${leadSpecies.name} entra em campo`);
    return `${parts.join(" · ")}. Você está em ${currentHuntName}.`;
  })();

  const sess = player.liveSession;
  const sessMins = sess ? Math.max(1, Math.round(sess.elapsedMs / 60_000)) : 0;

  // P2: ETA to next trainer level (uses live trainer XP/h if available, else projected)
  const trainerEtaMins = (() => {
    if (
      typeof player.trainerXp !== "number" ||
      typeof player.trainerXpNeeded !== "number" ||
      player.trainerXpNeeded <= player.trainerXp
    ) {
      return null;
    }
    const rate =
      sess && sess.isTrainerXp !== false && sess.trainerXpPerHour > 0
        ? sess.trainerXpPerHour
        : activeAnalysis.trainerXpPerHour;
    if (rate <= 0) return null;
    return ((player.trainerXpNeeded - player.trainerXp) / rate) * 60;
  })();

  const formatLvLabel = (mon: PokeMon) => {
    const eff = effectiveLevelOf(mon, player.trainerLevel);
    return eff < mon.lv ? `Nv ${eff} (real ${mon.lv})` : `Nv ${mon.lv}`;
  };

  const leadXp = xpProgressOf(liveLead);
  const leadUp = recentLevelUps[liveLead.uid];

  // P2 Dock mode: avoid duplicating the live party strip when the recommended team IS already equipped!
  const showLivePartyStrip =
    player.party.length > 0 &&
    !(docked && teamDiff.sameTeam) &&
    (!teamDiff.sameTeam ||
      player.party.some(
        (m) => m.lv < Math.min(100, player.trainerLevel) || Boolean(recentLevelUps[m.uid])
      ));

  const bestHunt = analyses[0];
  const offlineTarget = bestHunt ?? activeAnalysis;
  const offlineMismatch =
    offlineTarget && player.offlineHuntId !== offlineTarget.hunt.id;
  const offlineCurrentName = player.offlineHuntId
    ? HUNT_MAP.get(player.offlineHuntId)?.name ?? player.offlineHuntId
    : "nenhuma";

  const handleApplyBallPreset = async (preset: (typeof ballAudit.presets)[number]) => {
    if (busyBalls) return;
    if (preset.activatesPaidBalls && confirmBallPresetId !== preset.id) {
      setConfirmBallPresetId(preset.id);
      return;
    }
    setConfirmBallPresetId(null);
    setBusyBalls(true);
    try {
      await onApplyBolas(preset.rules, preset.label);
    } finally {
      setBusyBalls(false);
    }
  };

  const renderActionBar = (promoted = false) => (
    <div
      className={`flex flex-wrap items-center gap-2 ${
        promoted
          ? "mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3"
          : "mt-5 border-t border-slate-100 pt-4"
      }`}
    >
      <button
        onClick={() => onEquipAndGo(activeAnalysis)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 active:scale-[0.99]"
      >
        <Flame className="h-3.5 w-3.5" />
        Equipar e ir pra lá
      </button>

      <button
        onClick={() => onEquipTeamOnly(activeAnalysis)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50 active:scale-[0.99]"
      >
        Só trocar o time
      </button>

      <button
        onClick={() => onApplyAutoSwitch(activeAnalysis)}
        title="Envia regra de Auto-Switch (troca para o reserva mais forte se HP ≤ 28%)"
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
      >
        <Repeat className="h-3.5 w-3.5 text-indigo-600" />
        Auto-Switch
      </button>

      {potionAudit.needsAdjustment && (
        <button
          onClick={() => onApplyPotions(activeAnalysis)}
          title={potionAudit.recommendedSummary}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold text-white shadow-xs transition ${
            potionAudit.status === "critico"
              ? "bg-rose-600 hover:bg-rose-700"
              : "bg-amber-600 hover:bg-amber-700"
          }`}
        >
          <HeartPulse className="h-3.5 w-3.5" />
          Poções ({potionAudit.issues.length || 1})
        </button>
      )}

      {ballAudit.status === "critico" && (
        <button
          onClick={() => setFooterTab("bolas")}
          title="Ver alertas críticos na barra de Pokébolas"
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700"
        >
          <CircleDot className="h-3.5 w-3.5" />
          Pokébolas ({ballAudit.issues.length})
        </button>
      )}

      {/* F8B: Clean full-width wrap on narrow 560px dock instead of squished 1-word column */}
      <p className="basis-full text-xs leading-snug text-slate-600 sm:basis-auto sm:min-w-[220px] sm:flex-1">
        {diffSentence}
      </p>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* P2: LIVE SESSION REALITY CHECK & TELEMETRY DASHBOARD */}
      {sess && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-2xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
              <Activity className="h-3.5 w-3.5 text-emerald-600" />
              Sessão ({sessMins}m)
            </span>

            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span>
                {sess.isTrainerXp === false ? "Real (Poke):" : "Real:"}{" "}
                <strong className="text-slate-950">
                  {formatXpCompact(sess.trainerXpPerHour)}/h
                </strong>
              </span>
              <MiniSparkline points={sessionHistory} />
            </span>

            {hunt.id === player.currentHuntId &&
              teamDiff.sameTeam &&
              teamDiff.sameLead &&
              sess.trainerXpPerHour > 0 &&
              sess.elapsedMs >= 180_000 &&
              (() => {
                const expected =
                  sess.isTrainerXp === false
                    ? activeAnalysis.pokemonXpPerHour
                    : activeAnalysis.trainerXpPerHour;
                if (expected <= 0) return null;
                const delta = Math.round(((sess.trainerXpPerHour - expected) / expected) * 100);
                const good = Math.abs(delta) <= 15;
                return (
                  <span
                    title={
                      player.xphTabelaRatio
                        ? `Escala da conta vs tabela oficial: ${formatDec(player.xphTabelaRatio, 2)}×`
                        : "Diferença entre a medição real e o simulador"
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                      good ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    vs modelo: {delta >= 0 ? "+" : ""}
                    {delta}%
                  </span>
                );
              })()}

            <span
              className={
                sess.profitPerHour < 0
                  ? "font-bold text-rose-600"
                  : "font-bold text-emerald-700"
              }
            >
              Lucro: {sess.profitPerHour >= 0 ? "+" : ""}
              {formatXpCompact(sess.profitPerHour)} PG/h
            </span>

            {(sess.oakPerHour !== undefined || sess.spendPerHour !== undefined) && (
              <span className="text-[11px] text-slate-500">
                (Oak +{formatXpCompact(sess.oakPerHour ?? 0)}/h − Gasto{" "}
                {formatXpCompact(sess.spendPerHour ?? 0)}/h)
              </span>
            )}

            <span className="text-slate-600">
              Abates: <strong>{formatInt(sess.kills)}</strong>
              {sess.shiny > 0 && (
                <span className="ml-1 font-extrabold text-amber-600">· ✦{sess.shiny}</span>
              )}
            </span>

            {sess.throws > 0 && sess.catchRatePct !== undefined && (
              <span className="text-slate-600">
                Captura: <strong>{sess.catchRatePct}%</strong> ({sess.caught}/{sess.throws})
              </span>
            )}

            <span className={sess.faints > 0 ? "font-bold text-rose-600" : "text-slate-600"}>
              Desmaios: <strong>{sess.faints}</strong>
            </span>

            {trainerEtaMins !== null && (
              <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-bold text-blue-700">
                <Clock className="h-3 w-3" />
                Nv {player.trainerLevel + 1} em {formatEtaMinutes(trainerEtaMins)}
              </span>
            )}
          </div>

          {(sess.faints > 0 || sess.profitPerHour < 0) && (
            <button
              onClick={() => {
                if (sess.profitPerHour < 0) setFooterTab("bolas");
                else onOpenPlanTab();
              }}
              className="rounded-md bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
            >
              {sess.profitPerHour < 0 ? "Auditar Pokébolas →" : "Corrigir desmaios →"}
            </button>
          )}
        </div>
      )}

      {/* LIVE EQUIPPED PARTY LEVEL & XP STRIP */}
      {showLivePartyStrip && (
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-extrabold uppercase tracking-wide text-slate-500">
              Time equipado ao vivo ({player.party.length}/6)
            </span>
            <span className="font-semibold text-slate-400">
              Teto atual: Nv {Math.min(100, player.trainerLevel)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {player.party.map((mon) => {
              const isLeadNow = mon.uid === player.activeUid;
              const xpInfo = xpProgressOf(mon);
              const up = recentLevelUps[mon.uid];
              const atCap = mon.lv >= Math.min(100, player.trainerLevel);
              return (
                <div
                  key={mon.uid}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition ${
                    up
                      ? "border-emerald-400 bg-emerald-50/70 ring-1 ring-emerald-300"
                      : isLeadNow
                        ? "border-blue-200 bg-blue-50/40"
                        : "border-slate-100 bg-slate-50/70"
                  }`}
                >
                  <img
                    src={getSpriteUrl(mon.sp, mon.sh)}
                    alt={formatMonLabel(mon)}
                    className="pixel-sprite h-8 w-8 shrink-0 object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-bold text-slate-900">
                        {formatMonLabel(mon)}
                      </span>
                      {up ? (
                        <span className="shrink-0 rounded bg-emerald-600 px-1 py-0.5 text-[9px] font-extrabold text-white">
                          ↑{up.toLv}
                        </span>
                      ) : isLeadNow ? (
                        <span className="shrink-0 rounded bg-blue-100 px-1 py-0.5 text-[9px] font-bold text-blue-700">
                          Campo
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600">
                      <span>{formatLvLabel(mon)}</span>
                      <span className="text-[9px] text-slate-400">
                        {atCap ? "teto" : xpInfo ? `${Math.floor(xpInfo.pct)}%` : ""}
                      </span>
                    </div>
                    {xpInfo && !atCap && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            up ? "bg-emerald-500" : "bg-blue-500"
                          }`}
                          style={{ width: `${xpInfo.pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* P5: OFFLINE HUNT 1-CLICK SYNC BANNER */}
      {offlineMismatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3.5 py-2 text-xs text-indigo-950">
          <div className="flex items-center gap-2">
            <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span>
              <strong>Caçada Offline:</strong> hoje em <strong>{offlineCurrentName}</strong> →
              melhor p/ AFK é <strong>{offlineTarget.hunt.name}</strong> (≈{" "}
              {formatXpCompact(offlineTarget.trainerXpPerHour)}/h).
            </span>
          </div>
          <button
            disabled={busyOffline}
            onClick={async () => {
              setBusyOffline(true);
              try {
                await onSetOfflineHunt(offlineTarget.hunt.id);
              } finally {
                setBusyOffline(false);
              }
            }}
            className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {busyOffline ? "Sincronizando..." : "Sincronizar Caçada Offline"}
          </button>
        </div>
      )}

      {/* MAIN HERO WHITE CONTAINER CARD */}
      <section
        className={`rounded-2xl border border-slate-200/90 bg-white shadow-xs ${
          docked ? "p-4" : "p-5 sm:p-6"
        }`}
      >
        {/* Top Row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className={`font-extrabold tracking-tight text-slate-950 ${
                  docked ? "text-xl" : "text-2xl sm:text-3xl"
                }`}
              >
                {hunt.name}
              </h1>
              {forecast.isBestNow && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                  <Sparkles className="h-3 w-3" />
                  Melhor agora
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                ⚔ {formatInt(activeAnalysis.teamForce)} força
              </span>
              {activeAnalysis.weaknessSummary.isSuperEffective ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                  ⚡ 2× Super Efetivo (
                  {TYPE_PT[activeAnalysis.weaknessSummary.leadBestMoveType] ??
                    activeAnalysis.weaknessSummary.leadBestMoveType}
                  )
                </span>
              ) : activeAnalysis.weaknessSummary.isPartialSuperEffective ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                  ⚡ Parcial {formatDec(activeAnalysis.weaknessSummary.leadBestMult)}× (
                  {TYPE_PT[activeAnalysis.weaknessSummary.leadBestMoveType] ??
                    activeAnalysis.weaknessSummary.leadBestMoveType}
                  )
                </span>
              ) : activeAnalysis.weaknessSummary.leadBestMult < 0.9 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800">
                  ⚠️ Resistido ({formatDec(activeAnalysis.weaknessSummary.leadBestMult)}×)
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Nível {hunt.listLv} na lista do jogo, {hunt.calcLv} nas contas dele, {deltaText}.{" "}
              {packText}, do nível {activeAnalysis.wildLevelRange[0]} ao{" "}
              {activeAnalysis.wildLevelRange[1]}.
            </p>
            {activeAnalysis.weaknessSummary.weakTypes.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-bold text-slate-500">Fraquezas da fase (2×):</span>
                {activeAnalysis.weaknessSummary.weakTypes.slice(0, 5).map((t) => {
                  const th = getTypeTheme(t);
                  return (
                    <span
                      key={t}
                      style={{ backgroundColor: th.badgeBg, color: th.badgeText }}
                      className="rounded-md px-2 py-0.5 font-extrabold"
                    >
                      {TYPE_PT[t] ?? t}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {GOAL_LABELS.map((g) => (
              <button
                key={g.id}
                onClick={() => onGoalChange(g.id)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                  goal === g.id
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {g.label}
              </button>
            ))}

            <button
              onClick={() =>
                onBenchPolicyChange(benchPolicy === "high_level" ? "max_xp" : "high_level")
              }
              title="Alterna entre banco de nível alto vs qualquer nível para máximo XP puro"
              className={`rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                benchPolicy === "high_level"
                  ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  : "border-blue-300 bg-blue-50 text-blue-700"
              }`}
            >
              {benchPolicy === "high_level" ? `Banco: Nv Alto ▾` : `Banco: Qualquer Nv (Máx XP) ▾`}
            </button>
          </div>
        </div>

        {/* Hunt Switcher + Lead Lock ("Caçar com Pokémon escolhido") Row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setBrowsingList(true)}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            Ver as outras caçadas ({analyses.length})
          </button>

          {/* Lead Lock Selector: analyze any Pokémon from Time or PC without having to equip it first! */}
          {onPinLead && (
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700">
                {pinnedLeadUid != null ? (
                  <Lock className="h-3.5 w-3.5 text-blue-600" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                )}
                <span className="text-[11px] font-semibold text-slate-500">Em campo:</span>
                <select
                  aria-label="Escolher Pokémon em campo para analisar"
                  value={pinnedLeadUid ?? "auto"}
                  onChange={(e) => {
                    const val = e.target.value;
                    onPinLead(val === "auto" ? null : Number(val));
                  }}
                  className="max-w-[190px] bg-transparent text-xs font-bold text-slate-900 outline-none"
                >
                  <option value="auto">Automático (Melhor da conta)</option>
                  {leadPickerOptions.partyList.length > 0 && (
                    <optgroup label="Seu Time atual">
                      {leadPickerOptions.partyList.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.uid === player.activeUid ? "★ " : ""}
                          {formatMonLabel(m)} · Nv {m.lv} {tierOf(m)}
                          {(m.fu ?? 0) > 0 ? ` +${m.fu}` : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {leadPickerOptions.bestBox.length > 0 && (
                    <optgroup label="Seu PC (não precisa equipar)">
                      {leadPickerOptions.bestBox.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {formatMonLabel(m)} · Nv {m.lv} {tierOf(m)}
                          {(m.fu ?? 0) > 0 ? ` +${m.fu}` : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              {leadPickerOptions.activeMon && pinnedLeadUid !== leadPickerOptions.activeMon.uid && (
                <button
                  onClick={() => onPinLead(leadPickerOptions.activeMon!.uid)}
                  title="Fixar o Pokémon que está em campo no jogo agora para ver a melhor caçada e banco pra ele"
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100"
                >
                  Testar meu titular ({formatMonLabel(leadPickerOptions.activeMon)})
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {player.currentHuntId &&
              HUNT_MAP.has(player.currentHuntId) &&
              !analyses.slice(0, 4).some((a) => a.hunt.id === player.currentHuntId) && (
                <button
                  onClick={() => onSelectHunt(player.currentHuntId!)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    hunt.id === player.currentHuntId
                      ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                      : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  📍 Minha caçada ({currentHuntName})
                </button>
              )}
            {analyses.slice(0, 4).map((item, i) => (
              <button
                key={item.hunt.id}
                onClick={() => onSelectHunt(item.hunt.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  item.hunt.id === hunt.id
                    ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                    : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                #{i + 1} {item.hunt.name}
              </button>
            ))}
          </div>
        </div>

        {/* Pinned Lead Active Banner */}
        {pinnedLeadUid != null && onPinLead && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs text-blue-950">
            <div className="flex flex-wrap items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span>
                <strong>Modo Pokémon Fixo:</strong> mostrando a melhor caçada e o melhor banco para{" "}
                <strong>
                  {formatMonLabel(liveLead)} ({formatLvLabel(liveLead)} · {leadTier})
                </strong>{" "}
                em campo.
                {autoBestAnalysis &&
                  autoBestAnalysis.lead.uid !== liveLead.uid &&
                  autoBestAnalysis.trainerXpPerHour > activeAnalysis.trainerXpPerHour * 1.03 && (
                    <span className="ml-1 text-blue-800">
                      (No Automático, <strong>{autoBestAnalysis.leadSpecies.name}</strong> em{" "}
                      <strong>{autoBestAnalysis.hunt.name}</strong> rende{" "}
                      <strong>≈ {formatXpCompact(autoBestAnalysis.trainerXpPerHour)}/h</strong>.)
                    </span>
                  )}
              </span>
            </div>
            <button
              onClick={() => onPinLead(null)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-blue-700 shadow-2xs ring-1 ring-blue-200 hover:bg-blue-100"
            >
              <Unlock className="h-3 w-3" />
              Voltar p/ Automático
            </button>
          </div>
        )}

        {/* F4: Danger Warning Banner (displays effective capped level!) */}
        {activeAnalysis.risk !== "baixo" && (
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              activeAnalysis.risk === "alto"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <span>
              ⚠️ Esta caçada está acima do nível de perigo do seu time ({leadSpecies.name}{" "}
              {formatLvLabel(liveLead)} vs caçada Nv {hunt.calcLv}) — risco{" "}
              <strong>{activeAnalysis.risk}</strong> de desmaios que derrubam sua XP/h real.
            </span>
            {!forecast.isBestNow && (
              <button
                onClick={() => onSelectHunt(forecast.bestNowHuntId)}
                className="shrink-0 rounded-md bg-white px-2.5 py-1 text-xs font-bold text-slate-900 shadow-2xs hover:bg-slate-50"
              >
                Ir para segura: {forecast.bestNowHuntName} →
              </button>
            )}
          </div>
        )}

        {/* "Até quando ficar" callout */}
        <div className="mt-4 border-l-[3px] border-blue-600 py-0.5 pl-4">
          <div className="text-xs font-semibold text-slate-600">Até quando ficar</div>
          <p className="mt-0.5 text-sm leading-relaxed text-slate-800">
            <strong className="font-bold text-slate-950">{forecast.summaryHeadline}</strong>{" "}
            {forecast.summaryDetail}
            {!forecast.isBestNow && (
              <button
                onClick={() => onSelectHunt(forecast.bestNowHuntId)}
                className="ml-2 font-semibold text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700"
              >
                Ver {forecast.bestNowHuntName} →
              </button>
            )}
          </p>
        </div>

        {/* Big KPI Strip */}
        <div
          className={`grid grid-cols-2 gap-4 sm:grid-cols-4 sm:items-end ${
            docked ? "mt-4" : "mt-6 gap-5"
          }`}
        >
          <div className="col-span-2 sm:col-span-1">
            <div
              className={`font-extrabold tracking-tight text-slate-950 ${
                docked ? "text-2xl" : "text-3xl"
              }`}
            >
              ≈ {formatXpCompact(activeAnalysis.trainerXpPerHour)}
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-500">
              de XP por hora pro treinador
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              <strong className="font-semibold text-slate-700">
                ≈ {formatXpCompact(activeAnalysis.rawXpPerHour)}
              </strong>{" "}
              XP raw
              {(() => {
                const totalBonus = Math.max(
                  (player.premiumBonusPercent ?? (player.premium ? 50 : 0)) +
                    (player.scrollBonusPercent ?? (player.xpScrollActive ? 50 : 0)) +
                    (player.guildBonusPercent ?? 0) +
                    (player.levelBonusPercent ?? 0) +
                    (player.bestiaryBonusPercent ?? 0),
                  player.hudXpBonusPercent ?? 0
                );
                return totalBonus > 0 ? (
                  <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-amber-900">
                    +{totalBonus}% XP
                  </span>
                ) : null;
              })()}
            </div>
          </div>

          <div>
            <div className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {activeAnalysis.leadCapHeadline}
            </div>
            <div className="mt-0.5 text-xs leading-snug text-slate-500">
              {activeAnalysis.leadCapSubtext}
            </div>
          </div>

          <div>
            <div className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {formatInt(activeAnalysis.killsPerHour)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">abates por hora</div>
          </div>

          <div>
            <div
              className={`text-xl font-extrabold tracking-tight sm:text-2xl ${
                activeAnalysis.risk === "baixo"
                  ? "text-slate-950"
                  : activeAnalysis.risk === "médio"
                    ? "text-amber-600"
                    : "text-rose-600"
              }`}
            >
              {activeAnalysis.risk}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">risco de o time cair</div>
          </div>
        </div>

        {/* P2 Cockpit Mode (560px dock): Promote Action Bar above the fold right below KPIs! */}
        {docked && renderActionBar(true)}

        {/* Type-Colored Team Bento Grid */}
        <div className={`grid grid-cols-1 gap-3 lg:grid-cols-12 ${docked ? "mt-4" : "mt-6"}`}>
          {/* Lead Card */}
          <div
            className={`relative flex flex-col justify-between overflow-hidden rounded-xl lg:col-span-4 lg:row-span-2 ${
              docked ? "min-h-[195px] p-4" : "min-h-[270px] p-5"
            }`}
            style={{ backgroundColor: leadTheme.cardBg, color: leadTheme.cardText }}
          >
            <TypeWatermark
              type={leadSpecies.types[0]}
              color={leadTheme.watermarkColor}
              className="pointer-events-none absolute -bottom-6 -right-4 h-56 w-56"
            />

            <div className="relative z-10 flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide opacity-90">
                    Em campo
                  </span>
                  <span
                    className="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold"
                    style={{ backgroundColor: leadTheme.pillBg, color: leadTheme.pillText }}
                  >
                    ⚔ {formatInt(activeAnalysis.leadForce)}
                  </span>
                </div>
                <div className={`mt-0.5 font-extrabold tracking-tight ${docked ? "text-2xl" : "text-3xl"}`}>
                  {formatMonLabel(liveLead)}
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {leadSpecies.types.map((t) => (
                    <span
                      key={t}
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{ backgroundColor: leadTheme.pillBg, color: leadTheme.pillText }}
                    >
                      {TYPE_PT[t] ?? t}
                    </span>
                  ))}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold opacity-95">
                  <span>
                    {formatLvLabel(liveLead)} · {leadTier}
                    {(liveLead.fu ?? 0) > 0 ? ` · fusão ${liveLead.fu}` : ""}
                    {liveLead.sh ? " · ★ Shiny" : ""}
                  </span>
                  {leadUp && (
                    <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-2xs">
                      {leadUp.evolvedTo ? "✨ Evoluiu!" : `↑ Nv ${leadUp.toLv}!`}
                    </span>
                  )}
                </div>

                {leadXp && liveLead.lv < Math.min(100, player.trainerLevel) && (
                  <div className="mt-2 max-w-[200px]">
                    <div className="flex justify-between text-[10px] font-bold opacity-90">
                      <span>XP p/ Nv {liveLead.lv + 1}</span>
                      <span>{Math.floor(leadXp.pct)}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/20">
                      <div
                        className="h-full rounded-full bg-white/90 transition-all duration-300"
                        style={{ width: `${leadXp.pct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <img
                src={getSpriteUrl(liveLead.sp, liveLead.sh)}
                alt={leadSpecies.name}
                className={`pixel-sprite -mr-2 -mt-2 shrink-0 object-contain drop-shadow-md ${
                  docked ? "h-20 w-20" : "h-24 w-24"
                }`}
              />
            </div>

            <div className={`relative z-10 ${docked ? "mt-4" : "mt-6"}`}>
              <div className="text-xl font-extrabold tracking-tight">
                {formatDec(activeAnalysis.secPerKill)} s por abate
              </div>
              <div className="mt-0.5 text-xs opacity-95">
                {formatDec(activeAnalysis.walkSecPerKill)} s andando e{" "}
                {formatDec(activeAnalysis.fightSecPerKill)} s lutando
              </div>
            </div>
          </div>

          {/* 5 Bench Cards + Summary */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-8">
            {bench.map((b) => {
              const liveB = liveMonByUid.get(b.mon.uid) ?? b.mon;
              const theme = getTypeTheme(b.species.types[0]);
              const bXp = xpProgressOf(liveB);
              const bUp = recentLevelUps[liveB.uid];
              return (
                <div
                  key={b.mon.uid}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-xl ${
                    docked ? "min-h-[120px] p-3" : "min-h-[150px] p-3.5"
                  } ${bUp ? "ring-2 ring-emerald-400" : ""}`}
                  style={{ backgroundColor: theme.cardBg, color: theme.cardText }}
                >
                  <TypeWatermark
                    type={b.species.types[0]}
                    color={theme.watermarkColor}
                    className="pointer-events-none absolute -bottom-3 -right-3 h-28 w-28"
                  />

                  <div className="relative z-10">
                    <div className="flex items-start justify-between">
                      <img
                        src={getSpriteUrl(liveB.sp, liveB.sh)}
                        alt={b.species.name}
                        className="pixel-sprite -ml-1 -mt-1 h-11 w-11 object-contain drop-shadow-xs"
                      />
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-extrabold"
                        style={{ backgroundColor: theme.pillBg, color: theme.pillText }}
                      >
                        ⚔ {formatInt(b.force)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-sm font-extrabold leading-tight">
                      <span className="truncate">{formatMonLabel(liveB)}</span>
                      {bUp && (
                        <span className="shrink-0 rounded bg-emerald-500 px-1 py-0.5 text-[9px] font-extrabold text-white">
                          ↑{bUp.toLv}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium opacity-95">
                      {formatLvLabel(liveB)} · {b.tier}
                      {(liveB.fu ?? 0) > 0 ? ` · fusão ${liveB.fu}` : ""}
                      {liveB.sh ? " · ★" : ""}
                    </div>
                    {bXp && liveB.lv < Math.min(100, player.trainerLevel) && (
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-black/20">
                          <div
                            className="h-full rounded-full bg-white/90 transition-all duration-300"
                            style={{ width: `${bXp.pct}%` }}
                          />
                        </div>
                        <span className="text-[9px] font-bold opacity-90">
                          {Math.floor(bXp.pct)}%
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="relative z-10 mt-2.5 space-y-1">
                    <div>
                      <div className="text-sm font-extrabold">+{formatPct(b.upliftPct)}</div>
                      <div className="text-[11px] leading-snug opacity-95">{b.reasonText}</div>
                    </div>
                    {b.upgradeHint && (
                      <div
                        className="inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: theme.pillBg, color: theme.pillText }}
                      >
                        {b.upgradeHint}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Bench Uplift Summary Card */}
            <div
              className={`flex flex-col justify-between rounded-xl bg-slate-100 text-slate-900 ${
                docked ? "min-h-[120px] p-3" : "min-h-[150px] p-3.5"
              }`}
            >
              <div className="text-xl font-extrabold text-slate-950">
                +{activeAnalysis.benchTotalUpliftPct}%
              </div>
              <div className="space-y-1.5">
                {activeAnalysis.synergy.combos.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {activeAnalysis.synergy.combos.map((c) => (
                      <span
                        key={c.id}
                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 shadow-2xs"
                      >
                        {c.name} +{c.pct}%
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-xs leading-snug text-slate-600">
                  a mais que {leadSpecies.name} sozinho: é o que o banco dá
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Classic Action Bar position when not docked */}
        {!docked && renderActionBar(false)}

        {/* Sub-Footer Tabs inside Hero Card (Golpes | Poções | Pokébolas | Spawns & Sinergias) */}
        <div className="mt-5 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                onClick={() => setFooterTab("moves")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  footerTab === "moves"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Swords className="h-3.5 w-3.5 text-blue-600" />
                Golpes ({moveRecommendations.length})
              </button>
              <button
                onClick={() => setFooterTab("potions")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  footerTab === "potions"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <HeartPulse
                  className={`h-3.5 w-3.5 ${
                    potionAudit.status === "critico"
                      ? "text-rose-600"
                      : potionAudit.status === "ajustar"
                        ? "text-amber-600"
                        : "text-emerald-600"
                  }`}
                />
                Poções
                {potionAudit.needsAdjustment ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white ${
                      potionAudit.status === "critico" ? "bg-rose-500" : "bg-amber-500"
                    }`}
                  >
                    {potionAudit.issues.length || "!"}
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                    OK
                  </span>
                )}
              </button>
              <button
                onClick={() => setFooterTab("bolas")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  footerTab === "bolas"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CircleDot
                  className={`h-3.5 w-3.5 ${
                    ballAudit.status === "critico"
                      ? "text-rose-600"
                      : ballAudit.status === "ajustar"
                        ? "text-amber-600"
                        : "text-emerald-600"
                  }`}
                />
                Pokébolas
                {ballAudit.issues.length > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white ${
                      ballAudit.status === "critico" ? "bg-rose-500" : "bg-amber-500"
                    }`}
                  >
                    {ballAudit.issues.length}
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                    OK
                  </span>
                )}
              </button>
              <button
                onClick={() => setFooterTab("spawns")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  footerTab === "spawns"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Spawns & Sinergias
              </button>
            </div>

            {footerTab === "moves" && (
              <button
                onClick={() => onApplyMoves(activeAnalysis)}
                className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {activeAnalysis.movesOutOfSync && (
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                )}
                Aplicar só os golpes
              </button>
            )}

            {footerTab === "potions" && (
              <button
                onClick={() => onApplyPotions(activeAnalysis)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  potionAudit.needsAdjustment
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <HeartPulse className="h-3.5 w-3.5" />
                {potionAudit.needsAdjustment
                  ? "Aplicar ajuste ideal no jogo"
                  : "Reaplicar preset ideal"}
              </button>
            )}
          </div>

          {footerTab === "moves" ? (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {moveRecommendations.map((rec) => {
                const tTheme = getTypeTheme(rec.move.type);
                return (
                  <div
                    key={rec.move.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
                          {rec.priority}
                        </span>
                        <span className="truncate text-xs font-bold text-slate-900">
                          {rec.move.en}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] leading-none font-bold"
                          style={{ backgroundColor: tTheme.badgeBg, color: tTheme.badgeText }}
                        >
                          {TYPE_PT[rec.move.type] ?? rec.move.type}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600">{rec.conditionLabel}</div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-xs font-extrabold text-slate-900">
                        {formatInt(rec.effectiveDps)} DPS
                      </div>
                      <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] font-semibold">
                        {rec.isStab && (
                          <span className="rounded bg-blue-100 px-1 text-blue-700">STAB</span>
                        )}
                        <span
                          className={`rounded px-1 ${
                            rec.typeMult >= 1.5
                              ? "bg-emerald-100 text-emerald-700"
                              : rec.typeMult <= 0.75
                                ? "bg-rose-100 text-rose-700"
                                : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {formatDec(rec.typeMult)}x
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : footerTab === "potions" ? (
            <div className="mt-3 space-y-3">
              {!potionAudit.hasLiveData && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] font-semibold text-amber-900">
                  Barra padrão estimada — sincronize ao vivo no jogo para ler suas regras reais de
                  poções.
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase text-slate-500">
                    <span>Sua barra atual (3 slots ativos · Esq → Dir)</span>
                    <span>CD: {formatDec(potionAudit.cooldownSec)}s</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {potionAudit.activeBar.map((s) => (
                      <div
                        key={s.slot}
                        className={`rounded-lg border p-2 text-center ${
                          s.rule.on
                            ? "border-blue-200 bg-white"
                            : "border-slate-200 bg-slate-100/80 opacity-65"
                        }`}
                      >
                        <div className="text-[10px] font-bold text-slate-400">Slot {s.slot}</div>
                        <div className="truncate text-xs font-extrabold text-slate-900">
                          {s.name}
                        </div>
                        <div className="mt-0.5 text-[11px] font-bold text-slate-700">
                          {s.rule.on
                            ? s.vidaThreshold !== null
                              ? `ON · ≤ ${s.vidaThreshold}%`
                              : "ON · s/ regra"
                            : "OFF"}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          +{s.healPct}% · {s.price === 0 ? "0 PG" : `${s.price} PG`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase text-emerald-800">
                    <span>Configuração Ideal (Risco {activeAnalysis.risk})</span>
                    <span>Free: +{formatDec(potionAudit.freeSustainPctPerSec)}%/s</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {potionAudit.recommendedRules.slice(0, 3).map((r, idx) => {
                      const meta = POTION_META[r.pocao];
                      const v = r.ou?.[0]?.[0]?.v;
                      return (
                        <div
                          key={r.pocao}
                          className={`rounded-lg border p-2 text-center ${
                            r.on
                              ? "border-emerald-300 bg-white"
                              : "border-emerald-200/70 bg-emerald-100/40 opacity-70"
                          }`}
                        >
                          <div className="text-[10px] font-bold text-emerald-700">
                            Slot {idx + 1}
                          </div>
                          <div className="truncate text-xs font-extrabold text-slate-900">
                            {meta.name}
                          </div>
                          <div className="mt-0.5 text-[11px] font-bold text-emerald-800">
                            {r.on ? `ON · ≤ ${v}%` : "OFF"}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            +{meta.healPct}% · {meta.price === 0 ? "0 PG" : `${meta.price} PG`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {potionAudit.issues.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Suas poções estão bem configuradas para {hunt.name}! (Ordem correta da esquerda
                    p/ direita e sem queima de PokeGold.)
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {potionAudit.issues.map((iss, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                        iss.severity === "alta"
                          ? "border-rose-200 bg-rose-50/80 text-rose-950"
                          : "border-amber-200 bg-amber-50/80 text-amber-950"
                      }`}
                    >
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          iss.severity === "alta" ? "text-rose-600" : "text-amber-600"
                        }`}
                      />
                      <div>
                        <div className="font-extrabold">{iss.title}</div>
                        <div className="mt-0.5 text-[11px] opacity-90">{iss.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : footerTab === "bolas" ? (
            /* P3: Pokébolas & Lucro Auditor + 3 Presets (2-click confirmation on paid balls + Master ZE/EB shield!) */
            <div className="mt-3 space-y-3">
              {!ballAudit.hasLiveData && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] font-semibold text-amber-900">
                  Sincronize ao vivo no jogo para ler sua barra real de Pokébolas e estoque de
                  Master Balls.
                </div>
              )}

              {/* Active 3-Slot Bar */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold uppercase text-slate-500">
                  <span>Sua barra ativa (3 slots · avaliada Esq → Dir)</span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700 normal-case">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Trava Master Ball ativa (só Shiny / Tier S)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ballAudit.activeBar.map((s) => (
                    <div
                      key={s.slot}
                      className={`rounded-lg border p-2 text-center ${
                        s.rule.on
                          ? "border-blue-200 bg-white"
                          : "border-slate-200 bg-slate-100/80 opacity-65"
                      }`}
                    >
                      <div className="text-[10px] font-bold text-slate-400">Slot {s.slot}</div>
                      <div className="truncate text-xs font-extrabold text-slate-900">{s.name}</div>
                      <div className="mt-0.5 truncate text-[11px] font-bold text-slate-700" title={s.summary}>
                        {s.summary}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {s.price === 0 ? "0 PG" : `${s.price} PG`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Ball Issues */}
              {ballAudit.issues.length === 0 && ballAudit.hasLiveData ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Sua barra de Pokébolas está limpa: sem bloqueio de prioridade, sem desperdício
                    de PG e com Master Ball protegida!
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {ballAudit.issues.map((iss, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                        iss.severity === "alta"
                          ? "border-rose-200 bg-rose-50/80 text-rose-950"
                          : "border-amber-200 bg-amber-50/80 text-amber-950"
                      }`}
                    >
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          iss.severity === "alta" ? "text-rose-600" : "text-amber-600"
                        }`}
                      />
                      <div>
                        <div className="font-extrabold">{iss.title}</div>
                        <div className="mt-0.5 text-[11px] opacity-90">{iss.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 3 Safe Presets */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {ballAudit.presets.map((preset) => {
                  const awaitingConfirm = confirmBallPresetId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-slate-900">
                            {preset.label}
                          </span>
                          {preset.activatesPaidBalls && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                              Usa PG
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-600">
                          {preset.description}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center gap-1.5">
                        <button
                          disabled={busyBalls}
                          onClick={() => handleApplyBallPreset(preset)}
                          className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
                            awaitingConfirm
                              ? "bg-amber-600 text-white hover:bg-amber-700"
                              : "bg-slate-900 text-white hover:bg-slate-800"
                          }`}
                        >
                          {busyBalls
                            ? "Aplicando..."
                            : awaitingConfirm
                              ? "Confirmar gasto de bolas?"
                              : "Aplicar preset"}
                        </button>
                        {awaitingConfirm && (
                          <button
                            onClick={() => setConfirmBallPresetId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                          >
                            Não
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {hunt.spawns.map((s) => {
                  const sp = SPECIES_MAP.get(s.sp);
                  return (
                    <div
                      key={s.sp}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-1 pr-2.5 text-xs text-slate-700"
                    >
                      <img
                        src={getSpriteUrl(s.sp)}
                        alt={sp?.name ?? s.sp}
                        className="pixel-sprite h-5 w-5 object-contain"
                      />
                      <span className="font-semibold">{sp?.name ?? s.sp}</span>
                      <span className="text-slate-400">{Math.round(s.weight * 100)}%</span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
                  Combos +{activeAnalysis.synergy.comboPct}%
                </span>
                <span className="rounded-lg bg-orange-50 px-2.5 py-1 font-semibold text-orange-800">
                  Dano +{formatPct(activeAnalysis.synergy.totalDamageBonus * 100)}
                </span>
                <span className="rounded-lg bg-yellow-50 px-2.5 py-1 font-semibold text-yellow-800">
                  Crítico +{formatPct(activeAnalysis.synergy.totalCritBonus * 100)}
                </span>
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
                  Defesa +{formatPct(activeAnalysis.synergy.totalDefenseBonus * 100)}
                </span>
                <span className="rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">
                  Velocidade +{formatPct(activeAnalysis.synergy.totalSpeedBonus * 100)}
                </span>
                {activeAnalysis.synergy.totalXpBonus > 0 && (
                  <span className="rounded-lg bg-violet-50 px-2.5 py-1 font-bold text-violet-800">
                    XP Banco/Sinergia +{formatPct(activeAnalysis.synergy.totalXpBonus * 100)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* COMPACT TURBO XP TEASER STRIP */}
      {hyperPlan.topUpgrades[0] && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
            <div className="text-xs text-indigo-950">
              <strong className="font-extrabold">
                Turbo XP (+{formatPct(hyperPlan.topUpgrades[0].gainPct)} XP/h):
              </strong>{" "}
              {hyperPlan.topUpgrades[0].title} →{" "}
              <strong>≈ {formatXpCompact(hyperPlan.topUpgrades[0].afterXpPerHour)}/h</strong> (
              {hyperPlan.topUpgrades[0].candiesNeeded > 0
                ? `🍬 ${hyperPlan.topUpgrades[0].candiesNeeded} candies`
                : "0 candies"}
              ).
            </div>
          </div>
          <button
            onClick={onOpenPlanTab}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Ver plano completo
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
