import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const repoName = process.argv[2] || "pokehunt-analyzer";

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: root,
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    shell: process.platform === "win32" && cmd.endsWith(".cmd"),
    ...opts,
  });
}

function tryRun(cmd, args) {
  try {
    return { ok: true, out: run(cmd, args, { capture: true }).trim() };
  } catch (err) {
    return { ok: false, out: String(err?.stderr || err?.message || err) };
  }
}

// 1. Ensure GitHub CLI is authenticated
const auth = tryRun("gh", ["auth", "status"]);
if (!auth.ok) {
  console.error("\n❌ Você ainda não está logado no GitHub CLI.");
  console.error("   Execute uma única vez no terminal:\n");
  console.error("     gh auth login --web -p https\n");
  console.error("   Depois rode novamente: npm run publish:gh\n");
  process.exit(1);
}

const userRes = tryRun("gh", ["api", "user", "--jq", ".login"]);
if (!userRes.ok || !userRes.out) {
  console.error("❌ Não foi possível identificar seu usuário do GitHub:", userRes.out);
  process.exit(1);
}
const owner = userRes.out;
const fullRepo = `${owner}/${repoName}`;
const baseUrl = `https://${owner}.github.io/${repoName}`;

console.log(`\n🚀 Publicando PokéHunt Analyzer em ${fullRepo}`);
console.log(`   URL dos amigos: ${baseUrl}/\n`);

// 2. Update release.config.json with real repo & baseUrl
const cfgPath = path.join(root, "release.config.json");
const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
cfg.repo = fullRepo;
cfg.baseUrl = baseUrl;
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");

// 3. Build everything with the real baseUrl embedded
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
run(npmCmd, ["run", "release"], {
  env: { ...process.env, POKEHUNT_REPO: fullRepo, POKEHUNT_BASE_URL: baseUrl },
});

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const tag = `v${pkg.version}`;

// 4. Initialize git repo if needed
if (!fs.existsSync(path.join(root, ".git"))) {
  run("git", ["init", "-b", "main"]);
}
run("git", ["add", "-A"]);
const diffCheck = tryRun("git", ["diff", "--cached", "--quiet"]);
if (!diffCheck.ok) {
  run("git", ["commit", "-m", `Release ${tag}`]);
}

// 5. Create public GitHub repo if it does not exist yet
const repoCheck = tryRun("gh", ["repo", "view", fullRepo]);
if (!repoCheck.ok) {
  console.log(`📦 Criando repositório público ${fullRepo} no GitHub...`);
  run("gh", ["repo", "create", fullRepo, "--public", "--source=.", "--remote=origin", "--push"]);
} else {
  const remoteCheck = tryRun("git", ["remote", "get-url", "origin"]);
  if (!remoteCheck.ok) {
    run("git", ["remote", "add", "origin", `https://github.com/${fullRepo}.git`]);
  }
  run("git", ["push", "-u", "origin", "main"]);
}

// 6. Enable GitHub Pages with GitHub Actions workflow build
const pagesPost = tryRun("gh", ["api", "-X", "POST", `/repos/${fullRepo}/pages`, "-f", "build_type=workflow"]);
if (!pagesPost.ok) {
  tryRun("gh", ["api", "-X", "PUT", `/repos/${fullRepo}/pages`, "-f", "build_type=workflow"]);
}

// 7. Create or update GitHub Release with .zip & .user.js attached
const zipFile = path.join(root, "dist-site", "pokehunt-analyzer-extension.zip");
const userJsFile = path.join(root, "dist-site", "pokehunt-analyzer.user.js");
const notes = (cfg.changelog || []).map((c) => `- ${c}`).join("\n") || `Release ${tag}`;

const relExists = tryRun("gh", ["release", "view", tag, "--repo", fullRepo]);
if (!relExists.ok) {
  run("gh", ["release", "create", tag, zipFile, userJsFile, "--repo", fullRepo, "--title", `PokéHunt Analyzer ${tag}`, "--notes", notes]);
} else {
  run("gh", ["release", "upload", tag, zipFile, userJsFile, "--repo", fullRepo, "--clobber"]);
}

console.log("\n✅ PUBLICAÇÃO CONCLUÍDA!");
console.log(`   👉 Link para mandar pros seus amigos: ${baseUrl}/`);
console.log(`   👉 Link 1-clique Tampermonkey (auto-update): ${baseUrl}/pokehunt-analyzer.user.js`);
console.log(`   👉 Download direto Extensão (.zip): ${baseUrl}/pokehunt-analyzer-extension.zip`);
console.log("   (O GitHub Actions termina de colocar o site no ar em ~40 segundos.)\n");
