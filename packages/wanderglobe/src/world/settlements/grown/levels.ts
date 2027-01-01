/**
 * Levels (P-065): the ground made fit to build on. The uphill side of a street is cut into
 * benches, a few houses to each; what a bench leaves behind it stands behind a wall, or slopes up
 * as a grassy bank where it is low. On the downhill side the houses themselves take the drop with
 * an exposed lower story. `finishedGround` tells the ground as it lies when all that is done, in
 * the order the terrain's edits apply it (`groundOps.ts`): benches from the lowest up, then streets.
 */
import * as exact from '../../../core/exact';
import { pointInPoly, segDist, SpatialHash } from '../geom';
import type { Poly } from '../geom';
import type { Beds } from './beds';
import { patchHeight } from './groundPatch';
import type { Draft } from './houses';
import { ruleOf } from './houses';
import { packOf } from './packs';
import { footprintCorners } from './lines';
import { hasRoom } from './stylePack';
import type { Town } from './town';
import { benchOrder } from './groundOps';
import type { Bench, GroundPatch, GrownPlan, RetainingRun } from './types';

const LEVEL = {
  /** A bench's and a street's edge meets the ground beside it over this run (m), as the edits do. */
  ramp: 3,
  verge: 1,
  /** Slope over a doorstep that is dug away under a house (m). */
  dig: 0.6,
  /** Yard kept level behind a house (m). */
  yard: 2.2,
  /** Neighbors whose levels differ by less share one bench (m). */
  same: 0.24,
  /** A cut higher than this is walled; lower ones are banks (m). */
  bank: 0.95,
  /** Between a wall and a second one behind it (m). */
  shelf: 3.6,
  /** A bench falls toward its street by so much (m per m), which spares a part of the cut. */
  fall: 0.045,
  /** The highest lower story a house shows on its low side, under its street's level (m). */
  story: 1.5,
  /** Neighbors whose backs differ by more than this have benches of their own (m). */
  jog: 2.4,
};

/** A street as the ground takes it: its line, heights and half width. */
interface Strip {
  points: readonly number[];
  z: readonly number[];
  halfWidth: number;
}

export type HeightAt = (x: number, y: number) => number;

/** The ground with a set of benches and streets worked into it. */
export function shaped(
  base: HeightAt,
  benches: readonly Bench[],
  streets: readonly Strip[],
): HeightAt {
  const order = benchOrder(benches);
  const rank = new Map(order.map((i, k) => [i, k]));
  const middle = benches.map((b) => {
    let x = 0;
    let y = 0;
    const n = b.ring.length / 2;
    for (let i = 0; i < b.ring.length; i += 2) {
      x += b.ring[i]! / n;
      y += b.ring[i + 1]! / n;
    }
    return [x, y] as const;
  });
  const flat = new SpatialHash<number>(16);
  benches.forEach((b, i) => {
    const [x0, y0, x1, y1] = box(b.ring);
    const e = LEVEL.ramp;
    flat.addBox(x0 - e, y0 - e, x1 + e, y1 + e, i);
  });
  const beds = new SpatialHash<number>(16);
  /** ax, ay, bx, by, za, zb, half per piece. */
  const segs: number[] = [];
  for (const s of streets)
    for (let i = 0; i + 1 < s.z.length; i++) {
      const [ax, ay, bx, by] = [
        s.points[i * 2]!,
        s.points[i * 2 + 1]!,
        s.points[i * 2 + 2]!,
        s.points[i * 2 + 3]!,
      ];
      const e = s.halfWidth + LEVEL.verge + LEVEL.ramp;
      const k = segs.length / 7;
      segs.push(ax, ay, bx, by, s.z[i]!, s.z[i + 1]!, s.halfWidth + LEVEL.verge);
      beds.addBox(
        Math.min(ax, bx) - e,
        Math.min(ay, by) - e,
        Math.max(ax, bx) + e,
        Math.max(ay, by) + e,
        k,
      );
    }
  const fade = (d: number): number => {
    const t = Math.max(0, Math.min(1, 1 - d / LEVEL.ramp));
    return t * t * (3 - 2 * t);
  };
  return (x, y) => {
    let h = base(x, y);
    const mine: number[] = [];
    flat.near(x, y, 0, (i) => {
      mine.push(i);
    });
    if (mine.length > 1) mine.sort((a, b) => rank.get(a)! - rank.get(b)!);
    for (const i of mine) {
      const b = benches[i]!;
      const d = pointInPoly(x, y, b.ring) ? 0 : edgeDist(b.ring, x, y);
      const w = fade(d);
      if (w <= 0) continue;
      const [cx, cy] = middle[i]!;
      const z = b.z + b.tilt[0] * (x - cx) + b.tilt[1] * (y - cy);
      h += (z - h) * w;
    }
    // Among streets the nearest bed holds; beside them its bank meets the ground.
    let best = Infinity;
    let bz = 0;
    beds.near(x, y, 0, (k) => {
      const o = k * 7;
      const r = segDist(x, y, segs[o]!, segs[o + 1]!, segs[o + 2]!, segs[o + 3]!);
      const d = Math.max(0, r.d - segs[o + 6]!);
      const key = d > 0 ? d : r.d * 1e-6 - 1;
      if (key < best) {
        best = key;
        bz = segs[o + 4]! + (segs[o + 5]! - segs[o + 4]!) * r.t;
      }
    });
    if (best < LEVEL.ramp) h += (bz - h) * fade(Math.max(0, best));
    return h;
  };
}

function box(p: Poly): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    y0 = Math.min(y0, p[i + 1]!);
    y1 = Math.max(y1, p[i + 1]!);
  }
  return [x0, y0, x1, y1];
}

function edgeDist(p: Poly, x: number, y: number): number {
  let d = Infinity;
  const n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    d = Math.min(d, segDist(x, y, p[i]!, p[i + 1]!, p[j]!, p[j + 1]!).d);
  }
  return d;
}

/** The finished ground (m) at any local point of a plan on its patch: benches and streets applied. */
export function finishedGround(plan: GrownPlan, patch: GroundPatch): HeightAt {
  return shaped(
    (x, y) => patchHeight(patch, x, y),
    plan.grown.benches,
    // Under a bridge the ground stays as it was.
    plan.streets.flatMap((s, i) =>
      plan.grown.streets[i]!.bridge
        ? []
        : [
            {
              points: s.points,
              z: plan.grown.streets[i]!.z,
              halfWidth: plan.grown.streets[i]!.halfWidth,
            },
          ],
    ),
  );
}

/** The same at one point; for many points keep the function `finishedGround` gives. */
export function finishedHeight(plan: GrownPlan, patch: GroundPatch, x: number, y: number): number {
  return finishedGround(plan, patch)(x, y);
}

/** What a house on a slope needs: its lot's stretch of a bench. */
interface Need {
  d: Draft;
  /** The street's height at its front, the bench's wanted height, and its depth from the front. */
  z: number;
  back: number;
}

export interface Levels {
  benches: Bench[];
  walls: RetainingRun[];
  /** The ground there was, and the streets worked into it. */
  base: HeightAt;
  strips: Strip[];
}

/** Cuts the benches the houses stand on and raises the walls behind them. */
export function cutTerraces(t: Town, beds: Beds, drafts: readonly Draft[]): Levels {
  const g = t.ground;
  const base: HeightAt = (x, y) => g.height(x, y);
  const strips = beds.list
    .filter((b) => !b.over)
    .map((b) => ({
      points: b.points,
      z: b.z,
      halfWidth: t.net.ways[b.way]!.halfWidth,
    }));
  const benches: Bench[] = [];
  const walls: RetainingRun[] = [];
  if (t.square && beds.square) {
    const s = beds.square;
    benches.push(
      bench(t.square.ring, s.tilt, (x, y) => s.z + s.tilt[0] * (x - s.x) + s.tilt[1] * (y - s.y)),
    );
  }
  // What lies under each house when the streets alone are laid.
  const bare = shaped(base, benches, strips);
  const rule = t.pack.levels;
  const needs: Need[] = [];
  for (const d of drafts) {
    if (d.yard || postsOf(t, d)) continue;
    const c = footprintCorners(d.feet[0]!, 0.3);
    const hs = [0, 1, 2, 3].map((k) => bare(c[k * 2]!, c[k * 2 + 1]!));
    const relief = Math.max(...hs) - Math.min(...hs);
    if (relief < rule.from) continue;
    const z0 = frontHeight(beds, d);
    const up = 0.5 * (hs[2]! + hs[3]!) - z0;
    if (up > 0.45 * rule.from) {
      // The bench lies a little over the street, the more the steeper the ground.
      needs.push({ d, z: z0 + Math.min(0.75, 0.32 * up), back: depthOf(d) + LEVEL.yard });
    }
  }
  terraces(t, needs, bare, benches, walls);
  return { benches, walls, base, strips };
}

/** Levels the yards' buildings and sets every house's floor on the finished ground. */
export function setFloors(t: Town, l: Levels, drafts: readonly Draft[]): void {
  yards(t, drafts, shaped(l.base, l.benches, l.strips), l.benches);
  // Where the ground falls off by more than one lower story hides, it is raised.
  const cutGround = shaped(l.base, l.benches, l.strips);
  for (const d of drafts)
    if (!d.yard) {
      const { up, down } = postsOf(t, d) ?? { up: LEVEL.dig, down: LEVEL.story };
      l.benches.push(...dugGround(d, cutGround, up));
      // Nothing is heaped up in a mill's stream.
      if (d.house.water === undefined) l.benches.push(...madeGround(d, cutGround, down));
    }
  let ground = shaped(l.base, l.benches, l.strips);
  floors(t, drafts, ground);
  // A neighbor's higher terrace may still run in over the floor of a room: there its own ground wins.
  const own = drafts.filter(
    (d) => d.buried && !postsOf(t, d) && hasRoom(packOf(t.pack, d.house).houses[d.house.type]),
  );
  if (own.length) {
    for (const d of own)
      for (const f of d.feet)
        l.benches.push({
          ring: footprintCorners(f, 0.3),
          z: Math.min(d.house.floorZ - 0.25, d.house.frontZ! + 0.1),
          tilt: [0, 0],
          over: true,
        });
    ground = shaped(l.base, l.benches, l.strips);
    floors(t, drafts, ground, new Set(own));
  }
  l.walls = l.walls.map((w) => measured(w, ground));
}

/** What the posts of a house take of a slope, or nothing where it stands on the ground. */
const postsOf = (t: Town, d: Draft) => packOf(t.pack, d.house).levels.posts;

/** Ground cut away under each part of a house where the slope stands `most` m over its doorstep. */
function dugGround(d: Draft, ground: HeightAt, most: number): Bench[] {
  const main = d.feet[0]!;
  const door = ground(main.x + (main.hv + 0.6) * main.uy, main.y - (main.hv + 0.6) * main.ux);
  const out: Bench[] = [];
  for (const f of d.feet) {
    const c = footprintCorners(f, 0.25);
    const over = Math.max(...[0, 1, 2, 3].map((k) => ground(c[k * 2]!, c[k * 2 + 1]!))) - door;
    if (over < most) continue;
    out.push({ ring: footprintCorners(f, 0.6), z: door + 0.1, tilt: [0, 0] });
  }
  return out;
}

/** Ground raised under the low half of each part of a house, so that one lower story will do. */
function madeGround(d: Draft, ground: HeightAt, most: number): Bench[] {
  const main = d.feet[0]!;
  const door = ground(main.x + (main.hv + 0.6) * main.uy, main.y - (main.hv + 0.6) * main.ux);
  const out: Bench[] = [];
  for (const f of d.feet) {
    const c = footprintCorners(f, 0.25);
    const low = [0, 1, 2, 3].map((k) => door - ground(c[k * 2]!, c[k * 2 + 1]!) > most + 0.15);
    if (!low.some((v) => v)) continue;
    // The wing whole; of the main mass what lies away from the door.
    const front = f === main ? -0.2 * f.hv : -f.hv;
    const depth = 0.5 * (f.hv - front);
    const mid = 0.5 * (f.hv + front);
    const back = { ...f, x: f.x - mid * f.uy, y: f.y + mid * f.ux, hv: depth };
    out.push({ ring: footprintCorners(back, 0.9), z: door - most, tilt: [0, 0] });
  }
  return out;
}

/** A bench whose `z` is the height at the mean of its corners. */
function bench(ring: Poly, tilt: [number, number], at: HeightAt): Bench {
  let x = 0;
  let y = 0;
  const n = ring.length / 2;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]! / n;
    y += ring[i + 1]! / n;
  }
  return { ring: ring.slice(), z: at(x, y), tilt };
}

/** The street's height before a lot's middle. */
function frontHeight(beds: Beds, d: Draft): number {
  return beds.at(d.lot.way, 0.5 * (d.lot.a0 + d.lot.a1));
}

/** From a lot's front line to the back wall of its house, wing included (m). */
function depthOf(d: Draft): number {
  const [ax, ay, bx, by] = d.lot.frontage;
  const l = exact.hypot(bx - ax, by - ay) || 1;
  const vx = -(by - ay) / l;
  const vy = (bx - ax) / l;
  let most = 0;
  for (const f of d.feet) {
    const c = footprintCorners(f);
    for (let i = 0; i < c.length; i += 2)
      most = Math.max(most, (c[i]! - ax) * vx + (c[i + 1]! - ay) * vy);
  }
  return most;
}

/** Benches for runs of neighbors on the uphill side, each with its wall or bank behind. */
function terraces(
  t: Town,
  needs: Need[],
  bare: HeightAt,
  benches: Bench[],
  walls: RetainingRun[],
): void {
  const step = t.pack.levels.step;
  const uphill = needs
    .filter((n) => n.back > 0)
    .sort(
      (p, q) => p.d.lot.way - q.d.lot.way || p.d.lot.side - q.d.lot.side || p.d.lot.a0 - q.d.lot.a0,
    );
  const runs: Need[][] = [];
  for (const n of uphill) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (
      run &&
      last &&
      last.d.lot.way === n.d.lot.way &&
      last.d.lot.side === n.d.lot.side &&
      Math.abs(last.d.lot.a1 - n.d.lot.a0) < 0.5 &&
      Math.abs(run[0]!.z - n.z) < 2 * LEVEL.same &&
      Math.abs(run[0]!.back - n.back) < LEVEL.jog &&
      run.length < 7
    )
      run.push(n);
    else runs.push([n]);
  }
  for (const run of runs) {
    const z = run.reduce((s, n) => s + n.z, 0) / run.length;
    // The row's front corners in order along +u, and the back line behind them.
    const lots = run.map((n) => n.d.lot);
    if (t.net.ways[lots[0]!.way]!.sides[lots[0]!.side].way === -1) {
      lots.reverse();
      run.reverse();
    }
    const front: number[] = [];
    const rear: number[] = [];
    const deep = Math.max(...run.map((n) => n.back));
    lots.forEach((l, i) => {
      const [ax, ay, bx, by] = l.frontage;
      const p = l.polygon;
      const n = p.length;
      const k = Math.min(1, deep / l.depth);
      const cx = ax + (p[n - 2]! - ax) * k;
      const cy = ay + (p[n - 1]! - ay) * k;
      const dx = bx + (p[n - 4]! - bx) * k;
      const dy = by + (p[n - 3]! - by) * k;
      if (i === 0) {
        front.push(ax, ay);
        rear.push(cx, cy);
      }
      front.push(bx, by);
      rear.push(dx, dy);
    });
    const ring = [...front];
    for (let i = rear.length - 2; i >= 0; i -= 2) ring.push(rear[i]!, rear[i + 1]!);
    const o = outward(front, rear, 0);
    const e = outward(front, rear, rear.length - 2);
    const tilt: [number, number] = [
      0.5 * (o[0] + e[0]) * LEVEL.fall,
      0.5 * (o[1] + e[1]) * LEVEL.fall,
    ];
    benches.push({ ring, z: z + 0.5 * deep * LEVEL.fall, tilt });
    const behind = z + deep * LEVEL.fall;
    // The cut behind: how high the ground stands a ramp's run farther back.
    let most = 0;
    for (let i = 0; i < rear.length; i += 2) {
      const o = outward(front, rear, i);
      most = Math.max(
        most,
        bare(rear[i]! + o[0] * LEVEL.ramp, rear[i + 1]! + o[1] * LEVEL.ramp) - behind,
      );
    }
    if (most < LEVEL.bank) continue;
    // The uphill ground lies on the left of the face, so the line runs against +u.
    const face: number[] = [];
    for (let i = rear.length - 2; i >= 0; i -= 2) face.push(rear[i]!, rear[i + 1]!);
    const crown = run.some((n) => n.d.lot.kind === 'farms') ? 'fence' : 'coping';
    if (most <= step) {
      walls.push({ points: face, top: [], foot: [], crown });
      continue;
    }
    // Too high for one wall: a shelf of garden between two.
    const shelf: number[] = [];
    for (let i = 0; i < rear.length; i += 2) {
      const o = outward(front, rear, i);
      shelf.push(rear[i]! + o[0] * LEVEL.shelf, rear[i + 1]! + o[1] * LEVEL.shelf);
    }
    const back: number[] = [];
    for (let i = shelf.length - 2; i >= 0; i -= 2) back.push(shelf[i]!, shelf[i + 1]!);
    const half = Math.min(step, 0.55 * most);
    benches.push({ ring: [...rear, ...back], z: behind + half, tilt: [0, 0] });
    walls.push({ points: face, top: [], foot: [], crown: 'hedge' });
    walls.push({ points: back, top: [], foot: [], crown });
  }
}

/** The unit direction from a front point to the rear point behind it. */
function outward(front: number[], rear: number[], i: number): [number, number] {
  const dx = rear[i]! - front[i]!;
  const dy = rear[i + 1]! - front[i + 1]!;
  const l = exact.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/** Barns and sheds on a slope get a level stand of their own. */
function yards(t: Town, drafts: readonly Draft[], ground: HeightAt, benches: Bench[]): void {
  for (const d of drafts) {
    if (!d.yard) continue;
    const from = postsOf(t, d)?.up ?? t.pack.levels.from;
    const f = d.feet[0]!;
    const c = footprintCorners(f, 0.3);
    const hs = [0, 1, 2, 3].map((k) => ground(c[k * 2]!, c[k * 2 + 1]!));
    const hi = Math.max(...hs);
    const lo = Math.min(...hs);
    if (hi - lo < from) continue;
    benches.push({ ring: footprintCorners(f, 0.9), z: lo + 0.35 * (hi - lo), tilt: [0, 0] });
  }
}

/** Floors a plinth over the ground at the door, never under the ground at any wall. */
function floors(
  t: Town,
  drafts: readonly Draft[],
  ground: HeightAt,
  /** Houses whose floors are set. */
  set?: ReadonlySet<Draft>,
): void {
  for (const d of drafts) {
    const h = d.house;
    const f = d.feet[0]!;
    const plinth = ruleOf(packOf(t.pack, h), h.type).plinth;
    const whole = packOf(t.pack, h).houses[h.type]?.whole;
    // Before the door, or before the stoop of a house that has a deep one.
    const before = f.hv + (whole?.before ?? 0) + 0.6;
    const doorX = f.x + before * f.uy;
    const doorY = f.y - before * f.ux;
    const door = ground(doorX, doorY);
    let lo = Infinity;
    let hi = -Infinity;
    const side = { front: Infinity, right: Infinity, back: Infinity, left: Infinity };
    for (const foot of d.feet) {
      const c = footprintCorners(foot, 0.25);
      for (let k = 0; k < 4; k++) {
        const q = (k + 1) % 4;
        for (const s of [0, 0.25, 0.5, 0.75]) {
          const x = c[k * 2]! + (c[q * 2]! - c[k * 2]!) * s;
          const y = c[k * 2 + 1]! + (c[q * 2 + 1]! - c[k * 2 + 1]!) * s;
          const z = ground(x, y);
          lo = Math.min(lo, z);
          hi = Math.max(hi, z);
          if (foot === f && s === 0.5) side[(['front', 'right', 'back', 'left'] as const)[k]!] = z;
        }
      }
    }
    // A temple's wide floor may stand higher: the hill behind it must not come in over the floor.
    const most = door + plinth + (whole ? 1.6 : 1.1);
    // A mill's floor keeps clear of its stream.
    const dry = h.water === undefined ? -Infinity : h.water + 0.7;
    const floor = set?.has(d) ? h.floorZ : Math.max(door + plinth, Math.min(hi + 0.12, most), dry);
    d.buried = hi - floor > 0.3;
    h.floorZ = floor;
    // A mill's wall goes down to the bed of its stream.
    h.lowZ = Math.min(lo, floor, (h.water ?? Infinity) - 0.9);
    h.frontZ = door;
    if (postsOf(t, d) && hi - door > 0.3) h.rise = hi - door;
    let low: NonNullable<typeof h.lowSide> = 'back';
    for (const s of ['front', 'right', 'back', 'left'] as const)
      if (side[s] < side[low] - 0.15) low = s;
    h.lowSide = h.water === undefined ? low : 'back';
  }
}

/** A wall's ground above and below, read where the ramps have run out. */
function measured(w: RetainingRun, ground: HeightAt): RetainingRun {
  const n = w.points.length / 2;
  const top: number[] = [];
  const foot: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const dx = w.points[b * 2]! - w.points[a * 2]!;
    const dy = w.points[b * 2 + 1]! - w.points[a * 2 + 1]!;
    const l = exact.hypot(dx, dy) || 1;
    const x = w.points[i * 2]!;
    const y = w.points[i * 2 + 1]!;
    const f = ground(x + (dy / l) * 0.4, y - (dx / l) * 0.4);
    const e = LEVEL.ramp + 0.05;
    const u = ground(x - (dy / l) * e, y + (dx / l) * e);
    foot.push(f);
    top.push(Math.max(f + 0.3, u));
  }
  return { ...w, top, foot };
}
