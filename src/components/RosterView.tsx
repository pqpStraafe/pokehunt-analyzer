import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  Crown,
  Flame,
  GitMerge,
  Search,
  Sparkles,
  Star,
  Swords,
  X,
} from "lucide-react";
import {
  PASSIVE_SHORT_PT,
  STONE_LABEL_PT,
  TYPE_PT,
  effectiveLevelOf,
  formatMonLabel,
  getPokemonMoves,
  getSpriteUrl,
  xpProgressOf,
} from "../engine/pokehuntMath";
import type {
  LiveLevelUpInfo,
  PlayerState,
  PokemonEvaluation,
  PokemonTier,
} from "../engine/types";
import {
  TIER_COLORS,
  formatDec,
  formatInt,
  formatXpCompact,
  getTypeTheme,
} from "../utils/format";

interface Props {
  roster: PokemonEvaluation[];
  player: PlayerState;
  trainerLevel: number;
  recentLevelUps?: Record<number, LiveLevelUpInfo>;
  selectedMonUid: number | null;
  /** F8C: Incrementing sequence number triggers narrow detail modal ONLY on explicit cross-tab jump */
  openSheetSeq?: number;
  onSelectMon: (uid: number | null) => void;
  onPokeOp: (action: Record<string, unknown>, label: string) => Promise<void> | void;
  onOpenHunt: (huntId: string) => void;
  onHuntWithMon?: (uid: number) => void;
  onSimulateMon: (uid: number) => void;
}

type SortKey = "power" | "dps" | "ehp" | "bench" | "iv" | "lv";

const IV_STAT_LABELS = ["HP", "ATK", "DEF", "SpA", "SpD", "SPE"] as const;

const VERDICT_BADGE: Record<PokemonEvaluation["ivVerdict"], { label: string; cls: string }> = {
  elite: { label: "IV Elite", cls: "bg-amber-100 text-amber-800" },
  bom: { label: "IV Bom", cls: "bg-emerald-100 text-emerald-800" },
  mediano: { label: "IV Mediano", cls: "bg-slate-100 text-slate-700" },
  fraco: { label: "IV Fraco", cls: "bg-rose-100 text-rose-700" },
};

export const RosterView: React.FC<Props> = ({
  roster,
  player,
  trainerLevel,
  recentLevelUps = {},
  selectedMonUid,
  openSheetSeq = 0,
  onSelectMon,
  onPokeOp,
  onOpenHunt,
  onHuntWithMon,
  onSimulateMon,
}) => {
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<PokemonTier | "ALL">("ALL");
  const [quickFilter, setQuickFilter] = useState<
    "all" | "party" | "fuse" | "evolve" | "shiny"
  >("all");
  const [sortBy, setSortBy] = useState<SortKey>("power");
  const [listLimit, setListLimit] = useState(80);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [pendingOp, setPendingOp] = useState<string | null>(null);
  const lastSeqRef = useRef<number>(openSheetSeq);

  const partySpeciesSet = useMemo(
    () => new Set(player.party.map((m) => m.sp)),
    [player.party]
  );

  // Reset pagination on filter/sort change
  useEffect(() => {
    setListLimit(80);
  }, [search, tierFilter, quickFilter, sortBy]);

  // F8C: ONLY auto-open narrow detail sheet when `openSheetSeq` explicitly increments (from AdvisorView jump),
  // NEVER just because `selectedMonUid` was already populated from a previous tab visit!
  useEffect(() => {
    if (openSheetSeq > lastSeqRef.current) {
      lastSeqRef.current = openSheetSeq;
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setMobileSheetOpen(true);
      }
    }
  }, [openSheetSeq]);

  // Close mobile sheet on Esc (capture phase so App.tsx doesn't close entire drawer!) and auto-close on wide resize
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) setMobileSheetOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileSheetOpen) {
        e.stopImmediatePropagation();
        e.preventDefault();
        setMobileSheetOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [mobileSheetOpen]);

  const runReversibleOp = async (key: string, action: Record<string, unknown>, label: string) => {
    if (pendingOp !== null) return;
    setPendingOp(key);
    try {
      await onPokeOp(action, label);
    } finally {
      setPendingOp(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roster
      .filter((r) => {
        if (tierFilter !== "ALL" && r.tier !== tierFilter) return false;
        if (quickFilter === "party" && !r.inParty) return false;
        if (quickFilter === "fuse" && r.fusionDuplicates.length === 0) return false;
        if (quickFilter === "evolve" && !r.canEvolveTo?.ready) return false;
        if (quickFilter === "shiny" && !r.mon.sh) return false;
        if (!q) return true;
        return (
          r.species.name.toLowerCase().includes(q) ||
          (r.mon.nk?.toLowerCase().includes(q) ?? false) ||
          r.species.types.some((t) => (TYPE_PT[t] ?? t).toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        switch (sortBy) {
          case "dps":
            return b.baseDps - a.baseDps;
          case "ehp":
            return b.ehp - a.ehp;
          case "bench":
            return b.benchScore - a.benchScore;
          case "iv":
            return b.effectiveIvPct - a.effectiveIvPct;
          case "lv":
            return b.mon.lv - a.mon.lv || b.powerScore - a.powerScore;
          default:
            return b.powerScore - a.powerScore;
        }
      });
  }, [roster, search, tierFilter, quickFilter, sortBy]);

  const selected = useMemo(
    () => filtered.find((r) => r.mon.uid === selectedMonUid) ?? filtered[0] ?? null,
    [filtered, selectedMonUid]
  );

  const sCount = roster.filter((r) => r.tier === "S").length;
  const aCount = roster.filter((r) => r.tier === "A").length;
  const fuseCount = roster.filter((r) => r.fusionDuplicates.length > 0).length;
  const evoCount = roster.filter((r) => r.canEvolveTo?.ready).length;

  const renderInspector = (monEval: PokemonEvaluation, onCloseSheet?: () => void) => {
    const verdict = VERDICT_BADGE[monEval.ivVerdict];
    const xpInfo = xpProgressOf(monEval.mon);
    const effLv = effectiveLevelOf(monEval.mon, trainerLevel);
    const monUp = recentLevelUps[monEval.mon.uid];
    const atCap = monEval.mon.lv >= Math.min(100, trainerLevel);

    // P5 reversible guards (F1 unique-species party rule + min 1 party member)
    const speciesAlreadyInParty = !monEval.inParty && partySpeciesSet.has(monEval.mon.sp);
    const partyFull = !monEval.inParty && player.party.length >= 6;
    const isLastInParty = monEval.inParty && player.party.length <= 1;

    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-xl"
              style={{ backgroundColor: getTypeTheme(monEval.species.types[0]).badgeBg }}
            >
              <img
                src={getSpriteUrl(monEval.mon.sp, monEval.mon.sh)}
                alt={monEval.species.name}
                className="pixel-sprite h-14 w-14 object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-extrabold text-slate-950">
                  {formatMonLabel(monEval.mon)}
                </h3>
                <span
                  className={`rounded px-2 py-0.5 text-xs font-extrabold ${TIER_COLORS[monEval.tier]}`}
                >
                  Tier {monEval.tier}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {monEval.species.types.map((t) => {
                  const th = getTypeTheme(t);
                  return (
                    <span
                      key={t}
                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{ backgroundColor: th.badgeBg, color: th.badgeText }}
                    >
                      {TYPE_PT[t] ?? t}
                    </span>
                  );
                })}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  {effLv < monEval.mon.lv
                    ? `Nv ${effLv} (real ${monEval.mon.lv})`
                    : `Nv ${monEval.mon.lv}`}
                </span>
                {monUp && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">
                    ↑ Nv {monUp.toLv}!
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <div className="text-right">
              <div className="text-[11px] font-semibold text-slate-400">Força no Jogo</div>
              <div className="text-lg font-extrabold text-blue-600">
                ⚔ {formatInt(monEval.powerScore)}
              </div>
              <div className="text-[10px] font-bold text-slate-500">
                {formatDec(monEval.combinedMult, 2)}x mult
              </div>
            </div>
            {onCloseSheet && (
              <button
                onClick={onCloseSheet}
                aria-label="Fechar detalhes"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* P5: Quick Reversible Actions ONLY (NO candy/evolve/fuse/refine/oak here!) */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2">
          <button
            disabled={pendingOp !== null}
            onClick={() =>
              runReversibleOp(
                `fav:${monEval.mon.uid}`,
                { op: "fav", uid: monEval.mon.uid, on: !monEval.mon.fv },
                monEval.mon.fv
                  ? `${formatMonLabel(monEval.mon)} removido dos favoritos`
                  : `${formatMonLabel(monEval.mon)} marcado como favorito ★`
              )
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
              monEval.mon.fv
                ? "border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200/70"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Star className={`h-3 w-3 ${monEval.mon.fv ? "fill-amber-500 text-amber-600" : ""}`} />
            {monEval.mon.fv ? "Favorito" : "Favoritar"}
          </button>

          {monEval.inParty && !monEval.isActive && (
            <button
              disabled={pendingOp !== null}
              onClick={() =>
                runReversibleOp(
                  `active:${monEval.mon.uid}`,
                  { op: "set-active", uid: monEval.mon.uid },
                  `${formatMonLabel(monEval.mon)} colocado em campo!`
                )
              }
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Flame className="h-3 w-3" />
              Colocar em campo
            </button>
          )}

          {!monEval.inParty ? (
            <button
              disabled={pendingOp !== null || speciesAlreadyInParty || partyFull}
              title={
                speciesAlreadyInParty
                  ? `Bloqueado: já existe ${monEval.species.name} no time (máx. 1 por espécie no PokéHunt).`
                  : partyFull
                    ? "Time cheio (6/6). Mova alguém para o PC primeiro."
                    : "Mover este Pokémon do PC para o Time"
              }
              onClick={() =>
                runReversibleOp(
                  `to-party:${monEval.mon.uid}`,
                  { op: "to-party", uid: monEval.mon.uid, pin: true },
                  `${formatMonLabel(monEval.mon)} movido para o Time!`
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
            >
              <ArrowUpFromLine className="h-3 w-3" />
              {speciesAlreadyInParty
                ? "Espécie já no time"
                : partyFull
                  ? "Time cheio (6/6)"
                  : "Mover p/ Time"}
            </button>
          ) : (
            <button
              disabled={pendingOp !== null || isLastInParty}
              title={
                isLastInParty
                  ? "O time precisa de pelo menos 1 Pokémon."
                  : "Mover este Pokémon do Time para o PC"
              }
              onClick={() =>
                runReversibleOp(
                  `to-box:${monEval.mon.uid}`,
                  { op: "to-box", uid: monEval.mon.uid },
                  `${formatMonLabel(monEval.mon)} movido para o PC!`
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ArrowDownToLine className="h-3 w-3" />
              Mover p/ PC
            </button>
          )}
        </div>

        {/* Roles */}
        {monEval.roles.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {monEval.roles.map((role) => (
              <span
                key={role}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700"
              >
                <Crown className="h-3 w-3 text-amber-500" />
                {role}
              </span>
            ))}
          </div>
        )}

        {/* Live XP Progress Bar */}
        {xpInfo && (
          <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-700">
                {xpInfo.isMax
                  ? "Nível Máximo (100)"
                  : atCap
                    ? `No teto do treinador (Nv ${trainerLevel})`
                    : `Progresso p/ Nv ${monEval.mon.lv + 1}`}
              </span>
              <span className="font-extrabold text-blue-700">
                {xpInfo.isMax || atCap
                  ? "100%"
                  : `${formatDec(xpInfo.pct)}% · faltam ${formatInt(xpInfo.xpRemaining)} XP`}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  xpInfo.isMax || atCap ? "bg-emerald-500" : "bg-blue-600"
                }`}
                style={{ width: `${xpInfo.isMax || atCap ? 100 : xpInfo.pct}%` }}
              />
            </div>
          </div>
        )}

        {/* 6-Stat IV Breakdown Bars */}
        {monEval.mon.iv && monEval.mon.iv.length === 6 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                IVs Individuais ({formatDec(monEval.ivPct)}% total ·{" "}
                {formatDec(monEval.effectiveIvPct)}% efetivo)
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${verdict.cls}`}>
                {verdict.label}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-6 gap-1.5">
              {monEval.mon.iv.map((val, i) => {
                const pct = Math.round((val / 31) * 100);
                const barColor =
                  val === 31
                    ? "bg-amber-400"
                    : val >= 25
                      ? "bg-emerald-500"
                      : val >= 15
                        ? "bg-blue-500"
                        : "bg-rose-400";
                return (
                  <div key={IV_STAT_LABELS[i]} className="text-center">
                    <div className="text-[10px] font-bold text-slate-500">{IV_STAT_LABELS[i]}</div>
                    <div className="mx-auto mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div
                      className={`mt-0.5 text-[11px] font-extrabold ${
                        val === 31 ? "text-amber-600" : "text-slate-800"
                      }`}
                    >
                      {val}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Combat Stats Grid */}
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500">HP em Caçada</div>
            <div className="text-sm font-extrabold text-slate-900">{formatInt(monEval.huntHp)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500">DPS Base (1 alvo)</div>
            <div className="text-sm font-extrabold text-slate-900">{formatInt(monEval.baseDps)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500">Intervalo de Ataque</div>
            <div className="text-sm font-extrabold text-slate-900">
              {formatDec(monEval.intervalMs / 1000, 2)} s
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500">Mitigação Defesa</div>
            <div className="text-sm font-extrabold text-slate-900">{monEval.mitigation}%</div>
          </div>
        </div>

        {/* Passive + Fusion + Evolution */}
        <div className="mt-3.5 space-y-2 text-xs">
          {monEval.species.passive && (
            <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              <span className="font-semibold">
                Passiva: {PASSIVE_SHORT_PT[monEval.species.passive.k] ?? monEval.species.passive.k}
              </span>
              <span className="font-bold">
                {monEval.species.passive.k === "fantasma" || monEval.species.passive.k === "cura"
                  ? "Só em campo"
                  : `+${monEval.species.passive.v}% campo · +${formatDec(monEval.species.passive.v * 0.5)}% banco`}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
            <span className="flex items-center gap-1.5 font-semibold">
              <GitMerge className="h-3.5 w-3.5 text-indigo-600" />
              Fusão Atual / Máxima
            </span>
            <span className="font-bold">
              {monEval.mon.fu ?? 0} / {monEval.maxFusion}
              {monEval.fusionDuplicates.length > 0 && (
                <span className="ml-1.5 text-indigo-600">
                  ({monEval.fusionDuplicates.length} cópia segura!)
                </span>
              )}
            </span>
          </div>

          {monEval.canEvolveTo && (
            <div
              className={`flex items-center justify-between rounded-lg px-3 py-2 ${
                monEval.canEvolveTo.ready
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-slate-50 text-slate-600"
              }`}
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-3.5 w-3.5" />
                Evolução → {monEval.canEvolveTo.species.name}
                {monEval.canEvolveTo.stoneKey
                  ? ` (${STONE_LABEL_PT[monEval.canEvolveTo.stoneKey] ?? monEval.canEvolveTo.stoneKey})`
                  : ""}
              </span>
              <span className="font-bold">
                {monEval.canEvolveTo.ready
                  ? "Pronta!"
                  : monEval.canEvolveTo.missingStone && monEval.canEvolveTo.stoneKey
                    ? `Falta ${STONE_LABEL_PT[monEval.canEvolveTo.stoneKey] ?? monEval.canEvolveTo.stoneKey}`
                    : monEval.canEvolveTo.reqLevel
                      ? `Nv ${monEval.canEvolveTo.reqLevel}`
                      : "Especial"}
              </span>
            </div>
          )}
        </div>

        {/* Moveset */}
        <div className="mt-3.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span className="flex items-center gap-1.5">
              <Swords className="h-3.5 w-3.5 text-blue-600" />
              Golpes Atuais
            </span>
            {monEval.mon.lv < 30 && (
              <span className="text-[10px] font-semibold text-amber-700">
                Desbloqueia todos os golpes até Nv 30
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {getPokemonMoves(monEval.mon).map((m) => {
              const th = getTypeTheme(m.type);
              return (
                <span
                  key={m.id}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: th.badgeBg, color: th.badgeText }}
                >
                  {m.en} ({m.power} · {m.targets}x)
                </span>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5">
          {onHuntWithMon ? (
            <button
              onClick={() => onHuntWithMon(monEval.mon.uid)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Flame className="h-3.5 w-3.5" />
              Caçar com {formatMonLabel(monEval.mon)}
              {monEval.bestHuntName ? ` (${monEval.bestHuntName})` : ""}
            </button>
          ) : (
            monEval.bestHuntId && (
              <button
                onClick={() => onOpenHunt(monEval.bestHuntId!)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Flame className="h-3.5 w-3.5" />
                {monEval.bestHuntName} ({formatXpCompact(monEval.bestHuntXpPerHour)}/h)
              </button>
            )
          )}
          <button
            onClick={() => onSimulateMon(monEval.mon.uid)}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Simular upgrades
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top KPI summary bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-semibold text-slate-500">Total Analisado</div>
          <div className="mt-0.5 text-xl font-extrabold text-slate-950">{roster.length} Pokémon</div>
          <div className="text-xs text-slate-500">
            {sCount} Tier S · {aCount} Tier A
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-semibold text-slate-500">Maior Força da Conta</div>
          <div className="mt-0.5 truncate text-lg font-extrabold text-slate-950">
            {roster[0] ? `${roster[0].species.name} (${roster[0].tier})` : "—"}
          </div>
          <div className="text-xs text-slate-500">
            {roster[0] ? `⚔ ${formatInt(roster[0].powerScore)} · Nv ${roster[0].mon.lv}` : ""}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-semibold text-slate-500">Fusões Seguras</div>
          <div className="mt-0.5 text-xl font-extrabold text-blue-600">{fuseCount}</div>
          <div className="text-xs text-slate-500">sem sacrificar Shiny/Fav</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-semibold text-slate-500">Evoluções Prontas</div>
          <div className="mt-0.5 text-xl font-extrabold text-emerald-600">{evoCount}</div>
          <div className="text-xs text-slate-500">no nível e com pedra</div>
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar Pokémon ou tipo..."
              className="w-48 rounded-lg border border-slate-300 bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1">
            {(["ALL", "S", "A", "B", "C", "D"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTierFilter(t)}
                className={`rounded-lg px-2 py-1 text-xs font-bold transition ${
                  tierFilter === t
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t === "ALL" ? "Todos" : t}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: "all", label: "Tudo" },
              { id: "party", label: "Time" },
              { id: "fuse", label: "Fundir" },
              { id: "evolve", label: "Evoluir" },
              { id: "shiny", label: "★ Shiny" },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setQuickFilter(f.id as typeof quickFilter)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                  quickFilter === f.id
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
        >
          <option value="power">Força no Jogo (⚔)</option>
          <option value="dps">DPS Base</option>
          <option value="ehp">Resistência (EHP)</option>
          <option value="bench">Valor de Banco</option>
          <option value="iv">IV Efetivo %</option>
          <option value="lv">Nível</option>
        </select>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-7">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Nenhum Pokémon encontrado com esses filtros.
            </div>
          ) : (
            <>
              {filtered.slice(0, listLimit).map((item, idx) => {
                const isSel = selected?.mon.uid === item.mon.uid;
                const rowXp = xpProgressOf(item.mon);
                const rowUp = recentLevelUps[item.mon.uid];
                const effLv = effectiveLevelOf(item.mon, trainerLevel);
                const rowAtCap = item.mon.lv >= Math.min(100, trainerLevel);
                return (
                  <button
                    key={item.mon.uid}
                    onClick={() => {
                      onSelectMon(item.mon.uid);
                      if (window.innerWidth < 1024) setMobileSheetOpen(true);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition ${
                      isSel
                        ? "border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/15"
                        : rowUp
                          ? "border-emerald-300 bg-emerald-50/40 hover:border-emerald-400"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 shrink-0 text-center text-xs font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <img
                        src={getSpriteUrl(item.mon.sp, item.mon.sh)}
                        alt={item.species.name}
                        className="pixel-sprite h-11 w-11 shrink-0 object-contain"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-slate-900">
                            {formatMonLabel(item.mon)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${TIER_COLORS[item.tier]}`}
                          >
                            {item.tier}
                          </span>
                          {(item.mon.fu ?? 0) > 0 && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              +{item.mon.fu}
                            </span>
                          )}
                          {item.mon.fv && (
                            <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-800">
                              ★Fav
                            </span>
                          )}
                          {item.mon.sh && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              ✦
                            </span>
                          )}
                          {item.inParty && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              {item.isActive ? "Campo" : "Time"}
                            </span>
                          )}
                          {rowUp && (
                            <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              ↑ Nv {rowUp.toLv}
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className={rowUp ? "font-bold text-emerald-700" : ""}>
                            {effLv < item.mon.lv
                              ? `Nv ${effLv} (real ${item.mon.lv})`
                              : `Nv ${item.mon.lv}`}
                          </span>
                          {rowXp && !rowAtCap && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600">
                              <span className="inline-block h-1 w-10 overflow-hidden rounded-full bg-slate-200">
                                <span
                                  className="block h-full rounded-full bg-blue-500 transition-all duration-300"
                                  style={{ width: `${rowXp.pct}%` }}
                                />
                              </span>
                              {Math.floor(rowXp.pct)}%
                            </span>
                          )}
                          <span>·</span>
                          <span>IV {formatDec(item.effectiveIvPct)}%</span>
                          {item.species.passive && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-slate-700">
                                {PASSIVE_SHORT_PT[item.species.passive.k] ?? item.species.passive.k}{" "}
                                +{item.species.passive.v}%
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-sm font-extrabold text-slate-900">
                        ⚔ {formatInt(item.powerScore)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatInt(item.baseDps)} DPS
                      </div>
                    </div>
                  </button>
                );
              })}

              {filtered.length > listLimit && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                  <span>
                    Mostrando {Math.min(listLimit, filtered.length)} de {filtered.length} Pokémon
                  </span>
                  <button
                    onClick={() => setListLimit((l) => l + 80)}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1 font-bold text-slate-800 hover:bg-slate-100"
                  >
                    Carregar mais (+80)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Desktop Sticky Inspector */}
        <div className="hidden lg:col-span-5 lg:block">
          {selected && <div className="sticky top-16">{renderInspector(selected)}</div>}
        </div>
      </div>

      {/* Narrow / 560px Dock Mode Slide-Over Detail Modal */}
      {mobileSheetOpen && selected && (
        <div
          onClick={() => setMobileSheetOpen(false)}
          className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/45 p-3 lg:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            {renderInspector(selected, () => setMobileSheetOpen(false))}
          </div>
        </div>
      )}
    </div>
  );
};
