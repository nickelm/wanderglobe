/**
 * The water's data for the renderer (`water/waterData.ts`) as labeled sheets, one per place: the
 * packed layers of a square of tiles, filtered as a texture is, so a panel shows what a shader
 * reads. Prints the values at the place and the time per tile without the ground's.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterData.preview.ts
 *
 * Env: SEED, AT=lat,lon[;lat,lon…] (degrees), LEVEL (the tiles', default 9: 1.5 km at the default
 * radius), TILES (per side of the sheet, default 2), N (cells per tile edge, default 128), PX (a
 * panel's edge, default 512), OUT (default tools/out/water), RUNS (timings per tile, default 5).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, HOUR } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { fromHalf } from '../src/world/gpu/tileSynth';
import {
  cellDirection,
  cellIndex,
  NO_WATER,
  sedimentOf,
  waterCells,
  waterDataInput,
  WATER_DATA,
  WaterKind,
} from '../src/world/water/waterData';
import type { WaterCells } from '../src/world/water/waterData';
import { packWaterCells } from '../src/world/water/waterPack';
import { tideLevel } from '../src/world/water/tides';
import { waterWorld } from './waterWorld';
import type { WaterWorld } from './waterWorld';
import { encodePng } from './png';
import { composeSheet, drawText } from './sheet';

type Rgb = [number, number, number];
/** One tile: its cells, its decoded layers and the ground under them. */
interface Tile {
  cells: WaterCells;
  a: Float32Array;
  b: Float32Array;
  base: number;
  ground: Float32Array;
}

const KIND_TINT: Rgb[] = [
  [0, 0, 0],
  [38, 84, 150],
  [70, 140, 190],
  [90, 170, 220],
  [120, 210, 235],
  [110, 120, 200],
  [160, 110, 200],
  [220, 190, 110],
  [200, 170, 130],
];
const KIND_NAMES = Object.keys(WaterKind);

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** A color from a ramp of evenly spaced stops. */
function ramp(stops: Rgb[], t: number): Rgb {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i]!, stops[i + 1]!, x - i);
}
const LEVEL: Rgb[] = [
  [52, 28, 96],
  [40, 110, 142],
  [90, 190, 110],
  [245, 230, 90],
];
const DEPTH: Rgb[] = [
  [214, 236, 244],
  [96, 168, 212],
  [28, 82, 156],
  [8, 24, 70],
];
const SPEED: Rgb[] = [
  [20, 30, 60],
  [30, 110, 150],
  [120, 210, 150],
  [255, 236, 130],
];
const FOAM: Rgb[] = [
  [18, 40, 74],
  [80, 130, 170],
  [255, 255, 255],
];
const MUD: Rgb[] = [
  [24, 120, 140],
  [110, 150, 110],
  [176, 142, 84],
  [120, 78, 40],
];

/** Generates tile `k` with its ground from the twin, and times it with the ground at hand. */
async function tileOf(w: WaterWorld, k: TileKey, n: number, runs: number) {
  const { pad } = WATER_DATA;
  const dirs: Vec3d[] = [];
  for (let j = -pad; j < n + pad; j += 4)
    for (let i = -pad; i < n + pad; i += 4) dirs.push(cellDirection(k, n, i, j));
  for (const c of [-pad, n + pad - 1])
    for (let i = -pad; i < n + pad; i++)
      dirs.push(cellDirection(k, n, i, c), cellDirection(k, n, c, i));
  await w.twin.load(dirs);
  const ground: number[] = [];
  const lakes: number[] = [];
  const read = waterDataInput(
    w.water!,
    w.params.radius,
    (d) => {
      const g = w.twin.final(d);
      ground.push(g);
      return g;
    },
    (d) => {
      const l = w.twin.lake(d);
      lakes.push(l);
      return l;
    },
  );
  const cells = waterCells(k, n, read);
  let g = 0;
  let l = 0;
  const known = { ...read, ground: () => ground[g++]!, lake: () => lakes[l++]! };
  const ms: number[] = [];
  const packing: number[] = [];
  const again = waterCells(k, n, { ...known, ground: () => ground[g++]!, lake: () => lakes[l++]! });
  for (let r = 0; r < runs; r++) {
    g = l = 0;
    const t0 = performance.now();
    waterCells(k, n, known, again);
    const t1 = performance.now();
    packWaterCells(again);
    ms.push(t1 - t0);
    packing.push(performance.now() - t1);
  }
  const p = packWaterCells(cells);
  const tile: Tile = {
    cells,
    a: Float32Array.from(p.a, fromHalf),
    b: Float32Array.from(p.b, fromHalf),
    base: p.base,
    ground: new Float32Array(p.width ** 2),
  };
  const W = n + 2 * pad;
  for (let j = -p.border; j < n + p.border; j++)
    for (let i = -p.border; i < n + p.border; i++)
      tile.ground[cellIndex(cells, i, j)] = ground[(j + pad) * W + i + pad]!;
  const middle = (v: number[]) => v.sort((x, y) => x - y)[v.length >> 1]!;
  return { tile, ms: middle(ms), packing: middle(packing) };
}

it('draws the water’s data', async () => {
  const out = process.env.OUT ?? 'tools/out/water';
  mkdirSync(out, { recursive: true });
  const w = await waterWorld();
  const level = Number(process.env.LEVEL ?? 9);
  const side = Number(process.env.TILES ?? 2);
  const n = Number(process.env.N ?? WATER_DATA.size);
  const px = Number(process.env.PX ?? 512);
  const runs = Number(process.env.RUNS ?? 5);
  for (const at of (process.env.AT ?? '0.455,71.883;7.9,71.47;30.975,-63.632').split(';')) {
    const [lat, lon] = at.split(',').map(Number) as [number, number];
    const d = latLonToDirection(lat * DEG, lon * DEG);
    const own = tileForDirection(d, level);
    // The square whose middle is nearest the place, on the place's face.
    const half = tileForDirection(d, level + 1);
    const most = 2 ** level - side;
    const first = (c: number, h: number) =>
      Math.min(
        Math.max(0, most),
        Math.max(0, c - ((side - 1) >> 1) - (side % 2 ? 0 : 1 - (h & 1))),
      );
    const x0 = first(own.x, half.x);
    const y0 = first(own.y, half.y);
    const tiles: Tile[] = [];
    const times: number[] = [];
    let packed = 0;
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const key: TileKey = { face: own.face, level, x: x0 + x, y: y0 + y };
        const r = await tileOf(w, key, n, runs);
        tiles.push(r.tile);
        times.push(r.ms);
        packed += r.packing / side / side;
      }

    // The sheet: every pixel through the layers' linear filter.
    const total = n * side;
    const read = (v: 'a' | 'b' | 'ground', channel: number, gx: number, gy: number): number => {
      const tx = Math.min(side - 1, Math.floor(gx / n));
      const ty = Math.min(side - 1, Math.floor(gy / n));
      const t = tiles[ty * side + tx]!;
      const fx = gx - tx * n - 0.5;
      const fy = gy - ty * n - 0.5;
      const i = Math.floor(fx);
      const j = Math.floor(fy);
      const get = (a: number, b: number) => {
        const q = cellIndex(t.cells, i + a, j + b);
        if (v === 'ground') return t.ground[q]!;
        return t[v][4 * q + channel]! + (v === 'a' && channel === 0 ? t.base : 0);
      };
      const lo = get(0, 0) + (get(1, 0) - get(0, 0)) * (fx - i);
      const hi = get(0, 1) + (get(1, 1) - get(0, 1)) * (fx - i);
      return lo + (hi - lo) * (fy - j);
    };
    const cellAt = (gx: number, gy: number) => {
      const tx = Math.min(side - 1, Math.floor(gx / n));
      const ty = Math.min(side - 1, Math.floor(gy / n));
      const t = tiles[ty * side + tx]!;
      return { t, i: Math.floor(gx - tx * n), j: Math.floor(gy - ty * n) };
    };
    const scale = total / px;
    const step = (Math.PI / 2 / (n * 2 ** level)) * w.params.radius;
    const span = (get: (t: Tile, q: number) => number, share = 1) => {
      const v: number[] = [];
      for (const t of tiles)
        t.cells.kind.forEach((kind, q) => {
          if (t.cells.surface[q] !== NO_WATER && kind) v.push(get(t, q));
        });
      v.sort((a, b) => a - b);
      return v.length ? [v[0]!, v[Math.floor((v.length - 1) * share)]!] : [0, 1];
    };
    const [s0, s1] = span((t, q) => t.cells.surface[q]!) as [number, number];
    const [, d1] = span((t, q) => t.cells.depth[q]!, 0.98) as [number, number];
    const speed = (t: Tile, q: number) => Math.hypot(t.cells.flowEast[q]!, t.cells.flowNorth[q]!);
    // Never 0, where all the water stands still.
    const v1 = Math.max(0.1, span(speed, 0.995)[1]!);
    const { shoreCap } = tiles[0]!.cells;

    const land = new Float32Array(px * px);
    const wet = new Uint8Array(px * px);
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const gx = (x + 0.5) * scale;
        const gy = (px - y - 0.5) * scale;
        const r = 0.7;
        const cx = Math.min(total - r, Math.max(r, gx));
        const cy = Math.min(total - r, Math.max(r, gy));
        const e = read('ground', 0, cx + r / 2, cy) - read('ground', 0, cx - r / 2, cy);
        const u = read('ground', 0, cx, cy + r / 2) - read('ground', 0, cx, cy - r / 2);
        const k = 1.6 / (r * step);
        const l = 1 / Math.hypot(e * k, u * k, 1);
        land[y * px + x] = 0.25 + 0.75 * Math.max(0, (0.5 * e * k - 0.5 * u * k + 0.707) * l);
        wet[y * px + x] = read('a', 1, gx, gy) > 0 ? 1 : 0;
      }
    const panel = (
      label: string,
      color: (gx: number, gy: number, shade: number, wet: boolean) => Rgb,
    ): Uint8Array => {
      const rgb = new Uint8Array(px * px * 3);
      for (let y = 0; y < px; y++)
        for (let x = 0; x < px; x++) {
          const q = y * px + x;
          rgb.set(color((x + 0.5) * scale, (px - y - 0.5) * scale, land[q]!, wet[q] === 1), q * 3);
        }
      drawText(rgb, px, px, 7, 7, label);
      return rgb;
    };
    const grey = (shade: number): Rgb => [110 * shade, 108 * shade, 104 * shade];
    const f1 = (x: number) => x.toFixed(Math.abs(x) < 10 ? 1 : 0);
    const flow = panel(`FLOW 0-${f1(v1)} M/S`, (gx, gy, shade, on) =>
      on ? ramp(SPEED, Math.hypot(read('a', 2, gx, gy), read('a', 3, gx, gy)) / v1) : grey(shade),
    );
    // Its direction: a needle from a dot, every 24 pixels.
    for (let y = 12; y < px; y += 16)
      for (let x = 12; x < px; x += 16) {
        const gx = (x + 0.5) * scale;
        const gy = (px - y - 0.5) * scale;
        const { t, i, j } = cellAt(gx, gy);
        const q = cellIndex(t.cells, i, j);
        const v = speed(t, q);
        if (v < 0.02) continue;
        const c = cellDirection(t.cells.key, n, i, j);
        const o = Math.hypot(c.x, c.z);
        const e = [c.z / o, 0, -c.x / o];
        const u = [(-c.x * c.y) / o, o, (-c.y * c.z) / o];
        const go = e.map((a, m) => (a * t.cells.flowEast[q]! + u[m]! * t.cells.flowNorth[q]!) / v);
        const a = cellDirection(t.cells.key, n, i + 1, j)
          .sub(c)
          .normalize();
        const b = cellDirection(t.cells.key, n, i, j + 1)
          .sub(c)
          .normalize();
        const ga = a.x * go[0]! + a.y * go[1]! + a.z * go[2]!;
        const gb = b.x * go[0]! + b.y * go[1]! + b.z * go[2]!;
        const len = 4 + 9 * Math.min(1, v / v1);
        for (let s = 0; s <= len; s += 0.5) {
          const X = Math.round(x + ga * s);
          const Y = Math.round(y - gb * s);
          if (X < 0 || Y < 0 || X >= px || Y >= px) continue;
          flow.set(s < 1.5 ? [255, 80, 60] : [255, 255, 255], (Y * px + X) * 3);
        }
      }
    const panels = [
      panel('KIND', (gx, gy, shade) => {
        const { t, i, j } = cellAt(gx, gy);
        const kind = t.cells.kind[cellIndex(t.cells, i, j)]!;
        return kind ? mix(KIND_TINT[kind]!, [255, 255, 255], 0) : grey(shade * 1.3);
      }),
      panel(`SURFACE ${f1(s0)}-${f1(s1)} M`, (gx, gy, shade, on) =>
        on ? ramp(LEVEL, (read('a', 0, gx, gy) - s0) / Math.max(0.1, s1 - s0)) : grey(shade),
      ),
      panel(`DEPTH 0-${f1(d1)} M`, (gx, gy, shade, on) =>
        on ? ramp(DEPTH, read('a', 1, gx, gy) / d1) : grey(shade),
      ),
      flow,
      panel('TURBULENCE 0-1', (gx, gy, shade, on) =>
        on ? ramp(FOAM, read('b', 0, gx, gy)) : grey(shade),
      ),
      panel('TURBIDITY 0-1', (gx, gy, shade, on) =>
        on ? ramp(MUD, read('b', 1, gx, gy)) : grey(shade),
      ),
      panel(`SHORE -${f1(shoreCap)} TO ${f1(shoreCap)} M`, (gx, gy) => {
        const s = read('b', 2, gx, gy);
        const line = Math.abs((Math.abs(s) / (shoreCap / 6)) % 1) < 0.12 ? 0.75 : 1;
        const c = ramp(
          s > 0
            ? DEPTH
            : [
                [240, 232, 208],
                [150, 120, 80],
                [60, 44, 28],
              ],
          Math.abs(s) / shoreCap,
        );
        return [c[0] * line, c[1] * line, c[2] * line];
      }),
      panel('ALL, WET WHERE DEPTH OVER 0', (gx, gy, shade, on) =>
        on
          ? mix(ramp(MUD, read('b', 1, gx, gy)), [255, 255, 255], read('b', 0, gx, gy) ** 1.5)
          : [150 * shade, 158 * shade, 120 * shade],
      ),
    ];
    const sheet = composeSheet({
      tileW: px,
      tileH: px,
      title: `${lat} ${lon} LEVEL ${level} ${f1(side * n * step)} M ACROSS`,
      columns: ['', '', '', ''],
      rows: ['', ''],
      tiles: [panels.slice(0, 4), panels.slice(4)],
    });
    const file = join(
      out,
      `data-${w.params.seed}-${lat.toFixed(3)}_${lon.toFixed(3)}-l${level}.png`,
    );
    writeFileSync(file, encodePng(sheet.width, sheet.height, sheet.rgb));

    // What the place holds, and what its water's middle does.
    const counts: Record<string, number> = {};
    for (const t of tiles)
      t.cells.kind.forEach((kind) => {
        const name = KIND_NAMES[kind]!;
        counts[name] = (counts[name] ?? 0) + 1;
      });
    const tell = (t: Tile, q: number) => ({
      kind: KIND_NAMES[t.cells.kind[q]!],
      surface: +t.cells.surface[q]!.toFixed(2),
      depth: +t.cells.depth[q]!.toFixed(2),
      flow: [+t.cells.flowEast[q]!.toFixed(2), +t.cells.flowNorth[q]!.toFixed(2)],
      turbulence: +t.cells.turbulence[q]!.toFixed(2),
      turbidity: +t.cells.turbidity[q]!.toFixed(2),
      mgl: Math.round(sedimentOf(t.cells.turbidity[q]!)),
      shore: +t.cells.shore[q]!.toFixed(1),
    });
    const home = tiles[(own.y - y0) * side + (own.x - x0)]!;
    let near = -1;
    let far = Infinity;
    let quick = -1;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const q = cellIndex(home.cells, i, j);
        if (home.cells.surface[q] === NO_WATER) continue;
        const e = cellDirection(home.cells.key, n, i, j).sub(d).length();
        if (e < far) {
          far = e;
          near = q;
        }
        if (quick < 0 || speed(home, q) > speed(home, quick)) quick = q;
      }
    for (const f of w.water!.plan.features) {
      const far = Math.hypot(f.x - d.x, f.y - d.y, f.z - d.z) * w.params.radius;
      if (far > 0.75 * side * n * step) continue;
      console.log(
        `  ${f.kind} ${f.form ?? ''} of ${f.size.toFixed(0)} m, ${far.toFixed(0)} m off at ` +
          `${(Math.asin(f.y) / DEG).toFixed(4)},${(Math.atan2(f.x, f.z) / DEG).toFixed(4)}`,
      );
    }
    console.log(
      `${file}\n  tile ${tileKeyString(own)}, cells of ${step.toFixed(1)} m, ` +
        `${times.map((t) => t.toFixed(1)).join(' ')} ms per tile, packing ${packed.toFixed(1)} ms, ` +
        `range ${home.cells.range[0]!.toFixed(2)} m, tide now ${tideLevel(w.water!.plan.coast, d, 0).toFixed(2)}, ` +
        `in 6 h ${tideLevel(w.water!.plan.coast, d, 6 * HOUR).toFixed(2)}\n  ${JSON.stringify(counts)}` +
        (near >= 0
          ? `\n  nearest ${JSON.stringify(tell(home, near))}\n  fastest ${JSON.stringify(tell(home, quick))}`
          : ''),
    );
  }
}, 7_200_000);
