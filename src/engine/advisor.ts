import { evaluateBalls } from "./ballAdvisor";
import {
  HUNT_MAP,
  PASSIVE_SHORT_PT,
  SPECIES_MAP,
  STONE_LABEL_PT,
  calcAttackIntervalMs,
  calcDefMitigation,
  calcExactSingleDps,
  calcFusionCost,
  calcHuntAtkStat,
  calcHuntHp,
  calcPokehuntForce,
  calcTrainerTreeBonuses,
  combinedMultiplier,
  effectiveIvPercent,
  formatMonLabel,
  getLiveEvolutions,
  getRequiredEvolutionStone,
  getSpecies,
  isProtectedFusionFodder,
  ivPercent,
  maxFusionOf,
  tierOf,
} from "./pokehuntMath";
import {
  evaluateBestiary,
  evaluateChallengers,
  evaluateEconomy,
  evaluateGyms,
  evaluatePotions,
} from "./progression";
import { simulateTeamOnHunt } from "./simulator";
import type {
  ActionableAdvice,
  HuntAnalysis,
  HyperXpPlan,
  PlayerState,
  PokeMon,
  PokemonEvaluation,
} from "./types";

export function evaluateRoster(
  player: PlayerState,
  huntAnalyses: HuntAnalysis[]
): PokemonEvaluation[] {
  const allPokemon = [...player.party, ...player.box];
  const partyUids = new Set(player.party.map((m) => m.uid));
  const listedSet = new Set(player.listedUids ?? []);
  const trainerLv = player.trainerLevel;

  // O(N) pre-grouped fusion bucket map (replaces O(N^2) scan!) — protects Shiny & Favorite copies from being suggested as fodder!
  const fusionBuckets = new Map<string, PokeMon[]>();
  for (const m of allPokemon) {
    const key = `${m.sp}:${tierOf(m)}:${m.fu ?? 0}`;
    const arr = fusionBuckets.get(key) ?? [];
    arr.push(m);
    fusionBuckets.set(key, arr);
  }

  // Map best hunt per Pokémon uid from huntAnalyses
  const bestHuntByUid = new Map<number, { id: string; name: string; xp: number }>();
  for (const ha of huntAnalyses) {
    const existing = bestHuntByUid.get(ha.lead.uid);
    if (!existing || ha.trainerXpPerHour > existing.xp) {
      bestHuntByUid.set(ha.lead.uid, {
        id: ha.hunt.id,
        name: ha.hunt.name,
        xp: ha.trainerXpPerHour,
      });
    }
  }

  return allPokemon
    .map((mon) => {
      const species = getSpecies(mon.sp);
      const tier = tierOf(mon);
      const mult = combinedMultiplier(mon);
      const hp = calcHuntHp(mon, trainerLv);
      const atk = calcHuntAtkStat(mon, undefined, trainerLv);
      const intervalMs = calcAttackIntervalMs(mon);
      const mitigation = calcDefMitigation(mon, trainerLv);
      const ehp = Math.round(hp / (1 - mitigation));

      // Compute single-target DPS ONCE and pass into calcPokehuntForce (eliminates duplicate loop!)
      const rawDps = calcExactSingleDps(mon, [], trainerLv);
      const baseDps = Math.round(rawDps);
      const powerScore = calcPokehuntForce(mon, [], rawDps, trainerLv);

      const effIv = effectiveIvPercent(mon);

      let benchScore = 0;
      if (species.passive && species.passive.k !== "fantasma" && species.passive.k !== "cura") {
        const weight =
          species.passive.k === "xp"
            ? 15
            : species.passive.k === "forca"
              ? 12
              : species.passive.k === "critico" || species.passive.k === "veloz"
                ? 10
                : species.passive.k === "doce"
                  ? 8
                  : 6;
        benchScore += species.passive.v * weight;
      }
      if (species.dex <= 151) {
        if (species.types.some((t) => ["fire", "water", "grass"].includes(t))) benchScore += 55;
        if (species.types.includes("electric") || species.types.includes("psychic")) benchScore += 35;
        if (species.types.includes("ghost") || species.types.includes("flying")) benchScore += 28;
      }

      // Live Kanto Evolution check (dex <= 151 + exact per-stone `pokeState.pedras[stoneKey]`!)
      let canEvolveTo: PokemonEvaluation["canEvolveTo"] = null;
      const liveEvos = getLiveEvolutions(mon.sp);
      if (liveEvos.length > 0) {
        const evo = liveEvos[0];
        const targetSp = SPECIES_MAP.get(evo.to);
        if (targetSp) {
          const stoneKey = getRequiredEvolutionStone(evo.to);
          const missingStone =
            stoneKey !== null &&
            player.pedras !== undefined &&
            (player.pedras[stoneKey] ?? 0) < 1;
          const levelOk = evo.level ? mon.lv >= evo.level : true;
          canEvolveTo = {
            species: targetSp,
            ready: levelOk && !missingStone,
            reqLevel: evo.level,
            needsToken: stoneKey === "token" || evo.original === "trade",
            needsStone: (stoneKey !== null && stoneKey !== "token") || evo.original === "item",
            stoneKey,
            missingStone,
          };
        }
      }

      // O(1) Fusion duplicates lookup (exact PokéHunt O5() protection!)
      const fu = mon.fu ?? 0;
      const maxFu = maxFusionOf(mon);
      const bucket = fusionBuckets.get(`${mon.sp}:${tier}:${fu}`) ?? [];
      const fusionDuplicates =
        fu < maxFu
          ? bucket.filter((other) => other.uid !== mon.uid && !isProtectedFusionFodder(other, listedSet))
          : [];

      const roles: string[] = [];
      if (tier === "S" || tier === "A") roles.push("Carry Principal");
      if (benchScore >= 95) roles.push("Banco Elite");
      if (species.dex <= 151 && species.types.some((t) => ["fire", "water", "grass"].includes(t))) {
        roles.push("Combo Trio");
      }
      if (fusionDuplicates.length > 0) roles.push("Pronto p/ Fundir");
      if (canEvolveTo?.ready) roles.push("Pronto p/ Evoluir");
      if (mon.lv >= player.trainerLevel) roles.push("No Teto");

      const bh = bestHuntByUid.get(mon.uid);

      return {
        mon,
        species,
        tier,
        ivPct: ivPercent(mon),
        effectiveIvPct: effIv.pct,
        ivVerdict: effIv.verdict,
        combinedMult: Math.round(mult * 100) / 100,
        huntHp: hp,
        huntAtk: Math.round(atk),
        intervalMs,
        mitigation: Math.round(mitigation * 100),
        baseDps,
        ehp,
        powerScore,
        benchScore,
        inParty: partyUids.has(mon.uid),
        isActive: player.activeUid === mon.uid,
        bestHuntId: bh?.id ?? null,
        bestHuntName: bh?.name ?? null,
        bestHuntXpPerHour: bh?.xp ?? 0,
        canEvolveTo,
        fusionDuplicates,
        maxFusion: maxFu,
        roles,
      };
    })
    .sort((a, b) => b.powerScore - a.powerScore);
}

export function generateActionableAdvice(
  player: PlayerState,
  huntAnalyses: HuntAnalysis[],
  roster: PokemonEvaluation[],
  hyperPlan?: HyperXpPlan
): ActionableAdvice[] {
  const advice: ActionableAdvice[] = [];
  const bestHunt = huntAnalyses[0];

  // 1. Compare Best Hunt against the player's ACTUAL equipped party & active lead (not optimized!)
  if (bestHunt && player.party.length > 0) {
    const curHunt = player.currentHuntId ? HUNT_MAP.get(player.currentHuntId) : null;
    const activeIdx = Math.max(
      0,
      player.party.findIndex((m) => m.uid === player.activeUid)
    );
    if (curHunt) {
      const actualNow = simulateTeamOnHunt(curHunt, player.party, activeIdx, player);
      const liveXp =
        player.liveSession &&
        player.liveSession.isTrainerXp !== false &&
        player.liveSession.trainerXpPerHour > 0 &&
        player.liveSession.elapsedMs >= 60_000
          ? player.liveSession.trainerXpPerHour
          : null;
      const baselineXp = liveXp ?? actualNow.trainerXpPerHour;
      const gainPct =
        baselineXp > 0
          ? Math.round(((bestHunt.trainerXpPerHour - baselineXp) / baselineXp) * 100)
          : 0;
      if (gainPct >= 5) {
        const curXpLabel = liveXp
          ? `${Math.round(liveXp / 1000)} mil XP/h reais na sessão`
          : `~${Math.round(actualNow.trainerXpPerHour / 1000)} mil XP/h`;
        advice.push({
          id: "switch-best-hunt",
          category: "hunt",
          priority: "alta",
          title:
            bestHunt.hunt.id === curHunt.id
              ? `Otimizar time em ${bestHunt.hunt.name} (+${gainPct}% XP/h)`
              : `Trocar para ${bestHunt.hunt.name} com ${bestHunt.leadSpecies.name}`,
          description: `Seu time atual em ${curHunt.name} rende ${curXpLabel}${actualNow.risk !== "baixo" ? ` (risco ${actualNow.risk})` : ""}. O setup recomendado rende ~${Math.round(bestHunt.trainerXpPerHour / 1000)} mil XP/h (+${gainPct}%) com risco ${bestHunt.risk}.`,
          impactBadge: `+${gainPct}% XP/h`,
          targetHuntId: bestHunt.hunt.id,
          actionPayload: {
            kind: bestHunt.hunt.id === curHunt.id ? "equip-team" : "equip-hunt",
            huntId: bestHunt.hunt.id,
          },
        });
      }
    }
  }

  // 2. Live Potion Audit (detects wrong order, shadowing, overheal waste, missing Free Potion, gold burn!)
  const potionAudit = evaluatePotions(player, bestHunt);
  if (potionAudit.issues.length > 0) {
    const topIssue = potionAudit.issues[0];
    advice.push({
      id: "fix-potions",
      category: "economia",
      priority: topIssue.severity === "alta" ? "alta" : "média",
      title: `Ajustar Poções: ${topIssue.title}`,
      description: `${topIssue.detail} Preset ideal: ${potionAudit.recommendedSummary}.`,
      impactBadge: potionAudit.issues.length > 1 ? `${potionAudit.issues.length} ajustes` : "1 ajuste",
      actionPayload: { kind: "apply-potions" },
    });
  }

  // 3. Live Ball Audit & Negative Profit Fix (read-only manual recipe advice)
  const ballAudit = evaluateBalls(player, bestHunt);
  const econ = evaluateEconomy(player, bestHunt);
  if (ballAudit.hasLiveData && ballAudit.issues.length > 0) {
    const topBallIssue = ballAudit.issues[0];
    advice.push({
      id: "fix-balls",
      category: "economia",
      priority: topBallIssue.severity === "alta" ? "alta" : "média",
      title: `Corrigir Pokébolas: ${topBallIssue.title}`,
      description: `${topBallIssue.detail} Receita recomendada: ${ballAudit.recommendedPreset.description}`,
      impactBadge: ballAudit.issues.length > 1 ? `${ballAudit.issues.length} ajustes` : "1 ajuste",
      actionPayload: {
        kind: "apply-bolas",
        ballRules: ballAudit.recommendedPreset.rules,
      },
    });
  } else if (econ.isLosingMoneyNow && player.liveSession) {
    advice.push({
      id: "negative-profit-fix",
      category: "economia",
      priority: "alta",
      title: `Você está perdendo ${Math.abs(Math.round((player.liveSession.profitPerHour / 1000) * 10) / 10)} mil PG/h nas Pokébolas/Poções!`,
      description: `Great Ball (45 PG) dá prejuízo em Tier D/C e Ultra Ball (200 PG) dá prejuízo abaixo de A/Shiny. Configure no jogo o preset Lucro Máximo (Ultra A+/Shiny → Great B+/Nova → Free 0 PG).`,
      impactBadge: `Lucro +${Math.round(econ.estOptimalProfitPerHour / 1000)}k/h`,
      actionPayload: {
        kind: "apply-bolas",
        ballRules: ballAudit.recommendedPreset.rules,
      },
    });
  }

  // 3. Unclaimed Route Challengers (FREE Rare Candies + Gold!)
  const challengers = evaluateChallengers(player).filter((c) => c.beatableNow);
  if (challengers.length > 0) {
    const totalCandies = challengers.reduce((a, c) => a + c.challenger.candy, 0);
    const totalGold = challengers.reduce((a, c) => a + c.challenger.gold, 0);
    advice.push({
      id: "free-challengers",
      category: "ginasio",
      priority: "alta",
      title: `${challengers.length} Desafiante(s) de Rota livres para vencer agora!`,
      description: `Vencer ${challengers.slice(0, 3).map((c) => c.challenger.name).join(", ")}${challengers.length > 3 ? ` e +${challengers.length - 3}` : ""} rende ${totalCandies} Rare Candies grátis + ${(totalGold / 1000).toFixed(0)} mil PokeGold sem taxa de entrada!`,
      impactBadge: `+${totalCandies} Candies`,
      actionPayload: { kind: "open-progress" },
    });
  }

  // 4. Next Gym Ready Check
  const nextGym = evaluateGyms(player).find((g) => g.isNext);
  if (nextGym && nextGym.verdict === "pronto") {
    advice.push({
      id: `gym-ready-${nextGym.gym.id}`,
      category: "ginasio",
      priority: "alta",
      title: `Ginásio de ${nextGym.gym.city} (${nextGym.gym.leader}) pronto para vencer!`,
      description: `Seu contra-time tem ${Math.round(nextGym.ratio * 100)}% do poder do líder. Vencer libera a Insígnia ${nextGym.gym.badge} e avança para a Liga Pokémon!`,
      impactBadge: `Insígnia ${nextGym.gym.badge}`,
      actionPayload: { kind: "open-progress" },
    });
  }

  // 5. Top Hyper-XP Rare Candy / Evolution breakthroughs (1-click auto-executable!)
  if (hyperPlan && hyperPlan.topUpgrades.length > 0) {
    for (const up of hyperPlan.topUpgrades.slice(0, 2)) {
      advice.push({
        id: `hyper-${up.id}`,
        category: up.kind === "fusion_power" ? "fusao" : up.kind === "bench_evolve" ? "evolucao" : "nivel",
        priority: "alta",
        title: `🚀 ${up.title}`,
        description: `${up.subtitle}. Sobe sua XP/h de ${Math.round(up.beforeXpPerHour / 1000)} mil para ${Math.round(up.afterXpPerHour / 1000)} mil/h. ${up.steps.join(" → ")}.`,
        impactBadge: `+${up.gainPct}% XP/h`,
        targetHuntId: up.targetHuntId,
        targetMonUid: up.mon?.uid,
        actionPayload: {
          kind: "execute-upgrade",
          huntId: up.targetHuntId,
          monUid: up.mon?.uid,
          upgradeStep: up,
        },
      });
    }
  }

  // 6. Ready Bestiary Ranks to Claim (Global +1% A/S/Shiny!)
  const bestiary = evaluateBestiary(player);
  if (bestiary.readyCount > 0) {
    const cheapest = bestiary.opportunities.find((o) => o.readyToClaim);
    advice.push({
      id: "bestiary-claim",
      category: "bestiario",
      priority: "média",
      title: `${bestiary.readyCount} rank(s) de Bestiário prontos para resgatar!`,
      description: cheapest
        ? `Comece por ${cheapest.name} Rank ${cheapest.nextRank} (apenas ${cheapest.claimCostGold.toLocaleString("pt-BR")} PG) para ganhar ${cheapest.bonusLabel} permanente na conta!`
        : `Resgate ranks baratos primeiro para multiplicar sua chance global de Tier A, S e Shiny.`,
      impactBadge: `+${bestiary.readyCount}% A/S/Shiny`,
      actionPayload: { kind: "open-progress" },
    });
  }

  // 7. Ready Kanto Evolutions (skip weaker/equal duplicates of a species the player ALREADY owns!)
  const bestOwnedTierBySp = new Map<string, number>();
  const tierVal = (t: string) => (t === "S" ? 4 : t === "A" ? 3 : t === "B" ? 2 : t === "C" ? 1 : 0);
  for (const r of roster) {
    const score = tierVal(r.tier) * 10 + (r.mon.sh ? 5 : 0) + (r.mon.fu ?? 0);
    if (score > (bestOwnedTierBySp.get(r.mon.sp) ?? -1)) {
      bestOwnedTierBySp.set(r.mon.sp, score);
    }
  }
  const seenEvoTargetSp = new Set<string>();
  const readyEvos = roster
    .filter((r) => {
      if (!r.canEvolveTo?.ready) return false;
      const targetSp = r.canEvolveTo.species.id;
      if (seenEvoTargetSp.has(targetSp)) return false;
      const ownScore = tierVal(r.tier) * 10 + (r.mon.sh ? 5 : 0) + (r.mon.fu ?? 0);
      const existingBest = bestOwnedTierBySp.get(targetSp);
      // Skip if player already owns an equal or stronger evolved copy of this species
      if (existingBest !== undefined && ownScore <= existingBest) return false;
      seenEvoTargetSp.add(targetSp);
      return true;
    })
    .slice(0, 2);
  for (const r of readyEvos) {
    const target = r.canEvolveTo!.species;
    const oldBst = r.species.hp + r.species.atk + r.species.def + r.species.spa + r.species.spd + r.species.spe;
    const newBst = target.hp + target.atk + target.def + target.spa + target.spd + target.spe;
    const gainPct = Math.round(((newBst - oldBst) / oldBst) * 100);
    const stoneNote = r.canEvolveTo?.stoneKey ? ` (usa ${STONE_LABEL_PT[r.canEvolveTo.stoneKey]})` : "";
    advice.push({
      id: `evo-${r.mon.uid}`,
      category: "evolucao",
      priority: r.tier === "S" || r.tier === "A" ? "alta" : "média",
      title: `Evoluir ${formatMonLabel(r.mon)} (${r.tier}) → ${target.name}`,
      description: `Já atingiu o nível ${r.mon.lv}${stoneNote}. Evoluir aumenta a soma de atributos base em +${gainPct}% e fortalece a passiva de banco.`,
      impactBadge: `+${gainPct}% stats`,
      targetMonUid: r.mon.uid,
      actionPayload: { kind: "evolve-mon", monUid: r.mon.uid, toSpeciesId: target.id },
    });
  }

  // 8. Safe Ready Fusions (exact O5() protection + real cost/chance disclosure!)
  const seenFusionKeys = new Set<string>();
  for (const r of roster) {
    if (r.fusionDuplicates.length === 0) continue;
    const key = `${r.mon.sp}:${r.tier}:${r.mon.fu ?? 0}`;
    if (seenFusionKeys.has(key)) continue;
    seenFusionKeys.add(key);
    const nextFu = (r.mon.fu ?? 0) + 1;
    const fCost = calcFusionCost(nextFu);
    const lowestCopy = [...r.fusionDuplicates].sort((a, b) => a.lv - b.lv)[0];
    advice.push({
      id: `fuse-${r.mon.uid}`,
      category: "fusao",
      priority: r.tier === "S" || r.tier === "A" ? "alta" : "média",
      title: `Fundir ${r.species.name} (${r.tier}) para Fusão ${nextFu}`,
      description: `Você tem ${r.fusionDuplicates.length} cópia(s) segura(s) de ${r.species.name} Tier ${r.tier}. Custo: ${fCost.candies} candies + ${fCost.gold.toLocaleString("pt-BR")} PG (${fCost.chancePct}% de chance; se falhar, mantém ambos os Pokémon).`,
      impactBadge: `+5% stats`,
      targetMonUid: r.mon.uid,
      actionPayload: { kind: "fuse-mon", monUid: r.mon.uid, copyUid: lowestCopy?.uid },
    });
    if (seenFusionKeys.size >= 2) break;
  }

  // 9. Trainer Tree unspent points (up to 180 max points across 18x10 nodes)
  const treeBonuses = calcTrainerTreeBonuses(player.trainerTree);
  const unspentPoints = Math.max(0, Math.min(180, Math.floor(player.trainerLevel)) - treeBonuses.spent);
  if (unspentPoints > 0) {
    advice.push({
      id: "tree-unspent",
      category: "arvore",
      priority: unspentPoints >= 3 ? "alta" : "média",
      title: `${unspentPoints} ponto(s) livre(s) na Árvore do Treinador`,
      description: `Ordem meta: feche Caçada (40 pts → +8% XP, +6% dano) → Pokédex Crítico + XP III (30 pts → +6% crít, +10% XP total) → Ouro (Exp. Share / Bolas).`,
      impactBadge: `${unspentPoints} pts livres`,
      actionPayload: { kind: "open-progress" },
    });
  }

  // 10. Move Priority Sync Check
  if (bestHunt && bestHunt.movesOutOfSync && bestHunt.moveRecommendations[0]) {
    const topMove = bestHunt.moveRecommendations[0];
    advice.push({
      id: "move-priority-setup",
      category: "golpes",
      priority: "dica",
      title: `Sincronizar prioridade de golpes em ${bestHunt.leadSpecies.name}`,
      description: `Priorizar ${topMove.move.en} (${topMove.conditionLabel.toLowerCase()}) maximiza o DPS nos bandos de ${bestHunt.hunt.juntos[0]} em ${bestHunt.hunt.name}.`,
      impactBadge: `Mais DPS`,
      targetHuntId: bestHunt.hunt.id,
      actionPayload: { kind: "apply-moves", huntId: bestHunt.hunt.id },
    });
  }

  const order = { alta: 0, média: 1, dica: 2 };
  return advice.sort((a, b) => order[a.priority] - order[b.priority]);
}
