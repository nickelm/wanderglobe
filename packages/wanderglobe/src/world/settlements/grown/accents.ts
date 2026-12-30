/**
 * The color an earthen town keeps out of doors (WP-2.225): the guild's masts on its hall, cloths
 * laid over ropes across the lanes, the town's banners at its gates, painted jars by the doors.
 * Thickest about the market and thin toward the edge. Nothing of it hangs under `HANG.clear`
 * where people walk. It draws from a stream of its own.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { polyCentroid } from '../geom';
import type { HouseBuild } from './composeTypes';
import type { Life } from './life';
import { arcs, onLine } from './lines';
import type { House, Prop } from './types';

/** Lengths (m) and shares, for look alone. */
const HANG = {
  /** What stays free under a cloth, and how far its middle and its edges hang under its ropes. */
  clear: 2.4,
  sag: 0.68,
  /** The part's own length, and the least and the most it is drawn out to. */
  long: 4,
  span: [1.9, 7],
  /** Between two along a lane. */
  apart: [3.5, 9],
  /** How far from the market the color reaches. */
  reach: 150,
} as const;

/** The guild's masts by the main streets: how far apart, how far from the hall (m), their size. */
const MARKS = { apart: 42, reach: 260, scale: 0.6 } as const;

/** A block of a house in the plan: its middle, its axes, its half sizes, its roof's height. */
interface Block {
  x: number;
  y: number;
  ux: number;
  uy: number;
  hu: number;
  hv: number;
  top: number;
}

function blocksOf(h: House, b: HouseBuild): Block[] {
  const [c, s] = [exact.cos(h.angle), exact.sin(h.angle)];
  return b.masses.map((m) => {
    const x = (m.x0 + m.x1) / 2;
    const z = (m.z0 + m.z1) / 2;
    return {
      x: h.x + c * x + s * z,
      y: h.y + s * x - c * z,
      ux: c,
      uy: s,
      hu: (m.x1 - m.x0) / 2,
      hv: (m.z1 - m.z0) / 2,
      top: h.floorZ + m.y1,
    };
  });
}

/** Where a ray meets a block: how far, and how squarely; null where it does not. */
function meet(b: Block, x: number, y: number, dx: number, dy: number): [number, number] | null {
  const [px, py] = [x - b.x, y - b.y];
  const o = [px * b.ux + py * b.uy, py * b.ux - px * b.uy];
  const d = [dx * b.ux + dy * b.uy, dy * b.ux - dx * b.uy];
  const h = [b.hu, b.hv];
  let near = -Infinity;
  let far = Infinity;
  let square = 0;
  for (const k of [0, 1] as const) {
    if (Math.abs(d[k]!) < 1e-6) {
      if (Math.abs(o[k]!) > h[k]!) return null;
      continue;
    }
    const s = d[k]! > 0 ? 1 : -1;
    const a = (-s * h[k]! - o[k]!) / d[k]!;
    if (a > near) [near, square] = [a, Math.abs(d[k]!)];
    far = Math.min(far, (s * h[k]! - o[k]!) / d[k]!);
  }
  return near < far && near > 0 ? [near, square] : null;
}

/** The guild's masts: at the corners of the hall's roofs, where every roof about is lower. */
function masts(l: Life, r: Rng): void {
  if (!l.has('guild-mast')) return;
  l.plan.grown.houses.forEach((h, k) => {
    if (!l.o.pack.houses[h.type]?.extras.includes('guild')) return;
    if (h.state === 'ruined' || h.state === 'burnt') return;
    const own = r.fork(`${k}`);
    const all = blocksOf(h, l.o.builds[k]!).sort((a, b) => b.top - a.top);
    all.slice(0, 3).forEach((b, i) => {
      // Two over the hall itself, one at the street end of each lower range.
      for (const u of i ? [b.x * b.ux + b.y * b.uy > h.x * b.ux + h.y * b.uy ? 1 : -1] : [-1, 1]) {
        const [a, v] = [u * (b.hu - 0.32), -(b.hv - 0.32)];
        const x = b.x + b.ux * a - b.uy * v;
        const y = b.y + b.uy * a + b.ux * v;
        // The banner flies from the hall's middle outward.
        const angle = u > 0 ? h.angle : h.angle + Math.PI;
        l.raise('guild-mast', x, y, b.top - 0.1, angle, own, { scale: i ? 0.72 : 0.9 });
      }
    });
  });
}

/** Lower masts with the same banner beside the main streets, so that one leads to the next. */
function waymarks(l: Life, r: Rng): void {
  const g = l.plan.grown;
  const hall = g.houses.find((h) => l.o.pack.houses[h.type]?.extras.includes('guild'));
  if (!hall || !l.has('guild-mast')) return;
  const marks: [number, number][] = [];
  l.plan.streets.forEach((st, k) => {
    const s = g.streets[k]!;
    if (s.bridge || s.role !== 'main') return;
    const own = r.fork(`${k}`);
    const arc = arcs(st.points);
    const length = arc[arc.length - 1]!;
    for (let a = 4; a < length - 2; a += 3) {
      const o = onLine(st.points, arc, a);
      if (exact.hypot(o.x - hall.x, o.y - hall.y) > MARKS.reach) continue;
      if (marks.some((q) => exact.hypot(q[0] - o.x, q[1] - o.y) < MARKS.apart)) continue;
      for (const side of [1, -1]) {
        const off = side * (s.halfWidth + 0.3);
        const [x, y] = [o.x - o.ty * off, o.y + o.tx * off];
        // Square to the street, for who comes along it, where there is room beside it.
        const set = (angle: number) =>
          l.put('guild-mast', x, y, angle, own, { gap: 0.02, scale: MARKS.scale });
        if (!set(exact.atan2(o.tx * side, -o.ty * side)) && !set(exact.atan2(o.ty, o.tx))) continue;
        marks.push([x, y]);
        break;
      }
    }
  });
}

/** Cloths across the lanes, from wall to wall, over everybody's heads. */
function cloths(l: Life, near: (x: number, y: number) => number, r: Rng): void {
  if (!l.has('lane-cloth')) return;
  const g = l.plan.grown;
  const blocks = g.houses.flatMap((h, k) =>
    h.state === 'ruined' || h.state === 'burnt' || h.pack ? [] : blocksOf(h, l.o.builds[k]!),
  );
  const reach = HANG.span[1] + 30;
  l.plan.streets.forEach((st, k) => {
    const s = g.streets[k]!;
    if (s.bridge || (s.role !== 'lane' && s.role !== 'alley' && s.role !== 'street')) return;
    const own = r.fork(`${k}`);
    const p = st.points;
    const arc = arcs(p);
    const length = arc[arc.length - 1]!;
    for (let a = 1.5; a < length - 1.5; a += 1.3) {
      const o = onLine(p, arc, a);
      const close = near(o.x, o.y);
      const about = blocks.filter(
        (b) => Math.abs(b.x - o.x) < reach && Math.abs(b.y - o.y) < reach,
      );
      const hit = (way: number): { d: number; top: number } | null => {
        let best: { d: number; top: number } | null = null;
        for (const b of about) {
          const m = meet(b, o.x, o.y, -o.ty * way, o.tx * way);
          if (m && m[1] > 0.88 && (!best || m[0] < best.d)) best = { d: m[0], top: b.top };
        }
        return best;
      };
      const [left, right] = [hit(1), hit(-1)];
      if (!left || !right) continue;
      const span = left.d + right.d;
      if (span < HANG.span[0] || span > HANG.span[1]) continue;
      const stretch = (span + 0.04) / HANG.long;
      // Tied to the lower of the two parapets, if that is high enough over the lane.
      const x = o.x - o.ty * (0.5 * (left.d - right.d));
      const y = o.y + o.tx * (0.5 * (left.d - right.d));
      const ground = Math.max(
        ...[-0.4, 0, 0.4].flatMap((t) =>
          [-1.2, 0, 1.2].map((e) =>
            l.o.ground(x - o.ty * t * span + o.tx * e, y + o.tx * t * span + o.ty * e),
          ),
        ),
      );
      const least = ground + HANG.clear + HANG.sag;
      const z = Math.min(left.top, right.top) + own.range(0.05, 0.5);
      if (z < least) continue;
      // Where one can hang: the next only some way on, whether this one is hung or not.
      a += own.range(...HANG.apart);
      if (own.nextFloat() > 0.05 + 0.95 * close) continue;
      const at = Math.max(least, Math.min(z, ground + 4.4));
      l.raise('lane-cloth', x, y, at, exact.atan2(o.tx, -o.ty), own, { stretch });
    }
  });
}

/** The town's own banners, two to each face of a gate; `works` are its walls and gates. */
function gates(l: Life, works: readonly Prop[], r: Rng): void {
  const list = works.filter((p) => p.part === 'town-gate');
  if (!l.has('wall-banner')) return;
  list.forEach((p, k) => {
    const own = r.fork(`${k}`);
    const [c, s] = [exact.cos(p.angle), exact.sin(p.angle)];
    for (const face of [1, -1])
      for (const side of [1, -1]) {
        const [u, w] = [3.42 * side * p.scale, 2.42 * face * p.scale];
        const angle = face > 0 ? p.angle : p.angle + Math.PI;
        l.raise(
          'wall-banner',
          p.x + c * u + s * w,
          p.y + s * u - c * w,
          p.z + 3 * p.scale,
          angle,
          own,
          {
            scale: 1.15 * p.scale,
          },
        );
      }
  });
}

/** Painted jars beside the doors, near the market and by houses of means. */
function pots(l: Life, near: (x: number, y: number) => number, r: Rng): void {
  if (!l.has('pots-dyed')) return;
  l.plan.grown.houses.forEach((h, k) => {
    const own = r.fork(`${k}`);
    if (h.state === 'ruined' || h.state === 'burnt' || h.state === 'abandoned') return;
    if (own.nextFloat() > 0.45 * near(h.x, h.y) + 0.35 * h.wealth - 0.1) return;
    const d = l.o.builds[k]!.doors.find((q) => q.main);
    if (!d) return;
    const [c, s] = [exact.cos(h.angle), exact.sin(h.angle)];
    const side = own.nextFloat() < 0.5 ? 1 : -1;
    for (const w of [side, -side]) {
      const a = w * (d.width / 2 + 1.1);
      const x = d.at[0] + d.out[2] * a + 0.5 * d.out[0];
      const z = d.at[2] - d.out[0] * a + 0.5 * d.out[2];
      const angle = h.angle + exact.atan2(-d.out[0], d.out[2]);
      const o = { gap: 0.03, scale: own.range(0.75, 0.95) };
      if (l.put('pots-dyed', h.x + c * x + s * z, h.y + s * x - c * z, angle, own, o)) break;
    }
  });
}

/** All of it, for a pack that builds in earth and has dyes to give. */
export function hangColors(l: Life, r: Rng): void {
  if (!l.o.pack.dyes) return;
  const g = l.plan.grown;
  const hearts = g.plots.filter((p) => p.use === 'market' || p.use === 'green');
  const at = hearts.map((p) => polyCentroid(p.polygon));
  const near = (x: number, y: number): number => {
    let d = Infinity;
    for (const c of at) d = Math.min(d, exact.hypot(c[0] - x, c[1] - y));
    // A village has little to spare for it.
    return Math.max(0, 1 - d / HANG.reach) * (0.35 + 0.65 * l.town);
  };
  masts(l, r.fork('masts'));
  waymarks(l, r.fork('waymarks'));
  cloths(l, near, r.fork('cloths'));
  gates(l, l.o.works ?? [], r.fork('gates'));
  pots(l, near, r.fork('pots'));
}
