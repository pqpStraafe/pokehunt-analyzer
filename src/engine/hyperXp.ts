import {
  DB,
  PASSIVE_SHORT_PT,
  RARE_CANDY_GOLD_PRICE,
  SPECIES_MAP,
  calcHuntAtkStat,
  calcHuntHp,
  evoRoot,
  formatMonLabel,
  getLiveEvolutions,
  getSpecies,
  maxFusionOf,
  tierOf,
} from "./pokehuntMath";
import { optimizeBenchForHunt, simulateTeamOnHunt } from "./simulator";
import type {
  BenchPolicy,
  HuntAnalysis,
  HyperXpPlan,
  HyperXpStep,
  PlayerState,
  PokeMon,
  SpeciesData,
} from "./types";

// Resolve highest LIVE Kanto (dex <= 151) evolution reachable at targetLv!
function resolveMaxKantoEvolutionAtLevel(speciesId: string, targetLv: number): {
  species: SpeciesData;
  chain: string[];
  chainIds: string[];
  minLevelRequired: number;
  needsToken: boolean;
  needsStone: boolean;
} {
  let cur = getSpecies(speciesId);
  const chain: string[] = [cur.name];
  const chainIds: string[] = [];
  let minReq = 1;
  let needsToken = false;
  let needsStone = false;

  for (let i = 0; i < 3; i++) {
    const liveEvos = getLiveEvolutions(cur.id);
    if (liveEvos.length === 0) break;
    // Prefer level-based evolution reachable at targetLv (pick strongest BST branch if multiple, e.g. Eevee -> Jolteon/Vaporeon/Flareon!)
    const eligible = liveEvos.filter((e) => (e.level ?? 1) <= targetLv);
    if (eligible.length === 0) break;
    eligible.sort((a, b) => {
      const sa = getSpecies(a.to);
      const sb = getSpecies(b.to);
      const bstA = sa.hp + sa.atk + sa.def + sa.spa + sa.spd + sa.spe;
      const bstB = sb.hp + sb.atk + sb.def + sb.spa + sb.spd + sb.spe;
      return bstB - bstA;
    });
    const nextRule = eligible[0];
    const nextSp = SPECIES_MAP.get(nextRule.to);
    if (!nextSp) break;
    if (nextRule.original === "trade") needsToken = true;
    if (nextRule.original === "item") needsStone = true;
    minReq = Math.max(minReq, nextRule.level ?? 1);
    cur = nextSp;
    chain.push(cur.name);
    chainIds.push(cur.id);
  }

  return { species: cur, chain, chainIds, minLevelRequired: minReq, needsToken, needsStone };
}

function findSafeFusionFodder(mon: PokeMon, allMons: PokeMon[]): PokeMon | null {
  const fu = mon.fu ?? 0;
  const maxFu = maxFusionOf(mon);
  if (fu >= maxFu) return null;
  const t = tierOf(mon);
  // Exact PokéHunt O5() fodder protection: never sacrifice Shiny, Favorited, Seasonal Skin (ms), or Refined (rf > 0)!
  const dupes = allMons
    .filter(
      (other) =>
        other.uid !== mon.uid &&
        other.sp === mon.sp &&
        (other.fu ?? 0) === fu &&
        tierOf(other) === t &&
        !other.sh &&
        !other.fv &&
        !other.ms &&
        !(other.rf && other.rf > 0)
    )
    .sort((a, b) => a.lv - b.lv); // prefer lowest-level duplicate as fodder!
  return dupes[0] ?? null;
}

export function computeHyperXpPlan(
  player: PlayerState,
  analyses: HuntAnalysis[],
  benchPolicy: BenchPolicy
): HyperXpPlan {
  const currentBest = analyses[0];
  const currentBestXp = currentBest?.trainerXpPerHour ?? 0;
  const allPokemon = [...player.party, ...player.box];

  if (!currentBest || allPokemon.length === 0) {
    return {
      currentBestXpPerHour: 0,
      projectedMaxXpPerHour: 0,
      totalGainPct: 0,
      bestOverlevelHunt: null,
      topUpgrades: [],
      missingXpTargets: [],
    };
  }

  const trainerLv = player.trainerLevel;
  const overlevelHunts = DB.hunts
    .filter((h) => h.calcLv >= trainerLv + 1 && h.calcLv <= trainerLv + 5)
    .sort((a, b) => (b.bench?.xp[1] ?? 0) - (a.bench?.xp[1] ?? 0))
    .slice(0, 8);

  const testHuntMap = new Map<string, typeof currentBest.hunt>();
  for (const a of analyses.slice(0, 10)) testHuntMap.set(a.hunt.id, a.hunt);
  for (const h of overlevelHunts) testHuntMap.set(h.id, h);
  const testHunts = [...testHuntMap.values()];

  const upgrades: HyperXpStep[] = [];

  // =========================================================================
  // 1. SLEEPING CARRY SCANNER: Rare Candy to Trainer Cap + Kanto Evolve + Fuse
  // =========================================================================
  // Deduplicate by species keeping strongest projected ceiling so duplicates don't crowd out the top 10!
  const carryBySpecies = new Map<
    string,
    {
      mon: PokeMon;
      evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>;
      extraFu: number;
      fodderUid: number | null;
      projectedMon: PokeMon;
      ceilingPower: number;
    }
  >();

  for (const mon of allPokemon) {
    const evo = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv);
    const fodder = findSafeFusionFodder(mon, allPokemon);
    const extraFu = fodder ? 1 : 0;
    const needsUpgrade = mon.lv < trainerLv || evo.species.id !== mon.sp || extraFu > 0;
    if (!needsUpgrade) continue;

    const projectedMon: PokeMon = {
      ...mon,
      sp: evo.species.id,
      lv: Math.max(mon.lv, trainerLv),
      fu: (mon.fu ?? 0) + extraFu,
      gb: evo.species.id !== mon.sp ? undefined : mon.gb,
    };
    const ceilingPower = calcHuntAtkStat(projectedMon) * Math.sqrt(calcHuntHp(projectedMon));
    const prev = carryBySpecies.get(evo.species.id);
    if (!prev || ceilingPower > prev.ceilingPower) {
      carryBySpecies.set(evo.species.id, {
        mon,
        evo,
        extraFu,
        fodderUid: fodder?.uid ?? null,
        projectedMon,
        ceilingPower,
      });
    }
  }

  const sleepingCarries = [...carryBySpecies.values()]
    .sort((a, b) => b.ceilingPower - a.ceilingPower)
    .slice(0, 10);

  for (const cand of sleepingCarries) {
    const candiesNeeded = Math.max(0, trainerLv - cand.mon.lv);
    // Exclude sacrificed fusion fodder from updatedRoster so it can NEVER appear as a phantom bench member!
    const updatedRoster = allPokemon
      .filter((m) => cand.fodderUid === null || m.uid !== cand.fodderUid)
      .map((m) => (m.uid === cand.mon.uid ? cand.projectedMon : m));

    let bestHunt = currentBest.hunt;
    let bestXp = -1;
    let bestRisk: "baixo" | "médio" | "alto" = "baixo";

    for (const h of testHunts) {
      const solo = simulateTeamOnHunt(h, [cand.projectedMon], 0, player);
      const safePenalty = solo.risk === "alto" ? 0.35 : solo.risk === "médio" ? 0.68 : 1;
      if (solo.trainerXpPerHour * safePenalty > bestXp) {
        bestXp = solo.trainerXpPerHour * safePenalty;
        bestHunt = h;
        bestRisk = solo.risk;
      }
    }

    const optBench = optimizeBenchForHunt(
      bestHunt,
      cand.projectedMon,
      updatedRoster,
      player,
      "trainer_xp",
      benchPolicy
    );
    const fullSim = simulateTeamOnHunt(bestHunt, [cand.projectedMon, ...optBench], 0, player);
    if (fullSim.risk === "alto" && bestRisk === "alto") continue;

    const gainXp = fullSim.trainerXpPerHour - currentBestXp;
    const gainPct = currentBestXp > 0 ? Math.round((gainXp / currentBestXp) * 1000) / 10 : 0;

    if (gainPct >= 3) {
      const steps: string[] = [];
      // ALWAYS fuse BEFORE evolving if species will change (otherwise duplicate species no longer match!)
      if (cand.extraFu > 0) {
        steps.push(
          `Funda ${formatMonLabel(cand.mon)} no Laboratório para Fusão ${(cand.mon.fu ?? 0) + cand.extraFu} (antes de evoluir)`
        );
      }
      if (candiesNeeded > 0) {
        steps.push(
          `Use ${candiesNeeded} Rare ${candiesNeeded === 1 ? "Candy" : "Candies"} em ${formatMonLabel(cand.mon)} (Nv ${cand.mon.lv} → ${trainerLv})`
        );
      }
      if (cand.evo.species.id !== cand.mon.sp) {
        const reqSuffix = cand.evo.needsToken
          ? " (usa Magic Token)"
          : cand.evo.needsStone
            ? " (usa Pedra de Evolução)"
            : "";
        steps.push(`Evolua ${cand.evo.chain.join(" → ")}${reqSuffix}`);
      }
      steps.push(`Coloque em campo em ${bestHunt.name}`);

      const titleParts: string[] = [];
      if (candiesNeeded > 0) titleParts.push(`+${candiesNeeded} Rare Candies`);
      if (cand.evo.species.id !== cand.mon.sp) titleParts.push(`Evoluir → ${cand.evo.species.name}`);
      if (cand.extraFu > 0) titleParts.push(`Fusão ${(cand.mon.fu ?? 0) + cand.extraFu}`);

      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);

      upgrades.push({
        id: `carry-${cand.mon.uid}`,
        kind: cand.extraFu > 0 && candiesNeeded === 0 ? "fusion_power" : "carry_candy",
        title: `${formatMonLabel(cand.mon)} (${tierOf(cand.mon)}): ${titleParts.join(" + ")}`,
        subtitle: `Em campo em ${bestHunt.name} (Nv ${bestHunt.listLv}${bestHunt.calcLv > trainerLv ? ` · +${Math.min(20, (bestHunt.calcLv - trainerLv) * 4)}% bônus de nível!` : ""})`,
        mon: cand.mon,
        fromSpeciesId: cand.mon.sp,
        toSpeciesId: cand.evo.species.id,
        targetLv: Math.max(cand.mon.lv, trainerLv),
        evolveChain: cand.evo.chainIds,
        fodderUid: cand.fodderUid,
        candiesNeeded,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE,
        needsToken: cand.evo.needsToken,
        needsStone: cand.evo.needsStone,
        recommendedTeamUids: [cand.mon.uid, ...optBench.map((m) => m.uid)],
        recommendedLeadUid: cand.mon.uid,
        targetHuntId: bestHunt.id,
        targetHuntName: bestHunt.name,
        beforeXpPerHour: currentBestXp,
        afterXpPerHour: fullSim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: candiesNeeded > 0 ? Math.round(gainXp / candiesNeeded) : gainXp,
        steps,
      });
    }
  }

  // =========================================================================
  // 2. BENCH EVOLUTION / RARE CANDY SCANNER (Sorted by Passive Jump!)
  // =========================================================================
  const benchEvoBySpecies = new Map<
    string,
    { mon: PokeMon; evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>; jump: number }
  >();

  for (const mon of allPokemon) {
    const sp = getSpecies(mon.sp);
    const evo = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv);
    if (evo.species.id === mon.sp) continue;
    const curP = sp.passive?.v ?? 0;
    const nextP = evo.species.passive?.v ?? 0;
    if (nextP <= curP) continue;
    const weight = evo.species.passive?.k === "xp" ? 3 : evo.species.passive?.k === "forca" ? 2 : 1;
    const jump = (nextP - curP) * weight;
    const prev = benchEvoBySpecies.get(mon.sp);
    if (!prev || mon.lv > prev.mon.lv) {
      benchEvoBySpecies.set(mon.sp, { mon, evo, jump });
    }
  }

  const benchEvoCandidates = [...benchEvoBySpecies.values()]
    .sort((a, b) => b.jump - a.jump || b.mon.lv - a.mon.lv)
    .slice(0, 12);

  for (const { mon, evo } of benchEvoCandidates) {
    const candiesNeeded = Math.max(0, evo.minLevelRequired - mon.lv);
    const upgradedMon: PokeMon = {
      ...mon,
      sp: evo.species.id,
      lv: Math.max(mon.lv, evo.minLevelRequired),
    };
    const updatedRoster = allPokemon.map((m) => (m.uid === mon.uid ? upgradedMon : m));
    const optBench = optimizeBenchForHunt(
      currentBest.hunt,
      currentBest.lead,
      updatedRoster,
      player,
      "trainer_xp",
      benchPolicy
    );
    if (!optBench.some((m) => m.uid === mon.uid)) continue;

    const sim = simulateTeamOnHunt(currentBest.hunt, [currentBest.lead, ...optBench], 0, player);
    const gainXp = sim.trainerXpPerHour - currentBestXp;
    const gainPct = currentBestXp > 0 ? Math.round((gainXp / currentBestXp) * 1000) / 10 : 0;

    if (gainPct >= 1.5) {
      const spFrom = getSpecies(mon.sp);
      const passiveLabel = evo.species.passive
        ? `${PASSIVE_SHORT_PT[evo.species.passive.k]} ${spFrom.passive?.v ?? 0}% → ${evo.species.passive.v}%`
        : "passiva melhorada";

      const steps: string[] = [];
      if (candiesNeeded > 0) {
        steps.push(`Use ${candiesNeeded} Rare Candies em ${formatMonLabel(mon)} (Nv ${mon.lv} → ${evo.minLevelRequired})`);
      }
      steps.push(`Evolua ${evo.chain.join(" → ")} (${passiveLabel})${evo.needsToken ? " · Magic Token" : ""}`);
      steps.push(`Coloque no banco em ${currentBest.hunt.name}`);

      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);

      upgrades.push({
        id: `bench-evo-${mon.uid}`,
        kind: "bench_evolve",
        title: `Banco: evoluir ${formatMonLabel(mon)} → ${evo.species.name}`,
        subtitle: `Sobe passiva (${passiveLabel}) e fortalece o banco de ${currentBest.hunt.name}`,
        mon,
        fromSpeciesId: mon.sp,
        toSpeciesId: evo.species.id,
        targetLv: Math.max(mon.lv, evo.minLevelRequired),
        evolveChain: evo.chainIds,
        fodderUid: null,
        candiesNeeded,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE,
        needsToken: evo.needsToken,
        needsStone: evo.needsStone,
        recommendedTeamUids: [currentBest.lead.uid, ...optBench.map((m) => m.uid)],
        recommendedLeadUid: currentBest.lead.uid,
        targetHuntId: currentBest.hunt.id,
        targetHuntName: currentBest.hunt.name,
        beforeXpPerHour: currentBestXp,
        afterXpPerHour: sim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: candiesNeeded > 0 ? Math.round(gainXp / candiesNeeded) : gainXp,
        steps,
      });
    }
  }

  upgrades.sort((a, b) => b.gainXpPerHour - a.gainXpPerHour);
  const topUpgrades = upgrades.slice(0, 5);

  // =========================================================================
  // 3. BEST OVERLEVEL BONUS HUNT (+4% to +20% XP bonus, open game only!)
  // =========================================================================
  const bestOverlevel = analyses
    .filter((a) => a.hunt.calcLv > trainerLv && a.risk === "baixo")
    .sort((a, b) => b.trainerXpPerHour - a.trainerXpPerHour)[0];

  const bestOverlevelHunt = bestOverlevel
    ? {
        huntId: bestOverlevel.hunt.id,
        huntName: bestOverlevel.hunt.name,
        huntLv: bestOverlevel.hunt.calcLv,
        bonusXpPct: Math.min(20, (bestOverlevel.hunt.calcLv - trainerLv) * 4),
        leadName: bestOverlevel.leadSpecies.name,
        xpPerHour: bestOverlevel.trainerXpPerHour,
        risk: bestOverlevel.risk,
      }
    : null;

  // =========================================================================
  // 4. MISSING META XP-MULTIPLIER POKÉMON (Checks evolutionary family too!)
  // =========================================================================
  const ownedRoots = new Set(allPokemon.map((m) => evoRoot(m.sp)));
  const metaTargets: { id: string; why: string }[] = [
    {
      id: "alakazam",
      why: "+8% passiva de XP (+4% puro no banco) + tipo Psíquico (sinergia +3%/+6% XP e combo Mente +6%)",
    },
    {
      id: "exeggutor",
      why: "+6% passiva de XP + Planta Kanto (ativa Trio Inicial +10%) + Psíquico (ativa Mente +6% e sinergia XP!)",
    },
    {
      id: "gyarados",
      why: "+10% passiva de dano (maior não-lendária do jogo) + Água Kanto (Trio Inicial +10%)",
    },
    {
      id: "charizard",
      why: "+8% passiva de dano + Fogo Kanto (Trio Inicial +10%) com excelente poder de campo e banco",
    },
    {
      id: "ditto",
      why: "+5% passiva de XP puro (+2,5% no banco) — empilha multiplicativamente com Alakazam e Exeggutor",
    },
    {
      id: "porygon",
      why: "+20% passiva de Rare Candy (+10% no banco — único de Kanto! Bate o teto de 10% sozinho!)",
    },
  ];

  const missingXpTargets: HyperXpPlan["missingXpTargets"] = [];
  for (const t of metaTargets) {
    // Skip if player already owns ANY stage of that evolutionary family!
    if (ownedRoots.has(evoRoot(t.id))) continue;
    const sp = SPECIES_MAP.get(t.id);
    if (!sp) continue;

    if (t.id === "porygon") {
      missingXpTargets.push({
        speciesId: t.id,
        name: sp.name,
        why: t.why,
        estimatedGainPct: 10, // +10% Rare Candy chance from bench
      });
      continue;
    }

    const virtualMon: PokeMon = { uid: -9999, sp: t.id, lv: trainerLv, tier: "B", fu: 0 };
    const simBench = optimizeBenchForHunt(
      currentBest.hunt,
      currentBest.lead,
      [...allPokemon, virtualMon],
      player,
      "trainer_xp",
      benchPolicy
    );
    const simWith = simulateTeamOnHunt(currentBest.hunt, [currentBest.lead, ...simBench], 0, player);
    const gainPct =
      currentBestXp > 0
        ? Math.max(0, Math.round(((simWith.trainerXpPerHour - currentBestXp) / currentBestXp) * 1000) / 10)
        : 0;

    if (gainPct >= 2) {
      missingXpTargets.push({
        speciesId: t.id,
        name: sp.name,
        why: t.why,
        estimatedGainPct: gainPct,
      });
    }
  }
  missingXpTargets.sort((a, b) => b.estimatedGainPct - a.estimatedGainPct);

  const projectedMaxXp = Math.max(currentBestXp, topUpgrades[0]?.afterXpPerHour ?? currentBestXp);
  const totalGainPct =
    currentBestXp > 0
      ? Math.round(((projectedMaxXp - currentBestXp) / currentBestXp) * 1000) / 10
      : 0;

  return {
    currentBestXpPerHour: currentBestXp,
    projectedMaxXpPerHour: projectedMaxXp,
    totalGainPct,
    bestOverlevelHunt,
    topUpgrades,
    missingXpTargets: missingXpTargets.slice(0, 4),
  };
}
