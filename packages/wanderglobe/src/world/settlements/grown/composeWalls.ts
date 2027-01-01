/**
 * Walls, stone bases and openings of a composed house (P-065, stage 4). Each story of each mass
 * is tiled by stretched bays, corner to corner; doors and windows are proud frames set over the
 * bays, one interval of the wall each, so that no two can meet.
 */
import type { Rng } from '../../../core/rng';
import { NEAR, skirtOf, type DoorAnchor, type Tints, type V3 } from './composeTypes';
import { toward } from './composeColors';
import {
  alongRun,
  baysOf,
  facing,
  onRun,
  OUT,
  runOf,
  type Bay,
  type Draft,
  type Run,
} from './composeDraft';
import { byreSide, entryDepth, headroom } from './composeHearth';
import { bareCorner, bareStretches } from './grammarCourts';
import { massesOf, rectOf, SIDES, type Level, type Mass, type Side } from './grammarMasses';
import { layMassive } from './composeMassive';
import type { Slot } from './stylePack';
import { quatOfAxes, UPRIGHT, type Quat } from './warp';

/** A piece of wall on one story, with the stretches of it that are taken. */
export interface WallPiece {
  run: Run;
  mass: Mass;
  level: Level;
  /** 0 is the ground floor. */
  story: number;
  bays: Bay[];
  taken: [number, number][];
  /** No opening at all: a party wall. */
  blank: boolean;
  /** Whole bays of a massive wall that hold an opening, by their middle along the run. */
  holes: { s: number; width: number; part: string; index: number }[];
  /** The bays a massive wall was laid in, and the part in each. */
  laid?: (Bay & { index: number })[];
  /** It looks on its house's own court. */
  inner: boolean;
}

/** The main door as it stands on its wall. */
export interface MainDoor {
  piece: WallPiece;
  s: number;
  width: number;
  height: number;
  anchor: DoorAnchor;
}

export interface Walls {
  pieces: WallPiece[];
  door: MainDoor | null;
}

export const free = (p: WallPiece, a: number, b: number): boolean =>
  a >= 0.1 && b <= p.run.length - 0.1 && p.taken.every(([c, d]) => b <= c || a >= d);

/** Whether the house still has its roof and whole walls. */
export const standing = (d: Draft): boolean =>
  d.house.state !== 'burnt' && d.house.state !== 'ruined';

/** The walls of blocks that lean on each other, between the rounded corners that stand free. */
function massivePieces(d: Draft): WallPiece[] {
  const r = d.rng.fork('bays');
  const all = massesOf(d.shape);
  const c = d.pack.massive!.corner;
  const out: WallPiece[] = [];
  for (const mass of all)
    mass.levels.forEach((level, story) => {
      const y = level.y0 + 0.1;
      for (const side of SIDES)
        for (const [lo, hi] of bareStretches(all, mass, side, y)) {
          const alongX = side === 'front' || side === 'back';
          const other = side === 'front' || side === 'right' ? 1 : -1;
          const round = (end: number) =>
            alongX ? bareCorner(all, mass, end, other, y) : bareCorner(all, mass, other, end, y);
          const [a, b] = alongX ? [level.x0, level.x1] : [level.z0, level.z1];
          const from = lo < a + 0.01 && round(-1) ? lo + c : lo;
          const to = hi > b - 0.01 && round(1) ? hi - c : hi;
          const run = runOf(level, side, from, to);
          if (run.length < 0.05) continue;
          const mid = onRun(run, run.length / 2, 0, 0.3);
          const q = d.shape.court;
          out.push({
            run,
            mass,
            level,
            story,
            bays: baysOf(run.length, d.bay, r.chance(0.5)),
            taken: [],
            blank: mass.sides[side] === 'party',
            holes: [],
            inner: !!q && mid[0] > q.x0 && mid[0] < q.x1 && mid[2] > q.z0 && mid[2] < q.z1,
          });
        }
    });
  return out;
}

/** Every free stretch of wall of the house, story by story. */
function piecesOf(d: Draft): WallPiece[] {
  if (d.pack.massive) return massivePieces(d);
  const { main, wing } = d.shape;
  const r = d.rng.fork('bays');
  const out: WallPiece[] = [];
  const add = (mass: Mass, level: Level, story: number, run: Run) => {
    if (run.length < 0.05) return;
    out.push({
      run,
      mass,
      level,
      story,
      bays: baysOf(run.length, d.bay, r.chance(0.5)),
      taken: [],
      blank: mass.sides[run.side] === 'party',
      holes: [],
      inner: false,
    });
  };
  for (const mass of wing ? [main, wing] : [main])
    mass.levels.forEach((level, story) => {
      for (const side of SIDES) {
        if (mass.sides[side] !== 'joined') add(mass, level, story, runOf(level, side));
        else if (mass === main && wing) {
          // What the wing does not cover of the wall it leaves from.
          const w = wing.levels[Math.min(story, wing.levels.length - 1)]!;
          const alongX = side === 'front' || side === 'back';
          const [lo, hi] = alongX ? [w.x0, w.x1] : [w.z0, w.z1];
          add(mass, level, story, runOf(level, side, -Infinity, lo));
          add(mass, level, story, runOf(level, side, hi, Infinity));
        }
      }
    });
  return out;
}

/** Marks what a round bay and a lean-to cover, so that no window opens behind them. */
function block(d: Draft, pieces: WallPiece[]): void {
  const { bay, leanTo, main } = d.shape;
  for (const p of pieces) {
    if (p.mass !== main) continue;
    if (bay && p.run.side === bay.side && p.level.y0 < bay.height + 3) {
      const c = alongRun(p.run, p.run.ax[0] !== 0 ? bay.x : bay.z);
      p.taken.push([c - bay.radius - 0.35, c + bay.radius + 0.35]);
    }
    if (leanTo && p.run.side === leanTo.side && p.story === 0)
      p.taken.push([leanTo.from - 0.3, leanTo.to + 0.3]);
  }
}

/** The slot a kind of wall is painted by. */
const WALL_SLOT: Record<Level['kind'], Slot> = {
  board: 'board',
  plaster: 'plaster',
  wattle: 'plaster',
  log: 'board',
  stone: 'stone',
  mud: 'plaster',
  brick: 'plaster',
  mat: 'plaster',
  split: 'shingle',
  plank: 'board',
  panel: 'plaster',
};

export const slotOf = (kind: Level['kind']): Slot => WALL_SLOT[kind];

export const WALL_PART: Record<Level['kind'], string> = {
  board: 'wall-board-bay',
  plaster: 'wall-plaster-bay',
  wattle: 'wall-wattle-bay',
  log: 'wall-log-bay',
  stone: 'wall-stone-bay',
  mud: 'wall-mud-bay',
  brick: 'wall-mud-bay',
  mat: 'wall-mat-bay',
  split: 'wall-split-bay',
  plank: 'wall-plank-bay',
  panel: 'wall-panel-bay',
};

/** The part that fills a bay, and the width it was made for. */
function wallPart(d: Draft, level: Level, story: number, half: boolean): string {
  if (half) {
    const own = WALL_PART[level.kind].replace('-bay', '-half');
    if (d.part(own).real) return own;
    if (level.kind === 'board' && d.part('wall-half-bay').real) return 'wall-half-bay';
  }
  if (story > 0 && level.kind === 'plaster' && d.part('wall-upper-bay').real)
    return 'wall-upper-bay';
  return WALL_PART[level.kind];
}

/** How far a door or a window stands out so that no stone of its wall comes through the leaf. */
export const clearOf = (d: Draft, wall: string | Level): number =>
  Math.max(
    0,
    d.part(typeof wall === 'string' ? wall : wallPart(d, wall, 0, false)).info.max[2] - 0.065,
  );

/** How high a wall still stands at a bay, 0..1, in a house that fire or time has opened. */
export function remains(d: Draft, story: number, r: Rng): number {
  if (standing(d)) return 1;
  if (story > 0) return 0;
  if (d.house.state === 'burnt') return r.range(0.18, 0.62);
  return r.chance(0.25) ? r.range(0.05, 0.15) : r.range(0.25, 0.85);
}

/** Repairs and new wood on one bay. */
function bayTint(d: Draft, r: Rng): Tints | undefined {
  const mended = r.chance(0.3);
  const t = r.range(0.2, 0.5);
  if (d.house.state === 'patched' && mended)
    return {
      board: toward(d.colors.board, '#B08A5A', t),
      plaster: toward(d.colors.plaster, '#EADDC2', t),
    };
  return undefined;
}

/** Breaks a bay off at a slant and gives what stands the thickness a whole wall hides. */
export function broken(d: Draft, p: WallPiece, b: Bay, share: number, r: Rng): number[] {
  const { run, level } = p;
  const top = level.y0 + level.h * share;
  const slant = r.range(-0.3, 0.3);
  // n runs up and a little along the wall.
  const l = Math.sqrt(1 + slant * slant);
  const n: V3 = [(-slant * run.ax[0]) / l, 1 / l, (-slant * run.ax[2]) / l];
  const c = onRun(run, b.at, top);
  const clip = d.clip(n, n[0] * c[0] + n[1] * c[1] + n[2] * c[2]);
  const [s0, s1] = [b.at - b.width / 2, b.at + b.width / 2];
  const h0 = Math.max(0.05, top - (slant * b.width) / 2 - 0.03);
  const h1 = Math.max(0.05, top + (slant * b.width) / 2 - 0.03);
  const thick = d.pack.massive ? 0.45 : 0.24;
  const q = (s: number, y: number, off: number) => onRun(run, s, y, off);
  const slot = slotOf(level.kind);
  const o = { cut: 0, shade: 0.75 };
  const y = level.y0;
  d.face(
    [...q(s1, y, -thick), ...q(s0, y, -thick), ...q(s0, h0, -thick), ...q(s1, h1, -thick)],
    slot,
    o,
  );
  d.face([...q(s0, h0, 0), ...q(s1, h1, 0), ...q(s1, h1, -thick), ...q(s0, h0, -thick)], slot, o);
  d.face([...q(s0, y, -thick), ...q(s0, y, 0), ...q(s0, h0, 0), ...q(s0, h0, -thick)], slot, o);
  d.face([...q(s1, y, 0), ...q(s1, y, -thick), ...q(s1, h1, -thick), ...q(s1, h1, 0)], slot, o);
  return [clip];
}

function wallBays(d: Draft, pieces: WallPiece[], door: MainDoor | null): void {
  const r = d.rng.fork('wall parts');
  const tints = d.rng.fork('wall tints');
  for (const p of pieces) {
    const open = door?.piece === p && door.anchor.open;
    const bays = open ? openBays(d, p, door) : p.bays;
    for (const b of bays) {
      const share = remains(d, p.story, r);
      const tint = bayTint(d, tints);
      if (share <= 0) continue;
      const clip = share < 1 ? broken(d, p, b, share, r) : [];
      d.onWall(
        wallPart(d, p.level, p.story, b.half),
        p.run,
        b.at,
        p.level.y0,
        { width: b.width, height: p.level.h },
        r,
        { clip, ...(tint ? { tint } : {}) },
      );
    }
  }
}

/** The bays of the wall with a door one can walk through: a bay with a true opening, and the rest. */
function openBays(d: Draft, p: WallPiece, door: MainDoor): Bay[] {
  const r = d.rng.fork('open bay');
  const part = d.part('wall-open-bay');
  const y = p.level.y0;
  const h = p.level.h;
  const room = 2 * Math.min(door.s, p.run.length - door.s);
  const width = Math.min(room, part.real ? part.info.size[0] : door.width + 0.6);
  const left = door.s - width / 2;
  if (part.real) d.onWall('wall-open-bay', p.run, door.s, y, { width, height: h }, r);
  else {
    // Two jambs and the wall over the opening.
    const jamb = (width - door.width) / 2;
    const slab = (s: number, w: number, y0: number, y1: number) =>
      d.box('wall', slotOf(p.level.kind), onRun(p.run, s, (y0 + y1) / 2, -0.11), [
        Math.abs(p.run.ax[0]) * (w / 2) + Math.abs(p.run.out[0]) * 0.11,
        (y1 - y0) / 2,
        Math.abs(p.run.ax[2]) * (w / 2) + Math.abs(p.run.out[2]) * 0.11,
      ]);
    slab(left + jamb / 2, jamb, y, y + h);
    slab(left + width - jamb / 2, jamb, y, y + h);
    slab(door.s, door.width, y + door.height, y + h);
  }
  return [
    ...baysOf(left, d.bay, false),
    ...baysOf(p.run.length - left - width, d.bay, true).map((b) => ({
      ...b,
      at: b.at + left + width,
    })),
  ];
}

/** The rotation of a corner part whose walls run to −x and −z, for the corner facing (sx, sz). */
export function cornerTurn(sx: number, sz: number): Quat {
  if (sx > 0) return sz > 0 ? UPRIGHT : quatOfAxes([0, 0, -1], [0, 1, 0], [1, 0, 0]);
  return sz > 0
    ? quatOfAxes([0, 0, 1], [0, 1, 0], [-1, 0, 0])
    : quatOfAxes([-1, 0, 0], [0, 1, 0], [0, 0, -1]);
}

const SIDE_X = (sx: number): Side => (sx > 0 ? 'right' : 'left');
const SIDE_Z = (sz: number): Side => (sz > 0 ? 'front' : 'back');

/** The rounded corners of a massive house, each filled by one part from the ground to its roof. */
function roundCorners(d: Draft): void {
  const r = d.rng.fork('posts');
  const all = massesOf(d.shape);
  for (const mass of all)
    mass.levels.forEach((l, story) => {
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          if (!bareCorner(all, mass, sx, sz, l.y0 + 0.1)) continue;
          const at = (y: number): V3 => [sx > 0 ? l.x1 : l.x0, y, sz > 0 ? l.z1 : l.z0];
          const id = story ? 'corner-upper' : 'corner-post';
          if (standing(d))
            d.put(id, at(l.y0), cornerTurn(sx, sz), [1, l.h / d.part(id).info.size[1], 1], r);
          if (story) continue;
          const { drop } = d.shape;
          const foot = d.part('plinth-corner').info.size[1];
          d.put('plinth-corner', at(-drop), cornerTurn(sx, sz), [1, drop / foot, 1], r);
        }
    });
}

function corners(d: Draft): void {
  const r = d.rng.fork('posts');
  const { main, wing, drop } = d.shape;
  const post = d.part('corner-post').info.size;
  const quoin = d.part('plinth-corner').info.size;
  for (const mass of wing ? [main, wing] : [main])
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        // A wing's inner corners lie in the main wall.
        if (mass.sides[SIDE_X(sx)] === 'joined' || mass.sides[SIDE_Z(sz)] === 'joined')
          if (mass.role === 'wing') continue;
        const turn = cornerTurn(sx, sz);
        mass.levels.forEach((l, story) => {
          const share = standing(d)
            ? 1
            : story === 0
              ? r.range(d.house.state === 'burnt' ? 0.45 : 0.3, 1.05)
              : 0;
          if (share <= 0) return;
          d.put(
            'corner-post',
            [sx > 0 ? l.x1 : l.x0, l.y0, sz > 0 ? l.z1 : l.z0],
            turn,
            [1, (l.h * share) / post[1], 1],
            r,
          );
        });
        const g = mass.levels[0]!;
        // Quoins are stacked, not drawn out, under a house on a slope.
        const rows = Math.max(1, Math.round(drop / (quoin[1] * 1.5)));
        for (let i = 0; i < rows; i++)
          d.put(
            'plinth-corner',
            [sx > 0 ? g.x1 : g.x0, -drop + (i * drop) / rows, sz > 0 ? g.z1 : g.z0],
            turn,
            [1, drop / rows / quoin[1], 1],
            r,
          );
      }
}

/** Over this drop a base of one course gives way to a stone lower story (m). */
const TALL = 1.25;
/** A lower story this deep has room for a door (m). */
const ROOM = 2.1;

/** The stone base down to the lowest ground, with a lower story's door and windows where it is deep. */
function bases(d: Draft, pieces: WallPiece[]): DoorAnchor[] {
  const r = d.rng.fork('plinth');
  const { drop, leanTo } = d.shape;
  const doors: DoorAnchor[] = [];
  const low = lowPiece(d, pieces);
  const plinth = d.part('plinth-bay').info;
  for (const p of pieces) {
    if (p.story > 0) continue;
    const { run } = p;
    if (p.inner) {
      // Only its top looks over the court's floor.
      for (const b of p.bays)
        d.onWall('plinth-bay', run, b.at, -0.4, { width: b.width, height: 0.4 }, r);
      continue;
    }
    skirt(d, run, plinth.max[2]);
    if (drop < TALL) {
      for (const b of p.bays)
        d.onWall('plinth-bay', run, b.at, -drop, { width: b.width, height: drop }, r);
      continue;
    }
    // Rows from the ground up; the lowest is as high as its door needs.
    const first = drop >= ROOM + 1.1 ? 2.45 : drop;
    const rest = drop - first;
    const rows = Math.ceil(rest / 2.6);
    // A mill's wheel turns before this wall.
    const entry =
      p === low &&
      drop >= ROOM &&
      !(leanTo && leanTo.side === run.side) &&
      !d.rule.extras.includes('wheel');
    const at = entry ? lowerDoor(d, p, first, r, doors) : -1;
    // A door that is a whole bay replaces one; another kind is set over it.
    const whole = at >= 0 && d.parts[doors[doors.length - 1]!.part]!.cls === 'shell';
    p.bays.forEach((b, i) => {
      if (i !== at || !whole)
        d.onWall('plinth-tall-bay', run, b.at, -drop, { width: b.width, height: first }, r);
      for (let k = 0; k < rows; k++)
        d.onWall(
          'plinth-tall-bay',
          run,
          b.at,
          -rest + (k * rest) / rows,
          { width: b.width, height: rest / rows },
          r,
        );
      const lit = !d.pack.massive && p === low && i !== at && drop > 1.9 && b.width > 1.7;
      // No window looks into a mill's stream.
      if (lit && r.chance(0.55) && d.house.water === undefined)
        d.onWall(
          'window-small',
          run,
          b.at,
          -drop + Math.min(1.15, first - 1.05),
          { off: clearOf(d, 'plinth-tall-bay') },
          r,
          {
            tint: { pane: '#4A4034' },
          },
        );
    });
  }
  return doors;
}

/** The wall over the lowest ground, longest first. */
function lowPiece(d: Draft, pieces: WallPiece[]): WallPiece | null {
  const side = d.house.lowSide ?? 'back';
  let best: WallPiece | null = null;
  for (const p of pieces)
    if (
      p.story === 0 &&
      !p.blank &&
      !p.inner &&
      p.run.side === side &&
      (!best || p.run.length > best.run.length)
    )
      best = p;
  return best;
}

/** Sets the lower story's door in a middling bay; returns that bay, or −1. */
function lowerDoor(d: Draft, p: WallPiece, height: number, r: Rng, doors: DoorAnchor[]): number {
  const id = d.rule.lowerDoor ?? 'undercroft-door-bay';
  const { info } = d.part(id);
  const wide = p.bays.map((b, i) => [b, i] as const).filter(([b]) => !b.half && b.width > 1.8);
  if (!wide.length) return -1;
  const [b, i] = wide[Math.floor((wide.length - 1) / 2 + r.nextFloat())]!;
  const shell = info.class === 'shell';
  const [w, h] = info.opening ?? [1.1, 2.1];
  const k = Math.min(1, (height - 0.1) / info.size[1]);
  const part = shell
    ? d.onWall(id, p.run, b.at, -d.shape.drop, { width: b.width, height }, r)
    : d.put(
        id,
        onRun(p.run, b.at, -d.shape.drop, clearOf(d, 'plinth-tall-bay')),
        facing(p.run.out),
        [Math.min(1, b.width / info.size[0]), k, 1],
        r,
      );
  doors.push({
    at: onRun(p.run, b.at, -d.shape.drop),
    out: p.run.out,
    width: w,
    height: h * (shell ? height / info.size[1] : k),
    main: false,
    ground: -d.shape.drop,
    open: false,
    part,
  });
  return i;
}

/** A plain stone face under the base, deep enough that no slope shows daylight under a house. */
export function skirt(d: Draft, run: Run, off: number): void {
  const y1 = -d.shape.drop + 0.02;
  const y0 = y1 - skirtOf(d.house);
  const a = onRun(run, -off * 0.5, 0, off * 0.5);
  const b = onRun(run, run.length + off * 0.5, 0, off * 0.5);
  d.face([a[0], y0, a[2], b[0], y0, b[2], b[0], y1, b[2], a[0], y1, a[2]], 'stone', {
    cut: d.bowed ? 1.2 : 0,
    shade: 0.75,
  });
}

/** The place nearest to `s` where a door clears a stair along its wall and looks into the court. */
function clearPlace(d: Draft, p: WallPiece, s: number, edge: number): number {
  const { run } = p;
  const { stair, court, ranges } = d.shape;
  const along = (c: number) =>
    run.ax[0] !== 0 ? (c - run.x) * run.ax[0] : (c - run.z) * run.ax[2];
  const shut: [number, number][] = [];
  if (stair?.side === run.side && massesOf(d.shape)[stair.mass] === p.mass)
    shut.push([
      Math.min(along(stair.foot), along(stair.head)),
      Math.max(along(stair.foot), along(stair.head)),
    ]);
  // Rooms that stand apart along the court's sides would hide it.
  if (court) for (const m of ranges) shut.push([along(rectOf(m).x0), along(rectOf(m).x1)]);
  const clear = (q: number) =>
    q >= edge &&
    q <= run.length - edge &&
    shut.every(([a, b]) => q + edge <= a + 1e-6 || q - edge >= b - 1e-6);
  if (clear(s)) return s;
  const spots = shut.flatMap(([a, b]) => [a - edge, b + edge]).filter(clear);
  return spots.sort((q, t) => Math.abs(q - s) - Math.abs(t - s))[0] ?? s;
}

/** Chooses the main door's place: off the middle in a small house, in the middle of a grand one. */
function mainDoor(d: Draft, pieces: WallPiece[]): MainDoor | null {
  const r = d.rng.fork('door');
  const u = r.nextFloat();
  const { info } = d.part(d.rule.door);
  const porch = d.rule.porch === 'none' ? 0 : d.part(porchId(d)).info.size[0];
  const fronts = pieces
    .filter((p) => p.story === 0 && p.run.side === 'front' && !p.blank)
    .sort((a, b) => b.run.length - a.run.length || (a.mass.role === 'main' ? -1 : 1));
  // On the main mass where it has room, else on the wing.
  const p =
    fronts.find((q) => q.mass.role === 'main' && q.run.length > info.size[0] + 0.8) ?? fronts[0];
  if (!p) return null;
  const deep = entryDepth(d);
  const box = deep > 0 ? d.part(d.rule.entry!).info.size[0] : 0;
  const half = Math.min(p.run.length / 2, Math.max(info.size[0], porch, box) / 2 + 0.3);
  const grand = d.rule.porch === 'wide' || d.house.gableFront;
  const share = grand ? 0.42 + 0.16 * u : u < 0.5 ? 0.18 + 0.3 * u * 2 : 0.52 + 0.3 * (u - 0.5) * 2;
  // The middle of a bay, so that posts stand clear of it.
  let s = p.run.length * share;
  let near = Infinity;
  for (const b of p.bays)
    if (b.width > 1.6 && Math.abs(b.at - s) < near && b.at >= half && b.at <= p.run.length - half) {
      near = Math.abs(b.at - s);
      s = b.at;
    }
  // Beside a work bay on the street.
  const work = d.shape.leanTo;
  if (work?.side === 'front' && p.mass === d.shape.main) {
    const [a, b] = work.from > p.run.length - work.to ? [0, work.from] : [work.to, p.run.length];
    s = (a + b) / 2;
    near = 0;
  }
  if (near === Infinity) s = Math.max(half, Math.min(p.run.length - half, s));
  const [ow, oh] = info.opening ?? [info.size[0] * 0.7, info.size[1] * 0.88];
  if (d.pack.massive) {
    const edge = info.size[0] / 2 + 0.05;
    const at = clearPlace(d, p, Math.max(edge, Math.min(p.run.length - edge, s)), edge);
    const { court, front } = d.shape;
    const k = p.level.h / info.size[1];
    const part = hole(d, p, at, d.rule.door, r);
    const anchor: DoorAnchor = {
      at: onRun(p.run, at, 0),
      out: p.run.out,
      width: ow,
      height: oh * k,
      // The gate is the way in from the street.
      main: !court,
      ground: court ? court.floor : -front,
      open: false,
      part,
    };
    return { piece: p, s: at, width: ow, height: oh * k, anchor };
  }
  // An entry breaks the eaves, however low the wall.
  const tall = deep > 0 ? info.size[1] : headroom(d, p, info.size[0]);
  const fit = Math.min(1, tall / info.size[1], (p.run.length - 0.2) / info.size[0]);
  const w = Math.max(box, info.size[0] * fit);
  p.taken.push([s - w / 2 - 0.12, s + w / 2 + 0.12]);
  const burnt = d.house.state === 'burnt' || d.house.state === 'ruined';
  const open = d.rule.interior !== undefined && !burnt;
  let part = -1;
  // An enterable door stands open; without such a part its frame is the wall's own reveal.
  const id = open ? `${d.rule.door}-open` : d.rule.door;
  if (!burnt && (!open || d.part(id).real))
    part = d.put(
      id,
      onRun(p.run, s, 0, open ? 0 : deep || clearOf(d, wallPart(d, p.level, 0, false))),
      facing(p.run.out),
      [fit, fit, 1],
      r,
      {
        about: [0, info.size[1] / 2, 0],
      },
    );
  return {
    piece: p,
    s,
    width: ow * fit,
    height: oh * fit,
    anchor: {
      at: onRun(p.run, s, 0, deep),
      out: p.run.out,
      width: ow * fit,
      height: oh * fit,
      main: true,
      ground: -d.shape.front,
      open,
      part,
    },
  };
}

/** Sets a whole bay with an opening in a massive wall; returns its placement. */
export function hole(d: Draft, p: WallPiece, s: number, part: string, r: Rng): number {
  const width = d.part(part).info.size[0];
  // A fallen house has a breach there.
  const index = standing(d) ? d.onWall(part, p.run, s, p.level.y0, { height: p.level.h }, r) : -1;
  p.holes.push({ s, width, part, index });
  p.taken.push([s - width / 2, s + width / 2]);
  return index;
}

export const porchId = (d: Draft): string =>
  d.rule.porch === 'wide' ? 'porch-wide' : 'porch-small';

/** Windows over the bays that are still free. */
function windows(d: Draft, pieces: WallPiece[]): void {
  const r = d.rng.fork('windows');
  if (!standing(d)) return;
  const share = d.rule.windows ?? 0.6;
  for (const p of pieces) {
    if (p.blank) continue;
    const id = p.story > 0 ? (d.rule.upperWindow ?? d.rule.window) : d.rule.window;
    // Fewer on the back, which looks at the yard.
    const k =
      p.run.side === 'back' ? share * 0.7 : p.run.side === 'front' ? share * 1.15 : share * 0.75;
    let any = false;
    const bays = p.bays.filter((b) => b.width > 1.1);
    bays.forEach((b, i) => {
      const draw = r.nextFloat();
      // The front of a dwelling is never blind.
      const must = !any && i === bays.length - 1 && p.run.side === 'front' && share >= 0.3;
      if (draw < k || must) any = window(d, p, id, b, r) || any;
    });
  }
}

function window(d: Draft, p: WallPiece, wanted: string, b: Bay, r: Rng): boolean {
  let id = wanted;
  let size = d.part(id).info.size;
  if (size[0] > b.width - 0.15 || !free(p, b.at - size[0] / 2 - 0.05, b.at + size[0] / 2 + 0.05)) {
    id = 'window-small';
    size = d.part(id).info.size;
  }
  const w = size[0] / 2 + 0.05;
  if (!free(p, b.at - w, b.at + w)) return false;
  // A tall story takes larger windows, set higher.
  const grow = Math.max(0.85, Math.min(1.3, p.level.h / 2.55, (b.width - 0.1) / size[0]));
  const sill = p.story > 0 ? 0.75 : 0.9;
  const room = p.level.h - 0.22;
  const height = Math.min(size[1] * grow, room - sill * 0.8);
  if (height < 0.4) return false;
  const k = height / size[1];
  const y = p.level.y0 + Math.min(sill * Math.min(1.2, p.level.h / 2.5), room - height);
  p.taken.push([b.at - (size[0] / 2) * k - 0.05, b.at + (size[0] / 2) * k + 0.05]);
  const shut = d.house.state === 'abandoned' || r.chance(0.0);
  const off = clearOf(d, wallPart(d, p.level, p.story, b.half));
  d.put(id, onRun(p.run, b.at, y, off), facing(p.run.out), [k, k, 1], r, {
    about: [0, height / 2, 0],
    ...(shut ? { tint: { pane: '#2E2A25' } } : {}),
  });
  return true;
}

/** The boarded triangles under the roof, with a window where the attic is lived in. */
function gables(d: Draft, hipClips: Map<string, number>, door: MainDoor | null): void {
  if (!standing(d)) return;
  const r = d.rng.fork('gables');
  const { main, wing, bay } = d.shape;
  const size = d.part('gable-field').info.size;
  const byre = byreSide(d, door);
  for (const mass of wing ? [main, wing] : [main]) {
    const rise = mass.top - mass.eaves;
    if (rise < 0.2) continue;
    const ends: Side[] = mass.ridge === 'x' ? ['left', 'right'] : ['back', 'front'];
    ends.forEach((side, i) => {
      if (mass.sides[side] === 'joined') return;
      const run = runOf(rectOf(mass), side);
      const clip = hipClips.get(`${mass.role}/${i}`);
      const s = run.length / 2;
      d.onWall(
        'gable-field',
        run,
        s,
        mass.eaves,
        { width: run.length, height: rise },
        r,
        clip === undefined ? {} : { clip: [clip] },
      );
      const want = r.chance(0.35 + 0.6 * (d.rule.windows ?? 0.5)) || side === 'front';
      if (!want || mass.sides[side] === 'party' || size[1] <= 0) return;
      let over = bay?.side === side && mass === main ? bay.height + 4.4 : 0;
      // Over a door that reaches up into the gable of a low house.
      if (d.rule.ground < 1.9 && mass === main && (side === byre || side === door?.piece.run.side))
        over = d.part(side === byre ? 'door-barn' : d.rule.door).info.size[1] + 0.2;
      gableWindow(d, mass, run, i, over, r);
    });
  }
}

function gableWindow(d: Draft, mass: Mass, run: Run, end: number, over: number, r: Rng): void {
  const [w, h] = d.part('window-small').info.size;
  const y = Math.max(mass.eaves + 0.5, over);
  const top = Math.min(mass.top, mass.hips[end as 0 | 1] ?? Infinity);
  const half = ((mass.top - (y + h)) / (mass.top - mass.eaves)) * (run.length / 2);
  if (y + h + 0.15 > top || half < w / 2 + 0.2) return;
  d.put('window-small', onRun(run, run.length / 2, y), facing(run.out), [1, 1, 1], r, {
    about: [0, h / 2, 0],
    ...(d.house.state === 'abandoned' ? { tint: { pane: '#2E2A25' } } : {}),
  });
}

/** The carved beams and brackets under an upper story that leans out. */
function jetties(d: Draft): void {
  if (!standing(d)) return;
  const r = d.rng.fork('jetty');
  const { main } = d.shape;
  main.levels.forEach((l, i) => {
    if (i === 0) return;
    const under = main.levels[i - 1]!;
    const out = l.z1 - under.z1;
    if (out < 0.05) return;
    const run = runOf(under, 'front');
    const beam = d.part('jetty-beam-bay').info.size;
    const bays = baysOf(run.length, d.bay, false);
    for (const b of bays)
      d.onWall(
        'jetty-beam-bay',
        run,
        b.at,
        l.y0 - beam[1],
        { width: b.width, depth: out + 0.06 },
        r,
      );
    const h = d.part('bracket-carved').info.size[1];
    for (let k = 0; k <= bays.length; k++) {
      const s =
        k === 0 ? 0.16 : k === bays.length ? run.length - 0.16 : bays[k]!.at - bays[k]!.width / 2;
      d.onWall('bracket-carved', run, s, l.y0 - beam[1] - h, { depth: Math.min(0.5, out) }, r, {
        lods: NEAR,
      });
    }
    // The floor over the street.
    const a = onRun(run, 0, l.y0 - 0.02);
    const b = onRun(run, run.length, l.y0 - 0.02, out);
    d.face([a[0], a[1], a[2], b[0], a[1], a[2], b[0], a[1], b[2], a[0], a[1], b[2]], 'board', {
      shade: 0.55,
    });
  });
}

/** All walls. `hipClips` names the cutting planes of hipped gables (`composeRoof.ts`). */
export function composeWalls(
  d: Draft,
  hipClips: Map<string, number>,
): Walls & { doors: DoorAnchor[] } {
  const pieces = piecesOf(d);
  block(d, pieces);
  const door = mainDoor(d, pieces);
  const doors = door ? [door.anchor] : [];
  reservePorch(d, door);
  doors.push(...bases(d, pieces));
  // A massive wall is laid last, when its openings are known (`composeWindows`).
  if (d.pack.massive) {
    roundCorners(d);
    return { pieces, door, doors };
  }
  wallBays(d, pieces, door);
  corners(d);
  jetties(d);
  gables(d, hipClips, door);
  return { pieces, door, doors };
}

/** Second pass, after the features have taken their places: the windows. */
export function composeWindows(d: Draft, w: Walls): void {
  if (d.pack.massive) layMassive(d, w.pieces);
  else windows(d, w.pieces);
}

/** A porch keeps the wall it covers clear of windows. */
function reservePorch(d: Draft, door: MainDoor | null): void {
  if (!door || d.rule.porch === 'none' || d.rule.entry || !standing(d)) return;
  const w = d.part(porchId(d)).info.size[0];
  door.piece.taken.push([door.s - w / 2, door.s + w / 2]);
}

export { OUT };
