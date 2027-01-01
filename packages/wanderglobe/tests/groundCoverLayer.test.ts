import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { InstancedBufferGeometry, InstancedInterleavedBuffer, Mesh } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { directionToCubeFace } from '../src/core/coords';
import {
  MAX_TILE_LEVEL,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { buildTileMesh, displacedPosition } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { treeDataTile } from '../src/render/world/forest/forestLayer';
import {
  COVER_FLOATS,
  COVER_SPLIT,
  COVER_TILE_LEVEL,
  FILL_STEP_MS,
  GroundCoverLayer,
  outsideCone,
  placeCoverChunk,
} from '../src/render/world/ground/groundCoverLayer';
import { GROUND_KIT } from '../src/render/world/ground/coverKit';
import type { PlantedCover } from '../src/world/placement/cover';
import type { CoverContext } from '../src/render/world/ground/groundCoverLayer';
import { Biome } from '../src/world/biomes';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';

const opts: MeshOptions = {
  radius: PLANET_RADIUS,
  reliefScale: 0.157,
  mode: 'biome',
  detail: new Noise3(rng(1, 'test-detail')),
};

/** Level-7 data: sea in the low-x half, a sloping grassland at 200 m and up in the other. */
function data(k: TileKey, forest = 0.05): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = new Float32Array(n);
  const material = new Uint32Array(n);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++) {
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
      height[i] = sx < TILE_TEXELS / 2 ? -20 : 200 + 3 * (sx - 128) + 2 * sy;
      material[i] = Biome.TemperateGrassland | (Math.round(forest * 255) << 24);
    }
  }
  return {
    key: k,
    height,
    material,
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: -20,
    maxHeight: 1000,
  };
}

const ctx: CoverContext = {
  climate: (_d, out) => {
    out.set([14, 10, 0.55, 100]);
    return out;
  },
};

/** Every item's foot (planet-centered, exaggeration `ex`) and its kind. */
function feet(chunk: ReturnType<typeof placeCoverChunk>, ex: number): Vec3d[] {
  const out: Vec3d[] = [];
  for (const list of chunk.lists.values()) {
    for (let o = 0; o < list.length; o += COVER_FLOATS) {
      out.push(
        new Vec3d(
          chunk.origin.x + list[o]! + list[o + 3]! * ex,
          chunk.origin.y + list[o + 1]! + list[o + 4]! * ex,
          chunk.origin.z + list[o + 2]! + list[o + 5]! * ex,
        ),
      );
    }
  }
  return out;
}

describe('ground cover chunks', () => {
  // A COVER_TILE_LEVEL tile in the land half of its data tile.
  const t = tileKey(4, COVER_TILE_LEVEL, 300, 280);
  const k7 = treeDataTile(t);
  const d7 = data(k7);

  it('places items deterministically, none in the sea', () => {
    const a = placeCoverChunk(t, { i: 3, j: 4 }, d7, opts, 7, ctx);
    const b = placeCoverChunk(t, { i: 3, j: 4 }, d7, opts, 7, ctx);
    expect([...a.lists.entries()]).toEqual([...b.lists.entries()]);
    expect(a.lists.get('cover-tuft')!.length / COVER_FLOATS).toBeGreaterThan(1000);
    const sea = tileKey(4, COVER_TILE_LEVEL, 296, 280);
    expect(
      placeCoverChunk(sea, { i: 3, j: 4 }, data(treeDataTile(sea)), opts, 7, ctx).lists.size,
    ).toBe(0);
    // Closed forest: nothing.
    expect(placeCoverChunk(t, { i: 3, j: 4 }, data(k7, 0.9), opts, 7, ctx).lists.size).toBe(0);
  });

  it('lays a log along its slope, its ends on the ground', () => {
    // The edge of a wood on a hillside that rises some 20 m in 100.
    const hill = data(k7, 0.42);
    for (let sy = 0; sy < TILE_STRIDE; sy++)
      for (let sx = 0; sx < TILE_STRIDE; sx++)
        hill.height[sy * TILE_STRIDE + sx] = 4000 + 14 * sx + 9 * sy;
    let logs = 0;
    let steepest = 0;
    for (let i = 0; i < COVER_SPLIT; i++) {
      const chunk = placeCoverChunk(t, { i, j: 4 }, hill, opts, 7, { ...ctx, understory: 1 });
      const list = chunk.lists.get('cover-log-6') ?? [];
      const grounds: { d: Vec3d; h: number }[] = [];
      for (const other of chunk.lists.values())
        for (let o = 0; o < other.length; o += COVER_FLOATS) {
          const d = new Vec3d(other[o + 6]!, other[o + 7]!, other[o + 8]!);
          grounds.push({ d, h: new Vec3d(other[o + 3]!, other[o + 4]!, other[o + 5]!).length() });
        }
      for (let o = 0; o < list.length; o += COVER_FLOATS) {
        logs++;
        const up = new Vec3d(list[o + 6]!, list[o + 7]!, list[o + 8]!).normalize();
        const h = new Vec3d(list[o + 3]!, list[o + 4]!, list[o + 5]!).length();
        const t0 = up
          .clone()
          .cross(new Vec3d(0.0001, 1, 0.0002))
          .normalize();
        const along = new Vec3d()
          .addScaled(t0, Math.cos(list[o + 10]!))
          .addScaled(up.clone().cross(t0), Math.sin(list[o + 10]!));
        const lean = list[o + 17]!;
        steepest = Math.max(steepest, Math.abs(lean));
        // What stands near says how high the ground is there: the log's line meets it.
        for (const g of grounds) {
          const off = g.d.clone().sub(up).scale(PLANET_RADIUS);
          const u = off.dot(along);
          const across = off.clone().addScaled(along, -u).addScaled(up, -off.dot(up)).length();
          if (Math.abs(u) > 3 * list[o + 9]! || across > 0.4) continue;
          expect(Math.abs(h + lean * u - g.h)).toBeLessThan(0.35);
        }
      }
    }
    expect(logs).toBeGreaterThan(5);
    expect(steepest).toBeGreaterThan(0.1);
  });

  it("carries the settlement's dust on the stones a plan sets, told by its sign", () => {
    const plain = placeCoverChunk(t, { i: 3, j: 4 }, d7, opts, 7, ctx);
    const d = feet(plain, 1)[0]!.normalize();
    const tone = [0.5, 0.25, 0.125] as const;
    const stone = { kind: 'cover-boulder-small', d, scale: 1, angle: 0 } as const;
    const at = (planted: PlantedCover) =>
      placeCoverChunk(t, { i: 3, j: 4 }, d7, opts, 7, { ...ctx, planted: () => [planted] });
    const colors = (chunk: ReturnType<typeof at>) => {
      const list = chunk.lists.get('cover-boulder-small')!;
      const out: number[][] = [];
      for (let o = 0; o < list.length; o += COVER_FLOATS)
        out.push([...list.subarray(o + 13, o + 16)]);
      return out;
    };
    expect(colors(at({ ...stone, tone }))).toContainEqual([-0.5, -0.25, -0.125]);
    expect(
      colors(at(stone))
        .flat()
        .every((c) => c >= 0),
    ).toBe(true);
  });

  it("stands every item on the finest mesh's drawn triangle, at any exaggeration", () => {
    // The terrain draws the finest level's 3 m facets near a low camera (WP-2.14c).
    const chunk = placeCoverChunk(t, { i: 5, j: 2 }, d7, opts, 7, ctx);
    const meshes = new Map<string, ReturnType<typeof buildTileMesh>>();
    const step = TILE_TEXELS / TILE_SEGMENTS;
    const V = TILE_SEGMENTS + 1;
    for (const ex of [1, 3]) {
      const pts = feet(chunk, ex);
      expect(pts.length).toBeGreaterThan(500);
      let worst = 0;
      for (const p of pts) {
        const dir = p.clone().normalize();
        const ft = tileForDirection(dir, MAX_TILE_LEVEL);
        const key = tileKeyString(ft);
        let mesh = meshes.get(key);
        if (!mesh)
          meshes.set(key, (mesh = buildTileMesh(ft, { data: d7, parentData: null }, opts)));
        const size = TILE_TEXELS * (1 << ft.level);
        const uv = directionToCubeFace(dir);
        const fx = (uv.u * size - ft.x * TILE_TEXELS) / step;
        const fy = (uv.v * size - ft.y * TILE_TEXELS) / step;
        const i = Math.min(TILE_SEGMENTS - 1, Math.floor(fx));
        const j = Math.min(TILE_SEGMENTS - 1, Math.floor(fy));
        const u = fx - i;
        const v = fy - j;
        const g = (a: number, b: number) => (j + b) * V + (i + a);
        const corners = u >= v ? [g(0, 0), g(1, 0), g(1, 1)] : [g(0, 0), g(1, 1), g(0, 1)];
        const m = mesh;
        const [a, b, c] = corners.map((k) => displacedPosition(m, k, ex).add(m.origin)) as [
          Vec3d,
          Vec3d,
          Vec3d,
        ];
        const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        worst = Math.max(worst, Math.abs(p.clone().sub(a).dot(n)));
      }
      // Within a centimeter of the drawn plane (the mesh stores float32 offsets).
      expect(worst).toBeLessThan(0.01);
    }
  });

  it('knows how deep the water is under what stands on the painted sea', () => {
    // A shore of 1 in 10 across the chunk: its coarse triangles are dry at one corner alone.
    const shore = data(k7);
    const at = (t.x - k7.x * 2 ** (t.level - k7.level)) * (TILE_TEXELS >> (t.level - k7.level));
    const line = at + 0.4 * (TILE_TEXELS >> (t.level - k7.level));
    const sample = ((Math.PI / 2) * PLANET_RADIUS) / (TILE_TEXELS * 2 ** k7.level);
    for (let i = 0; i < shore.height.length; i++)
      shore.height[i] = 0.1 * sample * ((i % TILE_STRIDE) - TILE_BORDER - line);
    const V = TILE_SEGMENTS + 1;
    const step = TILE_TEXELS / TILE_SEGMENTS;
    const meshes = new Map<string, ReturnType<typeof buildTileMesh>>();
    let wet = 0;
    let dry = 0;
    for (const i of [2, 3, 4]) {
      const chunk = placeCoverChunk(t, { i, j: 4 }, shore, opts, 7, ctx);
      const pts = feet(chunk, 1);
      let q = 0;
      for (const list of chunk.lists.values())
        for (let o = 0; o < list.length; o += COVER_FLOATS, q++) {
          const depth = list[o + 16]!;
          const p = pts[q]!;
          const dir = p.clone().normalize();
          const ft = tileForDirection(dir, MAX_TILE_LEVEL);
          const key = tileKeyString(ft);
          let m = meshes.get(key);
          if (!m) meshes.set(key, (m = buildTileMesh(ft, { data: shore, parentData: null }, opts)));
          const size = TILE_TEXELS * (1 << ft.level);
          const uv = directionToCubeFace(dir);
          const fx = (uv.u * size - ft.x * TILE_TEXELS) / step;
          const fy = (uv.v * size - ft.y * TILE_TEXELS) / step;
          const a = Math.min(TILE_SEGMENTS - 1, Math.floor(fx));
          const b = Math.min(TILE_SEGMENTS - 1, Math.floor(fy));
          const [u, v] = [fx - a, fy - b];
          const raw = (x: number, y: number) => m.height[(b + y) * V + a + x]!;
          const bed =
            u >= v
              ? (1 - u) * raw(0, 0) + (u - v) * raw(1, 0) + v * raw(1, 1)
              : (1 - v) * raw(0, 0) + u * raw(1, 1) + (v - u) * raw(0, 1);
          expect(Math.abs(p.length() - PLANET_RADIUS - depth - bed)).toBeLessThan(0.02);
          if (depth > 0.05) wet++;
          else if (depth === 0) dry++;
        }
    }
    expect(wet).toBeGreaterThan(20);
    expect(dry).toBeGreaterThan(20);
  });

  it('cuts tiles into chunks that cover the tile once', () => {
    expect(TILE_TEXELS % COVER_SPLIT).toBe(0);
    expect((TILE_TEXELS / COVER_SPLIT) % (TILE_TEXELS / TILE_SEGMENTS)).toBe(0);
  });
});

describe('a fill of the drawn items', () => {
  const t = tileKey(4, COVER_TILE_LEVEL, 300, 280);
  const chunk = placeCoverChunk(t, { i: 3, j: 4 }, data(treeDataTile(t)), opts, 7, ctx);
  const ROOTS = ['pos', 'up', 'color', 'landform', 'slope', 'wrapped'];
  /** What a fill touches of a layer; the clock runs a fifth of a step's budget at every look. */
  function layer() {
    const blank = (n: number) => new Float32Array(n);
    const attribute = () => ({
      array: blank(GROUND_KIT.rootCap * 4),
      clearUpdateRanges() {},
      addUpdateRange() {},
    });
    const model = {
      position: blank(9),
      normal: blank(9),
      color: blank(9),
      soft: blank(18),
      tint: blank(3),
      part: blank(3),
      height: 1,
      axisY: 0,
    };
    const drawn = GROUND_KIT.kinds.map((kind) => ({ kind, model: kind, from: 0, to: Infinity }));
    const parts = {
      kit: GROUND_KIT,
      drawn,
      chunks: new Map([['a', { ...chunk, lastUsed: 0, runs: null }]]),
      meshes: new Map<string, Mesh>(),
      geometries: new Map(drawn.map((d) => [d.model, model])),
      material: new MeshBasicNodeMaterial(),
      group: { add() {} },
      anchor: new Vec3d(),
      center: new Vec3d(),
      filledForward: new Vec3d(),
      spare: new Map(),
      spareRoots: new Map(),
      simpleFrom: null,
      hidden: new Set<string>(),
      fillBudgetMs: FILL_STEP_MS,
      stats: { fillMs: 0, instances: 0 },
      terrain: { exaggerationUniform: { value: 1 } },
      roots: {
        count: { value: 0 },
        inputs: Object.fromEntries(ROOTS.map((k) => [k, attribute()])),
      },
    };
    type Inside = typeof parts & {
      filling: Generator<void, void> | null;
      fill(eye: Vec3d, ranges: number[]): Generator<void, void>;
      advanceFill(): void;
    };
    return Object.assign(Object.create(GroundCoverLayer.prototype) as object, parts) as Inside;
  }
  const ranges = GROUND_KIT.kinds.map((k) => GROUND_KIT.range[k] ?? 0);
  const eyeAt = (m: number) => {
    const eye = feet(chunk, 1)[0]!.clone();
    return eye.add(new Vec3d(m, 0, 0));
  };
  const picture = (l: ReturnType<typeof layer>) =>
    [...l.meshes].map(([k, m]) => {
      const n = (m.geometry as InstancedBufferGeometry).instanceCount;
      const b = m.userData.buffer as InstancedInterleavedBuffer;
      return [k, n, [...b.array.slice(0, n * COVER_FLOATS)], m.userData.rootBase];
    });

  it('takes a share of a frame at a time, and draws the last one until it is whole', () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += FILL_STEP_MS / 5));
    try {
      const whole = layer();
      whole.fillBudgetMs = Infinity;
      whole.filling = whole.fill(eyeAt(0), ranges);
      whole.advanceFill();
      expect(whole.filling).toBeNull();
      expect(whole.stats.instances).toBeGreaterThan(1000);

      const l = layer();
      const run = (m: number) => {
        const [before, anchor] = [picture(l), { ...l.anchor }];
        l.filling = l.fill(eyeAt(m), ranges);
        let steps = 0;
        for (; l.filling; steps++) {
          expect(picture(l)).toEqual(before);
          expect({ ...l.anchor }).toEqual(anchor);
          l.advanceFill();
        }
        return steps;
      };
      expect(run(0)).toBeGreaterThan(4);
      expect(picture(l)).toEqual(picture(whole));
      expect(run(9)).toBeGreaterThan(4);
      whole.filling = whole.fill(eyeAt(9), ranges);
      whole.advanceFill();
      expect(picture(l)).toEqual(picture(whole));
      expect({ ...l.anchor }).toEqual({ ...eyeAt(9) });
    } finally {
      clock.mockRestore();
    }
  });
});

describe('what a turn of the eye leaves out', () => {
  const ahead = { x: 0, y: 0, z: 1 };
  const half = 0.6;
  const out = (angle: number, d: number, reach: number) =>
    outsideCone(
      Math.sin(angle) * d,
      0,
      Math.cos(angle) * d,
      ahead,
      Math.cos(half),
      Math.sin(half),
      reach,
    );

  it('is a small thing past the edge of the view, wherever it stands', () => {
    for (const angle of [0, 0.3, 0.59]) expect(out(angle, 40, 0)).toBe(false);
    for (const angle of [0.61, 1.5, 2.5, Math.PI]) expect(out(angle, 40, 0)).toBe(true);
  });

  it('is a fallen giant only once all of it is past the edge', () => {
    // 20 m off, its foot 0.4 rad past the edge: 7.8 m of it still reach into view.
    expect(out(half + 0.4, 20, 7.7)).toBe(true);
    expect(out(half + 0.4, 20, 7.9)).toBe(false);
    // Behind the eye, and long enough to lie past it.
    expect(out(Math.PI, 12, 11)).toBe(true);
    expect(out(Math.PI, 12, 13)).toBe(false);
  });
});
