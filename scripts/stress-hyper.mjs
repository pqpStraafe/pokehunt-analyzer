import fs from "fs";
import path from "path";
import { build } from "esbuild";

const proj = process.cwd();
const tmpDir = "C:/Users/strafe/.gemini/antigravity/brain/6d494ce9-3cb2-4a83-aee5-10b02cf3fb45/scratch";
const entryTmp = path.join(tmpDir, "stress-hyper-entry.ts");
const bundleOut = path.join(tmpDir, "stress-hyper.mjs");

fs.writeFileSync(
  entryTmp,
  `
  import { DEMO_PLAYER_STATE } from "${proj.replace(/\\/g, "/")}/src/data/demoState.ts";
  import { DB } from "${proj.replace(/\\/g, "/")}/src/engine/pokehuntMath.ts";
  import { analyzeAllHunts } from "${proj.replace(/\\/g, "/")}/src/engine/simulator.ts";
  import { computeHyperXpPlan } from "${proj.replace(/\\/g, "/")}/src/engine/hyperXp.ts";

  // Simulate an account like the user's screenshot (Trainer Nv 40, Magneton Nv 36 A, Charmander Nv 9 D, Ivysaur Nv 24 B, Kingler Nv 26 D, Dugtrio Nv 38 B, PLUS sleeping monsters like Magikarp Nv 12 S and Abra Nv 15 A + 350 box mons!)
  const userLike = {
    ...DEMO_PLAYER_STATE,
    trainerLevel: 40,
    rareCandies: 18,
    party: [
      { uid: 1, sp: "magneton", lv: 36, tier: "A", fu: 0 },
      { uid: 2, sp: "dugtrio", lv: 38, tier: "B", fu: 0 },
      { uid: 3, sp: "kingler", lv: 33, tier: "C", fu: 0 },
      { uid: 4, sp: "pidgeot", lv: 35, tier: "B", fu: 0 },
      { uid: 5, sp: "raichu", lv: 34, tier: "B", fu: 0 },
      { uid: 6, sp: "arcanine", lv: 35, tier: "B", fu: 0 },
    ],
    box: [
      { uid: 10, sp: "charmander", lv: 9, tier: "D", fu: 0 },
      { uid: 11, sp: "ivysaur", lv: 24, tier: "B", fu: 0 },
      { uid: 12, sp: "magikarp", lv: 12, tier: "S", fu: 0 },
      { uid: 13, sp: "abra", lv: 15, tier: "A", fu: 0 },
      { uid: 14, sp: "exeggcute", lv: 20, tier: "B", fu: 0 },
      { uid: 15, sp: "vileplume", lv: 34, tier: "B", fu: 0 },
      ...Array.from({ length: 340 }, (_, i) => ({
        uid: 1000 + i,
        sp: DB.species[i % 151].id,
        lv: 5 + (i % 25),
        tier: (["D", "C", "B"] as const)[i % 3],
        fu: 0,
      })),
    ],
  };

  const t0 = performance.now();
  const analyses = analyzeAllHunts(userLike, "trainer_xp", false, null, "high_level");
  const t1 = performance.now();
  const plan = computeHyperXpPlan(userLike, analyses, "high_level");
  const t2 = performance.now();

  console.log(\`STRESS TEST (\${userLike.party.length + userLike.box.length} Pokémon):\`);
  console.log(\`  analyzeAllHunts: \${(t1 - t0).toFixed(1)} ms\`);
  console.log(\`  hyperXpPlan:     \${(t2 - t1).toFixed(1)} ms\`);
  console.log(\`  TOTAL:           \${(t2 - t0).toFixed(1)} ms\`);

  const top = analyses[0];
  console.log(\`\\n#1 Hunt (high_level bench): \${top.hunt.name} -> Lead: \${top.leadSpecies.name} Nv \${top.lead.lv} | Cap: "\${top.leadCapHeadline}" (\${top.leadCapSubtext}) | XP/h: \${top.trainerXpPerHour.toLocaleString()}\`);
  console.log("  Bench:");
  for (const b of top.bench) {
    console.log(\`    * \${b.species.name} Nv \${b.mon.lv} \${b.tier} -> +\${b.upliftPct}% (\${b.reasonText}) \${b.upgradeHint ?? ""}\`);
  }

  console.log(\`\\nHYPER-XP PLAN (Current: \${plan.currentBestXpPerHour.toLocaleString()} -> Projected: \${plan.projectedMaxXpPerHour.toLocaleString()} [+\${plan.totalGainPct}%]):\`);
  for (const u of plan.topUpgrades) {
    console.log(\`  [\${u.kind}] \${u.title} | +\${u.gainPct}% XP/h (\${u.beforeXpPerHour.toLocaleString()} -> \${u.afterXpPerHour.toLocaleString()}) | Candies: \${u.candiesNeeded}\`);
    console.log(\`     Steps: \${u.steps.join(" -> ")}\`);
  }
  if (plan.bestOverlevelHunt) {
    console.log(\`  Overlevel Bonus Hunt: \${plan.bestOverlevelHunt.huntName} (Nv \${plan.bestOverlevelHunt.huntLv}, +\${plan.bestOverlevelHunt.bonusXpPct}% XP bonus) -> \${plan.bestOverlevelHunt.xpPerHour.toLocaleString()}/h\`);
  }
  console.log("  Missing Meta XP Targets:", plan.missingXpTargets.map(m => \`\${m.name} (+\${m.estimatedGainPct}%)\`).join(", "));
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
