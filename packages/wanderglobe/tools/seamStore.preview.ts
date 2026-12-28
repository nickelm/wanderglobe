/**
 * The portals' seams stored with the world (WP-2.96b): per seed, the world's stage
 * (`bakeSeams`, its tasks run inline by `traceSeamTask` as the app's workers run them) traces
 * every portal on the edits the app builds, the seams go through the tools' disk cache and an
 * IndexedDB world record (`WorldStore` over fake-indexeddb, as the app saves it), are read back
 * and compared with what was traced — vertex for vertex — and with WP-2.96a's seams of the CPU
 * twin (`tools/seams.preview.ts`'s `seams-<seed>.bin`). Each seam's lining (`seamMouth`,
 * `liningSurfaces`) is built and checked to end on the seam's vertices.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/seamStore.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp293a/after: align-<seed>.v8), OLD_DIR
 *   (tools/out/wp296/seams), OUT (tools/out/wp296b/store), GRES.
 *
 * The trace's cost: each task's time on this machine's CPU, summed (one worker's wall time),
 * and the wall time a pool of 3 and 7 workers would take, by dispatching the tasks in order to
 * the first free worker (the stage keeps two a worker in flight), plus the data tiles' synthesis.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { decodeSeams, encodeSeams, seamPoint } from '../src/world/edits/seams';
import type { Seam } from '../src/world/edits/seams';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { bakeSeams, SEAM_BAKE, traceSeamTask } from '../src/world/networks/seamBake';
import type { StoredSeams } from '../src/world/networks/seamBake';
import {
  boreHolds,
  seamHoles,
  tunnelInteriors,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION, WorldStore, worldKey } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import { liningSurfaces, onTube } from '../src/render/world/infra/portalLining';
import { boreProfile, seamedMouths } from '../src/render/world/infra/tunnelKit';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { seamsCacheFile } from './previewSeams';

const env = process.env;

/** Whether two seams are the same, field for field and vertex for vertex (bits). */
function sameSeam(a: Seam, b: Seam): boolean {
  if (a.id !== b.id || a.kind !== b.kind || a.closed !== b.closed) return false;
  if (a.owner.kind !== b.owner.kind || a.owner.ref !== b.owner.ref) return false;
  if (a.levels[0] !== b.levels[0] || a.levels[1] !== b.levels[1]) return false;
  if (a.anchor.x !== b.anchor.x || a.anchor.y !== b.anchor.y || a.anchor.z !== b.anchor.z)
    return false;
  if (a.vertices.length !== b.vertices.length) return false;
  for (let i = 0; i < a.vertices.length; i++) if (a.vertices[i] !== b.vertices[i]) return false;
  const ha = a.hole ?? new Uint32Array();
  const hb = b.hole ?? new Uint32Array();
  if (ha.length !== hb.length) return false;
  for (let i = 0; i < ha.length; i++) if (ha[i] !== hb[i]) return false;
  return true;
}

const sameAll = (a: readonly Seam[], b: readonly Seam[]) =>
  a.length === b.length && a.every((s, i) => sameSeam(s, b[i]!));

/** Wall time (ms) of `tasks` (ms each, in order) on `n` workers, each task to the first free. */
function poolWall(tasks: readonly number[], n: number): number {
  const free = new Array<number>(n).fill(0);
  for (const t of tasks) {
    let k = 0;
    for (let i = 1; i < n; i++) if (free[i]! < free[k]!) k = i;
    free[k]! += t;
  }
  return Math.max(...free);
}

it(
  'stores the seams with the world and reads them back unchanged',
  async () => {
    const seeds = (env.SEEDS ?? '1983,4,7,27').split(',');
    const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname!, 'out', 'wp293a', 'after');
    const oldDir = env.OLD_DIR ?? join(import.meta.dirname!, 'out', 'wp296', 'seams');
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp296b', 'store');
    mkdirSync(outDir, { recursive: true });
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const rows: string[] = [];
    for (const seed of seeds) {
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const R = params.radius;
      const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
      const { world, global } = await previewWorld(
        gpu,
        params,
        COARSE_RESOLUTION,
        gres,
        built.graph,
      );
      const al = deserialize(readFileSync(join(alignDir, `align-${seed}.v8`))) as Alignments;
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const records = tunnelRecords(al);
      const mouths = mouthTerraform(al);
      const bores = boreHolds(records);
      const e0 = performance.now();
      // The one height function as the app builds it (src/app/main.ts, `editsOf`).
      const edits = terrainEditsFor({
        radius: R,
        channels: riverIndex,
        corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
        mouths,
        bores,
        interiors: tunnelInteriors(records, R),
      });
      const editsMs = performance.now() - e0;
      const synth = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: global.finish.biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: global.height,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        windEast: world.maps.windEast,
        windNorth: world.maps.windNorth,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index: riverIndex,
      });
      const taskMs: number[] = [];
      const { seams, stats } = await bakeSeams({
        records,
        radius: R,
        seed: params.seed,
        edits,
        mouths,
        bores,
        channels: riverIndex,
        synthesize: async (keys) => {
          const byKey = new Map(
            (await synth.generate(keys)).map((t) => [tileKeyString(t.key), t.height]),
          );
          return keys.map((k) => byKey.get(tileKeyString(k))!);
        },
        trace: (task) => {
          // Cloned as the app's pool posts it to a worker.
          const r = traceSeamTask(structuredClone(task));
          taskMs.push(r.ms);
          return Promise.resolve(r);
        },
        workers: 1,
      });
      // Stored: the tools' disk cache and the app's IndexedDB record.
      const buffer = encodeSeams(seams);
      const file = seamsCacheFile(params, COARSE_RESOLUTION, gres, al, true);
      writeFileSync(file, new Uint8Array(buffer));
      const b = readFileSync(file);
      const fromDisk = decodeSeams(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const store = new WorldStore(new IDBFactory());
      const key = worldKey(params, COARSE_RESOLUTION, gres);
      const record: StoredSeams = { version: SEAM_BAKE.version, alignment: al.version, buffer };
      await store.save({
        key,
        version: GENERATOR_VERSION,
        savedAt: Date.now(),
        seams: record,
      } as unknown as StoredWorld);
      const loaded = await store.load(key);
      const fromDb = loaded?.seams ? decodeSeams(loaded.seams.buffer) : [];
      const bytesSame =
        loaded?.seams !== undefined &&
        loaded.seams.buffer.byteLength === buffer.byteLength &&
        new Uint8Array(loaded.seams.buffer).every((x, i) => x === new Uint8Array(buffer)[i]);
      // Against WP-2.96a's seams of the CPU twin.
      let old: Seam[];
      try {
        const ob = readFileSync(join(oldDir, `seams-${seed}.bin`));
        old = decodeSeams(ob.buffer.slice(ob.byteOffset, ob.byteOffset + ob.byteLength));
      } catch {
        old = [];
      }
      const oldById = new Map(old.map((s) => [s.id, s]));
      const matchOld = seams.filter((s) => {
        const o = oldById.get(s.id);
        return o !== undefined && sameSeam(s, o);
      }).length;
      // The linings: each built from its seam, its soffit's and extrados' corners on the seam's
      // vertices (the tube's: those not on the face's cap).
      const byPortal = new Map(seams.map((s) => [s.id, s]));
      let lined = 0;
      let kit = 0;
      let runs = 0;
      let worstMiss = 0;
      let tris = 0;
      let liningMs = 0;
      const holes = seamHoles(records, R, seams);
      for (const [k, t] of records.entries()) {
        const l0 = performance.now();
        const ms = seamedMouths(t, k, R, byPortal);
        for (const end of [0, 1] as const) {
          const m = ms[end];
          if (!m) {
            if (byPortal.has(2 * k + end)) kit++;
            continue;
          }
          lined++;
          runs += m.runs.length;
          const ring = boreProfile(t.halfWidth).map(([u, v]) => [u, v] as [number, number]);
          const L = liningSurfaces(t, m, R, ring, m.depth);
          tris += L.soffit.length + L.extrados.length + L.rock.length;
          const corners = L.extrados.flat().map((v) => v.p);
          // Every tube vertex of the seam (on the walls or the arch) is a corner of the extrados.
          const seam = m.seam;
          const p = new Vec3d();
          for (let q = 0; q < seam.vertices.length / 3; q++) {
            seamPoint(seam, q, p);
            const loc = m.cutter.locate(p);
            if (!onTube(m.cutter.profile, loc)) continue;
            let best = Infinity;
            for (const c of corners) best = Math.min(best, c.distanceTo(p));
            worstMiss = Math.max(worstMiss, best);
          }
        }
        liningMs += performance.now() - l0;
      }
      const reach = [...holes].filter(Number.isFinite).sort((a, b) => a - b);
      const sum = taskMs.reduce((a, b) => a + b, 0);
      const md = [
        `# Seams stored, seed ${seed} (WP-2.96b)`,
        '',
        `${records.length} tunnels, ${stats.portals} portals; WP-2.93a's alignment record; the edits as the app builds them (${(editsMs / 1000).toFixed(1)} s).`,
        '',
        '| | |',
        '| --- | --- |',
        `| seams traced | ${seams.length} of ${stats.portals} (${stats.tasks} tasks, ${stats.dataTiles} data tiles, ${stats.missing} ground lookups outside them) |`,
        `| the same as WP-2.96a's (the CPU twin, every bit) | ${matchOld} of ${seams.length} |`,
        `| stored | ${buffer.byteLength} bytes |`,
        `| read back from the tools' disk cache, every bit | ${sameAll(seams, fromDisk) ? 'yes' : 'NO'} |`,
        `| read back from IndexedDB (a world record), the bytes and every bit | ${bytesSame && sameAll(seams, fromDb) ? 'yes' : 'NO'} |`,
        `| data tiles synthesized (s) | ${(stats.synthMs / 1000).toFixed(1)} |`,
        `| tracing, summed over the tasks (s; one worker) | ${(sum / 1000).toFixed(1)} |`,
        `| tracing on 3 and 7 workers (s, wall) | ${(poolWall(taskMs, 3) / 1000).toFixed(1)}, ${(poolWall(taskMs, 7) / 1000).toFixed(1)} |`,
        `| slowest task, slowest portal (s) | ${(Math.max(...taskMs) / 1000).toFixed(1)}, ${(stats.slowestMs / 1000).toFixed(1)} |`,
        `| holes' reach into the hill, median and most (m) | ${reach[Math.floor(reach.length / 2)]?.toFixed(1)}, ${reach.at(-1)?.toFixed(1)} |`,
        `| linings built from the seam; seams left to the portal kit (a tunnel too short) | ${lined}; ${kit} |`,
        `| tube runs a lining | ${(runs / Math.max(1, lined)).toFixed(2)} |`,
        `| worst tube vertex of a seam off the extrados' corners (mm) | ${(worstMiss * 1000).toFixed(3)} |`,
        `| lining triangles (soffit, extrados, throat's rock), per mouth | ${(tris / Math.max(1, lined)).toFixed(0)} |`,
        `| building the linings (s, all) | ${(liningMs / 1000).toFixed(1)} |`,
        '',
      ];
      writeFileSync(join(outDir, `store-${seed}.md`), md.join('\n'));
      writeFileSync(join(outDir, `seams-${seed}.bin`), new Uint8Array(buffer));
      console.log(md.join('\n'));
      rows.push(
        `| ${seed} | ${stats.portals} | ${seams.length} | ${matchOld} | ${buffer.byteLength} | ${sameAll(seams, fromDisk) ? 'yes' : 'NO'} | ${bytesSame && sameAll(seams, fromDb) ? 'yes' : 'NO'} | ${(stats.synthMs / 1000).toFixed(1)} | ${(sum / 1000).toFixed(1)} | ${(poolWall(taskMs, 3) / 1000).toFixed(1)} / ${(poolWall(taskMs, 7) / 1000).toFixed(1)} | ${(stats.slowestMs / 1000).toFixed(1)} | ${lined} / ${kit} | ${(worstMiss * 1000).toFixed(3)} |`,
      );
      writeFileSync(
        join(outDir, 'summary.md'),
        [
          '| Seed | Portals | Seams | Same as WP-2.96a | Stored (bytes) | Disk cache round trip | IndexedDB round trip | Data tiles (s) | Trace, one worker (s) | 3 / 7 workers (s) | Slowest portal (s) | Lined / kit | Worst seam vertex off the lining (mm) |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          ...rows,
          '',
        ].join('\n'),
      );
    }
  },
  6 * 3600_000,
);
