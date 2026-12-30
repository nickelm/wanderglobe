/** A body among a forest floor's solids (WP-2.231a): can it leave where it stands, can it cross? */
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import type { BodyGround, BodyObstacles } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';

const STEP = 0.12;
const at = (o: Readonly<Vec3d>, e: number, n: number, R: number) => {
  const f = localFrame(o);
  return o
    .clone()
    .addScaled(f.east, e / R)
    .addScaled(f.north, n / R)
    .normalize();
};

export function floorBody(R: number, ground: BodyGround, obstacles: BodyObstacles): KinematicBody {
  const b = new KinematicBody(R, ground, {
    height: 1.8,
    footprint: 0.5,
    step: 0.35,
    stepDown: 0.3,
    climb: Math.tan(40 * DEG),
    probe: 0.5,
    stand: Math.tan(46 * DEG),
    gravity: 9.81,
  });
  b.obstacles = obstacles;
  return b;
}

const move = new Vec3d();
function go(b: KinematicBody, heading: number, meters: number): void {
  const f = localFrame(b.spot);
  move
    .set(0, 0, 0)
    .addScaled(f.north, Math.cos(heading) * meters)
    .addScaled(f.east, Math.sin(heading) * meters);
  b.step(move, 1 / 30);
}

/** Whether a body put at `from` gets `far` m away, walking straight on one of 16 headings. */
export function leaves(b: KinematicBody, R: number, from: Readonly<Vec3d>, far = 9): boolean {
  for (let k = 0; k < 16; k++) {
    b.place(from);
    const start = b.spot.clone();
    for (let i = 0; i < (2 * far) / STEP; i++) {
      go(b, (k * Math.PI) / 8, STEP);
      if (b.spot.distanceTo(start) * R > far) return true;
    }
  }
  return false;
}

/**
 * Walks from `from` toward `to` as a player does: straight on, and along what stops it, by the
 * left the whole way or by the right. The way walked over the straight line, the shorter of the
 * two, or null when it is caught both times.
 */
export function crosses(
  b: KinematicBody,
  R: number,
  from: Readonly<Vec3d>,
  to: Readonly<Vec3d>,
): number | null {
  const ways = [1, -1].map((turn) => way(b, R, from, to, turn)).filter((w) => w !== null);
  return ways.length > 0 ? Math.min(...ways) : null;
}

function way(
  b: KinematicBody,
  R: number,
  from: Readonly<Vec3d>,
  to: Readonly<Vec3d>,
  turn: number,
): number | null {
  b.place(from);
  const line = b.spot.distanceTo(to) * R;
  const before = new Vec3d();
  /** A step on `heading`: whether it got on that way, and did not slide off along a wall. */
  const tries = (heading: number): boolean => {
    const from = b.spot.clone();
    before.copy(from);
    const f = localFrame(from);
    go(b, heading, STEP);
    before.sub(b.spot);
    const on = -before.dot(f.north) * Math.cos(heading) - before.dot(f.east) * Math.sin(heading);
    if (on * R > 0.6 * STEP) return true;
    b.place(from);
    return false;
  };
  let walked = 0;
  /** How far it turned from the goal to get along what stopped it (rad): none on open ground. */
  let off = 0;
  while (walked < 4 * line) {
    walked += STEP;
    const f = localFrame(b.spot);
    move.copy(to).sub(b.spot);
    if (move.length() * R < 1.5) return walked / line;
    const goal = Math.atan2(move.dot(f.east), move.dot(f.north));
    // Back toward the goal a little, then away until there is a way on.
    off = Math.max(0, off - 0.8);
    for (let k = 0; k < 16 && !tries(goal + turn * off); k++) off += 0.4;
  }
  return null;
}

export { at as offsetFrom };
