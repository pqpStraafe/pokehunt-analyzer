import { calcTrainerTreeBonuses, getSpecies } from "./pokehuntMath";
import type { BallCond, BallId, BallRule, HuntAnalysis, PlayerState } from "./types";

export const BALL_META: Record<BallId, { name: string; price: number; mult: number }> = {
  free: { name: "Free Ball", price: 0, mult: 0.1 },
  poke: { name: "Poké Ball", price: 10, mult: 1.0 },
  great: { name: "Great Ball", price: 45, mult: 1.5 },
  ultra: { name: "Ultra Ball", price: 200, mult: 2.0 },
  master: { name: "Master Ball", price: 0, mult: 999 },
};

const TIER_NAMES = ["D", "C", "B", "A", "S"] as const;

export interface BallIssue {
  severity: "alta" | "média";
  title: string;
  detail: string;
}

export interface BallPreset {
  id: "profit" | "master_safe" | "bestiary";
  label: string;
  description: string;
  activatesPaidBalls: boolean;
  rules: BallRule[];
}

export interface BallAudit {
  hasLiveData: boolean;
  currentRules: BallRule[];
  activeBar: {
    slot: number;
    rule: BallRule;
    name: string;
    price: number;
    summary: string;
  }[];
  issues: BallIssue[];
  presets: BallPreset[];
  recommendedPreset: BallPreset;
  needsAdjustment: boolean;
  status: "otimo" | "ajustar" | "critico";
}

export function isMasterBallRuleSafe(rule: BallRule): boolean {
  if (rule.bola !== "master" || !rule.on) return true;
  if (!Array.isArray(rule.ou) || rule.ou.length === 0) return false;
  // Exact PokéHunt ZE/EB safety guard: every OR branch of an active Master Ball MUST require
  // either `shiny` OR `tier >= 3` (Tier A or Tier S) so it NEVER wastes a Master Ball on D/C/B!
  return rule.ou.every(
    (group) =>
      Array.isArray(group) &&
      group.length > 0 &&
      group.some((c) => c.t === "shiny" || (c.t === "tier" && c.v >= 3))
  );
}

export function sanitizeBallRules(rules: BallRule[]): BallRule[] {
  const validOrder: BallId[] = ["free", "poke", "great", "ultra", "master"];
  const seen = new Set<BallId>();
  const out: BallRule[] = [];
  for (const r of rules) {
    if (!validOrder.includes(r.bola) || seen.has(r.bola)) continue;
    seen.add(r.bola);
    const cleanedOu = Array.isArray(r.ou)
      ? r.ou
          .slice(0, 3)
          .filter((g) => Array.isArray(g) && g.length > 0)
          .map((g) => g.slice(0, 5))
      : [];
    const rule: BallRule = { bola: r.bola, on: Boolean(r.on), ou: cleanedOu };
    // Enforce absolute ZE/EB Master Ball safety guard!
    if (rule.bola === "master" && rule.on && !isMasterBallRuleSafe(rule)) {
      rule.ou = [[{ t: "shiny" }], [{ t: "tier", v: 4 }]];
    }
    out.push(rule);
  }
  for (const id of validOrder) {
    if (!seen.has(id)) {
      out.push({
        bola: id,
        on: false,
        ou: id === "master" ? [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] : [],
      });
    }
  }
  return out;
}

export function formatBallRuleSummary(rule: BallRule): string {
  if (!rule.on) return "Desligada";
  if (!rule.ou || rule.ou.length === 0) return "Sempre (todos)";
  const fmtCond = (c: BallCond): string => {
    if (c.t === "shiny") return "Shiny/Skin";
    if (c.t === "nova") return "Nova na Dex";
    if (c.t === "tier") return `Tier ≥ ${TIER_NAMES[c.v] ?? "A"}`;
    if (c.t === "nv") return `Nv ${c.op === "ge" ? "≥" : "≤"} ${c.v}`;
    if (c.t === "rar") return `Raridade ≥ ${c.v}`;
    if (c.t === "so") return `Só ${c.sp.slice(0, 2).map((s) => getSpecies(s).name).join("/")}`;
    if (c.t === "nao") return `Exceto ${c.sp.length}`;
    return "Filtro";
  };
  return rule.ou.map((g) => g.map(fmtCond).join(" + ")).join(" OU ");
}

function isUnconditional(rule: BallRule): boolean {
  return rule.on && (!Array.isArray(rule.ou) || rule.ou.length === 0);
}

function hasHighTierOrRareFilter(rule: BallRule): boolean {
  if (!rule.ou || rule.ou.length === 0) return false;
  return rule.ou.every(
    (g) =>
      g.length > 0 &&
      g.some((c) => c.t === "shiny" || c.t === "nova" || (c.t === "tier" && c.v >= 2) || c.t === "so")
  );
}

function activatesNewPaidBall(current: BallRule[], target: BallRule[]): boolean {
  const paidIds: BallId[] = ["poke", "great", "ultra", "master"];
  const curActive = new Set(current.slice(0, 3).filter((r) => r.on).map((r) => r.bola));
  return target
    .slice(0, 3)
    .some((r) => r.on && paidIds.includes(r.bola) && !curActive.has(r.bola));
}

function ballRulesEquivalent(a: BallRule[], b: BallRule[]): boolean {
  const actA = a.slice(0, 3).filter((r) => r.on);
  const actB = b.slice(0, 3).filter((r) => r.on);
  if (actA.length !== actB.length) return false;
  for (let i = 0; i < actA.length; i++) {
    if (actA[i].bola !== actB[i].bola) return false;
    if (JSON.stringify(actA[i].ou) !== JSON.stringify(actB[i].ou)) return false;
  }
  return true;
}

export function evaluateBalls(player: PlayerState, analysis?: HuntAnalysis | null): BallAudit {
  const hasLiveData = Array.isArray(player.ballRules) && player.ballRules.length > 0;
  const currentRules = hasLiveData ? sanitizeBallRules(player.ballRules!) : sanitizeBallRules([]);
  const active3 = currentRules.slice(0, 3);
  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const disc = 1 - tree.bolas;
  const masterCount = player.ballBag?.master ?? 0;

  const activeBar = active3.map((rule, idx) => ({
    slot: idx + 1,
    rule,
    name: BALL_META[rule.bola].name,
    price: Math.round(BALL_META[rule.bola].price * disc),
    summary: formatBallRuleSummary(rule),
  }));

  const issues: BallIssue[] = [];

  if (hasLiveData) {
    // 1. Master Ball safety check (ZE/EB!)
    const masterSlot = active3.find((r) => r.bola === "master" && r.on);
    if (masterSlot && !isMasterBallRuleSafe(masterSlot)) {
      issues.push({
        severity: "alta",
        title: "Master Ball ligada SEM proteção de Shiny/Tier S!",
        detail: "Risco imediato de gastar Master Ball em Pokémon comum. Restrinja para Shiny ou Tier S (v=4).",
      });
    }

    // 2. Left-to-right shadowing check (`fB`/`Gw`): unconditional ball to the left blocks everything to its right!
    for (let i = 0; i < active3.length; i++) {
      if (!isUnconditional(active3[i])) continue;
      const blockedRight = active3.slice(i + 1).filter((r) => r.on);
      if (blockedRight.length > 0) {
        issues.push({
          severity: "alta",
          title: `${BALL_META[active3[i].bola].name} (Slot ${i + 1}) está bloqueando ${blockedRight.map((b) => BALL_META[b.bola].name).join(" e ")}!`,
          detail: `A barra de bolas lê da esquerda → direita. Uma bola "Sempre" no slot ${i + 1} impede que as bolas mais fortes à direita disparem (até em Shiny/Tier S!).`,
        });
        break;
      }
    }

    // 3. Unfiltered paid balls burning gold (Ultra/Great without Tier/Shiny filter!)
    for (const r of active3) {
      if (!r.on) continue;
      const gifted = player.giftedBalls?.[r.bola] ?? 0;
      if (r.bola === "ultra" && !hasHighTierOrRareFilter(r) && gifted === 0) {
        issues.push({
          severity: "alta",
          title: `Ultra Ball (${Math.round(200 * disc)} PG) sem filtro de Tier A+/Shiny!`,
          detail: "Arremessar Ultra Ball em Tier D/C/B dá prejuízo garantido (Prof. Oak paga só 60–90 PG).",
        });
      } else if (r.bola === "great" && !hasHighTierOrRareFilter(r) && gifted === 0) {
        issues.push({
          severity: "alta",
          title: `Great Ball (${Math.round(45 * disc)} PG) sem filtro de Tier B+/Nova!`,
          detail: "Great Ball em Tier D/C derruba seu Lucro/h para negativo. Use filtro Tier ≥ B ou Free Ball (0 PG).",
        });
      }
    }

    // 4. Free Ball missing from active bar (misses free catches/Oak gold)
    const freeActive = active3.some((r) => r.bola === "free" && r.on);
    if (!freeActive) {
      issues.push({
        severity: "média",
        title: "Free Ball (0 PG) está desligada na barra ativa",
        detail: "Deixar Free Ball ligada no Slot 3 (direita) garante capturas grátis e lucro constante no Prof. Oak.",
      });
    }
  }

  // Build 3 exact PokéHunt-compliant presets (always 5 balls, active rules in slots 0..2, Master Ball ALWAYS ZE/EB safe!)
  const profitRules = sanitizeBallRules([
    { bola: "ultra", on: true, ou: [[{ t: "shiny" }], [{ t: "tier", v: 3 }]] },
    { bola: "great", on: true, ou: [[{ t: "tier", v: 2 }], [{ t: "nova" }]] },
    { bola: "free", on: true, ou: [] },
    { bola: "poke", on: false, ou: [] },
    { bola: "master", on: false, ou: [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] },
  ]);

  const masterSafeRules = sanitizeBallRules(
    masterCount > 0
      ? [
          { bola: "master", on: true, ou: [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] },
          { bola: "ultra", on: true, ou: [[{ t: "tier", v: 3 }]] },
          { bola: "free", on: true, ou: [] },
          { bola: "great", on: false, ou: [[{ t: "tier", v: 2 }]] },
          { bola: "poke", on: false, ou: [] },
        ]
      : [
          { bola: "ultra", on: true, ou: [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] },
          { bola: "poke", on: true, ou: [[{ t: "tier", v: 3 }], [{ t: "nova" }]] },
          { bola: "free", on: true, ou: [] },
          { bola: "great", on: false, ou: [] },
          { bola: "master", on: false, ou: [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] },
        ]
  );

  // Bestiary preset: focus species from current/active hunt that aren't maxed yet
  const huntSpawns = analysis?.hunt.spawns.map((s) => s.sp).slice(0, 4) ?? [];
  const bestiaryRules = sanitizeBallRules([
    { bola: "ultra", on: true, ou: [[{ t: "shiny" }], [{ t: "tier", v: 3 }]] },
    {
      bola: "great",
      on: true,
      ou: huntSpawns.length > 0 ? [[{ t: "nova" }], [{ t: "so", sp: huntSpawns }]] : [[{ t: "nova" }], [{ t: "tier", v: 2 }]],
    },
    { bola: "free", on: true, ou: [] },
    { bola: "poke", on: false, ou: [] },
    { bola: "master", on: false, ou: [[{ t: "shiny" }], [{ t: "tier", v: 4 }]] },
  ]);

  const presets: BallPreset[] = [
    {
      id: "profit",
      label: "Lucro Máximo",
      description: "Ultra (Shiny/A+) → Great (B+/Nova) → Free (0 PG). Acaba com prejuízo e protege raros.",
      activatesPaidBalls: hasLiveData ? activatesNewPaidBall(currentRules, profitRules) : true,
      rules: profitRules,
    },
    {
      id: "master_safe",
      label: masterCount > 0 ? `Master Safe (${masterCount})` : "Ultra Conservador",
      description:
        masterCount > 0
          ? "Master (só Shiny/Tier S) → Ultra (A+) → Free (0 PG). 100% seguro contra gasto acidental."
          : "Ultra (só Shiny/S) → Poké (A+/Nova) → Free (0 PG). Quase zero gasto em PG.",
      activatesPaidBalls: hasLiveData ? activatesNewPaidBall(currentRules, masterSafeRules) : true,
      rules: masterSafeRules,
    },
    {
      id: "bestiary",
      label: "Foco Bestiário",
      description:
        huntSpawns.length > 0
          ? `Ultra (Shiny/A+) → Great (Nova ou spawns da fase) → Free (0 PG).`
          : "Ultra (Shiny/A+) → Great (Nova/B+) → Free (0 PG).",
      activatesPaidBalls: hasLiveData ? activatesNewPaidBall(currentRules, bestiaryRules) : true,
      rules: bestiaryRules,
    },
  ];

  const recommendedPreset = presets[0];
  const needsAdjustment =
    hasLiveData && (issues.length > 0 || !ballRulesEquivalent(currentRules, recommendedPreset.rules));
  const hasHigh = issues.some((i) => i.severity === "alta");
  const status: BallAudit["status"] = hasHigh ? "critico" : needsAdjustment ? "ajustar" : "otimo";

  return {
    hasLiveData,
    currentRules,
    activeBar,
    issues,
    presets,
    recommendedPreset,
    needsAdjustment,
    status,
  };
}
