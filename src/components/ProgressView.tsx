import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  Egg,
  Shield,
  Sparkles,
  Swords,
  TreePine,
} from "lucide-react";
import { TYPE_PT, formatMonLabel, getSpecies, getSpriteUrl, tierOf } from "../engine/pokehuntMath";
import {
  evaluateBestiary,
  evaluateChallengers,
  evaluateDayCare,
  evaluateGyms,
  evaluateTrainerTree,
} from "../engine/progression";
import type { PlayerState, PokeMon } from "../engine/types";
import { TIER_COLORS, formatDec, formatInt, getTypeTheme } from "../utils/format";

interface Props {
  player: PlayerState;
  onEquipGymTeam: (mons: PokeMon[], gymName: string) => void;
  onPokeOp: (action: Record<string, unknown>, label: string) => void;
}

type SubTab = "gyms" | "tree" | "bestiary";

export const ProgressView: React.FC<Props> = ({ player, onEquipGymTeam, onPokeOp }) => {
  const [sub, setSub] = useState<SubTab>("gyms");
  const [armedBestiary, setArmedBestiary] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const pendTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (armTimerRef.current !== null) window.clearTimeout(armTimerRef.current);
      if (pendTimerRef.current !== null) window.clearTimeout(pendTimerRef.current);
    };
  }, []);

  const triggerPending = (key: string) => {
    setPendingKey(key);
    if (pendTimerRef.current !== null) window.clearTimeout(pendTimerRef.current);
    pendTimerRef.current = window.setTimeout(() => setPendingKey(null), 2800);
  };

  const gyms = useMemo(() => evaluateGyms(player), [player]);
  const challengers = useMemo(() => evaluateChallengers(player), [player]);
  const tree = useMemo(() => evaluateTrainerTree(player), [player]);
  const bestiary = useMemo(() => evaluateBestiary(player), [player]);
  const dayCare = useMemo(() => evaluateDayCare(player), [player]);

  const nextGym = gyms.find((g) => g.isNext) ?? gyms[gyms.length - 1];
  const freeChallengers = challengers.filter((c) => c.beatableNow);

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-950">
            Central de Progressão
          </h2>
          <p className="text-xs text-slate-500">
            Ginásios de Kanto, Desafiantes grátis (Rare Candies!), Árvore do Treinador, Bestiário e Creche.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: "gyms" as const, label: "Ginásios & Desafiantes", icon: <Award className="h-3.5 w-3.5" />, badge: freeChallengers.length },
            { id: "tree" as const, label: "Árvore", icon: <TreePine className="h-3.5 w-3.5" />, badge: tree.unspent },
            { id: "bestiary" as const, label: "Bestiário & Creche", icon: <BookOpen className="h-3.5 w-3.5" />, badge: bestiary.readyCount },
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

      {/* SUBTAB 1: GYMS & ROUTE CHALLENGERS */}
      {sub === "gyms" && (
        <div className="space-y-5">
          {/* Free Route Challengers Banner */}
          {freeChallengers.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">
                    🍬 Desafiantes de Rota Livres (Entrada Grátis!)
                  </div>
                  <h3 className="mt-0.5 text-base font-extrabold text-emerald-950">
                    Você pode pegar +{freeChallengers.reduce((a, c) => a + c.challenger.candy, 0)} Rare
                    Candies e +{formatInt(freeChallengers.reduce((a, c) => a + c.challenger.gold, 0))} PG agora!
                  </h3>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {freeChallengers.map((c) => (
                  <div
                    key={c.challenger.id}
                    className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5"
                  >
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {c.challenger.name} <span className="text-xs font-semibold text-slate-400">Nv {c.challenger.minLv}+</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.challenger.team.map((t) => `${getSpecies(t.sp).name} ${t.lv}`).join(", ")}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-extrabold text-emerald-700">
                        🍬 +{c.challenger.candy}
                      </div>
                      <div className="text-[11px] font-semibold text-amber-700">
                        {formatInt(c.challenger.gold)} PG
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Next Gym Hero Card */}
          {nextGym && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {nextGym.beaten ? "Todos os 8 Ginásios Conquistados (Revanche)" : "Próximo Ginásio"}
                    </span>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: getTypeTheme(nextGym.gym.type).badgeBg,
                        color: getTypeTheme(nextGym.gym.type).badgeText,
                      }}
                    >
                      {TYPE_PT[nextGym.gym.type] ?? nextGym.gym.type}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                        nextGym.verdict === "pronto"
                          ? "bg-emerald-100 text-emerald-800"
                          : nextGym.verdict === "arriscado"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {nextGym.verdict === "pronto"
                        ? "Pronto para vencer!"
                        : nextGym.verdict === "arriscado"
                          ? "Luta apertada"
                          : "Falta nível"}
                    </span>
                  </div>
                  <h3 className="mt-2 text-2xl font-extrabold text-slate-950">
                    {nextGym.gym.leader} · {nextGym.gym.city} (Insígnia {nextGym.gym.badge})
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Nível recomendado: <strong>{nextGym.gym.recLv}</strong> · Taxa:{" "}
                    <strong>{formatInt(nextGym.gym.feeGold)} PG</strong>
                    {nextGym.gym.statusNote ? ` · Status: ${nextGym.gym.statusNote}` : ""}
                  </p>
                </div>

                {nextGym.counterTeam.length > 0 && (
                  <button
                    onClick={() =>
                      onEquipGymTeam(
                        nextGym.counterTeam.map((c) => c.mon),
                        `${nextGym.gym.leader} (${nextGym.gym.city})`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    Equipar contra-time ({nextGym.counterTeam.length})
                  </button>
                )}
              </div>

              <p className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                {nextGym.note}
              </p>

              {/* Counter Team vs Boss Team */}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    Seu Melhor Contra-Time (Slots 1–{nextGym.gym.team.length})
                  </div>
                  <div className="mt-2 space-y-2">
                    {nextGym.counterTeam.map((c, idx) => (
                      <div
                        key={c.mon.uid}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-extrabold text-slate-400">#{idx + 1}</span>
                          <img
                            src={getSpriteUrl(c.mon.sp, c.mon.sh)}
                            alt=""
                            className="pixel-sprite h-9 w-9 object-contain"
                          />
                          <div>
                            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                              {formatMonLabel(c.mon)}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] leading-none font-extrabold ${TIER_COLORS[tierOf(c.mon)]}`}
                              >
                                {tierOf(c.mon)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Nv {c.mon.lv} · Vantagem de tipo {formatDec(c.typeEdge)}x
                            </div>
                          </div>
                        </div>
                        <div className="text-right text-xs font-extrabold text-blue-700">
                          ⚔ {formatInt(c.effectiveScore)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    Time de {nextGym.gym.leader}
                  </div>
                  <div className="mt-2 space-y-2">
                    {nextGym.gym.team.map((foe, idx) => (
                      <div
                        key={`${foe.sp}-${idx}`}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={getSpriteUrl(foe.sp)}
                            alt=""
                            className="pixel-sprite h-9 w-9 object-contain"
                          />
                          <div>
                            <div className="text-sm font-bold capitalize text-slate-800">
                              {foe.sp.replace("_", " ")}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Nv {foe.lv} · Tier {foe.tier}
                              {foe.fu ? ` · Fusão +${foe.fu}` : ""}
                            </div>
                          </div>
                        </div>
                        <Shield className="h-4 w-4 text-slate-400" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 8 Badges Roadmap */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {gyms.map((g) => (
              <div
                key={g.gym.id}
                className={`rounded-xl border p-3 ${
                  g.beaten
                    ? "border-emerald-200 bg-emerald-50/60"
                    : g.isNext
                      ? "border-blue-400 bg-blue-50/50 ring-1 ring-blue-200"
                      : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">{g.gym.leader}</span>
                  {g.beaten ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <span className="text-[11px] font-bold text-slate-400">Nv {g.gym.recLv}</span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-600">
                  {g.gym.city} · {g.gym.badge}
                </div>
                <div className="mt-1.5 text-[10px] font-bold text-slate-500">
                  {g.beaten ? "Conquistada" : `Taxa ${formatInt(g.gym.feeGold)} PG · ${Math.round(g.ratio * 100)}% força`}
                </div>
              </div>
            ))}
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
                    <button
                      disabled={pendingKey === `arv:${rec.node.id}`}
                      onClick={() => {
                        triggerPending(`arv:${rec.node.id}`);
                        onPokeOp(
                          { op: "arv-buy", no: rec.node.id, at: rec.currentLv },
                          `Ponto aplicado em ${rec.node.id}!`
                        );
                      }}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {pendingKey === `arv:${rec.node.id}` ? "Enviando..." : "+1 ponto agora"}
                    </button>
                  )}
                </div>
              ))}
            </div>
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
                +{bestiary.totalTierBonusPct}%
              </div>
              <div className="text-xs text-slate-500">
                {bestiary.totalClaimedRanks} ranks resgatados · +{bestiary.totalStunBonusPct}% chance de tonto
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

          {/* Bestiary Opportunities */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-extrabold text-slate-950">
              Melhores Ranks de Bestiário (Custo-Benefício)
            </h3>
            {bestiary.opportunities.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Continue capturando com Free Ball para acumular 250 capturas nas espécies baratas (Rattata, Pidgey, Caterpie, Weedle, Magikarp = 2.500 PG pelo Rank 1!).
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {bestiary.opportunities.map((o) => (
                  <div
                    key={o.speciesId}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                      o.readyToClaim
                        ? "border-emerald-300 bg-emerald-50/60"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={getSpriteUrl(o.speciesId)}
                        alt={o.name}
                        className="pixel-sprite h-10 w-10 object-contain"
                      />
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {o.name} · Rank {o.nextRank}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {formatInt(o.catches)}/{formatInt(o.nextThreshold)} ({o.progressPct}%) ·{" "}
                          <strong>{formatInt(o.claimCostGold)} PG</strong> · {o.bonusLabel}
                        </div>
                      </div>
                    </div>

                    {o.readyToClaim && (() => {
                      const canAfford = player.gold >= o.claimCostGold;
                      const bKey = `best:${o.speciesId}:${o.claimedRank}`;
                      const isArmed = armedBestiary === bKey;
                      const isPending = pendingKey === bKey;
                      return (
                        <button
                          disabled={!canAfford || isPending}
                          onClick={() => {
                            if (!isArmed) {
                              setArmedBestiary(bKey);
                              if (armTimerRef.current !== null) window.clearTimeout(armTimerRef.current);
                              armTimerRef.current = window.setTimeout(() => setArmedBestiary(null), 5000);
                              return;
                            }
                            setArmedBestiary(null);
                            triggerPending(bKey);
                            onPokeOp(
                              { op: "best-pega", sp: o.speciesId, at: o.claimedRank },
                              `Rank ${o.nextRank} de ${o.name} resgatado!`
                            );
                          }}
                          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            !canAfford
                              ? "bg-slate-400"
                              : isArmed
                                ? "bg-amber-600 hover:bg-amber-700"
                                : "bg-emerald-600 hover:bg-emerald-700"
                          }`}
                        >
                          {!canAfford
                            ? `Faltam ${formatInt(o.claimCostGold - player.gold)} PG`
                            : isPending
                              ? "Enviando..."
                              : isArmed
                                ? `Confirmar (${formatInt(o.claimCostGold)} PG)`
                                : "Resgatar"}
                        </button>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Day Care Breeding Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-base font-extrabold text-slate-950">
              <Egg className="h-5 w-5 text-amber-500" />
              Creche & Farm de Shiny (1 em 60 base vs 1 em 1.704 selvagem!)
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{dayCare.bestPairText}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-900">
                <Sparkles className="h-3.5 w-3.5" />
                {dayCare.fragsFor100 === 0
                  ? "Você tem 20+ fragmentos: próximo ovo é 100% Shiny garantido!"
                  : `Faltam ${dayCare.fragsFor100} fragmentos Shiny p/ 100% garantido`}
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                Regra de ouro: nunca cruze com Tier D/C (o teto do ovo é o menor Tier dos pais!)
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
