/**
 * Short cuts (P-065): once the lots are taken, a dead end that lies near another street, or a gap
 * left between two lots, wears through to it wherever that saves a real walk. Between houses the
 * way is an alley.
 */
import { simplify } from '../geom';
import { arcs, nearestOn, onLine, relax, resample, sq } from './lines';
import { Land } from './net';
import type { Mouth, StreetNet, Way } from './net';
import { footOn, layWay } from './streets';
import type { Town } from './town';

/** For every way the streets it meets: at `a` on it, at `b` on the other. */
type Meetings = { a: number; way: number; b: number; key: number }[][];

function meetings(net: StreetNet): Meetings {
  const out: Meetings = net.ways.map(() => []);
  net.joints.forEach((t, j) => {
    out[t.i]!.push({ a: t.a, way: t.j, b: t.b, key: 2 * j });
    out[t.j]!.push({ a: t.b, way: t.i, b: t.a, key: 2 * j + 1 });
  });
  return out;
}

/** Walking distance (m) between two places on the net, up to `most`. */
export function between(
  net: StreetNet,
  w: Way,
  a: number,
  v: Way,
  b: number,
  most: number,
  meets = meetings(net),
): number {
  if (w === v) return Math.abs(a - b);
  // Reached places: distance at a joint on a street.
  const best = new Map<number, number>();
  const open: { way: number; a: number; d: number }[] = [{ way: w.index, a, d: 0 }];
  let out = Infinity;
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.d < open[k]!.d) k = i;
    const p = open.splice(k, 1)[0]!;
    if (p.d > most || p.d >= out) break;
    if (p.way === v.index) out = Math.min(out, p.d + Math.abs(p.a - b));
    for (const m of meets[p.way]!) {
      const d = p.d + Math.abs(p.a - m.a);
      if (d >= (best.get(m.key) ?? Infinity)) continue;
      best.set(m.key, d);
      open.push({ way: m.way, a: m.b, d });
    }
  }
  return out;
}

/** The shortest way over free ground from a point to another street, within `reach` m. */
function through(
  t: Town,
  from: Way,
  at: number,
  x: number,
  y: number,
  reach: number,
): { points: number[]; way: Way; a: number } | null {
  const net = t.net;
  const c = net.cell;
  const n = Math.ceil(reach / c);
  const size = 2 * n + 1;
  const i0 = Math.round((x - net.x0) / c) - n;
  const j0 = Math.round((y - net.y0) / c) - n;
  const back = new Int32Array(size * size).fill(-2);
  const start = n * size + n;
  back[start] = -1;
  let front = [start];
  // Rings of equal steps are near enough: a way through is short and mostly straight.
  for (let ring = 0; ring < 1.3 * n && front.length; ring++) {
    const next: number[] = [];
    for (const k of front) {
      const i = k % size;
      const j = (k - i) / size;
      const px = net.x0 + (i0 + i) * c;
      const py = net.y0 + (j0 + j) * c;
      const who = net.whoAt(px, py);
      if (ring > 3 && net.at(px, py) === Land.Street && who >= 0) {
        const w = net.ways[who]!;
        const f = footOn(t, px, py, 12, (q) => q !== w);
        if (f && (w !== from || Math.abs(f.a - at) > 40)) {
          const p: number[] = [f.x, f.y];
          for (let q = k; q >= 0; q = back[q]!)
            p.push(net.x0 + (i0 + (q % size)) * c, net.y0 + (j0 + Math.floor(q / size)) * c);
          const line: number[] = [];
          for (let q = p.length - 2; q >= 0; q -= 2) line.push(p[q]!, p[q + 1]!);
          return { points: line, way: w, a: f.a };
        }
        continue;
      }
      for (const [di, dj] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ] as const) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= size || b >= size) continue;
        const m = b * size + a;
        if (back[m] !== -2) continue;
        const qx = net.x0 + (i0 + a) * c;
        const qy = net.y0 + (j0 + b) * c;
        const l = net.at(qx, qy);
        if (l !== Land.Free && l !== Land.Brook && l !== Land.Street) continue;
        if (l === Land.Street && ring < 5 && net.whoAt(qx, qy) === from.index && ring > 1) continue;
        back[m] = k;
        next.push(m);
      }
    }
    front = next;
  }
  return null;
}

/** Where no way led through, and how much ground was taken then: a street in reach may change it. */
const shut = new WeakMap<object, number>();

/** Opens the short cuts worth having; at most `most` of them. */
export function linkUp(t: Town, most: number): void {
  if (t.regular) return;
  const net = t.net;
  const starts: { way: Way; a: number; mouth: Mouth | null }[] = [];
  for (const w of net.ways) {
    if (w.role === 'path' || w.kind === 'alley') continue;
    if (!w.meets[1] && w.kind !== 'road' && w.kind !== 'quay' && w.kind !== 'ring')
      starts.push({ way: w, a: w.length, mouth: null });
    for (const s of w.sides)
      for (const m of s.mouths) if (!m.taken) starts.push({ way: w, a: m.a, mouth: m });
  }
  let made = 0;
  let meets = meetings(net);
  for (const s of starts) {
    if (made >= most) return;
    if (s.mouth?.taken || (s.way.meets[1] && !s.mouth)) continue;
    const o = onLine(s.way.points, s.way.arc, s.a);
    const reach = s.mouth ? 80 : 60;
    const key = s.mouth ?? s.way.tip;
    const old = shut.get(key);
    const box = [o.x - reach, o.y - reach, o.x + reach, o.y + reach];
    if (old !== undefined && !net.touched(box, old)) continue;
    const f = through(t, s.way, s.a, o.x, o.y, reach);
    if (!f) {
      shut.set(key, net.taken.length);
      continue;
    }
    const line = relax(resample(simplify(f.points, 1.2 * net.cell), 4), 3);
    const L = arcs(line)[arcs(line).length - 1]!;
    if (L < 8 || L > 85) continue;
    if (between(net, s.way, s.a, f.way, f.a, 600, meets) < 2.6 * L + 30) continue;
    if (net.jointGap(f.way, f.a) < 9 && f.a > 1 && f.a < f.way.length - 1) continue;
    if (!s.mouth) {
      // Nobody walks to a lane's end to turn back.
      const f0 = onLine(line, arcs(line), 9);
      const l = Math.sqrt(sq(f0.x - o.x) + sq(f0.y - o.y)) || 1;
      if (((f0.x - o.x) * o.tx + (f0.y - o.y) * o.ty) / l < -0.1) continue;
    }
    line[0] = o.x;
    line[1] = o.y;
    const e = nearestOn(f.way.points, f.way.arc, line[line.length - 2]!, line[line.length - 1]!);
    const w = layWay(t, line, 'alley', 'alley', {
      joinTo: { way: s.way, a: s.a },
      endTo: { way: f.way, a: e.a },
    });
    w.tip.open = false;
    s.way.tip.open = s.mouth ? s.way.tip.open : false;
    made++;
    meets = meetings(net);
  }
}
