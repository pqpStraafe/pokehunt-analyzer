import type { PokemonTier } from "../engine/types";

export function formatXpCompact(xp: number): string {
  if (!Number.isFinite(xp)) return "0";
  const clean = Math.abs(xp) < 1e-9 ? 0 : xp;
  const sign = clean < 0 ? "-" : "";
  const abs = Math.abs(clean);
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(".", ",")} bi`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(2).replace(".", ",")} mi`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toFixed(1).replace(".", ",")} mil`;
  }
  return `${sign}${Math.round(abs).toLocaleString("pt-BR")}`;
}

export function formatInt(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  return (rounded === 0 ? 0 : rounded).toLocaleString("pt-BR");
}

export function formatDec(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return "0";
  const clean = Math.abs(n) < 1e-9 ? 0 : n;
  return clean.toFixed(digits).replace(".", ",");
}

export function formatPct(n: number): string {
  if (!Number.isFinite(n)) return "0%";
  const rounded = Math.round(n * 10) / 10;
  const clean = rounded === 0 ? 0 : rounded;
  return Number.isInteger(clean) ? `${clean}%` : `${clean.toFixed(1).replace(".", ",")}%`;
}

export interface TypeTheme {
  cardBg: string;
  cardText: string;
  pillBg: string;
  pillText: string;
  watermarkColor: string;
  badgeBg: string;
  badgeText: string;
}

export const TYPE_THEMES: Record<string, TypeTheme> = {
  water: {
    cardBg: "#2575e6",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#dbeafe",
    badgeText: "#1d4ed8",
  },
  fire: {
    cardBg: "#d84a20",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.15)",
    badgeBg: "#ffedd5",
    badgeText: "#c2410c",
  },
  grass: {
    cardBg: "#3d8e33",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#dcfce7",
    badgeText: "#15803d",
  },
  electric: {
    cardBg: "#e6b800",
    cardText: "#1c1917",
    pillBg: "rgba(15, 23, 42, 0.12)",
    pillText: "#1c1917",
    watermarkColor: "rgba(120, 80, 0, 0.14)",
    badgeBg: "#fef9c3",
    badgeText: "#a16207",
  },
  normal: {
    cardBg: "#64748b",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.24)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#f1f5f9",
    badgeText: "#334155",
  },
  psychic: {
    cardBg: "#d63b72",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#fce7f3",
    badgeText: "#be185d",
  },
  ghost: {
    cardBg: "#604496",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.24)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#ede9fe",
    badgeText: "#6d28d9",
  },
  dragon: {
    cardBg: "#4f46e5",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#e0e7ff",
    badgeText: "#4338ca",
  },
  ice: {
    cardBg: "#0891b2",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.24)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.16)",
    badgeBg: "#cffafe",
    badgeText: "#0e7490",
  },
  fighting: {
    cardBg: "#b93628",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#fee2e2",
    badgeText: "#b91c1c",
  },
  poison: {
    cardBg: "#8b3ca8",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.22)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#f3e8ff",
    badgeText: "#7e22ce",
  },
  ground: {
    cardBg: "#b68238",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.20)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.15)",
    badgeBg: "#fef3c7",
    badgeText: "#b45309",
  },
  rock: {
    cardBg: "#8c7a52",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.20)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#f5f5f4",
    badgeText: "#57534e",
  },
  flying: {
    cardBg: "#5b7ee5",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.20)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.15)",
    badgeBg: "#e0e7ff",
    badgeText: "#3730a3",
  },
  bug: {
    cardBg: "#7da322",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.18)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.15)",
    badgeBg: "#ecfccb",
    badgeText: "#4d7c0f",
  },
  steel: {
    cardBg: "#64748b",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.20)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.14)",
    badgeBg: "#f1f5f9",
    badgeText: "#334155",
  },
  dark: {
    cardBg: "#334155",
    cardText: "#ffffff",
    pillBg: "rgba(255, 255, 255, 0.15)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.10)",
    badgeBg: "#e2e8f0",
    badgeText: "#1e293b",
  },
  fairy: {
    cardBg: "#db6297",
    cardText: "#ffffff",
    pillBg: "rgba(15, 23, 42, 0.18)",
    pillText: "#ffffff",
    watermarkColor: "rgba(255, 255, 255, 0.15)",
    badgeBg: "#fce7f3",
    badgeText: "#be185d",
  },
};

export function getTypeTheme(type: string): TypeTheme {
  return TYPE_THEMES[type] ?? TYPE_THEMES.normal;
}

export const TIER_COLORS: Record<PokemonTier, string> = {
  S: "bg-amber-500 text-white",
  A: "bg-violet-600 text-white",
  B: "bg-blue-600 text-white",
  C: "bg-emerald-600 text-white",
  D: "bg-slate-400 text-white",
};
