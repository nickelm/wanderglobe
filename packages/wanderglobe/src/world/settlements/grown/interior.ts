/**
 * The rooms of the enterable houses (P-065, stage 4, and WP-2.207). The inn's common room: a hall
 * open to the roof, a hearth at one end, a bar under a gallery at the other, tables and benches,
 * and a stair along the back wall up to the gallery. The guild hall: a dais before the hearth with
 * the great chair, a sparring floor in the middle, racks and practice posts under the gallery.
 * A longhouse's rooms have a long hearth in the floor and tables along it (`interiorHall.ts`).
 * Built in code from plain chunky boxes tinted by the house's own slots,
 * inside the walls that `composeWalls.ts` put up; `solids` holds what a body meets, so that what
 * is seen and what is stood on come from the same numbers. The straight build frame, meters.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { toward } from './composeColors';
import { facing, onRun, runOf, type Draft, type Run } from './composeDraft';
import type { MainDoor } from './composeWalls';
import {
  BOTH,
  NEAR,
  type BoxPiece,
  type Face,
  type HouseSolid,
  type Interior,
  type PartPlacement,
  type V3,
} from './composeTypes';
import { rectOf, SIDES, type Rect, type Side } from './grammarMasses';
import type { Slot } from './stylePack';
import {
  aisles,
  band,
  DAIS,
  DAIS_DEPTH,
  LINING,
  longFire,
  longHearth,
  longTables,
  roomOf,
  smokeHoles,
  smokePlaces,
  WALL,
  lantern,
} from './interiorHall';
import { kitchen, KITCHEN_WAY } from './interiorKitchen';
import { turn, UPRIGHT, warpPoint, type Quat, type WarpParams } from './warp';

/** Stair: a riser at most, and a tread (m). */
const RISER = 0.19;
const TREAD = 0.29;
/** Wide enough for a troll, 1.55 m across. */
const STAIR = 1.75;
/** The stair's foot from the hearth's wall, and the treads a body mounts from the side too. */
const FOOT = 2.1;
const OPEN = 2;
/** The upper floor's slab and the beams under it (m). */
const SLAB = 0.22;
const BEAM = 0.07;
/** Headroom upstairs, under the flat of the ceiling (m). */
const HEAD = 3.5;

export class Room {
  readonly faces: Face[] = [];
  readonly boxes: BoxPiece[] = [];
  readonly solids: HouseSolid[] = [];
  readonly lights: Interior['lights'] = [];
  readonly spots: Interior['spots'] = [];
  readonly parts: PartPlacement[] = [];
  /** Where the long walls have windows: build-frame x from, to. */
  readonly lightsOn: { front: [number, number][]; back: [number, number][] } = {
    front: [],
    back: [],
  };

  /** The fires in its floor, in a longhouse. */
  fire: NonNullable<Interior['fire']> | null = null;

  /** The room's cross-section above its lowest wall head, as z and y: up one slope and down. */
  gable: [number, number][] = [];

  constructor(readonly d: Draft) {}

  face(points: V3[], slot: Slot, shade: number, o: Partial<Face> = {}): void {
    this.faces.push({ points: points.flat(), slot, shade, cut: 1.6, lods: BOTH, ...o });
  }

  /** A box from corner to corner. */
  box(
    what: string,
    slot: Slot,
    lo: V3,
    hi: V3,
    o: { shade?: number; tint?: string; chamfer?: number; turn?: Quat; lods?: number } = {},
  ): void {
    this.boxes.push({
      what,
      slot,
      at: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
      half: [Math.abs(hi[0] - lo[0]) / 2, Math.abs(hi[1] - lo[1]) / 2, Math.abs(hi[2] - lo[2]) / 2],
      turn: o.turn ?? UPRIGHT,
      lods: o.lods ?? BOTH,
      shade: o.shade ?? 0.8,
      chamfer: o.chamfer ?? 0.03,
      ...(o.tint ? { tint: o.tint } : {}),
    });
  }

  solid(what: string, cls: HouseSolid['cls'], lo: V3, hi: V3): void {
    this.solids.push({
      what,
      cls,
      x: (lo[0] + hi[0]) / 2,
      z: (lo[2] + hi[2]) / 2,
      halfX: Math.abs(hi[0] - lo[0]) / 2,
      halfZ: Math.abs(hi[2] - lo[2]) / 2,
      base: Math.min(lo[1], hi[1]),
      top: Math.max(lo[1], hi[1]),
    });
  }

  /** A kit part on the floor at (x, z), its front toward `out`; false where the kit has none. */
  part(id: string, x: number, y: number, z: number, out: V3, seed: Rng): boolean {
    const p = this.d.part(id);
    if (!p.real) return false;
    this.parts.push({
      part: p.id,
      cls: p.info.class,
      at: [x, y, z],
      turn: facing(out),
      scale: [1, 1, 1],
      seed: seed.nextUint32(),
      lods: BOTH,
    });
    // A quarter turn swaps the box's sides.
    const across = Math.abs(out[0]) > 0.5;
    for (const s of p.info.solids ?? []) {
      const [u, h, v] = s.at;
      const cx = x + (across ? out[0] * v : out[2] * u);
      const cz = z + (across ? -out[0] * u : out[2] * v);
      const [hx, hz] = across ? [s.half[2], s.half[0]] : [s.half[0], s.half[2]];
      this.solid(
        id,
        'block',
        [cx - hx, y + h - s.half[1], cz - hz],
        [cx + hx, y + h + s.half[1], cz + hz],
      );
    }
    return true;
  }

  /** A box that is also met. */
  piece(what: string, slot: Slot, lo: V3, hi: V3, o: Parameters<Room['box']>[4] = {}): void {
    this.box(what, slot, lo, hi, o);
    this.solid(what, 'block', lo, hi);
  }
}

/** Lays out the inside of the main mass behind its main door, or null where it is too small. */
export function composeInterior(d: Draft, door: MainDoor, warp: WarpParams): Interior | null {
  const { main } = d.shape;
  if (door.piece.mass !== main || door.piece.run.side !== 'front') return null;
  const ground = main.levels[0]!;
  const upper = rectOf(main);
  const r = d.rng.fork('interior');
  const room = new Room(d);
  const doorX = door.anchor.at[0];
  // An inn's gallery lies at the end farther from the door, the hearth at the other; in a guild
  // hall one comes in under the gallery's edge and has the length of the hall before one.
  const lies = roomOf(d, doorX);
  const { inner, guild, way: g, from: hearthX, long, full } = lies;
  const fire = longFire(d, lies);
  const second = main.levels[1];
  const risers = second ? Math.ceil(second.y0 / RISER) : 0;
  const run = risers * TREAD;
  const doorAt = Math.abs(doorX - hearthX);
  // Where the gallery begins, from the hearth's wall: past the door and past the stair's foot.
  const past = Math.max(doorAt + door.width / 2 + 0.45, run + FOOT);
  // A guild hall's gallery lies over its kitchen, however little of it is left before that.
  const edge = guild && long < full ? Math.max(run + FOOT, Math.min(past, long)) : past;
  const deep = guild && long < full ? (edge <= long ? full - edge : 0) : long - edge;
  const gallery = second !== undefined && deep >= 3 && inner.z1 - inner.z0 > 5;
  const at = (s: number) => hearthX + g * s;

  if (d.backDoor) {
    const half = d.backDoor.width / 2 + 0.2;
    room.lightsOn.back.push([d.backDoor.x - half, d.backDoor.x + half]);
  }
  windows(room, main.levels, inner);
  shell(room, door, inner, ground, upper);
  if (guild) {
    if (gallery) {
      stair(room, at, inner, edge, second.y0, risers);
      underStair(room, at, inner, edge, second.y0);
      landing(room, at, inner, edge, full, second.y0, r, 2);
    }
    const open = long * (fire ? 0.78 : 0.62);
    guildHall(room, at, inner, door, gallery ? edge : open, long, gallery ? run : 0, r, fire);
  } else if (fire) {
    const barFrom = long - Math.min(4.5, long * 0.35);
    const counter = Math.max(barFrom + 0.9, long - 2.4);
    longTables(room, at, inner, door, counter, r);
    aisles(room, inner, door, (x) => Math.abs(x - hearthX) < counter - 1.2);
    bar(room, at, inner, barFrom, long, r);
    const z = (inner.z0 + inner.z1) / 2;
    band(room, hearthX, g, z - 2.6, z + 2.6, 2.1, 3.1, ['#7E4038', '#C9A86A']);
  } else {
    hearth(room, at, inner, r);
    if (gallery) {
      stair(room, at, inner, edge, second.y0, risers);
      underStair(room, at, inner, edge, second.y0);
      landing(room, at, inner, edge, full, second.y0, r);
    }
    const barFrom = gallery ? edge : long - Math.min(4.5, long * 0.35);
    bar(room, at, inner, barFrom, long, r);
    tables(room, at, inner, doorAt, door.width, gallery ? edge : barFrom, long, r);
    lamps(room, at, inner, gallery ? edge : barFrom, long, gallery ? second.y0 : 0);
    hangings(room, at, inner);
  }
  if (fire) {
    const z = (inner.z0 + inner.z1) / 2;
    longHearth(room, at, z, fire, r);
    smokeHoles(room, smokePlaces(d, doorX, 2) ?? [], z);
  }
  if (long < full)
    kitchen(room, at, inner, long, full, gallery ? second.y0 - SLAB : null, r.fork('kitchen'));
  room.spots.push({ what: 'entry', at: [doorX, 0, inner.z1 - 0.9], facing: [0, 0, -1] });
  warm(room);
  return {
    faces: room.faces,
    boxes: room.boxes,
    parts: room.parts,
    lights: room.lights.map((l) => ({
      ...l,
      at: warpPoint(warp, l.at[0], l.at[1], l.at[2], [0, 0, 0]),
    })),
    ...(room.fire
      ? {
          fire: { ...room.fire, at: warpPoint(warp, ...room.fire.at, [0, 0, 0]) },
          unglazed: true as const,
        }
      : {}),
    rooms: [{ min: [inner.x0, 0, inner.z0], max: [inner.x1, ceilingOf(room), inner.z1] }],
    solids: room.solids,
    spots: room.spots,
  };
}

/** The ceiling's flat: high enough upstairs, under the thatch. */
function ceilingOf(room: Room): number {
  const { main } = room.d.shape;
  const second = main.levels[1];
  if (main.pitch < 0.05) return main.eaves - 0.12;
  const want = (second ? second.y0 : 0) + HEAD;
  return Math.min(main.top - 1.2, Math.max(want, main.eaves + 0.6));
}

/** Floor, inner wall faces with the door's opening, and a ceiling that follows the roof. */
function shell(room: Room, door: MainDoor, inner: Rect, ground: Rect, upper: Rect): void {
  const { d } = room;
  const { main, drop } = d.shape;
  const { x0, x1, z0, z1 } = inner;
  const dx = door.anchor.at[0];
  const w = door.width / 2;
  const h = door.height;
  /** Boards from the floor to the roof, in place of lime over a dado. */
  const lined = d.rule.longFire !== undefined;
  const upperWall = lined ? 'board' : 'plaster';
  const lining: Partial<Face> = lined ? { tint: LINING.wall } : {};
  // Broad boards on stone.
  room.face(
    [
      [x0, 0, z1],
      [x1, 0, z1],
      [x1, 0, z0],
      [x0, 0, z0],
    ],
    'board',
    0.62,
    lined ? { tint: LINING.floor } : {},
  );
  room.face(
    [
      [dx - w, 0.005, ground.z1 + 0.02],
      [dx + w, 0.005, ground.z1 + 0.02],
      [dx + w, 0.005, z1],
      [dx - w, 0.005, z1],
    ],
    'stone',
    0.75,
    { cut: 0 },
  );
  room.solid('floor', 'step', [ground.x0, -drop - 1, ground.z0], [ground.x1, 0, ground.z1]);

  const flat = ceilingOf(room);
  const tan = exact.tan(main.pitch);
  // The slope under the roof's plane: where it meets the inner wall face, and the flat.
  const head =
    main.pitch < 0.05
      ? flat
      : Math.min(flat, main.eaves + (WALL + (upper.z1 - ground.z1)) * tan - 0.2);
  const back = main.pitch < 0.05 ? flat : Math.min(flat, main.eaves + WALL * tan - 0.2);
  const zf = main.pitch < 0.05 ? z1 : z1 - (flat - head) / tan;
  const zb = main.pitch < 0.05 ? z0 : z0 + (flat - back) / tan;
  const DADO = 1.05;
  const wall = (
    side: Side,
    a: number,
    b: number,
    y0: number,
    y1: number,
    slot: Slot,
    shade: number,
  ) => {
    if (b - a < 0.01 || y1 - y0 < 0.01) return;
    const p: V3[] =
      side === 'front'
        ? [
            [b, y0, z1],
            [a, y0, z1],
            [a, y1, z1],
            [b, y1, z1],
          ]
        : side === 'back'
          ? [
              [a, y0, z0],
              [b, y0, z0],
              [b, y1, z0],
              [a, y1, z0],
            ]
          : side === 'left'
            ? [
                [x0, y0, b],
                [x0, y0, a],
                [x0, y1, a],
                [x0, y1, b],
              ]
            : [
                [x1, y0, a],
                [x1, y0, b],
                [x1, y1, b],
                [x1, y1, a],
              ];
    room.face(p, slot, shade, lining);
  };
  const dado = (side: Side, a: number, b: number, y1: number) => {
    if (lined) return wall(side, a, b, 0, y1, 'board', 0.74);
    wall(side, a, b, 0, DADO, 'board', 0.6);
    wall(side, a, b, DADO, y1, 'plaster', 0.72);
  };
  dado('back', x0, x1, back);
  dado('left', z0, z1, Math.min(head, back));
  dado('right', z0, z1, Math.min(head, back));
  dado('front', x0, dx - w, head);
  dado('front', dx + w, x1, head);
  wall('front', dx - w, dx + w, h, head, upperWall, 0.7);
  // The gable ends above the wall heads.
  const low = Math.min(head, back);
  if (flat - low > 0.05) {
    room.gable = [
      [z1, low],
      [z0, low],
      [z0, back],
      [zb, flat],
      [zf, flat],
      [z1, head],
    ];
    for (const x of [x0, x1]) {
      const p = room.gable.map(([z, y]): V3 => [x, y, z]);
      room.face(x === x0 ? p : p.reverse(), upperWall, 0.68, { cut: 0, ...lining });
    }
  }
  // The door's reveal through the wall's thickness.
  const zo = ground.z1 - (d.part('wall-open-bay').real ? 0.28 : 0);
  room.face(
    [
      [dx - w, 0, zo],
      [dx - w, 0, z1],
      [dx - w, h, z1],
      [dx - w, h, zo],
    ].reverse() as V3[],
    'post',
    0.6,
    { cut: 0, both: true },
  );
  room.face(
    [
      [dx + w, 0, z1],
      [dx + w, 0, zo],
      [dx + w, h, zo],
      [dx + w, h, z1],
    ].reverse() as V3[],
    'post',
    0.6,
    { cut: 0, both: true },
  );
  room.face(
    [
      [dx - w, h, zo],
      [dx - w, h, z1],
      [dx + w, h, z1],
      [dx + w, h, zo],
    ],
    'post',
    0.5,
    { cut: 0, both: true },
  );
  // The ceiling: boards along the room.
  if (zf < z1 - 0.01)
    room.face(
      [
        [x0, head, z1],
        [x0, flat, zf],
        [x1, flat, zf],
        [x1, head, z1],
      ],
      'board',
      0.5,
    );
  if (zb > z0 + 0.01)
    room.face(
      [
        [x0, flat, zb],
        [x0, back, z0],
        [x1, back, z0],
        [x1, flat, zb],
      ],
      'board',
      0.5,
    );
  room.face(
    [
      [x0, flat, zf],
      [x0, flat, zb],
      [x1, flat, zb],
      [x1, flat, zf],
    ],
    'board',
    0.46,
  );

  posts(room, inner, door, low);
  walls(room, door, ground, flat);
}

/** Middles of the wall between windows, corners first, no two closer than a couple of meters. */
function piers(taken: readonly [number, number][], x0: number, x1: number): number[] {
  const out = [x0 + 0.14, x1 - 0.14];
  let at = x0 + 0.3;
  for (const [a, b] of [...taken, [x1 - 0.3, x1] as const].sort((p, q) => p[0] - q[0])) {
    const n = Math.floor((a - at) / 2.6);
    if (a - at > 0.34)
      for (let i = 0; i <= n; i++) {
        const x = at + ((a - at) * (i + 0.5)) / (n + 1);
        if (out.every((o) => Math.abs(o - x) > 1.7)) out.push(x);
      }
    at = Math.max(at, b);
  }
  return out;
}

/** Posts against the walls, a girt at the upper floor's height, and tie beams over the hall. */
function posts(room: Room, inner: Rect, door: MainDoor, head: number): void {
  const { x0, x1, z0, z1 } = inner;
  const dx = door.anchor.at[0];
  const w = door.width / 2 + 0.3;
  const o = { shade: 0.7, chamfer: 0.03 };
  for (const x of piers([...room.lightsOn.front, [dx - w, dx + w]], x0, x1))
    room.box('post', 'post', [x - 0.13, 0, z1 - 0.11], [x + 0.13, head, z1], o);
  for (const x of piers(room.lightsOn.back, x0, x1))
    room.box('post', 'post', [x - 0.13, 0, z0], [x + 0.13, head, z0 + 0.1], o);
  const second = room.d.shape.main.levels[1];
  if (second) {
    const y = second.y0;
    for (const [a, b] of [
      [z0, z0 + 0.08],
      [z1 - 0.08, z1],
    ] as const)
      room.box('girt', 'post', [x0, y - 0.16, a], [x1, y + 0.1, b], { shade: 0.75, chamfer: 0 });
  }
  const n = Math.max(2, Math.round((x1 - x0) / 3.2));
  for (let i = 1; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    room.box('tie beam', 'post', [x - 0.15, head - 0.34, z0], [x + 0.15, head, z1], {
      shade: 0.62,
      chamfer: 0.05,
    });
  }
}

/** The walls as a body meets them, with the door's gap, and the roof over the ceiling. */
function walls(room: Room, door: MainDoor, g: Rect, flat: number): void {
  const { main, drop } = room.d.shape;
  const y0 = -drop - 1;
  const y1 = main.eaves;
  const dx = door.anchor.at[0];
  const w = door.width / 2;
  room.solid('wall', 'block', [g.x0, y0, g.z0], [g.x1, y1, g.z0 + WALL]);
  room.solid('wall', 'block', [g.x0, y0, g.z0], [g.x0 + WALL, y1, g.z1]);
  room.solid('wall', 'block', [g.x1 - WALL, y0, g.z0], [g.x1, y1, g.z1]);
  room.solid('wall', 'block', [g.x0, y0, g.z1 - WALL], [dx - w, y1, g.z1]);
  room.solid('wall', 'block', [dx + w, y0, g.z1 - WALL], [g.x1, y1, g.z1]);
  room.solid('lintel', 'block', [dx - w, door.height, g.z1 - WALL], [dx + w, y1, g.z1]);
  room.solid('roof', 'block', [g.x0, flat, g.z0], [g.x1, Math.max(flat + 0.3, main.top), g.z1]);
}

/** The great hearth against the end wall, its breast narrowing up into the roof. */
function hearth(room: Room, at: (s: number) => number, inner: Rect, r: Rng, base = 0): void {
  const z = (inner.z0 + inner.z1) / 2 + r.range(0, 0.5);
  const flat = ceilingOf(room);
  const w = 1.45;
  const o = { shade: 0.85, chamfer: 0.06 };
  const slab = (
    what: string,
    slot: Slot,
    s0: number,
    s1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    p = o,
  ) => room.box(what, slot, [at(s0), base + y0, z + z0], [at(s1), base + y1, z + z1], p);
  slab('hearthstone', 'stone', 0, 1.75, 0, 0.1, -w - 0.15, w + 0.15);
  slab('jamb', 'stone', 0, 1.05, 0.1, 1.55, -w, -w + 0.5);
  slab('jamb', 'stone', 0, 1.05, 0.1, 1.55, w - 0.5, w);
  slab('mantel', 'post', 0, 1.2, 1.55, 1.9, -w - 0.12, w + 0.12, { shade: 0.95, chamfer: 0.05 });
  slab('breast', 'stone', 0, 0.95, 1.9, 2.75, -w + 0.1, w - 0.1);
  slab('breast', 'stone', 0, 0.8, 2.75, 3.6, -w + 0.35, w - 0.35);
  slab('breast', 'stone', 0, 0.65, 3.6, flat - base, -w + 0.6, w - 0.6);
  // The fire: a sooty back, logs, and embers.
  slab('fireback', 'iron', 0, 0.06, 0.1, 1.55, -w + 0.5, w - 0.5, { shade: 0.5, chamfer: 0 });
  for (const [k, dz] of [-0.35, 0.05, 0.4].entries())
    room.box(
      'log',
      'post',
      [at(0.35), base + 0.12, z + dz - 0.1],
      [at(0.95), base + 0.32, z + dz + 0.1],
      {
        shade: 0.5,
        turn: turn(1, 0.25 - k * 0.22),
      },
    );
  room.box('ember', 'pane', [at(0.3), base + 0.1, z - 0.5], [at(0.9), base + 0.2, z + 0.5], {
    shade: 1.6,
    tint: '#FF9A3C',
    chamfer: 0.04,
  });
  room.solid(
    'hearthstone',
    'step',
    [at(0), -0.5, z - w - 0.15],
    [at(1.75), base + 0.1, z + w + 0.15],
  );
  room.solid('hearth', 'block', [at(0), -0.5, z - w], [at(1.05), base + 1.9, z + w]);
  room.solid('breast', 'block', [at(0), base + 1.9, z - w + 0.1], [at(0.95), flat, z + w - 0.1]);
  room.lights.push({ at: [at(1.1), base + 0.75, z], kind: 'hearth', strength: 1 });
  room.spots.push({
    what: 'hearth',
    at: [at(2.4), base, z],
    facing: [Math.sign(at(0) - at(1)), 0, 0],
  });
}

/** A closed stair along the back wall, up to the gallery's edge. */
function stair(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  edge: number,
  top: number,
  n: number,
): void {
  const z0 = inner.z0;
  const z1 = inner.z0 + STAIR;
  for (let i = 0; i < n; i++) {
    const s0 = edge - (n - i) * TREAD;
    const s1 = s0 + TREAD;
    const y = ((i + 1) * top) / n;
    // The last riser is the gallery's own edge.
    if (i === n - 1) {
      room.solid('stair', 'step', [at(s0), -0.4, z0], [at(s1 + 0.02), y, z1]);
      room.box('stair', 'board', [at(s0), y - 0.24, z0], [at(s1), y, z1 + 0.02], {
        shade: 0.85,
        chamfer: 0.02,
      });
      continue;
    }
    room.solid('stair', 'step', [at(s0), -0.4, z0], [at(s1), y, z1]);
    room.box('tread', 'board', [at(s0 - 0.03), y - 0.09, z0], [at(s1), y, z1 + 0.03], {
      shade: 0.9,
      chamfer: 0.02,
    });
    room.box('riser', 'post', [at(s0), Math.max(0, y - 0.5), z0], [at(s1), y - 0.09, z1 - 0.03], {
      shade: 0.62,
      chamfer: 0,
    });
  }
  // Boards close the stair's side; a newel and a rail lead up.
  const foot = edge - n * TREAD;
  const first = foot + OPEN * TREAD;
  const low = (OPEN * top) / n;
  const side: V3[] = [
    [at(foot), 0, z1 - 0.02],
    [at(edge), 0, z1 - 0.02],
    [at(edge), top - 0.2, z1 - 0.02],
  ];
  room.face(at(1) > at(0) ? side : side.reverse(), 'board', 0.66, { cut: 0 });
  room.piece(
    'newel',
    'post',
    [at(first - 0.02), 0, z1 - 0.04],
    [at(first + 0.16), low + 1.25, z1 + 0.14],
    {
      shade: 0.85,
    },
  );
  const run = edge - first;
  const long = exact.hypot(run, top - low);
  const lean = exact.atan2(top - low, run) * (at(1) > at(0) ? 1 : -1);
  room.boxes.push({
    what: 'rail',
    slot: 'post',
    at: [at(first + run / 2), (low + top) / 2 + 1.05, z1 + 0.05],
    half: [long / 2, 0.06, 0.055],
    turn: turn(2, lean),
    lods: BOTH,
    shade: 0.9,
    chamfer: 0.02,
  });
  for (let i = OPEN + 1; i < n; i += 3) {
    const s = foot + (i + 0.5) * TREAD;
    const y = ((i + 1) * top) / n;
    room.box(
      'baluster',
      'post',
      [at(s - 0.04), y - 0.1, z1 + 0.01],
      [at(s + 0.04), y + 0.98, z1 + 0.09],
      { shade: 0.8, chamfer: 0, lods: NEAR },
    );
  }
  // The rail stops a body from stepping off the high half sideways.
  for (let i = Math.ceil(n / 3); i < n; i += 3) {
    const s0 = foot + i * TREAD;
    const s1 = Math.min(edge, s0 + 3 * TREAD);
    const y = (Math.min(n, i + 3) * top) / n;
    room.solid('rail', 'block', [at(s0), y - 0.55, z1], [at(s1), y + 0.95, z1 + 0.1]);
  }
}

/**
 * The stair's high end, toward the space under the gallery: upright boards from the floor to the
 * gallery's edge, and a low door in them to the stores behind. It all lies within the last step's
 * solid, which fills the stair down to the floor, so what is seen is where a body stops.
 */
function underStair(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  edge: number,
  top: number,
): void {
  const z0 = inner.z0;
  const z1 = inner.z0 + STAIR;
  const head = top - SLAB - BEAM;
  const [back, face] = [edge - 0.09, edge - 0.035];
  room.box('stair boards', 'board', [at(back), 0, z0], [at(face), head, z1], {
    shade: 0.66,
    chamfer: 0,
  });
  // Battens over the joints, and a corner post where the side's boards meet these.
  const post = { shade: 0.8, chamfer: 0.015 };
  for (const [a, b] of [
    [z0, z0 + 0.1],
    [z1 - 0.12, z1 + 0.02],
  ] as const)
    room.box('stair post', 'post', [at(back), 0, a], [at(edge + 0.015), head, b], post);
  room.box('stair rail', 'post', [at(back), 2.02, z0], [at(edge + 0.01), 2.14, z1], post);
  // The door: a man stoops through it.
  const [d0, d1] = [z0 + 0.42, z0 + 1.32];
  room.box('stair door', 'paint', [at(back), 0.05, d0], [at(edge), 1.78, d1], {
    shade: 0.85,
    chamfer: 0.02,
  });
  for (const [a, b, lo, hi] of [
    [d0 - 0.09, d0, 0, 1.87],
    [d1, d1 + 0.09, 0, 1.87],
    [d0, d1, 1.78, 1.87],
  ] as const)
    room.box('door frame', 'post', [at(back), lo, a], [at(edge + 0.015), hi, b], post);
  for (const y of [0.36, 1.4])
    room.box('strap', 'iron', [at(face), y, d0], [at(edge + 0.012), y + 0.06, d0 + 0.62], {
      shade: 0.9,
      chamfer: 0,
    });
  room.box('latch', 'iron', [at(face), 0.92, d1 - 0.16], [at(edge + 0.018), 1.06, d1 - 0.09], {
    shade: 1.1,
    chamfer: 0,
  });
}

/** The gallery: its floor, the rail toward the hall, and the closed doors of the guest rooms. */
function landing(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  edge: number,
  long: number,
  y: number,
  r: Rng,
  rooms = 0,
): void {
  const { z0, z1 } = inner;
  room.box('gallery', 'board', [at(edge), y - SLAB, z0], [at(long), y, z1], {
    shade: 0.62,
    chamfer: 0,
  });
  room.solid('gallery', 'step', [at(edge), y - SLAB - BEAM, z0], [at(long), y, z1]);
  room.box(
    'girt',
    'post',
    [at(edge - 0.02), y - SLAB - BEAM, z0],
    [at(edge + 0.24), y + 0.03, z1],
    { shade: 0.9 },
  );
  const joists = Math.max(2, Math.round((z1 - z0) / 1.1));
  for (let i = 0; i < joists; i++) {
    const z = z0 + ((i + 0.5) * (z1 - z0)) / joists;
    room.box(
      'joist',
      'post',
      [at(edge + 0.2), y - SLAB - BEAM, z - 0.09],
      [at(long), y - SLAB, z + 0.09],
      { shade: 0.6, chamfer: 0 },
    );
  }
  // Two posts carry the edge; a guild hall's leave the way in free, and an inn's the bar.
  for (const t of rooms
    ? room.d.rule.kitchen
      ? [0.02, 0.4]
      : [0.2, 0.55]
    : room.d.rule.kitchen
      ? [0.43, 0.98]
      : [0.36, 0.72]) {
    const z = z0 + STAIR + (z1 - z0 - STAIR) * t;
    room.piece('post', 'post', [at(edge), 0, z - 0.14], [at(edge + 0.28), y - SLAB, z + 0.14], {
      shade: 0.85,
      chamfer: 0.05,
    });
  }
  const from = z0 + STAIR + 0.06;
  room.box('rail', 'post', [at(edge + 0.02), y + 0.98, from], [at(edge + 0.18), y + 1.1, z1], {
    shade: 0.95,
  });
  room.solid('rail', 'block', [at(edge + 0.02), y, from], [at(edge + 0.18), y + 1.1, z1]);
  const n = Math.round((z1 - from) / 0.34);
  for (let i = 0; i <= n; i++) {
    const z = from + 0.06 + ((z1 - from - 0.12) * i) / n;
    room.box(
      'baluster',
      'board',
      [at(edge + 0.05), y, z - 0.055],
      [at(edge + 0.15), y + 0.98, z + 0.055],
      { shade: 0.85, chamfer: 0, lods: i % 4 === 0 ? BOTH : NEAR },
    );
  }
  const depth = Math.min(2.8, (long - edge) * 0.6);
  const flat = ceilingOf(room);
  const x = at(edge + depth);
  const x2 = at(edge + depth + 0.16);
  // Under the slopes it narrows as the gable ends do.
  const top = Math.max(y + 0.1, room.gable[0]?.[1] ?? flat);
  room.box('partition', 'plaster', [x, y, z0], [x2, top, z1], { shade: 0.7, chamfer: 0 });
  if (room.gable.length)
    room.face(
      room.gable.map(([z, h]): V3 => [x, Math.max(h, top), z]),
      'plaster',
      0.7,
      { cut: 0, both: true },
    );
  room.solid('partition', 'block', [x, y, z0], [x2, flat, z1]);
  const doors = rooms || (z1 - z0 > 7 ? 3 : 2);
  const near = at(edge + depth - 0.05);
  for (let i = 0; i < doors; i++) {
    const z = z0 + ((i + 0.5) * (z1 - z0)) / doors + r.range(-0.15, 0.15);
    room.box('door frame', 'post', [near, y, z - 0.62], [x, y + 2.25, z + 0.62], { shade: 0.85 });
    room.box(
      'door',
      'paint',
      [at(edge + depth - 0.09), y + 0.02, z - 0.46],
      [near, y + 2.05, z + 0.46],
      { shade: 0.85 },
    );
  }
  room.lights.push({
    at: [at(edge + depth - 0.5), y + 2.3, (z0 + z1) / 2],
    kind: 'lamp',
    strength: 0.5,
  });
  room.spots.push({
    what: 'landing',
    at: [at(edge + depth * 0.5), y, (z0 + z1) / 2],
    facing: [Math.sign(at(0) - at(1)), 0, 0],
  });
}

/** The bar: a counter across the room's end, the keeper's place, shelves and barrels behind. */
function bar(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  from: number,
  long: number,
  r: Rng,
): void {
  const { z0, z1 } = inner;
  const s = Math.max(from + 0.9, long - (room.d.rule.kitchen ? 2.4 : 2.7));
  const a = z0 + 0.05;
  // The way past it leads into the kitchen, where there is one.
  const b = z1 - (room.d.rule.kitchen ? KITCHEN_WAY.inn.to + 0.12 : 1.5);
  room.piece('counter', 'board', [at(s), 0, a], [at(s + 0.6), 1.02, b], {
    shade: 0.8,
    chamfer: 0.03,
  });
  room.box('counter top', 'post', [at(s - 0.1), 1.02, a - 0.04], [at(s + 0.7), 1.14, b + 0.1], {
    shade: 1.05,
    chamfer: 0.04,
  });
  const panels = Math.max(2, Math.round((b - a) / 1.1));
  for (let i = 0; i < panels; i++) {
    const c = a + ((i + 0.5) * (b - a)) / panels;
    room.box('panel', 'post', [at(s - 0.035), 0.16, c - 0.05], [at(s), 0.96, c + 0.05], {
      shade: 0.8,
      chamfer: 0,
      lods: NEAR,
    });
  }
  // Barrels on a rack and shelves with jugs against the end wall.
  const back = long;
  for (const y of [1.25, 1.8, 2.35]) {
    room.box('shelf', 'board', [at(back - 0.34), y, z0 + 0.5], [at(back), y + 0.07, z0 + 3.6], {
      shade: 0.7,
    });
    const n = 5 + r.int(3);
    for (let i = 0; i < n; i++) {
      const z = z0 + 0.7 + (2.7 * (i + r.range(0.2, 0.8))) / n;
      const h = r.range(0.16, 0.3);
      const w = r.range(0.07, 0.11);
      room.box(
        'jug',
        r.chance(0.5) ? 'stone' : 'canvas',
        [at(back - 0.17 - w), y + 0.07, z - w],
        [at(back - 0.17 + w), y + 0.07 + h, z + w],
        { shade: 0.9, chamfer: 0.03, lods: NEAR },
      );
    }
  }
  for (let i = 0; i < 2; i++) {
    const z = z0 + 4.4 + i * 1.05;
    if (z + 0.5 > b) break;
    for (const k of [0, 1])
      room.box(
        'barrel',
        'board',
        [at(back - 1), 0.25 + k * 0.05, z - 0.42 + k * 0.1],
        [at(back - 0.1), 1.1 - k * 0.05 + k * 0.1, z + 0.42 - k * 0.1],
        { shade: 0.75, chamfer: 0.2 },
      );
    room.solid('barrel', 'block', [at(back - 1), 0, z - 0.45], [at(back), 1.15, z + 0.45]);
  }
  const mid = (a + b) / 2;
  const face = Math.sign(at(0) - at(1));
  room.spots.push({ what: 'bar', at: [at(s - 0.6), 0, mid], facing: [-face, 0, 0] });
  room.spots.push({ what: 'keeper', at: [at(s + 1.1), 0, mid], facing: [face, 0, 0] });
  // Stools before it.
  const stools = Math.floor((b - a - 1.6) / 1.1);
  for (let i = 0; i < stools; i++) {
    const z = a + 1.6 + (i + 0.5) * 1.1;
    // Room for a troll between them.
    if (Math.abs(z - mid) < 1.05 || (room.d.rule.kitchen && z > mid)) continue;
    room.piece('stool', 'post', [at(s - 0.72), 0, z - 0.19], [at(s - 0.34), 0.62, z + 0.19], {
      shade: 0.85,
      chamfer: 0.06,
    });
  }
}

/** Tables with benches where no way runs: from the door inward, to the stair and to the bar. */
function tables(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  doorAt: number,
  doorWidth: number,
  edge: number,
  long: number,
  r: Rng,
): void {
  const { z0, z1 } = inner;
  const table = (s: number, z: number, halfS: number, halfZ: number) => {
    const y = 0.82;
    room.box('table', 'board', [at(s - halfS), y - 0.1, z - halfZ], [at(s + halfS), y, z + halfZ], {
      shade: 1,
      chamfer: 0.03,
    });
    room.solid('table', 'block', [at(s - halfS), 0, z - halfZ], [at(s + halfS), y, z + halfZ]);
    for (const k of [-1, 1])
      room.box(
        'trestle',
        'post',
        [at(s + k * (halfS - 0.35) - 0.09), 0, z - halfZ * 0.6],
        [at(s + k * (halfS - 0.35) + 0.09), y - 0.1, z + halfZ * 0.6],
        { shade: 0.7 },
      );
    for (const k of [-1, 1]) {
      const c = z + k * (halfZ + 0.32);
      room.piece(
        'bench',
        'board',
        [at(s - halfS), 0.38, c - 0.17],
        [at(s + halfS), 0.48, c + 0.17],
        { shade: 0.9 },
      );
      for (const q of [-1, 1])
        room.box(
          'leg',
          'post',
          [at(s + q * (halfS - 0.25) - 0.06), 0, c - 0.13],
          [at(s + q * (halfS - 0.25) + 0.06), 0.38, c + 0.13],
          { shade: 0.65, chamfer: 0 },
        );
      room.spots.push({ what: 'seat', at: [at(s), 0.48, c], facing: [0, 0, -k] });
    }
    // Something on it: a mug, a loaf, a candle.
    room.box(
      'mug',
      'canvas',
      [at(s - halfS * 0.4) - 0.06, y, z - 0.18],
      [at(s - halfS * 0.4) + 0.06, y + 0.15, z - 0.06],
      { shade: 0.9, chamfer: 0.02, lods: NEAR },
    );
    room.box(
      'candle',
      'pane',
      [at(s) - 0.035, y, z - 0.035],
      [at(s) + 0.035, y + 0.16, z + 0.035],
      { shade: 1.4, chamfer: 0, lods: NEAR },
    );
    room.lights.push({ at: [at(s), y + 0.25, z], kind: 'lamp', strength: 0.25 });
  };
  const deep = z1 - z0;
  // By the front wall, between the hearth and the door.
  const left = doorAt - doorWidth / 2 - 0.9;
  if (left > 3.2) table((1.5 + left) / 2, z1 - 1.15, Math.min(1.35, (left - 1.7) / 2), 0.42);
  // Before the fire, clear of the stair's foot.
  if (left > 4.6 && deep > 6.5)
    table(
      (2.6 + left) / 2 + 0.1,
      z1 - 3.75 + r.range(-0.1, 0.1),
      Math.min(1.2, (left - 2.6) / 2),
      0.42,
    );
  // Past the door, by the window under the gallery.
  const s = Math.max(doorAt + doorWidth / 2 + 1.5, edge + 0.4);
  // Where a kitchen lies behind the bar, the way to it stays free before the counter's end.
  const till = long - (room.d.rule.kitchen ? 4.6 : 2.5);
  if (till - s > 0.7 && !room.d.rule.kitchen)
    table((s + till) / 2, z1 - 1.05, Math.min(1, (till - 0.1 - s) / 2 + 0.2), 0.38);
  else if (till - s > 1.4) table((s + till) / 2, z1 - 1.05, Math.min(1, (till - s) / 2), 0.38);
}

/** A ring of candles over the hall and lanterns on the walls. */
function lamps(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  edge: number,
  long: number,
  gallery: number,
): void {
  const z = (inner.z0 + inner.z1) / 2 + 0.6;
  const s = Math.max(2.6, edge * 0.5);
  const flat = ceilingOf(room);
  const y = Math.min(flat - 1, 3.9);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const c = exact.cos(a) * 0.85;
    const q = exact.sin(a) * 0.85;
    room.boxes.push({
      what: 'ring',
      slot: 'post',
      at: [at(s) + c, y, z + q],
      half: [0.36, 0.07, 0.06],
      turn: turn(1, Math.PI / 2 - a),
      lods: BOTH,
      shade: 0.9,
      chamfer: 0.02,
    });
    room.box(
      'candle',
      'pane',
      [at(s) + c - 0.05, y + 0.07, z + q - 0.05],
      [at(s) + c + 0.05, y + 0.27, z + q + 0.05],
      { shade: 1.5, chamfer: 0, lods: i % 2 ? NEAR : BOTH },
    );
  }
  room.box('rope', 'canvas', [at(s) - 0.03, y, z - 0.03], [at(s) + 0.03, flat, z + 0.03], {
    shade: 0.5,
    chamfer: 0,
  });
  room.lights.push({ at: [at(s), y + 0.2, z], kind: 'lamp', strength: 0.9 });
  const low = gallery > 0 ? gallery - SLAB - 0.55 : 2.6;
  const x = at((edge + long) / 2);
  lantern(room, x, low, z);
  // On a chain from the boards of the gallery, or from the ceiling.
  const over = gallery > 0 ? gallery - SLAB : flat;
  room.box('chain', 'iron', [x - 0.015, low + 0.36, z - 0.015], [x + 0.015, over, z + 0.015], {
    shade: 0.7,
    chamfer: 0,
  });
  room.lights.push({ at: [at((edge + long) / 2), low + 0.1, z], kind: 'lamp', strength: 0.7 });
}

/**
 * The guild hall: whoever leads the place sits on a dais with the fire behind, learners spar on a
 * straw floor before it, and the racks, the practice posts and the trainer's place lie under the
 * gallery. `edge` is where the gallery begins, `run` the stair's length before it.
 */
function guildHall(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  door: MainDoor,
  edge: number,
  long: number,
  run: number,
  r: Rng,
  fire: readonly [number, number] | null,
): void {
  const { z0, z1 } = inner;
  const zm = (z0 + z1) / 2;
  /** Along the room from the hearth, and back. */
  const away: V3 = [Math.sign(at(1) - at(0)), 0, 0];
  const home: V3 = [-away[0], 0, 0];
  if (!fire) hearth(room, at, inner, r, DAIS);

  // The dais: boards behind a heavy beam.
  room.box('dais', 'board', [at(0), 0, z0], [at(DAIS_DEPTH - 0.12), DAIS, z1], {
    shade: 0.72,
    chamfer: 0,
  });
  room.box('sill', 'post', [at(DAIS_DEPTH - 0.16), 0, z0], [at(DAIS_DEPTH), DAIS + 0.015, z1], {
    shade: 0.95,
    chamfer: 0.03,
  });
  room.solid('dais', 'step', [at(0), -0.5, z0], [at(DAIS_DEPTH), DAIS, z1]);
  const chair = 2.55;
  room.part('great-chair', at(chair), DAIS, zm, away, r);
  room.spots.push({ what: 'high seat', at: [at(chair + 0.05), DAIS + 0.55, zm], facing: away });
  // A table beside the chair for the rolls and the strongbox, and a bench on its other side.
  const tz = zm - 2.5;
  room.piece(
    'table',
    'board',
    [at(2.1), DAIS + 0.72, tz - 0.45],
    [at(3.9), DAIS + 0.82, tz + 0.45],
    {
      shade: 1,
    },
  );
  room.solid('table', 'block', [at(2.1), DAIS, tz - 0.45], [at(3.9), DAIS + 0.82, tz + 0.45]);
  for (const s of [2.4, 3.6])
    room.box(
      'trestle',
      'post',
      [at(s - 0.08), DAIS, tz - 0.3],
      [at(s + 0.08), DAIS + 0.72, tz + 0.3],
      {
        shade: 0.7,
      },
    );
  for (const [k, s] of [2.45, 2.8, 3.05].entries())
    room.box(
      'roll',
      'canvas',
      [at(s - 0.05), DAIS + 0.82, tz - 0.25 + 0.1 * k],
      [at(s + 0.05), DAIS + 0.9, tz + 0.15 + 0.05 * k],
      { shade: 1, chamfer: 0.03, lods: NEAR },
    );
  room.box(
    'strongbox',
    'iron',
    [at(3.35), DAIS + 0.82, tz - 0.2],
    [at(3.75), DAIS + 1.06, tz + 0.1],
    {
      shade: 1.1,
      chamfer: 0.03,
    },
  );
  room.spots.push({ what: 'dais', at: [at(DAIS_DEPTH + 1), 0, zm], facing: home });

  // The sparring floor: canvas over straw, framed flush with the boards, clear of the stair.
  const near = fire ? fire[1] + 1.5 : DAIS_DEPTH + 1.5;
  const doorS = Math.abs(door.anchor.at[0] - at(0));
  // Before a kitchen the posts have to stand between the floor and the door.
  const cooked = room.d.rule.kitchen !== undefined && !fire;
  const wide = cooked ? Math.max(4.8, Math.min(6.4, doorS - door.width / 2 - near - 2.45)) : 6.4;
  const far = Math.min(near + wide, edge - 0.9);
  // Among posts it lies between their rows.
  const back = fire ? z0 + 1.8 : run > 0 && far > edge - run - 0.7 ? z0 + STAIR + 1 : z0 + 0.9;
  const front = z1 - (fire ? 1.8 : 1.15);
  const c: V3 = [at((near + far) / 2), 0, (back + front) / 2];
  room.box('mat', 'canvas', [at(near), 0, back], [at(far), 0.035, front], {
    shade: 0.72,
    chamfer: 0,
    tint: '#B49A6A',
  });
  const frame = { shade: 0.8, chamfer: 0.015 };
  for (const z of [back, front])
    room.box(
      'frame',
      'post',
      [at(near - 0.09), 0, z - 0.09],
      [at(far + 0.09), 0.05, z + 0.09],
      frame,
    );
  for (const s of [near, far])
    room.box('frame', 'post', [at(s - 0.09), 0, back], [at(s + 0.09), 0.05, front], frame);
  // The ring on it, a rope laid in a circle.
  const ring = Math.min(far - near, front - back) / 2 - 0.45;
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    room.boxes.push({
      what: 'rope',
      slot: 'cloth',
      at: [c[0] + exact.cos(a) * ring, 0.05, c[2] + exact.sin(a) * ring],
      half: [ring * 0.2, 0.025, 0.05],
      turn: turn(1, Math.PI / 2 - a),
      lods: BOTH,
      shade: 0.8,
      chamfer: 0,
      tint: '#7C3E32',
    });
  }
  room.spots.push({ what: 'sparring floor', at: c, facing: [0, 0, 1] });

  // Under the gallery: racks along the end wall, posts to strike at, the trainer beside them.
  const cook = room.d.rule.kitchen !== undefined;
  // Close together where the way past them leads into the kitchen.
  const racks = z1 - z0 <= 6.5 ? [zm - 0.8] : cook ? [zm - 2.45, zm - 0.45] : [zm - 2.3, zm + 0.2];
  for (const z of racks) room.part('weapon-rack', at(long - 0.35), 0, z, home, r);
  room.part('armor-stand', at(long - 0.7), 0, cook ? z1 - 0.6 : z1 - 1.5, home, r);
  const deep = long - edge;
  // Between the floor and the door where there is room, else under the gallery.
  const open = doorS - door.width / 2 - far > 2.4;
  const posts = fire
    ? [zm - 1.3, zm + 1.3]
    : cooked
      ? doorS - door.width / 2 - far > 3.7
        ? [zm + 0.1, zm + 2.1]
        : [zm + 0.1]
      : open
        ? [zm + 0.1, zm + 2.2]
        : deep > 5.5
          ? [zm - 2.2, zm + 1.6]
          : [];
  const ps = cooked ? far + 0.8 : open || fire ? far + 1.3 : edge + deep * 0.42;
  for (const z of posts) {
    room.part('practice-post', at(ps), 0, z, home, r);
    room.spots.push({ what: 'practice post', at: [at(ps - 1.3), 0, z], facing: away });
  }
  room.spots.push({
    what: 'racks',
    at: [at(long - 1.9), 0, cook ? zm - 1.2 : zm - 0.3],
    facing: home,
  });

  // Benches along the front wall for those who watch, and the board beside the door.
  const dx = door.anchor.at[0];
  const w = door.width / 2 + 0.7;
  const bench = (a: number, b: number) => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    if (hi - lo < 1.2) return;
    room.piece('bench', 'board', [lo, 0.38, z1 - 0.55], [hi, 0.48, z1 - 0.15], { shade: 0.9 });
    room.solid('bench', 'block', [lo, 0, z1 - 0.55], [hi, 0.48, z1 - 0.15]);
    for (const x of [lo + 0.25, hi - 0.25])
      room.box('leg', 'post', [x - 0.06, 0, z1 - 0.5], [x + 0.06, 0.38, z1 - 0.2], {
        shade: 0.65,
        chamfer: 0,
      });
    room.spots.push({ what: 'seat', at: [(lo + hi) / 2, 0.48, z1 - 0.35], facing: [0, 0, -1] });
  };
  // The board on the door's far side, or on the near one where the kitchen's way in lies there.
  bench(at(DAIS_DEPTH + 0.5), dx - away[0] * (cook ? w + 1.7 : w));
  const board = dx + (cook ? -1 : 1) * away[0] * (w + 0.75);
  if (room.part('notice-board', board, 0, z1 - 0.32, [0, 0, -1], r))
    room.spots.push({ what: 'notice board', at: [board, 0, z1 - 1.5], facing: [0, 0, 1] });

  if (fire) {
    aisles(room, inner, door, (x) => {
      const s = Math.abs(x - at(0));
      return s > DAIS_DEPTH + 0.4 && s < long - 2;
    });
    for (const k of [-1, 1])
      band(room, at(0), away[0] > 0 ? 1 : -1, zm + k * 2.5 - 1.3, zm + k * 2.5 + 1.3, 1.7, 3.2, [
        k < 0 ? '#4F6570' : '#7E4038',
        '#C9A86A',
      ]);
    return;
  }
  // Light: a ring of candles over the floor, lanterns under the gallery.
  lamps(room, at, inner, edge, long, run > 0 ? room.d.shape.main.levels[1]!.y0 : 0);
  // Long cloths on the end wall on both sides of the fire, and down the back wall.
  const cloth = (lo: V3, hi: V3, tint: string) =>
    room.box('hanging', 'cloth', lo, hi, { shade: 0.75, tint, chamfer: 0 });
  for (const k of [-1, 1]) {
    const z = zm + k * 2.9;
    cloth([at(0.02), 1.6, z - 0.55], [at(0.08), 4.4, z + 0.55], k < 0 ? '#5F7480' : '#8C4636');
    room.box('hanging', 'post', [at(0.02), 4.38, z - 0.65], [at(0.12), 4.48, z + 0.65], {
      chamfer: 0,
    });
  }
}

/** A rug before the fire and cloths on the end wall beside the chimney's breast. */
function hangings(room: Room, at: (s: number) => number, inner: Rect): void {
  const z = (inner.z0 + inner.z1) / 2 + 0.25;
  room.box('rug', 'cloth', [at(1.9), 0, z - 1.1], [at(3.5), 0.03, z + 1.1], {
    shade: 0.7,
    tint: '#7E4038',
    chamfer: 0,
  });
  for (const [k, tint] of [
    [-1, '#5F7480'],
    [1, '#A85A42'],
  ] as const) {
    const c = z + k * 2.35;
    if (c + 0.5 > inner.z1 - 0.2 || c - 0.5 < inner.z0 + STAIR + 0.1) continue;
    room.box('hanging', 'cloth', [at(0.02), 2, c - 0.5], [at(0.08), 3.9, c + 0.5], {
      shade: 0.75,
      tint,
      chamfer: 0,
    });
    room.box('hanging', 'post', [at(0.02), 3.88, c - 0.6], [at(0.12), 3.98, c + 0.6], {
      chamfer: 0,
    });
  }
}

/** Indoors the wood is honey, not weathered silver, and the lime is warm from years of smoke. */
function warm(room: Room): void {
  const { colors } = room.d;
  const tints: Partial<Record<Slot, string>> = {
    board: toward(colors.board, '#94683E', 0.75),
    plaster: toward(colors.plaster, '#DDBE8C', 0.55),
    post: toward(colors.post, '#5E3F26', 0.5),
  };
  for (const p of [...room.faces, ...room.boxes])
    if (!p.tint && tints[p.slot]) p.tint = tints[p.slot];
}

/** The panes of the outer windows, seen from inside. */
function windows(room: Room, levels: readonly Rect[], inner: Rect): void {
  const { d } = room;
  const g = levels[0]!;
  const runs = new Map<Side, Run>(SIDES.map((s) => [s, runOf(inner, s)]));
  const flat = ceilingOf(room);
  for (const p of d.parts) {
    const part = d.part(p.part);
    if (part.slot !== 'pane' || p.at[1] < 0) continue;
    const side = SIDES.find((s) => {
      const c =
        s === 'front'
          ? p.at[2] - g.z1
          : s === 'back'
            ? g.z0 - p.at[2]
            : s === 'right'
              ? p.at[0] - g.x1
              : g.x0 - p.at[0];
      const along =
        s === 'front' || s === 'back'
          ? p.at[0] > inner.x0 && p.at[0] < inner.x1
          : p.at[2] > inner.z0 && p.at[2] < inner.z1;
      return along && Math.abs(c) < 0.5;
    });
    if (!side) continue;
    const w = (part.info.size[0] * p.scale[0]) / 2;
    const h = part.info.size[1] * p.scale[1];
    if (p.at[1] + h > flat - 0.1) continue;
    if (side === 'front' || side === 'back')
      room.lightsOn[side].push([p.at[0] - w - 0.05, p.at[0] + w + 0.05]);
    const run = runs.get(side)!;
    const s = run.ax[0] !== 0 ? (p.at[0] - run.x) * run.ax[0] : (p.at[2] - run.z) * run.ax[2];
    // A runs's face looks out of the house; the room sees it from behind.
    const a = onRun(run, s + w * 0.9, p.at[1] + 0.05, -0.02);
    const b = onRun(run, s - w * 0.9, p.at[1] + h - 0.02, -0.02);
    room.face([a, [b[0], a[1], b[2]], b, [a[0], b[1], a[2]]], 'pane', 1.15, { cut: 0 });
    const lo = onRun(run, s - w, p.at[1], 0);
    const hi = onRun(run, s + w, p.at[1], -0.07);
    const bar_ = (y0: number, y1: number) =>
      room.box('casing', 'post', [lo[0], y0, lo[2]], [hi[0], y1, hi[2]], {
        shade: 0.75,
        chamfer: 0,
      });
    // Hide stretched over two bars, where there is no glass.
    if (d.rule.longFire)
      for (const k of [-1, 1]) {
        const c = onRun(run, s + (k * w) / 3 - 0.03, p.at[1], -0.02);
        const e = onRun(run, s + (k * w) / 3 + 0.03, p.at[1], -0.07);
        room.box('window bar', 'post', c, [e[0], p.at[1] + h, e[2]], { shade: 0.85, chamfer: 0 });
      }
    bar_(p.at[1] - 0.06, p.at[1] + 0.05);
    bar_(p.at[1] + h - 0.03, p.at[1] + h + 0.08);
  }
}
