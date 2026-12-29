/**
 * The roads that can come near a place, out of all the world's: a settlement's input cuts its pieces
 * from every road it is given (`settlementInput`), which over a planet's million road points takes
 * tens of milliseconds. A road kept out here lies wholly beyond the reach, so the input is the same.
 */
import { Vec3d } from '../../../core/vec3d';
import type { SettlementWorld } from '../../../world/settlements/fromGraph';

type Road = SettlementWorld['roads'][number];

/** More than any rounding of the caps (rad): about 6 m on the planet. */
const SLACK = 1e-5;

export class RoadsNear {
  /** Per road: a cap round its points: the middle (unit) and the angle (rad). */
  private readonly caps: Float64Array;

  constructor(private readonly roads: readonly Road[]) {
    this.caps = new Float64Array(roads.length * 4);
    const c = new Vec3d();
    roads.forEach(({ points }, k) => {
      c.set(0, 0, 0);
      for (let i = 0; i + 2 < points.length; i += 3) {
        c.x += points[i]!;
        c.y += points[i + 1]!;
        c.z += points[i + 2]!;
      }
      // Points all round the planet, or none: every place is near.
      let angle = Math.PI;
      if (c.length() > 1e-6) {
        c.normalize();
        let least = 1;
        for (let i = 0; i + 2 < points.length; i += 3) {
          const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
          const l = Math.sqrt(x * x + y * y + z * z);
          least = Math.min(least, (x * c.x + y * c.y + z * c.z) / l);
        }
        angle = Math.acos(Math.max(-1, least));
        // A chord between two points stays in a cap of less than a hemisphere, in no larger one.
        if (angle > 1.5) angle = Math.PI;
      }
      this.caps.set([c.x, c.y, c.z, angle], k * 4);
    });
  }

  /** The roads that may come within `reach` (rad) of `at`, in the world's order. */
  within(at: Readonly<Vec3d>, reach: number): Road[] {
    const { caps } = this;
    return this.roads.filter((_, k) => {
      const o = k * 4;
      const far = caps[o + 3]! + reach + SLACK;
      if (far >= Math.PI) return true;
      return at.x * caps[o]! + at.y * caps[o + 1]! + at.z * caps[o + 2]! >= Math.cos(far);
    });
  }
}
