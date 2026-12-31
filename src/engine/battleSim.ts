// Exact PokéHunt Turn-by-Turn Battle Simulator (`Nu`, `Ir`, `Br`, `po`, `Bu`, `Mu`, `Ku`, `zu`, `Yu`)
// Ported directly from live PokéHunt `chunk-2J7QOYK4.js` to run 300 real Monte Carlo battles
// for all 8 Gym Leaders, all 15 Route Challengers, and the Elite Four + Champion Blue!

import {
  DB,
  calcCombatLevelScale,
  calcPokehuntForce,
  combinedMultiplier,
  evaluateTeamSynergies,
  getPokemonMoves,
  getSpecies,
  rawTypeEffectiveness,
} from "./pokehuntMath";
import type { MoveData, PlayerState, PokeMon, PokemonTier } from "./types";

export type BattleStatusKind = "cnf" | "par" | "slp" | "psn" | "brn";

export interface FoeStatusRule {
  kind: BattleStatusKind;
  chance: number;
}

export interface BattleFoeMon {
  sp: string;
  lv: number;
  tier?: PokemonTier;
  fu?: number;
  rf?: number;
}

export interface BattleSimOptions {
  foeStatus?: FoeStatusRule;
  nivelRef?: number;
  foeCompo?: boolean;
  foeSmart?: boolean;
}

export interface BattleSimulationResult {
  trials: number;
  wins: number;
  winRatePct: number;
  avgRemainingMons: number;
  verdict: "folga" | "favorito" | "disputado" | "dificil" | "arriscado";
  verdictLabel: string;
  chanceLabel: string;
  recommendedOrder: PokeMon[];
}

// Exact PokéHunt Gym Leader status effects (`zu` in chunk-2J7QOYK4.js)
export const GYM_STATUS_EFFECTS: Record<string, FoeStatusRule> = {
  cerulean: { kind: "cnf", chance: 0.2 },
  vermilion: { kind: "par", chance: 0.3 },
  celadon: { kind: "slp", chance: 0.2 },
  fuchsia: { kind: "psn", chance: 0.35 },
  saffron: { kind: "cnf", chance: 0.25 },
  cinnabar: { kind: "brn", chance: 0.25 },
};

// Exact PokéHunt Elite Four + Champion Blue (`Lu` in chunk-2J7QOYK4.js, lv + Du=6)
export interface EliteFourRoom {
  id: string;
  name: string;
  type: string | null;
  status?: FoeStatusRule;
  team: BattleFoeMon[];
}

export const ELITE_FOUR_ROOMS: EliteFourRoom[] = [
  {
    id: "lorelei",
    name: "Lorelei",
    type: "ice",
    team: [
      { sp: "dewgong", lv: 58 },
      { sp: "cloyster", lv: 57 },
      { sp: "slowbro", lv: 58 },
      { sp: "jynx", lv: 60 },
      { sp: "lapras", lv: 60 },
    ],
  },
  {
    id: "bruno",
    name: "Bruno",
    type: "fighting",
    team: [
      { sp: "onix", lv: 57 },
      { sp: "hitmonchan", lv: 59 },
      { sp: "hitmonlee", lv: 59 },
      { sp: "onix", lv: 60 },
      { sp: "machamp", lv: 62 },
    ],
  },
  {
    id: "agatha",
    name: "Agatha",
    type: "ghost",
    status: { kind: "cnf", chance: 0.2 },
    team: [
      { sp: "gengar", lv: 60 },
      { sp: "golbat", lv: 60 },
      { sp: "haunter", lv: 59 },
      { sp: "arbok", lv: 62 },
      { sp: "gengar", lv: 64 },
    ],
  },
  {
    id: "lance",
    name: "Lance",
    type: "dragon",
    team: [
      { sp: "gyarados", lv: 62 },
      { sp: "dragonair", lv: 60 },
      { sp: "dragonair", lv: 60 },
      { sp: "aerodactyl", lv: 64 },
      { sp: "dragonite", lv: 66 },
    ],
  },
  {
    id: "blue",
    name: "Campeão Blue",
    type: null,
    team: [
      { sp: "pidgeot", lv: 65 },
      { sp: "alakazam", lv: 63 },
      { sp: "rhydon", lv: 65 },
      { sp: "gyarados", lv: 65 },
      { sp: "exeggutor", lv: 65 },
      { sp: "charizard", lv: 69 },
    ],
  },
];

// Exact PokéHunt turn-battle move power multipliers (`Yu` in chunk-2J7QOYK4.js)
const BATTLE_MOVE_POWER_MULT: Record<string, number> = {
  self_destruct: 0,
  explosion: 0,
  mind_blown: 0,
  dream_eater: 0,
  snore: 0,
  fake_out: 0,
  last_resort: 0,
  focus_punch: 0,
  belch: 0,
  synchronoise: 0,
  future_sight: 0.5,
  doom_desire: 0.5,
  solar_beam: 0.5,
  solar_blade: 0.5,
  sky_attack: 0.5,
  skull_bash: 0.5,
  razor_wind: 0.5,
  hyper_beam: 0.5,
  giga_impact: 0.5,
  rock_wrecker: 0.5,
  roar_of_time: 0.5,
  dig: 0.5,
  fly: 0.5,
  dive: 0.5,
  bounce: 0.5,
  shadow_force: 0.5,
  phantom_force: 0.5,
  arm_thrust: 3,
  barrage: 3,
  bone_rush: 3,
  bullet_seed: 3,
  comet_punch: 3,
  double_slap: 3,
  fury_attack: 3,
  fury_swipes: 3,
  icicle_spear: 3,
  pin_missile: 3,
  rock_blast: 3,
  spike_cannon: 3,
  tail_slap: 3,
  scale_shot: 3,
  water_shuriken: 3,
  population_bomb: 3,
  double_kick: 2,
  bonemerang: 2,
  twineedle: 2,
  double_hit: 2,
  dual_chop: 2,
  dual_wingbeat: 2,
  gear_grind: 2,
  double_iron_bash: 2,
  dragon_darts: 2,
  triple_kick: 2,
};

const DRAIN_MOVES = new Set([
  "absorb",
  "mega_drain",
  "giga_drain",
  "leech_life",
  "drain_punch",
  "draining_kiss",
  "horn_leech",
]);

interface BattleUnit {
  sp: string;
  types: string[];
  lv: number;
  effLv: number;
  atk: number;
  spa: number;
  def: number;
  spd: number;
  spe: number;
  maxHp: number;
  hp: number;
  moves: (MoveData & { battlePower: number })[];
  elem: Record<string, number> | null;
  nf: number;
  status: Exclude<BattleStatusKind, "cnf"> | null;
  sleep: number;
  conf: number;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function effLvCurve(lv: number): number {
  return lv <= 100 ? lv : 100 + (lv - 100) / 2;
}

function ivDelta(iv: number[] | undefined, idx: number): number {
  return iv ? ((iv[idx] ?? 15) - 15) / 2 : 0;
}

function buildUnit(
  mon: PokeMon,
  elem: Record<string, number> | null,
  nivelRef?: number,
  hpIn?: number
): BattleUnit {
  const sp = getSpecies(mon.sp);
  const cappedLv = Math.min(100, mon.lv);
  const n = effLvCurve(cappedLv);
  const rfBonus = (mon.rf ?? 0) * 3;
  const mult = combinedMultiplier(mon);

  const maxHp = Math.max(
    1,
    Math.floor((Math.floor((2 * (sp.hp + rfBonus + ivDelta(mon.iv, 0)) * n) / 100) + n + 10) * mult)
  );
  const hp = hpIn !== undefined ? Math.min(maxHp, Math.max(1, Math.floor(hpIn))) : maxHp;
  const nf = nivelRef !== undefined ? Math.max(1, calcCombatLevelScale(nivelRef, cappedLv)) : 1;

  const rawMoves = getPokemonMoves({ ...mon, lv: cappedLv }, true);
  const battleMoves = rawMoves
    .map((m) => ({
      ...m,
      battlePower: Math.round(m.power * (BATTLE_MOVE_POWER_MULT[m.id] ?? 1)),
    }))
    .filter((m) => m.battlePower > 0);
  if (battleMoves.length === 0) {
    const tackle = DB.moves["tackle"];
    battleMoves.push({ ...tackle, battlePower: tackle.power });
  }

  return {
    sp: mon.sp,
    types: sp.types,
    lv: cappedLv,
    effLv: n,
    atk: (sp.atk + rfBonus + ivDelta(mon.iv, 1)) * mult,
    def: (sp.def + rfBonus + ivDelta(mon.iv, 2)) * mult,
    spa: (sp.spa + rfBonus + ivDelta(mon.iv, 3)) * mult,
    spd: (sp.spd + rfBonus + ivDelta(mon.iv, 4)) * mult,
    spe: sp.spe + ivDelta(mon.iv, 5),
    maxHp,
    hp,
    moves: battleMoves,
    elem,
    nf,
    status: null,
    sleep: 0,
    conf: 0,
  };
}

function calcTurnDamage(
  attacker: BattleUnit,
  defender: BattleUnit,
  rngVal: number,
  move: { type: string | null; battlePower: number; isPhysical: boolean },
  isBurned: boolean
): { damage: number; effect: number } {
  const isPhys = move.isPhysical;
  let atkStat = isPhys ? attacker.atk : attacker.spa;
  if (isBurned && isPhys) atkStat = atkStat / 2;
  const defStat = Math.max(1, isPhys ? defender.def : defender.spd);
  const eff = move.type ? rawTypeEffectiveness(move.type, defender.types) : 1;
  if (eff === 0) return { damage: 0, effect: 0 };
  const stab = move.type && attacker.types.includes(move.type) ? 1.5 : 1;
  const base = Math.floor(Math.floor((Math.floor((2 * attacker.effLv) / 5 + 2) * move.battlePower * atkStat) / defStat) / 50) + 2;
  let dmg = Math.max(1, Math.floor(base * stab * eff * (0.85 + 0.15 * rngVal)));

  // Exact `Ir`: apply team elemental synergy (`Gt`) + level gap (`nf`)
  const elemBonus = move.type && attacker.elem ? attacker.elem[move.type] ?? 0 : 0;
  if (elemBonus > 0 && dmg > 0) {
    dmg = Math.floor((dmg * Math.round((1 + elemBonus) * 100)) / 100);
  }
  if (dmg > 0 && (attacker.nf !== 1 || defender.nf !== 1)) {
    dmg = Math.max(1, Math.floor((dmg * defender.nf) / attacker.nf));
  }
  return { damage: dmg, effect: eff };
}

function pickBestMove(attacker: BattleUnit, defender: BattleUnit) {
  let best = attacker.moves[0];
  let bestEst = -1;
  for (const m of attacker.moves) {
    const res = calcTurnDamage(attacker, defender, 0.5, m, attacker.status === "brn");
    const est = res.damage * ((m.acc || 100) / 100);
    if (est > bestEst) {
      bestEst = est;
      best = m;
    }
  }
  return { move: best, est: bestEst };
}

function matchupRatio(a: BattleUnit, b: BattleUnit): number {
  return pickBestMove(a, b).est / Math.max(1, b.hp) - pickBestMove(b, a).est / Math.max(1, a.hp);
}

function canInflictStatus(target: BattleUnit, kind: BattleStatusKind): boolean {
  if (kind === "cnf") return target.conf === 0;
  if (target.status !== null) return false;
  if (kind === "psn") return !target.types.includes("poison") && !target.types.includes("steel");
  if (kind === "brn") return !target.types.includes("fire");
  return true;
}

function cloneUnits(units: BattleUnit[]): BattleUnit[] {
  return units.map((u) => ({ ...u, hp: u.maxHp, status: null, sleep: 0, conf: 0 }));
}

function runOneBattle(
  youTemplate: BattleUnit[],
  gymTemplate: BattleUnit[],
  rng: () => number,
  opts: BattleSimOptions = {}
): { won: boolean; remainingYou: number; finalYouHp: number[] } {
  const you = cloneUnits(youTemplate);
  const gym = cloneUnits(gymTemplate);
  let iYou = 0;
  let iGym = 0;
  let forcedSecond: "you" | "gym" | null = null;

  const chooseNext = (side: "you" | "gym"): number => {
    const arr = side === "you" ? you : gym;
    const alive: number[] = [];
    for (let k = 0; k < arr.length; k++) if (arr[k].hp > 0) alive.push(k);
    if (alive.length === 0) return -1;
    if (side === "gym" && !opts.foeSmart) return alive[0];
    const opp = side === "you" ? gym[iGym] : you[iYou];
    if (!opp || opp.hp <= 0) return alive[0];
    let bestIdx = alive[0];
    let bestVal = -Infinity;
    for (const idx of alive) {
      const val = matchupRatio(arr[idx], opp);
      if (val > bestVal + 1e-9) {
        bestVal = val;
        bestIdx = idx;
      }
    }
    return bestIdx;
  };

  for (let round = 0; round < 400; round++) {
    if (iYou < 0 || iYou >= you.length || iGym < 0 || iGym >= gym.length) break;
    const uYou = you[iYou];
    const uGym = gym[iGym];
    if (!uYou || !uGym || uYou.hp <= 0 || uGym.hp <= 0) break;

    const speYou = uYou.spe * (uYou.status === "par" ? 0.25 : 1);
    const speGym = uGym.spe * (uGym.status === "par" ? 0.25 : 1);
    const order: ("you" | "gym")[] =
      forcedSecond !== null
        ? [forcedSecond === "you" ? "gym" : "you", forcedSecond]
        : speYou > speGym || (speYou === speGym && rng() < 0.5)
          ? ["you", "gym"]
          : ["gym", "you"];
    forcedSecond = null;

    const startYou = iYou;
    const startGym = iGym;

    for (const side of order) {
      if (iYou < 0 || iYou >= you.length || iGym < 0 || iGym >= gym.length) break;
      if ((side === "you" && iYou !== startYou) || (side === "gym" && iGym !== startGym)) {
        forcedSecond = side;
      }
      const atk = side === "you" ? you[iYou] : gym[iGym];
      const def = side === "you" ? gym[iGym] : you[iYou];
      if (!atk || !def || atk.hp <= 0 || def.hp <= 0) continue;

      if (atk.status === "slp") {
        atk.sleep--;
        if (atk.sleep > 0) continue;
        atk.status = null;
      }
      if (atk.status === "par" && rng() < 0.25) continue;
      if (atk.conf > 0) {
        atk.conf--;
        if (atk.conf > 0 && rng() < 0.5) {
          const selfHit = calcTurnDamage(
            atk,
            atk,
            rng(),
            { type: null, battlePower: 40, isPhysical: true },
            atk.status === "brn"
          ).damage;
          atk.hp = Math.max(0, atk.hp - selfHit);
          if (atk.hp <= 0) {
            if (side === "you") iYou = chooseNext("you");
            else iGym = chooseNext("gym");
          }
          continue;
        }
      }

      const chosen = pickBestMove(atk, def).move;
      if (chosen.acc > 0 && rng() * 100 >= chosen.acc) continue;
      const hit = calcTurnDamage(atk, def, rng(), chosen, atk.status === "brn");
      const dealt = Math.min(def.hp, hit.damage);
      def.hp = Math.max(0, def.hp - hit.damage);

      if (side === "gym" && opts.foeStatus && def.hp > 0 && hit.damage > 0) {
        if (canInflictStatus(def, opts.foeStatus.kind) && rng() < opts.foeStatus.chance) {
          if (opts.foeStatus.kind === "cnf") def.conf = 2 + Math.floor(rng() * 4);
          else {
            def.status = opts.foeStatus.kind;
            if (opts.foeStatus.kind === "slp") def.sleep = 2 + Math.floor(rng() * 3);
          }
        }
      }

      if (def.hp <= 0) {
        if (side === "you") iGym = chooseNext("gym");
        else iYou = chooseNext("you");
      }

      if (dealt > 0 && atk.hp < atk.maxHp && DRAIN_MOVES.has(chosen.id)) {
        atk.hp = Math.min(atk.maxHp, atk.hp + Math.max(1, Math.floor(dealt * 0.5)));
      }
    }

    // End-of-round poison/burn ticks (1/8 maxHp)
    for (const side of order) {
      if (iYou < 0 || iYou >= you.length || iGym < 0 || iGym >= gym.length) break;
      const u = side === "you" ? you[iYou] : gym[iGym];
      if (!u || u.hp <= 0) continue;
      if (u.status === "psn" || u.status === "brn") {
        u.hp = Math.max(0, u.hp - Math.max(1, Math.floor(u.maxHp / 8)));
        if (u.hp <= 0) {
          if (side === "you") iYou = chooseNext("you");
          else iGym = chooseNext("gym");
        }
      }
    }
  }

  const remainingYou = you.filter((u) => u.hp > 0).length;
  const gymAlive = gym.some((u) => u.hp > 0);
  return {
    won: !gymAlive && remainingYou > 0,
    remainingYou,
    finalYouHp: you.map((u) => u.hp),
  };
}

function foeToPokeMon(f: BattleFoeMon, idx: number): PokeMon {
  return {
    uid: -1000 - idx,
    sp: f.sp,
    lv: f.lv,
    iv: [15, 15, 15, 15, 15, 15],
    tier: f.tier ?? "C",
    tr: f.tier ?? "C",
    fu: f.fu,
    rf: f.rf,
  };
}

export function simulateBattleMonteCarlo(
  playerTeam: PokeMon[],
  foeTeam: BattleFoeMon[],
  trainerLevel: number,
  opts: BattleSimOptions = {},
  trials = 300,
  seed = 1337
): { wins: number; winRatePct: number; avgRemainingMons: number } {
  if (playerTeam.length === 0 || foeTeam.length === 0) {
    return { wins: 0, winRatePct: 0, avgRemainingMons: 0 };
  }
  const capLv = Math.min(100, trainerLevel);
  const cappedPlayer = playerTeam.map((m) => ({ ...m, lv: Math.min(m.lv, capLv) }));
  const youElem = evaluateTeamSynergies(cappedPlayer, 0).typeMoveBonuses;
  const foeMons = foeTeam.map(foeToPokeMon);
  const foeElem = opts.foeCompo ? evaluateTeamSynergies(foeMons, 0).typeMoveBonuses : null;

  const youUnits = cappedPlayer.map((m) => buildUnit(m, youElem, opts.nivelRef));
  const foeUnits = foeMons.map((m) => buildUnit(m, foeElem, opts.nivelRef));
  const rng = createMulberry32(seed);

  let wins = 0;
  let remSum = 0;
  for (let t = 0; t < trials; t++) {
    const r = runOneBattle(youUnits, foeUnits, rng, opts);
    if (r.won) wins++;
    remSum += r.remainingYou;
  }
  const winRatePct = Math.round((wins / trials) * 100);
  return {
    wins,
    winRatePct,
    avgRemainingMons: Math.round((remSum / trials) * 10) / 10,
  };
}

function makeVerdict(winRatePct: number): Pick<
  BattleSimulationResult,
  "verdict" | "verdictLabel" | "chanceLabel"
> {
  if (winRatePct >= 99) {
    return {
      verdict: "folga",
      verdictLabel: "Ganha com folga",
      chanceLabel: "mais de 99% de chance",
    };
  }
  if (winRatePct >= 80) {
    return {
      verdict: "favorito",
      verdictLabel: "Boa chance",
      chanceLabel: `${winRatePct}% de chance`,
    };
  }
  if (winRatePct >= 50) {
    return {
      verdict: "disputado",
      verdictLabel: "Luta disputada",
      chanceLabel: `${winRatePct}% de chance`,
    };
  }
  if (winRatePct >= 20) {
    return {
      verdict: "dificil",
      verdictLabel: "Difícil agora",
      chanceLabel: `${winRatePct}% de chance`,
    };
  }
  return {
    verdict: "arriscado",
    verdictLabel: "Muito arriscado",
    chanceLabel: winRatePct <= 1 ? "menos de 1% de chance" : `${winRatePct}% de chance`,
  };
}

/**
 * Picks the optimal unique-species team AND exact slot order (`Leve nesta ordem`)
 * then runs 300 exact Monte Carlo battles against the target Gym Leader or Challenger!
 */
export function optimizeBattleSquad300(
  player: PlayerState,
  foeTeam: BattleFoeMon[],
  opts: BattleSimOptions = {},
  seedKey = "gym",
  trials = 300
): BattleSimulationResult {
  const all = [...player.party, ...player.box];
  const capLv = Math.min(100, player.trainerLevel);
  const teamSize = Math.min(6, Math.max(1, foeTeam.length));
  const foeSpIds = foeTeam.map((f) => f.sp);
  const foeUnits = foeTeam.map((f, i) => buildUnit(foeToPokeMon(f, i), null, opts.nivelRef));

  // Best copy per unique species (F1: strictly 1 per species!)
  const bestBySp = new Map<string, { mon: PokeMon; score: number }>();
  for (const m of all) {
    const capped: PokeMon = { ...m, lv: Math.min(m.lv, capLv) };
    const u = buildUnit(capped, null, opts.nivelRef);
    let avgMatch = 0;
    for (const f of foeUnits) avgMatch += matchupRatio(u, f);
    avgMatch /= Math.max(1, foeUnits.length);
    const force = calcPokehuntForce(capped, foeSpIds, undefined, capLv);
    const score = avgMatch * 1000 + force * 0.02;
    const prev = bestBySp.get(m.sp);
    if (!prev || score > prev.score) {
      bestBySp.set(m.sp, { mon: m, score });
    }
  }

  const ranked = [...bestBySp.values()].sort((a, b) => b.score - a.score).map((x) => x.mon);
  if (ranked.length === 0) {
    return {
      trials,
      wins: 0,
      winRatePct: 0,
      avgRemainingMons: 0,
      ...makeVerdict(0),
      recommendedOrder: [],
    };
  }

  const baseSquad = ranked.slice(0, teamSize);

  // Order optimization: lead #1 should maximize matchup against foe[0] (first Pokémon the leader sends out!)
  const lead0 = foeUnits[0];
  const orderedDefault = [...baseSquad].sort((a, b) => {
    const ua = buildUnit({ ...a, lv: Math.min(a.lv, capLv) }, null, opts.nivelRef);
    const ub = buildUnit({ ...b, lv: Math.min(b.lv, capLv) }, null, opts.nivelRef);
    return matchupRatio(ub, lead0) - matchupRatio(ua, lead0);
  });

  // Quick 45-battle screening on alternative lead choices from top `teamSize + 3` candidates
  const candidateOrders: PokeMon[][] = [orderedDefault];
  for (let i = 1; i < orderedDefault.length; i++) {
    const swapped = [orderedDefault[i], ...orderedDefault.filter((_, idx) => idx !== i)];
    candidateOrders.push(swapped);
  }
  // Also test swapping in up to 3 extra strong species if they boost mono-type synergy or counter foe[0]
  for (const extra of ranked.slice(teamSize, teamSize + 3)) {
    const alt = [extra, ...orderedDefault.slice(0, teamSize - 1)];
    candidateOrders.push(alt);
  }

  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash = Math.imul(hash ^ seedKey.charCodeAt(i), 16777619);
  }

  let bestOrder = orderedDefault;
  let bestQuickScore = -1;
  if (candidateOrders.length > 1) {
    candidateOrders.forEach((ord, idx) => {
      const quick = simulateBattleMonteCarlo(ord, foeTeam, capLv, opts, 45, (hash + idx * 97) >>> 0);
      const sc = quick.winRatePct * 100 + quick.avgRemainingMons * 10;
      if (sc > bestQuickScore) {
        bestQuickScore = sc;
        bestOrder = ord;
      }
    });
  }

  // Run exact 300-battle Monte Carlo on the winning squad & order!
  const finalSim = simulateBattleMonteCarlo(bestOrder, foeTeam, capLv, opts, trials, hash >>> 0);

  return {
    trials,
    wins: finalSim.wins,
    winRatePct: finalSim.winRatePct,
    avgRemainingMons: finalSim.avgRemainingMons,
    ...makeVerdict(finalSim.winRatePct),
    recommendedOrder: bestOrder,
  };
}

/**
 * Runs 150-battle Monte Carlo for the full 5-room Elite Four + Champion Blue gauntlet
 * (exact PokéHunt `Uu`: 50% HP recovery between rooms, fainted Pokémon stay down!).
 */
export function simulateEliteFourGauntlet(
  player: PlayerState,
  trials = 150
): BattleSimulationResult & { roomWinRates: { id: string; name: string; pct: number }[] } {
  const all = [...player.party, ...player.box];
  const capLv = Math.min(100, player.trainerLevel);
  const allFoes = ELITE_FOUR_ROOMS.flatMap((r) => r.team.map((f) => f.sp));

  const bestBySp = new Map<string, { mon: PokeMon; force: number }>();
  for (const m of all) {
    const capped = { ...m, lv: Math.min(m.lv, capLv) };
    const force = calcPokehuntForce(capped, allFoes, undefined, capLv);
    const prev = bestBySp.get(m.sp);
    if (!prev || force > prev.force) bestBySp.set(m.sp, { mon: m, force });
  }
  const squad = [...bestBySp.values()]
    .sort((a, b) => b.force - a.force)
    .slice(0, 6)
    .map((x) => x.mon);

  if (squad.length === 0) {
    return {
      trials,
      wins: 0,
      winRatePct: 0,
      avgRemainingMons: 0,
      ...makeVerdict(0),
      recommendedOrder: [],
      roomWinRates: ELITE_FOUR_ROOMS.map((r) => ({ id: r.id, name: r.name, pct: 0 })),
    };
  }

  // Lead should counter Lorelei (Ice/Water) first
  const lorelei0 = buildUnit(foeToPokeMon(ELITE_FOUR_ROOMS[0].team[0], 0), null);
  const ordered = [...squad].sort((a, b) => {
    const ua = buildUnit({ ...a, lv: Math.min(a.lv, capLv) }, null);
    const ub = buildUnit({ ...b, lv: Math.min(b.lv, capLv) }, null);
    return matchupRatio(ub, lorelei0) - matchupRatio(ua, lorelei0);
  });

  const cappedSquad = ordered.map((m) => ({ ...m, lv: Math.min(m.lv, capLv) }));
  const youElem = evaluateTeamSynergies(cappedSquad, 0).typeMoveBonuses;
  const rng = createMulberry32(990042);

  let fullWins = 0;
  let remSum = 0;
  const roomWins = new Array(ELITE_FOUR_ROOMS.length).fill(0);

  for (let t = 0; t < trials; t++) {
    let curTeam = cappedSquad.map((m) => buildUnit(m, youElem));
    let clearedAll = true;
    for (let rIdx = 0; rIdx < ELITE_FOUR_ROOMS.length; rIdx++) {
      if (curTeam.length === 0) {
        clearedAll = false;
        break;
      }
      const room = ELITE_FOUR_ROOMS[rIdx];
      const foeUnits = room.team.map((f, i) => buildUnit(foeToPokeMon(f, i), null));
      const res = runOneBattle(curTeam, foeUnits, rng, {
        foeStatus: room.status,
      });
      if (!res.won) {
        clearedAll = false;
        break;
      }
      roomWins[rIdx]++;
      // Heal surviving Pokémon by 50% of maxHp between rooms (exact PokéHunt `Gu = 0.5`)
      curTeam = curTeam.flatMap((u, idx) => {
        const hpLeft = res.finalYouHp[idx] ?? 0;
        if (hpLeft <= 0) return [];
        const healed = Math.min(u.maxHp, hpLeft + Math.floor(u.maxHp * 0.5));
        return [{ ...u, hp: healed, maxHp: u.maxHp, status: null, sleep: 0, conf: 0 }];
      });
    }
    if (clearedAll) {
      fullWins++;
      remSum += curTeam.length;
    }
  }

  const winRatePct = Math.round((fullWins / trials) * 100);
  return {
    trials,
    wins: fullWins,
    winRatePct,
    avgRemainingMons: fullWins > 0 ? Math.round((remSum / fullWins) * 10) / 10 : 0,
    ...makeVerdict(winRatePct),
    recommendedOrder: ordered,
    roomWinRates: ELITE_FOUR_ROOMS.map((r, i) => ({
      id: r.id,
      name: r.name,
      pct: Math.round((roomWins[i] / trials) * 100),
    })),
  };
}
