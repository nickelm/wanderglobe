/**
 * Organic cover edges below the finest bake (WP-2.44, D-245). The level-6 data holds a material
 * per sample, 48 m apart, and the tiles of levels 7 to 12 took each vertex's from the nearest
 * sample, so a cover's edge (sand on a beach, a biome's open ground, the farmable land) ran
 * along the samples' squares: straight lines and right angles 48 m long, drawn sharp by the
 * finer levels' vertices. Here the vertex's position in the data's samples is warped by value
 * noise of three octaves (cells of 384, 96 and 24 m, up to 0.6, 0.5 and 0.35 of a sample)
 * before the nearest sample is taken, so the edges wander through the squares.
 *
 * - **The same at every level.** The warp is a function of the vertex's place on its face (its
 *   sample index at level 12), so a vertex shared by two levels takes the same material: a split
 *   moves no edge.
 * - **The same on the CPU and the GPU.** All in integers (positions in 1/256 of a sample, noise
 *   in 1/256, smoothstep weights in 1/4096, a 32-bit integer hash), so the detail kernel and
 *   `buildTileMesh` agree to the bit (tests/gpu/detailKernel.test.ts).
 * - **No seam at a face's edge.** The warp fades to nothing over the last `FACE_FADE` level-12
 *   samples of a face, where the two faces' coordinates part.
 * - **Inside the data.** At most `WARP_MAX` of a sample, so the warped sample stays inside the
 *   tile's border of two.
 *
 * Only what the material decides moves: the open ground's color, the landform masks and the
 * farmable land. The forest's density keeps the nearest sample, as the trees read it.
 */

/** The level whose sample index addresses the warp (the deepest). */
export const WARP_LEVEL = 12;
/** The data level the materials come from. */
export const WARP_DATA_LEVEL = 6;
/** Octaves: cell (level-12 samples, a power of two) and amplitude (1/256 of a level-6 sample). */
export const WARP_OCTAVES = [
  { cell: 512, amp: 154 },
  { cell: 128, amp: 128 },
  { cell: 32, amp: 90 },
] as const;
/** The largest warp (level-6 samples). */
export const WARP_MAX = WARP_OCTAVES.reduce((s, o) => s + o.amp, 0) / 256;
/** The warp fades out over this many level-12 samples at a face's edge. */
export const FACE_FADE = 512;
const WARP_SEED = 0x5eed2440;

/** lowbias32 (Chris Wellons), as the WGSL below. */
function hash32(x: number): number {
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** The lattice value −256..255 at cell (cx, cy) of octave `o`, component `k`, face `face`. */
function lattice(face: number, o: number, k: number, cx: number, cy: number): number {
  const h = hash32(
    (Math.imul(cx, 0x9e3779b1) ^
      Math.imul(cy, 0x85ebca77) ^
      Math.imul(face * 8 + o * 2 + k + 1, 0xc2b2ae3d) ^
      WARP_SEED) >>>
      0,
  );
  return (h & 511) - 256;
}

/** Smoothstep of t/4096 in 1/4096. */
const smooth12 = (t: number) => (((t * t) >> 12) * (3 * 4096 - 2 * t)) >> 12;

/** One octave's value noise −256..255 at level-12 sample (gx, gy). */
function octave(face: number, o: number, k: number, gx: number, gy: number): number {
  const { cell } = WARP_OCTAVES[o]!;
  const shift = Math.log2(cell);
  const cx = gx >> shift;
  const cy = gy >> shift;
  const sx = smooth12(((gx & (cell - 1)) << 12) >> shift);
  const sy = smooth12(((gy & (cell - 1)) << 12) >> shift);
  const a =
    (lattice(face, o, k, cx, cy) * (4096 - sx) + lattice(face, o, k, cx + 1, cy) * sx) >> 12;
  const b =
    (lattice(face, o, k, cx, cy + 1) * (4096 - sx) + lattice(face, o, k, cx + 1, cy + 1) * sx) >>
    12;
  return (a * (4096 - sy) + b * sy) >> 12;
}

/**
 * The warp (1/256 of a level-6 sample) along the face's u (`k` 0) or v (1) at the vertex whose
 * level-12 sample index on face `face` is (gx, gy).
 */
export function organicWarp(face: number, gx: number, gy: number, k: number): number {
  const n = 256 << WARP_LEVEL;
  const edge = Math.min(gx, gy, n - gx, n - gy, FACE_FADE);
  if (edge <= 0) return 0;
  let w = 0;
  for (let o = 0; o < WARP_OCTAVES.length; o++)
    w += (octave(face, o, k, gx, gy) * WARP_OCTAVES[o]!.amp) >> 8;
  return (w * edge) >> 9;
}

/**
 * The data sample (x, y) whose material a vertex of tile level `level` takes: the nearest to
 * its data coordinates (fx, fy) (level-6 samples, multiples of 1/256), warped from level 7 on.
 * (gx, gy) is the vertex's sample index at its own level.
 */
export function organicSample(
  face: number,
  level: number,
  gx: number,
  gy: number,
  fx: number,
  fy: number,
): [number, number] {
  const x = Math.round(fx * 256);
  const y = Math.round(fy * 256);
  if (level <= WARP_DATA_LEVEL || level > WARP_LEVEL) return [(x + 128) >> 8, (y + 128) >> 8];
  const s = WARP_LEVEL - level;
  const wx = organicWarp(face, gx << s, gy << s, 0);
  const wy = organicWarp(face, gx << s, gy << s, 1);
  return [(x + wx + 128) >> 8, (y + wy + 128) >> 8];
}

/** The same in WGSL: `organicSample(face, level, gx, gy, xy) -> vec2i`. */
export const ORGANIC_EDGE_WGSL = /* wgsl */ `
fn organicHash(v: u32) -> u32 {
  var x = v;
  x = x ^ (x >> 16u);
  x = x * 0x7feb352du;
  x = x ^ (x >> 15u);
  x = x * 0x846ca68bu;
  return x ^ (x >> 16u);
}
fn organicLattice(face: i32, o: i32, k: i32, cx: i32, cy: i32) -> i32 {
  let h = organicHash((u32(cx) * 0x9e3779b1u) ^ (u32(cy) * 0x85ebca77u)
    ^ (u32(face * 8 + o * 2 + k + 1) * 0xc2b2ae3du) ^ ${WARP_SEED}u);
  return i32(h & 511u) - 256;
}
fn organicSmooth(t: i32) -> i32 { return (((t * t) >> 12u) * (3 * 4096 - 2 * t)) >> 12u; }
fn organicOctave(face: i32, o: i32, k: i32, gx: i32, gy: i32, shift: u32) -> i32 {
  let cell = 1 << shift;
  let cx = gx >> shift;
  let cy = gy >> shift;
  let sx = organicSmooth(((gx & (cell - 1)) << 12u) >> shift);
  let sy = organicSmooth(((gy & (cell - 1)) << 12u) >> shift);
  let a = (organicLattice(face, o, k, cx, cy) * (4096 - sx) + organicLattice(face, o, k, cx + 1, cy) * sx) >> 12u;
  let b = (organicLattice(face, o, k, cx, cy + 1) * (4096 - sx) + organicLattice(face, o, k, cx + 1, cy + 1) * sx) >> 12u;
  return (a * (4096 - sy) + b * sy) >> 12u;
}
fn organicWarp(face: i32, gx: i32, gy: i32, k: i32) -> i32 {
  let n = 256 << ${WARP_LEVEL}u;
  let edge = min(min(min(gx, gy), min(n - gx, n - gy)), ${FACE_FADE});
  if (edge <= 0) { return 0; }
  var w = 0;
${WARP_OCTAVES.map(
  (o, k) =>
    `  w += (organicOctave(face, ${k}, k, gx, gy, ${Math.log2(o.cell)}u) * ${o.amp}) >> 8u;`,
).join('\n')}
  return (w * edge) >> 9u;
}
fn organicSample(face: i32, level: i32, gx: i32, gy: i32, xy: vec2f) -> vec2i {
  let x = i32(round(xy.x * 256.0));
  let y = i32(round(xy.y * 256.0));
  if (level <= ${WARP_DATA_LEVEL} || level > ${WARP_LEVEL}) { return vec2i((x + 128) >> 8u, (y + 128) >> 8u); }
  let s = u32(${WARP_LEVEL} - level);
  let wx = organicWarp(face, gx << s, gy << s, 0);
  let wy = organicWarp(face, gx << s, gy << s, 1);
  return vec2i((x + wx + 128) >> 8u, (y + wy + 128) >> 8u);
}
`;
