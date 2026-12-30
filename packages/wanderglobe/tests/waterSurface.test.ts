/**
 * The water's surface (`render/world/water/surface/`) without a GPU: the mesh of a tile's water
 * over a sample of channels, a lake and a sea; the tiles round an eye; and the flag.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Scene } from 'three/webgpu';
import { directionToCubeFace } from '../src/core/coords';
import { neighborTile, parentTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { LandShading } from '../src/render/world/terrain/landShading';
import { WaterShading } from '../src/render/world/water/waterShading';
import type { WorldScene } from '../src/render/world/worldScene';
import { attachWaterSurface, tideUnder } from '../src/render/world/water/surface/waterSurface';
import {
  BRUSH,
  brushBytes,
  strokeBytes,
  STROKES,
} from '../src/render/world/water/surface/brushTexture';
import { BRUSHWORK } from '../src/render/world/water/surface/sheetMaterial';
import {
  SWELL_HEIGHT,
  SWELLS,
  swellAt,
  swellShare,
  swellStrength,
  swellWave,
} from '../src/render/world/water/surface/swell';
import {
  buildSheet,
  drapeFaces,
  SHEET,
  steepCells,
} from '../src/render/world/water/surface/sheetMesh';
import type { SheetMesh } from '../src/render/world/water/surface/sheetMesh';
import {
  channelsNear,
  fallWater,
  openShore,
  REACH,
  sheetReach,
} from '../src/render/world/water/surface/sheetReach';
import { SHEET_LOD, sheetTiles } from '../src/render/world/water/surface/sheetTiles';
import { EARTH_ORBIT } from '../src/core/calendar';
import { SegmentBins } from '../src/world/water/segmentBins';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { tidePhase, tideShare } from '../src/world/water/tides';
import {
  cellDirection,
  cellIndex,
  NO_WATER,
  WATER_DATA,
  waterCells,
  WaterKind,
} from '../src/world/water/waterData';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from './helpers/channels';
import { at, build, buildOnCoast, builtAt, input, RANGE } from './waterSheets';

const R = SAMPLE_RADIUS;
/** Every vertex by its place on the face, in whole cells. */
function vertices(s: SheetMesh, n: number): Map<string, { p: Vec3d; v: number }> {
  const out = new Map<string, { p: Vec3d; v: number }>();
  const { position, place } = s.attributes;
  for (let v = 0; v < s.vertices; v++) {
    const i = s.key.x * n + Math.round(place[4 * v + 2]! * n - 0.5);
    const j = s.key.y * n + Math.round(place[4 * v + 3]! * n - 0.5);
    const p = new Vec3d(position[3 * v]!, position[3 * v + 1]!, position[3 * v + 2]!);
    out.set(`${i},${j}`, { p: p.add(s.origin), v });
  }
  return out;
}
const PLACES: [number, number][] = [
  [0, 0],
  [-900, 700],
  [900, -900],
  [2500, -900],
  [2900, -900],
];

describe('the water’s surface', () => {
  it('is a layer the scene knows nothing of, and builds nothing without planned water', () => {
    // The flag's off side: no module of the renderer reaches for the layer.
    const src = join(import.meta.dirname, '..', 'src');
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.replaceAll('\\', '/').includes('water/surface/')) continue;
      if (file.replaceAll('\\', '/') === 'render/index.ts') continue;
      expect(readFileSync(join(src, file), 'utf8'), file).not.toContain('water/surface/');
    }
    // On, over a world whose rivers have no plan.
    const scene = new Scene();
    const lighting = new PlanetLighting(PLANET_RADIUS);
    const view = {
      scene,
      lighting,
      climate: new ClimateTexture(),
      terrain: { water: new WaterShading(lighting), land: new LandShading(), currentWorld: null },
    } as unknown as WorldScene;
    const layer = attachWaterSurface(view);
    layer.update(new Vec3d(0, PLANET_RADIUS, 0));
    expect(layer.group.visible).toBe(false);
    expect(layer.group.children).toHaveLength(0);
    expect(layer.stats).toMatchObject({ built: 0, drawn: 0, pending: 0 });
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('builds the same sheet twice', () => {
    for (const [x, y] of PLACES) {
      const k = at(x, y);
      const a = build(k).sheet!;
      const b = build(k).sheet!;
      expect(a.vertices).toBeGreaterThan(100);
      expect(b.index).toEqual(a.index);
      expect(b.attributes).toEqual(a.attributes);
      expect(b.origin).toEqual(a.origin);
    }
  });

  it('has the same vertices on both sides of an edge between tiles of a level', () => {
    let shared = 0;
    for (const [x, y] of PLACES) {
      const k = at(x, y);
      const own = builtAt(k).sheet!;
      const mine = vertices(own, 64);
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const other = builtAt(neighborTile(k, dx, dy)).sheet;
        if (!other) continue;
        for (const [id, b] of vertices(other, 64)) {
          const a = mine.get(id);
          if (!a) continue;
          shared++;
          expect(a.p.distanceTo(b.p)).toBeLessThan(1e-3);
          // On dry ground the kind of the water beside it is each tile's own reading.
          for (const name of own.attributes.water[4 * a.v]! > 0
            ? (['water', 'flow'] as const)
            : (['water'] as const))
            for (let c = 0; c < 4; c++)
              // The flow is given along each tile's own axes: a thousandth apart.
              expect(
                Math.abs(own.attributes[name][4 * a.v + c]! - other.attributes[name][4 * b.v + c]!),
              ).toBeLessThan(5e-3);
          // The brushwork runs on over the edge.
          for (let c = 0; c < 2; c++) {
            const gap = Math.abs(
              own.attributes.place[4 * a.v + c]! - other.attributes.place[4 * b.v + c]!,
            );
            expect(Math.min(gap, SHEET.period - gap)).toBeLessThan(5e-3);
          }
        }
      }
    }
    expect(shared).toBeGreaterThan(80);
  });

  it('lies over the drawn ground wherever the water is deeper than 0.1 m', () => {
    let checked = 0;
    for (const [x, y] of PLACES) {
      const { cells, shown, sheet } = builtAt(at(x, y));
      for (const [, { p, v }] of vertices(sheet!, 64)) {
        const i = Math.round(sheet!.attributes.place[4 * v + 2]! * 64 - 0.5);
        const j = Math.round(sheet!.attributes.place[4 * v + 3]! * 64 - 0.5);
        const q = cellIndex(cells, i, j);
        if (!(cells.depth[q]! > 0.1)) continue;
        checked++;
        expect(p.length() - R).toBeGreaterThan(shown[q]! - 1e-3);
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('keeps the triangles that hold water or that the highest tide reaches, and no others', () => {
    const { cells, sheet } = builtAt(at(2500, -900));
    const { water, tide } = sheet!.attributes;
    for (let t = 0; t < sheet!.index.length; t += 3) {
      const most = Math.max(
        ...[0, 1, 2].map((c) => {
          const v = sheet!.index[t + c]!;
          return water[4 * v]! + tide[4 * v]!;
        }),
      );
      expect(most).toBeGreaterThan(-SHEET.beyond - 1e-6);
    }
    // Every wet cell of the tile's own square has its vertex, but for those out in open water.
    const held = vertices(sheet!, 64);
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 64; i++)
        if (
          cells.surface[cellIndex(cells, i, j)] !== NO_WATER &&
          cells.depth[cellIndex(cells, i, j)]! < SHEET.deep
        )
          expect(held.has(`${sheet!.key.x * 64 + i},${sheet!.key.y * 64 + j}`)).toBe(true);
    // A tile of open sea takes squares of four cells, and single ones along two of its edges.
    const open = builtAt(at(6500, -2500)).sheet!;
    // Two triangles for a wide square, and three more for each side of it on the tile's edge.
    const wide = 64 / SHEET.open;
    expect(open.index.length / 3).toBe(
      2 * (wide - 2) ** 2 + 7 * 4 * (wide - 2) + 10 * 4 + 2 * (2 * 64 + 1),
    );
    // Dry ground far from water has no sheet.
    expect(buildSheet(waterCells(at(300, 2600, 12), 32, input), R)).toBeNull();
  });

  /**
   * A tile of river, whose ground falls 20 m a cell over the columns `from` to `to`, and its channel
   * as if its edge lay between the rows `last` and `last + 1`.
   */
  const fallAt = (from: number, to: number, last: number) => {
    const k = at(-1000, 1300, 12);
    const cells = waterCells(k, 32, input);
    const { stride: W } = cells;
    const cell = ((Math.PI / 2) * R) / (32 * 2 ** 12);
    const [col, row] = [(q: number) => q % W, (q: number) => Math.floor(q / W)];
    const each = <T>(f: (q: number) => T) => Array.from({ length: W * W }, (_, q) => f(q));
    const down = (q: number) => 20 * Math.min(to - from, Math.max(0, to - col(q)));
    const shown = Float64Array.from(each((q) => 100 + down(q)));
    const ground = { shown, painted: new Float64Array(W * W).fill(6), width: W, off: 0 };
    const falls = {
      past: Float32Array.from(each((q) => (row(q) - last - 0.5) * cell)),
      half: new Float32Array(W * W).fill(40),
      upper: new Float32Array(W * W).fill(100 + 20 * (to - from)),
      lower: new Float32Array(W * W).fill(100),
    };
    // The river by its plan: at the foot's level everywhere.
    for (let q = 0; q < W * W; q++) {
      cells.kind[q] = WaterKind.River;
      cells.level[q] = cells.surface[q] = 100;
      cells.depth[q] = 2;
      cells.turbulence[q] = 1;
    }
    return { cells, W, cell, ground, falls };
  };

  it('gives a face the water the terrain paints on it, up to the channel’s edge', () => {
    const { cells, W, cell, ground, falls } = fallAt(12, 18, 20);
    expect(20 / cell).toBeGreaterThan(SHEET.steep);
    const q = 10 * W + 15;
    const dry = (c: number) => {
      cells.kind[c] = WaterKind.Dry;
      cells.surface[c] = NO_WATER;
      cells.depth[c] = -8;
    };
    dry(q);
    // The same on level ground stays dry.
    dry(q + 8);
    const calm = cells.turbulence[q + 8]!;
    const steep = steepCells(cells, R, ground);
    expect([steep[q], steep[q + 8]]).toEqual([1, 0]);
    drapeFaces(cells, R, ground, steep, falls);
    expect(cells.kind[q]).toBe(WaterKind.River);
    expect(cells.depth[q]).toBe(SHEET.thick);
    expect(cells.kind[q + 8]).toBe(WaterKind.Dry);
    expect(cells.turbulence[q + 8]).toBe(calm);
    // Its depth is 0 where the channel ends, half a cell past the last row of water.
    const [wet, bank] = [20 * W + 15, 21 * W + 15];
    expect(cells.depth[wet]).toBeCloseTo(0.5 * cell, 5);
    expect(cells.depth[bank]).toBeCloseTo(-0.5 * cell, 5);
    expect(cells.surface[bank]).toBe(NO_WATER);
  });

  it('covers the water that comes to a point between four cells, and the ridges that run into it', () => {
    // A river over the first columns, and beside it a bank whose mesh has low vertices of its own.
    const k = at(-1000, 1300, 12);
    const cells = waterCells(k, 32, input);
    const { stride: W } = cells;
    const corners = W / 2 + 2;
    const off = 1;
    const place = (o: number) => [o % corners, Math.floor(o / corners)] as const;
    const depth = Float64Array.from({ length: corners ** 2 }, (_, o) => {
      const [a, b] = place(o);
      return a < 6 ? 1 : a < 8 && (a + b) % 3 === 0 ? 0.3 : -0.9;
    });
    // The mesh at cell (i, j), which may lie between two.
    const rise = depth.map((d) => Math.max(0, -d));
    const mesh = (f: ArrayLike<number>, i: number, j: number) => {
      const [x, y] = [(i + off + 0.5) / 2, (j + off + 0.5) / 2];
      const [a, b] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [x - a, y - b];
      const [p, r] = [b * corners + a, (b + 1) * corners + a];
      return u >= v
        ? (1 - u) * f[p]! + (u - v) * f[p + 1]! + v * f[r + 1]!
        : (1 - v) * f[p]! + (v - u) * f[r]! + u * f[r + 1]!;
    };
    const shown = new Float64Array(W * W);
    for (let q = 0; q < W * W; q++) {
      const [i, j] = [q % W, Math.floor(q / W)];
      const d = mesh(depth, i, j);
      cells.kind[q] = d > 0 ? WaterKind.River : WaterKind.Dry;
      cells.level[q] = 100;
      cells.surface[q] = d > 0 ? 100 : NO_WATER;
      cells.depth[q] = d;
      cells.flowEast[q] = d > 0 ? 1 : 0;
      shown[q] = 100 + mesh(rise, i, j);
    }
    const ground = { shown: rise.map((h) => 100 + h), water: depth, corners, off };
    /** The points with water on the mesh, and those of them where the sheet has none. */
    const missed = (s: SheetMesh) => {
      const { place: at, water, flow, position } = s.attributes;
      const step = 0.125;
      const seen = new Map<string, [number, number]>();
      const tall = Array.from({ length: s.vertices }, (_, v) =>
        new Vec3d(position[3 * v]!, position[3 * v + 1]!, position[3 * v + 2]!)
          .add(s.origin)
          .length(),
      );
      for (let t = 0; t < s.index.length; t += 3) {
        const v = [0, 1, 2].map((c) => s.index[t + c]!);
        const [x, y] = [2, 3].map((c) => v.map((o) => at[4 * o + c]! * 32 - 0.5)) as [
          number[],
          number[],
        ];
        const area = (x[1]! - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (y[1]! - y[0]!);
        expect(area).toBeGreaterThan(0);
        for (let j = Math.ceil(Math.min(...y) / step); j * step <= Math.max(...y); j++)
          for (let i = Math.ceil(Math.min(...x) / step); i * step <= Math.max(...x); i++) {
            const w = [0, 1, 2].map((c) => {
              const [m, n] = [(c + 1) % 3, (c + 2) % 3];
              return (
                ((x[m]! - i * step) * (y[n]! - j * step) -
                  (x[n]! - i * step) * (y[m]! - j * step)) /
                area
              );
            });
            if (Math.min(...w) < -1e-4) continue;
            const of = (f: (o: number) => number) =>
              w.reduce((sum, share, c) => sum + share * f(v[c]!), 0);
            seen.set(`${i},${j}`, [of((o) => water[4 * o]!), of((o) => tall[o]!) - R - 100]);
          }
      }
      let [points, dry, under] = [0, 0, 0];
      for (let j = 0; j <= 31 / step; j++)
        for (let i = 0; i <= 31 / step; i++) {
          if (!(mesh(depth, i * step + 1, j * step + 1) > 0.02)) continue;
          points++;
          const [depths, high] = seen.get(`${i},${j}`) ?? [-1, -1];
          if (!(depths > 0)) dry++;
          if (high < mesh(rise, i * step + 1, j * step + 1) - 0.03) under++;
        }
      for (const f of [position, water, flow]) expect(f.every(Number.isFinite)).toBe(true);
      return { points, dry, under };
    };
    const without = missed(buildSheet(cells, R, shown)!);
    const sheet = buildSheet(cells, R, shown, undefined, undefined, ground)!;
    const covered = missed(sheet);
    expect(without.dry).toBeGreaterThan(100);
    expect(covered.points).toBe(without.points);
    expect(covered.dry).toBe(0);
    expect(without.under).toBeGreaterThan(100);
    expect(covered.under).toBe(0);
  });

  it('draws a fall by the water that is shown, whiter toward the foot and straight down', () => {
    const { cells, W, ground, falls } = fallAt(12, 18, 40);
    drapeFaces(cells, R, ground, steepCells(cells, R, ground), falls);
    const row = 16 * W;
    // The plan's level is the foot's; the cells take the lip's above it and the face's between.
    for (let i = 0; i < W; i++) expect(cells.level[row + i]).toBe(ground.shown[row + i]);
    expect(cells.turbulence[row + 5]).toBeCloseTo(SHEET.brink, 5);
    for (let i = 13; i < 18; i++)
      expect(cells.turbulence[row + i]!).toBeGreaterThan(cells.turbulence[row + i - 1]!);
    // So the sheet stands upright on the face, level over the lip, and runs down the face's axis.
    const sheet = buildSheet(cells, R, ground.shown)!;
    const { normal, flow } = sheet.attributes;
    let face = 0;
    for (const [at, { p, v }] of vertices(sheet, 32)) {
      const up = p.normalize();
      const upright = up.x * normal[3 * v]! + up.y * normal[3 * v + 1]! + up.z * normal[3 * v + 2]!;
      const column = Number(at.split(',')[0]) - sheet.key.x * 32 + cells.border;
      if (column < 11 || column > 19) expect(upright).toBeGreaterThan(0.999);
      if (column < 13 || column > 17) continue;
      face++;
      expect(upright).toBeLessThan(0.3);
      expect(flow[4 * v]!).toBeGreaterThan(0);
      // Straight down by the ground, whose axes are askew here.
      const askew = sheet.dualS.dot(sheet.dualT) / sheet.dualS.dot(sheet.dualS);
      expect(flow[4 * v + 1]! / flow[4 * v]!).toBeCloseTo(askew, 1);
    }
    expect(face).toBeGreaterThan(100);
  });

  it('ends a fall where the channel’s own edge lies', () => {
    const k = at(-1000, 1300, 11);
    const cells = waterCells(k, 64, input);
    const everywhere = new Uint8Array(cells.stride ** 2).fill(1);
    // The sample's rivers have no falls: no bank of theirs is one, however steep.
    const calm = fallWater(k, 64, cells.border, input, everywhere);
    expect(calm.upper.every((u, q) => u < calm.lower[q]! && calm.half[q] === 0)).toBe(true);
    // The same channels, all of them marked as falls.
    const extra = input.source.extra.slice();
    for (let e = EX.type; e < extra.length; e += EXTRA_FIELDS) extra[e]! |= EX_FLAGS.fall;
    const marked = { radius: R, source: { ...input.source, extra } };
    const falls = fallWater(k, 64, cells.border, marked, everywhere);
    let checked = 0;
    for (let q = 0; q < everywhere.length; q++) {
      if (cells.kind[q] !== WaterKind.River) continue;
      checked++;
      expect(falls.past[q]!).toBeLessThan(0.01);
      expect(falls.half[q]!).toBeGreaterThan(-falls.past[q]!);
      expect(cells.level[q]!).toBeLessThanOrEqual(falls.upper[q]! + 1e-3);
      expect(cells.level[q]!).toBeGreaterThanOrEqual(falls.lower[q]! - 1e-3);
    }
    expect(checked).toBeGreaterThan(200);
    // Nothing is read where no face is.
    const none = fallWater(k, 64, cells.border, marked, new Uint8Array(everywhere.length));
    expect(Math.min(...none.past)).toBeGreaterThan(1e5);
  });

  it('gives a fall the water of the wider reaches above and below it', () => {
    // Three reaches in a line, 100 m wide, and between them a fall of 9 m that is 60 m wide.
    const k = at(-1000, 1300, 11);
    const middle = cellDirection(k, 64, 32, 32);
    const east = new Vec3d(middle.z, 0, -middle.x).normalize();
    const place = (m: number) =>
      middle
        .clone()
        .addScaled(east, m / R)
        .normalize();
    const reaches = [
      [-90, 0, 100, 60, 150, 150],
      [0, 9, 60, 60, 150, 110],
      [9, 99, 60, 100, 110, 110],
    ];
    const data = new Float64Array(3 * RIVER_SEGMENT_FIELDS);
    const extra = new Float32Array(3 * EXTRA_FIELDS);
    reaches.forEach(([from, to, w0, w1, l0, l1], r) => {
      const [a, b] = [place(from!), place(to!)];
      data.set([a.x, a.y, a.z, b.x, b.y, b.z, w0!, w1!], r * RIVER_SEGMENT_FIELDS);
      data.set([l0!, l1!], r * RIVER_SEGMENT_FIELDS + 10);
    });
    extra[EXTRA_FIELDS + EX.type] = EX_FLAGS.fall;
    const source = { segments: { count: 3, data }, extra, forTile: () => [0, 1, 2] };
    const stride = 66;
    const falls = fallWater(k, 64, 1, { radius: R, source }, new Uint8Array(stride ** 2).fill(1));
    let beside = 0;
    let away = 0;
    const north = new Vec3d(0, 1, 0).addScaled(middle, -middle.y).normalize();
    for (let q = 0; q < stride ** 2; q++) {
      const d = cellDirection(k, 64, (q % stride) - 1, Math.floor(q / stride) - 1);
      const x = d.dot(east) * R;
      const y = Math.abs(d.dot(north)) * R;
      const [lip, foot] = [falls.upper[q]!, falls.lower[q]!];
      // Past the fall's own edge, on a face that leans up to half as far along the river.
      if (y > 42 && y < 70 && x > 0 && x < 20) {
        beside++;
        expect([lip, foot]).toEqual([150, 110]);
        expect(falls.half[q]!).toBeGreaterThan(0);
      }
      // The river 60 m on is no fall, whatever its banks.
      if (y < 40 && (x < -60 || x > 70)) {
        away++;
        expect(lip).toBeLessThan(foot);
      }
    }
    expect(beside).toBeGreaterThan(10);
    expect(away).toBeGreaterThan(100);
  });

  it('reads the ground in full wherever water stands', () => {
    let wet = 0;
    let marked = 0;
    let blocks = 0;
    for (const [x, y] of PLACES)
      for (const level of [10, 12]) {
        const k = at(x, y, level);
        const cells = waterCells(k, 64, input);
        const reach = sheetReach(k, 64, input, {
          height: (d) => input.ground(d),
          lake: input.lake!,
        });
        for (let j = -1; j < 65; j++)
          for (let i = -1; i < 65; i++) {
            const q = cellIndex(cells, i, j);
            // The sea's and a lake's deep parts take the data's height.
            if (cells.surface[q] === NO_WATER || cells.depth[q]! > 20) continue;
            wet++;
            const b = Math.floor((j + WATER_DATA.pad) / REACH.block) * reach.blocks;
            expect(reach.near[b + Math.floor((i + WATER_DATA.pad) / REACH.block)]).toBe(1);
          }
        marked += reach.near.reduce((a, b) => a + b, 0);
        blocks += reach.near.length;
      }
    expect(wet).toBeGreaterThan(5000);
    // The places are all by water; the hills beside it are left out.
    expect(marked / blocks).toBeLessThan(0.9);
  });

  it('moves with the tide by half the range times the water’s share of it', () => {
    let sea = 0;
    let river = 0;
    for (const [x, y] of PLACES) {
      const { cells, sheet } = builtAt(at(x, y));
      const { tide, flow, place } = sheet!.attributes;
      for (let v = 0; v < sheet!.vertices; v++) {
        const i = Math.round(place[4 * v + 2]! * 64 - 0.5);
        const j = Math.round(place[4 * v + 3]! * 64 - 0.5);
        const q = cellIndex(cells, i, j);
        if (cells.surface[q] === NO_WATER) continue;
        const level = cells.surface[q]!;
        const share = level === 301 ? 0 : tideShare(level, RANGE);
        expect(tide[4 * v]!).toBeCloseTo(0.5 * RANGE * share, 3);
        if (flow[4 * v + 2] === 1) sea++;
        else if (level > 0.2 && level < 1.4) river++;
      }
    }
    expect(sea).toBeGreaterThan(100);
    expect(river).toBeGreaterThan(20);
  });

  it('knows how far the tide’s own edge lies on a beach', () => {
    // Off the river the sample's beach falls 0.004 m/m and is at 0 at x = 2725 m.
    let checked = 0;
    for (const tide of [-1, 0, 1]) {
      const edge = 2725 - (tide * 0.5 * RANGE) / 0.004;
      const { sheet } = builtAt(at(edge + 20, -2500, 12));
      const { tide: move, water, flow } = sheet!.attributes;
      for (const [, { p, v }] of vertices(sheet!, 64)) {
        if (flow[4 * v + 2] !== 1) continue;
        const d = p.normalize();
        const x = (Math.atan2(d.x, d.z) - Math.PI / 6) * R * Math.cos((20 * Math.PI) / 180) - edge;
        // The ground past the highest tide's reach is not the sea's.
        if (x < 0 || x > 40) continue;
        checked++;
        const depth = water[4 * v]! + tide * move[4 * v]!;
        expect(Math.abs(depth * move[4 * v + 1]! - x)).toBeLessThan(0.1 * x + 1);
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('takes the tide of the direction under the eye', () => {
    // 89° north, where the tide has nearly died out.
    const d = new Vec3d(Math.sin(0.0175), Math.cos(0.0175), 0);
    const view = { planetOrbit: EARTH_ORBIT, calendar: { startDay: 0, startTimeOfDay: 0 } };
    for (let h = 0; h < 48; h += 5) {
      const gameTime = 3600 * h;
      const eye = d.clone().scale(PLANET_RADIUS + 300);
      const tide = tideUnder(eye, { ...view, gameTime });
      expect(tide).toBeCloseTo(tidePhase(d, gameTime), 9);
      expect(Math.abs(tide)).toBeLessThan(0.15);
    }
  });

  it('repeats every pattern over the texture coordinates’ period', () => {
    // Where they start over between two tiles, all lattices are at whole numbers again.
    for (const [name, [p, q]] of Object.entries(BRUSHWORK)) {
      expect([p, q].every(Number.isInteger), name).toBe(true);
      expect(Math.hypot(p, q), name).toBeGreaterThan(0);
    }
    for (const w of SWELLS) expect(w.n.every(Number.isInteger)).toBe(true);
  });

  it('lifts the sea by a natural swell, more in a wind, and never under its level', () => {
    let hi = -Infinity;
    let lo = Infinity;
    let [sum, square] = [0, 0];
    for (let k = 0; k < 20000; k++) {
      const h = swellAt((k * 7.3) % 4096, (k * 3.1) % 4096, k * 0.37);
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
      sum += h / 20000;
      square += (h * h) / 20000;
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(2 * SWELL_HEIGHT);
    // The usual height from trough to crest: four times the spread.
    const usual = 4 * Math.sqrt(square - sum * sum);
    const calm = swellStrength(5, 0);
    const storm = swellStrength(5, 20);
    expect(calm).toBe(1);
    expect(usual * calm).toBeGreaterThan(1.6);
    expect(usual * calm).toBeLessThan(2.3);
    expect(usual * storm).toBeGreaterThan(4);
    expect(usual * storm).toBeLessThan(6);
    // Each wave's own steepness, and that of all together where they meet.
    for (const w of SWELLS) {
      const { length } = swellWave(w);
      expect(length).toBeGreaterThan(40);
      expect(length).toBeLessThan(201);
      expect((2 * w.height * storm) / length).toBeLessThan(1 / 18);
    }
    // Sheltered water has hardly any, and shallow water none.
    expect(swellStrength(0.4, 20)).toBeLessThan(0.05);
    expect(swellShare(1.4, 500)).toBe(0);
    expect(swellShare(30, 30)).toBe(0);
    expect(swellShare(30, 200)).toBe(1);
    // Far from the eye only its shading is left.
    expect(swellAt(100, 200, 3, 1200)).toBeCloseTo(0, 5);
  });

  it('has short crests: each dies down along its length, and others stand beside it', () => {
    const { ks, kt, length } = swellWave(SWELLS[0]!);
    const [us, ut] = [ks / Math.hypot(ks, kt), kt / Math.hypot(ks, kt)];
    // How alike the sea is `m` m on, across the crests and along them.
    const alike = (m: number, s: number, t: number) => {
      let [a, b, c] = [0, 0, 0];
      const mean = 0.66;
      for (let k = 0; k < 8000; k++) {
        const [p, q] = [(k * 7.3) % 4096, (k * 3.1) % 4096];
        const here = swellAt(p, q, 5) - mean;
        const there = swellAt(p + m * s, q + m * t, 5) - mean;
        a += here * there;
        b += here * here;
        c += there * there;
      }
      return a / Math.sqrt(b * c);
    };
    // A crest still stands a wave's length to either side of its middle, and is gone within two.
    expect(alike(length, -ut, us)).toBeGreaterThan(0.4);
    expect(Math.min(...[1.5, 1.75, 2].map((m) => alike(m * length, -ut, us)))).toBeLessThan(0.15);
    expect(alike(length / 2, us, ut)).toBeLessThan(-0.4);
    // Every wave runs within 20° of the main one: no crossing seas.
    for (const { n } of SWELLS)
      expect((n[0] * us + n[1] * ut) / Math.hypot(...n)).toBeGreaterThan(Math.cos(Math.PI / 9));
  });

  it('has no vertex of one square on the bare side of another, where waves would open a crack', () => {
    const { index } = buildOnCoast(at(4780, -2500, 11), 4)!;
    // Every side of a triangle is its neighbor's too, but for the sheet's outline.
    const sides = new Map<string, number>();
    for (let t = 0; t < index.length; t += 3)
      for (let s = 0; s < 3; s++) {
        const [a, b] = [index[t + s]!, index[t + ((s + 1) % 3)]!];
        const id = a < b ? `${a}/${b}` : `${b}/${a}`;
        sides.set(id, (sides.get(id) ?? 0) + 1);
      }
    const single = [...sides.values()].filter((c) => c === 1).length;
    // Some of it is in wide squares, and some in single cells.
    expect(index.length / 6).toBeGreaterThan(64 * 64 * 0.1);
    expect(index.length / 6).toBeLessThan(64 * 64 * 0.9);
    expect(Math.max(...sides.values())).toBe(2);
    expect(single).toBe(4 * 65);
  });

  it('finds a wide river whose line passes far from a tile', () => {
    // 460 m of water, from a source that lists its reaches by their line, as a world's does.
    const wide = sampleChannels([{ ...SAMPLE_RIVERS[1]!, at: (s) => [s - 2000, 0], width: 460 }]);
    const { segments, extra } = wide.source;
    const bins = new SegmentBins(segments, R);
    const source = { segments, extra, forTile: (k: TileKey, m: number) => bins.near(k, m) };
    const from = { radius: R, source };
    const beside = at(0, 210, 12);
    expect(bins.near(beside, WATER_DATA.shoreCells)).toHaveLength(0);
    expect(channelsNear(beside, from, 10).length).toBeGreaterThan(0);
    expect(sheetReach(beside, 32, from, null).near).toContain(1);
    expect(channelsNear(at(0, 700, 12), from, 10)).toHaveLength(0);
  });

  it('counts the banks of a river’s mouth out of the open shore', () => {
    // The river at y = −900, 70 m wide, runs into the sea; the beach at y = −2500 has no river.
    const share = (x: number, y: number, level: number) => {
      const k = at(x, y, level);
      const open = openShore(k, 64, 1, input);
      const { u, v } = directionToCubeFace(samplePoint(x, y));
      const i = Math.floor((u * 2 ** level - k.x) * 64);
      const j = Math.floor((v * 2 ** level - k.y) * 64);
      return open[(j + 1) * 66 + i + 1]!;
    };
    for (const level of [10, 12]) {
      expect(share(2500, -900, level)).toBe(0);
      expect(share(2500, -865, level)).toBeLessThan(0.15);
      expect(share(2500, -780, level)).toBeGreaterThan(0.9);
      expect(share(2725, -2500, level)).toBe(1);
    }
    // Tiles agree along the edge they share.
    const k = at(2500, -900, 12);
    const east = neighborTile(k, 1, 0);
    const [a, b] = [openShore(k, 64, 1, input), openShore(east, 64, 1, input)];
    for (let j = 0; j < 66; j++) expect(a[j * 66 + 65]).toBeCloseTo(b[j * 66 + 1]!, 4);
  });

  it('takes the terrain’s own tiles where it says which it draws', () => {
    const eye = samplePoint(0, 0)
      .clone()
      .scale(PLANET_RADIUS + 3);
    const home = (level: number) => tileKeyString(tileForDirection(samplePoint(0, 0), level));
    // Split round the eye alone, down to level 14.
    const drawn = (k: TileKey) => k.level < 14 && tileKeyString(k) === home(k.level);
    const tiles = sheetTiles(eye, PLANET_RADIUS, 0, drawn);
    const { coarsest, finest } = SHEET_LOD;
    for (const { key, id } of tiles) {
      // A leaf of the terrain's, or a tile of the coarsest level inside one.
      const inside = tileKeyString(parentTile(key)!) === home(key.level - 1);
      expect(key.level === coarsest || inside).toBe(true);
      expect(key.level === finest || id !== home(key.level)).toBe(true);
    }
    for (let l = coarsest + 1; l < finest; l++)
      expect(tiles.filter((t) => t.key.level === l)).toHaveLength(3);
    expect(tiles.filter((t) => t.key.level === finest)).toHaveLength(4);
  });

  it('covers the ground round the eye once, with finer tiles near it', () => {
    const eye = samplePoint(0, 0)
      .clone()
      .scale(PLANET_RADIUS + 3);
    const tiles = sheetTiles(eye, PLANET_RADIUS, 0);
    expect(tiles.length).toBeLessThan(140);
    expect(tiles[0]!.key.level).toBe(SHEET_LOD.finest);
    expect(new Set(tiles.map((t) => t.id)).size).toBe(tiles.length);
    for (const far of [0, 150, 900, 3000, 6000]) {
      const d = samplePoint(0, 0);
      const p = samplePoint(1, 0)
        .clone()
        .sub(d)
        .normalize()
        .scale(far / PLANET_RADIUS)
        .add(d)
        .normalize();
      const over = tiles.filter((t) => tileKeyString(tileForDirection(p, t.key.level)) === t.id);
      expect(over).toHaveLength(1);
    }
  });

  it('paints with the same brush on every machine', () => {
    const a = brushBytes();
    const mean = [0, 1, 2, 3].map((c) => {
      let s = 0;
      for (let q = c; q < a.length; q += 4) s += a[q]!;
      return s / (a.length / 4);
    });
    // The slopes' means are level, and the noise fills its range.
    expect(mean[1]!).toBeCloseTo(127.5, 0);
    expect(mean[2]!).toBeCloseTo(127.5, 0);
    expect(mean[0]!).toBeGreaterThan(100);
    expect(mean[0]!).toBeLessThan(155);
    // Byte for byte.
    const print = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16);
    expect(print(a)).toBe('e88e5b55c1ae6886');
    expect(print(strokeBytes())).toBe('c954b38be1aa28f3');
  });

  it('holds strokes along each heading, a layer much like the next', () => {
    const { size: n, turns } = STROKES;
    expect(n).toBe(BRUSH.size);
    const bytes = strokeBytes();
    expect(bytes).toHaveLength(4 * n * n * turns);
    const layer = 4 * n * n;
    const value = (k: number, x: number, y: number, c: number) =>
      bytes[(k % turns) * layer + 4 * ((((y % n) + n) % n) * n + (((x % n) + n) % n)) + c]! - 127.5;
    /** How alike two readings are over the texture, −1 to 1. */
    const alike = (
      a: (x: number, y: number) => number,
      b: (x: number, y: number) => number,
    ): number => {
      let [ab, aa, bb] = [0, 0, 0];
      for (let y = 0; y < n; y += 2)
        for (let x = 0; x < n; x += 2) {
          const [p, q] = [a(x, y), b(x, y)];
          ab += p * q;
          aa += p * p;
          bb += q * q;
        }
      return ab / Math.sqrt(aa * bb);
    };
    for (let k = 0; k < turns; k++) {
      // The means are level, so a layer fades to nothing in its mipmaps; the bytes hold it all.
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        let spread = 0;
        let cut = 0;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const h = value(k, x, y, c);
            sum += h;
            spread += h * h;
            if (Math.abs(h) === 127.5) cut++;
          }
        expect(Math.abs(sum / n ** 2), `layer ${k}, channel ${c}`).toBeLessThan(1);
        expect(Math.sqrt(spread / n ** 2)).toBeGreaterThan(20);
        expect(cut / n ** 2).toBeLessThan(0.003);
      }
      // The last layer's neighbor is the first: a blend of two is a stroke at every heading.
      const own = (c: number) => (x: number, y: number) => value(k, x, y, c);
      // The waves across are half as wide, and part sooner.
      expect(alike(own(0), (x, y) => value(k + 1, x, y, 0))).toBeGreaterThan(0.85);
      expect(alike(own(3), (x, y) => value(k + 1, x, y, 3))).toBeGreaterThan(0.78);
      // Drawn out along the heading, and the low waves across it.
      const angle = (Math.PI * k) / turns;
      const [ds, dt] = [12 * Math.cos(angle), 12 * Math.sin(angle)].map(Math.round) as [
        number,
        number,
      ];
      const shifted = (c: number, a: number, b: number) =>
        alike(own(c), (x, y) => value(k, x + a, y + b, c));
      expect(shifted(0, ds, dt)).toBeGreaterThan(shifted(0, -dt, ds) + 0.2);
      expect(shifted(3, -dt, ds)).toBeGreaterThan(shifted(3, ds, dt) + 0.2);
    }
  });
});
