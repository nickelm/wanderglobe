/**
 * The ground with water that carries a swimmer (WP-2.122, D-702). `KinematicBody` follows the bed
 * under any water; surface swimming is a floor `swimDepth` under the surface wherever the bed lies
 * deeper, so a body wades until it floats and leaves the water by the ground's own slope, with no
 * rule for banks. The bed and the true depth stay readable from the ground itself.
 */
import type { BodyColumn, BodyGround } from '@nickelm/wanderglobe/body';
import type { Vec3d } from '@nickelm/wanderglobe/core';

export function swimGround(ground: BodyGround, swimDepth: () => number): BodyGround {
  /** The height the feet float at over `d` (m), −Infinity where no water is known. */
  const float = (d: Readonly<Vec3d>): number => {
    const level = ground.waterLevel?.(d) ?? null;
    return level === null ? -Infinity : level - swimDepth();
  };
  const out: BodyColumn = { floor: 0, ceiling: 0 };
  return {
    height: (d) => {
      const g = ground.height(d);
      return g === null ? null : Math.max(g, float(d));
    },
    layers: (d, feet, reach) => {
      let c: BodyColumn | null;
      if (ground.layers) c = ground.layers(d, feet, reach);
      else {
        const g = ground.height(d);
        c = g === null ? null : { floor: g, ceiling: Infinity };
      }
      // In the rock, or in a tunnel under the water: the ground's own answer.
      if (c === null || c.floor === -Infinity) return c;
      const f = float(d);
      if (f <= c.floor || f > c.ceiling) return c;
      out.floor = f;
      out.ceiling = c.ceiling;
      return out;
    },
    above: (d, feet) => {
      if (ground.above) return ground.above(d, feet);
      const g = ground.height(d);
      return g !== null && g > feet ? g : null;
    },
    waterLevel: (d) => ground.waterLevel?.(d) ?? null,
  };
}
