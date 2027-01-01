/**
 * The rooms of a longhouse one goes into (WP-2.250): walls of upright boards, windows that are
 * open holes with a bar or two, and a long hearth in the middle of the floor, under the openings
 * in the ridge. Two rows of posts part the room into the way round the fire and the places by the
 * walls, where benches run and the tables stand before them, so that whoever sits looks at the
 * fire. The straight build frame, as `interior.ts` has it; every ornament is made of plain shapes.
 */
import type { Rng } from '../../../core/rng';
import type { Draft } from './composeDraft';
import { NEAR } from './composeTypes';
import type { MainDoor } from './composeWalls';
import type { Rect } from './grammarMasses';
import type { Room } from './interior';
import { turn } from './warp';

/** Between a wall's outer face and the room (m). */
export const WALL = 0.32;
/** The thickness of the wall that parts the kitchen off (m). */
export const PARTING = 0.16;
/** The dais's height: one step a body takes (m), and how far it reaches from the end wall. */
export const DAIS = 0.3;
export const DAIS_DEPTH = 4.5;

/** Half the hearth's width with its curb, the curb's own width and height (m). */
const HALF = 0.62;
const CURB = [0.2, 0.2] as const;
/** The bench along a wall, and a table's middle and half its depth, from the wall (m). */
const BENCH = 0.55;
const TABLE = [1.06, 0.36] as const;
/** The posts' distance from the walls (m): in line with the tables' outer edge. */
const POSTS = 1.4;
/** Smoke-darkened boards of the walls, and the older, darker ones of the floor. */
const BOARDS = '#9A7248';
const FLOOR = '#6B4E36';

/** Where the room of a house lies: its inner walls, its hearth's end and the way from there. */
export function roomOf(d: Draft, doorX: number) {
  const g = d.shape.main.levels[0]!;
  const inner: Rect = {
    x0: g.x0 + WALL,
    x1: g.x1 - WALL,
    z0: g.z0 + WALL,
    z1: g.z1 - WALL,
  };
  // An inn's bar lies at the end farther from the door; in a guild hall one has the length of the
  // hall before one.
  const guild = d.rule.interior === 'guild hall';
  const way: 1 | -1 = inner.x1 - doorX >= doorX - inner.x0 !== guild ? 1 : -1;
  const full = inner.x1 - inner.x0;
  /** The hall's length up to its kitchen, if the door leaves room for one, and the whole house's. */
  const left = full - (d.rule.kitchen ?? 0) - PARTING;
  const doorAt = way > 0 ? doorX - inner.x0 : inner.x1 - doorX;
  const long = d.rule.kitchen && doorAt + 1.4 <= left ? left : full;
  return { inner, guild, way, from: way > 0 ? inner.x0 : inner.x1, long, full };
}

/** The long hearth's two ends along the room, from the end where the fire of others stands (m). */
export function longFire(d: Draft, room: ReturnType<typeof roomOf>): [number, number] | null {
  const rule = d.rule.longFire;
  if (!rule) return null;
  const [lo, hi] = rule;
  if (room.guild) return [DAIS_DEPTH + 1.25, DAIS_DEPTH + 1.25 + lo];
  // Midway between the end wall and the bar, with a way round both its ends.
  const free = room.long - 5.4 - 2.4;
  const half = Math.min(hi, free) / 2;
  const mid = 2.4 + free / 2;
  return [mid - half, mid + half];
}

/** The places over the hearth where the smoke goes out, along x (build frame). */
export function smokePlaces(d: Draft, doorX: number, n: number): number[] | null {
  if (!d.rule.interior || d.shape.main.ridge !== 'x') return null;
  const room = roomOf(d, doorX);
  const span = longFire(d, room);
  if (!span) return null;
  return Array.from(
    { length: n },
    (_, i) => room.from + room.way * (span[0] + ((span[1] - span[0]) * (i + 0.5)) / n),
  );
}

/** What the boards of the room's shell are tinted by, in place of lime. */
export const LINING = { wall: BOARDS, floor: FLOOR };

/**
 * The hearth: curbstones round a bed of ash, two or three fires on it, a pot on its iron beside
 * them, and the light they throw. A body goes round it.
 */
export function longHearth(
  room: Room,
  at: (s: number) => number,
  zm: number,
  [s0, s1]: [number, number],
  r: Rng,
): void {
  const stone = { shade: 0.8, chamfer: 0.05 };
  for (const side of [-1, 1]) {
    const n = Math.round((s1 - s0) / 0.62);
    for (let i = 0; i < n; i++) {
      const a = s0 + ((s1 - s0) * i) / n;
      const b = s0 + ((s1 - s0) * (i + 1)) / n;
      const h = CURB[1] + r.range(-0.03, 0.04);
      room.box(
        'curb',
        'stone',
        [at(a + 0.012), 0, zm + side * (HALF - CURB[0])],
        [at(b - 0.012), h, zm + side * HALF],
        { ...stone, shade: r.range(0.62, 0.86) },
      );
    }
  }
  for (const [a, b] of [
    [s0 - CURB[0], s0],
    [s1, s1 + CURB[0]],
  ] as const)
    for (const [z0, z1] of [
      [-HALF, -0.01],
      [0.01, HALF],
    ] as const)
      room.box('curb', 'stone', [at(a), 0, zm + z0], [at(b), CURB[1], zm + z1], {
        ...stone,
        shade: r.range(0.62, 0.86),
      });
  const bed = HALF - CURB[0];
  room.box('ash', 'stone', [at(s0), 0, zm - bed], [at(s1), 0.07, zm + bed], {
    shade: 0.32,
    chamfer: 0,
  });
  const long = s1 - s0;
  const fires = long > 3.6 ? 3 : 2;
  const step = long / fires;
  for (let i = 0; i < fires; i++) {
    const s = s0 + step * (i + 0.5);
    room.box('ember', 'pane', [at(s - 0.46), 0.05, zm - 0.24], [at(s + 0.46), 0.13, zm + 0.24], {
      shade: 1.6,
      tint: '#FF9A3C',
      chamfer: 0.04,
    });
    for (const [k, dz] of [-0.16, 0.02, 0.19].entries())
      room.box(
        'log',
        'post',
        [at(s - 0.5), 0.12 + 0.05 * (k % 2), zm + dz - 0.07],
        [at(s + 0.5), 0.26 + 0.05 * (k % 2), zm + dz + 0.07],
        { shade: 0.45, chamfer: 0.04, turn: turn(1, (k - 1) * 0.3 + r.range(-0.12, 0.12)) },
      );
  }
  pot(room, at(s0 + step * (fires - 1)), zm);
  room.solid(
    'hearth',
    'block',
    [at(s0 - CURB[0]), -0.5, zm - HALF],
    [at(s1 + CURB[0]), 0.7, zm + HALF],
  );
  // Two lights, so that the glow is as long as the hearth.
  for (const k of [0.24, 0.76])
    room.lights.push({ at: [at(s0 + long * k), 0.8, zm], kind: 'hearth', strength: 0.8 });
  room.fire = {
    at: [at((s0 + s1) / 2), 0.2, zm],
    along: [1, 0, 0],
    count: fires,
    apart: step,
  };
  room.spots.push({
    what: 'hearth',
    at: [at((s0 + s1) / 2), 0, zm - HALF - 0.95],
    facing: [0, 0, 1],
  });
}

/** An iron pot over the ash between two fires, on a chain from the roof. */
function pot(room: Room, x: number, zm: number): void {
  const iron = { shade: 0.8, chamfer: 0.09 };
  room.box('pot', 'iron', [x - 0.21, 0.42, zm - 0.21], [x + 0.21, 0.74, zm + 0.21], iron);
  room.box('pot', 'iron', [x - 0.24, 0.72, zm - 0.24], [x + 0.24, 0.78, zm + 0.24], {
    shade: 1,
    chamfer: 0.02,
  });
  for (const s of [-1, 1])
    room.box(
      'chain',
      'iron',
      [x + s * 0.2 - 0.012, 0.78, zm - 0.012],
      [x + s * 0.2 + 0.012, 1.15, zm + 0.012],
      {
        chamfer: 0,
      },
    );
  room.box('chain', 'iron', [x - 0.22, 1.13, zm - 0.015], [x + 0.22, 1.17, zm + 0.015], {
    chamfer: 0,
  });
  room.box(
    'chain',
    'iron',
    [x - 0.015, 1.17, zm - 0.015],
    [x + 0.015, roofOver(room, zm), zm + 0.015],
    {
      chamfer: 0,
    },
  );
}

/** The ceiling's height (m) over a line along the room. */
function roofOver(room: Room, z: number): number {
  let top = Infinity;
  const { gable } = room;
  if (!gable.length) return room.d.shape.main.eaves - 0.12;
  // Its upper edge: from the back wall's head over the flat to the front's.
  for (let i = 2; i < gable.length; i++) {
    const [a, b] = [gable[i]!, gable[i === gable.length - 1 ? i : i + 1]!];
    if (z >= Math.min(a[0], b[0]) && z <= Math.max(a[0], b[0]) && a[0] !== b[0])
      top = Math.min(top, a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0]));
  }
  return Number.isFinite(top) ? top : gable[2]![1];
}

/** Where the ceiling lets the smoke out: a boarded square, dark, over each fire's place. */
export function smokeHoles(room: Room, xs: readonly number[], zm: number): void {
  const y = roofOver(room, zm);
  for (const x of xs) {
    room.box('smoke hole', 'iron', [x - 0.4, y - 0.02, zm - 0.3], [x + 0.4, y, zm + 0.3], {
      shade: 0.12,
      chamfer: 0,
      tint: '#1A1512',
    });
    for (const s of [-1, 1]) {
      room.box(
        'smoke frame',
        'post',
        [x - 0.52, y - 0.1, zm + s * 0.36 - 0.06],
        [x + 0.52, y, zm + s * 0.36 + 0.06],
        { shade: 0.7, chamfer: 0.02 },
      );
      room.box(
        'smoke frame',
        'post',
        [x + s * 0.46 - 0.06, y - 0.1, zm - 0.3],
        [x + s * 0.46 + 0.06, y, zm + 0.3],
        { shade: 0.7, chamfer: 0.02 },
      );
    }
  }
}

/** How far apart the tie beams lie, as `posts` in interior.ts hangs them. */
const tiesOf = (inner: Rect): number[] => {
  const n = Math.max(2, Math.round((inner.x1 - inner.x0) / 3.2));
  return Array.from({ length: n - 1 }, (_, i) => inner.x0 + ((inner.x1 - inner.x0) * (i + 1)) / n);
};

/**
 * Two rows of posts under the tie beams, clear of the door's way and of `keep`; a lamp hangs from
 * every other one. Returns the posts' places along the room.
 */
export function aisles(
  room: Room,
  inner: Rect,
  door: MainDoor,
  keep: (x: number, back: boolean) => boolean,
): void {
  const { z0, z1 } = inner;
  const low = room.gable[0]?.[1] ?? room.d.shape.main.eaves - 0.12;
  const head = low - 0.34;
  const doorX = door.anchor.at[0];
  tiesOf(inner).forEach((x, i) => {
    for (const back of [true, false]) {
      const z = back ? z0 + POSTS : z1 - POSTS;
      if (!back && Math.abs(x - doorX) < door.width / 2 + 0.95) continue;
      if (!keep(x, back)) continue;
      room.box('roof post', 'post', [x - 0.13, 0, z - 0.13], [x + 0.13, head, z + 0.13], {
        shade: 0.8,
        chamfer: 0.045,
      });
      room.solid('post', 'block', [x - 0.13, 0, z - 0.13], [x + 0.13, head, z + 0.13]);
      // A foot, a collar and braces to the beam: the carpenter's own ornament.
      room.box('post foot', 'stone', [x - 0.19, 0, z - 0.19], [x + 0.19, 0.1, z + 0.19], {
        shade: 0.7,
        chamfer: 0.03,
      });
      for (const y of [head - 0.62, head - 0.5])
        room.box('collar', 'post', [x - 0.165, y, z - 0.165], [x + 0.165, y + 0.06, z + 0.165], {
          shade: 1,
          chamfer: 0.02,
        });
      for (const s of [-1, 1])
        room.boxes.push({
          what: 'brace',
          slot: 'post',
          at: [x, head - 0.2, z + s * 0.27],
          half: [0.055, 0.33, 0.05],
          turn: turn(0, s * 0.72),
          lods: NEAR,
          shade: 0.75,
          chamfer: 0,
        });
      if (i % 2 === (back ? 0 : 1)) lamp(room, x, head, z + (back ? 0.42 : -0.42));
    }
  });
}

/** A bowl of stone with a flame, on two cords from the beam. */
export function lamp(room: Room, x: number, beam: number, z: number, strength = 0.42): void {
  const y = beam - 0.85;
  room.box('lamp', 'stone', [x - 0.13, y, z - 0.13], [x + 0.13, y + 0.1, z + 0.13], {
    shade: 0.6,
    chamfer: 0.04,
  });
  for (const s of [-1, 1])
    room.box(
      'cord',
      'canvas',
      [x - 0.01, y + 0.08, z + s * 0.11 - 0.01],
      [x + 0.01, beam, z + s * 0.11 + 0.01],
      {
        shade: 0.5,
        chamfer: 0,
        lods: NEAR,
      },
    );
  room.box('flame', 'pane', [x - 0.03, y + 0.1, z - 0.03], [x + 0.03, y + 0.2, z + 0.03], {
    shade: 1.5,
    chamfer: 0,
  });
  room.lights.push({ at: [x, y + 0.2, z], kind: 'lamp', strength });
}

/** A lantern whose light stands at `y`, between an iron foot and cap; what holds it is the caller's. */
export function lantern(room: Room, x: number, y: number, z: number): void {
  room.box('lantern', 'pane', [x - 0.1, y + 0.02, z - 0.1], [x + 0.1, y + 0.29, z + 0.1], {
    shade: 1.5,
    chamfer: 0.03,
  });
  room.box('lantern foot', 'iron', [x - 0.12, y - 0.02, z - 0.12], [x + 0.12, y + 0.03, z + 0.12], {
    shade: 0.8,
    chamfer: 0,
  });
  room.box('lantern cap', 'iron', [x - 0.13, y + 0.28, z - 0.13], [x + 0.13, y + 0.36, z + 0.13], {
    shade: 0.85,
    chamfer: 0.03,
  });
}

/** A bench along a wall from `a` to `b` (build-frame x), with a seat every meter or so. */
export function wallBench(room: Room, inner: Rect, back: boolean, a: number, b: number): void {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  if (hi - lo < 1.1) return;
  const wall = back ? inner.z0 : inner.z1;
  const into = back ? 1 : -1;
  const edge = wall + into * BENCH;
  room.box('bench', 'board', [lo, 0.38, wall], [hi, 0.46, edge], { shade: 0.95, chamfer: 0.02 });
  room.box(
    'bench front',
    'board',
    [lo + 0.03, 0, edge - into * 0.1],
    [hi - 0.03, 0.38, edge - into * 0.05],
    {
      shade: 0.6,
      chamfer: 0,
    },
  );
  room.solid('bench', 'block', [lo, 0, wall], [hi, 0.46, edge]);
  const n = Math.max(1, Math.floor((hi - lo) / 2.6));
  for (let i = 0; i < n; i++)
    room.spots.push({
      what: 'seat',
      at: [lo + ((hi - lo) * (i + 0.5)) / n, 0.46, wall + into * 0.3],
      facing: [0, 0, into],
    });
}

/** The drinking hall of an inn: benches by both walls, and a table before them in every bay. */
export function longTables(
  room: Room,
  at: (s: number) => number,
  inner: Rect,
  door: MainDoor,
  bar: number,
  r: Rng,
): void {
  const doorX = door.anchor.at[0];
  const gap = door.width / 2 + 0.75;
  const [end, way] = [at(0), Math.sign(at(1) - at(0))];
  const last = at(bar - 1.9);
  wallBench(room, inner, true, end + way * 0.05, last);
  // On the front the door parts them.
  wallBench(room, inner, false, end + way * 0.05, way > 0 ? doorX - gap : doorX + gap);
  wallBench(room, inner, false, way > 0 ? doorX + gap : doorX - gap, last);
  const ties = [inner.x0, ...tiesOf(inner), inner.x1];
  for (let i = 0; i + 1 < ties.length; i++) {
    const [a, b] = [ties[i]!, ties[i + 1]!];
    const x = (a + b) / 2;
    if ((last - x) * way < 1) continue;
    for (const back of [true, false]) {
      if (!back && Math.abs(x - doorX) < gap + 1.05) continue;
      const wall = back ? inner.z0 : inner.z1;
      const into = back ? 1 : -1;
      table(room, x, wall + into * TABLE[0], Math.min(1.25, (b - a) / 2 - 0.32), r);
    }
  }
}

function table(room: Room, x: number, z: number, half: number, r: Rng): void {
  const y = 0.8;
  const deep = TABLE[1];
  room.box('table', 'board', [x - half, y - 0.08, z - deep], [x + half, y, z + deep], {
    shade: 1.05,
    chamfer: 0.03,
  });
  room.solid('table', 'block', [x - half, 0, z - deep], [x + half, y, z + deep]);
  for (const k of [-1, 1]) {
    const c = x + k * (half - 0.32);
    room.box(
      'trestle',
      'post',
      [c - 0.05, 0, z - deep * 0.75],
      [c + 0.05, y - 0.08, z + deep * 0.75],
      {
        shade: 0.7,
        chamfer: 0,
      },
    );
  }
  // Bowls, a cup and a loaf: wood, stone and bread.
  for (const k of [-1, 0, 1]) {
    const c = x + k * half * 0.6 + r.range(-0.1, 0.1);
    const q = z + r.range(-0.14, 0.14);
    const [w, h] = r.chance(0.5) ? [0.1, 0.07] : [0.05, 0.13];
    room.box('bowl', r.chance(0.5) ? 'post' : 'stone', [c - w, y, q - w], [c + w, y + h, q + w], {
      shade: 0.95,
      chamfer: 0.03,
      lods: NEAR,
    });
  }
}

/**
 * A woven band along the end wall, over the heads of those who sit: a ground color with two rows
 * of steps in another, a pattern made up for this world.
 */
export function band(
  room: Room,
  x: number,
  into: 1 | -1,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  [ground, figure]: [string, string],
): void {
  const flat = (w: number): number => x + into * w;
  const o = { chamfer: 0, shade: 0.8 };
  room.box('hanging', 'cloth', [flat(0.02), y0, z0], [flat(0.05), y1, z1], { ...o, tint: ground });
  room.box(
    'hanging rod',
    'post',
    [flat(0.01), y1 - 0.02, z0 - 0.1],
    [flat(0.09), y1 + 0.06, z1 + 0.1],
    o,
  );
  const n = Math.max(3, Math.round((z1 - z0) / 0.62));
  const step = (z1 - z0) / n;
  const h = y1 - y0;
  for (const y of [y0 + h * 0.06, y1 - h * 0.12])
    room.box('hanging', 'cloth', [flat(0.05), y, z0], [flat(0.056), y + h * 0.05, z1], {
      ...o,
      tint: figure,
    });
  for (let i = 0; i < n; i++) {
    const c = z0 + step * (i + 0.5);
    // Steps that go up and down by turns.
    const up = i % 2 === 0;
    for (const [k, w] of [0.62, 0.4, 0.18].entries()) {
      const a = up ? y0 + h * (0.17 + 0.17 * k) : y1 - h * (0.17 + 0.17 * (k + 1));
      room.box(
        'hanging',
        'cloth',
        [flat(0.05), a, c - w * step],
        [flat(0.056), a + h * 0.17, c + w * step],
        {
          ...o,
          tint: figure,
          lods: NEAR,
        },
      );
    }
  }
}
