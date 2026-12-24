/**
 * Which road or path lies under a point (WP-2.118): the aligned links' own lines (`Alignments`),
 * within their class's formation, where the road lies on the ground. A bridge, an arch or a
 * tunnel is no surface of the terrain and answers nothing here.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { STRUCTURE } from '../networks/alignment';
import { alignedPoint, CLASS_PRIORITY } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { CLASS_KEYS } from '../networks/link';
import type { ClassKey } from '../networks/link';
import { FORMATION_HALF_WIDTH } from '../networks/pieces';

/** The road classes, widest first: `ClassKey` of the alignments. */
export type RoadClass = ClassKey;

/** The near list's reach and how far a query may move before it is gathered again (m). */
const NEAR = 1500;
const REFRESH = 1000;

export class RoadLines {
  /** Per link: the middle of its points and the farthest of them from it (m). */
  private readonly caps: { c: Vec3d; reach: number }[] = [];
  private center: Vec3d | null = null;
  private near: { a: Vec3d; b: Vec3d; key: ClassKey }[] = [];

  constructor(readonly al: Alignments) {
    const p = new Vec3d();
    for (let k = 0; k < al.count; k++) {
      const lo = al.offsets[k]!;
      const hi = al.offsets[k + 1]!;
      const c = new Vec3d();
      for (let i = lo; i < hi; i++) c.add(alignedPoint(al, k, i, p));
      if (hi > lo) c.normalize();
      let reach = 0;
      for (let i = lo; i < hi; i++)
        reach = Math.max(reach, alignedPoint(al, k, i, p).distanceTo(c) * al.radius);
      this.caps.push({ c, reach });
    }
  }

  private gather(d: Readonly<Vec3d>): void {
    const { al } = this;
    this.center = new Vec3d().copy(d);
    this.near = [];
    for (let k = 0; k < al.count; k++) {
      const cap = this.caps[k]!;
      if (cap.c.distanceTo(d) * al.radius > cap.reach + NEAR) continue;
      for (let i = al.offsets[k]!; i + 1 < al.offsets[k + 1]!; i++) {
        const key = CLASS_KEYS[al.cls[i]!];
        if (!key || al.structure[i] !== STRUCTURE.Corridor) continue;
        const a = alignedPoint(al, k, i);
        const b = alignedPoint(al, k, i + 1);
        const long = a.distanceTo(b) * al.radius;
        if (Math.min(a.distanceTo(d), b.distanceTo(d)) * al.radius > NEAR + long) continue;
        this.near.push({ a, b, key });
      }
    }
  }

  /** The highest class whose formation holds unit direction `d`, or null off every road. */
  at(d: Readonly<Vec3d>): RoadClass | null {
    if (!this.center || this.center.distanceTo(d) * this.al.radius > REFRESH) this.gather(d);
    let best: RoadClass | null = null;
    for (const { a, b, key } of this.near) {
      const bx = b.x - a.x;
      const by = b.y - a.y;
      const bz = b.z - a.z;
      const px = d.x - a.x;
      const py = d.y - a.y;
      const pz = d.z - a.z;
      const l2 = bx * bx + by * by + bz * bz;
      const t = l2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / l2)) : 0;
      const dist = exact.hypot(px - t * bx, py - t * by, pz - t * bz) * this.al.radius;
      if (dist > FORMATION_HALF_WIDTH[key]) continue;
      if (best === null || CLASS_PRIORITY[key] > CLASS_PRIORITY[best]) best = key;
    }
    return best;
  }
}
