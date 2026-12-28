import fs from "fs";
import path from "path";
import { build } from "esbuild";

const proj = process.cwd();
const tmpDir = "C:/Users/strafe/.gemini/antigravity/brain/6d494ce9-3cb2-4a83-aee5-10b02cf3fb45/scratch";
const entryTmp = path.join(tmpDir, "verify-v2-entry.ts");
const bundleOut = path.join(tmpDir, "verify-v2.mjs");

fs.writeFileSync(
  entryTmp,
  `
  import { DEMO_PLAYER_STATE } from "${proj.replace(/\\/g, "/")}/src/data/demoState.ts";
  import { DB, calcPokehuntForce } from "${proj.replace(/\\/g, "/")}/src/engine/pokehuntMath.ts";
  import { analyzeAllHunts, buildHuntAnalysis } from "${proj.replace(/\\/g, "/")}/src/engine/simulator.ts";
  import { computeHyperXpPlan } from "${proj.replace(/\\/g, "/")}/src/engine/hyperXp.ts";
  import { evaluateRoster, generateActionableAdvice } from "${proj.replace(/\\/g, "/")}/src/engine/advisor.ts";
  import {
    evaluateGyms,
    evaluateChallengers,
    evaluateTrainerTree,
    evaluateBestiary,
    evaluateEconomy,
    buildLevelingRoadmap,
  } from "${proj.replace(/\\/g, "/")}/src/engine/progression.ts";

  // 1. Stress test with 500 Pokémon (including unknown future species & Porygon doce!)
  const bigBox = [
    ...DEMO_PLAYER_STATE.box,
    { uid: 9001, sp: "porygon", lv: 40, tier: "A" as const, fu: 0 },
    { uid: 9002, sp: "mystery_event_mon", lv: 30, tier: "B" as const, fu: 0 },
    ...Array.from({ length: 475 }, (_, i) => ({
      uid: 2000 + i,
      sp: DB.species[i % 151].id,
      lv: 10 + (i % 33),
      tier: (["D", "C", "B", "A"] as const)[i % 4],
      fu: i % 5 === 0 ? 1 : 0,
    })),
  ];
  const stressPlayer = { ...DEMO_PLAYER_STATE, box: bigBox };

  const t0 = performance.now();
  const analyses = analyzeAllHunts(stressPlayer, "trainer_xp", false, "high_level");
  const t1 = performance.now();
  const hyper = computeHyperXpPlan(stressPlayer, analyses, "high_level");
  const t2 = performance.now();
  const roster = evaluateRoster(stressPlayer, analyses);
  const advice = generateActionableAdvice(stressPlayer, analyses, roster, hyper);
  const gyms = evaluateGyms(stressPlayer);
  const challengers = evaluateChallengers(stressPlayer).filter(c => c.beatableNow);
  const tree = evaluateTrainerTree(stressPlayer);
  const bestiary = evaluateBestiary(stressPlayer);
  const econ = evaluateEconomy(stressPlayer, analyses[0]);
  const roadmap = buildLevelingRoadmap(stressPlayer, analyses);
  const t3 = performance.now();

  console.log(\`=== V2 STRESS TEST (\${stressPlayer.party.length + stressPlayer.box.length} Pokémon, incl. Porygon & unknown species) ===\`);
  console.log(\`  analyzeAllHunts: \${(t1 - t0).toFixed(1)} ms\`);
  console.log(\`  computeHyperXp:  \${(t2 - t1).toFixed(1)} ms\`);
  console.log(\`  roster+all v2:   \${(t3 - t2).toFixed(1)} ms\`);
  console.log(\`  TOTAL:           \${(t3 - t0).toFixed(1)} ms\`);

  // Verify NO duplicate species in bench AND NO "undefined" in reasonText!
  const top = analyses[0];
  const sps = [top.lead.sp, ...top.bench.map(b => b.mon.sp)];
  const uniqueCheck = new Set(sps).size === sps.length;
  const noUndefined = top.bench.every(b => !b.reasonText.includes("undefined"));
  console.log(\`  Top Hunt: \${top.hunt.name} | Lead: \${top.leadSpecies.name} (⚔\${top.leadForce}) | XP/h: \${top.trainerXpPerHour.toLocaleString()} | Risk: \${top.risk}\`);
  console.log(\`  Unique Species OK: \${uniqueCheck} | No undefined passive OK: \${noUndefined}\`);
  console.log(\`  Next Gym: \${gyms.find(g => g.isNext)?.gym.leader} -> \${gyms.find(g => g.isNext)?.verdict} (\${Math.round((gyms.find(g => g.isNext)?.ratio ?? 0)*100)}%)\`);
  console.log(\`  Free Challengers: \${challengers.length} | Tree unspent: \${tree.unspent} | Bestiary ready: \${bestiary.readyCount}\`);
  console.log(\`  Econ optimal profit/h: +\${econ.estOptimalProfitPerHour.toLocaleString()} PG/h | Roadmap steps: \${roadmap.length} | Advice items: \${advice.length}\`);
  console.log(\`  Hyper-XP top upgrade: \${hyper.topUpgrades[0]?.title ?? "none"} (+\${hyper.topUpgrades[0]?.gainPct ?? 0}%)\`);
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
