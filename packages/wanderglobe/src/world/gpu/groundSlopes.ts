/**
 * How steep the ground lies round places: a game asks it once a world. It reads the ground before any
 * water, which an exact kernel makes, so the answer is the same on every GPU and whenever it is asked;
 * the banks of a stream and the big forms, which come later, are not in it.
 */
import { directionToCubeFace } from '../../core/coords';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileForDirection } from '../../core/tiles';
import type { Vec3d } from '../../core/vec3d';
import type { TileSynthesizer } from './tileSynth';

/** Texels of 48 m or so on the default planet. */
const LEVEL = 6;

/**
 * The mean slope (rise over run) within `within` m of each direction, no farther than its tile reaches.
 * In hundredths.
 */
export async function groundSlopes(
  synth: Pick<TileSynthesizer, 'bare'>,
  radius: number,
  places: readonly Readonly<Vec3d>[],
  within: number,
): Promise<number[]> {
  const tiles = await synth.bare(places.map((d) => tileForDirection(d, LEVEL)));
  const size = TILE_TEXELS << LEVEL;
  const m = ((Math.PI / 2) * radius) / size;
  const r = Math.round(within / m);
  return places.map((d, k) => {
    const { key, height } = tiles[k]!;
    const uv = directionToCubeFace(d);
    const cx = Math.floor(uv.u * size - key.x * TILE_TEXELS);
    const cy = Math.floor(uv.v * size - key.y * TILE_TEXELS);
    const at = (i: number, j: number): number =>
      height[(j + TILE_BORDER) * TILE_STRIDE + i + TILE_BORDER]!;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, cy - r); j <= Math.min(TILE_TEXELS - 1, cy + r); j++)
      for (let i = Math.max(0, cx - r); i <= Math.min(TILE_TEXELS - 1, cx + r); i++) {
        if ((i - cx) * (i - cx) + (j - cy) * (j - cy) > r * r) continue;
        const gx = (at(i + 1, j) - at(i, j)) / m;
        const gy = (at(i, j + 1) - at(i, j)) / m;
        sum += Math.sqrt(gx * gx + gy * gy);
        count++;
      }
    return Math.round((100 * sum) / count) / 100;
  });
}
