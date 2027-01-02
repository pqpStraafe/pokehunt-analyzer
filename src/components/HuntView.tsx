import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Clock,
  Eye,
  HeartPulse,
  Lock,
  Moon,
  Repeat,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import { BALL_META, evaluateBalls, formatBallRuleSummary } from "../engine/ballAdvisor";
import { summarizeSessionCaptures } from "../engine/captureAdvisor";
import { computeHuntSpecificUpgrades } from "../engine/hyperXp";
import {
  recordManualMapCalibration,
  removeMapCalibration,
} from "../engine/liveCalibration";
import type { CaptureEventRecord } from "../engine/liveMetaTypes";
import {
  HUNT_MAP,
  SPECIES_MAP,
  STONE_LABEL_PT,
  TYPE_PT,
  calcPokehuntForce,
  checkRequiredStones,
  effectiveLevelOf,
  formatMonLabel,
  getSpriteUrl,
  tierOf,
  xpProgressOf,
} from "../engine/pokehuntMath";
import { POTION_META, evaluatePotions } from "../engine/progression";
import {
  computeHuntReinforcements,
  computeHuntSessionPhysics,
  computeTreeNextPoints,
  isHuntMeasuredInGame,
  syncUserCalibrationToCore,
} from "../engine/simulator";
import type {
  BenchPolicy,
  HuntAnalysis,
  HyperXpPlan,
  LiveLevelUpInfo,
  OptimizeGoal,
  PlayerState,
  PokeMon,
} from "../engine/types";
import {
  TIER_COLORS,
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
  currentSetupAnalysis?: HuntAnalysis | null;
  activeAnalysis: HuntAnalysis | null;
  hyperPlan: HyperXpPlan;
  captures?: CaptureEventRecord[];
  recentLevelUps?: Record<number, LiveLevelUpInfo>;
  docked?: boolean;
  sessionHistory?: { at: number; xph: number }[];
  rolling15mXpPerHour?: number | null;
  pinnedLeadUid?: number | null;
  onPinLead?: (uid: number | null) => void;
  onCalibrationChanged?: (msg?: string) => void;
  onSelectHunt: (huntId: string) => void;
  goal: OptimizeGoal;
  onGoalChange: (goal: OptimizeGoal) => void;
  benchPolicy: BenchPolicy;
  onBenchPolicyChange: (policy: BenchPolicy) => void;
  showAllHunts: boolean;
  onToggleShowAll: (show: boolean) => void;
  onOpenPlanTab: () => void;
  onSimulateMon?: (uid: number, huntId?: string) => void;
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

function normalizeSearchText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function formatEtaDuration(mins: number): string {
  const total = Math.max(1, Math.round(mins));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h >= 48) return `${Math.round(h / 24)} dias`;
  return m > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

function formatEtaClock(mins: number): string | null {
  if (mins <= 0 || mins > 48 * 60) return null;
  const target = new Date(Date.now() + mins * 60_000);
  const hh = String(target.getHours()).padStart(2, "0");
  const mm = String(target.getMinutes()).padStart(2, "0");
  return `às ${hh}:${mm}`;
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
  currentSetupAnalysis = null,
  activeAnalysis: propActiveAnalysis,
  hyperPlan,
  captures = [],
  recentLevelUps = {},
  docked = false,
  sessionHistory = [],
  rolling15mXpPerHour = null,
  pinnedLeadUid = null,
  onPinLead,
  onCalibrationChanged,
  onSelectHunt,
  goal,
  onGoalChange,
  benchPolicy,
  onBenchPolicyChange,
  showAllHunts,
  onToggleShowAll,
  onOpenPlanTab,
  onSimulateMon,
}) => {
  const [browsingList, setBrowsingList] = useState(false);
  const [viewingCurrentSetup, setViewingCurrentSetup] = useState(false);
  const [capturesOpen, setCapturesOpen] = useState(false);
  const [captureFilter, setCaptureFilter] = useState<"all" | "highlights" | "caught" | "missed">("all");
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [calMinutes, setCalMinutes] = useState("10");
  const [calKills, setCalKills] = useState("");
  const [calXpH, setCalXpH] = useState("");
  const [calError, setCalError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [moodFilter, setMoodFilter] = useState("all");
  const [listLimit, setListLimit] = useState(80);
  const [footerTab, setFooterTab] = useState<"moves" | "reforcos" | "potions" | "bolas" | "spawns">("moves");
  const [upgradeFilter, setUpgradeFilter] = useState<"all" | "nivel" | "evolucao" | "fusao" | "banco">("all");

  const activeAnalysis =
    viewingCurrentSetup && currentSetupAnalysis ? currentSetupAnalysis : propActiveAnalysis;

  const capturesSummary = useMemo(
    () => summarizeSessionCaptures(captures, player),
    [captures, player]
  );

  const potionAudit = useMemo(
    () => evaluatePotions(player, activeAnalysis),
    [player, activeAnalysis]
  );

  const ballAudit = useMemo(
    () => evaluateBalls(player, activeAnalysis),
    [player, activeAnalysis]
  );

  // Lazy-computed on-demand when Reforços & Árvore tab is open (~14ms!)
  const reinforcements = useMemo(
    () =>
      footerTab === "reforcos" && activeAnalysis
        ? computeHuntReinforcements(activeAnalysis, player, goal, 5)
        : [],
    [footerTab, activeAnalysis, player, goal]
  );

  const treeNextPoints = useMemo(
    () =>
      footerTab === "reforcos" && activeAnalysis
        ? computeTreeNextPoints(activeAnalysis, player, goal)
        : [],
    [footerTab, activeAnalysis, player, goal]
  );

  // Lazy-computed level-up / evolution / fusion / bench upgrades for THIS hunt + account-wide breakthroughs!
  const combinedUpgrades = useMemo(() => {
    const accountList = hyperPlan.allUpgrades ?? hyperPlan.topUpgrades;
    if (footerTab !== "reforcos" || !activeAnalysis) return accountList;
    const huntSpecific = computeHuntSpecificUpgrades(activeAnalysis, player, benchPolicy);
    const merged = [...huntSpecific];
    const seenKeys = new Set(
      huntSpecific.map((u) => `${u.mon?.uid ?? u.id}:${u.category ?? u.kind}:${u.toSpeciesId ?? ""}`)
    );
    for (const u of accountList) {
      const key = `${u.mon?.uid ?? u.id}:${u.category ?? u.kind}:${u.toSpeciesId ?? ""}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        merged.push(u);
      }
    }
    return merged.sort((a, b) => b.gainXpPerHour - a.gainXpPerHour);
  }, [footerTab, activeAnalysis, player, benchPolicy, hyperPlan]);

  const accountUpgradeCount = (hyperPlan.allUpgrades ?? hyperPlan.topUpgrades).length;
  const featuredUpgrade = hyperPlan.topUpgrades[0] ?? hyperPlan.allUpgrades?.[0] ?? null;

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
    const tokens = normalizeSearchText(search.trim())
      .split(/\s+/)
      .filter(Boolean);
    return analyses.filter((a) => {
      if (moodFilter === "base" && a.hunt.mood !== null) return false;
      if (moodFilter !== "all" && moodFilter !== "base" && a.hunt.mood !== moodFilter)
        return false;
      if (tokens.length === 0) return true;
      // Rich accent-insensitive index: hunt name, English name, lead, all spawn names + PT/EN types + 2x weaknesses!
      const parts: string[] = [
        a.hunt.name,
        a.hunt.nameEn,
        a.leadSpecies.name,
        ...a.weaknessSummary.weakTypes.map((t) => `${t} ${TYPE_PT[t] ?? ""}`),
      ];
      for (const s of a.hunt.spawns) {
        const sp = SPECIES_MAP.get(s.sp);
        parts.push(s.sp);
        if (sp) {
          parts.push(sp.name);
          for (const t of sp.types) {
            parts.push(t, TYPE_PT[t] ?? "");
            // Also index common Portuguese synonym "terrestre" for ground and "venenoso" for poison!
            if (t === "ground") parts.push("terrestre");
            if (t === "poison") parts.push("venenoso");
          }
        }
      }
      const haystack = normalizeSearchText(parts.join(" "));
      return tokens.every((tok) => haystack.includes(tok));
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
                placeholder="Buscar rota, Pokémon ou tipo (ex: psiquico, neve, agua)..."
                className="w-64 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-800 outline-none focus:border-blue-500"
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
                          setViewingCurrentSetup(false);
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
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{item.hunt.name}</span>
                            {isCurrent && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Atual
                              </span>
                            )}
                            {item.lockedByBadge && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                🔒 {item.lockedByBadge.leader}
                              </span>
                            )}
                            {item.calibratedMinutes && (
                              <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                ✓ {item.calibratedMinutes}m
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

  // P2: Exact Wall-Clock ETA to next trainer level (uses live trainer XP/h if available, else projected)
  const trainerXpRemaining =
    typeof player.trainerXp === "number" &&
    typeof player.trainerXpNeeded === "number" &&
    player.trainerXpNeeded > player.trainerXp
      ? player.trainerXpNeeded - player.trainerXp
      : null;

  const trainerEtaMins = (() => {
    if (trainerXpRemaining === null) return null;
    const rate =
      rolling15mXpPerHour && rolling15mXpPerHour > 0
        ? rolling15mXpPerHour
        : sess && sess.isTrainerXp !== false && sess.trainerXpPerHour > 0
          ? sess.trainerXpPerHour
          : activeAnalysis.trainerXpPerHour;
    if (rate <= 0) return null;
    return (trainerXpRemaining / rate) * 60;
  })();

  const openCalibrateModal = () => {
    setCalError(null);
    if (sess && player.currentHuntId === hunt.id && sess.elapsedMs >= 60_000) {
      setCalMinutes(String(Math.max(1, Math.round(sess.elapsedMs / 60_000))));
      setCalKills(sess.kills > 0 ? String(sess.kills) : "");
      setCalXpH(sess.trainerXpPerHour > 0 ? String(Math.round(sess.trainerXpPerHour)) : "");
    } else {
      setCalMinutes("10");
      setCalKills("");
      setCalXpH("");
    }
    setCalibrateOpen(true);
  };

  const handleSaveManualCalibration = () => {
    const mins = Number(calMinutes.replace(",", "."));
    const kills = Number(calKills.replace(/[^0-9]/g, "")) || 0;
    const rawXpStr = calXpH.trim().toLowerCase().replace(/\s+/g, "");
    let xph = Number(rawXpStr.replace(/\./g, "").replace(",", "."));
    if (rawXpStr.includes("k") || rawXpStr.includes("mil")) {
      const n = Number(rawXpStr.replace(/[^0-9.,]/g, "").replace(",", "."));
      xph = Number.isFinite(n) ? n * 1000 : 0;
    }
    const partyForCal =
      player.currentHuntId === hunt.id && player.party.length > 0
        ? player.party
        : [activeAnalysis.lead, ...activeAnalysis.bench.map((b) => b.mon)];
    const activeIdx =
      player.currentHuntId === hunt.id && player.party.length > 0
        ? Math.max(0, player.party.findIndex((m) => m.uid === player.activeUid))
        : 0;
    const phys = computeHuntSessionPhysics(hunt.id, partyForCal, activeIdx, player);
    if (!phys) {
      setCalError("Não foi possível simular esta caçada.");
      return;
    }
    const res = recordManualMapCalibration({
      huntId: hunt.id,
      leadSp: partyForCal[activeIdx]?.sp ?? activeAnalysis.lead.sp,
      elapsedMinutes: mins,
      kills,
      realXpPerHour: xph,
      projectedXpPerHour: phys.projectedXpPerHour,
      packAvg: phys.packAvg,
      fightSecPerPack: phys.fightSecPerPack,
      bossSecPerPack: phys.bossSecPerPack,
      walkStepMult: phys.walkStepMult,
      xpPerKillEff: phys.xpPerKillEff,
    });
    if (!res.ok) {
      setCalError(res.error ?? "Valores inválidos.");
      return;
    }
    syncUserCalibrationToCore();
    setCalibrateOpen(false);
    onCalibrationChanged?.(
      `Mapa "${hunt.name}" calibrado (${res.learnedWalkSec ? `${res.learnedWalkSec.toFixed(1)}s entre bandos` : "ajustado"}) — vale agora pra qualquer time!`
    );
  };

  const trainerEtaClock = trainerEtaMins !== null ? formatEtaClock(trainerEtaMins) : null;
  const activePartyLeadMon =
    (player.activeUid != null ? player.party.find((m) => m.uid === player.activeUid) : null) ??
    player.party[0] ??
    null;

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

  const moveLoss = activeAnalysis.moveOrderLossXpPerHour ?? 0;
  const hasSignificantMoveLoss = moveLoss >= 3000;
  const currentMovesXpPerHour = hasSignificantMoveLoss
    ? Math.max(0, activeAnalysis.trainerXpPerHour - moveLoss)
    : activeAnalysis.trainerXpPerHour;

  const renderActionBar = (promoted = false) => {
    const allAligned = teamDiff.sameTeam && teamDiff.sameLead && hunt.id === player.currentHuntId;
    return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2.5 ${
        promoted
          ? "mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3"
          : "mt-5 border-t border-slate-100 pt-4"
      }`}
    >
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold text-slate-700">
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
            <ShieldCheck className="h-3 w-3" />
            Guia manual (somente leitura)
          </span>
          <span className={allAligned && hasSignificantMoveLoss ? "text-amber-700" : undefined}>
            {allAligned
              ? hasSignificantMoveLoss
                ? "Falta ajustar os golpes!"
                : "Tudo certo no jogo!"
              : `Como montar em ${hunt.name}:`}
          </span>
        </div>
        <p className="mt-1 text-xs leading-snug text-slate-600">
          {allAligned && hasSignificantMoveLoss
            ? `Seu time e a caçada estão certos, mas os golpes do ${leadSpecies.name} estão perdendo −${formatXpCompact(moveLoss)}/h (veja o aviso acima).`
            : diffSentence}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {activeAnalysis.movesOutOfSync && (
          <button
            onClick={() => setFooterTab("moves")}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100"
          >
            <Swords className="h-3.5 w-3.5" />
            Ver ordem de golpes
          </button>
        )}

        {potionAudit.needsAdjustment && (
          <button
            onClick={() => setFooterTab("potions")}
            title={potionAudit.recommendedSummary}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition ${
              potionAudit.status === "critico"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-amber-600 hover:bg-amber-700"
            }`}
          >
            <HeartPulse className="h-3.5 w-3.5" />
            Ver ajuste de Poções ({potionAudit.issues.length || 1})
          </button>
        )}

        {ballAudit.issues.length > 0 && (
          <button
            onClick={() => setFooterTab("bolas")}
            title="Ver receita recomendada para a barra de Pokébolas"
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
              ballAudit.status === "critico"
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : "border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
            }`}
          >
            <CircleDot className="h-3.5 w-3.5" />
            Ver Pokébolas ({ballAudit.issues.length})
          </button>
        )}

        <span
          title="Dica de segurança: configure Auto-Switch no jogo para trocar para o reserva mais forte se HP ≤ 28%"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600"
        >
          <Repeat className="h-3.5 w-3.5 text-indigo-600" />
          Dica Auto-Switch: HP ≤ 28%
        </span>
      </div>
    </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* P2: LIVE SESSION REALITY CHECK, 6-MON STRIP, WALL-CLOCK ETA & "VER O MEU DE AGORA" */}
      {sess && (
        <div className="live-visor space-y-2 rounded-2xl px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="num">
                  {sessMins} min
                  {activePartyLeadMon ? `, com ${formatMonLabel(activePartyLeadMon)} em campo` : ""}
                </span>
              </span>

              {player.party.length > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100/80 px-1.5 py-0.5 ring-1 ring-emerald-500/20">
                  {player.party.slice(0, 6).map((pm) => (
                    <img
                      key={pm.uid}
                      src={getSpriteUrl(pm.sp, pm.sh)}
                      alt={formatMonLabel(pm)}
                      title={`${formatMonLabel(pm)} Nv ${pm.lv} ${tierOf(pm)}`}
                      className={`pixel-sprite h-5 w-5 object-contain ${
                        pm.uid === activePartyLeadMon?.uid ? "scale-110 drop-shadow-xs" : "opacity-85"
                      }`}
                    />
                  ))}
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 text-slate-700">
                <span>
                  {sess.isTrainerXp === false ? "Real (Poke):" : "Real:"}{" "}
                  <strong className="num text-slate-950">
                    {formatXpCompact(sess.trainerXpPerHour)}/h
                  </strong>
                </span>
                {sessMins < 3 && (
                  <span
                    title="Os primeiros 1–2 minutos incluem a caminhada inicial e sorte de chefes/alfas — a média real estabiliza depois de 3 a 5 min."
                    className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900"
                  >
                    estabilizando (&lt;3 min)
                  </span>
                )}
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
                      : currentMovesXpPerHour;
                  if (expected <= 0) return null;
                  const delta = Math.round(((sess.trainerXpPerHour - expected) / expected) * 100);
                  const good = Math.abs(delta) <= 15;
                  return (
                    <span
                      title={
                        hasSignificantMoveLoss && sess.isTrainerXp !== false
                          ? `Comparado com seus golpes atuais (≈ ${formatXpCompact(currentMovesXpPerHour)}/h); ajustando a regra dos golpes sobe pra ≈ ${formatXpCompact(activeAnalysis.trainerXpPerHour)}/h.`
                          : player.xphTabelaRatio
                            ? `Escala da conta vs tabela oficial: ${formatDec(player.xphTabelaRatio, 2)}×`
                            : "Diferença entre a medição real e o simulador"
                      }
                      className={`num rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                        good ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      vs modelo: {delta >= 0 ? "+" : ""}
                      {delta}%
                    </span>
                  );
                })()}

              <span
                className={`num font-bold ${
                  sess.profitPerHour < 0 ? "text-rose-600" : "text-emerald-700"
                }`}
              >
                Lucro: {sess.profitPerHour >= 0 ? "+" : ""}
                {formatXpCompact(sess.profitPerHour)} PG/h
              </span>

              <span className="num text-slate-700">
                Abates: <strong>{formatInt(sess.kills)}</strong>
                {sess.shiny > 0 && (
                  <span className="ml-1 font-extrabold text-amber-600">· ✦{sess.shiny}</span>
                )}
              </span>

              {sess.throws > 0 && sess.catchRatePct !== undefined && (
                <span className="num text-slate-700">
                  Captura: <strong>{sess.catchRatePct}%</strong> ({sess.caught}/{sess.throws})
                </span>
              )}

              <span className={`num ${sess.faints > 0 ? "font-bold text-rose-600" : "text-slate-700"}`}>
                Desmaios: <strong>{sess.faints}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {currentSetupAnalysis && (
                <button
                  type="button"
                  onClick={() => setViewingCurrentSetup((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    viewingCurrentSetup
                      ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                      : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  {viewingCurrentSetup ? "Voltar p/ #1 Recomendado" : "Ver o meu de agora"}
                </button>
              )}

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
          </div>

          {trainerEtaMins !== null && trainerXpRemaining !== null && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1 font-extrabold text-blue-700">
                <Clock className="h-3.5 w-3.5" />
                Pro nível {player.trainerLevel + 1}: {formatEtaDuration(trainerEtaMins)}
                {trainerEtaClock ? ` (${trainerEtaClock})` : ""}
                {rolling15mXpPerHour && rolling15mXpPerHour > 0 && (
                  <span
                    title="Calculado pelo ritmo real em que a barra de XP desceu nos últimos 15 minutos"
                    className="rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-800"
                  >
                    ritmo 15m
                  </span>
                )}
              </span>
              <span>
                faltam <strong className="text-slate-900">{formatXpCompact(trainerXpRemaining)}</strong> XP
              </span>
              {(sess.oakPerHour !== undefined || sess.spendPerHour !== undefined) && (
                <span className="text-slate-400">
                  · Oak +{formatXpCompact(sess.oakPerHour ?? 0)}/h − Gasto{" "}
                  {formatXpCompact(sess.spendPerHour ?? 0)}/h
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* LIVE CAPTURE FEED STRIP ("1 em 6 nasce assim" / "Você já tem um igual ou melhor" + "Ver todas") */}
      {capturesSummary.items.length > 0 && (() => {
        const latest = capturesSummary.items[0];
        const verdictStyle =
          latest.verdict === "shiny"
            ? "border-amber-300 bg-amber-50/80 text-amber-950"
            : latest.verdict === "melhor" || latest.verdict === "nova"
              ? "border-emerald-300 bg-emerald-50/80 text-emerald-950"
              : latest.verdict === "fusao"
                ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                : "border-slate-200 bg-white text-slate-800";
        return (
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs shadow-2xs ${verdictStyle}`}>
            <div className="flex flex-wrap items-center gap-2">
              <img
                src={getSpriteUrl(latest.event.sp, latest.event.shiny)}
                alt={latest.speciesName}
                className="pixel-sprite h-7 w-7 shrink-0 object-contain"
              />
              <span className="font-extrabold">
                {latest.event.caught ? "Capturado:" : "Escapou:"} {latest.speciesName}
              </span>
              {latest.tier && (
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${TIER_COLORS[latest.tier]}`}>
                  {latest.tier}
                </span>
              )}
              {latest.rarityLabel && (
                <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
                  {latest.rarityLabel}
                </span>
              )}
              {latest.scoreInt !== null && (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-800">
                  Nota {latest.scoreInt}/10
                </span>
              )}
              <span className="font-semibold opacity-90">— {latest.verdictText}.</span>
            </div>
            <button
              type="button"
              onClick={() => setCapturesOpen(true)}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
            >
              Ver todas ({capturesSummary.totalThrows})
            </button>
          </div>
        );
      })()}

      {/* "VER O MEU DE AGORA" COMPARISON BANNER */}
      {viewingCurrentSetup && currentSetupAnalysis && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50/90 px-4 py-2.5 text-xs text-blue-950">
          <div className="flex flex-wrap items-center gap-2">
            <Eye className="h-4 w-4 shrink-0 text-blue-600" />
            <span>
              <strong>Vendo o seu time e caçada de agora</strong> ({currentSetupAnalysis.hunt.name} ·{" "}
              <strong>≈ {formatXpCompact(currentSetupAnalysis.trainerXpPerHour)}/h</strong>).
              {autoBestAnalysis &&
                autoBestAnalysis.trainerXpPerHour > currentSetupAnalysis.trainerXpPerHour * 1.02 && (
                  <span className="ml-1">
                    Trocar para <strong>{autoBestAnalysis.leadSpecies.name}</strong> em{" "}
                    <strong>{autoBestAnalysis.hunt.name}</strong> sobe para{" "}
                    <strong className="text-emerald-700">
                      ≈ {formatXpCompact(autoBestAnalysis.trainerXpPerHour)}/h (+
                      {Math.round(
                        ((autoBestAnalysis.trainerXpPerHour -
                          currentSetupAnalysis.trainerXpPerHour) /
                          Math.max(1, currentSetupAnalysis.trainerXpPerHour)) *
                          100
                      )}
                      %)
                    </strong>
                    !
                  </span>
                )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewingCurrentSetup(false)}
            className="shrink-0 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-blue-700"
          >
            Voltar p/ #1 Recomendado
          </button>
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

      {/* OFFLINE HUNT READ-ONLY AFK TIP */}
      {offlineMismatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3.5 py-2 text-xs text-indigo-950">
          <div className="flex items-center gap-2">
            <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span>
              <strong>Dica Caçada Offline:</strong> hoje em <strong>{offlineCurrentName}</strong> →
              antes de sair do jogo, troque no PokéHunt para <strong>{offlineTarget.hunt.name}</strong> (≈{" "}
              {formatXpCompact(offlineTarget.trainerXpPerHour)}/h).
            </span>
          </div>
        </div>
      )}

      {/* TWO-COLUMN DESKTOP WORKSPACE: MAIN STAGE + STICKY TOP-12 HUNTS SIDEBAR */}
      <div
        className={
          !docked
            ? "grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_305px] xl:items-start"
            : "space-y-4"
        }
      >
        <div className="min-w-0 space-y-4">
          {/* MAIN HERO CONTAINER CARD */}
          <section
            className={`rounded-2xl border border-slate-200/90 bg-white shadow-sm ${
              docked ? "p-4" : "p-5 sm:p-6"
            }`}
          >
            {/* Clean Top Row — Never Squishes in Docked (560px) or Mobile! */}
            <div
              className={
                docked
                  ? "flex flex-col gap-3"
                  : "flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
              }
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    className={`font-black tracking-tight text-slate-950 ${
                      docked ? "text-xl leading-snug" : "text-2xl sm:text-[28px] leading-tight"
                    }`}
                  >
                    {hunt.name}
                  </h1>
                  {forecast.isBestNow && !viewingCurrentSetup && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                      <Sparkles className="h-3 w-3" />
                      Melhor agora
                    </span>
                  )}
                  {activeAnalysis.calibratedMinutes ? (
                    <span
                      title="Caminho deste mapa calibrado localmente pelas suas sessões reais — vale pra todos os times!"
                      className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-800"
                    >
                      ✓ Calibrada ({activeAnalysis.calibratedMinutes}m)
                    </span>
                  ) : activeAnalysis.mapSource === "crowd" ? (
                    <span
                      title={`Mapa calibrado com ${activeAnalysis.crowdSessions ?? 1} sessões reais V0.57 (${activeAnalysis.crowdMinutes ?? 0} min · ~${activeAnalysis.packsPerLap ?? 7} bandos/volta)`}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200"
                    >
                      ✓ Medida ({activeAnalysis.crowdSessions} sessões)
                    </span>
                  ) : isHuntMeasuredInGame(hunt.id) ? (
                    <span
                      title={`Tempo real entre bandos medido em jogo na V0.57 (${activeAnalysis.packsPerLap ?? 7} bandos/volta · respawn ${activeAnalysis.respawnSec ?? 67}s)`}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200"
                    >
                      ✓ Medida no jogo
                    </span>
                  ) : null}
                  {activeAnalysis.lockedByBadge && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                      🔒 {activeAnalysis.lockedByBadge.leader} ({activeAnalysis.lockedByBadge.city})
                    </span>
                  )}
                  {activeAnalysis.respawnCapped && (
                    <span
                      title={`Seu titular completa a volta em ~${activeAnalysis.lapTimeSec ?? "?"}s vs respawn ${activeAnalysis.respawnSec ?? 67}s (${activeAnalysis.emptyLapPct ?? 0}% de voltas vazias) — mais dano pode não render mais XP; priorize XP/Veloz no banco!`}
                      className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800"
                    >
                      ⚡ Sobra dano{activeAnalysis.emptyLapPct ? ` (${Math.round(activeAnalysis.emptyLapPct)}% vazia)` : ""}
                    </span>
                  )}
                  {activeAnalysis.walkStepActive === false &&
                    (activeAnalysis.walkStepPenaltyPct ?? 0) >= 6 && (
                      <span
                        title={`Sem bônus de velocidade no banco, no Nv ${player.trainerLevel} o treinador anda ${activeAnalysis.walkStepPenaltyPct}% mais devagar entre bandos. Coloque 1 Arcanine/Dodrio/Pidgeot/Dugtrio ou 2 Voador/Normal no banco.`}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200"
                      >
                        🐢 Passo lento (+{activeAnalysis.walkStepPenaltyPct}% caminhada)
                      </span>
                    )}
                </div>

                <p className="mt-1 text-xs text-slate-600 sm:text-[13px]">
                  Nv <strong className="num text-slate-800">{hunt.listLv}</strong> na lista
                  {hunt.calcLv !== hunt.listLv ? (
                    <> (<span className="num">{hunt.calcLv}</span> nas contas)</>
                  ) : null}
                  {" · "}{deltaText}{" · "}{packText} (Nv <span className="num">{activeAnalysis.wildLevelRange[0]}–{activeAnalysis.wildLevelRange[1]}</span>)
                  {" · "}
                  <span className="num font-semibold text-slate-700">
                    ⚔ {formatInt(activeAnalysis.teamForce)} força
                  </span>
                </p>

                {activeAnalysis.weaknessSummary.weakTypes.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-slate-500">Fraquezas (2×):</span>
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

              {/* Objective + Bench Policy Segmented Controls */}
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-slate-100 p-0.5">
                  {GOAL_LABELS.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => onGoalChange(g.id)}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        goal === g.id
                          ? "bg-slate-900 text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() =>
                    onBenchPolicyChange(benchPolicy === "max_xp" ? "high_level" : "max_xp")
                  }
                  title="No PokéHunt, Pokémon no banco nunca apanham e dão 100% da passiva/sinergia em qualquer nível! Só use 'Nv Alto' se quiser reservas prontos para Auto-Switch."
                  className={`whitespace-nowrap rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                    benchPolicy === "max_xp"
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {benchPolicy === "max_xp" ? `Banco: Máx XP ▾` : `Banco: Só Nv Alto ▾`}
                </button>
              </div>
            </div>

            {/* Clean Unified Control Toolbar */}
            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {/* Lead Lock Selector: analyze any Pokémon from Time or PC without having to equip it first! */}
              {onPinLead && (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700">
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
                        setViewingCurrentSetup(false);
                        onPinLead(val === "auto" ? null : Number(val));
                      }}
                      className="max-w-[185px] bg-transparent text-xs font-bold text-slate-900 outline-none"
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
                      onClick={() => {
                        setViewingCurrentSetup(false);
                        onPinLead(leadPickerOptions.activeMon!.uid);
                      }}
                      title="Fixar o Pokémon que está em campo no jogo agora para ver a melhor caçada e banco pra ele"
                      className="rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100"
                    >
                      Testar {formatMonLabel(leadPickerOptions.activeMon)}
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={openCalibrateModal}
                title="Copie tempo, abates e XP/h de ~10 min nesta caçada para ensinar o caminho exato deste mapa — vale pra qualquer time!"
                className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-teal-50/70 px-3 py-1.5 text-xs font-bold text-teal-900 transition hover:bg-teal-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Acertar com o jogo
              </button>

              {currentSetupAnalysis && !sess && (
                <button
                  type="button"
                  onClick={() => setViewingCurrentSetup((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    viewingCurrentSetup
                      ? "border-blue-500 bg-blue-600 text-white hover:bg-blue-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {viewingCurrentSetup ? "Voltar p/ #1" : "Ver o meu de agora"}
                </button>
              )}

              {/* Compact hunt switcher on mobile/tablet/docked (on xl desktop, the right sidebar displays Top-12!) */}
              <button
                onClick={() => setBrowsingList(true)}
                className={`rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 ${
                  !docked ? "xl:hidden" : ""
                }`}
              >
                Outras caçadas ({analyses.length})
              </button>

              <div className={`flex flex-wrap items-center gap-1.5 ${!docked ? "xl:hidden" : ""}`}>
                {player.currentHuntId &&
                  HUNT_MAP.has(player.currentHuntId) &&
                  !analyses.slice(0, 4).some((a) => a.hunt.id === player.currentHuntId) && (
                    <button
                      onClick={() => {
                        setViewingCurrentSetup(false);
                        onSelectHunt(player.currentHuntId!);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        !viewingCurrentSetup && hunt.id === player.currentHuntId
                          ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                          : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      }`}
                    >
                      📍 {currentHuntName}
                    </button>
                  )}
                {analyses.slice(0, 4).map((item, i) => (
                  <button
                    key={item.hunt.id}
                    onClick={() => {
                      setViewingCurrentSetup(false);
                      onSelectHunt(item.hunt.id);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      !viewingCurrentSetup && item.hunt.id === hunt.id
                        ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                        : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    #{i + 1} {item.hunt.name}
                  </button>
                ))}
              </div>
            </div>

            {/* HIGH-VISIBILITY MOVE-ORDER LOSS WARNING BANNER */}
            {(activeAnalysis.moveOrderLossXpPerHour ?? 0) >= 3000 &&
              moveRecommendations.length > 0 && (
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <div className="font-extrabold">
                        Ordem dos golpes do {leadSpecies.name} está te custando{" "}
                        <span className="num text-rose-700">
                          −{formatXpCompact(activeAnalysis.moveOrderLossXpPerHour ?? 0)}/h (−
                          {activeAnalysis.moveOrderLossPct ?? 0}%)
                        </span>
                        !
                      </div>
                      <div className="mt-1 text-[11px] font-semibold leading-snug text-amber-900">
                        Abra <strong>Prioridade dos golpes</strong> no jogo e configure:{" "}
                        <span className="font-extrabold">
                          {moveRecommendations
                            .map((r) => {
                              const tag = r.suggestedRule.off
                                ? " (DESLIGAR)"
                                : r.suggestedRule.se?.some(
                                      (c) => (c.se === "alvos" || c.se === "tela") && c.v <= 1
                                    )
                                  ? " (Usar quando: Selvagens na tela = 1)"
                                  : "";
                              return `${r.priority}. ${r.move.en}${tag}`;
                            })
                            .join(" → ")}
                        </span>
                      </div>
                      {activeAnalysis.leadActualMoveOrderSummary && (
                        <div className="mt-1 text-[10px] font-semibold text-amber-800/90">
                          Lido no jogo agora: {activeAnalysis.leadActualMoveOrderSummary}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFooterTab("moves")}
                    className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs transition hover:bg-amber-700"
                  >
                    Ver Golpes ↓
                  </button>
                </div>
              )}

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
          className={`grid grid-cols-2 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3.5 sm:grid-cols-4 sm:items-end ${
            docked ? "mt-4" : "mt-5 gap-5"
          }`}
        >
          <div className="col-span-2 sm:col-span-1">
            <div
              className={`num font-black tracking-tight text-slate-950 ${
                docked ? "text-2xl" : "text-3xl sm:text-[32px] leading-none"
              }`}
            >
              ≈ {formatXpCompact(activeAnalysis.trainerXpPerHour)}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-500">
              de XP por hora pro treinador
            </div>
            {hasSignificantMoveLoss && (
              <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                <span>Com seus golpes atuais:</span>
                <strong className="num">≈ {formatXpCompact(currentMovesXpPerHour)}/h</strong>
              </div>
            )}
            <div className="mt-0.5 text-xs text-slate-500">
              <strong className="num font-semibold text-slate-700">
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
                  <span className="num ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-amber-900">
                    +{totalBonus}% XP
                  </span>
                ) : null;
              })()}
            </div>
          </div>

          <div>
            <div className="num text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
              {activeAnalysis.leadCapHeadline}
            </div>
            <div className="mt-0.5 text-xs leading-snug text-slate-500">
              {activeAnalysis.leadCapSubtext}
            </div>
          </div>

          <div>
            <div className="num text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
              {formatInt(activeAnalysis.killsPerHour)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">abates por hora</div>
          </div>

          <div>
            <div
              className={`text-xl font-black tracking-tight sm:text-2xl ${
                activeAnalysis.risk === "baixo"
                  ? "text-emerald-700"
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
        <div className={`grid grid-cols-1 gap-3 lg:grid-cols-12 ${docked ? "mt-4" : "mt-5"}`}>
          {/* Lead Card */}
          <div
            className={`bento-card relative flex flex-col justify-between overflow-hidden rounded-2xl lg:col-span-4 lg:row-span-2 ${
              docked ? "min-h-[195px] p-4" : "min-h-[272px] p-5"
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
                  <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
                    Em campo
                  </span>
                  <span
                    className="num rounded-md px-1.5 py-0.5 text-[10px] font-extrabold"
                    style={{ backgroundColor: leadTheme.pillBg, color: leadTheme.pillText }}
                  >
                    ⚔ {formatInt(activeAnalysis.leadForce)}
                  </span>
                </div>
                <div className={`mt-0.5 font-black tracking-tight ${docked ? "text-2xl" : "text-3xl"}`}>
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
                  {activeAnalysis.weaknessSummary.isSuperEffective ? (
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-extrabold"
                      style={{ backgroundColor: leadTheme.pillBg, color: leadTheme.pillText }}
                    >
                      ⚡ 2× Super Efetivo
                    </span>
                  ) : activeAnalysis.weaknessSummary.isPartialSuperEffective ? (
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-extrabold"
                      style={{ backgroundColor: leadTheme.pillBg, color: leadTheme.pillText }}
                    >
                      ⚡ {formatDec(activeAnalysis.weaknessSummary.leadBestMult)}×
                    </span>
                  ) : activeAnalysis.weaknessSummary.leadBestMult < 0.9 ? (
                    <span className="rounded-full bg-rose-600/90 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      ⚠️ {formatDec(activeAnalysis.weaknessSummary.leadBestMult)}×
                    </span>
                  ) : null}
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
                      <span className="num">{Math.floor(leadXp.pct)}%</span>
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
              <div className="num text-xl font-black tracking-tight">
                {formatDec(activeAnalysis.secPerKill)} s por abate
              </div>
              <div className="num mt-0.5 text-xs opacity-95">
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
                  className={`bento-card relative flex flex-col justify-between overflow-hidden rounded-2xl ${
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
                        className="num rounded px-1.5 py-0.5 text-[10px] font-extrabold"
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
                        <span className="num text-[9px] font-bold opacity-90">
                          {Math.floor(bXp.pct)}%
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="relative z-10 mt-2.5 space-y-1">
                    <div>
                      <div className="num text-sm font-black">+{formatPct(b.upliftPct)}</div>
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
              className={`flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-100 text-slate-900 ${
                docked ? "min-h-[120px] p-3" : "min-h-[150px] p-3.5"
              }`}
            >
              <div className="num text-2xl font-black text-slate-950">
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
                onClick={() => setFooterTab("reforcos")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  footerTab === "reforcos"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                Upgrades & Reforços
                {accountUpgradeCount > 0 && (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                    {accountUpgradeCount}
                  </span>
                )}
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
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                {activeAnalysis.movesOutOfSync && (
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                )}
                {activeAnalysis.movesOutOfSync
                  ? "Ordem atual diferente — ajuste na barra de golpes do titular no jogo"
                  : "Ordem recomendada na barra de golpes do titular"}
              </span>
            )}

            {footerTab === "potions" && (
              <span className="text-[11px] font-semibold text-slate-500">
                Reproduza os 3 slots abaixo (Esq → Dir) na barra de poções do jogo
              </span>
            )}
          </div>

          {footerTab === "reforcos" ? (
            <div className="mt-3 space-y-4">
              {/* BLOCK 1: MELHORES UPGRADES DE NÍVEL, EVOLUÇÃO, FUSÃO & BANCO */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      Melhores Upgrades da Sua Conta (Nível, Evolução, Fusão & Banco)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Simulado golpe a golpe em {hunt.name} e na sua melhor rota · 🍬{" "}
                      {formatInt(player.rareCandies)} candies · 🪙 {formatInt(player.gold)} PG
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                    {[
                      { id: "all" as const, label: `Todos (${combinedUpgrades.length})` },
                      { id: "nivel" as const, label: "Nível" },
                      { id: "evolucao" as const, label: "Evolução" },
                      { id: "fusao" as const, label: "Fusão" },
                      { id: "banco" as const, label: "Banco" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setUpgradeFilter(f.id)}
                        className={`rounded-md px-2 py-1 transition ${
                          upgradeFilter === f.id
                            ? "bg-white text-slate-950 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeAnalysis.respawnCapped && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-semibold text-amber-900">
                    ⚡ <strong>Sobra dano em {hunt.name}:</strong> esta caçada já está limitada pelo respawn de 60 s — upgrades de dano nela rendem pouco; prefira <strong>bônus de XP no banco</strong> ou <strong>subir de rota</strong>.
                  </div>
                )}

                {(() => {
                  const shownUpgrades = combinedUpgrades
                    .filter((u) => {
                      if (upgradeFilter === "all") return true;
                      const cat = u.category ?? (u.kind === "bench_evolve" ? "banco" : u.kind === "fusion_power" ? "fusao" : u.kind === "level_up" ? "nivel" : "evolucao");
                      if (upgradeFilter === "fusao") return cat === "fusao" || cat === "refino";
                      return cat === upgradeFilter;
                    })
                    .slice(0, 8);

                  if (shownUpgrades.length === 0) {
                    return (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-600">
                        Nenhum upgrade nesta categoria supera o seu time atual no Nv {player.trainerLevel}. Veja os reforços de captura ou a Árvore abaixo!
                      </div>
                    );
                  }

                  const CAT_BADGE: Record<string, { label: string; cls: string }> = {
                    nivel: { label: "Nível / Candy", cls: "bg-violet-100 text-violet-800" },
                    evolucao: { label: "Evolução", cls: "bg-emerald-100 text-emerald-800" },
                    fusao: { label: "Fusão", cls: "bg-indigo-100 text-indigo-800" },
                    refino: { label: "Refino", cls: "bg-amber-100 text-amber-900" },
                    banco: { label: "Banco", cls: "bg-sky-100 text-sky-800" },
                  };

                  return (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {shownUpgrades.map((up) => {
                        const catKey = up.category ?? (up.kind === "bench_evolve" ? "banco" : up.kind === "fusion_power" ? "fusao" : up.kind === "level_up" ? "nivel" : "evolucao");
                        const catInfo = CAT_BADGE[catKey] ?? CAT_BADGE.nivel;
                        const stoneCheck = checkRequiredStones(up.requiredStones ?? [], player.pedras);
                        const totalGoldNeeded =
                          Math.max(0, up.candiesNeeded - player.rareCandies) * 2500 + (up.fusionGold ?? 0);
                        const canAffordGold = player.gold >= totalGoldNeeded;
                        const isReady = stoneCheck.ok && canAffordGold && !up.fodderMissing;

                        return (
                          <div
                            key={up.id}
                            className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  {up.fromSpeciesId && (
                                    <img
                                      src={getSpriteUrl(up.fromSpeciesId, up.mon?.sh)}
                                      alt=""
                                      className="pixel-sprite h-9 w-9 shrink-0 object-contain"
                                    />
                                  )}
                                  {up.toSpeciesId && up.toSpeciesId !== up.fromSpeciesId && (
                                    <>
                                      <span className="text-[10px] font-bold text-slate-400">→</span>
                                      <img
                                        src={getSpriteUrl(up.toSpeciesId, up.mon?.sh)}
                                        alt=""
                                        className="pixel-sprite h-9 w-9 shrink-0 object-contain"
                                      />
                                    </>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1">
                                      <span className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${catInfo.cls}`}>
                                        {catInfo.label}
                                      </span>
                                      {up.forCurrentHunt && (
                                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold text-blue-700">
                                          Nesta caçada
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 truncate text-xs font-extrabold text-slate-950" title={up.title}>
                                      {up.title}
                                    </div>
                                    <div className="truncate text-[10px] text-slate-500" title={up.subtitle}>
                                      {up.subtitle}
                                    </div>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">
                                    +{formatPct(up.gainPct)}
                                  </span>
                                  <div className="num mt-0.5 text-[10px] font-bold text-emerald-700">
                                    +{formatXpCompact(up.gainXpPerHour)}/h
                                  </div>
                                </div>
                              </div>

                              <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px]">
                                <span className="num rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                                  {formatXpCompact(up.beforeXpPerHour)} → <strong>{formatXpCompact(up.afterXpPerHour)}/h</strong>
                                </span>
                                {up.candiesNeeded > 0 ? (
                                  <span
                                    className={`rounded px-1.5 py-0.5 font-bold ${
                                      player.rareCandies >= up.candiesNeeded
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-blue-50 text-blue-700"
                                    }`}
                                  >
                                    🍬 {up.candiesNeeded} {up.candiesNeeded === 1 ? "candy" : "candies"}
                                    {(up.expectedCandies ?? 0) > up.candiesNeeded &&
                                      ` · média ~${formatInt(up.expectedCandies!)} com falhas`}
                                    {up.roiPerCandy > 0 && ` (+${formatXpCompact(up.roiPerCandy)}/candy)`}
                                  </span>
                                ) : (
                                  <span className="rounded bg-blue-50 px-1.5 py-0.5 font-bold text-blue-700">
                                    0 candies
                                  </span>
                                )}
                                {up.trainHoursFree != null && up.trainHoursFree > 0 && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                                    ou ~{formatDec(up.trainHoursFree, 1)}h grátis
                                  </span>
                                )}
                                {up.unlocksNote && (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-900">
                                    {up.unlocksNote}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-1.5 text-[10px]">
                              <span
                                className={`rounded px-1.5 py-0.5 font-bold ${
                                  isReady
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-800"
                                }`}
                              >
                                {!stoneCheck.ok
                                  ? `Falta ${stoneCheck.missing.map((s) => STONE_LABEL_PT[s]).join(" + ")}`
                                  : up.fodderMissing
                                    ? "Falta 1 cópia p/ fundir"
                                    : !canAffordGold
                                      ? `Faltam ${formatInt(totalGoldNeeded - player.gold)} PG`
                                      : "Pronto agora"}
                              </span>
                              <div className="flex items-center gap-2">
                                {up.targetHuntId !== hunt.id && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectHunt(up.targetHuntId)}
                                    className="font-bold text-blue-600 hover:underline"
                                  >
                                    Ver {up.targetHuntName} →
                                  </button>
                                )}
                                {up.mon && onSimulateMon && (
                                  <button
                                    type="button"
                                    onClick={() => onSimulateMon(up.mon!.uid, up.targetHuntId)}
                                    className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-200"
                                  >
                                    Simular
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* BLOCK 2: Top 5 Catch / Evolve Reinforcements for THIS hunt */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    Top Reforços pra {hunt.name} (Capturar ou Evoluir agora)
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Simulado na luta exata golpe a golpe (espécies disponíveis até Nv {player.trainerLevel})
                  </span>
                </div>
                {reinforcements.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                    Seu elenco já cobre as melhores peças disponíveis para esta caçada no Nv {player.trainerLevel}!
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {reinforcements.map((rf) => {
                      const th = getTypeTheme(rf.species.types[0]);
                      return (
                        <div
                          key={rf.sp}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
                                style={{ backgroundColor: th.cardBg }}
                              >
                                <img
                                  src={getSpriteUrl(rf.sp)}
                                  alt={rf.species.name}
                                  className="pixel-sprite h-9 w-9 object-contain"
                                />
                              </div>
                              <div>
                                <div className="text-xs font-extrabold text-slate-950">
                                  {rf.species.name}
                                </div>
                                <div className="text-[11px] font-semibold text-slate-600">
                                  {rf.fromSp
                                    ? `Evoluir ${SPECIES_MAP.get(rf.fromSp)?.name ?? rf.fromSp}`
                                    : "Capturar novo"}{" "}
                                  · {rf.role === "campo" ? "Em campo" : "No banco"}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-black text-emerald-800">
                              +{formatPct(rf.gainPct)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/70 pt-1.5 text-[11px] text-slate-600">
                            <span>
                              {rf.replacesSp
                                ? `Entra no lugar de ${SPECIES_MAP.get(rf.replacesSp)?.name ?? rf.replacesSp}`
                                : "Preenche vaga livre"}
                            </span>
                            {!rf.fromSp && rf.whereToCatch && (
                              <button
                                type="button"
                                onClick={() => onSelectHunt(rf.whereToCatch!.huntId)}
                                className="font-bold text-blue-600 hover:underline"
                              >
                                Pegar em {rf.whereToCatch.huntName} ({rf.whereToCatch.sharePct}%) →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Exact Next Point in Trainer Tree for THIS hunt & team */}
              {treeNextPoints.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-extrabold text-slate-900">
                    Próximo ponto na Árvore de Talentos (ganho real nesta caçada)
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {treeNextPoints.map((tp, idx) => (
                      <div
                        key={tp.key}
                        className={`rounded-lg border px-2.5 py-2 text-xs ${
                          tp.full
                            ? "border-slate-200 bg-slate-50 text-slate-400"
                            : idx === 0 && tp.gainPct > 0
                              ? "border-emerald-300 bg-emerald-50/70 text-emerald-950"
                              : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        <div className="truncate font-bold">{tp.label.split(" (")[0]}</div>
                        <div className="mt-0.5 text-sm font-black">
                          {tp.full ? "Máximo" : `+${formatDec(tp.gainPct)}%`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : footerTab === "moves" ? (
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

              {/* 3 Safe Preset Recipes (Read-Only Manual Configuration Guide) */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {ballAudit.presets.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-extrabold text-slate-900">
                          {preset.label}
                        </span>
                        {preset.activatesPaidBalls ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                            Usa PG
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800">
                            0 PG
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-600">
                        {preset.description}
                      </p>
                    </div>

                    <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[10px]">
                      {preset.rules.slice(0, 3).map((r, idx) => (
                        <div
                          key={r.bola}
                          className="flex items-center justify-between gap-1.5 rounded bg-slate-50 px-2 py-1"
                        >
                          <span className="font-bold text-slate-700">
                            {idx + 1}. {BALL_META[r.bola].name}
                          </span>
                          <span
                            className={`truncate font-semibold ${
                              r.on ? "text-blue-700" : "text-slate-400"
                            }`}
                            title={formatBallRuleSummary(r)}
                          >
                            {formatBallRuleSummary(r)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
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
                      className={`inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 text-xs ${
                        s.isRare
                          ? "border-amber-300 bg-amber-50 text-amber-950"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <img
                        src={getSpriteUrl(s.sp)}
                        alt={sp?.name ?? s.sp}
                        className="pixel-sprite h-5 w-5 object-contain"
                      />
                      <span className="font-semibold">{sp?.name ?? s.sp}</span>
                      {s.isRare && (
                        <span className="rounded bg-amber-200 px-1 text-[9px] font-black text-amber-900">
                          ★ Raro
                        </span>
                      )}
                      <span className="text-slate-400">{Math.round(s.weight * 100)}%</span>
                    </div>
                  );
                })}
              </div>
              {hunt.spawns.some((s) => s.isRare) && (
                <p className="text-[11px] text-slate-500">
                  O jogo não mostra a chance exata de cada spawn: contamos partes iguais entre os comuns e ¼ para o raro (★).
                </p>
              )}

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

      {/* COMPACT TURBO XP & UPGRADES TEASER STRIP */}
      {featuredUpgrade && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
            <div className="text-xs text-indigo-950">
              <strong className="font-extrabold">
                Melhor Upgrade (+{formatPct(featuredUpgrade.gainPct)} · +{formatXpCompact(featuredUpgrade.gainXpPerHour)}/h):
              </strong>{" "}
              {featuredUpgrade.title} →{" "}
              <strong className="num">≈ {formatXpCompact(featuredUpgrade.afterXpPerHour)}/h</strong> (
              {featuredUpgrade.candiesNeeded > 0
                ? `🍬 ${featuredUpgrade.candiesNeeded} candies`
                : "0 candies"}
              ).
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFooterTab("reforcos")}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
            >
              Ver upgrades aqui ↑
            </button>
            <button
              onClick={onOpenPlanTab}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
            >
              Plano completo
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
        </div>

        {/* STICKY RIGHT SIDEBAR: LIVE TOP-12 RANKED HUNTS (DESKTOP XL) */}
        {!docked && (
          <aside className="hidden xl:block xl:sticky xl:top-20">
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-black tracking-tight text-slate-950">
                    Top Caçadas
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500">
                    Clique para comparar em 0 ms
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBrowsingList(true)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700 transition hover:bg-slate-100"
                >
                  Todas ({analyses.length})
                </button>
              </div>

              {/* Quick pin for current in-game hunt if outside Top 12 */}
              {player.currentHuntId &&
                HUNT_MAP.has(player.currentHuntId) &&
                !analyses.slice(0, 12).some((a) => a.hunt.id === player.currentHuntId) && (
                  <div className="border-b border-slate-100 bg-emerald-50/60 px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        setViewingCurrentSetup(false);
                        onSelectHunt(player.currentHuntId!);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-50"
                    >
                      <span className="truncate">📍 {currentHuntName}</span>
                      <span className="shrink-0 text-[10px] font-extrabold text-emerald-600">
                        Atual
                      </span>
                    </button>
                  </div>
                )}

              <div className="max-h-[calc(100vh-210px)] divide-y divide-slate-100 overflow-y-auto">
                {(() => {
                  const metricOf = (a: HuntAnalysis) =>
                    goal === "pokemon_xp"
                      ? a.pokemonXpPerHour
                      : goal === "kills"
                        ? a.killsPerHour
                        : a.trainerXpPerHour;
                  const topVal = Math.max(1, metricOf(analyses[0] ?? activeAnalysis));
                  return analyses.slice(0, 12).map((item, idx) => {
                    const val = metricOf(item);
                    const pct = Math.min(100, Math.max(8, Math.round((val / topVal) * 100)));
                    const isSel = !viewingCurrentSetup && item.hunt.id === hunt.id;
                    const isCur = item.hunt.id === player.currentHuntId;
                    return (
                      <button
                        key={item.hunt.id}
                        type="button"
                        onClick={() => {
                          setViewingCurrentSetup(false);
                          onSelectHunt(item.hunt.id);
                        }}
                        className={`flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition ${
                          isSel
                            ? "bg-blue-50/80 ring-1 ring-inset ring-blue-300/70"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`num inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-black ${
                                idx === 0
                                  ? "bg-amber-100 text-amber-800"
                                  : idx <= 2
                                    ? "bg-blue-100 text-blue-700"
                                    : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="truncate text-xs font-extrabold text-slate-900">
                              {item.hunt.name}
                            </span>
                            {isCur && (
                              <span
                                title="Sua caçada atual no jogo"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                              />
                            )}
                          </div>
                          <span className="num shrink-0 text-xs font-black text-slate-950">
                            {goal === "kills"
                              ? `${formatInt(val)}/h`
                              : formatXpCompact(val)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <img
                              src={getSpriteUrl(item.lead.sp, item.lead.sh)}
                              alt={item.leadSpecies.name}
                              className="pixel-sprite h-5 w-5 shrink-0 object-contain"
                            />
                            <span className="truncate text-[11px] font-semibold text-slate-600">
                              {item.leadSpecies.name}
                            </span>
                            {item.calibratedMinutes ? (
                              <span className="rounded bg-teal-100 px-1 text-[9px] font-bold text-teal-800">
                                ✓
                              </span>
                            ) : isHuntMeasuredInGame(item.hunt.id) ? (
                              <span className="rounded bg-emerald-50 px-1 text-[9px] font-bold text-emerald-700">
                                ✓
                              </span>
                            ) : null}
                          </div>

                          <span
                            className={`num text-[10px] font-bold ${
                              item.risk === "alto"
                                ? "text-rose-600"
                                : item.risk === "médio"
                                  ? "text-amber-600"
                                  : "text-slate-400"
                            }`}
                          >
                            Nv {item.hunt.listLv}
                            {item.risk !== "baixo" ? ` · ${item.risk}` : ""}
                          </span>
                        </div>

                        <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full ${
                              isSel
                                ? "bg-blue-600"
                                : idx === 0
                                  ? "bg-emerald-500"
                                  : "bg-slate-400/70"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  });
                })()}
              </div>

              <div className="border-t border-slate-100 bg-slate-50/70 p-2.5">
                <button
                  type="button"
                  onClick={() => setBrowsingList(true)}
                  className="flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  Ver todas as {analyses.length} caçadas
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* MANUAL "ACERTAR COM O JOGO" PHYSICAL MAP CALIBRATION MODAL */}
      {calibrateOpen && (
        <div
          onClick={() => setCalibrateOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-base font-extrabold text-slate-950">
                  <SlidersHorizontal className="h-4 w-4 text-teal-600" />
                  Acertar com o jogo — {hunt.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Copie tempo, abates e XP/h depois de ~10 min caçando aqui. O analisador descobre o ritmo exato do caminho deste mapa e passa a acertar <strong>qualquer outro time</strong> seu aqui!
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalibrateOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Tempo (min)</span>
                <input
                  type="number"
                  min={2}
                  max={300}
                  value={calMinutes}
                  onChange={(e) => setCalMinutes(e.target.value)}
                  placeholder="10"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Abates (opc.)</span>
                <input
                  type="number"
                  min={0}
                  value={calKills}
                  onChange={(e) => setCalKills(e.target.value)}
                  placeholder="180"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">XP/h real</span>
                <input
                  type="text"
                  value={calXpH}
                  onChange={(e) => setCalXpH(e.target.value)}
                  placeholder="152k"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                />
              </label>
            </div>

            {calError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {calError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {activeAnalysis.calibratedMinutes ? (
                <button
                  type="button"
                  onClick={() => {
                    removeMapCalibration(hunt.id);
                    syncUserCalibrationToCore();
                    setCalibrateOpen(false);
                    onCalibrationChanged?.(`Calibração personalizada de "${hunt.name}" removida.`);
                  }}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  Remover calibração deste mapa
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">
                  Salvo só no seu navegador (100% local)
                </span>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCalibrateOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveManualCalibration}
                  className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-teal-700"
                >
                  Salvar no mapa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE CAPTURES MODAL ("Ver todas") */}
      {capturesOpen && (
        <div
          onClick={() => setCapturesOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-950">
                  Capturas & Arremessos da Sessão ({capturesSummary.totalThrows})
                </h3>
                <p className="text-xs text-slate-500">
                  Taxa real: <strong>{capturesSummary.catchRatePct}%</strong> ({capturesSummary.totalCaught} capturados / {capturesSummary.totalMissed} escaparam) ·{" "}
                  <strong className="text-emerald-700">{capturesSummary.highlightsCount} destaque(s)</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCapturesOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {capturesSummary.perSpecies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/80 px-5 py-2.5 text-[11px]">
                {capturesSummary.perSpecies.slice(0, 8).map((s) => (
                  <span
                    key={s.sp}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-700"
                  >
                    <img src={getSpriteUrl(s.sp)} alt="" className="pixel-sprite h-4 w-4" />
                    {s.name}: <strong>{s.caught}/{s.throws}</strong> ({s.catchPct}%)
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 border-b border-slate-100 px-5 py-2.5 text-xs">
              {[
                { id: "all" as const, label: `Todos (${capturesSummary.totalThrows})` },
                { id: "highlights" as const, label: `Destaques (${capturesSummary.highlightsCount})` },
                { id: "caught" as const, label: `Capturados (${capturesSummary.totalCaught})` },
                { id: "missed" as const, label: `Escaparam (${capturesSummary.totalMissed})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCaptureFilter(f.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                    captureFilter === f.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5 py-2">
              {capturesSummary.items
                .filter((it) => {
                  if (captureFilter === "highlights") {
                    return it.verdict === "shiny" || it.verdict === "melhor" || it.verdict === "nova";
                  }
                  if (captureFilter === "caught") return it.event.caught;
                  if (captureFilter === "missed") return !it.event.caught;
                  return true;
                })
                .map((it) => (
                  <div key={it.event.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={getSpriteUrl(it.event.sp, it.event.shiny)}
                        alt={it.speciesName}
                        className={`pixel-sprite h-9 w-9 shrink-0 object-contain ${
                          it.event.caught ? "" : "opacity-45 grayscale"
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-slate-900">{it.speciesName}</span>
                          {it.tier && (
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${TIER_COLORS[it.tier]}`}>
                              {it.tier}
                            </span>
                          )}
                          {it.scoreInt !== null && (
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-800">
                              {it.scoreInt}/10
                            </span>
                          )}
                          {it.rarityLabel && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              {it.rarityLabel}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          {it.verdictText}
                          {it.comparedBestLabel ? ` (seu melhor: ${it.comparedBestLabel})` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-slate-500">
                      <div className="font-bold text-slate-700">
                        {it.ballLabel} · {Math.round(it.event.chance * 100)}%
                      </div>
                      {it.event.caught && (
                        <div>Oak: {formatInt(it.oakPayout)} PG</div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
