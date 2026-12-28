import { inflateSync } from "fflate";

// Exact PokéHunt /game-socket wire codec extracted from pokehunt.com.br/chunk-XLZQAJNT.js
const XOR_MAGIC = 1213550164;
const FLAG_COMPRESSED = 1;
const FLAG_BATCH = 2;

const S2C: Record<number, string> = {
  9: "bestiary-progress",
  15: "creature-appear",
  27: "daily-reward-claimed",
  28: "daily-reward-offer",
  30: "experience-gain",
  39: "highscores",
  41: "hunt-analyzer-update",
  54: "instance-enter",
  55: "inventory-delta",
  74: "player-inventory",
  77: "player-stats",
  92: "system-message",
  103: "welcome",
  106: "xp-scroll-state",
  184: "player-vitals",
  197: "poke-state",
  198: "poke-event",
};

const NON_HUNT_SCENARIOS = new Set([
  "main-city",
  "sandbox",
  "training-ground",
  "edron-invasion",
  "gym-arena",
  "field-arena",
  "city",
  "town",
]);

function isHuntScenarioId(id: string | null): boolean {
  if (!id) return false;
  if (NON_HUNT_SCENARIOS.has(id)) return false;
  if (id.startsWith("boss-") || id.startsWith("quest-") || id.endsWith("-arena")) return false;
  return true;
}

const C2S: Record<string, number> = {
  "highscores-request": 31,
  "leave-hunt": 39,
  "start-hunt": 89,
  "change-hunt": 131,
  "poke-action": 216,
};

const PASSIVE_POKE_EVENTS = new Set([
  "boards",
  "gl-rank",
  "gyms",
  "market",
  "market-log",
  "rank",
  "desafio",
]);

const MAX_MARKET_BUCKETS = 60;
const MAX_MARKET_ROWS = 25;
const MAX_QUOTE_KEYS = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Exact 6d32 IV CDF for computing Tier of market rows
const IV_CDF: number[] = (() => {
  let dp = [1];
  for (let i = 0; i < 6; i++) {
    const next = new Array(dp.length + 31).fill(0);
    for (let s = 0; s < dp.length; s++) {
      for (let v = 0; v <= 31; v++) next[s + v] += dp[s];
    }
    dp = next;
  }
  const total = 32 ** 6;
  const cdf: number[] = [];
  let acc = 0;
  for (let s = 0; s < dp.length; s++) {
    acc += dp[s];
    cdf.push(acc / total);
  }
  return cdf;
})();

const TIER_CUT_S = 1 - 1 / 4096;
const TIER_CUT_A = TIER_CUT_S - 1 / 256;
const TIER_CUT_B = TIER_CUT_A - 1 / 16;
const TIER_CUT_C = TIER_CUT_B - 1 / 4;

function inferTier(iv: unknown, tb: unknown, explicit?: unknown): "S" | "A" | "B" | "C" | "D" {
  if (explicit === "S" || explicit === "A" || explicit === "B" || explicit === "C" || explicit === "D") {
    return explicit;
  }
  if (!Array.isArray(iv) || iv.length !== 6) return "C";
  const sum = iv.reduce((a: number, b: unknown) => a + (typeof b === "number" ? b : 0), 0);
  const clamped = Math.max(0, Math.min(186, Math.round(sum)));
  const prev = clamped > 0 ? IV_CDF[clamped - 1] : 0;
  const curr = IV_CDF[clamped];
  const tbVal = typeof tb === "number" ? tb : 32768;
  const quantile = prev + (curr - prev) * ((tbVal + 0.5) / 65536);
  if (quantile >= TIER_CUT_S) return "S";
  if (quantile >= TIER_CUT_A) return "A";
  if (quantile >= TIER_CUT_B) return "B";
  if (quantile >= TIER_CUT_C) return "C";
  return "D";
}

function xorTransform(bytes: Uint8Array, seed: number): void {
  let r = (seed ^ XOR_MAGIC) >>> 0;
  if (r === 0) r = XOR_MAGIC;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const alignedLen = bytes.length & -4;
  let i = 0;
  for (; i < alignedLen; i += 4) {
    r ^= r << 13;
    r >>>= 0;
    r ^= r >>> 17;
    r ^= r << 5;
    r >>>= 0;
    view.setUint32(i, view.getUint32(i, true) ^ r, true);
  }
  if (i < bytes.length) {
    r ^= r << 13;
    r >>>= 0;
    r ^= r >>> 17;
    r ^= r << 5;
    r >>>= 0;
    for (; i < bytes.length; i++) {
      bytes[i] ^= (r >>> ((i & 3) << 3)) & 255;
    }
  }
}

function unwrapFrame(raw: ArrayBuffer | Uint8Array): { flags: number; body: Uint8Array } | null {
  const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
  if (!bytes || bytes.length < 5) return null;
  const seed = (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
  const copy = new Uint8Array(bytes.subarray(4));
  xorTransform(copy, seed);
  return { flags: copy[0], body: copy.subarray(1) };
}

function fastCheckCode(body: Uint8Array): number | null {
  if (body.length < 4 || body[0] !== 91 /* '[' */) return null;
  let code = 0;
  let i = 1;
  while (i < body.length && i < 6) {
    const ch = body[i];
    if (ch === 44 /* ',' */) return i > 1 ? code : null;
    if (ch < 48 || ch > 57) return null;
    code = code * 10 + (ch - 48);
    i++;
  }
  return null;
}

// Single-pass decode on an already-unwrapped frame
function decodeUnwrapped(frame: { flags: number; body: Uint8Array }): Record<string, unknown> | null {
  if ((frame.flags & ~FLAG_COMPRESSED) !== 0) return null;
  let body = frame.body;
  if ((frame.flags & FLAG_COMPRESSED) !== 0) {
    if (body.length > 400_000) return null;
    try {
      body = inflateSync(body);
    } catch {
      return null;
    }
  }
  const fastCode = fastCheckCode(body);
  if (fastCode !== null && !(fastCode in S2C)) return null;
  // Short-circuit `15: creature-appear` once trainerName is known (avoids JSON-parsing every wild spawn!)
  if (fastCode === 15 && store.trainerName !== null) return null;

  try {
    const parsed = JSON.parse(decoder.decode(body));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [code, payload] = parsed;
    const type = S2C[code];
    if (!type || !payload || typeof payload !== "object") return null;
    return { ...payload, type };
  } catch {
    return null;
  }
}

function decodeServerPacket(data: unknown): Record<string, unknown>[] {
  if (!(data instanceof ArrayBuffer) && !(data instanceof Uint8Array)) return [];
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const frame = unwrapFrame(bytes);
  if (!frame) return [];

  if ((frame.flags & FLAG_BATCH) === 0) {
    const single = decodeUnwrapped(frame);
    return single ? [single] : [];
  }
  if (frame.flags !== FLAG_BATCH) return [];

  const out: Record<string, unknown>[] = [];
  let offset = 0;
  const body = frame.body;
  while (offset + 4 <= body.length) {
    const len =
      (body[offset] |
        (body[offset + 1] << 8) |
        (body[offset + 2] << 16) |
        (body[offset + 3] << 24)) >>>
      0;
    offset += 4;
    if (offset + len > body.length) break;
    const subFrame = unwrapFrame(body.subarray(offset, offset + len));
    if (subFrame) {
      const msg = decodeUnwrapped(subFrame);
      if (msg) out.push(msg);
    }
    offset += len;
  }
  return out;
}

function encodeClientPacket(msg: { type: string; [k: string]: unknown }): Uint8Array | null {
  const code = C2S[msg.type];
  if (code === undefined) return null;
  const { type: _omit, ...rest } = msg;
  const payload = encoder.encode(JSON.stringify([code, rest]));
  const seed = (Math.random() * 4294967296) >>> 0;
  const out = new Uint8Array(5 + payload.length);
  out[0] = seed & 255;
  out[1] = (seed >>> 8) & 255;
  out[2] = (seed >>> 16) & 255;
  out[3] = (seed >>> 24) & 255;
  out[4] = 0;
  out.set(payload, 5);
  xorTransform(out.subarray(4), seed);
  return out;
}

interface MetaStore {
  placar: Record<string, unknown>;
  serverTrainers: number | null;
  boards: Record<string, unknown> | null;
  glRank: Record<string, unknown> | null;
  events: Record<string, unknown> | null;
  marketBuckets: Record<string, Record<string, unknown>>;
}

interface LiveStateStore {
  socket: WebSocket | null;
  pokeState: Record<string, unknown> | null;
  playerStats: Record<string, unknown> | null;
  huntAnalyzer: Record<string, unknown> | null;
  gold: number | null;
  currentHuntId: string | null;
  myPlayerId: number | null;
  trainerName: string | null;
  trainerLevel: number | null;
  trainerXp: number | null;
  trainerXpNeeded: number | null;
  bestiaryBonusPercent: number | null;
  drawerOpen: boolean;
  lastFingerprint: string;
  lastUrgentFingerprint: string;
  lastBroadcastAt: number;
  pendingTimer: number | null;
  pendingUrgent: boolean;
  domPollTimer: number | null;
  lastDomSessionSig: string;
  domTrustAfter: number;
  stateWaiters: Set<() => void>;
  lastFusionResult: { uid: number; ok: boolean; fu: number | null; at: number } | null;
  cmdBusy: boolean;
  placarBusy: boolean;
  boardsAbortToken: number;
  marketAbortToken: number;
  cooldowns: Record<string, number>;
  meta: MetaStore;
}

const store: LiveStateStore = {
  socket: null,
  pokeState: null,
  playerStats: null,
  huntAnalyzer: null,
  gold: null,
  currentHuntId: null,
  myPlayerId: null,
  trainerName: null,
  trainerLevel: null,
  trainerXp: null,
  trainerXpNeeded: null,
  bestiaryBonusPercent: null,
  drawerOpen: false,
  lastFingerprint: "",
  lastUrgentFingerprint: "",
  lastBroadcastAt: 0,
  pendingTimer: null,
  pendingUrgent: false,
  domPollTimer: null,
  lastDomSessionSig: "",
  domTrustAfter: 0,
  stateWaiters: new Set(),
  lastFusionResult: null,
  cmdBusy: false,
  placarBusy: false,
  boardsAbortToken: 0,
  marketAbortToken: 0,
  cooldowns: {},
  meta: {
    placar: {},
    serverTrainers: null,
    boards: null,
    glRank: null,
    events: null,
    marketBuckets: {},
  },
};

function hashString(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return h;
}

function computeUrgentFingerprint(): string {
  const ps = store.pokeState as
    | {
        party?: { uid: number; sp: string; lv: number; fu?: number; rf?: number; gr?: unknown[] }[];
        box?: { uid: number; sp: string; lv: number; fu?: number; rf?: number; fv?: boolean }[];
        active?: number;
        titular?: number;
        candy?: number;
        badges?: string[];
        rt?: string[];
        ad?: { n?: Record<string, number> };
        be?: { p?: Record<string, number>; c?: Record<string, number> };
        pocoes?: { pocao: string; on: boolean; ou?: unknown[] }[];
        eq?: unknown[];
        listed?: unknown[];
        cr?: { frag?: number };
        fora?: string | null;
        premiumUntil?: number;
      }
    | null;
  const partySig = Array.isArray(ps?.party)
    ? ps!.party
        .map((m) => `${m.uid}:${m.sp}:${m.lv}:${m.fu ?? 0}:${m.rf ?? 0}:${JSON.stringify(m.gr ?? [])}`)
        .join(",")
    : "";
  const boxArr = Array.isArray(ps?.box) ? ps!.box : [];
  let boxHash = boxArr.length * 31;
  for (let i = 0; i < boxArr.length; i++) {
    const m = boxArr[i];
    boxHash =
      (boxHash * 33 +
        (m.uid ?? 0) +
        hashString(m.sp ?? "") +
        (m.lv ?? 0) * 7 +
        (m.fu ?? 0) * 19 +
        (m.rf ?? 0) * 37 +
        (m.fv ? 101 : 0)) |
      0;
  }
  const premiumPct = (store.playerStats?.premiumBonusPercent as number | undefined) ?? 0;
  const scrollPct = (store.playerStats?.scrollBonusPercent as number | undefined) ?? 0;
  const guildPct = (store.playerStats?.guildBonusPercent as number | undefined) ?? 0;
  const levelPct = (store.playerStats?.levelBonusPercent as number | undefined) ?? 0;
  const treeSig = ps?.ad?.n ? JSON.stringify(ps.ad.n) : "";
  const bestiaryClaimSig = ps?.be ? JSON.stringify(ps.be.c ?? {}) : "";
  const pocoesSig = Array.isArray(ps?.pocoes) ? JSON.stringify(ps!.pocoes) : "";
  const eqSig = Array.isArray(ps?.eq) ? JSON.stringify(ps!.eq) : "";
  const bolasSig = Array.isArray((ps as { bolas?: unknown[] } | null)?.bolas)
    ? JSON.stringify((ps as { bolas?: unknown[] }).bolas)
    : "";
  const pedrasObj = (ps as { pedras?: Record<string, number> } | null)?.pedras;
  const pedrasSig = pedrasObj && typeof pedrasObj === "object" ? JSON.stringify(pedrasObj) : "";
  return [
    store.trainerName ?? readHudTrainerName() ?? "",
    store.trainerLevel ?? "",
    store.currentHuntId ?? "",
    ps?.active ?? "",
    ps?.titular ?? "",
    ps?.candy ?? 0,
    ps?.badges?.length ?? 0,
    ps?.rt?.length ?? 0,
    premiumPct,
    scrollPct,
    guildPct,
    levelPct,
    store.bestiaryBonusPercent ?? 0,
    (ps?.premiumUntil ?? 0) > Date.now() ? "P1" : "P0",
    partySig,
    boxHash,
    treeSig,
    bestiaryClaimSig,
    pocoesSig,
    eqSig,
    bolasSig,
    pedrasSig,
    ps?.listed?.length ?? 0,
    ps?.cr?.frag ?? 0,
    ps?.fora ?? "",
  ].join("|");
}

function computeFingerprint(urgentFp = computeUrgentFingerprint()): string {
  const ps = store.pokeState as
    | {
        party?: { uid: number; xp?: number; hp?: number }[];
        be?: { p?: Record<string, number> };
      }
    | null;
  const partyXpSig = Array.isArray(ps?.party)
    ? ps!.party.map((m) => `${m.uid}:${Math.floor((Number(m.xp) || 0) / 25)}`).join(",")
    : "";
  const trainerXpBucket =
    store.trainerXp !== null && store.trainerXpNeeded && store.trainerXpNeeded > 0
      ? Math.round((store.trainerXp / store.trainerXpNeeded) * 200)
      : store.trainerXp !== null
        ? Math.floor(store.trainerXp / 50)
        : "";
  const bestiaryCount = ps?.be?.p ? Object.values(ps.be.p).reduce((a, b) => a + b, 0) : 0;
  return `${urgentFp}|g:${store.gold ?? ""}|px:${partyXpSig}|tx:${trainerXpBucket}|bp:${bestiaryCount}`;
}

function readLocalSessionData() {
  let xphTabela: Record<string, number> | null = null;
  let estaSessao: Record<string, unknown> | null = null;
  try {
    const rawXph = localStorage.getItem("pokehunt:xph-tabela");
    if (rawXph) xphTabela = JSON.parse(rawXph);
  } catch {
    // ignore
  }
  try {
    const rawSess = sessionStorage.getItem("pokehunt:esta-sessao");
    if (rawSess) estaSessao = JSON.parse(rawSess);
  } catch {
    // ignore
  }
  return { xphTabela, estaSessao };
}

function isDomAlignedWithCurrentTrainer(): boolean {
  if (Date.now() < store.domTrustAfter) return false;
  try {
    const el = document.querySelector("strong.header-character-name, .header-character-name");
    const domName = el?.textContent?.trim();
    if (store.trainerName && domName && domName.toLowerCase() !== store.trainerName.toLowerCase()) {
      return false;
    }
  } catch {
    // ignore
  }
  return true;
}

function readHudTrainerName(): string | null {
  if (store.trainerName) return store.trainerName;
  if (Date.now() < store.domTrustAfter) return null;
  try {
    const el = document.querySelector(
      "strong.header-character-name, .header-character-name, .hc-identity, .pm-hud-nome"
    );
    const txt = el?.textContent?.trim();
    if (txt && txt.length >= 2 && txt.length <= 32) {
      store.trainerName = txt;
      return txt;
    }
  } catch {
    // ignore
  }
  return null;
}

function parsePtCompactNum(raw: string): number | null {
  const txt = raw
    .replace(/[\u2212\u2013]/g, "-") // normalize Unicode minus/en-dash
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!txt || txt === "·" || /\b(em|in)\s+\d+\s*s\b/.test(txt)) return null;
  // Longest-first unit alternation + multi-separator thousands support + boundary so "mi" NEVER matches "mil"/"min"!
  const m = txt.match(/(-?\d+(?:[.,]\d+)*)\s*(mil|mi|bi|k|m|b)?(?![a-z])/);
  if (!m) return null;
  let numStr = m[1];
  const unit = m[2] ?? "";
  if (unit) {
    numStr = numStr.replace(",", ".");
  } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(numStr)) {
    // Pure thousands grouping in pt-BR ("1.234") or en ("1,234")
    numStr = numStr.replace(/[.,]/g, "");
  } else {
    numStr = numStr.replace(/\./g, "").replace(",", ".");
  }
  const base = Number(numStr);
  if (!Number.isFinite(base)) return null;
  if (unit === "bi" || unit === "b") return Math.round(base * 1_000_000_000);
  if (unit === "mi" || unit === "m") return Math.round(base * 1_000_000);
  if (unit === "mil" || unit === "k") return Math.round(base * 1_000);
  return Math.round(base);
}

function readDomHudExtras() {
  let hudXpBonusPercent: number | null = null;
  let hudTrainerLevel: number | null = null;
  let hudTrainerXpPct: number | null = null;
  const domPartyLevels: Record<number, number> = {};
  let domSession: {
    elapsedMs: number;
    trainerXpPerHour: number;
    profitPerHour: number;
    kills: number;
    faints: number;
    caught: number;
    throws: number;
    shiny: number;
    isTrainerXp: boolean;
  } | null = null;

  try {
    // 1. Read the exact HUD XP bonus pill (.pm-xpb-chip first, then #header-exp-rate strong)
    const chip = document.querySelector(".pm-xpb-chip") ?? document.querySelector("#header-exp-rate strong");
    if (chip) {
      const t = chip.textContent?.replace(/\s+/g, " ").trim() ?? "";
      const m = t.match(/\+?(\d{1,3})%/);
      if (m) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val >= 0 && val <= 500) {
          hudXpBonusPercent = val;
        }
      }
    }

    // 1b. Read HUD trainer level (.header-character-vocation / .header-character-id) & XP % (.pm-chip-xp)
    const voc = document.querySelector(".header-character-vocation") ?? document.querySelector(".header-character-id");
    if (voc) {
      const txt = voc.textContent?.replace(/\s+/g, " ").trim() ?? "";
      const m = txt.match(/(?:n[íi]vel|level|lv|nv)\.?\s*(\d{1,4})/i);
      if (m) {
        const lv = Number(m[1]);
        if (Number.isFinite(lv) && lv >= 1 && lv <= 2000) hudTrainerLevel = lv;
      }
    }
    const xpChip = document.querySelector(".pm-chip-xp") as HTMLElement | null;
    if (xpChip) {
      const aria = xpChip.getAttribute("aria-valuenow");
      const parsedAria = aria !== null ? Number(aria) : NaN;
      if (Number.isFinite(parsedAria) && parsedAria >= 0 && parsedAria <= 100) {
        hudTrainerXpPct = Math.round(parsedAria * 10) / 10;
      } else {
        const titleOrText = `${xpChip.textContent ?? ""} ${xpChip.getAttribute("title") ?? ""}`;
        const m = titleOrText.match(/(\d{1,3}(?:[.,]\d)?)\s*%/);
        if (m) {
          const v = Number(m[1].replace(",", "."));
          if (Number.isFinite(v) && v >= 0 && v <= 100) hudTrainerXpPct = v;
        }
      }
    }

    // 1c. Read live party Pokémon levels from bottom HUD party strip (`li[data-uid] .pm-team-head span`)
    const teamItems = document.querySelectorAll("li[data-uid]");
    teamItems.forEach((li) => {
      const uidRaw = li.getAttribute("data-uid");
      if (!uidRaw) return;
      const uid = Number(uidRaw);
      if (!Number.isFinite(uid)) return;
      const headSpan = li.querySelector(".pm-team-head > span");
      const txt = headSpan?.textContent?.trim() ?? "";
      const m = txt.match(/(?:lv|nv)\.?\s*(\d{1,3})/i);
      if (m) {
        const lv = Number(m[1]);
        if (Number.isFinite(lv) && lv >= 1 && lv <= 200) {
          domPartyLevels[uid] = lv;
        }
      }
    });
  } catch {
    // ignore
  }

  try {
    // 2. Read live "Esta Sessão" DOM widget (.pm-stats + .pm-run-time), skipping hidden containers
    const statsBox = document.querySelector(".pm-stats");
    if (statsBox && !statsBox.closest("[hidden]")) {
      const parent = statsBox.parentElement;
      const timeTxt = parent?.querySelector(".pm-run-time")?.textContent ?? "";
      const minMatch = timeTxt.match(/(\d+)\s*min/i);
      const elapsedMin = minMatch ? Number(minMatch[1]) : 0;

      let trainerXpPerHour = 0;
      let isTrainerXp = false;
      let profitPerHour = 0;
      let kills = 0;
      let throwsCount = 0;
      let caught = 0;
      let shiny = 0;
      let faints = 0;

      const children = Array.from(statsBox.children);
      for (const cell of children) {
        const labelTxt = (cell.querySelector("small")?.textContent ?? cell.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const valEl = cell.querySelector("b, strong");
        if (valEl?.querySelector(".pm-wait")) continue;
        const valTxt = valEl?.textContent ?? cell.textContent ?? "";

        if (cell.classList.contains("xp") || labelTxt.includes("xp/h")) {
          const parsed = parsePtCompactNum(valTxt);
          if (parsed !== null) {
            trainerXpPerHour = Math.max(0, parsed);
            isTrainerXp = labelTxt.includes("seu xp/h") || labelTxt.includes("trainer xp/h");
          }
        } else if (cell.classList.contains("gold") || labelTxt.includes("lucro") || labelTxt.includes("profit")) {
          const parsed = parsePtCompactNum(valTxt);
          if (parsed !== null) profitPerHour = parsed;
        } else if (cell.classList.contains("kills") || labelTxt.includes("abate") || labelTxt.includes("kill")) {
          const parsed = parsePtCompactNum(valTxt);
          if (parsed !== null) kills = Math.max(0, parsed);
        } else if (cell.classList.contains("throws") || labelTxt.includes("arremess") || labelTxt.includes("throw")) {
          const parsed = parsePtCompactNum(valTxt);
          if (parsed !== null) throwsCount = Math.max(0, parsed);
        } else if (cell.classList.contains("dex") || labelTxt.includes("captur") || labelTxt.includes("caught")) {
          const parts = valTxt.split("·");
          const parsed = parsePtCompactNum(parts[0] ?? "");
          if (parsed !== null) caught = Math.max(0, parsed);
          const shMatch = valTxt.match(/✦\s*(\d+)/);
          if (shMatch) shiny = Math.max(0, Number(shMatch[1]));
        } else if (cell.classList.contains("down") || labelTxt.includes("desmaio") || labelTxt.includes("faint")) {
          const parsed = parsePtCompactNum(valTxt);
          if (parsed !== null) faints = Math.max(0, parsed);
        }
      }

      if (trainerXpPerHour > 0 || (kills > 0 && elapsedMin >= 1)) {
        domSession = {
          elapsedMs: Math.max(60_000, elapsedMin * 60_000),
          trainerXpPerHour,
          profitPerHour,
          kills,
          faints,
          caught,
          throws: throwsCount,
          shiny,
          isTrainerXp,
        };
      }
    }
  } catch {
    // ignore
  }

  return { hudXpBonusPercent, hudTrainerLevel, hudTrainerXpPct, domPartyLevels, domSession };
}

function reconcileDomLevels(
  hudTrainerLevel: number | null,
  domPartyLevels: Record<number, number>
): boolean {
  if (!isDomAlignedWithCurrentTrainer()) return false;
  let changed = false;
  if (hudTrainerLevel !== null && (store.trainerLevel === null || hudTrainerLevel > store.trainerLevel)) {
    store.trainerLevel = hudTrainerLevel;
    store.trainerXp = null;
    store.trainerXpNeeded = null;
    store.playerStats = {
      ...(store.playerStats ?? {}),
      level: hudTrainerLevel,
      experience: undefined,
      experienceNeeded: undefined,
    };
    changed = true;
  }
  const ps = store.pokeState;
  if (ps && Array.isArray(ps.party)) {
    const party = ps.party as Record<string, unknown>[];
    let partyChanged = false;
    const nextParty = party.map((mon) => {
      const uid = typeof mon.uid === "number" ? mon.uid : null;
      if (uid === null) return mon;
      const domLv = domPartyLevels[uid];
      const curLv = typeof mon.lv === "number" ? mon.lv : 1;
      // DOM displays effective level = min(realLv, trainerLevel), so only bump upward (never lower realLv!)
      if (typeof domLv === "number" && domLv > curLv) {
        partyChanged = true;
        return { ...mon, lv: domLv };
      }
      return mon;
    });
    if (partyChanged) {
      store.pokeState = { ...ps, party: nextParty };
      changed = true;
    }
  }
  return changed;
}

function emitSnapshotNow() {
  if (!store.pokeState && !store.playerStats) return;
  store.lastBroadcastAt = Date.now();
  const { xphTabela, estaSessao } = readLocalSessionData();
  const alignedDom = isDomAlignedWithCurrentTrainer();
  const { hudXpBonusPercent, hudTrainerLevel, hudTrainerXpPct, domPartyLevels, domSession } = alignedDom
    ? readDomHudExtras()
    : { hudXpBonusPercent: null, hudTrainerLevel: null, hudTrainerXpPct: null, domPartyLevels: {}, domSession: null };
  reconcileDomLevels(hudTrainerLevel, domPartyLevels);
  const urgentFp = computeUrgentFingerprint();
  store.lastUrgentFingerprint = urgentFp;
  store.lastFingerprint = computeFingerprint(urgentFp);

  window.postMessage(
    {
      channel: "pokehunt-analyzer-main",
      type: "snapshot",
      payload: {
        pokeState: store.pokeState,
        playerStats: {
          ...(store.playerStats ?? {}),
          level: store.trainerLevel ?? (store.playerStats?.level as number | undefined),
          experience: store.trainerXp ?? (store.playerStats?.experience as number | undefined),
          experienceNeeded:
            store.trainerXpNeeded ?? (store.playerStats?.experienceNeeded as number | undefined),
          hudTrainerXpPct: hudTrainerXpPct ?? undefined,
          gold: store.gold ?? (store.playerStats?.gold as number | undefined),
          bestiaryBonusPercent:
            store.bestiaryBonusPercent ?? (store.playerStats?.bestiaryBonusPercent as number | undefined),
          hudXpBonusPercent: hudXpBonusPercent ?? undefined,
        },
        huntAnalyzer: store.huntAnalyzer,
        estaSessao,
        domSession,
        currentHuntId: store.currentHuntId,
        trainerName: readHudTrainerName(),
        trainerLevel: store.trainerLevel,
        xphTabela,
      },
    },
    "*"
  );
}

function emitMetaUpdate(section: string, data: unknown) {
  if (!store.drawerOpen) return;
  window.postMessage(
    {
      channel: "pokehunt-analyzer-main",
      type: "meta-update",
      section,
      data,
      updatedAt: Date.now(),
    },
    "*"
  );
}

function flushAllMetaIfOpen() {
  if (!store.drawerOpen) return;
  if (Object.keys(store.meta.placar).length > 0 || store.meta.serverTrainers !== null) {
    emitMetaUpdate("placar", {
      placar: store.meta.placar,
      serverTrainers: store.meta.serverTrainers,
    });
  }
  if (store.meta.boards) emitMetaUpdate("boards", store.meta.boards);
  if (store.meta.glRank) emitMetaUpdate("glRank", store.meta.glRank);
  if (store.meta.events) emitMetaUpdate("events", store.meta.events);
  if (Object.keys(store.meta.marketBuckets).length > 0) {
    emitMetaUpdate("marketBuckets", store.meta.marketBuckets);
  }
}

function scheduleBroadcastIfChanged(forceUrgent = false) {
  const urgentFp = computeUrgentFingerprint();
  const fp = computeFingerprint(urgentFp);
  const isUrgent = forceUrgent || urgentFp !== store.lastUrgentFingerprint;

  if (!isUrgent && fp === store.lastFingerprint) return;
  store.lastUrgentFingerprint = urgentFp;
  store.lastFingerprint = fp;

  // Non-urgent continuous updates (XP/HP ticks) only broadcast while drawer is open (or on first snapshot).
  // Urgent changes (level-up, evolution, trainer level, hunt/team change) ALWAYS update content.js latestSnapshot
  // so reopening the drawer is 100% up-to-date with zero lag!
  if (!isUrgent && !store.drawerOpen && store.lastBroadcastAt > 0) return;

  const minGap = isUrgent ? 250 : 1200;
  const elapsed = Date.now() - store.lastBroadcastAt;

  if (elapsed >= minGap) {
    if (store.pendingTimer !== null) {
      window.clearTimeout(store.pendingTimer);
      store.pendingTimer = null;
      store.pendingUrgent = false;
    }
    emitSnapshotNow();
  } else if (store.pendingTimer === null || (isUrgent && !store.pendingUrgent)) {
    if (store.pendingTimer !== null) window.clearTimeout(store.pendingTimer);
    store.pendingUrgent = isUrgent;
    store.pendingTimer = window.setTimeout(() => {
      store.pendingTimer = null;
      store.pendingUrgent = false;
      emitSnapshotNow();
    }, Math.max(50, minGap - elapsed));
  }
}

function updateMonInPokeState(
  uid: number,
  updater: (mon: Record<string, unknown>) => Record<string, unknown> | null
): boolean {
  const ps = store.pokeState;
  if (!ps) return false;
  if (Array.isArray(ps.party)) {
    const party = ps.party as Record<string, unknown>[];
    const idx = party.findIndex((m) => m && m.uid === uid);
    if (idx !== -1) {
      const updated = updater(party[idx]);
      if (!updated || updated === party[idx]) return false;
      const nextParty = party.slice();
      nextParty[idx] = updated;
      store.pokeState = { ...ps, party: nextParty };
      return true;
    }
  }
  if (Array.isArray(ps.box)) {
    const box = ps.box as Record<string, unknown>[];
    const idx = box.findIndex((m) => m && m.uid === uid);
    if (idx !== -1) {
      const updated = updater(box[idx]);
      if (!updated || updated === box[idx]) return false;
      const nextBox = box.slice();
      nextBox[idx] = updated;
      store.pokeState = { ...ps, box: nextBox };
      return true;
    }
  }
  return false;
}

function applyPokeProgressEvent(evObj: Record<string, unknown>): { touched: boolean; urgent: boolean } {
  const kind = evObj.kind;
  const ps = store.pokeState;
  if (typeof kind !== "string" || !ps) return { touched: false, urgent: false };

  if (kind === "level") {
    const uid = typeof evObj.uid === "number" ? evObj.uid : null;
    const lv = typeof evObj.lv === "number" ? evObj.lv : null;
    const sp = typeof evObj.sp === "string" && evObj.sp ? evObj.sp : null;
    if (uid !== null && lv !== null && lv >= 1) {
      const changed = updateMonInPokeState(uid, (m) => {
        const curLv = typeof m.lv === "number" ? m.lv : 1;
        const nextLv = Math.max(curLv, lv);
        const nextSp = sp ?? (m.sp as string);
        if (nextLv === curLv && nextSp === m.sp) return null;
        const next: Record<string, unknown> = { ...m, lv: nextLv, sp: nextSp };
        if (typeof evObj.xp === "number") next.xp = evObj.xp;
        else if (nextLv > curLv) delete next.xp; // Clear stale previous-level XP until authoritative poke-state
        return next;
      });
      return { touched: changed, urgent: changed };
    }
  } else if (kind === "evolved") {
    const uid = typeof evObj.uid === "number" ? evObj.uid : null;
    const to = typeof evObj.to === "string" && evObj.to ? evObj.to : null;
    if (uid !== null && to !== null) {
      const changed = updateMonInPokeState(uid, (m) => {
        if (m.sp === to) return null;
        // Clear stale move slots until authoritative poke-state arrives
        const next = { ...m, sp: to };
        delete next.gb;
        delete next.og;
        delete next.gr;
        return next;
      });
      return { touched: changed, urgent: changed };
    }
  } else if (kind === "xp") {
    const gain = typeof evObj.gain === "number" ? evObj.gain : 0;
    if (gain > 0) {
      let targetUid = typeof evObj.uid === "number" ? evObj.uid : null;
      if (targetUid === null && Array.isArray(ps.party)) {
        const party = ps.party as Record<string, unknown>[];
        if (typeof ps.active === "number" && ps.active >= 0 && party[ps.active]) {
          targetUid = typeof party[ps.active].uid === "number" ? (party[ps.active].uid as number) : null;
        } else if (typeof ps.titular === "number") {
          targetUid = ps.titular;
        } else if (party[0] && typeof party[0].uid === "number") {
          targetUid = party[0].uid as number;
        }
      }
      if (targetUid !== null) {
        const changed = updateMonInPokeState(targetUid, (m) => {
          if (typeof m.xp !== "number") return null;
          return { ...m, xp: m.xp + gain };
        });
        return { touched: changed, urgent: false };
      }
    }
  } else if (kind === "refined") {
    const uid = typeof evObj.uid === "number" ? evObj.uid : null;
    const rf = typeof evObj.rf === "number" ? evObj.rf : null;
    const cost = typeof evObj.cost === "number" ? evObj.cost : 0;
    let changed = false;
    if (uid !== null && rf !== null) {
      changed = updateMonInPokeState(uid, (m) => (m.rf === rf ? null : { ...m, rf }));
    }
    if (cost > 0 && store.pokeState && typeof store.pokeState.candy === "number") {
      store.pokeState = {
        ...store.pokeState,
        candy: Math.max(0, (store.pokeState.candy as number) - cost),
      };
      changed = true;
    }
    return { touched: changed, urgent: changed };
  } else if (kind === "fused") {
    const uid = typeof evObj.uid === "number" ? evObj.uid : null;
    const fu = typeof evObj.fu === "number" ? evObj.fu : null;
    const cost = typeof evObj.cost === "number" && evObj.cost > 0 ? evObj.cost : 0;
    const goldSpent = typeof evObj.gold === "number" && evObj.gold > 0 ? evObj.gold : 0;
    store.lastFusionResult = { uid: uid ?? -1, ok: evObj.ok === true, fu, at: Date.now() };
    let changed = false;
    // ALWAYS deduct candy & gold cost even when ok === false (failed fusion still consumes cost!)
    if (cost > 0 && store.pokeState && typeof store.pokeState.candy === "number") {
      store.pokeState = {
        ...store.pokeState,
        candy: Math.max(0, (store.pokeState.candy as number) - cost),
      };
      changed = true;
    }
    if (goldSpent > 0) {
      const curGold =
        typeof store.gold === "number"
          ? store.gold
          : typeof store.playerStats?.gold === "number"
            ? (store.playerStats.gold as number)
            : null;
      if (curGold !== null) {
        const nextGold = Math.max(0, curGold - goldSpent);
        store.gold = nextGold;
        if (store.playerStats) store.playerStats = { ...store.playerStats, gold: nextGold };
        changed = true;
      }
    }
    if (evObj.ok === true && uid !== null && fu !== null) {
      if (updateMonInPokeState(uid, (m) => (m.fu === fu ? null : { ...m, fu }))) {
        changed = true;
      }
    }
    return { touched: changed, urgent: changed };
  } else if (kind === "candy") {
    const total = typeof evObj.total === "number" ? evObj.total : null;
    if (total !== null && total !== ps.candy) {
      store.pokeState = { ...ps, candy: total };
      return { touched: true, urgent: true };
    }
  } else if (kind === "hp") {
    const uid = typeof evObj.uid === "number" ? evObj.uid : null;
    const hp = typeof evObj.hp === "number" ? evObj.hp : null;
    if (uid !== null && hp !== null) {
      const changed = updateMonInPokeState(uid, (m) => (m.hp === hp ? null : { ...m, hp }));
      return { touched: changed, urgent: false };
    }
  }

  return { touched: false, urgent: false };
}

function handlePokeEvent(evObj: Record<string, unknown>) {
  const kind = evObj.kind;
  if (typeof kind !== "string" || !PASSIVE_POKE_EVENTS.has(kind)) return;
  const now = Date.now();

  if (kind === "boards") {
    store.meta.boards = {
      boards: evObj.boards ?? {},
      month: evObj.month,
      shinyConta: evObj.shinyConta,
      week: evObj.week,
      me: evObj.me,
      hall: Array.isArray(evObj.hall) ? evObj.hall.slice(0, 30) : undefined,
      hallMe: evObj.hallMe,
      desafio: evObj.desafio ?? null,
      updatedAt: now,
    };
    emitMetaUpdate("boards", store.meta.boards);
  } else if (kind === "gl-rank") {
    const rawRows = Array.isArray(evObj.rows) ? evObj.rows : [];
    const rows = rawRows.slice(0, 40).map((r: Record<string, unknown>) => {
      const m = (r.mon && typeof r.mon === "object" ? r.mon : {}) as Record<string, unknown>;
      return {
        name: r.name,
        gym: r.gym,
        liga: r.liga,
        slot: r.slot,
        since: r.since,
        imuneAte: r.imuneAte,
        meu: Boolean(r.meu),
        mon: {
          sp: m.sp,
          lv: m.lv,
          sh: Boolean(m.sh),
          tier: inferTier(m.iv, m.tb, m.tr),
        },
      };
    });
    store.meta.glRank = {
      rows,
      me: evObj.me,
      left: typeof evObj.left === "number" ? evObj.left : 0,
      updatedAt: now,
    };
    emitMetaUpdate("glRank", store.meta.glRank);
  } else if (kind === "gyms") {
    const prev = (store.meta.events ?? {}) as Record<string, unknown>;
    store.meta.events = {
      ...prev,
      invasion: evObj.invasion ?? prev.invasion ?? null,
      updatedAt: now,
    };
    emitMetaUpdate("events", store.meta.events);
  } else if (kind === "market") {
    const q = (evObj.q && typeof evObj.q === "object" ? evObj.q : {}) as Record<string, unknown>;
    const sp = typeof q.sp === "string" ? q.sp : "";
    const shiny = Boolean(q.shiny);
    const tier = typeof q.tier === "string" && q.tier ? q.tier : null;
    const cur = q.cur === "coin" ? "coin" : "gold";
    // Store generic market browse pages in a single dedicated `__browse__` slot without polluting species quote LRU!
    const key = sp ? `${sp}|${shiny ? 1 : 0}|${tier ?? ""}|${cur}` : `__browse__|${cur}`;

    const rawRows = Array.isArray(evObj.rows) ? evObj.rows : [];
    const compactRows = [];
    for (const r of rawRows) {
      if (!r || typeof r !== "object") continue;
      const row = r as Record<string, unknown>;
      // Skip non-Pokémon goods/items (`mystic`, `pedra`, `house`)
      if (row.good !== undefined) continue;
      if (typeof row.sp !== "string" || typeof row.price !== "number") continue;
      const ivArr =
        Array.isArray(row.iv) && row.iv.length === 6 && row.iv.every((n) => typeof n === "number")
          ? (row.iv as number[])
          : undefined;
      const ivSum = ivArr ? ivArr.reduce((a, b) => a + b, 0) : undefined;
      compactRows.push({
        id: row.id,
        sp: row.sp,
        lv: typeof row.lv === "number" ? row.lv : 1,
        tier: inferTier(row.iv, row.tb, row.tr),
        iv: ivArr,
        ivSum,
        sh: Boolean(row.sh),
        fu: typeof row.fu === "number" ? row.fu : 0,
        rf: typeof row.rf === "number" ? row.rf : 0,
        hasSkin: Boolean(row.ms),
        price: row.price,
        cur: row.cur === "coin" ? "coin" : "gold",
        mine: Boolean(row.mine),
        held: Boolean(row.held),
      });
      if (compactRows.length >= MAX_MARKET_ROWS) break;
    }

    const histRaw = evObj.hist && typeof evObj.hist === "object" ? (evObj.hist as Record<string, unknown>) : null;
    const hist =
      histRaw && typeof histRaw.n === "number"
        ? {
            n: histRaw.n,
            avg: typeof histRaw.avg === "number" ? histRaw.avg : 0,
            min: typeof histRaw.min === "number" ? histRaw.min : 0,
            max: typeof histRaw.max === "number" ? histRaw.max : 0,
            last: histRaw.last,
          }
        : null;

    // LRU cap at 60 buckets
    const keys = Object.keys(store.meta.marketBuckets);
    if (keys.length >= MAX_MARKET_BUCKETS && !(key in store.meta.marketBuckets)) {
      let oldestKey = keys[0];
      let oldestAt = Number.MAX_SAFE_INTEGER;
      for (const k of keys) {
        const at = Number(store.meta.marketBuckets[k]?.fetchedAt ?? 0);
        if (at < oldestAt) {
          oldestAt = at;
          oldestKey = k;
        }
      }
      delete store.meta.marketBuckets[oldestKey];
    }

    const bucket = {
      key,
      sp,
      shiny,
      tier,
      cur,
      rows: compactRows,
      hist,
      fetchedAt: now,
    };
    store.meta.marketBuckets[key] = bucket;
    emitMetaUpdate("marketBucket", bucket);
  }
}

function handleDecodedMessages(msgs: Record<string, unknown>[]) {
  let touched = false;
  let urgent = false;
  for (const m of msgs) {
    if (m.type === "poke-event" && m.event && typeof m.event === "object") {
      const evObj = m.event as Record<string, unknown>;
      handlePokeEvent(evObj);
      const prog = applyPokeProgressEvent(evObj);
      if (prog.touched) touched = true;
      if (prog.urgent) urgent = true;
      continue;
    }
    if (m.type === "system-message") {
      if (m.template === "You advanced from level {from} to level {to}.") {
        const params = (m.params && typeof m.params === "object" ? m.params : {}) as Record<string, unknown>;
        const toLv = Number(params.to ?? 0);
        if (Number.isFinite(toLv) && toLv >= 1 && toLv !== store.trainerLevel) {
          store.trainerLevel = toLv;
          store.trainerXp = null;
          store.trainerXpNeeded = null;
          store.playerStats = {
            ...(store.playerStats ?? {}),
            level: toLv,
            experience: undefined,
            experienceNeeded: undefined,
          };
          touched = true;
          urgent = true;
        }
      }
      continue;
    }
    if (m.type === "player-vitals") {
      if (typeof m.experience === "number" && m.experience !== store.trainerXp) {
        store.trainerXp = m.experience;
        touched = true;
      }
      if (typeof m.experienceNeeded === "number" && m.experienceNeeded !== store.trainerXpNeeded) {
        store.trainerXpNeeded = m.experienceNeeded;
        touched = true;
      }
      continue;
    }
    if (m.type === "experience-gain") {
      if (
        store.myPlayerId !== null &&
        m.playerId === store.myPlayerId &&
        typeof m.value === "number" &&
        m.value > 0 &&
        store.trainerXp !== null
      ) {
        store.trainerXp += m.value;
        touched = true;
      }
      continue;
    }
    if (m.type === "bestiary-progress") {
      if (typeof m.bonusPercent === "number" && m.bonusPercent >= 0) {
        if (store.bestiaryBonusPercent !== m.bonusPercent) {
          store.bestiaryBonusPercent = m.bonusPercent;
          touched = true;
        }
      }
      continue;
    }
    if (m.type === "creature-appear") {
      const cr = m.creature as { id?: number; name?: string } | undefined;
      if (
        cr &&
        store.myPlayerId !== null &&
        cr.id === store.myPlayerId &&
        typeof cr.name === "string" &&
        cr.name.length >= 2 &&
        store.trainerName !== cr.name
      ) {
        store.trainerName = cr.name;
        touched = true;
      }
      continue;
    }
    if (m.type === "daily-reward-offer" || m.type === "daily-reward-claimed") {
      const prev = (store.meta.events ?? {}) as Record<string, unknown>;
      store.meta.events = {
        ...prev,
        dailyRewardAvailable: m.type === "daily-reward-offer",
        updatedAt: Date.now(),
      };
      emitMetaUpdate("events", store.meta.events);
      continue;
    }

    if (m.type === "poke-state" && m.state && typeof m.state === "object") {
      const incoming = m.state as Record<string, unknown>;
      const nextState: Record<string, unknown> = { ...(store.pokeState ?? {}), ...incoming };
      if (incoming.boxSame && store.pokeState && Array.isArray(store.pokeState.box)) {
        nextState.box = store.pokeState.box;
      }
      store.pokeState = nextState;
      touched = true;
    } else if (m.type === "inventory-delta" || m.type === "player-inventory") {
      if (typeof m.gold === "number" && m.gold !== store.gold) {
        store.gold = m.gold;
        touched = true;
      }
    } else if (m.type === "hunt-analyzer-update") {
      store.huntAnalyzer = m;
    } else if (m.type === "xp-scroll-state") {
      touched = true;
    } else if (m.type === "player-stats") {
      const nextLv = typeof m.level === "number" ? m.level : store.trainerLevel;
      const nextName = typeof m.name === "string" ? m.name : store.trainerName;
      const levelChanged = nextLv !== store.trainerLevel;
      if (levelChanged) {
        // F7A: Clear stale previous-level trainer XP unless this packet supplies new-level values
        store.trainerXp = typeof m.experience === "number" ? m.experience : null;
        store.trainerXpNeeded = typeof m.experienceNeeded === "number" ? m.experienceNeeded : null;
      } else {
        if (typeof m.experience === "number") store.trainerXp = m.experience;
        if (typeof m.experienceNeeded === "number") store.trainerXpNeeded = m.experienceNeeded;
      }
      if (typeof m.gold === "number") store.gold = m.gold;
      const prevPremiumPct = (store.playerStats?.premiumBonusPercent as number | undefined) ?? 0;
      const nextPremiumPct =
        typeof m.premiumBonusPercent === "number" ? m.premiumBonusPercent : prevPremiumPct;
      const prevScroll = (store.playerStats?.scrollBonusPercent as number | undefined) ?? 0;
      const nextScroll = typeof m.scrollBonusPercent === "number" ? m.scrollBonusPercent : prevScroll;
      const prevGuild = (store.playerStats?.guildBonusPercent as number | undefined) ?? 0;
      const nextGuild = typeof m.guildBonusPercent === "number" ? m.guildBonusPercent : prevGuild;
      const prevLevelBonus = (store.playerStats?.levelBonusPercent as number | undefined) ?? 0;
      const nextLevelBonus =
        typeof m.levelBonusPercent === "number" ? m.levelBonusPercent : prevLevelBonus;
      store.playerStats = {
        level: nextLv,
        name: nextName,
        experience: store.trainerXp ?? undefined,
        experienceNeeded: store.trainerXpNeeded ?? undefined,
        gold: typeof m.gold === "number" ? m.gold : store.gold ?? (store.playerStats?.gold as number | undefined),
        premium: nextPremiumPct > 0,
        premiumBonusPercent: nextPremiumPct,
        scrollBonusPercent: nextScroll,
        guildBonusPercent: nextGuild,
        levelBonusPercent: nextLevelBonus,
        xpScrollMs: typeof m.xpScrollMs === "number" ? m.xpScrollMs : (store.playerStats?.xpScrollMs as number | undefined),
      };
      if (
        levelChanged ||
        nextName !== store.trainerName ||
        nextPremiumPct !== prevPremiumPct ||
        nextScroll !== prevScroll ||
        nextGuild !== prevGuild ||
        nextLevelBonus !== prevLevelBonus ||
        typeof m.experience === "number"
      ) {
        store.trainerLevel = nextLv;
        store.trainerName = nextName;
        touched = true;
        if (levelChanged) urgent = true;
      }
    } else if (m.type === "instance-enter") {
      store.huntAnalyzer = null;
      const scenario = typeof m.scenarioId === "string" ? m.scenarioId : null;
      const rawHid = typeof m.huntId === "string" && m.huntId ? m.huntId : scenario;
      const hid = isHuntScenarioId(rawHid) ? rawHid : null;
      if (hid !== store.currentHuntId) {
        store.currentHuntId = hid;
        touched = true;
        urgent = true;
      }
    } else if (m.type === "welcome") {
      if (typeof m.playerId === "number" && store.myPlayerId !== null && store.myPlayerId !== m.playerId) {
        // Character switched / re-logged in same tab -> wipe previous character state cleanly & guard against stale Angular DOM
        if (store.pendingTimer !== null) {
          window.clearTimeout(store.pendingTimer);
          store.pendingTimer = null;
          store.pendingUrgent = false;
        }
        store.pokeState = null;
        store.playerStats = null;
        store.huntAnalyzer = null;
        store.gold = null;
        store.currentHuntId = null;
        store.trainerName = null;
        store.trainerLevel = null;
        store.trainerXp = null;
        store.trainerXpNeeded = null;
        store.bestiaryBonusPercent = null;
        store.lastFingerprint = "";
        store.lastUrgentFingerprint = "";
        store.lastDomSessionSig = "";
        store.lastFusionResult = null;
        store.domTrustAfter = Date.now() + 2500;
      }
      if (typeof m.playerId === "number") store.myPlayerId = m.playerId;
      if (typeof m.name === "string") store.trainerName = m.name;
      if (typeof m.level === "number") store.trainerLevel = m.level;
      if (typeof m.huntId === "string" && isHuntScenarioId(m.huntId)) store.currentHuntId = m.huntId;
      touched = true;
      urgent = true;
    }
  }
  if (store.stateWaiters.size > 0) {
    for (const fn of Array.from(store.stateWaiters)) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
  }
  if (touched) scheduleBroadcastIfChanged(urgent);
}

// Prevent duplicate bridge installation when both Chrome Extension and Userscript are enabled
const bridgeWin = window as unknown as { __POKEHUNT_ANALYZER_BRIDGE__?: boolean };
const BRIDGE_ALREADY_ACTIVE = Boolean(bridgeWin.__POKEHUNT_ANALYZER_BRIDGE__);
if (!BRIDGE_ALREADY_ACTIVE) {
  bridgeWin.__POKEHUNT_ANALYZER_BRIDGE__ = true;
}

// Spec-compliant Proxy wrapper on window.WebSocket
const NativeWS = window.WebSocket;
const WebSocketProxy = new Proxy(NativeWS, {
  construct(target, args: [string | URL, (string | string[])?]) {
    const ws = args.length > 1 && args[1] !== undefined ? new target(args[0], args[1]) : new target(args[0]);
    try {
      const urlStr = typeof args[0] === "string" ? args[0] : String(args[0] ?? "");
      if (urlStr.includes("/game-socket")) {
        store.socket = ws;
        ws.addEventListener("message", (ev: MessageEvent) => {
          try {
            const msgs = decodeServerPacket(ev.data);
            if (msgs.length > 0) handleDecodedMessages(msgs);
          } catch {
            // Never disrupt game socket handling
          }
        });
        ws.addEventListener("close", () => {
          if (store.socket === ws) {
            store.socket = null;
            store.boardsAbortToken++;
            store.marketAbortToken++;
          }
        });
      }
    } catch {
      // Never block socket creation
    }
    return ws;
  },
});

if (!BRIDGE_ALREADY_ACTIVE) {
  window.WebSocket = WebSocketProxy;
}

function sendToSocket(msg: { type: string; [k: string]: unknown }): boolean {
  if (!store.socket || store.socket.readyState !== NativeWS.OPEN) return false;
  const encoded = encodeClientPacket(msg);
  if (!encoded) return false;
  store.socket.send(encoded);
  return true;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitForState(pred: () => boolean, timeoutMs: number): Promise<boolean> {
  if (pred()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      store.stateWaiters.delete(check);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const check = () => {
      if (pred()) finish(true);
    };
    const timer = window.setTimeout(() => finish(pred()), timeoutMs);
    store.stateWaiters.add(check);
  });
}

function findMonInStore(uid: number): { mon: Record<string, unknown>; inParty: boolean } | null {
  const ps = store.pokeState;
  if (!ps) return null;
  if (Array.isArray(ps.party)) {
    const hit = (ps.party as Record<string, unknown>[]).find((m) => m && m.uid === uid);
    if (hit) return { mon: hit, inParty: true };
  }
  if (Array.isArray(ps.box)) {
    const hit = (ps.box as Record<string, unknown>[]).find((m) => m && m.uid === uid);
    if (hit) return { mon: hit, inParty: false };
  }
  return null;
}

// Enforce PokéHunt's strict 1-per-species party rule (`Uc()` in chunk-game.js) before every `party-set`!
function dedupePartyUidsBySpecies(uids: number[], leadUid?: number): number[] {
  const ordered =
    typeof leadUid === "number" && uids.includes(leadUid)
      ? [leadUid, ...uids.filter((u) => u !== leadUid)]
      : uids;
  const seenSp = new Set<string>();
  const out: number[] = [];
  for (const u of ordered) {
    if (out.length >= 6) break;
    const info = findMonInStore(u);
    if (!info) continue;
    const sp = typeof info.mon.sp === "string" ? info.mon.sp : "";
    if (sp && seenSp.has(sp)) continue;
    if (sp) seenSp.add(sp);
    out.push(u);
  }
  return out;
}

function isProtectedO5(mon: Record<string, unknown>): boolean {
  const ps = store.pokeState as { listed?: (number | { uid?: number })[] } | null;
  const listedSet = new Set<number>();
  if (Array.isArray(ps?.listed)) {
    for (const x of ps!.listed) {
      if (typeof x === "number") listedSet.add(x);
      else if (x && typeof x === "object" && typeof x.uid === "number") listedSet.add(x.uid);
    }
  }
  return Boolean(
    mon.sh ||
      mon.fv ||
      (mon.ms !== undefined && mon.ms !== false) ||
      (mon.sk !== undefined && mon.sk !== "") ||
      (typeof mon.rf === "number" && mon.rf > 0) ||
      (typeof mon.nk === "string" && mon.nk.trim().length > 0) ||
      mon.fd ||
      mon.lockTier ||
      (typeof mon.uid === "number" && listedSet.has(mon.uid))
  );
}

// Exact PokéHunt `la` stone/token map for pre-checking before burning candies!
const BRIDGE_EVOLUTION_STONE_MAP: Record<string, string> = {
  raichu: "thunder",
  jolteon: "thunder",
  nidoqueen: "moon",
  nidoking: "moon",
  clefable: "moon",
  wigglytuff: "moon",
  ninetales: "fire",
  arcanine: "fire",
  flareon: "fire",
  vileplume: "leaf",
  victreebel: "leaf",
  exeggutor: "leaf",
  poliwrath: "water",
  cloyster: "water",
  starmie: "water",
  vaporeon: "water",
  alakazam: "token",
  machamp: "token",
  golem: "token",
  gengar: "token",
};

// Exact PokéHunt ZE/EB Master Ball safety validator
function validateBolasPayload(raw: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const validBalls = new Set(["free", "poke", "great", "ultra", "master"]);
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const r = item as Record<string, unknown>;
    if (typeof r.bola !== "string" || !validBalls.has(r.bola) || seen.has(r.bola)) return null;
    seen.add(r.bola);
    const on = Boolean(r.on);
    const ou = Array.isArray(r.ou) ? (r.ou as Record<string, unknown>[][]).slice(0, 3) : [];
    // ZE/EB Master Ball safety: NEVER allow Master Ball on=true without shiny or tier >= 3 on every OR branch!
    if (r.bola === "master" && on) {
      const safe =
        ou.length > 0 &&
        ou.every(
          (g) =>
            Array.isArray(g) &&
            g.length > 0 &&
            g.some((c) => c && (c.t === "shiny" || (c.t === "tier" && typeof c.v === "number" && c.v >= 3)))
        );
      if (!safe) return null;
    }
    out.push({ bola: r.bola, on, ou });
  }
  return out;
}

// Read-only authenticated HTTP Placar fetch (0 WebSocket traffic, spaced 350ms, per-category 25s cooldown)
async function fetchLivePlacar(cats: string[]): Promise<{ ok: boolean; message: string }> {
  if (store.placarBusy) {
    return { ok: false, message: "Consulta do ranking já está em andamento..." };
  }
  const now = Date.now();
  const toFetch = cats.filter(
    (c) => !(c in store.meta.placar) || now - (store.cooldowns[`placar:${c}`] ?? 0) >= 25_000
  );
  if (toFetch.length === 0) {
    flushAllMetaIfOpen();
    return { ok: true, message: "Ranking já está atualizado (aguarde 25s para nova consulta)." };
  }

  store.placarBusy = true;
  let loaded = 0;
  try {
    if (store.meta.serverTrainers === null || now - (store.cooldowns["trainers"] ?? 0) >= 60_000) {
      try {
        const trRes = await fetch("/api/porta/treinadores", { credentials: "include" });
        if (trRes.ok) {
          const trJson = await trRes.json();
          if (typeof trJson?.treinadores === "number") {
            store.meta.serverTrainers = trJson.treinadores;
            store.cooldowns["trainers"] = Date.now();
          }
        }
      } catch {
        // optional
      }
    }

    for (const cat of toFetch) {
      const res = await fetch(`/api/poke/placar?cat=${encodeURIComponent(cat)}`, {
        credentials: "include",
      });
      if (res.status === 401) {
        return { ok: false, message: "Faça login em pokehunt.com.br/game para carregar o ranking ao vivo." };
      }
      if (res.status === 429) {
        break;
      }
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.linhas)) {
          store.meta.placar[cat] = {
            cat,
            at: json.at ?? Date.now(),
            total: json.total ?? 0,
            linhas: json.linhas.slice(0, 50),
            eu: json.eu,
            lideres: json.lideres,
          };
          store.cooldowns[`placar:${cat}`] = Date.now();
          loaded++;
        }
      }
      await wait(350);
    }

    emitMetaUpdate("placar", {
      placar: store.meta.placar,
      serverTrainers: store.meta.serverTrainers,
    });

    if (loaded === 0) {
      return { ok: false, message: "Não foi possível carregar o placar agora. Tente novamente em instantes." };
    }
    return { ok: true, message: `Ranking ao vivo atualizado (${loaded} categoria${loaded > 1 ? "s" : ""})!` };
  } catch (err) {
    return { ok: false, message: `Erro ao buscar ranking: ${String(err)}` };
  } finally {
    store.placarBusy = false;
  }
}

function setDomPollActive(active: boolean) {
  if (store.domPollTimer !== null) {
    window.clearInterval(store.domPollTimer);
    store.domPollTimer = null;
  }
  if (!active) return;
  store.domPollTimer = window.setInterval(() => {
    if (!store.drawerOpen || (!store.pokeState && !store.playerStats)) return;
    if (!isDomAlignedWithCurrentTrainer()) return;
    const { hudXpBonusPercent, hudTrainerLevel, hudTrainerXpPct, domPartyLevels, domSession } =
      readDomHudExtras();
    const lvChanged = reconcileDomLevels(hudTrainerLevel, domPartyLevels);
    const partyDomSig = Object.entries(domPartyLevels)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([u, l]) => `${u}:${l}`)
      .join(",");
    const sig = `${hudXpBonusPercent ?? ""}|${hudTrainerLevel ?? ""}|${hudTrainerXpPct ?? ""}|${partyDomSig}|${domSession?.trainerXpPerHour ?? 0}|${domSession?.kills ?? 0}|${domSession?.profitPerHour ?? 0}|${domSession?.faints ?? 0}`;
    if (lvChanged || sig !== store.lastDomSessionSig) {
      store.lastDomSessionSig = sig;
      emitSnapshotNow();
    }
  }, 2000);
}

if (!BRIDGE_ALREADY_ACTIVE) window.addEventListener("message", async (ev: MessageEvent) => {
  if (ev.source !== window || ev.data?.channel !== "pokehunt-analyzer-cmd") return;
  const { reqId, command } = ev.data;

  const reply = (ok: boolean, message: string) => {
    window.postMessage(
      { channel: "pokehunt-analyzer-main", type: "cmd-reply", reqId, ok, message },
      "*"
    );
  };

  if (command?.kind === "drawer-state") {
    store.drawerOpen = Boolean(command.open);
    setDomPollActive(store.drawerOpen);
    if (store.drawerOpen) {
      emitSnapshotNow();
      flushAllMetaIfOpen();
    } else {
      store.boardsAbortToken++;
      store.marketAbortToken++;
    }
    return;
  }

  if (command?.kind === "request-snapshot") {
    emitSnapshotNow();
    flushAllMetaIfOpen();
    reply(Boolean(store.pokeState), store.pokeState ? "Sincronizado." : "Aguardando login no jogo.");
    return;
  }

  if (command?.kind === "cancel-market-quotes") {
    store.marketAbortToken++;
    reply(true, "Cotação cancelada.");
    return;
  }

  // Read-only HTTP Placar fetch (independent of cmdBusy & WS)
  if (command?.kind === "fetch-placar") {
    const cats =
      Array.isArray(command.cats) && command.cats.length > 0
        ? (command.cats as string[]).slice(0, 6)
        : ["time", "xph", "forte", "lv"];
    const res = await fetchLivePlacar(cats);
    reply(res.ok, res.message);
    return;
  }

  // Read-only WS Boards & Gym Leaders fetch (30s cooldown, own abort token)
  if (command?.kind === "fetch-boards") {
    if (!store.socket || store.socket.readyState !== NativeWS.OPEN) {
      reply(false, "Conexão do jogo não está aberta.");
      return;
    }
    const now = Date.now();
    if (now - (store.cooldowns["boards"] ?? 0) < 25_000) {
      flushAllMetaIfOpen();
      reply(true, "Placar de eventos já está atualizado.");
      return;
    }
    store.cooldowns["boards"] = now;
    const token = ++store.boardsAbortToken;
    sendToSocket({ type: "poke-action", action: { op: "boards" } });
    await wait(400);
    if (token === store.boardsAbortToken && store.drawerOpen) {
      sendToSocket({ type: "poke-action", action: { op: "gyms" } });
    }
    await wait(400);
    if (token === store.boardsAbortToken && store.drawerOpen) {
      sendToSocket({ type: "poke-action", action: { op: "gl-ranking" } });
    }
    reply(true, "Consultando eventos e líderes do servidor...");
    return;
  }

  // Read-only abortable Market Quotes queue (<= 12 keys, 450ms spacing, 12s cooldown, own abort token)
  if (command?.kind === "fetch-market-quotes") {
    if (!store.socket || store.socket.readyState !== NativeWS.OPEN) {
      reply(false, "Conexão do jogo não está aberta.");
      return;
    }
    if (document.querySelector(".pk-mercado-janela:not([hidden])")) {
      reply(false, "Feche a janela do Mercado do jogo antes de cotar em lote para não interferir na sua busca.");
      return;
    }
    const now = Date.now();
    if (now - (store.cooldowns["mk-quotes"] ?? 0) < 12_000) {
      reply(false, "Aguarde alguns segundos antes de cotar novamente.");
      return;
    }
    const rawKeys = Array.isArray(command.keys) ? command.keys.slice(0, MAX_QUOTE_KEYS) : [];
    if (rawKeys.length === 0) {
      reply(true, "Todos os seus Pokémon de destaque já estão cotados!");
      return;
    }
    store.cooldowns["mk-quotes"] = now;
    const token = ++store.marketAbortToken;
    let sent = 0;
    for (const k of rawKeys) {
      if (token !== store.marketAbortToken || !store.drawerOpen || store.cmdBusy) break;
      if (!k || typeof k.sp !== "string") continue;
      const action: Record<string, unknown> = {
        op: "mk-list",
        sp: k.sp,
        shiny: Boolean(k.shiny),
        sort: "price",
        page: 0,
      };
      if (typeof k.tier === "string" && k.tier) action.tier = k.tier;
      if (k.cur === "coin") action.cur = "coin";
      if (sendToSocket({ type: "poke-action", action })) {
        sent++;
      } else {
        break;
      }
      await wait(450);
    }
    reply(sent > 0, sent > 0 ? `Cotações solicitadas para ${sent} espécies no Mercado!` : "Cotação interrompida.");
    return;
  }

  // Write actions ALWAYS preempt background market/boards polling
  store.boardsAbortToken++;
  store.marketAbortToken++;

  if (store.cmdBusy) {
    reply(false, "Aguarde o comando anterior terminar...");
    return;
  }

  if (!store.socket || store.socket.readyState !== NativeWS.OPEN) {
    reply(false, "Conexão do jogo não está aberta. Entre em pokehunt.com.br/game primeiro.");
    return;
  }

  store.cmdBusy = true;
  try {
    const stripTackle = (rules: unknown[]) =>
      rules.filter((r) => !(r && typeof r === "object" && (r as { id?: string }).id === "tackle"));

    if (command.kind === "equip-team" || command.kind === "equip-and-hunt") {
      if (Array.isArray(command.uids) && command.uids.length > 0) {
        const cleanUids = dedupePartyUidsBySpecies(command.uids as number[], command.leadUid as number | undefined);
        const uidsToSend = cleanUids.length > 0 ? cleanUids : (command.uids as number[]);
        if (!sendToSocket({ type: "poke-action", action: { op: "party-set", uids: uidsToSend, pin: true } })) {
          reply(false, "Conexão perdida ao trocar o time.");
          return;
        }
        await wait(120);
      }
      if (typeof command.leadUid === "number") {
        if (!sendToSocket({ type: "poke-action", action: { op: "set-active", uid: command.leadUid } })) {
          reply(false, "Conexão perdida ao definir o titular.");
          return;
        }
        await wait(120);
      }
      if (typeof command.leadUid === "number" && Array.isArray(command.moveRules)) {
        sendToSocket({
          type: "poke-action",
          action: { op: "golpe-regras", uid: command.leadUid, regras: stripTackle(command.moveRules) },
        });
        await wait(120);
      }
      if (command.kind === "equip-and-hunt" && typeof command.huntId === "string") {
        // Compute authoritative inHuntNow directly from live store.currentHuntId (never send change-hunt from main-city!)
        const actuallyInHunt = store.currentHuntId !== null;
        const type = actuallyInHunt ? "change-hunt" : "start-hunt";
        const ok = sendToSocket({ type, huntId: command.huntId, tier: 0 });
        reply(ok, ok ? "Time, golpes e caçada enviados ao PokéHunt!" : "Falha ao trocar caçada.");
      } else {
        reply(true, "Time e prioridades de golpes enviados ao PokéHunt!");
      }
    } else if (command.kind === "apply-moves") {
      const ok = sendToSocket({
        type: "poke-action",
        action: {
          op: "golpe-regras",
          uid: command.leadUid,
          regras: Array.isArray(command.moveRules) ? stripTackle(command.moveRules) : [],
        },
      });
      reply(ok, ok ? "Prioridades de golpes atualizadas no jogo!" : "Falha ao atualizar golpes.");
    } else if (command.kind === "apply-eq") {
      const ok = sendToSocket({
        type: "poke-action",
        action: { op: "eq", eq: command.eq },
      });
      reply(ok, ok ? "Regras de Auto-Switch enviadas ao jogo!" : "Falha ao aplicar Auto-Switch.");
    } else if (command.kind === "apply-potions" && Array.isArray(command.pocoes)) {
      const ok = sendToSocket({
        type: "poke-action",
        action: { op: "pocoes", pocoes: command.pocoes },
      });
      reply(ok, ok ? "Regras de Poções otimizadas e enviadas ao PokéHunt!" : "Falha ao ajustar poções.");
    } else if (command.kind === "apply-bolas") {
      const validated = validateBolasPayload(command.bolas);
      if (!validated) {
        reply(false, "Configuração de Pokébolas bloqueada por trava de segurança (verifique Master Ball).");
        return;
      }
      const ok = sendToSocket({
        type: "poke-action",
        action: { op: "bolas", bolas: validated },
      });
      reply(ok, ok ? "Regras de Pokébolas aplicadas no PokéHunt!" : "Falha ao aplicar Pokébolas.");
    } else if (command.kind === "set-offline-hunt" && typeof command.hunt === "string" && command.hunt) {
      const ok = sendToSocket({
        type: "poke-action",
        action: { op: "offline-hunt", hunt: command.hunt },
      });
      reply(ok, ok ? "Caçada Offline sincronizada no PokéHunt!" : "Falha ao sincronizar caçada offline.");
    } else if (command.kind === "execute-upgrade" && typeof command.uid === "number") {
      const uid = command.uid as number;
      const doneParts: string[] = [];
      const evolveChain: string[] = Array.isArray(command.evolveChain)
        ? (command.evolveChain as unknown[]).filter((s): s is string => typeof s === "string" && s.length > 0)
        : [];

      // PRE-CHECK 1: Exact per-stone `pokeState.pedras[stoneKey]` verification BEFORE spending any candy/gold!
      const livePedras = (store.pokeState?.pedras && typeof store.pokeState.pedras === "object"
        ? store.pokeState.pedras
        : null) as Record<string, number> | null;
      if (evolveChain.length > 0 && livePedras !== null) {
        const neededMap: Record<string, number> = {};
        for (const toSp of evolveChain) {
          const sk = BRIDGE_EVOLUTION_STONE_MAP[toSp];
          if (sk) neededMap[sk] = (neededMap[sk] ?? 0) + 1;
        }
        for (const [sk, qty] of Object.entries(neededMap)) {
          if ((livePedras[sk] ?? 0) < qty) {
            reply(false, `Falta item de evolução (${sk}) no inventário — nenhum Rare Candy ou ouro foi gasto!`);
            return;
          }
        }
      }

      const targetCandies =
        typeof command.useCandies === "number" && command.useCandies > 0
          ? Math.min(100, Math.floor(command.useCandies))
          : 0;
      let remainingBuy =
        typeof command.buyCandies === "number" && command.buyCandies > 0
          ? Math.min(200, Math.floor(command.buyCandies))
          : 0;

      const buyCandyBatches = async (qty: number): Promise<boolean> => {
        let rem = qty;
        while (rem > 0) {
          const batch = Math.min(100, rem);
          const beforeCandy =
            typeof store.pokeState?.candy === "number" ? (store.pokeState.candy as number) : 0;
          if (!sendToSocket({ type: "poke-action", action: { op: "buy-candy", count: batch } })) {
            reply(false, "Conexão perdida ao comprar Rare Candies.");
            return false;
          }
          const boughtOk = await waitForState(
            () =>
              typeof store.pokeState?.candy === "number" &&
              (store.pokeState.candy as number) > beforeCandy,
            2500
          );
          if (!boughtOk) {
            emitSnapshotNow();
            reply(false, "Compra de Rare Candies não confirmada pelo servidor (verifique PokeGold).");
            return false;
          }
          rem -= batch;
        }
        return true;
      };

      // 1. Optional Safe Fusion BEFORE evolution (buys ONLY fusion candy shortfall before fuse,
      //    and MUST confirm ok === true before buying level candies or evolving!)
      if (typeof command.fuseCopyUid === "number" && command.fuseCopyUid !== uid) {
        const copyInfo = findMonInStore(command.fuseCopyUid);
        if (!copyInfo) {
          reply(false, "Cópia de fusão não encontrada na conta. Upgrade cancelado por segurança.");
          return;
        }
        if (isProtectedO5(copyInfo.mon)) {
          reply(false, "Cópia de fusão está protegida (Shiny/Fav/Skin/Refinada/Apelido/Pasta/Mercado). Cancelado!");
          return;
        }
        const prevFu = Number(findMonInStore(uid)?.mon?.fu ?? 0);
        const fuseCandiesNeeded = 10 * (prevFu + 1);
        const curCandiesBeforeFuse =
          typeof store.pokeState?.candy === "number" ? (store.pokeState.candy as number) : 0;
        const missingForFuse = Math.max(0, fuseCandiesNeeded - curCandiesBeforeFuse);
        if (missingForFuse > 0) {
          if (remainingBuy < missingForFuse) {
            reply(
              false,
              `Rare Candies insuficientes para a fusão +${prevFu + 1} (precisa de ${fuseCandiesNeeded}, você tem ${curCandiesBeforeFuse}).`
            );
            return;
          }
          const boughtFuseOk = await buyCandyBatches(missingForFuse);
          if (!boughtFuseOk) return;
          remainingBuy -= missingForFuse;
          doneParts.push(`+${missingForFuse} candies p/ fusão`);
        }

        const partyArr = Array.isArray(store.pokeState?.party) ? (store.pokeState!.party as unknown[]) : [];
        if (copyInfo.inParty) {
          if (partyArr.length <= 1) {
            reply(false, "Não é possível mover o único Pokémon do time para o PC.");
            return;
          }
          sendToSocket({ type: "poke-action", action: { op: "to-box", uid: command.fuseCopyUid } });
          await waitForState(() => findMonInStore(command.fuseCopyUid)?.inParty === false, 2000);
        }
        const sentAt = Date.now();
        if (!sendToSocket({ type: "poke-action", action: { op: "fuse", uid, copy: command.fuseCopyUid } })) {
          reply(false, "Conexão perdida ao iniciar fusão.");
          return;
        }
        const gotResult = await waitForState(
          () =>
            (store.lastFusionResult !== null &&
              store.lastFusionResult.uid === uid &&
              store.lastFusionResult.at >= sentAt) ||
            Number(findMonInStore(uid)?.mon?.fu ?? 0) > prevFu,
          3500
        );
        const succeeded =
          Number(findMonInStore(uid)?.mon?.fu ?? 0) > prevFu ||
          Boolean(store.lastFusionResult && store.lastFusionResult.uid === uid && store.lastFusionResult.at >= sentAt && store.lastFusionResult.ok);
        if (!gotResult) {
          emitSnapshotNow();
          reply(false, "Sem confirmação da fusão pelo servidor. Evolução interrompida por segurança.");
          return;
        }
        if (!succeeded) {
          emitSnapshotNow();
          reply(false, "A fusão falhou (Pokémon preservados). Evolução e compra de candies de nível interrompidas!");
          return;
        }
        doneParts.push(`fusão +${prevFu + 1} concluída`);
      }

      // 2. Optional Rare Candy purchase for leveling (runs ONLY after fusion succeeded or without fusion!)
      if (remainingBuy > 0) {
        const curCandies =
          typeof store.pokeState?.candy === "number" ? (store.pokeState.candy as number) : 0;
        const actualBuy =
          targetCandies > 0 ? Math.min(remainingBuy, Math.max(0, targetCandies - curCandies)) : remainingBuy;
        if (actualBuy > 0) {
          const boughtLvOk = await buyCandyBatches(actualBuy);
          if (!boughtLvOk) return;
          doneParts.push(`+${actualBuy} candies comprados`);
        }
      }

      // 3. Optional Rare Candy feeding loop (checks stock > 0 AND awaits server level/candy confirmation!)
      if (targetCandies > 0) {
        const capLv = Math.min(
          typeof command.targetLv === "number" && command.targetLv >= 1 ? Math.floor(command.targetLv) : 100,
          Math.min(100, store.trainerLevel ?? 100)
        );
        let fed = 0;
        for (let i = 0; i < targetCandies; i++) {
          const cur = findMonInStore(uid)?.mon;
          const curLv = typeof cur?.lv === "number" ? (cur.lv as number) : 0;
          const curCandy = typeof store.pokeState?.candy === "number" ? (store.pokeState.candy as number) : 0;
          if (curLv >= capLv || curCandy <= 0) break;
          if (!sendToSocket({ type: "poke-action", action: { op: "candy", uid } })) {
            reply(false, `Conexão perdida após usar ${fed} Rare Candies.`);
            return;
          }
          const confirmed = await waitForState(() => {
            const mNow = findMonInStore(uid)?.mon;
            const lvNow = typeof mNow?.lv === "number" ? (mNow.lv as number) : 0;
            const cNow = typeof store.pokeState?.candy === "number" ? (store.pokeState.candy as number) : 0;
            return lvNow > curLv || cNow < curCandy;
          }, 1500);
          if (!confirmed) break;
          fed++;
          await wait(90);
        }
        if (fed > 0) {
          doneParts.push(`${fed} Rare ${fed === 1 ? "Candy usado" : "Candies usados"}`);
          await wait(160);
        }
      }

      // 4. Optional Evolution chain (verifies actual `mon.sp === toSp` from server!)
      if (evolveChain.length > 0) {
        let evolvedTo: string | null = null;
        for (const toSp of evolveChain) {
          const curSp = findMonInStore(uid)?.mon?.sp;
          if (curSp === toSp) continue;
          if (!sendToSocket({ type: "poke-action", action: { op: "evolve", uid, to: toSp } })) {
            reply(false, "Conexão perdida durante a evolução.");
            return;
          }
          const evoOk = await waitForState(() => findMonInStore(uid)?.mon?.sp === toSp, 2500);
          if (!evoOk) {
            emitSnapshotNow();
            reply(false, `Evolução para ${toSp} não confirmada pelo servidor (verifique nível e Pedras/Magic Token).`);
            return;
          }
          evolvedTo = toSp;
          await wait(140);
        }
        if (evolvedTo) doneParts.push(`evoluído p/ ${evolvedTo}`);
      }

      // 5. Optional Equip Team (strict unique-species deduplication!) + Lead + Move Rules + Switch Hunt
      if (Array.isArray(command.equipPartyUids) && command.equipPartyUids.length > 0) {
        const cleanUids = dedupePartyUidsBySpecies(
          command.equipPartyUids as number[],
          command.equipLeadUid as number | undefined
        );
        if (cleanUids.length > 0) {
          sendToSocket({
            type: "poke-action",
            action: { op: "party-set", uids: cleanUids, pin: true },
          });
          await wait(140);
          doneParts.push("time equipado");
        }
      }
      if (typeof command.equipLeadUid === "number") {
        sendToSocket({
          type: "poke-action",
          action: { op: "set-active", uid: command.equipLeadUid },
        });
        await wait(140);
      }
      if (typeof command.equipLeadUid === "number" && Array.isArray(command.moveRules) && command.moveRules.length > 0) {
        sendToSocket({
          type: "poke-action",
          action: { op: "golpe-regras", uid: command.equipLeadUid, regras: stripTackle(command.moveRules) },
        });
        await wait(140);
      }
      if (typeof command.huntId === "string" && command.huntId) {
        const actuallyInHunt = store.currentHuntId !== null;
        const type = actuallyInHunt ? "change-hunt" : "start-hunt";
        sendToSocket({ type, huntId: command.huntId, tier: 0 });
        doneParts.push("caçada iniciada");
      }

      emitSnapshotNow();
      reply(
        true,
        doneParts.length > 0
          ? `Concluído no PokéHunt: ${doneParts.join(" · ")}!`
          : "Upgrade já estava aplicado no PokéHunt!"
      );
    } else if (command.kind === "poke-op" && command.action) {
      const act = command.action as Record<string, unknown>;
      // Enforce unique-species guard on `to-party` from RosterView (F1 + P5!)
      if (act.op === "to-party" && typeof act.uid === "number") {
        const targetInfo = findMonInStore(act.uid);
        const targetSp = typeof targetInfo?.mon?.sp === "string" ? targetInfo.mon.sp : null;
        const curParty = Array.isArray(store.pokeState?.party)
          ? (store.pokeState!.party as Record<string, unknown>[])
          : [];
        if (targetSp && curParty.some((m) => m.sp === targetSp && m.uid !== act.uid)) {
          reply(false, `Você já tem um ${targetSp} no time (máximo 1 por espécie no PokéHunt).`);
          return;
        }
      }
      if (act.op === "to-box") {
        const curParty = Array.isArray(store.pokeState?.party) ? (store.pokeState!.party as unknown[]) : [];
        if (curParty.length <= 1) {
          reply(false, "Você não pode remover o único Pokémon restante do time.");
          return;
        }
      }
      const ok = sendToSocket({ type: "poke-action", action: act });
      reply(ok, ok ? "Ação executada no PokéHunt!" : "Falha ao executar ação.");
    }
  } catch (err) {
    reply(false, `Erro ao enviar comando: ${String(err)}`);
  } finally {
    store.cmdBusy = false;
  }
});
