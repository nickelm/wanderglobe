/** A body on the decks of a village on piles: its solids, its steps and the way to follow (P-068). */
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import { ObstacleField, structureSource, townSolids } from '../src/world/obstacles';
import { SettlementFrame } from '../src/world/settlements/frame';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import type { GroundPatch, GrownPlan } from '../src/world/settlements/grown/types';
import { packPlan } from '../src/world/settlements/pack';

const R = 500_000;

/** Puts a body on a plan's decks, walks it, and reads the way from the walk network. */
export function pileBody(plan: GrownPlan, patch: GroundPatch) {
  const g = plan.grown;
  const bed = (x: number, y: number) => patchHeight(patch, x, y);
  const frame = new SettlementFrame(plan.center, R);
  const at = (x: number, y: number): Vec3d => new Vec3d(...frame.toSphere(x, y));
  const xy = (d: Readonly<Vec3d>): [number, number] => frame.toPlane(d.x, d.y, d.z);
  const packed = packPlan(plan);
  const field = () =>
    new ObstacleField({
      radius: R,
      reach: 60,
      sources: [
        structureSource(
          [
            {
              center: at(50, 130),
              reach: 1200,
              solids: (put) =>
                townSolids(packed, R, { x: 50, y: 130, reach: 1200 }, () => null, put),
            },
          ],
          R,
        ),
      ],
    });
  const solids = field();

  /** A body on the bed, or afloat 1.1 m under the water at `level` as the game's swimmer is. */
  function body(x: number, y: number, level: number, feet = Infinity): KinematicBody {
    const b = new KinematicBody(
      R,
      { height: (d) => Math.max(bed(...xy(d)), level - 1.1), waterLevel: () => level },
      {
        height: 1.8,
        footprint: 0.5,
        step: 0.35,
        stepDown: 0.3,
        climb: Math.tan(40 * DEG),
        probe: 0.5,
        stand: Math.tan(46 * DEG),
        gravity: 9.81,
      },
    );
    b.obstacles = solids;
    solids.follow(b);
    b.place(at(x, y), feet);
    solids.settle();
    b.place(at(x, y), feet);
    if (feet < Infinity) {
      // Put down on the sea; the game's swimmer hangs in it.
      b.height = feet;
      b.onGround = true;
      b.step(new Vec3d(), 1 / 60);
    }
    return b;
  }

  /** Moves to (x, y) in steps of 6 cm; how far off it ended (m). */
  function go(b: KinematicBody, x: number, y: number, each?: () => void): number {
    const to = at(x, y);
    let left = to.distanceTo(b.spot) * R;
    const most = 40 + left / 0.05;
    for (let k = 0; k < most && left > 0.12; k++) {
      solids.settle();
      b.step(to.clone().sub(b.spot).normalize().scale(Math.min(0.06, left)), 1 / 60);
      each?.();
      left = to.distanceTo(b.spot) * R;
    }
    return left;
  }

  /** The way over the plan's walk network from a node to every other: each node's last before it. */
  function ways(from: number): Int32Array {
    const { nodes, links } = g.walk;
    const n = nodes.length / 3;
    const next: [number, number][][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < links.length; i += 2) {
      const [a, b] = [links[i]!, links[i + 1]!];
      const d = Math.hypot(nodes[3 * a]! - nodes[3 * b]!, nodes[3 * a + 1]! - nodes[3 * b + 1]!);
      next[a]!.push([b, d]);
      next[b]!.push([a, d]);
    }
    const far = new Float64Array(n).fill(Infinity);
    const before = new Int32Array(n).fill(-1);
    const open = new Set([from]);
    far[from] = 0;
    while (open.size) {
      const a = [...open].reduce((p, q) => (far[q]! < far[p]! ? q : p));
      open.delete(a);
      for (const [b, d] of next[a]!)
        if (far[a]! + d < far[b]!) {
          far[b] = far[a]! + d;
          before[b] = a;
          open.add(b);
        }
    }
    return before;
  }

  /** The nearest node of the walk network to a point. */
  function nodeAt(x: number, y: number): number {
    const { nodes } = g.walk;
    let best = 0;
    let d = Infinity;
    for (let k = 0; 3 * k < nodes.length; k++) {
      const e = Math.hypot(nodes[3 * k]! - x, nodes[3 * k + 1]! - y);
      if (e < d) [best, d] = [k, e];
    }
    return best;
  }

  return { body, go, ways, nodeAt };
}
