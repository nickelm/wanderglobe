/**
 * The traces of the styles (WP-2.166, D-1030): what melee's abilities look like in the air. The
 * table `STYLE_TRACES` says what each looks like; this draws it from the fight's events, for any
 * scene and any number of fighters. It changes no rule and knows no page.
 *
 * - **Behind the edge.** A fighter's `TraceActor` goes along with its figure (`HeldWatcher`): from
 *   a style's wind-up on it keeps where the drawn weapon's edge is at every pose, after the weapon
 *   was turned clear of the body, and asks for more poses than the frames give where the arm is
 *   fast. The trace begins with the blow's forward part (`strokeOf`), in the clip's time, and so
 *   does not depend on how long the wind-up is. It is left in the world, not carried along.
 * - **Whichever weapon.** A blade from its middle to its tip, the head of an axe, both ends of a
 *   staff, both hands where both strike, a fist, and an arrow on its way.
 * - **Where it lands** (`burst`), what stays at the legs of the slowed (`wisp`), what goes round
 *   the user (`sign`), and the mark of the shape a hit landed in (`shapeMark`: the bear's claws, the
 *   wolf's thin streaks) beside the weapon's own path, one after the other where both hands strike;
 *   the boar's tusks on the struck one, and the streak behind a charge (`shapeTraces.ts`).
 * - **The cost.** Two draws for a whole scene, none while nothing is in the air, and nothing made
 *   after the constructor. Both materials are drawn unseen in the first frames, so that no shader
 *   is compiled in a fight.
 *
 * Each frame: `frame(dt, events)` before the figures are posed, `actor.stand(…)` and the figure's
 * own update, then `place(eye)` before the scene is drawn. A `dt` of 0 holds everything still.
 */
import { Group } from 'three/webgpu';
import type { Quaternion } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { strokeOf } from '../../game/animation';
import type { AnimClip, Stroke } from '../../game/animation';
import {
  arrowTrace,
  CHARGE_TRACE,
  charmBurst,
  CRITICAL_COLORS,
  CRITICAL_TRACE,
  shapeMark,
  SPELL_COLORS,
  spellBurst,
  STYLE_TRACES,
  traceOf,
} from '../../game/combat';
import type {
  AttackId,
  ClawTrace,
  CombatEvent,
  EdgeTrace,
  StyleTrace,
  TraceBurst,
  TraceColors,
} from '../../game/combat';
import { isShot } from '../../game/classes';
import type { SpellId } from '../../game/classes';
import type { CharacterFigure, HeldWatcher } from '../character/figure';
import type { HeldSlot } from '../character/plan';
import { EdgePath } from './edgePath';
import { edgesOf } from './edges';
import type { Edge } from './edges';
import { Motes } from './motes';
import { Ribbons, TracePalette } from './ribbons';
import { ChargeStreaks, TuskMarks } from './shapeTraces';
import { SpellTraces } from './spellTraces';

export const TRACE_TUNING = {
  /**
   * Poses are asked for this often while a style's edge goes forward (1/s): a recorded blow has a
   * corner at each of its keys, told at up to three times its speed, and a troll's sword tip goes
   * 100 m/s. A plain blow, followed for the claws alone, has fewer. At most so many a frame.
   */
  poses: 360,
  plain: 120,
  most: 24,
  /** A blow is a style's if it lands this near to when the rules said (s). */
  near: 0.12,
  /** Places along a trace, and along what is laid round a body. */
  segments: 30,
  /** A trace grows to its full width over this share of its way. */
  taper: 0.45,
  /** A body of this height has the table's sizes (m). */
  body: 1.8,
  /** An arrow goes at this speed (m/s), and its trace is this long at the most (s). */
  arrow: 55,
  arrowTail: 0.075,
  /** One that jumps further than this between two frames was put there (m). */
  jump: 4,
  /** What is measured from a place further off than this gets a nearer one (m). */
  far: 400,
  /** How soon a wisp follows the feet it is at, and how soon it comes and goes (s). */
  follow: 0.05,
  comes: 0.3,
  goes: 0.6,
  /** Frames drawn unseen at first. */
  warm: 3,
} as const;

/** Who is drawn where: what the traces ask their host. */
export interface TraceBody {
  readonly feet: Readonly<Vec3d>;
  readonly up: Readonly<Vec3d>;
  readonly radius: number;
  readonly height: number;
}

/** Traces, arcs, wisps and signs there may be at once. */
const STRANDS = 28;
const ARCS = 12;
const WISPS = 12;
const SIGNS = 4;

/** An edge on its way, and what is left of it in the air. */
class Strand {
  readonly path = new EdgePath();
  live = false;
  edge: EdgeTrace | null = null;
  /** The stretch that is seen (s); open at its end while the blow goes on. */
  from = Infinity;
  to = Infinity;
  /** The size of the body it belongs to, against `TRACE_TUNING.body`. */
  size = 1;
  seed = 0;
  /** Motes shed so far. */
  shed = 0;
  /** The claws beside it: when they were torn, which they are, and in which colors. */
  clawed = -Infinity;
  strokes: ClawTrace = CRITICAL_TRACE;
  claws: TraceColors | null = null;

  tear(at: number, strokes: ClawTrace, colors: TraceColors): void {
    this.clawed = at;
    this.strokes = strokes;
    this.claws = colors;
    if (this.from === Infinity) this.from = this.path.from;
  }
}

interface Arc {
  live: boolean;
  burst: TraceBurst;
  at: number;
  /** From the traces' own place (m): the middle, and the ways to its front and its side. */
  mid: Vec3d;
  front: Vec3d;
  side: Vec3d;
  radius: number;
  seed: number;
}

interface Wisp {
  id: string | null;
  trace: StyleTrace;
  since: number;
  until: number;
  /** When it was told to go. */
  mid: Vec3d;
  up: Vec3d;
  radius: number;
  height: number;
  next: number;
}

interface Sign {
  id: string | null;
  trace: StyleTrace;
  at: number;
  mid: Vec3d;
  up: Vec3d;
  radius: number;
  height: number;
  shed: number;
}

const HANDS = ['mainHand', 'offHand'] as const satisfies readonly HeldSlot[];

/** One edge a blow is struck with: which hand, where on the weapon, and its strand. */
interface Follow {
  hand: 0 | 1;
  edge: Edge;
  stroke: Stroke;
  strand: Strand | null;
  /** The claws it gets as it lands, where the other hand's have been torn already. */
  strokes: ClawTrace;
  claws: TraceColors | null;
}

const NO_EDGE: Edge = { inner: [0, 0, 0], outer: [0, 0, 0] };

/**
 * A fighter's part in it: set it on whatever figure is drawn of that fighter (`attach`), tell it
 * where the body stands before each of the figure's updates (`stand`), and let it go (`release`)
 * with the figure. What it left in the air fades by itself.
 */
export class TraceActor implements HeldWatcher {
  /** The shape its fighter is in by the rules, told by the host, whatever body is drawn of it. */
  hamn: string | null = null;
  private figure: CharacterFigure | null = null;
  private readonly feet = new Vec3d();
  private readonly before = new Vec3d();
  private readonly turn = new Float64Array(4);
  private readonly turnBefore = new Float64Array(4);
  private stood = false;
  private dt = 0;
  /** The blow that was announced and has not begun to be drawn. */
  private awaited: { trace: StyleTrace | null; at: number } | null = null;
  private readonly announced = { trace: null as StyleTrace | null, at: 0 };
  /** The blow under way. */
  private clip: AnimClip | null = null;
  private trace: StyleTrace | null = null;
  private lastTime = 0;
  private lastAt = 0;
  private count = 0;
  private readonly follows: Follow[] = [0, 1].map(() => ({
    hand: 0,
    edge: NO_EDGE,
    stroke: { from: 0, lands: 0, to: 0 },
    strand: null,
    strokes: CRITICAL_TRACE,
    claws: null,
  }));
  private weapons: readonly unknown[] = [];

  constructor(
    private readonly traces: StyleTraces,
    readonly id: string,
  ) {}

  /** The figure that is drawn now: another one where it goes into a shape, null for none. */
  attach(figure: CharacterFigure | null): void {
    if (figure === this.figure) return;
    this.finish();
    if (this.figure?.watcher === this) this.figure.watcher = null;
    this.figure = figure;
    if (figure) figure.watcher = this;
  }

  /** Where the body stands at the end of this frame: its feet, planet-centered (m), and its turn. */
  stand(feet: Readonly<Vec3d>, turn: Readonly<Quaternion>): void {
    this.before.copy(this.feet);
    this.turnBefore.set(this.turn);
    this.feet.copy(feet);
    this.turn[0] = turn.x;
    this.turn[1] = turn.y;
    this.turn[2] = turn.z;
    this.turn[3] = turn.w;
    this.dt = this.traces.dt;
    if (!this.stood || this.before.distanceTo(this.feet) > TRACE_TUNING.jump) {
      // Put there: no weapon went the way between.
      if (this.stood) this.finish();
      this.before.copy(this.feet);
      this.turnBefore.set(this.turn);
      this.stood = true;
    }
    let d = 0;
    for (let k = 0; k < 4; k++) d += this.turn[k] * this.turnBefore[k];
    if (d < 0) for (let k = 0; k < 4; k++) this.turnBefore[k] *= -1;
  }

  /**
   * The blow under way landed in a shape with a mark, or was a critical hit: claws beside each hand
   * that strikes, the second hand's as it comes down itself. Whether there is a blow to have them.
   */
  claw(strokes: ClawTrace, colors: TraceColors): boolean {
    let any = false;
    let hand = -1;
    const time = this.figure?.animator.state.actionTime ?? 0;
    for (const f of this.follows) {
      // One end of a staff has them, not both.
      if (!f.strand || f.hand === hand) continue;
      hand = f.hand;
      // The rules' landing and the first hand's are the same moment, give or take a frame.
      if (any && this.clip && time < f.stroke.lands) {
        f.strokes = strokes;
        f.claws = colors;
      } else f.strand.tear(this.traces.time, strokes, colors);
      any = true;
    }
    return any;
  }

  get shape(): string | null {
    return this.figure?.inShape?.id ?? null;
  }

  /** Whether a blow was announced that its figure may still begin. */
  get waits(): boolean {
    return this.awaited !== null && this.traces.time < this.awaited.at + 0.3;
  }

  /** A strand that is over is no longer this one's. */
  drop(s: Strand): void {
    for (const f of this.follows) if (f.strand === s) f.strand = null;
  }

  /** Where its bow is, from the traces' place, written to `out`; null for one without a bow. */
  bow(out: Vec3d): Vec3d | null {
    const { figure } = this;
    if (figure?.equipment.items.mainHand?.weaponClass !== 'bow' || !figure.inHand('mainHand'))
      return null;
    figure.heldPoint('mainHand', GRIP, ends, 0);
    turned(this.turn, ends, 0);
    return out.set(ends[0], ends[1], ends[2]).add(this.feet).sub(this.traces.anchor);
  }

  /** The rules announce a blow that lands at `at` (the traces' clock). */
  announce(trace: StyleTrace | null, at: number): void {
    // A plain blow is followed only in a shape: its hits have a mark there.
    if (!trace?.edge && !this.shape && !this.hamn) return;
    this.announced.trace = trace;
    this.announced.at = at;
    this.awaited = this.announced;
  }

  /** Nothing is in the air, and the clock begins anew: a blow no figure began is forgotten. */
  forgo(): void {
    this.awaited = null;
  }

  /** No more of the blow under way: what is in the air stays its time. */
  finish(): void {
    for (const f of this.follows) this.close(f);
    this.clip = null;
    this.awaited = null;
    this.count = 0;
  }

  release(): void {
    this.attach(null);
    this.stood = false;
    this.traces.forget(this);
  }

  // --- HeldWatcher ---------------------------------------------------------------------------

  poses(dt: number): number {
    if (!this.clip || !this.figure) return 1;
    const { actionTime } = this.figure.animator.state;
    let fast = false;
    for (let i = 0; i < this.count; i++) {
      const { stroke } = this.follows[i];
      // A wind-up plays its clip at three times its speed at the most.
      fast ||= actionTime + 3 * dt > stroke.from && actionTime < stroke.to;
    }
    if (!fast) return 1;
    const { poses, plain, most } = TRACE_TUNING;
    const rate = this.trace?.edge ? poses : plain;
    return Math.min(most, Math.max(1, Math.ceil(dt * rate - 0.2)));
  }

  posed(figure: CharacterFigure, left: number): void {
    const t = this.traces.time - left;
    const { animator } = figure;
    const { blow } = animator;
    if (this.awaited) {
      const { at, trace } = this.awaited;
      if (animator.blowWaits) {
        // It comes after the blow under way, however near the two land.
      } else if (
        blow &&
        blow !== this.clip &&
        Math.abs(t + animator.landsIn - at) < TRACE_TUNING.near
      )
        this.begin(figure, blow, trace, t);
      else if (blow && blow === this.clip && this.trace !== trace && animator.landsIn > 0.02) {
        // The same clip again, for another blow.
        if (Math.abs(t + animator.landsIn - at) < TRACE_TUNING.near)
          this.begin(figure, blow, trace, t);
      } else if (t > at + 0.25) this.awaited = null;
    }
    if (!this.clip) return;
    const { items } = figure.equipment;
    // Broken off, or another weapon in the hand.
    if (
      blow !== this.clip ||
      items.mainHand !== this.weapons[0] ||
      items.offHand !== this.weapons[1]
    ) {
      const { awaited } = this;
      this.finish();
      this.awaited = awaited;
      return;
    }
    this.sample(figure, t, left);
  }

  // --- Inside --------------------------------------------------------------------------------

  private begin(
    figure: CharacterFigure,
    clip: AnimClip,
    trace: StyleTrace | null,
    t: number,
  ): void {
    this.finish();
    this.clip = clip;
    this.trace = trace;
    const { items } = figure.equipment;
    this.weapons = [items.mainHand, items.offHand];
    const { animator } = figure;
    const { rig } = animator;
    const { strikes = 'right', impact, release, second } = clip.markers;
    const lands = impact ?? release ?? 0.4 * clip.duration;
    this.lastTime = animator.state.actionTime;
    this.lastAt = t;
    for (const hand of [0, 1] as const) {
      if (strikes !== 'both' && (strikes === 'left') !== (hand === 1)) continue;
      const slot = HANDS[hand];
      const item = items[slot];
      const ends = figure.inHand(slot);
      const bone = hand === 0 ? rig.role.handR : rig.role.handL;
      const at = hand === 1 && strikes === 'both' ? (second ?? lands) : lands;
      if (item && ends) {
        const stroke = strokeOf(clip, rig, bone, figure.haftIn(slot), at);
        for (const edge of edgesOf(item, ends)) this.follow(hand, edge, stroke);
      } else if (!items.mainHand) {
        // A fist: from the wrist to past the knuckles.
        this.follow(hand, NO_EDGE, strokeOf(clip, rig, bone, ALONG_HAND, at));
      }
    }
  }

  private follow(hand: 0 | 1, edge: Edge, stroke: Stroke): void {
    if (this.count >= this.follows.length) return;
    const f = this.follows[this.count++];
    f.hand = hand;
    f.edge = edge;
    f.stroke = stroke;
    const strand = this.traces.strand(this.feet);
    f.strand = strand;
    f.claws = null;
    strand.edge = this.trace?.edge ?? null;
    strand.size = (this.figure?.bounds.height ?? TRACE_TUNING.body) / TRACE_TUNING.body;
  }

  private close(f: Follow): void {
    const s = f.strand;
    f.strand = f.claws = null;
    if (!s) return;
    if (s.from === Infinity) s.live = false;
    else if (s.to === Infinity) s.to = Math.max(s.from, s.path.to);
  }

  private sample(figure: CharacterFigure, t: number, left: number): void {
    const { animator } = figure;
    const time = animator.state.actionTime;
    const u = this.dt > 0 ? Math.min(1, Math.max(0, 1 - left / this.dt)) : 1;
    const { traces } = this;
    // The body between where it stood and where it stands.
    let n = 0;
    for (let k = 0; k < 4; k++) {
      q[k] = this.turnBefore[k] * (1 - u) + this.turn[k] * u;
      n += q[k] * q[k];
    }
    n = 1 / (Math.sqrt(n) || 1);
    for (let k = 0; k < 4; k++) q[k] *= n;
    const a = traces.anchor;
    const fx = this.before.x + (this.feet.x - this.before.x) * u - a.x;
    const fy = this.before.y + (this.feet.y - this.before.y) * u - a.y;
    const fz = this.before.z + (this.feet.z - this.before.z) * u - a.z;
    // When the clip was at a moment of its own, since the last pose.
    const rate = time > this.lastTime ? (t - this.lastAt) / (time - this.lastTime) : 0;
    for (let i = 0; i < this.count; i++) {
      const f = this.follows[i];
      const s = f.strand;
      if (!s) continue;
      if (f.edge === NO_EDGE) fist(figure, f.hand, ends);
      else {
        figure.heldPoint(HANDS[f.hand], f.edge.inner, ends, 0);
        figure.heldPoint(HANDS[f.hand], f.edge.outer, ends, 3);
      }
      for (let o = 0; o < 6; o += 3) {
        turned(q, ends, o);
        ends[o] += fx;
        ends[o + 1] += fy;
        ends[o + 2] += fz;
      }
      s.path.add(t, ends);
      if (f.claws && time >= f.stroke.lands) {
        s.tear(t - (time - f.stroke.lands) * rate, f.strokes, f.claws);
        f.claws = null;
      }
      if (s.from === Infinity && time >= f.stroke.from)
        s.from = Math.max(s.path.from, t - (time - f.stroke.from) * rate);
      if (s.to === Infinity && time >= f.stroke.to) {
        s.to = Math.max(s.from, t - (time - f.stroke.to) * rate);
        // It lies there now; a later claw still finds its path.
      }
    }
    this.lastTime = time;
    this.lastAt = t;
  }
}

/** Along the hand's own bone, whatever way its frame has it: the fingers' way. */
const ALONG_HAND: [number, number, number] = [0, 1, 0];
const GRIP = [0, 0, 0] as const;
const ends = new Float64Array(6);
const q = new Float64Array(4);

/** Turns the point of `p` at `o` by the quaternion `r`. */
function turned(r: Float64Array, p: Float64Array, o: number): void {
  const x = p[o];
  const y = p[o + 1];
  const z = p[o + 2];
  const tx = 2 * (r[1] * z - r[2] * y);
  const ty = 2 * (r[2] * x - r[0] * z);
  const tz = 2 * (r[0] * y - r[1] * x);
  p[o] = x + r[3] * tx + r[1] * tz - r[2] * ty;
  p[o + 1] = y + r[3] * ty + r[2] * tx - r[0] * tz;
  p[o + 2] = z + r[3] * tz + r[0] * ty - r[1] * tx;
}

/** Any unit vector across `way`, the same one for ways near each other. */
function someAcross(way: Readonly<Vec3d>, out: Vec3d): Vec3d {
  if (Math.abs(way.y) < 0.9) out.set(way.z, 0, -way.x);
  else out.set(0, -way.z, way.y);
  return out.normalize();
}

/** How far two points of a list are apart (m). */
const gap = (p: Float64Array, a: number, b: number): number =>
  Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);

/** The two ends of a fist's trace, in the figure's frame: over the wrist and past the knuckles. */
function fist(figure: CharacterFigure, hand: 0 | 1, out: Float64Array): void {
  const { rig, model } = figure.animator;
  const r = rig.role;
  const wrist = (hand === 0 ? r.handR : r.handL) * 3;
  const elbow = (hand === 0 ? r.lowerArmR : r.lowerArmL) * 3;
  const size = figure.bounds.height / TRACE_TUNING.body;
  let long = 0;
  for (let k = 0; k < 3; k++) {
    out[3 + k] = model.t[wrist + k] - model.t[elbow + k];
    long += out[3 + k] ** 2;
  }
  long = Math.sqrt(long) || 1;
  for (let k = 0; k < 3; k++) {
    const way = out[3 + k] / long;
    out[k] = model.t[wrist + k] - 0.1 * size * way;
    out[3 + k] = model.t[wrist + k] + 0.17 * size * way;
  }
}

export class StyleTraces {
  /** At the scene's origin, unturned. */
  readonly group = new Group();
  readonly palette = new TracePalette();
  readonly ribbons = new Ribbons(this.palette);
  readonly motes = new Motes(this.palette);
  /** The place all of it is measured from, planet-centered (m). */
  readonly anchor = new Vec3d();
  /** The page's seconds, and those of this frame; from 0 again whenever nothing is in the air. */
  time = 0;
  dt = 0;
  /** The main thread's time for the bands of the last frame (ms). */
  ms = 0;
  private readonly actors = new Map<string, TraceActor>();
  /** What edges left in the air. */
  readonly strands: readonly Strand[] = Array.from({ length: STRANDS }, () => new Strand());
  private readonly arcs = Array.from({ length: ARCS }, (): Arc => ({
    live: false,
    burst: STYLE_TRACES.hamstring.burst!,
    at: 0,
    mid: new Vec3d(),
    front: new Vec3d(),
    side: new Vec3d(),
    radius: 0,
    seed: 0,
  }));
  private readonly wisps = Array.from({ length: WISPS }, (): Wisp => ({
    id: null,
    trace: STYLE_TRACES.hamstring,
    since: 0,
    until: Infinity,
    mid: new Vec3d(),
    up: new Vec3d(),
    radius: 0,
    height: 0,
    next: 0,
  }));
  private readonly signs = Array.from({ length: SIGNS }, (): Sign => ({
    id: null,
    trace: STYLE_TRACES.secondWind,
    at: 0,
    mid: new Vec3d(),
    up: new Vec3d(),
    radius: 0,
    height: 0,
    shed: 0,
  }));
  readonly tusks = new TuskMarks();
  readonly charges = new ChargeStreaks();
  readonly spells = new SpellTraces(this.motes, () => this.roll());
  private anchored = false;
  private warm: number = TRACE_TUNING.warm;
  private dice = 1;
  private readonly points = new Float64Array((TRACE_TUNING.segments + 1) * 6);
  private readonly a = new Vec3d();
  private readonly b = new Vec3d();
  private readonly c = new Vec3d();
  private readonly d = new Vec3d();

  constructor(
    /** A fighter as it is drawn now, or null where there is none of that name. */
    private readonly bodyOf: (id: string) => TraceBody | null,
  ) {
    this.group.name = 'style traces';
    this.group.add(this.ribbons.mesh, this.motes.mesh);
    // Every color is known before the first fight.
    for (const { edge, burst, wisp, sign } of Object.values(STYLE_TRACES))
      for (const c of [edge, burst, wisp, sign]) if (c) this.palette.index(c.colors);
    this.palette.index(CRITICAL_COLORS);
    for (const id of ['bear', 'wolf', 'boar', 'stag']) this.palette.index(shapeMark(id)!.colors);
    this.palette.index(CHARGE_TRACE.colors);
    for (const colors of Object.values(SPELL_COLORS)) this.palette.index(colors);
  }

  /** The part of a fighter in it; the same one until it is released. */
  actor(id: string): TraceActor {
    let a = this.actors.get(id);
    if (!a) this.actors.set(id, (a = new TraceActor(this, id)));
    return a;
  }

  forget(a: TraceActor): void {
    if (this.actors.get(a.id) === a) this.actors.delete(a.id);
  }

  /** Whether anything is in the air. */
  get busy(): boolean {
    return (
      this.strands.some((s) => s.live) ||
      this.arcs.some((s) => s.live) ||
      this.wisps.some((w) => w.id !== null) ||
      this.signs.some((s) => s.id !== null) ||
      this.tusks.busy ||
      this.charges.busy ||
      this.spells.busy ||
      this.awaiting ||
      this.motes.alive(this.time)
    );
  }

  /** Whether a blow was announced that no figure has begun: its moment is on this clock. */
  private get awaiting(): boolean {
    for (const a of this.actors.values()) if (a.waits) return true;
    return false;
  }

  /** Triangles of the last frame. */
  get triangles(): number {
    return this.group.visible ? this.ribbons.triangles + this.motes.triangles : 0;
  }

  /**
   * Begins a frame of `dt` s, before the figures are posed: the rules' events, whose clock is at
   * `now` as the frame ends.
   */
  frame(dt: number, events: readonly CombatEvent[], now: number): void {
    this.dt = Math.max(0, dt);
    this.time += this.dt;
    for (const e of events) this.take(e, now);
  }

  /** The page begins anew: nothing is in the air, and nobody is slowed. */
  clear(): void {
    for (const a of this.actors.values()) a.finish();
    for (const s of this.strands) s.live = false;
    for (const s of this.arcs) s.live = false;
    for (const w of this.wisps) w.id = null;
    for (const s of this.signs) s.id = null;
    this.tusks.clear();
    this.charges.clear();
    this.spells.clear();
    this.motes.clear();
  }

  dispose(): void {
    this.clear();
    for (const a of [...this.actors.values()]) a.release();
    this.ribbons.dispose();
    this.motes.dispose();
    this.group.removeFromParent();
  }

  /** Lays the frame's bands and puts them relative to the eye (Rule 4), before the scene is drawn. */
  place(eye: Readonly<Vec3d>): void {
    const t0 = performance.now();
    if (!this.anchored) this.anchor.copy(eye);
    const busy = this.busy;
    if (busy) this.lay();
    else {
      this.ribbons.begin();
      this.ribbons.end();
      if (this.time > 0) this.motes.clear();
      this.time = 0;
      for (const a of this.actors.values()) a.forgo();
      this.anchored = false;
    }
    if (this.warm > 0) {
      this.warm--;
      this.unseen();
    }
    this.motes.frame(this.time);
    this.group.visible = busy || this.warm > 0;
    placeCameraRelative(this.group, this.anchor, eye);
    this.ms = performance.now() - t0;
  }

  /** Room for one more trace; the oldest gives way. */
  strand(near: Readonly<Vec3d>): Strand {
    this.settle(near);
    let best = this.strands[0];
    for (const s of this.strands) {
      if (!s.live) {
        best = s;
        break;
      }
      if (s.to < best.to) best = s;
    }
    best.live = true;
    best.path.clear();
    best.edge = null;
    best.from = best.to = Infinity;
    best.clawed = -Infinity;
    best.claws = null;
    best.shed = 0;
    best.seed = this.roll() * 20;
    return best;
  }

  // --- The events ----------------------------------------------------------------------------

  private take(e: Readonly<CombatEvent>, now: number): void {
    switch (e.type) {
      case 'windup':
        this.actors
          .get(e.id)
          ?.announce(traceOf(e.ability), this.time + e.duration - (now - e.time));
        break;
      case 'use': {
        const { sign } = STYLE_TRACES[e.ability];
        if (sign) this.sign(e.id, STYLE_TRACES[e.ability]);
        break;
      }
      case 'hit':
        // What strengthens a blow is in that blow.
        if (e.spell === 'keenEdge') break;
        if (e.spell) this.spellLands(e.id, e.target, e.spell);
        else this.lands(e.id, e.target, e.ability);
        this.mark(e.id, e.target, e.critical === true);
        break;
      case 'slow':
        // One that goes with the swing has landed as a hit already.
        if (!e.hit) this.lands(e.id, e.target, 'hamstring');
        this.wisp(e.target, STYLE_TRACES.hamstring);
        break;
      case 'cast': {
        const body = this.bodyOf(e.id);
        if (body) this.settle(body.feet);
        if (isShot(e.spell)) break;
        const from = this.time - (now - e.time);
        this.spells.begin(e.id, e.target, SPELL_COLORS[e.spell], from, from + e.duration);
        break;
      }
      case 'castEnd':
        this.spells.finish(e.id, e.how !== 'done', this.anchor, this.time, this.bodyOf);
        break;
      case 'enchant': {
        const on = this.bodyOf(e.target);
        if (!on || !e.on || e.renewed) break;
        this.settle(on.feet);
        this.burst(charmBurst(e.spell), on, this.bodyOf(e.id), this.time);
        break;
      }
      case 'heal': {
        const on = e.spell ? this.bodyOf(e.target) : null;
        if (!on) break;
        this.settle(on.feet);
        this.burst(charmBurst(e.spell!), on, this.bodyOf(e.id), this.time);
        break;
      }
      case 'miss': {
        const on = e.reason === 'turned' ? this.bodyOf(e.target) : null;
        if (!on) break;
        this.settle(on.feet);
        this.burst(charmBurst('ward', true), on, this.bodyOf(e.id), this.time);
        break;
      }
      case 'charge': {
        const body = this.bodyOf(e.id);
        if (body) this.settle(body.feet);
        this.charges.begin(e.id, CHARGE_TRACE);
        break;
      }
      case 'chargeEnd':
        this.charges.end(e.id, this.time);
        break;
      case 'slowEnd':
        this.unwind(e.id);
        break;
      case 'death':
        this.unwind(e.id);
        this.actors.get(e.id)?.finish();
        break;
      case 'revive': {
        this.unwind(e.id);
        const on = e.spell && e.by ? this.bodyOf(e.id) : null;
        if (!on) break;
        this.settle(on.feet);
        this.burst(charmBurst(e.spell!), on, this.bodyOf(e.by!), this.time);
        break;
      }
      default:
        break;
    }
  }

  /** A blow landed: its burst, and an arrow's way there. */
  private lands(by: string, on: string, attack: AttackId): void {
    const trace = traceOf(attack);
    const struck = this.bodyOf(on);
    if (!trace || !struck) return;
    this.settle(struck.feet);
    const from = this.bodyOf(by);
    const { burst } = trace;
    const actor = this.actors.get(by);
    const flies = trace.edge && actor ? this.arrow(actor, trace.edge, struck) : 0;
    if (burst) this.burst(burst, struck, from, this.time + flies);
  }

  /** A spell struck: its flash, and an arrow's way there. */
  private spellLands(by: string, on: string, spell: SpellId): void {
    const struck = this.bodyOf(on);
    if (!struck) return;
    this.settle(struck.feet);
    const actor = isShot(spell) ? this.actors.get(by) : undefined;
    const flies = actor ? this.arrow(actor, arrowTrace(spell), struck, false) : 0;
    this.burst(spellBurst(spell), struck, this.bodyOf(by), this.time + flies);
  }

  /** What is seen of it at `time`, a moment ahead for an arrow. */
  private burst(b: TraceBurst, on: TraceBody, from: TraceBody | null, time: number): void {
    const { a, b: side, c: front } = this;
    const up = on.up;
    this.motes.up.value.set(up.x, up.y, up.z);
    // The way from the struck one to who struck it, level.
    if (from) front.copy(from.feet).sub(on.feet);
    else front.set(1, 0, 0);
    front.addScaled(up, -front.dot(up));
    if (front.length() < 1e-6) front.copy(someAcross(up, side));
    front.normalize();
    side.copy(up).cross(front);
    const size = on.height / TRACE_TUNING.body;
    a.copy(on.feet)
      .sub(this.anchor)
      .addScaled(up, b.height * on.height);
    if (b.form === 'star') a.addScaled(front, on.radius + 0.12);
    const { motes } = this;
    if (b.form === 'star') {
      const turn = (this.roll() - 0.5) * 0.7;
      motes.add(
        'star',
        b.colors,
        time,
        b.life * 0.8,
        a.x,
        a.y,
        a.z,
        0,
        0,
        0,
        b.size * 0.62 * Math.sqrt(size),
        turn,
      );
    } else {
      let arc = this.arcs[0];
      for (const x of this.arcs) if (!x.live || x.at < arc.at) arc = x.live && !arc.live ? arc : x;
      arc.live = true;
      arc.burst = b;
      arc.at = time;
      arc.mid.copy(a);
      arc.front.copy(front);
      arc.side.copy(side);
      arc.radius = on.radius + 0.2 * b.size;
      arc.seed = this.roll() * 20;
    }
    for (let i = 0; i < b.sparks; i++) {
      const w = (i / b.sparks) * 2 * Math.PI + this.roll() * 0.6;
      const star = b.form === 'star';
      // A flash throws them all round and at the striker, a crescent low along its arc.
      const out = star ? 0.7 + 0.8 * this.roll() : 0.2 + 0.5 * this.roll();
      const x = Math.cos(w);
      const y = Math.sin(w);
      const v = star ? 5.2 * b.size : 1.5;
      const [vf, vs, vu] = star
        ? [0.35 * out * v, x * out * v, (y * 0.8 + 0.35) * out * v]
        : [Math.abs(x) * v, y * v * 1.4, out * v];
      const start = star ? 0.05 : on.radius + 0.1;
      const px = star ? 0 : Math.abs(x) * start;
      const ps = star ? x * start : y * start;
      const life = b.life * (0.7 + 0.6 * this.roll());
      motes.add(
        star ? 'spark' : 'mote',
        b.colors,
        time,
        life,
        a.x + front.x * px + side.x * ps,
        a.y + front.y * px + side.y * ps,
        a.z + front.z * px + side.z * ps,
        front.x * vf + side.x * vs + up.x * vu,
        front.y * vf + side.y * vs + up.y * vu,
        front.z * vf + side.z * vs + up.z * vu,
        (star ? 0.05 : 0.042) * (0.7 + 0.6 * this.roll()),
      );
    }
  }

  /**
   * An arrow is not drawn on its way; its trace is: two strands wound round the line it flies, or
   * for a plain shot one short, straight tail. How long it flies (s); 0 where there is no bow.
   */
  private arrow(actor: TraceActor, edge: EdgeTrace, on: TraceBody, wound = true): number {
    const from = actor.bow(this.a);
    if (!from) return 0;
    const s = this.strand(on.feet);
    const { a, b, c } = this;
    b.copy(on.feet)
      .sub(this.anchor)
      .addScaled(on.up, 0.62 * on.height)
      .sub(a);
    const long = b.length();
    if (long < 1e-3) {
      s.live = false;
      return 0;
    }
    b.scale(1 / long);
    const side = someAcross(b, c);
    const over = this.d.copy(b).cross(side);
    const steps = 24;
    const lasts = Math.min(0.2, long / TRACE_TUNING.arrow);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const w = u * long * 5;
      const r = wound ? 0.085 * (1 - 0.6 * u) : 0;
      for (const [o, way] of [
        [0, -1],
        [3, 1],
      ] as const) {
        const x = way * r * Math.cos(w);
        const y = way * r * Math.sin(w);
        ends[o] = a.x + b.x * u * long + side.x * x + over.x * y;
        ends[o + 1] = a.y + b.y * u * long + side.y * x + over.y * y;
        ends[o + 2] = a.z + b.z * u * long + side.z * x + over.z * y;
      }
      s.path.add(this.time + u * lasts, ends);
    }
    s.edge = edge;
    s.from = this.time;
    s.to = this.time + lasts;
    return lasts;
  }

  /**
   * The mark beside the way the weapon came: of the shape the hit landed in, else a critical hit's.
   * The rules' shape alone counts: one that is only drawn as a wolf strikes no faster, and the mark
   * says that one does.
   */
  private mark(by: string, on: string, critical: boolean): void {
    const actor = this.actors.get(by);
    if (!actor) return;
    const own = shapeMark(actor.hamn);
    if (!own && !critical) return;
    const struck = this.bodyOf(on);
    const { colors } = own ?? { colors: CRITICAL_COLORS };
    if (own?.tusks) {
      if (!struck) return;
      this.settle(struck.feet);
      this.tusks.strike(own.tusks, colors, on, struck, this.bodyOf(by), this.time);
      this.scatter(own.tusks.sparks, colors, struck);
      return;
    }
    const strokes = own?.strokes ?? CRITICAL_TRACE;
    if (actor.claw(strokes, colors) && struck) this.scatter(strokes.sparks, colors, struck);
  }

  /** Sparks off a mark. */
  private scatter(sparks: number, colors: TraceColors, struck: TraceBody): void {
    const { a } = this;
    a.copy(struck.feet)
      .sub(this.anchor)
      .addScaled(struck.up, 0.62 * struck.height);
    for (let i = 0; i < sparks; i++) {
      const v = () => (this.roll() - 0.5) * 7;
      this.motes.add('spark', colors, this.time, 0.3, a.x, a.y, a.z, v(), v(), v(), 0.045);
    }
  }

  private wisp(id: string, trace: StyleTrace): void {
    const body = this.bodyOf(id);
    if (!body || !trace.wisp) return;
    let w = this.wisps.find((x) => x.id === id);
    if (!w) {
      w = this.wisps.find((x) => x.id === null) ?? this.wisps[0];
      w.id = id;
      w.since = this.time;
      w.next = this.time;
      w.mid.copy(body.feet).sub(this.anchor);
    }
    w.trace = trace;
    // Slowed once more: it stays.
    if (w.until !== Infinity) w.since = this.time;
    w.until = Infinity;
    w.radius = body.radius;
    w.height = body.height;
  }

  private unwind(id: string): void {
    for (const w of this.wisps) if (w.id === id && w.until === Infinity) w.until = this.time;
  }

  private sign(id: string, trace: StyleTrace): void {
    const body = this.bodyOf(id);
    if (!body) return;
    this.settle(body.feet);
    const s = this.signs.find((x) => x.id === null) ?? this.signs[0];
    s.id = id;
    s.trace = trace;
    s.at = this.time;
    s.shed = 0;
    s.mid.copy(body.feet).sub(this.anchor);
    s.radius = body.radius;
    s.height = body.height;
  }

  // --- The frame -----------------------------------------------------------------------------

  private lay(): void {
    const { ribbons } = this;
    ribbons.begin();
    for (const s of this.strands) if (s.live) this.layStrand(s);
    for (const a of this.arcs) if (a.live) this.layArc(a);
    for (const w of this.wisps) if (w.id !== null) this.layWisp(w);
    for (const s of this.signs) if (s.id !== null) this.laySign(s);
    this.tusks.lay(ribbons, this.anchor, this.time, this.bodyOf);
    this.charges.lay(ribbons, this.anchor, this.time, this.bodyOf);
    this.spells.lay(ribbons, this.anchor, this.time, this.bodyOf);
    ribbons.end();
  }

  private layStrand(s: Strand): void {
    const now = this.time;
    const { edge } = s;
    const life = Math.max(edge?.life ?? 0, 0);
    if (s.to < now - life && s.clawed < now - s.strokes.life) {
      // A plain blow in a shape may still get its claws a moment after it landed.
      if (edge || s.to < now - 0.2) {
        s.live = false;
        for (const a of this.actors.values()) a.drop(s);
        return;
      }
    }
    if (s.from >= now) return;
    if (edge) this.layEdge(s, edge);
    if (s.claws && now - s.clawed < s.strokes.life) this.layClaws(s, s.claws);
  }

  private layEdge(s: Strand, edge: EdgeTrace): void {
    const { ribbons, points, time: now } = this;
    const { segments: N, taper } = TRACE_TUNING;
    const first = Math.max(s.from, now - edge.life);
    const last = Math.min(s.to, now, s.path.to);
    if (!(last > first)) return;
    for (let i = 0; i <= N; i++) s.path.sample(first + ((last - first) * i) / N, points, i * 6);
    // How far the outer end has gone before the oldest place that is seen: the borders stay put.
    const whole = (first - s.from) * 9;
    const line = edge.line * (0.5 + 0.5 * s.size);
    // Over, it is pointed at both ends: a crescent.
    const over = s.to < now ? Math.min(1, (now - s.to) / 0.1) : 0;
    for (let pass = 0; pass < 2; pass++) {
      ribbons.band(edge.colors, s.seed);
      let along = whole;
      for (let i = 0; i <= N; i++) {
        const o = i * 6;
        const t = first + ((last - first) * i) / N;
        const age = (now - t) / edge.life;
        if (i > 0) along += gap(points, o + 3, o - 3);
        const u = i / N;
        const grown = Math.min(1, u / taper);
        const wide = grown * (2 - grown) * (1 - over * 0.7 * Math.max(0, (u - 0.75) / 0.25) ** 2);
        if (pass === 0) ribbons.sheet(points, o, edge.width * wide, age, along, edge.dense);
        else {
          const p = Math.max(0, i - 1) * 6 + 3;
          const n = Math.min(N, i + 1) * 6 + 3;
          ribbons.line(
            points[o + 3],
            points[o + 4],
            points[o + 5],
            points[n] - points[p],
            points[n + 1] - points[p + 1],
            points[n + 2] - points[p + 2],
            (line / 2) * (0.15 + 0.85 * wide) * (1 - 0.35 * age),
            age,
            along,
            1,
          );
        }
      }
    }
    // Motes off the outer end, as many as the way is old.
    const share = Math.min(1, (now - s.from) / 0.16);
    for (; s.shed < edge.motes * share && last > s.from; s.shed++) {
      s.path.sample(last - this.roll() * Math.min(0.05, last - first), points);
      const [x, y, z] = [points[3], points[4], points[5]];
      s.path.sample(Math.max(first, last - 0.03), points);
      // They go on the way the edge went, a good deal slower.
      const v = 5;
      const w = () => (this.roll() - 0.5) * 1.1;
      this.motes.add(
        'mote',
        edge.colors,
        now,
        edge.life * (0.9 + 0.9 * this.roll()),
        x + w() * 0.06,
        y + w() * 0.06,
        z + w() * 0.06,
        (x - points[3]) * v + w(),
        (y - points[4]) * v + w(),
        (z - points[5]) * v + w(),
        0.03 + 0.03 * this.roll(),
      );
    }
  }

  private layClaws(s: Strand, colors: TraceColors): void {
    const { ribbons, points, time: now } = this;
    const C = s.strokes;
    const N = 26;
    // Into the struck one, and no further than the weapon has come.
    const last = s.clawed + C.into;
    const first = Math.max(s.path.from, last - C.reach);
    const come = (Math.min(s.path.to, now) - first) / (last - first);
    if (!(come > 0)) return;
    const torn = Math.min(1, come, (now - s.clawed) / C.tear + 0.3);
    const old = (now - s.clawed) / C.life;
    for (let c = 0; c < C.claws; c++) {
      ribbons.band(colors, s.seed + c * 5.3);
      const k = C.off + c * C.apart;
      // Each begins a little later than the one before and ends a little sooner.
      const from = 0.14 * c;
      const to = Math.min(torn, 1 - 0.06 * c);
      if (to <= from) break;
      let along = 0;
      for (let i = 0; i <= N; i++) {
        const v = from + ((to - from) * i) / N;
        const t = first + (last - first) * v;
        const step = (last - first) * 0.02;
        s.path.sample(Math.max(first, t - step), points, 0);
        s.path.sample(Math.min(last, s.path.to, t + step), points, 6);
        s.path.sample(t, points, 12);
        // Beside the weapon: across its sweep, and inward, so that they show from every side.
        const rx = points[15] - points[12];
        const ry = points[16] - points[13];
        const rz = points[17] - points[14];
        const tx = points[9] - points[3];
        const ty = points[10] - points[4];
        const tz = points[11] - points[5];
        const long = Math.hypot(rx, ry, rz) || 1;
        const nx = ry * tz - rz * ty;
        const ny = rz * tx - rx * tz;
        const nz = rx * ty - ry * tx;
        const flat = Math.hypot(nx, ny, nz) || 1;
        const inward = -0.95 * (k - C.off) * s.size;
        const aside = k * s.size;
        if (i > 0) along += 0.05;
        // Drawn out to a point behind, thickest where it dug in, and a short point ahead.
        const u = i / N;
        ribbons.line(
          points[15] + (nx / flat) * aside + (rx / long) * inward,
          points[16] + (ny / flat) * aside + (ry / long) * inward,
          points[17] + (nz / flat) * aside + (rz / long) * inward,
          tx,
          ty,
          tz,
          (C.line / 2) * s.size * 1.6 * u ** 0.9 * (1 - u) ** 0.55,
          0.22 + 0.78 * old,
          along,
          1,
        );
      }
    }
  }

  /** A crescent round the front of the struck one's legs, drawn from one side to the other. */
  private layArc(a: Arc): void {
    const u = (this.time - a.at) / a.burst.life;
    if (u < 0) return;
    if (u >= 1) {
      a.live = false;
      return;
    }
    const { ribbons } = this;
    const N = 22;
    const drawn = Math.min(1, 0.25 + u / 0.22);
    const r = a.radius * (1 + 0.35 * u);
    ribbons.band(a.burst.colors, a.seed);
    for (let i = 0; i <= N * drawn; i++) {
      const v = i / N;
      const w = (v - 0.5) * 3.9;
      const [c, s] = [Math.cos(w), Math.sin(w)];
      const [f, g] = [r * c, r * s];
      ribbons.line(
        a.mid.x + a.front.x * f + a.side.x * g,
        a.mid.y + a.front.y * f + a.side.y * g,
        a.mid.z + a.front.z * f + a.side.z * g,
        a.side.x * c - a.front.x * s,
        a.side.y * c - a.front.y * s,
        a.side.z * c - a.front.z * s,
        0.11 * Math.sin(Math.PI * v) ** 0.8,
        u,
        v * 2,
        1,
      );
    }
  }

  /** Strands that go round the legs of the slowed, as long as it is. */
  private layWisp(w: Wisp): void {
    const now = this.time;
    const T = TRACE_TUNING;
    const look = w.trace.wisp!;
    const gone = w.until === Infinity ? 0 : (now - w.until) / T.goes;
    if (gone >= 1) {
      w.id = null;
      w.until = Infinity;
      return;
    }
    const body = this.bodyOf(w.id!);
    if (body) {
      this.a.copy(body.feet).sub(this.anchor);
      const k = this.a.distanceTo(w.mid) > T.jump ? 1 : 1 - Math.exp(-this.dt / T.follow);
      w.mid.scale(1 - k).addScaled(this.a, k);
      w.up.copy(body.up);
      w.radius = body.radius;
      w.height = body.height;
    } else if (w.until === Infinity) w.until = now;
    const here = Math.min(1, (now - w.since) / T.comes) * (1 - gone);
    const { up } = w;
    const side = someAcross(up, this.b);
    const front = this.c.copy(up).cross(side);
    const { ribbons } = this;
    const N = 14;
    const size = 0.5 + (0.5 * w.height) / T.body;
    for (let i = 0; i < look.strands; i++) {
      const share = (i + 0.5) / look.strands;
      const way = i % 2 ? -1 : 1;
      const at = way * look.turn * (now + 9) * (1 - 0.18 * i) + i * 2.1;
      const high = look.height * w.height * share;
      const r = (w.radius + 0.06) * (1.08 - 0.16 * share);
      ribbons.band(look.colors, i * 3.7);
      for (let j = 0; j <= N; j++) {
        const v = j / N;
        const a = at + way * v * 2.6;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const y = Math.max(0.05, high + 0.05 * w.height * share * Math.sin(a * 2 + i + now * 1.3));
        ribbons.line(
          w.mid.x + (side.x * c + front.x * s) * r + up.x * y,
          w.mid.y + (side.y * c + front.y * s) * r + up.y * y,
          w.mid.z + (side.z * c + front.z * s) * r + up.z * y,
          front.x * c - side.x * s,
          front.y * c - side.y * s,
          front.z * c - side.z * s,
          (look.line / 2) * size * Math.sin(Math.PI * v ** 1.5) * (0.4 + 0.6 * here),
          0.18 + 0.75 * (1 - here),
          v * 2,
          0.85 * here,
        );
      }
    }
    if (now >= w.next && gone === 0) {
      w.next = now + 0.16;
      const a = this.roll() * 2 * Math.PI;
      const r = w.radius + 0.08;
      this.motes.up.value.set(up.x, up.y, up.z);
      const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
      const y = 0.06 + look.height * w.height * this.roll();
      this.motes.add(
        'mote',
        look.colors,
        now,
        0.7,
        w.mid.x + side.x * c + front.x * s + up.x * y,
        w.mid.y + side.y * c + front.y * s + up.y * y,
        w.mid.z + side.z * c + front.z * s + up.z * y,
        up.x * 0.4,
        up.y * 0.4,
        up.z * 0.4,
        0.024 + 0.014 * this.roll(),
      );
    }
  }

  /**
   * A sign round the user: two waves braided into a ring that rises from the feet, angular marks
   * under it that point up, and a ring on the ground it leaves.
   */
  private laySign(s: Sign): void {
    const now = this.time;
    const look = s.trace.sign!;
    const u = (now - s.at) / look.life;
    const body = this.bodyOf(s.id!);
    if (u >= 1) {
      s.id = null;
      return;
    }
    if (body) {
      s.mid.copy(body.feet).sub(this.anchor);
      s.up.copy(body.up);
      s.height = body.height;
      s.radius = body.radius;
    }
    const { up, mid } = s;
    const side = someAcross(up, this.b);
    const front = this.c.copy(up).cross(side);
    const { ribbons } = this;
    const size = s.height / TRACE_TUNING.body;
    const eased = 1 - (1 - Math.min(1, u / 0.85)) ** 2.2;
    const high = 0.06 + look.rise * s.height * eased;
    const come = Math.min(1, u / 0.12);
    const age = Math.max(0, (u - 0.55) / 0.45);
    const r = (s.radius + 0.24 * size) * (0.75 + 0.25 * come) * (1 + 0.12 * age);
    const half = (look.line / 2) * (0.5 + 0.5 * size) * come;
    const turn = 1.5 * (now - s.at);
    const put = (
      a: number,
      y: number,
      rr: number,
      da: number,
      dy: number,
      h: number,
      old: number,
      along: number,
      dense: number,
    ) => {
      const [c, n] = [Math.cos(a), Math.sin(a)];
      ribbons.line(
        mid.x + (side.x * c + front.x * n) * rr + up.x * y,
        mid.y + (side.y * c + front.y * n) * rr + up.y * y,
        mid.z + (side.z * c + front.z * n) * rr + up.z * y,
        (front.x * c - side.x * n) * da * rr + up.x * dy,
        (front.y * c - side.y * n) * da * rr + up.y * dy,
        (front.z * c - side.z * n) * da * rr + up.z * dy,
        h,
        old,
        along,
        dense,
      );
    };
    const lobes = 7;
    const deep = 0.075 * size;
    for (let strand = 0; strand < 2; strand++) {
      ribbons.band(look.colors, strand * 4.1);
      const N = 98;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * 2 * Math.PI;
        const w = a * lobes + strand * Math.PI;
        const slope = lobes * deep * Math.cos(w);
        put(
          a + turn,
          high + deep * Math.sin(w),
          r * (1 + 0.02 * Math.cos(w)),
          1,
          slope,
          half,
          age,
          a,
          1,
        );
      }
    }
    // A veil that hangs from it.
    ribbons.band(look.colors, 2.7);
    const hangs = Math.min(high - 0.03, 0.5 * size) * come;
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * 2 * Math.PI + turn;
      const x = (side.x * Math.cos(a) + front.x * Math.sin(a)) * r;
      const y = (side.y * Math.cos(a) + front.y * Math.sin(a)) * r;
      const z = (side.z * Math.cos(a) + front.z * Math.sin(a)) * r;
      for (let k = 0; k < 2; k++) {
        const h = high - (1 - k) * hangs;
        ends[k * 3] = mid.x + x + up.x * h;
        ends[k * 3 + 1] = mid.y + y + up.y * h;
        ends[k * 3 + 2] = mid.z + z + up.z * h;
      }
      ribbons.sheet(ends, 0, 1, Math.max(age, 0.1), i * 0.13, 0.42);
    }
    // The marks: arrowheads that point up, one over the other, turning the other way.
    const marks = 7;
    for (let m = 0; m < marks; m++)
      for (let row = 0; row < 2; row++) {
        const y = high - (0.2 + 0.13 * row) * size * come;
        if (y < 0.03) continue;
        ribbons.band(look.colors, m + row * 2.3);
        const mid2 = (m / marks) * 2 * Math.PI - 0.55 * turn;
        for (let i = -4; i <= 4; i++) {
          const k = i / 4;
          const wide = (0.1 * size) / r;
          put(
            mid2 + k * wide,
            y - Math.abs(k) * 0.085 * size,
            r,
            wide,
            k === 0 ? 0 : -Math.sign(k) * 0.085 * size,
            half * 0.62 * (1 - 0.75 * Math.abs(k)),
            Math.max(age, 0.12 + 0.3 * row),
            k + 1,
            0.9 - 0.25 * row,
          );
        }
      }
    // The ring it leaves on the ground.
    ribbons.band(look.colors, 9);
    const wide = r * (0.8 + 0.9 * eased);
    for (let i = 0; i <= 40; i++)
      put(
        (i / 40) * 2 * Math.PI,
        0.05,
        wide,
        1,
        0,
        half * 1.1,
        Math.min(1, 0.15 + u * 1.5),
        i * 0.15,
        0.8,
      );
    this.motes.up.value.set(up.x, up.y, up.z);
    for (; s.shed < look.motes * Math.min(1, u / 0.7); s.shed++) {
      const a = this.roll() * 2 * Math.PI;
      const [c, n] = [Math.cos(a) * r, Math.sin(a) * r];
      const y = high * (0.3 + 0.7 * this.roll());
      const v = 0.8 + 1.2 * this.roll();
      this.motes.add(
        'mote',
        look.colors,
        now,
        0.6 + 0.5 * this.roll(),
        mid.x + side.x * c + front.x * n + up.x * y,
        mid.y + side.y * c + front.y * n + up.y * y,
        mid.z + side.z * c + front.z * n + up.z * y,
        up.x * v,
        up.y * v,
        up.z * v,
        0.028 + 0.03 * this.roll(),
      );
    }
  }

  // --- Inside --------------------------------------------------------------------------------

  /** Keeps what is in the air near the place it is measured from. */
  private settle(at: Readonly<Vec3d>): void {
    if (!this.anchored) {
      this.anchored = true;
      this.anchor.copy(at);
      return;
    }
    if (this.anchor.distanceTo(at) < TRACE_TUNING.far) return;
    const [x, y, z] = [this.anchor.x - at.x, this.anchor.y - at.y, this.anchor.z - at.z];
    this.anchor.copy(at);
    for (const s of this.strands) s.path.shift(x, y, z);
    this.motes.shift(x, y, z);
    for (const s of [...this.arcs, ...this.wisps, ...this.signs]) {
      s.mid.x += x;
      s.mid.y += y;
      s.mid.z += z;
    }
  }

  /** A band and a mote of no size, which have both materials compiled. */
  private unseen(): void {
    if (this.ribbons.triangles > 0) return;
    this.ribbons.begin();
    this.ribbons.band(STYLE_TRACES.strike.edge!.colors, 0);
    for (let i = 0; i < 2; i++) this.ribbons.line(0, 0, 0, 1, 0, 0, 0, 1, 0, 0);
    this.ribbons.end();
  }

  /** The traces' own dice: looks alone, and the same in every run. */
  private roll(): number {
    this.dice = (Math.imul(this.dice, 48271) >>> 0) % 2147483647 || 1;
    return this.dice / 2147483647;
  }
}
