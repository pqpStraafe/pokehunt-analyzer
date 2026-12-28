import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  Coins,
  Compass,
  GitMerge,
  Layers,
  Loader2,
  Map,
  Sparkles,
  Swords,
  TrendingUp,
  TreePine,
  Zap,
} from "lucide-react";
import { STONE_LABEL_PT, checkRequiredStones, getSpriteUrl } from "../engine/pokehuntMath";
import { buildLevelingRoadmap, evaluateEconomy } from "../engine/progression";
import type {
  ActionableAdvice,
  AdviceCategory,
  HuntAnalysis,
  HyperXpPlan,
  HyperXpStep,
  PlayerState,
} from "../engine/types";
import { formatInt, formatPct, formatXpCompact } from "../utils/format";

interface Props {
  player: PlayerState;
  analyses: HuntAnalysis[];
  advice: ActionableAdvice[];
  hyperPlan: HyperXpPlan;
  onAction: (item: ActionableAdvice) => Promise<void> | void;
  onExecuteUpgrade: (step: HyperXpStep) => Promise<void>;
  onSelectHunt: (huntId: string) => void;
  onOpenPokemon: (uid: number) => void;
  onSimulateMon: (uid: number, huntId?: string) => void;
}

const CATEGORY_META: Record<
  AdviceCategory,
  { label: string; icon: React.ReactNode; color: string }
> = {
  hunt: { label: "Caçada & Time", icon: <Compass className="h-4 w-4" />, color: "bg-blue-100 text-blue-700" },
  fusao: { label: "Fusão (Lab)", icon: <GitMerge className="h-4 w-4" />, color: "bg-indigo-100 text-indigo-700" },
  evolucao: { label: "Evolução", icon: <Sparkles className="h-4 w-4" />, color: "bg-emerald-100 text-emerald-700" },
  combo: { label: "Combo de Time", icon: <Layers className="h-4 w-4" />, color: "bg-amber-100 text-amber-800" },
  nivel: { label: "Rare Candy / Nível", icon: <TrendingUp className="h-4 w-4" />, color: "bg-violet-100 text-violet-700" },
  bestiario: { label: "Bestiário", icon: <BookOpen className="h-4 w-4" />, color: "bg-teal-100 text-teal-700" },
  arvore: { label: "Árvore", icon: <TreePine className="h-4 w-4" />, color: "bg-lime-100 text-lime-800" },
  golpes: { label: "Golpes", icon: <Swords className="h-4 w-4" />, color: "bg-rose-100 text-rose-700" },
  economia: { label: "Economia & Bolas", icon: <Coins className="h-4 w-4" />, color: "bg-amber-100 text-amber-900" },
  ginasio: { label: "Ginásios & Rotas", icon: <Award className="h-4 w-4" />, color: "bg-sky-100 text-sky-800" },
};

type PlanSection = "all" | "hyper" | "economy" | "roadmap";

export const AdvisorView: React.FC<Props> = ({
  player,
  analyses,
  advice,
  hyperPlan,
  onAction,
  onExecuteUpgrade,
  onSelectHunt,
  onOpenPokemon,
  onSimulateMon,
}) => {
  const [section, setSection] = useState<PlanSection>("all");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const armConfirm = (id: string) => {
    if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    setConfirmId(id);
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmId(null);
      confirmTimerRef.current = null;
    }, 6500);
  };

  const runWithBusy = async (id: string, fn: () => Promise<void> | void) => {
    if (busyId !== null) return;
    setConfirmId(null);
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  const econ = useMemo(() => evaluateEconomy(player, analyses[0]), [player, analyses]);
  const roadmap = useMemo(() => buildLevelingRoadmap(player, analyses), [player, analyses]);
  const highCount = advice.filter((a) => a.priority === "alta").length;

  return (
    <div className="space-y-5">
      {/* Header + Section Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-950">
            Plano de Ação, Economia & Turbo XP
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {highCount} ação(ões) prioritária(s) · 🍬 {formatInt(player.rareCandies)} Rare Candies · 🪙{" "}
            {formatInt(player.gold)} PokeGold
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: "all" as const, label: `Ações (${advice.length})` },
            { id: "hyper" as const, label: "Turbo XP (Candies)" },
            { id: "economy" as const, label: "Economia & Bolas" },
            {
              id: "roadmap" as const,
              label:
                player.trainerLevel >= 100
                  ? "Roteiro Endgame"
                  : `Roteiro Nv ${player.trainerLevel}→${Math.min(100, player.trainerLevel + 25)}`,
            },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                section === s.id
                  ? "bg-white text-slate-950 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: ACTIONABLE ADVICE CARDS */}
      {section === "all" && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {advice.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-emerald-200 bg-emerald-50 p-8 text-center">
              <div className="text-lg font-bold text-emerald-900">
                Sua conta está super bem otimizada!
              </div>
              <p className="mt-1 text-sm text-emerald-700">
                Confira as abas Turbo XP, Economia & Bolas e Roteiro acima para planejar os próximos níveis.
              </p>
            </div>
          ) : (
            advice.map((item) => {
              const meta = CATEGORY_META[item.category];
              return (
                <div
                  key={item.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-2xs transition hover:shadow-sm ${
                    item.priority === "alta"
                      ? "border-blue-200 ring-1 ring-blue-100"
                      : "border-slate-200"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.color}`}
                      >
                        {meta.icon}
                        {meta.label}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
                          {item.impactBadge}
                        </span>
                        {item.priority === "alta" && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Alta
                          </span>
                        )}
                      </div>
                    </div>

                    <h3 className="mt-2.5 text-sm font-extrabold text-slate-950">{item.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.description}</p>
                  </div>

                  {item.actionPayload && (() => {
                    const p = item.actionPayload!;
                    const isBusy = busyId === item.id;
                    const isConfirming = confirmId === item.id;

                    // Direct executable actions in-game!
                    if (p.kind === "execute-upgrade" && p.upgradeStep) {
                      const up = p.upgradeStep;
                      const missing = Math.max(0, up.candiesNeeded - player.rareCandies);
                      const goldCost = missing * 2500 + (up.fusionGold ?? 0);
                      const canAfford = player.gold >= goldCost;
                      const stoneCheck = checkRequiredStones(up.requiredStones ?? [], player.pedras);
                      const isEvolving = Boolean(up.toSpeciesId && up.toSpeciesId !== up.fromSpeciesId);
                      // Always 2-click confirm any resource spend OR irreversible evolution/fusion!
                      const needsConfirm =
                        up.candiesNeeded > 0 ||
                        up.fodderUid != null ||
                        isEvolving ||
                        Boolean(up.needsToken || up.needsStone);
                      const costSummary = [
                        up.candiesNeeded > 0
                          ? goldCost > 0
                            ? `${up.candiesNeeded} candies (${formatInt(goldCost)} PG)`
                            : `${up.candiesNeeded} candies`
                          : null,
                        up.fodderUid != null ? "Fusão" : null,
                        isEvolving ? "Evoluir" : null,
                      ]
                        .filter(Boolean)
                        .join(" + ");

                      return (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <button
                            disabled={busyId !== null || !canAfford || !stoneCheck.ok}
                            onClick={() => {
                              if (needsConfirm && !isConfirming) {
                                armConfirm(item.id);
                              } else {
                                runWithBusy(item.id, () => onAction(item));
                              }
                            }}
                            title={
                              !stoneCheck.ok
                                ? `Falta ${stoneCheck.missing.map((s) => STONE_LABEL_PT[s]).join(", ")}`
                                : !canAfford
                                  ? `Faltam ${formatInt(goldCost - player.gold)} PG`
                                  : undefined
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition disabled:opacity-45 ${
                              isConfirming
                                ? "bg-amber-600 text-white hover:bg-amber-700"
                                : "bg-blue-600 text-white hover:bg-blue-700"
                            }`}
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Executando no jogo...
                              </>
                            ) : !stoneCheck.ok ? (
                              <>Falta {stoneCheck.missing.map((s) => STONE_LABEL_PT[s]).join(" + ")}</>
                            ) : !canAfford ? (
                              <>Faltam {formatInt(goldCost - player.gold)} PG</>
                            ) : isConfirming ? (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Confirmar: {costSummary || "Executar"} →
                              </>
                            ) : (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Fazer tudo agora
                              </>
                            )}
                          </button>

                          <button
                            onClick={() => onSelectHunt(up.targetHuntId)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-blue-700"
                          >
                            Ver caçada
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    }

                    if (p.kind === "evolve-mon" || p.kind === "fuse-mon") {
                      // Both evolution (irreversible / may consume Stone/Magic Token) and fusion require 2-click confirmation!
                      const needsConfirm = true;
                      return (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <button
                            disabled={busyId !== null}
                            onClick={() => {
                              if (needsConfirm && !isConfirming) armConfirm(item.id);
                              else runWithBusy(item.id, () => onAction(item));
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold text-white transition disabled:opacity-45 ${
                              isConfirming
                                ? "bg-amber-600 hover:bg-amber-700"
                                : p.kind === "evolve-mon"
                                  ? "bg-emerald-600 hover:bg-emerald-700"
                                  : "bg-indigo-600 hover:bg-indigo-700"
                            }`}
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Executando...
                              </>
                            ) : isConfirming ? (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                {p.kind === "evolve-mon"
                                  ? "Confirmar evolução irreversível →"
                                  : "Confirmar fusão no jogo →"}
                              </>
                            ) : (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                {p.kind === "evolve-mon" ? "Evoluir agora no jogo" : "Fundir agora no jogo"}
                              </>
                            )}
                          </button>

                          {typeof p.monUid === "number" && (
                            <button
                              onClick={() => onOpenPokemon(p.monUid!)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-blue-700"
                            >
                              Inspecionar
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    }

                    if (p.kind === "apply-bolas") {
                      return (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <button
                            disabled={busyId !== null}
                            onClick={() => {
                              if (!isConfirming) armConfirm(item.id);
                              else runWithBusy(item.id, () => onAction(item));
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold text-white transition disabled:opacity-45 ${
                              isConfirming
                                ? "bg-amber-600 hover:bg-amber-700"
                                : "bg-blue-600 hover:bg-blue-700"
                            }`}
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Aplicando...
                              </>
                            ) : isConfirming ? (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Confirmar preset de Pokébolas →
                              </>
                            ) : (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Corrigir Pokébolas agora
                              </>
                            )}
                          </button>
                        </div>
                      );
                    }

                    const isDirectBtn =
                      p.kind === "equip-hunt" ||
                      p.kind === "equip-team" ||
                      p.kind === "apply-moves" ||
                      p.kind === "apply-potions";

                    return (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <button
                          disabled={busyId !== null}
                          onClick={() => runWithBusy(item.id, () => onAction(item))}
                          className={
                            isDirectBtn
                              ? "inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-blue-700 disabled:opacity-45"
                              : "inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700"
                          }
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Aplicando...
                            </>
                          ) : (
                            <>
                              {isDirectBtn && <Zap className="h-3.5 w-3.5" />}
                              {p.kind === "equip-hunt"
                                ? "Equipar e ir pra lá"
                                : p.kind === "equip-team"
                                  ? "Equipar time agora"
                                  : p.kind === "apply-moves"
                                    ? "Sincronizar golpes agora"
                                    : p.kind === "apply-potions"
                                      ? "Ajustar poções agora"
                                      : p.kind === "open-progress"
                                        ? "Abrir Central de Progresso"
                                        : p.kind === "open-pokemon"
                                          ? "Inspecionar Pokémon"
                                          : "Abrir caçada"}
                              {!isDirectBtn && <ArrowRight className="h-3.5 w-3.5" />}
                            </>
                          )}
                        </button>

                        {isDirectBtn && p.huntId && (
                          <button
                            onClick={() => onSelectHunt(p.huntId!)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-blue-700"
                          >
                            Ver caçada
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SECTION 2: HYPER-XP RARE CANDY & EVOLUTION PLANNER */}
      {section === "hyper" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-5">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-700">
                🚀 Motor de XP Insano · Rare Candy (2.500 PG/un) + Evolução Kanto + Fusão
              </div>
              <div className="mt-1 text-sm text-slate-700">
                Seu inventário: <strong>🍬 {formatInt(player.rareCandies)} Rare Candies</strong> ·{" "}
                <strong>🪙 {formatInt(player.gold)} PokeGold</strong> (compra até{" "}
                <strong>{formatInt(Math.floor(player.gold / 2500))}</strong> candies na loja).
              </div>
            </div>
            {hyperPlan.totalGainPct > 0 && (
              <div className="rounded-xl bg-emerald-600 px-4 py-2 text-right text-white">
                <div className="text-[10px] font-bold uppercase text-emerald-100">Potencial Máximo</div>
                <div className="text-lg font-extrabold">
                  ≈ {formatXpCompact(hyperPlan.projectedMaxXpPerHour)}/h (+{formatPct(hyperPlan.totalGainPct)})
                </div>
              </div>
            )}
          </div>

          {hyperPlan.topUpgrades.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              Seus principais carries já estão no teto de nível e evoluídos! Foque em capturar Tier A/S ou empilhar XP no banco abaixo.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {hyperPlan.topUpgrades.map((up) => {
                const hasEnough = player.rareCandies >= up.candiesNeeded;
                const canAffordGold = player.gold >= up.goldCostToBuyCandies;
                return (
                  <div
                    key={up.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {up.fromSpeciesId && (
                            <img
                              src={getSpriteUrl(up.fromSpeciesId, up.mon?.sh)}
                              alt=""
                              className="pixel-sprite h-10 w-10 object-contain"
                            />
                          )}
                          {up.toSpeciesId && up.toSpeciesId !== up.fromSpeciesId && (
                            <>
                              <span className="text-xs font-bold text-slate-400">→</span>
                              <img
                                src={getSpriteUrl(up.toSpeciesId, up.mon?.sh)}
                                alt=""
                                className="pixel-sprite h-10 w-10 object-contain"
                              />
                            </>
                          )}
                          <div>
                            <div className="text-sm font-extrabold text-slate-950">{up.title}</div>
                            <div className="text-xs text-slate-500">{up.subtitle}</div>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-800">
                          +{formatPct(up.gainPct)} XP/h
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-lg bg-slate-100 px-2 py-1 font-semibold text-slate-700">
                          {formatXpCompact(up.beforeXpPerHour)} →{" "}
                          <strong className="text-emerald-700">{formatXpCompact(up.afterXpPerHour)}/h</strong>
                        </span>
                        {up.candiesNeeded > 0 ? (
                          <span
                            className={`rounded-lg px-2 py-1 font-bold ${
                              hasEnough
                                ? "bg-emerald-50 text-emerald-700"
                                : canAffordGold
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            🍬 {up.candiesNeeded} candies{" "}
                            {hasEnough
                              ? "(já tem!)"
                              : `(${formatInt(up.goldCostToBuyCandies)} PG na loja)`}
                          </span>
                        ) : (
                          <span className="rounded-lg bg-blue-50 px-2 py-1 font-bold text-blue-700">
                            0 candies
                          </span>
                        )}
                        {up.needsToken && (
                          <span className="rounded-lg bg-purple-50 px-2 py-1 font-bold text-purple-700">
                            Magic Token
                          </span>
                        )}
                      </div>

                      <ol className="mt-2.5 list-decimal space-y-0.5 pl-4 text-xs text-slate-600">
                        {up.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ol>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                      {up.mon && (() => {
                        const rowKey = `hyper-btn-${up.id}`;
                        const isBusy = busyId === rowKey;
                        const isConfirming = confirmId === rowKey;
                        const totalGoldNeeded = Math.max(0, up.candiesNeeded - player.rareCandies) * 2500 + (up.fusionGold ?? 0);
                        const canAfford = player.gold >= totalGoldNeeded;
                        const stoneCheck = checkRequiredStones(up.requiredStones ?? [], player.pedras);
                        const isEvolving = Boolean(up.toSpeciesId && up.toSpeciesId !== up.fromSpeciesId);
                        const needsConfirm =
                          up.candiesNeeded > 0 ||
                          up.fodderUid != null ||
                          isEvolving ||
                          Boolean(up.needsToken || up.needsStone);
                        return (
                          <button
                            disabled={busyId !== null || !canAfford || !stoneCheck.ok}
                            onClick={() => {
                              if (needsConfirm && !isConfirming) armConfirm(rowKey);
                              else runWithBusy(rowKey, () => onExecuteUpgrade(up));
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold text-white transition disabled:opacity-45 ${
                              isConfirming
                                ? "bg-amber-600 hover:bg-amber-700"
                                : "bg-blue-600 hover:bg-blue-700"
                            }`}
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Executando...
                              </>
                            ) : !stoneCheck.ok ? (
                              <>Falta {stoneCheck.missing.map((s) => STONE_LABEL_PT[s]).join("+")}</>
                            ) : !canAfford ? (
                              <>Ouro insuficiente</>
                            ) : isConfirming ? (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Confirmar e executar →
                              </>
                            ) : (
                              <>
                                <Zap className="h-3.5 w-3.5" />
                                Fazer tudo agora
                              </>
                            )}
                          </button>
                        );
                      })()}
                      <button
                        onClick={() => onSelectHunt(up.targetHuntId)}
                        className="text-xs font-bold text-slate-600 hover:text-blue-700"
                      >
                        Ver {up.targetHuntName} →
                      </button>
                      {up.mon && (
                        <button
                          onClick={() => onSimulateMon(up.mon!.uid, up.targetHuntId)}
                          className="ml-auto rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                        >
                          Simular
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {hyperPlan.missingXpTargets.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                🎯 Alvos de Captura / Mercado para Empilhar XP & Rare Candy no Banco
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {hyperPlan.missingXpTargets.map((m) => (
                  <div key={m.speciesId} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3">
                    <img
                      src={getSpriteUrl(m.speciesId)}
                      alt={m.name}
                      className="pixel-sprite h-10 w-10 shrink-0 object-contain"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-900">{m.name}</span>
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                          {m.speciesId === "porygon" ? "+10% Candy" : `+${formatPct(m.estimatedGainPct)} XP/h`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-600">{m.why}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: ECONOMY & POKÉBALL PROFIT OPTIMIZER */}
      {section === "economy" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
              <Coins className="h-4 w-4 text-amber-600" />
              Por que muitos jogadores ficam com Lucro/h negativo — e como lucrar +{formatInt(econ.estOptimalProfitPerHour)} PG/h
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-950/90">
              Selvagens não dropam PokeGold direto — o dinheiro vem do <strong>Prof. Oak</strong>{" "}
              (paga <strong>60 / 75 / 90 / 120 / 180 PG</strong> por Tier D/C/B/A/S, até 333 PG Shiny).
              A barra de bolas lê da <strong>esquerda → direita</strong>: se você deixar Great ou Ultra sem filtro de Tier,
              cada Tier D capturado dá prejuízo!
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Pokébola</th>
                    <th className="px-4 py-3 text-right">Preço</th>
                    <th className="px-4 py-3 text-right">Custo/Captura</th>
                    <th className="px-4 py-3 text-right">Retorno Oak</th>
                    <th className="px-4 py-3 text-center">Veredito</th>
                    <th className="px-4 py-3">Regra Recomendada (Barra 3 Slots)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {econ.rows.map((r) => (
                    <tr key={r.ball}>
                      <td className="px-4 py-3 font-extrabold text-slate-900">{r.label}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-700">
                        {r.price === 0 ? "Grátis" : `${r.price} PG`}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">~{r.estCostPerCatch} PG</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-700">~{r.avgOakReturn} PG</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            r.netPerCatch > 10
                              ? "bg-emerald-100 text-emerald-800"
                              : r.netPerCatch >= 0
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {r.verdict}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{r.recommendedRule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-700">
            <strong>Dica de Poções (2ª maior causa de prejuízo):</strong> Free Potion (20%, 0 PG) em 80% HP + Potion (30%, 20 PG) em 50% HP seguram qualquer caçada segura sem sangrar ouro. Evite Hyper (380 PG), Max (1.600 PG) e Revive (2.500 PG) em farm normal — se está precisando deles, a rota está acima do seu nível!
          </div>
        </div>
      )}

      {/* SECTION 4: LEVELING ROADMAP */}
      {section === "roadmap" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-extrabold text-slate-950">
            <Map className="h-5 w-5 text-blue-600" />
            {player.trainerLevel >= 100
              ? "Roteiro Endgame (Nv 100+)"
              : `Roteiro de Caçadas · Nv ${player.trainerLevel} → ${Math.min(100, player.trainerLevel + 25)}`}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Projeção automática baseada na curva oficial de decaimento de XP (100% até +10 níveis, cai até +19, zera no +20) e bônus de +4%/nv acima do nível.
          </p>

          <div className="mt-4 space-y-2.5">
            {roadmap.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                Nenhuma rota segura encontrada nesta faixa — confira todas as 239 caçadas na aba Caçada.
              </p>
            ) : (
              roadmap.map((step, i) => (
              <div
                key={`${step.huntId}-${step.fromLv}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-extrabold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <div className="text-sm font-extrabold text-slate-950">
                      Nv {step.fromLv}
                      {step.toLv > step.fromLv ? ` → ${step.toLv}` : ""} · {step.huntName}{" "}
                      <span className="text-xs font-semibold text-slate-400">(Nv {step.huntLv})</span>
                    </div>
                    <div className="text-xs text-slate-600">
                      Titular: <strong>{step.leadName}</strong> · {step.note}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-extrabold text-emerald-700">
                    ≈ {formatXpCompact(step.estXpPerHour)}/h
                  </span>
                  <button
                    onClick={() => onSelectHunt(step.huntId)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Abrir
                  </button>
                </div>
              </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
