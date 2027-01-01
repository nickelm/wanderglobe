/** Turns the world map to a place, as if a hand turned the globe; whoever drags it meanwhile keeps it. */
import { Vec3d } from '@nickelm/wanderglobe/core';

/** The map camera's focus and the height it eases toward. */
export interface GlobeFocus {
  lat: number;
  lon: number;
  heading: number;
  targetAltitude: number;
}

/** The share of the way left after a second is e to minus this. */
const PACE = 3.5;
/** Close enough (radians). */
const THERE = 1e-4;

const directionOf = (lat: number, lon: number): Vec3d =>
  new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));

export class MapGlide {
  private goal: Vec3d | null = null;
  /** The focus as the last step left it. */
  private left = { lat: 0, lon: 0 };

  constructor(private readonly focus: GlobeFocus) {}

  /** `at` once: no turning, for who asks for less motion. */
  to(dir: Readonly<Vec3d>, altitude: number, at = false): void {
    this.goal = dir.clone().normalize();
    this.focus.targetAltitude = altitude;
    this.focus.heading = 0;
    this.keep();
    if (at) this.step(Infinity);
  }

  stop(): void {
    this.goal = null;
  }

  step(dt: number): void {
    const { focus, goal, left } = this;
    if (!goal) return;
    if (focus.lat !== left.lat || focus.lon !== left.lon) return this.stop();
    const from = directionOf(focus.lat, focus.lon);
    const angle = Math.acos(Math.max(-1, Math.min(1, from.dot(goal))));
    const share = angle < THERE ? 1 : 1 - Math.exp(-PACE * dt);
    // Along the great circle; a goal on the far side is as good over any side.
    const side = goal.clone().addScaled(from, -from.dot(goal));
    if (side.length() < 1e-9) side.set(from.z, 0, -from.x);
    side.normalize();
    const d = from.scale(Math.cos(share * angle)).addScaled(side, Math.sin(share * angle));
    focus.lat = Math.asin(Math.max(-1, Math.min(1, d.y)));
    focus.lon = Math.atan2(d.x, d.z);
    this.keep();
    if (share === 1) this.stop();
  }

  private keep(): void {
    this.left = { lat: this.focus.lat, lon: this.focus.lon };
  }
}
