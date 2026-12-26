/**
 * The shape of the big forms (P-052, WP-2.155): a mesa, a butte or a fin as a height over its
 * cap's outline, one function for the CPU and the GPU.
 *
 * A form is a stack of nested surfaces, each a function of the distance `d` from the outline of
 * its cap (negative inside), and the form is the highest of them:
 *
 * - the **cap**, level with the beds, its rim rounded, on wide mesas with a thinner bed set back
 *   on top of it;
 * - the **upper wall**, 78 to 80 degrees, down to the bench;
 * - the **bench**, where a weaker bed lets the wall step out, wide in places and gone in others;
 * - the **lower wall** down to the contact with the soft rock;
 * - the **skirt**: the soft rock at the angle it holds, low ledges where its harder beds crop out,
 *   cones of rubble against the wall and gullies down it, easing into the plain.
 *
 * Walls and skirt are cut by noise read at the nearest point of the outline, so a joint runs
 * straight down the whole wall and a gully straight down the skirt. Altitudes follow the bed
 * plane, so the same beds crop out at the same level on every form of a country.
 *
 * **Two surfaces.** `formAt` is the drawn one. `coarseAt` lies under it everywhere, without the
 * noise and drawn in from the walls, and is what the level-6 data carries (D-964): the detail
 * kernel lifts the data's surface to the drawn one where a form stands (`withForms`), and what
 * plans over the data (the roads, the settlements) meets the form there.
 *
 * Coordinates are a data tile's samples, moved to meters by a fixed linear map at the form's
 * center, so every tile and both processors read the same shape. The arithmetic is + − × ÷ and
 * the square root alone.
 */

/** Tuning, chosen for look. Lengths in meters. */
export const FORM_SHAPE = {
  /** Over the ground, the forms blend in within this height. */
  blend: 8,
  /** Horizontal run per meter of rise: the upper wall, the lower wall. */
  upperRun: 0.18,
  lowerRun: 0.24,
  /** The skirt's fall per meter: under the wall, and out on the plain. */
  skirt: 0.7,
  apron: 0.05,
  /** The apron ends at this many times its length, then falls by the square over this (m). */
  apronLength: 2.4,
  dive: 1200,
  /** Buttresses of the wall with creases between them, and fine flutes: amplitude and cells. */
  flute: [22, 12, 2.4] as const,
  fluteCell: [105, 41, 16] as const,
  /** Joints: clefts this deep, along the zero lines of a noise of this cell, this share wide. */
  joint: 12,
  jointCell: 74,
  jointWidth: 0.24,
  /** The beds of the wall stand out and in: how far (m of height) and their spacing. */
  bed: 2,
  bedStep: 29,
  /** Cones of rubble against the wall: their height over the contact, more or less. */
  cone: [16, 24] as const,
  /** Gullies down the skirt: how far they cut in, the noise's cells. */
  gully: 17,
  gullyCell: [58, 23] as const,
  /** Ledges in the skirt: amplitude and spacing up the slope. */
  ledge: 3.2,
  ledgeStep: 58,
  /** Beds of uneven thickness: the ledges moved by this share of their spacing, over this (m). */
  ledgeWarp: 0.4,
  ledgeWarpStep: 113,
  /** The coarse surface: drawn in from the walls, its walls' rise per meter, its cap lowered. */
  inset: 60,
  coarseWall: 3,
  coarseCap: 25,
};
const S = FORM_SHAPE;

/** Words per form in a packed block, before the outlines. */
export const FORM_WORDS = 28;
/** Where a form's words are (see `packForms`). */
const W = {
  cx: 0,
  cy: 1,
  jxx: 2,
  jxy: 3,
  jyx: 4,
  jyy: 5,
  reach: 6,
  seed: 7,
  contact: 8,
  gx: 9,
  gy: 10,
  rim: 11,
  bench: 12,
  benchWidth: 13,
  flute: 14,
  count: 15,
  at: 16,
  tier: 17,
  setback: 18,
  round: 19,
  crest: 20,
  slope: 21,
  tail: 22,
  run: 23,
} as const;

/** A form as the shape reads it, on its cube face. */
export interface FormShape {
  /** The center in level-6 samples of the face (0 to 256 · 64). */
  u: number;
  v: number;
  /** Meters (x, y) per sample along u and along v: x = jxx·du + jxy·dv, y = jyx·du + jyy·dv. */
  jxx: number;
  jxy: number;
  jyx: number;
  jyy: number;
  /** Beyond this distance from the center (m) the form changes nothing. */
  reach: number;
  /** 0 to 2^24 − 1. */
  seed: number;
  /** The contact of the cap rock and the soft rock at the center (m), and its rise per meter. */
  contact: number;
  gx: number;
  gy: number;
  /** The rim's and the bench's height over the contact (m), and the bench's mean width (m). */
  rim: number;
  bench: number;
  benchWidth: number;
  /** The wall noise's share (1 on a wide form, less on a thin one). */
  flute: number;
  /** A thinner bed on the cap: its height (0 none) and how far it is set back (m). */
  tier: number;
  setback: number;
  /** The rim's rounding (m) and how much the crest rises and falls (m). */
  round: number;
  crest: number;
  /** The walls' run, times `FORM_SHAPE`'s: less on a spire, whose wall stands steeper. */
  run: number;
  /** The skirt keeps its slope this far out (m) and eases over this length (m). */
  slope: number;
  tail: number;
  /** The cap's outline, x and y in turn (m from the center), counterclockwise. */
  outline: Float32Array;
}

/**
 * Forms for the readers, relative to the data tile whose first sample is (`ox`, `oy`) of the
 * face: the count, `FORM_WORDS` each, then the outlines. Plain float32, so a tile's data carries
 * it between threads.
 */
export function packForms(forms: readonly FormShape[], ox: number, oy: number): Float32Array {
  const verts = forms.reduce((n, f) => n + f.outline.length, 0);
  const out = new Float32Array(1 + forms.length * FORM_WORDS + verts);
  out[0] = forms.length;
  let at = 1 + forms.length * FORM_WORDS;
  forms.forEach((f, k) => {
    const o = 1 + k * FORM_WORDS;
    out[o + W.cx] = f.u - ox;
    out[o + W.cy] = f.v - oy;
    out[o + W.jxx] = f.jxx;
    out[o + W.jxy] = f.jxy;
    out[o + W.jyx] = f.jyx;
    out[o + W.jyy] = f.jyy;
    out[o + W.reach] = f.reach;
    out[o + W.seed] = f.seed;
    out[o + W.contact] = f.contact;
    out[o + W.gx] = f.gx;
    out[o + W.gy] = f.gy;
    out[o + W.rim] = f.rim;
    out[o + W.bench] = f.bench;
    out[o + W.benchWidth] = f.benchWidth;
    out[o + W.flute] = f.flute;
    out[o + W.count] = f.outline.length / 2;
    out[o + W.at] = at;
    out[o + W.tier] = f.tier;
    out[o + W.setback] = f.setback;
    out[o + W.round] = f.round;
    out[o + W.crest] = f.crest;
    out[o + W.slope] = f.slope;
    out[o + W.tail] = f.tail;
    out[o + W.run] = f.run;
    out.set(f.outline, at);
    at += f.outline.length;
  });
  return out;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const step3 = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
function corner(x: number, y: number, seed: number, dx: number, dy: number): number {
  const h = hash(x, y, seed) & 7;
  const a = h & 1 ? -1 : 1;
  const b = h & 2 ? -1 : 1;
  return h & 4 ? a * dx + b * dy : 1.4 * (h & 2 ? a * dy : a * dx);
}
/** Gradient noise over the plane, about −1 to 1. */
function noise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const dx = x - x0;
  const dy = y - y0;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10);
  const v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  const a = corner(x0, y0, seed, dx, dy);
  const b = corner(x0 + 1, y0, seed, dx - 1, dy);
  const c = corner(x0, y0 + 1, seed, dx, dy - 1);
  const d = corner(x0 + 1, y0 + 1, seed, dx - 1, dy - 1);
  const p = a + (b - a) * u;
  return 1.2 * (p + (c + (d - c) * u - p) * v);
}
/** A smooth wave of period 1, −1 to 1. */
function wave(x: number): number {
  const t = 2 * (x - Math.floor(x)) - 1;
  return 4 * t * (1 - Math.abs(t));
}

/** The distance to the outline (m, negative inside) and the point of it the noise is read at. */
const near = { d: 0, x: 0, y: 0 };
function outline(w: Float32Array, o: number, x: number, y: number): void {
  const n = w[o + W.count]!;
  const at = w[o + W.at]!;
  let best = 1e20;
  let inside = false;
  let sw = 0;
  let sx = 0;
  let sy = 0;
  let ax = w[at + 2 * n - 2]!;
  let ay = w[at + 2 * n - 1]!;
  for (let k = 0; k < n; k++) {
    const bx = w[at + 2 * k]!;
    const by = w[at + 2 * k + 1]!;
    const ex = bx - ax;
    const ey = by - ay;
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
    const qx = ax + ex * t;
    const qy = ay + ey * t;
    const d2 = (x - qx) * (x - qx) + (y - qy) * (y - qy);
    best = Math.min(best, d2);
    // Weights that fall fast with the distance: the nearest point, but continuous where two
    // edges are as near.
    const r = 1 / (d2 + 1);
    const wt = r * r * r;
    sw += wt;
    sx += wt * (qx - x);
    sy += wt * (qy - y);
    if (ay > y !== by > y && x < (ex * (y - ay)) / ey + ax) inside = !inside;
    ax = bx;
    ay = by;
  }
  near.d = inside ? -Math.sqrt(best) : Math.sqrt(best);
  near.x = x + 0.75 * (sx / sw);
  near.y = y + 0.75 * (sy / sw);
}

/** Under everything: no form here. */
const NONE = -1e6;

/** How far the skirt has fallen `x` m out from the foot of the wall. */
function fall(x: number, slope: number, tail: number): number {
  const t = x - slope;
  if (t <= 0) return S.skirt * x;
  // Past the apron it dives, so a form's reach ends a little way under the plain.
  const past = Math.max(0, t - S.apronLength * tail);
  return (
    S.skirt * slope +
    S.apron * t +
    ((S.skirt - S.apron) * tail * t) / (t + tail) +
    (past * past) / S.dive
  );
}
/** The least distance (m) from the wall's foot at which the skirt has fallen `drop` m. */
export function fallReach(drop: number, slope: number, tail: number): number {
  let x = 0;
  while (fall(x, slope, tail) < drop && x < 5000) x += 10;
  return x;
}

/** A wall's height with its beds standing out and in. */
const bedded = (z: number) => z + S.bed * wave(z / S.bedStep);

/** At most this much (m) the wall's noise draws the outline in or out, times the flute's share. */
const CUT = 0.3 * (S.flute[0] + S.flute[1]) + S.flute[2] + S.joint;
/** The drawn surface at most at the `near` found last (m over the plane of the beds' contact). */
function bound(w: Float32Array, o: number): number {
  const foot =
    near.d -
    CUT * w[o + W.flute]! -
    3.7 * w[o + W.benchWidth]! -
    w[o + W.bench]! * S.lowerRun -
    1.7 * S.gully;
  if (foot <= 0) return 1e6;
  return S.cone[0] + 1.3 * S.cone[1] + S.ledge - fall(foot, w[o + W.slope]!, w[o + W.tail]!);
}

/**
 * The drawn surface of the form at word `o` of `w`, at local meters (x, y) (m over the sea);
 * `NONE` where it stays under the ground `h` by more than the blend.
 */
function formAt(w: Float32Array, o: number, x: number, y: number, h: number): number {
  outline(w, o, x, y);
  const { d, x: mx, y: my } = near;
  const base = w[o + W.contact]! + w[o + W.gx]! * x + w[o + W.gy]! * y;
  if (bound(w, o) + base < h - S.blend) return NONE;
  const seed = w[o + W.seed]!;
  const flute = w[o + W.flute]!;
  const crease = (cell: number, k: number) => 0.3 - Math.abs(noise(mx / cell, my / cell, seed + k));
  const cut =
    S.flute[0] * crease(S.fluteCell[0], 0) +
    S.flute[1] * crease(S.fluteCell[1], 1) +
    S.flute[2] * noise(mx / S.fluteCell[2], my / S.fluteCell[2], seed + 2);
  const crack = Math.abs(noise(mx / S.jointCell, my / S.jointCell, seed + 3));
  const d1 = d + flute * (cut + S.joint * (1 - step3(0, S.jointWidth, crack)));
  // The skirt lies against the walls without their joints, which stay clefts in the rock.
  const d0 = d + flute * cut;
  // The cap and the upper wall.
  const round = w[o + W.round]!;
  const wide = noise(x / 170, y / 170, seed + 4);
  const rim = w[o + W.rim]! + w[o + W.crest]! * wide;
  const tier = w[o + W.tier]!;
  const upper = S.upperRun * w[o + W.run]!;
  const lower = S.lowerRun * w[o + W.run]!;
  let z = rim;
  if (d1 < 0) {
    const t = Math.max(0, 1 + d1 / round);
    z += -round * 0.5 * t * t;
    z += step3(0, 90, -d1) * (2 + 2.5 * wide + 1.6 * noise(x / 47, y / 47, seed + 5));
    if (tier > 0) {
      const back = d1 + w[o + W.setback]! * (1 + 0.6 * wide);
      z = Math.max(z, rim + Math.min(tier, -1.3 * back) + 1.5 * wide);
    }
  } else z = bedded(rim - round * 0.5 - d1 / upper);
  // The bench and the lower wall.
  const ledge = noise(mx / 150, my / 150, seed + 6);
  const step = w[o + W.benchWidth]! * Math.max(0, 1 + 2.2 * ledge);
  const d2 = d1 - step;
  const bench = w[o + W.bench]!;
  z = Math.max(z, d2 < 0 ? bench - 0.12 * Math.max(d2, -60) : bedded(bench - d2 / lower));
  // The skirt.
  const gully =
    noise(mx / S.gullyCell[0], my / S.gullyCell[0], seed + 7) +
    0.4 * noise(mx / S.gullyCell[1], my / S.gullyCell[1], seed + 8);
  const foot = d0 - step - bench * lower;
  const run = foot + S.gully * step3(-20, 90, foot) * gully;
  // The cones lie against the wall and are gone where the apron begins.
  const out = 1 - step3(0, w[o + W.slope]! + 0.5 * w[o + W.tail]!, foot);
  const cone = out * (S.cone[0] + S.cone[1] * noise(mx / 74, my / 74, seed + 9));
  let k = cone - Math.max(-24, fall(run, w[o + W.slope]!, w[o + W.tail]!));
  const bare = step3(-0.25, 0.3, noise(mx / 130, my / 130, seed + 10)) * step3(0, 40, foot);
  k +=
    bare *
    S.ledge *
    wave(k / S.ledgeStep + S.ledgeWarp * wave(k / S.ledgeWarpStep)) *
    step3(
      5,
      60,
      fall(run + 60, w[o + W.slope]!, w[o + W.tail]!) -
        fall(run - 60, w[o + W.slope]!, w[o + W.tail]!),
    );
  return Math.max(z, k) + base;
}

/** The coarse surface: under `formAt` everywhere, and smooth at the data's spacing. */
function coarseAt(w: Float32Array, o: number, x: number, y: number): number {
  outline(w, o, x, y);
  const d = near.d;
  const slope = w[o + W.slope]!;
  const tail = w[o + W.tail]!;
  const wall = Math.min(0, -S.coarseWall * (d + S.inset));
  const cap = w[o + W.rim]! - S.coarseCap - w[o + W.crest]! + wall;
  const foot = d + 32 - w[o + W.bench]! * S.lowerRun;
  const steep = fall(foot + 24, slope, tail) - fall(foot, slope, tail);
  const low = (S.cone[1] - S.cone[0]) * (1 - step3(0, slope + 0.5 * tail, foot));
  const skirt = -low - fall(foot, slope, tail) - 1.5 - 0.8 * steep;
  return (
    Math.max(cap, Math.min(skirt, 0)) + w[o + W.contact]! + w[o + W.gx]! * x + w[o + W.gy]! * y
  );
}

/** The higher of two grounds, blended within `FORM_SHAPE.blend` m; the ground itself below that. */
function over(h: number, z: number): number {
  const b = S.blend;
  const t = Math.max(0, b - Math.abs(h - z));
  return Math.max(h, z) + (t * t) / (4 * b);
}

/** The ground `h` at samples (fx, fy) of the data tile with its forms on it. */
export function withForms(w: Float32Array, h: number, fx: number, fy: number): number {
  return raise(w, h, fx, fy, false);
}
/** `withForms` with the coarse surface: what the level-6 data and the coarser carry. */
export function withCoarseForms(w: Float32Array, h: number, fx: number, fy: number): number {
  return raise(w, h, fx, fy, true);
}
function raise(w: Float32Array, h: number, fx: number, fy: number, coarse: boolean): number {
  const count = w[0]!;
  let out = h;
  for (let k = 0; k < count; k++) {
    const o = 1 + k * FORM_WORDS;
    const du = fx - w[o]!;
    const dv = fy - w[o + 1]!;
    const x = w[o + W.jxx]! * du + w[o + W.jxy]! * dv;
    const y = w[o + W.jyx]! * du + w[o + W.jyy]! * dv;
    const reach = w[o + W.reach]!;
    if (x * x + y * y >= reach * reach) continue;
    out = over(out, coarse ? coarseAt(w, o, x, y) : formAt(w, o, x, y, out));
  }
  return out;
}

/**
 * How much of the ground's own small relief (the render detail, the fine relief and its stamps)
 * is left at samples (fx, fy): none on a form, all of it off one. `h` is the ground with its
 * forms there.
 */
export function formsKeep(w: Float32Array, h: number, fx: number, fy: number): number {
  const count = w[0]!;
  let top = NONE;
  for (let k = 0; k < count; k++) {
    const o = 1 + k * FORM_WORDS;
    const du = fx - w[o]!;
    const dv = fy - w[o + 1]!;
    const x = w[o + W.jxx]! * du + w[o + W.jxy]! * dv;
    const y = w[o + W.jyx]! * du + w[o + W.jyy]! * dv;
    const reach = w[o + W.reach]!;
    if (x * x + y * y >= reach * reach) continue;
    top = Math.max(top, formAt(w, o, x, y, h));
  }
  return step3(0.5, S.blend, h - top);
}

/** The words of `w` whose forms can change samples x0..x1 by y0..y1 of its tile; null for none. */
export function formsWithin(
  w: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Float32Array | null {
  const kept: number[] = [];
  let verts = 0;
  for (let k = 0; k < w[0]!; k++) {
    const o = 1 + k * FORM_WORDS;
    const du = clamp(w[o]!, x0, x1) - w[o]!;
    const dv = clamp(w[o + 1]!, y0, y1) - w[o + 1]!;
    // The map is close to a rotation by its scale: the shorter of its two columns bounds it.
    const m2 =
      0.75 *
      Math.min(
        w[o + 2]! * w[o + 2]! + w[o + 4]! * w[o + 4]!,
        w[o + 3]! * w[o + 3]! + w[o + 5]! * w[o + 5]!,
      );
    const r = w[o + W.reach]!;
    if ((du * du + dv * dv) * m2 >= r * r) continue;
    kept.push(o);
    verts += 2 * w[o + W.count]!;
  }
  if (kept.length === 0) return null;
  const out = new Float32Array(1 + kept.length * FORM_WORDS + verts);
  out[0] = kept.length;
  let at = 1 + kept.length * FORM_WORDS;
  kept.forEach((o, k) => {
    const to = 1 + k * FORM_WORDS;
    out.set(w.subarray(o, o + FORM_WORDS), to);
    const n = 2 * w[o + W.count]!;
    out.set(w.subarray(w[o + W.at]!, w[o + W.at]! + n), at);
    out[to + W.at] = at;
    at += n;
  });
  return out;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * The same in WGSL. `read` is the host's function for the f32 at a word of the buffer that holds
 * the block; every function takes the block's first word `b`. `parts` picks the drawn surface,
 * the coarse one or both.
 */
export function formsWgsl(read: string, parts: 'drawn' | 'coarse'): string {
  const w = (k: keyof typeof W) => `${read}(o + ${W[k]}u)`;
  const n2 = (p: string, cell: number, k: number) => `fmNoise(${p} / ${f(cell)}, seed + ${k}u)`;
  const loop = (body: string) => `  let count = u32(${read}(b));
  for (var k = 0u; k < count; k++) {
    let o = b + 1u + k * ${FORM_WORDS}u;
    let du = fx - ${read}(o);
    let dv = fy - ${read}(o + 1u);
    let p = vec2f(${w('jxx')} * du + ${w('jxy')} * dv, ${w('jyx')} * du + ${w('jyy')} * dv);
    let reach = ${w('reach')};
    if (p.x * p.x + p.y * p.y >= reach * reach) { continue; }
${body}
  }`;
  return /* wgsl */ `
fn fmStep(a: f32, b: f32, x: f32) -> f32 {
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
struct FormNear { d: f32, m: vec2f }
// The distance to the outline (negative inside) and the point the noise is read at (outline).
fn fmOutline(b: u32, o: u32, p: vec2f) -> FormNear {
  let n = u32(${w('count')});
  let at = b + u32(${w('at')});
  var best = 1e20;
  var inside = false;
  var sw = 0.0;
  var sq = vec2f(0.0);
  var a = vec2f(${read}(at + 2u * n - 2u), ${read}(at + 2u * n - 1u));
  for (var k = 0u; k < n; k++) {
    let c = vec2f(${read}(at + 2u * k), ${read}(at + 2u * k + 1u));
    let e = c - a;
    let r = p - a;
    let t = clamp((r.x * e.x + r.y * e.y) / (e.x * e.x + e.y * e.y), 0.0, 1.0);
    let q = a + e * t - p;
    let d2 = q.x * q.x + q.y * q.y;
    best = min(best, d2);
    let i = 1.0 / (d2 + 1.0);
    let wt = i * i * i;
    sw += wt;
    sq += wt * q;
    if ((a.y > p.y) != (c.y > p.y)) {
      if (p.x < e.x * (p.y - a.y) / e.y + a.x) { inside = !inside; }
    }
    a = c;
  }
  let d = sqrt(best);
  return FormNear(select(d, -d, inside), p + 0.75 * (sq / sw));
}
fn fmFall(x: f32, slope: f32, tail: f32) -> f32 {
  let t = x - slope;
  if (t <= 0.0) { return ${f(S.skirt)} * x; }
  let past = max(0.0, t - ${f(S.apronLength)} * tail);
  return ${f(S.skirt)} * slope + ${f(S.apron)} * t + ${f(S.skirt - S.apron)} * tail * t / (t + tail) + past * past / ${f(S.dive)};
}
fn fmOver(h: f32, z: f32) -> f32 {
  let t = max(0.0, ${f(S.blend)} - abs(h - z));
  return max(h, z) + t * t / ${f(4 * S.blend)};
}
${
  parts === 'coarse'
    ? `fn fmCoarse(b: u32, o: u32, p: vec2f) -> f32 {
  let d = fmOutline(b, o, p).d;
  let slope = ${w('slope')};
  let tail = ${w('tail')};
  let wall = min(0.0, -${f(S.coarseWall)} * (d + ${f(S.inset)}));
  let cap = ${w('rim')} - ${f(S.coarseCap)} - ${w('crest')} + wall;
  let foot = d + 32.0 - ${w('bench')} * ${f(S.lowerRun)};
  let steep = fmFall(foot + 24.0, slope, tail) - fmFall(foot, slope, tail);
  let low = ${f(S.cone[1] - S.cone[0])} * (1.0 - fmStep(0.0, slope + 0.5 * tail, foot));
  let skirt = -low - fmFall(foot, slope, tail) - 1.5 - 0.8 * steep;
  return max(cap, min(skirt, 0.0)) + ${w('contact')} + ${w('gx')} * p.x + ${w('gy')} * p.y;
}
fn withCoarseForms(b: u32, h: f32, fx: f32, fy: f32) -> f32 {
  var out1 = h;
${loop('    out1 = fmOver(out1, fmCoarse(b, o, p));')}
  return out1;
}`
    : `fn fmCorner(x: i32, y: i32, seed: u32, d: vec2f) -> f32 {
  var h = (bitcast<u32>(x) * 0x27d4eb2du) ^ (bitcast<u32>(y) * 0x165667b1u) ^ (seed * 0x9e3779b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  h = h ^ (h >> 16u);
  let a = select(1.0, -1.0, (h & 1u) != 0u);
  let c = select(1.0, -1.0, (h & 2u) != 0u);
  return select(1.4 * select(a * d.x, a * d.y, (h & 2u) != 0u), a * d.x + c * d.y, (h & 4u) != 0u);
}
fn fmNoise(q: vec2f, seed: u32) -> f32 {
  let fl = floor(q);
  let x = i32(fl.x);
  let y = i32(fl.y);
  let d = q - fl;
  let u = d * d * d * (d * (d * 6.0 - 15.0) + 10.0);
  let a = fmCorner(x, y, seed, d);
  let b = fmCorner(x + 1, y, seed, d - vec2f(1.0, 0.0));
  let c = fmCorner(x, y + 1, seed, d - vec2f(0.0, 1.0));
  let e = fmCorner(x + 1, y + 1, seed, d - vec2f(1.0, 1.0));
  let p = a + (b - a) * u.x;
  return 1.2 * (p + (c + (e - c) * u.x - p) * u.y);
}
fn fmWave(x: f32) -> f32 {
  let t = 2.0 * (x - floor(x)) - 1.0;
  return 4.0 * t * (1.0 - abs(t));
}
fn fmBedded(z: f32) -> f32 { return z + ${f(S.bed)} * fmWave(z / ${f(S.bedStep)}); }
fn fmBound(o: u32, d: f32) -> f32 {
  let foot = d - ${f(CUT)} * ${w('flute')} - 3.7 * ${w('benchWidth')} - ${w('bench')} * ${f(S.lowerRun)} - ${f(1.7 * S.gully)};
  if (foot <= 0.0) { return 1e6; }
  return ${f(S.cone[0] + 1.3 * S.cone[1] + S.ledge)} - fmFall(foot, ${w('slope')}, ${w('tail')});
}
fn fmForm(b: u32, o: u32, p: vec2f, h: f32) -> f32 {
  let at = fmOutline(b, o, p);
  let base = ${w('contact')} + ${w('gx')} * p.x + ${w('gy')} * p.y;
  if (fmBound(o, at.d) + base < h - ${f(S.blend)}) { return ${f(NONE)}; }
  let m = at.m;
  let seed = u32(${w('seed')});
  let cut = ${f(S.flute[0])} * (0.3 - abs(${n2('m', S.fluteCell[0], 0)})) + ${f(S.flute[1])} * (0.3 - abs(${n2('m', S.fluteCell[1], 1)})) + ${f(S.flute[2])} * ${n2('m', S.fluteCell[2], 2)};
  let crack = abs(${n2('m', S.jointCell, 3)});
  let d1 = at.d + ${w('flute')} * (cut + ${f(S.joint)} * (1.0 - fmStep(0.0, ${f(S.jointWidth)}, crack)));
  let d0 = at.d + ${w('flute')} * cut;
  let round1 = ${w('round')};
  let wide = ${n2('p', 170, 4)};
  let rim = ${w('rim')} + ${w('crest')} * wide;
  let tier = ${w('tier')};
  let upper = ${f(S.upperRun)} * ${w('run')};
  let lower = ${f(S.lowerRun)} * ${w('run')};
  var z = rim;
  if (d1 < 0.0) {
    let t = max(0.0, 1.0 + d1 / round1);
    z += -round1 * 0.5 * t * t;
    z += fmStep(0.0, 90.0, -d1) * (2.0 + 2.5 * wide + 1.6 * ${n2('p', 47, 5)});
    if (tier > 0.0) {
      let back = d1 + ${w('setback')} * (1.0 + 0.6 * wide);
      z = max(z, rim + min(tier, -1.3 * back) + 1.5 * wide);
    }
  } else { z = fmBedded(rim - round1 * 0.5 - d1 / upper); }
  let step1 = ${w('benchWidth')} * max(0.0, 1.0 + 2.2 * ${n2('m', 150, 6)});
  let d2 = d1 - step1;
  let bench = ${w('bench')};
  z = max(z, select(fmBedded(bench - d2 / lower), bench - 0.12 * max(d2, -60.0), d2 < 0.0));
  let gully = ${n2('m', S.gullyCell[0], 7)} + 0.4 * ${n2('m', S.gullyCell[1], 8)};
  let foot = d0 - step1 - bench * lower;
  let run = foot + ${f(S.gully)} * fmStep(-20.0, 90.0, foot) * gully;
  let slope = ${w('slope')};
  let tail = ${w('tail')};
  let out1 = 1.0 - fmStep(0.0, slope + 0.5 * tail, foot);
  let cone = out1 * (${f(S.cone[0])} + ${f(S.cone[1])} * ${n2('m', 74, 9)});
  let k0 = cone - max(-24.0, fmFall(run, slope, tail));
  let bare = fmStep(-0.25, 0.3, ${n2('m', 130, 10)}) * fmStep(0.0, 40.0, foot);
  let k1 = k0 + bare * ${f(S.ledge)} * fmWave(k0 / ${f(S.ledgeStep)} + ${f(S.ledgeWarp)} * fmWave(k0 / ${f(S.ledgeWarpStep)}))
    * fmStep(5.0, 60.0, fmFall(run + 60.0, slope, tail) - fmFall(run - 60.0, slope, tail));
  return max(z, k1) + base;
}
// The highest form at the last withForms.
var<private> fmTop: f32;
fn withForms(b: u32, h: f32, fx: f32, fy: f32) -> f32 {
  var out1 = h;
  fmTop = ${f(NONE)};
${loop('    let z = fmForm(b, o, p, out1);\n    fmTop = max(fmTop, z);\n    out1 = fmOver(out1, z);')}
  return out1;
}
// The CPU's formsKeep at the point of the last withForms, which gave h.
fn formsKeep(h: f32) -> f32 {
  return fmStep(0.5, ${f(S.blend)}, h - fmTop);
}`
}
`;
}
