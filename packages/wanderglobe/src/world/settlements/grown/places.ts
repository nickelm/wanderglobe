/**
 * What a settlement offers whoever comes to it (P-065, WP-2.207): notice boards, forges, stalls,
 * practice yards, gates and shrines, and what stands in the enterable rooms. Each place has the
 * spot where one who comes stands, facing it, a node of the walking net there, and the spot of
 * whoever keeps it. Named by what they are; what happens there is a game's to say.
 */
import * as exact from '../../../core/exact';
import type { HouseBuild, HouseSolid, InteriorSpot, V3 } from './composeTypes';
import type { HeightAt } from './levels';
import { overSolid } from './solids';
import type { Yard } from './practiceYards';
import type { GrownPlan, House, Place, PlaceKind, Prop, Stand } from './types';

/** How places are set down: on open ground, and in a room behind an open door. */
export interface PlaceNet {
  ground: HeightAt;
  /** Whether a body may stand at a point outside. */
  clear(x: number, y: number): boolean;
  /** A node at a point outside with a way to the streets, or null where none leads. */
  reach(x: number, y: number): number | null;
  /** A node inside, or anywhere the caller knows the ways. */
  node(x: number, y: number, z: number): number;
  link(a: number, b: number): void;
  /** The node on the step of a house's main door, where its door is open. */
  step(house: number): number | null;
}

export interface PlacesInput {
  plan: GrownPlan;
  builds: readonly HouseBuild[];
  props: readonly Prop[];
  yards: readonly Yard[];
  /** The part that is a great fire's ring, where the pack has one. */
  fire?: string | undefined;
  net: PlaceNet;
}

/** How far from a thing one stands to it (m): the part's front (+z) is the side one comes to. */
const BEFORE = { board: 1.25, stall: 1.75, behind: 0.35 };
/** A body in a room: half its width, what it steps up, its height, and the grid's cell (m). */
const ROOM = { body: 0.32, step: 0.34, head: 1.8, cell: 0.25 };

export function placesOf(o: PlacesInput): Place[] {
  const { plan, builds, props, net } = o;
  const g = plan.grown;
  const out: Place[] = [];
  const count = new Map<PlaceKind, number>();
  const add = (
    kind: PlaceKind,
    at: Stand,
    node: number,
    keeper: Stand | null,
    house: number | null = null,
    inside = false,
  ): void => {
    const n = count.get(kind) ?? 0;
    count.set(kind, n + 1);
    const id = `${plan.key}/place/${kind.replaceAll(' ', '-')}/${n}`;
    out.push({ id, kind, ...at, keeper, house, inside, node });
  };
  /** A place outside, from the first of the spots given that can be stood on and walked to. */
  const open = (
    kind: PlaceKind,
    spots: readonly (readonly [number, number])[],
    look: readonly [number, number],
    keeper: Stand | null,
    house: number | null = null,
  ): void => {
    for (const [x, y] of spots) {
      if (!net.clear(x, y)) continue;
      const node = net.reach(x, y);
      if (node === null) continue;
      const facing = exact.atan2(look[1] - y, look[0] - x);
      add(kind, { x, y, z: net.ground(x, y), facing }, node, keeper, house);
      return;
    }
  };
  const standing = (x: number, y: number, facing: number): Stand => ({
    x,
    y,
    z: net.ground(x, y),
    facing,
  });

  for (const p of props) {
    const board = p.part === 'notice-board';
    if (!board && p.part !== 'market-stall') continue;
    const [nx, ny] = [exact.sin(p.angle), -exact.cos(p.angle)];
    const d = board ? BEFORE.board : BEFORE.stall;
    const spots = [0, 0.7, -0.7].flatMap((side) =>
      [d, d + 0.5].map((l): [number, number] => [
        p.x + l * nx - side * ny,
        p.y + l * ny + side * nx,
      ]),
    );
    const keeper = board
      ? null
      : standing(p.x - BEFORE.behind * nx, p.y - BEFORE.behind * ny, exact.atan2(ny, nx));
    open(board ? 'notice board' : 'stall', spots, [p.x, p.y], keeper);
  }
  for (const p of props) {
    if (p.part !== o.fire) continue;
    // Between its ring and the logs.
    const spots = Array.from({ length: 12 }, (_, k): [number, number] => {
      const a = p.angle + (k * Math.PI) / 6;
      return [p.x + 2.2 * exact.cos(a), p.y + 2.2 * exact.sin(a)];
    });
    open('great fire', spots, [p.x, p.y], null);
  }
  for (const y of o.yards)
    open(
      'practice yard',
      [y.pupil, ...(y.others ?? [])],
      y.master,
      { ...standing(...y.master, y.facing), ...(y.floor === undefined ? {} : { z: y.floor }) },
      y.house,
    );
  gates(plan, net, (spot, look, keeper) => open('gate', spot, look, keeper));

  g.houses.forEach((h, k) => {
    if (h.state === 'burnt' || h.state === 'ruined' || h.state === 'abandoned') return;
    const b = builds[k]!;
    const at = frameOf(h);
    const forge = b.stands.find((s) => s.what === 'forge');
    const front = b.stands.find((s) => s.what === 'forge front');
    if (forge && front) {
      const [fx, fy] = at.point(front.at);
      const [nx, ny] = at.way(forge.facing);
      const [x, y] = at.point(forge.at);
      open(
        'forge',
        [0, 0.5, 1, 1.6].map((l) => [fx + l * nx, fy + l * ny]),
        [x, y],
        standing(x, y, exact.atan2(ny, nx)),
        k,
      );
    }
    if (h.type === 'shrine') {
      const d = b.doors.find((q) => q.main);
      if (d) {
        const [x, y] = at.point(d.at);
        const [nx, ny] = at.way(d.out);
        const by = (l: number, side: number): [number, number] => [
          x + l * nx - side * ny,
          y + l * ny + side * nx,
        ];
        const keeper = [by(1.5, 1.2), by(1.5, -1.2), by(2.2, 1.2), by(2.2, -1.2)].find((q) =>
          net.clear(...q),
        );
        open(
          'shrine',
          [by(3, 0), by(2.4, 0), by(3.6, 0)],
          keeper ?? [x, y],
          keeper ? standing(...keeper, exact.atan2(ny, nx)) : null,
          k,
        );
      }
    }
    const step = net.step(k);
    if (b.interior && step !== null) {
      const inside = roomWays(b.interior.solids, b.interior.spots, b.interior.rooms[0]!);
      const nodes = new Map<string, number>();
      const node = (p: V3): number => {
        const key = p.map((v) => v.toFixed(3)).join();
        let n = nodes.get(key);
        if (n === undefined) {
          const [x, y] = at.point(p);
          nodes.set(key, (n = net.node(x, y, h.floorZ + p[1])));
        }
        return n;
      };
      const stand = (s: InteriorSpot): Stand => {
        const [x, y] = at.point(s.at);
        const [nx, ny] = at.way(s.facing);
        return { x, y, z: h.floorZ + s.at[1], facing: exact.atan2(ny, nx) };
      };
      net.link(step, node(inside.entry));
      for (const r of inside.places) {
        let last = node(inside.entry);
        for (const p of r.way) {
          const n = node(p);
          net.link(last, n);
          last = n;
        }
        const here = { ...stand(r.spot), z: h.floorZ + r.way[r.way.length - 1]![1] };
        add(r.kind, here, last, r.keeper ? stand(r.keeper) : null, k, true);
      }
    }
  });
  return out;
}

/** The build frame of a house on the plan. */
function frameOf(h: House) {
  const c = exact.cos(h.angle);
  const s = exact.sin(h.angle);
  const way = (v: V3): [number, number] => [c * v[0] + s * v[2], s * v[0] - c * v[2]];
  return {
    way,
    point: (v: V3): [number, number] => {
      const [x, y] = way(v);
      return [h.x + x, h.y + y];
    },
  };
}

/** Who keeps a gate stands beside its passage, on the town's side. */
function gates(
  plan: GrownPlan,
  net: PlaceNet,
  put: (spots: [number, number][], look: [number, number], keeper: Stand) => void,
): void {
  const { x: fx, y: fy } = plan.grown.founded;
  for (const q of plan.wall?.gates ?? []) {
    const d = exact.hypot(q.x - fx, q.y - fy) || 1;
    const [ix, iy] = [(fx - q.x) / d, (fy - q.y) / d];
    const at = (l: number, side: number): [number, number] => [
      q.x + ix * (q.halfDepth + l) - iy * side,
      q.y + iy * (q.halfDepth + l) + ix * side,
    ];
    for (const side of [1.4, -1.4, 0]) {
      const [x, y] = at(4, side);
      if (!net.clear(x, y)) continue;
      const facing = exact.atan2(iy, ix);
      put([at(5.6, side), at(6.2, side), at(5.6, 0)], [x, y], {
        x,
        y,
        z: net.ground(x, y),
        facing,
      });
      break;
    }
  }
}

/** The places of a room by its spots: where one stands, and the spot of who keeps it; where both
 * are one, who comes stands before the keeper. */
const INSIDE: readonly [PlaceKind, string, string | null][] = [
  ['bar', 'bar', 'keeper'],
  ['high seat', 'dais', 'high seat'],
  ['sparring floor', 'sparring floor', 'sparring floor'],
  ['racks', 'racks', 'racks'],
  ['practice post', 'practice post', null],
  ['notice board', 'notice board', null],
  ['kitchen', 'cook', 'cook'],
  ['healer', 'healer', 'healer'],
];

interface RoomPlace {
  kind: PlaceKind;
  spot: InteriorSpot;
  keeper: InteriorSpot | null;
  /** From the entry on, in the build frame. */
  way: V3[];
}

/** The ways of a room on its ground floor: a flood from the entry past everything that stands. */
export function roomWays(
  solids: readonly HouseSolid[],
  spots: readonly InteriorSpot[],
  room: { min: V3; max: V3 },
  /** Half the body's width with room to spare (m): a man's, or another's. */
  body: number = ROOM.body,
): { entry: V3; places: RoomPlace[] } {
  const entry = spots.find((s) => s.what === 'entry')!.at;
  const h = ROOM.cell;
  const nx = Math.ceil((room.max[0] - room.min[0]) / h) + 1;
  const nz = Math.ceil((room.max[2] - room.min[2]) / h) + 1;
  const cell = (p: V3): number =>
    Math.round((p[2] - room.min[2]) / h) * nx + Math.round((p[0] - room.min[0]) / h);
  const at = (k: number): [number, number] => [
    room.min[0] + (k % nx) * h,
    room.min[2] + Math.floor(k / nx) * h,
  ];
  /** The floor under a body's middle, and whether something meets the body on it. */
  const floors = new Float64Array(nx * nz).fill(NaN);
  const floor = (k: number): number => {
    if (!Number.isNaN(floors[k]!)) return floors[k]!;
    const [x, z] = at(k);
    let y = 0;
    for (const s of solids)
      if (s.top <= ROOM.step * 2 && s.top > y && overSolid(s, x, z, 1e-9)) y = s.top;
    const met = solids.some(
      (s) => s.top > y + ROOM.step && s.base < y + ROOM.head && overSolid(s, x, z, body),
    );
    return (floors[k] = met ? Infinity : y);
  };
  const from = new Int32Array(nx * nz).fill(-2);
  const start = cell(entry);
  from[start] = -1;
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q]!;
    const y = q ? floor(k) : 0;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const i = (k % nx) + di;
      const j = Math.floor(k / nx) + dj;
      const n = j * nx + i;
      if (i < 0 || j < 0 || i >= nx || j >= nz || from[n] !== -2) continue;
      if (Math.abs(floor(n) - y) > ROOM.step) continue;
      from[n] = k;
      queue.push(n);
    }
  }
  /** Whether a straight line between two cells stays on free floor. */
  const straight = (a: number, b: number): boolean => {
    const [ax, az] = at(a);
    const [bx, bz] = at(b);
    const n = Math.ceil((2 * exact.hypot(bx - ax, bz - az)) / h);
    let last = floor(a);
    for (let i = 1; i <= n; i++) {
      const y = floor(cell([ax + ((bx - ax) * i) / n, 0, az + ((bz - az) * i) / n]));
      if (Math.abs(y - last) > ROOM.step) return false;
      last = y;
    }
    return true;
  };
  const places: RoomPlace[] = [];
  for (const [kind, what, keeps] of INSIDE)
    for (const spot of spots) {
      if (spot.what !== what) continue;
      const keeper = keeps === what ? spot : (spots.find((s) => s.what === keeps) ?? null);
      const here = (
        keeps === what
          ? [1.4, 1.1, 1.8, 0.8]
          : body > ROOM.body
            ? [0, -0.3, -0.6, -0.9, -1.2, -1.5]
            : [0, -0.3, -0.6, -0.9]
      )
        .map((l): V3 => [
          spot.at[0] + l * spot.facing[0],
          spot.at[1],
          spot.at[2] + l * spot.facing[2],
        ])
        .find((p) => (from[cell(p)] ?? -2) !== -2);
      if (!here) continue;
      const look = spot.facing;
      const back: V3 = [-look[0], 0, -look[2]];
      const end = cell(here);
      const cells: number[] = [];
      for (let k = end; k >= 0; k = from[k]!) cells.push(k);
      cells.reverse();
      const way: V3[] = [];
      for (let i = 0; i < cells.length - 1;) {
        let j = cells.length - 1;
        while (j > i + 1 && !straight(cells[i]!, cells[j]!)) j--;
        const [x, z] = at(cells[j]!);
        way.push([x, floor(cells[j]!), z]);
        i = j;
      }
      const last: V3 = [here[0], floor(end), here[2]];
      if (way.length) way[way.length - 1] = last;
      else way.push(last);
      const stand = { ...spot, at: here, facing: keeps === what ? back : look };
      places.push({ kind, spot: stand, keeper, way });
    }
  return { entry: [entry[0], 0, entry[2]], places };
}
