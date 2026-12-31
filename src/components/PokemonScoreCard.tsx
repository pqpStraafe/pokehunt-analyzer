import React, { useMemo, useState } from "react";
import { scorePokemon0to10, type PokemonScoreBreakdown } from "../engine/pokemonScore";
import type { PokeMon } from "../engine/types";
import { formatDec } from "../utils/format";

interface Props {
  mon: PokeMon;
  compact?: boolean;
}

// Clockwise from top: Vida (0), Ataque (1), Defesa (2), Velocidade (5), SP defesa (4), SP ataque (3)
const RADAR_AXES: {
  statIdx: 0 | 1 | 2 | 3 | 4 | 5;
  label: string;
  angleDeg: number;
  labelDx: number;
  labelDy: number;
  anchor: "middle" | "start" | "end";
}[] = [
  { statIdx: 0, label: "Vida", angleDeg: -90, labelDx: 0, labelDy: -16, anchor: "middle" },
  { statIdx: 1, label: "Ataque", angleDeg: -30, labelDx: 10, labelDy: -4, anchor: "start" },
  { statIdx: 2, label: "Defesa", angleDeg: 30, labelDx: 10, labelDy: 8, anchor: "start" },
  { statIdx: 5, label: "Velocidade", angleDeg: 90, labelDx: 0, labelDy: 22, anchor: "middle" },
  { statIdx: 4, label: "SP defesa", angleDeg: 150, labelDx: -10, labelDy: 8, anchor: "end" },
  { statIdx: 3, label: "SP ataque", angleDeg: 210, labelDx: -10, labelDy: -4, anchor: "end" },
];

const VERDICT_COLOR: Record<PokemonScoreBreakdown["verdict"], string> = {
  Excelente: "text-emerald-700",
  "Muito bom": "text-blue-700",
  Bom: "text-slate-900",
  Mediano: "text-amber-700",
  Fraco: "text-rose-700",
};

export const PokemonScoreCard: React.FC<Props> = ({ mon, compact = false }) => {
  const [mode, setMode] = useState<"iv" | "species">("iv");
  const score = useMemo(() => scorePokemon0to10(mon), [mon]);

  const cx = 145;
  const cy = 112;
  const radius = 66;
  const values = mode === "iv" ? score.ivValues : score.speciesValues;
  const maxRef = mode === "iv" ? 31 : 155;

  const pointAt = (angleDeg: number, frac: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + Math.cos(rad) * radius * frac,
      y: cy + Math.sin(rad) * radius * frac,
    };
  };

  const ringPolys = [0.33, 0.66, 1.0].map((frac) =>
    RADAR_AXES.map((a) => {
      const p = pointAt(a.angleDeg, frac);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(" ")
  );

  const dataPoints = RADAR_AXES.map((a) => {
    const val = values[a.statIdx];
    const frac = Math.min(1, Math.max(0.12, val / maxRef));
    return { ...a, val, pt: pointAt(a.angleDeg, frac), outer: pointAt(a.angleDeg, 1.0) };
  });

  const dataPoly = dataPoints.map((d) => `${d.pt.x.toFixed(1)},${d.pt.y.toFixed(1)}`).join(" ");

  const bars = [
    {
      label: "Status da espécie",
      sub: "comparados com as outras espécies (30%)",
      val: score.speciesStatsScore,
    },
    {
      label: "Golpes",
      sub: "no mesmo corpo neutro vs melhor conjunto do jogo (20%)",
      val: score.movesScore,
    },
    {
      label: "IVs",
      sub: score.hasRealIvs
        ? "80% dano + 20% resistência no que os golpes usam (20%)"
        : `estimado pelo Tier ${score.tier} (IVs exatos indisponíveis)`,
      val: score.ivsScore,
    },
    {
      label: "Força (Tier, Fusão e Shiny)",
      sub: `Tier ${score.tier}${(mon.fu ?? 0) > 0 ? ` · fusão +${mon.fu}` : ""}${mon.sh ? " · Shiny" : ""} (30%)`,
      val: score.forceScore,
    },
  ];

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-white ${
        compact ? "p-3.5" : "p-4"
      }`}
    >
      {/* Top Score Header: "7 de 10 | Muito bom | Tier B, nível 52" */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black tracking-tight text-slate-950">
              {score.overallInt}
            </span>
            <span className="text-xs font-semibold text-slate-500">de 10</span>
          </div>
          <div>
            <div className={`text-sm font-extrabold leading-tight ${VERDICT_COLOR[score.verdict]}`}>
              {score.verdict}{" "}
              <span className="text-[11px] font-bold text-slate-400">
                ({formatDec(score.overall)}/10)
              </span>
            </div>
            <div className="text-[11px] font-medium text-slate-500">
              Tier {score.tier}, nível {mon.lv}
              {(mon.fu ?? 0) > 0 ? ` · fusão +${mon.fu}` : ""}
              {(mon.rf ?? 0) > 0 ? ` · refino +${mon.rf}` : ""}
            </div>
          </div>
        </div>

        {/* Mode Toggle: [ IVs deste ] [ Status da espécie ] */}
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setMode("iv")}
            className={`rounded-lg px-2.5 py-1 transition ${
              mode === "iv"
                ? "bg-white text-blue-700 shadow-2xs ring-1 ring-blue-500/40"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            IVs deste
          </button>
          <button
            type="button"
            onClick={() => setMode("species")}
            className={`rounded-lg px-2.5 py-1 transition ${
              mode === "species"
                ? "bg-white text-blue-700 shadow-2xs ring-1 ring-blue-500/40"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Status da espécie
          </button>
        </div>
      </div>

      {/* Pure-SVG Hexagonal Radar Chart */}
      <div className="mt-2 flex flex-col items-center">
        <svg
          viewBox="0 0 290 232"
          className="h-auto w-full max-w-[270px] select-none"
          role="img"
          aria-label={`Gráfico radar de ${mode === "iv" ? "IVs" : "status da espécie"}`}
        >
          {/* Concentric Hexagon Grid */}
          {ringPolys.map((pts, i) => (
            <polygon
              key={i}
              points={pts}
              fill="none"
              stroke="var(--ph-radar-grid, #e2e8f0)"
              strokeWidth="1"
            />
          ))}

          {/* Spokes */}
          {dataPoints.map((d) => (
            <line
              key={d.label}
              x1={cx}
              y1={cy}
              x2={d.outer.x}
              y2={d.outer.y}
              stroke="var(--ph-radar-grid, #e2e8f0)"
              strokeWidth="1"
            />
          ))}

          {/* Filled Stat Polygon */}
          <polygon
            points={dataPoly}
            fill="var(--ph-radar-fill, rgba(37, 99, 235, 0.16))"
            stroke="var(--ph-radar-accent, #1d6fd8)"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Vertices + Labels (blue highlight for offensive stats used by moves!) */}
          {dataPoints.map((d) => {
            const isBlue = score.highlightedAxes[d.statIdx];
            const lx = d.outer.x + d.labelDx;
            const ly = d.outer.y + d.labelDy;
            return (
              <g key={d.label}>
                <circle
                  cx={d.pt.x}
                  cy={d.pt.y}
                  r={isBlue ? 4.5 : 3.5}
                  fill="var(--ph-radar-accent, #1d6fd8)"
                  stroke="var(--ph-surface, #ffffff)"
                  strokeWidth="1.5"
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor={d.anchor}
                  fill={isBlue ? "var(--ph-radar-accent, #1d6fd8)" : "var(--ph-radar-label, #64748b)"}
                  fontSize="11"
                  fontWeight={isBlue ? "700" : "500"}
                >
                  {d.label}
                </text>
                <text
                  x={lx}
                  y={ly + 14}
                  textAnchor={d.anchor}
                  fill={isBlue ? "var(--ph-radar-accent, #1d6fd8)" : "var(--ph-radar-val, #0f172a)"}
                  fontSize="12"
                  fontWeight="800"
                >
                  {d.val}
                </text>
              </g>
            );
          })}
        </svg>

        <p className="-mt-1 text-center text-[11px] text-slate-500">
          {mode === "iv"
            ? score.hasRealIvs
              ? "IVs dele, de 0 a 31. Em azul, o que os golpes usam."
              : `IVs estimados pelo Tier ${score.tier}. Em azul, o que os golpes usam.`
            : "Status base da espécie. Em azul, o que os golpes usam."}
        </p>
      </div>

      {/* 3 Clean Breakdown Progress Bars */}
      <div className="mt-3 space-y-2.5">
        {bars.map((b) => (
          <div key={b.label}>
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">{b.label}</div>
                <div className="text-[10px] text-slate-500">{b.sub}</div>
              </div>
              <span className="text-sm font-black tabular-nums text-slate-950">
                {formatDec(b.val)}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(4, b.val * 10))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
