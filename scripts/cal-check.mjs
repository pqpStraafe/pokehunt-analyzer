import fs from "fs";
import path from "path";
import { build } from "esbuild";

const proj = process.cwd();
const tmpDir = "C:/Users/strafe/.gemini/antigravity/brain/6d494ce9-3cb2-4a83-aee5-10b02cf3fb45/scratch";
const entryTmp = path.join(tmpDir, "cal-check-entry.ts");
const bundleOut = path.join(tmpDir, "cal-check.mjs");

fs.writeFileSync(
  entryTmp,
  `
  import { DEMO_PLAYER_STATE } from "${proj.replace(/\\/g, "/")}/src/data/demoState.ts";
  import { HUNT_MAP, calcPokehuntForce } from "${proj.replace(/\\/g, "/")}/src/engine/pokehuntMath.ts";
  import { analyzeAllHunts, buildHuntAnalysis, optimizeBenchForHunt } from "${proj.replace(/\\/g, "/")}/src/engine/simulator.ts";

  // TEST 1: User's EXACT account from Screenshots #1, #3, #4!
  const userReal = {
    source: "live" as const,
    trainerName: "Sua Conta",
    trainerLevel: 38,
    currentHuntId: "ice-golem-hunt-funda",
    activeUid: 1,
    party: [
      { uid: 1, sp: "magneton", lv: 36, tier: "A" as const, fu: 0 },
      { uid: 2, sp: "magnemite", lv: 28, tier: "A" as const, fu: 0 },
      { uid: 3, sp: "dugtrio", lv: 38, tier: "B" as const, fu: 0 },
      { uid: 4, sp: "electabuzz", lv: 26, tier: "B" as const, fu: 0 },
      { uid: 5, sp: "kingler", lv: 26, tier: "D" as const, fu: 0 },
      { uid: 6, sp: "poliwhirl", lv: 24, tier: "B" as const, fu: 0 },
    ],
    box: [
      { uid: 7, sp: "magnemite", lv: 28, tier: "B" as const, fu: 0 },
      { uid: 8, sp: "magnemite", lv: 28, tier: "B" as const, fu: 0 },
      { uid: 9, sp: "magnemite", lv: 28, tier: "B" as const, fu: 0 },
      { uid: 10, sp: "ivysaur", lv: 24, tier: "B" as const, fu: 0, nk: "Primo" },
      { uid: 11, sp: "charmander", lv: 9, tier: "D" as const, fu: 0 },
    ],
    trainerTree: { n: { dano: 10, xp: 10, xp2: 8 } },
    bestiary: {},
    gold: 50000,
    rareCandies: 5,
    premium: false,
    xpScrollActive: false,
    badges: 5,
    updatedAt: Date.now(),
  };

  console.log("=== FORCE CHECK (vs Screenshot #4: Magneton=1170, Magnemite=653, Dugtrio=564) ===");
  for (const m of userReal.party) {
    console.log(\`  \${m.sp} Nv \${m.lv} \${m.tier}: Força = \${calcPokehuntForce(m)}\`);
  }

  const seafoamFunda = HUNT_MAP.get("ice-golem-hunt-funda")!;
  const allU = [...userReal.party, ...userReal.box];
  const benchU = optimizeBenchForHunt(seafoamFunda, userReal.party[0], allU, userReal, "trainer_xp", "high_level");
  const resU = buildHuntAnalysis(seafoamFunda, userReal.party[0], benchU, userReal);

  console.log("\\n=== USER REAL TEST: Seafoam Islands B3F (Fundo) (Real game: ~99.5k XP/h, ~680 kills/h, 1 desmaio) ===");
  console.log(\`  XP/h: \${resU.trainerXpPerHour.toLocaleString()} (raw \${resU.rawXpPerHour.toLocaleString()}) | Kills/h: \${resU.killsPerHour} | \${resU.secPerKill}s (\${resU.walkSecPerKill}s + \${resU.fightSecPerKill}s) | Risk: \${resU.risk}\`);
  console.log("  Bench (MUST be unique species!):", resU.bench.map(b => \`\${b.species.name} Nv\${b.mon.lv} \${b.tier} (+\${b.upliftPct}%)\`).join(", "));

  // TEST 2: Reference Screenshot #1 (Gyarados Nv 43 S in Seafoam B3F: ~211.8k XP/h, ~130.7k raw, ~1417 kills/h, 2.5s)
  const seafoam = HUNT_MAP.get("ice-golem-hunt")!;
  const demoAll = [...DEMO_PLAYER_STATE.party, ...DEMO_PLAYER_STATE.box];
  const gyaraS = demoAll.find(m => m.sp === "gyarados" && m.tier === "S")!;
  const benchG = optimizeBenchForHunt(seafoam, gyaraS, demoAll, DEMO_PLAYER_STATE, "trainer_xp", "high_level");
  const resG = buildHuntAnalysis(seafoam, gyaraS, benchG, DEMO_PLAYER_STATE);

  console.log("\\n=== REFERENCE SCREENSHOT #1: Gyarados Nv 43 S in Seafoam B3F (Ref: 211.8k XP/h, 130.7k raw, 1417 kills/h, 2.5s) ===");
  console.log(\`  XP/h: \${resG.trainerXpPerHour.toLocaleString()} (raw \${resG.rawXpPerHour.toLocaleString()}) | Kills/h: \${resG.killsPerHour} | \${resG.secPerKill}s (\${resG.walkSecPerKill}s + \${resG.fightSecPerKill}s) | Risk: \${resG.risk}\`);
  console.log("  Bench:", resG.bench.map(b => \`\${b.species.name} Nv\${b.mon.lv} \${b.tier} (+\${b.upliftPct}%)\`).join(", "));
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
