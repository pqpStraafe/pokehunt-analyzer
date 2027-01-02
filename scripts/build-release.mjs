import { build } from "esbuild";
import { zipSync } from "fflate";
import fs from "fs";
import path from "path";

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const releaseCfg = fs.existsSync(path.join(root, "release.config.json"))
  ? JSON.parse(fs.readFileSync(path.join(root, "release.config.json"), "utf8"))
  : {};

const version = pkg.version;
const repo = (process.env.POKEHUNT_REPO ?? releaseCfg.repo ?? "").trim();
const baseUrl = (process.env.POKEHUNT_BASE_URL ?? releaseCfg.baseUrl ?? "").trim().replace(/\/+$/, "");
const minBridgeVersion = releaseCfg.minBridgeVersion || version;
const changelog = Array.isArray(releaseCfg.changelog) ? releaseCfg.changelog : [];

const webDist = path.join(root, "dist");
const extDist = path.join(root, "dist-extension");
const siteDir = path.join(root, "dist-site");

if (!fs.existsSync(webDist) || !fs.existsSync(extDist)) {
  console.error("Error: run `npm run build && npm run build:ext` first.");
  process.exit(1);
}

fs.rmSync(siteDir, { recursive: true, force: true });
fs.mkdirSync(siteDir, { recursive: true });

// 1. Copy React app into dist-site/app
fs.cpSync(webDist, path.join(siteDir, "app"), { recursive: true });

// 2. Pack dist-extension/ into dist-site/pokehunt-analyzer-extension.zip using pure-JS fflate
function collectFiles(dir, prefix = "") {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      Object.assign(out, collectFiles(full, rel));
    } else {
      out[rel] = new Uint8Array(fs.readFileSync(full));
    }
  }
  return out;
}

const zipEntries = collectFiles(extDist, "pokehunt-analyzer-extension");
const zipBytes = zipSync(zipEntries, { level: 6 });
fs.writeFileSync(path.join(siteDir, "pokehunt-analyzer-extension.zip"), zipBytes);

// 3. Build self-contained Tampermonkey / Violentmonkey Userscript from unified bridge.ts + drawer.ts!
const effectiveAppUrl = baseUrl
  ? `${baseUrl}/app/index.html?mode=ext&channel=us&v=${encodeURIComponent(version)}`
  : `https://YOUR-GITHUB-USER.github.io/pokehunt-analyzer/app/index.html?mode=ext&channel=us&v=${encodeURIComponent(version)}`;

const [bridgeBundle, drawerBundle] = await Promise.all([
  build({
    entryPoints: [path.join(root, "extension/src/bridge.ts")],
    bundle: true,
    format: "iife",
    minify: true,
    target: "es2022",
    write: false,
  }),
  build({
    entryPoints: [path.join(root, "extension/src/drawer.ts")],
    bundle: true,
    format: "iife",
    minify: true,
    target: "es2022",
    define: {
      __DRAWER_CHANNEL__: JSON.stringify("us"),
      __DRAWER_APP_URL__: JSON.stringify(effectiveAppUrl),
      __DRAWER_VERSION__: JSON.stringify(version),
    },
    write: false,
  }),
]);
const bridgeJs = bridgeBundle.outputFiles[0].text;
const drawerJs = drawerBundle.outputFiles[0].text;

const userscriptUrl = baseUrl ? `${baseUrl}/pokehunt-analyzer.user.js` : "";
const extensionZipUrl = baseUrl ? `${baseUrl}/pokehunt-analyzer-extension.zip` : "";
const installPageUrl = baseUrl ? `${baseUrl}/` : "";

const headerLines = [
  "// ==UserScript==",
  "// @name         PokéHunt Analyzer",
  `// @namespace    ${repo ? `https://github.com/${repo}` : "https://pokehunt.com.br/"}`,
  `// @version      ${version}`,
  "// @description  Analisador ao vivo 100% somente leitura (sem automação) para PokéHunt (pokehunt.com.br): melhor caçada, Nota 0-10 + Radar, Tier List por Nível, 300 lutas em Ginásios, dicas de Poções/Pokébolas e Mercado.",
  "// @match        https://pokehunt.com.br/*",
  "// @match        https://*.pokehunt.com.br/*",
  "// @run-at       document-start",
  "// @grant        none",
  ...(userscriptUrl ? [`// @updateURL    ${userscriptUrl}`, `// @downloadURL  ${userscriptUrl}`] : []),
  ...(installPageUrl ? [`// @homepageURL  ${installPageUrl}`] : []),
  "// ==/UserScript==",
];

const userscriptContent = [
  headerLines.join("\n"),
  "",
  "/* PokéHunt Analyzer Live Bridge (MAIN world, runs at document-start) */",
  bridgeJs.trim(),
  "",
  "/* PokéHunt Analyzer Unified Slide-Over Drawer (auto-updating remote UI, F6A strict origin) */",
  drawerJs.trim(),
  "",
].join("\n");

fs.writeFileSync(path.join(siteDir, "pokehunt-analyzer.user.js"), userscriptContent, "utf8");

// 4. Write version.json manifest for auto-update checks
const versionManifest = {
  version,
  minBridgeVersion,
  releasedAt: new Date().toISOString(),
  repo,
  baseUrl,
  changelog,
  userscriptUrl,
  extensionZipUrl,
  installPageUrl,
};
fs.writeFileSync(
  path.join(siteDir, "version.json"),
  JSON.stringify(versionManifest, null, 2) + "\n",
  "utf8"
);

// 5. Generate clean Portuguese Install & Share Landing Page (dist-site/index.html)
const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const changelogHtml = changelog.map((c) => `<li>${escapeHtml(c)}</li>`).join("\n          ");

const indexHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PokéHunt Analyzer v${escapeHtml(version)} — Instalação com Atualização Automática</title>
  <style>
    :root { --bg:#f8fafc; --card:#ffffff; --ink:#0f172a; --muted:#475569; --line:#e2e8f0; --blue:#2563eb; --blue-dark:#1d4ed8; --green:#059669; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:var(--bg); color:var(--ink); line-height:1.5; }
    .wrap { max-width: 960px; margin: 0 auto; padding: 32px 18px 64px; }
    .hero { background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #2563eb 100%); color:#fff; border-radius:24px; padding:32px 28px; box-shadow:0 20px 45px rgba(15,23,42,0.18); }
    .pill { display:inline-flex; align-items:center; gap:8px; background:rgba(255,255,255,0.14); border:1px solid rgba(255,255,255,0.22); border-radius:999px; padding:4px 12px; font-size:12px; font-weight:700; }
    .dot { width:8px; height:8px; border-radius:99px; background:#34d399; }
    h1 { margin:14px 0 8px; font-size:clamp(26px, 4vw, 38px); letter-spacing:-0.02em; line-height:1.15; }
    .sub { margin:0; color:rgba(255,255,255,0.88); max-width:680px; font-size:15px; }
    .hero-actions { margin-top:20px; display:flex; flex-wrap:wrap; gap:10px; }
    .btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:12px 18px; border-radius:12px; font-size:14px; font-weight:800; text-decoration:none; border:none; cursor:pointer; transition:transform .12s ease, opacity .12s ease, background .12s ease; }
    .btn:hover { transform: translateY(-1px); }
    .btn-primary { background:#34d399; color:#064e3b; }
    .btn-blue { background:var(--blue); color:#fff; }
    .btn-blue:hover { background:var(--blue-dark); }
    .btn-ghost { background:rgba(255,255,255,0.14); color:#fff; border:1px solid rgba(255,255,255,0.28); }
    .btn-outline { background:#fff; color:var(--ink); border:1px solid var(--line); }
    .grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap:18px; margin-top:22px; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px; box-shadow:0 2px 8px rgba(15,23,42,0.03); display:flex; flex-direction:column; justify-content:space-between; }
    .card.featured { border-color:#93c5fd; box-shadow:0 8px 26px rgba(37,99,235,0.09); }
    .tag { display:inline-block; font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:.04em; padding:3px 9px; border-radius:999px; }
    .tag-rec { background:#d1fae5; color:#065f46; }
    .tag-alt { background:#e2e8f0; color:#334155; }
    h2 { margin:10px 0 6px; font-size:19px; letter-spacing:-0.01em; }
    ol, ul { margin:10px 0 0; padding-left:20px; color:var(--muted); font-size:14px; }
    li { margin:6px 0; }
    code { background:#f1f5f9; color:#0f172a; padding:2px 6px; border-radius:6px; font-size:12px; font-family:ui-monospace, SFMono-Regular, Consolas, monospace; }
    .card-foot { margin-top:18px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
    .note { font-size:12px; color:var(--muted); margin-top:10px; }
    .section { margin-top:22px; background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px; }
    .feats { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; margin-top:14px; }
    .feat { background:#f8fafc; border:1px solid var(--line); border-radius:12px; padding:12px; font-size:13px; }
    .feat b { display:block; color:var(--ink); margin-bottom:2px; }
    footer { margin-top:28px; text-align:center; font-size:12px; color:var(--muted); }
  </style>
</head>
<body>
  <main class="wrap">
    <section class="hero">
      <div class="pill"><span class="dot"></span> PokéHunt Analyzer · v${escapeHtml(version)} · 100% Somente Leitura (Sem Automação)</div>
      <h1>O Analisador ao Vivo do PokéHunt</h1>
      <p class="sub">
        Atualizado para a <strong>V0.57</strong> (233 caçadas e 60 espécies rebalanceadas). 100% grátis e 100% somente leitura (zero automação).
        Simulador golpe a golpe com degrau de velocidade (+21% caminhada vs ≥3%), volta de 60 s, calibração física por mapa ("Acertar com o jogo"),
        Capturas ao vivo + raridade de IV, Mercado multipágina, Nota 0–10 + Radar, Tier List por Nível e 300 lutas em Ginásios/Liga!
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="./pokehunt-analyzer.user.js">⚡ Instalar em 1 Clique (Auto-Update)</a>
        <a class="btn btn-ghost" href="./pokehunt-analyzer-extension.zip" download>📦 Baixar Extensão (.zip)</a>
        <button class="btn btn-ghost" id="copy-link" type="button">🔗 Copiar link p/ amigos</button>
      </div>
    </section>

    <div class="grid">
      <article class="card featured">
        <div>
          <span class="tag tag-rec">Recomendado · 100% Automático</span>
          <h2>Opção 1: Tampermonkey (Auto-Update)</h2>
          <p class="note" style="margin-top:0">
            Instala em 30 segundos e <strong>nunca mais precisa baixar nada</strong> — cada melhoria no app ou no bridge chega sozinha! Funciona no Chrome, Edge, Brave, Opera e Firefox.
          </p>
          <ol>
            <li>Instale a extensão gratuita <a href="https://www.tampermonkey.net/" target="_blank" rel="noopener"><strong>Tampermonkey</strong></a> (ou <a href="https://violentmonkey.github.io/" target="_blank" rel="noopener">Violentmonkey</a>) no navegador.</li>
            <li>No Chrome/Edge: abra <code>chrome://extensions</code> → detalhes do Tampermonkey → ative <strong>Permitir scripts de usuário</strong> (se aparecer).</li>
            <li>Clique no botão abaixo e depois em <strong>Instalar</strong> na aba que abrir.</li>
            <li>Abra <a href="https://pokehunt.com.br/game" target="_blank" rel="noopener"><strong>pokehunt.com.br/game</strong></a> e clique em <strong>Analisador</strong> (ou pressione <code>Alt+A</code>)!</li>
          </ol>
        </div>
        <div class="card-foot">
          <a class="btn btn-blue" href="./pokehunt-analyzer.user.js">⚡ Instalar PokéHunt Analyzer v${escapeHtml(version)}</a>
        </div>
      </article>

      <article class="card">
        <div>
          <span class="tag tag-alt">Alternativa · Sem Tampermonkey</span>
          <h2>Opção 2: Extensão Chrome / Edge (.zip)</h2>
          <p class="note" style="margin-top:0">
            Para quem prefere instalar direto como extensão sem Tampermonkey. O painel avisa automaticamente quando sair uma versão nova.
          </p>
          <ol>
            <li>Baixe e <strong>extraia</strong> o arquivo <code>pokehunt-analyzer-extension.zip</code>.</li>
            <li>Abra <code>chrome://extensions</code> (ou <code>edge://extensions</code>) e ative o <strong>Modo do desenvolvedor</strong>.</li>
            <li>Clique em <strong>Carregar sem compactação</strong> e selecione a pasta <code>pokehunt-analyzer-extension</code>.</li>
            <li>Dê <strong>F5</strong> em <a href="https://pokehunt.com.br/game" target="_blank" rel="noopener">pokehunt.com.br/game</a> (atalho <code>Alt+A</code>).</li>
          </ol>
        </div>
        <div class="card-foot">
          <a class="btn btn-outline" href="./pokehunt-analyzer-extension.zip" download>📦 Baixar .zip (v${escapeHtml(version)})</a>
          <a class="btn btn-outline" href="./app/">👀 Testar Demo Web</a>
        </div>
      </article>
    </div>

    <section class="section">
      <h2 style="margin-top:0">O que tem no PokéHunt Analyzer</h2>
      <div class="feats">
        <div class="feat"><b>🎯 Melhor Caçada, Comps Híbridas & ETA</b>Comps com sinergia de banco sem restrição de nível, autocalibração local, "Ver o meu de agora" e horário exato pro próximo nível.</div>
        <div class="feat"><b>🔴 Capturas ao Vivo & Raridade de IV</b>Avalia cada arremesso na hora ("1 em N nasce assim", Nota 0–10) e avisa se é seu novo melhor ou útil para Fusão.</div>
        <div class="feat"><b>🏪 Mercado Multipágina + Radar & Tier List</b>Junta as páginas que você abrir no Mercado, ordena por Nota/Preço/Pechincha e compara com o seu melhor Pokémon — tudo grátis!</div>
        <div class="feat"><b>⚔️ 300 Lutas em Ginásios & 100% Somente Leitura</b>Mostra golpes/fraquezas de cada líder ("o que cada um dele faz"), ordem exata ("Leve nesta ordem") e ZERO envio no WebSocket.</div>
      </div>
    </section>

    <section class="section">
      <h2 style="margin-top:0">Novidades da versão v${escapeHtml(version)}</h2>
      <ul>
          ${changelogHtml}
      </ul>
      <p class="note">
        🔒 <strong>Privacidade:</strong> 100% executado no seu navegador, sem servidor externo coletando conta, senha ou tokens.
        ${repo ? ` · <a href="https://github.com/${escapeHtml(repo)}" target="_blank" rel="noopener">Código-fonte no GitHub</a>` : ""}
      </p>
    </section>

    <footer>PokéHunt Analyzer v${escapeHtml(version)} · Feito para a comunidade de pokehunt.com.br</footer>
  </main>
  <script>
    const btn = document.getElementById("copy-link");
    btn?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.textContent = "✅ Link copiado! Mande pros amigos";
        setTimeout(() => { btn.textContent = "🔗 Copiar link p/ amigos"; }, 2500);
      } catch {
        prompt("Copie o link abaixo:", window.location.href);
      }
    });
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(siteDir, "index.html"), indexHtml, "utf8");
fs.writeFileSync(path.join(siteDir, ".nojekyll"), "", "utf8");

console.log(`Built release site v${version} at: ${siteDir}`);
console.log(`  - Userscript: ${path.join(siteDir, "pokehunt-analyzer.user.js")} (${Math.round(userscriptContent.length / 1024)} KB)`);
console.log(`  - Extension zip: ${path.join(siteDir, "pokehunt-analyzer-extension.zip")} (${Math.round(zipBytes.length / 1024)} KB)`);
console.log(`  - Base URL: ${baseUrl || "(not configured yet — set automatically on GitHub Pages deploy or npm run publish:gh)"}`);
