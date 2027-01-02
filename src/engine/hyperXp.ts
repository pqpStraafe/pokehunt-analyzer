import {
  DB,
  PASSIVE_SHORT_PT,
  RARE_CANDY_GOLD_PRICE,
  SPECIES_MAP,
  STONE_LABEL_PT,
  calcFusionCost,
  calcHuntAtkStat,
  calcHuntHp,
  checkRequiredStones,
  evoRoot,
  formatMonLabel,
  getLiveEvolutions,
  getRequiredEvolutionStone,
  getSpecies,
  isProtectedFusionFodder,
  maxFusionOf,
  tierOf,
  xpForPokemonLevel,
} from "./pokehuntMath";
import { rascunhoScore } from "./huntdexCore";
import { isHuntAccessible, optimizeBenchForHunt, resolveLiveHunt, simulateTeamOnHunt } from "./simulator";
import type {
  BenchPolicy,
  EvolutionStoneKey,
  EvolutionStoneMap,
  HuntAnalysis,
  HyperXpPlan,
  HyperXpStep,
  PlayerState,
  PokeMon,
  SpeciesData,
  UpgradeCategory,
} from "./types";

// Resolve highest LIVE Kanto (dex <= 151) evolution reachable at targetLv.
// When `pedras` is provided AND `ignoreMissingStones` is false, filters by exact per-stone inventory!
function resolveMaxKantoEvolutionAtLevel(
  speciesId: string,
  targetLv: number,
  pedras?: EvolutionStoneMap,
  ignoreMissingStones = false
): {
  species: SpeciesData;
  chain: string[];
  chainIds: string[];
  requiredStones: EvolutionStoneKey[];
  minLevelRequired: number;
  needsToken: boolean;
  needsStone: boolean;
} {
  let cur = getSpecies(speciesId);
  const chain: string[] = [cur.name];
  const chainIds: string[] = [];
  const requiredStones: EvolutionStoneKey[] = [];
  const usedStoneCounts: Partial<Record<EvolutionStoneKey, number>> = {};
  let minReq = 1;
  let needsToken = false;
  let needsStone = false;

  for (let i = 0; i < 3; i++) {
    const liveEvos = getLiveEvolutions(cur.id);
    if (liveEvos.length === 0) break;
    const eligible = liveEvos.filter((e) => {
      if ((e.level ?? 1) > targetLv) return false;
      const stoneKey = getRequiredEvolutionStone(e.to);
      if (!ignoreMissingStones && stoneKey && pedras !== undefined) {
        const owned = pedras[stoneKey] ?? 0;
        const alreadyUsed = usedStoneCounts[stoneKey] ?? 0;
        if (owned < alreadyUsed + 1) return false;
      }
      return true;
    });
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
    const stoneKey = getRequiredEvolutionStone(nextRule.to);
    if (stoneKey) {
      requiredStones.push(stoneKey);
      usedStoneCounts[stoneKey] = (usedStoneCounts[stoneKey] ?? 0) + 1;
      if (stoneKey === "token") needsToken = true;
      else needsStone = true;
    } else {
      if (nextRule.original === "trade") needsToken = true;
      if (nextRule.original === "item") needsStone = true;
    }
    minReq = Math.max(minReq, nextRule.level ?? 1);
    cur = nextSp;
    chain.push(cur.name);
    chainIds.push(cur.id);
  }

  return { species: cur, chain, chainIds, requiredStones, minLevelRequired: minReq, needsToken, needsStone };
}

function findSafeFusionFodder(
  mon: PokeMon,
  allMons: PokeMon[],
  listedSet?: ReadonlySet<number>
): PokeMon | null {
  const fu = mon.fu ?? 0;
  const maxFu = maxFusionOf(mon);
  if (fu >= maxFu) return null;
  const t = tierOf(mon);
  // Exact PokéHunt O5() fodder protection: never sacrifice Shiny, Favorite, Skin, Refined, Nicknamed, Foldered, Locked, or Listed!
  const dupes = allMons
    .filter(
      (other) =>
        other.uid !== mon.uid &&
        other.sp === mon.sp &&
        (other.fu ?? 0) === fu &&
        tierOf(other) === t &&
        !isProtectedFusionFodder(other, listedSet)
    )
    .sort((a, b) => a.lv - b.lv);
  return dupes[0] ?? null;
}

function findUnlockedMoveNames(spId: string, fromLv: number, toLv: number): string[] {
  if (toLv <= fromLv) return [];
  const sp = getSpecies(spId);
  const learnset = sp.huntLearnset ?? sp.learnset ?? [];
  const names: string[] = [];
  for (const [lv, id] of [...learnset].sort((a, b) => a[0] - b[0])) {
    if (lv > fromLv && lv <= toLv && id !== "tackle") {
      const mv = DB.moves[id];
      if (mv && (mv.targets >= 3 || mv.power >= 75) && !names.includes(mv.en)) {
        names.push(mv.en);
      }
    }
  }
  return names.slice(0, 3);
}

/** Average candies spent until the upgrade lands: a fusion at 50% costs 2 attempts on average. */
function calcExpectedCandies(levelCandies: number, fusionCandies = 0, fusionChancePct = 100): number {
  const chance = Math.max(1, Math.min(100, fusionChancePct)) / 100;
  return Math.round(levelCandies + fusionCandies / chance);
}

function calcRoiPerCandy(gainXp: number, expectedCandies: number): number {
  return expectedCandies > 0 ? Math.round(gainXp / expectedCandies) : gainXp;
}

/**
 * Hours for `mon` ITSELF to reach `targetLv` leading the team, using its own XP rate (never another lead's).
 * Splits the climb into level bands because both its strength and the best unlocked hunt change on the way up.
 */
function estimateFreeTrainHours(
  mon: PokeMon,
  targetLv: number,
  player: PlayerState,
  benchMons: PokeMon[]
): number | null {
  if (targetLv <= mon.lv) return null;
  const sp = getSpecies(mon.sp);
  const bench = benchMons.filter((m) => m.uid !== mon.uid && m.sp !== mon.sp).slice(0, 5);
  const bands = Math.min(3, targetLv - mon.lv);
  let fromLv = mon.lv;
  let fromXp = Math.max(mon.xp ?? 0, xpForPokemonLevel(sp.growth, mon.lv));
  let hours = 0;

  for (let i = 1; i <= bands; i++) {
    const toLv = mon.lv + Math.round(((targetLv - mon.lv) * i) / bands);
    const toXp = xpForPokemonLevel(sp.growth, toLv);
    const need = toXp - fromXp;
    if (need > 0) {
      const midMon: PokeMon = { ...mon, lv: Math.floor((fromLv + toLv) / 2), xp: undefined };
      let bestHunt: HuntAnalysis["hunt"] | null = null;
      let bestScore = 0;
      const nearby = DB.hunts
        .filter(
          (h) => h.calcLv >= midMon.lv - 6 && h.calcLv <= midMon.lv + 4 && isHuntAccessible(h, player)
        )
        .sort((a, b) => (b.bench?.xp[1] ?? 0) - (a.bench?.xp[1] ?? 0))
        .slice(0, 8);
      for (const h of nearby) {
        const live = resolveLiveHunt(h, player);
        const score = rascunhoScore(live, midMon, player, "pokemon_xp");
        if (score > bestScore) {
          bestScore = score;
          bestHunt = live;
        }
      }
      if (!bestHunt) return null;
      const sim = simulateTeamOnHunt(bestHunt, [midMon, ...bench], 0, player);
      if (sim.pokemonXpPerHour <= 0) return null;
      hours += need / sim.pokemonXpPerHour;
      fromXp = toXp;
    }
    fromLv = toLv;
  }
  return hours > 0 ? Math.max(0.1, Math.round(hours * 10) / 10) : null;
}

function buildBestOwnedMap(allPokemon: PokeMon[], trainerLv: number) {
  const map = new Map<string, { mon: PokeMon; ceilingPower: number; readyPower: number }>();
  for (const m of allPokemon) {
    const atCap: PokeMon = { ...m, lv: Math.min(100, Math.max(m.lv, trainerLv)) };
    const ceilingPower = calcHuntAtkStat(atCap, undefined, trainerLv) * Math.sqrt(calcHuntHp(atCap, trainerLv));
    const readyPower = calcHuntAtkStat(m, undefined, trainerLv) * Math.sqrt(calcHuntHp(m, trainerLv));
    const prev = map.get(m.sp);
    if (!prev || ceilingPower > prev.ceilingPower || (ceilingPower === prev.ceilingPower && readyPower > prev.readyPower)) {
      map.set(m.sp, { mon: m, ceilingPower, readyPower });
    }
  }
  return map;
}

export function computeHyperXpPlan(
  player: PlayerState,
  analyses: HuntAnalysis[],
  benchPolicy: BenchPolicy
): HyperXpPlan {
  // Locked/disabled hunts may be listed ("show all"), but are never a baseline nor a recommendation here
  const openAnalyses = analyses.filter((a) => isHuntAccessible(a.hunt, player));
  const currentBest = openAnalyses[0] ?? analyses[0];
  const currentBestXp = currentBest?.trainerXpPerHour ?? 0;
  const allPokemon = [...player.party, ...player.box];

  if (!currentBest || allPokemon.length === 0) {
    return {
      currentBestXpPerHour: 0,
      projectedMaxXpPerHour: 0,
      totalGainPct: 0,
      bestOverlevelHunt: null,
      topUpgrades: [],
      allUpgrades: [],
      missingXpTargets: [],
    };
  }

  // Respect PokéHunt's Lv 100 Pokémon level cap (never ask for candies above Lv 100!)
  const trainerLv = Math.min(100, player.trainerLevel);
  const overlevelHunts = DB.hunts
    .filter((h) => h.calcLv >= trainerLv + 1 && h.calcLv <= trainerLv + 5 && isHuntAccessible(h, player))
    .sort((a, b) => (b.bench?.xp[1] ?? 0) - (a.bench?.xp[1] ?? 0))
    .slice(0, 8);

  const testHuntMap = new Map<string, typeof currentBest.hunt>();
  for (const a of openAnalyses.slice(0, 10)) testHuntMap.set(a.hunt.id, a.hunt);
  for (const h of overlevelHunts) testHuntMap.set(h.id, h);
  const testHunts = [...testHuntMap.values()];

  const strictTopUpgrades: HyperXpStep[] = [];
  const allUpgradesMap = new Map<string, HyperXpStep>();
  const addAllUpgrade = (step: HyperXpStep) => {
    const prev = allUpgradesMap.get(step.id);
    if (!prev || step.gainXpPerHour > prev.gainXpPerHour) {
      allUpgradesMap.set(step.id, step);
    }
  };

  // =========================================================================
  // 0. TRACK STRONGEST ALREADY-OWNED MON PER TARGET SPECIES (1 species per team rule!)
  // =========================================================================
  const listedSet = new Set(player.listedUids ?? []);
  const bestOwnedBySpecies = buildBestOwnedMap(allPokemon, trainerLv);

  // =========================================================================
  // 1. SLEEPING CARRY & LEVEL-UP SCANNER: Rare Candy to Cap + Kanto Evolve + Fuse
  // =========================================================================
  const carryBySpecies = new Map<
    string,
    {
      mon: PokeMon;
      evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>;
      extraFu: number;
      fodderUid: number | null;
      projectedMon: PokeMon;
      ceilingPower: number;
      stonesOk: boolean;
    }
  >();

  for (const mon of allPokemon) {
    // First try evolutions with currently owned stones; if none, also preview stone/token evolutions!
    const evoReady = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, false);
    const evoPreview = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, true);
    const evo = evoReady.species.id !== mon.sp ? evoReady : evoPreview;
    const stonesOk = checkRequiredStones(evo.requiredStones, player.pedras).ok;

    const fodder = findSafeFusionFodder(mon, allPokemon, listedSet);
    const extraFu = fodder ? 1 : 0;
    const needsUpgrade = mon.lv < trainerLv || evo.species.id !== mon.sp || extraFu > 0;
    if (!needsUpgrade) continue;

    const projectedMon: PokeMon = {
      ...mon,
      sp: evo.species.id,
      lv: Math.min(100, Math.max(mon.lv, trainerLv)),
      fu: (mon.fu ?? 0) + extraFu,
      gb: evo.species.id !== mon.sp ? undefined : mon.gb,
    };
    const ceilingPower =
      calcHuntAtkStat(projectedMon, undefined, trainerLv) * Math.sqrt(calcHuntHp(projectedMon, trainerLv));

    // CRITICAL ANTI-WASTE GUARD (F1): never recommend raising a duplicate species unless >= 8% stronger ceiling!
    const existingTarget = bestOwnedBySpecies.get(evo.species.id);
    if (existingTarget && existingTarget.mon.uid !== mon.uid) {
      if (ceilingPower < existingTarget.ceilingPower * 1.08) {
        continue;
      }
    }

    const prev = carryBySpecies.get(evo.species.id);
    if (!prev || ceilingPower > prev.ceilingPower) {
      carryBySpecies.set(evo.species.id, {
        mon,
        evo,
        extraFu,
        fodderUid: fodder?.uid ?? null,
        projectedMon,
        ceilingPower,
        stonesOk,
      });
    }
  }

  const sleepingCarries = [...carryBySpecies.values()]
    .sort((a, b) => b.ceilingPower - a.ceilingPower)
    .slice(0, 12);

  for (const cand of sleepingCarries) {
    const levelCandies = Math.max(0, trainerLv - cand.mon.lv);
    const nextFu = (cand.mon.fu ?? 0) + cand.extraFu;
    const fusionInfo = cand.extraFu > 0 ? calcFusionCost(nextFu) : { candies: 0, gold: 0, chancePct: 100 };
    const candiesNeeded = levelCandies + fusionInfo.candies;
    const expectedCandies = calcExpectedCandies(levelCandies, fusionInfo.candies, fusionInfo.chancePct);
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

    // Apples-to-apples fairness check against phantom `gb: undefined` learnset inflation
    let fairBaselineXp = currentBestXp;
    if (cand.evo.species.id !== cand.mon.sp) {
      const existingSame = bestOwnedBySpecies.get(cand.evo.species.id);
      if (existingSame && existingSame.mon.uid !== cand.mon.uid) {
        const fairExisting: PokeMon = { ...existingSame.mon, gb: undefined, og: undefined, gr: undefined };
        const fairBench = optimizeBenchForHunt(bestHunt, fairExisting, allPokemon, player, "trainer_xp", benchPolicy);
        const fairSim = simulateTeamOnHunt(bestHunt, [fairExisting, ...fairBench], 0, player);
        fairBaselineXp = Math.max(fairBaselineXp, fairSim.trainerXpPerHour);
      }
      const fairCurLead: PokeMon = { ...currentBest.lead, gb: undefined, og: undefined, gr: undefined };
      const fairCurBench = optimizeBenchForHunt(bestHunt, fairCurLead, allPokemon, player, "trainer_xp", benchPolicy);
      const fairCurSim = simulateTeamOnHunt(bestHunt, [fairCurLead, ...fairCurBench], 0, player);
      fairBaselineXp = Math.max(fairBaselineXp, fairCurSim.trainerXpPerHour);
      if (bestHunt.id !== currentBest.hunt.id) {
        const fairCurBestHuntBench = optimizeBenchForHunt(
          currentBest.hunt,
          fairCurLead,
          allPokemon,
          player,
          "trainer_xp",
          benchPolicy
        );
        const fairCurBestHuntSim = simulateTeamOnHunt(
          currentBest.hunt,
          [fairCurLead, ...fairCurBestHuntBench],
          0,
          player
        );
        fairBaselineXp = Math.max(fairBaselineXp, fairCurBestHuntSim.trainerXpPerHour);
      }
    }

    const gainXp = fullSim.trainerXpPerHour - fairBaselineXp;
    const gainPct = fairBaselineXp > 0 ? Math.round((gainXp / fairBaselineXp) * 1000) / 10 : 0;

    if (gainPct >= 1.0 || gainXp >= 2500) {
      const evolves = cand.evo.species.id !== cand.mon.sp;
      const steps: string[] = [];
      if (cand.extraFu > 0) {
        steps.push(
          `Funda ${formatMonLabel(cand.mon)} para Fusão +${nextFu} (${fusionInfo.candies} candies + ${fusionInfo.gold.toLocaleString("pt-BR")} PG · ${fusionInfo.chancePct}% chance${evolves ? ", antes de evoluir" : ""})`
        );
      }
      if (levelCandies > 0) {
        steps.push(
          `Suba ${formatMonLabel(cand.mon)} do Nv ${cand.mon.lv} → ${trainerLv} (${levelCandies} Rare ${levelCandies === 1 ? "Candy" : "Candies"} ou treinando em campo)`
        );
      }
      if (evolves) {
        const stoneNames = cand.evo.requiredStones.map((k) => STONE_LABEL_PT[k]).join(" + ");
        const reqSuffix = stoneNames ? ` (usa ${stoneNames})` : "";
        steps.push(`Evolua ${cand.evo.chain.join(" → ")}${reqSuffix}`);
      }
      steps.push(`Coloque em campo em ${bestHunt.name}`);

      const titleParts: string[] = [];
      if (levelCandies > 0) titleParts.push(`Nv ${cand.mon.lv} → ${trainerLv}`);
      if (evolves) titleParts.push(`Evoluir → ${cand.evo.species.name}`);
      if (cand.extraFu > 0) titleParts.push(`Fusão +${nextFu} (${fusionInfo.chancePct}%)`);

      const unlockedMoves = findUnlockedMoveNames(cand.evo.species.id, cand.mon.lv, trainerLv);
      const unlocksNote =
        unlockedMoves.length > 0 ? `Libera ${unlockedMoves.join(", ")}` : undefined;
      const trainHoursFree =
        levelCandies > 0 ? estimateFreeTrainHours(cand.mon, trainerLv, player, optBench) : null;

      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);
      const category: UpgradeCategory =
        cand.extraFu > 0 && levelCandies === 0 && !evolves
          ? "fusao"
          : evolves
            ? "evolucao"
            : "nivel";

      const stepObj: HyperXpStep = {
        id: `carry-${cand.mon.uid}`,
        kind:
          category === "fusao"
            ? "fusion_power"
            : category === "nivel"
              ? "level_up"
              : "carry_candy",
        category,
        title: `${formatMonLabel(cand.mon)} (${tierOf(cand.mon)}): ${titleParts.join(" + ")}`,
        subtitle: `Em campo em ${bestHunt.name} (Nv ${bestHunt.listLv}${bestHunt.calcLv > trainerLv ? ` · +${Math.min(20, (bestHunt.calcLv - trainerLv) * 4)}% bônus de nível!` : ""})`,
        mon: cand.mon,
        fromSpeciesId: cand.mon.sp,
        toSpeciesId: cand.evo.species.id,
        fromLv: cand.mon.lv,
        targetLv: Math.min(100, Math.max(cand.mon.lv, trainerLv)),
        fromFu: cand.mon.fu ?? 0,
        targetFu: nextFu,
        fusionChancePct: cand.extraFu > 0 ? fusionInfo.chancePct : undefined,
        expectedCandies,
        trainHoursFree,
        unlocksNote,
        evolveChain: cand.evo.chainIds,
        requiredStones: cand.evo.requiredStones,
        fodderUid: cand.fodderUid,
        fusionCandies: fusionInfo.candies,
        fusionGold: fusionInfo.gold,
        candiesNeeded,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE + fusionInfo.gold,
        needsToken: cand.evo.needsToken,
        needsStone: cand.evo.needsStone,
        recommendedTeamUids: [cand.mon.uid, ...optBench.map((m) => m.uid)],
        recommendedLeadUid: cand.mon.uid,
        targetHuntId: bestHunt.id,
        targetHuntName: bestHunt.name,
        beforeXpPerHour: fairBaselineXp,
        afterXpPerHour: fullSim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: calcRoiPerCandy(gainXp, expectedCandies),
        steps,
      };
      addAllUpgrade(stepObj);
      if (gainPct >= 4 && cand.stonesOk) {
        strictTopUpgrades.push(stepObj);
      }
    }
  }

  // =========================================================================
  // 1B. ACTIVE LEAD & TOP CAPPED CARRIES: NEXT FUSION (+1..+10) & REFINEMENT (Lv 100)
  // =========================================================================
  {
    const lead = currentBest.lead;
    const curFu = lead.fu ?? 0;
    const maxFu = maxFusionOf(lead);
    if (curFu < maxFu && !allUpgradesMap.has(`carry-${lead.uid}`)) {
      const nextFu = curFu + 1;
      const fodder = findSafeFusionFodder(lead, allPokemon, listedSet);
      const fusionInfo = calcFusionCost(nextFu);
      const expectedCandies = calcExpectedCandies(0, fusionInfo.candies, fusionInfo.chancePct);
      const fusedLead: PokeMon = { ...lead, fu: nextFu };
      const simFused = simulateTeamOnHunt(
        currentBest.hunt,
        [fusedLead, ...currentBest.bench.map((b) => b.mon)],
        0,
        player
      );
      const gainXp = simFused.trainerXpPerHour - currentBestXp;
      const gainPct = currentBestXp > 0 ? Math.round((gainXp / currentBestXp) * 1000) / 10 : 0;
      if (gainPct >= 0.5 || gainXp >= 1500) {
        const missingCandies = Math.max(0, fusionInfo.candies - player.rareCandies);
        const tier = tierOf(lead);
        const stepObj: HyperXpStep = {
          id: `lead-fuse-${lead.uid}`,
          kind: "fusion_power",
          category: "fusao",
          title: `Fusão +${curFu} → +${nextFu} no ${formatMonLabel(lead)} (${tier})`,
          subtitle: `${currentBest.hunt.name} · +5% em todos os stats (${fusionInfo.chancePct}% de chance)`,
          mon: lead,
          fromSpeciesId: lead.sp,
          toSpeciesId: lead.sp,
          fromLv: lead.lv,
          targetLv: lead.lv,
          fromFu: curFu,
          targetFu: nextFu,
          fusionChancePct: fusionInfo.chancePct,
          expectedCandies,
          fodderMissing: !fodder,
          fodderUid: fodder?.uid ?? null,
          fusionCandies: fusionInfo.candies,
          fusionGold: fusionInfo.gold,
          candiesNeeded: fusionInfo.candies,
          candiesOwned: player.rareCandies,
          goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE + fusionInfo.gold,
          recommendedTeamUids: [lead.uid, ...currentBest.bench.map((b) => b.mon.uid)],
          recommendedLeadUid: lead.uid,
          targetHuntId: currentBest.hunt.id,
          targetHuntName: currentBest.hunt.name,
          beforeXpPerHour: currentBestXp,
          afterXpPerHour: simFused.trainerXpPerHour,
          gainXpPerHour: gainXp,
          gainPct,
          roiPerCandy: calcRoiPerCandy(gainXp, expectedCandies),
          unlocksNote: fodder
            ? "Cópia segura já disponível no PC!"
            : `Precisa de 1 cópia ${getSpecies(lead.sp).name} ${tier} +${curFu}`,
          steps: [
            fodder
              ? `Você já tem cópia segura (${formatMonLabel(fodder)} Nv ${fodder.lv}) pronta para fundir!`
              : `Capture ou compre 1 cópia ${getSpecies(lead.sp).name} Tier ${tier}${curFu > 0 ? ` +${curFu}` : ""} para usar como material.`,
            `Funda ${formatMonLabel(lead)} para +${nextFu} no Laboratório (${fusionInfo.candies} candies + ${fusionInfo.gold.toLocaleString("pt-BR")} PG · ${fusionInfo.chancePct}% chance).`,
          ],
        };
        addAllUpgrade(stepObj);
        if (fodder && gainPct >= 2.5) {
          strictTopUpgrades.push(stepObj);
        }
      }
    }

    // Endgame Lv 100 Refinement (+1 -> +3 base stats across all attributes)
    if (trainerLv >= 100 && lead.lv >= 100 && (lead.rf ?? 0) < 999) {
      const curRf = lead.rf ?? 0;
      const nextRf = curRf + 1;
      const refLead: PokeMon = { ...lead, rf: nextRf };
      const simRef = simulateTeamOnHunt(
        currentBest.hunt,
        [refLead, ...currentBest.bench.map((b) => b.mon)],
        0,
        player
      );
      const gainXp = simRef.trainerXpPerHour - currentBestXp;
      const gainPct = currentBestXp > 0 ? Math.round((gainXp / currentBestXp) * 1000) / 10 : 0;
      if (gainPct >= 0.4 || gainXp >= 1500) {
        addAllUpgrade({
          id: `lead-refine-${lead.uid}`,
          kind: "refine_power",
          category: "refino",
          title: `Refinamento +${curRf} → +${nextRf} no ${formatMonLabel(lead)} (Nv 100)`,
          subtitle: `${currentBest.hunt.name} · +3 em todos os status base (garantido)`,
          mon: lead,
          fromSpeciesId: lead.sp,
          toSpeciesId: lead.sp,
          fromLv: lead.lv,
          targetLv: lead.lv,
          fromRf: curRf,
          targetRf: nextRf,
          candiesNeeded: 0,
          candiesOwned: player.rareCandies,
          goldCostToBuyCandies: 0,
          targetHuntId: currentBest.hunt.id,
          targetHuntName: currentBest.hunt.name,
          beforeXpPerHour: currentBestXp,
          afterXpPerHour: simRef.trainerXpPerHour,
          gainXpPerHour: gainXp,
          gainPct,
          roiPerCandy: gainXp,
          steps: [`Refine ${formatMonLabel(lead)} (+${curRf} → +${nextRf}) para acelerar ${currentBest.hunt.name}.`],
        });
      }
    }
  }

  // =========================================================================
  // 2. BENCH EVOLUTION / RARE CANDY SCANNER (Keyed by target `evo.species.id`!)
  // =========================================================================
  const benchEvoByTargetSpecies = new Map<
    string,
    { mon: PokeMon; evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>; jump: number; candiesNeeded: number; stonesOk: boolean }
  >();

  for (const mon of allPokemon) {
    const sp = getSpecies(mon.sp);
    const evoReady = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, false);
    const evoPreview = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, true);
    const evo = evoReady.species.id !== mon.sp ? evoReady : evoPreview;
    if (evo.species.id === mon.sp) continue;
    // NEVER recommend evolving a bench Pokémon into a species ALREADY owned or already active as Lead!
    if (evo.species.id === currentBest.lead.sp) continue;
    if (bestOwnedBySpecies.has(evo.species.id)) continue;
    const curP = sp.passive?.v ?? 0;
    const nextP = evo.species.passive?.v ?? 0;
    if (nextP <= curP) continue;
    const weight = evo.species.passive?.k === "xp" ? 3 : evo.species.passive?.k === "forca" ? 2 : 1;
    const jump = (nextP - curP) * weight;
    const candiesNeeded = Math.max(0, evo.minLevelRequired - mon.lv);
    const stonesOk = checkRequiredStones(evo.requiredStones, player.pedras).ok;
    const prev = benchEvoByTargetSpecies.get(evo.species.id);
    if (
      !prev ||
      (stonesOk && !prev.stonesOk) ||
      (stonesOk === prev.stonesOk &&
        (candiesNeeded < prev.candiesNeeded || (candiesNeeded === prev.candiesNeeded && mon.lv > prev.mon.lv)))
    ) {
      benchEvoByTargetSpecies.set(evo.species.id, { mon, evo, jump, candiesNeeded, stonesOk });
    }
  }

  const benchEvoCandidates = [...benchEvoByTargetSpecies.values()]
    .sort((a, b) => b.jump - a.jump || a.candiesNeeded - b.candiesNeeded)
    .slice(0, 14);

  for (const { mon, evo, candiesNeeded, stonesOk } of benchEvoCandidates) {
    const upgradedMon: PokeMon = {
      ...mon,
      sp: evo.species.id,
      lv: Math.min(100, Math.max(mon.lv, evo.minLevelRequired)),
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

    if (gainPct >= 0.4 || gainXp >= 1200) {
      const spFrom = getSpecies(mon.sp);
      const passiveLabel = evo.species.passive
        ? `${PASSIVE_SHORT_PT[evo.species.passive.k]} ${spFrom.passive?.v ?? 0}% → ${evo.species.passive.v}%`
        : "passiva melhorada";
      const stoneNames = evo.requiredStones.map((k) => STONE_LABEL_PT[k]).join(" + ");

      const steps: string[] = [];
      if (candiesNeeded > 0) {
        steps.push(`Use ${candiesNeeded} Rare Candies em ${formatMonLabel(mon)} (Nv ${mon.lv} → ${evo.minLevelRequired})`);
      }
      steps.push(`Evolua ${evo.chain.join(" → ")} (${passiveLabel})${stoneNames ? ` · usa ${stoneNames}` : ""}`);
      steps.push(`Coloque no banco em ${currentBest.hunt.name}`);

      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);
      const stepObj: HyperXpStep = {
        id: `bench-evo-${mon.uid}`,
        kind: "bench_evolve",
        category: "banco",
        title: `Banco: evoluir ${formatMonLabel(mon)} → ${evo.species.name}`,
        subtitle: `Sobe passiva (${passiveLabel}) e fortalece o banco de ${currentBest.hunt.name}`,
        mon,
        fromSpeciesId: mon.sp,
        toSpeciesId: evo.species.id,
        fromLv: mon.lv,
        targetLv: Math.min(100, Math.max(mon.lv, evo.minLevelRequired)),
        evolveChain: evo.chainIds,
        requiredStones: evo.requiredStones,
        fodderUid: null,
        fusionCandies: 0,
        fusionGold: 0,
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
        unlocksNote: passiveLabel,
        steps,
      };
      addAllUpgrade(stepObj);
      if (gainPct >= 1.5 && stonesOk) {
        strictTopUpgrades.push(stepObj);
      }
    }
  }

  strictTopUpgrades.sort((a, b) => b.gainXpPerHour - a.gainXpPerHour);
  const topUpgrades = strictTopUpgrades.slice(0, 5);
  const allUpgrades = [...allUpgradesMap.values()]
    .sort((a, b) => b.gainXpPerHour - a.gainXpPerHour)
    .slice(0, 15);

  // =========================================================================
  // 3. BEST OVERLEVEL BONUS HUNT (+4% to +20% XP bonus, open game only!)
  // =========================================================================
  const bestOverlevel = openAnalyses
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
    if (ownedRoots.has(evoRoot(t.id))) continue;
    const sp = SPECIES_MAP.get(t.id);
    if (!sp) continue;

    if (t.id === "porygon") {
      missingXpTargets.push({
        speciesId: t.id,
        name: sp.name,
        why: t.why,
        estimatedGainPct: 10,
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

  const bestProjected = Math.max(
    currentBestXp,
    topUpgrades[0]?.afterXpPerHour ?? currentBestXp,
    allUpgrades[0]?.afterXpPerHour ?? currentBestXp
  );
  const totalGainPct =
    currentBestXp > 0
      ? Math.round(((bestProjected - currentBestXp) / currentBestXp) * 1000) / 10
      : 0;

  return {
    currentBestXpPerHour: currentBestXp,
    projectedMaxXpPerHour: bestProjected,
    totalGainPct,
    bestOverlevelHunt,
    topUpgrades,
    allUpgrades,
    missingXpTargets: missingXpTargets.slice(0, 4),
  };
}

/**
 * On-demand upgrades tailored specifically for the hunt currently viewed in HuntView:
 * level-up lead to trainer cap, next fusion/refinement on lead, leveling/evolving a PC carry
 * to take over THIS hunt, or evolving a bench Pokémon on THIS hunt!
 */
export function computeHuntSpecificUpgrades(
  analysis: HuntAnalysis,
  player: PlayerState,
  benchPolicy: BenchPolicy
): HyperXpStep[] {
  const allPokemon = [...player.party, ...player.box];
  if (allPokemon.length === 0) return [];

  const hunt = analysis.hunt;
  const lead = analysis.lead;
  const benchMons = analysis.bench.map((b) => b.mon);
  const baseXp = analysis.trainerXpPerHour;
  if (baseXp <= 0) return [];

  const trainerLv = Math.min(100, player.trainerLevel);
  const listedSet = new Set(player.listedUids ?? []);
  const bestOwnedBySpecies = buildBestOwnedMap(allPokemon, trainerLv);
  const results: HyperXpStep[] = [];

  // 1. Level-up THIS hunt's lead to trainer cap (when below cap!)
  if (lead.lv < trainerLv) {
    const levelCandies = trainerLv - lead.lv;
    const leveledLead: PokeMon = { ...lead, lv: trainerLv };
    const sim = simulateTeamOnHunt(hunt, [leveledLead, ...benchMons], 0, player);
    const gainXp = sim.trainerXpPerHour - baseXp;
    const gainPct = Math.round((gainXp / baseXp) * 1000) / 10;
    if (gainXp >= 1000 || gainPct >= 0.5) {
      const missingCandies = Math.max(0, levelCandies - player.rareCandies);
      const unlockedMoves = findUnlockedMoveNames(lead.sp, lead.lv, trainerLv);
      const trainHoursFree = estimateFreeTrainHours(lead, trainerLv, player, benchMons);
      results.push({
        id: `hunt-lv-${hunt.id}-${lead.uid}`,
        kind: "level_up",
        category: "nivel",
        forCurrentHunt: true,
        title: `Upar ${formatMonLabel(lead)}: Nv ${lead.lv} → ${trainerLv}`,
        subtitle: `Titular em ${hunt.name}${unlockedMoves.length > 0 ? ` · Libera ${unlockedMoves.join(", ")}` : ""}`,
        mon: lead,
        fromSpeciesId: lead.sp,
        toSpeciesId: lead.sp,
        fromLv: lead.lv,
        targetLv: trainerLv,
        trainHoursFree,
        unlocksNote: unlockedMoves.length > 0 ? `Libera ${unlockedMoves.join(", ")}` : undefined,
        candiesNeeded: levelCandies,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE,
        targetHuntId: hunt.id,
        targetHuntName: hunt.name,
        beforeXpPerHour: baseXp,
        afterXpPerHour: sim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: Math.round(gainXp / levelCandies),
        steps: [
          `Suba ${formatMonLabel(lead)} do Nv ${lead.lv} → ${trainerLv} (${levelCandies} Rare Candies${trainHoursFree ? ` ou ~${trainHoursFree}h treinando em campo` : ""}).`,
        ],
      });
    }
  }

  // 2. Next Fusion (+1) on THIS hunt's lead
  const curFu = lead.fu ?? 0;
  if (curFu < maxFusionOf(lead)) {
    const nextFu = curFu + 1;
    const fodder = findSafeFusionFodder(lead, allPokemon, listedSet);
    const fusionInfo = calcFusionCost(nextFu);
    const expectedCandies = calcExpectedCandies(0, fusionInfo.candies, fusionInfo.chancePct);
    const fusedLead: PokeMon = { ...lead, fu: nextFu };
    const sim = simulateTeamOnHunt(hunt, [fusedLead, ...benchMons], 0, player);
    const gainXp = sim.trainerXpPerHour - baseXp;
    const gainPct = Math.round((gainXp / baseXp) * 1000) / 10;
    if (gainXp >= 1000 || gainPct >= 0.4) {
      const missingCandies = Math.max(0, fusionInfo.candies - player.rareCandies);
      const tier = tierOf(lead);
      results.push({
        id: `hunt-fuse-${hunt.id}-${lead.uid}`,
        kind: "fusion_power",
        category: "fusao",
        forCurrentHunt: true,
        title: `Fusão +${curFu} → +${nextFu} no ${formatMonLabel(lead)} (${tier})`,
        subtitle: `Em ${hunt.name} · +5% em todos os stats (${fusionInfo.chancePct}% chance)`,
        mon: lead,
        fromSpeciesId: lead.sp,
        toSpeciesId: lead.sp,
        fromLv: lead.lv,
        targetLv: lead.lv,
        fromFu: curFu,
        targetFu: nextFu,
        fusionChancePct: fusionInfo.chancePct,
        expectedCandies,
        fodderMissing: !fodder,
        fodderUid: fodder?.uid ?? null,
        fusionCandies: fusionInfo.candies,
        fusionGold: fusionInfo.gold,
        candiesNeeded: fusionInfo.candies,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE + fusionInfo.gold,
        targetHuntId: hunt.id,
        targetHuntName: hunt.name,
        beforeXpPerHour: baseXp,
        afterXpPerHour: sim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: calcRoiPerCandy(gainXp, expectedCandies),
        unlocksNote: fodder
          ? "Cópia segura já no PC!"
          : `Precisa 1 cópia ${getSpecies(lead.sp).name} ${tier} +${curFu}`,
        steps: [
          fodder
            ? `Funda com ${formatMonLabel(fodder)} Nv ${fodder.lv} (${fusionInfo.candies} candies + ${fusionInfo.gold.toLocaleString("pt-BR")} PG · ${fusionInfo.chancePct}%).`
            : `Capture/compre 1 cópia ${getSpecies(lead.sp).name} ${tier} +${curFu} e funda (${fusionInfo.candies} candies + ${fusionInfo.gold.toLocaleString("pt-BR")} PG · ${fusionInfo.chancePct}%).`,
        ],
      });
    }
  }

  // 3. Level-up / Evolve top 5 PC carries to take over THIS hunt!
  const pcCarryMap = new Map<
    string,
    { mon: PokeMon; evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>; projected: PokeMon; power: number }
  >();
  for (const mon of allPokemon) {
    if (mon.uid === lead.uid) continue;
    const evoReady = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, false);
    const evoPreview = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras, true);
    const evo = evoReady.species.id !== mon.sp ? evoReady : evoPreview;
    if (mon.lv >= trainerLv && evo.species.id === mon.sp) continue;

    const projected: PokeMon = {
      ...mon,
      sp: evo.species.id,
      lv: Math.min(100, Math.max(mon.lv, trainerLv)),
      gb: evo.species.id !== mon.sp ? undefined : mon.gb,
    };
    const power = calcHuntAtkStat(projected, undefined, trainerLv) * Math.sqrt(calcHuntHp(projected, trainerLv));
    const existingTarget = bestOwnedBySpecies.get(evo.species.id);
    if (existingTarget && existingTarget.mon.uid !== mon.uid && power < existingTarget.ceilingPower * 1.08) {
      continue;
    }
    const prev = pcCarryMap.get(evo.species.id);
    if (!prev || power > prev.power) {
      pcCarryMap.set(evo.species.id, { mon, evo, projected, power });
    }
  }
  const pcTop = [...pcCarryMap.values()].sort((a, b) => b.power - a.power).slice(0, 6);
  for (const { mon, evo, projected } of pcTop) {
    const updatedRoster = allPokemon.map((m) => (m.uid === mon.uid ? projected : m));
    const optBench = optimizeBenchForHunt(hunt, projected, updatedRoster, player, "trainer_xp", benchPolicy);
    const sim = simulateTeamOnHunt(hunt, [projected, ...optBench], 0, player);
    if (sim.risk === "alto") continue;
    const gainXp = sim.trainerXpPerHour - baseXp;
    const gainPct = Math.round((gainXp / baseXp) * 1000) / 10;
    if (gainPct >= 1.5 || gainXp >= 3000) {
      const levelCandies = Math.max(0, trainerLv - mon.lv);
      const missingCandies = Math.max(0, levelCandies - player.rareCandies);
      const evolves = evo.species.id !== mon.sp;
      const unlockedMoves = findUnlockedMoveNames(evo.species.id, mon.lv, trainerLv);
      const trainHoursFree =
        levelCandies > 0 ? estimateFreeTrainHours(mon, trainerLv, player, optBench) : null;
      results.push({
        id: `hunt-pc-${hunt.id}-${mon.uid}`,
        kind: evolves ? "carry_candy" : "level_up",
        category: evolves ? "evolucao" : "nivel",
        forCurrentHunt: true,
        title: `${formatMonLabel(mon)} (${tierOf(mon)}): ${levelCandies > 0 ? `Nv ${mon.lv} → ${trainerLv}` : ""}${levelCandies > 0 && evolves ? " + " : ""}${evolves ? `Evoluir → ${evo.species.name}` : ""}`,
        subtitle: `Assume o campo em ${hunt.name} no lugar de ${analysis.leadSpecies.name}`,
        mon,
        fromSpeciesId: mon.sp,
        toSpeciesId: evo.species.id,
        fromLv: mon.lv,
        targetLv: trainerLv,
        trainHoursFree,
        unlocksNote: unlockedMoves.length > 0 ? `Libera ${unlockedMoves.join(", ")}` : undefined,
        evolveChain: evo.chainIds,
        requiredStones: evo.requiredStones,
        needsStone: evo.needsStone,
        needsToken: evo.needsToken,
        candiesNeeded: levelCandies,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE,
        targetHuntId: hunt.id,
        targetHuntName: hunt.name,
        beforeXpPerHour: baseXp,
        afterXpPerHour: sim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: levelCandies > 0 ? Math.round(gainXp / levelCandies) : gainXp,
        steps: [
          ...(levelCandies > 0 ? [`Suba ${formatMonLabel(mon)} do Nv ${mon.lv} → ${trainerLv} (${levelCandies} candies).`] : []),
          ...(evolves ? [`Evolua ${evo.chain.join(" → ")}.`] : []),
          `Coloque em campo em ${hunt.name}.`,
        ],
      });
    }
  }

  // 4. Evolve any bench Pokémon currently on THIS hunt
  for (const bm of benchMons) {
    const sp = getSpecies(bm.sp);
    const evoReady = resolveMaxKantoEvolutionAtLevel(bm.sp, trainerLv, player.pedras, false);
    const evoPreview = resolveMaxKantoEvolutionAtLevel(bm.sp, trainerLv, player.pedras, true);
    const evo = evoReady.species.id !== bm.sp ? evoReady : evoPreview;
    if (evo.species.id === bm.sp || evo.species.id === lead.sp || bestOwnedBySpecies.has(evo.species.id)) continue;
    if ((evo.species.passive?.v ?? 0) <= (sp.passive?.v ?? 0)) continue;

    const upgradedBench: PokeMon = {
      ...bm,
      sp: evo.species.id,
      lv: Math.min(100, Math.max(bm.lv, evo.minLevelRequired)),
    };
    const nextBench = benchMons.map((m) => (m.uid === bm.uid ? upgradedBench : m));
    const sim = simulateTeamOnHunt(hunt, [lead, ...nextBench], 0, player);
    const gainXp = sim.trainerXpPerHour - baseXp;
    const gainPct = Math.round((gainXp / baseXp) * 1000) / 10;
    if (gainPct >= 0.3 || gainXp >= 800) {
      const candiesNeeded = Math.max(0, evo.minLevelRequired - bm.lv);
      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);
      const passiveLabel = evo.species.passive
        ? `${PASSIVE_SHORT_PT[evo.species.passive.k]} ${sp.passive?.v ?? 0}% → ${evo.species.passive.v}%`
        : "passiva melhorada";
      results.push({
        id: `hunt-bench-${hunt.id}-${bm.uid}`,
        kind: "bench_evolve",
        category: "banco",
        forCurrentHunt: true,
        title: `Banco: evoluir ${formatMonLabel(bm)} → ${evo.species.name}`,
        subtitle: `Em ${hunt.name} · ${passiveLabel}`,
        mon: bm,
        fromSpeciesId: bm.sp,
        toSpeciesId: evo.species.id,
        fromLv: bm.lv,
        targetLv: Math.min(100, Math.max(bm.lv, evo.minLevelRequired)),
        evolveChain: evo.chainIds,
        requiredStones: evo.requiredStones,
        needsStone: evo.needsStone,
        needsToken: evo.needsToken,
        candiesNeeded,
        candiesOwned: player.rareCandies,
        goldCostToBuyCandies: missingCandies * RARE_CANDY_GOLD_PRICE,
        targetHuntId: hunt.id,
        targetHuntName: hunt.name,
        beforeXpPerHour: baseXp,
        afterXpPerHour: sim.trainerXpPerHour,
        gainXpPerHour: gainXp,
        gainPct,
        roiPerCandy: candiesNeeded > 0 ? Math.round(gainXp / candiesNeeded) : gainXp,
        unlocksNote: passiveLabel,
        steps: [
          ...(candiesNeeded > 0 ? [`Use ${candiesNeeded} candies em ${formatMonLabel(bm)} (Nv ${bm.lv} → ${evo.minLevelRequired}).`] : []),
          `Evolua ${evo.chain.join(" → ")} (${passiveLabel}).`,
        ],
      });
    }
  }

  return results.sort((a, b) => b.gainXpPerHour - a.gainXpPerHour).slice(0, 8);
}
