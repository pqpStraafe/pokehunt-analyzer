import fs from "fs";
import path from "path";
import { build } from "esbuild";

const proj = process.cwd();
const tmpDir = "C:/Users/strafe/.gemini/antigravity/brain/6d494ce9-3cb2-4a83-aee5-10b02cf3fb45/scratch";
const entryTmp = path.join(tmpDir, "stress-entry.ts");
const bundleOut = path.join(tmpDir, "stress-all.mjs");

fs.writeFileSync(
  entryTmp,
  `
  import { DEMO_PLAYER_STATE } from "${proj.replace(/\\/g, "/")}/src/data/demoState.ts";
  import { DB } from "${proj.replace(/\\/g, "/")}/src/engine/pokehuntMath.ts";
  import { analyzeAllHunts } from "${proj.replace(/\\/g, "/")}/src/engine/simulator.ts";
  import { evaluateRoster, generateActionableAdvice } from "${proj.replace(/\\/g, "/")}/src/engine/advisor.ts";

  // Build a massive stress-test Box with 450 Pokémon across 150 Gen-1/2/3 species!
  const hugeBox = [...DEMO_PLAYER_STATE.box];
  for (let i = 0; i < 430; i++) {
    const sp = DB.species[i % 250];
    hugeBox.push({
      uid: 1000 + i,
      sp: sp.id,
      lv: 20 + (i % 24),
      iv: [15 + (i % 16), 14 + (i % 17), 12 + (i % 18), 16 + (i % 15), 13 + (i % 17), 15 + (i % 16)],
      tb: (i * 137) % 65535,
      fu: i % 3 === 0 ? 1 : 0,
    });
  }
  const bigPlayer = { ...DEMO_PLAYER_STATE, box: hugeBox };

  const t0 = performance.now();
  const analyses = analyzeAllHunts(bigPlayer, "trainer_xp", false);
  const t1 = performance.now();
  const roster = evaluateRoster(bigPlayer, analyses);
  const advice = generateActionableAdvice(bigPlayer, analyses, roster);
  const t2 = performance.now();

  console.log(\`STRESS TEST (\${bigPlayer.party.length + bigPlayer.box.length} Pokémon, \${analyses.length} hunts):\`);
  console.log(\`  analyzeAllHunts: \${(t1 - t0).toFixed(1)} ms\`);
  console.log(\`  roster + advice: \${(t2 - t1).toFixed(1)} ms\`);
  console.log(\`  TOTAL:           \${(t2 - t0).toFixed(1)} ms\`);
  console.log(\`  Top Hunt: \${analyses[0].hunt.name} -> \${analyses[0].leadSpecies.name} (XP/h: \${analyses[0].trainerXpPerHour.toLocaleString()}, bench +\${analyses[0].benchTotalUpliftPct}%)\`);
  `,
  "utf8"
);

await build({
  entryPoints: [entryTmp],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundleOut,
});

await import("file:///" + bundleOut.replace(/\\/g, "/"));
