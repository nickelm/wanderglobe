/**
 * Writes a generated world as two files that tools/browser.smoke.mjs puts into the
 * browser's world cache (IndexedDB, worldgen/worldStore.ts), so the app loads the world
 * instead of generating it:
 *
 *   npx vitest run --config vitest.tools.config.ts tools/browser.world.preview.ts
 *   WORLD=tools/out/browser/world-1983 node tools/browser.smoke.mjs
 *
 * This is for machines without a GPU. The app's global pass takes over a quarter of an hour
 * in Chromium on lavapipe (launch.mjs) and never ends on SwiftShader; here it runs on
 * Node's Dawn, once, and is cached on disk as for every other tool (previewWorld.ts).
 *
 * Env: SEED (1983), GRES (global grid, 512: the app's default; a URL with another `gres`
 * finds no cached world), OUT (directory, default tools/out/browser), ALIGNMENTS (a saved
 * record of tools/alignment.preview.ts to store with the world), GIVEN with GIVEN_KEY (a world a
 * game's history settled, previewWorld.ts, and the key the game keeps it under; Nornir's
 * tools/history/given.preview.ts writes the one and prints the other). Writes
 * world-<seed>.json (the record without its arrays) and world-<seed>.bin (the arrays).
 *
 * The record is what the app stores after generating the seed: the coarse pass with its
 * validity retries, the tectonic world of the seed that passed, and the global pass, at
 * the app's coarse resolution and default parameters, under the key the app computes. Its graph
 * has what the app gives it after them, by `openWorld`'s own steps (walkabilityWorld.ts): the named
 * relief of the final world, the water's places and the pairs of the peaks' trails.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { join } from 'node:path';
import { it } from 'vitest';
import { graphWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { GENERATOR_VERSION, worldKey } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import type { Alignments } from '../src/world/networks/alignments';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { walkabilityWorld } from './walkabilityWorld';

/** A value as JSON; typed arrays go to `chunks` and leave a reference. */
function flatten(value: unknown, chunks: Uint8Array[], size: { bytes: number }): unknown {
  const walk = (v: unknown): unknown => {
    if (v === undefined) return { $undefined: true };
    if (typeof v === 'bigint') return { $bigint: v.toString() };
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $number: String(v) };
    if (v === null || typeof v !== 'object') return v;
    if (ArrayBuffer.isView(v)) {
      // Aligned to 8 bytes, so the page can view every element type in place.
      const pad = (8 - (size.bytes % 8)) % 8;
      if (pad) chunks.push(new Uint8Array(pad));
      const offset = size.bytes + pad;
      chunks.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      size.bytes = offset + v.byteLength;
      return { $array: v.constructor.name, offset, bytes: v.byteLength };
    }
    if (v instanceof Map) return { $map: [...v].map(([k, x]) => [walk(k), walk(x)]) };
    if (v instanceof Set) return { $set: [...v].map(walk) };
    if (Array.isArray(v)) return v.map(walk);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(value);
}

it('writes a world for the browser', async () => {
  const seed = process.env.SEED ?? '1983';
  const gres = Number(process.env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const out = process.env.OUT ?? join(import.meta.dirname, 'out', 'browser');
  const { built, global } = await walkabilityWorld(seed, { kept: true });
  // The key the app looks the world up by: its parameters as the debug panel holds them
  // (the default relief scale unrounded, the coarse resolution; WP-2.4a found this tool
  // still keyed 256 cells and a rounded relief scale, so the app never found its world).
  // A world settled by a game's history stands under the key the game gives it.
  if (process.env.GIVEN && !process.env.GIVEN_KEY)
    throw new Error('GIVEN needs GIVEN_KEY, the key under which the app keeps that history');
  const key = worldKey(
    { ...DEFAULT_PLANET_PARAMS, seed },
    COARSE_RESOLUTION,
    gres,
    undefined,
    process.env.GIVEN_KEY,
  );
  const record: StoredWorld = {
    key,
    version: GENERATOR_VERSION,
    savedAt: Date.now(),
    tectonic: built.world,
    map: graphWorld(built),
    global: { n: global.n, height: global.height, uplift: global.uplift, finish: global.finish },
    // ALIGNMENTS=<record> (tools/alignment.preview.ts, SAVE): the roads stored with the world,
    // so a software GPU need not align them (the edits' debug view wants them, WP-2.91).
    ...(process.env.ALIGNMENTS
      ? { alignments: deserialize(readFileSync(process.env.ALIGNMENTS)) as Alignments }
      : {}),
  };
  const chunks: Uint8Array[] = [];
  const size = { bytes: 0 };
  const tree = flatten(record, chunks, size);
  const bin = new Uint8Array(size.bytes);
  let at = 0;
  for (const c of chunks) {
    bin.set(c, at);
    at += c.length;
  }
  mkdirSync(out, { recursive: true });
  const base = join(out, `world-${seed}`);
  writeFileSync(`${base}.json`, JSON.stringify(tree));
  writeFileSync(`${base}.bin`, bin);
  console.log(
    `world ${key} (seed ${String(built.seed)}): ` +
      `${(size.bytes / 2 ** 20).toFixed(0)} MiB → ${base}.json and .bin`,
  );
  global.grid.dispose();
});
