/**
 * A house on posts (P-069, WP-2.212): its posts and beams, the floor with its verandas and rails,
 * the ladder or stair up to it, light walls between posts, what is kept under it and on it, and
 * its far shell. It takes the place of the ordinary walls, features and accents for a rule with
 * `raised`; the shape and the warp are the common ones.
 */
import type { Rng } from '../../../core/rng';
import { facing, onRun, runOf, type Draft, type Run } from './composeDraft';
import { partSolids, type Features } from './composeFeatures';
import { farRaisedRoofs, layGables, layRaisedRoofs, planRaisedRoofs } from './composeRaisedRoof';
import { FAR, skirtOf, type DoorAnchor, type V3 } from './composeTypes';
import { slotOf, standing, WALL_PART } from './composeWalls';
import { UNDER } from './grammarRaised';
import { rectOf, SIDES, type Rect, type Side } from './grammarMasses';
import { quatMul, turn, UPRIGHT, type Quat } from './warp';

/** The top of the beams under the floor (m under its top), and how deep posts go in the ground. */
const BEAM = 0.155;
const ROOT = 0.6;
/** Posts stand this far inside the floor's edge (m), and no farther apart than `APART`. */
const INSET = 0.18;
const APART = 3.1;
/** Half the way up's width, with a hand's room beside it (m). */
const WAY = { stair: 0.85, ladder: 0.6 };
/** One flight as the kit has it: the run of one meter down (m); and the hidden treads' rise. */
const RUN = { stair: 0.86, ladder: 0.5 };
const TREAD = { stair: 0.25, ladder: 0.28 };
const RAIL = 0.95;
/** Under a floor lower than this over the ground nobody walks upright (m). */
const HEADROOM = 2.3;

export interface RaisedParts extends Features {
  doors: DoorAnchor[];
}

export function composeRaised(d: Draft): RaisedParts {
  const out: RaisedParts = { smokes: [], lamps: [], signs: [], doors: [] };
  const up = standing(d);
  const grid = frame(d, up);
  climb(d);
  if (up) {
    const roofs = planRaisedRoofs(d);
    layRaisedRoofs(d, roofs);
    if (!d.shape.raised!.rule.open) walls(d, out);
    layGables(d);
    verandas(d);
    keep(d, grid);
    trade(d, out);
    farRaisedRoofs(d, roofs);
  } else wreck(d);
  far(d, grid, up);
  return out;
}

/** The ground before the house (m under its floor). */
const groundOf = (d: Draft): number => -d.shape.front;
/** Whether the ground under it is level enough to keep things on. */
const levelUnder = (d: Draft): boolean =>
  d.shape.drop - d.shape.front < 0.45 && (d.house.rise ?? 0) < 0.45;

/** Where posts stand along one axis: at the ends, on the room's walls, and between. */
function stations(lo: number, hi: number, inner: number[]): number[] {
  const marks = [lo + INSET, hi - INSET];
  for (const m of inner) if (m - lo > 0.75 && hi - m > 0.75) marks.push(m);
  marks.sort((a, b) => a - b);
  const out: number[] = [marks[0]!];
  for (let i = 1; i < marks.length; i++) {
    const from = marks[i - 1]!;
    const gap = marks[i]! - from;
    const n = Math.max(1, Math.ceil(gap / APART));
    for (let k = 1; k <= n; k++) out.push(from + (gap * k) / n);
  }
  return out;
}

interface Grid {
  xs: number[];
  zs: number[];
}

/** Bays of about the kit's width that fill `length` (m): their middles and their width. */
function bays(d: Draft, length: number): { at: number[]; width: number } {
  const n = Math.max(1, Math.round(length / d.bay));
  return { at: Array.from({ length: n }, (_, i) => ((i + 0.5) * length) / n), width: length / n };
}

/** Posts, beams and the floor on them. */
function frame(d: Draft, up: boolean): Grid {
  const { drop, raised } = d.shape;
  const { floor, room, rule } = raised!;
  const r = d.rng.fork('frame');
  const xs = stations(floor.x0, floor.x1, [room.x0, room.x1]);
  const zs = stations(floor.z0, floor.z1, [room.z0, room.z1]);
  const ground = groundOf(d);
  const foot = -drop - ROOT;
  const [, tall] = d.part('stilt-post').info.size;
  const spin = (): Quat => turn(1, r.range(0, 6.28));
  const lost = d.house.state === 'ruined' ? 0.45 : d.house.state === 'burnt' ? 0.3 : 0;
  for (const x of xs)
    for (const z of zs) {
      const top = -BEAM - 0.22;
      const broken = !up && r.chance(lost);
      const end = broken ? ground + r.range(0.4, 1.6) : top;
      const k = 1 + r.range(-0.12, 0.12);
      d.put('stilt-post', [x, foot, z], spin(), [k, (end - foot) / tall, k], r);
      if (levelUnder(d)) d.put('foot-stone', [x, ground, z], spin(), [1, 1, 1], r);
      d.outside.push({
        what: 'post',
        cls: 'block',
        x,
        z,
        halfX: 0.15,
        halfZ: 0.15,
        base: foot,
        top: Math.min(end, -UNDER + 0.1),
      });
    }
  const w = floor.x1 - floor.x0;
  const l = floor.z1 - floor.z0;
  // Its beams stop a head, clear of the way up, which rises to the floor's edge.
  if (-ground < HEADROOM && -ground > 0.5)
    d.outside.push({
      what: 'beams',
      cls: 'block',
      x: (floor.x0 + floor.x1) / 2,
      z: (floor.z0 + floor.z1) / 2 - 0.25,
      halfX: w / 2 - 0.1,
      halfZ: l / 2 - 0.35,
      base: -UNDER,
      top: -0.06,
    });
  const bx = bays(d, w);
  const bz = bays(d, l);
  for (const z of zs)
    for (const x of bx.at)
      if (up || r.chance(0.6))
        d.put('beam-bay', [floor.x0 + x, -BEAM, z], UPRIGHT, [bx.width / d.bay, 1, 1], r);
  for (const x of bx.at)
    for (const z of bz.at) {
      if (!up && r.chance(lost + 0.1)) continue;
      const at: V3 = [floor.x0 + x, 0, floor.z0 + z];
      d.put('floor-bay', at, UPRIGHT, [bx.width / d.bay, 1, bz.width / d.bay], r);
      d.outside.push({
        what: 'deck',
        cls: 'floor',
        x: at[0],
        z: at[2],
        halfX: bx.width / 2,
        halfZ: bz.width / 2,
        base: -0.06,
        top: 0,
      });
    }
  for (const side of SIDES) {
    const run = runOf(floor, side);
    const b = bays(d, run.length);
    for (const s of b.at)
      if (up || r.chance(0.5)) d.onWall('edge-bay', run, s, 0, { width: b.width }, r);
  }
  if (!up) return { xs, zs };

  // Posts at the room's corners carry the tall roof; without walls, all round it.
  const eaves = d.shape.main.eaves;
  const rx = rule.open ? xs.filter((x) => x > room.x0 - 0.3 && x < room.x1 + 0.3) : [];
  const rz = rule.open ? zs.filter((z) => z > room.z0 - 0.3 && z < room.z1 + 0.3) : [];
  const inner: [number, number][] = rule.open
    ? rx.flatMap((x) =>
        rz.filter((z) => edge(x, rx) || edge(z, rz)).map((z): [number, number] => [x, z]),
      )
    : [
        [room.x0, room.z0],
        [room.x0, room.z1],
        [room.x1, room.z0],
        [room.x1, room.z1],
      ];
  for (const [x, z] of inner) {
    d.put('corner-post', [x, 0, z], UPRIGHT, [1, eaves / 3, 1], r);
    if (rule.open) standAt(d, x, z, 0.13, eaves);
  }
  for (const side of SIDES) {
    const run = runOf(room, side);
    const b = bays(d, run.length);
    for (const s of b.at)
      d.put('beam-bay', onRun(run, s, eaves, -0.1), facing(run.out), [b.width / d.bay, 0.9, 1], r);
    if (raised!.deep[side] || !d.kit) continue;
    for (let i = 0; i <= b.at.length; i++)
      d.onWall('eave-strut', run, Math.min(run.length, i * b.width), eaves, {}, r);
  }
  return { xs, zs };
}

const edge = (v: number, all: number[]): boolean => v === all[0] || v === all[all.length - 1];

function standAt(d: Draft, x: number, z: number, half: number, top: number): void {
  d.outside.push({
    what: 'post',
    cls: 'block',
    x,
    z,
    halfX: half,
    halfZ: half,
    base: -0.02,
    top,
  });
}

/**
 * What stands on the floor of a house that has fallen: some of the posts that carried its roof,
 * leaning, a rafter or two against them, low pieces of wall and the thatch where it came down.
 */
function wreck(d: Draft): void {
  const { room } = d.shape.raised!;
  const r = d.rng.fork('wreck');
  const burnt = d.house.state === 'burnt';
  const lean = (): Quat => quatMul(turn(0, r.range(-0.1, 0.1)), turn(2, r.range(-0.1, 0.1)));
  const [mx, mz] = [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2];
  for (const x of [room.x0, mx, room.x1])
    for (const z of [room.z0, mz, room.z1]) {
      if ((x === mx && z === mz) || r.chance(burnt ? 0.45 : 0.25)) continue;
      const high = burnt ? r.range(0.4, 1.9) : r.range(1.1, 3.1);
      d.put('corner-post', [x, -0.02, z], lean(), [1, high / 3, 1], r);
      standAt(d, x, z, 0.14, high);
      if (high < 2 || r.chance(0.4)) continue;
      // A rafter from the post's head down to the floor inside.
      const yaw = turn(1, r.range(-0.5, 0.5) + (x > mx ? Math.PI : 0));
      const long = d.bay / 2;
      const pitch = -0.75;
      const at: V3 = [x + (x > mx ? -1 : 1) * long * 0.73, long * 0.7, z];
      d.put('beam-bay', at, quatMul(yaw, turn(2, pitch)), [1, 0.6, 0.6], r);
    }
  for (const side of SIDES) {
    if (burnt || side === 'front') continue;
    const run = runOf(room, side);
    const b = bays(d, run.length);
    const part = WALL_PART[d.shape.main.levels[0]!.kind];
    for (const s of b.at)
      if (r.chance(0.55))
        d.onWall(part, run, s, 0, { width: b.width, height: r.range(0.5, 1.5) }, r);
  }
  const [w, l] = [room.x1 - room.x0, room.z1 - room.z0];
  const heaps = Math.round((w * l) / (burnt ? 9 : 4));
  for (let i = 0; i < heaps; i++) {
    const at: V3 = [
      mx + (r.nextFloat() - 0.5) * (w - 1.6),
      0.06 + 0.2 * r.nextFloat(),
      mz + (r.nextFloat() - 0.5) * (l - 1.4),
    ];
    const lies = quatMul(
      turn(1, r.range(0, 6.28)),
      quatMul(turn(0, r.range(-0.2, 0.35)), turn(2, r.range(-0.16, 0.16))),
    );
    d.put('palm-field', at, lies, [r.range(0.5, 0.9), 1, r.range(0.8, 1.2)], r);
  }
}

/** The way up from the ground before the house: drawn flights, and treads under them. */
function climb(d: Draft): void {
  const { floor, room, rule, way, deep } = d.shape.raised!;
  const run = runOf(floor, 'front');
  const s = way - floor.x0;
  const high = d.shape.front;
  if (high < 0.3) return;
  const r = d.rng.fork('way up');
  const n = Math.max(1, Math.round(high));
  const k = high / n;
  const part = rule.way === 'stair' ? 'stair-flight' : 'ladder-flight';
  const reach = RUN[rule.way];
  const turned = facing(run.out);
  for (let i = 0; i < n; i++) {
    const at = onRun(run, s, -i * k, 0.05 + i * k * reach);
    d.put(part, at, turned, [1, k, k], r);
    if (rule.way === 'stair')
      for (const side of [-1, 1])
        d.put(
          'stair-hand',
          onRun(run, s + side * 0.7, -i * k, 0.05 + i * k * reach),
          turned,
          [1, k, k],
          r,
        );
  }
  const steps = Math.ceil(high / TREAD[rule.way]);
  const rise = high / steps;
  const tread = (high * reach) / steps;
  const half = WAY[rule.way] - 0.1;
  // The first tread is level with the floor and closes the joint to it.
  for (let i = 0; i < steps; i++) {
    const top = -i * rise;
    const off0 = i === 0 ? -0.1 : 0.05 + (i - 0.5) * tread;
    d.solid(
      'stair',
      'floor',
      run,
      s - half,
      s + half,
      off0,
      0.05 + (i + 0.5) * tread,
      top - 0.05,
      top,
    );
  }
  const inside = Math.max(0.5, deep.front * 0.55);
  d.climbs.push({
    foot: onRun(run, s, -high, 0.05 + high * reach + 0.35),
    landing: onRun(run, s, 0, -0.35),
    terrace: [way, 0, Math.max(room.z1 + 0.4, floor.z1 - inside)],
  });
}

/** Walls of mats, bamboo or planks between the posts, their door and windows. */
function walls(d: Draft, out: RaisedParts): void {
  const { main, raised } = d.shape;
  const r = d.rng.fork('walls');
  const level = main.levels[0]!;
  for (const side of SIDES) {
    const run = runOf(rectOf(main), side);
    const b = bays(d, run.length);
    for (const s of b.at)
      d.onWall(WALL_PART[level.kind], run, s, 0, { width: b.width, height: level.h }, r);
    let door = -10;
    if (side === 'front') {
      door = raised!.way - run.x;
      const info = d.part(d.rule.door).info;
      const [width, height] = info.opening ?? [1, 2.1];
      const part = d.onWall(d.rule.door, run, door, 0, {}, r, {
        tint: { cloth: dyeOf(d, r), canvas: dyeOf(d, r) },
      });
      out.doors.push({
        at: onRun(run, door, 0),
        out: run.out,
        width,
        height,
        main: true,
        ground: 0,
        open: false,
        part,
      });
    }
    const size = d.part(d.rule.window).info.size[0];
    for (const s of b.at) {
      if (b.width < size + 0.1 || !r.chance(d.rule.windows ?? 0.4)) continue;
      if (Math.abs(s - door) < size / 2 + 0.85) continue;
      d.onWall(d.rule.window, run, s, 0.85, {}, r);
    }
  }
}

/** The stretches of a side of the floor that lie open to the air, along its run. */
function openEdge(d: Draft, side: Side): { run: Run; from: number; to: number }[] {
  const { floor, room, deep } = d.shape.raised!;
  const run = runOf(floor, side);
  if (deep[side]) return [{ run, from: 0, to: run.length }];
  const wall = runOf(room, side);
  const s0 = Math.abs(wall.x - run.x) + Math.abs(wall.z - run.z);
  return [
    { run, from: 0, to: s0 },
    { run, from: s0 + wall.length, to: run.length },
  ].filter((q) => q.to - q.from > 0.5);
}

/** The verandas' posts, the plate on them and their rails, but for the gap at the way up. */
function verandas(d: Draft): void {
  const { deep, skirt, rule, way, floor } = d.shape.raised!;
  const r = d.rng.fork('verandas');
  const [, made] = d.part(rule.post).info.size;
  const gap = WAY[rule.way] + 0.12;
  const s0 = way - floor.x0;
  for (const side of SIDES) {
    if (deep[side]) {
      const run = runOf(floor, side);
      // Under the skirt's lower face at the posts, and the plate between.
      const head = skirt.y - skirt.fall + (skirt.fall * INSET) / deep[side] - 0.1;
      const marks = stations(0, run.length, []);
      for (const m of marks) {
        const by = side === 'front' && Math.abs(m - s0) < gap + 0.1;
        const s = by ? s0 + (m < s0 ? -1 : 1) * (gap + 0.1) : m;
        if (s < 0.1 || s > run.length - 0.1) continue;
        const at = onRun(run, s, 0, -INSET);
        d.put(rule.post, at, facing(run.out), [1, (head - 0.2) / made, 1], r);
        standAt(d, at[0], at[2], 0.09, head - 0.2);
      }
      const b = bays(d, run.length);
      for (const s of b.at)
        d.put(
          'beam-bay',
          onRun(run, s, head, -INSET),
          facing(run.out),
          [b.width / d.bay, 0.85, 0.75],
          r,
        );
    }
    if (!rule.rail) continue;
    for (const q of openEdge(d, side)) {
      const cuts: [number, number][] =
        side === 'front'
          ? [
              [q.from, s0 - gap],
              [s0 + gap, q.to],
            ]
          : [[q.from, q.to]];
      for (const [a, z] of cuts) {
        if (z - a < 0.3) continue;
        const b = bays(d, z - a);
        for (const s of b.at)
          d.put(
            rule.rail,
            onRun(q.run, a + s, 0, -0.1),
            facing(q.run.out),
            [b.width / d.bay, 1, 1],
            r,
          );
        d.solid('rail', 'block', q.run, a, z, -0.16, -0.04, -0.02, RAIL);
      }
    }
  }
}

/** Stands a thing on the ground or a floor, turned by quarters, with its collision boxes. */
function stand(d: Draft, id: string, at: V3, quarter: number, r: Rng): void {
  const jog = quatMul(turn(1, (quarter * Math.PI) / 2), UPRIGHT);
  partSolids(d, d.put(id, at, jog, [1, 1, 1], r), id);
}

/** What is kept in the dry under the floor, on the veranda and before the house. */
function keep(d: Draft, grid: Grid): void {
  const { deep, floor, room, rule, way } = d.shape.raised!;
  if (d.house.state === 'abandoned') return;
  const r = d.rng.fork('goods');
  const ground = groundOf(d);
  const span = (id: string) => d.part(id).info.size;
  if (levelUnder(d)) {
    // Between two rows of posts one can walk the house's length: things stand in those lanes.
    const { zs } = grid;
    const lanes = zs
      .slice(1)
      .map((z, i) => ({ z: (z + zs[i]!) / 2, wide: z - zs[i]!, from: floor.x0 }));
    // The front lane stays free before the way up, for the weaver and for whoever comes.
    // Under a floor close to the ground go low things alone, and no hens.
    const low = -ground < 1.5;
    if (rule.pen && r.chance(rule.pen) && !low) pen(d, grid, r.fork('pen'));
    let many = Math.round(r.range(rule.many[0], rule.many[1] + 0.99) - 0.5);
    const list = low
      ? rule.under.filter((id) => span(id)[1] < -ground - UNDER)
      : [...rule.under];
    while (many-- > 0 && list.length) {
      const id = list.splice(r.int(list.length), 1)[0]!;
      const [w, , deepness] = span(id);
      const free = lanes.filter((q) => q.wide > deepness + 0.35 && floor.x1 - q.from > w + 0.9);
      if (!free.length) continue;
      const lane = r.pick(free);
      const x = lane.from + 0.4 + w / 2 + r.range(0, Math.min(1.5, floor.x1 - lane.from - w - 0.8));
      stand(d, id, [x, ground, lane.z + r.range(-0.12, 0.12)], r.chance(0.5) ? 0 : 2, r);
      lane.from = x + w / 2 + 0.3;
    }
    // Before the house, on the side with more room.
    const right = floor.x1 - way > way - floor.x0;
    const [a, b] = right ? [way + 1.1, floor.x1] : [floor.x0, way - 1.1];
    const yard = rule.yard.filter((id) => span(id)[0] < b - a);
    if (yard.length && r.chance(0.75)) {
      const id = r.pick(yard);
      const [w, , t] = span(id);
      const x = right
        ? b - w / 2 - r.range(0, b - a - w) * 0.5
        : a + w / 2 + r.range(0, b - a - w) * 0.5;
      stand(d, id, [x, ground, floor.z1 + t / 2 + 0.55], 0, r);
    }
  }
  // Against the room's front, away from its door.
  const front = runOf(room, 'front');
  const door = way - front.x;
  let left = 0.25;
  for (const id of shuffled(rule.on, r)) {
    const [w, , t] = span(id);
    if (t > deep.front - 0.75) continue;
    if (left + w > door - 0.8 && left < door + 0.8) left = Math.max(left, door + 0.85);
    if (left + w > front.length - 0.1) break;
    stand(d, id, [front.x + left + w / 2, 0, room.z1 + t / 2 + 0.12], 0, r);
    left += w + r.range(0.4, 1.6);
  }
  if (!rule.rail || !r.chance(0.55)) return;
  const w = span('veranda-cloth')[0];
  const at = way > (floor.x0 + floor.x1) / 2 ? floor.x0 + 0.4 + w / 2 : floor.x1 - 0.4 - w / 2;
  if (Math.abs(at - way) > w / 2 + 1)
    d.put('veranda-cloth', [at, 0.9, floor.z1 - 0.1], UPRIGHT, [1, 1, 1], r, {
      tint: { cloth: dyeOf(d, r), canvas: dyeOf(d, r) },
    });
}

/** One of the settlement's own cloth colors, seldom the undyed one that comes first. */
function dyeOf(d: Draft, r: Rng): string {
  const [plain, ...dyed] = d.pack.palette.cloth ?? [];
  return dyed.length && r.chance(0.8) ? r.pick(dyed) : (plain ?? d.colors.cloth);
}

function shuffled(list: readonly string[], r: Rng): string[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A corner of the ground under the house, fenced for the hens. */
function pen(d: Draft, { xs, zs }: Grid, r: Rng): void {
  const right = r.chance(0.5);
  const x0 = right ? xs[xs.length - 2]! : xs[0]!;
  const x1 = right ? xs[xs.length - 1]! : xs[1]!;
  const rect: Rect = { x0, x1, z0: zs[0]!, z1: zs[1]! };
  const ground = groundOf(d);
  for (const side of SIDES) {
    const run = runOf(rect, side);
    d.onWall('pen-bay', run, run.length / 2, ground, { width: run.length }, r);
    d.solid('pen', 'block', run, 0, run.length, -0.06, 0.06, ground, ground + 1.1);
  }
  stand(d, 'hen-basket', [(x0 + x1) / 2, ground, (rect.z0 + rect.z1) / 2], 0, r);
}

/** Lamps, a sign, a shop's bench and the guild's red. */
function trade(d: Draft, out: RaisedParts): void {
  const { floor, room, rule, way, skirt } = d.shape.raised!;
  const has = (what: string) => d.rule.extras.includes(what);
  const r = d.rng.fork('trade');
  const lamp = (part: number, id: string) => {
    const at = d.part(id).info.anchors.lamp;
    if (at) out.lamps.push({ part, at });
  };
  const front = runOf(rule.open ? floor : room, 'front');
  const door = way - front.x;
  if (!rule.open && (has('lamp') || r.chance(0.3 + 0.5 * d.house.wealth)))
    lamp(d.onWall('lantern-basket', front, door + 1.0, 1.75, {}, r), 'lantern-basket');
  const edge0 = runOf(floor, 'front');
  const s = way - floor.x0;
  const ground = groundOf(d);
  if (has('sign')) {
    const side = s > edge0.length / 2 ? -1 : 1;
    const part = d.onWall('sign-bracket', edge0, s + side * 1.15, 1.05, { off: -0.05 }, r);
    const at = d.part('sign-bracket').info.anchors.sign;
    if (at) out.signs.push({ part, at, out: edge0.out });
  }
  if (has('lamp') && levelUnder(d))
    for (const side of [-1, 1]) {
      const at: V3 = [way + side * 1.15, ground, floor.z1 + d.shape.front * RUN[rule.way] + 0.1];
      const part = d.put('lamp-stake', at, UPRIGHT, [1, 1, 1], r);
      partSolids(d, part, 'lamp-stake');
      lamp(part, 'lamp-stake');
    }
  if (has('counter') && levelUnder(d)) {
    // Its goods lie at the street, in the shade under the floor's edge.
    const [w] = d.part('shop-counter').info.size;
    const right = s < edge0.length / 2;
    const at = right ? s + 1.1 + w / 2 : s - 1.1 - w / 2;
    if (at - w / 2 > 0 && at + w / 2 < edge0.length)
      partSolids(d, d.onWall('shop-counter', edge0, at, ground, { off: -0.25 }, r), 'counter');
  }
  if (has('bowl')) stand(d, 'water-bowl', [0, 0, (room.z0 + room.z1) / 2], 0, r);
  if (!has('guild')) return;
  for (const side of [-1, 1]) {
    const at: V3 = [way + side * 2.6, ground, floor.z1 + 0.9];
    if (at[0] < floor.x0 + 0.4 || at[0] > floor.x1 - 0.4) continue;
    partSolids(d, d.put('guild-mast', at, UPRIGHT, [side, 1, 1], r), 'guild-mast');
  }
  // On the gable over the way up, or on the wall beside the door where the roof is hipped.
  const { main, raised } = d.shape;
  if (main.ridge === 'z' && !raised!.hip) {
    const wall = runOf(room, 'front');
    d.onWall('guild-banner', wall, wall.length / 2, main.eaves + 0.1, { off: 0.02 }, r);
  } else
    for (const side of [-1, 1])
      d.onWall('guild-banner', front, door + side * 1.9, skirt.y - 0.2 - 3.1, { height: 3.1 }, r);
}

/** The far shell under the roof: walls, the floor's slab, and the posts that keep the gap open. */
function far(d: Draft, { xs, zs }: Grid, up: boolean): void {
  const { main, raised, drop } = d.shape;
  const { floor, rule, deep, skirt } = raised!;
  if (up && !rule.open)
    for (const side of SIDES) {
      const run = runOf(rectOf(main), side);
      const at = (s: number, y: number) => onRun(run, s, y);
      d.face(
        [...at(0, 0), ...at(run.length, 0), ...at(run.length, main.eaves), ...at(0, main.eaves)],
        slotOf(main.levels[0]!.kind),
        { cut: 5, lods: FAR, shade: deep[side] ? 0.42 : 0.58 },
      );
    }
  d.box(
    'floor',
    'post',
    [0, -0.17, 0],
    [(floor.x1 - floor.x0) / 2, 0.16, (floor.z1 - floor.z0) / 2],
    { lods: FAR, shade: 0.9 },
  );
  const foot = -drop - Math.min(ROOT, skirtOf(d.house));
  const shaft = (x: number, z: number, y0: number, y1: number, half: number) =>
    d.box('post', 'post', [x, (y0 + y1) / 2, z], [half, (y1 - y0) / 2, half], {
      lods: FAR,
      shade: 0.85,
    });
  // The outer ones, and few of them: what is seen is that there is air under the house.
  const thin = (v: number[]) =>
    v.length > 4 ? v.filter((_, i) => i % 2 === 0 || i === v.length - 1) : v;
  const fx = thin(xs);
  const fz = thin(zs);
  for (const x of fx)
    for (const z of fz) if (edge(x, fx) || edge(z, fz)) shaft(x, z, foot, -0.3, 0.15);
  if (!up) return;
  const head = skirt.y - skirt.fall;
  for (const side of SIDES) {
    if (!deep[side] && !rule.open) continue;
    const run = runOf(deep[side] ? floor : rectOf(main), side);
    for (const s of [INSET, run.length / 2, run.length - INSET]) {
      if (side === 'front' && Math.abs(s + floor.x0 - raised!.way) < 0.9) continue;
      const at = onRun(run, s, 0, -INSET);
      shaft(at[0], at[2], 0, deep[side] ? head : main.eaves, 0.08);
    }
    if (rule.rail && deep[side] && side !== 'front') {
      const at = onRun(run, run.length / 2, 0.5, -0.1);
      const long = run.length / 2;
      const flat = Math.abs(run.ax[0]) > 0.5;
      d.box('rail', 'board', at, [flat ? long : 0.03, 0.4, flat ? 0.03 : long], {
        lods: FAR,
        shade: 0.8,
      });
    }
  }
}
