import { build } from "esbuild";
import fs from "fs";
import path from "path";

const root = process.cwd();
const outDir = path.join(root, "dist-extension");
const webDist = path.join(root, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

if (!fs.existsSync(webDist)) {
  console.error("Error: dist/ does not exist. Run `npm run build` first.");
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Bundle bridge.ts (inlines fflate so MAIN world script is a single self-contained file)
await build({
  entryPoints: [path.join(root, "extension/src/bridge.ts")],
  bundle: true,
  format: "iife",
  minify: true,
  target: "es2022",
  outfile: path.join(outDir, "bridge.js"),
});

// 2. Bundle unified drawer.ts -> dist-extension/content.js (ISOLATED world, F6A strict origin checks)
await build({
  entryPoints: [path.join(root, "extension/src/drawer.ts")],
  bundle: true,
  format: "iife",
  minify: true,
  target: "es2022",
  define: {
    __DRAWER_CHANNEL__: JSON.stringify("ext"),
    __DRAWER_APP_URL__: JSON.stringify("app/index.html?mode=ext"),
    __DRAWER_VERSION__: JSON.stringify(pkg.version),
  },
  outfile: path.join(outDir, "content.js"),
});

// 3. Sync manifest.json version with package.json
const manifest = JSON.parse(fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"));
manifest.version = pkg.version;
fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

// 4. Copy built React app into dist-extension/app
fs.cpSync(webDist, path.join(outDir, "app"), { recursive: true });

console.log(`Built Chrome/Edge extension v${pkg.version} cleanly at:`, outDir);
