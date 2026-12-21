/**
 * The observer camera: it starts at a base or a port and
 * can look around and fly. All state and math are float64
 * (Vec3d) and nothing here touches Three.js, so it is testable; the scene
 * copies the results onto its camera at the origin, as with the orbit camera.
 *
 * - **Where:** it starts over a station's spot (observerStations.ts) at the
 *   station's eye height, then flies: W/S (and the stick) move along the view
 *   direction, so looking down while moving forward descends; A/D step
 *   sideways, level; R/F (and the height slider) climb and sink straight up and down.
 *   It keeps its altitude above sea level rather than following the ground,
 *   never closer than 2 m to the ground under the eye (`groundAt`, checked
 *   after each move) nor more than 20 km above it, the world view's
 *   envelope. It may fly anywhere: a station is only a starting point
 * Speed is 80 m/s near the
 *   ground and twice the height above ground per second higher up, five times
 *   faster with Shift.
 * - **Looking:** a drag (either mouse button, or one or two fingers) is
 *   mouse-look: right turns right, down looks down (grab
 *   semantics felt inverted, with the mouse and with a finger); Q/E turn; the wheel and pinch zoom the field of view from 70° down to 5°,
 *   like binoculars.
 * - **Touch:** the on-screen stick, height slider and ×5 toggle
 *   (ui/touchControls.ts) feed `stick`, added to the keys.
 * - **Ground:** the scene gives `groundAt`, the displayed surface with its
 *   snow (WP-2.47); until the ground under the eye is known it counts as sea
 *   level, and a station's eye height is applied once it is. The scene may also
 *   give the layered ground (`layersAt` with `aboveAt`, D-443): while `collide`
 *   holds, the eye then flies the interiors' voids — a bore's floor under it,
 *   its crown over it, its walls stopping it — where before it took G to enter.
 * - **The free camera** (P-019, WP-2.22) sets `manualSpeed` (the wheel scales it), a
 *   `boostFactor` of ten, a `clearance` under the chase camera's eye, and may switch
 *   `collide` off to pass under the ground; `placeAt` starts it from another camera's eye
 *   without a jump, and `pose`/`setPose` store and recall a view (bookmarks).
 * - **Clip planes:** a near plane of a tenth of the eye height (at most 1 m,
 *   at least 0.1 m), and the far plane at the horizon plus the tallest
 *   terrain beyond it. This range needs the reversed depth buffer (main.ts).
 */
import { DEG, KM, PLANET_SCALE } from '../../../core/units';
import type { Meters, Radians } from '../../../core/units';
import { Vec3d } from '../../../core/vec3d';
import { BOOST } from '../../common/orbitCamera';
import type { CameraControls, OrbitInput } from '../../common/orbitCamera';
import { localFrame } from '../../../world/edits/frame';
import type { ObserverStation } from './observerStations';
import { GROUND_PROFILE } from '../../../profiles/ground';

/** Eye height above the ground: from standing to orbit. */
export const OBSERVER_MIN_HEIGHT = GROUND_PROFILE.budgets.eyeHeightFloor;
export const OBSERVER_MAX_HEIGHT = 5000 * KM * PLANET_SCALE;
/** Above this height the ground under the eye is read from the coarse tiles, not the finest. */
export const OBSERVER_FINE_GROUND_HEIGHT = 20 * KM;
/** Vertical field of view: widest and narrowest (binoculars). */
export const OBSERVER_MAX_FOV = 70 * DEG;
export const OBSERVER_MIN_FOV = 5 * DEG;
export const OBSERVER_DEFAULT_FOV = 45 * DEG;
const MAX_PITCH = 85 * DEG;
/** How far under sea level the eye may go with collision off (m). */
const UNDERGROUND_FLOOR = -20 * KM;
/** The eye keeps this far (m) off a bore's walls: the layered ground's inset (D-443). */
export const OBSERVER_INSET = 0.3;
/** A step that runs into a bore's wall is tried at this many samples along it, the last clear one taken. */
const WALL_STEPS = 8;

/** A column of the layered ground: its floor (−Infinity where none is within reach) and ceiling (m). */
type ObserverColumn = { floor: number; ceiling: number } | null;

/** A view the free camera can store and recall: where the eye is and where it looks. */
export interface ObserverPose {
  /** Latitude and longitude of the spot under the eye (rad). */
  lat: Radians;
  lon: Radians;
  /** Eye altitude above the sphere (displayed m). */
  altitude: Meters;
  heading: Radians;
  pitch: Radians;
  fov: Radians;
}

export class ObserverCamera implements CameraControls {
  readonly input: OrbitInput = { forward: 0, right: 0, turn: 0, climb: 0 };
  /** The on-screen controls on touch screens (ui/touchControls.ts), added to the keys. */
  readonly stick = { forward: 0, right: 0, climb: 0, boost: 0 };
  station: ObserverStation | null = null;
  /** Unit direction of the spot under the eye. */
  readonly spot = new Vec3d(0, 0, 1);
  /** Eye altitude above the sphere (displayed m, exaggerated like the ground). */
  private alt: Meters = OBSERVER_MIN_HEIGHT;
  /** A station's eye height, applied once the ground under it is known. */
  private pendingHeight: Meters | null = null;
  /** Compass direction the observer faces (0 = north, π/2 = east). */
  heading: Radians = 0;
  /** Up from the horizon (negative looks down). */
  pitch: Radians = 0;
  /** Vertical field of view (rad). */
  fov: Radians = OBSERVER_DEFAULT_FOV;

  /** Displayed ground height under the eye, if known (from `groundAt`, or set by the scene). */
  groundHeight: Meters | null = null;
  /**
   * The displayed ground height at a unit direction, or null if unknown: the
   * scene's terrain. The camera asks after each move, so it cannot sink into
   * rising ground for even a frame.
   */
  groundAt: ((d: Readonly<Vec3d>) => number | null) | null = null;
  /** Highest displayed terrain (m), for the far plane. */
  terrainMaxHeight: Meters = 0;
  /** Flying speed (m/s) set by hand, or null for the height-dependent pace. */
  manualSpeed: number | null = null;
  /** The speed's factor with Shift (or the ×5 toggle). */
  boostFactor = BOOST;
  /** Nearest the eye comes to the ground (m). */
  clearance: Meters = OBSERVER_MIN_HEIGHT;
  /** Whether the ground stops the eye; off, it flies through and under it. */
  collide = true;
  /**
   * The layered ground (D-111) at a unit direction for a point `h` m high, within `reach` m
   * under it: the floor at or under it (−Infinity where none: the rock) and the ceiling over
   * that floor; null where the terrain is not known yet. Where given, while `collide` holds,
   * the eye flies the interiors' voids — a bore's floor under it, its crown over it, its
   * walls stopping it — so flying underground needs no G (D-443).
   */
  layersAt: ((d: Readonly<Vec3d>, h: number, reach?: number) => ObserverColumn) | null = null;
  /**
   * The lowest surface over `feet` m at a unit direction (m): where an eye found in the rock
   * is lifted to (D-443); null with `layersAt` null (the displayed surface then).
   */
  aboveAt: ((d: Readonly<Vec3d>, feet: number) => number | null) | null = null;

  /** Outputs, updated by `update()`. Planet-centered world frame, float64. */
  readonly eye = new Vec3d();
  readonly forward = new Vec3d();
  readonly up = new Vec3d();
  near: Meters = 1;
  far: Meters = 1;

  private readonly east = new Vec3d();
  private readonly north = new Vec3d();
  /** Whether the eye stands under a roof (its column's ceiling is finite: inside a bore). */
  private roofed = false;
  /** The move's start, to shorten or refuse a step that runs into a bore's wall. */
  private readonly moveSpot = new Vec3d();
  private moveHeading = 0;
  /** A sample direction along such a step. */
  private readonly probe = new Vec3d();

  constructor(readonly radius: Meters) {
    this.update(0);
  }

  /** Stands at a station: its spot, eye height, facing and pitch; the zoom resets. */
  setStation(s: ObserverStation | null): void {
    this.station = s;
    if (!s) return;
    this.place(s.point, s.facing, s.pitch, s.height);
  }

  /** Stands over `spot` facing `heading`, `height` m above the ground once it is known; the zoom resets. */
  place(spot: Readonly<Vec3d>, heading: number, pitch: number, height: number): void {
    this.spot.copy(spot).normalize();
    this.heading = wrapAngle(heading);
    this.pitch = pitch;
    this.fov = OBSERVER_DEFAULT_FOV;
    this.groundHeight = null;
    this.roofed = false;
    this.pendingHeight = clamp(height, OBSERVER_MIN_HEIGHT, OBSERVER_MAX_HEIGHT);
    this.alt = this.pendingHeight;
    this.update(0);
  }

  /**
   * Takes over from another camera: its eye (planet-centered, m), view direction and field
   * of view, exactly, so the switch does not jump.
   */
  placeAt(eye: Readonly<Vec3d>, forward: Readonly<Vec3d>, fov: Radians): void {
    const r = eye.length();
    this.spot.copy(eye).scale(1 / r);
    const { east, north } = localFrame(this.spot);
    const up = forward.dot(this.spot);
    this.pitch = clamp(Math.asin(clamp(up, -1, 1)), -MAX_PITCH, MAX_PITCH);
    this.heading = wrapAngle(Math.atan2(forward.dot(east), forward.dot(north)));
    this.fov = clamp(fov, OBSERVER_MIN_FOV, OBSERVER_MAX_FOV);
    this.pendingHeight = null;
    this.groundHeight = null;
    this.roofed = false;
    this.alt = r - this.radius;
    this.update(0);
  }

  /** The view now, to store. */
  get pose(): ObserverPose {
    return {
      lat: this.lat,
      lon: this.lon,
      altitude: this.alt,
      heading: this.heading,
      pitch: this.pitch,
      fov: this.fov,
    };
  }

  /** Recalls a stored view. */
  setPose(p: ObserverPose): void {
    const cl = Math.cos(p.lat);
    this.spot.set(cl * Math.sin(p.lon), Math.sin(p.lat), cl * Math.cos(p.lon));
    this.heading = wrapAngle(p.heading);
    this.pitch = clamp(p.pitch, -MAX_PITCH, MAX_PITCH);
    this.fov = clamp(p.fov, OBSERVER_MIN_FOV, OBSERVER_MAX_FOV);
    this.pendingHeight = null;
    this.groundHeight = null;
    this.roofed = false;
    this.alt = p.altitude;
    this.update(0);
  }

  /** The flying speed now (m/s), before the boost. */
  get speed(): number {
    return this.manualSpeed ?? Math.max(80, 2 * this.height);
  }

  /** Latitude and longitude of the spot, and the eye's altitude above the sphere (status and clock). */
  get lat(): Radians {
    return Math.asin(clamp(this.spot.y, -1, 1));
  }

  get lon(): Radians {
    return Math.atan2(this.spot.x, this.spot.z);
  }

  get altitude(): Meters {
    return this.alt;
  }

  /** The ground under the eye (displayed m, sea level if unknown). */
  private get ground(): Meters {
    return Math.max(0, this.groundHeight ?? 0);
  }

  /** Eye height above the ground under it (m). */
  get height(): Meters {
    return this.alt - this.ground;
  }

  set height(h: Meters) {
    this.alt = this.ground + clamp(h, OBSERVER_MIN_HEIGHT, OBSERVER_MAX_HEIGHT);
  }

  /** As the orbit camera reports it: 0 looks straight down, π/2 at the horizon. */
  get tilt(): Radians {
    return Math.PI / 2 + this.pitch;
  }

  get heightAboveGround(): Meters {
    return this.height;
  }

  /** Ground distance from the station's spot (m). */
  get distanceFromStation(): Meters {
    const home = this.station?.point;
    return home ? Math.acos(clamp(this.spot.dot(home), -1, 1)) * this.radius : 0;
  }

  /**
   * Moves the spot `forwardM` along the heading and `rightM` to the right, on a great
   * circle: the view direction is carried along the step (parallel transport) and the
   * heading read back from it in the new spot's frame. Keeping the compass heading
   * instead flies a rhumb line, which veers off a straight course and spirals into a
   * pole (Niklas, 2026-12-03).
   */
  walk(forwardM: Meters, rightM: Meters): void {
    const p = this.spot.clone();
    const { east, north } = localFrame(p);
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    const e = (s * forwardM + c * rightM) / this.radius;
    const n = (c * forwardM - s * rightM) / this.radius;
    this.spot.addScaled(east, e).addScaled(north, n).normalize();
    // Transport the forward tangent from p to q: v' = v − (v·q)/(1 + p·q) (p + q).
    const q = this.spot;
    const v = east.clone().scale(s).addScaled(north, c);
    const k = v.dot(q) / (1 + p.dot(q));
    v.addScaled(p, -k).addScaled(q, -k);
    const f = localFrame(q);
    const ve = v.dot(f.east);
    const vn = v.dot(f.north);
    if (ve * ve + vn * vn > 1e-12) this.heading = wrapAngle(Math.atan2(ve, vn));
  }

  /**
   * Turns the head by a screen drag, as mouse-look: dragging right turns right
   * and dragging down looks down, by the angle the drag spans on screen.
   */
  drag(dxPixels: number, dyPixels: number, radPerPixel: number): void {
    // radPerPixel is for the scene camera's field of view, which follows this.fov.
    this.heading = wrapAngle(this.heading + dxPixels * radPerPixel);
    this.pitch = clamp(this.pitch - dyPixels * radPerPixel, -MAX_PITCH, MAX_PITCH);
  }

  zoomAt(factor: number): void {
    this.fov = clamp(this.fov * factor, OBSERVER_MIN_FOV, OBSERVER_MAX_FOV);
  }

  /** A two-finger twist does not turn the observer: it would jitter the heading while pinching. */
  rotateAt(): void {}

  tiltBy(dyPixels: number): void {
    this.pitch = clamp(this.pitch - dyPixels * 0.005, -MAX_PITCH, MAX_PITCH);
  }

  turnBy(dxPixels: number): void {
    this.heading = wrapAngle(this.heading + dxPixels * 0.005);
  }

  /** Wheel: positive steps widen the view. */
  zoom(steps: number): void {
    this.fov = clamp(this.fov * Math.exp(steps), OBSERVER_MIN_FOV, OBSERVER_MAX_FOV);
  }

  /** Applies keyboard and stick input, then recomputes eye, orientation and clip planes. */
  update(dt: number): void {
    const inp = this.input;
    const st = this.stick;
    // The move's start, for a step that runs into a bore's wall (shortened or refused).
    this.moveSpot.copy(this.spot);
    this.moveHeading = this.heading;
    const wasAlt = this.alt;
    let level = 0;
    let right = 0;
    if (dt > 0) {
      // A brisk pace near the ground, faster from higher up; Shift (or ×5) for more.
      const boost = inp.boost || st.boost ? this.boostFactor : 1;
      const speed = this.speed * boost;
      const forward = clamp(inp.forward + st.forward, -1, 1) * speed * dt;
      right = clamp(inp.right + st.right, -1, 1) * speed * dt;
      const climb = clamp(inp.climb + st.climb, -1, 1) * speed * dt;
      // Forward follows the view, pitch included; strafing stays level.
      level = forward * Math.cos(this.pitch);
      if (level || right) this.walk(level, right);
      this.alt += forward * Math.sin(this.pitch) + climb;
      if (inp.turn) this.heading = wrapAngle(this.heading + inp.turn * 0.8 * dt);
    }
    // The ground under the eye after the move: the layered ground's column where the world
    // has interiors (D-443), the displayed surface alone elsewhere.
    if (this.collide && this.layersAt) this.groundLayers(level, right, wasAlt);
    else this.groundScalar();
    const { east, north } = localFrame(this.spot);
    this.east.copy(east);
    this.north.copy(north);
    const r = this.radius + this.altitude;
    this.eye.copy(this.spot).scale(r);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const sh = Math.sin(this.heading);
    const ch = Math.cos(this.heading);
    this.forward
      .set(0, 0, 0)
      .addScaled(this.east, cp * sh)
      .addScaled(this.north, cp * ch)
      .addScaled(this.spot, sp);
    // Camera up: the radial direction tipped back by the pitch.
    this.up
      .set(0, 0, 0)
      .addScaled(this.east, -sp * sh)
      .addScaled(this.north, -sp * ch)
      .addScaled(this.spot, cp);

    this.near = clamp(0.1 * this.height, 0.05, 1);
    const top = Math.max(0, this.terrainMaxHeight);
    const R = this.radius;
    const h = this.altitude;
    this.far = 1.05 * (Math.sqrt(h * (2 * R + h)) + Math.sqrt(top * (2 * R + top)));
  }

  /** The displayed surface alone (no layers, or collision off): clamped over it, or free under. */
  private groundScalar(): void {
    const g = this.groundAt?.(this.spot);
    if (g !== undefined && g !== null) this.groundHeight = g;
    if (this.pendingHeight !== null && this.groundHeight !== null) {
      // A new station: its eye height above the ground, now that the ground is known.
      this.alt = this.ground + this.pendingHeight;
      this.pendingHeight = null;
    }
    this.alt = clamp(
      this.alt,
      this.collide ? this.ground + this.clearance : UNDERGROUND_FLOOR,
      this.ground + OBSERVER_MAX_HEIGHT,
    );
  }

  /**
   * The layered ground under the eye after a move (D-443): where the world has interiors the
   * eye flies a bore's void — the bore's floor under it, its crown over it, its walls
   * stopping it — and the terrain's surface alone elsewhere, lifted onto the rock that rises
   * past it as ever. `level` and `right` are the move's horizontal parts (m), `wasAlt` the
   * altitude before it.
   */
  private groundLayers(level: number, right: number, wasAlt: number): void {
    const layers = this.layersAt!;
    // A floor this frame's descent crossed still counts: a fast drop lands on it, not in it.
    const reach = Math.max(0, wasAlt - this.alt);
    let c = layers(this.spot, this.alt, reach);
    if (c === null) {
      // The column is not known here (tiles still loading): the last known ground holds.
      this.groundScalar();
      return;
    }
    if (c.floor === -Infinity && this.roofed) {
      // A bore's wall, from inside it: the move stops at the last of a few samples along it
      // whose column still holds the eye, and is refused where none does.
      let keep = 0;
      for (let i = 1; i <= WALL_STEPS; i++) {
        const t = i / WALL_STEPS;
        const d = this.probe
          .copy(this.moveSpot)
          .scale(1 - t)
          .addScaled(this.spot, t)
          .normalize();
        const s = layers(d, this.alt, reach);
        if (s === null || s.floor === -Infinity || this.alt >= s.ceiling) break;
        keep = t;
      }
      this.spot.copy(this.moveSpot);
      this.heading = this.moveHeading;
      if (keep > 0 && (level || right)) this.walk(level * keep, right * keep);
      c = layers(this.spot, this.alt, reach);
      if (c === null || c.floor === -Infinity) {
        // Refused, and no floor holds the eye now: hold where it is, still in the bore.
        return;
      }
    }
    if (c.floor === -Infinity || this.alt >= c.ceiling) {
      // The rock: the terrain risen past the eye, or the band between a bore's crown and the
      // hill above it. Under a roof the crown stops it; from the open it is lifted onto the
      // surface over it, as the terrain always did.
      if (this.roofed && c.floor > -Infinity) {
        this.alt = Math.max(c.floor + this.clearance, c.ceiling - this.clearance);
        this.groundHeight = c.floor;
        return;
      }
      this.lift();
      return;
    }
    // In the column's interval: the open sky over the terrain, or a bore's void.
    const floor = c.ceiling < Infinity ? c.floor : Math.max(0, c.floor);
    this.groundHeight = floor;
    if (this.pendingHeight !== null) {
      // A new station: its eye height above the floor, now that the ground is known.
      this.alt = floor + this.pendingHeight;
      this.pendingHeight = null;
    }
    this.alt = clamp(
      this.alt,
      floor + this.clearance,
      Math.max(floor + this.clearance, c.ceiling - this.clearance),
    );
    if (c.ceiling === Infinity && this.alt > floor + OBSERVER_MAX_HEIGHT)
      this.alt = floor + OBSERVER_MAX_HEIGHT;
    this.roofed = c.ceiling < Infinity;
  }

  /** Lifts the eye onto the surface over it (the rock it flew into); holds where none is known. */
  private lift(): void {
    const above = this.aboveAt?.(this.spot, this.alt);
    if (above === null || above === undefined) return;
    this.groundHeight = Math.max(0, above);
    this.alt = this.groundHeight + this.clearance;
    this.roofed = false;
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function wrapAngle(a: Radians): Radians {
  return a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
}
