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
import {
  BRUSHWORK,
  SWELL_HEIGHT,
  SWELLS,
  swellAt,
} from '../src/render/world/water/surface/sheetMaterial';
import { buildSheet, drapeFaces, SHEET } from '../src/render/world/water/surface/sheetMesh';
import type { SheetMesh } from '../src/render/world/water/surface/sheetMesh';
import {
  channelsNear,
  openShore,
  REACH,
  sheetReach,
} from '../src/render/world/water/surface/sheetReach';
import { SHEET_LOD, sheetTiles } from '../src/render/world/water/surface/sheetTiles';
import { EARTH_ORBIT } from '../src/core/calendar';
import { SegmentBins } from '../src/world/water/segmentBins';
import { tidePhase, tideShare } from '../src/world/water/tides';
import {
  cellIndex,
  NO_WATER,
  WATER_DATA,
  waterCells,
  WaterKind,
} from '../src/world/water/waterData';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from './helpers/channels';
import { at, build, builtAt, input, RANGE } from './waterSheets';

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
    expect(open.index.length / 6).toBe((64 / SHEET.open) ** 2 + 2 * 64 + 1);
    // Dry ground far from water has no sheet.
    expect(buildSheet(waterCells(at(300, 2600, 12), 32, input), R)).toBeNull();
  });

  it('gives a face the water the terrain paints on it', () => {
    // A tile of river, whose middle column of cells drops 20 m and came out dry.
    const k = at(-1000, 1300, 12);
    const cells = waterCells(k, 32, input);
    const { stride: W } = cells;
    const cell = ((Math.PI / 2) * R) / (32 * 2 ** 12);
    const wet = Array.from(cells.depth.keys()).filter((q) => {
      const [i, j] = [q % W, Math.floor(q / W)];
      if (i < 5 || i > W - 6 || j < 5 || j > W - 6) return false;
      return [-2, -1, 0, 1, 2].every((o) => cells.kind[q + o] === WaterKind.River);
    });
    const q = wet[Math.floor(wet.length / 2)]!;
    const shown = Float64Array.from(cells.level, (l, c) => l + (c % W < q % W ? 20 : 0));
    const painted = new Float64Array(W * W).fill(6);
    const dry = (c: number) => {
      cells.kind[c] = WaterKind.Dry;
      cells.depth[c] = -8;
    };
    dry(q);
    // The same on level ground stays dry.
    dry(q + 4);
    const calm = cells.turbulence[q + 4]!;
    drapeFaces(cells, R, shown, painted);
    expect(20 / (2 * cell)).toBeGreaterThan(SHEET.steep);
    expect(cells.kind[q]).toBe(WaterKind.River);
    expect(cells.depth[q]).toBe(1);
    expect(cells.turbulence[q]).toBe(1);
    expect(Math.hypot(cells.flowEast[q]!, cells.flowNorth[q]!)).toBeGreaterThan(0);
    expect(cells.kind[q + 4]).toBe(WaterKind.Dry);
    expect(cells.turbulence[q + 4]).toBe(calm);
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

  it('lifts the sea by at most 0.4 m of swell, never under its level', () => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = 0; k < 20000; k++) {
      const h = swellAt((k * 7.3) % 4096, (k * 3.1) % 4096, k * 0.37);
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
    }
    expect(SWELL_HEIGHT).toBeLessThanOrEqual(0.2);
    expect(hi).toBeLessThanOrEqual(0.4);
    expect(hi).toBeGreaterThan(0.25);
    expect(lo).toBeGreaterThanOrEqual(0);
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
