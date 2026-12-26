/**
 * The drawn ground read by places of a plane (WP-2.124), for a search that reads many places near
 * each other: the same facets as `WalkGround.height` gives (Rule 12), with the way to them short.
 * Over a patch of 64 m the plane's places lie on the cube's face as a bilinear map to within a
 * millimeter, so only a patch's corners are projected, and every vertex of a facet is made once.
 *
 * Near a channel, on a lake's tile and by the sea the places are read through the ground itself,
 * which knows the water.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { MAX_TILE_LEVEL } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from '../edits/frame';
import { FACETS } from '../query/ground';
import type { FacetTile } from '../query/ground';
import type { SettlementFrame } from '../settlements/frame';

const PATCH = 64;
/** The farthest from a channel's middle that `deepNear` asks for (m). */
const CROSS = 32;
/** Facets per edge of a cube's face. */
const N = FACETS << MAX_TILE_LEVEL;
/** Finest tiles kept (70 kB each). */
const KEPT = 768;

/** The finest tile over a place: its facets, and whether a lake is drawn on it. */
export interface DrawnFacets {
  facets: FacetTile;
  lake: boolean;
}

/** What a `PlaneGround` is made of: the facets, and the channels as chords with their reach (m). */
export interface PlaneParts {
  facets(face: CubeFace, x: number, y: number): DrawnFacets | null;
  /** Per channel segment its two ends (unit directions) and how far its water can stand from it. */
  channels: { count: number; ends: Float64Array; reach: Float64Array; depth: Float32Array };
}

interface Patch {
  /** The face all of it lies on, −1 where a face ends in it. */
  face: number;
  /** Its corner's place on the face, in facets, and what a meter along x, y and both adds. */
  u: Float64Array;
  v: Float64Array;
  /** East in the plane (north is a quarter turn on). */
  ex: number;
  ey: number;
  /** The channels that may stand near one of its places. */
  near: number[] | null;
}

export class PlaneGround {
  private readonly patches = new Map<number, Patch>();
  private lastKey = NaN;
  private last: Patch | null = null;
  private readonly tiles = new Map<number, DrawnFacets | null>();
  private tileKey = NaN;
  private tile: DrawnFacets | null = null;
  /** The channels in the plane: ax, ay, bx, by and the reach (m) each, and by patch. */
  private readonly chords: Float64Array;
  private readonly byPatch = new Map<number, number[]>();
  private readonly depth: Float32Array;
  private readonly d = new Vec3d();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

  constructor(
    private readonly parts: PlaneParts,
    private readonly frame: SettlementFrame,
  ) {
    const { count, ends, reach } = parts.channels;
    this.chords = new Float64Array(count * 5);
    const { depth } = parts.channels;
    this.depth = depth;
    for (let s = 0; s < count; s++) {
      const at = (o: number) => frame.toPlane(ends[o]!, ends[o + 1]!, ends[o + 2]!);
      const [ax, ay] = at(s * 6);
      const [bx, by] = at(s * 6 + 3);
      // A hundredth for the plane, which stretches with the distance.
      const r = 1.01 * reach[s]! + 1;
      this.chords.set([ax, ay, bx, by, r], s * 5);
      const q = r + CROSS;
      const i1 = Math.floor((Math.max(ax, bx) + q) / PATCH);
      const j1 = Math.floor((Math.max(ay, by) + q) / PATCH);
      for (let j = Math.floor((Math.min(ay, by) - q) / PATCH); j <= j1; j++)
        for (let i = Math.floor((Math.min(ax, bx) - q) / PATCH); i <= i1; i++) {
          const list = this.byPatch.get(keyOf(i, j));
          if (list) list.push(s);
          else this.byPatch.set(keyOf(i, j), [s]);
        }
    }
  }

  private patchAt(x: number, y: number): Patch {
    const i = Math.floor(x / PATCH);
    const j = Math.floor(y / PATCH);
    const key = keyOf(i, j);
    if (key === this.lastKey) return this.last!;
    let p = this.patches.get(key);
    if (!p) this.patches.set(key, (p = this.makePatch(i, j, key)));
    this.lastKey = key;
    return (this.last = p);
  }

  private makePatch(i: number, j: number, key: number): Patch {
    const { frame, d, uv } = this;
    const at = (x: number, y: number) => {
      const [a, b, c] = frame.toSphere(x * PATCH, y * PATCH);
      directionToCubeFace(d.set(a, b, c), uv);
      return [uv.face, uv.u * N, uv.v * N] as const;
    };
    const c = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)] as const;
    const map = (k: 1 | 2) => {
      const [a, x, y, xy] = [c[0][k], c[1][k], c[2][k], c[3][k]];
      return Float64Array.of(
        a,
        (x - a) / PATCH,
        (y - a) / PATCH,
        (xy - x - y + a) / (PATCH * PATCH),
      );
    };
    // East at its middle, in the plane.
    const [mx, my] = [(i + 0.5) * PATCH, (j + 0.5) * PATCH];
    const m = new Vec3d(...frame.toSphere(mx, my));
    const e = m.clone().addScaled(localFrame(m).east, 1 / frame.radius);
    const [ex, ey] = frame.toPlane(e.x, e.y, e.z);
    return {
      face: c.every((q) => q[0] === c[0][0]) ? c[0][0] : -1,
      u: map(1),
      v: map(2),
      ex: ex - mx,
      ey: ey - my,
      near: this.byPatch.get(key) ?? null,
    };
  }

  private tileAt(face: number, x: number, y: number): DrawnFacets | null {
    const key = ((face << MAX_TILE_LEVEL) + x) * 4096 + y;
    if (key === this.tileKey) return this.tile;
    let t = this.tiles.get(key);
    if (t === undefined) {
      if (this.tiles.size >= KEPT) this.tiles.delete(this.tiles.keys().next().value!);
      this.tiles.set(key, (t = this.parts.facets(face as CubeFace, x, y)));
    }
    this.tileKey = key;
    return (this.tile = t);
  }

  /** The dry ground at a place of patch `p`; NaN where the ground itself must be asked. */
  private read(p: Patch, x: number, y: number): number {
    const a = x - Math.floor(x / PATCH) * PATCH;
    const b = y - Math.floor(y / PATCH) * PATCH;
    const { u, v } = p;
    const fu = u[0]! + u[1]! * a + u[2]! * b + u[3]! * a * b;
    const fv = v[0]! + v[1]! * a + v[2]! * b + v[3]! * a * b;
    const tx = Math.floor(fu / FACETS);
    const ty = Math.floor(fv / FACETS);
    const t = this.tileAt(p.face, tx, ty);
    if (t === null || t.lake) return NaN;
    const h = t.facets.bedAt(fu - tx * FACETS, fv - ty * FACETS);
    return h > 0 ? h : NaN;
  }

  /**
   * The steepest facet (rise over run) within half a meter of the square of `side` m whose corner
   * is (x, y), all of it in one patch; Infinity where the ground itself must be asked.
   */
  steepest(x: number, y: number, side: number): number {
    const p = this.patchAt(x, y);
    const half = side / 2;
    if (p.face < 0 || this.wet(p, x + half, y + half, 0.71 * side + 0.8)) return Infinity;
    const { u, v } = p;
    const a = x - Math.floor(x / PATCH) * PATCH + half;
    const b = y - Math.floor(y / PATCH) * PATCH + half;
    const ux = u[1]! + u[3]! * b;
    const uy = u[2]! + u[3]! * a;
    const vx = v[1]! + v[3]! * b;
    const vy = v[2]! + v[3]! * a;
    const fu = u[0]! + u[1]! * a + u[2]! * b + u[3]! * a * b;
    const fv = v[0]! + v[1]! * a + v[2]! * b + v[3]! * a * b;
    const reach = half + 0.52;
    const ru = (Math.abs(ux) + Math.abs(uy)) * reach;
    const rv = (Math.abs(vx) + Math.abs(vy)) * reach;
    let most = 0;
    for (let j = Math.floor(fv - rv); j <= Math.floor(fv + rv); j++)
      for (let i = Math.floor(fu - ru); i <= Math.floor(fu + ru); i++) {
        const tx = Math.floor(i / FACETS);
        const ty = Math.floor(j / FACETS);
        const t = this.tileAt(p.face, tx, ty);
        if (t === null || t.lake) return Infinity;
        const f = t.facets;
        const k = i - tx * FACETS;
        const l = j - ty * FACETS;
        const h00 = f.vertexAt(k, l);
        const h10 = f.vertexAt(k + 1, l);
        const h01 = f.vertexAt(k, l + 1);
        const h11 = f.vertexAt(k + 1, l + 1);
        if (!(Math.min(h00, h10, h01, h11) > 0)) return Infinity;
        for (let half = 0; half < 2; half++) {
          const gu = half === 0 ? h10 - h00 : h11 - h01;
          const gv = half === 0 ? h11 - h10 : h01 - h00;
          const gx = gu * ux + gv * vx;
          const gy = gu * uy + gv * vy;
          most = Math.max(most, gx * gx + gy * gy);
        }
      }
    return Math.sqrt(most);
  }

  /** Whether a channel's water may stand within `more` m of a place. */
  private wet(p: Patch, x: number, y: number, more = 0): boolean {
    if (p.near === null) return false;
    const C = this.chords;
    for (const s of p.near) {
      const o = s * 5;
      const ax = C[o]!;
      const ay = C[o + 1]!;
      const dx = C[o + 2]! - ax;
      const dy = C[o + 3]! - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const ox = x - ax - t * dx;
      const oy = y - ay - t * dy;
      const r = C[o + 4]! + more;
      if (ox * ox + oy * oy <= r * r) return true;
    }
    return false;
  }

  /** The depth (m) along the middle of the deepest channel within `reach` m of a place, 0 for none. */
  deepNear(x: number, y: number, reach: number): number {
    const near = this.byPatch.get(keyOf(Math.floor(x / PATCH), Math.floor(y / PATCH)));
    if (!near) return 0;
    const C = this.chords;
    let most = 0;
    for (const s of near) {
      const o = s * 5;
      const dx = C[o + 2]! - C[o]!;
      const dy = C[o + 3]! - C[o + 1]!;
      const l2 = dx * dx + dy * dy;
      const px = x - C[o]!;
      const py = y - C[o + 1]!;
      const t = l2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / l2)) : 0;
      const ox = px - t * dx;
      const oy = py - t * dy;
      if (ox * ox + oy * oy > reach * reach) continue;
      const [a, b] = [this.depth[s * 2]!, this.depth[s * 2 + 1]!];
      most = Math.max(most, a + (b - a) * t);
    }
    return most;
  }

  /** The ground's height at a place on dry land (m); NaN where the ground itself must be asked. */
  height(x: number, y: number): number {
    const p = this.patchAt(x, y);
    return p.face < 0 || this.wet(p, x, y) ? NaN : this.read(p, x, y);
  }

  /** Rise over run of the full gradient over the footprint (`slopeAround`), on dry land. */
  slope(x: number, y: number, footprint: number): number {
    const { ex, ey } = this.patchAt(x, y);
    const at = (dx: number, dy: number) => {
      const p = this.patchAt(x + dx, y + dy);
      return p.face < 0 ? NaN : this.read(p, x + dx, y + dy);
    };
    const e = ex * footprint;
    const n = ey * footprint;
    const gx = at(e, n) - at(-e, -n);
    const gy = at(-n, e) - at(n, -e);
    return Math.sqrt(gx * gx + gy * gy) / (2 * footprint);
  }
}

/** A patch's number; the plane reaches 32 768 patches either way. */
const keyOf = (i: number, j: number): number => (j + 32768) * 65536 + i + 32768;
