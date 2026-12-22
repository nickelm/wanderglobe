/**
 * The paved floor before a tunnel's portal: its stations along the road and its kerbs (WP-2.97a;
 * moved here from the renderer's `tunnelKit.ts` in WP-2.119, which builds its triangles; the
 * obstacle records take its kerbs).
 */
import { Vec3d } from '../../core/vec3d';
import { TUNNEL, tunnelFrame, tunnelPoint } from '../networks/tunnels';
import type { MouthApproach, TunnelRecord } from '../networks/tunnels';

/**
 * The paved floor's edges before a portal (WP-2.97a, D-634): a kerb along each edge, its inner
 * face just inside the discard box's side (`tunnelMouthSegments`: the throat's half-width over a
 * cutting, the bore's over an apron), so the slot the box cuts in a bank standing over the paving
 * lies behind the kerb; and from the paving's outer edge a skirt down under the floor, battered
 * outward, and across the paving's outer end, so wherever the drawn ground sags below the paving
 * the stone runs on into it and no gap opens under the edge.
 */
export const PAVING = {
  /** The kerb: this wide and this high over the paving (m). */
  kerbWidth: 0.35,
  kerbHeight: 0.25,
  /** The kerb's inner face stands this far inside the discard box's side (m). */
  kerbInside: 0.1,
  /** The skirt reaches this far under the floor (m), and outward this share of its depth. */
  skirt: 3,
  batter: 0.15,
} as const;

/**
 * The kerbs of a paving `H` m to either side, over a cutting or on an apron: their width `w` and
 * their tops `K` m over the floor, their inner faces `k` m from the road's middle, and whether the
 * paving runs on past them (a verge). Without a verge a front kerb closes the outer end.
 */
export function pavedKerb(
  t: TunnelRecord,
  H: number,
  cutting: boolean,
): { w: number; K: number; k: number; verge: boolean } {
  const box = cutting ? t.halfWidth + TUNNEL.holeMargin : t.halfWidth;
  const w = PAVING.kerbWidth;
  const K = TUNNEL.pave + PAVING.kerbHeight;
  const k = Math.max(0.5, Math.min(H - w, box - PAVING.kerbInside));
  return { w, K, k, verge: k + w < H - 1e-3 };
}

/** The point `u` m right and `v` m over the floor of tunnel `t` at arc length `s`. */
function borePoint(t: TunnelRecord, s: number, u: number, v: number, R: number): Vec3d {
  const { r } = tunnelFrame(t, s);
  return tunnelPoint(t, s, R, v).addScaled(r, u);
}

/** A station of the paved floor before a portal (`pavedStations`). */
export interface PavedStation {
  /** Its distance from the face along the road, and its arc length (outside the face). */
  d: number;
  s: number;
  /** Its point `u` m right (as the bore's frame has it) and `v` m over the floor (planet frame). */
  at: (u: number, v: number) => Vec3d;
}

/**
 * The stations of the paved floor before the face at arc length `face` (the bore inward `dir`),
 * from the face out: over the cutting `ap`, its samples, or with none the apron's two ends; and
 * the paving's half-width.
 */
export function pavedStations(
  t: TunnelRecord,
  face: number,
  dir: number,
  ap: MouthApproach | null,
  R: number,
): { stations: PavedStation[]; halfWidth: number } {
  const st: PavedStation[] = [];
  if (!ap) {
    for (const d of [0, TUNNEL.apron]) {
      const s = face - dir * d;
      st.push({ d, s, at: (u, v) => borePoint(t, s, u, v, R) });
    }
    return { stations: st, halfWidth: t.halfWidth + TUNNEL.apronSide };
  }
  const n = ap.points.length;
  for (let q = 0; q < n; q++) {
    const u = ap.points[q]!.clone();
    const f =
      q + 1 < n
        ? ap.points[q + 1]!.clone().sub(ap.points[q]!)
        : ap.points[q]!.clone().sub(ap.points[q - 1]!);
    f.addScaled(u, -f.dot(u)).normalize();
    // Right as the bore's frame has it (along increasing arc length): the entry's road out
    // runs against it.
    const r = f.clone().cross(u).normalize().scale(-dir);
    const base = ap.points[q]!;
    const floor = ap.floor[q]!;
    st.push({
      d: ap.d[q]!,
      s: face - dir * ap.d[q]!,
      at: (uu, v) =>
        base
          .clone()
          .scale(R + floor + v)
          .addScaled(r, uu),
    });
  }
  return { stations: st, halfWidth: ap.halfWidth };
}
