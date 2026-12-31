// Local, 100% private per-hunt physical map calibration memory (stored ONLY in browser localStorage).
// Learns each map's hidden walking rhythm (walkSecBetweenPacks) from real sessions (>=3 min) OR manual
// "Acertar com o jogo" inputs so ONE session calibrates that hunt for EVERY OTHER TEAM you test on it!

const STORAGE_KEY = "pokehunt_analyzer_calibration_v5";
const MAX_ENTRIES = 80;
const TTL_MS = 30 * 86_400_000; // 30 days

export interface HuntCalibrationRecord {
  huntId: string;
  totalMinutes: number;
  weightedRatio: number; // realXpPerHour / projectedXpPerHour
  learnedWalkSecPerPack?: number; // True physical fast-step walk seconds between packs!
  source: "auto" | "manual";
  lastRealXpPerHour: number;
  lastKills?: number;
  lastLeadSp: string;
  updatedAt: number;
}

type CalibrationMap = Record<string, HuntCalibrationRecord>;

let memCache: CalibrationMap | null = null;

function canUseStorage(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

function loadStore(): CalibrationMap {
  if (memCache) return memCache;
  if (!canUseStorage()) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memCache = {};
      return memCache;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      memCache = {};
      return memCache;
    }
    const now = Date.now();
    const cleaned: CalibrationMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, HuntCalibrationRecord>)) {
      if (
        v &&
        typeof v.huntId === "string" &&
        typeof v.weightedRatio === "number" &&
        Number.isFinite(v.weightedRatio) &&
        v.weightedRatio > 0.4 &&
        v.weightedRatio < 2.2 &&
        now - (v.updatedAt ?? 0) < TTL_MS
      ) {
        cleaned[k] = {
          ...v,
          source: v.source === "manual" ? "manual" : "auto",
        };
      }
    }
    memCache = cleaned;
    return cleaned;
  } catch {
    memCache = {};
    return memCache;
  }
}

function saveStore(map: CalibrationMap): void {
  memCache = map;
  if (!canUseStorage()) return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
      const trimmed: CalibrationMap = {};
      for (const [k, v] of entries.slice(0, MAX_ENTRIES)) trimmed[k] = v;
      memCache = trimmed;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore quota/privacy errors
  }
}

/**
 * Back-solves a map's physical fast-step walking time between packs from a real session observation:
 * `realSecPerPack = fightSecPerPack + bossSecPerPack + learnedWalkSecPerPack * walkStepMult`
 */
function solvePhysicalWalkSec(params: {
  elapsedMinutes: number;
  kills: number;
  realXpPerHour: number;
  projectedXpPerHour: number;
  packAvg?: number;
  fightSecPerPack?: number;
  bossSecPerPack?: number;
  walkStepMult?: number;
  xpPerKillEff?: number;
}): number | undefined {
  const {
    elapsedMinutes,
    kills,
    realXpPerHour,
    packAvg,
    fightSecPerPack,
    bossSecPerPack,
    walkStepMult,
    xpPerKillEff,
  } = params;
  if (!packAvg || fightSecPerPack == null || walkStepMult == null || walkStepMult <= 0) {
    return undefined;
  }
  const realKph =
    kills >= 25 && elapsedMinutes >= 3
      ? (kills / elapsedMinutes) * 60
      : xpPerKillEff && xpPerKillEff > 0
        ? realXpPerHour / xpPerKillEff
        : 0;
  if (!Number.isFinite(realKph) || realKph < 60 || realKph > 6000) return undefined;
  const realSecPerPack = (3600 / realKph) * packAvg;
  const impliedFastWalk = (realSecPerPack - fightSecPerPack - (bossSecPerPack ?? 0)) / walkStepMult;
  if (!Number.isFinite(impliedFastWalk) || impliedFastWalk < 2.5 || impliedFastWalk > 20) {
    return undefined;
  }
  return Math.round(impliedFastWalk * 100) / 100;
}

/**
 * Records a verified live session observation (`>= 8 min`, `>= 120 kills`, trainer XP/h active,
 * physically valid walk time). Automatically learns the map's walking rhythm so ALL teams benefit!
 */
export function recordLiveHuntSample(params: {
  huntId: string;
  leadSp: string;
  elapsedMinutes: number;
  kills: number;
  realXpPerHour: number;
  projectedXpPerHour: number;
  packAvg?: number;
  fightSecPerPack?: number;
  bossSecPerPack?: number;
  walkStepMult?: number;
  xpPerKillEff?: number;
}): boolean {
  const { huntId, leadSp, elapsedMinutes, kills, realXpPerHour, projectedXpPerHour } = params;
  // Require >= 8 min & >= 120 kills + tight physical ratio [0.72, 1.32] so stale/noisy sessions NEVER poison maps!
  if (!huntId || elapsedMinutes < 8 || kills < 120) return false;
  if (realXpPerHour <= 0 || projectedXpPerHour <= 0) return false;
  const rawRatio = realXpPerHour / projectedXpPerHour;
  if (!Number.isFinite(rawRatio) || rawRatio < 0.72 || rawRatio > 1.32) return false;

  // HARD PHYSICS GUARD (v4.2.2): NEVER save an auto-calibration if physical walk time cannot be solved!
  const solvedWalk = solvePhysicalWalkSec(params);
  if (solvedWalk === undefined) return false;

  const map = { ...loadStore() };
  const prev = map[huntId];
  // Never overwrite a manual calibration with an automatic sample
  if (prev?.source === "manual") return false;

  const clampedMins = Math.min(45, elapsedMinutes);
  const alpha = prev ? Math.min(0.45, clampedMins / (prev.totalMinutes + clampedMins + 6)) : 1;
  const nextRatio = prev ? prev.weightedRatio * (1 - alpha) + rawRatio * alpha : rawRatio;
  const nextMins = prev
    ? Math.min(240, Math.round(prev.totalMinutes * 0.85 + clampedMins))
    : Math.round(clampedMins);

  const nextWalk =
    prev?.learnedWalkSecPerPack !== undefined
      ? Math.round((prev.learnedWalkSecPerPack * (1 - alpha) + solvedWalk * alpha) * 100) / 100
      : solvedWalk;

  map[huntId] = {
    huntId,
    totalMinutes: nextMins,
    weightedRatio: Math.round(nextRatio * 1000) / 1000,
    learnedWalkSecPerPack: nextWalk,
    source: "auto",
    lastRealXpPerHour: Math.round(realXpPerHour),
    lastKills: Math.round(kills),
    lastLeadSp: leadSp,
    updatedAt: Date.now(),
  };
  saveStore(map);
  return true;
}

/**
 * Manual "Acertar com o jogo" calibration: user enters real (minutes, kills, realXpPerHour)
 * from a ~10-minute session and immediately calibrates that hunt's physical walk rhythm for ALL teams!
 */
export function recordManualMapCalibration(params: {
  huntId: string;
  leadSp: string;
  elapsedMinutes: number;
  kills: number;
  realXpPerHour: number;
  projectedXpPerHour: number;
  packAvg: number;
  fightSecPerPack: number;
  bossSecPerPack: number;
  walkStepMult: number;
  xpPerKillEff: number;
}): { ok: boolean; learnedWalkSec?: number; ratio?: number; error?: string } {
  const { huntId, leadSp, elapsedMinutes, kills, realXpPerHour, projectedXpPerHour } = params;
  if (!huntId) return { ok: false, error: "Caçada inválida." };
  if (!Number.isFinite(elapsedMinutes) || elapsedMinutes < 2) {
    return { ok: false, error: "Informe pelo menos 2 minutos de caçada (ideal: ~10 min)." };
  }
  if (!Number.isFinite(realXpPerHour) || realXpPerHour < 1000) {
    return { ok: false, error: "Informe um XP/h real válido (ex: 152000)." };
  }
  const rawRatio = projectedXpPerHour > 0 ? realXpPerHour / projectedXpPerHour : 1;
  if (!Number.isFinite(rawRatio) || rawRatio < 0.35 || rawRatio > 2.4) {
    return {
      ok: false,
      error: "Valor muito fora da curva — confira se os bônus (Premium/Pergaminho) e o time batem com a sessão.",
    };
  }

  const solvedWalk = solvePhysicalWalkSec(params);
  const map = { ...loadStore() };
  map[huntId] = {
    huntId,
    totalMinutes: Math.max(5, Math.round(elapsedMinutes)),
    weightedRatio: Math.round(rawRatio * 1000) / 1000,
    learnedWalkSecPerPack: solvedWalk,
    source: "manual",
    lastRealXpPerHour: Math.round(realXpPerHour),
    lastKills: kills > 0 ? Math.round(kills) : undefined,
    lastLeadSp: leadSp,
    updatedAt: Date.now(),
  };
  saveStore(map);
  return { ok: true, learnedWalkSec: solvedWalk, ratio: Math.round(rawRatio * 1000) / 1000 };
}

/**
 * Returns physical calibration for a hunt learned by real sessions or manual "Acertar com o jogo".
 */
export function getHuntCalibration(huntId: string): {
  factor: number;
  learnedWalkSecPerPack?: number;
  minutes: number;
  rawRatio: number;
  source: "auto" | "manual";
} | null {
  if (!canUseStorage()) return null;
  const rec = loadStore()[huntId];
  if (!rec || rec.totalMinutes < 3) return null;
  // Manual calibration gets high confidence immediately; auto shrinks smoothly with observed minutes
  const weight =
    rec.source === "manual"
      ? 0.92
      : Math.min(0.85, rec.totalMinutes / (rec.totalMinutes + 10));
  const blended = 1 + (rec.weightedRatio - 1) * weight;
  const factor = Math.max(0.68, Math.min(1.45, Math.round(blended * 1000) / 1000));
  return {
    factor,
    learnedWalkSecPerPack: rec.learnedWalkSecPerPack,
    minutes: rec.totalMinutes,
    rawRatio: rec.weightedRatio,
    source: rec.source,
  };
}

export function getAllCalibratedMaps(): HuntCalibrationRecord[] {
  if (!canUseStorage()) return [];
  return Object.values(loadStore()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function removeMapCalibration(huntId: string): void {
  const map = { ...loadStore() };
  delete map[huntId];
  saveStore(map);
}

export function getCalibrationSummary(): { huntsCount: number; totalMinutes: number } {
  if (!canUseStorage()) return { huntsCount: 0, totalMinutes: 0 };
  const vals = Object.values(loadStore());
  return {
    huntsCount: vals.length,
    totalMinutes: vals.reduce((a, r) => a + r.totalMinutes, 0),
  };
}

export function clearCalibrationMemory(): void {
  memCache = {};
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
