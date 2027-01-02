// Exact PokéHunt V0.57 Combat, Respawn-Loop, Walk-Step, Map-Learning & Optimizer Core.
// 100% pure local math — zero telemetry, zero external calls, zero automation.

import {
  CROWD_MAP_OBSERVATIONS,
  MEASURED_MAPS,
  type CrowdMapObservation,
} from "../data/measuredMaps";
import { getDayTypes } from "./eventsCalendar";
import {
  DB,
  SPECIES_MAP,
  calcAttackIntervalMs,
  calcCombatLevelScale,
  calcDefMitigation,
  calcHuntHp,
  calcMoveDamage,
  calcTrainerTreeBonuses,
  calcWildAttackIntervalMs,
  calcXpLevelMult,
  effectiveLevelOf,
  evoRoot,
  getLiveEvolutions,
  getPokemonMoves,
  getRequiredBadgeForHunt,
  getSpecies,
  pokehuntTypeMult,
  tierOf,
  xpForPokemonLevel,
} from "./pokehuntMath";
import type {
  HuntData,
  HuntReinforcement,
  MoveData,
  OptimizeGoal,
  PlayerState,
  PokeMon,
  RiskLevel,
  SpeciesData,
  TreePointGain,
} from "./types";

// ===================== EXACT V0.57 CONSTANTS =====================
export const RENASCE_DEFAULT = 67;
const SEM_LUTA = 1.5;
const PASSO_PREMIUM = 0.05;
const PASSO_BASE = 109;
const PASSO_200 = 155.9;
const PARADO = 0.16;
const SORTE_NORMAL = [-1.5, -1.05, -0.75, -0.48, -0.24, 0, 0.24, 0.48, 0.75, 1.05, 1.5];

const LUTA_MAX = 400; // 40.0 s in 0.1 s ticks
const POR_S = 10;

const NIVEL_ALFA = 10;
const ALFA_PROB = 1 / 22;
const VIDA_ALFA = 2.5;
const XP_ALFA = 1 / 22;
const XP_PONTOS = 40;
const SEQUENCIA = 0.1;

const DANO_CACADA = 1.027;
const AREA_PERTO = 0.91;
const CHEFE = { cada: 300, vida: 7 / 1.2, xp: 4, foge: 120 };

const BANDOS_CURVA = 160;
const BANDOS_RASCUNHO = 30;
const BANDOS_FINO = 480;
const FAIXAS = [1.2, 1.5, 1.9];
const DEGRAU = 0.1;
const MARCOS = 13;
const FOLGA: [number, number][] = [
  [0.97, 0.5],
  [1.0, 0.5],
];

// Deterministic PRNG table so candidate teams are ALWAYS compared on identical RNG rolls!
const SORTE = new Float32Array(4096);
{
  let s = 12345;
  for (let i = 0; i < 4096; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    SORTE[i] = s / 4294967296;
  }
}

// ===================== CORE PHYSICAL EQUATIONS =====================

/**
 * Exact 60s respawn loop sigmoid (`volta` in V0.57):
 * Returns `[packsPerHour, emptyLapFraction]`.
 * Naturally reproduces why faster teams on tight loops (e.g. Pokémon Mansion 2F) hit empty spots and earn LESS XP/h!
 */
export function volta(
  n: number,
  vao: number,
  L: number,
  renasce = RENASCE_DEFAULT
): [number, number] {
  const dp = 0.42 * L + 0.65;
  const s = Math.sqrt((n - 1) * dp * dp + 1);
  const folga = n * vao + (n - 1) * L - renasce;
  const vazia = 1 / (1 + Math.exp((folga - 0.7 * s) / (0.4 * s + 0.15)));
  const cheia = vao + L;
  const packsPerHr =
    3600 *
    ((1 - vazia) / cheia +
      vazia / Math.max(cheia + 1.05 * (vao - SEM_LUTA), (renasce + 0.7 * vao) / n));
  return [packsPerHr, vazia];
}

/**
 * Exact tile-quantized trainer walk-speed step (`ritmoDe`):
 * Models 50ms tile rounding so 0%–2% walks ~21% slower near Lv 35–36, snapping to fast step at >=3% (and smoothly ramping far from Lv 35.5).
 */
export function ritmoDe(lv: number, soma: number): number {
  const s = Math.min(0.1, 0.001 + 0.0025 * Math.abs(lv - 35.5));
  const x = (4 * PASSO_200) / ((PASSO_BASE + lv) * soma);
  let t = 0;
  for (let i = 0; i < SORTE_NORMAL.length; i++) {
    t += Math.ceil(x * (1 + 1.2 * SORTE_NORMAL[i] * s) - 1e-9) / 4;
  }
  return (PARADO + ((1 - PARADO) * t) / SORTE_NORMAL.length) * (1 - 0.11 * (soma - 1.09));
}

export function faixaNivel(w: number): [number, number] {
  return [Math.max(1, Math.round(w * 0.85)), Math.max(1, w)];
}

export function vidaCacada(vida: number, huntLv: number): number {
  const mult = 1 + 2.5 * Math.max(0, Math.min(1, (huntLv - 15) / 85));
  return vida * mult;
}

export function nivelDano(meuLv: number, wildLv: number): number {
  return 1 / calcCombatLevelScale(wildLv, meuLv);
}

// Wild evolution form at wild level `lv` (follows HuntDex `formaNoNivel` along Kanto evo chains)
const EVO_CHILDREN = new Map<string, [string, number][]>();
for (const sp of DB.species) {
  const list: [string, number][] = [];
  for (const e of getLiveEvolutions(sp.id)) {
    if (typeof e.level === "number") list.push([e.to, e.level]);
  }
  EVO_CHILDREN.set(sp.id, list);
}

export function formaNoNivel(spId: string, lv: number): string {
  let t = spId;
  for (let i = 0; i < 3; i++) {
    const evs = (EVO_CHILDREN.get(t) ?? []).filter((x) => lv >= x[1]);
    if (!evs.length) break;
    t = evs[evs.length - 1][0];
  }
  for (let i = 0; i < 3; i++) {
    const parent = SPECIES_MAP.get(t)?.from;
    if (!parent || !SPECIES_MAP.has(parent)) break;
    const e = (EVO_CHILDREN.get(parent) ?? []).find((x) => x[0] === t);
    if (!e || lv >= e[1]) break;
    t = parent;
  }
  return t;
}

// Average Kanto species stats evolved to `lv` (`mediaNivel`)
const MEDIA_NIVEL_CACHE = new Map<number, { hp: number; topo: number; iv: number }>();

function mediaNivel(lv: number): { hp: number; topo: number; iv: number } {
  const clamped = Math.max(2, Math.min(100, lv));
  let r = MEDIA_NIVEL_CACHE.get(clamped);
  if (!r) {
    const primeira = (spId: string): string => {
      let t = spId;
      for (let i = 0; i < 3; i++) {
        const evs = (EVO_CHILDREN.get(t) ?? []).filter((x) => clamped >= x[1]);
        if (!evs.length) break;
        t = evs[0][0];
      }
      for (let i = 0; i < 3; i++) {
        const parent = SPECIES_MAP.get(t)?.from;
        if (!parent || !SPECIES_MAP.has(parent)) break;
        const e = (EVO_CHILDREN.get(parent) ?? []).find((x) => x[0] === t);
        if (!e || clamped >= e[1]) break;
        t = parent;
      }
      return t;
    };
    const set = new Set<string>();
    for (const s of DB.species) set.add(primeira(s.id));
    let hp = 0;
    let topo = 0;
    let iv = 0;
    for (const id of set) {
      const s = getSpecies(id);
      hp += s.hp;
      topo += Math.max(s.atk, s.spa);
      iv += calcWildAttackIntervalMs(s.spe);
    }
    r = { hp: hp / set.size, topo: topo / set.size, iv: iv / set.size };
    MEDIA_NIVEL_CACHE.set(clamped, r);
  }
  return r;
}

const SELVAGEM_CACHE = new Map<string, { vida: number; min: number; max: number; intervalo: number }>();

export function selvagemStats(spId: string, lv: number) {
  const key = `${spId}|${lv}`;
  let r = SELVAGEM_CACHE.get(key);
  if (!r) {
    const s = getSpecies(spId);
    const m = mediaNivel(Math.max(2, lv));
    const it = calcWildAttackIntervalMs(s.spe);
    const vidaBase = (Math.floor((2 * m.hp * lv) / 100) + lv + 10) * 6;
    const atk = ((m.topo * lv) / 50 + 4) * 3.2;
    const c = s.hp / m.hp;
    const d = (Math.max(s.atk, s.spa) / m.topo) * (m.iv / it);
    const g = Math.sqrt(Math.max(1e-6, c * d));
    const ataque = Math.max(
      1,
      Math.round(atk * 0.45 * Math.min(1, (lv + 10) / 30) * Math.sqrt(d / g) * (it / m.iv))
    );
    r = {
      vida: Math.max(1, Math.round((vidaBase * Math.min(lv, 45)) / 45 * Math.sqrt(c / g))),
      min: Math.max(1, Math.round(ataque * 0.7)),
      max: ataque,
      intervalo: it,
    };
    SELVAGEM_CACHE.set(key, r);
  }
  return r;
}

// ===================== ZERO-ALLOCATION FAST TEAM BONUS (`bonusRapido`) =====================
const ALL_TYPES = [
  "normal",
  "fire",
  "water",
  "electric",
  "grass",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
] as const;
const TYPE_IDX = new Map<string, number>(ALL_TYPES.map((t, i) => [t, i]));
const NT = ALL_TYPES.length;
const QUAL_IDX: Record<string, number> = { forca: 0, critico: 1, duro: 2, xp: 3, veloz: 4 };

interface FastSpeciesInfo {
  n: number;
  t: number[];
  k: number;
  v: number;
  fam: number;
}

const ROOT_IDX_MAP = new Map<string, number>();
let rootCounter = 0;
const FAST_SP = new Map<string, FastSpeciesInfo>();
DB.species.forEach((s, i) => {
  const r = evoRoot(s.id);
  if (!ROOT_IDX_MAP.has(r)) ROOT_IDX_MAP.set(r, rootCounter++);
  const k = s.passive && s.passive.k in QUAL_IDX ? QUAL_IDX[s.passive.k] : -1;
  FAST_SP.set(s.id, {
    n: i + 1,
    t: [...new Set(s.types)].map((t) => TYPE_IDX.get(t) ?? 0),
    k,
    v: s.passive?.v ?? 0,
    fam: ROOT_IDX_MAP.get(r)!,
  });
});

const BT_FAST = ALL_TYPES.map((t) => {
  const perk = DB.constants.typePerks[t];
  if (!perk || !(perk.k in QUAL_IDX)) return [-1, 0, 0, 0, 0];
  return [QUAL_IDX[perk.k], 0, perk.v[0], perk.v[1], perk.v[2]];
});

const CB_FAST = DB.combos.map((c) => ({
  pct: c.pct,
  distinct: c.distinct,
  need: c.need.map(([t, q]) => [TYPE_IDX.get(t) ?? 0, q] as [number, number]),
  slots: c.need.flatMap(([t, q]) => Array.from({ length: q }, () => TYPE_IDX.get(t) ?? 0)),
}));

const POPCNT = Array.from({ length: 256 }, (_, i) => i.toString(2).replace(/0/g, "").length);
const _cont = new Int32Array(NT);
const _quem = new Int32Array(NT);
const _doBanco = new Float64Array(5);
const _doTipo = new Float64Array(5);
const _visto: FastSpeciesInfo[] = [];

export interface FastTeamBonus {
  forca: number;
  critico: number;
  duro: number;
  xp: number;
  veloz: number;
  combo: number;
  sn: Float64Array;
}

const _R: FastTeamBonus = {
  forca: 0,
  critico: 0,
  duro: 0,
  xp: 0,
  veloz: 0,
  combo: 0,
  sn: new Float64Array(NT),
};

export function bonusRapido(leadSp: string, benchSps: readonly string[], copy = false): FastTeamBonus {
  _cont.fill(0);
  _quem.fill(0);
  _doBanco.fill(0);
  _doTipo.fill(0);
  const n = benchSps.length + 1;
  for (let i = 0; i < n; i++) {
    const f = (_visto[i] = FAST_SP.get(i ? benchSps[i - 1] : leadSp) ?? FAST_SP.get("rattata")!);
    let bit = i;
    for (let j = 0; j < i; j++) {
      if (_visto[j] === f) {
        bit = j;
        break;
      }
    }
    for (let ti = 0; ti < f.t.length; ti++) {
      const t = f.t[ti];
      _cont[t]++;
      _quem[t] |= 1 << bit;
    }
    if (i > 0 && f.k >= 0) {
      let maxPrev = 0;
      for (let j = 1; j < i; j++) {
        const g = _visto[j];
        if (g.k === f.k && g.fam === f.fam && g.v > maxPrev) maxPrev = g.v;
      }
      if (f.v > maxPrev) _doBanco[f.k] += f.v - maxPrev;
    }
  }
  for (let t = 0; t < NT; t++) {
    const c = _cont[t];
    const g = c >= 6 ? 3 : c >= 4 ? 2 : c >= 2 ? 1 : 0;
    _R.sn[t] = g * 0.05;
    if (g && BT_FAST[t][0] >= 0) _doTipo[BT_FAST[t][0]] += BT_FAST[t][g + 1];
  }
  let pct = 0;
  for (let ci = 0; ci < CB_FAST.length; ci++) {
    const c = CB_FAST[ci];
    let ok = true;
    if (!c.distinct) {
      for (let ni = 0; ni < c.need.length; ni++) {
        const [t, q] = c.need[ni];
        if (POPCNT[_quem[t]] < q) {
          ok = false;
          break;
        }
      }
    } else {
      const lim = 1 << c.slots.length;
      for (let s = 1; ok && s < lim; s++) {
        let u = 0;
        for (let i = 0; i < c.slots.length; i++) if ((s >> i) & 1) u |= _quem[c.slots[i]];
        if (POPCNT[u] < POPCNT[s]) ok = false;
      }
    }
    if (ok) pct += c.pct;
  }
  _R.combo = Math.min(DB.constants.comboCap, pct) / 100;
  const eu = _visto[0];
  const soma = (k: number) =>
    (eu.k === k ? eu.v / 100 : 0) +
    Math.min(0.1, (_doBanco[k] * 0.5) / 100) +
    Math.min(0.15, _doTipo[k] / 100);
  _R.forca = soma(0);
  _R.critico = soma(1);
  _R.duro = soma(2);
  _R.xp = soma(3);
  _R.veloz = soma(4);
  if (!copy) return _R;
  return {
    forca: _R.forca,
    critico: _R.critico,
    duro: _R.duro,
    xp: _R.xp,
    veloz: _R.veloz,
    combo: _R.combo,
    sn: new Float64Array(_R.sn),
  };
}

// ===================== DETERMINISTIC HIT-BY-HIT SIMULATOR =====================

export interface WildCell {
  sp: string;
  L: number;
  p: number;
  vida: number;
  atk: number;
  intervalo: number;
  t: string[];
}

export interface BossCell {
  sp: string;
  L: number;
  p: number;
  vida: number;
  t: string[];
}

export interface FightPrep {
  n: number;
  nc: number;
  t: number; // attack interval ms
  moves: MoveData[];
  ids: string[];
  alcance: number[];
  espera: number[]; // cooldown ms
  critico: number[];
  tipo: number[];
  dano: Float64Array;
  media: Float64Array;
  vida: Float64Array;
  sorteia: Int32Array;
  chefes: { p: number; vida: number; dano: number[] }[];
}

export function preparaLuta(
  mon: PokeMon,
  celas: WildCell[],
  chefes: BossCell[],
  trainerLevel?: number
): FightPrep {
  const effMon = trainerLevel != null && mon.lv > trainerLevel ? { ...mon, lv: trainerLevel } : mon;
  const rawMoves = getPokemonMoves(effMon, false);
  // Ensure tackle is index 0, remaining moves are indices 1..n-1 (exact HuntDex layout!)
  const tackle = rawMoves.find((m) => m.id === "tackle") ?? DB.moves["tackle"];
  const others = rawMoves.filter((m) => m.id !== "tackle").slice(0, 5);
  const moves = [tackle, ...others];
  const n = moves.length;
  const nc = celas.length;
  const t = calcAttackIntervalMs(effMon);
  const dano = new Float64Array(n * nc);
  const media = new Float64Array(n);
  const sorteia = new Int32Array(1024);
  const total = celas.reduce((s, c) => s + c.p, 0) || 1;
  const nivel = celas.map((c) => nivelDano(effMon.lv, c.L) * DANO_CACADA);

  for (let u = 0; u < n; u++) {
    const mv = moves[u];
    for (let c = 0; c < nc; c++) {
      const v = calcMoveDamage(effMon, mv, celas[c].t, 0, trainerLevel) * nivel[c];
      dano[u * nc + c] = v;
      media[u] += (v * celas[c].p) / total;
    }
  }

  let c = 0;
  let ate = celas[0]?.p ?? 1;
  for (let i = 0; i < 1024; i++) {
    while (c < nc - 1 && ((i + 0.5) / 1024) * total > ate) ate += celas[++c].p;
    sorteia[i] = c;
  }

  const espera = moves.map((g) => {
    if (g.id === "tackle") return 0;
    const baseCd = g.targets === 1 ? 2 : g.targets === 8 ? 12 : 3;
    return Math.round(baseCd + g.power / 40) * 1000;
  });
  return {
    n,
    nc,
    t,
    moves,
    ids: moves.map((g) => g.id),
    alcance: moves.map((g) => g.targets),
    espera,
    critico: moves.map((g) => (g.highCrit ? 0.25 : 0.125)),
    tipo: moves.map((g) => TYPE_IDX.get(g.type) ?? 0),
    dano,
    media,
    vida: Float64Array.from(celas, (x) => x.vida),
    sorteia,
    chefes: chefes.map((ch) => ({
      p: ch.p,
      vida: ch.vida,
      dano: moves.map(
        (g) => calcMoveDamage(effMon, g, ch.t, 0, trainerLevel) * nivelDano(effMon.lv, ch.L) * DANO_CACADA
      ),
    })),
  };
}

export function ordemBase(q: FightPrep, bando: number): number[] {
  const idxs: number[] = [];
  for (let i = 1; i < q.n; i++) idxs.push(i);
  const um = idxs.filter((u) => q.alcance[u] === 1).sort((a, b) => q.media[b] - q.media[a]);
  const soma = (u: number) => q.media[u] * Math.min(q.alcance[u], bando);
  const area = idxs.filter((u) => q.alcance[u] > 1).sort((a, b) => soma(b) - soma(a));
  if (bando < 1.5 || !area.length) return [...idxs].sort((a, b) => q.media[b] - q.media[a]);
  return [...um.slice(0, 1).map((u) => u + 100), ...area, ...um.slice(1)];
}

export const SIM_EXPO = { s: 0 };
const _hp = new Float64Array(16);
const _qual = new Int32Array(16);
const _pronto = new Float64Array(8);
const _MU = new Float64Array(8);

export function simulaLuta(
  q: FightPrep,
  pk: readonly [number, number],
  mult: number | readonly number[],
  bandos: number,
  opc: { ordem?: number[]; area?: number; vao?: number; crit?: number; partes?: Float64Array | null } = {},
  escala = 1
): number {
  const ordem = opc.ordem ?? ordemBase(q, (pk[0] + pk[1]) / 2);
  const area = opc.area ?? 0.67;
  const vao = opc.vao ?? 8;
  const crit = opc.crit ?? 0;
  const partes = opc.partes ?? null;
  const { n, nc, t, alcance, espera, critico, tipo, dano, vida: V, sorteia } = q;
  const no = ordem.length;
  let agora = 0;
  let luta = 0;
  let mortos = 0;
  let expo = 0;
  _pronto.fill(0);
  for (let i = 0; i < n; i++) _MU[i] = typeof mult === "number" ? mult : mult[i];

  const span = Math.max(1, pk[1] - pk[0] + 1);
  for (let b = 0; b < bandos; b++) {
    let vivos = pk[0] + (b % span);
    let cheio = 0;
    const ini = agora;
    for (let i = 0; i < vivos; i++) {
      const k = (_qual[i] = sorteia[(SORTE[(b * 13 + i * 5) & 4095] * 1024) | 0]);
      const isAlpha = SORTE[(b * 29 + i * 7 + 2048) & 4095] < ALFA_PROB;
      const hVal = (V[k] * (isAlpha ? VIDA_ALFA : 1)) / escala;
      _hp[i] = hVal;
      cheio += hVal;
    }
    let ult = agora;
    for (let g = 0; vivos > 0 && g < 400; g++) {
      let u = 0;
      for (let o = 0; o < no; o++) {
        const x = ordem[o];
        const i = x >= 100 ? x - 100 : x;
        if (_pronto[i] <= agora && (x < 100 || vivos === 1)) {
          u = i;
          break;
        }
      }
      _pronto[u] = agora + espera[u];
      const f = _MU[u] * (SORTE[(b * 17 + g * 11 + 777) & 4095] < critico[u] + crit ? 2 : 1);
      const baseOff = u * nc;
      const pega = g ? AREA_PERTO : area;
      let k = alcance[u];
      for (let i = 0; i < vivos && k > 0; i++) {
        if (i && SORTE[(b * 19 + g * 23 + i * 31 + 1500) & 4095] >= pega) continue;
        k--;
        const v = dano[baseOff + _qual[i]] * f;
        if (partes) partes[tipo[u]] += Math.min(v, _hp[i]);
        _hp[i] -= v;
      }
      let j = 0;
      for (let i = 0; i < vivos; i++) {
        if (_hp[i] > 0) {
          _hp[j] = _hp[i];
          _qual[j++] = _qual[i];
        }
      }
      mortos += vivos - j;
      vivos = j;
      ult = agora;
      agora += t;
      expo += j * t;
    }
    if (vivos > 0) {
      let falta = 0;
      for (let i = 0; i < vivos; i++) falta += _hp[i];
      if (partes) partes.fill(0);
      if (!(falta < cheio)) {
        SIM_EXPO.s = 1e9;
        return 1e9;
      }
      return simulaLuta(
        q,
        pk,
        mult,
        bandos,
        { ...opc, ordem },
        (escala * 1.5 * cheio) / (cheio - falta)
      );
    }
    luta += ult - ini;
    agora = ult + vao * 1000;
  }
  SIM_EXPO.s = (expo * escala) / 1000 / bandos;
  return (luta * escala) / 1000 / Math.max(1, mortos);
}

export function lutaChefe(
  q: FightPrep,
  mult: number | readonly number[],
  ordem: readonly number[],
  crit = 0
): { s: number; vence: number } {
  const { t, espera, critico } = q;
  const no = ordem.length;
  const fim = CHEFE.foge * 1000;
  const um = typeof mult === "number";
  let outS = 0;
  let outV = 0;
  for (let ci = 0; ci < q.chefes.length; ci++) {
    const c = q.chefes[ci];
    let vida = c.vida;
    let agora = 0;
    let s = fim;
    _pronto.fill(0);
    while (agora < fim) {
      let u = 0;
      for (let o = 0; o < no; o++) {
        const i = ordem[o] % 100;
        if (_pronto[i] <= agora) {
          u = i;
          break;
        }
      }
      const v = c.dano[u] * (um ? mult : mult[u]) * (1 + critico[u] + crit);
      if (v >= vida) {
        s = Math.min(fim, agora + (vida / v + 0.5) * t);
        break;
      }
      vida -= v;
      _pronto[u] = agora + espera[u];
      agora += t;
    }
    outS += (c.p * s) / 1000;
    if (s < fim) outV += c.p;
  }
  return { s: outS, vence: outV };
}

export function melhorOrdem(
  q: FightPrep,
  pk: readonly [number, number],
  mult: number | readonly number[],
  opc: { ordem?: number[]; area?: number; vao?: number; crit?: number } = {},
  bandos = 240
): number[] {
  const geral = ordemBase(q, (pk[0] + pk[1]) / 2);
  const tempo = (o: number[]) => simulaLuta(q, pk, mult, bandos, { ...opc, ordem: o });
  let ordem = opc.ordem ? [...opc.ordem] : [...geral];
  let top = tempo(ordem);
  if (opc.ordem) {
    const v = tempo(geral);
    if (v < top) {
      top = v;
      ordem = [...geral];
    }
  }
  if (geral[0] >= 100) {
    const fim = [...geral.slice(1), geral[0] - 100];
    const v = tempo(fim);
    if (v < top) {
      top = v;
      ordem = fim;
    }
  }
  for (let voltaIdx = 0; voltaIdx < 3; voltaIdx++) {
    let novo: number[] | null = null;
    const ve = (o: number[]) => {
      const v = tempo(o);
      if (v < top - Math.max(0.004, top * 0.012)) {
        top = v;
        novo = o;
      }
    };
    for (let a = 0; a < ordem.length; a++) {
      if (pk[1] > 1 && q.alcance[ordem[a] % 100] === 1) {
        const o = [...ordem];
        o[a] = o[a] >= 100 ? o[a] - 100 : o[a] + 100;
        ve(o);
      }
      for (let b = a + 1; b < ordem.length; b++) {
        const o = [...ordem];
        [o[a], o[b]] = [o[b], o[a]];
        ve(o);
      }
    }
    if (!novo) break;
    ordem = novo;
  }
  return ordem;
}

// ===================== HUNT PHYSICS + 23 MEASURED/CROWD MAPS =====================

type GeoEntry = [number, number, number | undefined, number?]; // [n, vao, renasce, peso]

export interface CompiledHunt {
  hunt: HuntData;
  id: string;
  lv: number;
  w: number;
  pk: [number, number];
  xp: number;
  bando: number;
  niveis: [number, number];
  celas: WildCell[];
  chefes: BossCell[];
  chefe: number;
  alvos: { sp: string; p: number; t: string[] }[];
  vao: number;
  area: number;
  pontos: number;
  geo: GeoEntry[];
  giro: ({ taxa: Float64Array; vazia: Float64Array } | undefined)[];
  fator: number;
  fonte: "measured" | "crowd" | "table" | "media";
  crowdSessions: number;
  crowdMinutes: number;
  extra: number;
  weakTypes: string[];
}

const MEDIDAS_GEO: GeoEntry[] = Object.values(MEASURED_MAPS).map((m) => [m.n, m.vao, m.volta]);
const MEDIA_VAO = MEDIDAS_GEO.reduce((s, m) => s + m[1], 0) / Math.max(1, MEDIDAS_GEO.length);
const AREA_MEDIA =
  Object.values(MEASURED_MAPS).reduce((s, m) => s + m.area, 0) /
  Math.max(1, Object.values(MEASURED_MAPS).length);
const PACK_CHANGED_IN_V057 = new Set([
  "bonelord-hunt",
  "scarab-hunt",
  "swampling-hunt-folhas",
  "yalahar-elf-hunt",
  "mutated-human-hunt",
  "green-djinn-hunt-folhas",
  "dark-cathedral-hunt",
  "amazon-hunt-folhas",
  "gloom-ghost-wolf-hunt",
  "orc-hunt-nevoa",
  "blue-djinn-hunt-noite",
  "minotaur-hunt-nevoa",
  "tortoise-hunt-aurora",
]);
const LN_VAO =
  MEDIDAS_GEO.reduce((s, m) => s + Math.log(m[1]), 0) / Math.max(1, MEDIDAS_GEO.length);
const BANDOS_MAPA: [number, number][] = [
  [5, 3.5],
  [6, 2],
  [7, 0.45],
  [8, 1.4],
  [9, 2.2],
  [10, 2.8],
  [11, 3.4],
  [12, 4],
  [13, 4.6],
  [14, 5.2],
];
const NIVEL_MEDIDO = 35.5;

const passoNivel = (lv: number, beta: number) => Math.exp((beta * (lv - NIVEL_MEDIDO)) / 10);
const incerteza = (min: number) => 0.02 ** 2 + (0.04 ** 2 * 5) / min + (min < 5 ? 0.06 ** 2 : 0);

const DA_MEDIA_GIRO: ({ taxa: Float64Array; vazia: Float64Array } | undefined)[] = [];

function tabelaGiro(h: CompiledHunt, r: number): { taxa: Float64Array; vazia: Float64Array } {
  const isMedia = h.geo === MEDIDAS_GEO;
  const guarda = isMedia ? DA_MEDIA_GIRO : h.giro;
  if (guarda[r]) {
    h.giro[r] = guarda[r];
    return guarda[r]!;
  }
  const taxa = new Float64Array(LUTA_MAX + 2);
  const vazia = new Float64Array(LUTA_MAX + 2);
  const geo = h.geo;
  let total = 0;
  for (let gi = 0; gi < geo.length; gi++) total += geo[gi][3] ?? 1;
  for (let i = 0; i < taxa.length; i++) {
    const L = i / POR_S;
    let tSum = 0;
    let vSum = 0;
    for (let gi = 0; gi < geo.length; gi++) {
      const [n, v, ren, peso = 1] = geo[gi];
      const [tx, vz] = volta(n, (v * r) / 100, L, ren ?? RENASCE_DEFAULT);
      tSum += (tx * peso) / total;
      vSum += (vz * peso) / total;
    }
    taxa[i] = tSum;
    vazia[i] = vSum;
  }
  const entry = { taxa, vazia };
  h.giro[r] = entry;
  guarda[r] = entry;
  return entry;
}

function noGiro(h: CompiledHunt, L: number, ritmo: number, k: "taxa" | "vazia" = "taxa"): number {
  let x = L * POR_S;
  const f = x > LUTA_MAX ? (h.vao + LUTA_MAX / POR_S) / (h.vao + L) : 1;
  if (!(x < LUTA_MAX)) x = LUTA_MAX;
  const i = x | 0;
  x -= i;
  const a = (h.giro[ritmo] ?? tabelaGiro(h, ritmo))[k];
  return (a[i] * (1 - x) + a[i + 1] * x) * f;
}

function compileHunt(h: HuntData): CompiledHunt {
  const w = h.wildMaxLv ?? Math.max(1, h.calcLv + (h.nvOffset ?? 0));
  const [de, ate] = faixaNivel(w);
  const fixedSet = new Set(h.fixedSpawns ?? []);
  const forma = (s: string, L: number) => (fixedSet.has(s) ? s : formaNoNivel(s, L));
  const junta = new Map<string, WildCell>();
  const soma = h.spawns.reduce((s, x) => s + x.weight, 0) || 1;
  const cada = 1 / soma / (ate - de + 1);
  const vMult = h.wildHpMult ?? 1;
  const aMult = h.wildDmgMult ?? 0.08;

  for (const spItem of h.spawns) {
    for (let L = de; L <= ate; L++) {
      const sp = forma(spItem.sp, L);
      const k = `${sp}|${L}`;
      const existing = junta.get(k);
      if (existing) {
        existing.p += spItem.weight * cada;
        continue;
      }
      const ws = selvagemStats(sp, L);
      junta.set(k, {
        sp,
        L,
        p: spItem.weight * cada,
        vida: vidaCacada(ws.vida * vMult, h.calcLv),
        atk: ((ws.min + ws.max) / 2) * aMult,
        intervalo: ws.intervalo,
        t: getSpecies(sp).types,
      });
    }
  }
  const celas = [...junta.values()];
  const alvosMap = new Map<string, { sp: string; p: number; t: string[] }>();
  for (const c of celas) {
    const a = alvosMap.get(c.sp);
    if (a) a.p += c.p;
    else alvosMap.set(c.sp, { sp: c.sp, p: c.p, t: c.t });
  }
  const alvos = [...alvosMap.values()];

  const lc = Math.min(100, h.calcLv + 2);
  const cm = new Map<string, BossCell>();
  if (h.calcLv >= NIVEL_ALFA) {
    for (const spItem of h.spawns) {
      const sp = forma(spItem.sp, lc);
      const existing = cm.get(sp);
      if (existing) {
        existing.p += spItem.weight / soma;
      } else {
        cm.set(sp, {
          sp,
          L: lc,
          p: spItem.weight / soma,
          t: getSpecies(sp).types,
          vida: vidaCacada(selvagemStats(sp, lc).vida * vMult, h.calcLv) * CHEFE.vida,
        });
      }
    }
  }

  const weakTypes: string[] = [];
  for (const atkType of ALL_TYPES) {
    let wMult = 0;
    for (const a of alvos) wMult += pokehuntTypeMult(atkType, a.t) * a.p;
    if (wMult >= 1.65) weakTypes.push(atkType);
  }

  const mapa = MEASURED_MAPS[h.id];
  const pk: [number, number] = h.juntos ?? [3, 4];
  const um = pk[1] === 1;
  const maxBenchK = h.bench?.kills ? Math.max(...h.bench.kills) : 600;
  const fonte: CompiledHunt["fonte"] = mapa ? "measured" : um ? "table" : "media";
  const vao = mapa?.vao ?? (um ? 3600 / Math.max(100, maxBenchK) / ritmoDe(h.calcLv, 1) : MEDIA_VAO);
  const xp =
    h.xpPerKill ??
    (h.bench?.xp?.[1] && h.bench?.kills?.[1] ? h.bench.xp[1] / h.bench.kills[1] : Math.max(1, h.calcLv * 2));

  return {
    hunt: h,
    id: h.id,
    lv: h.calcLv,
    w,
    pk,
    xp,
    bando: (pk[0] + pk[1]) / 2,
    niveis: [de, ate],
    celas,
    chefes: [...cm.values()],
    chefe: cm.size ? 1 / CHEFE.cada : 0,
    alvos,
    vao,
    area: PACK_CHANGED_IN_V057.has(h.id) ? AREA_MEDIA : mapa?.area ?? AREA_MEDIA,
    pontos: mapa?.visto ? mapa.n : 0,
    geo: mapa ? [[mapa.n, mapa.vao, mapa.volta]] : um ? [[99, vao, undefined]] : MEDIDAS_GEO,
    giro: [],
    fator: 1,
    fonte,
    crowdSessions: 0,
    crowdMinutes: 0,
    extra: 1 + (h.calcLv >= NIVEL_ALFA ? XP_ALFA : 0),
    weakTypes,
  };
}

// Build compiled hunt table + learn the 8 extra endgame maps from `CROWD_MAP_OBSERVATIONS` (`mapas.txt`)!
const COMPILED_HUNTS: CompiledHunt[] = DB.hunts.map(compileHunt);
export const COMPILED_HUNT_MAP = new Map<string, CompiledHunt>(COMPILED_HUNTS.map((h) => [h.id, h]));
const DE_FABRICA_MAP = new Map<string, { vao: number; geo: GeoEntry[]; fonte: CompiledHunt["fonte"] }>(
  COMPILED_HUNTS.map((h) => [h.id, { vao: h.vao, geo: h.geo, fonte: h.fonte }])
);

let PASSO_APRENDIDO = 0;
const PASSOS_CACHE = new Map<string, Int32Array>();

function ritmoDoMapa(geo: GeoEntry[], o: CrowdMapObservation, beta: number): number {
  let t = 0;
  let w = 0;
  const p = o.passo * passoNivel(o.lv, beta);
  for (let i = 0; i < geo.length; i++) {
    const [n, v, ren, peso = 1] = geo[i];
    t += peso * volta(n, v * p, o.L, ren ?? RENASCE_DEFAULT)[0];
    w += peso;
  }
  return 3600 / (3600 / ((t / w) * o.bando) + o.chefe);
}

function ajustaMapa(
  h: CompiledHunt,
  obs: CrowdMapObservation[],
  beta: number
): { geo: GeoEntry[]; vao: number; custo: number } {
  const f = DE_FABRICA_MAP.get(h.id)!;
  const certo = f.fonte !== "media";
  const dp = f.fonte === "measured" ? 0.04 : certo ? 0.15 : 0.2;
  const centro = certo ? Math.log(f.vao) : LN_VAO;
  const jeitos: [number, number | undefined, number][] = certo
    ? [[f.geo[0][0], f.geo[0][2], 0]]
    : BANDOS_MAPA.flatMap(([n, c]) => [
        [n, 60, c] as [number, number, number],
        [n, 67, c] as [number, number, number],
      ]);

  const achados = jeitos.map(([n, ren, custo]) => {
    const ve = (z: number) => {
      let c = custo + (z * z) / 2;
      const geo: GeoEntry[] = [[n, Math.exp(centro + z * dp), ren]];
      for (let oi = 0; oi < obs.length; oi++) {
        const o = obs[oi];
        c += Math.log(o.abates / ritmoDoMapa(geo, o, beta)) ** 2 / incerteza(o.min) / 2;
      }
      return c;
    };
    let z = 0;
    let c = ve(0);
    for (let passo = 0.5; passo > 0.02; passo /= 4) {
      for (const lado of [-1, 1]) {
        for (let i = 0; i < 12; i++) {
          const x = ve(z + lado * passo);
          if (x >= c) break;
          z += lado * passo;
          c = x;
        }
      }
    }
    return { n, ren, v: Math.exp(centro + z * dp), c };
  });

  const m = Math.min(...achados.map((a) => a.c));
  const bons: GeoEntry[] = achados
    .map((a) => [a.n, a.v, a.ren, Math.exp(m - a.c)] as GeoEntry)
    .filter((a) => (a[3] ?? 0) > 0.02);
  let wSum = 0;
  let vSum = 0;
  for (const g of bons) {
    wSum += g[3] ?? 1;
    vSum += g[1] * (g[3] ?? 1);
  }
  return { geo: bons, vao: vSum / Math.max(1e-9, wSum), custo: m };
}

let CONTRA_CACHE = new Map<string, ContraResult>();
let RASCUNHO_CACHE = new Map<string, RascunhoResult>();

export function applyMapObservations(extraObs: CrowdMapObservation[] = []): void {
  const allObs = [...CROWD_MAP_OBSERVATIONS, ...extraObs];
  const por = new Map<string, CrowdMapObservation[]>();
  for (const o of allObs) {
    if (!COMPILED_HUNT_MAP.has(o.h) || !(o.abates > 0) || !(o.min > 0)) continue;
    let list = por.get(o.h);
    if (!list) {
      list = [];
      por.set(o.h, list);
    }
    list.push(o);
  }

  const conta = (beta: number) => {
    let c = (beta / 0.04) ** 2 / 2;
    const r = new Map<string, { geo: GeoEntry[]; vao: number; custo: number }>();
    for (const [id, l] of por) {
      const a = ajustaMapa(COMPILED_HUNT_MAP.get(id)!, l, beta);
      c += a.custo;
      r.set(id, a);
    }
    return { beta, c, r };
  };

  let top = conta(0);
  if (allObs.some((o) => Math.abs(o.lv - NIVEL_MEDIDO) >= 3)) {
    for (let passo = 0.04; passo > 0.003; passo /= 2.5) {
      for (const lado of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const x = conta(top.beta + lado * passo);
          if (x.c >= top.c) break;
          top = x;
        }
      }
    }
  }
  PASSO_APRENDIDO = top.beta;
  PASSOS_CACHE.clear();

  for (const h of COMPILED_HUNTS) {
    const l = por.get(h.id);
    const f = DE_FABRICA_MAP.get(h.id)!;
    const a = top.r.get(h.id);
    if (l && a) {
      const T = l.reduce((s, o) => s + o.min, 0);
      h.vao = a.vao;
      h.geo = a.geo;
      h.fator = Math.exp(
        l.reduce((s, o) => s + o.min * Math.log(o.abates / ritmoDoMapa(a.geo, o, top.beta)), 0) /
          (T + 5)
      );
      if (f.fonte === "media") h.fonte = "crowd";
      h.crowdSessions = l.length;
      h.crowdMinutes = Math.round(T);
      h.pontos = Math.round(
        a.geo.reduce((s, g) => s + g[0] * (g[3] ?? 1), 0) /
          Math.max(1e-9, a.geo.reduce((s, g) => s + (g[3] ?? 1), 0))
      );
    } else {
      h.vao = f.vao;
      h.geo = f.geo;
      h.fator = 1;
      h.fonte = f.fonte;
      h.crowdSessions = 0;
      h.crowdMinutes = 0;
    }
    h.giro = [];
  }
  CONTRA_CACHE.clear();
  RASCUNHO_CACHE.clear();
}

// Initialize immediately with all 32 real crowd-measured V0.57 sessions (8 endgame maps + 15 direct maps = 23 measured maps!)
applyMapObservations([]);

export function getCompiledHunt(hunt: HuntData): CompiledHunt {
  const cached = COMPILED_HUNT_MAP.get(hunt.id);
  if (cached && cached.hunt === hunt) return cached;
  // Live hunt override (custom spawns from S2C 42 hunt-catalog): compile dynamically preserving learned map geometry!
  const dyn = compileHunt(hunt);
  if (cached) {
    dyn.vao = cached.vao;
    dyn.geo = cached.geo;
    dyn.fator = cached.fator;
    dyn.fonte = cached.fonte;
    dyn.area = cached.area;
    dyn.pontos = cached.pontos;
    dyn.crowdSessions = cached.crowdSessions;
    dyn.crowdMinutes = cached.crowdMinutes;
  }
  return dyn;
}

export function isMapMeasuredOrCrowd(huntId: string): boolean {
  const h = COMPILED_HUNT_MAP.get(huntId);
  return Boolean(h && (h.fonte === "measured" || h.fonte === "crowd"));
}

export function getPassoAprendido(): number {
  return PASSO_APRENDIDO;
}

// ===================== PER-MON vs HUNT CURVE & EXACT EVALUATION =====================

interface ExactFightMemo {
  luta: number;
  expo: number;
  ordem: number[];
  soma: number;
  cs: number;
  cv: number;
}

interface ContraResult {
  q: FightPrep;
  ordens: number[][];
  curva: Float64Array;
  expo: Float64Array;
  chefeS: Float64Array;
  chefeV: Float64Array;
  tipos: [number, number][];
  exatos: Map<string, ExactFightMemo>;
  bate: number;
  golpe5: number;
  vida: number;
}

interface RascunhoResult {
  reta: number;
  cs: number;
  cv: number;
  exp1: number;
  bate: number;
  golpe5: number;
  vida: number;
}

function chaveMon(m: PokeMon, trainerLv?: number): string {
  const lv = effectiveLevelOf(m, trainerLv);
  return `${m.sp}|${lv}|${tierOf(m)}|${m.fu ?? 0}|${m.sh ? 1 : 0}|${m.sk || m.ms ? 1 : 0}|${m.rf ?? 0}|${
    m.iv ? m.iv.join(".") : ""
  }|${m.gb ? m.gb.join("+") : ""}|${m.gk ? m.gk.join("+") : ""}`;
}

function ladoDe(spId: string): "physical" | "special" {
  const s = getSpecies(spId);
  return s.spa > s.atk ? "special" : "physical";
}

function perigo(m: PokeMon, h: CompiledHunt, trainerLv?: number) {
  let bate = 0;
  let golpe5 = 0;
  const effLv = effectiveLevelOf(m, trainerLv);
  const defPhys = 1 - calcDefMitigation(m, trainerLv, "physical");
  const defSpec = 1 - calcDefMitigation(m, trainerLv, "special");
  const myTypes = getSpecies(m.sp).types;

  for (let i = 0; i < h.celas.length; i++) {
    const a = h.celas[i];
    const side = ladoDe(a.sp);
    const worstIn = Math.max(...a.t.map((t) => pokehuntTypeMult(t, myTypes)));
    const g = a.atk * (side === "special" ? defSpec : defPhys) * calcCombatLevelScale(a.L, effLv) * worstIn;
    bate += (a.p * g) / (a.intervalo / 1000);
    golpe5 += a.p * g * Math.ceil(5000 / a.intervalo);
  }
  return { bate, golpe5: golpe5 * h.pk[1], vida: calcHuntHp(m, trainerLv) };
}

function contra(m: PokeMon, h: CompiledHunt, trainerLv?: number): ContraResult {
  const spawnSig = h.alvos.map((a) => `${a.sp}:${Math.round(a.p * 100)}`).join(",");
  const ch = `${chaveMon(m, trainerLv)}@${h.id}@${h.vao.toFixed(2)}@${spawnSig}`;
  let r = CONTRA_CACHE.get(ch);
  if (r) return r;
  if (CONTRA_CACHE.size > 15000) CONTRA_CACHE.clear();

  const q = preparaLuta(m, h.celas, h.chefes, trainerLv);
  const opc = { area: h.area, vao: h.vao };
  const curva = new Float64Array(MARCOS);
  const expo = new Float64Array(MARCOS);
  const chefeS = new Float64Array(MARCOS);
  const chefeV = new Float64Array(MARCOS);
  const partes = new Float64Array(NT);
  let menor = Infinity;

  let prevOrd: number[] | undefined;
  const porFaixa = FAIXAS.map((x) => {
    prevOrd = melhorOrdem(q, h.pk, x, { ...opc, ordem: prevOrd }, BANDOS_RASCUNHO * 2);
    return prevOrd;
  });
  const ordens = [...new Map(porFaixa.map((o) => [o.join(","), o])).values()];

  for (let i = 0; i < MARCOS; i++) {
    const x = Math.exp(DEGRAU * (i - 1));
    const ord = porFaixa[x < 1.34 ? 0 : x < 1.69 ? 1 : 2];
    const simSec = simulaLuta(
      q,
      h.pk,
      x,
      BANDOS_CURVA,
      i === 4 ? { ...opc, ordem: ord, partes } : { ...opc, ordem: ord }
    );
    menor = Math.min(menor, simSec);
    curva[i] = menor;
    expo[i] = i ? Math.min(expo[i - 1], SIM_EXPO.s) : SIM_EXPO.s;
    const z = lutaChefe(q, x, ord);
    chefeS[i] = z.s;
    chefeV[i] = z.vence;
  }
  let soma = 0;
  for (let i = 0; i < NT; i++) soma += partes[i];
  if (!soma) soma = 1;
  const tipos: [number, number][] = [];
  for (let i = 0; i < NT; i++) if (partes[i] > 0) tipos.push([i, partes[i] / soma]);

  r = {
    q,
    ordens,
    curva,
    expo,
    chefeS,
    chefeV,
    tipos,
    exatos: new Map(),
    ...perigo(m, h, trainerLv),
  };
  CONTRA_CACHE.set(ch, r);
  return r;
}

function rascunho(m: PokeMon, h: CompiledHunt, trainerLv?: number): RascunhoResult {
  const ch = `${chaveMon(m, trainerLv)}@${h.id}`;
  let r = RASCUNHO_CACHE.get(ch);
  if (r) return r;
  if (RASCUNHO_CACHE.size > 50000) RASCUNHO_CACHE.clear();
  const q = preparaLuta(m, h.celas, h.chefes, trainerLv);
  const ord = ordemBase(q, h.bando);
  const z = lutaChefe(q, 1.3, ord);
  const s = simulaLuta(q, h.pk, 1.3, BANDOS_RASCUNHO, { area: h.area, vao: h.vao, ordem: ord });
  r = { reta: s, cs: z.s, cv: z.vence, exp1: SIM_EXPO.s, ...perigo(m, h, trainerLv) };
  RASCUNHO_CACHE.set(ch, r);
  return r;
}

function leCurva(v: Float64Array, mult: number): number {
  let x = Math.log(Math.max(0.1, mult)) / DEGRAU + 1;
  if (!(x > 0)) return v[0];
  if (x >= MARCOS - 1) return v[MARCOS - 1];
  const i = x | 0;
  x -= i;
  return v[i] * (1 - x) + v[i + 1] * x;
}

function passosDe(lv: number, premium: boolean): Int32Array {
  const key = `${lv}|${premium ? 1 : 0}`;
  let t = PASSOS_CACHE.get(key);
  if (!t) {
    t = new Int32Array(101);
    const lvScale = passoNivel(lv, PASSO_APRENDIDO);
    for (let i = 0; i < 101; i++) {
      t[i] = Math.round(100 * lvScale * ritmoDe(lv, 1 + (premium ? PASSO_PREMIUM : 0) + i / 200));
    }
    PASSOS_CACHE.set(key, t);
  }
  return t;
}

export interface EvalProfile {
  lv: number;
  premium: boolean;
  bonusFrac: number; // total HUD XP bonus fraction (e.g. 0.50 for Premium, 1.50 for Premium + Scroll)
  treeDano: number;
  treeXp: number;
  treeCrit: number;
  treeBanco: number;
  dayTypes: string[];
  badgeOpen: boolean;
  chefeRate?: number;
}

export function buildEvalProfile(
  player: PlayerState,
  hunt: HuntData,
  overrideTrainerLv?: number
): EvalProfile {
  const lv = overrideTrainerLv ?? player.trainerLevel;
  const tree = calcTrainerTreeBonuses(player.trainerTree);
  const premPct = player.premiumBonusPercent ?? (player.premium ? 50 : 0);
  const scrollPct = player.scrollBonusPercent ?? (player.xpScrollActive ? 100 : 0);
  const hudPct =
    player.hudXpBonusPercent != null
      ? player.hudXpBonusPercent
      : premPct + scrollPct + (player.guildBonusPercent ?? 0) + (player.levelBonusPercent ?? 0);
  const locked =
    overrideTrainerLv != null
      ? null
      : getRequiredBadgeForHunt(hunt.listLv, player.badgeIds, player.badges, player.source === "live");
  return {
    lv,
    premium: player.premium || premPct > 0,
    bonusFrac: Math.max(0, hudPct) / 100,
    treeDano: tree.dano,
    treeXp: tree.xp,
    treeCrit: tree.crit,
    treeBanco: tree.banco,
    dayTypes: getDayTypes(),
    badgeOpen: locked === null,
  };
}

function faltaXpParaTeto(m: PokeMon, trainerLv: number): number {
  const teto = Math.min(100, trainerLv);
  if (m.lv >= teto) return 0;
  const sp = getSpecies(m.sp);
  const cur =
    typeof m.xp === "number" && Number.isFinite(m.xp)
      ? Math.max(m.xp, xpForPokemonLevel(sp.growth, m.lv))
      : (xpForPokemonLevel(sp.growth, m.lv) + xpForPokemonLevel(sp.growth, m.lv + 1)) / 2;
  return Math.max(0, xpForPokemonLevel(sp.growth, teto) - cur);
}

interface BaseEvalCtx {
  h: CompiledHunt;
  c: ContraResult | null;
  rc: RascunhoResult | null;
  passos: Int32Array;
  dano: number;
  crit: number;
  chefe: number;
  treinadorPorAbate: number;
  rawPorAbate: number;
  donoPorAbate: number;
  resta: number;
  treeBanco: number;
  xpDe: (m: PokeMon) => number;
}

function buildBaseCtx(
  h: CompiledHunt,
  lead: PokeMon,
  prof: EvalProfile,
  fastDraft = false
): BaseEvalCtx {
  const c = fastDraft ? null : contra(lead, h, prof.lv);
  const rc = fastDraft ? rascunho(lead, h, prof.lv) : null;
  const teto = Math.min(100, prof.lv);
  const porAbate = h.xp * (1 + prof.bonusFrac) * (1 + prof.treeXp);
  const xpDe = (p: PokeMon) => {
    if (p.lv >= teto) return 0;
    const sp = getSpecies(p.sp);
    const dayBonus = prof.dayTypes.length > 0 && sp.types.some((t) => prof.dayTypes.includes(t)) ? 1.25 : 1;
    const lvMult = prof.badgeOpen
      ? calcXpLevelMult(h.lv, p.lv)
      : p.lv < h.lv
        ? 1
        : calcXpLevelMult(h.lv, p.lv);
    return porAbate * lvMult * dayBonus;
  };
  const trainerLvMult = prof.badgeOpen
    ? calcXpLevelMult(h.lv, prof.lv)
    : prof.lv < h.lv
      ? 1
      : calcXpLevelMult(h.lv, prof.lv);
  return {
    h,
    c,
    rc,
    passos: passosDe(prof.lv, prof.premium),
    dano: 1 + prof.treeDano,
    crit: prof.treeCrit,
    chefe: prof.chefeRate ?? h.chefe,
    treinadorPorAbate: prof.lv >= 100 ? 0 : porAbate * trainerLvMult,
    rawPorAbate: h.xp,
    donoPorAbate: xpDe(lead),
    resta: faltaXpParaTeto(lead, prof.lv),
    treeBanco: prof.treeBanco,
    xpDe,
  };
}

function lutaExata(k: BaseEvalCtx, b: FastTeamBonus, forcedOrdem?: number[]): ExactFightMemo {
  const c = k.c!;
  const h = k.h;
  const comum = (1 + b.forca) * (1 + b.combo) * k.dano;
  const crit = k.crit + b.critico;
  const mu = c.q.tipo.map((t) => comum * (1 + b.sn[t]));
  const ch = `${mu.map((v) => v.toFixed(4)).join(",")}|${crit.toFixed(4)}${
    forcedOrdem ? `|${forcedOrdem.join(",")}` : ""
  }`;
  let r = c.exatos.get(ch);
  if (!r) {
    if (c.exatos.size > 400) c.exatos.clear();
    const candidates = forcedOrdem ? [forcedOrdem] : c.ordens;
    for (let oi = 0; oi < candidates.length; oi++) {
      const o = candidates[oi];
      const op = { area: h.area, vao: h.vao, ordem: o, crit };
      let luta = 0;
      let expo = 0;
      for (const [x, p] of FOLGA) {
        const mScaled = x === 1 ? mu : mu.map((v) => v * x);
        luta += p * simulaLuta(c.q, h.pk, mScaled, Math.round(BANDOS_FINO * p * 2), op);
        expo += p * SIM_EXPO.s;
      }
      const z = lutaChefe(
        c.q,
        mu.map((v) => v * 0.985),
        o,
        crit
      );
      const soma = luta + z.s * h.chefe;
      if (!r || soma < r.soma) {
        r = { luta, expo, ordem: o, soma, cs: z.s, cv: z.vence };
      }
    }
    c.exatos.set(ch, r!);
  }
  return r!;
}

export interface RodaResult {
  abates: number;
  rende: number;
  luta: number;
  anda: number;
  treinador: number;
  rawXpPerHour: number;
  ritmo: number;
  campo: number;
  porBando: number;
  susto: number;
  risco: RiskLevel;
  mult: number;
  passo: number;
  chefeSec: number;
  chefeVence: number;
  vazias: number;
  saturada: boolean;
  ordem: number[];
}

function roda(k: BaseEvalCtx, b: FastTeamBonus, exato = false, forcedOrdem?: number[]): RodaResult {
  const h = k.h;
  const c = k.c;
  const rc = k.rc;
  let sin = 1;
  if (c) {
    for (let i = 0; i < c.tipos.length; i++) {
      const [t, v] = c.tipos[i];
      sin += v * b.sn[t];
    }
  }
  const mult = (1 + b.forca) * (1 + b.combo) * k.dano * (1 + (k.crit + b.critico) / 1.125) * sin;
  const x = exato && c ? lutaExata(k, b, forcedOrdem) : null;
  const luta = x ? x.luta : c ? leCurva(c.curva, mult) : rc!.reta;
  const passoIdx = Math.min(100, (b.veloz * 200 + 0.5) | 0);
  const passo = k.passos[passoIdx];
  const cru = noGiro(h, luta * h.bando, passo, "taxa") * h.bando * h.fator;
  const anda = Math.max(0, 3600 / Math.max(1e-6, cru) - luta);
  const cs = x ? x.cs : c ? leCurva(c.chefeS, mult) : rc!.cs;
  const cv = x ? x.cv : c ? leCurva(c.chefeV, mult) : rc!.cv;
  const abates = 3600 / (3600 / Math.max(1e-6, cru) + cs * k.chefe);
  const rende = abates * (h.extra + (CHEFE.xp - 1) * k.chefe * cv) + Math.min(XP_PONTOS, abates * 0.3);
  const treinador = rende * k.treinadorPorAbate;
  const rawXpPerHour = rende * k.rawPorAbate;
  const vaoGap = anda * h.bando + luta;
  const ritmo =
    rende * k.donoPorAbate * (1 + b.xp) * (1 + SEQUENCIA * Math.max(0, Math.min(1, (20 - vaoGap) / 5)));
  const campo = Math.min(ritmo, k.resta);

  const leva = Math.max(0.5, 1 - b.duro);
  const bate = c ? c.bate : rc!.bate;
  const golpe5 = c ? c.golpe5 : rc!.golpe5;
  const vida = c ? c.vida : rc!.vida;
  const expoVal = x ? x.expo : c ? leCurva(c.expo, mult) : rc!.exp1;
  const porBando = (bate * leva * expoVal) / Math.max(1, vida);
  const susto = (golpe5 * leva) / Math.max(1, vida);
  const risco: RiskLevel =
    susto >= 1 || porBando >= 2.6 || susto >= 0.6 ? "alto" : porBando >= 1.5 ? "médio" : "baixo";

  const vazias = exato ? noGiro(h, luta * h.bando, passo, "vazia") : 0;
  let saturada = false;
  if (exato && c) {
    const baseGiro = noGiro(h, luta * h.bando, passo, "taxa");
    const fasterLuta = (luta * h.bando * leCurva(c.curva, mult * 1.1)) / Math.max(1e-6, leCurva(c.curva, mult));
    const fasterGiro = noGiro(h, fasterLuta, passo, "taxa");
    saturada = baseGiro > 0 && fasterGiro / baseGiro < 1.012;
  }

  return {
    abates,
    rende,
    luta,
    anda,
    treinador,
    rawXpPerHour,
    ritmo,
    campo,
    porBando,
    susto,
    risco,
    mult,
    passo,
    chefeSec: cs,
    chefeVence: cv,
    vazias,
    saturada,
    ordem: x?.ordem ?? c?.ordens[0] ?? [],
  };
}

// Smooth risk penalty (`pena` in HuntDex)
function reta(x: number, pts: readonly [number, number][]): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [a, va] = pts[i - 1];
      const [b, vb] = pts[i];
      return va + ((vb - va) * (x - a)) / (b - a);
    }
  }
  return pts[pts.length - 1][1];
}
const P_BANDO: [number, number][] = [
  [1.6, 1],
  [2.7, 0.74],
  [5.5, 0.25],
];
const P_SUSTO: [number, number][] = [
  [0.45, 1],
  [0.65, 0.74],
  [1.05, 0.25],
];
export function penaRisco(porBando: number, susto: number): number {
  return Math.min(reta(porBando, P_BANDO), reta(susto, P_SUSTO));
}

export function notaObjetivo(r: RodaResult, goal: OptimizeGoal): number {
  const pen = goal === "safe" ? Math.pow(penaRisco(r.porBando, r.susto), 2) : penaRisco(r.porBando, r.susto);
  const v =
    goal === "pokemon_xp"
      ? r.ritmo
      : goal === "kills"
        ? r.abates * 100
        : r.treinador;
  return v * pen + r.abates * 1e-4 - r.luta * 1e-3 - r.porBando * 1e-5;
}

export function parseForcedOrder(q: FightPrep, orderNames?: string[]): number[] | undefined {
  if (!orderNames || orderNames.length === 0) return undefined;
  const parsed: number[] = [];
  for (const s of orderNames) {
    const [id, um] = s.split("=");
    const i = q.ids.indexOf(id);
    if (i >= 1) parsed.push(i + (um ? 100 : 0));
  }
  return parsed.length > 0 ? parsed : undefined;
}

export function avaliarExato(
  hunt: HuntData,
  party: readonly PokeMon[],
  activeIndex: number,
  player: PlayerState,
  overrideTrainerLv?: number,
  forcedOrderNames?: string[],
  customProf?: Partial<EvalProfile>
): { h: CompiledHunt; k: BaseEvalCtx; r: RodaResult; b: FastTeamBonus } {
  const h = getCompiledHunt(hunt);
  const lead = party[activeIndex] ?? party[0];
  const bench = party.filter((_, i) => i !== activeIndex);
  const prof: EvalProfile = { ...buildEvalProfile(player, hunt, overrideTrainerLv), ...customProf };
  const k = buildBaseCtx(h, lead, prof, false);
  const b = bonusRapido(
    lead.sp,
    bench.map((m) => m.sp),
    true
  );
  const forcedOrd = forcedOrderNames && k.c ? parseForcedOrder(k.c.q, forcedOrderNames) : undefined;
  const r = roda(k, b, true, forcedOrd);
  return { h, k, r, b };
}

// ===================== ULTRA-FAST GLOBAL BENCH OPTIMIZER (`buscaBanco`) =====================

const PARTIDAS_COMBOS: string[][] = (() => {
  const um = DB.combos.map((c) => c.need.flatMap(([t, n]) => Array.from({ length: n }, () => t)));
  const l = [...um];
  for (let i = 0; i < um.length; i++) {
    for (let j = i + 1; j < um.length; j++) {
      if (um[i].length + um[j].length <= 5) l.push([...um[i], ...um[j]]);
    }
  }
  return l;
})();

const BASE_KEY = DB.species.length + 2;
const _sortBuf = new Int32Array(6);

function chaveBanco(ban: readonly PokeMon[]): number {
  const n = ban.length;
  for (let i = 0; i < n; i++) {
    const v = FAST_SP.get(ban[i].sp)?.n ?? 0;
    let j = i;
    while (j > 0 && _sortBuf[j - 1] > v) {
      _sortBuf[j] = _sortBuf[j - 1];
      j--;
    }
    _sortBuf[j] = v;
  }
  let k = 0;
  for (let i = 0; i < n; i++) k = k * BASE_KEY + _sortBuf[i];
  return k;
}

export function buscaBancoExato(
  hunt: HuntData,
  lead: PokeMon,
  poolMons: readonly PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  maxSlots = 5,
  overrideTrainerLv?: number
): { bench: PokeMon[]; r: RodaResult } {
  const h = getCompiledHunt(hunt);
  const prof = buildEvalProfile(player, hunt, overrideTrainerLv);
  const k = buildBaseCtx(h, lead, prof, false);

  // Deduplicate bench candidates by species (game forbids identical species in party!)
  const grupos = new Map<string, PokeMon>();
  for (const m of poolMons) {
    if (m.uid === lead.uid || m.sp === lead.sp) continue;
    if (!SPECIES_MAP.has(m.sp)) continue;
    const prev = grupos.get(m.sp);
    if (!prev || m.lv > prev.lv) grupos.set(m.sp, m);
  }
  if (grupos.size === 0) {
    const b0 = bonusRapido(lead.sp, [], true);
    return { bench: [], r: roda(k, b0, true) };
  }

  const leadMoves = getPokemonMoves(lead, false);
  const moveTypes = new Set(leadMoves.map((g) => g.type));
  const uteis: [number, string][] = [];
  for (const sp of grupos.keys()) {
    const s = getSpecies(sp);
    const pv = s.passive;
    let u = 0;
    for (const t of s.types) {
      if (moveTypes.has(t)) u += 3;
      if (t === "fire" || t === "fighting" || t === "dragon" || t === "electric" || t === "steel" || t === "psychic")
        u += 1.5;
      if (t === "water" || t === "ground" || t === "rock" || t === "ice") u += 0.6;
      if (t === "normal" || t === "flying") u += 1.0;
      if (t === "grass" || t === "ghost") u += 0.4;
    }
    if (pv && (pv.k === "forca" || pv.k === "critico" || pv.k === "xp" || pv.k === "veloz")) u += pv.v * 0.45;
    if (pv && pv.k === "duro") u += pv.v * 0.12;
    uteis.push([u, sp]);
  }
  uteis.sort((a, b) => b[0] - a[0]);

  const foco = new Set<string>(uteis.slice(0, 26).map((z) => z[1]));
  const guaranteedTypes = new Set<string>([
    ...moveTypes,
    "fire",
    "water",
    "grass",
    "ghost",
    "flying",
    "normal",
    "psychic",
    "electric",
    "rock",
    "ground",
  ]);
  for (const t of guaranteedTypes) {
    let cnt = 0;
    for (let i = 0; i < uteis.length; i++) {
      if (getSpecies(uteis[i][1]).types.includes(t)) {
        foco.add(uteis[i][1]);
        if (++cnt >= 4) break;
      }
    }
  }
  const pool = [...foco];
  const tam = Math.min(maxSlots, grupos.size);
  const allEspecies = [...grupos.keys()];
  const vistos = new Map<number, number>();
  const spsBuf: string[] = [];

  const notaDe = (ban: readonly PokeMon[]): number => {
    const kb = chaveBanco(ban);
    const cached = vistos.get(kb);
    if (cached !== undefined) return cached;
    spsBuf.length = ban.length;
    for (let i = 0; i < ban.length; i++) spsBuf[i] = ban[i].sp;
    const b = bonusRapido(lead.sp, spsBuf, false);
    const r = roda(k, b, false);
    const v = notaObjetivo(r, goal);
    vistos.set(kb, v);
    return v;
  };

  const forte = (ban: readonly PokeMon[]): number => {
    spsBuf.length = ban.length;
    for (let i = 0; i < ban.length; i++) spsBuf[i] = ban[i].sp;
    const b = bonusRapido(lead.sp, spsBuf, false);
    return roda(k, b, false).mult + b.xp * 0.1 + b.veloz * 0.01;
  };

  const livre = (ban: readonly PokeMon[], sp: string): PokeMon | null => {
    const x = grupos.get(sp);
    if (!x) return null;
    for (let i = 0; i < ban.length; i++) if (ban[i].sp === sp) return null;
    return x;
  };

  const completa = (ini: PokeMon[], scorer: (b: readonly PokeMon[]) => number): PokeMon[] => {
    const ban = [...ini];
    while (ban.length < tam) {
      let bestN = -Infinity;
      let bestX: PokeMon | null = null;
      for (let pi = 0; pi < pool.length; pi++) {
        const x = livre(ban, pool[pi]);
        if (!x) continue;
        ban.push(x);
        const n = scorer(ban);
        ban.pop();
        if (n > bestN) {
          bestN = n;
          bestX = x;
        }
      }
      if (!bestX) {
        const sp = allEspecies.find((z) => livre(ban, z));
        if (!sp) break;
        bestX = grupos.get(sp)!;
      }
      ban.push(bestX);
    }
    return ban;
  };

  const sobe = (ban: PokeMon[], scorer: (b: readonly PokeMon[]) => number) => {
    let r = scorer(ban);
    for (let voltas = 0; voltas < 8; voltas++) {
      let top: { n: number; i: number; x: PokeMon } | null = null;
      for (let i = 0; i < ban.length; i++) {
        const era = ban[i];
        for (let pi = 0; pi < pool.length; pi++) {
          const sp = pool[pi];
          if (sp === era.sp) continue;
          const x = livre(ban, sp);
          if (!x) continue;
          ban[i] = x;
          const n = scorer(ban);
          if (n > r + 1e-9 && (!top || n > top.n)) top = { n, i, x };
          ban[i] = era;
        }
      }
      if (!top) break;
      ban[top.i] = top.x;
      r = top.n;
    }
    return { ban, r };
  };

  // Multi-seed starting points: empty + mono-type seeds + every 1-combo & 2-combo seed!
  const partidas: PokeMon[][] = [[]];
  const seedTypes = new Set<string>([
    ...moveTypes,
    "psychic",
    "fire",
    "fighting",
    "dragon",
    "electric",
    "ghost",
    "flying",
    "normal",
  ]);
  for (const t of seedTypes) {
    const l: PokeMon[] = [];
    for (let i = 0; i < uteis.length && l.length < tam; i++) {
      if (getSpecies(uteis[i][1]).types.includes(t)) l.push(grupos.get(uteis[i][1])!);
    }
    if (l.length) partidas.push(l);
  }
  const leadTypes = getSpecies(lead.sp).types;
  for (const pede of PARTIDAS_COMBOS) {
    const cobres: (string | null)[] = [null, ...leadTypes.filter((t) => pede.includes(t))];
    for (const cobre of cobres) {
      const l: PokeMon[] = [];
      for (const t of pede) {
        if (t === cobre) continue;
        const found = uteis.find(
          (z) => getSpecies(z[1]).types.includes(t) && !l.some((x) => x.sp === z[1])
        );
        if (found && l.length < tam) l.push(grupos.get(found[1])!);
      }
      if (l.length) partidas.push(l);
    }
  }

  const inicios = new Map<number, { ban: PokeMon[]; r: number }>();
  for (const p of partidas) {
    const ban = completa(p, notaDe);
    const kb = chaveBanco(ban);
    if (!inicios.has(kb)) inicios.set(kb, { ban, r: notaDe(ban) });
  }

  const finais = new Map<number, { ban: PokeMon[]; r: number }>();
  const topInicios = [...inicios.values()].sort((a, b) => b.r - a.r).slice(0, 12);
  for (const c of topInicios) {
    const s = sobe([...c.ban], notaDe);
    finais.set(chaveBanco(s.ban), s);
  }

  // Exact simulaLuta tie-breaker on top 4 curve winners + max-damage bench!
  const prova = [...finais.values()].sort((a, b) => b.r - a.r).slice(0, 4);
  let duro: { ban: PokeMon[]; f: number } | null = null;
  for (const p of partidas) {
    const ban = completa(p, forte);
    const f = forte(ban);
    if (!duro || f > duro.f) duro = { ban, f };
  }
  if (duro) prova.push(sobe([...duro.ban], forte));

  let melhor: { ban: PokeMon[]; r: RodaResult; n: number } | null = null;
  for (const s of prova) {
    const b = bonusRapido(
      lead.sp,
      s.ban.map((x) => x.sp),
      true
    );
    const r = roda(k, b, true);
    const n = notaObjetivo(r, goal);
    if (!melhor || n > melhor.n + 1e-9) melhor = { ban: s.ban, r, n };
  }
  return { bench: melhor!.ban, r: melhor!.r };
}

export function rascunhoScore(
  hunt: HuntData,
  lead: PokeMon,
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  overrideTrainerLv?: number
): number {
  const h = getCompiledHunt(hunt);
  const prof = buildEvalProfile(player, hunt, overrideTrainerLv);
  const k = buildBaseCtx(h, lead, prof, true);
  const b = bonusRapido(lead.sp, [], true);
  b.veloz = 0.1;
  return notaObjetivo(roda(k, b, false), goal);
}

// Fast draft scorer for lead screening (`triagem`)
export function triagemLeads(
  hunt: HuntData,
  candidates: readonly PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal,
  topN: number,
  overrideTrainerLv?: number
): PokeMon[] {
  const h = getCompiledHunt(hunt);
  const prof = buildEvalProfile(player, hunt, overrideTrainerLv);
  const scored: { m: PokeMon; n: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    if (!SPECIES_MAP.has(m.sp)) continue;
    const k = buildBaseCtx(h, m, prof, true);
    const b = bonusRapido(m.sp, [], true);
    b.veloz = 0.1; // Equalize walk step during lead screening (any bench can provide >=3% walk bonus!)
    const r = roda(k, b, false);
    scored.push({ m, n: notaObjetivo(r, goal) });
  }
  scored.sort((a, b) => b.n - a.n);
  return scored.slice(0, topN).map((x) => x.m);
}

// ===================== WHERE TO CATCH (`onde`), REINFORCEMENTS (`buscaReforcos`) & TREE NEXT-POINT (`pontos`) =====================

export function ondeCapturar(spId: string): { h: HuntData; sp: string; p: number }[] {
  const antes: string[] = [];
  let cur: string | null = spId;
  for (let i = 0; i < 4 && cur; i++) {
    antes.push(cur);
    cur = SPECIES_MAP.get(cur)?.from ?? null;
  }
  const list: { h: HuntData; sp: string; p: number }[] = [];
  for (const ch of COMPILED_HUNTS) {
    for (const a of ch.alvos) {
      if (antes.includes(a.sp)) list.push({ h: ch.hunt, sp: a.sp, p: a.p });
    }
  }
  return list.sort((a, b) => antes.indexOf(a.sp) - antes.indexOf(b.sp) || b.p - a.p || a.h.calcLv - b.h.calcLv);
}

export function poolIdealPorNivel(lv: number, tier: "C" | "B" | "A" | "S" = "C"): PokeMon[] {
  const s = new Set<string>();
  const sobe = (id: string) => {
    if (s.has(id)) return;
    s.add(id);
    for (const [to, reqLv] of EVO_CHILDREN.get(id) ?? []) {
      if (reqLv <= lv && !s.has(to)) sobe(to);
    }
  };
  for (const ch of COMPILED_HUNTS) {
    if (ch.lv <= lv) {
      for (const a of ch.alvos) sobe(a.sp);
    }
  }
  let uid = -1000;
  return [...s]
    .filter((id) => !getSpecies(id).isLegendary)
    .map((id) => ({ uid: uid--, sp: id, lv, tier }));
}

export function buscaReforcosExato(
  hunt: HuntData,
  lead: PokeMon,
  bench: readonly PokeMon[],
  allPokemon: readonly PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp",
  limit = 5
): HuntReinforcement[] {
  const curTeam = [lead, ...bench];
  const baseEval = avaliarExato(hunt, curTeam, 0, player);
  const baseVal = notaObjetivo(baseEval.r, goal);
  if (!(baseVal > 0)) return [];

  const owned = new Set(allPokemon.map((m) => m.sp));
  const cand: { m: PokeMon; de: PokeMon | null }[] = poolIdealPorNivel(player.trainerLevel)
    .filter((c) => !owned.has(c.sp))
    .map((m) => ({ m, de: null }));

  for (const m of allPokemon) {
    for (const ev of getLiveEvolutions(m.sp)) {
      const reqLv = ev.level ?? 1;
      if (reqLv <= player.trainerLevel && !owned.has(ev.to)) {
        cand.push({ m: { ...m, sp: ev.to, lv: Math.max(m.lv, reqLv) }, de: m });
      }
    }
  }

  type ReinfPick = {
    sp: string;
    ganho: number;
    role: "campo" | "banco";
    replacesSp: string | null;
    fromSp: string | null;
    lv: number;
  };
  const porFamilia = new Map<string, ReinfPick>();
  const h = getCompiledHunt(hunt);
  const prof = buildEvalProfile(player, hunt);
  const kLead = buildBaseCtx(h, lead, prof, false);

  for (const { m, de } of cand) {
    let top: ReinfPick | null = null;
    // Fast curve-based screening for bench slots; exact evaluation only for promising improvements!
    const veFast = (t: PokeMon[], role: "campo" | "banco", replacesSp: string | null) => {
      let val: number;
      if (t[0].uid === lead.uid && t[0].sp === lead.sp) {
        const b = bonusRapido(
          lead.sp,
          t.slice(1).map((x) => x.sp),
          false
        );
        val = notaObjetivo(roda(kLead, b, false), goal);
      } else {
        const kAlt = buildBaseCtx(h, t[0], prof, true);
        const b = bonusRapido(
          t[0].sp,
          t.slice(1).map((x) => x.sp),
          false
        );
        val = notaObjetivo(roda(kAlt, b, false), goal);
      }
      const g = val / baseVal - 1;
      if (g > 0.004 && (!top || g > top.ganho)) {
        top = { sp: m.sp, ganho: g, role, replacesSp, fromSp: de?.sp ?? null, lv: m.lv };
      }
    };
    const restBench = de ? bench.filter((x) => x.uid !== de.uid) : [...bench];
    if (de && lead.uid === de.uid) {
      veFast([m, ...restBench], "campo", null);
    } else {
      if (restBench.length < 5) {
        veFast([lead, ...restBench, m], "banco", null);
        veFast([m, lead, ...restBench], "campo", null);
      }
      restBench.forEach((b, i) => {
        const withoutI = restBench.filter((_, j) => j !== i);
        veFast([lead, ...withoutI, m], "banco", b.sp);
        veFast([m, lead, ...withoutI], "campo", b.sp);
      });
      veFast([m, ...restBench], "campo", lead.sp);
    }
    if (!top) continue;
    const found: ReinfPick = top;
    // Verify the candidate's best placement with exact `avaliarExato`!
    const exactTeam =
      found.role === "campo"
        ? found.replacesSp === lead.sp
          ? [m, ...restBench]
          : [m, lead, ...restBench.filter((x) => x.sp !== found.replacesSp)].slice(0, 6)
        : [lead, ...restBench.filter((x) => x.sp !== found.replacesSp), m].slice(0, 6);
    const exactEv = avaliarExato(hunt, exactTeam, 0, player);
    const exactGain = notaObjetivo(exactEv.r, goal) / baseVal - 1;
    if (!(exactGain > 0.005)) continue;
    found.ganho = exactGain;

    const root = evoRoot(m.sp);
    const prev = porFamilia.get(root);
    const peso = (x: ReinfPick) => x.ganho * (x.fromSp ? 2 : 1);
    if (!prev || peso(found) > peso(prev)) porFamilia.set(root, found);
  }

  return [...porFamilia.values()]
    .sort((a, b) => b.ganho - a.ganho)
    .slice(0, limit)
    .map((x) => {
      const spots = ondeCapturar(x.sp).filter((o) => o.h.calcLv <= player.trainerLevel + 5);
      const openSpots = spots.filter(
        (o) => getRequiredBadgeForHunt(o.h.listLv, player.badgeIds, player.badges, player.source === "live") === null
      );
      const bestSpot = openSpots[0] ?? spots[0] ?? ondeCapturar(x.sp)[0] ?? null;
      return {
        sp: x.sp,
        species: getSpecies(x.sp),
        gainPct: Math.round(x.ganho * 1000) / 10,
        role: x.role,
        replacesSp: x.replacesSp,
        fromSp: x.fromSp,
        lv: x.lv,
        whereToCatch: bestSpot
          ? {
              huntId: bestSpot.h.id,
              huntName: bestSpot.h.name,
              huntLv: bestSpot.h.listLv,
              sharePct: Math.round(bestSpot.p * 100),
            }
          : null,
      };
    });
}

export function pontosArvoreExato(
  hunt: HuntData,
  party: readonly PokeMon[],
  player: PlayerState,
  goal: OptimizeGoal = "trainer_xp"
): TreePointGain[] {
  const baseEval = avaliarExato(hunt, party, 0, player);
  const baseVal = notaObjetivo(baseEval.r, goal);
  if (!(baseVal > 0)) return [];

  const n = player.trainerTree?.n ?? {};
  const specs: {
    key: TreePointGain["key"];
    label: string;
    cur: number;
    max: number;
    delta: Partial<EvalProfile>;
  }[] = [
    {
      key: "xp",
      label: "XP / XP II (+0,4% XP)",
      cur: (n.xp ?? 0) + (n.xp2 ?? 0),
      max: 20,
      delta: { treeXp: calcTrainerTreeBonuses(player.trainerTree).xp + 0.004 },
    },
    {
      key: "dano",
      label: "Dano / Dano II (+0,3% Dano)",
      cur: (n.dano ?? 0) + (n.dano2 ?? 0),
      max: 20,
      delta: { treeDano: calcTrainerTreeBonuses(player.trainerTree).dano + 0.003 },
    },
    {
      key: "crit",
      label: "Crítico / Crítico II (+0,3% Crit)",
      cur: (n.crit ?? 0) + (n.crit2 ?? 0),
      max: 20,
      delta: { treeCrit: calcTrainerTreeBonuses(player.trainerTree).crit + 0.003 },
    },
    {
      key: "xp3",
      label: "XP III (+0,2% XP)",
      cur: n.xp3 ?? 0,
      max: 10,
      delta: { treeXp: calcTrainerTreeBonuses(player.trainerTree).xp + 0.002 },
    },
    {
      key: "banco",
      label: "Exp. Share (+0,5% XP Banco)",
      cur: (n.banco ?? 0) + (n.banco2 ?? 0),
      max: 20,
      delta: { treeBanco: calcTrainerTreeBonuses(player.trainerTree).banco + 0.005 },
    },
  ];

  return specs
    .map((s) => {
      const nextEval = avaliarExato(hunt, party, 0, player, undefined, undefined, s.delta);
      const gainPct = Math.round(((notaObjetivo(nextEval.r, goal) / baseVal - 1) * 1000)) / 10;
      return {
        key: s.key,
        label: s.label,
        full: s.cur >= s.max,
        gainPct: Math.max(0, gainPct),
      };
    })
    .sort((a, b) => Number(a.full) - Number(b.full) || b.gainPct - a.gainPct);
}
