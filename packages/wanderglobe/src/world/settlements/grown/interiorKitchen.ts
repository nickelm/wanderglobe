/**
 * The kitchen of an inn and of a guild hall (WP-2.252, D-1435): the end of the house behind the
 * bar, parted off by a wall one goes through beside the counter. A cooking hearth stands at the
 * end wall, a long table and shelves at the parting wall, and a back door leads to the yard; it is
 * shut. The straight build frame, as `interior.ts` has it.
 */
import type { Rng } from '../../../core/rng';
import type { Draft } from './composeDraft';
import { alongRun, facing, onRun } from './composeDraft';
import { steps } from './composeFeatures';
import { NEAR, type V3 } from './composeTypes';
import { clearOf, free, standing, type Walls } from './composeWalls';
import type { Rect } from './grammarMasses';
import type { Room } from './interior';
import { lantern, LINING, PARTING, roomOf } from './interiorHall';
import { turn } from './warp';

/**
 * The way through it, wide and high enough for a troll, from the front wall (m): beside the end of
 * an inn's counter; in a guild hall farther in, clear of the open leaf of the hall's own door.
 */
export const KITCHEN_WAY = {
  inn: { from: 0.06, to: 2.06 },
  guild: { from: 1.35, to: 3.35 },
  high: 3.3,
} as const;
/** How high the parting wall is where no gallery lies over it (m); the hall's roof goes on over it. */
const OPEN_TOP = 2.9;
/** Where the back door's middle may lie, from the parting wall: the first that is free (m). */
const BACK_DOOR = [1.35, 1.6, 1.85, 2.1];
/** The renderer lights a room by so many lights at most (`ROOM_LIGHTS`). */
const MOST_LIGHTS = 8;
/** The most a house's floor lies over the ground behind it for steps to lead down from it (m). */
const LOW = 1;

/**
 * Sets the back door on the long wall behind the kitchen, with its steps, and keeps the wall clear
 * where the door and the cooking hearth stand. Before anything else takes its place on the walls.
 */
export function backDoor(d: Draft, w: Walls): void {
  const { kitchen } = d.rule;
  if (!kitchen || !d.rule.interior || !w.door || !standing(d)) return;
  const { main } = d.shape;
  if (w.door.piece.mass !== main) return;
  const room = roomOf(d, w.door.anchor.at[0]);
  if (room.long === room.full) return;
  const end = room.way > 0 ? 'right' : 'left';
  const own = w.pieces.filter((p) => p.mass === main && p.story === 0);
  for (const p of own)
    if (p.run.side === end) {
      const mid = alongRun(p.run, (room.inner.z0 + room.inner.z1) / 2);
      p.taken.push([mid - 1.25, mid + 1.25]);
    }
  if (d.shape.drop > LOW) return;
  const { info } = d.part('door-plain');
  const half = info.size[0] / 2 + 0.1;
  const place = BACK_DOOR.map((k) => room.from + room.way * (room.long + PARTING + k))
    .flatMap((x) => own.map((p) => ({ x, p, s: alongRun(p.run, x) })))
    .find(({ p, s }) => p.run.side === 'back' && !p.blank && free(p, s - half, s + half));
  if (!place) return;
  const { x, p, s } = place;
  p.taken.push([s - half, s + half]);
  const r = d.rng.fork('back door');
  d.put('door-plain', onRun(p.run, s, 0, clearOf(d, p.level)), facing(p.run.out), [1, 1, 1], r, {
    about: [0, info.size[1] / 2, 0],
  });
  steps(d, p.run, s, 1.2, 0, -d.shape.drop);
  d.backDoor = { x, width: info.size[0] };
}

/** The parting wall, from the room's back wall to its front, and the way through it. */
function parting(room: Room, at: (s: number) => number, inner: Rect, s: number, top: number): void {
  const lined = room.d.rule.longFire !== undefined;
  const { z0, z1 } = inner;
  const way = KITCHEN_WAY[room.d.rule.interior === 'guild hall' ? 'guild' : 'inn'];
  const [a, b] = [z1 - way.to, z1 - way.from];
  const high = Math.min(top, KITCHEN_WAY.high);
  const slab = (za: number, zb: number, y0: number, y1: number, low: boolean) => {
    if (y1 - y0 < 0.02) return;
    room.box(
      'parting',
      lined || low ? 'board' : 'plaster',
      [at(s + (low ? 0 : 0.02)), y0, za],
      [at(s + PARTING - (low ? 0 : 0.02)), y1, zb],
      { shade: low ? 0.62 : 0.74, chamfer: 0, ...(lined ? { tint: LINING.wall } : {}) },
    );
  };
  const DADO = 1.05;
  slab(z0, a, 0, lined ? top : DADO, true);
  if (!lined) slab(z0, a, DADO, top, false);
  slab(a, b, high, top, false);
  slab(b, z1, 0, top, lined);
  const post = { shade: 0.75, chamfer: 0.03 };
  const [f0, f1] = [at(s - 0.04), at(s + PARTING + 0.04)];
  for (const z of [a, b])
    room.box('door post', 'post', [f0, 0, z - 0.08], [f1, high, z + 0.08], post);
  room.box('lintel', 'post', [f0, high - 0.16, a - 0.2], [f1, high, b + 0.1], post);
  const n = Math.max(2, Math.round((a - z0) / 2.2));
  for (let i = 1; i < n; i++) {
    const z = z0 + ((a - z0) * i) / n;
    room.box('post', 'post', [f0, 0, z - 0.08], [f1, top, z + 0.08], post);
  }
  if (top < OPEN_TOP + 0.01) room.box('rail', 'post', [f0, top, z0], [f1, top + 0.14, z1], post);
  room.solid('wall', 'block', [at(s), -0.5, z0], [at(s + PARTING), top, a]);
  room.solid('wall', 'block', [at(s), -0.5, b], [at(s + PARTING), top, z1]);
  if (top - high > 0.05) room.solid('lintel', 'block', [at(s), high, a], [at(s + PARTING), top, b]);
}

/** A cooking hearth, waist high, its wood under it; a hood leads the smoke up where it can. */
function cookingHearth(
  room: Room,
  at: (s: number) => number,
  end: number,
  z: number,
  over: number | null,
): void {
  // prettier-ignore
  const stone = { shade: 0.82, chamfer: 0.05 };
  const box = (
    what: string,
    slot: Parameters<Room['box']>[1],
    s0: number,
    s1: number,
    y0: number,
    y1: number,
    a: number,
    b: number,
    o: Parameters<Room['box']>[4] = stone,
  ) => room.box(what, slot, [at(end - s0), y0, z + a], [at(end - s1), y1, z + b], o);
  // Two cheeks and a slab, with split wood between them.
  for (const [a, b] of [
    [-1.1, -0.75],
    [0.75, 1.1],
  ] as const)
    box('hearth', 'stone', 0, 0.9, 0, 0.66, a, b);
  box('hearth back', 'stone', 0, 0.2, 0, 0.66, -0.75, 0.75, { shade: 0.3, chamfer: 0 });
  box('hearth top', 'stone', 0, 0.95, 0.66, 0.82, -1.15, 1.15);
  for (let i = 0; i < 8; i++)
    box(
      'firewood',
      'post',
      0.24,
      0.8 - 0.05 * (i % 3),
      0.02 + 0.17 * Math.floor(i / 4),
      0.17 + 0.17 * Math.floor(i / 4),
      -0.68 + 0.34 * (i % 4),
      -0.38 + 0.34 * (i % 4),
      { shade: 0.6 + 0.06 * (i % 3), chamfer: 0.05, lods: NEAR },
    );
  box('stove back', 'iron', 0, 0.05, 0.82, 1.75, -1, 1, { shade: 0.45, chamfer: 0 });
  box('coals', 'pane', 0.28, 0.72, 0.82, 0.9, -0.75, 0.05, {
    shade: 1.5,
    tint: '#FF9A3C',
    chamfer: 0.03,
  });
  for (const [k, dz] of [-0.5, -0.2].entries())
    room.box(
      'log',
      'post',
      [at(end - 0.26), 0.86, z + dz - 0.06],
      [at(end - 0.76), 0.98, z + dz + 0.06],
      { shade: 0.45, chamfer: 0.03, turn: turn(1, 0.3 - 0.5 * k) },
    );
  // A pot over the fire on a crane, another set aside, a pan on the slab.
  const iron = { shade: 0.85, chamfer: 0.07 };
  box('pot', 'iron', 0.33, 0.69, 1.12, 1.42, -0.53, -0.17, iron);
  box('chain', 'iron', 0.5, 0.52, 1.42, 1.86, -0.36, -0.34, { chamfer: 0 });
  box('crane', 'iron', 0.02, 0.56, 1.84, 1.88, -0.37, -0.33, { chamfer: 0 });
  box('pot', 'iron', 0.3, 0.62, 0.82, 1.06, 0.3, 0.62, iron);
  box('pan', 'iron', 0.62, 0.9, 0.82, 0.88, 0.72, 1, { shade: 0.9, chamfer: 0.02, lods: NEAR });
  if (over !== null) {
    box('hood beam', 'post', 0, 1.05, 1.95, 2.13, -1.2, 1.2, { shade: 0.9, chamfer: 0.04 });
    box('hood', 'plaster', 0, 0.9, 2.13, 2.7, -1.05, 1.05, { shade: 0.7, chamfer: 0.04 });
    if (over > 2.75) box('hood', 'plaster', 0, 0.65, 2.7, over, -0.75, 0.75, { shade: 0.66, chamfer: 0.04 }); // prettier-ignore
    room.solid('hood', 'block', [at(end), 1.95, z - 1.2], [at(end - 1.05), over, z + 1.2]);
  }
  room.solid(
    'cooking hearth',
    'block',
    [at(end), -0.5, z - 1.15],
    [at(end - 0.92), 0.82, z + 1.15],
  );
  room.lights.push({ at: [at(end - 1.15), 1.25, z - 0.3], kind: 'lamp', strength: 0.75 });
}

/** The back door seen from the kitchen: boards on two ledges, with a bar across. */
function innerDoor(room: Room, inner: Rect, x: number, width: number): void {
  const z = inner.z0;
  const w = width / 2;
  const o = { shade: 0.7, chamfer: 0.02 };
  for (const k of [-1, 1])
    room.box('door frame', 'post', [x + k * w, 0, z], [x + k * (w + 0.14), 2.1, z + 0.1], o);
  room.box('door frame', 'post', [x - w - 0.14, 2.1, z], [x + w + 0.14, 2.26, z + 0.1], o);
  for (let i = 0; i < 4; i++)
    room.box(
      'back door',
      'board',
      [x - w + (2 * w * i) / 4 + 0.005, 0.02, z],
      [x - w + (2 * w * (i + 1)) / 4 - 0.005, 2.1, z + 0.05],
      { shade: 0.6 + 0.07 * (i % 2), chamfer: 0 },
    );
  for (const y of [0.35, 1.7])
    room.box('ledge', 'post', [x - w + 0.03, y, z + 0.05], [x + w - 0.03, y + 0.13, z + 0.08], o);
  room.box('door bar', 'post', [x - w - 0.1, 1.05, z + 0.08], [x + w + 0.1, 1.16, z + 0.15], {
    shade: 0.95,
    chamfer: 0.02,
  });
}

/** Everything behind the parting wall, which stands `s` m along the room of `full` m. */
export function kitchen(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  s: number,
  full: number,
  /** Under a gallery, its beams' height (m). */
  under: number | null,
  r: Rng,
): void {
  const { z0, z1 } = inner;
  const zm = (z0 + z1) / 2;
  const top = under ?? OPEN_TOP;
  parting(room, at, inner, s, top);
  const k0 = s + PARTING;
  cookingHearth(room, at, full, zm, room.d.rule.longFire ? null : top);
  if (room.d.backDoor) innerDoor(room, inner, room.d.backDoor.x, room.d.backDoor.width);

  // The table along the parting wall, clear of the back door: bread, a board with a knife, roots.
  const [ta, tb] = [zm - 1.75, zm + 1.15];
  const wood = { shade: 0.95, chamfer: 0.03 };
  room.box('table', 'board', [at(k0 + 0.05), 0.82, ta], [at(k0 + 0.7), 0.92, tb], wood);
  room.solid('table', 'block', [at(k0), 0, ta], [at(k0 + 0.7), 0.92, tb]);
  for (const z of [ta + 0.12, tb - 0.12])
    for (const q of [0.12, 0.6])
      room.box(
        'leg',
        'post',
        [at(k0 + q - 0.05), 0, z - 0.05],
        [at(k0 + q + 0.05), 0.82, z + 0.05],
        {
          shade: 0.7,
          chamfer: 0,
        },
      );
  const on = (
    what: string,
    slot: Parameters<Room['box']>[1],
    q: number,
    z: number,
    half: V3,
    o: Parameters<Room['box']>[4],
  ) =>
    room.box(
      what,
      slot,
      [at(k0 + q - half[0]), 0.92, z - half[2]],
      [at(k0 + q + half[0]), 0.92 + 2 * half[1], z + half[2]],
      { lods: NEAR, ...o },
    );
  for (const [i, z] of [ta + 0.35, ta + 0.68].entries())
    on('loaf', 'canvas', 0.36 + 0.08 * i, z, [0.15, 0.065, 0.11], { tint: '#B07A3E', shade: 0.9, chamfer: 0.05 }); // prettier-ignore
  on('board', 'post', 0.5, zm - 0.3, [0.2, 0.015, 0.28], { shade: 1.05, chamfer: 0.01 });
  on('bowl', 'post', 0.32, zm + 0.3, [0.13, 0.05, 0.13], { shade: 0.9, chamfer: 0.04 });
  for (let i = 0; i < 4; i++)
    on('root', 'canvas', 0.42 + 0.1 * (i % 2), zm + 0.62 + 0.1 * i, [0.05, 0.04, 0.05], {
      tint: i % 2 ? '#C9742E' : '#A8B06A',
      shade: 0.9,
      chamfer: 0.03,
    });

  // Two shelves over it with bowls and jugs, and a pole with what hangs to dry.
  for (const y of [1.5, 1.95]) {
    room.box('shelf', 'board', [at(k0), y, ta], [at(k0 + 0.3), y + 0.05, tb], { shade: 0.75 });
    const n = 5 + r.int(2);
    for (let i = 0; i < n; i++) {
      const z = ta + 0.2 + ((tb - ta - 0.4) * (i + r.range(0.25, 0.75))) / n;
      const [w, h] = r.chance(0.5) ? [0.1, 0.09] : [0.075, r.range(0.16, 0.26)];
      room.box(
        'jug',
        r.chance(0.6) ? 'stone' : 'post',
        [at(k0 + 0.15 - w), y + 0.05, z - w],
        [at(k0 + 0.15 + w), y + 0.05 + h, z + w],
        { shade: 0.9, chamfer: 0.03, lods: NEAR },
      );
    }
  }
  const pole = k0 + 1.5;
  const high = 2.62;
  room.box('pole', 'post', [at(pole - 0.03), high, z0], [at(pole + 0.03), high + 0.06, z1 - 1.9], {
    shade: 0.8,
    chamfer: 0,
  });
  for (let i = 0; i < 6; i++) {
    const z = z0 + 1 + i * 0.62;
    if (z > z1 - 2.2) break;
    const ham = i % 3 === 1;
    const [w, h] = ham ? [0.1, 0.34] : [0.07, 0.26];
    room.box(
      ham ? 'ham' : 'herbs',
      'canvas',
      [at(pole - w), high - h - 0.06, z - w],
      [at(pole + w), high - 0.06, z + w],
      {
        tint: ham ? '#8C4A34' : i % 2 ? '#6E7A45' : '#B8925A',
        shade: 0.85,
        chamfer: 0.05,
        lods: NEAR,
      },
    );
    room.box('cord', 'canvas', [at(pole - 0.01), high - 0.07, z - 0.01], [at(pole + 0.01), high, z + 0.01], { chamfer: 0, lods: NEAR }); // prettier-ignore
  }

  // Stores in the corners at the end wall: barrels by the back wall, sacks by the front.
  for (const [i, z] of [z0 + 0.5, z0 + 1.35].entries()) {
    if (z + 0.5 > zm - 1.3) break;
    for (const [e, y0, y1] of [
      [0.36, 0, 0.95],
      [0.4, 0.2, 0.75],
    ] as const)
      room.box(
        'barrel',
        'board',
        [at(full - 0.5 - e), y0, z - e],
        [at(full - 0.5 + e), y1, z + e],
        {
          shade: 0.75 + 0.08 * i,
          chamfer: 0.14,
        },
      );
    room.solid('barrel', 'block', [at(full - 0.9), 0, z - 0.4], [at(full - 0.1), 0.95, z + 0.4]);
  }
  for (const [i, z] of [z1 - 0.45, z1 - 1.1].entries())
    room.box(
      'sack',
      'canvas',
      [at(full - 0.75), 0, z - 0.29],
      [at(full - 0.12), 0.72 - 0.14 * i, z + 0.29],
      { tint: '#B8A078', shade: 0.85 - 0.07 * i, chamfer: 0.16 },
    );
  room.solid('sack', 'block', [at(full - 0.75), 0, z1 - 1.39], [at(full - 0.12), 0.72, z1 - 0.16]);

  // A lantern by the way in, and the cook between the table and the fire.
  lantern(room, at(k0 + 1), 2.28, z1 - 0.26);
  // On an arm of iron from the wall.
  room.box(
    'bracket',
    'iron',
    [at(k0 + 1) - 0.02, 2.62, z1 - 0.28],
    [at(k0 + 1) + 0.02, 2.67, z1 + 0.02],
    { shade: 0.7, chamfer: 0 },
  );
  if (room.lights.length < MOST_LIGHTS)
    room.lights.push({ at: [at(k0 + 1), 2.3, z1 - 0.4], kind: 'lamp', strength: 0.45 });
  room.spots.push({
    what: 'cook',
    at: [at((k0 + 0.7 + full - 0.95) / 2), 0, zm - 0.35],
    facing: [0, 0, 1],
  });
}
