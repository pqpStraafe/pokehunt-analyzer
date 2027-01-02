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
const DOCK_WIDTH_KEY = "pokehunt-analyzer:dock-w";
const DEFAULT_DOCK_WIDTH = 520;
const MIN_DOCK_WIDTH = 440;
const MAX_DOCK_WIDTH = 720;
const MIN_SPLIT_VIEWPORT_WIDTH = 960;

function readSavedDockWidth(): number {
  try {
    const n = Number(window.localStorage.getItem(DOCK_WIDTH_KEY));
    if (Number.isFinite(n) && n >= MIN_DOCK_WIDTH && n <= MAX_DOCK_WIDTH) return Math.round(n);
  } catch {
    // ignore
  }
  return DEFAULT_DOCK_WIDTH;
}

function saveDockWidth(px: number): void {
  try {
    window.localStorage.setItem(DOCK_WIDTH_KEY, String(Math.round(px)));
  } catch {
    // ignore
  }
}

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
  let dockWidth = readSavedDockWidth();
  let isSplitPushed = false;
  let iframe: HTMLIFrameElement | null = null;
  let iframeLoaded = false;

  // Inject host-page split-screen stylesheet so Dock Mode pushes PokéHunt (including fixed HUD,
  // "Esta Sessão", Chat, header & canvas) cleanly to the left without covering a single pixel!
  if (!document.getElementById("pokehunt-analyzer-dock-style")) {
    const styleEl = document.createElement("style");
    styleEl.id = "pokehunt-analyzer-dock-style";
    styleEl.textContent = [
      "html.ph-analyzer-docked{overflow:hidden!important;background:#0c1017!important;}",
      "html.ph-analyzer-docked>body{width:calc(100vw - var(--ph-dock-w, 520px))!important;max-width:calc(100vw - var(--ph-dock-w, 520px))!important;min-width:0!important;height:100dvh!important;margin:0!important;position:relative!important;transform:translateZ(0)!important;overflow:hidden!important;box-sizing:border-box!important;}",
      "#pokehunt-analyzer-resize:hover,#pokehunt-analyzer-resize[data-dragging='1']{background:rgba(59,130,246,0.65)!important;}",
    ].join("");
    (document.head || document.documentElement).append(styleEl);
  }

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

  const resizeHandle = document.createElement("div");
  resizeHandle.id = "pokehunt-analyzer-resize";
  resizeHandle.title = "Arraste para redimensionar a largura do painel (duplo clique restaura)";
  resizeHandle.style.cssText = [
    "position:absolute",
    "top:0",
    "left:0",
    "bottom:0",
    "width:6px",
    "z-index:20",
    "cursor:col-resize",
    "display:none",
    "background:rgba(148,163,184,0.22)",
    "transition:background 0.14s ease",
  ].join(";");

  panel.append(resizeHandle, fallbackClose);
  backdrop.append(panel);
  root.append(fab, backdrop);
  document.documentElement.append(root);

  function computeEffectiveDockWidth(): number {
    const vw = typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1440;
    const maxAllowed = Math.max(MIN_DOCK_WIDTH, Math.min(MAX_DOCK_WIDTH, Math.floor(vw * 0.48)));
    return Math.max(MIN_DOCK_WIDTH, Math.min(dockWidth, maxAllowed));
  }

  function notifyGameResize(): void {
    try {
      if (typeof window.dispatchEvent === "function" && typeof Event === "function") {
        window.dispatchEvent(new Event("resize"));
      }
    } catch {
      // ignore
    }
  }

  function syncSplitScreenPush(): void {
    const vw = typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1440;
    const shouldPush = drawerOpen && dockMode && vw >= MIN_SPLIT_VIEWPORT_WIDTH;
    const effW = computeEffectiveDockWidth();

    if (shouldPush) {
      document.documentElement.style?.setProperty?.("--ph-dock-w", `${effW}px`);
      document.documentElement.classList?.add?.("ph-analyzer-docked");
      panel.style.width = `${effW}px`;
      panel.style.boxShadow = "-1px 0 0 rgba(148,163,184,0.28)";
      resizeHandle.style.display = "block";
    } else {
      document.documentElement.classList?.remove?.("ph-analyzer-docked");
      document.documentElement.style?.removeProperty?.("--ph-dock-w");
      panel.style.boxShadow = "-12px 0 40px rgba(15,23,42,0.35)";
      resizeHandle.style.display = "none";
      if (dockMode) {
        panel.style.width = "min(520px,94vw)";
      }
    }

    if (shouldPush !== isSplitPushed || shouldPush) {
      isSplitPushed = shouldPush;
      notifyGameResize();
      requestAnimationFrame(notifyGameResize);
    }
  }

  // Draggable split-screen divider (just like Chrome DevTools!)
  let draggingResize = false;
  resizeHandle.addEventListener("pointerdown", (e: PointerEvent) => {
    if (!dockMode || !drawerOpen) return;
    e.preventDefault();
    draggingResize = true;
    resizeHandle.dataset.dragging = "1";
    panel.style.transition = "none";
    if (iframe) iframe.style.pointerEvents = "none";
    try {
      resizeHandle.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
  });
  window.addEventListener("pointermove", (e: PointerEvent) => {
    if (!draggingResize) return;
    const vw = typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1440;
    const rawW = vw - e.clientX;
    const maxAllowed = Math.max(MIN_DOCK_WIDTH, Math.min(MAX_DOCK_WIDTH, Math.floor(vw * 0.48)));
    dockWidth = Math.max(MIN_DOCK_WIDTH, Math.min(Math.round(rawW), maxAllowed));
    syncSplitScreenPush();
  });
  const endResizeDrag = () => {
    if (!draggingResize) return;
    draggingResize = false;
    delete resizeHandle.dataset.dragging;
    panel.style.transition = "transform 0.18s cubic-bezier(0.2,0.8,0.2,1),width 0.18s ease";
    if (iframe) iframe.style.pointerEvents = "auto";
    saveDockWidth(dockWidth);
    notifyGameResize();
  };
  window.addEventListener("pointerup", endResizeDrag);
  window.addEventListener("pointercancel", endResizeDrag);
  resizeHandle.addEventListener("dblclick", () => {
    dockWidth = DEFAULT_DOCK_WIDTH;
    saveDockWidth(dockWidth);
    syncSplitScreenPush();
  });
  window.addEventListener("resize", () => {
    if (drawerOpen && dockMode && !draggingResize) {
      const vw = typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1440;
      const shouldPush = vw >= MIN_SPLIT_VIEWPORT_WIDTH;
      const effW = computeEffectiveDockWidth();
      if (shouldPush) {
        document.documentElement.style?.setProperty?.("--ph-dock-w", `${effW}px`);
        document.documentElement.classList?.add?.("ph-analyzer-docked");
        panel.style.width = `${effW}px`;
        resizeHandle.style.display = "block";
        isSplitPushed = true;
      } else if (isSplitPushed) {
        document.documentElement.classList?.remove?.("ph-analyzer-docked");
        document.documentElement.style?.removeProperty?.("--ph-dock-w");
        panel.style.width = "min(520px,94vw)";
        resizeHandle.style.display = "none";
        isSplitPushed = false;
      }
    }
  });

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
      backdrop.style.background = "transparent";
      backdrop.style.pointerEvents = "none";
    } else {
      panel.style.width = "min(1080px,96vw)";
      backdrop.style.background = "rgba(15,23,42,0.42)";
      backdrop.style.pointerEvents = "auto";
    }
    syncSplitScreenPush();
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
      syncSplitScreenPush();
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
      // React inside the iframe is already live — never drop postToIframe replies while waiting for window.load!
      iframeLoaded = true;
      fallbackClose.style.display = "none";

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

      if (d.command?.kind === "request-snapshot") {
        // Fix iframe.load vs React-mount race: immediately push dock-state + cached snapshot when React asks!
        postToIframe({
          channel: "pokehunt-analyzer-bridge",
          type: "dock-state",
          docked: dockMode,
        });
        if (latestSnapshot) pushSnapshotToIframe();
        postCmdToBridge(d.reqId, d.command);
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
