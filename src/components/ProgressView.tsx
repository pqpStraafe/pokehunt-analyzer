import React, { useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  Crown,
  Egg,
  Map as MapIcon,
  Sparkles,
  TreePine,
} from "lucide-react";
import {
  GYM_STATUS_EFFECTS,
  optimizeBattleSquad300,
  simulateEliteFourGauntlet,
} from "../engine/battleSim";
import {
  DB,
  PASSIVE_SHORT_PT,
  TYPE_PT,
  formatMonLabel,
  getPokemonMoves,
  getSpecies,
  getSpriteUrl,
  rawTypeEffectiveness,
  tierOf,
} from "../engine/pokehuntMath";
import {
  GYM_DEFS,
  evaluateBestiary,
  evaluateBestiaryPlanner,
  evaluateChallengers,
  evaluateDayCare,
  evaluateGyms,
  evaluateTrainerTree,
} from "../engine/progression";
import { buildProgressionRoute } from "../engine/routePlanner";
import type { BallId, HuntAnalysis, PlayerState, PokeMon } from "../engine/types";
import { TIER_COLORS, formatDec, formatInt, formatXpCompact, getTypeTheme } from "../utils/format";
import { TypeWatermark } from "./TypeWatermark";

interface Props {
  player: PlayerState;
  analyses?: HuntAnalysis[];
  onSelectHunt?: (huntId: string) => void;
}

type SubTab = "gyms" | "routes" | "tree" | "bestiary";

function gymUnlockedHuntsRange(gymId: string, recLv: number): string {
  const idx = GYM_DEFS.findIndex((g) => g.id === gymId);
  if (idx === -1) return "";
  const nextLv = idx + 1 < GYM_DEFS.length ? GYM_DEFS[idx + 1].recLv : 120;
  const unlocked = DB.hunts.filter((h) => h.calcLv >= recLv && h.calcLv < nextLv);
  if (unlocked.length === 0) return `caçadas Nv ${recLv}+`;
  const minLv = Math.min(...unlocked.map((h) => h.listLv));
  const maxLv = Math.max(...unlocked.map((h) => h.listLv));
  return `caçadas ${minLv} a ${maxLv}`;
}

const ALL_ATK_TYPES = Object.keys(TYPE_PT);

function summarizeFoeProfile(spId: string, lv: number) {
  const sp = getSpecies(spId);
  const moves = getPokemonMoves({ uid: -1, sp: spId, lv })
    .filter((m) => m.id !== "tackle")
    .slice(0, 4);
  const weaknesses: { type: string; mult: number }[] = [];
  for (const atkType of ALL_ATK_TYPES) {
    const mult = rawTypeEffectiveness(atkType, sp.types);
    if (mult >= 2) weaknesses.push({ type: atkType, mult });
  }
  weaknesses.sort((a, b) => b.mult - a.mult);
  const passiveLabel = sp.passive
    ? `${PASSIVE_SHORT_PT[sp.passive.k] ?? sp.passive.k}${sp.passive.v > 0 ? ` +${Math.round(sp.passive.v * 100)}%` : ""}`
    : null;
  return { sp, moves, weaknesses: weaknesses.slice(0, 4), passiveLabel };
}

function summarizeCounterTargets(
  mon: PokeMon,
  foes: readonly { sp: string; lv: number }[]
): { label: string; maxMult: number } | null {
  const moves = getPokemonMoves(mon).filter((m) => m.id !== "tackle");
  if (moves.length === 0) return null;
  const hits: { name: string; mult: number }[] = [];
  for (const foe of foes) {
    const fSp = getSpecies(foe.sp);
    let best = 0;
    for (const m of moves) {
      const mult = rawTypeEffectiveness(m.type, fSp.types);
      if (mult > best) best = mult;
    }
    if (best >= 2) hits.push({ name: fSp.name, mult: best });
  }
  if (hits.length === 0) return null;
  hits.sort((a, b) => b.mult - a.mult);
  const maxMult = hits[0].mult;
  const names = Array.from(new Set(hits.map((h) => h.name))).slice(0, 3);
  return { label: `${maxMult}× contra ${names.join(", ")}`, maxMult };
}

export const ProgressView: React.FC<Props> = ({ player, analyses = [], onSelectHunt }) => {
  const [sub, setSub] = useState<SubTab>("gyms");
  const [selectedGymId, setSelectedGymId] = useState<string | null>(null);
  const [showAllChallengers, setShowAllChallengers] = useState(false);
  const [showLeague, setShowLeague] = useState(false);
  const [bestiaryBall, setBestiaryBall] = useState<BallId>("poke");

  const gyms = useMemo(() => evaluateGyms(player), [player]);
  const challengers = useMemo(() => evaluateChallengers(player), [player]);
  const tree = useMemo(() => evaluateTrainerTree(player), [player]);
  const bestiary = useMemo(() => evaluateBestiary(player), [player]);
  const dayCare = useMemo(() => evaluateDayCare(player), [player]);

  // Lazy-computed on-demand when Rotas or Bestiário tabs are opened!
  const routePlans = useMemo(
    () => (sub === "routes" ? buildProgressionRoute(player) : []),
    [sub, player]
  );

  const bestiaryPlan = useMemo(
    () => (sub === "bestiary" ? evaluateBestiaryPlanner(player, analyses, bestiaryBall, 24) : null),
    [sub, player, analyses, bestiaryBall]
  );

  const activeGym =
    (selectedGymId ? gyms.find((g) => g.gym.id === selectedGymId) : null) ??
    gyms.find((g) => g.isNext) ??
    gyms[gyms.length - 1];

  // Exact 300-battle Monte Carlo simulation for the currently viewed Gym Leader!
  const activeGymSim = useMemo(() => {
    if (!activeGym) return null;
    return optimizeBattleSquad300(
      player,
      activeGym.gym.team,
      {
        foeStatus: GYM_STATUS_EFFECTS[activeGym.gym.id],
        nivelRef: activeGym.gym.recLv,
      },
      `gym:${activeGym.gym.id}`,
      300
    );
  }, [player, activeGym]);

  // Exact 300-battle Monte Carlo simulation for unbeaten Challengers (free Rare Candies!)
  const unbeatenChallengers = useMemo(
    () => challengers.filter((c) => !c.beaten),
    [challengers]
  );

  const displayedChallengers = useMemo(() => {
    const list = showAllChallengers
      ? unbeatenChallengers
      : unbeatenChallengers.filter((c) => c.challenger.minLv <= player.trainerLevel + 10);
    return list.map((c) => ({
      ...c,
      sim: optimizeBattleSquad300(
        player,
        c.challenger.team.map((t) => ({ sp: t.sp, lv: t.lv, tier: "C" as const })),
        {},
        `ch:${c.challenger.id}`,
        300
      ),
    }));
  }, [unbeatenChallengers, showAllChallengers, player]);

  const freeChallengers = challengers.filter((c) => c.beatableNow);

  // Exact 5-room Elite Four + Champion Blue gauntlet (on demand when toggled!)
  const leagueSim = useMemo(
    () => (showLeague ? simulateEliteFourGauntlet(player, 150) : null),
    [player, showLeague]
  );

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-950">
            Central de Progressão
          </h2>
          <p className="text-xs text-slate-500">
            Simulador de 300 lutas reais para Ginásios, Desafiantes e Liga Kanto + Rotas Nv→Nv, Árvore, Bestiário e Creche.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {[
            {
              id: "gyms" as const,
              label: "Ginásios & Desafiantes",
              icon: <Award className="h-3.5 w-3.5" />,
              badge: freeChallengers.length,
            },
            {
              id: "routes" as const,
              label: "Rotas (Nv → Nv)",
              icon: <MapIcon className="h-3.5 w-3.5" />,
              badge: 0,
            },
            {
              id: "tree" as const,
              label: "Árvore",
              icon: <TreePine className="h-3.5 w-3.5" />,
              badge: tree.unspent,
            },
            {
              id: "bestiary" as const,
              label: "Bestiário & Creche",
              icon: <BookOpen className="h-3.5 w-3.5" />,
              badge: bestiary.readyCount,
            },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSub(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                sub === t.id
                  ? "bg-white text-slate-950 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white">
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* SUBTAB 1: GYMS (300 REAL BATTLES) & ROUTE CHALLENGERS */}
      {sub === "gyms" && (
        <div className="space-y-5">
          {/* 8 Badges Selector Strip (click any Gym Leader to simulate 300 battles!) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {gyms.map((g) => {
              const isSelected = activeGym?.gym.id === g.gym.id;
              const th = getTypeTheme(g.gym.type);
              return (
                <button
                  key={g.gym.id}
                  type="button"
                  onClick={() => setSelectedGymId(g.gym.id)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? "border-blue-500 bg-blue-50/60 ring-2 ring-blue-500/15"
                      : g.beaten
                        ? "border-emerald-200 bg-emerald-50/50 hover:border-emerald-300"
                        : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900">{g.gym.leader}</span>
                    {g.beaten ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <span
                        className="rounded px-1.5 py-0.5 text-[9px] font-extrabold"
                        style={{ backgroundColor: th.badgeBg, color: th.badgeText }}
                      >
                        Nv {g.gym.recLv}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {g.gym.city} · {TYPE_PT[g.gym.type] ?? g.gym.type}
                  </div>
                  <div className="mt-1 text-[10px] font-bold text-slate-500">
                    {g.beaten ? "Conquistada ✓" : g.isNext ? "Próximo alvo →" : `Taxa ${formatInt(g.gym.feeGold)} PG`}
                  </div>
                </button>
              );
            })}
          </div>

          {/* ACTIVE GYM HERO CARD — 300 REAL BATTLES + EXACT ORDER (Screenshot 2 right style!) */}
          {activeGym && activeGymSim && (() => {
            const gTheme = getTypeTheme(activeGym.gym.type);
            const unlocksLabel = gymUnlockedHuntsRange(activeGym.gym.id, activeGym.gym.recLv);
            const verdictColor =
              activeGymSim.verdict === "folga"
                ? "text-emerald-700"
                : activeGymSim.verdict === "favorito"
                  ? "text-blue-700"
                  : activeGymSim.verdict === "disputado"
                    ? "text-amber-700"
                    : "text-rose-700";

            return (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                {/* Colored Type Header Banner */}
                <div
                  className="relative overflow-hidden px-5 py-5"
                  style={{ backgroundColor: gTheme.cardBg, color: gTheme.cardText }}
                >
                  <TypeWatermark
                    type={activeGym.gym.type}
                    color={gTheme.watermarkColor}
                    className="pointer-events-none absolute -bottom-8 -right-6 h-44 w-44"
                  />
                  <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-2xl font-black tracking-tight">
                          {activeGym.gym.leader}
                        </h3>
                        {activeGym.beaten && (
                          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold backdrop-blur-xs">
                            ✓ Insígnia {activeGym.gym.badge}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs font-semibold opacity-95">
                        {activeGym.gym.city}, tipo {TYPE_PT[activeGym.gym.type] ?? activeGym.gym.type}
                      </div>
                      <div className="mt-0.5 text-xs opacity-90">
                        Treinador {activeGym.gym.recLv} recomendado · Desafio:{" "}
                        <strong>{formatInt(activeGym.gym.feeGold)} PokeGold</strong>
                        {activeGym.gym.statusNote ? ` · Efeito: ${activeGym.gym.statusNote}` : ""}
                      </div>
                      {unlocksLabel && (
                        <div className="mt-0.5 text-xs font-semibold opacity-95">
                          Abre {unlocksLabel}
                        </div>
                      )}
                    </div>

                    {activeGymSim.recommendedOrder.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-extrabold backdrop-blur-xs">
                        Monte a ordem abaixo no jogo ({activeGymSim.recommendedOrder.length} Pokémon)
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Body: Leader Team + 300-Battle Win Rate + Exact Order */}
                <div className="space-y-4 p-5">
                  {/* Leader Team — "o que cada um dele faz" (moves, passives & 2x/4x duel weaknesses!) */}
                  <div>
                    <div className="text-xs font-extrabold text-slate-700">
                      Time de {activeGym.gym.leader} — o que cada um dele faz
                    </div>
                    <div className="mt-2 space-y-2">
                      {activeGym.gym.team.map((foe, idx) => {
                        const prof = summarizeFoeProfile(foe.sp, foe.lv);
                        const fSp = prof.sp;
                        const fTheme = getTypeTheme(fSp.types[0]);
                        return (
                          <div
                            key={`${foe.sp}-${idx}`}
                            className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="inline-flex w-20 shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                                  style={{ backgroundColor: fTheme.cardBg, color: fTheme.cardText }}
                                >
                                  {fSp.types.map((t) => TYPE_PT[t] ?? t).join("/")}
                                </span>
                                <img
                                  src={getSpriteUrl(foe.sp)}
                                  alt={fSp.name}
                                  className="pixel-sprite h-7 w-7 shrink-0 object-contain"
                                />
                                <span className="font-bold text-slate-900">
                                  {fSp.name}, nível {foe.lv}, {foe.tier}
                                  {foe.fu ? ` (+${foe.fu})` : ""}
                                </span>
                                {prof.passiveLabel && (
                                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                    Passiva: {prof.passiveLabel}
                                  </span>
                                )}
                              </div>
                              {prof.weaknesses.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                  <span className="font-bold text-slate-500">Fraco a:</span>
                                  {prof.weaknesses.map((w) => {
                                    const wt = getTypeTheme(w.type);
                                    return (
                                      <span
                                        key={w.type}
                                        style={{ backgroundColor: wt.badgeBg, color: wt.badgeText }}
                                        className="rounded px-1.5 py-0.5 font-extrabold"
                                      >
                                        {TYPE_PT[w.type] ?? w.type} {w.mult}×
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            {prof.moves.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-600">
                                <span className="font-bold text-slate-400">Golpes:</span>
                                {prof.moves.map((m) => {
                                  const mt = getTypeTheme(m.type);
                                  return (
                                    <span
                                      key={m.id}
                                      style={{ backgroundColor: mt.badgeBg, color: mt.badgeText }}
                                      className="rounded-md px-1.5 py-0.5 font-bold"
                                      title={`${m.en} · ${TYPE_PT[m.type] ?? m.type} · Poder ${m.power}${m.isPhysical ? " (Físico)" : " (Especial)"}`}
                                    >
                                      {m.en} ({m.power})
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 300-Battle Monte Carlo Win Chance Headline */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className={`text-base font-black ${verdictColor}`}>
                        {activeGymSim.verdictLabel}
                      </span>
                      <span className="text-sm font-bold text-slate-700">
                        {activeGymSim.chanceLabel}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        ({activeGymSim.wins}/{activeGymSim.trials} lutas reais simuladas)
                      </span>
                    </div>
                    {activeGymSim.avgRemainingMons > 0 && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Média de {formatDec(activeGymSim.avgRemainingMons)} Pokémon vivos ao final da luta.
                      </div>
                    )}
                  </div>

                  {/* "Leve nesta ordem" */}
                  <div>
                    <div className="text-xs font-extrabold text-slate-700">
                      Leve nesta ordem (otimizado contra o lead {getSpecies(activeGym.gym.team[0].sp).name})
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {activeGymSim.recommendedOrder.map((mon, idx) => {
                        const sp = getSpecies(mon.sp);
                        const th = getTypeTheme(sp.types[0]);
                        const effLv = Math.min(100, player.trainerLevel, mon.lv);
                        const counter = summarizeCounterTargets(mon, activeGym.gym.team);
                        return (
                          <div
                            key={mon.uid}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="w-4 text-[11px] font-black text-slate-400">
                                {idx + 1}.
                              </span>
                              <span
                                className="inline-flex w-20 shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                                style={{ backgroundColor: th.cardBg, color: th.cardText }}
                              >
                                {TYPE_PT[sp.types[0]] ?? sp.types[0]}
                              </span>
                              <img
                                src={getSpriteUrl(mon.sp, mon.sh)}
                                alt={sp.name}
                                className="pixel-sprite h-7 w-7 shrink-0 object-contain"
                              />
                              <span className="font-bold text-slate-900">
                                {formatMonLabel(mon)}, nível {effLv}
                                {effLv < mon.lv ? ` (real ${mon.lv})` : ""}, {tierOf(mon)}
                                {(mon.fu ?? 0) > 0 ? ` · +${mon.fu}` : ""}
                              </span>
                              {counter && (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                                  ⚡ {counter.label}
                                </span>
                              )}
                            </div>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${TIER_COLORS[tierOf(mon)]}`}
                            >
                              {tierOf(mon)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* ROUTE CHALLENGERS (300 REAL BATTLES + EXACT ORDER + FREE RARE CANDIES!) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">
                  🍬 Desafiantes de Rota (Entrada Grátis · 300 Lutas Simuladas)
                </div>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-950">
                  {freeChallengers.length > 0
                    ? `+${freeChallengers.reduce((a, c) => a + c.challenger.candy, 0)} Rare Candies e +${formatInt(freeChallengers.reduce((a, c) => a + c.challenger.gold, 0))} PG disponíveis agora!`
                    : "Simulação real contra os próximos Desafiantes de Rota"}
                </h3>
              </div>
              {unbeatenChallengers.length > displayedChallengers.length && (
                <button
                  type="button"
                  onClick={() => setShowAllChallengers((v) => !v)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {showAllChallengers
                    ? "Mostrar só da minha faixa"
                    : `Ver todos (${unbeatenChallengers.length})`}
                </button>
              )}
            </div>

            {displayedChallengers.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Todos os Desafiantes de Rota da sua faixa já foram vencidos!
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                {displayedChallengers.map((c) => {
                  const winCls =
                    c.sim.winRatePct >= 95
                      ? "bg-emerald-100 text-emerald-800"
                      : c.sim.winRatePct >= 70
                        ? "bg-blue-100 text-blue-800"
                        : c.sim.winRatePct >= 40
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800";
                  return (
                    <div
                      key={c.challenger.id}
                      className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-slate-950">
                              {c.challenger.name}
                            </span>
                            <span className="text-[11px] font-bold text-slate-400">
                              Nv {c.challenger.minLv}+
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${winCls}`}>
                              {c.sim.winRatePct >= 99 ? ">99%" : `${c.sim.winRatePct}%`} vitória
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Time: {c.challenger.team.map((t) => `${getSpecies(t.sp).name} ${t.lv}`).join(", ")}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-xs font-extrabold text-emerald-700">
                            🍬 +{c.challenger.candy}
                          </div>
                          <div className="text-[11px] font-semibold text-amber-700">
                            {formatInt(c.challenger.gold)} PG
                          </div>
                        </div>
                      </div>

                      {c.sim.recommendedOrder.length > 0 && (
                        <div className="border-t border-slate-200/70 pt-2 text-[11px] text-slate-600">
                          <strong>Leve nesta ordem:</strong>{" "}
                          {c.sim.recommendedOrder
                            .map((m, idx) => `${idx + 1}. ${formatMonLabel(m)}`)
                            .join(" → ")}
                        </div>
                      )}

                      <details className="text-[11px] text-slate-600">
                        <summary className="cursor-pointer font-bold text-blue-700 hover:underline">
                          Ver o que cada um dele faz (golpes e fraquezas)
                        </summary>
                        <div className="mt-1.5 space-y-1.5 rounded-lg border border-slate-200/80 bg-white p-2">
                          {c.challenger.team.map((t, ti) => {
                            const prof = summarizeFoeProfile(t.sp, t.lv);
                            return (
                              <div key={`${t.sp}-${ti}`} className="text-[10px]">
                                <div className="flex flex-wrap items-center gap-1">
                                  <strong className="text-slate-900">
                                    {prof.sp.name} Nv {t.lv}
                                  </strong>
                                  <span className="text-slate-400">
                                    ({prof.sp.types.map((tp) => TYPE_PT[tp] ?? tp).join("/")})
                                  </span>
                                  {prof.weaknesses.length > 0 && (
                                    <span className="text-rose-700 font-bold">
                                      · Fraco a:{" "}
                                      {prof.weaknesses
                                        .slice(0, 3)
                                        .map((w) => `${TYPE_PT[w.type] ?? w.type}${w.mult === 4 ? " 4×" : ""}`)
                                        .join(", ")}
                                    </span>
                                  )}
                                </div>
                                {prof.moves.length > 0 && (
                                  <div className="text-slate-500">
                                    Golpes:{" "}
                                    {prof.moves
                                      .map((m) => `${m.en} (${TYPE_PT[m.type] ?? m.type})`)
                                      .join(", ")}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </details>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ELITE FOUR + CHAMPION BLUE (LIGA KANTO GAUNTLET) */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-extrabold text-indigo-950">
                    Liga Kanto (Elite Four + Campeão Blue)
                  </h3>
                  <p className="text-[11px] text-indigo-800">
                    Simula 150 sequências completas de 5 salas seguidas (com 50% de cura entre salas, igual ao servidor).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLeague((v) => !v)}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                {showLeague ? "Ocultar Liga" : "Simular Liga Kanto (150 runs)"}
              </button>
            </div>

            {showLeague && leagueSim && (
              <div className="mt-3 space-y-3 rounded-xl border border-indigo-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-base font-black text-indigo-950">
                      {leagueSim.verdictLabel} · {leagueSim.chanceLabel}
                    </span>
                    <span className="ml-2 text-xs text-slate-500">
                      ({leagueSim.wins}/{leagueSim.trials} campeonatos vencidos)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {leagueSim.roomWinRates.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-center"
                    >
                      <div className="text-[11px] font-extrabold text-slate-800">{r.name}</div>
                      <div
                        className={`mt-0.5 text-sm font-black ${
                          r.pct >= 80
                            ? "text-emerald-700"
                            : r.pct >= 50
                              ? "text-amber-700"
                              : "text-rose-700"
                        }`}
                      >
                        {r.pct}%
                      </div>
                    </div>
                  ))}
                </div>

                <div className="text-xs text-slate-600">
                  <strong>Ordem sugerida:</strong>{" "}
                  {leagueSim.recommendedOrder
                    .map((m, idx) => `${idx + 1}. ${formatMonLabel(m)} (Nv ${m.lv} ${tierOf(m)})`)
                    .join(" → ")}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: TRAINER TREE v2 */}
      {sub === "tree" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Pontos Gastos</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-950">
                {tree.spent} / {tree.totalPoints}
              </div>
              <div className="text-xs font-bold text-blue-600">
                {tree.unspent} livre(s) agora
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Bônus XP / Dano</div>
              <div className="mt-1 text-xl font-extrabold text-emerald-700">
                +{formatDec(tree.bonuses.xp * 100)}% XP
              </div>
              <div className="text-xs text-slate-500">
                +{formatDec(tree.bonuses.dano * 100)}% dano · +{formatDec(tree.bonuses.crit * 100)}% crít
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Ouro & Exp. Share</div>
              <div className="mt-1 text-xl font-extrabold text-amber-700">
                -{formatDec(tree.bonuses.bolas * 100)}% Bolas
              </div>
              <div className="text-xs text-slate-500">
                +{formatDec(tree.bonuses.banco * 100)}% Exp. Share banco
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Ordem Meta (100 pts)</div>
              <div className="mt-1 text-xs font-bold leading-snug text-slate-800">
                1º Caçada (40) → 2º Pokédex Crít+XP (40) → 3º Ouro (20)
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-extrabold text-slate-950">
              Próximos Melhores Nós por ROI
            </h3>
            <div className="mt-3 space-y-2.5">
              {tree.recommendations.map((rec) => (
                <div
                  key={rec.node.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold uppercase text-white">
                        {rec.node.ramo}
                      </span>
                      <span className="text-sm font-extrabold text-slate-950">
                        {rec.node.id} ({rec.currentLv}/{rec.maxLv})
                      </span>
                      {!rec.unlocked && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          Requer: {rec.node.pede.join(" + ")}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{rec.reason}</p>
                  </div>

                  {rec.unlocked && tree.unspent > 0 && (
                    <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
                      Próximo ponto recomendado
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 1B: LEVELING ROUTE PLANNER (ROTAS NV -> NV) */}
      {sub === "routes" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-base font-extrabold text-slate-950">
              Rotas de Progressão (do Nv {player.trainerLevel} até o Nv 100)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Simula sua caixa evoluindo junto com você em cada marco de nível. Mantém seu time anterior quando a diferença for menor que 1%, mostra exatamente quem <strong>já tem</strong>, quem <strong>só evoluir</strong> e quem <strong>falta pegar</strong> (com o ganho exato de preparar o time e a diferença de ter Tier B/A/S em campo!).
            </p>
          </div>

          <div className="space-y-3">
            {routePlans.map((step) => (
              <div
                key={step.lv}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-black text-white">
                        Nv {step.lv}
                      </span>
                      {onSelectHunt ? (
                        <button
                          type="button"
                          onClick={() => onSelectHunt(step.hunt.id)}
                          className="text-base font-extrabold text-slate-950 hover:text-blue-600 hover:underline"
                        >
                          {step.hunt.name}
                        </button>
                      ) : (
                        <span className="text-base font-extrabold text-slate-950">{step.hunt.name}</span>
                      )}
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                        Caçada Nv {step.hunt.listLv}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          step.risk === "baixo"
                            ? "bg-emerald-50 text-emerald-700"
                            : step.risk === "médio"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        Risco {step.risk}
                      </span>
                    </div>
                    {step.altHunts.length > 0 && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        Alternativas:{" "}
                        {step.altHunts.map((a, i) => (
                          <span key={a.huntId}>
                            {i > 0 ? " · " : ""}
                            {onSelectHunt ? (
                              <button
                                type="button"
                                onClick={() => onSelectHunt(a.huntId)}
                                className="font-semibold text-slate-700 hover:text-blue-600 hover:underline"
                              >
                                {a.huntName} ({formatXpCompact(a.trainerXpPerHour)}/h)
                              </button>
                            ) : (
                              `${a.huntName} (${formatXpCompact(a.trainerXpPerHour)}/h)`
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-lg font-black text-slate-950">
                      ≈ {formatXpCompact(step.trainerXpPerHour)}/h
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Raw {formatXpCompact(step.rawXpPerHour)}/h
                      {step.prepGainPct && step.prepGainPct >= 2 ? (
                        <span className="ml-1.5 font-bold text-emerald-700">
                          (+{formatDec(step.prepGainPct)}% vs sem preparar)
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* 6 Team Cards (Field + 5 Bench) with Tem / Evoluir / Falta badges */}
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {step.members.map((m, idx) => {
                    const sp = getSpecies(m.sp);
                    const th = getTypeTheme(sp.types[0]);
                    const statusColor =
                      m.how === "tem"
                        ? "border-emerald-200 bg-emerald-50/40"
                        : m.how === "evolui"
                          ? "border-blue-200 bg-blue-50/50"
                          : "border-amber-200 bg-amber-50/50";
                    return (
                      <div
                        key={`${step.lv}-${m.sp}-${idx}`}
                        className={`rounded-xl border p-2.5 ${statusColor}`}
                      >
                        <div className="flex items-center gap-2">
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                            style={{ backgroundColor: th.cardBg }}
                          >
                            <img
                              src={getSpriteUrl(m.sp)}
                              alt={m.name}
                              className="pixel-sprite h-8 w-8 object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-slate-950">
                              {idx === 0 ? "★ " : ""}
                              {m.name}
                            </div>
                            <div className="text-[10px] font-bold">
                              {m.how === "tem" ? (
                                <span className="text-emerald-700">✓ Já tem</span>
                              ) : m.how === "evolui" ? (
                                <span className="text-blue-700">↑ Só evoluir</span>
                              ) : (
                                <span className="text-amber-800">+ Falta pegar</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {m.how === "evolui" && m.steps.length > 0 && (
                          <div className="mt-1.5 text-[10px] leading-snug text-blue-900">
                            De {m.fromMon ? getSpecies(m.fromMon.sp).name : "?"} (
                            {m.steps.map((st) => `${st.how} Nv ${st.lv}`).join(" → ")})
                          </div>
                        )}
                        {m.how === "falta" && m.whereToCatch && (
                          <div className="mt-1.5 text-[10px] leading-snug text-amber-900">
                            Pegar em{" "}
                            {onSelectHunt ? (
                              <button
                                type="button"
                                onClick={() => onSelectHunt(m.whereToCatch!.huntId)}
                                className="font-bold underline"
                              >
                                {m.whereToCatch.huntName}
                              </button>
                            ) : (
                              m.whereToCatch.huntName
                            )}
                          </div>
                        )}
                        {m.worthPct != null && m.worthPct >= 1 && (
                          <div className="mt-1 text-[10px] font-extrabold text-slate-700">
                            vale +{formatDec(m.worthPct)}% XP/h
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tier B / A / S Field Lead Upgrade Gains */}
                {step.tierUpgrades.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                    <span className="font-bold text-slate-700">
                      Se {step.members[0]?.name} em campo fosse:
                    </span>
                    {step.tierUpgrades.map((tu) => (
                      <span
                        key={tu.tier}
                        className="rounded-md bg-indigo-50 px-2 py-0.5 font-extrabold text-indigo-800"
                      >
                        Tier {tu.tier} (+{formatDec(tu.gainPct)}%)
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 3: BESTIARY & DAY CARE */}
      {sub === "bestiary" && (
        <div className="space-y-5">
          {/* Bestiary Global Bonus Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Bônus Global de Tier A / S / Shiny</div>
              <div className="mt-1 text-2xl font-extrabold text-blue-700">
                +{bestiaryPlan?.rareBonusPct ?? bestiary.totalTierBonusPct}%
              </div>
              <div className="text-xs text-slate-500">
                {bestiaryPlan?.totalClaimedRanks ?? bestiary.totalClaimedRanks} ranks resgatados · +
                {bestiaryPlan?.stunBonusPct ?? bestiary.totalStunBonusPct}% chance de tonto
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Creche · Chance de Shiny no Ovo</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-600">
                {formatDec(dayCare.shinyChancePct)}%
              </div>
              <div className="text-xs text-slate-500">
                {dayCare.frags}/20 fragmentos · choca em {dayCare.hatchHours}h (sem parar a caçada!)
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="text-xs font-bold text-emerald-800">Segredo de Arbitragem do Bestiário</div>
              <p className="mt-1 text-xs leading-snug text-emerald-950">
                Cada rank dá o <strong>mesmo +1% global</strong>, mas espécies Nv 1–5 custam só{" "}
                <strong>2.500 PG</strong> (vs 375.000 PG no Dragonite!). Resgate sempre os baratos primeiro!
              </p>
            </div>
          </div>

          {/* Best Balanced Hunt (Highest Bestiary Ranks within 3% of Top XP/h!) */}
          {bestiaryPlan?.bestBalancedHunt && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
              <div>
                <div className="text-[11px] font-black uppercase tracking-wide text-blue-700">
                  Melhor caçada pra fechar Bestiário sem largar XP (margem de 3%)
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <span className="text-base font-extrabold text-slate-950">
                    {bestiaryPlan.bestBalancedHunt.hunt.name}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-blue-800 shadow-2xs">
                    +{formatDec(bestiaryPlan.bestBalancedHunt.ranksPerDay, 2)} ranks/24h
                  </span>
                  <span className="text-xs font-semibold text-slate-700">
                    {formatDec(bestiaryPlan.bestBalancedHunt.catchesPerHour)} cap/h · Tonto{" "}
                    {formatDec(bestiaryPlan.bestBalancedHunt.stunPct, 2)}%
                  </span>
                </div>
              </div>
              {onSelectHunt && (
                <button
                  type="button"
                  onClick={() => onSelectHunt(bestiaryPlan.bestBalancedHunt!.hunt.id)}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
                >
                  Abrir caçada →
                </button>
              )}
            </div>
          )}

          {/* Ready-to-Claim Queue ordered Cheapest PokeGold First */}
          {bestiaryPlan && bestiaryPlan.readyQueue.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-950">
                  Fila de Resgate Pronta ({bestiaryPlan.readyQueue.length} ranks ·{" "}
                  {formatInt(bestiaryPlan.totalReadyGold)} PG total)
                </h3>
                <span className="text-xs font-semibold text-emerald-700">
                  Ordenado do mais barato pro mais caro (todos valem +1%!)
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {bestiaryPlan.readyQueue.slice(0, 12).map((q) => (
                  <div
                    key={`${q.sp}-${q.rank}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <img src={getSpriteUrl(q.sp)} alt={q.name} className="pixel-sprite h-8 w-8 object-contain" />
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          {q.name} · Rank {q.rank}
                        </div>
                        <div className="text-[10px] text-slate-600">
                          <strong>{formatInt(q.costGold)} PG</strong> ·{" "}
                          {q.gives === "tonto" ? "+1% Tonto" : "+1% A/S/Shiny"}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-800">
                      acum. {formatInt(q.cumulativeGold)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Bestiary Hunts Table (Exact V0.56/V0.57 Stun, Tier A/S & Shiny/h!) */}
          {bestiaryPlan && bestiaryPlan.topHuntsByRanks.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-950">
                    Onde fechar Bestiário & Caçar Tier A / S / Shiny
                  </h3>
                  <p className="text-xs text-slate-500">
                    Chances exatas V0.57 de ficar tonto, capturas/h, Tier A (≥ Nv 26), Tier S (≥ Nv 41) e Shiny já com seu bônus de Bestiário.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
                  {(
                    [
                      { id: "free", label: "Free (20%)" },
                      { id: "poke", label: "Poké (40%)" },
                      { id: "great", label: "Great (50%)" },
                      { id: "ultra", label: "Ultra (60%)" },
                    ] as const
                  ).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBestiaryBall(b.id)}
                      className={`rounded-md px-2 py-1 transition ${
                        bestiaryBall === b.id ? "bg-white text-slate-950 shadow-2xs" : "text-slate-600"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Caçada</th>
                      <th className="px-2.5 py-2 text-right">Ranks/24h</th>
                      <th className="px-2.5 py-2 text-right">Tonto</th>
                      <th className="px-2.5 py-2 text-right">Cap/h</th>
                      <th className="px-2.5 py-2 text-right">Tier A/24h</th>
                      <th className="px-2.5 py-2 text-right">Shiny/24h</th>
                      <th className="px-2.5 py-2">Mais rápida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bestiaryPlan.topHuntsByRanks.slice(0, 10).map((hp) => (
                      <tr
                        key={hp.hunt.id}
                        onClick={() => onSelectHunt?.(hp.hunt.id)}
                        className="cursor-pointer transition hover:bg-blue-50/50"
                      >
                        <td className="px-2.5 py-2 font-bold text-slate-900">
                          {hp.hunt.name}{" "}
                          <span className="text-[10px] font-semibold text-slate-400">
                            Nv {hp.hunt.listLv}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right font-black text-emerald-700">
                          +{formatDec(hp.ranksPerDay, 2)}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-700">
                          {formatDec(hp.stunPct, 2)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-semibold text-slate-800">
                          {formatDec(hp.catchesPerHour)}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-700">
                          {hp.tierAPerHour > 0 ? formatDec(hp.tierAPerHour * 24, 2) : "—"}
                        </td>
                        <td className="px-2.5 py-2 text-right font-semibold text-amber-700">
                          {formatDec(hp.shinyPerHour * 24, 2)}
                        </td>
                        <td className="px-2.5 py-2 text-slate-600">
                          {hp.fastestSpecies ? (
                            <span>
                              <strong>{hp.fastestSpecies.name}</strong> (
                              {hp.fastestSpecies.hoursToNextRank < 200
                                ? `${formatDec(hp.fastestSpecies.hoursToNextRank)}h`
                                : "—"}
                              )
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Almost There ("Quase lá") — Closest species to next Bestiary rank with best hunt */}
          {bestiaryPlan && bestiaryPlan.almostThere.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-extrabold text-slate-950">
                Quase lá — Espécies mais perto do próximo Rank
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {bestiaryPlan.almostThere.slice(0, 9).map((it) => (
                  <div
                    key={it.sp}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <img src={getSpriteUrl(it.sp)} alt={it.name} className="pixel-sprite h-8 w-8 object-contain" />
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          {it.name} · Rank {it.nextRank}
                        </div>
                        <div className="text-[10px] text-slate-600">
                          Faltam <strong>{formatInt(it.remaining)}</strong> · {formatInt(it.costGold)} PG
                        </div>
                        {it.bestHuntName && (
                          <div className="text-[10px] text-blue-700">
                            {onSelectHunt && it.bestHuntId ? (
                              <button
                                type="button"
                                onClick={() => onSelectHunt(it.bestHuntId!)}
                                className="font-semibold hover:underline"
                              >
                                Melhor: {it.bestHuntName}
                                {it.hoursAtBestHunt != null ? ` (~${formatDec(it.hoursAtBestHunt)}h)` : ""}
                              </button>
                            ) : (
                              `Melhor: ${it.bestHuntName}`
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Day Care Breeding Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-base font-extrabold text-slate-950">
              <Egg className="h-4 w-4 text-amber-500" />
              Creche & Melhor Cruzamento para Shiny/Tier S
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {dayCare.frags}/20 fragmentos ({formatDec(dayCare.shinyChancePct)}% Shiny · choca em{" "}
              {dayCare.hatchHours}h sem pausar sua caçada).
            </p>
            {dayCare.bestPairText && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-600" />
                <span className="font-bold text-amber-950">{dayCare.bestPairText}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
