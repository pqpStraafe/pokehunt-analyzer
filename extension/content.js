// PokéHunt Analyzer v2 — Smooth Lazy Drawer, 560px/1080px Dock Mode & Native Close Relay
(() => {
  if (document.getElementById("pokehunt-analyzer-root")) return;

  let latestSnapshot = null;
  let drawerOpen = false;
  let dockMode = false; // false = 1080px full drawer, true = 560px watch-live side dock
  let iframe = null;
  let iframeLoaded = false;

  const root = document.createElement("div");
  root.id = "pokehunt-analyzer-root";
  root.style.cssText = "position:fixed;z-index:2147483640;font-family:Inter,system-ui,sans-serif;";

  // Floating toggle pill button
  const fab = document.createElement("button");
  fab.id = "pokehunt-analyzer-fab";
  fab.type = "button";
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

  // Slide-over drawer backdrop + panel (iframe created lazily on first open!)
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

  // Fallback close button shown ONLY until the React header mounts its own integrated ✕ Fechar button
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

  function applyDockLayout() {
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

  function pushSnapshotToIframe() {
    if (!drawerOpen || !iframe || !iframeLoaded || !latestSnapshot || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(
      { channel: "pokehunt-analyzer-bridge", type: "snapshot", payload: latestSnapshot },
      "*"
    );
  }

  function ensureIframe() {
    if (iframe) return;
    iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL("app/index.html?mode=ext");
    iframe.allow = "clipboard-write";
    iframe.style.cssText = "width:100%;height:100%;border:none;background:#f8fafc;";
    iframe.addEventListener("load", () => {
      iframeLoaded = true;
      fallbackClose.style.display = "none";
      window.postMessage(
        { channel: "pokehunt-analyzer-cmd", reqId: "open", command: { kind: "drawer-state", open: drawerOpen } },
        "*"
      );
      if (drawerOpen && latestSnapshot) pushSnapshotToIframe();
    });
    panel.append(iframe);
  }

  function setDrawer(open) {
    drawerOpen = open;
    if (open) {
      ensureIframe();
      applyDockLayout();
      backdrop.style.display = "flex";
      requestAnimationFrame(() => {
        panel.style.transform = "translateX(0)";
      });
      fab.style.display = "none";
      window.postMessage(
        { channel: "pokehunt-analyzer-cmd", reqId: "open", command: { kind: "drawer-state", open: true } },
        "*"
      );
    } else {
      panel.style.transform = "translateX(100%)";
      window.setTimeout(() => {
        if (!drawerOpen) backdrop.style.display = "none";
      }, 190);
      fab.style.display = "inline-flex";
      window.postMessage(
        { channel: "pokehunt-analyzer-cmd", reqId: "close", command: { kind: "drawer-state", open: false } },
        "*"
      );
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
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawerOpen) setDrawer(false);
  });

  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || typeof d !== "object") return;

    if (d.channel === "pokehunt-analyzer-main") {
      if (d.type === "snapshot") {
        latestSnapshot = d.payload;
        dot.style.background = "#34d399";
        const lv = d.payload?.trainerLevel ?? d.payload?.playerStats?.level;
        const name = d.payload?.trainerName ?? d.payload?.playerStats?.name;
        if (name && lv) {
          fab.title = `PokéHunt Analyzer · ${name} (Nv ${lv}) — sincronizado ao vivo`;
        }
        if (drawerOpen) pushSnapshotToIframe();
      } else if (d.type === "meta-update" && iframeLoaded && iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage(
          {
            channel: "pokehunt-analyzer-bridge",
            type: "meta-update",
            section: d.section,
            data: d.data,
            updatedAt: d.updatedAt,
          },
          "*"
        );
      } else if (d.type === "cmd-reply" && iframeLoaded && iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage(
          {
            channel: "pokehunt-analyzer-bridge",
            reqId: d.reqId,
            ok: d.ok,
            message: d.message,
          },
          "*"
        );
      }
    } else if (d.channel === "pokehunt-analyzer-ui") {
      if (d.command?.kind === "close-drawer") {
        setDrawer(false);
        return;
      }
      if (d.command?.kind === "toggle-dock") {
        dockMode = !dockMode;
        applyDockLayout();
        if (iframe && iframe.contentWindow) {
          iframe.contentWindow.postMessage(
            { channel: "pokehunt-analyzer-bridge", type: "dock-state", docked: dockMode },
            "*"
          );
        }
        return;
      }
      window.postMessage(
        {
          channel: "pokehunt-analyzer-cmd",
          reqId: d.reqId,
          command: d.command,
        },
        "*"
      );
    }
  });

  // Sync immediately in case bridge.js (document_start) already received poke-state before document_idle
  window.postMessage(
    { channel: "pokehunt-analyzer-cmd", reqId: "init", command: { kind: "request-snapshot" } },
    "*"
  );
})();
