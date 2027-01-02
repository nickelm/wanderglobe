/**
 * The way of the terrain benchmark's village path (tools/benchVillage.preview.ts) on a grown
 * settlement's plan, without a world or a GPU: what stands in the plan as a camera at eye height
 * meets it (`planSolids`), the streets of the walking net that keep clear of it (`streetNet`), the
 * way on them with its stops (`layWay`), its keys with a heading at each (`wayKeys`), and what the
 * path a runner flies keeps of it all (`measureWay`, which samples `poseAt` as the runners do).
 *
 * Everything is in the settlement's frame (`SettlementFrame`: x east, y north, meters); a compass
 * heading is clockwise from north, so `atan2(dx, dy)`.
 */
import { createHash } from 'node:crypto';
import { Vec3d } from '../src/core/vec3d';
import { pathDuration, poseAt } from '../src/dev/bench/path';
import type { BenchKey, BenchPath } from '../src/dev/bench/path';
import { grownSolids, solidsOf } from '../src/world/obstacles/grownSolids';
import type { Solid } from '../src/world/obstacles/solid';
import { SettlementFrame } from '../src/world/settlements/frame';
import { buildHouse, PACKS } from '../src/world/settlements/grown/packs';
import type { Door, GroundPatch, GrownPlan, House } from '../src/world/settlements/grown/types';

/** The eye over the ground (m), the walker's. */
export const EYE = 2;
/** What of a solid's height the eye's way counts: from a step over the feet to over the head (m). */
const BAND = { low: 0.45, high: EYE + 0.5 };

/** The kinds of solid a way is measured against. */
export const SOLID_KINDS = ['house', 'eaves', 'prop', 'tree', 'deck', 'bank', 'water'] as const;
export type SolidKind = (typeof SOLID_KINDS)[number];

/**
 * How far the way keeps from each kind (m): `want` where the streets allow it, `least` anywhere;
 * the tool lays no path that comes nearer than `least`. A house is its walls as a body meets them,
 * eaves the same grown by the roof's overhang, a prop the kit's boxes (fences, hedges, woodpiles),
 * a tree its trunk, a deck what stands on piles or a bridge, a bank a retaining wall's face, water
 * the ground patch's wet cells.
 */
export const MARGIN: Record<SolidKind, { want: number; least: number }> = {
  house: { want: 2.5, least: 1.5 },
  eaves: { want: 1.5, least: 0.75 },
  prop: { want: 1, least: 0.6 },
  tree: { want: 1.5, least: 0.8 },
  deck: { want: 2, least: 1 },
  bank: { want: 1, least: 0.6 },
  water: { want: 3, least: 1 },
};

/** An upright solid in the plan: a box, or a disc where `radius` is over 0; heights over the sea (m). */
export interface WaySolid {
  kind: SolidKind;
  what: string;
  /** The house it belongs to. */
  house?: number;
  x: number;
  y: number;
  /** The direction of its length (rad, counterclockwise from east). */
  angle: number;
  halfLength: number;
  halfWidth: number;
  radius: number;
  base: number;
  top: number;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The distance (m) from a point to a solid's side in plan, negative inside. */
export function gapOf(s: WaySolid, x: number, y: number): number {
  const dx = x - s.x;
  const dy = y - s.y;
  if (s.radius > 0) return Math.hypot(dx, dy) - s.radius;
  const c = Math.cos(s.angle);
  const q = Math.sin(s.angle);
  const du = Math.abs(dx * c + dy * q) - s.halfLength;
  const dv = Math.abs(-dx * q + dy * c) - s.halfWidth;
  if (du <= 0 && dv <= 0) return Math.max(du, dv);
  return Math.hypot(Math.max(du, 0), Math.max(dv, 0));
}

/** Whether a solid stands in the way of an eye whose feet are at `z`. */
const meets = (s: WaySolid, z: number): boolean => s.top >= z + BAND.low && s.base <= z + BAND.high;

/**
 * Everything solid the plan records, as the app's bodies meet it (`grownSolids`, the function the
 * scene's obstacle field reads), and the eaves, which no body meets but an eye at 2 m does: each
 * house's walls grown by its roof's overhang, from the roof's lowest edge up.
 */
export function planSolids(plan: GrownPlan, patch: GroundPatch, radius: number): WaySolid[] {
  const g = plan.grown;
  const out: WaySolid[] = [];
  g.houses.forEach((h, k) => {
    const walls = solidsOf(plan, k).map((s) => ({ ...s, kind: 'house' as const, house: k }));
    for (const s of walls) out.push({ ...s, radius: 0 });
    const roofs = buildHouse(h, PACKS[g.pack]!, g.past.stone).roofs;
    if (!roofs.length) return;
    const over = Math.max(...roofs.map((r) => r.drop * Math.cos(r.pitch)));
    const edge = Math.min(...roofs.map((r) => h.floorZ + r.o[1] - r.drop * Math.sin(r.pitch)));
    // Under a roof: the main mass and the wing on their wall lines, and every other mass's block.
    const c = Math.cos(h.angle);
    const q = Math.sin(h.angle);
    const roofed: Pick<WaySolid, 'x' | 'y' | 'angle' | 'halfLength' | 'halfWidth'>[] = [
      h,
      ...(h.wing
        ? [
            {
              x: h.x + c * h.wing.u - q * h.wing.v,
              y: h.y + q * h.wing.u + c * h.wing.v,
              angle: h.angle + Math.PI / 2,
              halfLength: h.wing.halfLength,
              halfWidth: h.wing.halfWidth,
            },
          ]
        : []),
      ...walls.filter((s) => s.what === 'building'),
    ];
    for (const s of roofed)
      out.push({
        kind: 'eaves',
        what: 'eaves',
        house: k,
        x: s.x,
        y: s.y,
        angle: s.angle,
        halfLength: s.halfLength + over,
        halfWidth: s.halfWidth + over,
        radius: 0,
        base: edge,
        top: Infinity,
      });
  });
  // The kit's boxes of the props, the trunks, and what stands on piles, through the app's own reading.
  const frame = new SettlementFrame(plan.center, radius);
  const east = new Vec3d(...frame.east);
  const north = new Vec3d(...frame.north);
  const dir = (x: number, y: number): Vec3d => new Vec3d(...frame.toSphere(x, y));
  const way = (angle: number): Vec3d =>
    east.clone().scale(Math.cos(angle)).addScaled(north, Math.sin(angle));
  const take = (part: GrownPlan, kind: (s: Solid) => SolidKind): void =>
    grownSolids(
      part,
      () => true,
      dir,
      way,
      (s) => {
        const [x, y] = frame.toPlane(s.at.x, s.at.y, s.at.z);
        out.push({
          kind: kind(s),
          what: s.what,
          x,
          y,
          angle: Math.atan2(s.ax.dot(north), s.ax.dot(east)),
          halfLength: s.halfLength,
          halfWidth: s.halfWidth,
          radius: s.radius,
          base: Math.min(s.base, s.base - Math.abs(s.grade) * s.halfLength),
          top: Math.max(s.top, s.top + Math.abs(s.grade) * s.halfLength),
        });
      },
      () => true,
    );
  const bare = { ...g, houses: [], props: [] };
  delete bare.piles;
  delete bare.harbor;
  delete bare.bridges;
  take({ ...plan, grown: { ...bare, props: g.props } }, (s) =>
    s.what === 'tree' ? 'tree' : 'prop',
  );
  take(
    {
      ...plan,
      grown: {
        ...bare,
        ...(g.piles ? { piles: g.piles } : {}),
        ...(g.harbor ? { harbor: g.harbor } : {}),
        ...(g.bridges ? { bridges: g.bridges } : {}),
      },
    },
    () => 'deck',
  );
  // A retaining wall's face, a thin box to each piece of it that stands over a step high.
  for (const w of g.walls)
    for (let i = 0; i + 3 < w.points.length; i += 2) {
      const [ax, ay, bx, by] = [w.points[i]!, w.points[i + 1]!, w.points[i + 2]!, w.points[i + 3]!];
      const k = i / 2;
      const foot = Math.min(w.foot[k]!, w.foot[k + 1]!);
      const top = Math.max(w.top[k]!, w.top[k + 1]!);
      if (top - foot < BAND.low) continue;
      out.push({
        kind: 'bank',
        what: 'retaining wall',
        x: (ax + bx) / 2,
        y: (ay + by) / 2,
        angle: Math.atan2(by - ay, bx - ax),
        halfLength: Math.hypot(bx - ax, by - ay) / 2,
        halfWidth: 0.3,
        radius: 0,
        base: foot,
        top,
      });
    }
  // The patch's wet cells, each a square of its lattice.
  for (let j = 0; j < patch.ny; j++)
    for (let i = 0; i < patch.nx; i++)
      if (patch.water[j * patch.nx + i])
        out.push({
          kind: 'water',
          what: 'water',
          x: patch.x0 + i * patch.cell,
          y: patch.y0 + j * patch.cell,
          angle: 0,
          halfLength: patch.cell / 2,
          halfWidth: patch.cell / 2,
          radius: 0,
          base: -Infinity,
          top: Infinity,
        });
  return out;
}

/** The solids by a coarse grid, for the nearest of each kind to a point. */
export class SolidIndex {
  private readonly cells = new Map<string, WaySolid[]>();
  private static readonly SIZE = 16;

  constructor(readonly solids: readonly WaySolid[]) {
    const n = SolidIndex.SIZE;
    for (const s of solids) {
      const reach = s.radius > 0 ? s.radius : Math.hypot(s.halfLength, s.halfWidth);
      for (let j = Math.floor((s.y - reach) / n); j <= Math.floor((s.y + reach) / n); j++)
        for (let i = Math.floor((s.x - reach) / n); i <= Math.floor((s.x + reach) / n); i++) {
          const key = `${i},${j}`;
          const list = this.cells.get(key);
          if (list) list.push(s);
          else this.cells.set(key, [s]);
        }
    }
  }

  /** The gap (m) from an eye over feet at (x, y, z) to the nearest solid of each kind within `reach` m. */
  gaps(x: number, y: number, z: number, reach = 12): Partial<Record<SolidKind, Nearest>> {
    const n = SolidIndex.SIZE;
    const out: Partial<Record<SolidKind, Nearest>> = {};
    const seen = new Set<WaySolid>();
    for (let j = Math.floor((y - reach) / n); j <= Math.floor((y + reach) / n); j++)
      for (let i = Math.floor((x - reach) / n); i <= Math.floor((x + reach) / n); i++)
        for (const s of this.cells.get(`${i},${j}`) ?? []) {
          if (seen.has(s) || !meets(s, z)) continue;
          seen.add(s);
          const gap = gapOf(s, x, y);
          const best = out[s.kind];
          if (gap <= reach && (!best || gap < best.gap)) out[s.kind] = { gap, solid: s };
        }
    return out;
  }
}

export interface Nearest {
  gap: number;
  solid: WaySolid;
}

/** The streets of the walking net: its nodes on a street's own line and the links along one. */
export interface StreetNet {
  /** Of the walking net's nodes, whether each lies on a street an eye may walk. */
  on: Uint8Array;
  /** Node a, node b, the street's index, length (m), and the least gap of each kind along it. */
  links: {
    a: number;
    b: number;
    street: number;
    length: number;
    gaps: Record<SolidKind, number>;
  }[];
}

const segDist = (
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { d: number; t: number } => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return { d: Math.hypot(px - ax - t * dx, py - ay - t * dy), t };
};

/** A point every `step` m at most along a segment, its ends among them. */
function* along(
  a: readonly number[],
  b: readonly number[],
  step: number,
): Generator<[number, number, number]> {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / step));
  for (let q = 0; q <= n; q++) {
    const f = q / n;
    yield [
      a[0]! + (b[0]! - a[0]!) * f,
      a[1]! + (b[1]! - a[1]!) * f,
      (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * f,
    ];
  }
}

/**
 * The walking net's links that run along a street's middle line: both ends and the middle on one
 * street that is no alley, no flight of steps and no bridge. Door ways, court ways, the joins to a
 * street, stairs and wharves are left out: the net leads a body of 0.3 m through them, not an eye.
 */
export function streetNet(plan: GrownPlan, index: SolidIndex): StreetNet {
  const { nodes, links } = plan.grown.walk;
  const count = nodes.length / 3;
  const roles = plan.grown.streets;
  const walked = plan.streets.map((_, k) => {
    const s = roles[k]!;
    return !s.bridge && s.role !== 'alley' && s.role !== 'steps';
  });
  const streetsAt = (x: number, y: number): number[] => {
    const out: number[] = [];
    plan.streets.forEach((s, k) => {
      if (!walked[k]) return;
      const p = s.points;
      for (let i = 0; i + 3 < p.length; i += 2)
        if (segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d < 0.08) {
          out.push(k);
          return;
        }
    });
    return out;
  };
  const at = Array.from({ length: count }, (_, i) => streetsAt(nodes[i * 3]!, nodes[i * 3 + 1]!));
  const on = Uint8Array.from(at, (list) => (list.length ? 1 : 0));
  const out: StreetNet['links'] = [];
  for (let k = 0; k < links.length; k += 2) {
    const a = links[k]!;
    const b = links[k + 1]!;
    if (!on[a] || !on[b]) continue;
    const pa = [nodes[a * 3]!, nodes[a * 3 + 1]!, nodes[a * 3 + 2]!];
    const pb = [nodes[b * 3]!, nodes[b * 3 + 1]!, nodes[b * 3 + 2]!];
    const mid = streetsAt((pa[0]! + pb[0]!) / 2, (pa[1]! + pb[1]!) / 2);
    const street = at[a]!.find((s) => at[b]!.includes(s) && mid.includes(s));
    if (street === undefined) continue;
    const gaps = Object.fromEntries(SOLID_KINDS.map((kind) => [kind, Infinity])) as Record<
      SolidKind,
      number
    >;
    for (const [x, y, z] of along(pa, pb, 0.25)) {
      const near = index.gaps(x, y, z);
      for (const kind of SOLID_KINDS)
        gaps[kind] = Math.min(gaps[kind], near[kind]?.gap ?? Infinity);
    }
    out.push({ a, b, street, length: Math.hypot(pb[0]! - pa[0]!, pb[1]! - pa[1]!), gaps });
  }
  return { on, links: out };
}

/** A point of the way: plan x, y and the height of the ground walked on (m). */
export type WayPoint = [number, number, number];

/** Where the way stops, and how it turns there. */
export interface WayStop {
  kind: 'start' | 'reverse' | 'door' | 'end';
  at: WayPoint;
}

/** The way as it is walked: its legs, each a polyline from one stop to the next. */
export interface VillageWay {
  legs: WayPoint[][];
  stops: WayStop[];
  /** The house walked to, its door, and the compass heading from the stand to the door. */
  house: number;
  door: Door;
  toDoor: number;
  /** The houses the two lanes lead into. */
  lanes: number[];
  /** What the way calls at, in its order: the door, and each lane's end. */
  order: ('door' | 'lane')[];
  /** Links of the way that keep less than `MARGIN.want` of a kind, by kind. */
  narrow: Partial<Record<SolidKind, number>>;
}

export interface WayOptions {
  /** The way begins so far before the first house (m), and ends so far beyond the last. */
  before: number;
  beyond: number;
  /** The eye stands so far out of the door it has come to (m). */
  back: number;
  /** Houses so near each other (m) are one cluster. */
  cluster: number;
  /** The kinds of house a village is walked to, the first it has. */
  goals: readonly House['type'][];
  /** The road's line out of the settlement (x, y per point), walked on where the streets end. */
  roads: readonly (readonly number[])[];
  /**
   * The way keeps so near the settlement's middle (m): the ground the fields' walls and hedges keep
   * off (its built-up radius and `FIELD_BOUNDARY.townClear`, src/world/farmland/boundaries.ts). They
   * know the graph's roads and paths, not a plan's streets, so a street beyond it may be walled across.
   */
  within: number;
}

export const WAY: WayOptions = {
  before: 80,
  beyond: 100,
  back: 8,
  cluster: 60,
  goals: ['inn', 'hall', 'shrine', 'smithy', 'shop'],
  roads: [],
  within: Infinity,
};

/** The shortest ways from a node over weighted links. */
function shortest(count: number, next: [number, number][][], from: number) {
  const dist = new Float64Array(count).fill(Infinity);
  const before = new Int32Array(count).fill(-1);
  const done = new Uint8Array(count);
  dist[from] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < count; i++)
      if (!done[i] && dist[i]! < Infinity && (at < 0 || dist[i]! < dist[at]!)) at = i;
    if (at < 0) break;
    done[at] = 1;
    for (const [b, d] of next[at]!)
      if (dist[at]! + d < dist[b]!) {
        dist[b] = dist[at]! + d;
        before[b] = at;
      }
  }
  const to = (node: number): number[] => {
    const out: number[] = [];
    for (let i = node; i >= 0; i = before[i]!) out.push(i);
    return out.reverse();
  };
  return { dist, to };
}

/**
 * The way through a settlement by its streets: in from its edge, to a stand before the door of
 * its inn and up two lanes into its thickest houses, in the order that makes the way shortest, and
 * out of its far side by its street and, where that ends on a road, the road beyond. It walks only
 * links that keep `MARGIN.least` of everything, and of those the ones that keep `MARGIN.want`
 * where it can (a narrow link counts five times its length).
 */
export function layWay(
  plan: GrownPlan,
  index: SolidIndex,
  net: StreetNet,
  opts: WayOptions = WAY,
): VillageWay {
  const { houses, doors, founded, walk } = plan.grown;
  const nodes = Array.from(walk.nodes);
  const count0 = nodes.length / 3;
  const point = (i: number): WayPoint => [nodes[i * 3]!, nodes[i * 3 + 1]!, nodes[i * 3 + 2]!];
  const inside = (i: number): boolean =>
    Math.hypot(nodes[i * 3]!, nodes[i * 3 + 1]!) <= opts.within;
  const open = net.links.filter(
    (l) => inside(l.a) && inside(l.b) && SOLID_KINDS.every((k) => l.gaps[k] >= MARGIN[k].least),
  );
  const narrowOf = (l: StreetNet['links'][number]): SolidKind | undefined =>
    SOLID_KINDS.find((k) => l.gaps[k] < MARGIN[k].want);
  if (!open.length) throw new Error(`${plan.name}: no street keeps clear of its houses`);

  // The door: the main one of the first kind of house the village has, else of its largest.
  const size = (h: House): number => h.halfLength * h.halfWidth;
  const wanted =
    opts.goals.map((t) => houses.findIndex((h) => h.type === t)).find((i) => i >= 0) ??
    houses.indexOf([...houses].sort((a, b) => size(b) - size(a))[0]!);
  const door = doors.find((d) => d.house === wanted && d.main) ?? doors[0];
  if (!door) throw new Error(`${plan.name} has no door`);

  // The stand: a point of an open link before the door, `back` m out of it, that sees it.
  const sees = (x: number, y: number, z: number): boolean => {
    for (const [px, py] of along([door.x + door.outX, door.y + door.outY], [x, y], 0.25)) {
      const near = index.gaps(px, py, z, 2);
      for (const kind of ['house', 'prop', 'tree', 'deck', 'bank'] as const)
        if (near[kind] && near[kind].gap < 0.1 && near[kind].solid.house !== wanted) return false;
    }
    return true;
  };
  let stand: { link: (typeof open)[number]; at: WayPoint; score: number } | null = null;
  for (const link of open)
    for (const p of along(point(link.a), point(link.b), 0.5)) {
      const dx = p[0] - door.x;
      const dy = p[1] - door.y;
      const d = Math.hypot(dx, dy);
      const cos = (dx * door.outX + dy * door.outY) / (d || 1);
      if (d < 5 || d > 20 || cos < 0.5) continue;
      const score = Math.abs(d - opts.back) + 8 * (1 - cos) + (narrowOf(link) ? 4 : 0);
      if ((!stand || score < stand.score) && sees(p[0], p[1], p[2])) stand = { link, at: p, score };
    }
  if (!stand)
    throw new Error(`${plan.name}: no street sees the door of its ${houses[wanted]!.type}`);

  // The graph: the open links, the stand's cut in two at a node of its own.
  const goal = count0;
  nodes.push(...stand.at);
  const count = count0 + 1;
  const next: [number, number][][] = Array.from({ length: count }, () => []);
  const narrow = new Map<string, SolidKind>();
  const join = (a: number, b: number, length: number, kind: SolidKind | undefined): void => {
    const cost = length * (kind ? 5 : 1);
    next[a]!.push([b, cost]);
    next[b]!.push([a, cost]);
    if (kind) narrow.set(`${Math.min(a, b)},${Math.max(a, b)}`, kind);
  };
  for (const l of open) {
    if (l !== stand.link) {
      join(l.a, l.b, l.length, narrowOf(l));
      continue;
    }
    const part = (i: number): number =>
      Math.hypot(nodes[i * 3]! - stand.at[0], nodes[i * 3 + 1]! - stand.at[1]);
    join(l.a, goal, part(l.a), narrowOf(l));
    join(goal, l.b, part(l.b), narrowOf(l));
  }
  const x = (i: number): number => nodes[i * 3]!;
  const y = (i: number): number => nodes[i * 3 + 1]!;
  const fromDoor = shortest(count, next, goal);
  const reached = Array.from({ length: count }, (_, i) => i).filter(
    (i) => fromDoor.dist[i]! < Infinity,
  );
  const far = (of: (i: number) => number): number =>
    reached.reduce((a, b) => (of(b) > of(a) ? b : a));
  // In from the node farthest from the door, out by the one farthest from that.
  const away = (i: number, j: number): number => Math.hypot(x(i) - x(j), y(i) - y(j));
  const entry = far((i) => away(i, goal));
  const exit = far((i) => away(i, entry) + 0.5 * Math.hypot(x(i) - founded.x, y(i) - founded.y));
  // Two lanes on the way, into the thickest of the houses: before the door to the house with the
  // most neighbors within `cluster` m that stands so far from the door, and after it to the one
  // with the most that stands so far from both. Each is walked to the node nearest its door.
  const nodeAt = (px: number, py: number): number =>
    reached.reduce((a, b) =>
      Math.hypot(x(b) - px, y(b) - py) < Math.hypot(x(a) - px, y(a) - py) ? b : a,
    );
  const steps = houses.map((h, k) => {
    const d = doors.find((q) => q.house === k && q.main);
    return d ? nodeAt(d.x + 4 * d.outX, d.y + 4 * d.outY) : nodeAt(h.x, h.y);
  });
  const crowd = houses.map(
    (h) => houses.filter((o) => Math.hypot(o.x - h.x, o.y - h.y) < opts.cluster).length,
  );
  const apart = (k: number, from: { x: number; y: number }): boolean =>
    Math.hypot(houses[k]!.x - from.x, houses[k]!.y - from.y) > opts.cluster;
  const thickest = (ok: (k: number) => boolean): number => {
    // A house whose street the way cannot walk is no lane's end.
    const near = houses
      .map((_, k) => k)
      .filter((k) => Math.hypot(x(steps[k]!) - houses[k]!.x, y(steps[k]!) - houses[k]!.y) < 30);
    const all = near.filter(ok);
    return (all.length > 0 ? all : near).reduce((a, b) => (crowd[b]! > crowd[a]! ? b : a));
  };
  const inn = houses[wanted]!;
  const firstHouse = thickest((k) => apart(k, inn));
  const secondHouse = thickest((k) => apart(k, inn) && apart(k, houses[firstHouse]!));
  const first = steps[firstHouse]!;
  const second = steps[secondHouse]!;

  // The way in begins `before` m from the first house it comes to, the way out ends so far beyond the last.
  const nearHouse = (i: number): boolean =>
    houses.some((h) => Math.hypot(h.x - x(i), h.y - y(i)) < opts.before + h.halfLength);
  // The door and the two lanes' ends in the order that makes the way shortest.
  const calls = [
    { what: 'door' as const, node: goal, from: fromDoor },
    { what: 'lane' as const, node: first, from: shortest(count, next, first) },
    { what: 'lane' as const, node: second, from: shortest(count, next, second) },
  ];
  const fromEntry = shortest(count, next, entry);
  const order = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]
    .map((o) => o.map((k) => calls[k]!))
    .map((o) => ({
      o,
      cost:
        fromEntry.dist[o[0]!.node]! +
        o[0]!.from.dist[o[1]!.node]! +
        o[1]!.from.dist[o[2]!.node]! +
        o[2]!.from.dist[exit]!,
    }))
    .reduce((a, b) => (b.cost < a.cost ? b : a)).o;
  const whole = fromEntry.to(order[0]!.node);
  const inWay = whole.slice(Math.max(0, whole.findIndex(nearHouse) - 1));
  const leaving = order[2]!.from.to(exit);
  const outWay = leaving.slice(0, leaving.findLastIndex(nearHouse) + 2);
  const seq = [
    ...inWay,
    ...order[0]!.from.to(order[1]!.node).slice(1),
    ...order[1]!.from.to(order[2]!.node).slice(1),
    ...outWay.slice(1),
  ];
  const narrowCount: Partial<Record<SolidKind, number>> = {};
  for (let k = 1; k < seq.length; k++) {
    const kind = narrow.get(`${Math.min(seq[k - 1]!, seq[k]!)},${Math.max(seq[k - 1]!, seq[k]!)}`);
    if (kind) narrowCount[kind] = (narrowCount[kind] ?? 0) + 1;
  }

  // Beyond the last street node: along the road that leaves there, as far as it keeps clear.
  const tail: WayPoint[] = [];
  {
    const end = point(seq[seq.length - 1]!);
    const prev = point(seq[seq.length - 2]!);
    let best: { road: readonly number[]; i: number; t: number; d: number } | null = null;
    for (const road of opts.roads)
      for (let i = 0; i + 3 < road.length; i += 2) {
        const q = segDist(end[0], end[1], road[i]!, road[i + 1]!, road[i + 2]!, road[i + 3]!);
        if (q.d < 6 && (!best || q.d < best.d)) best = { road, i, t: q.t, d: q.d };
      }
    if (best) {
      const { road, i } = best;
      // The way on: the road's direction that goes on as the way came.
      const fx = road[i + 2]! - road[i]!;
      const fy = road[i + 3]! - road[i + 1]!;
      const forward = fx * (end[0] - prev[0]) + fy * (end[1] - prev[1]) > 0;
      const rest: [number, number][] = [];
      if (forward)
        for (let k = i + 2; k + 1 < road.length; k += 2) rest.push([road[k]!, road[k + 1]!]);
      else for (let k = i; k >= 0; k -= 2) rest.push([road[k]!, road[k + 1]!]);
      let left = opts.beyond;
      let last: WayPoint = end;
      walk: for (const [rx, ry] of rest) {
        const d = Math.hypot(rx - last[0], ry - last[1]);
        if (d < 0.5) continue;
        const f = Math.min(1, left / d);
        const to: WayPoint = [last[0] + (rx - last[0]) * f, last[1] + (ry - last[1]) * f, last[2]];
        if (Math.hypot(to[0], to[1]) > opts.within) break;
        for (const [px, py, pz] of along(last, to, 0.25)) {
          const near = index.gaps(px, py, pz);
          if (SOLID_KINDS.some((k) => (near[k]?.gap ?? Infinity) < MARGIN[k].want)) break walk;
        }
        tail.push(to);
        last = to;
        left -= d * f;
        if (left <= 0) break;
      }
    }
  }

  // The legs: the way cut at the stand and wherever it turns back on itself.
  const pts: WayPoint[] = [];
  let doorAt = -1;
  [...seq.map(point), ...tail].forEach((p, k) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.05) pts.push(p);
    if (k < seq.length && seq[k] === goal && doorAt < 0) doorAt = pts.length - 1;
  });
  const stops: WayStop[] = [{ kind: 'start', at: pts[0]! }];
  const legs: WayPoint[][] = [[pts[0]!]];
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k]!;
    legs[legs.length - 1]!.push(p);
    if (k + 1 === pts.length) break;
    const q = pts[k + 1]!;
    const o = pts[k - 1]!;
    const back =
      (p[0] - o[0]) * (q[0] - p[0]) + (p[1] - o[1]) * (q[1] - p[1]) <
      -0.5 * Math.hypot(p[0] - o[0], p[1] - o[1]) * Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (k === doorAt || back) {
      stops.push({ kind: k === doorAt ? 'door' : 'reverse', at: p });
      legs.push([p]);
    }
  }
  stops.push({ kind: 'end', at: pts[pts.length - 1]! });
  return {
    legs,
    stops,
    house: wanted,
    door,
    toDoor: Math.atan2(door.x - stand.at[0], door.y - stand.at[1]),
    lanes: [firstHouse, secondHouse],
    order: order.map((c) => c.what),
    narrow: narrowCount,
  };
}

/** How the way is walked and turned. */
export const PACE = {
  /** A run (m/s), and the pace's rise and fall (m/s²). */
  speed: 5.5,
  up: 2,
  down: 2.5,
  /**
   * A corner is an arc: so far off its point at most (m), of this radius at most and at least (m),
   * and walked no faster than turns the way's direction at `swing` (rad/s).
   */
  round: 1.25,
  radius: 20,
  tight: 0.5,
  swing: (60 * Math.PI) / 180,
  /** The heading is the way's direction averaged over so long (s), twice. */
  look: [2, 0.6] as const,
  /** A turn in place: its steady rate (rad/s), its rise and fall (s), a rest before and after (s). */
  turn: (60 * Math.PI) / 180,
  ease: 0.8,
  rest: 0.3,
  /** Seconds at the door before the turn, and of the full turn, with its pitch. */
  stand: 4,
  circle: 16,
  pitch: 0.05,
  /** A key's spacing while walking (s): the lattice, and the most between two. */
  dt: 0.05,
  most: 2,
  /**
   * What a stretch between two keys, flown straight and at one speed, may leave of the walked way:
   * meters, radians of heading, radians of the direction moved in, and meters a second.
   */
  off: 0.01,
  askew: (0.4 * Math.PI) / 180,
  veer: (1.6 * Math.PI) / 180,
  even: 0.2,
};

/**
 * What a flown path may do at most: its heading's turning (rad/s, between two samples), and the
 * turning of the direction it moves in (rad/s, over `window` s, while it moves over `moving` m/s).
 * The tool writes no path beyond them, and tests/benchPath.test.ts holds the village path to them.
 */
export const FLOWN = {
  heading: (120 * Math.PI) / 180,
  swing: (90 * Math.PI) / 180,
  window: 0.25,
  moving: 0.5,
};

const wrap = (a: number): number => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

/** The least gap of each kind along a line of plan points, a sample every 0.25 m. */
function gapsAlong(index: SolidIndex, line: readonly WayPoint[]): Record<SolidKind, number> {
  const out = Object.fromEntries(SOLID_KINDS.map((k) => [k, Infinity])) as Record<
    SolidKind,
    number
  >;
  for (let i = 1; i < line.length; i++)
    for (const [x, y, z] of along(line[i - 1]!, line[i]!, 0.25)) {
      const near = index.gaps(x, y, z);
      for (const k of SOLID_KINDS) out[k] = Math.min(out[k], near[k]?.gap ?? Infinity);
    }
  return out;
}

/**
 * A leg with its corners rounded, a point every 0.1 m: x, y, z, the way's compass direction,
 * unwrapped, and the fastest each point is walked (m/s).
 *
 * Each corner is an arc tangent to both its sides: as wide as keeps it `PACE.round` off the corner's
 * point and within its sides' lengths (two corners share the side between them by what each asks),
 * and narrower where the wide arc would cut nearer to anything solid than the margins wanted, or
 * than the corner itself comes. A narrow arc is walked slowly: the way's direction turns at
 * `PACE.swing` at most, so the eye never jerks sideways.
 */
function rounded(
  leg: readonly WayPoint[],
  index: SolidIndex,
): { p: WayPoint[]; dir: number[]; cap: number[] } {
  const n = leg.length;
  const side = (i: number): number =>
    Math.hypot(leg[i + 1]![0] - leg[i]![0], leg[i + 1]![1] - leg[i]![1]);
  const unit = (i: number): [number, number] => {
    const l = side(i) || 1;
    return [(leg[i + 1]![0] - leg[i]![0]) / l, (leg[i + 1]![1] - leg[i]![1]) / l];
  };
  // Each corner's turn (counterclockwise, rad) and the length of its tangents (m).
  const turn = new Array<number>(n).fill(0);
  const tan = new Array<number>(n).fill(0);
  for (let i = 1; i + 1 < n; i++) {
    const [u, w] = [unit(i - 1), unit(i)];
    turn[i] = Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]);
    const half = Math.abs(turn[i]!) / 2;
    if (half < 0.005) continue;
    tan[i] = Math.min(PACE.radius, PACE.round / (1 / Math.cos(half) - 1)) * Math.tan(half);
  }
  for (let i = 0; i + 1 < n; i++) {
    const asked = tan[i]! + tan[i + 1]!;
    if (asked <= side(i)) continue;
    tan[i] = (tan[i]! * side(i)) / asked;
    tan[i + 1] = (tan[i + 1]! * side(i)) / asked;
  }
  /** Corner `i` as an arc of tangent length `t`: its points, and its radius. */
  const arc = (i: number, t: number): { line: WayPoint[]; r: number } => {
    const b = leg[i]!;
    const u = unit(i - 1);
    const r = t / Math.tan(Math.abs(turn[i]!) / 2);
    // The arc's middle point lies toward the inside of the turn.
    const inward = turn[i]! > 0 ? 1 : -1;
    const cx = b[0] - u[0] * t - inward * u[1] * r;
    const cy = b[1] - u[1] * t + inward * u[0] * r;
    const from = Math.atan2(b[1] - u[1] * t - cy, b[0] - u[0] * t - cx);
    const count = Math.max(2, Math.ceil(Math.abs(turn[i]!) / 0.05));
    const line: WayPoint[] = [];
    for (let q = 0; q <= count; q++) {
      const ang = from + (turn[i]! * q) / count;
      line.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang), b[2]]);
    }
    return { line, r };
  };
  // The line: its points, and the fastest each stretch between two is walked.
  const line: WayPoint[] = [leg[0]!];
  const most: number[] = [];
  const add = (q: WayPoint, cap: number): void => {
    const last = line[line.length - 1]!;
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) < 1e-6) return;
    line.push(q);
    most.push(cap);
  };
  for (let i = 1; i + 1 < n; i++) {
    if (tan[i] === 0) {
      add(leg[i]!, Infinity);
      continue;
    }
    // As wide as keeps clear: of the margins wanted, or else of what the corner itself keeps.
    const b = leg[i]!;
    const [u, w] = [unit(i - 1), unit(i)];
    let t = tan[i]!;
    let made = arc(i, t);
    for (;;) {
      const corner = gapsAlong(index, [
        [b[0] - u[0] * t, b[1] - u[1] * t, b[2]],
        b,
        [b[0] + w[0] * t, b[1] + w[1] * t, b[2]],
      ]);
      const cut = gapsAlong(index, made.line);
      const clear = SOLID_KINDS.every((k) => cut[k] >= Math.min(MARGIN[k].want, corner[k] - 0.02));
      if (clear || made.r <= PACE.tight * (1 + 1e-9)) break;
      t = Math.max(0.8 * t, PACE.tight * Math.tan(Math.abs(turn[i]!) / 2));
      made = arc(i, t);
    }
    const cap = PACE.swing * made.r;
    made.line.forEach((q, k) => add(q, k === 0 ? Infinity : cap));
  }
  if (n > 1) add(leg[n - 1]!, Infinity);
  // Every 0.1 m of it.
  const p: WayPoint[] = [line[0]!];
  const dir: number[] = [];
  const cap: number[] = [Infinity];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const last = dir.length ? dir[dir.length - 1]! : heading;
    const count = Math.max(1, Math.round(d / 0.1));
    // A point between two stretches is walked as the slower of them.
    cap[cap.length - 1] = Math.min(cap[cap.length - 1]!, most[i - 1]!);
    for (let q = 1; q <= count; q++) {
      const f = q / count;
      p.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
      dir.push(last + wrap(heading - last));
      cap.push(most[i - 1]!);
    }
  }
  dir.unshift(dir[0] ?? 0);
  return { p, dir, cap };
}

/** A box average of `v` over `n` samples about each, the ends held. */
function averaged(v: readonly number[], n: number): number[] {
  const half = n >> 1;
  const at = (i: number): number => v[Math.max(0, Math.min(v.length - 1, i))]!;
  let sum = 0;
  for (let i = -half; i <= half; i++) sum += at(i);
  const out: number[] = [];
  for (let i = 0; i < v.length; i++) {
    out.push(sum / (2 * half + 1));
    sum += at(i + half + 1) - at(i - half);
  }
  return out;
}

/** A leg as it is walked: at each `PACE.dt` from its start, where the eye is and where it looks (unwrapped). */
function walked(
  leg: readonly WayPoint[],
  index: SolidIndex,
): { x: number; y: number; heading: number }[] {
  const { p, dir, cap } = rounded(leg, index);
  const n = p.length;
  if (n < 2) return [{ x: p[0]![0], y: p[0]![1], heading: dir[0] ?? 0 }];
  const s = [0];
  for (let i = 1; i < n; i++)
    s.push(s[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
  // The pace: from rest to rest, no faster through an arc than it allows, rising and falling evenly.
  const v = cap.map((c) => Math.min(PACE.speed, c));
  v[0] = v[n - 1] = 0;
  for (let i = 1; i < n; i++)
    v[i] = Math.min(v[i]!, Math.sqrt(v[i - 1]! ** 2 + 2 * PACE.up * (s[i]! - s[i - 1]!)));
  for (let i = n - 2; i >= 0; i--)
    v[i] = Math.min(v[i]!, Math.sqrt(v[i + 1]! ** 2 + 2 * PACE.down * (s[i + 1]! - s[i]!)));
  const t = [0];
  for (let i = 1; i < n; i++)
    // A leg of one short step has no pace at either end: it is walked at a crawl.
    t.push(t[i - 1]! + (2 * (s[i]! - s[i - 1]!)) / Math.max(v[i]! + v[i - 1]!, 0.2));
  const count = Math.ceil(t[n - 1]! / PACE.dt - 1e-9);
  const out: { x: number; y: number; heading: number }[] = [];
  let i = 0;
  for (let k = 0; k <= count; k++) {
    const at = Math.min(k * PACE.dt, t[n - 1]!);
    while (i + 2 < n && t[i + 1]! <= at) i++;
    const f = Math.min(1, Math.max(0, (at - t[i]!) / (t[i + 1]! - t[i]! || 1)));
    out.push({
      x: p[i]![0] + (p[i + 1]![0] - p[i]![0]) * f,
      y: p[i]![1] + (p[i + 1]![1] - p[i]![1]) * f,
      heading: dir[i]! + (dir[i + 1]! - dir[i]!) * f,
    });
  }
  // The eye looks where the way goes, a second ahead of its turning and a second behind.
  const window = (sec: number): number => 2 * Math.round(sec / PACE.dt / 2) + 1;
  const looks = averaged(
    averaged(
      out.map((o) => o.heading),
      window(PACE.look[0]),
    ),
    window(PACE.look[1]),
  );
  return out.map((o, k) => ({ ...o, heading: looks[k]! }));
}

/** A key of the way in the plan, its heading unwrapped. */
export interface WayKey {
  t: number;
  x: number;
  y: number;
  heading: number;
  pitch: number;
  /** The turn from the key before, where the eye turns in place. */
  turn?: number;
}

/**
 * The way's keys: a heading at every one, so that a runner turns it linearly from key to key and
 * it never snaps (`poseAt`); the eye walks each leg from rest to rest, looking where the way goes,
 * and turns in place where the way turns back, and at the door to it, all the way round, and on.
 */
export function wayKeys(
  way: VillageWay,
  index: SolidIndex,
): { keys: WayKey[]; door: [number, number] } {
  const keys: WayKey[] = [];
  const door: [number, number] = [0, 0];
  let t = 0;
  const push = (x: number, y: number, heading: number, pitch: number, turn?: number): void => {
    keys.push({
      t: Math.round(t * 100) / 100,
      x,
      y,
      heading,
      pitch,
      ...(turn === undefined ? {} : { turn }),
    });
  };
  /** Turns in place by `by` rad, steady at `rate` between a rise and a fall; `pitch` rises and falls with it. */
  const turn = (by: number, rate = PACE.turn, pitch = 0): void => {
    const last = keys[keys.length - 1]!;
    if (Math.abs(by) < 0.01) return;
    const step = 0.2;
    // A small turn rises and falls without a steady part.
    const ease = Math.min(PACE.ease, Math.max(step, step * Math.round(Math.abs(by) / rate / step)));
    const steady = Math.max(0, step * Math.ceil((Math.abs(by) / rate - ease) / step - 1e-9));
    const peak = by / (steady + ease);
    const n = Math.round(ease / step);
    let turned = 0;
    const go = (dt: number, d: number): void => {
      t += dt;
      turned += d;
      const f = turned / by;
      push(
        last.x,
        last.y,
        last.heading + turned,
        last.pitch + pitch * Math.min(1, 4 * f, 4 * (1 - f)),
        d,
      );
    };
    for (let q = 0; q < n; q++) go(step, (peak * ease * ((q + 1) ** 2 - q ** 2)) / (2 * n * n));
    if (steady > 0) go(steady, peak * steady);
    for (let q = n - 1; q >= 0; q--)
      go(step, (peak * ease * ((q + 1) ** 2 - q ** 2)) / (2 * n * n));
  };
  const rest = (s: number): void => {
    const last = keys[keys.length - 1]!;
    t += s;
    push(last.x, last.y, last.heading, last.pitch);
  };
  way.legs.forEach((leg, l) => {
    const samples = walked(leg, index);
    const first = samples[0]!;
    if (l === 0) push(first.x, first.y, first.heading, 0);
    else {
      // From the heading it stopped with to the one it leaves with.
      const last = keys[keys.length - 1]!;
      const stop = way.stops[l]!;
      rest(PACE.rest);
      if (stop.kind === 'door') {
        door[0] = t;
        turn(wrap(way.toDoor - last.heading), PACE.turn / 2);
        rest(PACE.stand);
        turn(2 * Math.PI, (2 * Math.PI) / (PACE.circle - PACE.ease), PACE.pitch);
        turn(wrap(first.heading - way.toDoor));
        door[1] = t;
      } else turn(wrap(first.heading - last.heading));
      rest(PACE.rest);
    }
    // As few keys as keep the walked line and its headings: each stretch is flown straight and turned linearly.
    const base =
      keys[keys.length - 1]!.heading - wrap(keys[keys.length - 1]!.heading - first.heading);
    const h = (k: number): number => samples[k]!.heading - first.heading + base;
    const t0 = t;
    // Each step between two samples: its length (m) and the direction moved in.
    const step = samples.slice(1).map((c, m) => {
      const o = samples[m]!;
      return { d: Math.hypot(c.x - o.x, c.y - o.y), way: Math.atan2(c.x - o.x, c.y - o.y) };
    });
    let i = 0;
    while (i + 1 < samples.length) {
      let j = i + 1;
      for (let to = i + 2; to < samples.length && (to - i) * PACE.dt <= PACE.most + 1e-9; to++) {
        const [a, b] = [samples[i]!, samples[to]!];
        const chord = Math.hypot(b.x - a.x, b.y - a.y);
        const way = Math.atan2(b.x - a.x, b.y - a.y);
        // A runner turns the shorter way between two keys (`poseAt`): never half a turn in one stretch.
        let ok = Math.abs(h(to) - h(i)) < Math.PI / 2;
        for (let m = i; m < to && ok; m++) {
          const f = (m - i) / (to - i);
          const c = samples[m]!;
          const q = step[m]!;
          ok =
            Math.hypot(a.x + (b.x - a.x) * f - c.x, a.y + (b.y - a.y) * f - c.y) <= PACE.off &&
            Math.abs(h(i) + (h(to) - h(i)) * f - h(m)) <= PACE.askew &&
            Math.abs(q.d - chord / (to - i)) <= PACE.even * PACE.dt &&
            (q.d < 1e-3 || Math.abs(wrap(q.way - way)) <= PACE.veer);
        }
        if (!ok) break;
        j = to;
      }
      t = t0 + j * PACE.dt;
      push(samples[j]!.x, samples[j]!.y, h(j), 0);
      i = j;
    }
  });
  return { keys, door };
}

/** The keys as a runner reads them, on the sphere. */
export function benchKeys(keys: readonly WayKey[], frame: SettlementFrame): BenchKey[] {
  return keys.map((k) => {
    const d = new Vec3d(...frame.toSphere(k.x, k.y)).normalize();
    return {
      t: k.t,
      lat: Math.asin(d.y),
      lon: Math.atan2(d.x, d.z),
      height: EYE,
      heading: wrap(k.heading),
      ...(k.turn === undefined ? {} : { turn: k.turn }),
      pitch: k.pitch,
    };
  });
}

/** The height walked on at a plan point (m): that of the walking net's nearest node. */
export function groundOf(nodes: ArrayLike<number>): (x: number, y: number) => number {
  return (x, y) => {
    let best = Infinity;
    let z = 0;
    for (let i = 0; i < nodes.length; i += 3) {
      const d = (nodes[i]! - x) ** 2 + (nodes[i + 1]! - y) ** 2;
      if (d < best) [best, z] = [d, nodes[i + 2]!];
    }
    return z;
  };
}

/** What a flown path keeps, sampled as a runner flies it. */
export interface WayMeasure {
  /** Samples a second. */
  rate: number;
  seconds: number;
  /** The way's length (m) and the fastest the eye moves (m/s). */
  length: number;
  speed: number;
  /**
   * The fastest the heading turns (rad/s), with when: while the eye moves, while it stands where
   * the way turns back, and in the stand at the door, with its turn all the way round.
   */
  turning: { rate: number; t: number };
  turningInPlace: { rate: number; t: number };
  turningAtDoor: { rate: number; t: number };
  /** The largest change of heading between two samples (rad). */
  step: number;
  /**
   * The fastest the direction the eye moves in turns (rad/s), over `FLOWN.window` s in which it
   * moves over `FLOWN.moving` m/s throughout, with when that window ends.
   */
  swing: { rate: number; t: number };
  /** The largest change of speed between two samples (m/s). */
  jolt: number;
  /** The most the heading leaves the way's direction while the eye moves over 1 m/s (rad). */
  askew: number;
  /** The least gap to each kind of solid (m), with when, where and to what. */
  gaps: Partial<
    Record<
      SolidKind,
      { gap: number; t: number; x: number; y: number; what: string; house?: number }
    >
  >;
}

/**
 * Samples `path` as the runners do (`poseAt`), `rate` times a second, and measures its heading's
 * turning and its clearance: each sample's plan point, over the ground of the nearest node of the
 * walking net, against every solid of the plan.
 */
export function measureWay(
  path: BenchPath,
  frame: SettlementFrame,
  index: SolidIndex,
  nodes: ArrayLike<number>,
  door: readonly [number, number] = [0, 0],
  rate = 60,
): WayMeasure {
  const seconds = pathDuration(path);
  const groundAt = groundOf(nodes);
  const m: WayMeasure = {
    rate,
    seconds,
    length: 0,
    speed: 0,
    turning: { rate: 0, t: 0 },
    turningInPlace: { rate: 0, t: 0 },
    turningAtDoor: { rate: 0, t: 0 },
    step: 0,
    swing: { rate: 0, t: 0 },
    jolt: 0,
    askew: 0,
    gaps: {},
  };
  let last: { x: number; y: number; heading: number; speed: number } | null = null;
  /** The direction moved in at each of the last samples of `FLOWN.window`; NaN where the eye hardly moves. */
  const moved: number[] = [];
  const span = Math.round(FLOWN.window * rate);
  const count = Math.round(seconds * rate);
  for (let k = 0; k <= count; k++) {
    const t = k / rate;
    const pose = poseAt(path, t);
    const [x, y] = frame.toPlane(pose.dir.x, pose.dir.y, pose.dir.z);
    const near = index.gaps(x, y, groundAt(x, y), 30);
    for (const kind of SOLID_KINDS) {
      const q = near[kind];
      if (q && (!m.gaps[kind] || q.gap < m.gaps[kind].gap))
        m.gaps[kind] = {
          gap: q.gap,
          t,
          x: r3(x),
          y: r3(y),
          what: q.solid.what,
          ...(q.solid.house === undefined ? {} : { house: q.solid.house }),
        };
    }
    let speed = 0;
    if (last) {
      const d = Math.hypot(x - last.x, y - last.y);
      const turn = Math.abs(wrap(pose.heading - last.heading));
      speed = d * rate;
      m.length += d;
      m.speed = Math.max(m.speed, speed);
      if (k > 1) m.jolt = Math.max(m.jolt, Math.abs(speed - last.speed));
      m.step = Math.max(m.step, turn);
      moved.push(speed > FLOWN.moving ? Math.atan2(x - last.x, y - last.y) : NaN);
      if (moved.length > span + 1) moved.shift();
      if (moved.length === span + 1 && moved.every((a) => !Number.isNaN(a))) {
        const swung = Math.abs(wrap(moved[span]! - moved[0]!)) / FLOWN.window;
        if (swung > m.swing.rate) m.swing = { rate: swung, t };
      }
      const slot =
        d * rate > 0.05
          ? m.turning
          : t > door[0] && t <= door[1] + 1 / rate
            ? m.turningAtDoor
            : m.turningInPlace;
      if (turn * rate > slot.rate) [slot.rate, slot.t] = [turn * rate, t];
      if (d * rate > 1)
        m.askew = Math.max(
          m.askew,
          Math.abs(wrap(pose.heading - Math.atan2(x - last.x, y - last.y))),
        );
    }
    last = { x, y, heading: pose.heading, speed };
  }
  return m;
}

/** A digest of what a plan's way depends on: its houses, streets, props and walking net. */
export function planDigest(plan: GrownPlan): string {
  const g = plan.grown;
  const hash = createHash('sha256');
  const add = (v: ArrayLike<number>): void => {
    hash.update(new Uint8Array(Float64Array.from(v).buffer));
  };
  for (const h of g.houses) {
    hash.update(h.type);
    add([h.x, h.y, h.angle, h.halfLength, h.halfWidth, h.floorZ]);
  }
  for (const s of plan.streets) add(s.points);
  for (const p of g.props) {
    hash.update(p.part);
    add([p.x, p.y, p.z, p.angle, p.stretch, p.scale]);
  }
  add(g.walk.nodes);
  add(g.walk.links);
  return hash.digest('hex').slice(0, 16);
}
