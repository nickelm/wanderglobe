/**
 * Nornir's character controller (P-019, WP-2.21; WP-2.115; its own rules since WP-2.122): the
 * game's rules for a body on the ground, over Wanderglobe's `KinematicBody`, which does the
 * sweep, the step, the floor, the ceiling, the obstacles and the fall and reports them
 * (`@nickelm/wanderglobe/body`). Headless (D-083, Rule 6): it knows the ground only through the
 * provider its host gives it, which the shell points at the drawn surface, snow included, and the
 * layered ground (Rule 12). The numbers are `CHARACTER_TUNING` (`movement.ts`).
 *
 * - **Moving.** The feet move along great circles; the heading is carried along (parallel
 *   transport), so the walk is the same over a pole. Speed eases toward the wanted speed;
 *   backpedaling runs at `backpedal` of it, and slopes change nothing (D-1484). What a rock wall
 *   or a ledge refuses goes on along it (`deflect`), as the body does along a trunk by itself.
 * - **Slopes** (D-700). A climb over 40° along the move is refused, and so is a step up onto ground
 *   that would not hold it; the character stops dead, unless it only brushes the slope (`glance`,
 *   D-1484). Ground over 46° in full does not hold the character: it slides down the fall line,
 *   gaining g (sin θ − μ cos θ) to 8 m/s, steered a little across it, until the ground is under 43°.
 * - **Steps and jumps** start from and end on ground that can be climbed: a stone on a slope too
 *   steep is no stair, and nothing is hopped up a face.
 * - **Water** (D-702). Water over 1.1 m deep is swum at its surface (`swimGround`), by a body of
 *   its own size from its own depth on; how fast one crosses it goes by the depth alone; the banks are left by the slope rule, and where an edge stands close over the water, Jump lifts the
 *   swimmer onto it.
 * - **Falls** (D-701, `fall.ts`). A landing is kept (`lastFall`) with the speed that counts (`into`):
 *   a run down a slope lands softly, and a cliff is one fall to its foot, slid or dropped (D-1633);
 *   `fallHarm` gives what it costs.
 *
 * What it is doing reads from `state` (or `sliding`, `swimming`, `airborne`), `velocity`, `climb`,
 * `landed` and `lastFall`.
 */
import { KinematicBody } from '@nickelm/wanderglobe/body';
import type {
  BodyColumn,
  BodyFall,
  BodyGate,
  BodyGround,
  BodyObstacles,
  BodyShape,
  BodySpec,
  BodyStep,
  BodySupport,
} from '@nickelm/wanderglobe/body';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { Fall } from './fall';
import { CHARACTER_TUNING, slideGain } from './movement';
import type { CharacterTuning, Landing } from './movement';
import { swimGround } from './swimGround';

export { CHARACTER_TUNING, fallHarm, slideGain, speedInto } from './movement';
export type { CharacterTuning, Landing } from './movement';

/** The body's spec from the tuning. */
export function characterSpec(t: CharacterTuning): BodySpec {
  return {
    height: t.bodyHeight,
    footprint: t.footprint,
    radius: t.radius,
    step: t.stepHeight,
    stepDown: t.stepDown,
    climb: t.maxSlope,
    probe: t.slopeProbe,
    stand: t.maxStand,
    gravity: t.gravity,
  };
}

/** What the controller reads each step: −1..1 each, from the input layer's intent. */
export interface CharacterInput {
  forward: number;
  /** Right positive. */
  sidestep: number;
  /** Clockwise positive. */
  turn: number;
  run: boolean;
  /** A jump was asked for this step (the key's press). */
  jump: boolean;
}

/** A column of the layered ground: its floor and the ceiling over it (m). */
export type CharacterColumn = BodyColumn;

/** The ground as the controller sees it: the body's. */
export type CharacterGround = BodyGround;

/** What the character does: on its feet, sliding down a slope, in the air, or swimming. */
export type MovementState = 'grounded' | 'sliding' | 'airborne' | 'swimming';

/** The ground under a footprint, as the slope rules read it. */
interface Footing {
  /** The full gradient (rise over run); at an edge or a foot, where half of it is flat, that half's. */
  slope: number;
  /** The fall line, a unit tangent; zero on flat ground. */
  down: Vec3d;
}

/** What an `ObstacleField` tells of its solids beyond the body's questions. */
interface Solids {
  forEachNear(d: Readonly<Vec3d>, reach: number, fn: (s: { cls: string }) => void): void;
}

/** Ground this far over or under the feet still counts in reading a slope (m). */
const FOOTING_REACH = 3;
/** A footprint one half of which falls less than this share of the whole is an edge, not a slope. */
const EDGE_SHARE = 0.5;
/** A slide that gets nowhere for this long is wedged, and the character may walk (s). */
const WEDGED_AFTER = 0.4;
/** Directions looked at round a body that is refused, and the least share of its move kept. */
const RING = 12;
const DEFLECT_LEAST = 0.25;
/** A move that falls by less than this (rise over run) does not go down the slope, but up or across. */
const ACROSS = 0.35;
/** How far aside of its foot a move along a slope is tried, as shares of it: the foot may bend. */
const ASIDE = [0, 0.1, 0.25, 0.5];

const north = new Vec3d();
const east = new Vec3d();
const fwd = new Vec3d();
const right = new Vec3d();
const move = new Vec3d();
const side = new Vec3d();
const wall = new Vec3d();
const shape: BodyShape = { radius: 0, height: 0, step: 0 };
const under: BodySupport = { floor: 0, slope: 0, ceiling: 0 };

export class CharacterController {
  /** The kinematic body it moves; its ground is `ground` with the water that carries a swimmer. */
  readonly body: KinematicBody;
  /** Compass heading (rad, clockwise from north). */
  heading = 0;
  /** Horizontal velocity in the local frame: forward and right of the heading (m/s). */
  readonly velocity = { forward: 0, right: 0 };
  /** Distance walked (m), for a figure's stride. */
  walked = 0;
  /** What it did in the last step. */
  state: MovementState = 'airborne';
  /** The landing of the last step, null if it did not land; the last one of all, null before it. */
  landed: Landing | null = null;
  lastFall: Landing | null = null;
  /** Whether the last step was refused as a stair onto ground too steep to climb, or too high. */
  stepRefused = false;
  /** Whether it was refused as a step up onto ground that would not hold the character. */
  private steep = false;
  /** The slope under the feet before the step, as the body reads it (rise over run). */
  private slopeWas = 0;
  /** How far the step's move goes (m). */
  private long = 0;
  /** The velocity asked for (m/s), forward and to the right. */
  private readonly want = { forward: 0, right: 0 };
  /** A host's own rule for entering a column (a wolf's dread of water), null for none. */
  gate: BodyGate | null = null;
  readonly input: CharacterInput = { forward: 0, sidestep: 0, turn: 0, run: true, jump: false };
  /** The share of its speeds it moves at: 1, or what a fight does to it (a slow, a _Charge_). */
  pace = 1;
  private tune: CharacterTuning = CHARACTER_TUNING;
  private readonly foot: Footing = { slope: 0, down: new Vec3d() };
  private readonly fall = new Fall();
  /** The slide's speed down the fall line and across it, to its right (m/s, along the ground's plan). */
  private readonly slide = { down: 0, across: 0, still: 0, wedged: false };

  constructor(
    readonly radius: number,
    readonly ground: CharacterGround,
  ) {
    const water = swimGround(ground, () => this.tune.swimDepth);
    this.body = new KinematicBody(radius, water, characterSpec(this.tune));
    this.body.gate = (to, floor) => this.enter(to, floor);
  }

  /** The values it runs on; setting them sets the body's spec too. */
  get tuning(): CharacterTuning {
    return this.tune;
  }

  set tuning(t: CharacterTuning) {
    this.tune = t;
    this.body.spec = characterSpec(t);
  }

  /** What stands on the ground (`ObstacleField`), null for the bare ground. */
  get obstacles(): BodyObstacles | null {
    return this.body.obstacles;
  }

  set obstacles(o: BodyObstacles | null) {
    this.body.obstacles = o;
  }

  get sliding(): boolean {
    return this.state === 'sliding';
  }

  get swimming(): boolean {
    return this.state === 'swimming';
  }

  get airborne(): boolean {
    return this.state === 'airborne';
  }

  /** Vertical speed in the air (m/s, up positive). */
  get climb(): number {
    return this.body.climb;
  }

  /** The water over the bed at the feet (m), also under a swimmer; 0 where dry. */
  get waterDepth(): number {
    const level = this.body.last.water;
    if (level === null) return 0;
    if (!this.swimming) return this.body.last.depth;
    const c = this.ground.layers?.(this.spot, this.height, 0);
    const bed = c ? c.floor : this.ground.height(this.spot);
    return bed === null || bed === -Infinity ? this.body.last.depth : Math.max(0, level - bed);
  }

  /** Unit direction under the feet. */
  get spot(): Vec3d {
    return this.body.spot;
  }

  /** Height of the feet above sea level (m). */
  get height(): number {
    return this.body.height;
  }

  get onGround(): boolean {
    return this.body.onGround;
  }

  /** The body's last step: its contacts and fall. */
  get last(): BodyStep {
    return this.body.last;
  }

  /** The room over the feet (m): the ceiling less the feet's height, Infinity in the open. */
  headroom(): number {
    return this.body.headroom();
  }

  /** Horizontal speed (m/s). */
  get speed(): number {
    return Math.hypot(this.velocity.forward, this.velocity.right);
  }

  /**
   * Puts the character over `dir`, facing `heading`, standing still on the highest floor at or
   * under `feet` (m; the top surface by default). Where the ground is not known yet, the body
   * waits over `dir` and is put down when it is.
   */
  place(dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.heading = wrap(heading);
    this.velocity.forward = this.velocity.right = 0;
    this.landed = null;
    this.endSlide();
    this.fall.end();
    this.body.place(dir, feet);
    if (!this.body.waiting) this.putDown();
  }

  /** Turns by `d` radians (positive clockwise). */
  turn(d: number): void {
    this.heading = wrap(this.heading + d);
  }

  /** Stands still at once where it has ground under it; in the air and in a slide it goes on. */
  halt(): void {
    if (this.sliding || !(this.body.onGround || this.swimming)) return;
    this.velocity.forward = this.velocity.right = 0;
  }

  /** One step of `dt` seconds. */
  step(dt: number): void {
    const t = this.tune;
    const inp = this.input;
    const body = this.body;
    const jump = inp.jump;
    inp.jump = false;
    this.landed = null;
    this.stepRefused = this.steep = false;
    this.slopeWas = body.last.slope;
    if (inp.turn !== 0) this.turn(inp.turn * t.turnRate * dt);
    // Put down where the ground was unknown: wait for it, turning on the spot.
    if (body.waiting) {
      if (!body.settle()) return;
      this.putDown();
    }
    const swims = this.swimming;
    if (swims) this.sinkWithWater();
    this.frame(body.spot);
    // The wanted velocity in the heading's frame.
    const len = Math.hypot(inp.forward, inp.sidestep);
    let wantF = 0;
    let wantR = 0;
    if (len > 0) {
      // The water's depth sets the speed, not the body's height: all peoples cross it alike.
      const deep = (swims || body.onGround) && this.waterDepth > t.wade;
      let top = deep ? t.swim : inp.run ? t.run : t.walk;
      top *= this.pace;
      if (inp.forward < 0) top *= t.backpedal;
      wantF = (top * inp.forward) / Math.max(1, len);
      wantR = (top * inp.sidestep) / Math.max(1, len);
    }
    this.want.forward = wantF;
    this.want.right = wantR;
    const v = this.velocity;
    if (this.sliding) this.slideOn(dt, len > 0 ? inp.sidestep / Math.max(1, len) : 0, inp.forward);
    else {
      const k = Math.min(1, dt * t.accel * (body.onGround ? 1 : t.airControl));
      v.forward += (wantF - v.forward) * k;
      v.right += (wantR - v.right) * k;
      if (Math.abs(v.forward) < 0.01 && wantF === 0) v.forward = 0;
      if (Math.abs(v.right) < 0.01 && wantR === 0) v.right = 0;
    }
    if (jump && this.mayJump()) body.jump(Math.sqrt(2 * t.gravity * t.jumpHeight));

    // The move along the ground, in the heading's frame; the body checks it against the ground.
    const df = v.forward * dt;
    const dr = v.right * dt;
    const dist = Math.hypot(df, dr);
    const walks = body.onGround;
    move.set(0, 0, 0);
    if (dist > 0) move.addScaled(fwd, df).addScaled(right, dr);
    this.long = dist;
    const was = body.height;
    const r = body.step(move, dt, dist);
    if (r.landed) this.touch(r.landed);
    if (r.blocked !== null && r.blocked !== 'unknown') {
      if (!(walks && t.deflect && this.alongWall(dist, dt))) v.forward = v.right = 0;
    } else if (r.blocked !== null) v.forward = v.right = 0;
    else if (r.contact) {
      // Along a trunk or a wall: the part of the speed into it is gone.
      const nf = r.contact.normal.dot(fwd);
      const nr = r.contact.normal.dot(right);
      const into = v.forward * nf + v.right * nr;
      if (into < 0) {
        v.forward -= into * nf;
        v.right -= into * nr;
      }
    }
    if (r.moved > 0) {
      this.carryHeading(body.spot);
      this.walked += r.moved;
    }
    this.readState(dt);
    this.follow(was - body.height, dt);
  }

  /** The body came down on something. */
  private touch(f: Readonly<BodyFall>): void {
    const { body, foot, velocity: v, tune: t } = this;
    // A deck, a roof or a stone has a slope of its own and no fall line to read: the whole speed.
    const c = body.ground.layers!(body.spot, body.height, t.stepHeight);
    let slope = 0;
    let down = 0;
    if (c && c.floor >= body.height - 1e-3) {
      this.footing(body.spot, body.height);
      slope = foot.slope;
      down = v.forward * foot.down.dot(fwd) + v.right * foot.down.dot(right);
    }
    this.tell(f, this.fall.touch(f.height, slope, down, t));
  }

  /** A landing that counts for a free fall of `height` (m), less what the fall was counted for before. */
  private tell(f: Readonly<BodyFall>, height: number): void {
    const { fall } = this;
    const speed = (h: number) => Math.sqrt(2 * this.tune.gravity * h);
    this.lastFall = this.landed = { ...f, into: speed(height), before: speed(fall.paid) };
    fall.paid = Math.max(fall.paid, height);
  }

  /** The fall goes on in the air and down a face; where the character stands or swims, it is over. */
  private follow(down: number, dt: number): void {
    const { body, fall, tune: t } = this;
    if (this.airborne) {
      const c = body.column(body.spot, body.height, t.stepHeight);
      if (c) fall.air(body.height - c.floor, dt);
      return;
    }
    if (this.sliding) return fall.slide(down, this.foot.slope, t);
    // The end of a slide that was half a fall: no landing of the body's, but one all the same.
    const speed = Math.sqrt(2 * t.gravity * fall.carried);
    if (!this.landed && speed > t.fallSafe && fall.carried > fall.paid)
      this.tell({ speed, height: fall.carried, depth: body.last.depth }, fall.carried);
    fall.end();
  }

  /** What the body does after its step: in the air, afloat, on a slope that does not hold it, or on its feet. */
  private readState(dt: number): void {
    const t = this.tune;
    const { body, slide } = this;
    const r = body.last;
    if (!body.onGround) {
      this.endSlide();
      this.state = 'airborne';
      return;
    }
    if (this.floats()) {
      this.endSlide();
      this.state = 'swimming';
      return;
    }
    const slid = this.sliding;
    const limit = slid || slide.wedged ? t.slideEnd : t.maxStand;
    let slides = false;
    // The body's own reading settles most steps; only a steep one, or none, is looked at again.
    if (t.maxStand < Infinity && !(r.slope <= limit)) {
      slides = this.footing(body.spot, body.height).slope > limit;
    }
    if (!slides) {
      this.endSlide();
      this.state = 'grounded';
      return;
    }
    if (slid) {
      slide.still = r.moved < 0.5 * dt ? slide.still + dt : 0;
      if (slide.still > WEDGED_AFTER) slide.wedged = true;
    } else if (!slide.wedged) {
      // Into the slide with the speed it had, but none of it uphill.
      this.frame(body.spot);
      const { down } = this.foot;
      const f = down.dot(fwd);
      const g = down.dot(right);
      slide.down = Math.max(0, this.velocity.forward * f + this.velocity.right * g);
      slide.across = this.velocity.right * f - this.velocity.forward * g;
      slide.still = 0;
    }
    this.state = slide.wedged ? 'grounded' : 'sliding';
  }

  private endSlide(): void {
    const s = this.slide;
    s.down = s.across = s.still = 0;
    s.wedged = false;
  }

  /** A step of the slide's speed: down the fall line by the slope, across it by the keys. */
  private slideOn(dt: number, sidestep: number, forward: number): void {
    const t = this.tune;
    const { slide, foot, velocity: v } = this;
    const f = foot.down.dot(fwd);
    const g = foot.down.dot(right);
    // Speeds are kept in plan, as the body moves; the slide's own are along the slope.
    const cos = 1 / Math.hypot(1, foot.slope);
    slide.down = Math.min(t.slideMax * cos, slide.down + slideGain(foot.slope, t) * cos * dt);
    const want = (sidestep * f - forward * g) * t.slideSteer * t.slideMax;
    slide.across += (want - slide.across) * Math.min(1, dt * t.accel);
    const far = Math.hypot(slide.down, slide.across);
    const k = far > t.slideMax ? t.slideMax / far : 1;
    v.forward = k * (slide.down * f - slide.across * g);
    v.right = k * (slide.down * g + slide.across * f);
  }

  /**
   * The water under a swimmer went down at once (a set clock): it is let down with it, afloat or
   * onto the bed, and does not fall. A tide that ebbs with the clock running is followed step by step.
   */
  private sinkWithWater(): void {
    const { body } = this;
    const c = body.column(body.spot, body.height, this.tune.stepHeight);
    if (c && c.floor > -Infinity && body.height - c.floor > body.spec.stepDown)
      body.height = c.floor;
  }

  /** Whether the feet hang at the swimming depth under the water's surface. */
  private floats(): boolean {
    const level = this.body.last.water;
    return level !== null && Math.abs(level - this.body.height - this.tune.swimDepth) < 1e-6;
  }

  /** The body was put down: afloat where it is over deep water (`place` keeps feet over the sea's level). */
  private putDown(): void {
    const { body } = this;
    const c = body.column(body.spot, body.height, this.tune.stepHeight);
    const level = this.ground.waterLevel?.(body.spot) ?? null;
    if (body.onGround && c && level !== null && c.floor === level - this.tune.swimDepth) {
      body.height = c.floor;
      this.state = 'swimming';
    } else this.state = body.onGround ? 'grounded' : 'airborne';
  }

  /** A jump leaves ground that can be climbed, or the water where an edge is close. */
  private mayJump(): boolean {
    const t = this.tune;
    if (!this.body.onGround || this.sliding || t.jumpHeight <= 0) return false;
    if (this.swimming) return this.edgeAhead();
    if (t.maxStand === Infinity || this.body.last.slope <= t.maxSlope) return true;
    return this.footing(this.spot, this.height).slope <= t.maxSlope;
  }

  /** Whether a swimmer is at an edge that Jump lifts it onto: a floor ahead, near and low. */
  get atEdge(): boolean {
    if (!this.swimming) return false;
    this.frame(this.spot);
    return this.edgeAhead();
  }

  /** Whether a floor out of the swimming depth lies ahead, in reach of a jump out of the water. */
  private edgeAhead(): boolean {
    const t = this.tune;
    const { body, input } = this;
    // The way the keys ask for, or the facing.
    const len = Math.hypot(input.forward, input.sidestep);
    const f = len > 0 ? input.forward / len : 1;
    const s = len > 0 ? input.sidestep / len : 0;
    for (const reach of [t.edgeReach / 2, t.edgeReach]) {
      side
        .copy(body.spot)
        .addScaled(fwd, (f * reach) / this.radius)
        .addScaled(right, (s * reach) / this.radius)
        .normalize();
      const c = body.column(side, body.height + t.jumpHeight, 0);
      if (c && c.floor > body.height + t.stepHeight && c.floor <= body.height + t.jumpHeight)
        return true;
    }
    return false;
  }

  /**
   * Whether the body may enter a column: the host's rule, and D-700's step. A rise no slope
   * explains is a step: no higher than `stepHeight` however fast it is met, and onto ground that
   * can be climbed, so stones on a steep slope are no stair. Decks and landings carry a body
   * whatever lies under them.
   */
  private enter(to: Readonly<Vec3d>, floor: number): boolean {
    if (this.gate && !this.gate(to, floor)) return false;
    const t = this.tune;
    const { body } = this;
    if (t.maxStand === Infinity || !body.onGround) return true;
    const rise = floor - body.height;
    // The body's own reading of the slope settles most steps; at a foot it has half of what comes.
    if (this.onFeet && !(this.slopeWas <= t.maxStand / 2) && rise > -ACROSS * this.long) {
      this.steep = this.footing(to, floor).slope > t.maxStand && !this.onDeck(to, floor);
      if (this.steep) return false;
    }
    if (rise <= 0.02 || rise <= to.distanceTo(body.spot) * this.radius * t.maxSlope + 0.01)
      return true;
    let ok = rise <= t.stepHeight + 1e-6;
    if (ok && !this.onDeck(to, floor)) ok = this.footing(to, floor).slope <= t.maxSlope;
    this.stepRefused = !ok;
    return ok;
  }

  /** Whether it goes on its feet: not afloat, in a slide, or wedged where a slide ended. */
  private get onFeet(): boolean {
    return this.state === 'grounded' && !this.slide.wedged;
  }

  /** Whether the floor at `to` is the top of a built thing (a deck, a landing, a ramp), not a stone's. */
  private onDeck(to: Readonly<Vec3d>, floor: number): boolean {
    const o = this.body.obstacles as (BodyObstacles & Partial<Solids>) | null;
    if (!o?.forEachNear) return false;
    const t = this.tune;
    shape.radius = t.radius;
    shape.height = t.bodyHeight;
    shape.step = t.stepHeight;
    if (o.support(to, this.height, shape, under).floor < floor - 1e-6) return false;
    let deck = false;
    o.forEachNear(to, t.radius, (s) => {
      if (s.cls === 'floor') deck = true;
    });
    return deck;
  }

  /**
   * The ground's slope over the footprint at `d` for feet at `feet`: three samples across 1 m,
   * east and north and then along the fall line (D-700). The middle one tells a slope from the
   * edge of a ledge or the foot of a wall, which half the footprint stands level beside.
   * Ground not known counts as a wall. Reused from call to call.
   */
  private footing(d: Readonly<Vec3d>, feet: number): Footing {
    const r = this.tune.footprint;
    const { foot } = this;
    const { east: e, north: n } = localFrame(d);
    /** How far the floor `r` m along (x east, y north) lies over the feet; null for a wall. */
    const at = (x: number, y: number): number | null => {
      side
        .copy(d)
        .addScaled(e, (x * r) / this.radius)
        .addScaled(n, (y * r) / this.radius)
        .normalize();
      const { ground } = this.body;
      const c = ground.layers!(side, feet, FOOTING_REACH);
      return c && c.floor > -Infinity ? c.floor - feet : null;
    };
    // The ground's own middle, not the feet: a stone may carry them.
    const mid = at(0, 0) ?? 0;
    const across = (a: number | null, b: number | null): number => {
      if (a !== null && b !== null) return (a - b) / (2 * r);
      // Beside a wall, the free side's.
      return a !== null ? (a - mid) / r : b !== null ? (mid - b) / r : 0;
    };
    const gx = across(at(1, 0), at(-1, 0));
    const gy = across(at(0, 1), at(0, -1));
    const full = Math.hypot(gx, gy);
    foot.down.set(0, 0, 0);
    foot.slope = full;
    if (full < 1e-9) return foot;
    foot.down.addScaled(e, -gx / full).addScaled(n, -gy / full);
    const up = ((at(gx / full, gy / full) ?? mid) - mid) / r;
    const low = (mid - (at(-gx / full, -gy / full) ?? mid)) / r;
    const least = Math.max(0, Math.min(up, low));
    if (least < EDGE_SHARE * full) foot.slope = least;
    return foot;
  }

  /**
   * A refused move of `dist` m goes on along what refused it. False if there is no way along, and
   * the character stops. Ground too steep, under the open sky, is only brushed past: at under 20°
   * to its foot, by the way the keys ask for (D-1484).
   */
  private alongWall(dist: number, dt: number): boolean {
    const t = this.tune;
    const { body, velocity: v } = this;
    if (dist <= 0) return false;
    const { blocked, ceiling } = body.last;
    const slope =
      this.steep || ((blocked === 'slope' || blocked === 'wall') && ceiling === Infinity);
    const foot = slope && this.onFeet;
    if (foot) {
      this.footWay();
      const { forward, right: across } = this.want;
      const asked = Math.hypot(forward, across);
      const at = forward * wall.dot(fwd) + across * wall.dot(right);
      if (at > Math.sqrt(1 - t.glance ** 2) * asked) return false;
    } else if (!this.wallRound()) return false;
    const nf = wall.dot(fwd);
    const nr = wall.dot(right);
    // Along a foot that bends, the speed is along it already.
    const into = Math.max(0, v.forward * nf + v.right * nr);
    if (into === 0 && !foot) return false;
    const f = v.forward - into * nf;
    const g = v.right - into * nr;
    const along = Math.hypot(f, g);
    if (along < DEFLECT_LEAST * Math.hypot(v.forward, v.right)) return false;
    for (const aside of ASIDE) {
      move
        .set(0, 0, 0)
        .addScaled(fwd, f * dt)
        .addScaled(right, g * dt)
        .addScaled(wall, -aside * along * dt);
      // The fall and the floor had their share of the step's time.
      this.long = Math.hypot(1, aside) * along * dt;
      if (body.step(move, 0, this.long).moved > 0) {
        v.forward = f;
        v.right = g;
        return true;
      }
      if (!foot) return false;
    }
    return false;
  }

  /** Which way (`wall`) a slope at whose foot the body stands goes up: by the rise all round it. */
  private footWay(): void {
    const { body } = this;
    wall.set(0, 0, 0);
    this.ring(1.5 * this.tune.slopeProbe, (f, s) => {
      const c = body.ground.layers!(side, body.height, FOOTING_REACH);
      if (!c) return;
      // A floor out of reach is a face as high as one looks.
      const rise = c.floor === -Infinity ? FOOTING_REACH : c.floor - body.height;
      const up = Math.max(0, Math.min(FOOTING_REACH, rise));
      wall.addScaled(fwd, f * up).addScaled(right, s * up);
    });
    if (wall.length() > 0) wall.normalize();
  }

  /** Goes round the body at `reach` m: puts `side` there, `f` of it forward and `s` to the right. */
  private ring(reach: number, look: (f: number, s: number) => void): void {
    for (let k = 0; k < RING; k++) {
      const a = (2 * Math.PI * k) / RING;
      const f = Math.cos(a);
      const s = Math.sin(a);
      side
        .copy(this.body.spot)
        .addScaled(fwd, (f * reach) / this.radius)
        .addScaled(right, (s * reach) / this.radius)
        .normalize();
      look(f, s);
    }
  }

  /** Which way (`wall`) the columns round the body lie that it cannot enter; false if none does. */
  private wallRound(): boolean {
    const t = this.tune;
    const { body } = this;
    const reach = t.slopeProbe;
    const most = this.stepRefused ? t.stepHeight : Math.max(t.stepHeight, reach * t.maxSlope);
    wall.set(0, 0, 0);
    this.ring(reach, (f, s) => {
      const c = body.column(side, body.height, t.stepHeight + reach * t.maxSlope);
      const rise = c ? c.floor - body.height : -Infinity;
      if (rise === -Infinity || rise > most) wall.addScaled(fwd, f).addScaled(right, s);
    });
    const n = wall.length();
    if (n < 1e-6) return false;
    wall.scale(1 / n);
    return true;
  }

  /** The forward and right axes of the heading at `d`. */
  private frame(d: Readonly<Vec3d>): void {
    const f = localFrame(d);
    north.copy(f.north);
    east.copy(f.east);
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    fwd.set(0, 0, 0).addScaled(north, c).addScaled(east, s);
    right.set(0, 0, 0).addScaled(east, c).addScaled(north, -s);
  }

  /** Carries the heading's forward axis to `to` (parallel transport) and reads it back. */
  private carryHeading(to: Readonly<Vec3d>): void {
    fwd.addScaled(to, -fwd.dot(to)).normalize();
    const f = localFrame(to);
    this.heading = Math.atan2(fwd.dot(f.east), fwd.dot(f.north));
  }
}

function wrap(h: number): number {
  return h - 2 * Math.PI * Math.floor((h + Math.PI) / (2 * Math.PI));
}
