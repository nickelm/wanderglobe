/**
 * The first step of the parchment map (WP-2.295): the relief as a soft wash and hachures, the
 * waters with their shore lines, the fields, and the woods as small drawn trees.
 */
import type { Rng } from '../../../core/rng';
import { contours, easeLine, gridAt, lengthOf, smoothLine, thinLine } from './ink';
import type { Pen, XY } from './ink';
import { INK, toPixel } from './layout';
import type { ParchmentLayout } from './layout';
import { lineOf, OpenSign, TreeSign, WayForm, WaySign } from './sheet';
import type { ParchmentSheet, SheetLines } from './sheet';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Line k of `l` in pixels. */
export function pixelLine(l: ParchmentLayout, lines: SheetLines, k: number): number[] {
  const own = lineOf(lines, k);
  const out: number[] = new Array(own.length);
  for (let i = 0; i < own.length; i += 2) {
    const [x, y] = toPixel(l, own[i]!, own[i + 1]!);
    out[i] = x;
    out[i + 1] = y;
  }
  return out;
}

/** A way's width (px): its own, and never less than it takes to see it. */
export function wayWidth(l: ParchmentLayout, sign: number): number {
  const { u } = l;
  const true_ = (m: number) => m / l.metersPerPixel;
  switch (sign) {
    case WaySign.Main:
      return Math.max(4.2 * u, true_(7));
    case WaySign.Local:
      return Math.max(3.1 * u, true_(5));
    case WaySign.Track:
    case WaySign.Old:
      return Math.max(1.9 * u, true_(2.6));
    default:
      return Math.max(1.5 * u, true_(1.2));
  }
}

/** Where ink of the second step will lie, at a quarter of the picture's size. */
export class Kept {
  readonly n: number;
  private readonly data: Uint8ClampedArray;
  constructor(l: ParchmentLayout, draw: (ctx: OffscreenCanvasRenderingContext2D) => void) {
    this.n = Math.ceil(l.size / 4);
    const c = new OffscreenCanvas(this.n, this.n);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.scale(0.25, 0.25);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    draw(ctx);
    this.data = ctx.getImageData(0, 0, this.n, this.n).data;
  }
  at(x: number, y: number): number {
    const i = Math.floor(x / 4);
    const j = Math.floor(y / 4);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return 0;
    return this.data[(j * this.n + i) * 4 + 3]! / 255;
  }
  /** The mean over a box. */
  box(x0: number, y0: number, x1: number, y1: number): number {
    let s = 0;
    let n = 0;
    for (let y = y0 + 2; y < y1; y += 4)
      for (let x = x0 + 2; x < x1; x += 4) {
        s += this.at(x, y);
        n++;
      }
    return n ? s / n : 0;
  }
}

/**
 * Strokes the ways, the waters and the houses into a mask, `more` px wider than they are drawn;
 * with `crofts` the settlements' plots too, where no wood stands.
 */
export function keptGround(
  s: ParchmentSheet,
  l: ParchmentLayout,
  more: number,
  crofts = false,
): Kept {
  return new Kept(l, (ctx) => {
    const line = (pts: XY, w: number) => {
      ctx.lineWidth = w + 2 * more;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
      ctx.stroke();
    };
    for (let k = 0; k < s.waySign.length; k++)
      if (s.wayForm[k] !== WayForm.Tunnel && s.wayForm[k] !== WayForm.Water)
        line(pixelLine(l, s.ways, k), wayWidth(l, s.waySign[k]!));
    for (let k = 0; k < s.riverDry.length; k++) {
      let w = 0;
      for (let i = s.rivers.offsets[k]!; i < s.rivers.offsets[k + 1]!; i++)
        w = Math.max(w, s.riverWidth[i]!);
      line(pixelLine(l, s.rivers, k), riverPixels(l, w));
    }
    for (const p of s.places) {
      for (let k = 0; crofts && k + 1 < p.plots.offsets.length; k++) {
        const ring = pixelLine(l, p.plots, k);
        ctx.beginPath();
        for (let i = 0; i < ring.length; i += 2) ctx.lineTo(ring[i]!, ring[i + 1]!);
        ctx.fill();
      }
      for (let i = 0; i < p.houses.length; i += 7) {
        const [x, y] = toPixel(l, p.houses[i]!, p.houses[i + 1]!);
        ctx.beginPath();
        ctx.arc(x, y, Math.max(4 * l.u, p.houses[i + 4]! / l.metersPerPixel) + more, 0, 7);
        ctx.fill();
      }
      for (let k = 0; k + 1 < p.walls.offsets.length; k++) line(pixelLine(l, p.walls, k), 4 * l.u);
      if (!p.planned) {
        const [x, y] = toPixel(l, p.x, p.y);
        ctx.beginPath();
        ctx.arc(x, y, guessedTown(l, p).reach + 6 * l.u, 0, 7);
        ctx.fill();
      }
    }
  });
}

/** The roofs a settlement without a plan gets: how many, how far out, and how large (px). */
export function guessedTown(
  l: ParchmentLayout,
  p: ParchmentSheet['places'][number],
): { n: number; reach: number; size: number } {
  const least = [26, 17, 8, 4][p.tier]!;
  // On a near sheet a roof has a house's own size.
  const size = Math.max(l.u, 5.5 / l.metersPerPixel / 4.2);
  const own = (9 + 2.4 * Math.sqrt(least * 6)) * size;
  const reach = Math.min(2.2 * own, Math.max(own, (p.radius * 0.8) / l.metersPerPixel));
  return { n: Math.round(least * (reach / own) ** 2), reach, size };
}

/** How broad a river of `w` m is drawn (px). */
export const riverPixels = (l: ParchmentLayout, w: number): number =>
  Math.max((1.05 + 0.5 * Math.sqrt(w)) * l.u, w / l.metersPerPixel);

/** A small picture of a grid, drawn over the framed ground. */
function wash(
  pen: Pen,
  l: ParchmentLayout,
  side: number,
  n: number,
  cell: number,
  paint: (o: number, i: number, j: number, rgba: Uint8ClampedArray, at: number) => void,
): void {
  const c = new OffscreenCanvas(n, n);
  const cc = c.getContext('2d')!;
  const img = cc.createImageData(n, n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) paint(j * n + i, i, j, img.data, ((n - 1 - j) * n + i) * 4);
  cc.putImageData(img, 0, 0);
  // A sample's middle lies on its place.
  const px = cell / l.metersPerPixel;
  const a = l.size / 2 - (n / 2) * px;
  void side;
  pen.ctx.imageSmoothingEnabled = true;
  pen.ctx.imageSmoothingQuality = 'high';
  pen.ctx.drawImage(c, a, a, n * px, n * px);
}

/** A grid blurred twice by a box of `r` samples to each side. */
function blurred(g: Float32Array, n: number, r: number): Float32Array {
  let from = g;
  const pass = (src: Float32Array, step: number, lane: number) => {
    const out = new Float32Array(n * n);
    for (let k = 0; k < n; k++) {
      let sum = 0;
      const at = (i: number) => src[k * lane + clamp(i, 0, n - 1) * step]!;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        out[k * lane + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return out;
  };
  for (let k = 0; k < 2; k++) from = pass(pass(from, 1, n), n, 1);
  return from;
}

interface Slopes {
  h: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
  /** The slope nineteen in twenty of the dry samples lie under. */
  steep: number;
}

function slopesOf(s: ParchmentSheet): Slopes {
  const { n, cell } = s;
  const h = blurred(s.height, n, 2);
  const gx = new Float32Array(n * n);
  const gy = new Float32Array(n * n);
  const all: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = j * n + i;
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const [c, d] = [Math.max(0, j - 1), Math.min(n - 1, j + 1)];
      gx[o] = (h[j * n + b]! - h[j * n + a]!) / ((b - a) * cell);
      gy[o] = (h[d * n + i]! - h[c * n + i]!) / ((d - c) * cell);
      if ((i + j) % 3 === 0 && s.depth[o]! <= 0) all.push(Math.hypot(gx[o]!, gy[o]!));
    }
  all.sort((a, b) => a - b);
  return { h, gx, gy, steep: all.length ? all[Math.floor(all.length * 0.95)]! : 0 };
}

/** Light from the north-west over the relief, as a brown wash, and a little lighter on its lit side. */
function shade(pen: Pen, l: ParchmentLayout, s: ParchmentSheet, r: Slopes): void {
  // Gentle country is drawn a little stronger than it is, steep country as it is.
  const k = clamp(0.5 / Math.max(r.steep, 1e-3), 1, 3.2);
  wash(pen, l, s.side, s.n, s.cell, (o, _i, _j, px, at) => {
    if (s.depth[o]! > 0) return;
    const gx = r.gx[o]! * k;
    const gy = r.gy[o]! * k;
    const len = Math.sqrt(1 + gx * gx + gy * gy);
    // The normal is (−gx, −gy, 1); the light stands north-west, 50° up.
    const lit = (gx * 0.4545 - gy * 0.4545 + 0.766) / len - 0.766;
    const a = lit < 0 ? clamp(-lit * 1.5, 0, 0.62) : clamp(lit * 0.9, 0, 0.3);
    const [cr, cg, cb] = lit < 0 ? [104, 70, 38] : [255, 246, 218];
    px[at] = cr;
    px[at + 1] = cg;
    px[at + 2] = cb;
    px[at + 3] = a * 255;
  });
}

/** Strokes down the slopes in rows, one row a step of height: heavier and closer where it is steep. */
function hachures(pen: Pen, l: ParchmentLayout, s: ParchmentSheet, r: Slopes, rnd: Rng): void {
  const { u } = l;
  const { n, cell } = s;
  const LEAST = 0.11;
  if (r.steep < LEAST) return;
  const px = cell / l.metersPerPixel;
  const grid = (v: number) => (v * l.metersPerPixel) / cell;
  const step = Math.max(1, 13 * u * l.metersPerPixel * clamp(r.steep, 0.16, 0.75));
  let lo = Infinity;
  let hi = -Infinity;
  for (let o = 0; o < n * n; o++)
    if (s.depth[o]! <= 0) {
      lo = Math.min(lo, r.h[o]!);
      hi = Math.max(hi, r.h[o]!);
    }
  const dark = new Path2D();
  const light = new Path2D();
  const mid = (n - 1) / 2;
  const X = (i: number) => l.size / 2 + (i - mid) * px;
  const Y = (j: number) => l.size / 2 - (j - mid) * px;
  for (let level = (Math.floor(lo / step) + 1) * step; level < hi; level += step) {
    for (const c of contours(r.h, n, level)) {
      const p = c.points;
      let next = rnd.range(1, 5) * u;
      let gone = 0;
      for (let i = 2; i < p.length; i += 2) {
        const [ax, ay, bx, by] = [p[i - 2]!, p[i - 1]!, p[i]!, p[i + 1]!];
        const long = Math.hypot(bx - ax, by - ay) * px;
        while (next <= gone + long) {
          const t = long > 0 ? (next - gone) / long : 0;
          let x = ax + (bx - ax) * t;
          let y = ay + (by - ay) * t;
          const gx = gridAt(r.gx, n, x, y);
          const gy = gridAt(r.gy, n, x, y);
          const g = Math.hypot(gx, gy);
          const strong = smooth(LEAST, 0.55, g);
          next += (6.2 - 2.1 * strong) * u * rnd.range(0.75, 1.3);
          // Gentle slopes get a stroke here and there, not rows.
          if (rnd.nextFloat() > smooth(LEAST, 0.3, g)) continue;
          const back = rnd.range(-0.28, 0.28) * Math.min(step / g, 15 * u * l.metersPerPixel);
          x += ((gx / g) * back) / cell;
          y += ((gy / g) * back) / cell;
          if (gridAt(s.depth, n, x, y) > -0.2) continue;
          const wood = gridAt(s.cover, s.coverN, x / 2, y / 2);
          if (wood > 0.3 && rnd.nextFloat() > 0.25 + strong * 0.5) continue;
          const reach = Math.min(0.84 * (step / g / l.metersPerPixel), 15 * u) * rnd.range(0.75, 1);
          const pts: number[] = [X(x), Y(y)];
          const m = 4;
          for (let q = 0; q < m; q++) {
            const dx = gridAt(r.gx, n, x, y);
            const dy = gridAt(r.gy, n, x, y);
            const d = Math.hypot(dx, dy) || 1;
            x -= (dx / d) * grid(reach / m);
            y -= (dy / d) * grid(reach / m);
            pts.push(X(x), Y(y));
          }
          // The side away from the light takes the heavier strokes.
          const away = (-gx + gy) / (g * Math.SQRT2);
          const w = (0.75 + 1.15 * strong) * (1 + 0.45 * away) * u;
          pen.stroke(away > -0.2 ? dark : light, pts, [w, w * 0.92, w * 0.72, w * 0.46, w * 0.16], {
            swell: 0,
          });
        }
        gone += long;
      }
    }
  }
  pen.ctx.fillStyle = 'rgba(70, 45, 24, 0.66)';
  pen.ctx.fill(dark);
  pen.ctx.fillStyle = 'rgba(92, 62, 36, 0.5)';
  pen.ctx.fill(light);
}

/** The waters' shores: closed lines in pixels. */
function shores(l: ParchmentLayout, s: ParchmentSheet): number[][] {
  // A rim of dry ground round the grid closes every shore, well outside the frame.
  const N = s.n + 2;
  const g = new Float32Array(N * N).fill(-1);
  for (let j = 0; j < s.n; j++) g.set(s.depth.subarray(j * s.n, (j + 1) * s.n), (j + 1) * N + 1);
  const px = s.cell / l.metersPerPixel;
  const mid = (N - 1) / 2;
  const out: number[][] = [];
  for (const c of contours(g, N, 0)) {
    const pts = c.points.map((v, i) =>
      i & 1 ? l.size / 2 - (v - mid) * px : l.size / 2 + (v - mid) * px,
    );
    if (lengthOf(pts) < 16 * l.u) continue;
    out.push(smoothLine(thinLine(pts, 5 * l.u), 3 * l.u, c.closed));
  }
  return out;
}

function waters(pen: Pen, l: ParchmentLayout, s: ParchmentSheet): void {
  const { ctx, u } = pen;
  const rings = shores(l, s);
  const area = new Path2D();
  for (const ring of rings) pen.trace(area, ring, true);
  ctx.lineJoin = 'round';
  // The shore's own line lies half on the land.
  ctx.strokeStyle = INK.shore;
  ctx.lineWidth = 2.6 * u;
  ctx.stroke(area);
  const lines = s.riverDry.length;
  const wet: { line: number[]; outer: number[]; inner: number[] }[] = [];
  const dry = new Path2D();
  for (let k = 0; k < lines; k++) {
    const raw = pixelLine(l, s.rivers, k);
    const width = s.riverWidth.subarray(s.rivers.offsets[k]!, s.rivers.offsets[k + 1]!);
    if (s.riverDry[k]) {
      pen.trace(dry, easeLine(smoothLine(raw, 4 * u), 4));
      continue;
    }
    // Width goes along as the line is smoothed: nearest of its points by share.
    const line = easeLine(smoothLine(raw, 4 * u), 4);
    const m = line.length / 2;
    const outer: number[] = [];
    const inner: number[] = [];
    for (let i = 0; i < m; i++) {
      const t = m > 1 ? (i / (m - 1)) * (width.length - 1) : 0;
      const a = Math.floor(t);
      const w = width[a]! + (width[Math.min(width.length - 1, a + 1)]! - width[a]!) * (t - a);
      const p = riverPixels(l, w);
      outer.push(p);
      inner.push(Math.max(0, p - 2 * u));
    }
    wet.push({ line, outer, inner });
  }
  ctx.save();
  ctx.setLineDash([5 * u, 4 * u]);
  ctx.lineWidth = 1.3 * u;
  ctx.strokeStyle = INK.dry;
  ctx.stroke(dry);
  ctx.restore();
  const cap = (p: Path2D, line: number[], w: number[]) => {
    for (const i of [0, w.length - 1]) {
      if (w[i]! < 2 * u) continue;
      const [x, y] = pen.quiver(line[i * 2]!, line[i * 2 + 1]!);
      p.moveTo(x + w[i]! / 2, y);
      p.arc(x, y, w[i]! / 2, 0, 2 * Math.PI);
    }
  };
  const outer = new Path2D();
  const inner = new Path2D();
  for (const r of wet) {
    pen.stroke(outer, r.line, r.outer, { swell: 0.12 });
    cap(outer, r.line, r.outer);
    if (r.inner.some((w) => w > 0)) {
      pen.stroke(inner, r.line, r.inner, { swell: 0.06 });
      cap(inner, r.line, r.inner);
    }
  }
  ctx.fillStyle = INK.shore;
  ctx.fill(outer);
  ctx.fillStyle = INK.water;
  ctx.fill(area, 'evenodd');
  // Lines along the shore, each fainter and farther out.
  ctx.save();
  ctx.clip(area, 'evenodd');
  ctx.strokeStyle = 'rgba(70, 112, 116, 0.16)';
  ctx.lineWidth = 9 * u;
  ctx.stroke(area);
  const off = [17.5, 12, 7.4, 3.6];
  off.forEach((d, i) => {
    ctx.strokeStyle = `rgba(52, 92, 100, ${[0.2, 0.3, 0.42, 0.55][i]})`;
    ctx.lineWidth = (2 * d + 0.95) * u;
    ctx.stroke(area);
    ctx.strokeStyle = INK.water;
    ctx.lineWidth = (2 * d - 0.95) * u;
    ctx.stroke(area);
  });
  ctx.restore();
  ctx.fillStyle = INK.water;
  ctx.fill(inner);
  falls(pen, l, s);
}

function falls(pen: Pen, l: ParchmentLayout, s: ParchmentSheet): void {
  const { ctx, u } = pen;
  for (let i = 0; i < s.falls.length; i += 3) {
    if (s.falls[i + 2]! < 4) continue;
    const [x, y] = toPixel(l, s.falls[i]!, s.falls[i + 1]!);
    ctx.fillStyle = 'rgba(240, 244, 232, 0.95)';
    ctx.beginPath();
    ctx.ellipse(x, y, 5 * u, 4.2 * u, 0, 0, 7);
    ctx.fill();
    for (const d of [-3, 0, 3])
      pen.ink(
        [x + d * u, y - 4.6 * u, x + d * 1.15 * u, y, x + d * 1.3 * u, y + 4.8 * u],
        1.2 * u,
        INK.shore,
      );
  }
}

/** Is there room on the land at a pixel: not water, and how wooded. */
class Ground {
  private readonly px: number;
  constructor(
    private readonly s: ParchmentSheet,
    private readonly l: ParchmentLayout,
  ) {
    this.px = s.cell / l.metersPerPixel;
  }
  i(x: number): number {
    return (x - this.l.size / 2) / this.px + (this.s.n - 1) / 2;
  }
  j(y: number): number {
    return (this.l.size / 2 - y) / this.px + (this.s.n - 1) / 2;
  }
  depth(x: number, y: number): number {
    return gridAt(this.s.depth, this.s.n, this.i(x), this.j(y));
  }
  cover(x: number, y: number): number {
    return gridAt(this.s.cover, this.s.coverN, this.i(x) / 2, this.j(y) / 2);
  }
  sign(list: Uint8Array, x: number, y: number): number {
    const N = this.s.coverN;
    const i = clamp(Math.round(this.i(x) / 2), 0, N - 1);
    const j = clamp(Math.round(this.j(y) / 2), 0, N - 1);
    return list[j * N + i]!;
  }
}

const TINTS = [
  'rgba(206, 172, 92, 0.34)',
  'rgba(174, 170, 96, 0.34)',
  'rgba(222, 192, 122, 0.36)',
  'rgba(150, 156, 88, 0.3)',
] as const;

/** Lays the fields' tints, and gives what draws their furrows and edges once the washes are on. */
function fields(
  pen: Pen,
  l: ParchmentLayout,
  s: ParchmentSheet,
  land: Ground,
  kept: Kept,
  rnd: Rng,
): () => void {
  const { ctx, u } = pen;
  const count = s.fields.offsets.length - 1;
  const clear = (x: number, y: number) =>
    kept.at(x, y) < 0.3 && land.cover(x, y) < 0.34 && land.depth(x, y) < -0.3;
  const hatch = new Path2D();
  const edges = new Path2D();
  const bush = new Path2D();
  for (let k = 0; k < count; k++) {
    const raw = pixelLine(l, s.fields, k);
    // A field that the wood has taken is none.
    let wood = 0;
    for (let i = 0; i < raw.length; i += 2) wood += land.cover(raw[i]!, raw[i + 1]!);
    if (wood / (raw.length / 2) > 0.5) continue;
    const area = new Path2D();
    pen.trace(area, raw, true);
    ctx.fillStyle = TINTS[rnd.int(TINTS.length)]!;
    ctx.fill(area);
    // Furrows.
    const turn = s.furrows[k]!;
    const plowed = Number.isFinite(turn) || rnd.nextFloat() < 0.35;
    if (plowed) {
      const a = Number.isFinite(turn) ? -turn : rnd.range(0, Math.PI);
      const [ex, ey] = [Math.cos(a), Math.sin(a)];
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < raw.length; i += 2) {
        const v = -raw[i]! * ey + raw[i + 1]! * ex;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const gap = Math.max(4.6 * u, 9 / l.metersPerPixel);
      for (let v = lo + gap; v < hi - gap * 0.4; v += gap) {
        const cut: number[] = [];
        for (let i = 0; i < raw.length; i += 2) {
          const q = (i + 2) % raw.length;
          const va = -raw[i]! * ey + raw[i + 1]! * ex - v;
          const vb = -raw[q]! * ey + raw[q + 1]! * ex - v;
          if (va > 0 === vb > 0) continue;
          const t = va / (va - vb);
          cut.push(
            (raw[i]! + (raw[q]! - raw[i]!) * t) * ex +
              (raw[i + 1]! + (raw[q + 1]! - raw[i + 1]!) * t) * ey,
          );
        }
        if (cut.length < 2) continue;
        cut.sort((p, q) => p - q);
        let run: number[] = [];
        const end = () => {
          if (run.length >= 6) pen.stroke(hatch, run, 0.95 * u, { swell: 0.4, taper: 0.12 });
          run = [];
        };
        const inset = 3.5 * u * rnd.range(0.7, 1.6);
        for (let t = cut[0]! + inset; t < cut[1]! - inset; t += 5 * u) {
          const [x, y] = [ex * t - ey * v, ey * t + ex * v];
          if (clear(x, y)) run.push(x, y);
          else end();
        }
        end();
      }
    }
    // The edge: a hedge's bushes, or a wall's line.
    const edge = s.fieldEdge[k]!;
    const line = smoothLine([...raw, raw[0]!, raw[1]!], 1e9);
    let run: number[] = [];
    const end = () => {
      if (run.length >= 4) pen.stroke(edges, run, (edge === 2 ? 1.2 : 0.8) * u, { swell: 0.5 });
      run = [];
    };
    const gap = edge === 1 ? 4.4 * u : 4 * u;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const long = Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
      for (let d = 0; d < long; d += gap) {
        const x = line[i]! + ((line[i + 2]! - line[i]!) * d) / long;
        const y = line[i + 1]! + ((line[i + 3]! - line[i + 1]!) * d) / long;
        if (!clear(x, y)) {
          end();
          continue;
        }
        if (edge === 1) {
          if (rnd.nextFloat() < 0.12) continue;
          const r = 1.55 * u * rnd.range(0.75, 1.25);
          const [qx, qy] = pen.quiver(x, y);
          bush.moveTo(qx + r, qy);
          bush.arc(qx, qy, r, 0, 2 * Math.PI);
        } else run.push(x, y);
      }
    }
    end();
  }
  return () => {
    ctx.fillStyle = 'rgba(112, 82, 42, 0.42)';
    ctx.fill(hatch);
    ctx.fillStyle = INK.soft;
    ctx.fill(edges);
    ctx.fillStyle = 'rgba(95, 107, 60, 0.85)';
    ctx.fill(bush);
  };
}

/** A broadleaf tree: a crown of a few bows on a short stem, shaded on the lower right. */
function broadleaf(pen: Pen, x: number, y: number, r: number, rnd: Rng): void {
  const { ctx, u } = pen;
  const bows = 6;
  const turn = rnd.range(0, 1);
  const crown = new Path2D();
  const at = (a: number): [number, number] => [
    x + r * 0.84 * Math.cos(a),
    y - r * 0.95 + r * 0.76 * Math.sin(a),
  ];
  for (let i = 0; i <= bows; i++) {
    const a = ((i + turn) / bows) * 2 * Math.PI;
    const [px, py] = at(a);
    if (i === 0) crown.moveTo(px, py);
    else {
      const b = a - Math.PI / bows;
      const k = 1.34 + 0.16 * rnd.range(-1, 1);
      crown.quadraticCurveTo(
        x + r * k * Math.cos(b),
        y - r * 0.95 + r * 0.92 * k * Math.sin(b),
        px,
        py,
      );
    }
  }
  ctx.strokeStyle = INK.treeLine;
  ctx.lineWidth = 1.25 * u;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.3);
  ctx.lineTo(x + 0.3 * u, y + r * 0.34);
  ctx.stroke();
  ctx.fillStyle = INK.crown;
  ctx.fill(crown);
  ctx.save();
  ctx.clip(crown);
  ctx.fillStyle = INK.crownShade;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.62, y - r * 0.5, r * 0.85, r * 0.8, 0.5, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 0.95 * u;
  ctx.stroke(crown);
}

/** A fir: three skirts on a stem, the right side shaded. */
function fir(pen: Pen, x: number, y: number, r: number, rnd: Rng): void {
  const { ctx, u } = pen;
  const h = r * rnd.range(2.3, 2.8);
  const w = r * 0.82;
  const foot = y + r * 0.2;
  const half = (side: 1 | -1, p: Path2D) => {
    const L = (t: number, k: number): [number, number] => [x + side * w * t, foot - h * k];
    p.moveTo(x, foot - h);
    const [a, b, c] = [L(0.5, 0.56), L(0.78, 0.28), L(1, 0.02)];
    p.quadraticCurveTo(x + side * w * 0.14, foot - h * 0.72, a[0], a[1]);
    p.lineTo(x + side * w * 0.28, foot - h * 0.58);
    p.quadraticCurveTo(x + side * w * 0.42, foot - h * 0.42, b[0], b[1]);
    p.lineTo(x + side * w * 0.44, foot - h * 0.31);
    p.quadraticCurveTo(x + side * w * 0.66, foot - h * 0.14, c[0], c[1]);
    p.quadraticCurveTo(x + side * w * 0.5, foot + h * 0.04, x, foot + h * 0.02);
  };
  ctx.strokeStyle = INK.treeLine;
  ctx.lineWidth = 1.25 * u;
  ctx.beginPath();
  ctx.moveTo(x, foot);
  ctx.lineTo(x, foot + r * 0.32);
  ctx.stroke();
  const left = new Path2D();
  const right = new Path2D();
  half(-1, left);
  half(1, right);
  ctx.fillStyle = INK.fir;
  ctx.fill(left);
  ctx.fillStyle = INK.firShade;
  ctx.fill(right);
  ctx.lineWidth = 0.9 * u;
  ctx.stroke(left);
  ctx.stroke(right);
}

/** A palm: a bent stem and five fronds. */
function palm(pen: Pen, x: number, y: number, r: number, rnd: Rng): void {
  const { ctx, u } = pen;
  const lean = r * rnd.range(-0.35, 0.35);
  const top: [number, number] = [x + lean, y - r * 1.5];
  pen.ink([x, y + r * 0.3, x + lean * 0.35, y - r * 0.6, top[0], top[1]], 1.5 * u, INK.treeLine, {
    swell: 0,
  });
  ctx.strokeStyle = INK.firShade;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (1.02 + (i / 5) * 0.96);
    ctx.lineWidth = 1.7 * u;
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.quadraticCurveTo(
      top[0] + r * 0.75 * Math.cos(a),
      top[1] + r * 0.9 * Math.sin(a),
      top[0] + r * 1.15 * Math.cos(a),
      top[1] + r * 0.45 * Math.sin(a) + r * 0.45,
    );
    ctx.stroke();
  }
}

/** A flat-crowned tree of the dry lands. */
function acacia(pen: Pen, x: number, y: number, r: number): void {
  const { ctx, u } = pen;
  ctx.strokeStyle = INK.treeLine;
  ctx.lineWidth = 1.2 * u;
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.3);
  ctx.lineTo(x, y - r * 0.5);
  ctx.stroke();
  ctx.fillStyle = INK.crown;
  ctx.beginPath();
  ctx.ellipse(x, y - r * 0.8, r * 1.15, r * 0.48, 0, 0, 2 * Math.PI);
  ctx.fill();
  ctx.lineWidth = 0.95 * u;
  ctx.stroke();
}

export function drawTree(pen: Pen, sign: number, x: number, y: number, r: number, rnd: Rng): void {
  if (sign === TreeSign.Conifer) fir(pen, x, y, r, rnd);
  else if (sign === TreeSign.Palm) palm(pen, x, y, r, rnd);
  else if (sign === TreeSign.Acacia) acacia(pen, x, y, r);
  else broadleaf(pen, x, y, r, rnd);
}

/** How large a tree's sign is (px): its crown where the sheet is near enough to show it. */
export const treePixels = (l: ParchmentLayout): number =>
  clamp(5.6 / l.metersPerPixel, 5.3 * l.u, 9 * l.u);

/** The green of the woods, under everything else. */
function woodWash(pen: Pen, l: ParchmentLayout, s: ParchmentSheet): void {
  wash(pen, l, s.side, s.coverN, s.cell * 2, (o, _i, _j, px, at) => {
    const a = smooth(0.22, 0.6, s.cover[o]!);
    px[at] = INK.wood[0];
    px[at + 1] = INK.wood[1];
    px[at + 2] = INK.wood[2];
    px[at + 3] = a * 104;
  });
}

function woods(
  pen: Pen,
  l: ParchmentLayout,
  s: ParchmentSheet,
  land: Ground,
  kept: Kept,
  rnd: Rng,
) {
  // How far inside a wood a place lies: the cover's mean over some 34 px round it.
  const px1 = (2 * s.cell) / l.metersPerPixel;
  const deep = blurred(s.cover, s.coverN, Math.max(2, Math.round((17 * l.u) / px1)));
  const r = treePixels(l);
  const dx = 2.05 * r;
  const dy = 1.5 * r;
  let row = 0;
  for (let y = l.y0 - dy; y < l.y0 + l.field + 2 * dy; y += dy, row++)
    for (let x = l.x0 - dx + (row & 1) * dx * 0.5; x < l.x0 + l.field + dx; x += dx) {
      const px = x + rnd.range(-0.3, 0.3) * dx;
      const py = y + rnd.range(-0.3, 0.3) * dy;
      const size = r * rnd.range(0.84, 1.16);
      const draw = rnd.nextFloat();
      const wood = land.cover(px, py);
      if (wood < 0.36) continue;
      const N = s.coverN;
      const inner = gridAt(deep, N, land.i(px) / 2, land.j(py) / 2);
      // A wood's rim stands close, its inside thins out: the wash says the rest.
      if (draw > 0.96 - 0.64 * smooth(0.5, 0.8, inner)) continue;
      if (land.depth(px, py) > -0.3) continue;
      if (
        kept.at(px, py) > 0.2 ||
        kept.at(px, py - size * 1.3) > 0.5 ||
        kept.at(px, py + 3 * l.u) > 0.3
      )
        continue;
      drawTree(pen, land.sign(s.treeSign, px, py), px, py, size, rnd);
    }
}

/** Dunes, reeds and heath: a few signs over open ground that has a name for itself. */
function openGround(
  pen: Pen,
  l: ParchmentLayout,
  s: ParchmentSheet,
  land: Ground,
  kept: Kept,
  rnd: Rng,
) {
  const { ctx, u } = pen;
  const gap = 23 * u;
  const dunes = new Path2D();
  const tufts = new Path2D();
  const reeds = new Path2D();
  const line = new Path2D();
  for (let y = l.y0; y < l.y0 + l.field; y += gap * 0.8)
    for (let x = l.x0; x < l.x0 + l.field; x += gap) {
      const px = x + rnd.range(0, 1) * gap;
      const py = y + rnd.range(0, 0.8) * gap;
      const draw = rnd.nextFloat();
      const sign = land.sign(s.openSign, px, py);
      if (sign === OpenSign.None || sign === OpenSign.Ice) continue;
      if (land.cover(px, py) > 0.25 || land.depth(px, py) > -0.3 || kept.at(px, py) > 0.05)
        continue;
      if (sign === OpenSign.Sand) {
        // The crest of a dune, drawn from its lee.
        if (draw > 0.3) continue;
        const k = rnd.range(0.7, 1.15) * u;
        pen.stroke(
          dunes,
          [
            px - 9 * k,
            py + 1.6 * k,
            px - 4 * k,
            py - 1.6 * k,
            px + 1 * k,
            py - 2 * k,
            px + 7 * k,
            py + 0.6 * k,
            px + 11 * k,
            py + 2.4 * k,
          ],
          1.15 * u,
          { taper: 0.45 },
        );
      } else if (sign === OpenSign.Marsh) {
        if (draw > 0.7) continue;
        for (const [d, h] of [
          [-3, 4.4],
          [-1, 6.6],
          [1.4, 6],
          [3.4, 4],
        ] as const)
          pen.stroke(reeds, [px + d * 0.55 * u, py, px + d * u, py - h * u], 1.1 * u, {
            taper: 0.5,
          });
        pen.stroke(
          line,
          [px - 7 * u, py + 1.2 * u, px, py + 0.5 * u, px + 7 * u, py + 1.4 * u],
          1 * u,
          {
            taper: 0.4,
          },
        );
      } else if (draw < 0.2)
        for (const [d, h] of [
          [-3.6, 4.4],
          [-1.2, 6.4],
          [1.3, 6],
          [3.6, 4.2],
        ] as const)
          pen.stroke(tufts, [px + d * 0.5 * u, py, px + d * u, py - h * u], 1 * u, { taper: 0.5 });
    }
  ctx.fillStyle = 'rgba(122, 86, 46, 0.55)';
  ctx.fill(dunes);
  ctx.fillStyle = 'rgba(96, 98, 54, 0.75)';
  ctx.fill(tufts);
  ctx.fill(reeds);
  ctx.fillStyle = INK.ripple;
  ctx.fill(line);
}

/** Draws the land inside the frame. */
export function drawLand(pen: Pen, l: ParchmentLayout, s: ParchmentSheet, r: Rng): void {
  const { ctx } = pen;
  ctx.save();
  ctx.beginPath();
  ctx.rect(l.x0, l.y0, l.field, l.field);
  ctx.clip();
  const slopes = slopesOf(s);
  const land = new Ground(s, l);
  const kept = keptGround(s, l, 2.2 * l.u, true);
  const furrows = fields(pen, l, s, land, kept, r.fork('fields'));
  woodWash(pen, l, s);
  shade(pen, l, s, slopes);
  furrows();
  hachures(pen, l, s, slopes, r.fork('hachures'));
  openGround(pen, l, s, land, kept, r.fork('open'));
  waters(pen, l, s);
  woods(pen, l, s, land, kept, r.fork('woods'));
  ctx.restore();
}
