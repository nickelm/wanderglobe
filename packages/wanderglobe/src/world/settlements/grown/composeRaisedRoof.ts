/**
 * The roofs of a house on posts (P-069, WP-2.212): a steep one over the room, in two gables or
 * four hips, and the low skirt over the verandas. Each slope is a flat plane between two lines,
 * its drip and its head; where two of them meet, an upright plane cuts both and a roll of leaves
 * covers the joint. The near roof lays the kit's strips on the planes and the far one draws them.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { toward } from './composeColors';
import { baysOf, OUT, runOf, UP, type Draft } from './composeDraft';
import { onSlope, planeOf, rowsOf, slopeOf, type Slope } from './composeRoof';
import { FAR, type V3 } from './composeTypes';
import type { Raised } from './grammarRaised';
import { rectOf, SIDES, type Side } from './grammarMasses';
import type { Slot } from './stylePack';
import { cross, quatOfAxes, rotate } from './warp';

/** A slope between its drip and its head, and what its two ends are. */
interface Plane {
  s: Slope;
  /** From the wall line down the slope to the drip (m). */
  drop: number;
  /** Where the drip and the head begin and end along it. */
  low: [number, number];
  high: [number, number];
  /** A free gable's edge, else it is cut there by a hip or simply ends. */
  ends: [End, End];
  clip: number[];
}
type End = 'verge' | 'hip';

/** A hip from its drip corner to its head, on the planes' lower faces. */
interface Hip {
  from: V3;
  to: V3;
  lift: number;
}

export interface RaisedRoofs {
  tall: Plane[];
  skirts: Plane[];
  hips: Hip[];
  /** The tall roof's ridge: from and to along it, its height and its middle across it. */
  ridge: { from: number; to: number; y: number; mid: number };
}

/** The skirt runs on over the floor's edge by this much at the front (m). */
const OVER = 0.5;
/** Longest stretch of a far face between two cuts (m). */
const CUT = 5;

const NEXT: Record<Side, [Side, Side]> = {
  // The neighbors at the low and the high end of x or z.
  front: ['left', 'right'],
  back: ['left', 'right'],
  left: ['back', 'front'],
  right: ['back', 'front'],
};
const alongX = (side: Side): boolean => side === 'front' || side === 'back';

/** The slope over one side, its wall line at `edge` and height `y`. */
function over(d: Draft, side: Side, edge: number, y: number, rise: number, run: number): Slope {
  const out = OUT[side];
  const o: V3 = alongX(side) ? [0, y, edge] : [edge, y, 0];
  const along: V3 = alongX(side) ? [1, 0, 0] : [0, 0, 1];
  const pitch = exact.atan2(rise, run);
  return slopeOf(d.shape.main, out, o, along, pitch, run / exact.cos(pitch), 0, 0);
}

const faceAt = (r: Raised['room'], side: Side): number =>
  side === 'front' ? r.z1 : side === 'back' ? r.z0 : side === 'right' ? r.x1 : r.x0;

const sq = (v: number): number => v * v;

/** The upright plane through two points, keeping the side `keep` lies on. */
function upright(d: Draft, a: V3, b: V3, keep: V3): number {
  const l = Math.sqrt(sq(b[0] - a[0]) + sq(b[2] - a[2]));
  let n: V3 = [(b[2] - a[2]) / l, 0, -(b[0] - a[0]) / l];
  if (n[0] * (keep[0] - a[0]) + n[2] * (keep[2] - a[2]) > 0) n = [-n[0], 0, -n[2]];
  return d.clip(n, n[0] * a[0] + n[2] * a[2]);
}

export function planRaisedRoofs(d: Draft): RaisedRoofs {
  const { main, roof } = d.shape;
  const h = d.shape.raised!;
  const thick = d.part(roof.rule.parts!.field).info.size[1] - 0.05;
  const hips: Hip[] = [];
  const room = rectOf(main);
  const rise = main.top - main.eaves;
  const ends: [Side, Side] = main.ridge === 'x' ? ['left', 'right'] : ['back', 'front'];
  const flanks: [Side, Side] = main.ridge === 'x' ? ['back', 'front'] : ['left', 'right'];
  const [a0, a1] = main.ridge === 'x' ? [room.x0, room.x1] : [room.z0, room.z1];
  const [c0, c1] = main.ridge === 'x' ? [room.z0, room.z1] : [room.x0, room.x1];
  const half = (c1 - c0) / 2;
  const mid = (c0 + c1) / 2;
  // How far in the ridge of a hipped roof begins.
  const inset = h.hip ? Math.min(half, (a1 - a0) * 0.36) : 0;
  const eaves = roof.rule.eaves;
  const join = (p: Plane, q: Plane, i: 0 | 1, j: 0 | 1) => {
    const low = onSlope(p.s, p.low[i], -p.drop);
    const high = onSlope(p.s, p.high[i], p.s.length);
    p.clip.push(upright(d, low, high, onSlope(p.s, (p.low[0] + p.low[1]) / 2, 0)));
    q.clip.push(upright(d, low, high, onSlope(q.s, (q.low[0] + q.low[1]) / 2, 0)));
    p.ends[i] = 'hip';
    q.ends[j] = 'hip';
    hips.push({
      from: low,
      to: high,
      lift: thick / 2 / exact.cos(p.s.pitch) + thick / 2 / exact.cos(q.s.pitch),
    });
  };

  const tall: Plane[] = flanks.map((side) => {
    const s = over(d, side, faceAt(room, side), main.eaves, rise, half);
    const g = h.hip ? (eaves * inset) / half : roof.rule.gable;
    return {
      s,
      drop: eaves / exact.cos(s.pitch),
      low: [a0 - g, a1 + g],
      high: h.hip ? [a0 + inset, a1 - inset] : [a0 - g, a1 + g],
      ends: ['verge', 'verge'],
      clip: [],
    };
  });
  if (h.hip)
    ends.forEach((side, i) => {
      const s = over(d, side, faceAt(room, side), main.eaves, rise, inset);
      const p: Plane = {
        s,
        drop: (eaves * inset) / half / exact.cos(s.pitch),
        low: [c0 - eaves, c1 + eaves],
        high: [mid, mid],
        ends: ['hip', 'hip'],
        clip: [],
      };
      join(tall[0]!, p, i as 0 | 1, 0);
      join(tall[1]!, p, i as 0 | 1, 1);
      tall.push(p);
    });

  const { deep, floor, skirt } = h;
  const past = (side: Side) => (OVER * deep[side]) / deep.front;
  const byside: Partial<Record<Side, Plane>> = {};
  for (const side of SIDES) {
    if (!deep[side]) continue;
    const [n0, n1] = NEXT[side];
    const s = over(d, side, faceAt(floor, side), skirt.y - skirt.fall, skirt.fall, deep[side]);
    const [f0, f1] = alongX(side) ? [floor.x0, floor.x1] : [floor.z0, floor.z1];
    const [r0, r1] = alongX(side) ? [room.x0, room.x1] : [room.z0, room.z1];
    const g = 0.45;
    byside[side] = {
      s,
      drop: past(side) / exact.cos(s.pitch),
      low: [deep[n0] ? f0 - past(n0) : f0 - g, deep[n1] ? f1 + past(n1) : f1 + g],
      high: [deep[n0] ? r0 : f0 - g, deep[n1] ? r1 : f1 + g],
      ends: ['verge', 'verge'],
      clip: [],
    };
  }
  for (const [p, i] of [
    ['front', 1],
    ['back', 0],
  ] as const)
    for (const [q, j] of [
      ['left', 0],
      ['right', 1],
    ] as const)
      if (byside[p] && byside[q]) join(byside[p], byside[q], j, i);

  return {
    tall,
    skirts: Object.values(byside),
    hips,
    ridge: { from: tall[0]!.high[0], to: tall[0]!.high[1], y: main.top, mid },
  };
}

/** Which way along the slope a strip's own +x runs. */
const mirrorOf = (s: Slope): number => {
  const x = rotate(s.turn, [1, 0, 0]);
  return x[0] * s.along[0] + x[2] * s.along[2] > 0 ? 1 : -1;
};

export function layRaisedRoofs(d: Draft, roofs: RaisedRoofs): void {
  const r = d.rng.fork('roof strips');
  const mends = d.rng.fork('roof mends');
  for (const p of [...roofs.tall, ...roofs.skirts]) lay(d, p, r, mends);
  const long = d.part('hip-roll').info.size[2];
  for (const h of roofs.hips) {
    const v: V3 = [h.to[0] - h.from[0], h.to[1] - h.from[1], h.to[2] - h.from[2]];
    const l = Math.sqrt(sq(v[0]) + sq(v[1]) + sq(v[2]));
    const z: V3 = [-v[0] / l, -v[1] / l, -v[2] / l];
    const side = cross(UP, z);
    const w = Math.sqrt(sq(side[0]) + sq(side[2]));
    const x: V3 = [side[0] / w, 0, side[2] / w];
    const y = cross(z, x);
    const turn = quatOfAxes(x, y, z);
    const n = Math.max(1, Math.round(l / long));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      d.put(
        'hip-roll',
        [h.from[0] + v[0] * t, h.from[1] + v[1] * t + h.lift, h.from[2] + v[2] * t],
        turn,
        [1, 1, l / n / long],
        r,
      );
    }
  }
  ridge(d, roofs, r);
}

/** Leaves laid anew where the roof leaked, or moss where nobody mends it. */
function patch(d: Draft, r: Rng): string | null {
  const { state } = d.house;
  const c = state === 'patched' ? 0.2 : state === 'abandoned' ? 0.35 : 0.05;
  const t = r.range(0.2, 0.5);
  if (!r.chance(c)) return null;
  return toward(d.colors.thatch, state === 'abandoned' ? '#5B6A34' : '#A98F5C', t);
}

function lay(d: Draft, p: Plane, r: Rng, mends: Rng): void {
  const { eave, field, verge } = d.shape.roof.rule.parts!;
  const e = d.part(eave).info;
  const made = -(e.anchors.wall?.[2] ?? -0.75);
  const unit = e.size[0];
  const step = d.part(field).info.size[2];
  const { s } = p;
  const ke = p.drop / made;
  const rows = rowsOf(s.length, e.size[2] * ke - p.drop, step);
  const mid = (p.low[0] + p.low[1]) / 2;
  d.roofs.push({
    ...planeOf(s, p.drop, d.part(field).info.size[1] - 0.05, p.clip),
    from: p.low[0],
    to: p.low[1],
  });
  const reach = (q: number): [number, number] => {
    const t = Math.max(0, Math.min(1, (q + p.drop) / (s.length + p.drop)));
    return [p.low[0] + (p.high[0] - p.low[0]) * t, p.low[1] + (p.high[1] - p.low[1]) * t];
  };
  for (const b of baysOf(p.low[1] - p.low[0], d.bay, false)) {
    const a = p.low[0] + b.at;
    const near = Math.abs(a - mid) - b.width / 2;
    const put = (id: string, q: number, kz: number) => {
      // A strip wholly beyond a hip would be cut away.
      const [lo, hi] = reach(q);
      if (near > 0 && (a > mid ? a - b.width / 2 > hi : a + b.width / 2 < lo)) return;
      const tint = patch(d, mends);
      d.put(id, onSlope(s, a, q), s.turn, [b.width / unit, 1, kz], r, {
        clip: p.clip,
        ...(tint ? { tint: { thatch: tint } } : {}),
      });
    };
    put(eave, -p.drop, ke);
    for (const row of rows) put(field, row.at, row.size / step);
  }
  const way = mirrorOf(s);
  p.ends.forEach((end, i) => {
    if (end !== 'verge') return;
    const a = p.low[i]!;
    const kx = (i === 0 ? -1 : 1) * way;
    d.put(`${verge}-foot`, onSlope(s, a, -p.drop), s.turn, [kx, 1, ke], r);
    for (const row of rows)
      d.put(verge, onSlope(s, a, row.at), s.turn, [kx, 1, row.size / step], r);
  });
}

function ridge(d: Draft, roofs: RaisedRoofs, r: Rng): void {
  const { main, raised } = d.shape;
  const cap = d.shape.roof.rule.parts!.ridge;
  const { from, to, y, mid } = roofs.ridge;
  const a: V3 = main.ridge === 'x' ? [1, 0, 0] : [0, 0, 1];
  const at = (v: number): V3 => (main.ridge === 'x' ? [v, y, mid] : [mid, y, v]);
  const turn = (out: V3) => quatOfAxes(out, UP, cross(out, UP));
  const inset = 0.4;
  const [lo, hi] = raised!.hip ? [from - 0.15, to + 0.15] : [from, to];
  const unit = d.part(cap).info.size[0];
  if (hi - lo > 2 * inset + 0.05)
    for (const b of baysOf(hi - lo - 2 * inset, d.bay, false))
      d.put(cap, at(lo + inset + b.at), turn(a), [b.width / unit, 1, 1], r);
  const sheaves = r.chance(0.35 + 0.5 * d.house.wealth);
  for (const [v, k] of [
    [lo, -1],
    [hi, 1],
  ] as const) {
    const out = turn([a[0] * k, 0, a[2] * k]);
    d.put(`${cap}-end`, at(v), out, [1, 1, 1], r);
    if (sheaves) d.put('ridge-sheaf', at(v), out, [1, 1, 1], r);
  }
}

/** The boards or mats that close a gable, cut by the two slopes over it. */
export function layGables(d: Draft): void {
  const { main, raised } = d.shape;
  if (raised!.hip) return;
  const r = d.rng.fork('gables');
  const rise = main.top - main.eaves;
  for (const side of main.ridge === 'x'
    ? (['left', 'right'] as const)
    : (['back', 'front'] as const)) {
    const run = runOf(rectOf(main), side);
    const half = run.length / 2;
    const c = exact.cos(main.pitch);
    const v = exact.sin(main.pitch);
    const clip = [-1, 1].map((k) => {
      const n: V3 = [run.ax[0] * k * v, c, run.ax[2] * k * v];
      const e: V3 = [
        run.x + run.ax[0] * (half + k * half),
        main.eaves,
        run.z + run.ax[2] * (half + k * half),
      ];
      return d.clip(n, n[0] * e[0] + n[1] * e[1] + n[2] * e[2]);
    });
    const [, tall] = d.part('gable-mat-bay').info.size;
    const n = Math.max(1, Math.round(run.length / d.bay));
    const w = run.length / n;
    for (let row = 0; row * tall < rise; row++)
      for (let i = 0; i < n; i++) {
        const from = Math.max(0, Math.max(i * w - half, half - (i + 1) * w));
        if (row * tall >= rise * (1 - from / half)) continue;
        d.onWall(
          row === 0 ? 'gable-mat-bay' : 'gable-slat-bay',
          run,
          (i + 0.5) * w,
          main.eaves + row * tall,
          { width: w },
          r,
          { clip },
        );
      }
  }
}

/** The far roof: every plane with its drip's edge, its underside and its free ends. */
export function farRaisedRoofs(d: Draft, roofs: RaisedRoofs): void {
  const t = d.part(d.shape.roof.rule.parts!.field).info.size[1] - 0.03;
  for (const p of [...roofs.tall, ...roofs.skirts]) {
    const { s } = p;
    const up = mirrorOf(s) > 0;
    const put = (c: V3[], shade: number, slot: Slot = 'thatch', cut = CUT) =>
      d.face((up ? c : [...c].reverse()).flat(), slot, { cut, lods: FAR, shade });
    const skirt = roofs.skirts.includes(p);
    const q = s.length + (skirt ? 0 : t * exact.tan(s.pitch / 2));
    const at = (a: number, k: number, y: number) => onSlope(s, a, k, y);
    const [l0, l1] = p.low;
    const [h0, h1] = p.high;
    const top =
      h1 - h0 > 0.05
        ? [at(l0, -p.drop, t), at(l1, -p.drop, t), at(h1, q, t), at(h0, q, t)]
        : [at(l0, -p.drop, t), at(l1, -p.drop, t), at(h0, q, t)];
    put(top, 1);
    put(
      [at(l0, -p.drop, -0.1), at(l1, -p.drop, -0.1), at(l1, -p.drop, t), at(l0, -p.drop, t)],
      0.85,
    );
    // From under it one sees the shade over a veranda and under the eaves.
    const k = skirt ? s.length : 0;
    const f = (k + p.drop) / (s.length + p.drop);
    const u0 = l0 + (h0 - l0) * f;
    const u1 = l1 + (h1 - l1) * f;
    put([at(u0, k, 0), at(u1, k, 0), at(l1, -p.drop, -0.1), at(l0, -p.drop, -0.1)], 0.5);
    p.ends.forEach((end, i) => {
      if (end !== 'verge') return;
      const a = p.low[i]!;
      const c = [at(a, -p.drop, -0.1), at(a, -p.drop, t), at(a, q, t), at(a, q, -0.1)];
      put(i === 0 ? c : c.reverse(), 0.9, 'thatch', 0);
    });
  }
  const { main, raised } = d.shape;
  if (raised!.hip) return;
  for (const side of main.ridge === 'x'
    ? (['left', 'right'] as const)
    : (['back', 'front'] as const)) {
    const run = runOf(rectOf(main), side);
    const e = (k: number, y: number): V3 => [run.x + run.ax[0] * k, y, run.z + run.ax[2] * k];
    d.face(
      [...e(0, main.eaves), ...e(run.length, main.eaves), ...e(run.length / 2, main.top)],
      'shingle',
      { cut: 0, lods: FAR, shade: 0.75 },
    );
  }
}
