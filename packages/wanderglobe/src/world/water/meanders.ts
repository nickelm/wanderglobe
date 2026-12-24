/**
 * Meanders: a river's line from the axis of its valley by migration over many iterations, in the
 * manner of Howard and Knutson (1984). A point of the line moves toward its outer bank at a rate
 * from the curvature there and upstream of it:
 *
 *   R1(s) = Ω · R0(s) + Γ · ∫ R0(s − ξ) e^(−ξ/ℓ) dξ / ∫ e^(−ξ/ℓ) dξ,   R0 = W · C (saturated)
 *
 * The weight of the water upstream makes bends grow at a wavelength set by ℓ, skew upstream and
 * travel down the valley. What keeps two bends from matching is the ground: its erodibility varies
 * with place, with patches that hardly give (clay plugs, bedrock), and ℓ varies along the river.
 * The rate follows the share of meandering, so a river fades between straight and winding reaches,
 * and a bend slows to nothing where it meets the side of its room, which flattens it.
 *
 * Where two parts of the line come within a neck of each other the loop between them is cut off;
 * now and then the river also takes a short way over a point bar (a chute). The loops cut off last
 * stay as oxbow lakes, less the parts the river has run over since.
 *
 * The line is worked in a stereographic plane at the axis' middle: angles are true and lengths are
 * off by 1.7% at 130 km from it. The weight of the water upstream is a recursion along the line, so
 * an iteration costs a fixed time per point. Pure and deterministic: all variation comes from
 * hashes of the river's id and the world's salt.
 */
import * as exact from '../../core/exact';
import type { ValleyAxis } from './axis';
import { hash3, noise1 } from './hash';
import { smoothstep } from './hydraulics';
import { hypot as hypot3 } from '../../core/exact';
import type { PlanPoint } from './planform';

export interface MeanderContext {
  radius: number;
  salt: number;
  /** At `u`, a river's place among the network's points: the share of meandering, 0 to 1. */
  meander: (u: number) => number;
  /** At `u`, the valley's slope (m/m). */
  slope: (u: number) => number;
  /** True in a lake. */
  wet: (u: number) => boolean;
  /** Room (m) to either side of the axis by its points, one per section (`riverRooms`). */
  left: Float32Array;
  right: Float32Array;
  /** The valley floor's own reach (m) to either side there: oxbow lakes lie on it. */
  floorLeft: Float32Array;
  floorRight: Float32Array;
}

export interface MeanderResult {
  /**
   * The river's points, [x, y, z, width, u, a, swept]: `swept` is the width of ground (m) the
   * river has lately crossed there, positive where it moved to its left. Its point bars, with their
   * scrolls, lie on the side it came from.
   */
  line: PlanPoint[];
  /** The loops cut off, newest first, in the same fields. */
  oxbows: PlanPoint[][];
}

export const MEANDER_TUNING = {
  /** Spacing of the points in widths, and at least (m). */
  spacing: 1.15,
  minSpacing: 15,
  /** Iterations where a river meanders fully; a river that never does so takes `few` of them. */
  iterations: 350,
  few: 0.4,
  /** Move per iteration = rate · R1 · W, at most `maxStep` widths. */
  rate: 0.3,
  maxStep: 0.12,
  omega: -1,
  gamma: 2.5,
  /** Decay length ℓ of the water upstream (widths), and how much it varies along the river. */
  lag: 1.35,
  lagRange: 0.4,
  /** The bend, W · C, past which a sharper one erodes no faster. */
  sharpest: 0.55,
  /** The least share of the smoothing Ω in ground that does not give. */
  stiff: 0.2,
  /** The swirl of the water that enters the river, W · C, and the iterations it turns over. */
  inflow: 0.5,
  inflowTurn: 45,
  /** The first irregular bends (widths). */
  start: 0.35,
  /** The rate grows with the share of meandering to this power. */
  sharePower: 1.1,
  /** The share of the rate left on a slope this steep (m/m). */
  steep: [0.0006, 0.006] as [number, number],
  steepRate: 0.4,
  /** Erodibility: sizes of its two scales and of the resistant patches (widths). */
  patches: [7.5, 2.7, 4.6] as [number, number, number],
  /** ...the strength of the two scales, and where a patch begins and how much of the rate it leaves. */
  variation: [1.1, 0.4] as [number, number],
  plug: [0.35, 0.55] as [number, number],
  plugRate: 0.3,
  /** What is left after an iteration of the ground crossed before (`swept`). */
  memory: 0.985,
  /** Stretches slower than this, or shorter (widths), keep to the axis. */
  leastRate: 0.02,
  shortest: 8,
  /** Iterations between two readings of the erodibility. */
  refresh: 10,
  /**
   * The room (widths) a river takes even from higher ground, where it hardly meanders and where it
   * does so fully, and the most it uses.
   */
  minRoom: [1.5, 6.5] as [number, number],
  maxRoom: 9,
  /** Distance (widths) from the room's side over which a bend slows. */
  brake: 1.8,
  /** The rate fades in over this many widths from the ends. */
  ends: 3,
  /** Centerlines nearer than this (widths) are a neck, past a loop at least this long. */
  neck: 1.45,
  minLoop: 5,
  /** Iterations between two searches for necks, and for chutes. */
  neckEvery: 4,
  chuteEvery: 12,
  /** A chute's loop: lengths (widths), length over chord, and the chance per try and point. */
  chuteLoop: [7, 15] as [number, number],
  chuteRatio: [1.8, 3.2] as [number, number],
  chuteChance: 0.004,
  /** How far the chute bows toward the loop it cuts, over its length. */
  chuteBow: 0.14,
  /**
   * Oxbows from the last share of the iterations may still be lakes, fewer the older they are, where
   * at least this much of them (widths) is clear of the river.
   */
  lasting: 0.6,
  minOxbow: 9,
  /** How far (widths) past the edge of the valley floor an oxbow may lie. */
  offFloor: 0.8,
};

/** A river's room by section of its axis, in the plane. */
interface Belt {
  n: number;
  x: Float64Array;
  y: Float64Array;
  /** Unit tangent and length of the span from each section to the next. */
  tx: Float64Array;
  ty: Float64Array;
  length: Float64Array;
  width: Float64Array;
  left: Float64Array;
  right: Float64Array;
  /** The rate's share, 0 to 1. */
  rate: Float64Array;
  /** Decay length ℓ (m). */
  lag: Float64Array;
  /** Distance along the axis (m), and in widths. */
  s: Float64Array;
  turns: Float64Array;
  meanWidth: number;
  maxWidth: number;
}

/** The river's points: place, axis section, erodibility and the ground lately crossed (m). */
interface Line {
  n: number;
  x: Float64Array;
  y: Float64Array;
  a: Float64Array;
  e: Float64Array;
  m: Float64Array;
}

function lineOf(capacity: number): Line {
  const f = () => new Float64Array(capacity);
  return { n: 0, x: f(), y: f(), a: f(), e: f(), m: f() };
}

function grown(l: Line, need: number): Line {
  if (need <= l.x.length) return l;
  const out = lineOf(Math.ceil(need * 1.5));
  out.n = l.n;
  for (const k of ['x', 'y', 'a', 'e', 'm'] as const) out[k].set(l[k].subarray(0, l.n));
  return out;
}

/** A plane at a point of the sphere: stereographic, true at its middle. */
class Plane {
  private readonly c: [number, number, number];
  private readonly e: [number, number, number];
  private readonly n: [number, number, number];

  constructor(
    at: readonly number[],
    private readonly radius: number,
  ) {
    const l = hypot3(at[0]!, at[1]!, at[2]!);
    const c: [number, number, number] = [at[0]! / l, at[1]! / l, at[2]! / l];
    // East is the pole × up, or any direction at a pole.
    const el = exact.hypot(c[2], c[0]);
    const e: [number, number, number] = el > 1e-9 ? [c[2] / el, 0, -c[0] / el] : [1, 0, 0];
    this.c = c;
    this.e = e;
    this.n = [c[1] * e[2] - c[2] * e[1], c[2] * e[0] - c[0] * e[2], c[0] * e[1] - c[1] * e[0]];
  }

  to(p: readonly number[]): [number, number] {
    const { c, e, n } = this;
    const k = (2 * this.radius) / (1 + p[0]! * c[0] + p[1]! * c[1] + p[2]! * c[2]);
    return [
      k * (p[0]! * e[0] + p[1]! * e[1] + p[2]! * e[2]),
      k * (p[0]! * n[0] + p[1]! * n[1] + p[2]! * n[2]),
    ];
  }

  from(px: number, py: number): [number, number, number] {
    const { c, e, n } = this;
    const x = px / this.radius;
    const y = py / this.radius;
    const q = x * x + y * y;
    const k = 4 / (4 + q);
    const w = (4 - q) / (4 + q);
    const x0 = w * c[0] + k * (x * e[0] + y * n[0]);
    const y0 = w * c[1] + k * (x * e[1] + y * n[1]);
    const z0 = w * c[2] + k * (x * e[2] + y * n[2]);
    const l = hypot3(x0, y0, z0);
    return [x0 / l, y0 / l, z0 / l];
  }
}

/** One smoothing pass over a column, its ends drawn along. */
function blur(v: Float64Array, passes: number): void {
  const n = v.length;
  for (let p = 0; p < passes; p++) {
    let prev = v[0]!;
    for (let i = 0; i < n; i++) {
      const here = v[i]!;
      v[i] = 0.25 * prev + 0.5 * here + 0.25 * v[Math.min(n - 1, i + 1)]!;
      prev = here;
    }
  }
}

/** How fast a reach's bends move, 0 to 1, from its share of meandering and its slope. */
export function meanderRate(share: number, slope: number): number {
  const t = MEANDER_TUNING;
  const s = Math.min(1, Math.max(0, share));
  return (
    exact.pow(s, t.sharePower) * (1 - (1 - t.steepRate) * smoothstep(t.steep[0], t.steep[1], slope))
  );
}

function beltOf(axis: readonly PlanPoint[], id: number, c: MeanderContext, plane: Plane): Belt {
  const t = MEANDER_TUNING;
  const n = axis.length;
  const f = () => new Float64Array(n);
  const b: Belt = {
    n,
    x: f(),
    y: f(),
    tx: f(),
    ty: f(),
    length: f(),
    width: f(),
    left: f(),
    right: f(),
    rate: f(),
    lag: f(),
    s: f(),
    turns: f(),
    meanWidth: 0,
    maxWidth: 0,
  };
  const wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = axis[i]!;
    [b.x[i], b.y[i]] = plane.to(p);
    b.width[i] = Math.max(1, p[3]!);
    b.meanWidth += b.width[i]! / n;
    b.maxWidth = Math.max(b.maxWidth, b.width[i]!);
    wet[i] = c.wet(p[4]!) ? 1 : 0;
  }
  for (let i = 0; i + 1 < n; i++) {
    const dx = b.x[i + 1]! - b.x[i]!;
    const dy = b.y[i + 1]! - b.y[i]!;
    const l = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy));
    b.length[i] = l;
    b.tx[i] = dx / l;
    b.ty[i] = dy / l;
    b.s[i + 1] = b.s[i]! + l;
  }
  b.length[n - 1] = b.length[n - 2]!;
  b.tx[n - 1] = b.tx[n - 2]!;
  b.ty[n - 1] = b.ty[n - 2]!;
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = axis[i]!;
    const w = b.width[i]!;
    along += (i > 0 ? b.length[i - 1]! : 0) / w;
    b.turns[i] = along;
    const dry = !wet[Math.max(0, i - 1)] && !wet[i] && !wet[Math.min(n - 1, i + 1)];
    b.rate[i] = dry ? meanderRate(c.meander(p[4]!), c.slope(p[4]!)) : 0;
    b.lag[i] = t.lag * w * (1 + t.lagRange * 1.6 * noise1(along / 17, id, c.salt ^ 0x3a7));
    // The belt's edge wavers, so bends in an even valley do not end on one line.
    const side = (room: number, key: number) =>
      Math.min(room, t.maxRoom * w * (1 + 0.55 * noise1(along / 11, id, c.salt ^ key)));
    b.left[i] = side(c.left[i]!, 0x71);
    b.right[i] = side(c.right[i]!, 0x72);
  }
  blur(b.left, 2);
  blur(b.right, 2);
  blur(b.rate, 2);
  return b;
}

/** Smooth value noise in the plane, −1 to 1. */
function noise2(x: number, y: number, salt: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = x - i;
  const g = y - j;
  const u = f * f * (3 - 2 * f);
  const v = g * g * (3 - 2 * g);
  const a = hash3(i, j, salt);
  const b = hash3(i + 1, j, salt);
  const c = hash3(i, j + 1, salt);
  const d = hash3(i + 1, j + 1, salt);
  return 2 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) - 1;
}

/** How readily the ground gives at a point, about 0.05 to 1.9. */
function erodibility(x: number, y: number, width: number, salt: number): number {
  const t = MEANDER_TUNING;
  const [p0, p1, p2] = t.patches;
  const v =
    t.variation[0] * noise2(x / (p0 * width), y / (p0 * width), salt) +
    t.variation[1] * noise2(x / (p1 * width), y / (p1 * width), salt ^ 0x1b3);
  const plug = smoothstep(
    t.plug[0],
    t.plug[1],
    noise2(x / (p2 * width), y / (p2 * width), salt ^ 0x5d1),
  );
  return Math.min(1.9, exact.exp(v)) * (1 - (1 - t.plugRate) * plug);
}

/** The axis from section `from` to `to` as a smooth curve at the points' spacing, a little bent. */
function startLine(b: Belt, from: number, to: number, id: number, salt: number): Line {
  const t = MEANDER_TUNING;
  let l = lineOf(256);
  const push = (x: number, y: number, a: number) => {
    l = grown(l, l.n + 1);
    l.x[l.n] = x;
    l.y[l.n] = y;
    l.a[l.n++] = a;
  };
  for (let i = from; i < to; i++) {
    const i0 = Math.max(0, i - 1);
    const i3 = Math.min(b.n - 1, i + 2);
    const w = 0.5 * (b.width[i]! + b.width[i + 1]!);
    const cuts = Math.max(1, Math.round(b.length[i]! / spacingAt(w)));
    for (let q = 0; q < cuts; q++) {
      const f = q / cuts;
      const f2 = f * f;
      const f3 = f2 * f;
      const h0 = 0.5 * (-f3 + 2 * f2 - f);
      const h1 = 0.5 * (3 * f3 - 5 * f2 + 2);
      const h2 = 0.5 * (-3 * f3 + 4 * f2 + f);
      const h3 = 0.5 * (f3 - f2);
      const s = b.s[i]! + f * b.length[i]!;
      const ends = Math.min(1, Math.min(s - b.s[from]!, b.s[to]! - s) / (t.ends * w));
      const at = b.turns[i]! + (b.turns[i + 1]! - b.turns[i]!) * f;
      const y =
        t.start *
        w *
        ends *
        Math.min(1, 3 * (b.rate[i]! + (b.rate[i + 1]! - b.rate[i]!) * f)) *
        (1.5 * noise1(at / 6.5, id, salt ^ 0x11) + noise1(at / 2.9, id, salt ^ 0x12));
      push(
        h0 * b.x[i0]! + h1 * b.x[i]! + h2 * b.x[i + 1]! + h3 * b.x[i3]! - y * b.ty[i]!,
        h0 * b.y[i0]! + h1 * b.y[i]! + h2 * b.y[i + 1]! + h3 * b.y[i3]! + y * b.tx[i]!,
        i + f,
      );
    }
  }
  push(b.x[to]!, b.y[to]!, to);
  return l;
}

function spacingAt(width: number): number {
  return Math.max(MEANDER_TUNING.minSpacing, MEANDER_TUNING.spacing * width);
}

/**
 * One iteration: every point but the ends moves toward its outer bank. True where the river flows
 * across its valley or back up it somewhere, without which it has no necks.
 */
function step(l: Line, b: Belt, inflow: number): boolean {
  const t = MEANDER_TUNING;
  const { rate: speed, maxStep, omega, gamma, stiff, brake, ends: taper } = t;
  const { x, y, a, e, m, n } = l;
  const { x: bx, y: by, tx, ty, length, width, left, right, rate, lag, s } = b;
  const last = b.n - 2;
  const start = s[a[0]!]!;
  const end = s[a[n - 1]!]!;
  const sharp = 1 / (t.sharpest * t.sharpest);
  let ux = x[1]! - x[0]!;
  let uy = y[1]! - y[0]!;
  let ul = Math.max(1e-6, Math.sqrt(ux * ux + uy * uy));
  let conv = inflow;
  let before = 0;
  let across = false;
  for (let i = 1; i + 1 < n; i++) {
    const hx = x[i]!;
    const hy = y[i]!;
    const vx = x[i + 1]! - hx;
    const vy = y[i + 1]! - hy;
    const vl = Math.max(1e-6, Math.sqrt(vx * vx + vy * vy));
    // Where on the axis: up or down it from the section it was at.
    let j = Math.min(last, a[i]! | 0);
    let along = (hx - bx[j]!) * tx[j]! + (hy - by[j]!) * ty[j]!;
    if (along < 0)
      while (along < 0 && j > 0) {
        j--;
        along = (hx - bx[j]!) * tx[j]! + (hy - by[j]!) * ty[j]!;
      }
    else
      while (along > length[j]! && j < last) {
        j++;
        along = (hx - bx[j]!) * tx[j]! + (hy - by[j]!) * ty[j]!;
      }
    const f = Math.min(1, Math.max(0, along / length[j]!));
    a[i] = j + f;
    const w = width[j]! + (width[j + 1]! - width[j]!) * f;
    // The turn (positive to the left) and the water upstream.
    const cx = ux + vx;
    const cy = uy + vy;
    const cl = Math.max(1e-6, Math.sqrt(cx * cx + cy * cy));
    const bend = (2 * w * (ux * vy - uy * vx)) / (ul * vl * cl);
    const r0 = bend / Math.sqrt(1 + bend * bend * sharp);
    // e^−q by its series: off by 0.001 at the usual q of 0.85, by 0.011 at q = 3.
    const q = ul / (lag[j]! + (lag[j + 1]! - lag[j]!) * f);
    const decay = 1 / (1 + q * (1 + q * (0.5 + q * (0.1667 + q * 0.0417))));
    // The integral over the span of a line from `before` to `r0`.
    const share = (1 - decay) / q;
    conv = conv * decay + r0 * (1 - share) + before * (share - decay);
    before = r0;
    let moved = 0;
    const r = rate[j]! + (rate[j + 1]! - rate[j]!) * f;
    if (r > 0) {
      const lx = -ty[j]!;
      const ly = tx[j]!;
      if (cx * ly - cy * lx < 0.3 * cl) across = true;
      const at = s[j]! + f * length[j]!;
      const ends = Math.min(at - start, end - at) / (taper * w);
      const k = speed * r * (ends < 1 ? Math.max(0, ends * ends * (3 - 2 * ends)) : 1);
      // What the water drives: against the side of the room it stalls. To the right of the flow is
      // toward the outer bank of a turn to the left.
      let drive = k * e[i]! * gamma * conv;
      const off = (hx - bx[j]!) * lx + (hy - by[j]!) * ly;
      const room =
        drive * (cy * lx - cx * ly) > 0
          ? left[j]! + (left[j + 1]! - left[j]!) * f - off
          : right[j]! + (right[j + 1]! - right[j]!) * f + off;
      if (room < brake * w) drive *= Math.max(0, room / (brake * w));
      const d =
        Math.min(maxStep, Math.max(-maxStep, drive + k * Math.max(e[i]!, stiff) * omega * bend)) *
        w;
      x[i] = hx + (d * cy) / cl;
      y[i] = hy - (d * cx) / cl;
      moved = -d;
    }
    m[i] = m[i]! * t.memory + moved;
    ux = vx;
    uy = vy;
    ul = vl;
  }
  return across;
}

/** Even spacing: long spans get a point on the curve through their neighbors, short ones lose one. */
function regrid(l: Line, b: Belt, spare: Line): [Line, Line] {
  const { n, x, y, a, e, m } = l;
  let out = grown(spare, 2 * n + 32);
  let k = 0;
  // The last point kept, and the one before it.
  let p = 0;
  let h = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ds = spacingAt(b.width[Math.min(b.n - 1, (a[i]! + 0.5) | 0)]!);
      const dx = x[i]! - x[p]!;
      const dy = y[i]! - y[p]!;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.3 * ds * ds) {
        // Too near the last one: it goes, or before the line's end the last one does.
        if (i < n - 1) continue;
        if (k > 1) k--;
      } else if (d2 > 1.9 * ds * ds) {
        const cuts = Math.max(2, Math.round(Math.sqrt(d2) / ds));
        if (k + cuts + 2 > out.x.length) {
          out.n = k;
          out = grown(out, 2 * (k + cuts));
        }
        // On the curve only where the spans beside it are of a like length: else on the chord.
        const o = Math.min(n - 1, i + 1);
        const ha = exact.pow(x[p]! - x[h]!, 2) + exact.pow(y[p]! - y[h]!, 2);
        const hb = exact.pow(x[o]! - x[i]!, 2) + exact.pow(y[o]! - y[i]!, 2);
        const curve = cuts === 2 && ha > 0.25 * d2 && hb > 0.25 * d2 ? 0.0625 : 0;
        for (let q = 1; q < cuts; q++) {
          const f = q / cuts;
          out.x[k] = x[p]! + dx * f + curve * (x[p]! + x[i]! - x[h]! - x[o]!);
          out.y[k] = y[p]! + dy * f + curve * (y[p]! + y[i]! - y[h]! - y[o]!);
          out.a[k] = a[p]! + (a[i]! - a[p]!) * f;
          out.e[k] = e[p]! + (e[i]! - e[p]!) * f;
          out.m[k++] = m[p]! + (m[i]! - m[p]!) * f;
        }
      }
    }
    if (k + 2 > out.x.length) {
      out.n = k;
      out = grown(out, 2 * k);
    }
    out.x[k] = x[i]!;
    out.y[k] = y[i]!;
    out.a[k] = a[i]!;
    out.e[k] = e[i]!;
    out.m[k++] = m[i]!;
    h = p;
    p = i;
  }
  out.n = k;
  return [out, l];
}

/**
 * A part of the line taken out: the points between `from` and `to`, joined by a channel that bows
 * to its left by `bow` of its length.
 */
interface Cut {
  from: number;
  to: number;
  bow: number;
}

/** A loop cut off with the share `left` of the iterations still to come. */
interface Loop {
  left: number;
  x: number[];
  y: number[];
  a: number[];
  m: number[];
}

/** The points `ids` of the line as a loop. */
function loopOf(l: Line, ids: readonly number[], left: number): Loop {
  const o: Loop = { left, x: [], y: [], a: [], m: [] };
  for (const i of ids) {
    o.x.push(l.x[i]!);
    o.y.push(l.y[i]!);
    o.a.push(l.a[i]!);
    o.m.push(l.m[i]!);
  }
  return o;
}

/** Takes the cuts, in order and apart from each other, out of the line and rounds the joints. */
function cutOut(l: Line, b: Belt, spare: Line, cuts: readonly Cut[]): [Line, Line] {
  let out = grown(spare, l.n + 64);
  let k = 0;
  let c = 0;
  const put = (x: number, y: number, a: number, e: number, m: number) => {
    if (k + 1 > out.x.length) {
      out.n = k;
      out = grown(out, 2 * k);
    }
    out.x[k] = x;
    out.y[k] = y;
    out.a[k] = a;
    out.e[k] = e;
    out.m[k++] = m;
  };
  const joints: [number, number][] = [];
  for (let i = 0; i < l.n; i++) {
    put(l.x[i]!, l.y[i]!, l.a[i]!, l.e[i]!, l.m[i]!);
    if (c >= cuts.length || cuts[c]!.from !== i) continue;
    const j = cuts[c++]!.to;
    const start = k - 1;
    const ds = spacingAt(b.width[Math.min(b.n - 1, Math.round(l.a[i]!))]!);
    const dx = l.x[j]! - l.x[i]!;
    const dy = l.y[j]! - l.y[i]!;
    const n = Math.max(1, Math.round(Math.sqrt(dx * dx + dy * dy) / ds));
    for (let q = 1; q < n; q++) {
      const f = q / n;
      const y = 4 * f * (1 - f) * cuts[c - 1]!.bow;
      put(
        l.x[i]! + dx * f - dy * y,
        l.y[i]! + dy * f + dx * y,
        l.a[i]! + (l.a[j]! - l.a[i]!) * f,
        1,
        0,
      );
    }
    joints.push([start, k]);
    i = j - 1;
  }
  out.n = k;
  for (const [p, q] of joints)
    for (let pass = 0; pass < 4; pass++) {
      let hx = out.x[Math.max(0, p - 4)]!;
      let hy = out.y[Math.max(0, p - 4)]!;
      for (let i = Math.max(1, p - 3); i <= Math.min(k - 2, q + 3); i++) {
        const x = out.x[i]!;
        const y = out.y[i]!;
        out.x[i] = 0.5 * x + 0.25 * (hx + out.x[i + 1]!);
        out.y[i] = 0.5 * y + 0.25 * (hy + out.y[i + 1]!);
        hx = x;
        hy = y;
      }
    }
  return [out, l];
}

/** Points by the square of the plane they lie in, for a search of what is near. */
class Near {
  private head = new Int32Array(1 << 12);
  private next = new Int32Array(1 << 12);
  private mask = 0;
  private size = 1;
  n = 0;

  /** Empties it for about `count` points and searches up to `reach` m. */
  reset(count: number, reach: number): void {
    let size = 1 << 8;
    while (size < 2 * count) size <<= 1;
    if (this.head.length < size) this.head = new Int32Array(size);
    if (this.next.length < count) this.next = new Int32Array(Math.ceil(1.5 * count));
    this.head.fill(-1, 0, size);
    this.mask = size - 1;
    this.size = 1 / (2 * reach);
    this.n = 0;
  }

  /** Adds point `i` at (x, y); each `i` once, in order. */
  add(i: number, x: number, y: number): void {
    if (i >= this.next.length) {
      const next = new Int32Array(2 * i);
      next.set(this.next);
      this.next = next;
    }
    const h = this.slot(Math.floor(x * this.size), Math.floor(y * this.size));
    this.next[i] = this.head[h]!;
    this.head[h] = i;
    this.n = i + 1;
  }

  private slot(i: number, j: number): number {
    const h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663);
    return (h ^ (h >>> 13)) & this.mask;
  }

  /**
   * The point nearest to (x, y) within `reach` m of it (at most the reach it was emptied for) and
   * no farther along than `limit` by `along`; −1 where there is none.
   */
  find(
    px: ArrayLike<number>,
    py: ArrayLike<number>,
    x: number,
    y: number,
    reach: number,
    along: ArrayLike<number> | null,
    limit: number,
  ): number {
    // A disc no wider than a square touches two by two of them.
    const i = Math.floor(x * this.size - 0.5);
    const j = Math.floor(y * this.size - 0.5);
    let best = reach * reach;
    let who = -1;
    for (let q = 0; q < 4; q++)
      for (let p = this.head[this.slot(i + (q & 1), j + (q >> 1))]!; p >= 0; p = this.next[p]!) {
        const dx = px[p]! - x;
        const dy = py[p]! - y;
        const d = dx * dx + dy * dy;
        if (d < best && (along === null || along[p]! < limit)) {
          best = d;
          who = p;
        }
      }
    return who;
  }
}

/** Scratch for the searches: a river at a time uses it. */
const NEAR = new Near();
const ALONG = { s: new Float64Array(1 << 12), kept: new Int32Array(1 << 12) };

/** The line's necks: where it comes back to itself, from upstream down, with the loops cut there. */
function necks(l: Line, b: Belt, left: number, loops: Loop[]): Cut[] {
  const t = MEANDER_TUNING;
  const { n, x, y, a } = l;
  const near = NEAR;
  near.reset(n, t.neck * b.maxWidth);
  // Distance along the line as cut so far; infinite for the points cut off.
  if (ALONG.s.length < n) {
    ALONG.s = new Float64Array(2 * n);
    ALONG.kept = new Int32Array(2 * n);
  }
  const { s, kept } = ALONG;
  let count = 0;
  // The points before this one are in the search, those cut off left out: a point goes in once a
  // whole loop lies between it and the river's head, for until then it is no neck's other side.
  let known = 0;
  s[0] = 0;
  const cuts: Cut[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const p = kept[count - 1]!;
      const dx = x[i]! - x[p]!;
      const dy = y[i]! - y[p]!;
      s[i] = s[p]! + Math.sqrt(dx * dx + dy * dy);
    }
    const k = Math.min(b.n - 1, (a[i]! + 0.5) | 0);
    if (b.rate[k]! > 0) {
      const w = b.width[k]!;
      const limit = s[i]! - t.minLoop * w;
      for (; known < i && (s[known]! < limit || s[known] === Infinity); known++)
        if (s[known]! < limit) near.add(known, x[known]!, y[known]!);
      const j = near.find(x, y, x[i]!, y[i]!, t.neck * w, s, limit);
      if (j >= 0) {
        const loop = [i];
        while (kept[count - 1]! !== j) {
          const q = kept[--count]!;
          s[q] = Infinity;
          loop.push(q);
        }
        loop.push(j);
        loops.push(loopOf(l, loop.reverse(), left));
        while (cuts.length > 0 && cuts[cuts.length - 1]!.from >= j) cuts.pop();
        cuts.push({ from: j, to: i, bow: 0 });
        s[i] = s[j]! + Math.sqrt(exact.pow(x[i]! - x[j]!, 2) + exact.pow(y[i]! - y[j]!, 2));
      }
    }
    kept[count++] = i;
  }
  return cuts;
}

/** Now and then a flood takes the short way over a point bar. */
function chutes(
  l: Line,
  b: Belt,
  id: number,
  salt: number,
  it: number,
  left: number,
  loops: Loop[],
): Cut[] {
  const t = MEANDER_TUNING;
  const { n, x, y, a } = l;
  const cuts: Cut[] = [];
  for (let i = 4; i < n - 4; i++) {
    const k = Math.min(b.n - 1, Math.round(a[i]!));
    if (hash3(i, it * 4099 + id, salt ^ 0xc47) > t.chuteChance * b.rate[k]!) continue;
    const w = b.width[k]!;
    let arc = 0;
    let to = -1;
    let best: number = t.chuteRatio[0];
    for (let j = i + 1; j < n - 4 && arc < t.chuteLoop[1] * w; j++) {
      arc += Math.sqrt(exact.pow(x[j]! - x[j - 1]!, 2) + exact.pow(y[j]! - y[j - 1]!, 2));
      if (arc < t.chuteLoop[0] * w) continue;
      const chord = Math.sqrt(exact.pow(x[j]! - x[i]!, 2) + exact.pow(y[j]! - y[i]!, 2));
      const ratio = arc / Math.max(chord, 1e-6);
      if (chord < 2.2 * w || ratio > t.chuteRatio[1] || ratio <= best) continue;
      best = ratio;
      to = j;
    }
    if (to < 0) continue;
    // A single bend: every point of it on one side of the way across.
    const dx = x[to]! - x[i]!;
    const dy = y[to]! - y[i]!;
    let side = 0;
    let single = true;
    for (let j = i + 1; j < to && single; j++) {
      const c = Math.sign(dx * (y[j]! - y[i]!) - dy * (x[j]! - x[i]!));
      if (side === 0) side = c;
      else if (c !== side) single = false;
    }
    if (!single) continue;
    cuts.push({ from: i, to, bow: side * t.chuteBow });
    loops.push(
      loopOf(
        l,
        Array.from({ length: to - i + 1 }, (_, q) => i + q),
        left,
      ),
    );
    i = to + 6;
  }
  return cuts;
}

/** Where the line crosses itself, exactly: the parts between the crossings, from upstream down. */
function crossings(l: Line): Cut[] {
  const { n, x, y } = l;
  let longest = 1;
  for (let i = 1; i < n; i++)
    longest = Math.max(longest, exact.pow(x[i]! - x[i - 1]!, 2) + exact.pow(y[i]! - y[i - 1]!, 2));
  // Spans that cross start within two of their lengths of each other.
  const cell = 2 * Math.sqrt(longest);
  const cuts: Cut[] = [];
  let floor = 0;
  const cellOf = (v: number) => Math.floor(v / cell);
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number) => i * 1048576 + j;
  for (let i = 0; i + 1 < n; i++) {
    const cx = cellOf(x[i]!);
    const cy = cellOf(y[i]!);
    let hit = -1;
    for (let p = -1; p <= 1; p++)
      for (let q = -1; q <= 1; q++)
        for (const j of grid.get(key(cx + p, cy + q)) ?? []) {
          if (j < floor || j > i - 2 || (hit >= 0 && j >= hit)) continue;
          if (cross(x, y, i, j)) hit = j;
        }
    if (hit >= 0) {
      cuts.push({ from: hit, to: i + 1, bow: 0 });
      floor = i + 1;
    }
    const k = key(cx, cy);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  }
  return cuts;
}

/** Whether the spans after points `i` and `j` cross. */
function cross(x: Float64Array, y: Float64Array, i: number, j: number): boolean {
  const turn = (a: number, b: number, c: number) =>
    (x[b]! - x[a]!) * (y[c]! - y[a]!) - (y[b]! - y[a]!) * (x[c]! - x[a]!);
  return (
    turn(i, i + 1, j) * turn(i, i + 1, j + 1) < 0 && turn(j, j + 1, i) * turn(j, j + 1, i + 1) < 0
  );
}

/** The river between two sections of its axis, its ends held, after all its iterations. */
function migrated(
  b: Belt,
  from: number,
  to: number,
  id: number,
  salt: number,
  loops: Loop[],
): Line {
  const t = MEANDER_TUNING;
  let peak = 0;
  for (let i = from; i <= to; i++) peak = Math.max(peak, b.rate[i]!);
  // Rivers differ in age as well.
  const age = (0.85 + 0.3 * hash3(id, from, salt ^ 0x9d)) * (t.few + (1 - t.few) * peak);
  const iterations = Math.round(t.iterations * age);
  const ground = (salt ^ Math.imul(id + 1, 0x9e3779b1)) | 0;
  let l = startLine(b, from, to, id, salt);
  let spare = lineOf(l.x.length);
  const cut = (cuts: readonly Cut[]) => {
    if (cuts.length > 0) [l, spare] = cutOut(l, b, spare, cuts);
    return cuts.length > 0;
  };
  for (let it = 0; it < iterations; it++) {
    if (it % t.refresh === 0) {
      const { x, y, a, e, n } = l;
      for (let i = 0; i < n; i++)
        e[i] = erodibility(x[i]!, y[i]!, b.width[(a[i]! + 0.5) | 0]!, ground);
    }
    const across = step(l, b, t.inflow * noise1(it / t.inflowTurn, id, salt ^ 0x2f1));
    if (it % 2 === 1) [l, spare] = regrid(l, b, spare);
    const left = 1 - it / iterations;
    if (across && it % t.neckEvery === t.neckEvery - 1) cut(necks(l, b, left, loops));
    if (it % t.chuteEvery === t.chuteEvery - 1) cut(chutes(l, b, id, salt, it, left, loops));
  }
  [l, spare] = regrid(l, b, spare);
  for (let k = 0; k < 6 && cut(necks(l, b, 0, loops)); k++);
  return l;
}

export function migrateRiver(axis: PlanPoint[], id: number, c: MeanderContext): MeanderResult {
  const t = MEANDER_TUNING;
  const n = axis.length;
  const plane = new Plane(axis[n >> 1]!, c.radius);
  if (n < 3) return { line: axis, oxbows: [] };
  const b = beltOf(axis, id, c, plane);
  // Stretches that meander, with the still ones between them along the axis' own sections.
  const loops: Loop[] = [];
  let l = lineOf(n + 16);
  let last = 0;
  let moved = false;
  const still = (to: number) => {
    l = grown(l, l.n + to - last);
    for (; last < to; last++) {
      l.x[l.n] = b.x[last]!;
      l.y[l.n] = b.y[last]!;
      l.a[l.n++] = last;
    }
  };
  for (let i = 0; i < n; i++) {
    if (b.rate[i]! < t.leastRate) continue;
    let to = i;
    // Gaps of a few sections do not end a stretch.
    for (let k = i + 1; k < n && k <= to + 4; k++) if (b.rate[k]! >= t.leastRate) to = k;
    const from = Math.max(last, i - 1);
    to = Math.min(n - 1, to + 1);
    i = to;
    if (b.turns[to]! - b.turns[from]! < t.shortest) continue;
    still(from);
    const part = migrated(b, from, to, id, c.salt, loops);
    // The last point opens the next stretch.
    const count = part.n - 1;
    l = grown(l, l.n + count);
    for (const k of ['x', 'y', 'a', 'm'] as const) l[k].set(part[k].subarray(0, count), l.n);
    l.n += count;
    last = to;
    moved = true;
  }
  if (!moved) return { line: axis, oxbows: [] };
  still(n);
  for (let k = 0; k < 6; k++) {
    const cuts = crossings(l);
    if (cuts.length === 0) break;
    [l] = cutOut(l, b, lineOf(l.n), cuts);
  }
  return { line: finished(l, b, axis, plane), oxbows: lakes(l, b, loops, axis, plane, c) };
}

/** The fields of the axis at section `a`: width and place among the network's points. */
function attributes(axis: readonly PlanPoint[], a: number): [number, number, number] {
  const i = Math.min(axis.length - 2, Math.max(0, Math.floor(a)));
  const f = a - i;
  const p = axis[i]!;
  const q = axis[i + 1]!;
  const mix = (k: number) => p[k]! + (q[k]! - p[k]!) * f;
  return [mix(3), mix(4), mix(5)];
}

/** The line back on the sphere, its place along the axis never running back upstream. */
function finished(l: Line, b: Belt, axis: readonly PlanPoint[], plane: Plane): PlanPoint[] {
  const n = l.n;
  // Between the farthest place reached so far and the nearest still to come.
  const place = new Float64Array(n);
  let far = 0;
  for (let i = 0; i < n; i++) place[i] = far = Math.max(far, l.a[i]!);
  let least = b.n - 1;
  for (let i = n - 1; i >= 0; i--) {
    least = Math.min(least, l.a[i]!);
    place[i] = 0.5 * (place[i]! + least);
  }
  // Even out the steps: a mean over a window that shrinks at the ends keeps the order.
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i]! + place[i]!;
  // The points of the cubic B-spline over the line: round bends for the curve drawn through them.
  const round = (v: Float64Array, i: number) =>
    i === 0 || i === n - 1 ? v[i]! : (v[i - 1]! + 4 * v[i]! + v[i + 1]!) / 6;
  const out: PlanPoint[] = [];
  for (let i = 0; i < n; i++) {
    const h = Math.min(6, i, n - 1 - i);
    const a = Math.min(b.n - 1, (sum[i + h + 1]! - sum[i - h]!) / (2 * h + 1));
    out.push([...plane.from(round(l.x, i), round(l.y, i)), ...attributes(axis, a), l.m[i]!]);
  }
  out[0] = [...axis[0]!.slice(0, 6), 0];
  out[n - 1] = [...axis[axis.length - 1]!.slice(0, 6), 0];
  return out;
}

/** The loops that stay as lakes: the latest ones, where neither river nor newer lake lies now. */
function lakes(
  l: Line,
  b: Belt,
  loops: Loop[],
  axis: readonly PlanPoint[],
  plane: Plane,
  c: MeanderContext,
): PlanPoint[][] {
  const t = MEANDER_TUNING;
  const out: PlanPoint[][] = [];
  const x = Array.from(l.x.subarray(0, l.n));
  const y = Array.from(l.y.subarray(0, l.n));
  const near = NEAR;
  near.reset(l.n, 1.25 * b.maxWidth);
  for (let i = 0; i < l.n; i++) near.add(i, x[i]!, y[i]!);
  loops.sort((p, q) => p.left - q.left);
  for (const o of loops) {
    if (o.left > t.lasting) break;
    // They silt up one by one.
    if (hash3(Math.round(o.x[0]!), Math.round(o.y[0]!), 0x5e1) < o.left / t.lasting) continue;
    // The longest part that is clear, on the valley's floor.
    let from = 0;
    let to = -1;
    let start = 0;
    for (let i = 0; i <= o.x.length; i++) {
      if (i < o.x.length) {
        const k = Math.min(b.n - 2, Math.floor(o.a[i]!));
        const w = b.width[k]!;
        const off = (o.y[i]! - b.y[k]!) * b.tx[k]! - (o.x[i]! - b.x[k]!) * b.ty[k]!;
        const side = off > 0 ? c.floorLeft : c.floorRight;
        const floor = Math.max(side[k]!, side[k + 1]!);
        if (
          Math.abs(off) < floor + t.offFloor * w &&
          near.find(x, y, o.x[i]!, o.y[i]!, 1.2 * w, null, 0) < 0
        )
          continue;
      }
      if (i - 1 - start > to - from) {
        from = start;
        to = i - 1;
      }
      start = i + 1;
    }
    if (to - from < 2) continue;
    // Along the B-spline over the loop, three points to a span: a lake is drawn as it is here.
    const line: PlanPoint[] = [];
    const place = attributes(axis, o.a[from]!);
    let length = 0;
    for (let i = 3 * from; i <= 3 * to; i++) {
      const k = Math.floor(i / 3);
      const f = i / 3 - k;
      const g = 1 - f;
      const f2 = f * f;
      const f3 = f2 * f;
      const w0 = (g * g * g) / 6;
      const w1 = (3 * f3 - 6 * f2 + 4) / 6;
      const w2 = (-3 * f3 + 3 * f2 + 3 * f + 1) / 6;
      const w3 = f3 / 6;
      const at = (v: readonly number[], q: number) => v[Math.min(to, Math.max(from, q))]!;
      const read = (v: readonly number[]) =>
        w0 * at(v, k - 1) + w1 * at(v, k) + w2 * at(v, k + 1) + w3 * at(v, k + 2);
      line.push([...plane.from(read(o.x), read(o.y)), ...place, read(o.m)]);
      if (i % 3 === 0 && k > from)
        length += exact.hypot(o.x[k]! - o.x[k - 1]!, o.y[k]! - o.y[k - 1]!);
    }
    if (length < t.minOxbow * line[0]![3]!) continue;
    out.push(line);
    for (let i = from; i <= to; i++) {
      near.add(x.length, o.x[i]!, o.y[i]!);
      x.push(o.x[i]!);
      y.push(o.y[i]!);
    }
  }
  return out;
}

/**
 * The room of every river's axis among its neighbors: where another river's axis runs beside it,
 * each has the ground up to a line between them, shared by their widths. Rivers whose valleys meet
 * keep apart, and near a confluence both run straight to it.
 */
export function riverRooms(
  axes: readonly ValleyAxis[],
  radius: number,
  rate: (u: number) => number,
): { left: Float32Array; right: Float32Array }[] {
  const reach = 2200;
  const cell = reach / radius;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number, k: number) => (i * 2048 + j) * 2048 + k;
  const at = (v: number) => Math.floor(v / cell) + 1024;
  // Sections by cell: river and section in one number.
  axes.forEach((axis, k) =>
    axis.points.forEach((p, i) => {
      const c = key(at(p[0]!), at(p[1]!), at(p[2]!));
      const list = grid.get(c);
      if (list) list.push(k * 65536 + i);
      else grid.set(c, [k * 65536 + i]);
    }),
  );
  return axes.map((axis, k) => {
    const [some, full] = MEANDER_TUNING.minRoom;
    const least = (v: number, i: number) => {
      const p = axis.points[i]!;
      return Math.max(v, p[3]! * (some + (full - some) * rate(p[4]!)));
    };
    const left = Float32Array.from(axis.left, least);
    const right = Float32Array.from(axis.right, least);
    const n = axis.points.length;
    axis.points.forEach((p, i) => {
      const a = axis.points[Math.max(0, i - 1)]!;
      const b = axis.points[Math.min(n - 1, i + 1)]!;
      let tx = b[0]! - a[0]!;
      let ty = b[1]! - a[1]!;
      let tz = b[2]! - a[2]!;
      const tl = hypot3(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      const nx = p[1]! * tz - p[2]! * ty;
      const ny = p[2]! * tx - p[0]! * tz;
      const nz = p[0]! * ty - p[1]! * tx;
      const x = at(p[0]!);
      const y = at(p[1]!);
      const z = at(p[2]!);
      for (let c = 0; c < 27; c++) {
        const list = grid.get(
          key(x + (c % 3) - 1, y + (((c / 3) | 0) % 3) - 1, z + ((c / 9) | 0) - 1),
        );
        if (!list) continue;
        for (const id of list) {
          const o = Math.floor(id / 65536);
          if (o === k) continue;
          const q = axes[o]!.points[id % 65536]!;
          const dx = q[0]! - p[0]!;
          const dy = q[1]! - p[1]!;
          const dz = q[2]! - p[2]!;
          const side = (dx * nx + dy * ny + dz * nz) * radius;
          const along = Math.abs(dx * tx + dy * ty + dz * tz) * radius;
          const off = Math.abs(side);
          if (along > Math.max(150, 0.6 * off)) continue;
          const room = Math.max(0, (off * p[3]!) / (p[3]! + q[3]!) - 0.6 * p[3]!);
          if (side > 0) left[i] = Math.min(left[i]!, room);
          else right[i] = Math.min(right[i]!, room);
        }
      }
    });
    return { left, right };
  });
}
