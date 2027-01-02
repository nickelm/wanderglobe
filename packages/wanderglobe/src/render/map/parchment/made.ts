/**
 * The second step of the parchment map (WP-2.295): what people made. Roads, tracks and paths as
 * they wind, bridges, the settlements' streets, houses and walls, old stones.
 */
import type { Rng } from '../../../core/rng';
import { easeLine, lengthOf, smoothLine, thinLine } from './ink';
import type { Pen } from './ink';
import { drawTree, guessedTown, pixelLine, treePixels, wayWidth } from './land';
import { INK, toPixel } from './layout';
import type { ParchmentLayout } from './layout';
import { HouseSign, MarkSign, TreeSign, WayForm, WaySign } from './sheet';
import type { ParchmentSheet, SheetPlace } from './sheet';

/** The line as dashes of about `on` px and gaps of `off`, each a stroke of its own. */
function dashes(
  pen: Pen,
  path: Path2D,
  line: number[],
  on: number,
  off: number,
  w: number,
  rnd: Rng,
) {
  let left = on * rnd.range(0.4, 1);
  let drawing = true;
  let run: number[] = [line[0]!, line[1]!];
  const end = () => {
    if (run.length >= 4) pen.stroke(path, run, w, { swell: 0.25, taper: 0.22 });
    run = [];
  };
  for (let i = 2; i < line.length; i += 2) {
    let [ax, ay] = [line[i - 2]!, line[i - 1]!];
    const [bx, by] = [line[i]!, line[i + 1]!];
    let long = Math.hypot(bx - ax, by - ay);
    while (long > left) {
      const t = left / long;
      ax += (bx - ax) * t;
      ay += (by - ay) * t;
      long -= left;
      if (drawing) {
        run.push(ax, ay);
        end();
      } else run = [ax, ay];
      drawing = !drawing;
      left = (drawing ? on : off) * rnd.range(0.85, 1.15);
    }
    left -= long;
    if (drawing) run.push(bx, by);
  }
  end();
}

function ways(pen: Pen, l: ParchmentLayout, s: ParchmentSheet, rnd: Rng): void {
  const { ctx, u } = pen;
  const lines: { line: number[]; sign: number; form: number }[] = [];
  for (let k = 0; k < s.waySign.length; k++) {
    const line = easeLine(smoothLine(thinLine(pixelLine(l, s.ways, k), 2.4 * u), 3.5 * u), 7);
    if (line.length >= 4) lines.push({ line, sign: s.waySign[k]!, form: s.wayForm[k]! });
  }
  const under = new Path2D();
  const thin = new Path2D();
  const cased = new Path2D();
  const fill = new Path2D();
  const bores = new Path2D();
  const wet = new Path2D();
  const broad = wayWidth(l, WaySign.Track) > 3.4 * u;
  for (const { line, sign, form } of lines) {
    const w = wayWidth(l, sign);
    if (form === WayForm.Tunnel) {
      dashes(pen, bores, line, 4 * u, 4 * u, 1.3 * u, rnd);
      continue;
    }
    if (form === WayForm.Water) {
      // The world has no road on the water: dots show where it goes on.
      dashes(pen, wet, line, 3.4 * u, 4.4 * u, 1.5 * u, rnd);
      continue;
    }
    if (sign === WaySign.Main || sign === WaySign.Local || (broad && sign === WaySign.Track)) {
      const edge = (sign === WaySign.Main ? 2.5 : 2) * u;
      pen.stroke(cased, line, w + edge, { swell: 0.1 });
      pen.stroke(fill, line, w, { swell: 0.05 });
    } else {
      // A light bed lifts a thin line off the hachures and the trees.
      pen.stroke(under, line, w + 3 * u, { swell: 0 });
      if (sign === WaySign.Track) dashes(pen, thin, line, 11 * u, 2.8 * u, w, rnd);
      else if (sign === WaySign.Old) dashes(pen, thin, line, 6 * u, 5.5 * u, w * 0.8, rnd);
      else if (sign === WaySign.Path) dashes(pen, thin, line, 4.6 * u, 3.1 * u, w, rnd);
      else dashes(pen, thin, line, 2.2 * u, 4.2 * u, w * 0.9, rnd);
    }
  }
  ctx.fillStyle = 'rgba(240, 224, 186, 0.6)';
  ctx.fill(under);
  ctx.fillStyle = INK.track;
  ctx.fill(thin);
  ctx.fill(bores);
  ctx.fillStyle = INK.waterName;
  ctx.fill(wet);
  ctx.fillStyle = INK.roadCase;
  ctx.fill(cased);
  ctx.fillStyle = INK.road;
  ctx.fill(fill);
  for (const { line, sign, form } of lines)
    if (form === WayForm.Bridge) bridge(pen, line, wayWidth(l, sign));
}

/** A bridge: two rails that open at both ends, over a light deck. */
function bridge(pen: Pen, line: number[], width: number): void {
  const { ctx, u } = pen;
  const n = line.length / 2;
  const mid = Math.floor((n - 1) / 2) * 2;
  let dx = line[line.length - 2]! - line[0]!;
  let dy = line[line.length - 1]! - line[1]!;
  const d = Math.hypot(dx, dy) || 1;
  dx /= d;
  dy /= d;
  const half = Math.max(7 * u, lengthOf(line) / 2 + 2 * u);
  const cx = n > 2 ? line[mid]! : (line[0]! + line[2]!) / 2;
  const cy = n > 2 ? line[mid + 1]! : (line[1]! + line[3]!) / 2;
  const off = Math.max(width / 2, 2.1 * u) + 1.1 * u;
  const at = (a: number, b: number): [number, number] =>
    pen.quiver(cx + dx * a - dy * b, cy + dy * a + dx * b);
  const deck = new Path2D();
  [at(-half, -off), at(half, -off), at(half, off), at(-half, off)].forEach(([x, y], i) =>
    i ? deck.lineTo(x, y) : deck.moveTo(x, y),
  );
  deck.closePath();
  ctx.fillStyle = INK.road;
  ctx.fill(deck);
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 1.7 * u;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    const flare = 2.6 * u;
    [
      at(-half - flare, side * (off + flare)),
      at(-half, side * off),
      at(half, side * off),
      at(half + flare, side * (off + flare)),
    ].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** A roof's two slopes: the lit one and the other. */
const ROOF: Record<number, readonly [string, string]> = {
  [HouseSign.Shed]: ['#cdb388', '#a98c62'],
  [HouseSign.Barn]: ['#c9a873', '#9f7e4f'],
  [HouseSign.House]: ['#cf9a66', '#a3683f'],
  [HouseSign.Craft]: ['#c78d5d', '#98603a'],
  [HouseSign.Inn]: ['#c96f4f', '#98452f'],
  [HouseSign.Smithy]: ['#8f8079', '#5f524d'],
  [HouseSign.Mill]: ['#b39a62', '#83703f'],
  [HouseSign.Hall]: ['#bf5b41', '#8a3626'],
  [HouseSign.Temple]: ['#7f9aa0', '#52707a'],
  [HouseSign.Keep]: ['#a39b8c', '#736b5e'],
};

interface Roof {
  x: number;
  y: number;
  /** The ridge's direction in the picture, and the half sizes along and across it (px). */
  ux: number;
  uy: number;
  hl: number;
  hw: number;
  sign: number;
}

/** The roofs a sheet has room for: all where it is near, else the weightiest, drawn a little large. */
function roofsOf(l: ParchmentLayout, p: SheetPlace): Roof[] {
  const { u, metersPerPixel: mpp } = l;
  const out: Roof[] = [];
  const near = mpp < 1.6 / u;
  const h = p.houses;
  for (let i = 0; i < h.length; i += 7) {
    const [x, y] = toPixel(l, h[i]!, h[i + 1]!);
    const sign = h[i + 6]!;
    const big = sign >= HouseSign.Inn ? 1.25 : sign === HouseSign.Shed ? 0.7 : 1;
    out.push({
      x,
      y,
      ux: h[i + 2]!,
      uy: -h[i + 3]!,
      hl: near ? h[i + 4]! / mpp : Math.max(h[i + 4]! / mpp, 3.3 * u * big),
      hw: near ? h[i + 5]! / mpp : Math.max(h[i + 5]! / mpp, 2.3 * u * big),
      sign,
    });
  }
  if (near) return out;
  out.sort((a, b) => b.sign - a.sign || b.hl - a.hl);
  const kept: Roof[] = [];
  for (const r of out) {
    if (r.sign === HouseSign.Shed && p.houses.length > 7 * 30) continue;
    const room = (q: Roof) =>
      Math.hypot(q.x - r.x, q.y - r.y) > 0.8 * (q.hw + r.hw) + 0.34 * (q.hl + r.hl);
    if (kept.every(room)) kept.push(r);
  }
  return kept;
}

function roofs(pen: Pen, list: Roof[], close: boolean): void {
  const { ctx, u } = pen;
  const corner = (r: Roof, a: number, b: number): [number, number] => [
    r.x + r.ux * r.hl * a - r.uy * r.hw * b,
    r.y + r.uy * r.hl * a + r.ux * r.hw * b,
  ];
  const poly = (pts: [number, number][]): Path2D => {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.closePath();
    return p;
  };
  // Their shadows first, so none falls on a neighbor's roof.
  ctx.fillStyle = 'rgba(58, 36, 18, 0.28)';
  const fall = (close ? 2.6 : 1.5) * u;
  for (const r of list) {
    const p = poly([corner(r, -1, -1), corner(r, 1, -1), corner(r, 1, 1), corner(r, -1, 1)]);
    ctx.save();
    ctx.translate(fall, fall);
    ctx.fill(p);
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  for (const r of [...list].sort((a, b) => a.y - b.y)) {
    const [lit, dark] = ROOF[r.sign]!;
    // The slope toward +across faces (−uy, ux) in the picture; the light comes from the upper left.
    const plusLit = -r.uy * -1 + r.ux * -1 > 0;
    const ridge: [[number, number], [number, number]] = [corner(r, -1, 0), corner(r, 1, 0)];
    ctx.fillStyle = plusLit ? lit : dark;
    ctx.fill(poly([ridge[0], ridge[1], corner(r, 1, 1), corner(r, -1, 1)]));
    ctx.fillStyle = plusLit ? dark : lit;
    ctx.fill(poly([ridge[0], ridge[1], corner(r, 1, -1), corner(r, -1, -1)]));
    if (close && r.hl > 5 * u) {
      // Thatch and shingle: a few strokes down the dark slope.
      const s = plusLit ? -1 : 1;
      ctx.strokeStyle = 'rgba(48, 28, 14, 0.42)';
      ctx.lineWidth = 0.7 * u;
      ctx.beginPath();
      const m = Math.max(2, Math.round((2 * r.hl) / (3.4 * u)));
      for (let i = 1; i < m; i++) {
        const a = -1 + (2 * i) / m;
        const [x0, y0] = corner(r, a, 0.16 * s);
        const [x1, y1] = corner(r, a, (i % 2 ? 0.92 : 0.7) * s);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = INK.line;
    ctx.lineWidth = (close ? 1.25 : 0.95) * u;
    ctx.stroke(poly([corner(r, -1, -1), corner(r, 1, -1), corner(r, 1, 1), corner(r, -1, 1)]));
    ctx.lineWidth = (close ? 0.95 : 0.7) * u;
    ctx.beginPath();
    ctx.moveTo(...ridge[0]);
    ctx.lineTo(...ridge[1]);
    ctx.stroke();
  }
}

/** A settlement whose houses nobody has planned yet: roofs for its size round a little open ground. */
function guessed(l: ParchmentLayout, p: SheetPlace, rnd: Rng): Roof[] {
  const [cx, cy] = toPixel(l, p.x, p.y);
  const { n, reach, size } = guessedTown(l, p);
  const out: Roof[] = [];
  for (let k = 0; k < n * 8 && out.length < n; k++) {
    const a = rnd.range(0, 2 * Math.PI);
    const d = reach * Math.sqrt(rnd.range(0.05, 1));
    const turn = a + Math.PI / 2 + rnd.range(-0.3, 0.3);
    const r: Roof = {
      x: cx + d * Math.cos(a),
      y: cy + d * 0.85 * Math.sin(a),
      ux: Math.cos(turn),
      uy: Math.sin(turn),
      hl: 4.2 * size,
      hw: 2.7 * size,
      sign: HouseSign.House,
    };
    if (out.every((q) => Math.hypot(q.x - r.x, q.y - r.y) > 8.6 * size)) out.push(r);
  }
  return out;
}

function settlement(pen: Pen, l: ParchmentLayout, p: SheetPlace, rnd: Rng): void {
  const { ctx, u } = pen;
  const mpp = l.metersPerPixel;
  const close = mpp < 1.6 / u;
  // Crofts, gardens and squares.
  for (let k = 0; k + 1 < p.plots.offsets.length; k++) {
    const ring = pixelLine(l, p.plots, k);
    const path = new Path2D();
    pen.trace(path, smoothLine(ring, 8 * u, false), true);
    const use = p.plotUse[k]!;
    ctx.fillStyle =
      use === 1
        ? 'rgba(146, 158, 92, 0.42)'
        : use === 2
          ? 'rgba(244, 229, 194, 0.85)'
          : close
            ? 'rgba(222, 204, 146, 0.5)'
            : 'rgba(196, 172, 112, 0.34)';
    ctx.fill(path);
    if (close) {
      ctx.strokeStyle = 'rgba(92, 64, 36, 0.3)';
      ctx.lineWidth = 0.8 * u;
      ctx.stroke(path);
    }
  }
  if (close) fences(pen, l, p);
  // Streets.
  const cased = new Path2D();
  const fill = new Path2D();
  for (let k = 0; k < p.streetHalf.length; k++) {
    const own = (2 * p.streetHalf[k]!) / mpp;
    const line = smoothLine(thinLine(pixelLine(l, p.streets, k), 2 * u), 4 * u);
    const w = Math.max(own, close ? 2.2 * u : 1.9 * u);
    if (close) pen.stroke(cased, line, w + 1.9 * u, { swell: 0.12 });
    pen.stroke(fill, line, w, { swell: 0.05 });
  }
  ctx.fillStyle = 'rgba(92, 64, 36, 0.62)';
  ctx.fill(cased);
  ctx.fillStyle = close ? INK.road : 'rgba(245, 231, 195, 0.8)';
  ctx.fill(fill);
  // Jetties reach over the water.
  for (let i = 0; i < p.jetties.length; i += 5) {
    const a = toPixel(l, p.jetties[i]!, p.jetties[i + 1]!);
    const b = toPixel(l, p.jetties[i + 2]!, p.jetties[i + 3]!);
    const w = Math.max((2 * p.jetties[i + 4]!) / mpp, 1.8 * u);
    pen.ink([...a, ...b], w + 1.8 * u, INK.line, { swell: 0.1 });
    pen.ink([...a, ...b], w, '#c7a56f', { swell: 0 });
  }
  walls(pen, l, p);
  roofs(pen, p.planned ? roofsOf(l, p) : guessed(l, p, rnd), close);
  marks(pen, l, p, close, rnd);
}

function fences(pen: Pen, l: ParchmentLayout, p: SheetPlace): void {
  const { ctx, u } = pen;
  const thin = new Path2D();
  const bush = new Path2D();
  const stone = new Path2D();
  for (let i = 0; i < p.fences.length; i += 5) {
    const a = toPixel(l, p.fences[i]!, p.fences[i + 1]!);
    const b = toPixel(l, p.fences[i + 2]!, p.fences[i + 3]!);
    const kind = p.fences[i + 4]!;
    if (kind === 1) {
      const r = 1.5 * u;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = Math.max(1, Math.round(long / (3 * u)));
      for (let k = 0; k < m; k++) {
        const t = (k + 0.5) / m;
        const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        bush.moveTo(x + r, y);
        bush.arc(x, y, r, 0, 2 * Math.PI);
      }
    } else {
      const path = kind === 2 ? stone : thin;
      path.moveTo(a[0], a[1]);
      path.lineTo(b[0], b[1]);
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(92, 62, 34, 0.55)';
  ctx.lineWidth = 0.9 * u;
  ctx.stroke(thin);
  ctx.strokeStyle = 'rgba(88, 78, 66, 0.7)';
  ctx.lineWidth = 1.6 * u;
  ctx.stroke(stone);
  ctx.fillStyle = 'rgba(95, 107, 60, 0.85)';
  ctx.fill(bush);
  ctx.lineCap = 'butt';
}

function walls(pen: Pen, l: ParchmentLayout, p: SheetPlace): void {
  const { ctx, u } = pen;
  const mpp = l.metersPerPixel;
  const count = p.walls.offsets.length - 1;
  if (count < 1) return;
  const w = Math.max(3 / mpp, 2.2 * u);
  const outer = new Path2D();
  const inner = new Path2D();
  for (let k = 0; k < count; k++) {
    const line = pixelLine(l, p.walls, k);
    pen.stroke(outer, line, w + 2 * u, { swell: 0.08 });
    pen.stroke(inner, line, w, { swell: 0 });
  }
  const fill = p.palisade ? '#b08a57' : '#cfc2a4';
  ctx.fillStyle = INK.line;
  ctx.fill(outer);
  ctx.fillStyle = fill;
  ctx.fill(inner);
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 1.1 * u;
  // Towers keep their distance from each other on a far sheet.
  const seen: [number, number][] = [];
  for (let i = 0; i < p.towers.length; i += 3) {
    const [x, y] = pen.quiver(...toPixel(l, p.towers[i]!, p.towers[i + 1]!));
    const r = Math.max(p.towers[i + 2]! / mpp, 2.3 * u);
    if (seen.some(([a, b]) => Math.hypot(a - x, b - y) < 3.2 * r)) continue;
    seen.push([x, y]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
  }
  const gates: [number, number][] = [];
  for (let i = 0; i < p.gates.length; i += 4) {
    const [x, y] = pen.quiver(...toPixel(l, p.gates[i]!, p.gates[i + 1]!));
    if (gates.some(([a, b]) => Math.hypot(a - x, b - y) < 17 * u)) continue;
    gates.push([x, y]);
    const a = -p.gates[i + 2]!;
    const h = Math.max(p.gates[i + 3]! / mpp, 4 * u);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = INK.road;
    ctx.fillRect(-h * 0.5, -2.9 * u, h, 5.8 * u);
    ctx.fillStyle = INK.line;
    ctx.fillRect(-h * 0.5 - 1.6 * u, -3.4 * u, 2.6 * u, 6.8 * u);
    ctx.fillRect(h * 0.5 - 1 * u, -3.4 * u, 2.6 * u, 6.8 * u);
    ctx.restore();
  }
}

function marks(pen: Pen, l: ParchmentLayout, p: SheetPlace, close: boolean, rnd: Rng): void {
  const { ctx, u } = pen;
  const list: [number, number, number][] = [];
  for (let i = 0; i < p.marks.length; i += 3) {
    const [x, y] = toPixel(l, p.marks[i]!, p.marks[i + 1]!);
    list.push([x, y, p.marks[i + 2]!]);
  }
  list.sort((a, b) => a[1] - b[1]);
  if (!close) return;
  for (const [x, y, sign] of list) {
    ctx.strokeStyle = INK.line;
    ctx.lineWidth = 1.2 * u;
    if (sign === MarkSign.Tree) drawTree(pen, TreeSign.Broadleaf, x, y, treePixels(l) * 0.8, rnd);
    else if (sign === MarkSign.Well) {
      ctx.fillStyle = '#d9cba8';
      ctx.beginPath();
      ctx.arc(x, y, 4 * u, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK.shore;
      ctx.beginPath();
      ctx.arc(x, y, 1.9 * u, 0, 7);
      ctx.fill();
    } else if (sign === MarkSign.Fire) {
      ctx.fillStyle = '#c9673c';
      ctx.beginPath();
      ctx.moveTo(x, y - 6 * u);
      ctx.quadraticCurveTo(x + 5.4 * u, y, x, y + 3 * u);
      ctx.quadraticCurveTo(x - 5.4 * u, y, x, y - 6 * u);
      ctx.fill();
      ctx.stroke();
    } else if (sign === MarkSign.Market) {
      ctx.fillStyle = '#d8a45c';
      ctx.fillRect(x - 3 * u, y - 2.2 * u, 6 * u, 4.4 * u);
      ctx.strokeRect(x - 3 * u, y - 2.2 * u, 6 * u, 4.4 * u);
    }
  }
}

function stones(pen: Pen, l: ParchmentLayout, s: ParchmentSheet): void {
  const { ctx, u } = pen;
  const seen: [number, number][] = [];
  for (let i = 0; i < s.stones.length; i += 3) {
    const [x, y] = toPixel(l, s.stones[i]!, s.stones[i + 1]!);
    if (seen.some(([a, b]) => Math.hypot(a - x, b - y) < 5 * u)) continue;
    seen.push([x, y]);
    const h = Math.min(9, 4.5 + s.stones[i + 2]!) * u;
    ctx.beginPath();
    ctx.moveTo(x - 2 * u, y + 1 * u);
    ctx.lineTo(x - 1.5 * u, y - h * 0.8);
    ctx.quadraticCurveTo(x, y - h * 1.1, x + 1.3 * u, y - h * 0.75);
    ctx.lineTo(x + 2.1 * u, y + 1 * u);
    ctx.closePath();
    ctx.fillStyle = '#b9ae98';
    ctx.fill();
    ctx.strokeStyle = INK.line;
    ctx.lineWidth = 1 * u;
    ctx.stroke();
  }
}

/** Draws what people made inside the frame. */
export function drawMade(pen: Pen, l: ParchmentLayout, s: ParchmentSheet, r: Rng): void {
  const { ctx } = pen;
  ctx.save();
  ctx.beginPath();
  ctx.rect(l.x0, l.y0, l.field, l.field);
  ctx.clip();
  const close = l.metersPerPixel < 1.6 / l.u;
  // Near, the streets lie over the roads that run into them; far, the road is what one looks for.
  if (!close) for (const p of s.places) settlement(pen, l, p, r.fork(`place/${p.name}`));
  ways(pen, l, s, r.fork('ways'));
  if (close) for (const p of s.places) settlement(pen, l, p, r.fork(`place/${p.name}`));
  stones(pen, l, s);
  ctx.restore();
}
