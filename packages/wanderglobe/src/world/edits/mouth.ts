/**
 * The mouths' terraform (WP-2.89, D-475): the hillside round a tunnel's portal, graded to
 * receive the road — the deformation Niklas asked for round the hole (D-472: "it needs to
 * terraform the terrain, not just a hole in it"). Where the mouth cone (the corridor edit
 * of `MOUTH`) carves the bench and the throat, the hill beyond its 1 : 1 banks meets its
 * short fade and tears (the wedge at the ramp's rim); this edit shapes that ground.
 *
 * **An anisotropic cap, a pure cut.** In the mouth's frame — the apex `r` meters out, `θ`
 * off the bore's axis into the hill — the terrain is held under a slope that runs 1 : 1
 * along the bore (the cone's own closure, which clears the bore's crown inside the
 * discard, D-456) easing to `TERRAFORM.run` : 1 across it (the shoulder the hillside
 * flares into), and the cap reaches only as far as the bench along the axis but
 * `skirt` meters beyond it across, so the discard's geometry is untouched and a hole
 * remains only at the entrance itself. Behind the apex, over the approach, the cap follows
 * the road's own climb out (`gradeOut`), so the shoulder tracks the road and never shaves
 * its bench into a dip. The cap is `min`: ground already under it — the road, its bench,
 * the approach — is never raised or filled, and a hollow is never
 * touched; the shoulder is a cutting, as the re-cut's are (D-456). Its rim fades back to
 * the hillside over `fade` meters, so the last of the shoulder blends, never steps.
 *
 * Pure: no three.js. The GPU twin of this file is in gpuEdits.ts (D-079); a GPU test
 * bounds the heights' difference at a centimeter.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';

/** The terraform's proportions (m, and the shoulder's run per meter of rise). */
export const TERRAFORM = {
  /** The shoulder's horizontal run per meter of rise across the road (4 for 1 : 4). */
  run: 4,
  /** The shoulder reaches at least this far beyond the mouth's formation (m). */
  least: 10,
  /** The shoulder reaches at most this far beyond the mouth's formation (m). */
  reach: 40,
  /** The blend back to the hillside at the shoulder's rim (m). */
  fade: 20,
} as const;

/** One tunnel mouth's terraform, as the world builds it from the alignment record. */
export interface MouthEdit {
  /** The cone's apex: the road's last point on the ground at the tunnel (unit direction). */
  apex: Readonly<Vec3d>;
  /** The bore's way in: a unit tangent at the apex into the hill. */
  axis: Readonly<Vec3d>;
  /** The road's floor elevation at the apex (m). */
  floor: number;
  /** The road's own rise per meter out from the apex (m/m), where it climbs away from the
   * tunnel; 0 where it falls. The cap follows it behind the apex, so the shoulder tracks
   * the road's climb and never shaves the approach's bench into a dip. */
  gradeOut: number;
  /** The bore floor's rise per meter into the hill past the apex (m/m), where it climbs
   * inward; 0 where it falls (WP-2.91, D-511). The cap follows it ahead of the apex as the
   * mouth's cone does, so a floor that climbs to the face is never cut back to the apex's. */
  gradeIn?: number;
  /** The bench's half-width: the mouth cone's formation (m). */
  halfWidth: number;
  /** How far the shoulder reaches beyond the bench across the road (m). */
  skirt: number;
  /** The blend back to the hillside at the rim (m). */
  fade: number;
}

/** A `MouthEdit` with its frame computed once. */
export interface PreparedMouth {
  edit: MouthEdit;
  ax: number;
  ay: number;
  az: number;
  /** Unit tangent into the hill. */
  fx: number;
  fy: number;
  fz: number;
  /** Angular reach of the terraform from the apex (rad): the bench, the skirt and the fade. */
  reach: number;
}

/** Throws unless the edit is well formed. */
export function validateMouth(e: MouthEdit): void {
  if (!(e.halfWidth > 0) || !(e.skirt > 0) || e.fade < 0)
    throw new Error('mouth edit: needs a positive formation and skirt, and a non-negative fade');
  if (e.axis.lengthSq() < 1e-12) throw new Error('mouth edit: needs a unit axis');
}

export function prepareMouth(edit: MouthEdit, radius: number): PreparedMouth {
  validateMouth(edit);
  const a = edit.apex;
  const f = edit.axis;
  return {
    edit,
    ax: a.x,
    ay: a.y,
    az: a.z,
    fx: f.x,
    fy: f.y,
    fz: f.z,
    reach: (edit.halfWidth + edit.skirt + edit.fade) / radius,
  };
}

/**
 * The terraform at `dir`: the cap the ground is held under, and the edit's weight (1 over
 * the shoulder, 0 at its rim). `null` beyond the rim.
 */
export function mouthAt(
  m: PreparedMouth,
  dir: Readonly<Vec3d>,
  radius: number,
): { cap: number; weight: number } | null {
  const dx = dir.x - m.ax;
  const dy = dir.y - m.ay;
  const dz = dir.z - m.az;
  // Tangent-plane offsets from the apex (mouths are a hundred meters across).
  const r = exact.hypot(dx, dy, dz) * radius;
  const e = m.edit;
  if (r > e.halfWidth + e.skirt + e.fade) return null;
  // The share of the axis kept: 1 along the bore, 0 across it and before the face.
  const along = (dx * m.fx + dy * m.fy + dz * m.fz) * radius;
  const bore = r > 1e-9 ? Math.max(0, along / r) : 0;
  const keep = bore * bore;
  // The slope eases from the cone's 1:1 on the axis to the shoulder's run across the road.
  const slope = 1 / TERRAFORM.run + (1 - 1 / TERRAFORM.run) * keep;
  const cap =
    e.floor +
    Math.max(0, r - e.halfWidth) * slope +
    Math.max(0, -along) * e.gradeOut +
    Math.max(0, along) * (e.gradeIn ?? 0);
  // The shoulder reaches the bench alone along the bore, the skirt across it.
  const reach = e.halfWidth + e.skirt * (1 - keep);
  const fade = Math.max(1e-6, Math.min(e.fade, e.skirt));
  const t = (r - (reach - fade)) / fade;
  const weight = 1 - (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  return weight <= 0 ? null : { cap, weight };
}

/** The terraform's cut of an already edited height `h` (the pure `min`, faded at the rim). */
export function mouthCut(
  m: PreparedMouth,
  dir: Readonly<Vec3d>,
  h: number,
  radius: number,
): number {
  const at = mouthAt(m, dir, radius);
  return at ? h - at.weight * Math.max(0, h - at.cap) : h;
}

/** The apex direction, for tests and the GPU pack. */
export function mouthApex(m: PreparedMouth): Vec3d {
  return new Vec3d(m.ax, m.ay, m.az);
}
