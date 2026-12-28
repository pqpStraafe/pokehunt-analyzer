import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, FlaskConical, Sparkles } from "lucide-react";
import {
  DB,
  HUNT_MAP,
  SPECIES_MAP,
  formatMonLabel,
  getLiveEvolutions,
  getSpecies,
  getSpriteUrl,
  maxFusionOf,
  tierOf,
} from "../engine/pokehuntMath";
import { optimizeBenchForHunt, simulateTeamOnHunt } from "../engine/simulator";
import type { BenchPolicy, PlayerState, PokeMon } from "../engine/types";
import {
  TIER_COLORS,
  formatDec,
  formatInt,
  formatXpCompact,
} from "../utils/format";

interface Props {
  player: PlayerState;
  benchPolicy: BenchPolicy;
  initialMonUid: number | null;
  initialHuntId: string | null;
}

export const SimulatorView: React.FC<Props> = ({
  player,
  benchPolicy,
  initialMonUid,
  initialHuntId,
}) => {
  const allMons = useMemo(
    () => [...player.party, ...player.box],
    [player.party, player.box]
  );

  const [selectedUid, setSelectedUid] = useState<number>(
    initialMonUid ?? player.activeUid ?? allMons[0]?.uid ?? 0
  );
  const [huntId, setHuntId] = useState<string>(
    initialHuntId ?? player.currentHuntId ?? "ice-golem-hunt"
  );
  const [addLevels, setAddLevels] = useState(0);
  const [scaleTrainerLevel, setScaleTrainerLevel] = useState(false);
  const [targetFusion, setTargetFusion] = useState<number | null>(null);
  const [forceShiny, setForceShiny] = useState(false);
  const [simulateEvolution, setSimulateEvolution] = useState(false);

  const baseMon = useMemo(
    () => allMons.find((m) => m.uid === selectedUid) ?? allMons[0],
    [allMons, selectedUid]
  );

  // Reset sliders cleanly whenever the underlying baseMon changes (e.g. account switch or release/fusion)
  useEffect(() => {
    setAddLevels(0);
    setTargetFusion(null);
    setForceShiny(false);
    setSimulateEvolution(false);
  }, [baseMon?.uid]);

  // If the Pokémon actually evolved live in-game, clear the simulated evolution toggle
  useEffect(() => {
    setSimulateEvolution(false);
  }, [baseMon?.sp]);

  const hunt = useMemo(
    () => HUNT_MAP.get(huntId) ?? DB.hunts[0],
    [huntId]
  );

  const baseSpecies = baseMon ? getSpecies(baseMon.sp) : null;
  const maxFu = baseMon ? maxFusionOf({ ...baseMon, sh: forceShiny || baseMon.sh }) : 0;
  const evoTarget = useMemo(() => {
    if (!baseMon) return null;
    const liveEvos = getLiveEvolutions(baseMon.sp);
    return liveEvos[0] ? SPECIES_MAP.get(liveEvos[0].to) ?? null : null;
  }, [baseMon]);

  // Respect PokéHunt Lv 100 Pokémon level cap in both current-cap and future-trainer-cap modes!
  const currentCap = Math.min(100, player.trainerLevel);
  const maxAddLevels = baseMon
    ? scaleTrainerLevel
      ? Math.max(0, Math.min(30, 100 - baseMon.lv))
      : Math.max(0, Math.min(30, currentCap - baseMon.lv))
    : 0;

  const simMon: PokeMon | null = useMemo(() => {
    if (!baseMon) return null;
    const clampedAdd = Math.min(addLevels, maxAddLevels);
    const nextLv = Math.min(100, Math.max(baseMon.lv, baseMon.lv + clampedAdd));
    const nextSp = simulateEvolution && evoTarget ? evoTarget.id : baseMon.sp;
    const movesChanged = nextSp !== baseMon.sp || clampedAdd > 0;
    const minFu = baseMon.fu ?? 0;
    const nextFu =
      targetFusion !== null ? Math.max(minFu, Math.min(maxFu, targetFusion)) : minFu;
    return {
      ...baseMon,
      sp: nextSp,
      lv: nextLv,
      fu: nextFu,
      sh: forceShiny || baseMon.sh,
      // Clear old gb/og/gr on evolution or level-up so live Kanto `An` learnset is simulated accurately!
      gb: movesChanged ? undefined : baseMon.gb,
      og: movesChanged ? undefined : baseMon.og,
      gr: movesChanged ? undefined : baseMon.gr,
    };
  }, [baseMon, addLevels, maxAddLevels, simulateEvolution, evoTarget, targetFusion, maxFu, forceShiny]);

  const relevantHunts = useMemo(() => {
    const effLv = Math.min(100, player.trainerLevel);
    const simLv = Math.min(100, simMon?.lv ?? effLv);
    const hi = Math.min(100, Math.max(effLv, simLv) + 20);
    const lo = Math.max(1, effLv - 20);
    const list = DB.hunts.filter((h) => h.calcLv >= lo && h.calcLv <= hi);
    const selected = HUNT_MAP.get(huntId);
    if (selected && !list.some((h) => h.id === selected.id)) {
      return [selected, ...list];
    }
    return list;
  }, [player.trainerLevel, simMon?.lv, huntId]);

  // Split `beforeSim` from `afterSim` so dragging sliders NEVER recomputes the baseline bench!
  const beforeSim = useMemo(() => {
    if (!baseMon || !hunt) return null;
    const benchBefore = optimizeBenchForHunt(hunt, baseMon, allMons, player, "trainer_xp", benchPolicy);
    return simulateTeamOnHunt(hunt, [baseMon, ...benchBefore], 0, player);
  }, [baseMon, hunt, allMons, player, benchPolicy]);

  const simResult = useMemo(() => {
    if (!baseMon || !simMon || !hunt || !beforeSim) return null;
    const isUnchanged =
      simMon.sp === baseMon.sp &&
      simMon.lv === baseMon.lv &&
      (simMon.fu ?? 0) === (baseMon.fu ?? 0) &&
      Boolean(simMon.sh) === Boolean(baseMon.sh) &&
      !scaleTrainerLevel;
    if (isUnchanged) return { before: beforeSim, after: beforeSim };

    const afterPlayer: PlayerState = scaleTrainerLevel
      ? { ...player, trainerLevel: Math.max(player.trainerLevel, simMon.lv) }
      : player;
    const benchAfter = optimizeBenchForHunt(
      hunt,
      simMon,
      allMons.map((m) => (m.uid === baseMon.uid ? simMon : m)),
      afterPlayer,
      "trainer_xp",
      benchPolicy
    );
    const after = simulateTeamOnHunt(hunt, [simMon, ...benchAfter], 0, afterPlayer);
    return { before: beforeSim, after };
  }, [baseMon, simMon, hunt, beforeSim, allMons, player, benchPolicy, scaleTrainerLevel]);

  if (!baseMon || !baseSpecies || !simMon || !hunt || !simResult) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Nenhum Pokémon disponível na conta para simular upgrades.
      </div>
    );
  }

  const simSpecies = getSpecies(simMon.sp);
  const { before, after } = simResult;

  const xpDiffPct =
    before.trainerXpPerHour > 0
      ? Math.round(((after.trainerXpPerHour - before.trainerXpPerHour) / before.trainerXpPerHour) * 1000) / 10
      : after.trainerXpPerHour > 0
        ? 100
        : 0;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2.5">
          <FlaskConical className="h-6 w-6 text-blue-600" />
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-950">
              Simulador “E se...”
            </h2>
            <p className="text-sm text-slate-600">
              Teste evoluções, fusões, níveis extras ou shiny antes de gastar Rare Candies ou
              cópias no Laboratório.
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Pick Pokemon */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
              Pokémon Base
            </label>
            <select
              value={baseMon.uid}
              onChange={(e) => {
                setSelectedUid(Number(e.target.value));
                setTargetFusion(null);
                setSimulateEvolution(false);
                setAddLevels(0);
                setForceShiny(false);
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-500"
            >
              {allMons.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {formatMonLabel(m)} · Nv {m.lv} · Tier {tierOf(m)}
                  {(m.fu ?? 0) > 0 ? ` · Fusão ${m.fu}` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Pick Hunt */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
              Caçada Alvo
            </label>
            <select
              value={hunt.id}
              onChange={(e) => setHuntId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-500"
            >
              {relevantHunts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} (Nv {h.listLv} · calc {h.calcLv})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sliders & Toggles */}
        <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
          <div>
            <div className="flex justify-between text-xs font-bold text-slate-700">
              <span>Subir níveis</span>
              <span className="text-blue-600">
                Nv {baseMon.lv} → {simMon.lv}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={maxAddLevels}
              disabled={maxAddLevels === 0}
              value={Math.min(addLevels, maxAddLevels)}
              onChange={(e) => setAddLevels(Number(e.target.value))}
              className="mt-2 w-full accent-blue-600 disabled:opacity-40"
            />
            <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <input
                type="checkbox"
                checked={scaleTrainerLevel}
                onChange={(e) => setScaleTrainerLevel(e.target.checked)}
                className="accent-blue-600"
              />
              Subir também Nv do Treinador (simular teto futuro)
            </label>
          </div>

          <div>
            <div className="flex justify-between text-xs font-bold text-slate-700">
              <span>Nível de Fusão</span>
              <span className="text-indigo-600">
                {simMon.fu ?? 0} / {maxFu}
              </span>
            </div>
            <input
              type="range"
              min={baseMon.fu ?? 0}
              max={maxFu}
              value={simMon.fu ?? 0}
              onChange={(e) => setTargetFusion(Number(e.target.value))}
              className="mt-2 w-full accent-indigo-600"
            />
          </div>

          <div className="flex flex-col justify-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={forceShiny || Boolean(baseMon.sh)}
                disabled={Boolean(baseMon.sh)}
                onChange={(e) => setForceShiny(e.target.checked)}
                className="accent-amber-500"
              />
              Simular ★ Shiny (+5% stats, +1 fusão máx)
            </label>

            {evoTarget && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-emerald-700">
                <input
                  type="checkbox"
                  checked={simulateEvolution}
                  onChange={(e) => setSimulateEvolution(e.target.checked)}
                  className="accent-emerald-600"
                />
                <Sparkles className="h-3.5 w-3.5" />
                Simular evolução → {evoTarget.name}
              </label>
            )}
          </div>
        </div>

        {/* Comparison Cards */}
        <div className="mt-6 grid grid-cols-1 items-center gap-4 md:grid-cols-11">
          {/* Before */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 md:col-span-5">
            <div className="flex items-center gap-3">
              <img
                src={getSpriteUrl(baseMon.sp, baseMon.sh)}
                alt={baseSpecies.name}
                className="pixel-sprite h-14 w-14 object-contain"
              />
              <div>
                <div className="text-xs font-bold uppercase text-slate-400">Atual</div>
                <div className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900">
                  {baseSpecies.name}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${TIER_COLORS[tierOf(baseMon)]}`}
                  >
                    {tierOf(baseMon)}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  Nv {baseMon.lv} · Fusão {baseMon.fu ?? 0} · risco <strong>{before.risk}</strong>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-white p-2.5">
                <div className="text-[10px] font-semibold text-slate-400">XP/h</div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatXpCompact(before.trainerXpPerHour)}
                </div>
              </div>
              <div className="rounded-lg bg-white p-2.5">
                <div className="text-[10px] font-semibold text-slate-400">Abates/h</div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatInt(before.killsPerHour)}
                </div>
              </div>
              <div className="rounded-lg bg-white p-2.5">
                <div className="text-[10px] font-semibold text-slate-400">s/abate</div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatDec(before.secPerKill)}s
                </div>
              </div>
            </div>
          </div>

          {/* Arrow */}
          <div className="flex flex-col items-center justify-center md:col-span-1">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-blue-700">
              <ArrowRight className="h-5 w-5" />
            </div>
            <span
              className={`mt-1 text-xs font-extrabold ${
                xpDiffPct > 0
                  ? "text-emerald-600"
                  : xpDiffPct < 0
                    ? "text-rose-600"
                    : "text-slate-400"
              }`}
            >
              {xpDiffPct > 0 ? `+${formatDec(xpDiffPct)}%` : `${formatDec(xpDiffPct)}%`}
            </span>
          </div>

          {/* After */}
          <div className="rounded-2xl border-2 border-blue-500 bg-blue-50/40 p-5 md:col-span-5">
            <div className="flex items-center gap-3">
              <img
                src={getSpriteUrl(simMon.sp, simMon.sh)}
                alt={simSpecies.name}
                className="pixel-sprite h-14 w-14 object-contain"
              />
              <div>
                <div className="text-xs font-bold uppercase text-blue-600">Simulado</div>
                <div className="flex items-center gap-1.5 text-lg font-extrabold text-slate-950">
                  {simSpecies.name}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${TIER_COLORS[tierOf(simMon)]}`}
                  >
                    {tierOf(simMon)}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  Nv {simMon.lv} · Fusão {simMon.fu ?? 0}
                  {simMon.sh ? " · ★ Shiny" : ""}
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                <div className="text-[10px] font-semibold text-slate-400">XP/h</div>
                <div className="text-sm font-extrabold text-blue-700">
                  {formatXpCompact(after.trainerXpPerHour)}
                </div>
              </div>
              <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                <div className="text-[10px] font-semibold text-slate-400">Abates/h</div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatInt(after.killsPerHour)}
                </div>
              </div>
              <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                <div className="text-[10px] font-semibold text-slate-400">s/abate</div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatDec(after.secPerKill)}s
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
