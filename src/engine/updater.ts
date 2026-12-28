import { isRunningInExtension } from "./liveBridge";

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "3.2.1";

export const REPO_SLUG: string =
  typeof __REPO_SLUG__ !== "undefined" ? __REPO_SLUG__ : "";

export type InstallChannel = "userscript" | "extension" | "web";

export interface RemoteVersionManifest {
  version: string;
  minBridgeVersion?: string;
  releasedAt?: string;
  changelog?: string[];
  userscriptUrl?: string;
  extensionZipUrl?: string;
  installPageUrl?: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  needsBridgeUpdate: boolean;
  canInPlaceReload: boolean;
  currentVersion: string;
  bridgeVersion: string | null;
  latestVersion: string;
  changelog: string[];
  actionUrl: string;
  installPageUrl: string;
  channel: InstallChannel;
}

const CACHE_KEY = "pokehunt_analyzer_update_cache_v1";
const DISMISS_KEY = "pokehunt_analyzer_dismissed_ver_v1";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export function getInstallChannel(): InstallChannel {
  if (typeof window === "undefined") return "web";
  const params = new URLSearchParams(window.location.search);
  if (params.get("channel") === "us") return "userscript";
  if (isRunningInExtension()) return "extension";
  return "web";
}

export function getInstalledBridgeVersion(): string | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("v");
  return v && /^\d+\.\d+\.\d+/.test(v) ? v : null;
}

export function resolveUpdateBaseUrl(): string {
  const configured =
    typeof __UPDATE_BASE_URL__ !== "undefined" ? __UPDATE_BASE_URL__.trim().replace(/\/+$/, "") : "";
  if (configured) return configured;

  // When hosted on GitHub Pages / HTTPS (userscript iframe or web preview), infer parent URL automatically
  if (typeof window !== "undefined" && /^https?:$/i.test(window.location.protocol)) {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      try {
        const cur = window.location.href;
        if (/\/app(\/|$)/i.test(window.location.pathname)) {
          return new URL("../", cur).toString().replace(/\/+$/, "");
        }
        return new URL("./", cur).toString().replace(/\/+$/, "");
      } catch {
        // ignore
      }
    }
  }
  return "";
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function isVersionDismissed(version: string): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === version;
  } catch {
    return false;
  }
}

export function dismissUpdateVersion(version: string): void {
  try {
    localStorage.setItem(DISMISS_KEY, version);
  } catch {
    // ignore
  }
}

function buildResult(manifest: RemoteVersionManifest, baseUrl: string): UpdateCheckResult {
  const channel = getInstallChannel();
  const bridgeVersion = getInstalledBridgeVersion();
  const latestVersion = manifest.version || APP_VERSION;
  const appOutdated = compareSemver(latestVersion, APP_VERSION) > 0;
  const bridgeOutdated =
    channel === "userscript" &&
    bridgeVersion !== null &&
    Boolean(manifest.minBridgeVersion && compareSemver(manifest.minBridgeVersion, bridgeVersion) > 0);

  const installPageUrl = manifest.installPageUrl || (baseUrl ? `${baseUrl}/` : "");
  const userscriptUrl =
    manifest.userscriptUrl || (baseUrl ? `${baseUrl}/pokehunt-analyzer.user.js` : "");
  const extensionZipUrl =
    manifest.extensionZipUrl || (baseUrl ? `${baseUrl}/pokehunt-analyzer-extension.zip` : "");

  const canInPlaceReload =
    channel === "userscript" &&
    appOutdated &&
    !bridgeOutdated &&
    typeof window !== "undefined" &&
    window.location.protocol === "https:";

  return {
    hasUpdate: appOutdated || bridgeOutdated,
    needsBridgeUpdate: bridgeOutdated,
    canInPlaceReload,
    currentVersion: APP_VERSION,
    bridgeVersion,
    latestVersion,
    changelog: Array.isArray(manifest.changelog) ? manifest.changelog.slice(0, 4) : [],
    actionUrl: channel === "userscript" ? userscriptUrl : extensionZipUrl || installPageUrl,
    installPageUrl,
    channel,
  };
}

export async function checkForUpdates(force = false): Promise<UpdateCheckResult | null> {
  const baseUrl = resolveUpdateBaseUrl();
  if (!baseUrl) return null;

  if (!force) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as { at: number; manifest: RemoteVersionManifest };
        if (cached?.manifest?.version && Date.now() - cached.at < CHECK_INTERVAL_MS) {
          return buildResult(cached.manifest, baseUrl);
        }
      }
    } catch {
      // ignore
    }
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 5000) : null;
  try {
    const bust = Math.floor(Date.now() / 60_000);
    const res = await fetch(`${baseUrl}/version.json?t=${bust}`, {
      cache: "no-store",
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const manifest = (await res.json()) as RemoteVersionManifest;
    if (!manifest || typeof manifest.version !== "string") return null;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), manifest }));
    } catch {
      // ignore
    }
    return buildResult(manifest, baseUrl);
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}
