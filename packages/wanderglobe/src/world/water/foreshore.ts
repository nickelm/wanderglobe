/**
 * The ground between the tides. On a gentle, sheltered coast the sea spreads what it carries over
 * the shore, and the ground between low water and high lies as a flat of sand or mud at a slope of
 * 1:40 to 1:150, the wider the larger the tide and the smaller the waves. Steep and rocky coasts
 * keep their profile.
 *
 * The flat is a map of the height alone (`foreshoreHeight`), applied to the coast's ground before
 * anything a river builds or cuts: heights within half the tidal range of the sea are drawn toward
 * it, and the ground beyond makes up for it with a steeper slope. The map rises with the height,
 * leaves its sign and so the shoreline, and is the identity far from the sea's level.
 *
 * The kernel reads the tide from free bits of the global cells' material words: the range in bits
 * 8 to 15 (`FORESHORE.unit` m), how gentle the flat lies in bits 20 to 23.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { CubeGrid } from '../../core/cubeGrid';
import { Vec3d } from '../../core/vec3d';
import type { Coast } from './coast';
import { smoothstep } from './hydraulics';

export const FORESHORE = {
  /** Global cells per side of a cell of the tide's and the waves' field. */
  block: 4,
  /** Meters of tidal range per step of the packed word. */
  unit: 9 / 255,
  /** The flat's run over its rise, on a coast of waves and on one of tides. */
  run: [40, 150] as [number, number],
  /** Tidal range over wave height, from where the waves shape the shore to where the tide does. */
  tideOverWaves: [0.7, 3.5] as [number, number],
  /** Waves (m) every coast has at least. */
  leastWaves: 0.35,
  /** The most the ground is flattened, and where it is back at its height, over the flat's top. */
  least: 0.2,
  back: 2.6,
  /** Rise (m) of the land over 1.5 km from where the coast is too steep to where it has no flat. */
  relief: [40, 90] as [number, number],
  /** The same for a headland. */
  headland: [8, 30] as [number, number],
  /** The coast's own slope with its noise, as a multiple of the global grid's. */
  slope: 1.7,
};

/** The height `h` (m) of the ground with a flat over the tidal range `range`, `k` times as steep. */
export function foreshoreHeight(h: number, range: number, k: number): number {
  const top = (0.5 * range) / k;
  return h * (k + (1 - k) * smoothstep(top, FORESHORE.back * top, Math.abs(h)));
}

/** `foreshoreHeight` and how steep the flat is, for the tile kernel. */
export function foreshoreWgsl(f: (x: number) => string): string {
  const t = FORESHORE;
  return /* wgsl */ `
// The tidal range (m) and how gentle the flat lies (0..1) at d, from the global cells round it.
fn tideAt(d: vec3f) -> vec2f {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let fi = uv.x * f32(N) - 0.5;
  let fj = uv.y * f32(N) - 0.5;
  let i0 = i32(floor(fi));
  let j0 = i32(floor(fj));
  var t = array<vec2f, 4>();
  for (var q = 0; q < 4; q++) {
    let m = matWord(wrapCellSafe(face, i0 + (q & 1), j0 + (q >> 1u)), 0);
    t[q] = vec2f(f32((m >> 8u) & 0xffu) * ${f(t.unit)}, f32((m >> 20u) & 15u) / 15.0);
  }
  return mix(mix(t[0], t[1], fract(fi)), mix(t[2], t[3], fract(fi)), fract(fj));
}

// How steep the flat is to the ground it lies on, whose slope is s: 1 leaves the ground.
fn foreshoreSlope(tide: vec2f, s: f32) -> f32 {
  let run = mix(${f(t.run[0])}, ${f(t.run[1])}, tide.y);
  return clamp(1.0 / max(run * s, 1e-6), ${f(t.least)}, 1.0);
}

fn foreshoreHeight(h: f32, range: f32, k: f32) -> f32 {
  let top = 0.5 * range / k;
  return h * mix(k, 1.0, smoothstep(top, ${f(t.back)} * top, abs(h)));
}
`;
}

/** The global cells' tide bits (`n` a face), from the sea's height field. */
export function tideWords(coast: Coast, height: Float32Array, n: number): Uint32Array {
  const t = FORESHORE;
  const m = Math.max(2, Math.ceil(n / t.block));
  const grid = new CubeGrid(m);
  const count = grid.cellCount;
  const range = new Float32Array(count);
  let gentle = new Float32Array(count).fill(-1);
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const sea = (d: Readonly<Vec3d>): number => {
    directionToCubeFace(d, uv);
    const i = Math.min(n - 1, Math.floor(uv.u * n));
    const j = Math.min(n - 1, Math.floor(uv.v * n));
    return height[(uv.face * n + j) * n + i]!;
  };
  const d = new Vec3d();
  for (let c = 0; c < count; c++) {
    const face = Math.floor(c / (m * m)) as CubeFace;
    const i = c % m;
    const j = Math.floor(c / m) % m;
    cubeFaceUvToDirection(face, (i + 0.5) / m, (j + 0.5) / m, d);
    range[c] = coast.tidalRange(d);
    let wet = false;
    let dry = false;
    const i1 = Math.min(n - 1, Math.ceil(((i + 1) * n) / m));
    const j1 = Math.min(n - 1, Math.ceil(((j + 1) * n) / m));
    for (let y = Math.floor((j * n) / m); y <= j1; y++)
      for (let x = Math.floor((i * n) / m); x <= i1; x++) {
        const h = height[(face * n + y) * n + x]!;
        if (h > 0) dry = true;
        else wet = true;
      }
    if (!wet || !dry) continue;
    const waves = Math.max(t.leastWaves, coast.waveHeight(d, sea));
    gentle[c] = smoothstep(t.tideOverWaves[0], t.tideOverWaves[1], range[c]! / waves);
  }
  // Land and sea by the coast take its value.
  for (let round = 0; round < 3; round++) {
    const next = Float32Array.from(gentle);
    for (let c = 0; c < count; c++) {
      if (gentle[c]! >= 0) continue;
      let s = 0;
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const g = gentle[grid.neighbors4[4 * c + k]!]!;
        if (g < 0) continue;
        s += g;
        w++;
      }
      if (w > 0) next[c] = s / w;
    }
    gentle = next;
  }
  const out = new Uint32Array(6 * n * n);
  const at = new Int32Array(n);
  const part = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = Math.min(m - 1, Math.max(0, ((i + 0.5) * m) / n - 0.5));
    at[i] = Math.min(m - 2, Math.floor(x));
    part[i] = x - at[i]!;
  }
  const read = (v: Float32Array, a: number, fx: number, fy: number): number => {
    const lo = Math.max(0, v[a]!) * (1 - fx) + Math.max(0, v[a + 1]!) * fx;
    const hi = Math.max(0, v[a + m]!) * (1 - fx) + Math.max(0, v[a + m + 1]!) * fx;
    return lo + (hi - lo) * fy;
  };
  for (let face = 0, c = 0; face < 6; face++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++, c++) {
        const a = (face * m + at[j]!) * m + at[i]!;
        const r = Math.min(255, Math.round(read(range, a, part[i]!, part[j]!) / t.unit));
        const g = Math.round(15 * read(gentle, a, part[i]!, part[j]!));
        out[c] = (r << 8) | (g << 20);
      }
  return out;
}
