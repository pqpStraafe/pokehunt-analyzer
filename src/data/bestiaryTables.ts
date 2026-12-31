// Exact PokéHunt V0.56/V0.57 Bestiary & Turn-Battle tables.
// Source: live PokéHunt V0.57 rules (species rank cost level, hunt stun-calibration kills/hr, battle move specs).

/** Species reference level used in PokéHunt Bestiary rank claim PokeGold cost formula */
export const BESTIARY_SPECIES_LEVEL: Record<string, number> = {
  "abra": 6,
  "aerodactyl": 74,
  "alakazam": 40,
  "arbok": 26,
  "arcanine": 35,
  "beedrill": 15,
  "bellsprout": 7,
  "blastoise": 55,
  "bulbasaur": 7,
  "butterfree": 76,
  "caterpie": 2,
  "chansey": 24,
  "charizard": 82,
  "charmander": 7,
  "charmeleon": 18,
  "clefable": 42,
  "clefairy": 14,
  "cloyster": 36,
  "cubone": 6,
  "dewgong": 44,
  "diglett": 6,
  "dodrio": 36,
  "doduo": 3,
  "dragonair": 36,
  "dragonite": 88,
  "dratini": 23,
  "drowzee": 6,
  "dugtrio": 20,
  "eevee": 1,
  "ekans": 1,
  "electabuzz": 15,
  "electrode": 30,
  "exeggcute": 6,
  "exeggutor": 37,
  "farfetchd": 11,
  "fearow": 23,
  "flareon": 40,
  "gastly": 10,
  "gengar": 48,
  "geodude": 14,
  "gloom": 22,
  "golbat": 26,
  "goldeen": 8,
  "golduck": 34,
  "golem": 40,
  "graveler": 31,
  "grimer": 7,
  "growlithe": 7,
  "gyarados": 41,
  "haunter": 30,
  "hitmonchan": 13,
  "hitmonlee": 21,
  "horsea": 5,
  "hypno": 28,
  "ivysaur": 22,
  "jigglypuff": 14,
  "jolteon": 35,
  "jynx": 16,
  "kabuto": 24,
  "kabutops": 48,
  "kadabra": 17,
  "kakuna": 5,
  "kangaskhan": 40,
  "kingler": 30,
  "koffing": 19,
  "krabby": 14,
  "lapras": 24,
  "lickitung": 7,
  "machamp": 41,
  "machoke": 28,
  "machop": 13,
  "magikarp": 5,
  "magmar": 25,
  "magnemite": 31,
  "magneton": 72,
  "mankey": 13,
  "marowak": 20,
  "meowth": 1,
  "metapod": 5,
  "mr_mime": 6,
  "muk": 45,
  "nidoking": 49,
  "nidoqueen": 49,
  "nidoran_f": 1,
  "nidoran_m": 1,
  "nidorina": 19,
  "nidorino": 20,
  "ninetales": 35,
  "oddish": 7,
  "omanyte": 24,
  "omastar": 48,
  "onix": 14,
  "paras": 22,
  "parasect": 74,
  "persian": 32,
  "pidgeot": 44,
  "pidgeotto": 23,
  "pidgey": 3,
  "pikachu": 8,
  "pinsir": 15,
  "poliwag": 5,
  "poliwhirl": 26,
  "poliwrath": 71,
  "ponyta": 7,
  "porygon": 49,
  "primeape": 28,
  "psyduck": 8,
  "raichu": 52,
  "rapidash": 43,
  "raticate": 21,
  "rattata": 1,
  "rhydon": 53,
  "rhyhorn": 14,
  "sandshrew": 6,
  "sandslash": 20,
  "scyther": 78,
  "seadra": 30,
  "seaking": 34,
  "seel": 8,
  "shellder": 5,
  "slowbro": 44,
  "slowpoke": 23,
  "snorlax": 46,
  "spearow": 3,
  "squirtle": 15,
  "starmie": 38,
  "staryu": 18,
  "tangela": 14,
  "tauros": 26,
  "tentacool": 64,
  "tentacruel": 41,
  "vaporeon": 35,
  "venomoth": 32,
  "venonat": 2,
  "venusaur": 34,
  "victreebel": 49,
  "vileplume": 49,
  "voltorb": 8,
  "vulpix": 7,
  "wartortle": 20,
  "weedle": 2,
  "weepinbell": 22,
  "weezing": 43,
  "wigglytuff": 46,
  "zubat": 16
};

/** Legacy hunt [level, expectedKph] used for stun probability & fallback median */
export const BESTIARY_HUNT_RITMO: Record<string, [number, number]> = {
  "rat-hunt": [
    1,
    314
  ],
  "rat-hunt-nevoa": [
    2,
    314
  ],
  "tarantula-hunt-folhas": [
    3,
    397
  ],
  "rat-hunt-chuva": [
    5,
    314
  ],
  "rat-hunt-folhas": [
    5,
    314
  ],
  "spider-hunt-aurora": [
    7,
    367
  ],
  "spider-hunt-chuva": [
    8,
    367
  ],
  "spider-hunt": [
    10,
    1105
  ],
  "folda-hunt": [
    11,
    965
  ],
  "rotworm-hunt": [
    12,
    691
  ],
  "orc-hunt": [
    13,
    1224
  ],
  "swamp-troll-hunt": [
    14,
    919
  ],
  "skeleton-hunt": [
    15,
    908
  ],
  "troll-hunt": [
    16,
    976
  ],
  "dwarf-hunt": [
    17,
    765
  ],
  "minotaur-hunt": [
    18,
    1155
  ],
  "dwarf-hunt-noite": [
    19,
    653
  ],
  "scarab-hunt-areia": [
    20,
    1139
  ],
  "tarantula-hunt": [
    21,
    1100
  ],
  "amazon-hunt": [
    22,
    1109
  ],
  "rorc-hunt": [
    22,
    1100
  ],
  "ghoul-hunt": [
    23,
    1075
  ],
  "tarantula-hunt-aurora": [
    24,
    1287
  ],
  "rorc-hunt-chuva": [
    26,
    566
  ],
  "scarab-hunt": [
    26,
    1199
  ],
  "carlin-corym-hunt": [
    27,
    1030
  ],
  "dark-cathedral-hunt": [
    27,
    1077
  ],
  "cyclops-hunt": [
    28,
    890
  ],
  "gloom-ghost-wolf-hunt": [
    28,
    1107
  ],
  "mummy-hunt": [
    29,
    725
  ],
  "mutated-human-hunt": [
    29,
    952
  ],
  "tortoise-hunt": [
    30,
    680
  ],
  "blue-djinn-hunt": [
    31,
    782
  ],
  "bonelord-hunt": [
    31,
    1180
  ],
  "green-djinn-hunt-folhas": [
    32,
    930
  ],
  "ab-bonelord-hunt": [
    33,
    1660
  ],
  "yalahar-elf-hunt": [
    34,
    1134
  ],
  "green-djinn-hunt": [
    35,
    978
  ],
  "blue-djinn-hunt-noite": [
    36,
    938
  ],
  "tortoise-hunt-aurora": [
    37,
    1348
  ],
  "ice-golem-hunt": [
    40,
    2451
  ],
  "ice-golem-hunt-funda": [
    40,
    2589
  ],
  "swampling-hunt": [
    41,
    1580
  ],
  "mutated-human-hunt-funda": [
    43,
    1506
  ],
  "swampling-hunt-chuva": [
    46,
    1481
  ],
  "gloom-ghost-wolf-hunt-noite": [
    48,
    2685
  ],
  "elder-forest-hunt": [
    50,
    2104
  ],
  "cyclops-hunt-funda": [
    51,
    1788
  ],
  "bog-raider-hunt-chuva": [
    52,
    1236
  ],
  "tarantula-hunt-noite": [
    53,
    2255
  ],
  "quirefang-surface-hunt-chuva": [
    55,
    2382
  ],
  "tarantula-hunt-nevoa": [
    56,
    1740
  ],
  "amazon-hunt-chuva": [
    58,
    2009
  ],
  "mutated-cave-hunt-funda": [
    59,
    2341
  ],
  "orc-fortress-hunt": [
    59,
    1664
  ],
  "bog-raider-hunt": [
    60,
    1701
  ],
  "mutated-cave-hunt": [
    60,
    2429
  ],
  "giant-spider-hunt": [
    61,
    2396
  ],
  "amazon-hunt-nevoa": [
    62,
    1648
  ],
  "brimstone-cave-hunt-areia": [
    62,
    1918
  ],
  "ghoul-hunt-funda": [
    63,
    2300
  ],
  "tortoise-hunt-chuva": [
    64,
    1651
  ],
  "brimstone-cave-hunt": [
    65,
    1445
  ],
  "drefia-hunt-nevoa": [
    66,
    2578
  ],
  "mummy-hunt-funda": [
    67,
    1509
  ],
  "drefia-hunt": [
    68,
    2475
  ],
  "giant-spider-hunt-chuva": [
    68,
    1856
  ],
  "carlin-corym-hunt-funda": [
    69,
    1854
  ],
  "dragon-hunt": [
    69,
    2088
  ],
  "folda-hunt-funda": [
    71,
    1858
  ],
  "hero-hunt": [
    72,
    2029
  ],
  "quirefang-surface-hunt-folhas": [
    72,
    2077
  ],
  "vampire-hunt": [
    73,
    2295
  ],
  "quirefang-surface-hunt": [
    74,
    2172
  ],
  "vampire-hunt-funda": [
    76,
    2115
  ],
  "dark-cathedral-hunt-funda": [
    78,
    2119
  ],
  "minotaur-hunt-aurora": [
    78,
    2514
  ],
  "hero-hunt-funda": [
    80,
    2101
  ],
  "skeleton-hunt-funda": [
    82,
    2418
  ],
  "wyrm-hunt": [
    82,
    2013
  ],
  "zao-stronghold-hunt-areia": [
    84,
    1863
  ],
  "amazon-hunt-noite": [
    86,
    2253
  ],
  "quirefang-surface-hunt-noite": [
    86,
    2111
  ],
  "wyrm-hunt-aurora": [
    88,
    1672
  ],
  "tortoise-hunt-noite": [
    89,
    1753
  ],
  "zao-stronghold-hunt": [
    89,
    1372
  ],
  "seacrest-serpent-hunt-funda": [
    90,
    2281
  ],
  "burster-spectre-hunt-funda": [
    92,
    1910
  ],
  "gazer-spectre-hunt-funda": [
    94,
    1886
  ],
  "tarantula-hunt-chuva": [
    95,
    1823
  ],
  "ripper-spectre-hunt-funda": [
    96,
    1992
  ],
  "rotworm-hunt-funda": [
    97,
    2416
  ],
  "swamp-troll-hunt-chuva": [
    88,
    2103
  ],
  "amazon-hunt-aurora": [
    89,
    1701
  ],
  "burster-spectre-hunt": [
    100,
    2517
  ],
  "gazer-spectre-hunt": [
    100,
    2154
  ],
  "netherworld-hunt": [
    100,
    2302
  ],
  "netherworld-hunt-funda": [
    100,
    2160
  ],
  "ripper-spectre-hunt": [
    100,
    2509
  ],
  "seacrest-serpent-hunt": [
    100,
    1983
  ],
  "orc-hunt-folhas": [
    11,
    1410
  ],
  "amazon-hunt-folhas": [
    32,
    980
  ],
  "rorc-hunt-aurora": [
    27,
    819
  ],
  "drefia-hunt-noite": [
    30,
    674
  ],
  "swampling-hunt-folhas": [
    38,
    1542
  ],
  "giant-spider-hunt-folhas": [
    45,
    2626
  ],
  "scarab-hunt-noite": [
    72,
    2559
  ],
  "swamp-troll-hunt-aurora": [
    14,
    1306
  ],
  "brimstone-cave-hunt-nevoa": [
    66,
    2346
  ],
  "minotaur-hunt-noite": [
    23,
    853
  ],
  "scarab-hunt-folhas": [
    27,
    1136
  ],
  "troll-hunt-aurora": [
    35,
    877
  ],
  "orc-hunt-neve": [
    24,
    1077
  ],
  "orc-hunt-nevoa": [
    33,
    768
  ],
  "swampling-hunt-aurora": [
    51,
    2181
  ],
  "bog-raider-hunt-noite": [
    75,
    2086
  ],
  "yalahar-elf-hunt-neve": [
    34,
    1081
  ],
  "green-djinn-hunt-noite": [
    21,
    905
  ]
};

/** V0.56+ hunt [level, expectedKph] used for stun probability */
export const BESTIARY_HUNT_RITMO_NEW: Record<string, [number, number]> = {
  "spider-hunt-noite": [
    8,
    512
  ],
  "spider-hunt-folhas": [
    8,
    512
  ],
  "spider-hunt-neve": [
    9,
    1063
  ],
  "minotaur-hunt-chuva": [
    15,
    1063
  ],
  "minotaur-hunt-areia": [
    17,
    1013
  ],
  "gloom-ghost-wolf-hunt-folhas": [
    18,
    1104
  ],
  "troll-hunt-folhas": [
    19,
    1108
  ],
  "orc-hunt-areia": [
    19,
    1183
  ],
  "rorc-hunt-noite": [
    20,
    1960
  ],
  "swamp-troll-hunt-neve": [
    20,
    912
  ],
  "gloom-ghost-wolf-hunt-chuva": [
    24,
    1017
  ],
  "swampling-hunt-nevoa": [
    25,
    1196
  ],
  "rorc-hunt-areia": [
    25,
    1397
  ],
  "yalahar-elf-hunt-folhas": [
    26,
    1259
  ],
  "minotaur-hunt-neve": [
    28,
    1221
  ],
  "tarantula-hunt-areia": [
    28,
    1032
  ],
  "troll-hunt-nevoa": [
    29,
    1328
  ],
  "green-djinn-hunt-chuva": [
    29,
    1018
  ],
  "rorc-hunt-nevoa": [
    30,
    1303
  ],
  "swampling-hunt-noite": [
    30,
    1262
  ],
  "rorc-hunt-neve": [
    32,
    1589
  ],
  "gloom-ghost-wolf-hunt-areia": [
    32,
    925
  ],
  "blue-djinn-hunt-chuva": [
    33,
    1034
  ],
  "swamp-troll-hunt-folhas": [
    33,
    1087
  ],
  "tortoise-hunt-areia": [
    34,
    1013
  ],
  "scarab-hunt-neve": [
    34,
    1013
  ],
  "gloom-ghost-wolf-hunt-nevoa": [
    35,
    1067
  ],
  "green-djinn-hunt-nevoa": [
    35,
    1034
  ],
  "tortoise-hunt-folhas": [
    36,
    1196
  ],
  "swampling-hunt-neve": [
    36,
    1113
  ],
  "yalahar-elf-hunt-noite": [
    37,
    1379
  ],
  "scarab-hunt-nevoa": [
    37,
    1096
  ],
  "green-djinn-hunt-areia": [
    38,
    1312
  ],
  "gloom-ghost-wolf-hunt-neve": [
    38,
    1052
  ],
  "tortoise-hunt-neve": [
    38,
    1369
  ],
  "blue-djinn-hunt-folhas": [
    39,
    1332
  ],
  "gloom-ghost-wolf-hunt-aurora": [
    39,
    1386
  ],
  "blue-djinn-hunt-neve": [
    39,
    1190
  ],
  "yalahar-elf-hunt-nevoa": [
    40,
    1102
  ],
  "giant-spider-hunt-noite": [
    40,
    1604
  ],
  "yalahar-elf-hunt-areia": [
    40,
    1634
  ],
  "tarantula-hunt-neve": [
    41,
    1347
  ],
  "elder-forest-hunt-aurora": [
    42,
    2575
  ],
  "giant-spider-hunt-nevoa": [
    43,
    1524
  ],
  "giant-spider-hunt-neve": [
    44,
    1803
  ],
  "brimstone-cave-hunt-chuva": [
    45,
    1360
  ],
  "elder-forest-hunt-nevoa": [
    45,
    1995
  ],
  "zao-stronghold-hunt-aurora": [
    46,
    2010
  ],
  "giant-spider-hunt-areia": [
    47,
    1991
  ],
  "elder-forest-hunt-chuva": [
    48,
    1875
  ],
  "brimstone-cave-hunt-folhas": [
    49,
    1096
  ],
  "elder-forest-hunt-neve": [
    49,
    1951
  ],
  "drefia-hunt-folhas": [
    50,
    2008
  ],
  "brimstone-cave-hunt-noite": [
    52,
    1354
  ],
  "drefia-hunt-aurora": [
    54,
    1452
  ],
  "drefia-hunt-neve": [
    57,
    1371
  ],
  "zao-stronghold-hunt-chuva": [
    59,
    1371
  ],
  "quirefang-surface-hunt-neve": [
    61,
    1881
  ],
  "bog-raider-hunt-folhas": [
    62,
    1632
  ],
  "wyrm-hunt-chuva": [
    65,
    1614
  ],
  "elder-forest-hunt-areia": [
    67,
    2146
  ],
  "quirefang-surface-hunt-nevoa": [
    70,
    2102
  ],
  "dragon-hunt-aurora": [
    70,
    1976
  ],
  "wyrm-hunt-nevoa": [
    73,
    2114
  ],
  "brimstone-cave-hunt-aurora": [
    74,
    2372
  ],
  "bog-raider-hunt-areia": [
    76,
    2258
  ],
  "quirefang-surface-hunt-areia": [
    78,
    2329
  ],
  "zao-stronghold-hunt-neve": [
    81,
    1854
  ],
  "wyrm-hunt-areia": [
    81,
    2501
  ],
  "dragon-hunt-chuva": [
    85,
    1895
  ],
  "brimstone-cave-hunt-neve": [
    85,
    1938
  ],
  "bog-raider-hunt-neve": [
    87,
    1734
  ],
  "dragon-hunt-folhas": [
    89,
    2548
  ],
  "wyrm-hunt-neve": [
    91,
    1983
  ],
  "dragon-hunt-neve": [
    97,
    2047
  ],
  "spider-hunt-areia": [
    7,
    930
  ],
  "spider-hunt-nevoa": [
    10,
    1076
  ],
  "orc-hunt-aurora": [
    12,
    903
  ],
  "swamp-troll-hunt-noite": [
    13,
    735
  ],
  "orc-hunt-chuva": [
    14,
    978
  ],
  "swamp-troll-hunt-areia": [
    14,
    1026
  ],
  "minotaur-hunt-folhas": [
    15,
    753
  ],
  "orc-hunt-noite": [
    16,
    1032
  ],
  "troll-hunt-neve": [
    16,
    849
  ],
  "troll-hunt-chuva": [
    18,
    889
  ],
  "troll-hunt-areia": [
    18,
    906
  ],
  "troll-hunt-noite": [
    21,
    836
  ],
  "scarab-hunt-chuva": [
    21,
    836
  ],
  "rorc-hunt-folhas": [
    22,
    1116
  ],
  "yalahar-elf-hunt-aurora": [
    23,
    980
  ],
  "dwarf-hunt-funda": [
    23,
    990
  ],
  "swamp-troll-hunt-nevoa": [
    24,
    1058
  ],
  "swampling-hunt-areia": [
    27,
    1123
  ],
  "yalahar-elf-hunt-chuva": [
    34,
    1066
  ],
  "minotaur-hunt-nevoa": [
    36,
    1020
  ],
  "green-djinn-hunt-aurora": [
    37,
    1735
  ],
  "blue-djinn-hunt-areia": [
    40,
    2154
  ],
  "amazon-hunt-areia": [
    40,
    1433
  ],
  "tortoise-hunt-nevoa": [
    44,
    1514
  ],
  "blue-djinn-hunt-aurora": [
    46,
    1446
  ],
  "scarab-hunt-aurora": [
    47,
    1802
  ],
  "amazon-hunt-neve": [
    48,
    2338
  ],
  "elder-forest-hunt-noite": [
    50,
    1892
  ],
  "zao-stronghold-hunt-noite": [
    53,
    2342
  ],
  "bog-raider-hunt-aurora": [
    54,
    1252
  ],
  "green-djinn-hunt-neve": [
    56,
    1830
  ],
  "elder-forest-hunt-folhas": [
    57,
    2213
  ],
  "giant-spider-hunt-aurora": [
    64,
    1234
  ],
  "zao-stronghold-hunt-folhas": [
    77,
    2703
  ],
  "dragon-hunt-noite": [
    79,
    2133
  ],
  "bog-raider-hunt-nevoa": [
    80,
    1910
  ],
  "dragon-hunt-areia": [
    83,
    2136
  ],
  "drefia-hunt-chuva": [
    84,
    2059
  ],
  "wyrm-hunt-noite": [
    87,
    2377
  ],
  "wyrm-hunt-folhas": [
    90,
    2482
  ],
  "zao-stronghold-hunt-nevoa": [
    92,
    1547
  ],
  "quirefang-surface-hunt-aurora": [
    93,
    2209
  ],
  "dragon-hunt-nevoa": [
    95,
    2293
  ]
};

/** Exact Gym & Challenger battle move table: [type, power, isPhysical(0|1), accuracy, isDrain(0|1)] */
export const BATTLE_MOVE_TABLE: Record<string, [string, number, number, number, number]> = {
  "tackle": [
    "normal",
    40,
    1,
    95,
    0
  ],
  "take_down": [
    "normal",
    90,
    1,
    85,
    0
  ],
  "vine_whip": [
    "grass",
    35,
    1,
    100,
    0
  ],
  "mega_drain": [
    "grass",
    40,
    0,
    100,
    1
  ],
  "razor_leaf": [
    "grass",
    55,
    1,
    95,
    0
  ],
  "solar_beam": [
    "grass",
    60,
    0,
    100,
    0
  ],
  "giga_drain": [
    "grass",
    60,
    0,
    100,
    1
  ],
  "slash": [
    "normal",
    70,
    1,
    100,
    0
  ],
  "fire_spin": [
    "fire",
    15,
    0,
    70,
    0
  ],
  "scratch": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "ember": [
    "fire",
    40,
    0,
    100,
    0
  ],
  "flamethrower": [
    "fire",
    95,
    0,
    100,
    0
  ],
  "dragon_claw": [
    "dragon",
    80,
    1,
    100,
    0
  ],
  "wing_attack": [
    "flying",
    60,
    1,
    100,
    0
  ],
  "skull_bash": [
    "normal",
    50,
    1,
    100,
    0
  ],
  "water_gun": [
    "water",
    40,
    0,
    100,
    0
  ],
  "bite": [
    "dark",
    60,
    1,
    100,
    0
  ],
  "bubble": [
    "water",
    20,
    0,
    100,
    0
  ],
  "hydro_pump": [
    "water",
    120,
    0,
    80,
    0
  ],
  "water_pulse": [
    "water",
    60,
    0,
    100,
    0
  ],
  "waterfall": [
    "water",
    80,
    1,
    100,
    0
  ],
  "headbutt": [
    "normal",
    70,
    1,
    100,
    0
  ],
  "leech_life": [
    "bug",
    20,
    1,
    100,
    1
  ],
  "bug_bite": [
    "bug",
    40,
    1,
    100,
    0
  ],
  "x_scissor": [
    "bug",
    80,
    1,
    100,
    0
  ],
  "silver_wind": [
    "bug",
    60,
    0,
    100,
    0
  ],
  "psychic": [
    "psychic",
    90,
    0,
    100,
    0
  ],
  "signal_beam": [
    "bug",
    75,
    0,
    100,
    0
  ],
  "confusion": [
    "psychic",
    50,
    0,
    100,
    0
  ],
  "psybeam": [
    "psychic",
    65,
    0,
    100,
    0
  ],
  "acid": [
    "poison",
    40,
    0,
    100,
    0
  ],
  "poison_sting": [
    "poison",
    15,
    1,
    100,
    0
  ],
  "poison_jab": [
    "poison",
    80,
    1,
    100,
    0
  ],
  "fury_attack": [
    "normal",
    45,
    1,
    85,
    0
  ],
  "twineedle": [
    "bug",
    50,
    1,
    100,
    0
  ],
  "sludge_bomb": [
    "poison",
    90,
    0,
    100,
    0
  ],
  "peck": [
    "flying",
    35,
    1,
    100,
    0
  ],
  "quick_attack": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "gust": [
    "flying",
    40,
    0,
    100,
    0
  ],
  "swift": [
    "normal",
    60,
    0,
    0,
    0
  ],
  "hyper_fang": [
    "normal",
    80,
    1,
    90,
    0
  ],
  "pursuit": [
    "dark",
    40,
    1,
    100,
    0
  ],
  "stomp": [
    "normal",
    65,
    1,
    100,
    0
  ],
  "rapid_spin": [
    "normal",
    20,
    1,
    100,
    0
  ],
  "drill_peck": [
    "flying",
    80,
    1,
    100,
    0
  ],
  "aerial_ace": [
    "flying",
    60,
    1,
    0,
    0
  ],
  "body_slam": [
    "normal",
    85,
    1,
    100,
    0
  ],
  "slam": [
    "normal",
    80,
    1,
    75,
    0
  ],
  "thunder_shock": [
    "electric",
    40,
    0,
    100,
    0
  ],
  "thunderbolt": [
    "electric",
    95,
    0,
    100,
    0
  ],
  "thunder": [
    "electric",
    120,
    0,
    70,
    0
  ],
  "spark": [
    "electric",
    65,
    1,
    100,
    0
  ],
  "sand_tomb": [
    "ground",
    15,
    1,
    70,
    0
  ],
  "fury_swipes": [
    "normal",
    54,
    1,
    80,
    0
  ],
  "earthquake": [
    "ground",
    100,
    1,
    100,
    0
  ],
  "crunch": [
    "dark",
    80,
    1,
    100,
    0
  ],
  "strength": [
    "normal",
    80,
    1,
    100,
    0
  ],
  "horn_attack": [
    "normal",
    65,
    1,
    100,
    0
  ],
  "cut": [
    "normal",
    50,
    1,
    95,
    0
  ],
  "thrash": [
    "normal",
    90,
    1,
    100,
    0
  ],
  "meteor_mash": [
    "steel",
    100,
    1,
    85,
    0
  ],
  "draining_kiss": [
    "fairy",
    50,
    0,
    100,
    0
  ],
  "double_slap": [
    "normal",
    45,
    1,
    85,
    0
  ],
  "pound": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "moonblast": [
    "fairy",
    95,
    0,
    100,
    0
  ],
  "hyper_beam": [
    "normal",
    75,
    0,
    90,
    0
  ],
  "payback": [
    "dark",
    35,
    1,
    90,
    0
  ],
  "double_edge": [
    "normal",
    120,
    1,
    100,
    0
  ],
  "hyper_voice": [
    "normal",
    90,
    0,
    100,
    0
  ],
  "air_cutter": [
    "flying",
    55,
    0,
    95,
    0
  ],
  "poison_fang": [
    "poison",
    50,
    1,
    100,
    0
  ],
  "absorb": [
    "grass",
    20,
    0,
    100,
    1
  ],
  "smog": [
    "poison",
    20,
    0,
    70,
    0
  ],
  "petal_dance": [
    "grass",
    70,
    0,
    100,
    0
  ],
  "double_hit": [
    "normal",
    70,
    1,
    90,
    0
  ],
  "mud_slap": [
    "ground",
    20,
    0,
    100,
    0
  ],
  "dig": [
    "ground",
    30,
    1,
    100,
    0
  ],
  "tri_attack": [
    "normal",
    80,
    0,
    100,
    0
  ],
  "pay_day": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "cross_chop": [
    "fighting",
    100,
    1,
    80,
    0
  ],
  "karate_chop": [
    "fighting",
    50,
    1,
    100,
    0
  ],
  "low_kick": [
    "fighting",
    50,
    1,
    100,
    0
  ],
  "flame_wheel": [
    "fire",
    60,
    1,
    100,
    0
  ],
  "fire_punch": [
    "fire",
    75,
    1,
    100,
    0
  ],
  "submission": [
    "fighting",
    80,
    1,
    80,
    0
  ],
  "psycho_cut": [
    "psychic",
    35,
    1,
    90,
    0
  ],
  "future_sight": [
    "psychic",
    40,
    0,
    90,
    0
  ],
  "dynamic_punch": [
    "fighting",
    100,
    1,
    50,
    0
  ],
  "rolling_kick": [
    "fighting",
    60,
    1,
    85,
    0
  ],
  "wrap": [
    "normal",
    15,
    1,
    85,
    0
  ],
  "magical_leaf": [
    "grass",
    60,
    0,
    0,
    0
  ],
  "bubble_beam": [
    "water",
    65,
    0,
    100,
    0
  ],
  "rock_blast": [
    "rock",
    75,
    1,
    80,
    0
  ],
  "rollout": [
    "rock",
    30,
    1,
    90,
    0
  ],
  "rock_throw": [
    "rock",
    50,
    1,
    90,
    0
  ],
  "bounce": [
    "flying",
    43,
    1,
    85,
    0
  ],
  "fire_blast": [
    "fire",
    120,
    0,
    85,
    0
  ],
  "surf": [
    "water",
    95,
    0,
    100,
    0
  ],
  "shock_wave": [
    "electric",
    60,
    0,
    0,
    0
  ],
  "zap_cannon": [
    "electric",
    100,
    0,
    50,
    0
  ],
  "false_swipe": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "rage": [
    "normal",
    20,
    1,
    100,
    0
  ],
  "uproar": [
    "normal",
    50,
    0,
    100,
    0
  ],
  "aurora_beam": [
    "ice",
    65,
    0,
    100,
    0
  ],
  "ice_beam": [
    "ice",
    95,
    0,
    100,
    0
  ],
  "mud_bomb": [
    "ground",
    55,
    0,
    100,
    0
  ],
  "sludge": [
    "poison",
    65,
    0,
    100,
    0
  ],
  "clamp": [
    "water",
    35,
    1,
    75,
    0
  ],
  "spike_cannon": [
    "normal",
    60,
    1,
    100,
    0
  ],
  "lick": [
    "ghost",
    20,
    0,
    100,
    0
  ],
  "shadow_punch": [
    "ghost",
    60,
    0,
    0,
    0
  ],
  "shadow_ball": [
    "ghost",
    80,
    0,
    100,
    0
  ],
  "night_shade": [
    "ghost",
    55,
    0,
    95,
    0
  ],
  "iron_tail": [
    "steel",
    100,
    1,
    75,
    0
  ],
  "rock_slide": [
    "rock",
    75,
    1,
    90,
    0
  ],
  "crabhammer": [
    "water",
    90,
    1,
    85,
    0
  ],
  "vise_grip": [
    "normal",
    55,
    1,
    100,
    0
  ],
  "mud_shot": [
    "ground",
    55,
    0,
    95,
    0
  ],
  "barrage": [
    "normal",
    45,
    1,
    85,
    0
  ],
  "egg_bomb": [
    "normal",
    100,
    1,
    75,
    0
  ],
  "bonemerang": [
    "ground",
    100,
    1,
    90,
    0
  ],
  "bone_club": [
    "ground",
    65,
    1,
    85,
    0
  ],
  "brick_break": [
    "fighting",
    75,
    1,
    100,
    0
  ],
  "double_kick": [
    "fighting",
    60,
    1,
    100,
    0
  ],
  "revenge": [
    "fighting",
    60,
    1,
    100,
    0
  ],
  "high_jump_kick": [
    "fighting",
    85,
    1,
    90,
    0
  ],
  "ice_punch": [
    "ice",
    75,
    1,
    100,
    0
  ],
  "mach_punch": [
    "fighting",
    40,
    1,
    100,
    0
  ],
  "sky_uppercut": [
    "fighting",
    85,
    1,
    90,
    0
  ],
  "knock_off": [
    "dark",
    20,
    1,
    100,
    0
  ],
  "megahorn": [
    "bug",
    120,
    1,
    85,
    0
  ],
  "constrict": [
    "normal",
    10,
    1,
    100,
    0
  ],
  "dizzy_punch": [
    "normal",
    70,
    1,
    100,
    0
  ],
  "comet_punch": [
    "normal",
    54,
    1,
    85,
    0
  ],
  "mega_punch": [
    "normal",
    80,
    1,
    85,
    0
  ],
  "twister": [
    "dragon",
    40,
    0,
    100,
    0
  ],
  "fury_cutter": [
    "bug",
    10,
    1,
    95,
    0
  ],
  "blizzard": [
    "ice",
    120,
    0,
    70,
    0
  ],
  "thunder_punch": [
    "electric",
    75,
    1,
    100,
    0
  ],
  "ancient_power": [
    "rock",
    60,
    0,
    100,
    0
  ],
  "rock_tomb": [
    "rock",
    50,
    1,
    80,
    0
  ],
  "sky_attack": [
    "flying",
    70,
    1,
    90,
    0
  ],
  "powder_snow": [
    "ice",
    40,
    0,
    100,
    0
  ],
  "heat_wave": [
    "fire",
    100,
    0,
    90,
    0
  ],
  "outrage": [
    "dragon",
    90,
    1,
    100,
    0
  ],
  "bind": [
    "normal",
    15,
    1,
    75,
    0
  ],
  "feint_attack": [
    "dark",
    60,
    1,
    0,
    0
  ],
  "vital_throw": [
    "fighting",
    70,
    1,
    0,
    0
  ],
  "extreme_speed": [
    "normal",
    80,
    1,
    100,
    0
  ],
  "covet": [
    "normal",
    40,
    1,
    100,
    0
  ],
  "icy_wind": [
    "ice",
    55,
    0,
    95,
    0
  ]
};

/** Exact Gym Leader definitions from V0.57 */
export const V057_GYMS = [
  {
    "id": "pewter",
    "c": "Pewter",
    "l": "Brock",
    "t": "rock",
    "b": "Boulder Badge",
    "r": 20,
    "f": 1500,
    "tm": [
      [
        "geodude",
        22,
        "C",
        0
      ],
      [
        "onix",
        24,
        "C",
        0
      ]
    ]
  },
  {
    "id": "cerulean",
    "c": "Cerulean",
    "l": "Misty",
    "t": "water",
    "b": "Cascade Badge",
    "r": 30,
    "f": 3000,
    "tm": [
      [
        "staryu",
        33,
        "C",
        0
      ],
      [
        "starmie",
        36,
        "C",
        0
      ]
    ]
  },
  {
    "id": "vermilion",
    "c": "Vermilion",
    "l": "Lt. Surge",
    "t": "electric",
    "b": "Thunder Badge",
    "r": 40,
    "f": 5000,
    "tm": [
      [
        "voltorb",
        39,
        "B",
        3
      ],
      [
        "pikachu",
        36,
        "B",
        3
      ],
      [
        "raichu",
        42,
        "B",
        3
      ]
    ]
  },
  {
    "id": "celadon",
    "c": "Celadon",
    "l": "Erika",
    "t": "grass",
    "b": "Rainbow Badge",
    "r": 50,
    "f": 8000,
    "tm": [
      [
        "victreebel",
        47,
        "B",
        2
      ],
      [
        "tangela",
        42,
        "B",
        2
      ],
      [
        "vileplume",
        47,
        "B",
        2
      ]
    ]
  },
  {
    "id": "fuchsia",
    "c": "Fuchsia",
    "l": "Koga",
    "t": "poison",
    "b": "Soul Badge",
    "r": 60,
    "f": 12000,
    "tm": [
      [
        "koffing",
        58,
        "B",
        2
      ],
      [
        "muk",
        60,
        "B",
        2
      ],
      [
        "koffing",
        58,
        "B",
        2
      ],
      [
        "weezing",
        64,
        "B",
        2
      ]
    ]
  },
  {
    "id": "saffron",
    "c": "Saffron",
    "l": "Sabrina",
    "t": "psychic",
    "b": "Marsh Badge",
    "r": 70,
    "f": 16000,
    "tm": [
      [
        "kadabra",
        54,
        "B",
        1
      ],
      [
        "mr_mime",
        53,
        "B",
        1
      ],
      [
        "venomoth",
        54,
        "B",
        1
      ],
      [
        "alakazam",
        71,
        "B",
        1
      ]
    ]
  },
  {
    "id": "cinnabar",
    "c": "Cinnabar",
    "l": "Blaine",
    "t": "fire",
    "b": "Volcano Badge",
    "r": 90,
    "f": 22000,
    "tm": [
      [
        "growlithe",
        69,
        "B",
        2
      ],
      [
        "ponyta",
        67,
        "B",
        2
      ],
      [
        "rapidash",
        69,
        "B",
        2
      ],
      [
        "arcanine",
        92,
        "B",
        2
      ]
    ]
  },
  {
    "id": "viridian",
    "c": "Viridian",
    "l": "Giovanni",
    "t": "ground",
    "b": "Earth Badge",
    "r": 100,
    "f": 30000,
    "tm": [
      [
        "rhyhorn",
        90,
        "C",
        0
      ],
      [
        "dugtrio",
        92,
        "C",
        0
      ],
      [
        "nidoqueen",
        94,
        "C",
        0
      ],
      [
        "nidoking",
        96,
        "C",
        0
      ],
      [
        "rhydon",
        100,
        "C",
        0
      ]
    ]
  }
] as const;

/** Exact Route Challenger definitions from V0.57 */
export const V057_CHALLENGERS = [
  {
    "id": "ben",
    "n": "Jovem Ben",
    "r": 4,
    "pr": [
      4000,
      3100,
      1
    ],
    "tm": [
      [
        "rattata",
        6,
        [
          "tackle"
        ]
      ],
      [
        "ekans",
        7,
        [
          "wrap"
        ]
      ]
    ]
  },
  {
    "id": "rick",
    "n": "Caçador de Insetos Rick",
    "r": 6,
    "pr": [
      6000,
      5200,
      1
    ],
    "tm": [
      [
        "caterpie",
        9,
        [
          "tackle"
        ]
      ],
      [
        "weedle",
        9,
        [
          "poison_sting"
        ]
      ],
      [
        "metapod",
        10,
        [
          "tackle"
        ]
      ]
    ]
  },
  {
    "id": "liam",
    "n": "Campista Liam",
    "r": 7,
    "pr": [
      7000,
      6200,
      1
    ],
    "tm": [
      [
        "geodude",
        7,
        [
          "tackle"
        ]
      ],
      [
        "sandshrew",
        8,
        [
          "scratch"
        ]
      ]
    ]
  },
  {
    "id": "janice",
    "n": "Garota Janice",
    "r": 10,
    "pr": [
      10000,
      8800,
      3
    ],
    "tm": [
      [
        "pidgey",
        12,
        [
          "tackle",
          "gust"
        ]
      ],
      [
        "nidoran_f",
        13,
        [
          "scratch",
          "double_kick",
          "poison_sting",
          "bite"
        ]
      ],
      [
        "oddish",
        12,
        [
          "absorb"
        ]
      ]
    ]
  },
  {
    "id": "marcos",
    "n": "Montanhista Marcos",
    "r": 15,
    "pr": [
      15000,
      14000,
      3
    ],
    "tm": [
      [
        "geodude",
        17,
        [
          "tackle",
          "rock_throw",
          "self_destruct",
          "rollout"
        ]
      ],
      [
        "machop",
        18,
        [
          "low_kick",
          "karate_chop",
          "revenge"
        ]
      ],
      [
        "onix",
        19,
        [
          "tackle",
          "bind",
          "rock_throw",
          "rage"
        ]
      ]
    ]
  },
  {
    "id": "ned",
    "n": "Pescador Ned",
    "r": 20,
    "pr": [
      20000,
      18700,
      4
    ],
    "tm": [
      [
        "poliwag",
        22,
        [
          "bubble",
          "water_gun",
          "double_slap",
          "body_slam"
        ]
      ],
      [
        "goldeen",
        23,
        [
          "peck",
          "horn_attack",
          "fury_attack"
        ]
      ],
      [
        "magikarp",
        20,
        [
          "tackle"
        ]
      ],
      [
        "tentacool",
        24,
        [
          "constrict",
          "acid",
          "bubble_beam",
          "wrap"
        ]
      ]
    ]
  },
  {
    "id": "nancy",
    "n": "Campista Nancy",
    "r": 25,
    "pr": [
      25000,
      23400,
      4
    ],
    "tm": [
      [
        "pikachu",
        27,
        [
          "thunder_shock",
          "quick_attack",
          "slam",
          "thunderbolt"
        ]
      ],
      [
        "meowth",
        28,
        [
          "pay_day",
          "feint_attack",
          "fury_swipes",
          "slash"
        ]
      ],
      [
        "clefairy",
        28,
        [
          "pound",
          "double_slap"
        ]
      ]
    ]
  },
  {
    "id": "edmond",
    "n": "Marinheiro Edmond",
    "r": 30,
    "pr": [
      30000,
      28600,
      5
    ],
    "tm": [
      [
        "machop",
        32,
        [
          "vital_throw",
          "submission",
          "cross_chop",
          "dynamic_punch"
        ]
      ],
      [
        "shellder",
        33,
        [
          "tackle",
          "aurora_beam",
          "clamp",
          "ice_beam"
        ]
      ],
      [
        "tentacruel",
        35,
        [
          "acid",
          "bubble_beam",
          "wrap",
          "hydro_pump"
        ]
      ]
    ]
  },
  {
    "id": "hitoshi",
    "n": "Faixa Preta Hitoshi",
    "r": 40,
    "pr": [
      40000,
      38000,
      6
    ],
    "tm": [
      [
        "mankey",
        42,
        [
          "karate_chop",
          "fury_swipes",
          "cross_chop",
          "thrash"
        ]
      ],
      [
        "primeape",
        44,
        [
          "karate_chop",
          "fury_swipes",
          "cross_chop",
          "thrash"
        ]
      ],
      [
        "machoke",
        45,
        [
          "vital_throw",
          "submission",
          "cross_chop",
          "dynamic_punch"
        ]
      ]
    ]
  },
  {
    "id": "johan",
    "n": "Psíquico Johan",
    "r": 50,
    "pr": [
      50000,
      47300,
      8
    ],
    "tm": [
      [
        "abra",
        50,
        [
          "tackle"
        ]
      ],
      [
        "kadabra",
        53,
        [
          "confusion",
          "psybeam",
          "future_sight",
          "psychic"
        ]
      ],
      [
        "drowzee",
        52,
        [
          "confusion",
          "headbutt",
          "psychic",
          "future_sight"
        ]
      ],
      [
        "hypno",
        55,
        [
          "confusion",
          "headbutt",
          "psychic",
          "future_sight"
        ]
      ]
    ]
  },
  {
    "id": "benny",
    "n": "Criador de Aves Benny",
    "r": 60,
    "pr": [
      60000,
      57700,
      9
    ],
    "tm": [
      [
        "pidgeotto",
        62,
        [
          "tackle",
          "gust",
          "quick_attack",
          "wing_attack"
        ]
      ],
      [
        "fearow",
        64,
        [
          "peck",
          "fury_attack",
          "pursuit",
          "drill_peck"
        ]
      ],
      [
        "dodrio",
        65,
        [
          "tri_attack",
          "rage",
          "uproar",
          "drill_peck"
        ]
      ],
      [
        "pidgeot",
        65,
        [
          "tackle",
          "gust",
          "quick_attack",
          "wing_attack"
        ]
      ]
    ]
  },
  {
    "id": "lola",
    "n": "Beldade Lola",
    "r": 70,
    "pr": [
      70000,
      67600,
      10
    ],
    "tm": [
      [
        "ninetales",
        72,
        [
          "ember",
          "quick_attack",
          "flamethrower",
          "fire_spin"
        ]
      ],
      [
        "persian",
        72,
        [
          "feint_attack",
          "fury_swipes",
          "slash",
          "fake_out"
        ]
      ],
      [
        "wigglytuff",
        74,
        [
          "pound",
          "rollout",
          "double_slap",
          "body_slam"
        ]
      ],
      [
        "cloyster",
        75,
        [
          "tackle",
          "aurora_beam",
          "spike_cannon"
        ]
      ]
    ]
  },
  {
    "id": "thomas",
    "n": "Cavalheiro Thomas",
    "r": 80,
    "pr": [
      80000,
      77000,
      11
    ],
    "tm": [
      [
        "growlithe",
        80,
        [
          "ember",
          "take_down",
          "flame_wheel",
          "flamethrower"
        ]
      ],
      [
        "arcanine",
        85,
        [
          "bite",
          "ember",
          "take_down",
          "extreme_speed"
        ]
      ],
      [
        "tauros",
        84,
        [
          "horn_attack",
          "pursuit",
          "thrash",
          "take_down"
        ]
      ],
      [
        "snorlax",
        85,
        [
          "body_slam",
          "covet",
          "rollout",
          "hyper_beam"
        ]
      ]
    ]
  },
  {
    "id": "gaven",
    "n": "Treinador Ás Gaven",
    "r": 90,
    "pr": [
      90000,
      86300,
      13
    ],
    "tm": [
      [
        "nidoking",
        92,
        [
          "poison_sting",
          "horn_attack",
          "thrash",
          "fury_attack"
        ]
      ],
      [
        "exeggutor",
        92,
        [
          "barrage",
          "stomp",
          "confusion",
          "egg_bomb"
        ]
      ],
      [
        "dewgong",
        92,
        [
          "icy_wind",
          "aurora_beam",
          "take_down",
          "ice_beam"
        ]
      ],
      [
        "gyarados",
        95,
        [
          "bite",
          "twister",
          "hydro_pump",
          "hyper_beam"
        ]
      ]
    ]
  },
  {
    "id": "nicolas",
    "n": "Domador de Dragões Nicolas",
    "r": 100,
    "pr": [
      100000,
      96200,
      15
    ],
    "tm": [
      [
        "dratini",
        98,
        [
          "twister",
          "slam",
          "outrage",
          "hyper_beam"
        ]
      ],
      [
        "dragonair",
        100,
        [
          "twister",
          "slam",
          "outrage",
          "hyper_beam"
        ]
      ],
      [
        "aerodactyl",
        102,
        [
          "bite",
          "ancient_power",
          "take_down",
          "hyper_beam"
        ]
      ],
      [
        "dragonite",
        105,
        [
          "slam",
          "wing_attack",
          "outrage",
          "hyper_beam"
        ]
      ]
    ]
  }
] as const;
