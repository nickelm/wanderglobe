/**
 * The fields' boundaries on the way to them (render/world/fields/): every stretch of a hedge stands
 * from the far strip's range to the walker's feet, whatever the ground's height over the sea and
 * however far its field's site lies from it. The layer itself over made ground, no GPU: what the
 * vertex stage keeps is read back from the pools.
 */
import { InstancedBufferGeometry } from 'three/webgpu';
import type { InterleavedBufferAttribute, Mesh, Vector4 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKeyString, TILE_STRIDE } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { BOUNDARY_MODELS, FAR_MODELS } from '../src/render/world/fields/boundaryChunks';
import { FieldBoundaryLayer } from '../src/render/world/fields/boundaryLayer';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { Biome } from '../src/world/biomes';
import { BoundaryStyle, FieldSystem } from '../src/world/farmland';
import type { BoundaryContext } from '../src/world/farmland';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { at, R } from './madeWorld';

/** Hedged fields all round. */
const farmland: BoundaryContext = {
  radius: R,
  fieldSeed: 77,
  settlements: {
    points: Float64Array.from([at(0, 0).x, at(0, 0).y, at(0, 0).z]),
    population: Float32Array.from([900]),
    system: Uint8Array.from([FieldSystem.Enclosed]),
  },
  boundary: Uint8Array.from([BoundaryStyle.Hedge]),
  biome: () => Biome.TemperateGrassland,
  habitability: () => 1,
  ground: () => 10,
  settlementsNear: () => [0],
  linesNear: () => [],
};

/** A layer over a plain `height` m over the sea; `frames` walks it to a place and lets it settle. */
function layerAt(height: number) {
  const tiles = new Map<string, TileData>();
  const made = (key: TileKey): TileData => {
    const k = tileKeyString(key);
    let t = tiles.get(k);
    if (!t) {
      const n = TILE_STRIDE * TILE_STRIDE;
      t = {
        key,
        height: new Float32Array(n).fill(height),
        material: new Uint32Array(n).fill(Biome.TemperateGrassland),
        lake: new Float32Array(n).fill(NO_LAKE),
        minHeight: height,
        maxHeight: height,
      };
      tiles.set(k, t);
    }
    return t;
  };
  const terrain = {
    currentWorld: { radius: R, farmland },
    meshOptions: () => ({
      radius: R,
      reliefScale: 0.157,
      mode: 'biome',
      detail: new Noise3(rng(1, 'test-detail')),
    }),
    dataTile: made,
    requestDataTile: () => undefined,
    displayHeightAt: () => height,
    exaggerationUniform: { value: 1 },
  };
  const layer = new FieldBoundaryLayer(
    terrain as unknown as TerrainRenderer,
    new PlanetLighting(R),
  );
  layer.buildBudgetMs = 1e9;
  const eyeAt = (x: number, y: number) => at(x, y).scale(R + height + 1.7);
  const frames = (x: number, y: number, n = 1) => {
    for (let i = 0; i < n; i++) layer.update(eyeAt(x, y), 1.7);
    return eyeAt(x, y);
  };
  /** The middles of the instances the vertex stage keeps for an eye, with the line's span. */
  const kept = (eye: Vec3d) => {
    const inner = layer as unknown as { offsets: { array: Vector4[] } };
    const out = { near: [] as Piece[], far: [] as Piece[] };
    layer.group.children.forEach((mesh, model) => {
      const g = (mesh as Mesh).geometry as InstancedBufferGeometry;
      const a = (g.getAttribute('iA') as unknown as InterleavedBufferAttribute).data;
      if (model > 5) return;
      for (let i = 0; i < g.instanceCount; i++) {
        const d = a.array.subarray(i * a.stride, (i + 1) * a.stride);
        if (d[9] === 0) continue;
        const o = inner.offsets.array[d[17]!]!;
        const A = new Vec3d(d[0]! + o.x, d[1]! + o.y, d[2]! + o.z);
        const B = new Vec3d(d[3]! + o.x, d[4]! + o.y, d[5]! + o.z);
        const mid = A.clone().add(B).scale(0.5);
        const dist = mid.length();
        const far = FAR_MODELS.has(model);
        const from = layer.nearRange - o.w;
        if (far ? dist < from || dist >= layer.range : dist >= layer.nearRange) continue;
        out[far ? 'far' : 'near'].push({ a: A.add(eye), b: B.add(eye) });
      }
    });
    return out;
  };
  return { layer, frames, kept };
}
interface Piece {
  a: Vec3d;
  b: Vec3d;
}

/** Every 3 m stretch the built chunks hold, or every far block, whether it is up or not. */
function stretches(
  layer: FieldBoundaryLayer,
  form: (typeof BOUNDARY_MODELS)[number] = 'field-hedge',
): Piece[] {
  const { chunks } = layer as unknown as {
    chunks: Map<string, { chunk: { origin: Vec3d; data: Float32Array[]; counts: number[] } }>;
  };
  const hedge = BOUNDARY_MODELS.indexOf(form);
  return [...chunks.values()].flatMap(({ chunk: c }) =>
    Array.from({ length: c.counts[hedge]! }, (_, i) => {
      const p = (k: number) =>
        new Vec3d(...c.data[hedge]!.subarray(i * 18 + k, i * 18 + k + 3)).add(c.origin);
      return { a: p(0), b: p(3) };
    }),
  );
}

/** The stretches no kept piece covers at their middle (within a meter), by distance from the eye. */
function holes(all: Piece[], kept: { near: Piece[]; far: Piece[] }, eye: Vec3d, range: number) {
  const cell = (p: Vec3d) =>
    `${Math.floor(p.x / 20)},${Math.floor(p.y / 20)},${Math.floor(p.z / 20)}`;
  const grid = new Map<string, Piece[]>();
  for (const p of [...kept.near, ...kept.far]) {
    const m = p.a.clone().add(p.b).scale(0.5);
    const list = grid.get(cell(m));
    if (list) list.push(p);
    else grid.set(cell(m), [p]);
  }
  const out: number[] = [];
  const q = new Vec3d();
  for (const s of all) {
    const m = s.a.clone().add(s.b).scale(0.5);
    const d = m.distanceTo(eye);
    if (d > range) continue;
    let covered = false;
    for (let k = 0; k < 27 && !covered; k++) {
      q.set((k % 3) - 1, (Math.floor(k / 3) % 3) - 1, Math.floor(k / 9) - 1)
        .scale(20)
        .add(m);
      for (const p of grid.get(cell(q)) ?? []) {
        const ab = p.b.clone().sub(p.a);
        const t = Math.min(1, Math.max(0, m.clone().sub(p.a).dot(ab) / ab.dot(ab)));
        if (p.a.clone().addScaled(ab, t).distanceTo(m) < 1) covered = true;
      }
    }
    if (!covered) out.push(d);
  }
  return out;
}

describe('the hedges on the way to them', () => {
  for (const height of [20, 450, 700])
    it(`stand all the way from 1,300 m to the feet, ${height} m over the sea`, () => {
      const { layer, frames, kept } = layerAt(height);
      let looked = 0;
      for (let y = -1300; y <= 0; y += 130) {
        // A walker's pace would leave the uploads hundreds of frames a step.
        const eye = frames(0, y, 120);
        expect(layer.stats.pending).toBe(0);
        const all = stretches(layer);
        looked += all.length;
        const gone = holes(all, kept(eye), eye, 1300);
        expect(`${y} m: ${gone.length} gone`).toBe(`${y} m: 0 gone`);
      }
      expect(looked).toBeGreaterThan(50_000);
      layer.dispose();
    });

  it('have the same gaps in the far strip as near', () => {
    const { layer, frames } = layerAt(50);
    frames(0, 0);
    const length = (l: Piece[]) => l.reduce((sum, p) => sum + p.a.distanceTo(p.b), 0);
    const near = length(stretches(layer));
    expect(near).toBeGreaterThan(20_000);
    // A hedge runs straight along a field's edge: the blocks are as long as what they stand for.
    expect(length(stretches(layer, 'field-hedge-far')) / near).toBeCloseTo(1, 3);
    layer.dispose();
  });

  it('have the far strip for what is not up yet, and the new pieces at once in place of old', () => {
    const { layer, frames, kept } = layerAt(50);
    layer.uploadMs = 0;
    // The first frame has built all and may upload one square.
    let eye = frames(0, 0);
    expect(layer.stats.pending).toBeGreaterThan(0);
    expect(holes(stretches(layer), kept(eye), eye, 1300).length).toBe(0);
    eye = frames(0, 0, 400);
    expect(layer.stats.pending).toBe(0);
    const before = kept(eye);
    expect(before.far.filter((p) => p.a.distanceTo(eye) < 400)).toEqual([]);
    // A path laid near renews every chunk it touches: in the frame that has the new, all stand.
    layer.dropNear({ touches: () => true } as never);
    eye = frames(0, 0);
    const after = kept(eye);
    expect(after.near.length).toBe(before.near.length);
    expect(after.far.length).toBe(before.far.length);
    layer.dispose();
  });
});
