/**
 * The world's placed things as solids (WP-2.119): each function takes the placement the renderer
 * draws — the trees' instances, the cover's items, the bridge kit's parts, a town's plan, a tunnel
 * mouth's paving — and gives what a body meets, so a record stands where its model is drawn.
 *
 * The classes are WP-2.33's (D-119, D-557): grass, flowers, bushes and pebbles give nothing; a
 * stump, a stone or a shrub low enough to step on is `step`, with the decks and the stepping
 * stones; trunks, boulders, logs, walls, railings and kerbs are `block`.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { FloorKind } from '../forestFloor';
import type { CoverKind } from '../groundCover';
import type { TunnelRecord } from '../networks/tunnels';
import { INSTANCE_FLOATS } from '../placement/trees';
import type { TreeKind } from '../placement/trees';
import { shapeScale } from '../placement/treeShapes';
import type { GrownShape } from '../placement/treeShapes';
import { corners, footprintGround } from '../settlements/footing';
import type { GroundAt } from '../settlements/footing';
import { SettlementFrame } from '../settlements/frame';
import { LANDMARK_MODELS, landmarkAngle, WALL_KIT, wallLegs } from '../settlements/kit';
import { buildingColliders } from '../settlements/colliders';
import type { PackedPlan } from '../settlements/pack';
import { LandmarkKind, TowerShape } from '../settlements/types';
import type { Placement } from '../structures/bridges';
import { ROPE } from '../structures/bridges';
import type { BridgeRecord } from '../structures/bridgeRecords';
import { PAVING, pavedKerb, pavedStations } from '../structures/paving';
import { grownSolids } from './grownSolids';
import { modelBox, modelShapes } from './shapes';
import type { ModelShape } from './shapes';
import { box, round } from './solid';
import type { Solid } from './solid';

/** The records' tuning (m). */
export const OBSTACLE = {
  /** A top this low is stepped onto (`step`), as a stump of D-119; under `trace` it is nothing. */
  step: 0.35,
  trace: 0.15,
  /** Parts thinner than this (their radius) on a tree or an item of the cover are not met: twigs, roots. */
  twig: 0.12,
  /** A shrub (D-557: the step class): a tuft of stems this high and this wide a share of its scale. */
  shrubTop: 0.25,
  shrubRadius: 0.6,
  /** How high a grown tree's trunk is met, as a share of its height: past any body's reach. */
  grownTrunk: 0.4,
  /** How far under its own ground a solid's base reaches, so none stands off a slope; a town's further. */
  foot: 3,
  townFoot: 5,
  /** The ramp where a deck's end stands over the ground: its rise over run and its longest run (m). */
  rampGrade: 0.5,
  rampReach: 18,
  /** Ramps are laid for ends over the ground by more than `rampFrom` m, up to `rampTo` m. */
  rampFrom: 0.2,
  rampTo: 8,
} as const;

export type PutSolid = (s: Solid) => void;

const p0 = new Vec3d();
/** The lean of what stands level. */
const LEVEL = [0, 0] as const;

/** Height (m) of a planet-frame point over the sea-level sphere. */
const heightOf = (p: Readonly<Vec3d>, R: number): number => p.length() - R;

/**
 * Puts a model's shape under a frame: `foot` its origin (planet frame, m), `x` and `z` its unit
 * axes in the ground's plane, `scale` its size, `h` its origin's height (m).
 */
function putShape(
  s: ModelShape,
  what: string,
  cls: Solid['cls'],
  foot: Readonly<Vec3d>,
  h: number,
  x: Readonly<Vec3d>,
  z: Readonly<Vec3d>,
  scale: number,
  sink: number,
  put: PutSolid,
  lean: readonly [number, number] = LEVEL,
): void {
  const at = new Vec3d()
    .copy(foot)
    .addScaled(x, s.x * scale)
    .addScaled(z, s.z * scale);
  // What stands on the model's ground runs on into the drawn ground under it.
  const rise = (s.x * lean[0] + s.z * lean[1]) * scale;
  const base = h + rise + s.y0 * scale - (s.y0 <= 0.05 ? sink : 0);
  const top = h + rise + s.y1 * scale;
  if (s.r > 0) {
    put(round(what, cls, at, s.r * scale, base, top));
    return;
  }
  const along = new Vec3d(0, 0, 0).addScaled(x, exact.cos(s.yaw)).addScaled(z, exact.sin(s.yaw));
  const grade = exact.cos(s.yaw) * lean[0] + exact.sin(s.yaw) * lean[1];
  put(box(what, cls, at, along, s.halfLength * scale, s.halfWidth * scale, base, top, { grade }));
}

/** The tangents of an instance's frame at `up`, turned by its angle, as the instances' shaders have them. */
function instanceAxes(up: Readonly<Vec3d>, angle: number, tree: boolean): [Vec3d, Vec3d] {
  const t0 = new Vec3d()
    .copy(up)
    .cross(new Vec3d(0.0001, 1, 0.0002))
    .normalize();
  const t1 = new Vec3d().copy(up).cross(t0);
  const c = exact.cos(angle);
  const s = exact.sin(angle);
  const x = t0.clone().scale(c).addScaled(t1, s);
  const z = tree ? t1.clone().scale(c).addScaled(t0, -s) : t0.clone().scale(s).addScaled(t1, -c);
  return [x, z];
}

const trunks = new Map<TreeKind, readonly ModelShape[]>();
/** A tree kind's trunk: its shapes that stand on the ground. */
export function trunkOf(kind: TreeKind): readonly ModelShape[] {
  let t = trunks.get(kind);
  if (!t)
    trunks.set(
      kind,
      (t = modelShapes(kind).filter((s) => s.r >= OBSTACLE.twig && s.y0 < 0.5 && s.y1 > 2)),
    );
  return t;
}

/**
 * The trees of an instance list (`TreeInstances.lists`, about `origin`) whose feet `keep` takes:
 * every tall tree's trunk blocks, whatever its variant; a shrub is stepped through. With `shapes`,
 * the grown trees' (WP-2.248c), a trunk is as thick as its tree's own: `own` holds each tree's.
 */
export function treeSolids(
  key: string,
  data: Float32Array,
  origin: Readonly<Vec3d>,
  keep: (d: Readonly<Vec3d>) => boolean,
  put: PutSolid,
  shapes?: readonly GrownShape[],
  own?: Uint8Array,
): void {
  const kind = key.slice(0, key.indexOf('/')) as TreeKind;
  const trunk = trunkOf(kind);
  for (let o = 0; o + INSTANCE_FLOATS <= data.length; o += INSTANCE_FLOATS) {
    const d = p0.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
    if (!keep(d)) continue;
    const h = Math.max(data[o + 6]!, 0);
    const scale = data[o + 7]!;
    const foot = new Vec3d(origin.x + data[o]!, origin.y + data[o + 1]!, origin.z + data[o + 2]!);
    if (kind === 'tree-shrub') {
      const r = OBSTACLE.shrubRadius * scale;
      put(round('shrub', 'step', foot, r, h - OBSTACLE.foot, h + OBSTACLE.shrubTop, true));
      continue;
    }
    const grown = shapes?.[own?.[o / INSTANCE_FLOATS] ?? 0];
    if (grown) {
      const s = shapeScale(kind, grown, scale);
      const top = h + grown.height * OBSTACLE.grownTrunk * s;
      put(round('tree', 'block', foot, grown.girth * s, h - OBSTACLE.foot, top));
      continue;
    }
    const [x, z] = instanceAxes(d.clone(), data[o + 8]!, true);
    for (const s of trunk) putShape(s, 'tree', 'block', foot, h, x, z, scale, OBSTACLE.foot, put);
  }
}

/** The kinds of ground cover a body meets; the rest give nothing. */
const COVER_WHAT: Partial<Record<CoverKind | FloorKind, string>> = {
  'cover-boulder-small': 'rock',
  'cover-boulder': 'rock',
  'cover-boulder-large': 'rock',
  'cover-boulder-lichen': 'rock',
  'cover-slab': 'rock',
  'cover-stump': 'stump',
  'cover-log-3': 'log',
  'cover-log-6': 'log',
  // The forest floor's (WP-2.231a); what grows on it, its branches and its moss give nothing.
  'floor-boulder': 'rock',
  'floor-boulder-tall': 'rock',
  'floor-boulder-low': 'rock',
  'floor-erratic': 'rock',
  'floor-stump': 'stump',
  'floor-log': 'log',
  'floor-nurse': 'log',
  'floor-giant-fir': 'log',
  'floor-giant-broad': 'log',
  'floor-snag': 'tree',
};
export const COVER_OBSTACLES = Object.keys(COVER_WHAT) as readonly (CoverKind | FloorKind)[];

/**
 * An item of the cover or the forest's floor on the ground: rocks, stumps and logs by their height
 * over it, `lean` what its frame rises per meter along its own x and z.
 */
export function coverSolid(
  kind: CoverKind | FloorKind,
  foot: Readonly<Vec3d>,
  up: Readonly<Vec3d>,
  h: number,
  scale: number,
  angle: number,
  put: PutSolid,
  lean: readonly [number, number] = LEVEL,
): void {
  const what = COVER_WHAT[kind];
  if (!what) return;
  const [x, z] = instanceAxes(up, angle, false);
  for (const s of modelShapes(kind)) {
    if ((s.r || s.halfWidth) < OBSTACLE.twig) continue;
    const top = s.y1 * scale;
    if (top < OBSTACLE.trace) continue;
    const cls = top <= OBSTACLE.step ? 'step' : 'block';
    putShape(s, what, cls, foot, h, x, z, scale, OBSTACLE.foot, put, lean);
  }
}

/** A stretched part of a kit (`Placement`) as one upright box: `b` in the part's own frame. */
function putPart(
  p: Placement,
  b: Pick<ModelShape, 'x' | 'z' | 'y0' | 'y1' | 'halfLength' | 'halfWidth'>,
  what: string,
  cls: Solid['cls'],
  R: number,
  put: PutSolid,
  open = false,
): void {
  const c = p.at.clone().addScaled(p.x, b.x).addScaled(p.z, b.z);
  const up = c.clone().normalize();
  const rise = p.x.dot(up);
  const run = p.x.clone().addScaled(up, -rise);
  const len = run.length();
  if (len < 1e-6) return;
  const h = heightOf(c, R);
  const tall = p.y.dot(up);
  put(
    box(
      what,
      cls,
      up,
      run,
      b.halfLength * len,
      b.halfWidth * p.z.length(),
      h + b.y0 * tall,
      h + b.y1 * tall,
      { grade: rise / len, open },
    ),
  );
}

/** An upright post between two ends of a beam, where it stands: null for one that lies. */
function putPost(p: Placement, R: number, put: PutSolid): void {
  const up = p.at.clone().normalize();
  const rise = Math.abs(p.x.dot(up));
  if (rise < 0.9 * p.x.length()) return;
  const h = heightOf(p.at, R);
  put(round('bridge', 'block', up, p.y.length() / 2, h - rise / 2, h + rise / 2));
}

/**
 * A ramp from a deck's end at `at` (unit), `h` m high, down to `surface`, `half` m to either side:
 * an end over the ground by more than a step would else be no way onto the deck. It is not drawn.
 * It follows `way`, the points of the path that comes to the end (outward), and past them, or with
 * none, runs on along `out`. None where the surface is unknown, close under the end or far below it.
 */
function putRamp(
  at: Readonly<Vec3d>,
  h: number,
  out: Readonly<Vec3d>,
  half: number,
  what: string,
  surface: (d: Readonly<Vec3d>) => number | null,
  R: number,
  put: PutSolid,
  way: readonly Vec3d[] = [],
): void {
  const d = new Vec3d();
  const from = new Vec3d().copy(at);
  const along = new Vec3d().copy(out);
  const on = (x: number) =>
    d
      .copy(from)
      .addScaled(along, x / R)
      .normalize();
  const g = surface(on(0.3));
  if (g === null || h - g <= OBSTACLE.rampFrom || h - g > OBSTACLE.rampTo) return;
  const grade = OBSTACLE.rampGrade;
  let done = 0;
  for (let leg = 0; leg <= way.length && done < OBSTACLE.rampReach; leg++) {
    let long = OBSTACLE.rampReach - done;
    const next = way[leg];
    if (next) {
      const go = next.clone().sub(from);
      go.addScaled(from, -go.dot(from));
      const far = go.length() * R;
      if (far < 0.5) continue;
      along.copy(go).normalize();
      long = Math.min(long, far);
    }
    const top = h - grade * done;
    let run = 0;
    let down = false;
    while (run < long && !down) {
      run = Math.min(long, run + 0.5);
      const e = surface(on(run));
      down = e === null || top - grade * run <= e;
    }
    // A leg reaches back under the one before it, so a bend leaves no gap.
    const back = leg > 0 && done > 0 ? half : 0;
    const mid = on((run - back) / 2).clone();
    const at0 = top - (grade * (run - back)) / 2;
    put(
      box(what, 'floor', mid, along, (run + back) / 2, half, at0 - OBSTACLE.rampReach, at0, {
        grade: -grade,
        open: true,
      }),
    );
    done += run;
    if (down) return;
    from.copy(on(run));
  }
}

/**
 * A bridge, a footbridge or a ford from its kit's parts (`placeBridge`): decks and landings to
 * walk on, a railing along each edge from the deck to its rail, parapets, a rope gate's pylons, and
 * the piers, cribs and posts under it. Arches, braces and hangers are not met. Where an end stands
 * over the drawn ground (`groundAt`) a ramp leads up to it; between a ford's stones, a stride apart, the
 * step from one to the next is floor. `ways` are the path's points on from its two ends
 * (`BridgeRecord.ways`), which the ramps follow.
 */
export function bridgeSolids(
  parts: readonly Placement[],
  R: number,
  groundAt: (d: Readonly<Vec3d>) => number | null,
  put: PutSolid,
  ways: BridgeRecord['ways'] | null = null,
): void {
  const decks = parts.filter((p) => p.model.startsWith('bridge-deck-'));
  const gates = parts.filter((p) => p.model === 'bridge-rope-gate');
  const what = decks.length === 0 && gates.length === 0 ? 'ford' : 'bridge';
  let stone: Placement | null = null;
  for (const p of parts)
    switch (p.model) {
      case 'bridge-deck-stone':
      case 'bridge-deck-timber':
        putPart(p, modelBox(p.model), what, 'step', R, put);
        break;
      case 'bridge-deck-rope': {
        const b = modelBox(p.model);
        putPart(p, b, what, 'step', R, put);
        // The hand ropes and their hangers, as the railing they are to a body.
        for (const side of [-1, 1])
          putPart(
            p,
            {
              x: 0,
              z: side * (b.halfWidth + 0.05),
              y0: b.y0,
              y1: ROPE.handrail,
              halfLength: b.halfLength,
              halfWidth: ROPE.handRadius,
            },
            'rail',
            'block',
            R,
            put,
            true,
          );
        break;
      }
      case 'bridge-parapet-stone':
        putPart(p, modelBox(p.model), 'rail', 'block', R, put);
        break;
      case 'bridge-rail-timber':
        putPart(p, { ...modelBox(p.model), y0: 0 }, 'rail', 'block', R, put, true);
        break;
      case 'bridge-pier':
      case 'bridge-cutwater':
      case 'bridge-abutment':
      case 'bridge-crib':
        putPart(p, modelBox(p.model), what, 'block', R, put);
        break;
      case 'bridge-post-timber':
        putPost(p, R, put);
        break;
      case 'bridge-rope-gate':
        for (const s of modelShapes(p.model))
          if (s.group !== 'cap') putPart(p, s, what, s.y1 <= 0.01 ? 'step' : 'block', R, put);
        break;
      case 'bridge-step-stone': {
        const [s] = modelShapes(p.model);
        const r = (s!.r * (p.x.length() + p.z.length())) / 2;
        const h = heightOf(p.at, R);
        const top = h + s!.y1 * p.y.length();
        put(round(what, 'step', p.at, r, h - OBSTACLE.foot, top));
        if (stone) putStride(stone, p, s!, r, R, put);
        stone = p;
        break;
      }
    }
  // Ways onto the ends.
  if (gates.length > 0) {
    const landing = modelShapes('bridge-rope-gate').find((s) => s.y1 <= 0.01)!;
    const half = modelBox('bridge-deck-rope').halfWidth;
    const mid = new Vec3d();
    for (const g of gates) mid.add(g.at);
    mid.normalize();
    for (const [i, g] of gates.entries()) {
      const u = g.at.clone().normalize();
      const top = heightOf(g.at, R);
      const away = Math.sign(u.dot(g.x) - mid.dot(g.x)) || 1;
      for (const way of [away, -away]) {
        const out = g.x.clone().scale(way);
        const edge = u
          .clone()
          .addScaled(out, landing.halfLength / R)
          .normalize();
        // Outward to the ground; inward to the planks, which hang away from the landing.
        const surface = way === away ? groundAt : (d: Readonly<Vec3d>) => deckAt(decks, d, R);
        const path = way === away ? ways?.[i === 0 ? 0 : 1] : undefined;
        putRamp(edge, top, out, half, what, surface, R, put, path);
      }
    }
  } else if (decks.length > 0) {
    const b = modelBox(decks[0]!.model);
    for (const [p, way] of [
      [decks[0]!, -1],
      [decks[decks.length - 1]!, 1],
    ] as const) {
      const end = p.at.clone().addScaled(p.x, way * b.halfLength);
      const up = end.clone().normalize();
      const out = p.x.clone().scale(way);
      out.addScaled(up, -out.dot(up)).normalize();
      const half = b.halfWidth * p.z.length() - 0.5;
      putRamp(up, heightOf(end, R) + b.y1 * p.y.length(), out, half, what, groundAt, R, put);
    }
  }
}

/** The top of the planks (m) over `d`, or null off the deck. */
function deckAt(decks: readonly Placement[], d: Readonly<Vec3d>, R: number): number | null {
  for (const p of decks) {
    const b = modelBox(p.model);
    // Along the planks in plan, at their own height.
    const far = p.at.length();
    const up = d.x * p.x.x + d.y * p.x.y + d.z * p.x.z;
    const off = far * up - p.at.dot(p.x);
    const u = off / (p.x.dot(p.x) - up * up);
    if (Math.abs(u) > b.halfLength + 0.01) continue;
    return heightOf(p.at.clone().addScaled(p.x, u), R) + b.y1;
  }
  return null;
}

/** The step from one stone of a ford to the next. */
function putStride(
  a: Placement,
  b: Placement,
  s: ModelShape,
  r: number,
  R: number,
  put: PutSolid,
): void {
  const way = b.at.clone().sub(a.at);
  const top = (p: Placement) => heightOf(p.at, R) + s.y1 * p.y.length();
  const mid = a.at.clone().add(b.at).normalize();
  way.addScaled(mid, -way.dot(mid));
  const run = way.length();
  if (run < 1e-3) return;
  const [ta, tb] = [top(a), top(b)];
  put(
    box('ford', 'floor', mid, way, run / 2, r, (ta + tb) / 2 - 0.1, (ta + tb) / 2, {
      grade: (tb - ta) / run,
      open: true,
    }),
  );
}

/** One stretched part as an upright box a body steps onto where it is low and is stopped by where it is not. */
export function partSolid(p: Placement, what: string, R: number, put: PutSolid): void {
  putPart(p, modelBox(p.model), what, 'step', R, put);
}

/** A stretched part's own boxes, each as `partSolid`'s one: a wall in steps is as low as it looks. */
export function partSolids(p: Placement, what: string, R: number, put: PutSolid): void {
  for (const b of modelShapes(p.model)) if (b.r === 0) putPart(p, b, what, 'step', R, put);
}

/** A retaining wall's stone and its coping (`placeRetainingWall`). */
export function retainingSolids(parts: readonly Placement[], R: number, put: PutSolid): void {
  for (const p of parts) putPart(p, modelBox(p.model), 'wall', 'block', R, put);
}

/**
 * The kerbs of a tunnel's two pavings (`pavedFloor`): along each edge a block a hand's breadth
 * wide; across the outer end, where the road comes in over it, one to step over.
 */
export function kerbSolids(t: TunnelRecord, R: number, put: PutSolid): void {
  for (const end of [0, 1] as const) {
    const ap = t.approaches[end];
    const { stations: st, halfWidth } = pavedStations(t, t.portals[end], end === 0 ? 1 : -1, ap, R);
    const { w, K, k, verge } = pavedKerb(t, halfWidth, ap !== null);
    const run = (a: Vec3d, b: Vec3d, half: number, cls: Solid['cls']) => {
      const mid = a.clone().add(b).scale(0.5);
      const up = mid.clone().normalize();
      const way = b.clone().sub(a);
      const rise = way.dot(up);
      way.addScaled(up, -rise);
      const len = way.length();
      if (len < 1e-3) return;
      const top = heightOf(mid, R);
      put(box('kerb', cls, up, way, len / 2, half, top - PAVING.skirt, top, { grade: rise / len }));
    };
    for (let q = 0; q + 1 < st.length; q++)
      for (const side of [-1, 1]) {
        const u = side * (k + w / 2);
        run(st[q]!.at(u, K), st[q + 1]!.at(u, K), w / 2, 'block');
      }
    if (verge || st.length < 2) continue;
    const last = st[st.length - 1]!;
    const prev = st[st.length - 2]!;
    const f = Math.min(1, w / 2 / Math.max(1e-6, Math.abs(last.d - prev.d)));
    const inner = (u: number) =>
      last
        .at(u, K)
        .scale(1 - f)
        .addScaled(prev.at(u, K), f);
    run(inner(-k), inner(k), w / 2, 'step');
  }
}

/** A plan's buildings as boxes, worked out once: a city has thousands, and a block is built in parts. */
const colliders = new WeakMap<PackedPlan, ReturnType<typeof buildingColliders>>();
function collidersOf(plan: PackedPlan): ReturnType<typeof buildingColliders> {
  let c = colliders.get(plan);
  if (!c) colliders.set(plan, (c = buildingColliders(plan)));
  return c;
}

/**
 * A town's or village's structures within `reach` m of `at` (its plan's frame, m): each building a
 * box to its eaves on its floor, the walls bay by bay, the towers, the gatehouses (their passage
 * open under the arch) and the landmarks from their models. `ground` is the drawn ground under the
 * plan. `mine` says which middles are wanted, so
 * the ground under the others is not read. False while some of it is not known: nothing of what was put holds then.
 */
export function townSolids(
  plan: PackedPlan,
  R: number,
  at: { x: number; y: number; reach: number },
  ground: GroundAt,
  put: PutSolid,
  mine: (d: Readonly<Vec3d>) => boolean = () => true,
): boolean {
  const f = new SettlementFrame(plan.center, R);
  const out: [number, number, number] = [0, 0, 0];
  const dir = (x: number, y: number): Vec3d => {
    f.toSphere(x, y, out);
    return new Vec3d(out[0], out[1], out[2]);
  };
  const east = new Vec3d(...f.east);
  const north = new Vec3d(...f.north);
  const way = (a: number): Vec3d =>
    new Vec3d(0, 0, 0).addScaled(east, exact.cos(a)).addScaled(north, exact.sin(a));
  const near = (x: number, y: number, r: number) => exact.hypot(x - at.x, y - at.y) <= at.reach + r;
  if (plan.grown) {
    grownSolids(plan.grown, near, dir, way, put, mine);
    return true;
  }
  const down = OBSTACLE.townFoot;
  for (const c of collidersOf(plan)) {
    if (!near(c.x, c.y, 0) || !mine(dir(c.x, c.y))) continue;
    const g = footprintGround(
      ground,
      corners(c.x, c.y, c.angle, c.halfLength, c.halfWidth),
      c.x,
      c.y,
    );
    if (!g) return false;
    put(
      box(
        'building',
        'block',
        dir(c.x, c.y),
        way(c.angle),
        c.halfLength,
        c.halfWidth,
        g[0] - down,
        g[1] + c.wall,
      ),
    );
  }
  /** A kit model turned to `angle`, on the ground at its middle. */
  const model = (id: string, x: number, y: number, angle: number, scale: number, what: string) => {
    const h = ground(x, y);
    if (h === null) return false;
    const foot = dir(x, y).scale(R);
    // Right of forward, as `writeModel` turns it.
    const ahead = way(angle);
    const right = way(angle - Math.PI / 2);
    for (const s of modelShapes(id))
      putShape(s, what, 'block', foot, h, ahead, right, scale, down, put);
    return true;
  };
  const w = plan.wall;
  if (w) {
    const square = w.shape === TowerShape.Square ? 1 : 0;
    for (let i = 0; i < w.sections.length; i++)
      for (const leg of wallLegs(w, i)) {
        const bays = Math.max(1, Math.round(leg.length / WALL_KIT.bay[0]));
        const len = leg.span / bays;
        for (let k = 0; k < bays; k++) {
          const t = leg.lo + (k + 0.5) * len;
          const x = leg.ax + leg.fx * t;
          const y = leg.ay + leg.fy * t;
          if (!near(x, y, 0) || !mine(dir(x, y))) continue;
          const g0 = ground(x - (leg.fx * len) / 2, y - (leg.fy * len) / 2);
          const g1 = ground(x + (leg.fx * len) / 2, y + (leg.fy * len) / 2);
          if (g0 === null || g1 === null) return false;
          const h = (g0 + g1) / 2;
          put(
            box(
              'wall',
              'block',
              dir(x, y),
              way(exact.atan2(leg.fy, leg.fx)),
              len / 2,
              w.thickness / 2,
              h - down,
              h + w.height,
              { grade: (g1 - g0) / len },
            ),
          );
        }
      }
    const tower = WALL_KIT.towers[square]!;
    for (const t of w.towers)
      if (near(t.x, t.y, 2 * t.size))
        if (!model(tower.near, t.x, t.y, t.angle, t.size / tower.size, 'wall')) return false;
    for (const g of w.gates)
      if (near(g.x, g.y, 2 * g.halfLength))
        if (
          !model(
            WALL_KIT.gates[square]!,
            g.x,
            g.y,
            g.angle,
            g.halfLength / WALL_KIT.gateHalf,
            'gate',
          )
        )
          return false;
  }
  for (const l of plan.landmarks) {
    if (!near(l.x, l.y, 2 * l.size)) continue;
    const kit = LANDMARK_MODELS[l.kind];
    if (kit) {
      if (!model(kit.id, l.x, l.y, landmarkAngle(l), l.size / kit.size, 'landmark')) return false;
    } else if (l.kind === LandmarkKind.Arena) {
      if (!arena(l)) return false;
    }
  }
  return true;

  /** An arena's stands: boxes round its oval, from the rim to the outer wall. */
  function arena(l: PackedPlan['landmarks'][number]): boolean {
    const h = ground(l.x, l.y);
    if (h === null) return false;
    const a = l.angle ?? 0;
    const hl = l.size;
    const hw = l.width ?? l.size * 0.7;
    const sides = 20;
    const ring = (k: number, s: number): [number, number] => {
      const t = (k / sides) * 2 * Math.PI;
      const u = exact.cos(t) * hl * s;
      const v = exact.sin(t) * hw * s;
      return [l.x + u * exact.cos(a) - v * exact.sin(a), l.y + u * exact.sin(a) + v * exact.cos(a)];
    };
    for (let k = 0; k < sides; k++) {
      const [ax, ay] = ring(k, 1);
      const [bx, by] = ring(k + 1, 1);
      const [cx, cy] = ring(k + 0.5, 0.72);
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const depth = exact.hypot(mx - cx, my - cy);
      put(
        box(
          'landmark',
          'block',
          dir((mx + cx) / 2, (my + cy) / 2),
          way(exact.atan2(by - ay, bx - ax)),
          exact.hypot(bx - ax, by - ay) / 2,
          depth / 2,
          h - down,
          h + l.height,
        ),
      );
    }
    return true;
  }
}
