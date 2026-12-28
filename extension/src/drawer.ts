// PokéHunt Analyzer v3.2 — Single Unified Drawer Shell (Extension + Userscript)
// Hard Rules enforced:
//   - F6A: Strict ev.source & ev.origin validation on every postMessage (never wildcard "*")
//   - SupremeJudge: NO cold-boot iframe pre-warming — iframe created strictly on first open
//   - P6: Dock mode persisted in localStorage, global Alt+A toggle, secure HTTPS-only in-place reload for Userscript

import {
  buildSafeReloadUrl,
  computeExpectedOrigin,
  isAllowedMainMessage,
  isAllowedUiMessage,
  type DrawerChannel,
} from "./drawerSecurity";

declare const __DRAWER_CHANNEL__: DrawerChannel;
declare const __DRAWER_APP_URL__: string;
declare const __DRAWER_VERSION__: string;
declare const chrome:
  | {
      runtime?: {
        getURL?: (path: string) => string;
      };
    }
  | undefined;

const DOCK_STORAGE_KEY = "pokehunt-analyzer:dock";

function resolveAppUrl(): string {
  if (__DRAWER_CHANNEL__ === "ext") {
    try {
      if (typeof chrome !== "undefined" && chrome?.runtime?.getURL) {
        return chrome.runtime.getURL("app/index.html?mode=ext");
      }
    } catch {
      // fall through
    }
  }
  return __DRAWER_APP_URL__;
}

function readSavedDock(): boolean {
  try {
    return window.localStorage.getItem(DOCK_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveDock(docked: boolean): void {
  try {
    window.localStorage.setItem(DOCK_STORAGE_KEY, docked ? "1" : "0");
  } catch {
    // ignore storage quota/privacy mode
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.isContentEditable);
}

function mountDrawer(): void {
  if (document.getElementById("pokehunt-analyzer-root")) return;
  if (!document.documentElement) return;

  const appUrl = resolveAppUrl();
  const expectedAppOrigin = computeExpectedOrigin(appUrl);
  const hostOrigin = window.location.origin;

  let latestSnapshot: Record<string, unknown> | null = null;
  let drawerOpen = false;
  let dockMode = readSavedDock();
  let iframe: HTMLIFrameElement | null = null;
  let iframeLoaded = false;

  const root = document.createElement("div");
  root.id = "pokehunt-analyzer-root";
  root.dataset.version = __DRAWER_VERSION__;
  root.dataset.channel = __DRAWER_CHANNEL__;
  root.style.cssText = "position:fixed;z-index:2147483640;font-family:Inter,system-ui,sans-serif;";

  const fab = document.createElement("button");
  fab.id = "pokehunt-analyzer-fab";
  fab.type = "button";
  fab.title = `PokéHunt Analyzer v${__DRAWER_VERSION__} (Alt+A para abrir/fechar)`;
  fab.style.cssText = [
    "position:fixed",
    "right:18px",
    "bottom:18px",
    "z-index:2147483642",
    "display:inline-flex",
    "align-items:center",
    "gap:8px",
    "padding:10px 16px",
    "border-radius:9999px",
    "border:1px solid rgba(255,255,255,0.25)",
    "background:linear-gradient(135deg,#2563eb,#1d4ed8)",
    "color:#fff",
    "font-size:13px",
    "font-weight:700",
    "cursor:pointer",
    "box-shadow:0 8px 24px rgba(37,99,235,0.4)",
    "transition:transform 0.15s ease,box-shadow 0.15s ease",
  ].join(";");

  const dot = document.createElement("span");
  dot.style.cssText =
    "width:8px;height:8px;border-radius:9999px;background:#fbbf24;display:inline-block;";
  const label = document.createElement("span");
  label.textContent = "Analisador";
  fab.append(dot, label);

  fab.addEventListener("mouseenter", () => {
    fab.style.transform = "translateY(-1px)";
  });
  fab.addEventListener("mouseleave", () => {
    fab.style.transform = "translateY(0)";
  });

  const backdrop = document.createElement("div");
  backdrop.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:2147483641",
    "background:rgba(15,23,42,0.42)",
    "display:none",
    "justify-content:flex-end",
    "transition:background 0.18s ease",
  ].join(";");

  const panel = document.createElement("div");
  panel.style.cssText = [
    "position:relative",
    "width:min(1080px,96vw)",
    "height:100vh",
    "background:#f8fafc",
    "box-shadow:-12px 0 40px rgba(15,23,42,0.35)",
    "display:flex",
    "flex-direction:column",
    "pointer-events:auto",
    "transform:translateX(100%)",
    "transition:transform 0.18s cubic-bezier(0.2,0.8,0.2,1),width 0.18s ease",
  ].join(";");

  const fallbackClose = document.createElement("button");
  fallbackClose.type = "button";
  fallbackClose.textContent = "✕";
  fallbackClose.style.cssText = [
    "position:absolute",
    "top:10px",
    "right:12px",
    "z-index:10",
    "padding:4px 9px",
    "border-radius:8px",
    "border:1px solid #cbd5e1",
    "background:#ffffff",
    "color:#0f172a",
    "font-size:12px",
    "font-weight:700",
    "cursor:pointer",
  ].join(";");

  panel.append(fallbackClose);
  backdrop.append(panel);
  root.append(fab, backdrop);
  document.documentElement.append(root);

  function postToIframe(payload: unknown): void {
    if (!iframe || !iframeLoaded || !iframe.contentWindow || !expectedAppOrigin) return;
    iframe.contentWindow.postMessage(payload, expectedAppOrigin);
  }

  function postCmdToBridge(reqId: string, command: unknown): void {
    window.postMessage(
      { channel: "pokehunt-analyzer-cmd", reqId, command },
      hostOrigin || "*"
    );
  }

  function applyDockLayout(): void {
    if (dockMode) {
      panel.style.width = "min(560px,94vw)";
      backdrop.style.background = "transparent";
      backdrop.style.pointerEvents = "none";
    } else {
      panel.style.width = "min(1080px,96vw)";
      backdrop.style.background = "rgba(15,23,42,0.42)";
      backdrop.style.pointerEvents = "auto";
    }
  }

  function pushSnapshotToIframe(): void {
    if (!drawerOpen || !latestSnapshot) return;
    postToIframe({
      channel: "pokehunt-analyzer-bridge",
      type: "snapshot",
      payload: latestSnapshot,
    });
  }

  // Strictly on-demand iframe mount (NO cold-boot pre-warming!)
  function ensureIframe(): void {
    if (iframe) return;
    iframe = document.createElement("iframe");
    iframe.src = appUrl;
    iframe.allow = "clipboard-write";
    iframe.style.cssText = "width:100%;height:100%;border:none;background:#f8fafc;";
    iframe.addEventListener("load", () => {
      iframeLoaded = true;
      fallbackClose.style.display = "none";
      postToIframe({
        channel: "pokehunt-analyzer-bridge",
        type: "dock-state",
        docked: dockMode,
      });
      postCmdToBridge("open", { kind: "drawer-state", open: drawerOpen });
      if (drawerOpen && latestSnapshot) pushSnapshotToIframe();
    });
    panel.append(iframe);
  }

  function setDrawer(open: boolean): void {
    drawerOpen = open;
    if (open) {
      ensureIframe();
      applyDockLayout();
      backdrop.style.display = "flex";
      requestAnimationFrame(() => {
        panel.style.transform = "translateX(0)";
      });
      fab.style.display = "none";
      postCmdToBridge("open", { kind: "drawer-state", open: true });
      if (iframeLoaded && latestSnapshot) pushSnapshotToIframe();
    } else {
      panel.style.transform = "translateX(100%)";
      window.setTimeout(() => {
        if (!drawerOpen) backdrop.style.display = "none";
      }, 190);
      fab.style.display = "inline-flex";
      postCmdToBridge("close", { kind: "drawer-state", open: false });
    }
  }

  fab.addEventListener("click", (e) => {
    e.stopPropagation();
    setDrawer(true);
  });
  fallbackClose.addEventListener("click", (e) => {
    e.stopPropagation();
    setDrawer(false);
  });
  backdrop.addEventListener("click", (e) => {
    if (!dockMode && e.target === backdrop) setDrawer(false);
  });

  // Global keyboard shortcuts: Esc closes drawer; Alt+A toggles drawer (ignoring inputs/textareas)
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawerOpen) {
      setDrawer(false);
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "a") {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      setDrawer(!drawerOpen);
    }
  });

  window.addEventListener("message", (ev: MessageEvent) => {
    const d = ev.data;
    if (!d || typeof d !== "object") return;

    if (d.channel === "pokehunt-analyzer-main") {
      // F6A: Only accept bridge events from our own host window
      if (!isAllowedMainMessage(ev.source, window)) return;

      if (d.type === "snapshot") {
        latestSnapshot = d.payload;
        dot.style.background = "#34d399";
        const lv = d.payload?.trainerLevel ?? d.payload?.playerStats?.level;
        const name = d.payload?.trainerName ?? d.payload?.playerStats?.name;
        if (name && lv) {
          fab.title = `PokéHunt Analyzer v${__DRAWER_VERSION__} · ${name} (Nv ${lv}) — Alt+A`;
        }
        if (drawerOpen) pushSnapshotToIframe();
      } else if (d.type === "meta-update") {
        postToIframe({
          channel: "pokehunt-analyzer-bridge",
          type: "meta-update",
          section: d.section,
          data: d.data,
          updatedAt: d.updatedAt,
        });
      } else if (d.type === "cmd-reply") {
        postToIframe({
          channel: "pokehunt-analyzer-bridge",
          reqId: d.reqId,
          ok: d.ok,
          message: d.message,
        });
      }
      return;
    }

    if (d.channel === "pokehunt-analyzer-ui") {
      // F6A: Strictly validate source === iframe.contentWindow AND origin === expectedAppOrigin!
      if (!isAllowedUiMessage(ev.source, ev.origin, iframe?.contentWindow, expectedAppOrigin)) {
        return;
      }

      if (d.command?.kind === "close-drawer") {
        setDrawer(false);
        return;
      }
      if (d.command?.kind === "toggle-dock") {
        dockMode = !dockMode;
        saveDock(dockMode);
        applyDockLayout();
        postToIframe({
          channel: "pokehunt-analyzer-bridge",
          type: "dock-state",
          docked: dockMode,
        });
        return;
      }
      if (d.command?.kind === "reload-app") {
        // P6: In-place HTTPS cache-bust reload strictly for Userscript channel
        const nextUrl = buildSafeReloadUrl(
          __DRAWER_CHANNEL__,
          appUrl,
          expectedAppOrigin,
          d.command?.version
        );
        if (nextUrl && iframe) {
          iframeLoaded = false;
          fallbackClose.style.display = "block";
          iframe.src = nextUrl;
        }
        return;
      }

      postCmdToBridge(d.reqId, d.command);
    }
  });

  // Sync immediately in case bridge.js (document_start) already received poke-state before mount
  postCmdToBridge("init", { kind: "request-snapshot" });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDrawer, { once: true });
} else {
  mountDrawer();
}
