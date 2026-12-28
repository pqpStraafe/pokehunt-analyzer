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

// 2. Sync manifest.json version with package.json and copy content.js
const manifest = JSON.parse(fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"));
manifest.version = pkg.version;
fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
fs.copyFileSync(path.join(root, "extension/content.js"), path.join(outDir, "content.js"));

// 3. Copy built React app into dist-extension/app
fs.cpSync(webDist, path.join(outDir, "app"), { recursive: true });

console.log(`Built Chrome/Edge extension v${pkg.version} cleanly at:`, outDir);
