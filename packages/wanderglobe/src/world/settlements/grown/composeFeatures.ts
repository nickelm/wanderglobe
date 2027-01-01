/**
 * What makes a house of four walls and a roof somebody's (P-065, stage 4): the porch and its
 * steps, dormers, chimneys, a round bay, a lean-to, the trade's own gear, a sign, lanterns; and
 * what fire or neglect left. Each part that a body meets leaves its collision boxes in
 * `Draft.outside`.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { NEAR, skirtOf, type DoorAnchor, type SignAnchor, type V3 } from './composeTypes';
import { baysOf, facing, onRun, OUT, runOf, UP, type Draft, type Run } from './composeDraft';
import { onSlope, spansOf, type Roofs } from './composeRoof';
import { byreDoor, entry, rakingPosts, vents } from './composeHearth';
import { composeRuin } from './composeRuin';
import { composeTerraces } from './composeTerraces';
import { free, hole, porchId, standing, type MainDoor, type Walls } from './composeWalls';
import { PORCH_ROOM } from './stylePack';
import { massesOf, SIDES, type LeanTo, type RoundBay } from './grammarMasses';
import { cross, quatMul, quatOfAxes, rotate, turn, type Quat } from './warp';

/** Points on parts that later follow the bend: a placement and a point in its frame. */
export interface Anchored {
  part: number;
  at: V3;
}

export interface Features {
  smokes: Anchored[];
  lamps: Anchored[];
  signs: (Anchored & { out: V3 })[];
  doors: DoorAnchor[];
  /** The way in from the street of a house round a court. */
  gate?: MainDoor;
}

/** The collision boxes the kit gives a part, stood where the part stands (yaw by quarter turns). */
export function partSolids(d: Draft, index: number, what: string): boolean {
  const p = d.parts[index]!;
  const { info } = d.part(p.part);
  if (!info.solids?.length) return false;
  for (const s of info.solids) {
    const at = rotate(p.turn, [s.at[0] * p.scale[0], s.at[1] * p.scale[1], s.at[2] * p.scale[2]]);
    const h = rotate(p.turn, [
      s.half[0] * Math.abs(p.scale[0]),
      s.half[1] * p.scale[1],
      s.half[2] * p.scale[2],
    ]);
    const y = p.at[1] + at[1];
    d.outside.push({
      what,
      cls: s.kind,
      x: p.at[0] + at[0],
      z: p.at[2] + at[2],
      halfX: Math.abs(h[0]),
      halfZ: Math.abs(h[2]),
      base: y - Math.abs(h[1]),
      top: y + Math.abs(h[1]),
    });
  }
  return true;
}

/** Riser and tread of a house's own steps (m). */
const RISER = 0.19;
const TREAD = 0.3;

/** Steps from `top` (the floor) down to the ground, starting `off` m before the wall. */
export function steps(
  d: Draft,
  run: Run,
  s: number,
  width: number,
  off: number,
  ground: number,
  top = 0,
): void {
  const drop = top - ground;
  if (drop < 0.06) return;
  const r = d.rng.fork('steps');
  if (off === 0 && drop <= 0.52 && d.part('stoop-steps').real) {
    const [w, , depth] = d.part('stoop-steps').info.size;
    const k = d.onWall(
      'stoop-steps',
      run,
      s,
      ground,
      { width: Math.max(w, width), height: drop },
      r,
    );
    if (!partSolids(d, k, 'step'))
      d.solid('step', 'step', run, s - width / 2, s + width / 2, 0, depth, ground - 0.5, -drop / 2);
    return;
  }
  // Risers counted so that the last one steps onto the floor.
  const n = Math.max(1, Math.ceil(drop / RISER - 0.05));
  for (let i = 1; i < n; i++) {
    const y = top - (i * drop) / n;
    const o0 = off + (i - 1) * TREAD - (i === 1 ? 0.05 : 0.02);
    const o1 = off + i * TREAD;
    const w = width / 2 + 0.05 * i;
    const base = ground - 0.5;
    const c = onRun(run, s, (y + base) / 2, (o0 + o1) / 2);
    const half = across(run, w, (y - base) / 2, (o1 - o0) / 2);
    d.box('step', d.pack.massive ? 'plaster' : 'stone', c, half, { chamfer: 0.04 });
    d.solid('step', 'step', run, s - w, s + w, o0, o1, base, y);
  }
}

/** Half sizes of a box `along` a run, `up` and `out` of it. */
const across = (run: Run, along: number, up: number, out: number): V3 => [
  Math.abs(run.ax[0]) * along + Math.abs(run.out[0]) * out,
  up,
  Math.abs(run.ax[2]) * along + Math.abs(run.out[2]) * out,
];

/** The porch before the main door, or a stoop. */
function porch(d: Draft, door: MainDoor, f: Features): void {
  const { run } = door.piece;
  const ground = door.anchor.ground;
  const kind = d.rule.porch;
  const clear = Math.max(door.width + 0.5, 1.4);
  // A house of small means, or hard by the street, has a stoop and no porch.
  const room = d.house.forecourt === undefined || d.house.forecourt > PORCH_ROOM[kind] - 0.3;
  const wants =
    (kind === 'wide' && room) ||
    (kind === 'small' && room && d.rng.fork('porch').nextFloat() < 0.2 + 0.8 * d.house.wealth);
  if (kind === 'none' || !wants || !standing(d)) {
    steps(d, run, door.s, clear, 0, ground);
    return;
  }
  const r = d.rng.fork('porch parts');
  const id = porchId(d);
  const { info } = d.part(id);
  const depth = info.size[2];
  const width = info.size[0];
  const k = d.onWall(id, run, door.s, 0, {}, r);
  if (!partSolids(d, k, 'porch'))
    for (const s of [-1, 1])
      d.solid(
        'post',
        'block',
        run,
        door.s + s * (width / 2 - 0.12) - 0.12,
        door.s + s * (width / 2 - 0.12) + 0.12,
        depth - 0.3,
        depth - 0.05,
        ground,
        2.4,
      );
  // Its floor: a deck on stone, level with the threshold.
  const base = ground - 0.5;
  d.box(
    'deck',
    'stone',
    onRun(run, door.s, (base - 0.12) / 2, depth / 2),
    across(run, width / 2, (-0.12 - base) / 2, depth / 2),
    { chamfer: 0.03 },
  );
  d.box(
    'deck',
    'board',
    onRun(run, door.s, -0.06, depth / 2 + 0.02),
    across(run, width / 2 + 0.05, 0.055, depth / 2 + 0.03),
    { chamfer: 0.02 },
  );
  d.solid('deck', 'step', run, door.s - width / 2, door.s + width / 2, 0, depth, base, 0);
  steps(d, run, door.s, Math.min(width, clear + 0.6), depth, ground);
  for (const [name, at] of Object.entries(info.anchors))
    if (name.startsWith('lamp')) f.lamps.push({ part: k, at });
}

/** A half-round end: its wall, its stone foot and its cone of thatch. */
/** The radius of the kit's round walls, and the rise of its cone from their top to the point (m). */
const ROUND = { radius: 3.6, rise: 4.29 };

function roundBay(d: Draft, bay: RoundBay, oval: boolean): void {
  const { drop, main } = d.shape;
  if (!standing(d)) return;
  const r = d.rng.fork(oval ? `round end ${bay.side}` : 'round bay');
  const out = OUT[bay.side];
  const stone = main.levels[0]!.kind === 'stone';
  const wall = oval ? (stone ? 'end-stone' : 'end-wattle') : 'bay-drum';
  const drum = d.part(wall).info.size;
  const at: V3 = [bay.x, 0, bay.z];
  const k = bay.radius / ROUND.radius;
  const deep = (bay.depth ?? bay.radius) / bay.radius;
  d.put(wall, at, facing(out), [k, bay.height / drum[1], k * deep], r);
  const cone = `${d.shape.roof.material}-hip-cone`;
  const id = d.part(cone).real ? cone : 'thatch-hip-cone';
  const slot = d.shape.roof.rule.slot ?? 'thatch';
  // An oval house's cone runs up to the ridge's end, as steep at its sides as the slopes it meets.
  const up = oval ? (main.top - main.eaves + 0.16) / ROUND.rise : Math.min(1.1, k);
  // The straw is as thick there as on a cone of the kit's own width.
  const wide = oval ? k * (1 + 0.06 / bay.radius) : k;
  d.put(
    id,
    [bay.x, bay.height, bay.z],
    facing(out),
    [wide, up, wide * deep],
    r,
    slot === 'thatch' ? {} : { tint: { thatch: d.colors[slot] } },
  );
  // The stone foot, down into the ground.
  const n = 10;
  const ax = cross(UP, out);
  const rad = bay.radius + 0.1;
  const reach = rad * deep;
  const p = (i: number, y: number): V3 => {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const s = exact.sin(a) * rad;
    const c = exact.cos(a) * reach;
    return [bay.x + ax[0] * s + out[0] * c, y, bay.z + ax[2] * s + out[2] * c];
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [p(i, 0), p(i + 1, 0)];
    const y0 = -drop - skirtOf(d.house);
    d.face([a[0], y0, a[2], b[0], y0, b[2], b[0], 0.02, b[2], a[0], 0.02, a[2]], 'stone', {
      cut: 0,
      shade: 0.9,
    });
    d.face([a[0], 0.02, a[2], b[0], 0.02, b[2], bay.x, 0.02, bay.z], 'stone', {
      cut: 0,
      shade: 0.95,
    });
  }
  if (oval && r.chance((d.rule.windows ?? 0.5) * 1.2)) {
    const q = bay.radius * deep + 0.03;
    const { size } = d.part('window-small').info;
    const y = Math.max(0.9, bay.height - size[1] - 0.45);
    d.put('window-small', [bay.x + out[0] * q, y, bay.z + out[2] * q], facing(out), [1, 1, 1], r);
  }
  // Two boxes a body meets: a broad one by the wall and a narrower one before it.
  const w = Math.abs(ax[0]) > 0.5;
  for (const [half, from, to] of [
    [0.94, 0, 0.45],
    [0.7, 0.45, 0.85],
  ] as const) {
    const [s, o] = [half * rad, (to - from) * 0.5 * reach];
    const c = (from + to) * 0.5 * reach;
    d.outside.push({
      what: 'building',
      cls: 'block',
      x: bay.x + out[0] * c,
      z: bay.z + out[2] * c,
      halfX: w ? s : o,
      halfZ: w ? o : s,
      base: -drop - skirtOf(d.house),
      top: bay.height + 0.4,
    });
  }
}

/** The lean-to's bays along their wall, with posts and an open front. */
function leanTo(d: Draft): void {
  const { leanTo: l, main, front, drop } = d.shape;
  if (!l || !standing(d)) return;
  const r = d.rng.fork('lean-to parts');
  const run = runOf(main.levels[0]!, l.side);
  const foot = -Math.min(front, drop);
  if (d.pack.massive) return shadeRow(d, l, run, foot, r);
  for (const b of baysOf(l.to - l.from, d.bay, false)) {
    const k = d.onWall(
      'lean-to-bay',
      run,
      l.from + b.at,
      foot,
      { width: b.width, height: l.height - foot, depth: l.depth },
      r,
    );
    if (!partSolids(d, k, 'lean-to'))
      d.solid(
        'lean-to',
        'block',
        run,
        l.from + b.at - b.width / 2,
        l.from + b.at + b.width / 2,
        0,
        l.depth,
        foot - 0.5,
        l.height,
      );
  }
}

/** A long shade of mats on one row of posts, one to each joint. */
function shadeRow(d: Draft, l: LeanTo, run: Run, foot: number, r: Rng): void {
  const bays = baysOf(l.to - l.from, d.bay, false);
  const size = { height: l.height - foot, depth: l.depth };
  for (const b of bays)
    d.onWall('shade-bay', run, l.from + b.at, foot, { width: b.width, ...size }, r);
  const posts = [
    l.from + 0.12,
    ...bays.slice(1).map((b) => l.from + b.at - b.width / 2),
    l.to - 0.12,
  ];
  for (const s of posts) partSolids(d, d.onWall('shade-post', run, s, foot, size, r), 'post');
}

/** Dormers on the front slope, and one behind on a long house. */
function dormers(d: Draft, roofs: Roofs): void {
  if (!standing(d) || roofs.slopes.length === 0) return;
  const { main, wing } = d.shape;
  const r = d.rng.fork('dormers');
  const [lo, hi] = d.rule.dormers;
  const id = d.rule.dormer ?? 'dormer-gabled';
  const { info } = d.part(id);
  const wealth = d.house.wealth;
  const count = Math.min(hi, lo + Math.floor((hi - lo + 1) * r.nextFloat() * (0.5 + 0.7 * wealth)));
  // On the slope over the front door, or the sunnier of two flanks.
  const mains = roofs.slopes.filter((s) => s.mass === main);
  const s = mains.find((q) => q.out[2] > 0.5) ?? mains[r.int(2)]!;
  const { a0, a1 } = spansOf(main);
  // Clear of verges and hips, and of the wing's roof where it joins this slope.
  let from = a0 + 0.5 + (main.hips[0] === null ? 0 : 1);
  let to = a1 - 0.5 - (main.hips[1] === null ? 0 : 1);
  if (wing) {
    const w = spansOf(wing);
    const joins =
      wing.sides[
        s.out[2] > 0.5 ? 'back' : s.out[2] < -0.5 ? 'front' : s.out[0] > 0.5 ? 'left' : 'right'
      ] === 'joined';
    if (joins) {
      if (w.mid > (a0 + a1) / 2) to = Math.min(to, w.mid - w.half - 0.6);
      else from = Math.max(from, w.mid + w.half + 0.6);
    }
  }
  const width = info.size[0];
  const n = Math.min(count, Math.floor((to - from) / (width + 0.7)));
  // Its sill stands a little up the slope, and its head stays under the ridge.
  const rise = main.top - main.eaves;
  const y = Math.min(0.55, rise - info.size[1] - 0.5);
  if (y < 0.05) return;
  for (let i = 0; i < n; i++) {
    const a = from + ((to - from) * (i + 0.5)) / n;
    const at = onSlope(s, a, y / exact.sin(s.pitch), 0);
    d.put(id, at, facing(s.out), [1, 1, 1], r);
  }
}

const onAxes = (along: V3, a: number, c: V3, b: number, y: number): V3 => [
  along[0] * a + c[0] * b,
  y,
  along[2] * a + c[2] * b,
];
const across2 = (along: V3, a: number, y: number, b: number): V3 => [
  along[0] !== 0 ? a : b,
  y,
  along[0] !== 0 ? b : a,
];

/** Chimneys on the ridge, each crooked in its own way. */
function chimneys(d: Draft, f: Features): void {
  const { main } = d.shape;
  const r = d.rng.fork('chimneys');
  const [lo, hi] = d.rule.chimneys;
  const count =
    lo +
    (hi > lo ? Math.round((hi - lo) * Math.min(1, d.house.wealth * 0.7 + r.nextFloat() * 0.6)) : 0);
  if (count === 0 || main.pitch < 0.05) return;
  const { a0, a1, mid } = spansOf(main);
  const along: V3 = main.ridge === 'x' ? [1, 0, 0] : [0, 0, 1];
  const c: V3 = main.ridge === 'x' ? [0, 0, 1] : [1, 0, 0];
  const twin = d.part('chimney-twin').real && d.rule.interior !== undefined;
  const flip = r.chance(0.5);
  for (let i = 0; i < count; i++) {
    const id = twin && i === 0 ? 'chimney-twin' : 'chimney-rubble';
    // Near a gable; a second one at the other end; clear of a round bay and of a hip.
    const high = i % 2 === 0 ? flip : !flip;
    const end = high ? 1 : 0;
    const hip = main.hips[end as 0 | 1] === null ? 0 : 1.1;
    let a = r.range(0.85, 1.5) + hip;
    if (count === 1 && r.chance(0.3)) a = (a1 - a0) * r.range(0.3, 0.42);
    const at = high ? a1 - a : a0 + a;
    const size = r.range(0.95, 1.25);
    const lean = r.range(0.02, 0.07) * (r.chance(0.5) ? 1 : -1);
    const roll = r.range(-0.04, 0.04);
    const q = quatMul(
      quatOfAxes(along, UP, cross(along, UP)),
      quatMul(turn(1, r.chance(0.5) ? Math.PI : 0), quatMul(turn(2, lean), turn(0, roll))),
    );
    // A burnt house's chimney stands from its hearth.
    const y = standing(d) ? main.top : 1.45;
    if (!standing(d)) {
      if (r.chance(0.25)) continue;
      const h = onAxes(along, at, c, mid, 0.62);
      d.box('hearth', 'stone', h, across2(along, 0.95, 0.68, 0.75), { chamfer: 0.12 });
    }
    const k = d.put(
      id,
      [along[0] * at + c[0] * mid, y, along[2] * at + c[2] * mid],
      q,
      [size, r.range(0.9, 1.15), size],
      r,
    );
    const smoke = d.part(id).info.anchors.smoke ?? [0, 2.6, 0];
    if (standing(d) && d.house.state !== 'abandoned') f.smokes.push({ part: k, at: smoke });
  }
}

/** A free stretch of the ground floor's front that takes `width`, nearest to `near`. */
export function place(
  w: Walls,
  width: number,
  near: number,
  sides: readonly string[],
): { piece: Walls['pieces'][0]; s: number } | null {
  let best: { piece: Walls['pieces'][0]; s: number } | null = null;
  let least = Infinity;
  for (const p of w.pieces) {
    if (p.story > 0 || p.blank || !sides.includes(p.run.side)) continue;
    const from = width / 2 + 0.12;
    for (let s = from; s <= p.run.length - from + 1e-6; s += 0.1) {
      if (!free(p, s - width / 2, s + width / 2)) continue;
      const cost = Math.abs(s - near) + (p.mass.role === 'wing' ? 3 : 0);
      if (cost < least) {
        least = cost;
        best = { piece: p, s };
      }
    }
  }
  return best;
}

/** The parts a trade needs: a counter, a hood over the forge, a wheel, a wide door for a cart. */
function gear(d: Draft, w: Walls, f: Features): void {
  const r = d.rng.fork('gear');
  const { extras } = d.rule;
  const { drop, front } = d.shape;
  const near = w.door?.s ?? 0;
  if (extras.includes('counter') && standing(d)) {
    const size = d.part('shop-counter').info.size;
    const at = place(w, size[0], near + 2.2, ['front']) ?? place(w, size[0], 0, ['left', 'right']);
    if (at) {
      at.piece.taken.push([at.s - size[0] / 2, at.s + size[0] / 2]);
      const k = d.onWall(
        'shop-counter',
        at.piece.run,
        at.s,
        0,
        { height: Math.min(size[1], d.rule.ground) },
        r,
      );
      if (!partSolids(d, k, 'counter'))
        d.solid(
          'counter',
          'block',
          at.piece.run,
          at.s - size[0] / 2,
          at.s + size[0] / 2,
          0,
          size[2] * 0.6,
          -front - 0.3,
          1,
        );
    }
  }
  if (extras.includes('barn door') && standing(d) && drop < 1) {
    const { info } = d.part('door-barn');
    const at = place(w, info.size[0], near > 6 ? 0 : 99, ['front']);
    if (at) {
      at.piece.taken.push([at.s - info.size[0] / 2 - 0.1, at.s + info.size[0] / 2 + 0.1]);
      const k = Math.min(1, (d.rule.ground - 0.05) / info.size[1]);
      const part = d.put(
        'door-barn',
        onRun(at.piece.run, at.s, 0),
        facing(at.piece.run.out),
        [1, k, 1],
        r,
        { about: [0, info.size[1] / 2, 0] },
      );
      const [ow, oh] = info.opening ?? [info.size[0] * 0.8, info.size[1] * 0.9];
      f.doors.push({
        at: onRun(at.piece.run, at.s, 0),
        out: at.piece.run.out,
        width: ow,
        height: oh * k,
        main: false,
        ground: -front,
        open: false,
        part,
      });
      ramp(d, at.piece.run, at.s, info.size[0], front);
    }
  }
  if (standing(d)) streetGear(d, w, r);
  if (extras.includes('forge') && standing(d)) forge(d, w, r, f);
  if (extras.includes('wheel') && standing(d)) wheel(d, r);
  if (extras.includes('ridge lamp') && standing(d)) ridgeLamp(d, r, f);
}

/** What a massive wall has to the street: an open shop with an awning over it, a bench to sit on. */
function streetGear(d: Draft, w: Walls, r: Rng): void {
  const { extras } = d.rule;
  const near = w.door?.s ?? 0;
  if (extras.includes('shop front')) {
    const at = place(w, d.part('shop-front-bay').info.size[0], near + 2.6, ['front']);
    if (at) {
      const k = hole(d, at.piece, at.s, 'shop-front-bay', r);
      partSolids(d, k, 'counter');
      if (extras.includes('awning')) {
        const { size } = d.part('awning-cloth').info;
        const y = at.piece.level.h * 0.98 - size[1];
        d.onWall('awning-cloth', at.piece.run, at.s, y, { off: 0.03 }, r);
      }
    }
  }
  yardGear(d, w);
  if (extras.includes('bench') && !d.shape.court && d.shape.front < 0.6) {
    const wide = d.part('bench-mud').info.size[0];
    const at = place(w, wide, near - 2.4, ['front']);
    if (at)
      partSolids(
        d,
        d.onWall('bench-mud', at.piece.run, at.s, -d.shape.front, { off: 0.04 }, r),
        'bench',
      );
  }
}

/** Against the blind sides of an earthen house: a buttress of mud, a stack of brushwood. */
function yardGear(d: Draft, w: Walls): void {
  if (!d.pack.massive) return;
  const r = d.rng.fork('yard');
  const { drop, court } = d.shape;
  for (const p of w.pieces) {
    const [u, v, at] = [r.nextFloat(), r.nextFloat(), r.nextFloat()];
    if (p.story || p.blank || p.inner || p.run.side === 'front' || p.run.length < 3) continue;
    if (p.run.side === d.shape.stair?.side || p.run.side === d.shape.ladder?.side) continue;
    // A court's walls stand on the lot's line at its sides.
    const s = 0.9 + at * (p.run.length - 1.8);
    if (p.run.side === 'back' && v < 0.3 && drop < 0.8) {
      const { size } = d.part('fuel-stack').info;
      if (!free(p, s - size[0] / 2, s + size[0] / 2)) continue;
      p.taken.push([s - size[0] / 2, s + size[0] / 2]);
      const k = d.onWall('fuel-stack', p.run, s, -drop, { off: size[2] / 2 + 0.12 }, r);
      partSolids(d, k, 'fuel-stack');
    } else if (u < 0.5 - 0.3 * d.house.wealth && !(court && p.run.side !== 'back')) {
      if (!free(p, s - 0.45, s + 0.45)) continue;
      p.taken.push([s - 0.45, s + 0.45]);
      const size = { height: drop + p.level.h * (0.6 + 0.2 * v) };
      partSolids(d, d.onWall('buttress-mud', p.run, s, -drop, size, r), 'buttress');
    }
  }
}

/** A stone ramp up to a wide door. */
export function ramp(d: Draft, run: Run, s: number, width: number, front: number): void {
  if (front < 0.06) return;
  const w = width / 2 + 0.1;
  const long = Math.min(2, front * 3.2);
  const a = onRun(run, s - w, 0, 0.02);
  const b = onRun(run, s + w, 0, 0.02);
  const c = onRun(run, s + w, -front - 0.08, long);
  const e = onRun(run, s - w, -front - 0.08, long);
  const y = -front - 0.5;
  d.face([...e, ...c, ...b, ...a], 'stone', { cut: 0, shade: 0.95 });
  d.face([a[0], y, a[2], e[0], y, e[2], ...e, ...a], 'stone', { cut: 0, shade: 0.85 });
  d.face([c[0], y, c[2], b[0], y, b[2], ...b, ...c], 'stone', { cut: 0, shade: 0.85 });
  const n = Math.ceil(front / 0.22);
  for (let i = 1; i < n; i++)
    d.solid(
      'ramp',
      'step',
      run,
      s - w,
      s + w,
      ((i - 1) * long) / n,
      (i * long) / n,
      y,
      -(i * front) / n,
    );
}

/** The forge in its open bay: hood, anvil, the smith's place and what is for sale. */
function workBay(d: Draft, l: LeanTo, r: Rng, f: Features): void {
  const run = runOf(d.shape.main.levels[0]!, 'front');
  const foot = -d.shape.front;
  const hood = d.part('forge-hood').info;
  // The fire stands at the house's corner, the anvil toward the door.
  const corner = l.from < run.length - l.to;
  const way = corner ? 1 : -1;
  const s0 = corner ? l.from : l.to;
  const fire = s0 + way * (hood.size[0] / 2 + 0.12);
  // Its stack clears the eaves of the house by a meter and a half.
  const tall = (d.rule.ground - foot + 1.5) / hood.size[1];
  const k = d.onWall('forge-hood', run, fire, foot, { height: tall * hood.size[1] }, r);
  partSolids(d, k, 'forge');
  f.smokes.push({ part: k, at: hood.anchors.smoke ?? [0, hood.size[1], hood.size[2] / 2] });
  const stand = (id: string, s: number, off: number) => {
    const p = d.part(id);
    if (!p.real) return;
    const i = d.onWall(id, run, s, foot, { off }, r);
    partSolids(d, i, id);
  };
  const anvil = s0 + way * (hood.size[0] + 0.95);
  stand('anvil', anvil, 1.55);
  const last = corner ? l.to : l.from;
  if (Math.abs(last - s0) > hood.size[0] + 1.9) stand('armor-stand', last - way * 0.5, 0.5);
  const at = (s: number, off: number): V3 => onRun(run, s, foot, off);
  const back: V3 = [-run.out[0], 0, -run.out[2]];
  d.stands.push({ what: 'forge', at: at(anvil, 0.75), facing: run.out });
  d.stands.push({ what: 'forge front', at: at(anvil, l.depth + 0.8), facing: back });
}

/** The forge's stone hood against a gable, whose chimney it is. */
function forge(d: Draft, w: Walls, r: Rng, f: Features): void {
  const { info } = d.part('forge-hood');
  if (d.shape.leanTo?.side === 'front') return workBay(d, d.shape.leanTo, r, f);
  const at =
    place(w, info.size[0], 3, ['left', 'right']) ?? place(w, info.size[0], 3, ['back', 'front']);
  if (!at) return;
  at.piece.taken.push([at.s - info.size[0] / 2, at.s + info.size[0] / 2]);
  const k = d.onWall('forge-hood', at.piece.run, at.s, -d.shape.front, {}, r);
  if (!partSolids(d, k, 'forge'))
    d.solid(
      'forge',
      'block',
      at.piece.run,
      at.s - info.size[0] / 2,
      at.s + info.size[0] / 2,
      0,
      info.size[2],
      -d.shape.drop - 0.5,
      info.size[1] - d.shape.front,
    );
  const { run } = at.piece;
  const spot = (off: number): V3 => onRun(run, at.s, -d.shape.front, info.size[2] + off);
  d.stands.push({ what: 'forge', at: spot(0.6), facing: run.out });
  d.stands.push({ what: 'forge front', at: spot(2.1), facing: [-run.out[0], 0, -run.out[2]] });
  f.smokes.push({ part: k, at: info.anchors.smoke ?? [0, info.size[1], info.size[2] / 2] });
}

/** The fastest the rim of a wheel goes (m/s), however wild the stream, and the slowest. */
const RIM = [0.35, 1.8] as const;

/** How fast a wheel in running water turns (rad/s), `flow` the water's speed toward its +x (m/s). */
export function wheelSpin(flow: number, radius: number): number {
  if (flow === 0) return 0;
  // Its foot goes with the water.
  return (Math.sign(flow) * Math.min(RIM[1], Math.max(RIM[0], Math.abs(flow)))) / radius;
}

/** The mill's wheel on the side of its water, its foot in the stream, its axle through the wall. */
function wheel(d: Draft, r: Rng): void {
  const side = d.house.lowSide ?? 'back';
  const { main, drop } = d.shape;
  if (main.sides[side] !== 'free') return;
  const run = runOf(main.levels[0]!, side);
  const { info } = d.part('mill-wheel');
  const radius = info.size[1] / 2;
  // Without a water level, its foot hangs a little under the ground beside the wall.
  const { water, floorZ } = d.house;
  const axle =
    water === undefined
      ? Math.max(-drop + radius - 0.45, -drop * 0.5)
      : water - floorZ + radius - 0.5;
  d.put('mill-wheel', onRun(run, run.length * 0.5, axle, 0.1), facing(run.out), [1, 1, 1], r, {
    spin: d.house.state === 'abandoned' ? 0 : wheelSpin((d.house.flow ?? 0) * run.ax[0], radius),
  });
  d.solid(
    'wheel',
    'block',
    run,
    run.length / 2 - radius,
    run.length / 2 + radius,
    0,
    info.size[2],
    -drop - 0.5,
    axle + radius,
  );
}

/** A lantern under its own little roof, astride the ridge. */
function ridgeLamp(d: Draft, r: Rng, f: Features): void {
  const { main } = d.shape;
  if (main.pitch < 0.05) return;
  const { a0, a1, mid } = spansOf(main);
  const a = (a0 + a1) / 2;
  const at: V3 = main.ridge === 'x' ? [a, main.top, mid] : [mid, main.top, a];
  const id = d.pack.props?.['ridge-lantern'] ?? 'ridge-lantern';
  const k = d.put(id, at, facing(OUT.front), [1, 1, 1], r);
  f.lamps.push({ part: k, at: d.part(id).info.anchors.lamp ?? [0, 0.5, 0] });
}

/** The height that stays clear under eaves or a story's end, `out` m before the door's wall. */
function under(d: Draft, door: MainDoor, out: number): number {
  const { mass, level, run } = door.piece;
  const h = level.y0 + level.h;
  const flank = mass.ridge === 'x' ? run.side === 'front' : run.side !== 'front';
  if (!flank || mass.levels.length > 1 || mass.pitch < 0.05) return h;
  return h - exact.tan(mass.pitch) * Math.min(out, d.shape.roof.rule.eaves);
}

/** A trade's sign and a lantern beside the door. */
function hang(d: Draft, w: Walls, f: Features): void {
  // An entry brings its own lantern, and fills the wall under the eaves.
  if (!standing(d) || !w.door || d.house.state === 'abandoned' || d.rule.entry) return;
  const r = d.rng.fork('sign');
  const { door } = w;
  const { run } = door.piece;
  const doorWidth = d.pack.massive ? door.width + 0.7 : d.part(d.rule.door).info.size[0];
  const wide = d.rule.porch === 'wide' ? d.part(porchId(d)).info.size[0] : doorWidth;
  // On the side of the door that has room for it.
  let side = r.chance(0.5) ? 1 : -1;
  const at = door.s + side * (wide / 2 + 0.45);
  if (at < 0.35 || at > run.length - 0.35) side = door.s > run.length / 2 ? -1 : 1;
  if (d.rule.extras.includes('sign') && (d.house.trade !== null || d.house.name !== null)) {
    const own = `sign-${(d.house.trade ?? '').replaceAll(' ', '-')}`;
    const id = d.part(own).real ? own : 'sign-bracket';
    const { info } = d.part(id);
    const grow = d.rule.interior ? 1.35 : 1;
    const s0 = door.s + side * (wide / 2 + 0.45);
    const s = Math.max(0.35, Math.min(run.length - 0.35, s0));
    const porch = d.rule.porch === 'none' ? 0 : d.part(porchId(d)).info.size[2];
    const top = under(d, door, info.size[2] * grow) - 0.1;
    const y = Math.min(top, 3.4) - info.size[1] * grow;
    let out = run.out;
    let k: number;
    if (d.pack.massive && door.piece.level.y0 !== 0) {
      // On the pier of the court's gate, over everybody's heads.
      const on = door.s + side * (door.width / 2 + 0.23);
      const up = door.piece.level.y0 + 2.86 - info.size[1] * grow;
      k = d.put(id, onRun(run, on, up, 0.1), facing(out), [grow, grow, grow], r);
    } else if (y >= 1.7) k = d.put(id, onRun(run, s, y, 0.05), facing(out), [grow, grow, grow], r);
    else {
      // Under low eaves or beside a deep porch the sign has a post of its own, and faces the street.
      const off = Math.max(d.shape.roof.rule.eaves + 0.45, porch + 0.2);
      const ground = door.anchor.ground;
      const tall = 1.85 + info.size[1] * grow;
      // At the front corner nearest the door, clear of counters and windows.
      const end = door.s > run.length / 2 ? 1 : -1;
      const s = end > 0 ? run.length - 0.12 : 0.12;
      const at = onRun(run, s, 0, off);
      out = [run.ax[0] * end, 0, run.ax[2] * end];
      d.box(
        'sign post',
        'post',
        [at[0], ground + tall / 2 - 0.2, at[2]],
        [0.09, tall / 2 + 0.2, 0.09],
        {
          turn: turn(2, r.range(-0.04, 0.04)),
          chamfer: 0.03,
        },
      );
      d.solid(
        'post',
        'block',
        run,
        s - 0.09,
        s + 0.09,
        off - 0.09,
        off + 0.09,
        ground,
        ground + tall,
      );
      const from: V3 = [
        at[0] + out[0] * 0.05,
        ground + tall - 0.12 - info.size[1] * grow,
        at[2] + out[2] * 0.05,
      ];
      k = d.put(id, from, facing(out), [grow, grow, grow], r);
    }
    f.signs.push({
      part: k,
      at: info.anchors.sign ?? [0, info.size[1] / 2, info.size[2] / 2],
      out,
    });
  }
  const lampId = d.pack.props?.['lantern-bracket'] ?? 'lantern-bracket';
  if (d.pack.massive && door.piece.level.h < 1.9) return;
  if (d.house.wealth > 0.35 || d.rule.interior || d.rule.extras.length > 0) {
    const { info } = d.part(lampId);
    // On the other side than the sign; at a door many come to, on its side where the wall ends there.
    const open = d.rule.interior || d.rule.extras.length > 0;
    const s = (open ? [-side, side] : [-side])
      .map((q) => door.s + q * (doorWidth / 2 + 0.28))
      .find((q) => q >= 0.2 && q <= run.length - 0.2);
    if (s === undefined) return;
    const k = d.put(
      lampId,
      onRun(run, s, Math.min(1.75, under(d, door, info.size[2]) - info.size[1] - 0.05), 0.05),
      facing(run.out),
      [1, 1, 1],
      r,
      { lods: NEAR | 2 },
    );
    f.lamps.push({ part: k, at: info.anchors.lamp ?? [0, info.size[1] * 0.4, info.size[2] * 0.7] });
  }
}

/** Ivy up a bay or two of a wall with neither door nor window; half the houses have some. */
function ivy(d: Draft, w: Walls): void {
  const r = d.rng.fork('ivy');
  const many = r.int(4) - 1;
  const { size } = d.part('ivy-wall').info;
  for (let i = 0; i < many; i++) {
    const at = place(
      w,
      size[0],
      r.range(-6, 6),
      r.chance(0.5) ? ['left', 'back'] : ['right', 'front'],
    );
    if (!at) return;
    at.piece.taken.push([at.s - size[0] / 2, at.s + size[0] / 2]);
    const tall = r.range(0.75, 1.05) * Math.min(1, d.rule.ground / size[1]);
    d.put(
      'ivy-wall',
      onRun(at.piece.run, at.s, 0, 0.02),
      facing(at.piece.run.out),
      [1, tall, 1],
      r,
      {
        lods: NEAR | 2,
      },
    );
  }
}

/** What a fire or the years left inside open walls: charred beams, rubble, an earthen floor. */
function remains(d: Draft): void {
  if (standing(d)) return;
  const r = d.rng.fork('remains');
  for (const m of massesOf(d.shape)) {
    const l = m.levels[0]!;
    d.face([l.x0, 0.01, l.z1, l.x1, 0.01, l.z1, l.x1, 0.01, l.z0, l.x0, 0.01, l.z0], 'earth', {
      cut: 0,
      shade: 0.8,
    });
    const burnt = d.house.state === 'burnt';
    const n = burnt ? 4 + r.int(4) : 2 + r.int(3);
    for (let i = 0; i < n; i++) {
      // Fallen beams, one end on the ground and one on a wall or a heap.
      const long = r.range(1.4, Math.min(3.4, (l.z1 - l.z0) * 0.7));
      const tilt = r.range(0.05, 0.5);
      const yaw = r.range(0, Math.PI);
      const x = r.range(l.x0 + 1.2, l.x1 - 1.2);
      const z = r.range(l.z0 + 1, l.z1 - 1);
      const q: Quat = quatMul(turn(1, yaw), turn(2, tilt));
      d.box('beam', 'post', [x, 0.12 + (exact.sin(tilt) * long) / 2, z], [long / 2, 0.11, 0.11], {
        turn: q,
        chamfer: 0.02,
      });
    }
    // Posts that outlived their walls.
    for (const side of SIDES) {
      if (m.sides[side] !== 'free') continue;
      const run = runOf(l, side);
      for (const b of baysOf(run.length, d.bay, false)) {
        if (!r.chance(0.4)) continue;
        const h = l.h * r.range(0.6, 1.05);
        const at = onRun(run, b.at - b.width / 2 + 0.1, h / 2, -0.12);
        d.box('post', 'post', at, [0.12, h / 2, 0.12], {
          turn: turn(r.chance(0.5) ? 0 : 2, r.range(-0.06, 0.06)),
          chamfer: 0.04,
        });
      }
    }
    const heaps = 3 + r.int(4);
    for (let i = 0; i < heaps; i++) {
      const x = r.range(l.x0 + 0.6, l.x1 - 0.6);
      const z = r.range(l.z0 + 0.6, l.z1 - 0.6);
      const s = r.range(0.25, 0.6);
      d.box('rubble', r.chance(0.6) ? 'stone' : 'earth', [x, s * 0.2, z], [s, s * 0.45, s * 0.8], {
        turn: turn(1, r.range(0, 3)),
        chamfer: s * 0.25,
      });
    }
  }
}

/** Everything beside walls, windows and roofs. */
export function composeFeatures(d: Draft, w: Walls, roofs: Roofs): Features {
  const f: Features = { smokes: [], lamps: [], signs: [], doors: [] };
  gear(d, w, f);
  byreDoor(d, w, f);
  if (w.door && d.rule.entry && standing(d)) entry(d, w.door, f);
  else if (w.door) porch(d, w.door, f);
  // Leaves that stand open are walked round.
  if (w.door?.anchor.open && w.door.anchor.part >= 0) partSolids(d, w.door.anchor.part, 'door');
  if (d.shape.bay) roundBay(d, d.shape.bay, false);
  for (const e of d.shape.ends ?? []) roundBay(d, e, true);
  leanTo(d);
  dormers(d, roofs);
  chimneys(d, f);
  vents(d, f, w.door);
  rakingPosts(d, w);
  const gate = d.shape.roof.rule.terrace && standing(d) ? composeTerraces(d, w, f) : null;
  if (gate) f.gate = gate;
  hang(d, gate ? { ...w, door: gate } : w, f);
  if (d.rule.extras.includes('ivy') && standing(d)) ivy(d, w);
  if (d.pack.massive && !standing(d)) {
    const way = composeRuin(d, w);
    if (way) f.doors.push(way.anchor);
  } else remains(d);
  return f;
}

export type { SignAnchor };
