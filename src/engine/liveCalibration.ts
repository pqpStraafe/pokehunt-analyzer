// Local, 100% private per-hunt self-calibration memory (stored ONLY in browser localStorage).
// Learns from real >=3 min live sessions to continuously sharpen XP/h projections without any external server!

const STORAGE_KEY = "pokehunt_analyzer_calibration_v1";
const MAX_ENTRIES = 60;
const TTL_MS = 14 * 86_400_000; // 14 days

export interface HuntCalibrationRecord {
  huntId: string;
  totalMinutes: number;
  weightedRatio: number; // realXpPerHour / projectedXpPerHour
  lastRealXpPerHour: number;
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
        v.weightedRatio > 0.5 &&
        v.weightedRatio < 1.8 &&
        now - (v.updatedAt ?? 0) < TTL_MS
      ) {
        cleaned[k] = v;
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
    // Evict oldest if over cap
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
 * Records a verified live session observation (`>= 3 min`, `>= 40 kills`, trainer XP/h active).
 */
export function recordLiveHuntSample(params: {
  huntId: string;
  leadSp: string;
  elapsedMinutes: number;
  kills: number;
  realXpPerHour: number;
  projectedXpPerHour: number;
}): boolean {
  const { huntId, leadSp, elapsedMinutes, kills, realXpPerHour, projectedXpPerHour } = params;
  if (!huntId || elapsedMinutes < 3 || kills < 40) return false;
  if (realXpPerHour <= 0 || projectedXpPerHour <= 0) return false;
  const rawRatio = realXpPerHour / projectedXpPerHour;
  // Reject extreme outliers (e.g., player paused/AFK or switched mid-session)
  if (!Number.isFinite(rawRatio) || rawRatio < 0.55 || rawRatio > 1.65) return false;

  const map = { ...loadStore() };
  const prev = map[huntId];
  const clampedMins = Math.min(45, elapsedMinutes);
  const alpha = prev ? Math.min(0.45, clampedMins / (prev.totalMinutes + clampedMins + 6)) : 1;
  const nextRatio = prev ? prev.weightedRatio * (1 - alpha) + rawRatio * alpha : rawRatio;
  const nextMins = prev
    ? Math.min(180, Math.round(prev.totalMinutes * 0.85 + clampedMins))
    : Math.round(clampedMins);

  map[huntId] = {
    huntId,
    totalMinutes: nextMins,
    weightedRatio: Math.round(nextRatio * 1000) / 1000,
    lastRealXpPerHour: Math.round(realXpPerHour),
    lastLeadSp: leadSp,
    updatedAt: Date.now(),
  };
  saveStore(map);
  return true;
}

/**
 * Returns Bayesian-shrunk multiplier `[0.78, 1.25]` for a hunt calibrated by real sessions.
 * Returns `null` if no browser calibration exists yet (or in Node test environment).
 */
export function getHuntCalibration(huntId: string): {
  factor: number;
  minutes: number;
  rawRatio: number;
} | null {
  if (!canUseStorage()) return null;
  const rec = loadStore()[huntId];
  if (!rec || rec.totalMinutes < 3) return null;
  // Shrink toward 1.0 when few minutes observed; converges toward real ratio as minutes grow
  const weight = Math.min(0.75, rec.totalMinutes / (rec.totalMinutes + 15));
  const blended = 1 + (rec.weightedRatio - 1) * weight;
  const factor = Math.max(0.78, Math.min(1.25, Math.round(blended * 1000) / 1000));
  return {
    factor,
    minutes: rec.totalMinutes,
    rawRatio: rec.weightedRatio,
  };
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
