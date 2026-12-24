/**
 * The walls of built dams, as operators of the one edit stack. The water plan makes a built dam's
 * lake and its outlet (`dams.ts`); here the ground on both sides of the outlet is raised to a wall
 * that runs into the valley's sides. The outlet stays open: the wall never stands in the channel,
 * which the stack protects.
 *
 * How the historian builds a dam: it gives a `BuiltDam` to the world's water plan
 * (`OpenWorldOptions.dams`), reads the dam back from the water places by its `tag`, and the
 * world's edits hold its wall (`damWalls`).
 */
import { Vec3d } from '../../core/vec3d';
import type { EditOperator } from '../edits/stack';
import { LAYER } from '../edits/stack';
import type { WaterFeature } from './features';

export const DAM_WALL = {
  /** The wall's top over the water (m). */
  freeboard: 1.3,
  /** Half the top's thickness (m), and what it grows by per meter of height. */
  half: 1.8,
  perHeight: 0.07,
  /** The faces' run per meter of height, and at least (m). */
  batter: 0.32,
  clear: 1.5,
  /** Wall past the water's widest (m). */
  into: 45,
  /** Meters below the outlet's lip that the wall's middle stands. */
  below: 3,
};

/**
 * The walls of every built dam among `places`; `ref` counts the dams, under a kind of their own
 * (WP-2.167), since `wall` counts the retaining walls over the tunnel mouths.
 */
export function damWalls(places: readonly WaterFeature[], radius: number): EditOperator[] {
  const out: EditOperator[] = [];
  let ref = 0;
  for (const dam of places) {
    if (dam.kind !== 'dam' || dam.form !== 'built' || !dam.flow) continue;
    const t = DAM_WALL;
    const at = new Vec3d(dam.x, dam.y, dam.z);
    const down = new Vec3d(...dam.flow);
    const side = at.clone().cross(down).normalize();
    const half = t.half + t.perHeight * dam.size;
    // The wall's face slopes down to the outlet's edge.
    const face = Math.max(t.clear, t.batter * dam.size);
    const from = 0.5 * (dam.sill ?? 0) + face + half;
    const to = Math.max(from + 20, 0.5 * dam.width + t.into);
    const top = dam.height + t.freeboard;
    for (const s of [1, -1]) {
      const n = Math.max(2, Math.ceil((to - from) / 40) + 1);
      const points = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) {
        const x = from + ((to - from) * i) / (n - 1);
        const p = at
          .clone()
          .addScaled(down, (t.below + half) / radius)
          .addScaled(side, (s * x) / radius)
          .normalize();
        points.set([p.x, p.y, p.z], i * 3);
      }
      out.push({
        layer: LAYER.hold,
        priority: 0,
        source: { kind: 'dam', ref },
        footprint: { kind: 'spline', points, halfWidth: new Float64Array(n).fill(half) },
        target: { kind: 'profile', z: new Float64Array(n).fill(top) },
        blend: 'max',
        falloff: { inner: 0, outer: face },
      });
    }
    ref++;
  }
  return out;
}
