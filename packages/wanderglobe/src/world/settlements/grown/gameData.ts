/**
 * What a game reads of a grown settlement (P-065, stage 8): its doors, shops, places to stand and
 * the ways between them on foot. Every door gets a way to a street; where a fence shuts one in, a
 * bay of it becomes a gate.
 */
import * as exact from '../../../core/exact';
import { HARBOR } from './harbor/site';
import type { Rng } from '../../../core/rng';
import { polyArea, polyCentroid, segDist, SpatialHash } from '../geom';
import type { Poly } from '../geom';
import { courtWays } from './courtWays';
import type { HouseBuild, HouseStair } from './composeTypes';
import type { HeightAt } from './levels';
import { footprint } from './lines';
import { gateAngle, Taken } from './room';
import type { Room } from './room';
import { placesOf } from './places';
import type { Yard } from './practiceYards';
import type { Door, GrownPlan, Harbor, House, Place, Prop, Shop, Spawn, WalkNet } from './types';

const WALK = {
  /** Nodes along a street stand at least this far apart, junctions aside (m). */
  spacing: 4.5,
  /** The grid a way from a door is sought on, and half a body's width (m). */
  cell: 0.5,
  body: 0.32,
  /** The half-width that is tried last, for a door only a gap between two houses leads to. */
  slim: 0.22,
  /** Most a foot climbs between two cells (m). */
  climb: 0.42,
  /** What crossing a fence costs, in meters walked: a gate has to be made. */
  gate: 14,
  /** Cells looked at before a door is given up. */
  most: 30000,
};

/** What a trade's house is. */
const SHOPS: Readonly<Record<string, string>> = {
  ale: 'inn',
  iron: 'smith',
  flour: 'miller',
  bread: 'baker',
  grain: 'granary',
  meat: 'butcher',
  cloth: 'weaver',
  leather: 'tanner',
  barrels: 'cooper',
  pots: 'potter',
  'salt and spice': 'grocer',
  candles: 'chandler',
  remedies: 'healer',
  ships: 'shipwright',
  glass: 'glazier',
  books: 'bookbinder',
  furs: 'furrier',
  bows: 'bowyer',
  jewels: 'goldsmith',
  'carved stone': 'mason',
  dyes: 'dyer',
  saddles: 'saddler',
};

/** What stands on a shop's shelves beside its own trade. */
const GOODS: Readonly<Record<string, string[]>> = {
  inn: ['ale', 'bread', 'beds'],
  smith: ['iron', 'tools', 'weapons'],
  miller: ['flour'],
  baker: ['bread'],
  granary: ['grain'],
  butcher: ['meat'],
  weaver: ['cloth', 'clothes'],
  tanner: ['leather', 'boots'],
  cooper: ['barrels'],
  potter: ['pots'],
  grocer: ['salt', 'spice'],
  chandler: ['candles', 'rope'],
  healer: ['remedies', 'herbs'],
  shipwright: ['boats', 'oars'],
  glazier: ['glass', 'lamps'],
  bookbinder: ['books', 'maps'],
  furrier: ['furs', 'cloaks'],
  bowyer: ['bows', 'arrows'],
  goldsmith: ['jewels', 'rings'],
  mason: ['carved stone'],
  dyer: ['dyes'],
  saddler: ['saddles', 'harness'],
};

export interface GameData {
  doors: Door[];
  shops: Shop[];
  spawns: Spawn[];
  places: Place[];
  walk: WalkNet;
  /** The ways feet have worn from front doors to their street: x, y per point. */
  trodden: number[][];
}

export interface GameDataInput {
  plan: GrownPlan;
  builds: readonly HouseBuild[];
  ground: HeightAt;
  room: Room;
  /** The props `room` knows by index; fences among them may become gates. */
  props: Prop[];
  yards: readonly Yard[];
  /** Whether the kit has a garden gate. */
  gates: boolean;
  /** The part that is a great fire's ring, where the pack has one. */
  fire?: string | undefined;
  rng: Rng;
}

/** The nodes and links of the streets, then of what is joined to them. */
class Net {
  readonly nodes: number[] = [];
  readonly links: number[] = [];
  constructor(private readonly ground: HeightAt) {}

  node(x: number, y: number, z = this.ground(x, y)): number {
    const k = this.nodes.length / 3;
    this.nodes.push(x, y, z);
    return k;
  }

  link(a: number, b: number): void {
    if (a !== b) this.links.push(a, b);
  }

  /** The stretches of street between two nodes, for `join`. */
  private readonly ways = new SpatialHash<[number, number]>(8);

  way(a: number, b: number): void {
    if (a === b) return;
    this.link(a, b);
    const p = this.nodes;
    this.ways.addBox(
      Math.min(p[3 * a]!, p[3 * b]!),
      Math.min(p[3 * a + 1]!, p[3 * b + 1]!),
      Math.max(p[3 * a]!, p[3 * b]!),
      Math.max(p[3 * a + 1]!, p[3 * b + 1]!),
      [a, b],
    );
  }

  /** The street nearest to a point within `r` m: its ends' nodes, and where along it. */
  private beside(x: number, y: number, r: number): [number, number, number] | null {
    const p = this.nodes;
    let least = r;
    let found: [number, number, number] | null = null;
    this.ways.near(x, y, r, ([a, b]) => {
      const { d, t } = segDist(x, y, p[3 * a]!, p[3 * a + 1]!, p[3 * b]!, p[3 * b + 1]!);
      if (d < least - 1e-9) [least, found] = [d, [a, b, t]];
    });
    return found;
  }

  nearest(x: number, y: number, r: number): [number, number] | null {
    const p = this.nodes;
    const q = this.beside(x, y, r);
    if (!q) return null;
    const [a, b, t] = q;
    return [
      p[3 * a]! + (p[3 * b]! - p[3 * a]!) * t,
      p[3 * a + 1]! + (p[3 * b + 1]! - p[3 * a + 1]!) * t,
    ];
  }

  /** Joins a node to the street beside it, where it comes nearest. */
  join(k: number, r: number): boolean {
    const p = this.nodes;
    const found = this.beside(p[3 * k]!, p[3 * k + 1]!, r);
    if (!found) return false;
    const [a, b, t] = found;
    const mid = (i: number): number => p[3 * a + i]! + (p[3 * b + i]! - p[3 * a + i]!) * t;
    const on = this.node(mid(0), mid(1), mid(2));
    this.link(on, a);
    this.link(on, b);
    this.link(k, on);
    return true;
  }
}

/** Streets hang together where they share a point; between those, a node every few meters. */
function streetNodes(plan: GrownPlan, net: Net): void {
  const key = (x: number, y: number): string => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const count = new Map<string, number>();
  for (const s of plan.streets)
    for (let i = 0; i < s.points.length; i += 2) {
      const q = key(s.points[i]!, s.points[i + 1]!);
      count.set(q, (count.get(q) ?? 0) + 1);
    }
  const shared = new Map<string, number>();
  plan.streets.forEach((s, k) => {
    const p = s.points;
    const z = plan.grown.streets[k]!.z;
    let last = -1;
    let since = 0;
    let from = 0;
    for (let i = 0; i < p.length; i += 2) {
      const [x, y] = [p[i]!, p[i + 1]!];
      if (i) since += exact.hypot(x - p[i - 2]!, y - p[i - 1]!);
      const q = key(x, y);
      const joint = count.get(q)! > 1;
      if (i && i + 2 < p.length && !joint && since < WALK.spacing && !bends(p, from, i)) continue;
      let node = joint ? shared.get(q) : undefined;
      if (node === undefined) {
        node = net.node(x, y, z[i / 2]);
        if (joint) shared.set(q, node);
      }
      if (last >= 0) net.way(last, node);
      last = node;
      since = 0;
      from = i;
    }
  });
}

/** The ways over a harbor's decks: from the quay's street along the wharf, and out on each jetty. */
function harborNodes(h: Harbor, net: Net): void {
  const line = (x0: number, y0: number, x1: number, y1: number, from: number): number => {
    const n = Math.max(1, Math.ceil(exact.hypot(x1 - x0, y1 - y0) / WALK.spacing));
    let last = from;
    for (let i = 1; i <= n; i++) {
      const next = net.node(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, h.top);
      net.link(last, next);
      last = next;
    }
    return last;
  };
  let end = -1;
  for (let i = 0; i + 3 < h.wharf.length; i += 4) {
    const [x0, y0, x1, y1] = h.wharf.slice(i, i + 4) as [number, number, number, number];
    const first = net.node(x0, y0, h.top);
    if (end >= 0) net.link(end, first);
    net.join(first, 12);
    end = line(x0, y0, x1, y1, first);
    net.join(end, 12);
  }
  for (const j of h.jetties) {
    // Straight back over the wharf to the street, then out to the end.
    const l = exact.hypot(j.x1 - j.x0, j.y1 - j.y0);
    const [nx, ny] = [(j.x1 - j.x0) / l, (j.y1 - j.y0) / l];
    const mouth = net.node(j.x0, j.y0, h.top);
    const back = net.nearest(j.x0, j.y0, HARBOR.far + 8);
    if (back) {
      const d = Math.max(0, (j.x0 - back[0]) * nx + (j.y0 - back[1]) * ny);
      const inner = net.node(j.x0 - nx * d * 0.8, j.y0 - ny * d * 0.8, h.top);
      net.join(inner, 12);
      net.link(inner, mouth);
    }
    line(j.x0, j.y0, j.x1, j.y1, mouth);
  }
}

/** Whether a line from point `from` to the one after `i` would cut the corner between them. */
function bends(p: ArrayLike<number>, from: number, i: number): boolean {
  for (let k = from + 2; k <= i; k += 2)
    if (segDist(p[k]!, p[k + 1]!, p[from]!, p[from + 1]!, p[i + 2]!, p[i + 3]!).d > 0.25)
      return true;
  return false;
}

/** Cells still to be looked at, the cheapest first. */
class Heap {
  private readonly cost: number[] = [];
  private readonly what: number[] = [];
  get size(): number {
    return this.what.length;
  }
  push(cost: number, what: number): void {
    const { cost: c, what: w } = this;
    let i = c.length;
    c.push(cost);
    w.push(what);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p]! <= cost) break;
      c[i] = c[p]!;
      w[i] = w[p]!;
      i = p;
    }
    c[i] = cost;
    w[i] = what;
  }
  pop(): number {
    const { cost: c, what: w } = this;
    const top = w[0]!;
    const cost = c.pop()!;
    const what = w.pop()!;
    const n = c.length;
    if (n) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= n) break;
        if (k + 1 < n && c[k + 1]! < c[k]!) k++;
        if (c[k]! >= cost) break;
        c[i] = c[k]!;
        w[i] = w[k]!;
        i = k;
      }
      c[i] = cost;
      w[i] = what;
    }
    return top;
  }
}

/** Cells along a side of the grid a way is sought on. */
const N = 512;

/** What the search knows of each cell, kept from one door to the next; stale where `seen` is old. */
class Grid {
  turn = 0;
  readonly seen = new Uint32Array(N * N);
  readonly done = new Uint32Array(N * N);
  readonly cost = new Float64Array(N * N);
  readonly heights = new Float64Array(N * N);
  readonly from = new Int32Array(N * N);
  readonly toll = new Int32Array(N * N);
}

const BLOCKS = Taken.House | Taken.Terrace | Taken.Wall | Taken.Prop;

/**
 * The way from a door to the nearest street over open ground, as points from the door outward, or
 * null: for a body `body` (m) wide to either side that keeps `gap` clear. Fences may be crossed
 * at a price; those crossed, and the gates used, are given in `gates`.
 */
function wayFrom(
  o: GameDataInput,
  door: { x: number; y: number; ox: number; oy: number },
  goal: readonly [number, number, number, number],
  out: number,
  gap: number,
  body: number,
  grid: Grid,
): { points: number[]; gates: number[] } | null {
  const h = WALK.cell;
  // The grid stands on the step before the door, along its way out.
  const x0 = door.x + door.ox * out;
  const y0 = door.y + door.oy * out;
  const at = (k: number): [number, number] => {
    const i = (k % N) - N / 2;
    const j = Math.floor(k / N) - N / 2;
    return [x0 + h * (i * door.ox - j * door.oy), y0 + h * (i * door.oy + j * door.ox)];
  };
  const start = (N / 2) * N + N / 2;
  const { cost, from, toll, heights, seen, done } = grid;
  const turn = ++grid.turn;
  seen[start] = turn;
  cost[start] = 0;
  from[start] = -1;
  toll[start] = -1;
  heights[start] = o.ground(x0, y0);
  const heap = new Heap();
  const left = (x: number, y: number): number =>
    segDist(x, y, goal[0], goal[1], goal[2], goal[3]).d;
  heap.push(left(x0, y0), start);
  const angle = exact.atan2(door.oy, door.ox);
  for (let n = 0; heap.size && n < WALK.most; n++) {
    const k = heap.pop();
    if (done[k] === turn) continue;
    done[k] = turn;
    const [x, y] = at(k);
    if (o.room.meets(footprint(x, y, 0, 0.1, 0.1), 0, Taken.Street)) {
      const cells: number[] = [];
      for (let c = k; c >= 0 && c !== start; c = from[c]!) cells.push(c);
      cells.reverse();
      const spots = cells.map(at);
      const gates: number[] = [];
      // Through the middle of each gate, square to it, from clear of its leaf on either side.
      const middles = new Map<number, [number, number, number, number]>();
      const by = cells.map(() => -1);
      cells.forEach((c, i) => {
        const t = toll[c]!;
        if (t < 0 || middles.has(t)) return;
        const p = o.props[t]!;
        gates.push(t);
        for (let q = 0; q < cells.length; q++)
          if (exact.hypot(spots[q]![0] - p.x, spots[q]![1] - p.y) < 1.7) by[q] = t;
        const [nx, ny] = [exact.sin(p.angle), -exact.cos(p.angle)];
        const [bx, bz] = spots[Math.max(0, i - 1)]!;
        const d = (bx - p.x) * nx + (bz - p.y) * ny > 0 ? 1.25 : -1.25;
        middles.set(t, [p.x + d * nx, p.y + d * ny, p.x - d * nx, p.y - d * ny]);
      });
      const points: number[] = [];
      const passed = new Set<number>();
      cells.forEach((c, i) => {
        if (by[i]! >= 0) {
          if (!passed.has(by[i]!)) points.push(...middles.get(by[i]!)!);
          passed.add(by[i]!);
          return;
        }
        const step = i > 0 ? c - cells[i - 1]! : 0;
        const next = i + 1 < cells.length ? cells[i + 1]! - c : 0;
        // Only where the way turns, or beside a gate.
        if (step !== next || (by[i - 1] ?? -1) >= 0 || (by[i + 1] ?? -1) >= 0)
          points.push(...spots[i]!);
      });
      return { points, gates };
    }
    const z = heights[k]!;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const q = k + di + dj * N;
      if (done[q] === turn) continue;
      const [u, v] = at(q);
      const f = footprint(u, v, angle, body, body);
      if (!o.room.dry(u, v) || o.room.meets(f, gap, BLOCKS)) continue;
      const up = o.ground(u, v);
      const long = h * (di && dj ? Math.SQRT2 : 1);
      if (Math.abs(up - z) > WALK.climb * (di && dj ? 1.3 : 1)) continue;
      let price = long;
      let fence = -1;
      let shut = false;
      let gate = -1;
      o.room.each(f, gap, Taken.Fence | Taken.Gate, (c) => {
        if (c.prop >= 0 && o.props[c.prop]!.part === 'garden-gate') {
          gate = c.prop;
          return;
        }
        if (c.prop < 0 || !o.gates || Math.abs(o.props[c.prop]!.grade) > 0.35) shut = true;
        fence = c.prop;
      });
      if (shut) continue;
      if (fence >= 0) price += WALK.gate;
      const total = cost[k]! + price;
      if (total >= (seen[q] === turn ? cost[q]! : Infinity) - 1e-9) continue;
      seen[q] = turn;
      cost[q] = total;
      from[q] = k;
      heights[q] = up;
      if (fence < 0) fence = gate;
      toll[q] = fence;
      heap.push(total + left(u, v), q);
    }
  }
  return null;
}

/** Turns a bay of fence into a gate, in the same line. */
function openBay(p: Prop, o: Pick<GameDataInput, 'ground' | 'room'>): void {
  const long = 2.4 * p.stretch * p.scale;
  p.part = 'garden-gate';
  p.stretch = Math.min(1.5, Math.max(0.9, (long - 0.2) / 1.3));
  p.scale = 1;
  p.grade = 0;
  p.z = o.ground(p.x, p.y);
  p.angle = gateAngle(o.room, p.x, p.y, p.angle, p.stretch);
}

export function gameData(o: GameDataInput): GameData {
  const { plan, builds, ground, props } = o;
  const g = plan.grown;
  const net = new Net(ground);
  streetNodes(plan, net);
  if (g.harbor) harborNodes(g.harbor, net);
  const grid = new Grid();
  const trodden: number[][] = [];
  const doors: Door[] = [];
  const shops: Shop[] = [];
  const spawns: Spawn[] = [];
  const spawn = (kind: Spawn['kind'], x: number, y: number, facing: number, id: string): void => {
    spawns.push({ id: `${plan.key}/spawn/${id}`, kind, x, y, z: ground(x, y), facing });
  };

  const frontDoor: (Door | undefined)[] = [];
  /** The node on the step of each open door that a way leads to. */
  const steps: (number | undefined)[] = [];
  g.houses.forEach((h, k) => {
    const b = builds[k]!;
    const c = exact.cos(h.angle);
    const s = exact.sin(h.angle);
    const f = g.plots[h.plot]!.frontage;
    const inner = courtWays(b);
    /** The node on the step before the house's gate, for the ways of its court. */
    let gate = -1;
    let climbed = false;
    b.doors.forEach((d, i) => {
      const x = h.x + c * d.at[0] + s * d.at[2];
      const y = h.y + s * d.at[0] - c * d.at[2];
      const ox = c * d.out[0] + s * d.out[2];
      const oy = s * d.out[0] - c * d.out[2];
      const sound = h.state !== 'burnt' && h.state !== 'ruined';
      const door: Door = {
        id: `${h.id}/door/${i}`,
        house: k,
        x,
        y,
        z: h.floorZ + d.ground,
        outX: ox,
        outY: oy,
        width: d.width,
        height: d.height,
        main: d.main,
        enters: d.main && d.open && b.interior && sound ? `${h.id}/inside` : null,
      };
      doors.push(door);
      if (d.main) frontDoor[k] = door;
      if (inner.has(i)) return;
      // A door over the ground is gone to by the foot of its stair (WP-2.229).
      const up = door.z - ground(x + ox * 0.75, y + oy * 0.75) > 1.2 ? climbOf(b) : null;
      if (up) {
        climbed = true;
        const at = (q: readonly number[]): [number, number, number] => [
          h.x + c * q[0]! + s * q[2]!,
          h.y + s * q[0]! - c * q[2]!,
          h.floorZ + q[1]!,
        ];
        const first = reach(o, net, grid, ...(at(up.foot).slice(0, 2) as [number, number]));
        const step = net.node(x + ox * 0.75, y + oy * 0.75, door.z);
        if (door.enters) steps[k] = step;
        if (first === null) return;
        const landing = net.node(...at(up.landing));
        net.link(step, landing);
        net.link(landing, first);
        return;
      }
      // A broad ramp or a trough before a barn may leave no room close by, a passage none to spare.
      let way: ReturnType<typeof wayFrom> = null;
      for (const [gap, body] of [
        [0.12, WALK.body],
        [0, WALK.body],
        [0, WALK.slim],
      ] as const)
        for (const out of [0.75, 1.5, 2.25])
          way ??= wayFrom(o, { x, y, ox, oy }, f, out, gap, body, grid);
      if (!way) {
        // Nothing leads there: its step stands alone, and no path is promised.
        net.node(x + ox * 0.75, y + oy * 0.75);
        return;
      }
      for (const q of way.gates) {
        if (props[q]!.part !== 'garden-gate') openBay(props[q]!, o);
      }
      let last = net.node(x + ox * 0.75, y + oy * 0.75);
      if (d.main) gate = last;
      if (door.enters) steps[k] = last;
      for (let q = 0; q < way.points.length; q += 2) {
        const n = net.node(way.points[q]!, way.points[q + 1]!);
        net.link(last, n);
        last = n;
      }
      const foot = net.nearest(net.nodes[3 * last]!, net.nodes[3 * last + 1]!, 24);
      if (d.main && sound && foot)
        trodden.push([
          x + ox * 0.4,
          y + oy * 0.4,
          x + ox * 0.75,
          y + oy * 0.75,
          ...way.points,
          ...foot,
        ]);
      net.join(last, 24);
    });
    for (const way of inner.values()) {
      if (!way) continue;
      let last = -1;
      for (let q = 0; q < way.length; q += 2) {
        const [u, v] = [way[q]!, way[q + 1]!];
        const end = q === way.length - 2 && gate >= 0;
        const n = end ? gate : net.node(h.x + c * u + s * v, h.y + s * u - c * v);
        if (last >= 0) net.link(last, n);
        last = n;
      }
    }
    // The foot of a stair or a ladder outside is a place to walk to as a door is.
    for (const q of [...(b.stair ? [b.stair] : []), ...(b.ladders ?? [])]) {
      const [u, v] = [q.foot[0], q.foot[2]];
      const inside = b.court && v < b.court.z1 && v > b.court.z0;
      // In a court, or on a terrace, it is the house's own way.
      if (inside || q.foot[1] > 1 || (climbed && q === climbOf(b))) continue;
      reach(o, net, grid, h.x + c * u + s * v, h.y + s * u - c * v);
    }
    shopOf(plan, h, k, frontDoor[k], shops);
  });

  people(o, frontDoor, spawn);
  const places = placesOf({
    plan,
    builds,
    props,
    yards: o.yards,
    fire: o.fire,
    net: {
      ground,
      clear: (x, y) => stands(o.room, x, y),
      reach: (x, y) => reach(o, net, grid, x, y),
      node: (x, y, z) => net.node(x, y, z),
      link: (a, b) => net.link(a, b),
      step: (k) => steps[k] ?? null,
    },
  });
  const areas: WalkNet['areas'] = [];
  for (const p of g.plots) {
    const kind =
      p.use === 'market' ? 'square' : p.use === 'green' || p.use === 'quay' ? p.use : null;
    if (!kind) continue;
    const outline = polyArea(p.polygon) > 0 ? p.polygon : reversed(p.polygon);
    const [cx, cy] = polyCentroid(outline);
    areas.push({ kind, outline, z: ground(cx, cy) });
  }
  return {
    doors,
    shops,
    spawns,
    places,
    trodden,
    walk: { nodes: new Float32Array(net.nodes), links: new Uint32Array(net.links), areas },
  };
}

/** The stair or the ladder up to a floor on posts, or null where the floor lies on the ground. */
function climbOf(b: HouseBuild): HouseStair | null {
  const q = b.stair ?? b.ladders?.[0];
  return q && q.foot[1] < -1.2 && q.landing[1] > -0.5 ? q : null;
}

/** Whether someone can stand at a point: dry, and nothing in the way. */
const stands = (room: Room, x: number, y: number): boolean =>
  room.dry(x, y) && !room.meets(footprint(x, y, 0, 0.3, 0.3), 0, BLOCKS | Taken.Fence);

/** A node at a point in the open, and the way from it to the nearest street; null without one. */
function reach(o: GameDataInput, net: Net, grid: Grid, x: number, y: number): number | null {
  const near = net.nearest(x, y, 60);
  if (!near) return null;
  const d = exact.hypot(near[0] - x, near[1] - y);
  const [ox, oy] = d > 1e-6 ? [(near[0] - x) / d, (near[1] - y) / d] : [1, 0];
  let way: ReturnType<typeof wayFrom> = null;
  for (const body of [WALK.body, WALK.slim])
    way ??= wayFrom(o, { x, y, ox, oy }, [...near, ...near], 0, 0, body, grid);
  if (!way) return null;
  for (const q of way.gates) if (o.props[q]!.part !== 'garden-gate') openBay(o.props[q]!, o);
  const first = net.node(x, y);
  let last = first;
  for (let q = 0; q < way.points.length; q += 2) {
    const n = net.node(way.points[q]!, way.points[q + 1]!);
    net.link(last, n);
    last = n;
  }
  return net.join(last, 24) ? first : null;
}

function reversed(p: Poly): Poly {
  const out: Poly = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}

/** The shop a house is, by its trade or its kind. */
function shopOf(plan: GrownPlan, h: House, k: number, door: Door | undefined, out: Shop[]): void {
  if (!door || h.state === 'burnt' || h.state === 'ruined' || h.state === 'abandoned') return;
  if (!['shop', 'inn', 'smithy', 'mill', 'workshop', 'storehouse'].includes(h.type)) return;
  const type =
    (h.trade && SHOPS[h.trade]) ??
    ({ inn: 'inn', smithy: 'smith', mill: 'miller' } as Record<string, string>)[h.type];
  if (!type) return;
  const street = plan.grown.streets[plan.grown.plots[h.plot]!.street]?.name;
  const word = type[0]!.toUpperCase() + type.slice(1);
  out.push({
    id: `${h.id}/shop`,
    house: k,
    door: door.id,
    type,
    goods: [...new Set([...(h.trade ? [h.trade] : []), ...(GOODS[type] ?? [])])],
    name: h.name ?? (street ? `the ${word} in ${street}` : `the ${word}`),
  });
}

/** Where someone may stand: who arrives, who sells, who lives there. */
function people(
  o: GameDataInput,
  frontDoor: readonly (Door | undefined)[],
  spawn: (kind: Spawn['kind'], x: number, y: number, facing: number, id: string) => void,
): void {
  const { plan, props, room, rng: r } = o;
  const g = plan.grown;
  const clear = (x: number, y: number): boolean => stands(room, x, y);
  const { x: fx, y: fy } = g.founded;
  // Who comes by road stands at the edge, looking in.
  let far = 0;
  let edge: [number, number] = [fx, fy];
  const roads = plan.streets.filter((_, k) => g.streets[k]!.role === 'main');
  const homes = g.houses.map((h) => exact.hypot(h.x - fx, h.y - fy)).sort((a, b) => a - b);
  const reach = 20 + (homes[Math.floor(homes.length * 0.95)] ?? 40);
  for (const s of roads.length ? roads : plan.streets)
    for (let i = 0; i < s.points.length; i += 2) {
      const [x, y] = [s.points[i]!, s.points[i + 1]!];
      const d = exact.hypot(x - fx, y - fy);
      if (d > far && d <= reach && clear(x, y)) [far, edge] = [d, [x, y]];
    }
  spawn('arrival', edge[0], edge[1], exact.atan2(fy - edge[1], fx - edge[0]), 'arrival');
  plan.wall?.gates.forEach((q, k) => {
    const d = exact.hypot(q.x - fx, q.y - fy) || 1;
    // Beside the passage, on the town's side.
    const [ix, iy] = [(fx - q.x) / d, (fy - q.y) / d];
    for (const side of [1.4, -1.4, 0]) {
      const x = q.x + ix * (q.halfDepth + 4) - iy * side;
      const y = q.y + iy * (q.halfDepth + 4) + ix * side;
      if (!clear(x, y)) continue;
      spawn('gate', x, y, exact.atan2(-iy, -ix), `gate/${k}`);
      break;
    }
  });
  g.plots.forEach((p, k) => {
    if (p.use !== 'market' && p.use !== 'green') return;
    const [cx, cy] = polyCentroid(p.polygon);
    for (let i = 0, n = 0; i < 40 && n < 6; i++) {
      const a = r.range(0, 2 * Math.PI);
      const d = r.range(1, 0.32 * Math.sqrt(Math.abs(polyArea(p.polygon))));
      const x = cx + d * exact.cos(a);
      const y = cy + d * exact.sin(a);
      if (clear(x, y)) spawn('square', x, y, r.range(-Math.PI, Math.PI), `square/${k}/${n++}`);
    }
  });
  props.forEach((p, k) => {
    // A seller behind the counter; the part's front (+z) is the buyer's side.
    if (p.part === 'market-stall') {
      const [nx, ny] = [exact.sin(p.angle), -exact.cos(p.angle)];
      spawn('market', p.x - 0.35 * nx, p.y - 0.35 * ny, exact.atan2(ny, nx), `stall/${k}`);
    }
  });
  g.houses.forEach((h, k) => {
    const d = frontDoor[k];
    if (!d || h.type === 'shed' || h.state === 'burnt' || h.state === 'ruined') return;
    if (h.state === 'abandoned') return;
    const facing = exact.atan2(d.outY, d.outX);
    for (const [out, side] of [
      [1.5, 1.1],
      [1.5, -1.1],
      [2.4, 0.9],
      [2.4, 0],
      [4, 0.9],
      [4, 0],
    ] as const) {
      const x = d.x + d.outX * out - d.outY * side;
      const y = d.y + d.outY * out + d.outX * side;
      if (!clear(x, y)) continue;
      // Before the work bay, not in it.
      const [dx, dy] = [x - h.x, y - h.y];
      const v = Math.abs(dx * exact.sin(h.angle) - dy * exact.cos(h.angle));
      if (o.builds[k]!.bay && v < h.halfWidth + 0.3) continue;
      spawn(h.type === 'inn' ? 'inn' : 'person', x, y, facing, `house/${k}`);
      break;
    }
  });
}
