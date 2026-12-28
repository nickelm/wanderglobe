/**
 * The roads' berms of a world (WP-2.103a, D-719 to D-721): the bake's sums, the volume balance of
 * every berm, what the final surface keeps of each, the berms by rock, and the review views.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/berms.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp2103/after: align-<seed>.bin, records of
 *   generator 35 with the ground beside the roads), GRES, STEP (2: the balance's raster, m),
 *   SURFACE_STEP (3: the final surface's raster, m; 0 skips it), SURFACE_EVERY
 *   (25: every how manyth berm the final surface measures), BALANCE_EVERY (1: the same for the
 *   balance), OUT (tools/out/wp2103),
 *   VIEWS_SEED (1983: the seed whose berms get review views).
 *
 * Measured per berm:
 * - **the balance** (`bermBalance`): its raise drawn by the stack's CPU twin on level ground,
 *   integrated over a raster of at most STEP m (finer for a narrow berm) of its footprint, against the volume its records hold;
 *   D-547's bound is 2%;
 * - **the bake's share**: its volume against the spoil of its road's stations (its tapered ends
 *   leave a share with the road);
 * - **the final surface** (SURFACE_STEP): the height function with every edit, with and without
 *   the berms, over the global grid's ground, integrated over the berm's footprint: what the
 *   rivers' protection, the lakes, the sea and the other roads' formations leave of it.
 *
 * Output: OUT/berms-<seed>.md and .json, and OUT/berm-views.json (for `VIEWS=berms` in
 * tools/render.preview.ts): the largest berm of three rock families on VIEWS_SEED, from its road
 * and from 300 m.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { globalMapSampler, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import {
  drawnGroundSampler,
  PROFILE_GROUND_LEVEL,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import { tileTuningFromEnv } from './tileTuning';
import { localFrame } from '../src/world/edits/frame';
import { RockKind, ROCK_KIND_NAMES } from '../src/world/geology/rocks';
import { alignedPoint, alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { alignmentBerms, BERM, bermBalance, bermLine } from '../src/world/networks/berms';
import type { BermEdit } from '../src/world/networks/berms';
import { gnomonic } from '../src/world/networks/pieces';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

const latLon = (d: Readonly<Vec3d>): [number, number] => [
  Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG,
  Math.atan2(d.x, d.z) / DEG,
];

/** Heading (deg clockwise from north) of tangent `t` at `p`. */
function headingOf(p: Readonly<Vec3d>, t: Readonly<Vec3d>): number {
  const { east, north } = localFrame(p);
  return (Math.atan2(t.dot(east), t.dot(north)) / DEG + 360) % 360;
}

/** The rock families of the review: hard crystalline, bedded and soft, cover. */
const FAMILY = (k: number): 'hard' | 'bedded' | 'cover' =>
  k >= RockKind.Alluvium
    ? 'cover'
    : k === RockKind.Granite ||
        k === RockKind.Gneiss ||
        k === RockKind.Quartzite ||
        k === RockKind.Basalt
      ? 'hard'
      : 'bedded';

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

it('measures the berms', async () => {
  const seeds = (env.SEEDS ?? '1983,4,7,27').split(',');
  const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname!, 'out', 'wp2103', 'after');
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2103');
  const step = Number(env.STEP ?? 2);
  const surfaceStep = Number(env.SURFACE_STEP ?? 3);
  const surfaceEvery = Number(env.SURFACE_EVERY ?? 25);
  const balanceEvery = Number(env.BALANCE_EVERY ?? 1);
  const viewsSeed = env.VIEWS_SEED ?? '1983';
  mkdirSync(outDir, { recursive: true });
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const views: { seed: string; name: string; cam: number[]; look: string }[] = [];
  for (const seed of seeds) {
    const log: string[] = [];
    const say = (s: string) => {
      log.push(s);
      console.log(s);
      writeFileSync(join(outDir, `berms-${seed}.md`), log.join('\n') + '\n');
    };
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const al = deserialize(readFileSync(join(alignDir, `align-${seed}.bin`))) as Alignments;
    if (!al.side) throw new Error(`align-${seed}.bin has no sides: align it at generator 35`);
    const geology = global.geology ?? null;
    const corridors = alignmentCorridors(al, params.seed, geology);
    const { berms, stats } = alignmentBerms(al, corridors, geology);
    say(`# The berms of seed ${seed}\n`);
    say(bermLine(stats));
    // The balance of every berm.
    const t0 = performance.now();
    const ratios: number[] = [];
    let worst = { ratio: 1, at: -1 };
    const ratioOf = new Float64Array(berms.length).fill(NaN);
    for (let i = 0; i < berms.length; i += balanceEvery) {
      const r = bermBalance(berms[i]!, R, step).ratio;
      ratios.push(r);
      ratioOf[i] = r;
      if (Math.abs(r - 1) > Math.abs(worst.ratio - 1)) worst = { ratio: r, at: i };
    }
    const over = ratios.filter((r) => Math.abs(r - 1) > 0.02).length;
    say(
      `\nBalance (drawn / held, a raster of at most ${step} m): ${ratios.length} of ${berms.length} berms, median ${pct(ratios, 0.5).toFixed(4)}, ` +
        `5% ${pct(ratios, 0.05).toFixed(4)}, 95% ${pct(ratios, 0.95).toFixed(4)}, worst ${worst.ratio.toFixed(4)} ` +
        `(berm ${worst.at}), ${over} beyond 2%; in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
    );
    const share = berms.map((b) => (b.spoil > 0 ? b.volume / b.spoil : 1));
    say(
      `Held against the spoil of their stations: median ${pct(share, 0.5).toFixed(3)}, 5% ${pct(share, 0.05).toFixed(3)} ` +
        `(the tapered ends leave the rest with the road)`,
    );
    const hs = berms.map((b) => Math.max(...b.height));
    const ws = berms.map((b) => {
      let w = 0;
      for (let i = 0; i < b.height.length; i++)
        w = Math.max(w, 2 * (b.top[i]! + (1.35 * b.height[i]!) / Math.max(b.tan[i]!, 1e-3)));
      return w;
    });
    const lens = berms.map((b) => {
      let s = 0;
      const a = new Vec3d();
      const c = new Vec3d();
      for (let i = 1; i < b.height.length; i++) {
        a.set(b.points[i * 3 - 3]!, b.points[i * 3 - 2]!, b.points[i * 3 - 1]!);
        c.set(b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!);
        s += a.distanceTo(c) * R;
      }
      return s;
    });
    say(
      `Heights: median ${pct(hs, 0.5).toFixed(1)} m, 90% ${pct(hs, 0.9).toFixed(1)} m, ${hs.filter((h) => h >= 5.99).length} at the cap; ` +
        `widths median ${pct(ws, 0.5).toFixed(0)} m, 90% ${pct(ws, 0.9).toFixed(0)} m, widest ${Math.max(0, ...ws).toFixed(0)} m; ` +
        `${(lens.reduce((s, x) => s + x, 0) / 1000).toFixed(1)} km of berm`,
    );
    const byRock = new Map<number, { n: number; v: number }>();
    for (const b of berms) {
      const e = byRock.get(b.rock) ?? { n: 0, v: 0 };
      e.n++;
      e.v += b.volume;
      byRock.set(b.rock, e);
    }
    say(
      `By rock: ` +
        [...byRock.entries()]
          .sort((a, b) => b[1].v - a[1].v)
          .map(([k, e]) => `${ROCK_KIND_NAMES[k]} ${e.n} (${(e.v / 1e3).toFixed(0)}k m³)`)
          .join(', '),
    );
    // The final surface: every edit with the berms and without, over the grid's ground.
    if (surfaceStep > 0) {
      const t1 = performance.now();
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const records = tunnelRecords(al);
      const parts = {
        radius: R,
        channels: riverIndex,
        corridors,
        mouths: mouthTerraform(al),
        bores: boreHolds(records),
        interiors: tunnelInteriors(records, R),
      };
      const without = terrainEditsFor(parts);
      const withB = terrainEditsFor({ ...parts, berms });
      // The drawn ground (the level-6 data tiles with the render detail, the profile's ground):
      // the berms were shaped on it, so a coarser ground would bury them in other banks.
      const kept: number[] = [];
      const d = new Vec3d();
      const sampled: { b: BermEdit; dirs: Float64Array; cell: number }[] = [];
      const keys = new Map<string, TileKey>();
      for (let bi = 0; bi < berms.length; bi += surfaceEvery) {
        const b = berms[bi]!;
        const n = b.height.length;
        const mid = new Vec3d(
          b.points[Math.floor(n / 2) * 3]!,
          b.points[Math.floor(n / 2) * 3 + 1]!,
          b.points[Math.floor(n / 2) * 3 + 2]!,
        );
        const frame = gnomonic(mid, R);
        const xy: [number, number][] = [];
        for (let i = 0; i < n; i++) {
          d.set(b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!);
          xy.push(frame.toPlane(d));
        }
        let wide = 0;
        for (let i = 0; i < n; i++) wide = Math.max(wide, b.top[i]!);
        const far = wide + b.reach + surfaceStep;
        const cells = new Set<string>();
        for (let i = 0; i + 1 < n; i++) {
          const [ax, ay] = xy[i]!;
          const [bx, by] = xy[i + 1]!;
          const ex = bx - ax;
          const ey = by - ay;
          const l2 = ex * ex + ey * ey;
          for (
            let y = Math.floor((Math.min(ay, by) - far) / surfaceStep);
            y <= Math.ceil((Math.max(ay, by) + far) / surfaceStep);
            y++
          )
            for (
              let x = Math.floor((Math.min(ax, bx) - far) / surfaceStep);
              x <= Math.ceil((Math.max(ax, bx) + far) / surfaceStep);
              x++
            ) {
              const px = (x + 0.5) * surfaceStep - ax;
              const py = (y + 0.5) * surfaceStep - ay;
              const t = l2 > 0 ? Math.min(1, Math.max(0, (px * ex + py * ey) / l2)) : 0;
              if (Math.hypot(px - t * ex, py - t * ey) <= far) cells.add(`${x},${y}`);
            }
        }
        const dirs = new Float64Array(cells.size * 3);
        let k = 0;
        for (const c of cells) {
          const [x, y] = c.split(',').map(Number) as [number, number];
          frame.toSphere((x + 0.5) * surfaceStep, (y + 0.5) * surfaceStep, d);
          dirs.set([d.x, d.y, d.z], k++ * 3);
          const key = tileForDirection(d, PROFILE_GROUND_LEVEL);
          keys.set(tileKeyString(key), key);
        }
        sampled.push({ b, dirs, cell: surfaceStep * surfaceStep });
      }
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
        settlements: tileSettlements(built.graph.settlements),
        tuning: tileTuningFromEnv(),
      });
      const tiles = new Map<string, Float32Array>();
      const list = [...keys.values()];
      for (let i = 0; i < list.length; i += 32) {
        const batch = list.slice(i, i + 32);
        const data = await synth.generate(batch);
        batch.forEach((key, j) => tiles.set(tileKeyString(key), data[j]!.height));
      }
      const ground = drawnGroundSampler(tiles, R, renderDetailNoise(params.seed));
      for (const { b, dirs, cell } of sampled) {
        let v = 0;
        for (let k = 0; k < dirs.length; k += 3) {
          d.set(dirs[k]!, dirs[k + 1]!, dirs[k + 2]!);
          const g = ground.height(d);
          v += (withB.apply(d, g) - without.apply(d, g)) * cell;
        }
        kept.push(b.volume > 0 ? v / b.volume : 1);
      }
      say(
        `On the final surface (the drawn ground, ${keys.size} data tiles, every edit, ${surfaceStep} m, every ${surfaceEvery}th berm): kept median ${pct(kept, 0.5).toFixed(3)}, ` +
          `10% ${pct(kept, 0.1).toFixed(3)}, 90% ${pct(kept, 0.9).toFixed(3)}; ${kept.filter((k) => k < 0.9).length} keep under 90% ` +
          `(rivers, lakes, the sea, other roads); in ${((performance.now() - t1) / 1000).toFixed(1)} s`,
      );
    }
    writeFileSync(
      join(outDir, `berms-${seed}.json`),
      JSON.stringify(
        {
          seed,
          stats,
          berms: berms.map((b, i) => ({
            i,
            link: b.source.link,
            first: b.source.first,
            side: b.source.side,
            rock: ROCK_KIND_NAMES[b.rock],
            volume: Math.round(b.volume),
            spoil: Math.round(b.spoil),
            height: +hs[i]!.toFixed(2),
            length: Math.round(lens[i]!),
            balance: Number.isNaN(ratioOf[i]!) ? null : +ratioOf[i]!.toFixed(5),
          })),
        },
        null,
        1,
      ),
    );
    // The review views: per rock family, the largest berm cast down a side slope (its ground
    // falling over BERM.sideSlope at its middle, 2 to 4.5 m high), from its road and from 300 m.
    if (seed === viewsSeed) {
      const best = new Map<string, BermEdit>();
      for (const b of berms) {
        const f = FAMILY(b.rock);
        const top = Math.max(...b.height);
        if (top < 2 || top > 4.5) continue;
        const mid = b.source.first + Math.floor(b.height.length / 2);
        const fall = al.side![mid * 2 + (b.source.side === 1 ? 0 : 1)]!;
        if (!(fall < -BERM.sideSlope)) continue;
        const cur = best.get(f);
        if (!cur || b.volume > cur.volume) best.set(f, b);
      }
      for (const [family, b] of best) {
        const n = b.height.length;
        const k = Math.floor(n / 2);
        const road = b.source.first + k;
        const link = b.source.link;
        // The road's point and its heading there; the eye 60 m back along the road.
        const at = alignedPoint(al, link, road);
        const ahead = alignedPoint(al, link, Math.min(al.offsets[link + 1]! - 1, road + 1));
        const back = alignedPoint(al, link, Math.max(al.offsets[link]!, road - 1));
        const t = ahead.clone().sub(back);
        t.addScaled(at, -t.dot(at)).normalize();
        const heading = headingOf(at, t);
        const steps = Math.max(1, Math.round(60 / Math.max(1, (back.distanceTo(ahead) * R) / 2)));
        const eyeAt = Math.max(al.offsets[link]!, road - steps);
        const eye = alignedPoint(al, link, eyeAt);
        const [elat, elon] = latLon(eye);
        // From 60 m back along the road, toward the berm's side by 35°, down the slope.
        const toward = (heading + b.source.side * -35 + 360) % 360;
        views.push({
          seed,
          name: `berm-${family}-road`,
          cam: [
            +elat.toFixed(6),
            +elon.toFixed(6),
            +(al.design[eyeAt]! + 1.8).toFixed(1),
            +toward.toFixed(1),
            -10,
            60,
          ],
          look: `The ${ROCK_KIND_NAMES[b.rock]} berm from its road (${(b.volume / 1e3).toFixed(1)}k m³, up to ${Math.max(...b.height).toFixed(1)} m)`,
        });
        // From 300 m: downhill of the berm, 250 m out and 170 m up, looking back at its middle
        // and the road above it.
        const bm = new Vec3d(b.points[k * 3]!, b.points[k * 3 + 1]!, b.points[k * 3 + 2]!);
        const left = at.clone().cross(t).normalize();
        const from = bm
          .clone()
          .addScaled(left, (b.source.side * 250) / R)
          .normalize();
        const [alat, alon] = latLon(from);
        const g = Math.max(globalMapSampler(global.height, global.n)(from), 0);
        const look = bm.clone().sub(from);
        look.addScaled(from, -look.dot(from)).normalize();
        views.push({
          seed,
          name: `berm-${family}-300`,
          cam: [
            +alat.toFixed(6),
            +alon.toFixed(6),
            +(Math.max(g, al.design[road]!) + 170).toFixed(1),
            +headingOf(from, look).toFixed(1),
            -32,
            60,
          ],
          look: `The ${ROCK_KIND_NAMES[b.rock]} berm from 300 m`,
        });
        say(
          `View ${family}: berm of link ${link} at ${latLon(bm)
            .map((x) => x.toFixed(5))
            .join(', ')}, ${ROCK_KIND_NAMES[b.rock]}, ` +
            `${(b.volume / 1e3).toFixed(1)}k m³, up to ${Math.max(...b.height).toFixed(1)} m`,
        );
      }
    }
  }
  if (views.length > 0)
    writeFileSync(join(outDir, 'berm-views.json'), JSON.stringify(views, null, 1));
}, 7_200_000);
