/**
 * The ground under the player's feet (P-051): what the figure's foot IK asks the world, within a
 * few looks a frame. It reads the floor the walk stands on (`FloorAt`), so the feet stand on what
 * is drawn, on a bridge's deck and on a tunnel's floor alike, and it moves nothing.
 *
 * A look reads the floor under the sole and a hand's width round it. Where the ground breaks
 * there, on a stair or a stone's edge, the sole stays level on what is under its middle. A foot
 * that stands asks for the same place each frame and gets the same answer without a look, so it
 * does not tremble.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { GroundHit, GroundProbe } from '../../game/animation';

/** The highest floor at or under `feet + reach` over the unit direction `d` (m), null for none. */
export type FloorAt = (d: Readonly<Vec3d>, feet: number, reach: number) => number | null;

export const FOOT_TUNING = {
  /** How far over and under the body's feet a foot finds ground (m at a man's size). */
  reachUp: 0.5,
  reachDown: 1.2,
  /** How far from the sole's middle the slope is read (m at a man's size). */
  span: 0.11,
  /** Rise over run past which it is an edge and not a slope; where both sides differ by more too. */
  edge: 2.4,
  bend: 0.45,
  /** A look is good this far round it (m), and for this long (s). */
  near: 0.012,
  keep: 0.4,
  /** Floors read in a frame, at most; past them a foot goes on over the last look's plane. */
  budget: 20,
} as const;

interface Look {
  /** The place, as an offset from the first body's spot: a tangent in meters. */
  x: number;
  y: number;
  z: number;
  age: number;
  known: boolean;
  /** Whether there was ground, its height over the sea's level (m) and its fall along east, north. */
  ground: boolean;
  height: number;
  east: number;
  north: number;
}

const LOOKS = 4;

export class FootProbe {
  /** What the animator asks (`ActorDrive.probe`). */
  readonly probe: GroundProbe = (x, z, out) => this.ask(x, z, out);
  /** Floors read since `place`. */
  reads = 0;
  private readonly d = new Vec3d();
  private readonly spot = new Vec3d();
  private readonly looks: Look[];
  private sin = 0;
  private cos = 1;
  private height = 0;
  private ex = 1;
  private ez = 0;
  private nx = 0;
  private ny = 1;
  private nz = 0;
  private next = 0;

  constructor(
    private readonly floorAt: FloorAt,
    /** The world's radius (m). */
    private readonly radius: number,
    /** The body's size against a man's. */
    public size = 1,
  ) {
    this.looks = Array.from({ length: LOOKS }, () => ({
      x: 0,
      y: 0,
      z: 0,
      age: 0,
      known: false,
      ground: false,
      height: 0,
      east: 0,
      north: 0,
    }));
  }

  /** After a teleport or a change of the world. */
  reset(): void {
    for (const l of this.looks) l.known = false;
  }

  /** The body as it is drawn this frame: its spot, its facing (rad) and its feet's height (m). */
  place(spot: Readonly<Vec3d>, heading: number, height: number, dt: number): void {
    this.spot.copy(spot);
    this.height = height;
    this.sin = Math.sin(heading);
    this.cos = Math.cos(heading);
    this.reads = 0;
    // East is the pole's axis (+y) across the spot, north the spot across the east.
    const n = Math.sqrt(spot.x * spot.x + spot.z * spot.z);
    this.ex = n < 1e-9 ? 1 : spot.z / n;
    this.ez = n < 1e-9 ? 0 : -spot.x / n;
    this.nx = spot.y * this.ez;
    this.ny = spot.z * this.ex - spot.x * this.ez;
    this.nz = -spot.y * this.ex;
    for (const l of this.looks) {
      l.age += dt;
      if (l.age > FOOT_TUNING.keep) l.known = false;
    }
  }

  private ask(x: number, z: number, out: GroundHit): boolean {
    const T = FOOT_TUNING;
    // The model's +x is to its left.
    const east = this.sin * z - this.cos * x;
    const north = this.cos * z + this.sin * x;
    const px = this.spot.x * this.radius + this.ex * east + this.nx * north;
    const py = this.spot.y * this.radius + this.ny * north;
    const pz = this.spot.z * this.radius + this.ez * east + this.nz * north;
    let best: Look | null = null;
    let least = Infinity;
    for (const l of this.looks) {
      if (!l.known) continue;
      const a = l.x - px;
      const b = l.y - py;
      const c = l.z - pz;
      const off = a * a + b * b + c * c;
      if (off < least) {
        least = off;
        best = l;
      }
    }
    const spent = this.reads + 5 > T.budget;
    if (!best || (least > T.near * T.near && !(spent && least < 0.09))) {
      if (spent) return false;
      best = this.look(east, north);
      best.x = px;
      best.y = py;
      best.z = pz;
    }
    if (!best.ground) return false;
    const dx = px - best.x;
    const dy = py - best.y;
    const dz = pz - best.z;
    const e = dx * this.ex + dz * this.ez;
    const n = dx * this.nx + dy * this.ny + dz * this.nz;
    out.height = best.height + best.east * e + best.north * n - this.height;
    const k = 1 / Math.sqrt(1 + best.east * best.east + best.north * best.north);
    out.ny = k;
    out.nx = -k * (this.sin * best.north - this.cos * best.east);
    out.nz = -k * (this.cos * best.north + this.sin * best.east);
    return true;
  }

  /** Reads the floor at a place and round it into the oldest look. */
  private look(east: number, north: number): Look {
    const T = FOOT_TUNING;
    const l = this.looks[this.next];
    this.next = (this.next + 1) % LOOKS;
    const s = T.span * this.size;
    const h = this.floor(east, north);
    l.known = true;
    l.age = 0;
    l.ground = h > -Infinity;
    l.height = h;
    l.east = l.north = 0;
    if (!l.ground) return l;
    l.east = grade(this.floor(east - s, north), h, this.floor(east + s, north), s);
    l.north = grade(this.floor(east, north - s), h, this.floor(east, north + s), s);
    return l;
  }

  /** The floor over the sea's level, −Infinity where there is none in the foot's reach. */
  private floor(east: number, north: number): number {
    const T = FOOT_TUNING;
    const r = this.radius;
    this.reads++;
    const d = this.d;
    d.x = this.spot.x + (this.ex * east + this.nx * north) / r;
    d.y = this.spot.y + (this.ny * north) / r;
    d.z = this.spot.z + (this.ez * east + this.nz * north) / r;
    d.normalize();
    const h = this.floorAt(d, this.height, T.reachUp * this.size);
    return h === null || h < this.height - T.reachDown * this.size ? -Infinity : h;
  }
}

/** The rise over run through three floors `s` m apart: none at an edge, one side's beside a gap. */
function grade(a: number, b: number, c: number, s: number): number {
  const T = FOOT_TUNING;
  const back = (b - a) / s;
  const on = (c - b) / s;
  const left = Math.abs(back) < T.edge;
  const right = Math.abs(on) < T.edge;
  if (!left && !right) return 0;
  if (!left) return on;
  if (!right) return back;
  if (Math.abs(back - on) > T.bend) return Math.abs(back) < Math.abs(on) ? back : on;
  return (back + on) / 2;
}
