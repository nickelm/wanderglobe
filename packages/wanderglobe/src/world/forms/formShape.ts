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
 * On some mesas a **sand ramp** lies in a recess of the wall, blown up against it from the plain
 * to the rim: a drift with a crest, its lee side steeper, the clefts of the wall filled at its upper
 * edge and beds of the rock cropping out on its flanks. A body can walk its crest (D-965). Where it
 * meets an upper bed of the cap, that bed's slope is gentler too.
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
  /**
   * The walls' two smaller flutes run on down the skirt on a mesh of the first spacing (m) and are
   * gone from it at the second: narrow creases slanting over the vertices would draw as steps.
   */
  skirtFlutes: [3.2, 6] as const,
  /** Ledges in the skirt: amplitude and spacing up the slope; no more, or a ledge falls inward. */
  ledge: 2.7,
  ledgeStep: 58,
  /** Beds of uneven thickness: the ledges moved by this share of their spacing, over this (m). */
  ledgeWarp: 0.4,
  ledgeWarpStep: 113,
  /**
   * A mesh coarser than the shape draws its walls in steps, so a level's surface leaves out what
   * its vertices, `w` m apart, cannot draw: a noise of cell c keeps `keep[0] − keep[1] · w / c` of
   * itself (0 to 1), a joint counting as a cell of `jointFine` m. Over a spacing of `from` m the
   * rim is rounder by `round` of the rest, and the upper bed's slope longer and less ragged by
   * 1 / `ease` of it, and paler as it lies flatter, by 1 / `pale`.
   */
  soft: { keep: [1.6, 2] as const, jointFine: 34, from: 6, round: 0.6, ease: 5, pale: 22 },
  /**
   * Where rock shows (`formsLook`). On the cap: whole within the first distance of a rim or of
   * the upper bed's slope, gone at the second (m in from it).
   */
  capRock: [8, 48] as const,
  /**
   * On the skirt: rock is whole to the first point and gone at the second, each a share of the
   * slope's length and of the tail's; the sand rises up the gullies and sinks on the ribs by the
   * first of `sandWander`, and wanders by the second over some 130 m (m along the slope);
   * less on a slope shorter than the third, where it would run from the plain to the wall.
   */
  skirtRock: [
    [0.8, 0],
    [1, 0.5],
  ] as const,
  sandWander: [46, 34, 130] as const,
  /**
   * The noise is read at a point near the outline; where two parts of the outline are as near (in
   * a bend), that point crosses from one to the other. There the noise fades to its mean:
   * gone and whole at these shares of the point's distance over the outline's.
   */
  fold: [0.5, 0.95] as const,
  /**
   * A sand ramp: a drift with a crest from its head on the rim out to the plain. The crest is level
   * this far (`head`) and falls as the skirt does, times `ease`, with a tail of this share of its
   * slope's length; to its sides it falls these times as steeply (`sides`: the windward, the lee),
   * from a round of `crest[0]` m and `crest[1]` more per meter out; and it bends to the lee by
   * `bend` of its length, more the farther out (over `bendOver` m). Then its swells and their cell;
   * the upper bed's rise per meter by its head, and how far from the head that holds and is gone;
   * its edge on the rock: the sand is gone this far (m) under the rock and whole so far over it,
   * more or less so much; and it stands higher in a cleft of the wall, by `cleft` of the cleft's
   * depth, up to `cleftOver` m over the rock.
   */
  ramp: {
    head: 75,
    ease: 0.77,
    tail: 0.41,
    sides: [0.85, 1.1] as const,
    crest: [13, 0.16] as const,
    bend: 0.22,
    bendOver: 500,
    swell: 5,
    cell: 120,
    tier: 0.5,
    near: [170, 330] as const,
    edge: [-5, 7, 8] as const,
    cleft: 0.6,
    cleftOver: 60,
    /**
     * Beds of the rock under it that crop out on its flanks in broken ledges: how far they stand
     * out (m), their spacing up the slope (m), and how far from the crest they begin and are whole.
     */
    ledge: 3.8,
    ledgeStep: 37,
    ledgeFrom: [5, 28] as const,
  },
  /** The coarse surface: drawn in from the walls, its walls' rise per meter, its cap lowered. */
  inset: 60,
  coarseWall: 3,
  coarseCap: 25,
};
const S = FORM_SHAPE;

/** Words per form in a packed block, before the outlines. */
export const FORM_WORDS = 31;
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
  extent: 24,
  rampX: 25,
  rampY: 26,
  ramp: 27,
  bed: 28,
  rampAx: 29,
  rampAy: 30,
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
  /** A sand ramp's head, m from the center, and the length of its slope (m); 0 for none. */
  rampX: number;
  rampY: number;
  ramp: number;
  /** The way it runs out (unit). */
  rampAx: number;
  rampAy: number;
  /** The stratigraphic coordinate at the contact (m; `RockSample.s`). */
  bed: number;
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
    out[o + W.rampX] = f.rampX;
    out[o + W.rampY] = f.rampY;
    out[o + W.ramp] = f.ramp;
    out[o + W.bed] = f.bed;
    out[o + W.rampAx] = f.rampAx;
    out[o + W.rampAy] = f.rampAy;
    let far = 0;
    for (let q = 0; q < f.outline.length; q += 2) {
      const [x, y] = [f.outline[q]!, f.outline[q + 1]!];
      far = Math.max(far, x * x + y * y);
    }
    // No point of the outline lies farther from the center (rounded up in float32).
    out[o + W.extent] = Math.sqrt(far) + 0.01;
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

/** Within some meters of the outline its parts weigh alike (m²): the noise's point moves evenly. */
const SOFT = 64;
/**
 * The distance to the outline (m, negative inside), the point by it the noise is read at, and the
 * noise's share there (`FORM_SHAPE.fold`).
 */
const near = { d: 0, x: 0, y: 0, keep: 1 };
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
    // Weights that fall with the distance: about the nearest point, and softly from one edge
    // to another where two are as near.
    const r = 1 / (d2 + SOFT);
    const wt = r * r;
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
  const mean = (sx * sx + sy * sy) / (sw * sw);
  near.keep = step3(S.fold[0], S.fold[1], Math.sqrt((mean + 4) / (best + 4)));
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

/** How far (m) a sand ramp of slope length `ramp` has fallen where `rampOut` is `q`. */
const rampFall = (q: number, ramp: number) =>
  S.ramp.ease * fall((q * q) / (q + 20), ramp, S.ramp.tail * ramp);
/** The slope length of a ramp that falls `drop` m, and how far from its head it has fallen that. */
export function rampFor(drop: number): { ramp: number; reach: number } {
  const ramp = (0.75 * drop) / (S.skirt * S.ramp.ease);
  let q = 0;
  while (rampFall(q, ramp) < drop && q < 5000) q += 10;
  return { ramp, reach: S.ramp.head + q };
}
/** How far (m) a ramp's crest bends to its lee side, `along` m out from its head. */
const rampBend = (along: number) => (S.ramp.bend * along * along) / (along + S.ramp.bendOver);
/** How far from the crest a ramp's sides begin (m): 0 on it, about the distance far off it. */
let aside = 0;
/**
 * A ramp's distance (m) down from its head at local (x, y): along the crest, and for its sides'
 * steeper or gentler fall more or less than the distance from it.
 */
function rampOut(w: Float32Array, o: number, x: number, y: number): number {
  const dx = x - w[o + W.rampX]!;
  const dy = y - w[o + W.rampY]!;
  const ax = w[o + W.rampAx]!;
  const ay = w[o + W.rampAy]!;
  const way = dx * ax + dy * ay;
  const along = Math.max(0, way);
  // The lee lies to the left of the way out.
  const across = dy * ax - dx * ay - rampBend(along);
  const round = S.ramp.crest[0] + S.ramp.crest[1] * along;
  aside = Math.sqrt(across * across + round * round) - round;
  // Behind its head it falls away steeply, under the cap.
  const down = Math.max(0, along - S.ramp.head, -3 * way);
  return down + S.ramp.sides[across > 0 ? 1 : 0]! * aside;
}
/** Points on the ground a ramp covers, x and y in turn: m along its way out and to the left of it. */
export function rampGround(reach: number): number[] {
  const out: number[] = [];
  for (let along = 0; ; along += 60) {
    const left = reach - Math.max(S.ramp.head, along);
    if (left < 0) return out;
    const round = S.ramp.crest[0] + S.ramp.crest[1] * along;
    for (const [k, way] of [-1, 1].entries()) {
      const far = left / S.ramp.sides[k]! + round;
      const across = Math.sqrt(far * far - round * round);
      for (let q = 0; q < 1.01; q += 0.125) out.push(along, rampBend(along) + way * across * q);
    }
  }
}
/** The sand ramp at local (x, y) (m over the beds' contact), over rock at `rock`; its `look` too. */
function rampAt(w: Float32Array, o: number, x: number, y: number, rock: number): number {
  const q = rampOut(w, o, x, y);
  const ramp = w[o + W.ramp]!;
  const seed = w[o + W.seed]!;
  const swell = noise(x / S.ramp.cell, y / S.ramp.cell, seed + 11);
  const patch = noise(x / 75, y / 75, seed + 12);
  const [thin, thick, stray] = S.ramp.edge;
  let z = w[o + W.rim]! + w[o + W.crest]! * noise(x / 170, y / 170, seed + 4) - rampFall(q, ramp);
  const flank =
    step3(S.ramp.ledgeFrom[0], S.ramp.ledgeFrom[1], aside) *
    (1 - step3(0.7 * ramp, 1.1 * ramp, q)) *
    kept(S.soft.jointFine);
  const bed = step3(0, 0.55, wave(z / S.ramp.ledgeStep + 0.35 * swell));
  const bare = flank * bed * step3(-0.2, 0.25, patch);
  z += S.ramp.swell * swell * step3(0, 150, q) + S.ramp.ledge * bare;
  z +=
    S.ramp.cleft *
    kept(S.soft.jointFine) *
    Math.max(0, dent) *
    (1 - step3(0, S.ramp.cleftOver, Math.abs(z - rock)));
  look += (rockLook(bare) - look) * step3(thin, thick, z - rock + stray * patch);
  return z;
}

/** A wall's height `z`, which begins at `top`, with its beds standing out and in. */
const bedded = (z: number, top: number) => z + S.bed * wave(z / S.bedStep) * step3(0, 9, top - z);

/** At most this much (m) the wall's noise draws the outline in or out, times the flute's share. */
const CUT = 0.3 * (S.flute[0] + S.flute[1]) + S.flute[2] + S.joint;
/** The drawn surface at most, `d` m or more from the outline (m over the beds' contact). */
function bound(w: Float32Array, o: number, d: number): number {
  const foot =
    d -
    CUT * w[o + W.flute]! -
    3.7 * w[o + W.benchWidth]! -
    w[o + W.bench]! * S.lowerRun -
    1.7 * S.gully;
  if (foot <= 0) return 1e6;
  return S.cone[0] + 1.3 * S.cone[1] + S.ledge - fall(foot, w[o + W.slope]!, w[o + W.tail]!);
}

/** The spacing (m) of the mesh the forms are read for; 0 for the shape itself (`FORM_SHAPE.soft`). */
let spacing = 0;
/** What a noise of cell `c` m keeps of itself on that mesh. */
const kept = (c: number) => clamp(S.soft.keep[0] - (S.soft.keep[1] * spacing) / c, 0, 1);

/** The cap and the walls are taken alone where they stand over this (m): no skirt reaches it. */
const SKIRT_TOP = S.cone[0] + 1.3 * S.cone[1] + 24 + S.ledge + 1;
/** Beyond this distance (m) from the wall's foot the skirt is taken alone: the wall lies under. */
const WALL_END = 60;

/**
 * What the form's ground is at the last `formAt`, 0 to 1 (`formsLook`): `LOOK_SAND` where sand
 * lies on it, 1 where it is all rock.
 */
let look = 0;
/** How far (m) the wall's noise cuts it in at the last `rockAt`; less than 0 where it stands out. */
let dent = 0;
/** The share of `formsLook` that says a form is here; the rest says how much of it is rock. */
export const LOOK_SAND = 0.25;
const rockLook = (rock: number) => LOOK_SAND + (1 - LOOK_SAND) * rock;

/**
 * The drawn surface of the form at word `o` of `w`, at local meters (x, y) (m over the sea);
 * `NONE` where it stays under the ground `h` by more than the blend.
 */
function formAt(w: Float32Array, o: number, x: number, y: number, h: number): number {
  const z = rockAt(w, o, x, y, h);
  if (w[o + W.ramp]! === 0) return z;
  const base = w[o + W.contact]! + w[o + W.gx]! * x + w[o + W.gy]! * y;
  const was = look;
  const sand = rampAt(w, o, x, y, z - base) + base;
  if (sand < h - S.blend && z < h - S.blend) {
    look = was;
    return z;
  }
  return over(z, sand);
}
/** `formAt` without the sand ramp. */
function rockAt(w: Float32Array, o: number, x: number, y: number, h: number): number {
  const base = w[o + W.contact]! + w[o + W.gx]! * x + w[o + W.gy]! * y;
  // The outline lies within its extent: far out the skirt is under the ground whatever it is.
  const least = Math.sqrt(x * x + y * y) - w[o + W.extent]!;
  dent = 0;
  if (bound(w, o, least) + base < h - S.blend) return NONE;
  outline(w, o, x, y);
  const { d, x: mx, y: my, keep } = near;
  if (bound(w, o, d) + base < h - S.blend) return NONE;
  const seed = w[o + W.seed]!;
  const flute = w[o + W.flute]!;
  const crease = (cell: number, k: number) => 0.3 - Math.abs(noise(mx / cell, my / cell, seed + k));
  const rest = Math.max(0, spacing - S.soft.from);
  const [cell0, cell1, cell2] = S.fluteCell;
  const deep = S.flute[0] * kept(cell0) * crease(cell0, 0);
  let small = 0;
  if (kept(cell1) > 0) small += S.flute[1] * kept(cell1) * crease(cell1, 1);
  if (kept(cell2) > 0) small += S.flute[2] * kept(cell2) * noise(mx / cell2, my / cell2, seed + 2);
  const cut = keep * (deep + small);
  // The skirt lies against the walls without their joints, which stay clefts in the rock.
  const d0 = d + flute * cut;
  const ledge = keep * noise(mx / 150, my / 150, seed + 6);
  const step = w[o + W.benchWidth]! * Math.max(0, 1 + 2.2 * ledge);
  const bench = w[o + W.bench]!;
  const lower = S.lowerRun * w[o + W.run]!;
  let foot = d0 - step - bench * lower;
  let z = NONE;
  look = 1;
  if (foot < WALL_END) {
    // The cap and the upper wall.
    const cleft = S.joint * keep * kept(S.soft.jointFine);
    let d1 = d0;
    const low = 1 - step3(0, WALL_END, foot);
    dent = low * (d0 - d);
    if (cleft > 0) {
      const crack = Math.abs(noise(mx / S.jointCell, my / S.jointCell, seed + 3));
      const open = flute * cleft * (1 - step3(0, S.jointWidth, crack));
      d1 += open;
      dent += low * open;
    }
    const round = w[o + W.round]! + S.soft.round * rest;
    const wide = noise(x / 170, y / 170, seed + 4);
    const rim = w[o + W.rim]! + w[o + W.crest]! * wide;
    const tier = w[o + W.tier]!;
    if (d1 < 0) {
      const t = Math.max(0, 1 + d1 / round);
      z = rim - round * 0.5 * t * t;
      z += step3(0, 90, -d1) * (2 + 2.5 * wide + 1.6 * noise(x / 47, y / 47, seed + 5));
      let rock = 1 - step3(S.capRock[0] + 0.5 * rest, S.capRock[1] + 0.5 * rest, -d1);
      if (tier > 0) {
        const back = d + (d1 - d) / (1 + rest / S.soft.ease) + w[o + W.setback]! * (1 + 0.6 * wide);
        // The upper bed's own slope, round its middle, from its foot (back = 0) to its rim.
        const middle = back + tier / 2.6;
        let steep = 1.3;
        if (w[o + W.ramp]! > 0) {
          const dx = x - w[o + W.rampX]!;
          const dy = y - w[o + W.rampY]!;
          const away = step3(S.ramp.near[0], S.ramp.near[1], Math.sqrt(dx * dx + dy * dy));
          steep = S.ramp.tier + (1.3 - S.ramp.tier) * away;
        }
        const rise = Math.min(tier, 0.5 * tier - (steep / (1 + rest / S.soft.ease)) * middle);
        // It never hangs over the rim.
        z = Math.max(z, rim + Math.min(rise + 1.5 * wide, -2 * d1 - 0.5 * round));
        const off = Math.abs(middle) - tier / 2.6;
        rock = Math.max(
          rock,
          (1 - step3(S.capRock[0] + 0.5 * rest, S.capRock[1] + 0.5 * rest, off)) /
            (1 + rest / S.soft.pale),
        );
      }
      look = rockLook(rock);
    } else {
      const top = rim - round * 0.5;
      z = bedded(top - d1 / (S.upperRun * w[o + W.run]!), top);
    }
    // The bench and the lower wall.
    const d2 = d1 - step;
    z = Math.max(z, d2 < 0 ? bench - 0.12 * Math.max(d2, -60) : bedded(bench - d2 / lower, bench));
    if (z > SKIRT_TOP) return z + base;
  }
  // The skirt, on a coarse mesh without the walls' small flutes.
  foot -=
    clamp((spacing - S.skirtFlutes[0]) / (S.skirtFlutes[1] - S.skirtFlutes[0]), 0, 1) *
    step3(0, 40, foot) *
    flute *
    keep *
    small;
  const broad = keep * noise(mx / S.gullyCell[0], my / S.gullyCell[0], seed + 7);
  let gully = broad;
  const fine = 0.4 * kept(S.gullyCell[1]);
  if (fine > 0) gully += keep * fine * noise(mx / S.gullyCell[1], my / S.gullyCell[1], seed + 8);
  const slope = w[o + W.slope]!;
  const tail = w[o + W.tail]!;
  const run = foot + S.gully * step3(-20, 90, foot) * gully;
  // The cones lie against the wall and are gone where the apron begins.
  const out = 1 - step3(0, slope + 0.5 * tail, foot);
  const cone = out * (S.cone[0] + S.cone[1] * keep * noise(mx / 74, my / 74, seed + 9));
  let k = cone - Math.max(-24, fall(run, slope, tail));
  const patch = keep * noise(mx / 130, my / 130, seed + 10);
  const bare = step3(-0.25, 0.3, patch) * step3(0, 40, foot);
  k +=
    bare *
    S.ledge *
    wave(k / S.ledgeStep + S.ledgeWarp * wave(k / S.ledgeWarpStep)) *
    step3(5, 60, fall(run + 60, slope, tail) - fall(run - 60, slope, tail));
  if (k > z) {
    const [from, to] = S.skirtRock;
    const wander = Math.min(1, slope / S.sandWander[2]);
    const at = foot + wander * (S.sandWander[0] * broad - S.sandWander[1] * patch);
    look = rockLook(1 - step3(from[0] * slope + from[1] * tail, to[0] * slope + to[1] * tail, at));
    z = k;
  }
  return z + base;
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
  let z = Math.max(cap, Math.min(skirt, 0));
  if (w[o + W.ramp]! > 0) {
    const down = rampFall(rampOut(w, o, x, y), w[o + W.ramp]!);
    z = Math.max(z, w[o + W.rim]! - 1.3 * w[o + W.crest]! - 1.3 * S.ramp.swell - 3 - down);
  }
  return z + w[o + W.contact]! + w[o + W.gx]! * x + w[o + W.gy]! * y;
}

/** `formsLook` at the last `withForms`. */
let shown = 0;

/**
 * What the ground is at samples (fx, fy), for its paint: 0 off the forms, `LOOK_SAND` where a
 * form's ground is sand and 1 where it is rock, easing between them. `h` is the ground without
 * its forms there.
 */
export function formsLook(w: Float32Array, h: number, fx: number, fy: number, mesh = 0): number {
  withForms(w, h, fx, fy, mesh);
  return shown;
}

/** The higher of two grounds, blended within `FORM_SHAPE.blend` m; the ground itself below that. */
function over(h: number, z: number): number {
  const b = S.blend;
  const t = Math.max(0, b - Math.abs(h - z));
  return Math.max(h, z) + (t * t) / (4 * b);
}

/**
 * The ground `h` at samples (fx, fy) of the data tile with its forms on it, as a mesh of `mesh` m
 * between its vertices draws them (0: the shape itself, which the finest levels draw).
 */
export function withForms(w: Float32Array, h: number, fx: number, fy: number, mesh = 0): number {
  spacing = mesh;
  return raise(w, h, fx, fy, false);
}
/** `withForms` with the coarse surface: what the level-6 data and the coarser carry. */
export function withCoarseForms(w: Float32Array, h: number, fx: number, fy: number): number {
  return raise(w, h, fx, fy, true);
}
function raise(w: Float32Array, h: number, fx: number, fy: number, coarse: boolean): number {
  const count = w[0]!;
  let out = h;
  shown = 0;
  for (let k = 0; k < count; k++) {
    const o = 1 + k * FORM_WORDS;
    const du = fx - w[o]!;
    const dv = fy - w[o + 1]!;
    const x = w[o + W.jxx]! * du + w[o + W.jxy]! * dv;
    const y = w[o + W.jyx]! * du + w[o + W.jyy]! * dv;
    const reach = w[o + W.reach]!;
    if (x * x + y * y >= reach * reach) continue;
    if (coarse) {
      out = over(out, coarseAt(w, o, x, y));
      continue;
    }
    const z = formAt(w, o, x, y, out);
    if (z > out - S.blend) shown += (look - shown) * step3(-S.blend, S.blend, z - out);
    out = over(out, z);
  }
  return out;
}

/**
 * How much of the ground's own small relief (the render detail, the fine relief and its stamps)
 * is left at samples (fx, fy): none on a form, all of it off one. `h` is the ground with its
 * forms there.
 */
export function formsKeep(w: Float32Array, h: number, fx: number, fy: number, mesh = 0): number {
  spacing = mesh;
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
  }
  if (kept.length === 0) return null;
  const verts = kept.reduce((sum, o) => sum + 2 * w[o + W.count]!, 0);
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
// The distance d to the outline (negative inside), the point m by it the noise is read at, with its
// rise with p (its x by u, its y by v), and the two nearest edges: a corner and the way along.
struct FormNear { d: f32, m: vec2f, u: vec2f, v: vec2f, e0: vec4f, e1: vec4f }
// The outline is most of a form's cost. A host that asks round a point keeps what it found there
// (fmMode 1) for the points beside it (fmMode 2), a few meters off: d by the two edges it found
// nearest, m by its rise.
// 0: every point its own.
struct FormKept { near: FormNear, p: vec2f, on: bool }
const FM_KEPT = 32u;
var<private> fmMode: u32 = 0u;
var<private> fmKept1: array<FormKept, FM_KEPT>;
fn fmNear(b: u32, o: u32, k: u32, p: vec2f) -> FormNear {
  if (k < FM_KEPT) {
    if (fmMode == 1u) {
      let near = fmOutline(b, o, p);
      fmKept1[k] = FormKept(near, p, true);
      return near;
    }
    if (fmMode == 2u && fmKept1[k].on) {
      var c = fmKept1[k].near;
      let step1 = p - fmKept1[k].p;
      let q0 = fmEdge(c.e0, p);
      let q1 = fmEdge(c.e1, p);
      let first = q0.x <= q1.x;
      let q = select(q1, q0, first);
      // Beside an edge its side tells inside from outside; at a corner it stays.
      let inside = select((c.d < 0.0), (q.y > 0.0), (q.z > 0.0));
      c.d = sqrt(q.x) * select(1.0, -1.0, inside);
      c.m += vec2f(dot(c.u, step1), dot(c.v, step1));
      return c;
    }
  }
  return fmOutline(b, o, p);
}
// The squared distance to an edge, on which side p lies (over 0 inside: counterclockwise), and
// whether the nearest point lies within it.
fn fmEdge(s: vec4f, p: vec2f) -> vec3f {
  let r = p - s.xy;
  let t = dot(r, s.zw) / dot(s.zw, s.zw);
  let q = r - s.zw * clamp(t, 0.0, 1.0);
  return vec3f(dot(q, q), s.z * r.y - s.w * r.x, select(0.0, 1.0, t > 0.0 && t < 1.0));
}
fn fmOutline(b: u32, o: u32, p: vec2f) -> FormNear {
  let n = u32(${w('count')});
  let at = b + u32(${w('at')});
  var best = 1e20;
  var next1 = 1e20;
  var inside = false;
  var sw = 0.0;
  var sq = vec2f(0.0);
  var near = vec2f(0.0);
  var e0 = vec4f(0.0);
  var e1 = vec4f(0.0);
  var rise = vec2f(0.0);
  var turn = vec3f(0.0);
  var a = vec2f(${read}(at + 2u * n - 2u), ${read}(at + 2u * n - 1u));
  for (var k = 0u; k < n; k++) {
    let c = vec2f(${read}(at + 2u * k), ${read}(at + 2u * k + 1u));
    let e = c - a;
    let r = p - a;
    let inv = 1.0 / (e.x * e.x + e.y * e.y);
    let along = (r.x * e.x + r.y * e.y) * inv;
    let t = clamp(along, 0.0, 1.0);
    let q = a + e * t - p;
    let d2 = q.x * q.x + q.y * q.y;
    if (d2 < best) {
      next1 = best; e1 = e0;
      best = d2; e0 = vec4f(a, e); near = -q;
    } else if (d2 < next1) { next1 = d2; e1 = vec4f(a, e); }
    let i = 1.0 / (d2 + ${f(SOFT)});
    let wt = i * i;
    sw += wt;
    sq += wt * q;
    let g = 4.0 * i * wt;
    rise += g * q;
    turn += g * q.xxy * q.xyy + select(0.0, wt * inv, along == t) * e.xxy * e.xyy;
    if ((a.y > p.y) != (c.y > p.y)) {
      if ((r.x * e.y < e.x * r.y) == (e.y > 0.0)) { inside = !inside; }
    }
    a = c;
  }
  let d = sqrt(best);
  let mean = sq / sw;
  let u = (turn.xy - mean.x * rise) / sw;
  let v = (turn.yz - mean.y * rise) / sw;
  return FormNear(select(d, -d, inside), p + 0.75 * mean, vec2f(0.25, 0.0) + 0.75 * u, vec2f(0.0, 0.25) + 0.75 * v, e0, e1);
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
fn fmRampFall(q: f32, ramp: f32) -> f32 {
  return ${f(S.ramp.ease)} * fmFall(q * q / (q + 20.0), ramp, ${f(S.ramp.tail)} * ramp);
}
// The CPU's rampOut, and how far from the crest (aside).
fn fmRampOut(o: u32, p: vec2f) -> vec2f {
  let e = p - vec2f(${w('rampX')}, ${w('rampY')});
  let a = vec2f(${w('rampAx')}, ${w('rampAy')});
  let way = dot(e, a);
  let along = max(0.0, way);
  let across = e.y * a.x - e.x * a.y - ${f(S.ramp.bend)} * along * along / (along + ${f(S.ramp.bendOver)});
  let round1 = ${f(S.ramp.crest[0])} + ${f(S.ramp.crest[1])} * along;
  let aside = sqrt(across * across + round1 * round1) - round1;
  return vec2f(max(max(0.0, along - ${f(S.ramp.head)}), -3.0 * way) + select(${f(S.ramp.sides[0])}, ${f(S.ramp.sides[1])}, across > 0.0) * aside, aside);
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
  var z = max(cap, min(skirt, 0.0));
  let ramp = ${w('ramp')};
  if (ramp > 0.0) {
    let down = fmRampFall(fmRampOut(o, p).x, ramp);
    z = max(z, ${w('rim')} - 1.3 * ${w('crest')} - ${f(1.3 * S.ramp.swell + 3)} - down);
  }
  return z + ${w('contact')} + ${w('gx')} * p.x + ${w('gy')} * p.y;
}
// What to add to a height for its stratigraphic coordinate by a form's own beds, and how far
// that holds: over the form, gone at its reach.
var<private> fmBeds: vec2f;
fn withCoarseForms(b: u32, h: f32, fx: f32, fy: f32) -> f32 {
  var out1 = h;
  fmBeds = vec2f(0.0);
${loop(`    out1 = fmOver(out1, fmCoarse(b, o, p));
    let holds = 1.0 - fmStep(0.8 * reach, reach, length(p));
    if (holds > fmBeds.y) {
      fmBeds = vec2f(${w('bed')} - ${w('contact')} - ${w('gx')} * p.x - ${w('gy')} * p.y, holds);
    }`)}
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
fn fmBedded(z: f32, top: f32) -> f32 {
  return z + ${f(S.bed)} * fmWave(z / ${f(S.bedStep)}) * fmStep(0.0, 9.0, top - z);
}
fn fmBound(o: u32, d: f32) -> f32 {
  let foot = d - ${f(CUT)} * ${w('flute')} - 3.7 * ${w('benchWidth')} - ${w('bench')} * ${f(S.lowerRun)} - ${f(1.7 * S.gully)};
  if (foot <= 0.0) { return 1e6; }
  return ${f(S.cone[0] + 1.3 * S.cone[1] + S.ledge)} - fmFall(foot, ${w('slope')}, ${w('tail')});
}
// formAt's look, and formsLook at the last withForms.
var<private> fmOwn: f32;
var<private> fmLook: f32;
fn fmRock(rock: f32) -> f32 { return ${f(LOOK_SAND)} + ${f(1 - LOOK_SAND)} * rock; }
// The spacing (m) of the mesh the forms are read for; 0 for the shape itself.
var<private> fmSpacing: f32 = 0.0;
fn fmKept(c: f32) -> f32 { return clamp(${f(S.soft.keep[0])} - ${f(S.soft.keep[1])} * fmSpacing / c, 0.0, 1.0); }
fn fmForm(b: u32, o: u32, k: u32, p: vec2f, h: f32) -> f32 {
  let z = fmRockAt(b, o, k, p, h);
  let ramp = ${w('ramp')};
  if (ramp == 0.0) { return z; }
  let q = fmRampOut(o, p);
  let seed = u32(${w('seed')});
  let base = ${w('contact')} + ${w('gx')} * p.x + ${w('gy')} * p.y;
  let swell = ${n2('p', S.ramp.cell, 11)};
  let patch1 = ${n2('p', 75, 12)};
  var sand = ${w('rim')} + ${w('crest')} * ${n2('p', 170, 4)} - fmRampFall(q.x, ramp);
  let bare = fmStep(${f(S.ramp.ledgeFrom[0])}, ${f(S.ramp.ledgeFrom[1])}, q.y) * (1.0 - fmStep(0.7 * ramp, 1.1 * ramp, q.x)) * fmKept(${f(S.soft.jointFine)})
    * fmStep(0.0, 0.55, fmWave(sand / ${f(S.ramp.ledgeStep)} + 0.35 * swell)) * fmStep(-0.2, 0.25, patch1);
  sand += ${f(S.ramp.swell)} * swell * fmStep(0.0, 150.0, q.x) + ${f(S.ramp.ledge)} * bare;
  sand += ${f(S.ramp.cleft)} * fmKept(${f(S.soft.jointFine)}) * max(0.0, fmDent) * (1.0 - fmStep(0.0, ${f(S.ramp.cleftOver)}, abs(sand + base - z)));
  sand += base;
  if (sand < h - ${f(S.blend)} && z < h - ${f(S.blend)}) { return z; }
  fmOwn += (fmRock(bare) - fmOwn) * fmStep(${f(S.ramp.edge[0])}, ${f(S.ramp.edge[1])}, sand - z + ${f(S.ramp.edge[2])} * patch1);
  return fmOver(z, sand);
}
// The CPU's dent at the last fmRockAt.
var<private> fmDent: f32;
fn fmRockAt(b: u32, o: u32, k: u32, p: vec2f, h: f32) -> f32 {
  fmDent = 0.0;
  let base = ${w('contact')} + ${w('gx')} * p.x + ${w('gy')} * p.y;
  if (fmBound(o, length(p) - ${w('extent')}) + base < h - ${f(S.blend)}) { return ${f(NONE)}; }
  let at = fmNear(b, o, k, p);
  if (fmBound(o, at.d) + base < h - ${f(S.blend)}) { return ${f(NONE)}; }
  let m = at.m;
  let seed = u32(${w('seed')});
  let flute = ${w('flute')};
  let rest = max(0.0, fmSpacing - ${f(S.soft.from)});
  let deep = ${f(S.flute[0])} * fmKept(${f(S.fluteCell[0])}) * (0.3 - abs(${n2('m', S.fluteCell[0], 0)}));
  let keep1 = fmKept(${f(S.fluteCell[1])});
  var small = 0.0;
  if (keep1 > 0.0) { small += ${f(S.flute[1])} * keep1 * (0.3 - abs(${n2('m', S.fluteCell[1], 1)})); }
  let keep2 = fmKept(${f(S.fluteCell[2])});
  if (keep2 > 0.0) { small += ${f(S.flute[2])} * keep2 * ${n2('m', S.fluteCell[2], 2)}; }
  let keep = fmStep(${f(S.fold[0])}, ${f(S.fold[1])}, sqrt((dot(p - m, p - m) / 0.5625 + 4.0) / (at.d * at.d + 4.0)));
  let cut = keep * (deep + small);
  let d0 = at.d + flute * cut;
  let step1 = ${w('benchWidth')} * max(0.0, 1.0 + 2.2 * keep * ${n2('m', 150, 6)});
  let bench = ${w('bench')};
  let lower = ${f(S.lowerRun)} * ${w('run')};
  var foot = d0 - step1 - bench * lower;
  var z = ${f(NONE)};
  fmOwn = 1.0;
  if (foot < ${f(WALL_END)}) {
    let cleft = ${f(S.joint)} * keep * fmKept(${f(S.soft.jointFine)});
    var d1 = d0;
    let low = 1.0 - fmStep(0.0, ${f(WALL_END)}, foot);
    fmDent = low * (d0 - at.d);
    if (cleft > 0.0) {
      let open = flute * cleft * (1.0 - fmStep(0.0, ${f(S.jointWidth)}, abs(${n2('m', S.jointCell, 3)})));
      d1 += open;
      fmDent += low * open;
    }
    let round1 = ${w('round')} + ${f(S.soft.round)} * rest;
    let wide = ${n2('p', 170, 4)};
    let rim = ${w('rim')} + ${w('crest')} * wide;
    let tier = ${w('tier')};
    if (d1 < 0.0) {
      let t = max(0.0, 1.0 + d1 / round1);
      z = rim - round1 * 0.5 * t * t;
      z += fmStep(0.0, 90.0, -d1) * (2.0 + 2.5 * wide + 1.6 * ${n2('p', 47, 5)});
      var rock = 1.0 - fmStep(${f(S.capRock[0])} + 0.5 * rest, ${f(S.capRock[1])} + 0.5 * rest, -d1);
      if (tier > 0.0) {
        let back = at.d + (d1 - at.d) / (1.0 + rest / ${f(S.soft.ease)}) + ${w('setback')} * (1.0 + 0.6 * wide);
        let middle = back + tier / 2.6;
        var steep = 1.3;
        if (${w('ramp')} > 0.0) {
          let away = fmStep(${f(S.ramp.near[0])}, ${f(S.ramp.near[1])}, length(p - vec2f(${w('rampX')}, ${w('rampY')})));
          steep = ${f(S.ramp.tier)} + ${f(1.3 - S.ramp.tier)} * away;
        }
        z = max(z, rim + min(min(tier, 0.5 * tier - steep / (1.0 + rest / ${f(S.soft.ease)}) * middle) + 1.5 * wide, -2.0 * d1 - 0.5 * round1));
        let off = abs(middle) - tier / 2.6;
        rock = max(rock, (1.0 - fmStep(${f(S.capRock[0])} + 0.5 * rest, ${f(S.capRock[1])} + 0.5 * rest, off)) / (1.0 + rest / ${f(S.soft.pale)}));
      }
      fmOwn = fmRock(rock);
    } else {
      let top = rim - round1 * 0.5;
      z = fmBedded(top - d1 / (${f(S.upperRun)} * ${w('run')}), top);
    }
    let d2 = d1 - step1;
    z = max(z, select(fmBedded(bench - d2 / lower, bench), bench - 0.12 * max(d2, -60.0), d2 < 0.0));
    if (z > ${f(SKIRT_TOP)}) { return z + base; }
  }
  foot -= clamp((fmSpacing - ${f(S.skirtFlutes[0])}) / ${f(S.skirtFlutes[1] - S.skirtFlutes[0])}, 0.0, 1.0) * fmStep(0.0, 40.0, foot) * flute * keep * small;
  let broad = keep * ${n2('m', S.gullyCell[0], 7)};
  var gully = broad;
  let fine1 = 0.4 * fmKept(${f(S.gullyCell[1])});
  if (fine1 > 0.0) { gully += keep * fine1 * ${n2('m', S.gullyCell[1], 8)}; }
  let slope = ${w('slope')};
  let tail = ${w('tail')};
  let run = foot + ${f(S.gully)} * fmStep(-20.0, 90.0, foot) * gully;
  let out1 = 1.0 - fmStep(0.0, slope + 0.5 * tail, foot);
  let cone = out1 * (${f(S.cone[0])} + ${f(S.cone[1])} * keep * ${n2('m', 74, 9)});
  let k0 = cone - max(-24.0, fmFall(run, slope, tail));
  let patch1 = keep * ${n2('m', 130, 10)};
  let bare = fmStep(-0.25, 0.3, patch1) * fmStep(0.0, 40.0, foot);
  let k1 = k0 + bare * ${f(S.ledge)} * fmWave(k0 / ${f(S.ledgeStep)} + ${f(S.ledgeWarp)} * fmWave(k0 / ${f(S.ledgeWarpStep)}))
    * fmStep(5.0, 60.0, fmFall(run + 60.0, slope, tail) - fmFall(run - 60.0, slope, tail));
  if (k1 > z) {
    let at1 = foot + min(1.0, slope / ${f(S.sandWander[2])}) * (${f(S.sandWander[0])} * broad - ${f(S.sandWander[1])} * patch1);
    fmOwn = fmRock(1.0 - fmStep(${f(S.skirtRock[0][0])} * slope + ${f(S.skirtRock[0][1])} * tail, ${f(S.skirtRock[1][0])} * slope + ${f(S.skirtRock[1][1])} * tail, at1));
    z = k1;
  }
  return z + base;
}
// The highest form at the last withForms.
var<private> fmTop: f32;
fn withForms(b: u32, h: f32, fx: f32, fy: f32) -> f32 {
  var out1 = h;
  fmTop = ${f(NONE)};
  fmLook = 0.0;
${loop(`    let z = fmForm(b, o, k, p, out1);
    fmTop = max(fmTop, z);
    if (z > out1 - ${f(S.blend)}) { fmLook += (fmOwn - fmLook) * fmStep(${f(-S.blend)}, ${f(S.blend)}, z - out1); }
    out1 = fmOver(out1, z);`)}
  return out1;
}
// The CPU's formsKeep at the point of the last withForms, which gave h.
fn formsKeep(h: f32) -> f32 {
  return fmStep(0.5, ${f(S.blend)}, h - fmTop);
}`
}
`;
}
