import { describe, expect, it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { cubeFaceUvToDirection } from '../src/core/coords';
import {
  childTiles,
  MAX_TILE_LEVEL,
  neighborTile,
  parentTile,
  tileKey,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { tileNumber } from '../src/core/tileNumber';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { DEFAULT_LOD, TILE_SEGMENTS, vertexSpacing } from '../src/render/common/terrain/quadtree';
import { MAX_BAKED_LEVEL } from '../src/world/gpu/tileSynth';
import {
  buildTileIndex,
  buildTileMesh,
  dataNumberFor,
  dataTileFor,
  displacedPosition,
  facetSampler,
  lakeSampler,
  TILE_VERTEX_COUNT,
} from '../src/render/common/terrain/tileMesh';
import { LAKE_SPILL } from '../src/world/gpu/tilePages';
import type { MeshOptions, TileMeshData } from '../src/render/common/terrain/tileMesh';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { LAKE_DRY } from '../src/render/common/terrain/tileMesh';

const R = PLANET_RADIUS;
const V = TILE_SEGMENTS + 1;
const opts: MeshOptions = {
  radius: R,
  reliefScale: 0.157,
  mode: 'biome',
  detail: new Noise3(rng(1, 'test-detail')),
};

const EX = 3;

/** The angle between two vectors (radians), well conditioned near 0. */
const angle = (a: Vec3d, b: Vec3d) => Math.atan2(a.clone().cross(b).length(), a.dot(b));

/** Synthetic tile data from an analytic height field (same function at every level). */
function fakeData(
  k: TileKey,
  river?: (sx: number, sy: number) => boolean,
  offset = 300,
  lake?: (sx: number, sy: number) => number,
): TileData {
  const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
  const material = new Uint32Array(TILE_STRIDE * TILE_STRIDE).fill(8);
  const lakeLevel = new Float32Array(TILE_STRIDE * TILE_STRIDE).fill(NO_LAKE);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++) {
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER] =
        offset + 200 * Math.sin(d.x * 400) * Math.cos(d.z * 300);
      const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
      if (river?.(sx, sy)) material[i] = 8 | (255 << 8);
      if (lake) lakeLevel[i] = lake(sx, sy);
    }
  }
  return { key: k, height, material, lake: lakeLevel, minHeight: 0, maxHeight: 500 };
}

/** World position of vertex v, as the shader displaces it (morph 1 = own, 0 = parent). */
const world = (m: TileMeshData, v: number, morph = 1) =>
  displacedPosition(m, v, EX, morph).add(m.origin);

const build = (t: TileKey) =>
  buildTileMesh(
    t,
    {
      data: fakeData(dataTileFor(t)),
      parentData: t.level > 0 && t.level <= 7 ? fakeData(parentTile(t)!) : null,
    },
    opts,
  );

describe('buildTileMesh', () => {
  it('builds a valid index and vertex count', () => {
    const idx = buildTileIndex();
    // The grid, and the skirts in both windings.
    expect(idx.length).toBe(TILE_SEGMENTS * TILE_SEGMENTS * 6 + 4 * TILE_SEGMENTS * 12);
    expect(Math.max(...idx)).toBe(TILE_VERTEX_COUNT - 1);
    const m = build(tileKey(4, 5, 10, 12));
    expect(m.base.length).toBe(TILE_VERTEX_COUNT * 3);
    for (const a of [m.base, m.up, m.height, m.parentBase, m.parentDisp, m.slope, m.color]) {
      expect(a.every(Number.isFinite)).toBe(true);
    }
  });

  for (const level of [5, 9]) {
    it(`shares edge vertices with its same-level neighbor (level ${level})`, () => {
      const a = tileKey(4, level, 300 >> (10 - level), 401 >> (10 - level));
      const b = neighborTile(a, 1, 0);
      const ma = build(a);
      const mb = build(b);
      for (let j = 0; j < V; j++) {
        const pa = world(ma, j * V + TILE_SEGMENTS);
        const pb = world(mb, j * V);
        expect(pa.distanceTo(pb)).toBeLessThan(0.01);
      }
    });
  }

  it('morphs to exactly the parent surface', () => {
    const parent = tileKey(2, 6, 20, 33);
    const child = childTiles(parent)[3]!; // (+1, +1) quadrant
    const mp = build(parent);
    const mc = build(child);
    const half = TILE_SEGMENTS / 2;
    for (let j = 0; j < V; j += 2) {
      for (let i = 0; i < V; i += 2) {
        const pc = world(mc, j * V + i, 0);
        const pp = world(mp, (half + j / 2) * V + half + i / 2);
        expect(pc.distanceTo(pp)).toBeLessThan(0.01);
      }
    }
    // Odd vertices sit on the midpoint of the parent's edge.
    const m1 = world(mc, 1, 0);
    const mid = world(mc, 0, 0)
      .add(world(mc, 2, 0))
      .scale(0.5);
    expect(m1.distanceTo(mid)).toBeLessThan(0.01);
  });

  for (const level of [6, 9]) {
    it(`carries the parent's smooth normal, so a child at morph 0 shades as its parent (level ${level})`, () => {
      const parent = tileKey(2, level, 20 << (level - 6), 33 << (level - 6));
      const child = childTiles(parent)[3]!;
      const mp = build(parent);
      const mc = build(child);
      const half = TILE_SEGMENTS / 2;
      const at = (a: Float32Array, v: number) => new Vec3d(a[v * 3]!, a[v * 3 + 1]!, a[v * 3 + 2]!);
      let worst = 0;
      for (let j = 0; j < V; j += 2)
        for (let i = 0; i < V; i += 2) {
          const own = at(mp.normal, (half + j / 2) * V + half + i / 2);
          worst = Math.max(worst, angle(at(mc.parentNormal, j * V + i), own));
        }
      expect((worst * 180) / Math.PI).toBeLessThan(0.1);
      // Odd vertices carry their own normal in the parent's place.
      expect(angle(at(mc.parentNormal, 1), at(mc.normal, 1))).toBe(0);
    });
  }

  it('makes the smooth normal from the slope where nothing but the data shapes the ground', () => {
    const m = build(tileKey(4, 5, 10, 12));
    let worst = 0;
    for (let v = 0; v < TILE_VERTEX_COUNT; v++) {
      const up = new Vec3d(m.up[v * 3]!, m.up[v * 3 + 1]!, m.up[v * 3 + 2]!);
      const n = up
        .clone()
        .sub(new Vec3d(m.slope[v * 3]!, m.slope[v * 3 + 1]!, m.slope[v * 3 + 2]!))
        .normalize();
      const own = new Vec3d(m.normal[v * 3]!, m.normal[v * 3 + 1]!, m.normal[v * 3 + 2]!);
      expect(own.dot(up)).toBeGreaterThan(0);
      worst = Math.max(worst, angle(own, n));
    }
    expect((worst * 180) / Math.PI).toBeLessThan(0.01);
  });

  it('keeps flat facets through geomorphing: at morph 0 each child facet lies in a parent facet', () => {
    // Flat shading shows every triangle, so a split must not change
    // the facets: the child's two triangles per quad share the parent's diagonal
    // direction, and its odd vertices sit on the parent's edges and diagonals.
    const parent = tileKey(2, 6, 20, 33);
    const child = childTiles(parent)[3]!; // (+1, +1) quadrant
    const mp = build(parent);
    const mc = build(child);
    const index = buildTileIndex();
    const half = TILE_SEGMENTS / 2;
    const normalOf = (p: Vec3d[]) =>
      p[1]!.clone().sub(p[0]!).cross(p[2]!.clone().sub(p[0]!)).normalize();
    let worst = 0;
    let bent = 0;
    for (let t = 0; t < 2 * TILE_SEGMENTS * TILE_SEGMENTS; t++) {
      const tri = [index[3 * t]!, index[3 * t + 1]!, index[3 * t + 2]!];
      const nc = normalOf(tri.map((v) => world(mc, v, 0)));
      // Centroid in the parent's grid coordinates, and the parent triangle containing it.
      const cx = half + tri.reduce((s, v) => s + (v % V), 0) / 6;
      const cy = half + tri.reduce((s, v) => s + Math.floor(v / V), 0) / 6;
      const qi = Math.floor(cx);
      const qj = Math.floor(cy);
      const g = (i: number, j: number) => j * V + i;
      const ptri =
        cx - qi >= cy - qj
          ? [g(qi, qj), g(qi + 1, qj), g(qi + 1, qj + 1)]
          : [g(qi, qj), g(qi + 1, qj + 1), g(qi, qj + 1)];
      const np = normalOf(ptri.map((v) => world(mp, v)));
      worst = Math.max(worst, Math.acos(Math.min(1, nc.dot(np))));
      // At full detail the child's own heights bend the facets away from the parent's.
      const n1 = normalOf(tri.map((v) => world(mc, v, 1)));
      if (Math.acos(Math.min(1, n1.dot(np))) > 1e-3) bent++;
    }
    expect(worst).toBeLessThan(1e-3);
    expect(bent).toBeGreaterThan(0);
  });

  it('gives facets of 3 m at the finest level', () => {
    // docs/visual-style.md Part I, Terrain: 3 m facets under the walker's feet (P-017 package 5,
    // WP-2.14c); level 9's 24 m, as before, a few hundred meters away.
    expect(vertexSpacing(DEFAULT_LOD.maxLevel, R)).toBeCloseTo(3, 0);
    const s9 = vertexSpacing(9, R);
    expect(s9).toBeGreaterThanOrEqual(20);
    expect(s9 * Math.SQRT2).toBeLessThanOrEqual(60);
  });

  it("numbers a tile's data tile as the tile itself would be numbered", () => {
    for (let level = 0; level <= 12; level++) {
      const last = (1 << level) - 1;
      for (const face of [0, 2, 5] as const)
        for (const [x, y] of [
          [0, 0],
          [last, 0],
          [last >> 1, last],
          [last, last >> 2],
        ]) {
          const t = tileKey(face, level, x!, y!);
          expect(dataNumberFor(t)).toBe(tileNumber(dataTileFor(t)));
        }
    }
  });

  it('has outward normals and puts the origin on the sphere', () => {
    const m = build(tileKey(0, 4, 7, 9));
    expect(m.origin.length()).toBeCloseTo(R, 3);
    const up = m.origin.clone().normalize();
    for (let v = 0; v < V * V; v += 97) {
      // The shader's normal: normalize(up − slope · exaggeration).
      const n = new Vec3d(
        m.up[v * 3]! - m.slope[v * 3]! * EX,
        m.up[v * 3 + 1]! - m.slope[v * 3 + 1]! * EX,
        m.up[v * 3 + 2]! - m.slope[v * 3 + 2]! * EX,
      ).normalize();
      expect(n.dot(up)).toBeGreaterThan(0.5);
    }
    expect(m.maxHeight).toBeGreaterThan(m.minHeight);
  });

  it('marks farmable biomes on land in the landform attribute', () => {
    const t = tileKey(1, 5, 3, 4);
    const withBiome = (biome: number, mode: MeshOptions['mode'] = 'biome') => {
      const data = fakeData(t);
      const parentData = fakeData(parentTile(t)!);
      data.material.fill(biome);
      parentData.material.fill(biome);
      return buildTileMesh(t, { data, parentData }, { ...opts, mode });
    };
    const farmable = (m: TileMeshData) =>
      Array.from({ length: TILE_VERTEX_COUNT }, (_, v) => m.landform[v * 3 + 2]);
    // Temperate forest (8) is farmable, taiga (6) is not; debug views carry none.
    expect(new Set(farmable(withBiome(8)))).toEqual(new Set([1]));
    expect(new Set(farmable(withBiome(6)))).toEqual(new Set([0]));
    expect(new Set(farmable(withBiome(8, 'height')))).toEqual(new Set([0]));
  });

  it('keeps raw sea depths but draws the sea flat', () => {
    // Heights from -200 to +200 m around a coast.
    const t = tileKey(4, 6, 20, 30);
    const m = buildTileMesh(
      t,
      { data: fakeData(t, undefined, 0), parentData: fakeData(parentTile(t)!, undefined, 0) },
      opts,
    );
    let sea = 0;
    let land = 0;
    for (let v = 0; v < V * V; v++) {
      const h = m.height[v]!;
      const radial = world(m, v).length() - R;
      expect(m.water[v]).toBe(-LAKE_DRY);
      if (h < 0) {
        sea++;
        expect(radial).toBeCloseTo(0, 1);
        // Coast distance: positive at sea.
        expect(m.shore[v]).toBeGreaterThan(0);
      } else {
        land++;
        expect(radial).toBeCloseTo(h * EX, 0);
        expect(m.shore[v]).toBeLessThanOrEqual(0);
      }
    }
    expect(sea).toBeGreaterThan(100);
    expect(land).toBeGreaterThan(100);
    expect(m.minHeight).toBe(0);
  });

  it('draws lakes flat at their level, with a signed depth for the shoreline', () => {
    // Terrain 100..500 m; a lake at 300 m covering everything below it.
    const t = tileKey(4, 6, 20, 30);
    const level = () => 300;
    const m = buildTileMesh(
      t,
      {
        data: fakeData(t, undefined, 300, level),
        parentData: fakeData(parentTile(t)!, undefined, 300, level),
      },
      opts,
    );
    let wet = 0;
    let dry = 0;
    for (let v = 0; v < V * V; v++) {
      const h = m.height[v]!;
      const radial = world(m, v).length() - R;
      expect(m.water[v]).toBeCloseTo(Math.max(-LAKE_DRY, 300 - h), 3);
      if (h < 300) {
        wet++;
        expect(radial).toBeCloseTo(300 * EX, 0);
        // The lake surface is flat: no slope away from the shore.
        if (h < 250) {
          const s = Math.hypot(m.slope[v * 3]!, m.slope[v * 3 + 1]!, m.slope[v * 3 + 2]!);
          expect(s).toBeLessThan(1e-6);
        }
      } else {
        dry++;
        expect(radial).toBeCloseTo(h * EX, 0);
      }
    }
    expect(wet).toBeGreaterThan(100);
    expect(dry).toBeGreaterThan(100);
  });
});

describe('the lake level between samples (WP-2.135)', () => {
  it('never stands a sample’s level over a lower neighbor’s ground as a perched sheet', () => {
    // A table at 400 m on the samples left of x = 128, none to the right; the ground 100..500 m.
    const t = tileKey(4, 6, 20, 30);
    const data = fakeData(t, undefined, 300, (sx) => (sx < 128 ? 400 : NO_LAKE));
    const lake = lakeSampler(t, data);
    const at = (x: number, y: number) => (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
    const shown = (i: number) => Math.max(0, data.height[i]!, data.lake[i]!);
    let capped = 0;
    let whole = 0;
    for (let y = 0; y < TILE_TEXELS; y += 3)
      for (let x = 100; x < 140; x++) {
        const q = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)];
        const rim = Math.min(...q.map(shown));
        const level = lake(x + 0.5, y + 0.5);
        expect(level).toBeLessThanOrEqual(rim + LAKE_SPILL + 1e-4);
        if (x < 127) {
          // Every corner holds the table: the level is the table's.
          expect(level).toBe(400);
          whole++;
        } else if (x === 127 && rim < 399) capped++;
      }
    expect(whole).toBeGreaterThan(100);
    // The cells at the table's edge over ground below it are cut down to that ground.
    expect(capped).toBeGreaterThan(5);
  });
});

describe('canopy edge density', () => {
  it('is the least forest density around each vertex, lower beside open ground', () => {
    // Two levels below its data tile: four of it per side.
    const t = tileKey(4, MAX_BAKED_LEVEL + 2, 148, 140);
    const data = fakeData(dataTileFor(t));
    // Forest (0.8) where the data sample's x passes the middle of the tile, open (0) before.
    const mid = TILE_TEXELS / 2;
    const [dox] = [((t.x % 4) * TILE_TEXELS) / 4];
    for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++)
      for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
        const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
        data.material[i] = (data.material[i]! & 0xffffff) | ((sx >= dox + mid / 4 ? 204 : 0) << 24);
      }
    const m = buildTileMesh(t, { data, parentData: null }, opts);
    let edge = 0;
    for (let j = 0; j < V; j++)
      for (let i = 0; i < V; i++) {
        const v = j * V + i;
        expect(m.forestInner[v]).toBeLessThanOrEqual(m.forest[v]! + 1e-6);
        // A forested vertex next to an open one keeps the canopy shell on the ground.
        const left = i > 0 ? m.forest[v - 1]! : m.forest[v]!;
        if (m.forest[v]! > 0.5 && left === 0) {
          expect(m.forestInner[v]).toBe(0);
          edge++;
        }
        if (
          m.forest[v]! > 0.5 &&
          i > 1 &&
          m.forest[v - 2]! > 0.5 &&
          i < V - 1 &&
          j > 0 &&
          j < V - 1
        )
          expect(m.forestInner[v]).toBeCloseTo(m.forest[v]!, 6);
      }
    expect(edge).toBeGreaterThan(0);
  });
});

describe('render detail across a face seam', () => {
  it('lifts the vertices two faces share alike (the shared grid has no skirts)', () => {
    // Face 5's left edge (u = 0) meets face 0's right edge (u = 1), at level 9 with detail.
    const a = tileKey(5, 9, 0, 300);
    const b = neighborTile(a, -1, 0);
    expect(b.face).toBe(0);
    const ma = build(a);
    const mb = build(b);
    const dir = new Vec3d();
    let shared = 0;
    for (let j = 0; j <= TILE_SEGMENTS; j++) {
      const va = j * V;
      tileSampleDirection(a, 0, j * (TILE_TEXELS / TILE_SEGMENTS), dir);
      // b's vertex on the same point of the seam.
      let best = Infinity;
      let vb = -1;
      for (let k = 0; k <= TILE_SEGMENTS; k++) {
        for (const v of [k * V, k * V + TILE_SEGMENTS, k, TILE_SEGMENTS * V + k]) {
          const d = world(mb, v).clone().normalize().distanceTo(dir);
          if (d < best) {
            best = d;
            vb = v;
          }
        }
      }
      expect(best).toBeLessThan(1e-9);
      expect(ma.height[va], `vertex ${j}`).toBe(mb.height[vb]);
      shared++;
    }
    expect(shared).toBe(TILE_SEGMENTS + 1);
  });
});

describe('the finest facets under the feet', () => {
  it("is the drawn mesh's triangle at morph 1 (WP-2.14c)", () => {
    const t = tileKey(2, MAX_TILE_LEVEL, 1777, 2901);
    const data = fakeData(dataTileFor(t));
    const m = buildTileMesh(t, { data, parentData: null }, opts);
    const at = facetSampler(t, data, opts);
    const n = TILE_SEGMENTS * 2 ** t.level;
    const r = rng(3, 'facets');
    for (let k = 0; k < 500; k++) {
      const fx = r.nextFloat() * TILE_SEGMENTS;
      const fy = r.nextFloat() * TILE_SEGMENTS;
      const d = cubeFaceUvToDirection(
        t.face,
        (t.x * TILE_SEGMENTS + fx) / n,
        (t.y * TILE_SEGMENTS + fy) / n,
      );
      // The point where the radial through d meets the mesh's triangle, as a height.
      const i = Math.floor(fx);
      const j = Math.floor(fy);
      const a = fx - i;
      const b = fy - j;
      const g = (di: number, dj: number) => (j + dj) * V + i + di;
      const [k0, k1, k2] = a >= b ? [g(0, 0), g(1, 0), g(1, 1)] : [g(0, 0), g(1, 1), g(0, 1)];
      const p0 = displacedPosition(m, k0!, 1).add(m.origin);
      const p1 = displacedPosition(m, k1!, 1).add(m.origin);
      const p2 = displacedPosition(m, k2!, 1).add(m.origin);
      const nrm = p1.clone().sub(p0).cross(p2.clone().sub(p0));
      const hit = p0.dot(nrm) / d.dot(nrm) - R;
      // float32 vertex offsets: a few millimeters.
      expect(Math.abs(at(d) - hit)).toBeLessThan(0.005);
    }
    // 3 m facets.
    expect(vertexSpacing(t.level, R)).toBeCloseTo(3, 0);
  });
});

describe('the shore distance beside ground without a lake level', () => {
  it('sees no shore where the level a lake is known by ends on dry ground', () => {
    // Gentle ground 25 m over the sea, and a level 3.5 m under it known from sample 33 on only.
    const key = tileKey(4, 6, 40, 37);
    const data = fakeData(key, undefined, 0, (sx) => (sx > 32 ? 21.5 : NO_LAKE));
    data.height.forEach((_, i) => (data.height[i] = 25 + 0.02 * (i % TILE_STRIDE)));
    const shores: MeshOptions = { ...opts, lakeShore: true };
    for (const level of [6, 7, 8]) {
      const k = 1 << (level - 6);
      const m = buildTileMesh(
        tileKey(key.face, level, key.x * k, key.y * k),
        { data, parentData: data },
        shores,
      );
      // It lies thousands of meters off by the ground's slope. The step to "no lake" beside it
      // read as a shore a few meters away, and drew a row of wet sand.
      for (let v = 0; v < V * V; v++) expect(Math.abs(m.shore[v]!)).toBeGreaterThan(1000);
    }
  });
});
