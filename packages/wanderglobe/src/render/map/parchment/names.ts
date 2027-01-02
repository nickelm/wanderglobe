/**
 * The writing on the parchment map (WP-2.295), in the map's own italic: settlements, waters along
 * their run, heights and woods, the signs over a village's doors on a near sheet; the wind rose, and
 * the scale under the frame.
 */
import { lengthOf, smoothLine } from './ink';
import type { Pen } from './ink';
import { Kept, keptGround } from './land';
import { INK, PARCHMENT_MARGIN, toPixel } from './layout';
import type { ParchmentLayout } from './layout';
import type { ParchmentSheet, PlaceSign, SheetName } from './sheet';
import { drawReach, drawSign, SIGN } from './signs';

/** The family the worker gives the map's italic. */
export const NAME_FONT = 'WanderglobeParchment';
const font = (px: number) => `italic 500 ${px.toFixed(2)}px ${NAME_FONT}, 'EB Garamond', serif`;

type Box = [number, number, number, number];
const meets = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

class Writing {
  readonly taken: Box[] = [];
  constructor(
    readonly pen: Pen,
    readonly l: ParchmentLayout,
    readonly ink: Kept,
    /** The paper round the letters, as `r, g, b`. */
    readonly rim: string,
  ) {}

  free(b: Box): boolean {
    const { x0, y0, field, u } = this.l;
    const m = 5 * u;
    if (b[0] < x0 + m || b[1] < y0 + m || b[2] > x0 + field - m || b[3] > y0 + field - m)
      return false;
    return !this.taken.some((t) => meets(t, b));
  }

  /** Writes with a soft rim of paper, so the ground does not run into the letters. */
  write(text: string, x: number, y: number, px: number, color: string, halo = 1): void {
    const { ctx, u } = this.pen;
    ctx.font = font(px);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(${this.rim}, ${0.5 * halo})`;
    ctx.lineWidth = 6.4 * u;
    ctx.strokeText(text, x, y);
    ctx.strokeStyle = `rgba(${this.rim}, ${0.85 * halo})`;
    ctx.lineWidth = 3.4 * u;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /**
   * Puts `text` beside a thing of half sizes (rx, ry) at (x, y) where it covers the least ink, up
   * to `steps` lines off it where that covers less; false where there is no room.
   */
  beside(
    text: string,
    x: number,
    y: number,
    rx: number,
    ry: number,
    px: number,
    color: string,
    most = 0.5,
    steps = 0,
  ): boolean {
    const { ctx, u } = this.pen;
    ctx.font = font(px);
    const w = ctx.measureText(text).width;
    const h = px * 0.72;
    const spots: [number, number, number][] = [];
    for (let k = 0; k <= steps; k++) {
      const gap = 3 * u + k * px * 0.7;
      const far = k * 0.03;
      spots.push(
        [x - w / 2, y - ry - gap, far],
        [x + rx + gap, y + h * 0.4, 0.02 + far],
        [x - w / 2, y + ry + gap + h, 0.03 + far],
        [x - rx - gap - w, y + h * 0.4, 0.05 + far],
        [x + rx * 0.7 + gap, y - ry * 0.7 - gap, 0.05 + far],
        [x + rx * 0.7 + gap, y + ry * 0.7 + gap + h, 0.07 + far],
        [x - rx * 0.7 - gap - w, y - ry * 0.7 - gap, 0.08 + far],
        [x - rx * 0.7 - gap - w, y + ry * 0.7 + gap + h, 0.1 + far],
      );
    }
    let best: { x: number; y: number; b: Box; cost: number } | null = null;
    const { x0, field } = this.l;
    for (const [sx, ty, own] of spots) {
      // What stands far off may move along to stay in the frame.
      const tx = steps ? Math.min(x0 + field - w - 8 * u, Math.max(x0 + 8 * u, sx)) : sx;
      const b: Box = [tx - 2 * u, ty - h - 2 * u, tx + w + 2 * u, ty + px * 0.26 + 2 * u];
      if (!this.free(b)) continue;
      const cost = own + this.ink.box(...b);
      if (!best || cost < best.cost) best = { x: tx, y: ty, b, cost };
    }
    if (!best || best.cost > most) return false;
    this.taken.push(best.b);
    this.write(text, best.x, best.y, px, color);
    return true;
  }

  /** Writes the name of a stretch of land or water in wide letters, near (x, y) where there is room. */
  wide(text: string, x: number, y: number, px: number, color: string): boolean {
    const { ctx, u } = this.pen;
    ctx.font = font(px);
    const gap = px * 0.22;
    const chars = [...text];
    const long = chars.reduce((a, c) => a + ctx.measureText(c).width + gap, -gap);
    let best: { x: number; y: number; b: Box; cost: number } | null = null;
    for (let j = -5; j <= 5; j++)
      for (let i = -5; i <= 5; i++) {
        const [cx, cy] = [x + i * 26 * u, y + j * 26 * u];
        const b: Box = [cx - long / 2 - 5 * u, cy - px, cx + long / 2 + 5 * u, cy + px * 0.5];
        if (!this.free(b)) continue;
        const cost = this.ink.box(...b) * 4 + 0.02 * Math.hypot(i, j);
        if (!best || cost < best.cost) best = { x: cx - long / 2, y: cy, b, cost };
      }
    if (!best || best.cost > 1.2) return false;
    this.taken.push(best.b);
    ctx.lineJoin = 'round';
    for (const halo of [true, false]) {
      let at = best.x;
      for (const c of chars) {
        if (halo) {
          ctx.strokeStyle = `rgba(${this.rim}, 0.3)`;
          ctx.lineWidth = 15 * u;
          ctx.strokeText(c, at, best.y);
          ctx.lineWidth = 9 * u;
          ctx.strokeText(c, at, best.y);
          ctx.strokeStyle = `rgba(${this.rim}, 0.8)`;
          ctx.lineWidth = 3.6 * u;
          ctx.strokeText(c, at, best.y);
        } else {
          ctx.fillStyle = color;
          ctx.fillText(c, at, best.y);
        }
        at += ctx.measureText(c).width + gap;
      }
    }
    return true;
  }

  /** Writes along a line, a letter at a time, upright enough to read. */
  along(text: string, line: number[], px: number, color: string): boolean {
    const { ctx, u } = this.pen;
    ctx.font = font(px);
    const gap = px * 0.16;
    const widths = [...text].map((c) => ctx.measureText(c).width + gap);
    const need = widths.reduce((a, b) => a + b, 0);
    const total = lengthOf(line);
    if (total < need * 1.25) return false;
    const spotAt = (s: number): [number, number, number] => {
      let left = s;
      for (let i = 2; i < line.length; i += 2) {
        const dx = line[i]! - line[i - 2]!;
        const dy = line[i + 1]! - line[i - 1]!;
        const d = Math.hypot(dx, dy);
        if (left <= d || i === line.length - 2) {
          const t = d > 0 ? left / d : 0;
          return [line[i - 2]! + dx * t, line[i - 1]! + dy * t, Math.atan2(dy, dx)];
        }
        left -= d;
      }
      return [0, 0, 0];
    };
    for (const share of [0.5, 0.35, 0.65, 0.22, 0.78, 0.1, 0.9]) {
      const from = share * (total - need);
      const [ax, ,] = spotAt(from);
      const [bx, ,] = spotAt(from + need);
      const back = bx < ax;
      const put: [string, number, number, number][] = [];
      const boxes: Box[] = [];
      let s = back ? from + need : from;
      let ok = true;
      let last = NaN;
      [...text].forEach((c, i) => {
        const w = widths[i]!;
        const m = back ? s - w / 2 : s + w / 2;
        s += back ? -w : w;
        // The line's run over a letter's own length and its neighbors', not its smallest bend.
        const [x0, y0] = spotAt(Math.max(0, m - px));
        const [x1, y1] = spotAt(Math.min(total, m + px));
        const [x, y] = spotAt(m);
        let a = Math.atan2(y1 - y0, x1 - x0);
        if (back) a += Math.PI;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (
          Number.isFinite(last) &&
          Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))) > 0.5
        )
          ok = false;
        last = a;
        // Over the line, on its own upper side.
        const lift = px * 0.34;
        const [qx, qy] = [x + Math.sin(a) * lift, y - Math.cos(a) * lift];
        put.push([c, qx, qy, a]);
        const r = px * 0.42;
        boxes.push([qx - r, qy - r, qx + r, qy + r]);
      });
      if (!ok || !boxes.every((b) => this.free(b))) continue;
      this.taken.push(...boxes);
      for (const halo of [true, false])
        for (const [c, x, y, a] of put) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(a);
          ctx.textAlign = 'center';
          if (halo) {
            ctx.strokeStyle = `rgba(${this.rim}, 0.8)`;
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3.6 * u;
            ctx.strokeText(c, 0, 0);
          } else {
            ctx.fillStyle = color;
            ctx.fillText(c, 0, 0);
          }
          ctx.restore();
        }
      return true;
    }
    return false;
  }
}

/** The drawn river nearest a named one's coarse line, as a smooth line to write along. */
function riverRun(l: ParchmentLayout, s: ParchmentSheet, name: SheetName): number[] | null {
  const line = name.line!;
  const near = (x: number, y: number): number => {
    let best = Infinity;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, ay, bx, by] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
      const d2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = d2
        ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / d2))
        : 0;
      best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
    }
    return best;
  };
  let best: number[] | null = null;
  let score = 0;
  const h = s.side / 2;
  for (let k = 0; k + 1 < s.rivers.offsets.length; k++) {
    const a = s.rivers.offsets[k]!;
    const b = s.rivers.offsets[k + 1]!;
    if (s.riverWidth[Math.floor((a + b) / 2)]! < 3) continue;
    let run: number[] = [];
    const end = () => {
      if (run.length >= 6) {
        const long = lengthOf(run);
        if (long > score) {
          score = long;
          best = run;
        }
      }
      run = [];
    };
    for (let i = a; i < b; i++) {
      const [x, y] = [s.rivers.points[i * 2]!, s.rivers.points[i * 2 + 1]!];
      if (Math.abs(x) > h * 0.96 || Math.abs(y) > h * 0.96 || near(x, y) > 1300) end();
      else run.push(...toPixel(l, x, y));
    }
    end();
  }
  return best ? smoothLine(best, 6 * l.u) : null;
}

/** The wind rose: a star of eight, north the longest. */
function rose(pen: Pen, x: number, y: number, r: number): void {
  const { ctx, u } = pen;
  const point = (a: number, long: number, wide: number) => {
    const [s, c] = [Math.sin(a), -Math.cos(a)];
    const at = (d: number, e: number): [number, number] => [x + s * d - c * e, y + c * d + s * e];
    for (const side of [-1, 1]) {
      const p = new Path2D();
      p.moveTo(x, y);
      p.lineTo(...at(wide * 1.05, side * wide));
      p.lineTo(...at(long, 0));
      p.closePath();
      ctx.fillStyle = side < 0 ? INK.line : '#efe0ba';
      ctx.fill(p);
      ctx.strokeStyle = INK.line;
      ctx.lineWidth = 0.9 * u;
      ctx.stroke(p);
    }
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK.soft;
  ctx.lineWidth = 1.1 * u;
  for (const k of [0.6, 0.66]) {
    ctx.beginPath();
    ctx.arc(x, y, r * k, 0, 2 * Math.PI);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) point(Math.PI / 4 + (i * Math.PI) / 2, r * 0.56, r * 0.1);
  for (const i of [1, 2, 3]) point((i * Math.PI) / 2, r * 0.8, r * 0.14);
  point(0, r, r * 0.15);
  ctx.font = font(r * 0.5);
  ctx.textAlign = 'center';
  ctx.fillStyle = INK.name;
  ctx.fillText('N', x, y - r * 1.08);
  ctx.textAlign = 'left';
}

/** The scale under the frame, in strides of a meter. */
function scale(pen: Pen, l: ParchmentLayout): void {
  const { ctx, u } = pen;
  const nice = [20, 50, 100, 200, 500, 1000, 2000, 5000];
  const want = l.field * 0.26 * l.metersPerPixel;
  const whole = nice.filter((v) => v <= want).pop() ?? 20;
  const px = whole / l.metersPerPixel;
  const x = l.size / 2 - px / 2;
  const y = l.size * (1 - PARCHMENT_MARGIN) + 28 * u;
  const h = 4.2 * u;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#f0e2bd' : INK.line;
    ctx.fillRect(x + (px * i) / 4, y, px / 4, h);
  }
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 1 * u;
  ctx.strokeRect(x, y, px, h);
  ctx.font = font(15 * u);
  ctx.fillStyle = INK.name;
  ctx.textAlign = 'right';
  ctx.fillText('0', x - 6 * u, y + 7 * u);
  ctx.textAlign = 'left';
  ctx.fillText(`${whole} strides`, x + px + 7 * u, y + 7 * u);
}

/** Writes the names and sets the rose and the scale, on paper of the color `paper`. */
export function drawNames(
  pen: Pen,
  l: ParchmentLayout,
  s: ParchmentSheet,
  paper: readonly number[],
  { title, words = 'all' }: { title?: string; words?: 'all' | 'places' | 'none' } = {},
): void {
  const { ctx, u } = pen;
  // A little lighter than the paper itself, so that the words lie in a light of their own.
  const rim = paper.map((c) => Math.round(c + (255 - c) * 0.16)).join(', ');
  const ink = keptGround(s, l, 0);
  const w = new Writing(pen, l, ink, rim);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const close = l.metersPerPixel < 1.6 / u;
  const SIZE = [34, 30, 25, 20];
  const inFrame = (x: number, y: number) =>
    x > l.x0 && y > l.y0 && x < l.x0 + l.field && y < l.y0 + l.field;
  // The rose takes the corner with the least to lose, before any name does.
  if (!l.bare) {
    const r = 33 * u;
    const m = 16 * u;
    let best: [number, number, number] | null = null;
    const a = l.x0 + m + r;
    const b = l.x0 + l.field - m - r;
    for (const [x, y, own] of [
      [b, a + 8 * u, 0],
      [a, a + 8 * u, 0.01],
      [b, b, 0.02],
      [a, b, 0.03],
    ] as const) {
      let cost = own + ink.box(x - r, y - r * 1.4, x + r, y + r) * 3;
      for (const p of s.places) {
        const [px, py] = toPixel(l, p.x, p.y);
        if (Math.hypot(px - x, py - y) < 70 * u) cost += 1;
      }
      if (!best || cost < best[2]) best = [x, y, cost];
    }
    const [x, y] = best!;
    const light = ctx.createRadialGradient(x, y - r * 0.15, r * 0.5, x, y - r * 0.15, r * 1.75);
    light.addColorStop(0, `rgba(${rim}, 0.92)`);
    light.addColorStop(0.62, `rgba(${rim}, 0.8)`);
    light.addColorStop(1, `rgba(${rim}, 0)`);
    ctx.fillStyle = light;
    ctx.fillRect(x - r * 1.9, y - r * 1.9, r * 3.8, r * 3.8);
    rose(pen, x, y, r);
    w.taken.push([x - r - 3 * u, y - r * 1.55, x + r + 3 * u, y + r + 3 * u]);
  }
  // The signs stand before any word: each off its place, where no other sign is, above it if it can.
  const signs: { text: string; x: number; y: number }[] = [];
  const put = (text: string, sign: PlaceSign, x: number, y: number): void => {
    const r = SIGN.radius * u;
    const off = SIGN.off * u;
    for (const a of [-0.5, -0.25, -0.75, 0, 1, 0.5, 0.25, 0.75]) {
      const cx = x + off * Math.cos(a * Math.PI);
      const cy = y + off * Math.sin(a * Math.PI);
      const b: Box = [cx - r - 1.5 * u, cy - r - 1.5 * u, cx + r + 1.5 * u, cy + r + 1.5 * u];
      if (!w.free(b)) continue;
      w.taken.push(b);
      drawSign(pen, sign, x, y, cx, cy, rim);
      if (text) signs.push({ text, x: cx, y: cy });
      return;
    }
  };
  for (const m of s.marks) {
    const [x, y] = toPixel(l, m.x, m.y);
    if (!inFrame(x, y)) continue;
    if (m.reach > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(l.x0, l.y0, l.field, l.field);
      ctx.clip();
      drawReach(pen, x, y, m.reach / l.metersPerPixel);
      ctx.restore();
    }
    put(m.text, m.sign, x, y);
  }
  if (close || (l.bare && l.metersPerPixel < 5 / u))
    for (const p of s.places)
      for (const q of [...p.words].sort((a, b) => b.weight - a.weight)) {
        const [x, y] = toPixel(l, q.x, q.y);
        if (q.sign && inFrame(x, y)) put(q.text, q.sign, x, y);
      }
  if (words === 'none') return;
  for (const p of [...s.places].sort((a, b) => a.tier - b.tier)) {
    let [x, y] = toPixel(l, p.x, p.y);
    // The middle of its roofs, not its first well.
    if (p.houses.length) {
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let i = 0; i < p.houses.length; i += 7) {
        const [hx, hy] = toPixel(l, p.houses[i]!, p.houses[i + 1]!);
        sx += hx;
        sy += hy;
        n++;
      }
      [x, y] = [sx / n, sy / n];
    }
    if (!inFrame(x, y)) continue;
    const r = Math.max(11 * u, (p.radius * 0.8) / l.metersPerPixel);
    const px = SIZE[p.tier]! * u;
    if (close && !l.bare) {
      // On a near sheet the village is the sheet: its name stands over it, near the frame.
      const text = p.name;
      ctx.font = font(px * 1.15);
      const wide = ctx.measureText(text).width;
      let best: { x: number; y: number; b: Box; cost: number } | null = null;
      for (const ty of [l.y0 + 40 * u, l.y0 + l.field - 20 * u])
        for (let k = 0; k <= 24; k++) {
          const tx = l.x0 + 22 * u + ((l.field - wide - 44 * u) * k) / 24;
          const b: Box = [tx - 6 * u, ty - px, tx + wide + 6 * u, ty + px * 0.35];
          if (!w.free(b)) continue;
          const off = Math.abs(tx + wide / 2 - x) / l.field;
          const cost = ink.box(...b) * 4 + 0.25 * off + (ty > y ? 0.05 : 0);
          if (!best || cost < best.cost) best = { x: tx, y: ty, b, cost };
        }
      if (best) {
        w.taken.push(best.b);
        w.write(text, best.x, best.y, px * 1.15, INK.name);
      }
    } else w.beside(p.name, x, y, r, r * 0.8, px, INK.name, 2);
  }
  if (words === 'places') return;
  for (const q of signs) w.beside(q.text, q.x, q.y, 15 * u, 14 * u, 16.5 * u, INK.name, 2);
  if (close)
    for (const p of s.places)
      for (const q of [...p.words].sort((a, b) => b.weight - a.weight)) {
        const [x, y] = toPixel(l, q.x, q.y);
        if (!q.sign && inFrame(x, y)) w.beside(q.text, x, y, 10 * u, 9 * u, 16.5 * u, INK.name, 2);
      }
  for (const n of [...s.names].sort((a, b) => b.weight - a.weight)) {
    const [x, y] = toPixel(l, n.x, n.y);
    if (n.sign === 'river') {
      const run = riverRun(l, s, n);
      if (run) w.along(n.text, run, 17 * u, INK.waterName);
    } else if (!inFrame(x, y)) continue;
    else if (n.sign === 'way') w.beside(n.text, x, y, 6 * u, 6 * u, 16.5 * u, '#4a2f18', 2, 4);
    else if (n.sign === 'area') {
      if (!close) w.wide(n.text, x, y, 21 * u, '#55371c');
    } else if (n.sign === 'sea') w.wide(n.text, x, y, 25 * u, INK.waterName);
    else if (n.sign === 'peak') {
      ctx.fillStyle = INK.line;
      ctx.beginPath();
      ctx.moveTo(x, y - 5.5 * u);
      ctx.lineTo(x + 4.6 * u, y + 2.6 * u);
      ctx.lineTo(x - 4.6 * u, y + 2.6 * u);
      ctx.fill();
      w.beside(n.text, x, y, 7 * u, 6 * u, 18 * u, INK.name, 0.6);
    } else
      w.beside(
        n.text,
        x,
        y,
        0,
        -6 * u,
        (n.sign === 'water' ? 21 : 19) * u,
        n.sign === 'water' ? INK.waterName : '#5a3c20',
        0.6,
      );
  }
  if (!l.bare) scale(pen, l);
  if (title) {
    ctx.font = font(25 * u);
    ctx.textAlign = 'center';
    ctx.fillStyle = INK.name;
    ctx.fillText(title, l.size / 2, l.y0 - 21 * u);
  }
  ctx.textAlign = 'left';
}
