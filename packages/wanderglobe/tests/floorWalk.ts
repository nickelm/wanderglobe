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
 * Walks from `from` toward `to` as a player does: straight on, and round what stops it, by the left
 * the whole way or by the right. The way walked over the straight line, the shorter of the two, or
 * null when it is caught both times.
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
  let walked = 0;
  let best = line;
  let since = 0;
  let side = 0;
  while (walked < 4 * line) {
    const f = localFrame(b.spot);
    move.copy(to).sub(b.spot);
    const heading = Math.atan2(move.dot(f.east), move.dot(f.north));
    go(b, heading + (side > 0 ? turn * 1.5 : 0), STEP);
    walked += STEP;
    side -= STEP;
    const d = b.spot.distanceTo(to) * R;
    if (d < 1.5) return walked / line;
    if (d < best - 0.3) [best, since] = [d, 0];
    else if ((since += STEP) > 1.2 && side <= 0) side = 1.5;
  }
  return null;
}

export { at as offsetFrom };
