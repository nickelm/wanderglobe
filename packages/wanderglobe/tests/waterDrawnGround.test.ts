import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileSampleDirection, tileSampleIndex, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { bicubicMapSampler } from '../src/world/water/ground';
import { DRAWN_GROUND, drawnGround, planGround } from '../src/world/water/drawnGround';
import type { BareTile, BareTiles } from '../src/world/water/drawnGround';

const N = 32;
const PER = 1 << DRAWN_GROUND.level;
const TEXELS = TILE_TEXELS * PER;

/** Hills over the whole globe, smooth across the faces' edges. */
const hills = (d: Readonly<Vec3d>) =>
  400 + 90 * Math.sin(9 * d.x + 2) * Math.cos(7 * d.y) + 60 * Math.sin(11 * d.z);

/** A synthesizer that gives `f` at each sample, and remembers what it was asked for. */
class Fake implements BareTiles {
  readonly asked: TileKey[] = [];
  readonly batches: number[] = [];
  bare(keys: readonly TileKey[]): Promise<BareTile[]> {
    this.batches.push(keys.length);
    this.asked.push(...keys);
    const d = new Vec3d();
    return Promise.resolve(
      keys.map((key) => {
        const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
        for (let y = 0; y <= TILE_TEXELS; y++)
          for (let x = 0; x <= TILE_TEXELS; x++)
            height[tileSampleIndex(x, y)] = hills(tileSampleDirection(key, x, y, d));
        return { key, height };
      }),
    );
  }
}

/** Land (10 m) on faces 0 and 4 only, sea elsewhere. */
const globe = (() => {
  const h = new Float32Array(6 * N * N).fill(-50);
  h.fill(10, 0, N * N);
  h.fill(10, 4 * N * N, 5 * N * N);
  return h;
})();
const source = new Fake();
const made = drawnGround(source, globe, N);

describe('the drawn ground', () => {
  it('is generated in batches for the tiles with land alone', async () => {
    const { tiles } = await made;
    expect(source.asked).toHaveLength(2 * PER * PER);
    expect(Math.max(...source.batches)).toBeLessThanOrEqual(DRAWN_GROUND.batch);
    expect(source.asked.every((k) => k.level === DRAWN_GROUND.level)).toBe(true);
    tiles.forEach((t, i) => {
      const face = Math.floor(i / (PER * PER));
      expect(t !== null).toBe(face === 0 || face === 4);
    });
  });

  it('fails where the GPU raised an error meanwhile, though the heights came', async () => {
    const failing = new (class extends Fake {
      readonly gpu = {
        errors: ['an older one'],
        mark() {
          return this.errors.length;
        },
        async check(since: number, what: string) {
          if (this.errors.length > since) throw new Error(`${what}: ${this.errors[since]}`);
        },
      };
      override bare(keys: readonly TileKey[]) {
        if (this.batches.length === 3) this.gpu.errors.push('out of memory');
        return super.bare(keys);
      }
    })();
    await expect(drawnGround(failing, globe, N)).rejects.toThrow('out of memory');
  });

  it("gives the tiles' own values at the texels' centers", async () => {
    const drawn = await made;
    const read = drawn.sampler(() => -999);
    const d = new Vec3d();
    for (const face of [0, 4] as CubeFace[])
      for (let k = 0; k < 400; k++) {
        const i = 2 + ((k * 7919) % (TEXELS - 4));
        const j = 2 + ((k * 104_729) % (TEXELS - 4));
        cubeFaceUvToDirection(face, (i + 0.5) / TEXELS, (j + 0.5) / TEXELS, d);
        const [x, y] = [Math.floor(i / TILE_TEXELS), Math.floor(j / TILE_TEXELS)];
        const t = drawn.tiles[(face * PER + y) * PER + x]!;
        const own = t[(j % TILE_TEXELS) * TILE_TEXELS + (i % TILE_TEXELS)]! * DRAWN_GROUND.unit;
        expect(read(d)).toBeCloseTo(own, 5);
        // The mean of a texel's corners, rounded to the stored unit.
        expect(Math.abs(own - hills(d))).toBeLessThan(0.5 * DRAWN_GROUND.unit + 0.1);
      }
  });

  it('falls back to the global ground where no tile is kept', async () => {
    const read = planGround(globe, N, await made);
    const global = bicubicMapSampler(globe, N);
    const d = new Vec3d();
    for (const face of [1, 3] as CubeFace[])
      for (let k = 0; k < 50; k++) {
        cubeFaceUvToDirection(face, 0.3 + 0.008 * k, 0.6 - 0.005 * k, d);
        expect(read(d)).toBeCloseTo(global(d), 3);
      }
    cubeFaceUvToDirection(0, 0.4, 0.4, d);
    expect(planGround(globe, N, null)(d)).toBe(global(d));
    expect(Math.abs(read(d) - hills(d))).toBeLessThan(0.3);
  });

  it('runs on smoothly over the edge of two faces', async () => {
    const read = (await made).sampler(() => -999);
    const d = new Vec3d();
    const step = 0.05 / TEXELS;
    // Faces 0 (+X) and 4 (+Z) meet in the plane x = z.
    let most = 0;
    for (let k = 0; k < 60; k++) {
      const y = -0.6 + 0.02 * k;
      let last = NaN;
      for (let i = -40; i <= 40; i++) {
        const a = Math.PI / 4 + i * step;
        d.set(Math.sin(a), y, Math.cos(a)).normalize();
        const h = read(d);
        expect(Math.abs(h - hills(d))).toBeLessThan(0.5);
        if (i > -40) most = Math.max(most, Math.abs(h - last));
        last = h;
      }
    }
    // A twentieth of a texel on the steepest hill, and the rounding of the stored heights.
    expect(most).toBeLessThan(0.3);
  });
});
