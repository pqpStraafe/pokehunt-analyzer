// Auto-generated from PokéHunt V0.57 real-game measurements (15 direct maps + 8 crowd-calibrated high-level maps + 30 verified sessions).
// 100% static read-only calibration data — zero telemetry, zero external requests.

export interface MeasuredMapEntry {
  /** Number of wild packs per full loop */
  n: number;
  /** Fast-step walking seconds between packs (measured with Premium + >=3% walk bonus) */
  vao: number;
  /** First-cast AoE hit probability per additional wild in pack */
  area: number;
  /** Respawn time in seconds (indoor ~60s, outdoor ~63-73s) */
  volta?: number;
  /** True (or 1) when pack count n was directly counted visually in-game */
  visto?: boolean | number;
}

export interface CrowdMapObservation {
  h: string;
  e: number;
  lv: number;
  min: number;
  bando: number;
  L: number;
  passo: number;
  chefe: number;
  abates: number;
  porAbate: number;
}

export interface VerifiedV057Session {
  h: string;
  lv: number;
  min: number;
  ab: number;
  xp: number;
  luta?: number;
  c?: number;
  ordem?: string[];
  time: [string, number, "S" | "A" | "B" | "C" | "D", number, number][];
  n?: number;
  pg?: number;
  pergaminho?: boolean;
}

/** 15 directly measured V0.57 maps (pack count, walk gap, AoE first-cast reach, respawn loop) */
export const MEASURED_MAPS: Record<string, MeasuredMapEntry> = {
  "bonelord-hunt": {
    "n": 9,
    "vao": 6.93,
    "area": 0.93,
    "volta": 59.6,
    "visto": 1
  },
  "cyclops-hunt": {
    "n": 7,
    "vao": 6.8,
    "area": 0.5,
    "volta": 59,
    "visto": 1
  },
  "scarab-hunt-folhas": {
    "n": 8,
    "vao": 5.9,
    "area": 0.72,
    "volta": 73,
    "visto": 1
  },
  "scarab-hunt": {
    "n": 7,
    "vao": 7.3,
    "area": 0.69,
    "volta": 63,
    "visto": 1
  },
  "swampling-hunt-folhas": {
    "n": 7,
    "vao": 7.4,
    "area": 0.6
  },
  "yalahar-elf-hunt": {
    "n": 7,
    "vao": 7,
    "area": 0.8
  },
  "mutated-human-hunt": {
    "n": 7,
    "vao": 11,
    "area": 0.8,
    "visto": 1
  },
  "green-djinn-hunt-folhas": {
    "n": 7,
    "vao": 6.6,
    "area": 0.71,
    "volta": 64,
    "visto": 1
  },
  "dark-cathedral-hunt": {
    "n": 7,
    "vao": 6.3,
    "area": 0.78,
    "volta": 59
  },
  "amazon-hunt-folhas": {
    "n": 8,
    "vao": 5.8,
    "area": 0.58,
    "visto": 1
  },
  "gloom-ghost-wolf-hunt": {
    "n": 7,
    "vao": 6.4,
    "area": 0.65,
    "volta": 70,
    "visto": 1
  },
  "orc-hunt-nevoa": {
    "n": 7,
    "vao": 5.3,
    "area": 0.97,
    "visto": 1
  },
  "blue-djinn-hunt-noite": {
    "n": 7,
    "vao": 6,
    "area": 0.62,
    "visto": 1
  },
  "minotaur-hunt-nevoa": {
    "n": 7,
    "vao": 7,
    "area": 0.81
  },
  "tortoise-hunt-aurora": {
    "n": 7,
    "vao": 6.2,
    "area": 0.92
  }
};

/** 32 real V0.57 crowd-measured high-level sessions across 8 endgame maps (~34h of real data) */
export const CROWD_MAP_OBSERVATIONS: CrowdMapObservation[] = [
  {
    "h": "brimstone-cave-hunt-chuva",
    "e": 1798730695,
    "lv": 44,
    "min": 26.1,
    "bando": 5,
    "L": 8.1187,
    "passo": 0.97315,
    "chefe": 0.18213,
    "abates": 1251.4,
    "porAbate": 204.78
  },
  {
    "h": "brimstone-cave-hunt-folhas",
    "e": 1798745707,
    "lv": 47,
    "min": 26,
    "bando": 5,
    "L": 8.3665,
    "passo": 1.0186,
    "chefe": 0.15547,
    "abates": 1146.5,
    "porAbate": 237.51
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798704141,
    "lv": 51,
    "min": 430,
    "bando": 5,
    "L": 6.2518,
    "passo": 1.0046,
    "chefe": 0.091814,
    "abates": 1418.8,
    "porAbate": 285.92
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798717996,
    "lv": 51,
    "min": 22.5,
    "bando": 5,
    "L": 6.7952,
    "passo": 1.0046,
    "chefe": 0.10238,
    "abates": 1397.5,
    "porAbate": 286.26
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798718753,
    "lv": 54,
    "min": 16,
    "bando": 5,
    "L": 5.7924,
    "passo": 0.99914,
    "chefe": 0.074476,
    "abates": 1473.6,
    "porAbate": 274.59
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798719352,
    "lv": 51,
    "min": 59.8,
    "bando": 5,
    "L": 6.7952,
    "passo": 1.0046,
    "chefe": 0.10238,
    "abates": 1357.8,
    "porAbate": 477.1
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798722976,
    "lv": 51,
    "min": 41,
    "bando": 5,
    "L": 6.7952,
    "passo": 1.0046,
    "chefe": 0.10238,
    "abates": 1396.9,
    "porAbate": 286.26
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798725485,
    "lv": 51,
    "min": 60.9,
    "bando": 5,
    "L": 6.7952,
    "passo": 1.0046,
    "chefe": 0.10238,
    "abates": 1403.5,
    "porAbate": 286.26
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798726015,
    "lv": 52,
    "min": 168,
    "bando": 5,
    "L": 7.2825,
    "passo": 0.99595,
    "chefe": 0.10301,
    "abates": 1328.1,
    "porAbate": 275.49
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798730311,
    "lv": 52,
    "min": 105,
    "bando": 5,
    "L": 6.1645,
    "passo": 0.99595,
    "chefe": 0.091353,
    "abates": 1461.9,
    "porAbate": 274.84
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798731721,
    "lv": 49,
    "min": 105.1,
    "bando": 5,
    "L": 8.3584,
    "passo": 1.0014,
    "chefe": 0.13319,
    "abates": 1129.7,
    "porAbate": 309.36
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798739702,
    "lv": 53,
    "min": 10,
    "bando": 5,
    "L": 6.1705,
    "passo": 0.99754,
    "chefe": 0.083827,
    "abates": 1455.3,
    "porAbate": 274.82
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798741589,
    "lv": 53,
    "min": 31.9,
    "bando": 5,
    "L": 6.1705,
    "passo": 0.99754,
    "chefe": 0.083827,
    "abates": 1428.3,
    "porAbate": 274.82
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798743908,
    "lv": 53,
    "min": 14,
    "bando": 5,
    "L": 6.0162,
    "passo": 0.99754,
    "chefe": 0.08255,
    "abates": 1462.1,
    "porAbate": 274.74
  },
  {
    "h": "brimstone-cave-hunt-noite",
    "e": 1798744932,
    "lv": 53,
    "min": 41,
    "bando": 5,
    "L": 6.0162,
    "passo": 0.99754,
    "chefe": 0.08255,
    "abates": 1412.7,
    "porAbate": 274.74
  },
  {
    "h": "drefia-hunt-neve",
    "e": 1798727650,
    "lv": 54,
    "min": 5,
    "bando": 4,
    "L": 7.4199,
    "passo": 0.94764,
    "chefe": 0.10274,
    "abates": 1161.1,
    "porAbate": 439.44
  },
  {
    "h": "drefia-hunt-neve",
    "e": 1798728288,
    "lv": 54,
    "min": 10,
    "bando": 4,
    "L": 7.4199,
    "passo": 0.94764,
    "chefe": 0.10274,
    "abates": 1239.7,
    "porAbate": 439.44
  },
  {
    "h": "elder-forest-hunt",
    "e": 1798721611,
    "lv": 49,
    "min": 105.1,
    "bando": 5,
    "L": 6.9204,
    "passo": 1.0014,
    "chefe": 0.095729,
    "abates": 1259,
    "porAbate": 253.36
  },
  {
    "h": "elder-forest-hunt",
    "e": 1798729168,
    "lv": 52,
    "min": 17.7,
    "bando": 5,
    "L": 5.9802,
    "passo": 0.99595,
    "chefe": 0.081458,
    "abates": 1139.4,
    "porAbate": 243.17
  },
  {
    "h": "minotaur-hunt-noite",
    "e": 1798744492,
    "lv": 19,
    "min": 41,
    "bando": 4,
    "L": 7.5749,
    "passo": 1.2759,
    "chefe": 0.1978,
    "abates": 890.5,
    "porAbate": 58.93
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798716050,
    "lv": 56,
    "min": 59.9,
    "bando": 5,
    "L": 10.161,
    "passo": 1.0023,
    "chefe": 0.15882,
    "abates": 1064.7,
    "porAbate": 771.16
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798719655,
    "lv": 56,
    "min": 53.6,
    "bando": 5,
    "L": 10.161,
    "passo": 1.0023,
    "chefe": 0.15882,
    "abates": 1058.8,
    "porAbate": 462.69
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798723047,
    "lv": 56,
    "min": 128.3,
    "bando": 5,
    "L": 10.161,
    "passo": 1.0023,
    "chefe": 0.15882,
    "abates": 1057.6,
    "porAbate": 462.69
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798726073,
    "lv": 54,
    "min": 18,
    "bando": 5,
    "L": 10.777,
    "passo": 0.99914,
    "chefe": 0.32511,
    "abates": 1064.5,
    "porAbate": 460.32
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798730759,
    "lv": 56,
    "min": 8.6,
    "bando": 5,
    "L": 11.765,
    "passo": 0.84734,
    "chefe": 0.1855,
    "abates": 1003.1,
    "porAbate": 463.43
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798731282,
    "lv": 56,
    "min": 105,
    "bando": 5,
    "L": 10.161,
    "passo": 1.0023,
    "chefe": 0.15882,
    "abates": 1092.9,
    "porAbate": 462.69
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798744910,
    "lv": 55,
    "min": 10.1,
    "bando": 5,
    "L": 9.1711,
    "passo": 1.0007,
    "chefe": 0.20366,
    "abates": 1144.2,
    "porAbate": 478.65
  },
  {
    "h": "mutated-cave-hunt-funda",
    "e": 1798745779,
    "lv": 55,
    "min": 16.1,
    "bando": 5,
    "L": 9.1617,
    "passo": 1.0007,
    "chefe": 0.20322,
    "abates": 1000.8,
    "porAbate": 797.74
  },
  {
    "h": "yalahar-elf-hunt-folhas",
    "e": 1798715676,
    "lv": 22,
    "min": 270,
    "bando": 4,
    "L": 7.2801,
    "passo": 1.0373,
    "chefe": 0.19708,
    "abates": 984.5,
    "porAbate": 58.178
  },
  {
    "h": "yalahar-elf-hunt-folhas",
    "e": 1798737175,
    "lv": 25,
    "min": 26,
    "bando": 4,
    "L": 5.043,
    "passo": 1.2193,
    "chefe": 0.11281,
    "abates": 1093.8,
    "porAbate": 51.973
  },
  {
    "h": "yalahar-elf-hunt-folhas",
    "e": 1798738803,
    "lv": 25,
    "min": 10,
    "bando": 4,
    "L": 5.0448,
    "passo": 1.2193,
    "chefe": 0.1132,
    "abates": 1064.4,
    "porAbate": 51.973
  },
  {
    "h": "yalahar-elf-hunt-folhas",
    "e": 1798739445,
    "lv": 25,
    "min": 16,
    "bando": 4,
    "L": 4.9589,
    "passo": 1.2193,
    "chefe": 0.11225,
    "abates": 1062.8,
    "porAbate": 51.962
  }
];

/** 30 real V0.57 benchmark sessions (6h12m across 14 hunts, ~3.1% weighted MAE target) */
export const VERIFIED_V057_SESSIONS: VerifiedV057Session[] = [
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 112.5,
    "ab": 1410,
    "xp": 152623,
    "luta": 0.66,
    "c": 0.00251,
    "ordem": [
      "high_jump_kick=1",
      "revenge",
      "double_kick",
      "rolling_kick",
      "brick_break"
    ],
    "time": [
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "primeape",
        35,
        "B",
        0,
        0
      ]
    ],
    "n": 6
  },
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 15.2,
    "ab": 1175,
    "xp": 129400,
    "luta": 1.71,
    "c": 0,
    "ordem": [
      "flame_wheel",
      "flamethrower",
      "ember",
      "fire_punch",
      "take_down"
    ],
    "time": [
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 3.7,
    "ab": 1243,
    "xp": 140800,
    "luta": 2.03,
    "c": 0.01299,
    "ordem": [
      "high_jump_kick=1",
      "revenge",
      "double_kick",
      "rolling_kick",
      "brick_break"
    ],
    "time": [
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 6.4,
    "ab": 1412,
    "xp": 152400,
    "luta": 0.57,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "karate_chop",
      "low_kick",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "cyclops-hunt",
    "lv": 35,
    "min": 5,
    "ab": 1049,
    "xp": 108700,
    "luta": 2.23,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        34,
        "B",
        2,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "scarab-hunt-folhas",
    "lv": 35,
    "min": 4.8,
    "ab": 1113,
    "xp": 94200,
    "luta": 1.65,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "swampling-hunt-folhas",
    "lv": 35,
    "min": 4.5,
    "ab": 651,
    "xp": 106200,
    "luta": 11.85,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "yalahar-elf-hunt",
    "lv": 35,
    "min": 4,
    "ab": 759,
    "xp": 95900,
    "luta": 5.1,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "mutated-human-hunt",
    "lv": 35,
    "min": 2.6,
    "ab": 674,
    "xp": 76900,
    "luta": 2.36,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "karate_chop",
      "low_kick",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "scarab-hunt",
    "lv": 35,
    "min": 5.7,
    "ab": 811,
    "xp": 78900,
    "luta": 2.69,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "karate_chop",
      "low_kick",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "green-djinn-hunt-folhas",
    "lv": 35,
    "min": 7.1,
    "ab": 761,
    "xp": 97400,
    "luta": 4.42,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "seadra",
        35,
        "B",
        2,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "green-djinn-hunt-folhas",
    "lv": 35,
    "min": 6.9,
    "ab": 804,
    "xp": 107000,
    "luta": 4.71,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "amazon-hunt-folhas",
    "lv": 35,
    "min": 4.6,
    "ab": 788,
    "xp": 90700,
    "luta": 5.55,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "seadra",
        35,
        "B",
        2,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "gloom-ghost-wolf-hunt",
    "lv": 35,
    "min": 4.4,
    "ab": 853,
    "xp": 84900,
    "luta": 4.59,
    "c": 0,
    "ordem": [
      "night_shade",
      "shadow_ball",
      "shadow_punch",
      "lick",
      "dream_eater"
    ],
    "time": [
      [
        "haunter",
        35,
        "B",
        0,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "orc-hunt-nevoa",
    "lv": 35,
    "min": 3.4,
    "ab": 702,
    "xp": 86800,
    "luta": 2.14,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "tauros",
        26,
        "B",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "cyclops-hunt",
    "lv": 35,
    "min": 7.3,
    "ab": 801,
    "xp": 83700,
    "luta": 2,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "tauros",
        26,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "scarab-hunt-folhas",
    "lv": 35,
    "min": 10.7,
    "ab": 988,
    "xp": 84800,
    "luta": 3.03,
    "c": 0,
    "ordem": [
      "ember",
      "fire_spin",
      "flamethrower",
      "dragon_claw",
      "slash"
    ],
    "time": [
      [
        "charmeleon",
        34,
        "B",
        1,
        0
      ],
      [
        "onix",
        15,
        "C",
        0,
        0
      ],
      [
        "kadabra",
        33,
        "B",
        2,
        0
      ],
      [
        "venusaur",
        32,
        "B",
        0,
        0
      ],
      [
        "ivysaur",
        18,
        "B",
        0,
        0
      ],
      [
        "tauros",
        26,
        "B",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "blue-djinn-hunt-noite",
    "lv": 35,
    "min": 4.4,
    "ab": 641,
    "xp": 99500,
    "luta": 9,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "magneton",
        31,
        "B",
        2,
        0
      ],
      [
        "magnemite",
        27,
        "A",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "minotaur-hunt-nevoa",
    "lv": 35,
    "min": 3.1,
    "ab": 520,
    "xp": 76500,
    "luta": 13.1,
    "c": 0,
    "ordem": [
      "psychic=1",
      "confusion",
      "future_sight",
      "psybeam",
      "psycho_cut"
    ],
    "time": [
      [
        "kadabra",
        35,
        "B",
        2,
        0
      ],
      [
        "magneton",
        31,
        "B",
        2,
        0
      ],
      [
        "magnemite",
        27,
        "A",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 10.1,
    "ab": 1337,
    "xp": 147500,
    "luta": 1.16,
    "c": 0.00444,
    "ordem": [
      "cross_chop=1",
      "karate_chop",
      "low_kick",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "tortoise-hunt-aurora",
    "lv": 35,
    "min": 4.4,
    "ab": 577,
    "xp": 91100,
    "luta": 12,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "karate_chop",
      "low_kick",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 35,
    "min": 24.4,
    "ab": 1497,
    "xp": 160300,
    "luta": 0.67,
    "c": 0.00328,
    "ordem": [
      "cross_chop=1",
      "low_kick",
      "karate_chop",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        35,
        "B",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 8.7,
    "ab": 1333,
    "xp": 144900,
    "luta": 1.08,
    "c": 0.00515,
    "ordem": [
      "ember",
      "flamethrower",
      "dragon_claw",
      "slash",
      "wing_attack"
    ],
    "time": [
      [
        "charizard",
        36,
        "B",
        1,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ],
      [
        "farfetchd",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "cyclops-hunt",
    "lv": 36,
    "min": 8.3,
    "ab": 900,
    "xp": 96400,
    "luta": 3.83,
    "c": 0,
    "ordem": [
      "ember",
      "flamethrower",
      "wing_attack",
      "dragon_claw",
      "slash"
    ],
    "time": [
      [
        "charizard",
        36,
        "B",
        1,
        0
      ],
      [
        "dragonair",
        31,
        "B",
        0,
        1
      ],
      [
        "onix",
        15,
        "C",
        0,
        0
      ],
      [
        "eevee",
        24,
        "B",
        0,
        0
      ],
      [
        "ninetales",
        32,
        "B",
        0,
        0
      ],
      [
        "kadabra",
        33,
        "B",
        2,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "cyclops-hunt",
    "lv": 36,
    "min": 6.3,
    "ab": 1048,
    "xp": 108500,
    "luta": 3.24,
    "c": 0,
    "ordem": [
      "ember",
      "flamethrower",
      "wing_attack",
      "dragon_claw",
      "slash"
    ],
    "time": [
      [
        "charizard",
        36,
        "B",
        1,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "primeape",
        35,
        "B",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 3.8,
    "ab": 1321,
    "xp": 137200,
    "luta": 0.36,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "low_kick",
      "karate_chop",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        36,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "magneton",
        31,
        "B",
        2,
        0
      ],
      [
        "charizard",
        36,
        "B",
        1,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 15.3,
    "ab": 1451,
    "xp": 156673,
    "luta": 0.46,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "low_kick",
      "karate_chop",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        36,
        "B",
        0,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ],
      [
        "pidgeotto",
        31,
        "D",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "dodrio",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 2
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 5.6,
    "ab": 1254,
    "xp": 142700,
    "luta": 0.78,
    "c": 0.00855,
    "ordem": [
      "cross_chop=1",
      "low_kick",
      "karate_chop",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        36,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "ponyta",
        28,
        "A",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 6.1,
    "ab": 1305,
    "xp": 137700,
    "luta": 0.53,
    "c": 0,
    "ordem": [
      "cross_chop=1",
      "low_kick",
      "karate_chop",
      "scratch",
      "thrash"
    ],
    "time": [
      [
        "primeape",
        36,
        "B",
        0,
        0
      ],
      [
        "hitmonlee",
        35,
        "B",
        2,
        0
      ],
      [
        "exeggcute",
        35,
        "D",
        0,
        0
      ],
      [
        "slowpoke",
        35,
        "A",
        0,
        0
      ],
      [
        "magneton",
        31,
        "B",
        2,
        0
      ],
      [
        "fearow",
        31,
        "D",
        0,
        0
      ]
    ],
    "n": 1
  },
  {
    "h": "bonelord-hunt",
    "lv": 36,
    "min": 63,
    "ab": 1350,
    "xp": 243900,
    "luta": 0,
    "c": 0.00333,
    "pg": 1,
    "ordem": [
      "ember",
      "flamethrower",
      "wing_attack",
      "dragon_claw",
      "slash"
    ],
    "time": [
      [
        "charizard",
        36,
        "B",
        1,
        0
      ],
      [
        "arcanine",
        35,
        "D",
        0,
        1
      ],
      [
        "venusaur",
        32,
        "B",
        0,
        0
      ],
      [
        "gyarados",
        35,
        "B",
        0,
        0
      ],
      [
        "charmeleon",
        31,
        "B",
        1,
        0
      ],
      [
        "ponyta",
        28,
        "A",
        0,
        0
      ]
    ],
    "n": 1
  }
];
