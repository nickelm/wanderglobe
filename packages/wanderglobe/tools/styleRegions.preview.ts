/**
 * The style regions of a world (WP-2.211, D-1265), from the coarse pass: what each region holds, how
 * many settlements change what they are built with, how the borders fall, and maps of it.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/styleRegions.preview.ts
 *
 * Env: SEED (1983), GIVEN (a world its history settled, `previewWorld.ts`), OUT (default
 * tools/out/regions), CHAINS (list so many roads over a border, with the settlements along them).
 * Writes regions-<seed>[-given]-before.png and -after.png: a dot per settlement in the color of what
 * it is built with (green: the northern kit; orange: earthen courts; dark gray: the older planner's
 * houses, where a style has no kit), over the land in the color its climate asks for (before) or
 * its region's kit (after; purple: it waits for raised timber), with the regions' borders and
 * numbers.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  FieldSystem,
  fieldSystemFor,
  settlementGround,
  TRADITIONS,
} from '../src/world/farmland/systems';
import { SETTLEMENT_RIVER } from '../src/world/graph/graph';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { earthenAt } from '../src/world/settlements/grown/dryLands';
import { packForStyle } from '../src/world/settlements/grown/packs';
import { kitForClimate, REGION_KITS } from '../src/world/settlements/regionKits';
import { regionPacks } from '../src/world/settlements/regionPacks';
import { settlementStyles } from '../src/world/settlements/styles';
import { Style } from '../src/world/settlements/types';
import { buildWorld } from '../src/world/worldBuild';
import { encodePng } from './png';
import { previewGiven } from './previewWorld';
import { drawText } from './sheet';

const { SEED = '1983', OUT = join(import.meta.dirname, 'out/regions'), CHAINS = '0' } = process.env;
const W = 1800;
const H = 900;
type Rgb = readonly [number, number, number];
const KIT: readonly Rgb[] = [
  [70, 130, 90],
  [215, 125, 45],
  [140, 80, 170],
];
const OLD: Rgb = [90, 90, 95];
const INK: Rgb = [20, 20, 25];
const percent = (v: number, of: number) => `${((100 * v) / of).toFixed(0)}%`;

it('draws the style regions of a world', () => {
  const name = `${SEED}${previewGiven ? '-given' : ''}`;
  const { graph, world } = buildWorld(
    { ...DEFAULT_PLANET_PARAMS, seed: SEED },
    { given: previewGiven },
  );
  const { maps } = world;
  const res = world.info.resolution;
  const s = graph.settlements;
  const n = s.cells.length;
  const biomeOf = (i: number) => maps.biome[s.cells[i]!]!;
  const moistureOf = (i: number) => maps.moisture[s.cells[i]!]!;
  const t0 = performance.now();
  const packs = regionPacks(graph, biomeOf, moistureOf);
  const ms = performance.now() - t0;
  const { regions } = packs;
  const styles = settlementStyles(graph, biomeOf);
  /** What it is built with, by `KIT`; −1 the older planner's houses. */
  const before = Array.from({ length: n }, (_, i) =>
    earthenAt(styles[i]!, biomeOf(i), moistureOf(i))
      ? 1
      : packForStyle(styles[i] as Style)
        ? 0
        : -1,
  );
  const north = Array.from({ length: n }, (_, i) => (packForStyle(styles[i] as Style) ? 0 : -1));
  const of = Array.from({ length: n }, (_, i) => packs.of(i));
  const after = of.map((o, i) =>
    o.pack ? REGION_KITS.findIndex((k) => k.pack === o.pack) : north[i]!,
  );

  // ---- Numbers --------------------------------------------------------------------------------
  const kitAt = (i: number) => regions.kit[regions.of[i]!]!;
  const sum = (f: (i: number) => number) => s.cells.reduce((a, _, i) => a + f(i), 0);
  const count = (f: (i: number) => boolean) => sum((i) => (f(i) ? 1 : 0));
  const people = sum((i) => s.population[i]!);
  const fits = (i: number) => kitForClimate(biomeOf(i), moistureOf(i)) === kitAt(i);
  const share = (list: readonly number[]) =>
    [-1, 0, 1]
      .map((k) =>
        percent(
          count((i) => list[i] === k),
          n,
        ),
      )
      .join(' / ');
  // What following the regions would move in the fields, which keep each settlement's own style.
  const ground = { ...maps, resolution: res };
  const system = (i: number, style: Style) => {
    const p = new Vec3d(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!);
    const g = settlementGround(ground, p, graph.radius, (s.flags[i]! & SETTLEMENT_RIVER) !== 0);
    return fieldSystemFor(TRADITIONS[style], g);
  };
  const moved = { fields: 0, terraces: 0 };
  for (let i = 0; i < n; i++) {
    const own = styles[i] as Style;
    const dry = own === Style.Arid || own === Style.Mediterranean;
    const { pack } = REGION_KITS[kitAt(i)]!;
    const next =
      pack === 'earthen-courts'
        ? dry
          ? own
          : Style.Arid
        : pack === 'medieval-north' && !packForStyle(own)
          ? Style.Western
          : own;
    const [a, b] = [system(i, own), system(i, next)];
    if (a !== b) moved.fields++;
    if ((a === FieldSystem.Terraces) !== (b === FieldSystem.Terraces)) moved.terraces++;
  }
  const guests = of.flatMap((o) => (o.guests ? [o.guests.share] : []));
  console.log(
    `${name}: ${n} settlements, ${regions.kit.length} regions, ${ms.toFixed(0)} ms\n` +
      `  its own climate's kit is its region's: ${percent(count(fits), n)} of the settlements, ${percent(
        sum((i) => (fits(i) ? s.population[i]! : 0)),
        people,
      )} of the people\n` +
      `  its region waits for a kit: ${percent(
        count((i) => packs.waits(i) !== null),
        n,
      )} of the settlements\n` +
      `  old planner / northern / earthen: ${share(before)} before, ${share(after)} after; ${percent(
        count((i) => before[i] !== after[i]),
        n,
      )} change\n` +
      `  near a border: ${guests.length} settlements, ${percent(
        guests.reduce((a, g) => a + g, 0),
        guests.length || 1,
      )} of their houses the neighbors' on average\n` +
      `  fields that followed the regions: ${percent(moved.fields, n)} of the settlements another system, ${moved.terraces} terraces won or lost`,
  );
  const kits = REGION_KITS.length;
  regions.kit.forEach((k, r) => {
    const own = REGION_KITS.map(
      (q, i) => `${q.id} ${percent(regions.byKit[r * kits + i]!, regions.people[r]!)}`,
    );
    console.log(
      `  ${r} ${REGION_KITS[k]!.id}: ${count((i) => regions.of[i] === r)} settlements, ` +
        `${percent(regions.people[r]!, people)} of the people, who live in the climate of ${own.join(', ')}`,
    );
  });
  chains(Number(CHAINS));

  /** Roads over a border: four settlements in a row, two on each side. */
  function chains(most: number): void {
    if (!most) return;
    const near = new Map<number, number>();
    s.cells.forEach((c, i) => near.has(c) || near.set(c, i));
    const next = new Map<number, Set<number>>();
    for (const roads of [graph.roads, graph.tracks])
      for (let k = 0; k < roads.count; k++) {
        let last = -1;
        for (let q = roads.offsets[k]!; q < roads.offsets[k + 1]!; q++) {
          const at = near.get(roads.cells[q]!);
          if (at === undefined || at === last) continue;
          if (last >= 0) {
            for (const [a, b] of [
              [last, at],
              [at, last],
            ] as const) {
              if (!next.has(a)) next.set(a, new Set());
              next.get(a)!.add(b);
            }
          }
          last = at;
        }
      }
    const at = (i: number) =>
      new Vec3d(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!);
    const far = (a: number, b: number) => at(a).distanceTo(at(b)) * graph.radius;
    const found: { list: number[]; score: number }[] = [];
    for (const [b, to] of next)
      for (const c of to) {
        if (c < b || !of[b]!.guests || !of[c]!.guests || after[b] === after[c]) continue;
        for (const a of next.get(b)!)
          for (const d of next.get(c)!) {
            if (after[a] !== after[b] || after[d] !== after[c]) continue;
            // Villages rather than farmsteads, near one line.
            const least = Math.min(...[a, b, c, d].map((i) => s.population[i]!));
            const long = far(a, b) + far(b, c) + far(c, d);
            found.push({
              list: [a, b, c, d],
              score: long + 2 * (long - far(a, d)) - 9000 * Math.log2(least),
            });
          }
      }
    found.sort((p, q) => p.score - q.score);
    for (const { list } of found.slice(0, most))
      console.log(
        `  road ${list
          .map((i) => {
            const deg = 180 / Math.PI;
            const { x, y, z } = at(i);
            return `${s.names[i]} (${i}, ${s.population[i]} people, ${KIT_NAMES[after[i]! + 1]}, ${((of[i]!.guests?.share ?? 0) * 100).toFixed(0)}%, ${(Math.asin(y) * deg).toFixed(4)},${(Math.atan2(x, z) * deg).toFixed(4)})`;
          })
          .join(
            ' – ',
          )}, ${(list.slice(1).reduce((t, i, k) => t + far(list[k]!, i), 0) / 1000).toFixed(0)} km`,
      );
    of.map((o, i) => ({ i, share: o.guests?.share ?? 0 }))
      .filter((q) => q.share > 0.2 && s.population[q.i]! > 1500)
      .slice(0, most)
      .forEach(({ i, share: g }) =>
        console.log(
          `  town ${s.names[i]} (${i}, ${s.population[i]} people, ${KIT_NAMES[after[i]! + 1]}, ${(g * 100).toFixed(0)}%)`,
        ),
      );
  }

  // ---- Maps -----------------------------------------------------------------------------------
  const grid = new CubeGrid(res);
  const cell = new Int32Array(W * H);
  const land = new Uint8Array(W * H);
  const at = new Float64Array(W * H * 3);
  for (let q = 0; q < W * H; q++) {
    const [x, y] = [q % W, Math.floor(q / W)];
    const d = latLonToDirection(
      (0.5 - (y + 0.5) / H) * Math.PI,
      (((x + 0.5) / W) * 2 - 1) * Math.PI,
    );
    at.set([d.x, d.y, d.z], q * 3);
    cell[q] = grid.cellOfDirection(d);
    land[q] = maps.height[cell[q]!]! > 0 ? 1 : 0;
  }
  // The nearest settlement of every pixel of land within some 45 km.
  const near = new Int32Array(W * H).fill(-1);
  const best = new Float64Array(W * H).fill(-1);
  const pixel = (i: number): [number, number] => [
    ((Math.atan2(s.points[i * 3]!, s.points[i * 3 + 2]!) / Math.PI + 1) / 2) * W,
    (0.5 - Math.asin(s.points[i * 3 + 1]!) / Math.PI) * H,
  ];
  for (let i = 0; i < n; i++) {
    const [cx, cy] = pixel(i);
    const ry = 9;
    const rx = Math.min(W / 2, ry / Math.max(0.05, Math.cos((0.5 - cy / H) * Math.PI)));
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, cy + ry); y++)
      for (let x = Math.floor(cx - rx); x < cx + rx; x++) {
        const q = y * W + ((x + W) % W);
        const o = q * 3;
        const dot =
          at[o]! * s.points[i * 3]! +
          at[o + 1]! * s.points[i * 3 + 1]! +
          at[o + 2]! * s.points[i * 3 + 2]!;
        if (!land[q] || dot <= best[q]!) continue;
        best[q] = dot;
        near[q] = i;
      }
  }
  mkdirSync(OUT, { recursive: true });
  for (const when of ['before', 'after'] as const) {
    const rgb = new Uint8Array(W * H * 3);
    const put = (q: number, c: Rgb, a = 1) => {
      for (let k = 0; k < 3; k++) rgb[q * 3 + k] = rgb[q * 3 + k]! * (1 - a) + c[k]! * a;
    };
    for (let q = 0; q < W * H; q++) {
      put(q, land[q] ? [228, 226, 220] : [196, 210, 222]);
      const i = near[q]!;
      if (i < 0) continue;
      const c = cell[q]!;
      if (when === 'after') put(q, KIT[kitAt(i)]!, 0.42);
      else put(q, KIT[kitForClimate(maps.biome[c]!, maps.moisture[c]!)]!, 0.42);
    }
    for (let i = n - 1; i >= 0; i--) {
      const [x, y] = pixel(i).map(Math.floor) as [number, number];
      const v = (when === 'before' ? before : after)[i]!;
      const r = s.population[i]! >= 1000 ? 2 : s.population[i]! >= 100 ? 1 : 0;
      for (let b = -r; b <= r; b++)
        for (let a = -r; a <= r; a++)
          if (a * a + b * b <= r * r + 0.5 && y + b >= 0 && y + b < H)
            put((y + b) * W + ((x + a + W) % W), v < 0 ? OLD : KIT[v]!);
    }
    if (when === 'after') {
      const region = (q: number) => (near[q]! < 0 ? -1 : regions.of[near[q]!]!);
      for (let q = W + 1; q < W * H; q++)
        for (const p of [q - 1, q - W])
          if (region(q) >= 0 && region(p) >= 0 && region(q) !== region(p)) {
            put(q, INK);
            put(p, INK);
          }
      regions.kit.forEach((_, r) => {
        // On the row that halves it, in the middle of its pixels.
        const rows = new Map<number, number[]>();
        let all = 0;
        for (let q = 0; q < W * H; q++)
          if (region(q) === r) {
            const y = Math.floor(q / W);
            rows.set(y, [...(rows.get(y) ?? []), q % W]);
            all++;
          }
        for (const [y, xs] of rows)
          if ((all -= 2 * xs.length) <= 0) {
            drawText(rgb, W, H, xs[xs.length >> 1]! - 6, y - 6, `${r}`);
            break;
          }
      });
    }
    writeFileSync(join(OUT, `regions-${name}-${when}.png`), encodePng(W, H, rgb));
  }
}, 300_000);

const KIT_NAMES = ['older', 'northern', 'earthen'];
