/**
 * A walk through a carved tunnel on the layered ground (WP-2.35b): the character controller,
 * from the outer end of the cutting before the entry, steered along the road (the cutting's
 * samples, the bore's design line, the exit's cutting) until it is out at the far end. It
 * reports where it entered and left the bore, the least headroom over its feet and the
 * largest gap between its feet and the bore's floor. Shared by `tests/ground.test.ts` and
 * the seed's walk in `tools/tunnelWalk.preview.ts`.
 */
import { Vec3d } from '../../src/core/vec3d';
import { CharacterController } from '../../src/game/character/controller';
import { linePlanes, onLine } from '../../src/world/edits/ground';
import { localFrame } from '../../src/world/edits/frame';
import { tunnelDirection, tunnelFloor } from '../../src/world/networks/tunnels';
import type { TunnelRecord } from '../../src/world/networks/tunnels';

export interface TunnelWalk {
  /** Whether it reached the far end of the exit's cutting (or the bore's line). */
  through: boolean;
  /** Seconds walked, steps taken, meters walked. */
  seconds: number;
  steps: number;
  walked: number;
  /** Arc lengths along the bore where it passed the entry and exit faces (NaN if never). */
  entered: number;
  left: number;
  /** Least room over the feet inside the bore (m), and the largest |feet − floor| there (m). */
  minHeadroom: number;
  maxFloorError: number;
  /** Arc lengths (m) where the headroom was least and the floor's gap largest. */
  minHeadroomAt: number;
  maxFloorErrorAt: number;
  /** Arc length along the bore reached (m), and where it stopped if it did. */
  reached: number;
  stoppedAt: Vec3d | null;
}

/** The road through `t` as a polyline of unit directions, with each point's arc length along the bore. */
export function tunnelPath(t: TunnelRecord): { p: Vec3d[]; s: number[] } {
  const p: Vec3d[] = [];
  const s: number[] = [];
  const add = (d: Vec3d, sk: number) => {
    p.push(d);
    s.push(sk);
  };
  const [a, b] = t.approaches;
  if (a) for (let q = a.points.length - 1; q > 0; q--) add(a.points[q]!, t.portals[0] - a.d[q]!);
  else add(tunnelDirection(t, Math.max(0, t.portals[0] - 3)), t.portals[0] - 3);
  const n = Math.max(2, Math.ceil(t.length / 4));
  for (let k = 0; k <= n; k++) {
    const sk = t.portals[0] + (t.length * k) / n;
    add(tunnelDirection(t, sk), sk);
  }
  if (b) for (let q = 1; q < b.points.length; q++) add(b.points[q]!, t.portals[1] + b.d[q]!);
  else add(tunnelDirection(t, Math.min(t.s.at(-1)!, t.portals[1] + 3)), t.portals[1] + 3);
  return { p, s };
}

/**
 * Walks `body` (on its own ground) through `t` at a run, steering at the path point
 * `lead` m ahead, `dt` s a step, for at most `maxSeconds`.
 */
export function walkTunnel(
  body: CharacterController,
  t: TunnelRecord,
  R: number,
  opts: { dt?: number; lead?: number; maxSeconds?: number; run?: boolean } = {},
): TunnelWalk {
  const dt = opts.dt ?? 1 / 30;
  const lead = opts.lead ?? 4;
  const path = tunnelPath(t);
  const start = path.p[0]!;
  const heading = (from: Readonly<Vec3d>, to: Readonly<Vec3d>) => {
    const { east, north } = localFrame(from);
    const v = to.clone().sub(from);
    return Math.atan2(v.dot(east), v.dot(north));
  };
  // Put down on the road's floor at the cutting's outer end.
  const s0 = path.s[0]!;
  const z0 =
    s0 < t.portals[0] && t.approaches[0] ? t.approaches[0].floor.at(-1)! : tunnelFloor(t, s0);
  body.place(start, heading(start, path.p[1]!), z0 + 0.5);
  const out: TunnelWalk = {
    through: false,
    seconds: 0,
    steps: 0,
    walked: 0,
    entered: NaN,
    left: NaN,
    minHeadroom: Infinity,
    maxFloorError: 0,
    minHeadroomAt: NaN,
    maxFloorErrorAt: NaN,
    reached: -Infinity,
    stoppedAt: null,
  };
  let k = 0;
  let still = 0;
  const steps = Math.ceil((opts.maxSeconds ?? (t.length + 200) / 1.2) / dt);
  for (let n = 0; n < steps; n++) {
    // The nearest path point from the last on, and the one `lead` m further.
    while (
      k + 1 < path.p.length &&
      path.p[k + 1]!.distanceTo(body.spot) < path.p[k]!.distanceTo(body.spot)
    )
      k++;
    let j = k;
    while (j + 1 < path.p.length && path.p[j]!.distanceTo(body.spot) * R < lead) j++;
    if (
      k + 1 >= path.p.length ||
      (j === path.p.length - 1 && path.p[j]!.distanceTo(body.spot) * R < 1.5)
    ) {
      out.through = true;
      break;
    }
    body.heading = heading(body.spot, path.p[j]!);
    body.input.forward = 1;
    body.input.run = opts.run ?? true;
    const before = body.walked;
    body.step(dt);
    out.steps++;
    out.seconds += dt;
    if (body.walked === before) {
      if (++still > 30) {
        out.stoppedAt = body.spot.clone();
        break;
      }
    } else still = 0;
    // Where along the bore: the arc length of the nearest point of the design line.
    const s = arcLength(t, body.spot, R);
    out.reached = Math.max(out.reached, s);
    if (Number.isNaN(out.entered) && s >= t.portals[0]) out.entered = s;
    if (s > t.portals[0] && s < t.portals[1]) {
      const room = body.headroom();
      if (room < out.minHeadroom) [out.minHeadroom, out.minHeadroomAt] = [room, s];
      const gap = Math.abs(body.height - tunnelFloor(t, s));
      if (gap > out.maxFloorError) [out.maxFloorError, out.maxFloorErrorAt] = [gap, s];
    }
    if (Number.isNaN(out.left) && s >= t.portals[1]) out.left = s;
  }
  out.walked = body.walked;
  return out;
}

const planeCache = new WeakMap<TunnelRecord, Vec3d[]>();

/**
 * The arc length along `t`'s design line of unit direction `d`, as the layered ground measures
 * it (between the planes that divide the line, `linePlanes`), or the nearest end's.
 */
export function arcLength(t: TunnelRecord, d: Readonly<Vec3d>, R: number): number {
  let normals = planeCache.get(t);
  if (!normals) planeCache.set(t, (normals = linePlanes(t.points)));
  let best = Infinity;
  let s = d.distanceTo(t.points[0]!) < d.distanceTo(t.points.at(-1)!) ? 0 : t.s.at(-1)!;
  for (let i = 0; i + 1 < t.points.length; i++) {
    const at = onLine(t.points, normals, i, d, R);
    if (at && at.lateral < Math.min(best, 30)) {
      best = at.lateral;
      s = t.s[i]! + (t.s[i + 1]! - t.s[i]!) * at.t;
    }
  }
  return s;
}
