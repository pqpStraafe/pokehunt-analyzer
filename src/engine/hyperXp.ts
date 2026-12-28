import {
  DB,
  PASSIVE_SHORT_PT,
  RARE_CANDY_GOLD_PRICE,
  SPECIES_MAP,
  STONE_LABEL_PT,
  calcFusionCost,
  calcHuntAtkStat,
  calcHuntHp,
  evoRoot,
  formatMonLabel,
  getLiveEvolutions,
  getRequiredEvolutionStone,
  getSpecies,
  isProtectedFusionFodder,
  maxFusionOf,
  tierOf,
} from "./pokehuntMath";
import { optimizeBenchForHunt, simulateTeamOnHunt } from "./simulator";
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
} from "./types";

// Resolve highest LIVE Kanto (dex <= 151) evolution reachable at targetLv AND owned `pokeState.pedras`!
function resolveMaxKantoEvolutionAtLevel(
  speciesId: string,
  targetLv: number,
  pedras?: EvolutionStoneMap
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
    // Filter by level AND by exact per-stone inventory (`pokeState.pedras[stoneKey]`, NEVER scalar sum!)
    const eligible = liveEvos.filter((e) => {
      if ((e.level ?? 1) > targetLv) return false;
      const stoneKey = getRequiredEvolutionStone(e.to);
      if (stoneKey && pedras !== undefined) {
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

  // Respect PokéHunt's Lv 100 Pokémon level cap (never ask for candies above Lv 100!)
  const trainerLv = Math.min(100, player.trainerLevel);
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
  // 0. TRACK STRONGEST ALREADY-OWNED MON PER TARGET SPECIES (1 species per team rule!)
  // =========================================================================
  // In PokéHunt you can ONLY put 1 Pokémon of each species (`sp`) in your 6-slot team.
  // Never recommend spending Rare Candies to create a duplicate of a species the player
  // ALREADY owns at equal or higher power/tier/fusion!
  const listedSet = new Set(player.listedUids ?? []);
  const bestOwnedBySpecies = new Map<string, { mon: PokeMon; ceilingPower: number; readyPower: number }>();
  for (const m of allPokemon) {
    const atCap: PokeMon = { ...m, lv: Math.min(100, Math.max(m.lv, trainerLv)) };
    const ceilingPower = calcHuntAtkStat(atCap, undefined, trainerLv) * Math.sqrt(calcHuntHp(atCap, trainerLv));
    const readyPower = calcHuntAtkStat(m, undefined, trainerLv) * Math.sqrt(calcHuntHp(m, trainerLv));
    const prev = bestOwnedBySpecies.get(m.sp);
    if (!prev || ceilingPower > prev.ceilingPower || (ceilingPower === prev.ceilingPower && readyPower > prev.readyPower)) {
      bestOwnedBySpecies.set(m.sp, { mon: m, ceilingPower, readyPower });
    }
  }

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
    const evo = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras);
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

    // CRITICAL ANTI-WASTE GUARD: If player ALREADY owns a different specimen of the target species
    // (e.g. already owns Magneton Tier A Nv 38), NEVER recommend raising a weaker/equal Magnemite B/A
    // into a 2nd Magneton (only 1 of each species can be in the team!).
    // Only allow replacing an existing specimen of the same species if the new one has >= 8% higher ceiling stats
    // (e.g. replacing a Tier D/C with a Tier S / Shiny)!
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
      });
    }
  }

  const sleepingCarries = [...carryBySpecies.values()]
    .sort((a, b) => b.ceilingPower - a.ceilingPower)
    .slice(0, 10);

  for (const cand of sleepingCarries) {
    const levelCandies = Math.max(0, trainerLv - cand.mon.lv);
    const nextFu = (cand.mon.fu ?? 0) + cand.extraFu;
    const fusionInfo = cand.extraFu > 0 ? calcFusionCost(nextFu) : { candies: 0, gold: 0, chancePct: 100 };
    const candiesNeeded = levelCandies + fusionInfo.candies;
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

    // Apples-to-apples fairness check against phantom `gb: undefined` learnset inflation:
    // If evolving clears `gb`, also compare against the current best lead (or existing same-species specimen)
    // using the exact same `gb: undefined` learnset assumption so moveset RNG never creates fake "+13% XP/h" gains!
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

    if (gainPct >= 4) {
      const steps: string[] = [];
      // ALWAYS fuse BEFORE evolving if species will change (otherwise duplicate species no longer match!)
      if (cand.extraFu > 0) {
        steps.push(
          `Funda ${formatMonLabel(cand.mon)} para Fusão ${nextFu} (${fusionInfo.candies} candies + ${fusionInfo.gold.toLocaleString("pt-BR")} PG · ${fusionInfo.chancePct}% chance, antes de evoluir)`
        );
      }
      if (levelCandies > 0) {
        steps.push(
          `Use ${levelCandies} Rare ${levelCandies === 1 ? "Candy" : "Candies"} em ${formatMonLabel(cand.mon)} (Nv ${cand.mon.lv} → ${trainerLv})`
        );
      }
      if (cand.evo.species.id !== cand.mon.sp) {
        const stoneNames = cand.evo.requiredStones.map((k) => STONE_LABEL_PT[k]).join(" + ");
        const reqSuffix = stoneNames ? ` (usa ${stoneNames})` : "";
        steps.push(`Evolua ${cand.evo.chain.join(" → ")}${reqSuffix}`);
      }
      steps.push(`Coloque em campo em ${bestHunt.name}`);

      const titleParts: string[] = [];
      if (levelCandies > 0) titleParts.push(`+${levelCandies} Rare Candies`);
      if (cand.evo.species.id !== cand.mon.sp) titleParts.push(`Evoluir → ${cand.evo.species.name}`);
      if (cand.extraFu > 0) titleParts.push(`Fusão ${nextFu} (${fusionInfo.chancePct}%)`);

      const missingCandies = Math.max(0, candiesNeeded - player.rareCandies);

      upgrades.push({
        id: `carry-${cand.mon.uid}`,
        kind: cand.extraFu > 0 && levelCandies === 0 ? "fusion_power" : "carry_candy",
        title: `${formatMonLabel(cand.mon)} (${tierOf(cand.mon)}): ${titleParts.join(" + ")}`,
        subtitle: `Em campo em ${bestHunt.name} (Nv ${bestHunt.listLv}${bestHunt.calcLv > trainerLv ? ` · +${Math.min(20, (bestHunt.calcLv - trainerLv) * 4)}% bônus de nível!` : ""})`,
        mon: cand.mon,
        fromSpeciesId: cand.mon.sp,
        toSpeciesId: cand.evo.species.id,
        targetLv: Math.min(100, Math.max(cand.mon.lv, trainerLv)),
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
        roiPerCandy: candiesNeeded > 0 ? Math.round(gainXp / candiesNeeded) : gainXp,
        steps,
      });
    }
  }

  // =========================================================================
  // 2. BENCH EVOLUTION / RARE CANDY SCANNER (Keyed by target `evo.species.id`!)
  // =========================================================================
  const benchEvoByTargetSpecies = new Map<
    string,
    { mon: PokeMon; evo: ReturnType<typeof resolveMaxKantoEvolutionAtLevel>; jump: number; candiesNeeded: number }
  >();

  for (const mon of allPokemon) {
    const sp = getSpecies(mon.sp);
    const evo = resolveMaxKantoEvolutionAtLevel(mon.sp, trainerLv, player.pedras);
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
    const prev = benchEvoByTargetSpecies.get(evo.species.id);
    if (!prev || candiesNeeded < prev.candiesNeeded || (candiesNeeded === prev.candiesNeeded && mon.lv > prev.mon.lv)) {
      benchEvoByTargetSpecies.set(evo.species.id, { mon, evo, jump, candiesNeeded });
    }
  }

  const benchEvoCandidates = [...benchEvoByTargetSpecies.values()]
    .sort((a, b) => b.jump - a.jump || a.candiesNeeded - b.candiesNeeded)
    .slice(0, 12);

  for (const { mon, evo, candiesNeeded } of benchEvoCandidates) {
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

    if (gainPct >= 1.5) {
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

      upgrades.push({
        id: `bench-evo-${mon.uid}`,
        kind: "bench_evolve",
        title: `Banco: evoluir ${formatMonLabel(mon)} → ${evo.species.name}`,
        subtitle: `Sobe passiva (${passiveLabel}) e fortalece o banco de ${currentBest.hunt.name}`,
        mon,
        fromSpeciesId: mon.sp,
        toSpeciesId: evo.species.id,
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
