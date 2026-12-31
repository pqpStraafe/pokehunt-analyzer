// Level-by-Level Progression Route Planner (`planejar()` from HuntDex V0.57 — 100% Free & Passive).
// Plans the exact optimal hunt + team at every milestone from your current level up to Lv 100,
// tagging each Pokémon as `tem` (already owned), `evolui` (just evolve), or `falta` (catch next),
// keeping your previous team whenever within 1% (`QUASE = 0.99`), showing exact XP loss (`worthPct`)
// if skipped, without-prep XP comparison, and Tier B/A/S lead upgrade gain!

import {
  avaliarExato,
  bonusRapido,
  buscaBancoExato,
  notaObjetivo,
  ondeCapturar,
  penaRisco,
  poolIdealPorNivel,
  rascunhoScore,
  triagemLeads,
} from "./huntdexCore";
import {
  DB,
  STONE_LABEL_PT,
  combinedMultiplier,
  getLiveEvolutions,
  getRequiredBadgeForHunt,
  getRequiredEvolutionStone,
  getSpecies,
} from "./pokehuntMath";
import type {
  HuntData,
  PlayerState,
  PokeMon,
  RouteLevelPlan,
  RouteMemberStatus,
} from "./types";

interface EvoStep {
  to: string;
  lv: number;
  how: string;
}

function formasAteNivel(spId: string, lv: number): { sp: string; steps: EvoStep[] }[] {
  const out: { sp: string; steps: EvoStep[] }[] = [{ sp: spId, steps: [] }];
  for (let i = 0; i < out.length; i++) {
    const cur = out[i];
    for (const e of getLiveEvolutions(cur.sp)) {
      const reqLv = e.level ?? 1;
      if (reqLv <= lv) {
        const stone = getRequiredEvolutionStone(e.to);
        const how = stone ? STONE_LABEL_PT[stone] : "nível";
        out.push({ sp: e.to, steps: [...cur.steps, { to: e.to, lv: reqLv, how }] });
      }
    }
  }
  return out;
}

function strongestBySpecies(list: readonly (PokeMon & { _from?: PokeMon; _steps?: EvoStep[] })[]) {
  const map = new Map<string, PokeMon & { _from?: PokeMon; _steps?: EvoStep[] }>();
  for (const m of list) {
    const prev = map.get(m.sp);
    if (!prev || combinedMultiplier(m) > combinedMultiplier(prev)) map.set(m.sp, m);
  }
  return map;
}

function quemFazNaCaixa(
  team: readonly (PokeMon & { _from?: PokeMon; _steps?: EvoStep[] })[],
  box: readonly PokeMon[],
  lv: number,
  player: PlayerState
): RouteMemberStatus[] {
  const used = new Set<number>();
  const out: RouteMemberStatus[] = team.map((m, idx) => ({
    sp: m.sp,
    name: getSpecies(m.sp).name,
    role: idx === 0 ? "campo" : "banco",
    how: "falta",
    fromMon: null,
    steps: [],
    worthPct: null,
    whereToCatch: null,
  }));

  if (team[0]?._from) {
    used.add(team[0]._from.uid);
    out[0] = {
      ...out[0],
      how: (team[0]._steps?.length ?? 0) > 0 ? "evolui" : "tem",
      fromMon: team[0]._from,
      steps: team[0]._steps ?? [],
    };
  }

  // Exact species match first
  team.forEach((x, i) => {
    if (i === 0 && out[0].fromMon) return;
    const match = box
      .filter((z) => z.sp === x.sp && !used.has(z.uid))
      .sort((a, b) => b.lv - a.lv)[0];
    if (match) {
      used.add(match.uid);
      out[i] = { ...out[i], how: "tem", fromMon: match, steps: [] };
    }
  });

  // Evolvable match second (prefer level-only evolutions over stones/tokens)
  const itemCount = (steps: EvoStep[]) => steps.filter((s) => s.how !== "nível").length;
  team.forEach((x, i) => {
    if (out[i].fromMon) return;
    const opts: { mon: PokeMon; steps: EvoStep[] }[] = [];
    for (const m of box) {
      if (used.has(m.uid)) continue;
      const f = formasAteNivel(m.sp, lv).find((z) => z.sp === x.sp && z.steps.length > 0);
      if (f) opts.push({ mon: m, steps: f.steps });
    }
    opts.sort((a, b) => itemCount(a.steps) - itemCount(b.steps) || b.mon.lv - a.mon.lv);
    if (opts[0]) {
      used.add(opts[0].mon.uid);
      out[i] = { ...out[i], how: "evolui", fromMon: opts[0].mon, steps: opts[0].steps };
    }
  });

  // Annotate best catch location for missing Pokémon
  for (const m of out) {
    if (m.how === "falta") {
      const spots = ondeCapturar(m.sp).filter((o) => o.h.calcLv <= lv + 5);
      const open = spots.filter(
        (o) => getRequiredBadgeForHunt(o.h.listLv, player.badgeIds, player.badges, false) === null
      );
      const best = open[0] ?? spots[0] ?? ondeCapturar(m.sp)[0];
      if (best) {
        m.whereToCatch = { huntId: best.h.id, huntName: best.h.name, huntLv: best.h.listLv };
      }
    }
  }
  return out;
}

function findTopHuntsAtLevel(
  lv: number,
  pool: readonly PokeMon[],
  leadPool: readonly PokeMon[],
  player: PlayerState,
  topCount = 4
): { hunt: HuntData; team: PokeMon[]; xp: number; rawXp: number; score: number; risk: RouteLevelPlan["risk"] }[] {
  // Assume Gym Badges are earned by their recommended level `recLv` during route planning!
  const assumedBadges =
    lv >= 90 ? 7 : lv >= 70 ? 6 : lv >= 60 ? 5 : lv >= 50 ? 4 : lv >= 40 ? 3 : lv >= 30 ? 2 : lv >= 20 ? 1 : 0;
  const planPlayer: PlayerState = {
    ...player,
    source: "demo",
    trainerLevel: lv,
    badges: Math.max(player.badges, assumedBadges),
    badgeIds: [],
  };

  const candHunts = DB.hunts.filter(
    (h) =>
      h.calcLv >= Math.max(1, lv - 14) &&
      h.calcLv <= lv + 5 &&
      getRequiredBadgeForHunt(h.listLv, [], planPlayer.badges, false) === null
  );
  const huntsToScan = candHunts.length > 0 ? candHunts : DB.hunts.slice(0, 10);

  // Fast draft screening per hunt (`rascunhoScore` — avoids exact simulation on non-top hunts!)
  const screened: { hunt: HuntData; leads: PokeMon[]; score: number }[] = [];
  for (const h of huntsToScan) {
    const topL = triagemLeads(h, leadPool, planPlayer, "trainer_xp", 2, lv);
    if (!topL.length) continue;
    const sc = rascunhoScore(h, topL[0], planPlayer, "trainer_xp", lv);
    if (sc > 0) screened.push({ hunt: h, leads: topL, score: sc });
  }
  screened.sort((a, b) => b.score - a.score);

  const out: {
    hunt: HuntData;
    team: PokeMon[];
    xp: number;
    rawXp: number;
    score: number;
    risk: RouteLevelPlan["risk"];
  }[] = [];

  for (const item of screened.slice(0, Math.max(2, topCount))) {
    let best: (typeof out)[number] | null = null;
    for (const lead of item.leads.slice(0, topCount === 1 ? 1 : 2)) {
      const { bench, r } = buscaBancoExato(item.hunt, lead, pool, planPlayer, "trainer_xp", 5, lv);
      const sc = notaObjetivo(r, "trainer_xp");
      if (!best || sc > best.score) {
        best = {
          hunt: item.hunt,
          team: [lead, ...bench],
          xp: Math.round(r.treinador),
          rawXp: Math.round(r.rawXpPerHour),
          score: sc,
          risk: r.risco,
        };
      }
    }
    if (best && best.xp > 0) out.push(best);
  }

  out.sort((a, b) => b.score - a.score);
  return out.slice(0, topCount);
}

/**
 * Generates default level milestones from current trainer level up to Lv 100
 * (always includes current level + major gym/bracket breaks 20, 30, 40, 50, 60, 70, 80, 90, 100!).
 */
export function buildDefaultRouteMilestones(currentLv: number): number[] {
  const cur = Math.max(1, Math.min(100, Math.round(currentLv)));
  const anchors = [cur, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 100];
  const uniq = [...new Set(anchors.filter((l) => l >= cur && l <= 100))].sort((a, b) => a - b);
  return uniq.slice(0, 8);
}

const QUASE = 0.99;

export function buildProgressionRoute(
  player: PlayerState,
  milestones?: number[]
): RouteLevelPlan[] {
  const lvs = milestones && milestones.length > 0 ? milestones : buildDefaultRouteMilestones(player.trainerLevel);
  const ownedNow = [...player.party, ...player.box].filter((m) => getSpecies(m.sp).dex <= 151);
  let evolvingBox: PokeMon[] = ownedNow.map((m) => ({ ...m }));
  let prevTeamSps: string[] = [];
  const plans: RouteLevelPlan[] = [];

  for (const lv of lvs) {
    const assumedBadges =
      lv >= 90 ? 7 : lv >= 70 ? 6 : lv >= 60 ? 5 : lv >= 50 ? 4 : lv >= 40 ? 3 : lv >= 30 ? 2 : lv >= 20 ? 1 : 0;
    const planPlayer: PlayerState = {
      ...player,
      source: "demo",
      trainerLevel: lv,
      badges: Math.max(player.badges, assumedBadges),
      badgeIds: [],
    };

    // Expand box along all evolutions up to `lv`, plus ideal Tier C catch pool
    const expanded: (PokeMon & { _from?: PokeMon; _steps?: EvoStep[] })[] = [];
    for (const m of evolvingBox) {
      for (const f of formasAteNivel(m.sp, lv)) {
        expanded.push({ ...m, sp: f.sp, lv, _from: m, _steps: f.steps });
      }
    }
    const merged = strongestBySpecies(expanded);
    for (const ideal of poolIdealPorNivel(lv, "C")) {
      if (!merged.has(ideal.sp)) merged.set(ideal.sp, ideal);
    }
    const fullPool = [...merged.values()];
    const readyNow = [
      ...strongestBySpecies(evolvingBox.map((m) => ({ ...m, lv, _from: m, _steps: [] }))).values(),
    ];

    const topHunts = findTopHuntsAtLevel(lv, fullPool, fullPool, player, 3);
    if (topHunts.length === 0) continue;

    let chosen = topHunts[0];
    const floorScore = chosen.score * QUASE;

    // Keep previous milestone's entire team if within 1% (`QUASE = 0.99`)!
    if (prevTeamSps.length > 0) {
      const prevTeam = prevTeamSps.map((sp) => readyNow.find((m) => m.sp === sp)).filter(Boolean) as PokeMon[];
      if (prevTeam.length === prevTeamSps.length) {
        const { r } = avaliarExato(chosen.hunt, prevTeam, 0, planPlayer, lv);
        const sc = notaObjetivo(r, "trainer_xp");
        if (sc >= floorScore) {
          chosen = {
            ...chosen,
            team: prevTeam,
            xp: Math.round(r.treinador),
            rawXp: Math.round(r.rawXpPerHour),
            score: sc,
            risk: r.risco,
          };
        }
      }
    }

    const members = quemFazNaCaixa(chosen.team, evolvingBox, lv, planPlayer);

    // Compute exact `worthPct` for each missing/evolve member (what you lose if replaced by owned-only!)
    for (let i = 0; i < members.length; i++) {
      if (members[i].how === "tem") continue;
      if (i > 0 && readyNow.length > 0) {
        let bestAltScore = 0;
        const usedSps = new Set(chosen.team.filter((_, j) => j !== i).map((m) => m.sp));
        for (const cand of readyNow) {
          if (usedSps.has(cand.sp)) continue;
          const b = bonusRapido(
            chosen.team[0].sp,
            chosen.team.slice(1).map((z, k) => (k === i - 1 ? cand.sp : z.sp)),
            false
          );
          if (b.veloz >= 0.025 || b.combo > 0 || b.forca > 0) {
            const testTeam = chosen.team.map((z, j) => (j === i ? cand : z));
            const { r } = avaliarExato(chosen.hunt, testTeam, 0, planPlayer, lv);
            const sc = notaObjetivo(r, "trainer_xp");
            if (sc > bestAltScore) bestAltScore = sc;
          }
        }
        if (bestAltScore > 0) {
          members[i].worthPct = Math.max(0, Math.round((chosen.score / bestAltScore - 1) * 1000) / 10);
        }
      }
    }

    // Without-preparation XP baseline (using ONLY your current un-prepared box at level `lv`)
    let withoutPrepXp: number | null = null;
    if (ownedNow.length > 0 && members.some((m) => m.how !== "tem")) {
      const ownedAtLv = [
        ...strongestBySpecies(ownedNow.map((m) => ({ ...m, lv }))).values(),
      ];
      const baseTop = findTopHuntsAtLevel(lv, ownedAtLv, ownedAtLv, player, 1)[0];
      if (baseTop) withoutPrepXp = baseTop.xp;
    }

    // Tier B / A / S upgrade delta for the field lead!
    const tierUpgrades: { tier: "B" | "A" | "S"; gainPct: number }[] = [];
    for (const t of ["B", "A", "S"] as const) {
      const upgradedLead: PokeMon = { uid: -99, sp: chosen.team[0].sp, lv, tier: t };
      const { r } = avaliarExato(chosen.hunt, [upgradedLead, ...chosen.team.slice(1)], 0, planPlayer, lv);
      const gain = (r.treinador * penaRisco(r.porBando, r.susto)) / Math.max(1, chosen.score) - 1;
      if (gain > 0.015) tierUpgrades.push({ tier: t, gainPct: Math.round(gain * 1000) / 10 });
    }

    // Advance virtual evolvingBox for subsequent milestones
    const nextBox = [...evolvingBox];
    let virtualUid = -5000 - lv * 10;
    for (const m of members) {
      if (m.how === "evolui" && m.fromMon) {
        const idx = nextBox.findIndex((x) => x.uid === m.fromMon!.uid);
        if (idx >= 0) nextBox[idx] = { ...nextBox[idx], sp: m.sp };
      } else if (m.how === "falta") {
        nextBox.push({ uid: virtualUid--, sp: m.sp, lv, tier: "C" });
      }
    }
    evolvingBox = nextBox;
    prevTeamSps = chosen.team.map((m) => m.sp);

    plans.push({
      lv,
      hunt: chosen.hunt,
      lead: chosen.team[0],
      bench: chosen.team.slice(1),
      trainerXpPerHour: chosen.xp,
      rawXpPerHour: chosen.rawXp,
      risk: chosen.risk,
      members,
      withoutPrepXpPerHour: withoutPrepXp,
      prepGainPct:
        withoutPrepXp && withoutPrepXp > 0
          ? Math.max(0, Math.round(((chosen.xp - withoutPrepXp) / withoutPrepXp) * 1000) / 10)
          : null,
      tierUpgrades,
      altHunts: topHunts.slice(1, 3).map((a) => ({
        huntId: a.hunt.id,
        huntName: a.hunt.name,
        trainerXpPerHour: a.xp,
      })),
    });
  }

  return plans;
}
