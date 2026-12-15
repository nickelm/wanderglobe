/**
 * A portal's lining built from its seam (WP-2.96b, D-616 (a)): where the bore's cutter meets
 * the final surface (`world/edits/seams.ts`), the lining's soffit is the cutter's own surface and
 * the bore's first ring is the seam itself.
 *
 * **The tube's coordinates.** A point of the cutter's surface (`ChordCutter`) is its profile
 * parameter λ (m, `ProfileParam`: from the left wall's foot at the cutter's floor up the wall,
 * over the arch by its angle, down the right wall) and its distance `g` in from the face along
 * the bore (the cutter's station as arc length, `cutterArc`). Each seam vertex on the tube (on
 * the profile, not the face's cap: the sill across the floor) is found in the cutter
 * (`ChordCutter.locate`) and placed at its (λ, g); the vertices on the tube make runs, and each
 * run closed along the face (g = 0) bounds the patch of the tube that stands over the ground.
 *
 * **The surfaces** (`liningSurfaces`), each a set of triangles over (λ, g), cut into columns at
 * every seam vertex's λ, every ring vertex's and every half meter, and each column into the
 * intervals a scanline finds inside its region, zipped between their edges at the rows every
 * `LINING.row` m — so neighboring columns share their vertices and the seam's vertices are the
 * patch's own corners:
 * - the **soffit**, the patch on the cutter's surface: dressed stone under the bore's light;
 * - the **extrados**, the same patch moved out along the profile's normal by the lining's
 *   thickness, which rises from nothing at the seam (`LINING.thickness`, 1 : 1), so it meets the
 *   ground on the seam's vertices: dressed stone under the sky;
 * - the **throat's rock**, the rest of the tube from the face to the first rough ring at `depth`
 *   m in: the bore's rock from the seam on, its profile turning from the cutter's arch to the
 *   rough ring's polygon over the last `LINING.blend` m (and its frame from the cutter's
 *   sections to the kit's), so it meets the first ring's vertices exactly.
 *
 * Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { CUTTER } from '../../../world/edits/cutters';
import type { ArchProfile, ChordCutter } from '../../../world/edits/cutters';
import { seamLoops, seamPoint } from '../../../world/edits/seams';
import type { Seam } from '../../../world/edits/seams';
import {
  boreCutter,
  boreCutterStations,
  cutterArc,
  cutterStation,
  tunnelFrame,
  tunnelPoint,
} from '../../../world/networks/tunnels';
import type { TunnelRecord } from '../../../world/networks/tunnels';

/** The lining's figures (m). */
export const LINING = {
  /** The extrados stands this far outside the soffit where it is thickest. */
  thickness: 0.3,
  /** The rows of the surfaces' grid this far apart along the bore. */
  row: 1,
  /** Columns at most this wide across the profile. */
  column: 0.5,
  /** The first rough ring stands this far past the seam's furthest vertex. */
  ringPast: 3,
  /** Over this much before the first ring, the throat's rock turns to the ring's polygon. */
  blend: 2.5,
  /** A seam vertex this close to the profile (m) lies on the tube, not on the face's cap. */
  onTube: 0.002,
  /**
   * The extrados covers the tube this far (m) past the terrain's opening into the hill
   * (`mouthOpenReach`), so the lining always covers the hole's edge (WP-2.97a, D-635).
   */
  coverPast: 0.5,
  /**
   * Past the throat's blend the extrados stands this much further out (m), clear of the rough
   * rings' jitter, swell and margin (up to about 0.9 m out of the nominal profile, `roughRing`):
   * an extrados inside the rough rock would show through it from the bore.
   */
  roughClear: 0.75,
} as const;

/** The profile's parameter λ (m) and its inverse, on the cutter's arched profile. */
export class ProfileParam {
  /** The wall from the cutter's floor to the springing, and the arch's parameter span. */
  readonly wall: number;
  readonly arch: number;
  readonly length: number;

  constructor(readonly pr: ArchProfile) {
    this.wall = pr.spring + pr.below;
    const a = pr.halfWidth;
    const b = pr.rise;
    this.arch = Math.PI * Math.sqrt((a * a + b * b) / 2);
    this.length = 2 * this.wall + this.arch;
  }

  /** (u, v) at λ, and the profile's outward normal (nu, nv) there. */
  at(lam: number): { u: number; v: number; nu: number; nv: number } {
    const { halfWidth: B, spring, rise, below } = this.pr;
    if (lam <= this.wall) return { u: -B, v: lam - below, nu: -1, nv: 0 };
    if (lam >= this.wall + this.arch)
      return { u: B, v: spring - (lam - this.wall - this.arch), nu: 1, nv: 0 };
    const phi = ((lam - this.wall) / this.arch) * Math.PI - Math.PI / 2;
    const nu = Math.sin(phi) / B;
    const nv = Math.cos(phi) / rise;
    const l = Math.hypot(nu, nv);
    return { u: B * Math.sin(phi), v: spring + rise * Math.cos(phi), nu: nu / l, nv: nv / l };
  }

  /** λ of a point (u, v) on the profile (or near it: on a wall, its height alone). */
  of(u: number, v: number): number {
    const { halfWidth: B, spring, rise, below } = this.pr;
    if (v <= spring) return u < 0 ? v + below : this.length - (v + below);
    const phi = Math.atan2(u / B, Math.max(0, v - spring) / rise);
    return this.wall + ((phi + Math.PI / 2) / Math.PI) * this.arch;
  }
}

/** A mouth whose lining is built from its seam. */
export interface SeamMouth {
  end: 0 | 1;
  seam: Seam;
  cutter: ChordCutter;
  stations: number[];
  param: ProfileParam;
  /** The seam's runs over the tube, (λ, g) per vertex; `closed` when a run is the whole loop. */
  runs: { lam: number[]; g: number[]; closed: boolean }[];
  /** The hole's furthest reach in from the face (m), and the first rough ring's distance. */
  reach: number;
  depth: number;
}

/**
 * Whether a point located in the bore's cutter (`ChordCutter.locate`) lies on the tube the
 * lining covers: on the cutter's walls or arch, within `LINING.onTube`, and not on its floor
 * (a metre under the road), where a seam crossing under the carriageway is no lining's edge.
 */
export function onTube(pr: ArchProfile, loc: { u: number; v: number; d: number }): boolean {
  if (Math.abs(loc.d) >= LINING.onTube) return false;
  return loc.v > -pr.below + LINING.onTube || Math.abs(loc.u) > pr.halfWidth - LINING.onTube;
}

/** Portal `end` of `t` built from `seam`; null when the seam has no vertex on the tube. */
export function seamMouth(t: TunnelRecord, end: 0 | 1, R: number, seam: Seam): SeamMouth | null {
  const cutter = boreCutter(t, end, R);
  const { stations } = boreCutterStations(t, end);
  const param = new ProfileParam(cutter.profile);
  const face = t.portals[end];
  const dir = end === 0 ? 1 : -1;
  const [loop] = seamLoops(seam);
  if (!loop) return null;
  const [i0, i1] = loop;
  const n = i1 - i0;
  const lam: number[] = [];
  const g: number[] = [];
  const tube: boolean[] = [];
  let reach = 0;
  const p = new Vec3d();
  for (let k = i0; k < i1; k++) {
    const loc = cutter.locate(seamPoint(seam, k, p));
    const gk = (cutterArc(stations, loc.sigma) - face) * dir;
    reach = Math.max(reach, gk);
    tube.push(onTube(cutter.profile, loc) && gk > -0.01);
    lam.push(param.of(loc.u, loc.v));
    g.push(Math.max(0, gk));
  }
  const runs: SeamMouth['runs'] = [];
  const first = tube.indexOf(false);
  if (first < 0) runs.push({ lam, g, closed: true });
  else
    for (let q = 0; q < n;) {
      const k = (first + q) % n;
      if (!tube[k]) {
        q++;
        continue;
      }
      const run = { lam: [] as number[], g: [] as number[], closed: false };
      while (q < n && tube[(first + q) % n]) {
        const j = (first + q) % n;
        run.lam.push(lam[j]!);
        run.g.push(g[j]!);
        q++;
      }
      if (run.lam.length >= 2) runs.push(run);
    }
  if (runs.length === 0) return null;
  return {
    end,
    seam,
    cutter,
    stations,
    param,
    runs,
    reach,
    depth: reach + LINING.ringPast,
  };
}

/** A polygon over (λ, g), closed. */
type Poly = [number, number][];

/** The patch over the ground: each run closed along the face, or itself where it is a loop. */
function patchPolys(m: SeamMouth): Poly[] {
  return m.runs.map((r) => {
    const poly: Poly = r.lam.map((l, i) => [l, r.g[i]!]);
    if (!r.closed) {
      poly.push([r.lam.at(-1)!, 0], [r.lam[0]!, 0]);
    }
    return poly;
  });
}

/** An interval of a column: its lower and upper edges' g at the column's two sides. */
interface Span {
  loA: number;
  loB: number;
  hiA: number;
  hiB: number;
}

/** The even-odd inside of `polys` in the column between λ = a and b, as spans. */
function columnSpans(polys: readonly Poly[], a: number, b: number): Span[] {
  const m = (a + b) / 2;
  const cut: { atA: number; atB: number; atM: number }[] = [];
  for (const poly of polys)
    for (let i = 0; i < poly.length; i++) {
      const [l0, g0] = poly[i]!;
      const [l1, g1] = poly[(i + 1) % poly.length]!;
      if (Math.min(l0, l1) >= m || Math.max(l0, l1) <= m) continue;
      const at = (l: number) => g0 + ((g1 - g0) * (l - l0)) / (l1 - l0);
      cut.push({ atA: at(a), atB: at(b), atM: at(m) });
    }
  cut.sort((x, y) => x.atM - y.atM);
  const out: Span[] = [];
  for (let k = 0; k + 1 < cut.length; k += 2)
    out.push({ loA: cut[k]!.atA, loB: cut[k]!.atB, hiA: cut[k + 1]!.atA, hiB: cut[k + 1]!.atB });
  return out;
}

/** The points of a column's side from `lo` to `hi`: its ends and the rows between them. */
function sidePoints(lo: number, hi: number): number[] {
  const out = [lo];
  for (let k = Math.floor(lo / LINING.row) + 1; k * LINING.row < hi - 1e-6; k++)
    if (k * LINING.row > lo + 1e-6) out.push(k * LINING.row);
  out.push(hi);
  return out;
}

/** Triangles over (λ, g) of a region (`polys`, even-odd) cut at `breaks`: three corners each. */
function regionTriangles(polys: readonly Poly[], breaks: readonly number[]): [number, number][][] {
  const tris: [number, number][][] = [];
  for (let c = 0; c + 1 < breaks.length; c++) {
    const a = breaks[c]!;
    const b = breaks[c + 1]!;
    if (b - a < 1e-6) continue;
    for (const sp of columnSpans(polys, a, b)) {
      const L = sidePoints(sp.loA, sp.hiA).map((g): [number, number] => [a, g]);
      const Rt = sidePoints(sp.loB, sp.hiB).map((g): [number, number] => [b, g]);
      // Zip the two sides by g.
      let i = 0;
      let j = 0;
      while (i + 1 < L.length || j + 1 < Rt.length) {
        const advanceLeft =
          j + 1 >= Rt.length || (i + 1 < L.length && L[i + 1]![1] <= Rt[j + 1]![1]);
        if (advanceLeft) {
          tris.push([L[i]!, Rt[j]!, L[i + 1]!]);
          i++;
        } else {
          tris.push([L[i]!, Rt[j]!, Rt[j + 1]!]);
          j++;
        }
      }
    }
  }
  return tris;
}

/** A vertex of a lining surface: its place, its smooth normal and its place in the bore. */
export interface LiningVertex {
  p: Vec3d;
  n: Vec3d;
  /** Arc length, offset right and height over the floor (the bore's frame). */
  s: number;
  u: number;
  v: number;
  /** λ and g, the painted kit's face coordinates (m). */
  lam: number;
  g: number;
}

export interface LiningSurfaces {
  soffit: LiningVertex[][];
  extrados: LiningVertex[][];
  rock: LiningVertex[][];
}

/** The distance (m, over (λ, g)) from a point to the seam's runs. */
function seamDistance(m: SeamMouth, lam: number, g: number): number {
  let best = Infinity;
  for (const r of m.runs) {
    const n = r.lam.length;
    const edges = r.closed ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const ax = r.lam[i]!;
      const ay = r.g[i]!;
      const bx = r.lam[(i + 1) % n]!;
      const by = r.g[(i + 1) % n]!;
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 1e-12 ? Math.min(1, Math.max(0, ((lam - ax) * dx + (g - ay) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(lam - ax - t * dx, g - ay - t * dy));
    }
  }
  return best;
}

/**
 * The lining's surfaces of mouth `m` of `t`, the first rough ring standing at `ring` (its
 * nominal profile, (u, v) per vertex as `boreProfile` gives it) `depth` m in from the face.
 *
 * With `cover` (WP-2.97a, D-635) the extrados no longer ends on the seam: it covers the whole tube
 * from the face `cover` m into the hill, at its full thickness (further out past the throat's
 * blend, `LINING.roughClear`, clear of the rough rings), so past the seam it runs on under the
 * hill — the true ground stands over it there, and where a coarser level's drawn ground sags below
 * the seam the stone shows instead of the throat's rock or the bore behind it. Without, it covers
 * the patch alone and thins to the seam (WP-2.96b).
 */
export function liningSurfaces(
  t: TunnelRecord,
  m: SeamMouth,
  R: number,
  ring: readonly (readonly [number, number])[],
  depth: number,
  cover?: number,
): LiningSurfaces {
  const face = t.portals[m.end];
  const dir = m.end === 0 ? 1 : -1;
  const P = m.param;
  // The tube from the kit's floor line (v = 0), or lower where the seam runs under it.
  let lam0: number = CUTTER.below;
  let lam1 = P.length - CUTTER.below;
  for (const r of m.runs)
    for (const l of r.lam) {
      lam0 = Math.min(lam0, l);
      lam1 = Math.max(lam1, l);
    }
  // The cutter's sections face into the hill, so at the exit its right is the kit's left: `mir`
  // turns the cutter's offsets into the kit's (the ring's, the shader's) and back.
  const mid = face + dir * Math.min(1, depth / 2);
  const mir =
    m.cutter.frameAt(cutterStation(m.stations, mid)).r.dot(tunnelFrame(t, mid).r) < 0 ? -1 : 1;
  // The ring's vertices in the cutter's offsets, in order round the profile, and by λ, for the
  // throat's rock to meet.
  const ringC = ring.map(([u, v]): [number, number] => [mir * u, v]);
  if (mir < 0) ringC.reverse();
  const ringLam = ringC.map(([u, v]) => P.of(u, v));
  const polyAt = (lam: number): [number, number] => {
    for (let k = 0; k + 1 < ringC.length; k++) {
      const a = ringLam[k]!;
      const b = ringLam[k + 1]!;
      if (lam >= a - 1e-9 && lam <= b + 1e-9) {
        const f = b - a > 1e-9 ? (lam - a) / (b - a) : 0;
        return [
          ringC[k]![0] + (ringC[k + 1]![0] - ringC[k]![0]) * f,
          ringC[k]![1] + (ringC[k + 1]![1] - ringC[k]![1]) * f,
        ];
      }
    }
    const last = ringC.at(-1)!;
    return lam < ringLam[0]! ? [ringC[0]![0], ringC[0]![1]] : [last[0], last[1]];
  };
  const patch = patchPolys(m);
  // The columns: every vertex's λ, the ring's, the tube's floor line, and every half meter.
  const breaks = new Set<number>([lam0, lam1, ...ringLam]);
  for (const poly of patch) for (const [l] of poly) breaks.add(Math.min(lam1, Math.max(lam0, l)));
  const cols = Math.ceil((lam1 - lam0) / LINING.column);
  for (let k = 1; k < cols; k++) breaks.add(lam0 + ((lam1 - lam0) * k) / cols);
  const sorted = [...breaks].sort((a, b) => a - b);
  const lift = (lam: number, g: number, out: 'soffit' | 'extrados' | 'rock'): LiningVertex => {
    const s = face + dir * g;
    const sigma = cutterStation(m.stations, s);
    const pr = P.at(lam);
    // The throat's rock turns to the ring's polygon and the kit's frame before the ring.
    const w =
      out === 'rock'
        ? (() => {
            const c = Math.min(1, Math.max(0, (g - (depth - LINING.blend)) / LINING.blend));
            return c * c * (3 - 2 * c);
          })()
        : 0;
    const exact = m.cutter.pointAt(sigma, pr.u, pr.v);
    const sec = m.cutter.frameAt(sigma);
    let u = pr.u;
    let v = pr.v;
    let p = exact;
    const n = sec.r.clone().scale(pr.nu).addScaled(sec.up, pr.nv).normalize();
    if (w > 0) {
      const [pu, pv] = polyAt(lam);
      const { r } = tunnelFrame(t, s);
      const kit = tunnelPoint(t, s, R, pv).addScaled(r, mir * pu);
      p = exact.scale(1 - w).addScaled(kit, w);
      u = pr.u * (1 - w) + pu * w;
      v = pr.v * (1 - w) + pv * w;
    }
    if (out === 'extrados') {
      let tau: number;
      if (cover === undefined) tau = Math.min(LINING.thickness, seamDistance(m, lam, g));
      else {
        const c = Math.min(1, Math.max(0, (g - (depth - LINING.blend)) / LINING.blend));
        tau = LINING.thickness + LINING.roughClear * c * c * (3 - 2 * c);
      }
      p = p.clone().addScaled(n, tau);
    }
    return {
      p,
      // The soffit and the rock face into the bore; the extrados out of it.
      n: out === 'extrados' ? n : n.clone().scale(-1),
      s,
      u: mir * u,
      v,
      lam,
      g,
    };
  };
  const soffit: LiningVertex[][] = [];
  const extrados: LiningVertex[][] = [];
  for (const tri of regionTriangles(patch, sorted)) {
    soffit.push(tri.map(([l, g]) => lift(l, g, 'soffit')));
    if (cover === undefined) extrados.push(tri.map(([l, g]) => lift(l, g, 'extrados')));
  }
  if (cover !== undefined) {
    // The whole tube to `cover`, in its own even columns; its far end stays open, out in the hill.
    const shell: Poly = [
      [lam0, 0],
      [lam1, 0],
      [lam1, cover],
      [lam0, cover],
    ];
    const across = Array.from({ length: cols + 1 }, (_, k) => lam0 + ((lam1 - lam0) * k) / cols);
    for (const tri of regionTriangles([shell], across))
      extrados.push(tri.map(([l, g]) => lift(l, g, 'extrados')));
  }
  // The throat's rock: the tube from the face to the ring, less the patch.
  const rect: Poly = [
    [lam0, 0],
    [lam1, 0],
    [lam1, depth],
    [lam0, depth],
  ];
  const clipped = patch.map((poly) =>
    poly.map(([l, g]): [number, number] => [
      Math.min(lam1, Math.max(lam0, l)),
      Math.min(depth, Math.max(0, g)),
    ]),
  );
  const rock = regionTriangles([rect, ...clipped], sorted).map((tri) =>
    tri.map(([l, g]) => lift(l, g, 'rock')),
  );
  return { soffit, extrados, rock };
}
