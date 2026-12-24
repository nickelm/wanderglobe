/**
 * The water's surface (`render/world/water/surface/`) without a GPU: the mesh of a tile's water
 * over a sample of channels, a lake and a sea; the tiles round an eye; and the flag.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Scene } from 'three/webgpu';
import { neighborTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { LandShading } from '../src/render/world/terrain/landShading';
import { WaterShading } from '../src/render/world/water/waterShading';
import type { WorldScene } from '../src/render/world/worldScene';
import { attachWaterSurface } from '../src/render/world/water/surface/waterSurface';
import { brushBytes } from '../src/render/world/water/surface/brushTexture';
import { SWELL_HEIGHT, swellAt } from '../src/render/world/water/surface/sheetMaterial';
import { buildSheet, SHEET } from '../src/render/world/water/surface/sheetMesh';
import type { SheetMesh } from '../src/render/world/water/surface/sheetMesh';
import { REACH, sheetReach } from '../src/render/world/water/surface/sheetReach';
import { SHEET_LOD, sheetTiles } from '../src/render/world/water/surface/sheetTiles';
import { tideShare } from '../src/world/water/tides';
import { cellIndex, NO_WATER, WATER_DATA, waterCells } from '../src/world/water/waterData';
import { samplePoint, SAMPLE_RADIUS } from './helpers/channels';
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
          return water[4 * v]! + tide[3 * v]!;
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
        expect(tide[3 * v]!).toBeCloseTo(0.5 * RANGE * share, 3);
        if (flow[4 * v + 2] === 1) sea++;
        else if (level > 0.2 && level < 1.4) river++;
      }
    }
    expect(sea).toBeGreaterThan(100);
    expect(river).toBeGreaterThan(20);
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
  });
});
