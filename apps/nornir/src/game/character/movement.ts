/**
 * The numbers and curves of how a character moves (WP-2.122, D-700 to D-702), apart from the
 * controller that applies them: a map's travel times (D-696) and a fight's vitals read the same
 * functions. Pure; every figure is a tuning value.
 */
import type { BodyFall } from '@nickelm/wanderglobe/body';

const DEG = Math.PI / 180;
/** A limit in degrees as rise over run, the limit itself inside it by a hair of rounding. */
const grade = (deg: number) => Math.tan(deg * DEG) + 1e-5;

export const CHARACTER_TUNING = {
  /** Speeds on flat ground (m/s, D-090). */
  walk: 2.5,
  run: 9,
  /** Backpedaling runs at this share of the speed. */
  backpedal: 0.55,
  /** How fast the speed eases toward the wanted one on the ground (1/s). */
  accel: 10,
  /** Turning speed on the keys (rad/s). */
  turnRate: 180 * DEG,
  /** Steepest climb (rise over run) along the move, over `slopeProbe` meters ahead. */
  maxSlope: grade(40),
  slopeProbe: 0.6,
  /** The steepest ground (rise over run) the body stands on; Infinity: it never slides. */
  maxStand: grade(46),
  /** A slide ends on ground gentler than this (rise over run). */
  slideEnd: grade(43),
  /** The friction μ of a slide: it gains g (sin θ − μ cos θ) down the slope. */
  slideFriction: 0.6,
  /** The fastest slide, along the slope (m/s). */
  slideMax: 8,
  /** How far the keys steer a slide: the share of `slideMax` they give across the fall line. */
  slideSteer: 0.2,
  /** Half the footprint the stand is read over (m). */
  footprint: 0.5,
  /** A rise under this is stepped up (m), onto ground the body can climb. */
  stepHeight: 0.35,
  /** On the ground the feet follow it down this far per step before it counts as a fall (m). */
  stepDown: 0.3,
  /** Water deeper than this is swum, the feet this far under its surface (m); Infinity: never. */
  swimDepth: 1.1,
  /**
   * Water deeper than this is crossed at a swimmer's speed, whoever wades or swims in it (m); in
   * shallower water one runs as fast as on land, also who has to swim there (D-1522).
   */
  wade: 1.1,
  /** Speed in the water (m/s). */
  swim: 4,
  /** Jump lifts a swimmer onto an edge this near (m). */
  edgeReach: 1,
  jumpHeight: 1.5,
  gravity: 9.81,
  /** Share of the ground's acceleration available in the air. */
  airControl: 0.2,
  /** The body's height and radius (m). */
  bodyHeight: 1.8,
  radius: 0.35,
  /** Whether a move that is refused may go on along what refused it, as it does along a trunk. */
  deflect: true,
  /** Ground too steep to climb is passed along only where this much of the move is left (D-1484). */
  glance: Math.cos(20 * DEG),
  /** No harm from a landing under this speed into the ground, all of the health from `fallLethal` on (m/s). */
  fallSafe: 9.9,
  fallLethal: 20.8,
  /** The steepest face (rise over run) a slide can brake a fall on; a steeper one adds to it (D-1633). */
  fallBrake: Math.tan(55 * DEG),
};

export type CharacterTuning = typeof CHARACTER_TUNING;

/** A landing as the controller tells it: the body's own, and the speed that counts. */
export interface Landing extends BodyFall {
  /**
   * The speed that counts (m/s): under `speed` on a slope that falls away (D-1485), over it at the end
   * of a fall in several touches (D-1633).
   */
  into: number;
  /** The speed that an earlier touch of the same fall was counted for already (m/s). */
  before?: number;
}

/**
 * The speed square into ground of `slope` (rise over run) for a body that falls at `speed` and
 * moves down the fall line at `down` (m/s, in plan). A run uphill makes no landing harder than
 * the fall alone.
 */
export function speedInto(speed: number, slope: number, down: number): number {
  return Math.max(0, Math.min(speed, (speed - down * slope) / Math.hypot(1, slope)));
}

/** What a slide gains down a slope of `slope` (rise over run), along it (m/s²); never negative. */
export function slideGain(slope: number, t: CharacterTuning = CHARACTER_TUNING): number {
  const cos = 1 / Math.hypot(1, slope);
  return Math.max(0, t.gravity * cos * (slope - t.slideFriction));
}

/**
 * The share of its full health a body loses in a landing (D-701, D-1485, D-1633): none under `fallSafe` or
 * into water of the swim depth, all of it from `fallLethal`, linear in v² (the height fallen) between.
 */
export function fallHarm(fall: Landing, t: CharacterTuning = CHARACTER_TUNING): number {
  if (fall.depth >= t.swimDepth - 1e-6) return 0;
  const lo = t.fallSafe * t.fallSafe;
  const hi = t.fallLethal * t.fallLethal;
  const share = (v: number) => Math.min(1, Math.max(0, (v * v - lo) / (hi - lo)));
  return Math.max(0, share(fall.into) - share(fall.before ?? 0));
}
