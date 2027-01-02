/**
 * The sheet itself (WP-2.295): warm paper of quiet, broad stains, a little darker and worn round its
 * edge, and the frame of two lines round the ground.
 */
import type { Rng } from '../../../core/rng';
import { INK } from './layout';
import type { ParchmentLayout } from './layout';
import { SoftNoise } from './ink';
import type { Ctx, Pen } from './ink';

export interface PaperLook {
  /** The paper's color, `#rrggbb`; the parchment's own by default. */
  paper?: string;
  /** A color for the ground round the worn sheet; transparent by default. */
  behind?: string;
  /** Plain: the paper to the picture's edge, with no worn edge. */
  plain?: boolean;
}

const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
export const paperColor = (look: PaperLook): [number, number, number] =>
  look.paper && /^#[0-9a-f]{6}$/i.test(look.paper)
    ? [channel(look.paper, 0), channel(look.paper, 1), channel(look.paper, 2)]
    : [...INK.paper];

/** The sheet's worn outline. */
function outline(l: ParchmentLayout, noise: SoftNoise): Path2D {
  const { size, u } = l;
  const p = new Path2D();
  const inset = 9 * u;
  const step = 7 * u;
  const side = size - 2 * inset;
  const m = Math.ceil(side / step);
  const wear = (t: number, e: number) =>
    // Long, shallow swings and a few deeper bites.
    3.2 * u * noise.value(t * 0.021 + e * 31, e * 7.3) +
    1.5 * u * noise.value(t * 0.083 + e * 13, 40 + e * 5.1) +
    7 * u * Math.max(0, noise.value(t * 0.033 + e * 17, 90 + e * 3.7) - 0.62) * 2.2;
  const at = (e: number, k: number): [number, number] => {
    const t = (k / m) * side;
    // The corners are rounded off.
    const c = Math.min(t, side - t);
    const round = 9 * u * Math.exp(-c / (13 * u));
    const d = inset + Math.max(-6 * u, wear(t / u, e)) + round;
    if (e === 0) return [inset + t, d];
    if (e === 1) return [size - d, inset + t];
    if (e === 2) return [size - inset - t, size - d];
    return [d, size - inset - t];
  };
  for (let e = 0; e < 4; e++)
    for (let k = e === 0 ? 0 : 1; k < m; k++) {
      const [x, y] = at(e, k);
      if (e === 0 && k === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
  p.closePath();
  return p;
}

/** Lays the paper down; leaves the canvas clipped to nothing. */
export function drawPaper(ctx: Ctx, l: ParchmentLayout, r: Rng, look: PaperLook): void {
  const { size, u } = l;
  const noise = new SoftNoise(r.fork('paper'));
  const rgb = paperColor(look);
  ctx.clearRect(0, 0, size, size);
  if (look.behind) {
    ctx.fillStyle = look.behind;
    ctx.fillRect(0, 0, size, size);
  }
  // Broad stains on a small picture, drawn large: nothing in it is finer than a thumb.
  const N = 192;
  const small = new OffscreenCanvas(N, N);
  const sc = small.getContext('2d')!;
  const img = sc.createImageData(N, N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = i / N;
      const y = j / N;
      const stain =
        0.55 * noise.value(x * 3.1, y * 3.1) +
        0.3 * noise.value(x * 7.3 + 20, y * 7.3) +
        0.15 * noise.value(x * 16 + 50, y * 14 + 9);
      const edge = Math.min(x, y, 1 - x, 1 - y);
      const old = l.bare ? 0 : Math.exp(-edge / 0.055) + 0.35 * Math.exp(-edge / 0.2);
      const t = -0.05 * stain - 0.13 * old;
      const o = (j * N + i) * 4;
      img.data[o] = rgb[0] * (1 + t * 0.85);
      img.data[o + 1] = rgb[1] * (1 + t * 1.15);
      img.data[o + 2] = rgb[2] * (1 + t * 1.6);
      img.data[o + 3] = 255;
    }
  sc.putImageData(img, 0, 0);
  ctx.save();
  const edge = look.plain || l.bare ? null : outline(l, new SoftNoise(r.fork('edge')));
  if (edge) ctx.clip(edge);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, size, size);
  if (edge) {
    // The worn edge: browner the nearer it lies, in many thin coats.
    ctx.lineJoin = 'round';
    for (let k = 0; k < 9; k++) {
      ctx.strokeStyle = `rgba(104, 66, 30, ${0.045 + 0.006 * k})`;
      ctx.lineWidth = (34 - 3.6 * k) * u;
      ctx.stroke(edge);
    }
    ctx.strokeStyle = 'rgba(70, 42, 20, 0.55)';
    ctx.lineWidth = 2.2 * u;
    ctx.stroke(edge);
  }
  ctx.restore();
}

/** The frame: a strong line outside and a thin one within, drawn by hand. */
export function drawFrame(pen: Pen, l: ParchmentLayout): void {
  if (l.bare) return;
  const { u } = l;
  const box = (d: number, w: number) => {
    const a = l.x0 - d;
    const b = l.x0 + l.field + d;
    const m = Math.ceil((b - a) / (9 * u));
    const edge = (ax: number, ay: number, bx: number, by: number) => {
      const pts: number[] = [];
      for (let i = 0; i <= m; i++) pts.push(ax + ((bx - ax) * i) / m, ay + ((by - ay) * i) / m);
      pen.ink(pts, w, INK.line, { swell: 0.3 });
    };
    edge(a, a, b, a);
    edge(b, a, b, b);
    edge(b, b, a, b);
    edge(a, b, a, a);
  };
  box(7.5 * u, 2.6 * u);
  box(1.2 * u, 1.1 * u);
}
