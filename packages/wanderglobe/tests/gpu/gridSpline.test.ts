/**
 * The tile kernel over a made-up global grid with great steps (WP-2.167): it reads the grid as the
 * CPU's twin does, and no straight cut stands on the lines through the cells' centers.
 */
import { describe, expect, it } from 'vitest';
import {
  tileKey,
  tileSampleDirection,
  tileSampleIndex,
  TILE_SAMPLES,
  TILE_TEXELS,
} from '../../src/core/tiles';
import { Biome } from '../../src/world/biomes';
import { GlobalGrid } from '../../src/world/gpu/globalGrid';
import { prepareExact } from '../../src/world/gpu/exact/exactKernel';
import { LAKE_SHARE_WGSL, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { RiverIndex } from '../../src/world/riverIndex';
import { splineMapSampler } from '../../src/world/water/ground';
import { ESCARPMENT, escarpmentGrid } from './escarpment';
import { testGpu } from './device';

const gpu = await testGpu();
if (gpu) await prepareExact(gpu);
const N = ESCARPMENT.n;

/** A synthesizer over a made-up grid of heights, the grid's ground alone. */
function synthesizer(grid: GlobalGrid, height: Float32Array) {
  const { seed, radius, reliefScale } = DEFAULT_PLANET_PARAMS;
  const cells = height.length;
  grid.upload('height', height);
  grid.upload('uplift', new Float32Array(cells));
  return new TileSynthesizer(grid, {
    seed,
    reliefScale,
    radius,
    biome: new Uint8Array(cells).fill(Biome.TemperateGrassland),
    lakeDepth: new Float32Array(cells),
    height,
    forest: new Uint8Array(cells),
    treeline: new Float32Array(cells).fill(9000),
    index: new RiverIndex({ count: 0 } as ConstructorParameters<typeof RiverIndex>[0], {
      height,
      radius,
      assembled: {
        segments: { count: 0, data: new Float64Array(0) },
        lines: new Uint32Array(1),
        oxbows: new Uint32Array(1),
        deltas: new Float64Array(0),
      },
    }),
    tuning: {
      layeredRemap: 0,
      landformStamps: 0,
      microRelief: 0,
      hillRelief: 0,
      gullies: 0,
      alpineRelief: [0, 0],
      detailPlains: 0,
      detailPerUplift: 0,
      butteHeight: 0,
    },
  });
}

/** Level 3 over 64 cells a face: 32 samples a cell, the lines through the centers at every 16th. */
const PER = (TILE_TEXELS << 3) / N;
const KEYS = [0, 1, 2, 3, 4, 5].map((f) => tileKey(f as 0, 3, 2 + (f % 3), 3 + (f % 2)));

/** The greatest third difference (m) on the two gaps beside a line: a cut is a jump there. */
function kink(tiles: readonly { height: Float32Array }[]): number {
  let most = 0;
  for (const t of tiles) {
    const h = (x: number, y: number) => t.height[tileSampleIndex(x, y)]!;
    for (let y = 0; y < TILE_SAMPLES; y++)
      for (let x = PER / 2 - 1; x <= TILE_TEXELS - 2; x += PER)
        for (const k of [x, x + 1])
          most = Math.max(
            most,
            Math.abs(h(k + 2, y) - 3 * h(k + 1, y) + 3 * h(k, y) - h(k - 1, y)),
            Math.abs(h(y, k + 2) - 3 * h(y, k + 1) + 3 * h(y, k) - h(y, k - 1)),
          );
  }
  return most;
}

describe.skipIf(!gpu)('the tile kernel on the lines of the global grid (GPU)', () => {
  it('meets there beside great steps, and agrees with the CPU', async () => {
    const height = escarpmentGrid();
    const grid = new GlobalGrid(gpu!, N);
    const synth = synthesizer(grid, height);
    const twin = splineMapSampler(height, N);
    expect(PER).toBe(32);
    const tiles = await synth.generate(KEYS);
    expect(gpu!.errors).toEqual([]);
    let off = 0;
    let relief = 0;
    for (const t of tiles) {
      relief = Math.max(relief, t.maxHeight - t.minHeight);
      for (let y = 0; y < TILE_SAMPLES; y++)
        for (let x = 0; x < TILE_SAMPLES; x++) {
          const h = t.height[tileSampleIndex(x, y)]!;
          off = Math.max(off, Math.abs(h - twin(tileSampleDirection(t.key, x, y))));
        }
    }
    expect(relief).toBeGreaterThan(1500);
    expect(off).toBeLessThan(0.25);
    // Hundreds of meters with the clamp; now the spline's own bend.
    expect(kink(tiles)).toBeLessThan(0.02 * relief);
    synth.dispose();
    grid.dispose();
  });

  it('shares a lake out the same from both sides of a line, a diagonal lake too', async () => {
    // Every pattern of four cells, at 33 x 33 places of the patch between their centers.
    const side = 33;
    const out = gpu!.storage(16 * side * side * 4, 'test.share');
    gpu!.dispatch(
      gpu!.kernel(/* wgsl */ `
@group(0) @binding(0) var<storage, read_write> out: array<f32>;
${LAKE_SHARE_WGSL}
@compute @workgroup_size(${side}, 1, 1)
fn main(@builtin(global_invocation_id) g: vec3u) {
  let cell = vec4f((vec4u(g.z) >> vec4u(0u, 1u, 2u, 3u)) & vec4u(1u));
  let at = vec2f(g.xy) / ${side - 1}.0;
  out[(g.z * ${side}u + g.y) * ${side}u + g.x] = lakeShareOf(cell.x, cell.y, cell.z, cell.w, at.x, at.y);
}`),
      [out],
      [1, side, 16],
    );
    gpu!.flush();
    const got = new Float32Array(await gpu!.read(out));
    expect(gpu!.errors).toEqual([]);
    const at = (p: number, x: number, y: number) => got[(p * side + y) * side + x]!;
    for (let p = 0; p < 16; p++) {
      const [a, b, c, e] = [p & 1, (p >> 1) & 1, (p >> 2) & 1, (p >> 3) & 1];
      for (let k = 0; k < side; k++) {
        const t = k / (side - 1);
        // An edge has the share of its own two cells, whatever stands across from it.
        expect(at(p, k, 0)).toBeCloseTo(a * (1 - t) + b * t, 5);
        expect(at(p, k, side - 1)).toBeCloseTo(c * (1 - t) + e * t, 5);
        expect(at(p, 0, k)).toBeCloseTo(a * (1 - t) + c * t, 5);
        expect(at(p, side - 1, k)).toBeCloseTo(b * (1 - t) + e * t, 5);
      }
    }
    // Two lakes at a corner are one ribbon, and near as wide in its middle as the old bridge.
    for (let k = 0; k < side; k++) expect(at(9, k, k)).toBeCloseTo(1, 5);
    expect(at(9, 8, 24)).toBeGreaterThan(0.55);
  });
});
