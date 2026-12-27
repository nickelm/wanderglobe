/**
 * Coastal spires (WP-2.81, D-415): land cells by the sea that stand far above an older
 * generator's ground and above their own land neighbors, on the global grid. The older world is
 * read from the tool cache (`previewWorld`'s, keyed by generator version), so run the older
 * generator's code once first (a worktree) for that seed. Writes the spires and an offshore view
 * of the tallest few, in the render preview's GEOLOGY_VIEWS format.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/coastSpires.preview.ts
 *
 * Env: SEED (1983), OLD (15: the generator to compare against), OUT (tools/out/wp281b), SPIRES (a
 * spires file written by an earlier run: report this generator's ground at its cells instead of
 * finding new ones), VIEWS_N (3 views), RISE (500 m over OLD), PROM (400 m over the land within
 * three cells), TAG (a suffix for the files written), RIM (a list of generator versions, the
 * current one among them, from the cache: instead of spires, the median land height by distance
 * from the sea and by boundary uplift, to OUT/rim-<seed>.md), GROUND (1: instead of spires,
 * the largest change of the global grid's height against OLD within five cells of every
 * benchmark path key and saga still of the seed, to tell whether they need laying out again).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { cartesianToGeodetic, latLonToDirection } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { hashString64 } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { ROCK_NAMES, rockOf } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import { PROVINCE_NAMES } from '../src/world/provinces';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import { buildWorld } from '../src/world/worldBuild';
import { headingTo } from '../src/render/world/camera/observerStations';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const OLD = Number(env.OLD ?? 15);
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'wp281b');
const RISE = Number(env.RISE ?? 500);
const PROM = Number(env.PROM ?? 400);
const VIEWS_N = Number(env.VIEWS_N ?? 3);
const TAG = env.TAG ?? '';

/** `worldKey` for another generator version. */
function keyFor(params: PlanetParams, version: number, t: number, g: number): string {
  const p = params as unknown as Record<string, unknown>;
  const sorted = Object.keys(p)
    .sort()
    .map((k) => [k, typeof p[k] === 'bigint' ? String(p[k]) : p[k]]);
  const text = JSON.stringify({ v: version, p: sorted, t, g });
  return `${String(params.seed)}-${hashString64(text).toString(16).padStart(16, '0')}`;
}

interface Spire {
  cell: number;
  lat: number;
  lon: number;
  rock: string;
  province: string;
  /** Height (m) per generator label. */
  h: Record<string, number>;
  /** Mean land height within three cells (m) per generator label. */
  around: Record<string, number>;
}

it('finds coastal spires', { timeout: 7_200_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: SEED });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const gres = DEFAULT_GLOBAL_RESOLUTION;
  const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const n = global.n;
  const grid = new CubeGrid(n);
  const H = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const lith = global.finish.lithology!;
  const prov = global.finish.province!;
  const label = `g${GENERATOR_VERSION}`;
  const R = params.radius;

  /** Mean land height within three cells of c, without c. */
  const ring = (h: Float32Array, c: number) => {
    const seen = new Set([c]);
    let front = [c];
    let sum = 0;
    let cnt = 0;
    for (let r = 0; r < 3; r++) {
      const next: number[] = [];
      for (const a of front)
        for (let k = 0; k < 8; k++) {
          const b = grid.neighbors8[a * 8 + k]!;
          if (b < 0 || seen.has(b)) continue;
          seen.add(b);
          next.push(b);
          if (h[b]! > 0) {
            sum += h[b]!;
            cnt++;
          }
        }
      front = next;
    }
    return cnt ? sum / cnt : 0;
  };
  const geo = { lat: 0, lon: 0, alt: 0 };
  const dir = new Vec3d();
  const latLon = (c: number) => {
    dir.set(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
    cartesianToGeodetic(dir, 1, geo);
    return { lat: geo.lat, lon: geo.lon };
  };

  if (env.GROUND) {
    const file = join(
      tmpdir(),
      'wanderglobe-tools-worlds',
      `${keyFor(params, OLD, COARSE_RESOLUTION, gres)}.v8`,
    );
    if (!existsSync(file)) throw new Error(`No generator-${OLD} world for seed ${SEED}`);
    const HO = (deserialize(readFileSync(file)) as StoredWorld).global.height;
    const near = (lat: number, lon: number) => {
      const d = latLonToDirection(lat, lon);
      let best = 0;
      let bd = -Infinity;
      for (let c = 0; c < grid.cellCount; c++) {
        const v =
          grid.centers[c * 3]! * d.x +
          grid.centers[c * 3 + 1]! * d.y +
          grid.centers[c * 3 + 2]! * d.z;
        if (v > bd) {
          bd = v;
          best = c;
        }
      }
      // The largest change within five cells.
      const seen = new Set([best]);
      let front = [best];
      let max = Math.abs(H[best]! - HO[best]!);
      for (let r = 0; r < 5; r++) {
        const next: number[] = [];
        for (const a of front)
          for (let k = 0; k < 8; k++) {
            const b = grid.neighbors8[a * 8 + k]!;
            if (b < 0 || seen.has(b)) continue;
            seen.add(b);
            next.push(b);
            max = Math.max(max, Math.abs(H[b]! - HO[b]!));
          }
        front = next;
      }
      return max;
    };
    const out: string[] = [];
    const pathDir = join(import.meta.dirname, 'bench', 'paths');
    for (const f of readdirSync(pathDir).filter((x) => x.endsWith('.json'))) {
      const path = JSON.parse(readFileSync(join(pathDir, f), 'utf8')) as {
        seed: string;
        keys: { lat: number; lon: number }[];
      };
      if (path.seed !== SEED) continue;
      out.push(`path ${f}: ${Math.max(...path.keys.map((k) => near(k.lat, k.lon))).toFixed(2)} m`);
    }
    const saga = JSON.parse(
      readFileSync(join(import.meta.dirname, 'bench', 'saga.json'), 'utf8'),
    ) as Record<string, unknown>[];
    for (const entry of saga.filter((x) => x.seed === SEED))
      for (const [k, v] of Object.entries(entry)) {
        const pose = v as { lat?: number; lon?: number };
        if (pose && typeof pose.lat === 'number' && typeof pose.lon === 'number')
          out.push(`saga ${k}: ${near(pose.lat, pose.lon).toFixed(2)} m`);
      }
    const text = `# Ground change g${OLD} → g${GENERATOR_VERSION}, seed ${SEED}, within five cells\n\n${out.map((l) => `- ${l}`).join('\n')}\n`;
    writeFileSync(join(OUT, `ground-${SEED}.md`), text);
    console.log(text);
    return;
  }

  if (env.RIM) {
    // Land height by distance from the sea (km) and by boundary uplift (reference m), per
    // generator: does the coast stand taller than the same uplift inland?
    const BANDS = [3, 10, 20, 40, 80, Infinity];
    const UPS = [0, 250, 1000, Infinity];
    const lines = [
      `# Land height by distance from the sea, seed ${SEED}`,
      '',
      'Median (p90) height of dry land cells of the global grid, by the distance to the nearest sea cell and by the boundary uplift of the cell (reference m, the tectonic grid upsampled).',
      '',
      `| generator | uplift | ${BANDS.map((b, i) => `${i ? BANDS[i - 1] : 0}–${b === Infinity ? '' : b} km`).join(' | ')} |`,
      `| --- | --- | ${BANDS.map(() => '---').join(' | ')} |`,
    ];
    for (const v of env.RIM.split(',').map(Number)) {
      let h: Float32Array;
      let up: Float32Array;
      let lk: Float32Array;
      if (v === GENERATOR_VERSION) {
        h = H;
        up = global.uplift;
        lk = lake;
      } else {
        const file = join(
          tmpdir(),
          'wanderglobe-tools-worlds',
          `${keyFor(params, v, COARSE_RESOLUTION, gres)}.v8`,
        );
        if (!existsSync(file)) {
          console.log(`no generator-${v} world for seed ${SEED}`);
          continue;
        }
        const w = deserialize(readFileSync(file)) as StoredWorld;
        h = w.global.height;
        up = w.global.uplift;
        lk = w.global.finish.drainage.lakeDepth;
      }
      // Breadth-first distance (cells) from the sea over the 8-neighbor graph.
      const dist = new Int32Array(grid.cellCount).fill(-1);
      let front: number[] = [];
      for (let c = 0; c < grid.cellCount; c++)
        if (h[c]! <= 0 && !(lk[c]! > 0)) {
          dist[c] = 0;
          front.push(c);
        }
      for (let r = 1; front.length; r++) {
        const next: number[] = [];
        for (const a of front)
          for (let k = 0; k < 8; k++) {
            const b = grid.neighbors8[a * 8 + k]!;
            if (b < 0 || dist[b]! >= 0) continue;
            dist[b] = r;
            next.push(b);
          }
        front = next;
      }
      const cellKm = ((Math.PI / 2) * R) / n / 1000;
      const bins: number[][][] = UPS.map(() => BANDS.map(() => []));
      for (let c = 0; c < grid.cellCount; c++) {
        if (h[c]! <= 0 || lk[c]! > 0 || dist[c]! < 0) continue;
        const km = dist[c]! * cellKm;
        bins[UPS.findIndex((u) => up[c]! < u)]![BANDS.findIndex((b) => km <= b)]!.push(h[c]!);
      }
      const q = (a: number[], f: number) => {
        if (!a.length) return '–';
        a.sort((x, y) => x - y);
        return Math.round(a[Math.min(a.length - 1, Math.floor(f * a.length))]!);
      };
      UPS.forEach((u, i) =>
        lines.push(
          `| g${v} | ${i ? UPS[i - 1] : '< 0'}${u === Infinity ? '+' : i ? `–${u}` : ''} | ${bins[i]!.map((a) => `${q(a, 0.5)} (${q(a, 0.9)})`).join(' | ')} |`,
        ),
      );
    }
    writeFileSync(join(OUT, `rim-${SEED}.md`), lines.join('\n') + '\n');
    return;
  }

  if (env.SPIRES) {
    // The ground of this generator at an earlier run's spires.
    const list = JSON.parse(readFileSync(env.SPIRES, 'utf8')) as Spire[];
    for (const s of list) {
      s.h[label] = Math.round(H[s.cell]!);
      s.around[label] = Math.round(ring(H, s.cell));
    }
    writeFileSync(env.SPIRES, JSON.stringify(list, null, 1));
    const labels = Object.keys(list[0]?.h ?? {});
    console.log(`spires at ${env.SPIRES}: ${labels.join(' / ')}`);
    for (const s of list.slice(0, 20))
      console.log(
        `${(s.lat / (Math.PI / 180)).toFixed(4)}, ${(s.lon / (Math.PI / 180)).toFixed(4)} ${s.rock}: ${labels.map((l) => `${s.h[l]} (${s.around[l]})`).join(' / ')}`,
      );
    return;
  }

  const oldFile = join(
    tmpdir(),
    'wanderglobe-tools-worlds',
    `${keyFor(params, OLD, COARSE_RESOLUTION, gres)}.v8`,
  );
  if (!existsSync(oldFile))
    throw new Error(`No generator-${OLD} world for seed ${SEED} in the cache (${oldFile})`);
  const old = deserialize(readFileSync(oldFile)) as StoredWorld;
  if (old.version !== OLD || old.global.n !== n) throw new Error('Cached world does not match');
  const HO = old.global.height;
  const oldLabel = `g${OLD}`;

  const sea = (c: number) => H[c]! <= 0 && !(lake[c]! > 0);
  const spires: Spire[] = [];
  let coastal = 0;
  for (let c = 0; c < grid.cellCount; c++) {
    if (H[c]! <= 0 || lake[c]! > 0) continue;
    let bySea = false;
    for (let k = 0; k < 4; k++) if (sea(grid.neighbors4[c * 4 + k]!)) bySea = true;
    if (!bySea) continue;
    coastal++;
    const rise = H[c]! - HO[c]!;
    if (rise < RISE) continue;
    const around = ring(H, c);
    if (H[c]! - around < PROM) continue;
    spires.push({
      cell: c,
      ...latLon(c),
      rock: ROCK_NAMES[rockOf(lith[c]!)]!,
      province: PROVINCE_NAMES[prov[c]!]!,
      h: { [oldLabel]: Math.round(HO[c]!), [label]: Math.round(H[c]!) },
      around: { [oldLabel]: Math.round(ring(HO, c)), [label]: Math.round(around) },
    });
  }
  spires.sort((a, b) => b.h[label]! - a.h[label]!);
  const byRock: Record<string, number> = {};
  for (const s of spires) byRock[s.rock] = (byRock[s.rock] ?? 0) + 1;
  console.log(
    `seed ${SEED}: ${coastal} coastal cells, ${spires.length} spires (${label} ≥ ${RISE} m over ${oldLabel} and ≥ ${PROM} m over the land within three cells); by rock ${JSON.stringify(byRock)}`,
  );
  writeFileSync(join(OUT, `spires-${SEED}${TAG}.json`), JSON.stringify(spires, null, 1));

  // Offshore views of the tallest, at least 50 km apart, facing them from the sea.
  const views: unknown[] = [];
  const chosen: Spire[] = [];
  const p = new Vec3d();
  const q = new Vec3d();
  const away = new Vec3d();
  for (const s of spires) {
    if (chosen.length >= VIEWS_N) break;
    p.set(grid.centers[s.cell * 3]!, grid.centers[s.cell * 3 + 1]!, grid.centers[s.cell * 3 + 2]!);
    if (
      chosen.some((o) => {
        q.set(
          grid.centers[o.cell * 3]!,
          grid.centers[o.cell * 3 + 1]!,
          grid.centers[o.cell * 3 + 2]!,
        );
        return Math.acos(Math.min(1, p.dot(q))) * R < 50_000;
      })
    )
      continue;
    // Toward the sea: the mean direction of the sea cells within four cells.
    away.set(0, 0, 0);
    const seen = new Set([s.cell]);
    let front = [s.cell];
    for (let r = 0; r < 4; r++) {
      const next: number[] = [];
      for (const a of front)
        for (let k = 0; k < 8; k++) {
          const b = grid.neighbors8[a * 8 + k]!;
          if (b < 0 || seen.has(b)) continue;
          seen.add(b);
          next.push(b);
          if (sea(b))
            away.add(
              q
                .set(grid.centers[b * 3]!, grid.centers[b * 3 + 1]!, grid.centers[b * 3 + 2]!)
                .sub(p),
            );
        }
      front = next;
    }
    if (away.length() === 0) continue;
    away.normalize();
    // Near: 6 km out, 150 m above the sea; far: 25 km out, 1,000 m up.
    const poseAt = (D: number, alt: number) => {
      const eye = new Vec3d()
        .copy(p)
        .addScaled(away, D / R)
        .normalize();
      const eyeGeo = cartesianToGeodetic(eye, 1);
      const pitch = Math.max(-0.05, Math.min(0.3, 0.55 * Math.atan2(s.h[label]! - alt, D)));
      return { lat: eyeGeo.lat, lon: eyeGeo.lon, heading: headingTo(eye, p), pitch, altitude: alt };
    };
    const near = poseAt(6000, 150);
    const far = poseAt(25_000, 1000);
    chosen.push(s);
    views.push({ seed: SEED, kind: `spire${chosen.length}`, walk: near, near, far });
  }
  writeFileSync(join(OUT, `spire-views-${SEED}${TAG}.json`), JSON.stringify(views, null, 1));
  for (const s of spires.slice(0, 20))
    console.log(
      `${(s.lat / (Math.PI / 180)).toFixed(4)}, ${(s.lon / (Math.PI / 180)).toFixed(4)} ${s.rock}, ${s.province}: ${oldLabel} ${s.h[oldLabel]} m (land around ${s.around[oldLabel]}), ${label} ${s.h[label]} m (around ${s.around[label]})`,
    );
});
