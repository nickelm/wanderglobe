/**
 * The small standing waters (`src/world/water/pools.ts`): counts and densities of the world's
 * crater lakes and hot springs, plan views of a few with the ground's cover and forest, and a
 * check of the drawn water: it must fill its bowl at one level and end where the ground rises to
 * it, on the CPU twin of the terrain's finest tiles.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/pools.preview.ts
 *
 * Env: SEED, AT=lat,lon[;…] places to draw, or FIND=crater:2,spring:2,kettle:2 (the first of each
 * kind, SKIP=n past the first n; the default draws none), KM (default 4), PX (620), TAG, OUT,
 * CHECK=n (n of each kind checked), LIST=1 (every feature on a line), WATER=0 and POOLS=0 as in
 * `waterWorld.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection, latLonToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome, TileCover } from '../src/world/biomes';
import { Province } from '../src/world/provinces';
import { hash3 } from '../src/world/water/hash';
import type { PoolFeature } from '../src/world/water/pools';
import { encodePng } from './png';
import { cellOf, riverPast } from './waterPlan';
import { waterWorld } from './waterWorld';
import type { WaterWorld } from './waterWorld';

const COVER: Record<number, [number, number, number]> = {
  [Biome.IceSheet]: [236, 238, 234],
  [Biome.Tundra]: [168, 164, 132],
  [Biome.Taiga]: [122, 146, 104],
  [Biome.TemperateGrassland]: [160, 170, 98],
  [Biome.TemperateForest]: [124, 160, 90],
  [Biome.TemperateRainforest]: [104, 148, 94],
  [Biome.ColdDesert]: [176, 162, 128],
  [Biome.HotDesert]: [214, 184, 124],
  [Biome.Shrubland]: [158, 152, 96],
  [Biome.Savanna]: [184, 170, 92],
  [Biome.TropicalSeasonalForest]: [124, 160, 80],
  [Biome.TropicalRainforest]: [90, 142, 78],
  [Biome.Alpine]: [160, 156, 148],
  [Biome.CloudForest]: [100, 140, 96],
  [Biome.Moorland]: [146, 144, 102],
  [Biome.Wetland]: [122, 146, 96],
  [Biome.RockyDesert]: [178, 150, 116],
  [Biome.FogDesert]: [190, 178, 150],
  [TileCover.Beach]: [210, 192, 150],
  [TileCover.Marsh]: [107, 122, 78],
  [TileCover.Gravel]: [153, 145, 133],
};

const latLon = (p: readonly number[]) =>
  `${(Math.asin(p[1]!) / DEG).toFixed(4)},${(Math.atan2(p[0]!, p[2]!) / DEG).toFixed(4)}`;

/** A square grid of points round `c`, `step` m apart, row by row from the northwest. */
function gridAround(c: Readonly<Vec3d>, half: number, m: number, R: number): Vec3d[] {
  const e = new Vec3d(0, 1, 0).cross(c).normalize();
  const n = new Vec3d(c.x, c.y, c.z).cross(e);
  const out: Vec3d[] = [];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= m; i++)
      out.push(
        new Vec3d(c.x, c.y, c.z)
          .addScaled(e, (((2 * i) / m - 1) * half) / R)
          .addScaled(n, ((1 - (2 * j) / m) * half) / R)
          .normalize(),
      );
  return out;
}

async function draw(w: WaterWorld, c: Vec3d, km: number, px: number): Promise<Uint8Array> {
  const pts = gridAround(c, km * 500, px, w.params.radius);
  await w.twin.load(pts);
  const step = (km * 1000) / px;
  const past = riverPast(w);
  const h = new Float32Array(pts.length);
  const wet = new Uint8Array(pts.length);
  const mat = new Uint32Array(pts.length);
  pts.forEach((d, q) => {
    const g = w.twin.final(d);
    const lake = w.twin.lake(d);
    h[q] = g;
    mat[q] = w.twin.material(d);
    if (g <= 0) {
      wet[q] = 1;
      h[q] = 0;
    } else if (lake > g) {
      wet[q] = 2;
      h[q] = lake;
    } else if (past(d) < 0.6 * step) wet[q] = 3;
  });
  const rgb = new Uint8Array(px * px * 3);
  const ex = Number(process.env.EX ?? 1.6);
  for (let j = 0; j < px; j++)
    for (let i = 0; i < px; i++) {
      const q = j * (px + 1) + i;
      const gx = ((h[q + 1]! - h[q]!) / step) * ex;
      const gy = ((h[q]! - h[q + px + 1]!) / step) * ex;
      const lit = Math.max(0, (0.54 * gx - 0.54 * gy + 0.643) / Math.hypot(gx, gy, 1));
      const t = COVER[mat[q]! & 0xff] ?? [150, 150, 130];
      const f = 0.55 * ((mat[q]! >>> 24) / 255);
      const c3 = wet[q] ? [52, 104, 142] : t.map((x, k) => x * (1 - f) + [38, 70, 40][k]! * f);
      const k = wet[q] ? 0.75 + 0.35 * lit : 0.35 + 1.05 * lit;
      for (let a = 0; a < 3; a++)
        rgb[(j * px + i) * 3 + a] = Math.min(255, Math.max(0, c3[a]! * k));
    }
  return rgb;
}

interface Checked {
  kind: string;
  at: string;
  /** Water over the center (m), and the drawn level less the listed one. */
  depth: number;
  off: number;
  /** Drawn water: area (ha), the spread of its levels (m), its deepest point (m). */
  area: number;
  spread: number;
  deepest: number;
  /** Shore points whose dry side lies under the water by more than 0.35 m, and all shore points. */
  perched: number;
  shore: number;
  /** How far the lowest of them lies under the water, and its distance from the center (m). */
  worst: number;
  worstAt: number;
  /** The steepest ground round the water, over 24 m (m/m). */
  steepest: number;
}

/** Floods the drawn water from `p` on a 6 m grid and looks at its level and its shore. */
async function check(
  w: WaterWorld,
  f: { kind: string; point: readonly [number, number, number]; level: number; radius: number },
): Promise<Checked> {
  const c = new Vec3d(...f.point);
  const m = Math.ceil((2 * (2.6 * f.radius + 120)) / 6);
  const pts = gridAround(c, 3 * m, m, w.params.radius);
  await w.twin.load(pts);
  const g = pts.map((d) => w.twin.final(d));
  const l = pts.map((d) => w.twin.lake(d));
  const mid = (m >> 1) * (m + 1) + (m >> 1);
  let start = mid;
  // The outline wanders: the nearest wet point within half a radius.
  for (let q = 0, best = 0.5 * f.radius; q < pts.length; q++) {
    if (l[q]! <= g[q]!) continue;
    const far = pts[q]!.distanceTo(c) * w.params.radius;
    if (far < best) {
      best = far;
      start = q;
    }
  }
  const out: Checked = {
    kind: f.kind,
    at: latLon(f.point),
    depth: l[start]! - g[start]!,
    off: l[start]! - f.level,
    area: 0,
    spread: 0,
    deepest: 0,
    perched: 0,
    shore: 0,
    worst: 0,
    worstAt: 0,
    steepest: 0,
  };
  if (l[start]! <= g[start]!) return { ...out, depth: -1 };
  const seen = new Set([start]);
  const queue = [start];
  let lo = Infinity;
  let hi = -Infinity;
  while (queue.length > 0) {
    const q = queue.pop()!;
    out.area += 0.0036;
    lo = Math.min(lo, l[q]!);
    hi = Math.max(hi, l[q]!);
    out.deepest = Math.max(out.deepest, l[q]! - g[q]!);
    const i = q % (m + 1);
    const j = Math.floor(q / (m + 1));
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      if (i + di < 0 || j + dj < 0 || i + di > m || j + dj > m) continue;
      const r = q + dj * (m + 1) + di;
      if (l[r]! > g[r]!) {
        if (!seen.has(r)) {
          seen.add(r);
          queue.push(r);
        }
      } else {
        out.shore++;
        const under = l[q]! - g[r]!;
        if (under > 0.35) out.perched++;
        if (under > out.worst) {
          out.worst = under;
          out.worstAt = pts[r]!.distanceTo(c) * w.params.radius;
        }
      }
    }
  }
  out.spread = hi - lo;
  for (let q = 0; q + 4 * (m + 1) < g.length; q++)
    if (l[q]! <= g[q]! && q % (m + 1) <= m - 4)
      out.steepest = Math.max(
        out.steepest,
        Math.hypot(g[q + 4]! - g[q]!, g[q + 4 * (m + 1)]! - g[q]!) / 24,
      );
  return out;
}

it('lists, draws and checks the small waters', async () => {
  const out = process.env.OUT ?? 'tools/out/water';
  mkdirSync(out, { recursive: true });
  const w = await waterWorld();
  const R = w.params.radius;
  const pools = w.water?.pools ?? null;
  const n = w.global.n;
  if (w.water)
    console.log(
      w.water.plan.timings.map((t) => `${t.stage} ${t.ms.toFixed(0)}`).join(', ') + ' ms',
    );
  const craters = pools?.features.filter((f) => f.kind === 'crater-lake') ?? [];
  const springs = pools?.features.filter((f) => f.kind === 'hot-spring') ?? [];
  if (pools) {
    const radii = craters.map((f) => f.radius).sort((a, b) => a - b);
    const q = (p: number) => radii[Math.floor(p * (radii.length - 1))]?.toFixed(0);
    console.log(
      `volcanic ground ${pools.volcanicKm2.toFixed(0)} km2: ${craters.length} crater lakes (one per ` +
        `${(pools.volcanicKm2 / craters.length).toFixed(0)} km2; ${craters.filter((f) => f.form === 'cone').length} cones; ` +
        `${craters.filter((f) => f.outlet).length} with an outlet; radius p10 ${q(0.1)}, p50 ${q(0.5)}, p90 ${q(0.9)}, max ${q(1)} m), ` +
        `${springs.length} hot-spring fields (one per ${(pools.volcanicKm2 / springs.length).toFixed(0)} km2; ` +
        `${springs.reduce((a, f) => a + f.pools!.length, 0)} pools)`,
    );
    if (process.env.LIST === '1')
      for (const f of pools.features)
        console.log(
          `${f.kind} ${f.form ?? ''} ${latLon(f.point)} level ${f.level.toFixed(1)} r ${f.radius.toFixed(0)} rim ${f.rim?.toFixed(0) ?? ''} outlet ${f.outlet?.length.toFixed(0) ?? ''}`,
        );
  }
  // Kettle country: cells of glaciated lowland in the order of a hash.
  const kettles: PoolFeature[] = [];
  if (
    pools &&
    /kettle|CHECK/.test(`${process.env.FIND ?? ''}${process.env.CHECK ? 'CHECK' : ''}`)
  ) {
    const cells: number[] = [];
    for (let c = 0; c < 6 * n * n; c += 7)
      if (
        w.global.finish.province?.[c] === Province.GlaciatedLowland &&
        w.global.height[c]! > 20 &&
        w.global.finish.biome[c] !== Biome.IceSheet
      )
        cells.push(c);
    cells.sort((a, b) => hash3(a, 1, 5) - hash3(b, 1, 5));
    let km2 = 0;
    let ponds = 0;
    const t0 = performance.now();
    for (const c of cells.slice(0, 160)) {
      const d = cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
      const found = pools.near(d, 2500).filter((f) => f.kind === 'kettle');
      km2 += Math.PI * 2.5 * 2.5;
      ponds += found.length;
      if (found.length >= 3) kettles.push(found[0]!);
    }
    console.log(
      `kettle ponds: ${ponds} in ${km2.toFixed(0)} km2 of glaciated lowland, ${((performance.now() - t0) / 160).toFixed(1)} ms a place`,
    );
  }
  const km = Number(process.env.KM ?? 4);
  const px = Number(process.env.PX ?? 620);
  const tag = process.env.TAG ?? 'pools';
  const places = (process.env.AT ?? '')
    .split(';')
    .filter(Boolean)
    .map((s) => {
      const [lat, lon] = s.split(',').map(Number) as [number, number];
      return {
        name: `${lat.toFixed(3)}_${lon.toFixed(3)}`,
        d: latLonToDirection(lat * DEG, lon * DEG),
      };
    });
  const skip = Number(process.env.SKIP ?? 0);
  for (const part of (process.env.FIND ?? '').split(',').filter(Boolean)) {
    const [kind, count] = part.split(':') as [string, string];
    const list = { crater: craters, spring: springs, kettle: kettles }[kind] ?? [];
    for (const f of list.slice(skip, skip + Number(count ?? 1))) {
      console.log(
        `${kind} ${f.form ?? ''} at ${latLon(f.point)}: level ${f.level.toFixed(1)}, radius ${f.radius.toFixed(0)}, rim ${f.rim?.toFixed(0) ?? '-'}, outlet ${f.outlet?.length.toFixed(0) ?? '-'}`,
      );
      places.push({
        name: `${kind}_${latLon(f.point).replace(',', '_')}`,
        d: new Vec3d(...f.point),
      });
    }
  }
  for (const p of places) {
    const t0 = performance.now();
    const file = join(out, `pools-${w.params.seed}-${p.name}-${km}km-${tag}.png`);
    writeFileSync(file, encodePng(px, px, await draw(w, p.d, km, px)));
    console.log(
      `${file} (${w.global.finish.biome[cellOf(p.d, n)]}) in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
    );
  }
  const checks = Number(process.env.CHECK ?? 0);
  if (checks > 0) {
    const each: Checked[] = [];
    for (const f of craters.slice(skip, skip + checks)) each.push(await check(w, f));
    for (const f of springs.slice(skip, skip + checks))
      for (const q of f.pools!)
        each.push(
          await check(w, { kind: 'spring pool', point: q.point, level: q.level, radius: q.radius }),
        );
    for (const f of kettles.slice(skip, skip + checks))
      for (const q of pools!.near(new Vec3d(...f.point), 2500))
        if (q.kind === 'kettle') each.push(await check(w, q));
    for (const kind of ['crater-lake', 'spring pool', 'kettle']) {
      const of = each.filter((c) => c.kind === kind);
      const wet = of.filter((c) => c.depth > 0);
      const max = (k: (c: Checked) => number) => Math.max(0, ...wet.map(k)).toFixed(2);
      console.log(
        `${kind}: ${wet.length} of ${of.length} hold water; level off by at most ${max((c) => (Number.isNaN(c.off) ? 0 : Math.abs(c.off)))} m, ` +
          `spread at most ${max((c) => c.spread)} m; perched shore ${wet.reduce((a, c) => a + c.perched, 0)} of ${wet.reduce((a, c) => a + c.shore, 0)} points, at worst ${max((c) => c.worst)} m`,
      );
      const steep = wet.map((c) => c.steepest).sort((a, b) => a - b);
      console.log(
        `  steepest ground round each: p50 ${steep[steep.length >> 1]?.toFixed(2)}, p90 ${steep[Math.floor(0.9 * steep.length)]?.toFixed(2)}, max ${steep.at(-1)?.toFixed(2)} m/m`,
      );
      if (process.env.LIST === '1')
        for (const c of of)
          console.log(
            `  ${c.at} depth ${c.depth.toFixed(1)} off ${c.off.toFixed(2)} area ${c.area.toFixed(2)} ha spread ${c.spread.toFixed(2)} deepest ${c.deepest.toFixed(1)} perched ${c.perched}/${c.shore}, worst ${c.worst.toFixed(2)} at ${c.worstAt.toFixed(0)} m, steepest ${c.steepest.toFixed(2)}`,
          );
    }
  }
  if (pools)
    console.log(
      `blocks: ${pools.stats.tiles} tiles, ${pools.stats.records} records, ${(pools.stats.ms / Math.max(1, pools.stats.tiles)).toFixed(1)} ms each; radius ${R}`,
    );
}, 7_200_000);
