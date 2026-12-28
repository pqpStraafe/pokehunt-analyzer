export type DrawerChannel = "ext" | "us";

export function computeExpectedOrigin(appUrl: string): string {
  try {
    return new URL(appUrl).origin;
  } catch {
    return "";
  }
}

export function isAllowedMainMessage(
  evSource: MessageEventSource | null,
  win: Window
): boolean {
  return evSource === win;
}

export function isAllowedUiMessage(
  evSource: MessageEventSource | null,
  evOrigin: string,
  iframeContentWindow: Window | null | undefined,
  expectedAppOrigin: string
): boolean {
  if (!iframeContentWindow || !expectedAppOrigin) return false;
  return evSource === iframeContentWindow && evOrigin === expectedAppOrigin;
}

/**
 * P6: Secure in-place iframe cache-bust reload.
 * ONLY permitted on the `us` (Tampermonkey) channel over HTTPS, strictly preserving `expectedAppOrigin`.
 */
export function buildSafeReloadUrl(
  channel: DrawerChannel,
  baseAppUrl: string,
  expectedAppOrigin: string,
  requestedVersion: unknown,
  nowMs = Date.now()
): string | null {
  if (channel !== "us") return null;
  if (!expectedAppOrigin.startsWith("https://")) return null;
  const rawVer = typeof requestedVersion === "string" ? requestedVersion.trim() : "";
  const safeVer = rawVer.replace(/[^0-9a-zA-Z._-]/g, "").slice(0, 24) || "latest";
  try {
    const u = new URL(baseAppUrl);
    if (u.origin !== expectedAppOrigin || u.protocol !== "https:") return null;
    u.searchParams.set("cb", `${safeVer}_${Math.floor(nowMs / 1000)}`);
    return u.toString();
  } catch {
    return null;
  }
}
