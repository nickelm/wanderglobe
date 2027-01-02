/**
 * Writes `src/data/treeCrowns.json`: the leaf masses of the grown trees, by tree, from the kit's own
 * file, for `src/world/placement/crowns.ts`, which has no kit to ask. To run after `build.py`:
 *
 *   node packages/wanderglobe/tools/treeKit/crowns.mjs
 *
 * `under` is how flat the masses' undersides are, which the file does not say: it is read from the
 * habits (`grow/kinds.py`). `tests/crowns.test.ts` holds the two files together.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const glb = readFileSync(at('../../assets/kits/trees.glb'));
const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));

const habits = readFileSync(at('./grow/kinds.py'), 'utf8').split(/^(?=[A-Z_]+ = Habit\()/m);
const under = {};
for (const h of habits) {
  const name = /^([A-Z_]+) = Habit\(/.exec(h)?.[1];
  const value = /\bunder=([\d.]+)/.exec(h.slice(0, h.indexOf('\n)')))?.[1];
  // The habit's own default (habits.py).
  if (name) under[name.toLowerCase().replaceAll('_', '-')] = Number(value ?? 0.45);
}

const out = {};
for (const [id, t] of Object.entries(json.asset.extras.trees)) {
  if (t.plant || t.masses.length === 0) continue;
  if (under[id] === undefined) throw new Error(`no habit of ${id}`);
  const { height, spread, clear, masses } = t;
  out[id] = { height, spread, clear, under: under[id], masses };
}
const lines = Object.entries(out).map(([id, t]) => `  ${JSON.stringify(id)}: ${JSON.stringify(t)}`);
writeFileSync(at('../../src/data/treeCrowns.json'), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} crowns`);
