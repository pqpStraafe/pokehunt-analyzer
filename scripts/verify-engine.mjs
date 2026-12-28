import fs from "fs";
import path from "path";
import { build } from "esbuild";

const proj = process.cwd();
const tmpDir = "C:/Users/strafe/.gemini/antigravity/brain/6d494ce9-3cb2-4a83-aee5-10b02cf3fb45/scratch";
const entryTmp = path.join(tmpDir, "verify-entry.ts");
const bundleOut = path.join(tmpDir, "verify-all.mjs");

fs.writeFileSync(
  entryTmp,
  `
  import { DEMO_PLAYER_STATE } from "${proj.replace(/\\/g, "/")}/src/data/demoState.ts";
  import { analyzeAllHunts } from "${proj.replace(/\\/g, "/")}/src/engine/simulator.ts";
  import { evaluateRoster, generateActionableAdvice } from "${proj.replace(/\\/g, "/")}/src/engine/advisor.ts";

  const t0 = Date.now();
  const analyses = analyzeAllHunts(DEMO_PLAYER_STATE, "trainer_xp", false);
  const roster = evaluateRoster(DEMO_PLAYER_STATE, analyses);
  const advice = generateActionableAdvice(DEMO_PLAYER_STATE, analyses, roster);
  const dt = Date.now() - t0;

  console.log(\`Engine ran in \${dt}ms | Hunts analyzed: \${analyses.length} | Roster: \${roster.length} | Advice: \${advice.length}\`);
  console.log("\\nTop 5 Hunts:");
  for (const h of analyses.slice(0, 5)) {
    console.log(\`  - \${h.hunt.name} (lv \${h.hunt.listLv}/calc \${h.hunt.calcLv}): Lead \${h.leadSpecies.name} (Nv \${h.lead.lv} \${h.leadTier}) | XP/h: \${h.trainerXpPerHour.toLocaleString()} (raw \${h.rawXpPerHour.toLocaleString()}) | Kills/h: \${h.killsPerHour} | \${h.secPerKill}s (\${h.walkSecPerKill}s walk + \${h.fightSecPerKill}s fight) | Bench +\${h.benchTotalUpliftPct}% | Risk: \${h.risk}\`);
  }

  const seafoam = analyses.find(h => h.hunt.id === "ice-golem-hunt");
  if (seafoam) {
    console.log("\\nSeafoam Islands B3F detail:");
    console.log("  Forecast:", seafoam.forecast.summaryHeadline, seafoam.forecast.summaryDetail);
    console.log("  Lead:", seafoam.leadSpecies.name, "Nv", seafoam.lead.lv, seafoam.leadTier, "Capped:", seafoam.leadIsCapped);
    console.log("  Bench:");
    for (const b of seafoam.bench) {
      console.log(\`    * \${b.species.name} Nv \${b.mon.lv} \${b.tier} fu:\${b.mon.fu ?? 0} -> +\${b.upliftPct}% (\${b.reasonText})\`);
    }
    console.log("  Combos:", seafoam.synergy.combos);
    console.log("  Moves:", seafoam.moveRecommendations.map(m => \`\${m.priority}.\${m.move.en} [\${m.conditionLabel}] \${m.effectiveDps}dps\`).join(" | "));
  }

  console.log("\\nTop 5 Roster:");
  for (const r of roster.slice(0, 5)) {
    console.log(\`  - \${r.species.name} Nv \${r.mon.lv} \${r.tier} | Score: \${r.powerScore} | DPS: \${r.baseDps} | BenchScore: \${r.benchScore} | Roles: \${r.roles.join(", ")}\`);
  }

  console.log("\\nActionable Advice:");
  for (const a of advice) {
    console.log(\`  [\${a.priority.toUpperCase()} / \${a.category}] \${a.title} (\${a.impactBadge})\`);
  }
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
