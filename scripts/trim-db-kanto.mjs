import fs from "node:fs";
import path from "node:path";

const dbPath = path.resolve("src/data/pokehunt-db.json");
const rawBefore = fs.readFileSync(dbPath, "utf8");
const db = JSON.parse(rawBefore);

const kantoIds = new Set(db.species.filter((s) => s.dex >= 1 && s.dex <= 151).map((s) => s.id));
const trimmedSpecies = db.species
  .filter((s) => s.dex >= 1 && s.dex <= 151)
  .map((s) => ({
    ...s,
    // Keep `from` untouched so `evoRoot()` preserves baby links (e.g. hitmonlee/hitmonchan -> tyrogue)!
    // Trim non-Kanto evolution branches (`evolves` pointing outside dex 1..151).
    evolves: Array.isArray(s.evolves) ? s.evolves.filter((e) => kantoIds.has(e.to)) : [],
  }));

// HARD RULE from SupremeJudge: NEVER trim `db.moves` (all 450 moves stay intact for Ditto & demoState.ts!)
const out = {
  ...db,
  meta: {
    ...db.meta,
    speciesCount: trimmedSpecies.length,
    movesCount: Object.keys(db.moves).length,
    kantoOnlySpecies: true,
  },
  species: trimmedSpecies,
};

const rawAfter = JSON.stringify(out);
fs.writeFileSync(dbPath, rawAfter, "utf8");
console.log(
  `Trimmed pokehunt-db.json: species ${db.species.length} -> ${trimmedSpecies.length}, moves kept ${Object.keys(db.moves).length}, size ${Math.round(rawBefore.length / 1024)} KB -> ${Math.round(rawAfter.length / 1024)} KB`
);
