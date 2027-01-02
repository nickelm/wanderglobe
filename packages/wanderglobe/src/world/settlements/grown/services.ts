/**
 * What a place needs beside homes (P-065): a shrine and a hall on the square, an inn where the
 * main road comes in, a smithy by the road at the edge, storehouses at the quay, shops at the
 * heart, workshops among the crafts, a mill on the water. The pack says how many people each
 * serves; each takes the lots that suit it, joining neighbors where one is too narrow.
 */
import * as exact from '../../../core/exact';
import { Land } from './net';
import { arcs, nearestOn, onLine, resample, sq } from './lines';
import { deepenLot, mergeLots } from './lots';
import { leastWay, worn } from './paths';
import { pointInPoly, segDist } from '../geom';
import { depthOfWidth, flowSpeed } from '../../water/hydraulics';
import { SPECIALTIES } from '../specialties';
import { apart, layWay, pathRule } from './streets';
import { roomBefore } from './stylePack';
import type { StylePack } from './stylePack';
import { beyondWall, farmsteads, isSolid, plotRule } from './town';
import type { Lot, Town } from './town';
import type { HouseType, SettlementPast } from './types';

/** The front and depth (m) a building's lot needs, from the pack's sizes. */
export function roomFor(
  pack: StylePack,
  type: HouseType,
  spare: number,
): { front: number; depth: number } {
  const rule = pack.houses[type];
  if (!rule) return { front: 8, depth: 12 };
  const gable = rule.ridge === 'across';
  const u = gable ? rule.width[0] : rule.length[0];
  const v = gable ? rule.length[0] : rule.width[0];
  return { front: u + 1.2, depth: v + (rule.wing > 0.7 ? 9 : spare) + roomBefore(rule) };
}

/** How high a lot lies between the lowest of the place and the highest, 0..1. */
function highest(t: Town, lot: Lot): number {
  const at = (l: Lot): number => {
    const [ax, ay, bx, by] = l.frontage;
    const k = (0.4 * l.depth) / Math.max(1, l.a1 - l.a0);
    return t.ground.height(0.5 * (ax + bx) - (by - ay) * k, 0.5 * (ay + by) + (bx - ax) * k);
  };
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of t.lots) {
    if (l.gone || l.use !== 'house') continue;
    const h = at(l);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return (at(lot) - lo) / Math.max(1, hi - lo);
}

/** How well a lot suits a building; below 0 never. */
function suits(t: Town, l: Lot, type: HouseType, far: number): number {
  const w = t.net.ways[l.way]!;
  const front = l.a1 - l.a0;
  const near = 1 - Math.min(1, l.net / Math.max(60, far));
  const road = w.kind === 'road' ? 1 : 0;
  const ring = w.kind === 'ring' ? 1 : 0;
  const x = 0.5 * (l.frontage[0] + l.frontage[2]);
  const y = 0.5 * (l.frontage[1] + l.frontage[3]);
  switch (type) {
    case 'shrine':
      return (
        1 + 2 * ring + near + 0.05 * (t.ground.height(x, y) - t.ground.height(t.site.x, t.site.y))
      );
    case 'hall':
    case 'guildhall':
      // The hall of a village of farmsteads looks down on it.
      if (type === 'hall' && farmsteads(t)) return 1 + 0.4 * near + 5 * highest(t, l);
      return 1 + 2.4 * ring + near + 0.03 * front;
    case 'temple':
      // As near the market as it has the room.
      return 1 + 2 * ring + 4 * near;
    case 'inn': {
      // Where the road comes in: the first lots of an arm, or on the square beside its mouth.
      const mouth = ring
        ? Math.min(
            99,
            ...w.sides[l.side].mouths
              .filter((m) => m.taken)
              .map((m) => Math.min(Math.abs(m.a - l.a0), Math.abs(m.a - l.a1))),
          )
        : 0;
      return 1 + near * 1.6 + road * 1.2 + (ring && mouth < 6 ? 1.4 : 0) + 0.02 * front;
    }
    case 'smithy':
      return (
        1 + road * 1.5 + (l.kind === 'craft' ? 1.4 : 0) - Math.abs(near - 0.35) * 1.6 - ring * 3
      );
    case 'storehouse':
      return 1 + (l.kind === 'harbor' ? 4 : 0) + (l.kind === 'craft' ? 0.8 : 0) + 0.8 * near - ring;
    case 'shop':
      return 1 + near * 2.5 + ring * 1.2 + road * 0.5;
    case 'workshop':
      return 1 + (l.kind === 'craft' ? 3 : 0) + 0.6 * near - ring * 2;
    default:
      return 1 + near;
  }
}

/** What a town has whatever its lots are like: it may join more of them, and lie farther out. */
const must = (type: HouseType): boolean => type === 'guildhall' || type === 'temple';

interface Wish {
  type: HouseType;
  trade: string | null;
  k: number;
  /** One of the houses of what the city is known for. */
  known?: boolean;
  /** A storehouse of the harbor (WP-2.201): it stands behind the quay or not at all. */
  quay?: boolean;
}

/** Gives every service the pack asks for its lot. */
export function claimServices(t: Town, past: SettlementPast): void {
  const people = t.input.population;
  const homes = t.lots.filter((l) => !l.gone && l.use === 'house');
  if (!homes.length) return;
  const far = homes.map((l) => l.net).sort((a, b) => a - b)[Math.floor(homes.length * 0.9)]!;
  const list: Wish[] = t.pack.layout.services
    .filter((s) => people >= s.from && people < (s.to ?? Infinity) && t.pack.houses[s.type])
    .flatMap((s): Wish[] => {
      const n = Math.max(1, Math.min(14, Math.floor((people / s.per) * (0.7 + 0.6 * past.wealth))));
      return Array.from({ length: n }, (_, k) => ({ ...s, k }));
    })
    // The first of each before the second of any.
    .sort((a, b) => a.k - b.k);
  // What the city is known for: a street of its houses, once the first of everything has its lot.
  const known = SPECIALTIES.find((s) => s.good === t.input.specialty);
  if (known && t.pack.houses[known.house]) {
    const n = Math.max(3, Math.min(7, Math.round(people / 3500)));
    const first = list.findIndex((s) => s.k > 0);
    const own = Array.from({ length: n }, (_, k) => ({
      type: known.house,
      trade: known.good,
      k,
      known: true,
    }));
    list.splice(first < 0 ? list.length : first, 0, ...own);
  }
  if (t.harbor && t.pack.houses.storehouse) {
    const n = Math.max(1, Math.min(5, Math.round(t.harbor.length / 45)));
    list.unshift(
      ...Array.from({ length: n }, (_, k) => ({
        type: 'storehouse' as const,
        trade: null,
        k,
        quay: true,
      })),
    );
  }
  const loose = farmsteads(t) !== null;
  /** What the ranking asks of every lot, found once. */
  const facts = new Map<Lot, { x: number; y: number; out: boolean }>();
  const factsOf = (l: Lot): { x: number; y: number; out: boolean } => {
    let f = facts.get(l);
    if (!f) {
      const x = 0.5 * (l.frontage[0] + l.frontage[2]);
      const y = 0.5 * (l.frontage[1] + l.frontage[3]);
      facts.set(l, (f = { x, y, out: beyondWall(t, x, y) }));
    }
    return f;
  };
  /** How far two of a kind keep apart (m): farther in a city, whose every quarter wants its own. */
  const spread = Math.max(160, 0.33 * far);
  const placed = new Map<string, { x: number; y: number }[]>();
  for (const s of list) {
    if (s.type === 'mill') {
      placeMill(t, s.trade);
      continue;
    }
    const need = roomFor(t.pack, s.type, t.pack.houses[s.type]!.whole ? 0.4 : isSolid(t) ? 0.6 : 3);
    const key = `${s.type}/${s.trade ?? ''}${s.known ? '/known' : ''}${s.quay ? '/quay' : ''}`;
    const others = placed.get(key) ?? [];
    const ranked = t.lots
      .filter(
        (l) =>
          !l.gone &&
          !l.claim &&
          l.use === 'house' &&
          !(loose && l.kind === 'harbor' && s.type !== 'storehouse') &&
          l.depth >= need.depth &&
          (!s.quay || t.net.ways[l.way]!.level !== undefined),
      )
      .map((l) => {
        const { x, y, out } = factsOf(l);
        let v = suits(t, l, s.type, far);
        // A second of the kind serves another part of the town.
        // The houses of one craft stand together.
        const gone = others[0] ? Math.sqrt(sq(others[0].x - x) + sq(others[0].y - y)) : 0;
        if (s.known) v -= gone / 25;
        else if (!s.quay)
          for (const o of others)
            v -= 2.6 * Math.max(0, 1 - Math.sqrt(sq(o.x - x) + sq(o.y - y)) / spread);
        if (out) v -= s.type === 'inn' && s.k === 1 ? -1 : 0.8;
        v += 0.35 * t.ground.noise.noise(x / 9, y / 9, s.k + 0.5);
        return { l, v, x, y };
      })
      .sort((a, b) => b.v - a.v || a.l.index - b.l.index);
    let found = false;
    const take = (c: { l: Lot; x: number; y: number }, lot: Lot | null): boolean => {
      if (!lot) return false;
      lot.claim = { type: s.type, trade: s.trade };
      placed.set(key, [...others, { x: c.x, y: c.y }]);
      return (found = true);
    };
    for (const c of ranked.slice(0, must(s.type) ? undefined : 24))
      if (take(c, mergeLots(t, c.l, need.front, need.depth, must(s.type) ? 6 : 4))) break;
    // In rows no lot is as deep as a temple with a court before it: it takes the ground behind.
    if (!found && s.type === 'temple')
      for (const cost of [2, 5])
        for (const l of found
          ? []
          : t.lots
              .filter((q) => !q.gone && !q.claim && q.use === 'house' && !factsOf(q).out)
              .sort(
                (p, q) => suits(t, q, s.type, far) - suits(t, p, s.type, far) || p.index - q.index,
              ))
          if (!l.gone && take({ l, ...factsOf(l) }, deepenLot(t, l, need.front, need.depth, cost)))
            break;
  }
}

/** A mill's place: its middle, the way from the water, and the water's level (m). */
interface Berth {
  x: number;
  y: number;
  nx: number;
  ny: number;
  level: number;
  /** The water's velocity past the wheel (m/s); none on a lake or the sea. */
  flow?: [number, number];
}

const MILL = {
  /** The stretch of a stream over which its fall, and so its speed, is taken (m). */
  stretch: 40,
  /** How far the wall with the wheel stands out into a river from its bank (m). */
  out: 1.4,
  /** The least half width of a stream that turns a wheel (m). */
  least: 1.2,
  /** How deep the water under the wheel is where the shore falls off slowly (m). */
  deep: 0.35,
  /** The farthest a spot moves to its water (m). */
  near: 24,
  /** The highest the ground under a mill lies over the water (m). */
  high: 3,
};

/**
 * A spot near the water moved down to it, so that the wheel stands in the stream: a river's bank
 * by its own line and width, which the ground's lattice is too coarse for, another shore by its
 * level. Null where the house would stand in a bend's water or too high over it.
 */
function berth(
  t: Town,
  q: { x: number; y: number; nx: number; ny: number },
  hl: number,
  hw: number,
): Berth | null {
  const g = t.ground;
  const streams = [
    // The input gives a river's whole width as its half (`fromGraph.ts`).
    ...t.input.rivers.map((r) => ({ ...r, half: 0.5 * r.halfWidth })),
    ...(t.input.brooks ?? []).map((b) => ({ ...b, half: b.halfWidth, level: undefined })),
  ];
  /** Distance from a point to the nearest bank (m, negative in the water), and the stream there. */
  const bank = (x: number, y: number) => {
    let d = Infinity;
    let on: { x: number; y: number; half: number; level?: number } | null = null;
    for (const r of streams) {
      const [ax, ay, bx, by] = r.points as [number, number, number, number];
      const s = segDist(x, y, ax, ay, bx, by);
      if (s.d - r.half >= d) continue;
      d = s.d - r.half;
      const level = r.levels ? r.levels[0] + (r.levels[1] - r.levels[0]) * s.t : r.level;
      on = { x: ax + (bx - ax) * s.t, y: ay + (by - ay) * s.t, half: r.half, level };
    }
    return { d, on };
  };
  /** How the stream runs by a point of it: by its fall over some tens of meters and its width. */
  const flow = (x: number, y: number, half: number): [number, number] => {
    let [dx, dy, fall, length] = [0, 0, 0, 0];
    for (const r of streams) {
      const [ax, ay, bx, by] = r.points as [number, number, number, number];
      const { d } = segDist(x, y, ax, ay, bx, by);
      if (!r.levels || d > MILL.stretch) continue;
      // Every stream runs from its first point to its last.
      const k = 1 / (1 + sq(d / r.half));
      [dx, dy] = [dx + k * (bx - ax), dy + k * (by - ay)];
      fall += Math.max(0, r.levels[0] - r.levels[1]);
      length += exact.hypot(bx - ax, by - ay);
    }
    const l = exact.hypot(dx, dy);
    if (!(l > 0)) return [0, 0];
    const v = flowSpeed(depthOfWidth(2 * half), fall / length);
    return [(v * dx) / l, (v * dy) / l];
  };
  let out: Berth | null = null;
  const { d, on } = bank(q.x, q.y);
  if (on && d > 0 && d < MILL.near) {
    if (on.level === undefined || on.half < MILL.least) return null;
    const l = exact.hypot(q.x - on.x, q.y - on.y);
    const [nx, ny] = [(q.x - on.x) / l, (q.y - on.y) / l];
    const r = on.half - Math.min(MILL.out, 0.4 * on.half) + hw;
    out = {
      x: on.x + nx * r,
      y: on.y + ny * r,
      nx,
      ny,
      level: on.level,
      flow: flow(on.x, on.y, on.half),
    };
  } else {
    const level = g.patch.lakeLevel ?? g.patch.highWater ?? 0;
    for (let k = 0; k < MILL.near && !out; k += 0.25) {
      const [x, y] = [q.x - q.nx * k, q.y - q.ny * k];
      // The wheel's middle is 0.7 m before the wall.
      const r = hw + 0.7;
      if (g.height(x, y) < level - MILL.deep)
        out = { ...q, x: x + q.nx * r, y: y + q.ny * r, level };
    }
  }
  if (!out) return null;
  const { x, y, nx, ny, level } = out;
  for (const u of [-hl, 0, hl])
    for (const v of [-hw - 3, 0, hw - 2.8]) {
      const [px, py] = [x - ny * u - nx * v, y + nx * u - ny * v];
      const h = g.height(px, py) - level;
      // At the back the lattice blends the ground with the bed of a small stream.
      if (h < (v > 0 ? -0.5 : 0.1) || h > MILL.high) return null;
      if (bank(px, py).d < 0 || t.net.at(px, py) === Land.Plot) return null;
    }
  return out;
}

/** A mill in running water within reach of the streets, with a path to it. */
function placeMill(t: Town, trade: string | null): void {
  const g = t.ground;
  const rule = t.pack.houses.mill;
  if (!rule) return;
  const hl = 0.5 * rule.length[0];
  const hw = 0.5 * rule.width[0];
  const mills = t.lots.filter((l) => l.claim?.type === 'mill');
  const { millRoom } = t.pack.layout;
  const ring = millRoom ? t.walls.find((w) => w.standing)?.ring : undefined;
  const wall = ring && [...ring, ring[0]!, ring[1]!];
  const along = wall && arcs(wall);
  const spots: { x: number; y: number; nx: number; ny: number; s: number }[] = [];
  const step = Math.max(6, g.radius / 60);
  const n = Math.ceil(g.radius / step);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const x = i * step;
      const y = j * step;
      if (!g.inside(x, y, 0.95) || t.net.at(x, y) !== Land.Free) continue;
      const shore = g.shore(x, y);
      const off = hw + 2.2;
      if (shore < off || shore > off + step * 1.1 || g.slope(x, y) > 0.2) continue;
      if (mills.some((m) => sq(m.frontage[0] - x) + sq(m.frontage[1] - y) < 14400)) continue;
      const e = g.cell * 1.5;
      const wx = g.shore(x + e, y) - g.shore(x - e, y);
      const wy = g.shore(x, y + e) - g.shore(x, y - e);
      const l = exact.hypot(wx, wy);
      if (l < 1e-6) continue;
      const away = exact.hypot(x - t.site.x, y - t.site.y);
      // Running water: the other bank is near.
      let across = 150;
      for (let d = shore; d < 150; d += 5)
        if (!g.water(x - (wx / l) * d, y - (wy / l) * d) && d > shore + 4) {
          across = d - shore;
          break;
        }
      if (across >= 150) continue;
      const s = -away / g.radius - across / 90 - 2 * g.slope(x, y);
      if (away < 40) continue;
      if (wall && nearestOn(wall, along!, x, y).d < millRoom!) continue;
      spots.push({ x, y, nx: wx / l, ny: wy / l, s });
    }
  spots.sort((a, b) => b.s - a.s);
  let tries = 0;
  for (const q of spots.slice(0, 60)) {
    const b = berth(t, q, hl, hw);
    if (b && (reachMill(t, b, hl, hw, trade, ring) || ++tries === 6)) return;
  }
}

/** Lays a mill's path and its lot; false where no path fits. */
function reachMill(
  t: Town,
  { x, y, nx, ny, level, flow }: Berth,
  hl: number,
  hw: number,
  trade: string | null,
  ring: readonly number[] | undefined,
): boolean {
  const g = t.ground;
  // The door looks away from the water, toward the way that comes.
  const front = hw + 3;
  const fx = x + nx * front;
  const fy = y + ny * front;
  const old = t.net.nearest(fx, fy, 260, (w) => w.role === 'path');
  if (!old) return false;
  const p = leastWay(
    g,
    t.net,
    [old.on.x, old.on.y],
    (px, py) => sq(px - fx) + sq(py - fy) < sq(1.2 * g.cell),
    pathRule(t),
  );
  if (!p) return false;
  // No gate is cut for it.
  if (ring && pointInPoly(p[0]!, p[1]!, ring) !== pointInPoly(fx, fy, ring)) return false;
  p[p.length - 2] = fx;
  p[p.length - 1] = fy;
  const o = apart(t, worn(p, g.cell));
  const w = o
    ? layWay(t, resample(o.points, 5), 'lane', 'track', { joinTo: o.from })
    : old.d < 14
      ? old.way
      : null;
  if (!w) return false;
  w.tip.open = false;
  // The house's +v is toward the water, +u to its right seen from the door's side.
  const vx = -nx;
  const vy = -ny;
  const ux = vy;
  const uy = -vx;
  const half = hl + 2.6;
  const at = (u: number, v: number): [number, number] => [x + ux * u + vx * v, y + uy * u + vy * v];
  const a = at(-half, -front);
  const b = at(half, -front);
  const polygon = [...a, ...b, ...at(half, hw + 0.6), ...at(-half, hw + 0.6)];
  const e = nearestOn(w.points, w.arc, fx, fy);
  t.lots.push({
    index: t.lots.length,
    way: w.index,
    side: e.side > 0 ? 0 : 1,
    a0: e.a,
    a1: e.a,
    polygon,
    frontage: [a[0], a[1], b[0], b[1]],
    depth: front + hw + 0.6,
    kind: 'mill',
    use: 'house',
    era: Math.min(t.era, 2),
    year: t.year,
    net: t.net.net(w, e.a),
    claim: { type: 'mill', trade, water: level, ...(flow ? { flow } : {}) },
    gone: false,
    regular: true,
    scar: 'none',
  });
  t.net.paintPoly(polygon, Land.Plot, t.lots.length - 1);
  return true;
}

/** Lots run back into free land behind them once nobody else wants it: gardens and orchards. */
export function growGardens(t: Town): void {
  if (isSolid(t)) return;
  for (const l of t.lots) {
    if (l.gone || l.claim?.type === 'mill') continue;
    const w = t.net.ways[l.way]!;
    const s = w.sides[l.side];
    const way = s.way;
    const most = plotRule(t, l.kind).depth[1] * 1.5;
    let more = most - l.depth;
    if (more < 3) continue;
    for (const f of [0.08, 0.5, 0.92]) {
      const o = onLine(w.points, w.arc, l.a0 + (l.a1 - l.a0) * f);
      const nx = -o.ty * way;
      const ny = o.tx * way;
      const d0 = w.halfWidth + l.depth + 1.2 * t.net.cell;
      const d = t.net.free(o.x + nx * d0, o.y + ny * d0, nx, ny, 2 * more);
      more = Math.min(more, t.net.stopped < 0 ? more : 0.5 * d);
    }
    if (more < 3) continue;
    const n = l.polygon.length;
    // The back corners move out along the lot's sides.
    const [bx, by, cx, cy] = [
      l.polygon[n - 4]!,
      l.polygon[n - 3]!,
      l.polygon[n - 2]!,
      l.polygon[n - 1]!,
    ];
    const k = more / l.depth;
    const back = [
      bx + (bx - l.frontage[2]) * k,
      by + (by - l.frontage[3]) * k,
      cx + (cx - l.frontage[0]) * k,
      cy + (cy - l.frontage[1]) * k,
    ];
    const wide = exact.hypot(back[0]! - back[2]!, back[1]! - back[3]!) / (l.a1 - l.a0);
    if (wide < 0.55 || wide > 1.7) continue;
    l.polygon.splice(n - 4, 4, ...back);
    l.depth += more;
    t.net.paintPoly(l.polygon, Land.Plot, l.index);
  }
}
