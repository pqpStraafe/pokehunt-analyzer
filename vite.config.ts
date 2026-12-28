import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")) as { version: string };
let releaseCfg: { repo?: string; baseUrl?: string } = {};
try {
  releaseCfg = JSON.parse(fs.readFileSync(path.resolve("release.config.json"), "utf8"));
} catch {
  // optional
}

const repoSlug = (process.env.POKEHUNT_REPO ?? releaseCfg.repo ?? "").trim();
const baseUrl = (process.env.POKEHUNT_BASE_URL ?? releaseCfg.baseUrl ?? "").trim().replace(/\/+$/, "");

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __UPDATE_BASE_URL__: JSON.stringify(baseUrl),
    __REPO_SLUG__: JSON.stringify(repoSlug),
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
