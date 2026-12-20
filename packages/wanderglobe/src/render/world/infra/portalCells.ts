/**
 * Cells and portals for a camera inside a tunnel's bore (P-025 §4, WP-2.36b, D-271): the bore
 * is a run of cells, each mouth a portal and the outdoors one more cell (Teller and Séquin
 * 1991; Luebke and Georges 1995). From inside, the outdoors (terrain, trees, cover, props,
 * buildings, clouds, precipitation, the sky) is drawn only while a mouth shows through the
 * bore, and the frame clears to the interior's dark rock outside the mouths' screen rectangles,
 * so a crack in the rock reads as rock, not as sky.
 *
 * - **Sections** (`BoreSections`): every `CELLS.step` m along the bore, the box that holds its
 *   interior there, in the plane across the line: the profile's width and crown grown by
 *   `CELLS.margin` for the rough rock, and by `CELLS.liningMargin` within the portals'
 *   linings. A ray that stays inside the bore crosses every section between the eye and a face.
 * - **Traversal** (`mouthView`): from the eye's place along the bore toward each face, each
 *   section is projected to the screen (clipped to the half-space in front of the eye) and its
 *   bounding rectangle intersected with the rectangle so far. Where it empties, nothing beyond
 *   shows; where it reaches the face, the mouth shows within the rectangle. Every step only
 *   grows what is kept, so the result is conservative: a pixel the outdoors could cover is
 *   never cleared to rock.
 * - **The clear** (`InteriorClear`): the sky behind the scene, the rock's dark color outside
 *   the rectangles while the eye is inside, and nothing of the sky's own work while no mouth shows.
 */
import { Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, Fn, If, screenUV, select, uniform, vec3 } from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { crownHeight, tunnelFrame, tunnelPoint } from '../../../world/networks/tunnels';
import type { TunnelRecord } from '../../../world/networks/tunnels';
import { PORTAL_DEPTH, TUNNEL_COLORS } from './tunnelKit';
import { TUNNEL_AMBIENT } from './tunnelLight';

type V3 = Node<'vec3'>;

/** The sections' spacing and growth (m). */
export const CELLS = {
  /** Sections this far apart along the bore. */
  step: 4,
  /** The profile's box grown by this much across and over the crown: the rough rock's reach. */
  margin: 1,
  /** Within a portal's lining (and 2 m past it), across and over the crown instead. */
  liningMargin: 2.5,
  /** Under the floor. */
  under: 0.5,
  /** Sections nearer the eye than this along the bore are skipped (they cover the screen). */
  skip: 1,
  /** Each rectangle grows by this many pixels all round (rasterization, MSAA). */
  pad: 2,
  /** Each cell (a chunk of bore) reaches this much past the last section seen (m). */
  slack: 2,
} as const;

/** A screen rectangle in normalized device coordinates: x0, y0, x1, y1 (y up). */
export type Rect = [number, number, number, number];

/** What a camera at its place in a bore sees of it: each mouth's rectangle and the bore's reach. */
export interface MouthView {
  /** The entry's and the exit's rectangle, null where the mouth does not show. */
  mouths: [Rect | null, Rect | null];
  /** Arc lengths (m) between which the bore can show: its cells beyond are hidden. */
  reach: [number, number];
}

/** The camera, for the traversal: eye (planet-centered, m), unit forward and up, the field of view. */
export interface CellCamera {
  eye: Readonly<Vec3d>;
  forward: Readonly<Vec3d>;
  up: Readonly<Vec3d>;
  /** Vertical field of view (rad) and width over height. */
  fovY: number;
  aspect: number;
  /** The drawing buffer's size (pixels), for the rectangles' padding. */
  width: number;
  height: number;
}

/** The boxes across a bore every `CELLS.step` m, from face to face (planet-centered corners). */
export class BoreSections {
  /** Arc length of each section. */
  readonly s: Float64Array;
  /** Four corners per section, x, y, z each: lower left, lower right, upper right, upper left. */
  readonly corners: Float64Array;

  constructor(
    readonly t: TunnelRecord,
    R: number,
  ) {
    const [a, b] = t.portals;
    const n = Math.max(1, Math.ceil((b - a) / CELLS.step));
    this.s = new Float64Array(n + 1);
    this.corners = new Float64Array((n + 1) * 12);
    const crown = crownHeight(t.halfWidth);
    const lining = PORTAL_DEPTH + 2;
    const p = new Vec3d();
    for (let k = 0; k <= n; k++) {
      const s = a + ((b - a) * k) / n;
      this.s[k] = s;
      const inLining = s - a < lining || b - s < lining;
      const m = inLining ? CELLS.liningMargin : CELLS.margin;
      const w = t.halfWidth + m;
      const lo = -CELLS.under;
      const hi = crown + m;
      const axis = tunnelPoint(t, s, R);
      const { u, r } = tunnelFrame(t, s);
      const put = (q: number, x: number, y: number) => {
        p.copy(axis).addScaled(r, x).addScaled(u, y);
        this.corners[k * 12 + q * 3] = p.x;
        this.corners[k * 12 + q * 3 + 1] = p.y;
        this.corners[k * 12 + q * 3 + 2] = p.z;
      };
      put(0, -w, lo);
      put(1, w, lo);
      put(2, w, hi);
      put(3, -w, hi);
    }
  }

  get count(): number {
    return this.s.length;
  }
}

/** The camera's frame for projecting: right, up and forward, orthonormal, and the tangents. */
interface Frame {
  ex: number;
  ey: number;
  ez: number;
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
  fx: number;
  fy: number;
  fz: number;
  tanX: number;
  tanY: number;
}

function cameraFrame(c: CellCamera): Frame {
  const f = c.forward;
  // right = forward × up, then up = right × forward: three's lookAt makes the same basis.
  let rx = f.y * c.up.z - f.z * c.up.y;
  let ry = f.z * c.up.x - f.x * c.up.z;
  let rz = f.x * c.up.y - f.y * c.up.x;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const ux = ry * f.z - rz * f.y;
  const uy = rz * f.x - rx * f.z;
  const uz = rx * f.y - ry * f.x;
  const tanY = Math.tan(c.fovY / 2);
  return {
    ex: c.eye.x,
    ey: c.eye.y,
    ez: c.eye.z,
    rx,
    ry,
    rz,
    ux,
    uy,
    uz,
    fx: f.x,
    fy: f.y,
    fz: f.z,
    tanX: tanY * c.aspect,
    tanY,
  };
}

/** Points nearer the eye's plane than this (m) are clipped: the near plane is never this close. */
const Z_MIN = 1e-3;
const px = new Float64Array(4);
const py = new Float64Array(4);
const pz = new Float64Array(4);
const out = { x0: 0, y0: 0, x1: 0, y1: 0 };

/**
 * The bounding rectangle (NDC, in `out`) of section `k`'s box as seen from the camera, clipped
 * to the half-space in front of the eye; false when none of it lies in front.
 */
function sectionRect(sec: BoreSections, k: number, f: Frame): boolean {
  const c = sec.corners;
  for (let q = 0; q < 4; q++) {
    const dx = c[k * 12 + q * 3]! - f.ex;
    const dy = c[k * 12 + q * 3 + 1]! - f.ey;
    const dz = c[k * 12 + q * 3 + 2]! - f.ez;
    px[q] = dx * f.rx + dy * f.ry + dz * f.rz;
    py[q] = dx * f.ux + dy * f.uy + dz * f.uz;
    pz[q] = dx * f.fx + dy * f.fy + dz * f.fz;
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number, z: number) => {
    const nx = x / (z * f.tanX);
    const ny = y / (z * f.tanY);
    if (nx < x0) x0 = nx;
    if (nx > x1) x1 = nx;
    if (ny < y0) y0 = ny;
    if (ny > y1) y1 = ny;
  };
  // Sutherland–Hodgman against z ≥ Z_MIN, each kept or cut point projected as it comes.
  for (let q = 0; q < 4; q++) {
    const n = (q + 1) & 3;
    const za = pz[q]!;
    const zb = pz[n]!;
    if (za >= Z_MIN) add(px[q]!, py[q]!, za);
    if (za >= Z_MIN !== zb >= Z_MIN) {
      const w = (Z_MIN - za) / (zb - za);
      add(px[q]! + (px[n]! - px[q]!) * w, py[q]! + (py[n]! - py[q]!) * w, Z_MIN);
    }
  }
  if (x0 > x1) return false;
  out.x0 = x0;
  out.y0 = y0;
  out.x1 = x1;
  out.y1 = y1;
  return true;
}

/**
 * What a camera at arc length `s` in the bore of `sec` sees of it (see the module's notes):
 * each mouth's screen rectangle, padded by `CELLS.pad` pixels and clamped to the screen, or
 * null; and the arc lengths between which the bore can show.
 */
export function mouthView(sec: BoreSections, s: number, camera: CellCamera): MouthView {
  const f = cameraFrame(camera);
  const padX = (2 * CELLS.pad) / Math.max(1, camera.width);
  const padY = (2 * CELLS.pad) / Math.max(1, camera.height);
  const n = sec.count;
  const result: MouthView = { mouths: [null, null], reach: [s, s] };
  for (const end of [0, 1] as const) {
    const dir = end === 0 ? -1 : 1;
    let x0 = -1;
    let y0 = -1;
    let x1 = 1;
    let y1 = 1;
    let reach = s;
    let open = true;
    // The first section past the skip toward this face.
    let k = 0;
    while (k < n && sec.s[k]! < s) k++;
    if (dir < 0) k--;
    for (; k >= 0 && k < n; k += dir) {
      const sk = sec.s[k]!;
      reach = sk;
      if (Math.abs(sk - s) < CELLS.skip && k !== (dir < 0 ? 0 : n - 1)) continue;
      if (!sectionRect(sec, k, f)) {
        open = false;
        break;
      }
      x0 = Math.max(x0, out.x0 - padX);
      y0 = Math.max(y0, out.y0 - padY);
      x1 = Math.min(x1, out.x1 + padX);
      y1 = Math.min(y1, out.y1 + padY);
      if (x0 >= x1 || y0 >= y1) {
        open = false;
        break;
      }
    }
    result.reach[end] = reach + dir * CELLS.slack;
    if (open) result.mouths[end] = [x0, y0, x1, y1];
  }
  return result;
}

/** The rock's dark color behind a crack: the bore's rock under its floor of light (linear). */
function crackColor(): [number, number, number] {
  const hex = TUNNEL_COLORS.rock[0];
  const lin = (i: number) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [lin(0) * TUNNEL_AMBIENT[0], lin(1) * TUNNEL_AMBIENT[1], lin(2) * TUNNEL_AMBIENT[2]];
}

/** Nowhere on the screen: a rectangle no pixel lies in. */
const NOWHERE: Rect = [2, 2, -2, -2];

/**
 * The frame's clear behind the scene: the sky in the open air; inside a bore, the rock's dark
 * color but within the rectangles of the mouths that show, where the sky is drawn as before.
 */
export class InteriorClear {
  /** 0: the sky; 1: the rock but within the rectangles; 2: the rock everywhere (no sky work). */
  readonly mode = uniform(0);
  readonly rect0 = uniform(new Vector4(...NOWHERE));
  readonly rect1 = uniform(new Vector4(...NOWHERE));
  readonly color = uniform(new Vector3(...crackColor()));

  /** Back to the open air. */
  open(): void {
    this.mode.value = 0;
  }

  /** Inside a bore: the sky only within the mouths' rectangles (none: the rock everywhere). */
  inside(rects: readonly (Rect | null)[]): void {
    const shown = rects.filter((r): r is Rect => r !== null);
    this.mode.value = shown.length > 0 ? 1 : 2;
    this.rect0.value.set(...(shown[0] ?? NOWHERE));
    this.rect1.value.set(...(shown[1] ?? NOWHERE));
  }

  /** The background node: `sky` (the sky's own node) behind the clear's rule. */
  node(sky: V3): V3 {
    return Fn(() => {
      const c = vec3(this.color).toVar();
      // A uniform branch: the sky's derivatives stay in uniform control flow.
      If(this.mode.lessThan(2), () => {
        // Screen coordinates in NDC, y up (screenUV has y down).
        const x = screenUV.x.mul(2).sub(1);
        const y = float(1).sub(screenUV.y.mul(2));
        const within = (r: typeof this.rect0) =>
          x
            .greaterThanEqual(r.x)
            .and(x.lessThanEqual(r.z))
            .and(y.greaterThanEqual(r.y))
            .and(y.lessThanEqual(r.w));
        const shown = this.mode.equal(0).or(within(this.rect0)).or(within(this.rect1));
        c.assign(select(shown, sky, c));
      });
      return c;
    })() as V3;
  }
}
