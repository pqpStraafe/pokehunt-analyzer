import { calcPokehuntForce, getSpecies, rawTypeEffectiveness, tierOf } from "./pokehuntMath";
import type { PlayerState, PokemonTier, PokeMon } from "./types";

// 1. Type of the Day (+25% Pokémon XP): exact 17-day UTC cycle starting 2026-12-23 UTC
const TYPE_OF_DAY_CYCLE = [
  "dragon",
  "grass",
  "psychic",
  "fairy",
  "fighting",
  "ghost",
  "water",
  "flying",
  "steel",
  "ice",
  "rock",
  "fire",
  "ground",
  "electric",
  "bug",
  "normal",
  "poison",
] as const;

const TYPE_EPOCH_UTC = Date.UTC(2026, 11, 23, 0, 0, 0);
const BRT_OFFSET_MS = 3 * 3_600_000;

export interface TypeOfDayInfo {
  type: string;
  nextType: string;
  msUntilNext: number;
  matchingOwned: { mon: PokeMon; name: string; tier: PokemonTier; force: number }[];
}

export function getTypeOfDayInfo(player: PlayerState, nowMs = Date.now()): TypeOfDayInfo {
  // Exact PokéHunt rule ("meia-noite, horário de Brasília" / BRT = UTC-3)
  const dayMs = 86_400_000;
  const brtNow = nowMs - BRT_OFFSET_MS;
  const rawIdx = Math.floor((brtNow - TYPE_EPOCH_UTC) / dayMs);
  const idx = ((rawIdx % TYPE_OF_DAY_CYCLE.length) + TYPE_OF_DAY_CYCLE.length) % TYPE_OF_DAY_CYCLE.length;
  const nextIdx = (idx + 1) % TYPE_OF_DAY_CYCLE.length;
  const type = TYPE_OF_DAY_CYCLE[idx];
  const nextType = TYPE_OF_DAY_CYCLE[nextIdx];

  const msUntilNext = (Math.floor(brtNow / dayMs) + 1) * dayMs - brtNow;

  const all = [...player.party, ...player.box];
  const seenSp = new Set<string>();
  const matchingOwned = all
    .map((mon) => ({ mon, sp: getSpecies(mon.sp) }))
    .filter(({ sp }) => sp.types.includes(type))
    .map(({ mon, sp }) => ({
      mon,
      name: sp.name,
      tier: tierOf(mon),
      force: calcPokehuntForce(mon),
    }))
    .sort((a, b) => b.force - a.force)
    .filter((entry) => {
      if (seenSp.has(entry.mon.sp)) return false;
      seenSp.add(entry.mon.sp);
      return true;
    })
    .slice(0, 6);

  return { type, nextType, msUntilNext, matchingOwned };
}

// 2. Daily Legendary (Lv 50, 20k PG, 00:00 BRT deterministic hash)
const DAILY_LEGENDARIES = ["articuno", "zapdos", "moltres", "mewtwo", "mew"] as const;

const LEGENDARY_HINTS: Record<string, { weakTypes: string[]; note: string }> = {
  articuno: {
    weakTypes: ["rock", "fire", "electric", "steel"],
    note: "Gelo/Voador — Pedra dá 4×! Golem, Rhydon, Omastar, Aerodactyl ou Arcanine derretem rápido.",
  },
  zapdos: {
    weakTypes: ["rock", "ice"],
    note: "Elétrico/Voador — Pedra e Gelo dão 2× e Terra é imune a Elétrico (Rhydon, Golem, Lapras, Jynx).",
  },
  moltres: {
    weakTypes: ["rock", "water", "electric"],
    note: "Fogo/Voador — Pedra dá 4×! Omastar, Golem, Rhydon, Aerodactyl ou Starmie/Vaporeon.",
  },
  mewtwo: {
    weakTypes: ["bug", "ghost", "dark"],
    note: "Psíquico puro — use tanques neutros de alta Força (Snorlax, Alakazam, Tauros) ou Scyther/Gengar rápidos.",
  },
  mew: {
    weakTypes: ["bug", "ghost", "dark"],
    note: "Psíquico puro — mesmas respostas do Mewtwo: Scyther, Gengar, Snorlax, Alakazam ou Tauros.",
  },
};

export interface DailyLegendaryInfo {
  brtDateStr: string;
  speciesId: string;
  name: string;
  types: string[];
  level: number;
  rewardGold: number;
  eligible: boolean;
  eligibilityReason: string;
  hint: string;
  bestCounters: { mon: PokeMon; name: string; tier: PokemonTier; force: number; eff: number }[];
}

function getBrtDateParts(nowMs: number) {
  const brt = new Date(nowMs - 3 * 3600_000);
  const y = brt.getUTCFullYear();
  const m = String(brt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(brt.getUTCDate()).padStart(2, "0");
  return {
    dateStr: `${y}-${m}-${d}`,
    hour: brt.getUTCHours(),
    minute: brt.getUTCMinutes(),
    second: brt.getUTCSeconds(),
  };
}

export function getDailyLegendaryInfo(player: PlayerState, nowMs = Date.now()): DailyLegendaryInfo {
  const { dateStr } = getBrtDateParts(nowMs);
  let h = 0;
  for (let i = 0; i < dateStr.length; i++) {
    h = (Math.imul(h, 31) + dateStr.charCodeAt(i)) >>> 0;
  }
  const speciesId = DAILY_LEGENDARIES[h % DAILY_LEGENDARIES.length];
  const sp = getSpecies(speciesId);
  const hintObj = LEGENDARY_HINTS[speciesId] ?? { weakTypes: [], note: "" };

  const all = [...player.party, ...player.box];
  // PokéHunt Qg(e) checks `party.some(p => p.lv >= 40)`!
  const maxPartyLv = player.party.reduce((m, p) => Math.max(m, p.lv), 0);
  const maxBoxLv = player.box.reduce((m, p) => Math.max(m, p.lv), 0);
  const eligible = player.badges >= 1 && maxPartyLv >= 40;
  const eligibilityReason = eligible
    ? "Liberado! (≥1 Insígnia e Pokémon Nv 40+ no time)"
    : player.badges < 1
      ? "Requer pelo menos 1 Insígnia de Ginásio."
      : maxBoxLv >= 40
        ? `Coloque um Pokémon Nv 40+ no time ativo (você já tem Nv ${maxBoxLv} no PC!).`
        : `Requer 1 Pokémon Nv 40+ no time (seu maior é Nv ${Math.max(maxPartyLv, maxBoxLv)}).`;

  const scored = all
    .map((mon) => {
      const msp = getSpecies(mon.sp);
      const force = calcPokehuntForce(mon.lv > 100 ? { ...mon, lv: 100 } : mon);
      // Daily Legendary uses full GBA duel type chart (4x Rock, 0x Ground immunity!)
      const off = Math.max(0.25, ...msp.types.map((t) => rawTypeEffectiveness(t, sp.types)));
      const defIn = Math.max(0.25, ...sp.types.map((t) => rawTypeEffectiveness(t, msp.types)));
      const edge = Math.sqrt(off / defIn);
      return { mon, name: msp.name, tier: tierOf(mon), force, eff: off, score: force * edge };
    })
    .sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const bestCounters = [];
  for (const s of scored) {
    if (seen.has(s.mon.sp)) continue;
    seen.add(s.mon.sp);
    bestCounters.push({ mon: s.mon, name: s.name, tier: s.tier, force: s.force, eff: s.eff });
    if (bestCounters.length >= 6) break;
  }

  return {
    brtDateStr: dateStr,
    speciesId,
    name: sp.name,
    types: sp.types,
    level: 50,
    rewardGold: 20_000,
    eligible,
    eligibilityReason,
    hint: hintObj.note,
    bestCounters,
  };
}

// 3. Team Rocket Invasion (Daily 20:00-20:30 BRT, 30k PG, 5/6 Poison)
export interface RocketInvasionInfo {
  isOpenNow: boolean;
  statusLabel: string;
  msUntilChange: number;
  rewardGold: number;
  roster: { name: string; lv: number; types: string[] }[];
  bestCounters: { mon: PokeMon; name: string; tier: PokemonTier; force: number }[];
}

export function getRocketInvasionInfo(player: PlayerState, nowMs = Date.now()): RocketInvasionInfo {
  const { hour, minute, second } = getBrtDateParts(nowMs);
  const secOfDay = hour * 3600 + minute * 60 + second;
  const openStart = 20 * 3600;
  const openEnd = 20 * 3600 + 30 * 60;

  let isOpenNow = false;
  let msUntilChange = 0;
  let statusLabel = "";

  if (secOfDay >= openStart && secOfDay < openEnd) {
    isOpenNow = true;
    msUntilChange = (openEnd - secOfDay) * 1000;
    statusLabel = "ABERTA AGORA (20:00–20:30 BRT) — dê ao menos 1 ataque!";
  } else {
    const secsUntil = secOfDay < openStart ? openStart - secOfDay : 86400 - secOfDay + openStart;
    msUntilChange = secsUntil * 1000;
    const h = Math.floor(secsUntil / 3600);
    const m = Math.floor((secsUntil % 3600) / 60);
    statusLabel = `Próxima invasão em ${h}h ${m}min (20:00 BRT)`;
  }

  // 5 of 6 Rocket Pokémon are Poison -> Psychic & Ground get massive bonus
  const all = [...player.party, ...player.box];
  const scored = all
    .map((mon) => {
      const msp = getSpecies(mon.sp);
      const force = calcPokehuntForce(mon);
      const isPsychic = msp.types.includes("psychic");
      const isGround = msp.types.includes("ground");
      const mult = isPsychic ? 1.85 : isGround ? 1.45 : 1.0;
      return { mon, name: msp.name, tier: tierOf(mon), force, score: force * mult };
    })
    .sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const bestCounters = [];
  for (const s of scored) {
    if (seen.has(s.mon.sp)) continue;
    seen.add(s.mon.sp);
    bestCounters.push({ mon: s.mon, name: s.name, tier: s.tier, force: s.force });
    if (bestCounters.length >= 6) break;
  }

  return {
    isOpenNow,
    statusLabel,
    msUntilChange,
    rewardGold: 30_000,
    roster: [
      { name: "Arbok", lv: 55, types: ["poison"] },
      { name: "Weezing", lv: 55, types: ["poison"] },
      { name: "Golbat", lv: 55, types: ["poison", "flying"] },
      { name: "Persian", lv: 56, types: ["normal"] },
      { name: "Muk", lv: 56, types: ["poison"] },
      { name: "Nidoking", lv: 58, types: ["poison", "ground"] },
    ],
    bestCounters,
  };
}

// 4. Seasonal Skins 2026-2027 Schedule (verified from chunk-GI45XKZL.js, 03:00 UTC = 00:00 BRT)
export interface SeasonalSkinWindow {
  id: string;
  name: string;
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
  totalSpecies: number;
  metaSpecies: string[];
  status: "active" | "upcoming" | "ended";
  daysLeftOrUntil: number;
  ownedMetaSpecies: string[];
}

const SEASONAL_SCHEDULE: {
  id: string;
  name: string;
  startIso: string;
  endIso: string;
  totalSpecies: number;
  metaSpecies: string[];
}[] = [
  {
    id: "inverno",
    name: "Noite de Inverno",
    startIso: "2026-12-02T03:00:00Z",
    endIso: "2026-12-26T03:00:00Z",
    totalSpecies: 17,
    metaSpecies: ["dragonite", "golem", "gyarados", "machamp", "scyther", "vaporeon", "venusaur"],
  },
  {
    id: "ano-novo",
    name: "Ano Novo",
    startIso: "2026-12-26T03:00:00Z",
    endIso: "2027-01-10T03:00:00Z",
    totalSpecies: 30,
    metaSpecies: ["aerodactyl", "gengar", "golem", "gyarados", "lapras", "pinsir", "tauros", "vaporeon", "venusaur"],
  },
  {
    id: "praia",
    name: "Dia de Praia",
    startIso: "2027-01-10T03:00:00Z",
    endIso: "2027-02-07T03:00:00Z",
    totalSpecies: 27,
    metaSpecies: ["aerodactyl", "arcanine", "blastoise", "dragonite", "gengar", "gyarados", "jolteon", "lapras", "tauros", "vaporeon"],
  },
  {
    id: "carnaval",
    name: "Carnaval",
    startIso: "2027-02-07T03:00:00Z",
    endIso: "2027-02-21T03:00:00Z",
    totalSpecies: 30,
    metaSpecies: ["aerodactyl", "arcanine", "blastoise", "dragonite", "gengar", "golem", "gyarados", "machamp", "tauros", "venusaur"],
  },
  {
    id: "doces",
    name: "Doceria",
    startIso: "2027-03-15T03:00:00Z",
    endIso: "2027-04-04T03:00:00Z",
    totalSpecies: 49,
    metaSpecies: ["alakazam", "arcanine", "charizard", "dragonite", "gengar", "gyarados", "machamp", "scyther", "tauros"],
  },
  {
    id: "festival",
    name: "Festival de Verão",
    startIso: "2027-06-01T03:00:00Z",
    endIso: "2027-07-01T03:00:00Z",
    totalSpecies: 17,
    metaSpecies: ["dugtrio", "golem", "gyarados", "lapras", "scyther", "tauros", "vaporeon"],
  },
  {
    id: "halloween",
    name: "Halloween",
    startIso: "2027-10-15T03:00:00Z",
    endIso: "2027-11-02T03:00:00Z",
    totalSpecies: 43,
    metaSpecies: ["mewtwo", "mew", "alakazam", "arcanine", "gengar", "gyarados", "machamp", "scyther", "tauros"],
  },
];

export function getSeasonalSkinsSchedule(player: PlayerState, nowMs = Date.now()): SeasonalSkinWindow[] {
  const ownedSpecies = new Set([...player.party, ...player.box].map((m) => m.sp));
  return SEASONAL_SCHEDULE.map((s) => {
    const startMs = Date.parse(s.startIso);
    const endMs = Date.parse(s.endIso);
    const status: SeasonalSkinWindow["status"] =
      nowMs >= startMs && nowMs < endMs ? "active" : nowMs < startMs ? "upcoming" : "ended";
    const daysLeftOrUntil =
      status === "active"
        ? Math.max(0, Math.ceil((endMs - nowMs) / 86_400_000))
        : status === "upcoming"
          ? Math.max(0, Math.ceil((startMs - nowMs) / 86_400_000))
          : 0;
    return {
      ...s,
      startMs,
      endMs,
      status,
      daysLeftOrUntil,
      ownedMetaSpecies: s.metaSpecies.filter((id) => ownedSpecies.has(id)),
    };
  });
}

// 5. Houses & Lv 100 Refine vs Fusion Advisor
export interface EndgameAdvisorSummary {
  houseTargets: { mon: PokeMon; name: string; tier: PokemonTier; reason: string }[];
  refineTargets: {
    mon: PokeMon;
    name: string;
    tier: PokemonTier;
    currentRefine: number;
    nextRefineCandy: number;
    totalToPlus3Candy: number;
  }[];
  houseTable: { rarity: string; sharePct: number; slots: number; odds: string; craft: string }[];
}

export function getEndgameAdvisor(player: PlayerState): EndgameAdvisorSummary {
  const all = [...player.party, ...player.box];

  // Best Pokémon to station in Houses: slow-growth carries or XP/Candy passive mules below trainer cap
  const houseCandidates = all
    .filter((m) => m.lv < Math.min(100, player.trainerLevel))
    .map((m) => {
      const sp = getSpecies(m.sp);
      const t = tierOf(m);
      const isSlow = sp.growth === "slow";
      const isXpOrCandy = sp.passive?.k === "xp" || sp.passive?.k === "doce";
      const tierScore = t === "S" ? 100 : t === "A" ? 60 : t === "B" ? 30 : 0;
      const score = tierScore + (isSlow ? 45 : 0) + (isXpOrCandy ? 55 : 0) + (m.sh ? 40 : 0) + m.lv * 0.5;
      const reason = isXpOrCandy
        ? `Passiva ${sp.passive?.k === "xp" ? "XP" : "Rare Candy"} no banco — upa junto sem entrar em campo`
        : isSlow
          ? `Crescimento Lento (1,25M XP) — economiza horas no banco`
          : `Tier ${t} de alto potencial abaixo do seu teto (Nv ${m.lv}/${player.trainerLevel})`;
      return { mon: m, name: sp.name, tier: t, reason, score };
    })
    .sort((a, b) => b.score - a.score);

  const seenHouse = new Set<string>();
  const houseTargets = [];
  for (const c of houseCandidates) {
    if (seenHouse.has(c.mon.sp)) continue;
    seenHouse.add(c.mon.sp);
    houseTargets.push({ mon: c.mon, name: c.name, tier: c.tier, reason: c.reason });
    if (houseTargets.length >= 5) break;
  }

  // Refine candidates: Tier A/S carries Lv >= 90
  const refineTargets = all
    .filter((m) => m.lv >= 90 && (tierOf(m) === "S" || tierOf(m) === "A"))
    .map((m) => {
      const sp = getSpecies(m.sp);
      const rf = m.rf ?? 0;
      const nextR = rf + 1;
      const nextRefineCandy = 3 * nextR * nextR - 3 * nextR + 1;
      const totalToPlus3Candy = Math.max(0, 27 - rf * rf * rf);
      return {
        mon: m,
        name: sp.name,
        tier: tierOf(m),
        currentRefine: rf,
        nextRefineCandy,
        totalToPlus3Candy,
      };
    })
    .sort((a, b) => b.mon.lv - a.mon.lv || a.currentRefine - b.currentRefine)
    .slice(0, 5);

  return {
    houseTargets,
    refineTargets,
    houseTable: [
      { rarity: "Comum", sharePct: 35, slots: 1, odds: "74,5%", craft: "5 → 1 Incomum" },
      { rarity: "Incomum", sharePct: 50, slots: 1, odds: "20,0%", craft: "5 → 1 Rara" },
      { rarity: "Rara", sharePct: 75, slots: 1, odds: "5,0%", craft: "Máx. craftável" },
      { rarity: "Mítica", sharePct: 100, slots: 1, odds: "0,495% (1/202)", craft: "Só Chave / Mercado" },
      { rarity: "Lendária", sharePct: 100, slots: 2, odds: "0,005% (1/20k)", craft: "Só Chave / Mercado" },
    ],
  };
}
