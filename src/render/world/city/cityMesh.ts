/**
 * City geometry by detail level, as flat arrays
 * a mesh takes directly: flat-shaded, vertex-colored, merged per chunk.
 *
 * - **Prisms** (5–15 km): one extruded block per block at its mean building height
 *   scaled by how much of it is built, the polygon simplified to a few corners.
 * - **Boxes** (1–5 km): every building as walls and a roof (gable, hip, shed, flat):
 *   14–16 triangles, roofs a little oversized (0.6 m eaves).
 * - **Kit** (under 1 km): boxes plus chimneys, cisterns, temple towers and a plinth
 *   band, within the building budget of `docs/visual-style.md` (12–200 triangles).
 * - **Landmarks** that stand alone (keeps, towers, wells, mills, kilns, cranes, market
 *   stalls, standing stones) are the settlement kit's models from JSON specs
 *   (`src/data/models/`, WP-2.4d) at every level; an arena is an oval of stands.
 * - **Walls** (WP-2.39) from the wall kit's specs: curtain bays stretched along each
 *   section and sheared to the ground between their ends (7 m bays with merlons in the
 *   kit, plain 14 m and 30 m bays for boxes and prisms), round or square towers (six-sided
 *   and plain ones for prisms) and gatehouses at every level.
 *
 * Every building stands on a plinth down to the lowest drawn ground under it, plus a
 * margin by level (the coarser terrain meshes of far chunks can lie lower). Positions are
 * relative to the chunk's origin on the sea-level sphere, with the ground height in its
 * own attribute so the shader can exaggerate it as the terrain does.
 */
import { simplify } from '../../../world/settlements/geom';
import { BUILDING_FIELDS } from '../../../world/settlements/pack';
import type { PackedPlan } from '../../../world/settlements/pack';
import { SettlementFrame } from '../../../world/settlements/frame';
import { buildModel, GRADIENT } from '../../common/models/builder';
import type { BuiltModel } from '../../common/models/builder';
import { modelSpec } from '../../common/models/library';
import { faceUv } from '../../common/models/materials';
import { MATERIAL } from '../../../workers/materialKit';

const PLAN_UP = [0, 0, 1] as const;
const PLAN_X = [1, 0, 0] as const;
const PLAN_Y = [0, 1, 0] as const;

/**
 * The kit's materials of a settlement's walls and roofs (WP-2.55a, D-374): by the culture's
 * style and the color the generator chose. Nordic walls are boards; a wall in a fired red
 * (Western brick) is coursed stone; others plaster. A straw-colored roof is thatch, a flat roof
 * plaster, any other pitched roof tile.
 */
export function cityMaterials(
  style: number,
  wallHex: number,
  roofHex: number,
  flat: boolean,
): { wall: number; roof: number } {
  const r = (wallHex >> 16) & 255;
  const g = (wallHex >> 8) & 255;
  const b = wallHex & 255;
  const wall =
    style === Style.Nordic
      ? MATERIAL.timber
      : r - b > 60 && r - g > 40 && r < 200
        ? MATERIAL.stone
        : MATERIAL.plaster;
  const rr = (roofHex >> 16) & 255;
  const rg = (roofHex >> 8) & 255;
  const rb = roofHex & 255;
  const straw = rr > rb + 50 && rg > rb + 30 && Math.abs(rr - rg) < 40;
  const roof = flat ? MATERIAL.plaster : straw ? MATERIAL.thatch : MATERIAL.tile;
  return { wall, roof };
}
import {
  BuildingKind,
  District,
  Style,
  Extra,
  LandmarkKind,
  Roof,
  TowerShape,
} from '../../../world/settlements/types';
import type { TownWall } from '../../../world/settlements/types';

export const Lod = { None: 0, Prism: 1, Box: 2, Kit: 3 } as const;
export type Lod = (typeof Lod)[keyof typeof Lod];

/**
 * Plinth depth below the lowest ground by level (m): the overlap that keeps a foot under the
 * coarser levels' facets drawn at each level's distances, out to level 9 (WP-2.98a, D-640: 12, 4
 * and 1.5 m before; the plinths' faces are the same triangles, only longer, and the part under
 * the ground is never seen).
 */
export const PLINTH = [0, 24, 20, 20];
/**
 * Spacing (m) of the ground's samples along a foot's edges (WP-2.98a, D-640): the finest level's
 * vertex spacing, so a hollow between two corners (a stream's channel, a cut's toe) is found.
 */
export const FOOT_STEP = 3;

/**
 * The lowest and highest ground under a closed outline (local x, y pairs), sampled at its
 * corners and every FOOT_STEP m along its edges; null until loaded.
 */
function outlineGround(g: GroundAt, cs: readonly number[]): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  const n = cs.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = cs[i * 2]!;
    const ay = cs[i * 2 + 1]!;
    const bx = cs[((i + 1) % n) * 2]!;
    const by = cs[((i + 1) % n) * 2 + 1]!;
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / FOOT_STEP));
    for (let j = 0; j < k; j++) {
      const h = g(ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k);
      if (h === null) return null;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return [lo, hi];
}

/** A circle of `r` m round (x, y) as an outline of 16 corners. */
function circle(x: number, y: number, r: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI;
    out.push(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  return out;
}
const EAVE = 0.6;

/** Ruin states: whole, damaged (blackened, the roof broken), ruined (a mound of rubble). */
export const Ruin = { Intact: 0, Damaged: 1, Ruined: 2 } as const;

export interface CityGeometry {
  /** xyz relative to the origin, without the ground's height. */
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** The ground height (m) each vertex stands on. */
  ground: Float32Array;
  /** Along the wall (m), height above the floor (m), window flag, building hash. */
  wall: Float32Array;
  /**
   * The painted kit's texture coordinates (m, across the face and up it) and material
   * (`MATERIAL`, 255 none) per vertex (WP-2.55a).
   */
  paint: Float32Array;
  /**
   * The soft forms (WP-2.55b, D-379, D-380) per vertex: the smooth normal (xyz; a kit model's
   * own, the face's on the planned houses' planes) and the gradient's factor on the color (w).
   */
  soft: Float32Array;
  triangles: number;
}

const srgb = (c: number) => {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)] as const;
};

/** Windows on walls of homes and halls; none on sheds and barns. */
const WINDOWS = new Set<number>([
  BuildingKind.House,
  BuildingKind.Terrace,
  BuildingKind.Perimeter,
  BuildingKind.Civic,
  BuildingKind.Farm,
  BuildingKind.Landmark,
]);

/** A growable float buffer (amortized doubling, no per-push allocation). */
class Floats {
  data = new Float32Array(4096);
  length = 0;
  push3(a: number, b: number, c: number): void {
    if (this.length + 3 > this.data.length) this.grow();
    this.data[this.length++] = a;
    this.data[this.length++] = b;
    this.data[this.length++] = c;
  }
  push1(a: number): void {
    if (this.length + 1 > this.data.length) this.grow();
    this.data[this.length++] = a;
  }
  private grow(): void {
    const d = new Float32Array(this.data.length * 2);
    d.set(this.data);
    this.data = d;
  }
  finish(): Float32Array {
    return this.data.slice(0, this.length);
  }
}

export class GeometryWriter {
  private readonly pos = new Floats();
  private readonly nrm = new Floats();
  private readonly col = new Floats();
  private readonly gnd = new Floats();
  private readonly wal = new Floats();
  private readonly pnt = new Floats();
  private readonly sft = new Floats();
  private readonly uv = new Float32Array(6);
  /** The material of the faces written next (`MATERIAL`, WP-2.55a); callers set it. */
  material: number = MATERIAL.none;
  /**
   * The soft forms (WP-2.55b) of the next triangle: its vertices' smooth normals in the plan's
   * frame (x, y, rise; nine numbers, a kit model's), or null for the face's; their gradient
   * factors (three), or null for `gradeRise`'s.
   */
  softNormals: number[] | null = null;
  grades: number[] | null = null;
  /**
   * The rises (m) over which the faces written next lighten by `GRADIENT.span` (a planned
   * house's walls from the floor to the eaves, its roof from the eaves to the ridge), or null.
   */
  gradeRise: [number, number] | null = null;
  /** The frame linearized at the chunk: its point, the local x and y axes and the up (world). */
  private readonly x0: number;
  private readonly y0: number;
  private readonly w0: [number, number, number];
  private readonly wx: [number, number, number];
  private readonly wy: [number, number, number];
  private readonly up: [number, number, number];
  private readonly radius: number;

  constructor(
    frame: SettlementFrame,
    private readonly origin: readonly [number, number, number],
  ) {
    // The chunk's local coordinates: the origin's own (x, y) in the plan's frame.
    const R = frame.radius;
    this.radius = R;
    const [x0, y0] = frame.toPlane(origin[0], origin[1], origin[2]);
    this.x0 = x0;
    this.y0 = y0;
    const at = (x: number, y: number) => {
      const d = frame.toSphere(x, y);
      return [d[0] * R, d[1] * R, d[2] * R] as [number, number, number];
    };
    this.w0 = at(x0, y0);
    const a = at(x0 + 50, y0);
    const b = at(x0 - 50, y0);
    const c = at(x0, y0 + 50);
    const d = at(x0, y0 - 50);
    this.wx = [(a[0] - b[0]) / 100, (a[1] - b[1]) / 100, (a[2] - b[2]) / 100];
    this.wy = [(c[0] - d[0]) / 100, (c[1] - d[1]) / 100, (c[2] - d[2]) / 100];
    const l = Math.hypot(...this.w0);
    this.up = [this.w0[0] / l, this.w0[1] / l, this.w0[2] / l];
  }

  /**
   * World offset (m) from the origin of local (x, y) at `rise` m above the sea-level
   * sphere: the frame linearized at the chunk, the sphere's drop added (exact to
   * centimeters within a few kilometers).
   */
  private at(x: number, y: number, rise: number): [number, number, number] {
    const dx = x - this.x0;
    const dy = y - this.y0;
    const z = rise - (dx * dx + dy * dy) / (2 * this.radius);
    return [
      this.w0[0] - this.origin[0] + this.wx[0] * dx + this.wy[0] * dy + this.up[0] * z,
      this.w0[1] - this.origin[1] + this.wx[1] * dx + this.wy[1] * dy + this.up[1] * z,
      this.w0[2] - this.origin[2] + this.wx[2] * dx + this.wy[2] * dy + this.up[2] * z,
    ];
  }

  /** A flat triangle from local (x, y, rise) corners. */
  tri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    color: readonly [number, number, number],
    ground: number,
    wall: [number, number, number, number][] | null = null,
  ): void {
    const pa = this.at(a[0], a[1], a[2]);
    const pb = this.at(b[0], b[1], b[2]);
    const pc = this.at(c[0], c[1], c[2]);
    const ux = pb[0] - pa[0];
    const uy = pb[1] - pa[1];
    const uz = pb[2] - pa[2];
    const vx = pc[0] - pa[0];
    const vy = pc[1] - pa[1];
    const vz = pc[2] - pa[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    // The kit's coordinates in the plan's frame (x, y level, rise up), before the sphere.
    faceUv(a, b, c, PLAN_UP, PLAN_X, PLAN_Y, this.uv, 0);
    const sn = this.softNormals;
    const gr = this.gradeRise;
    for (let k = 0; k < 3; k++) {
      this.pnt.push3(this.uv[k * 2]!, this.uv[k * 2 + 1]!, this.material);
      const p = k === 0 ? pa : k === 1 ? pb : pc;
      this.pos.push3(p[0], p[1], p[2]);
      this.nrm.push3(nx, ny, nz);
      if (sn) {
        // The model's normal from the plan's frame to the world's, as the positions go.
        const x = sn[k * 3]!;
        const y = sn[k * 3 + 1]!;
        const r = sn[k * 3 + 2]!;
        const sx = this.wx[0] * x + this.wy[0] * y + this.up[0] * r;
        const sy = this.wx[1] * x + this.wy[1] * y + this.up[1] * r;
        const sz = this.wx[2] * x + this.wy[2] * y + this.up[2] * r;
        const sl = Math.hypot(sx, sy, sz) || 1;
        this.sft.push3(sx / sl, sy / sl, sz / sl);
      } else this.sft.push3(nx, ny, nz);
      const rise = (k === 0 ? a : k === 1 ? b : c)[2];
      this.sft.push1(
        this.grades
          ? this.grades[k]!
          : gr && gr[1] - gr[0] > 0.05
            ? 1 + GRADIENT.span * (Math.min(1, Math.max(0, (rise - gr[0]) / (gr[1] - gr[0]))) - 0.5)
            : 1,
      );
      this.col.push3(color[0], color[1], color[2]);
      this.gnd.push1(ground);
      const w = wall?.[k];
      if (w) {
        this.wal.push3(w[0], w[1], w[2]);
        this.wal.push1(w[3]);
      } else {
        this.wal.push3(0, 0, 0);
        this.wal.push1(0);
      }
    }
  }

  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    color: readonly [number, number, number],
    ground: number,
    wall: [number, number, number, number][] | null = null,
  ): void {
    this.tri(a, b, c, color, ground, wall ? [wall[0]!, wall[1]!, wall[2]!] : null);
    this.tri(a, c, d, color, ground, wall ? [wall[0]!, wall[2]!, wall[3]!] : null);
  }

  /** A box (walls and a flat top) from footprint corners, rises lo..hi. */
  box(
    corners: number[],
    lo: number,
    hi: number,
    wallColor: readonly [number, number, number],
    topColor: readonly [number, number, number],
    ground: number,
    windows = 0,
    hash = 0,
    top = true,
    topMaterial = this.material,
  ): void {
    const n = corners.length / 2;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = corners[i * 2]!;
      const ay = corners[i * 2 + 1]!;
      const bx = corners[j * 2]!;
      const by = corners[j * 2 + 1]!;
      const len = Math.hypot(bx - ax, by - ay);
      // Wall attributes: along the wall, height above the floor (rise 0), windows, hash.
      const w: [number, number, number, number][] = [
        [along, lo, windows, hash],
        [along + len, lo, windows, hash],
        [along + len, hi, windows, hash],
        [along, hi, windows, hash],
      ];
      this.quad([ax, ay, lo], [bx, by, lo], [bx, by, hi], [ax, ay, hi], wallColor, ground, w);
      along += len;
    }
    const sideMaterial = this.material;
    this.material = topMaterial;
    if (top)
      for (let i = 1; i + 1 < n; i++) {
        this.tri(
          [corners[0]!, corners[1]!, hi],
          [corners[i * 2]!, corners[i * 2 + 1]!, hi],
          [corners[i * 2 + 2]!, corners[i * 2 + 3]!, hi],
          topColor,
          ground,
        );
      }
    this.material = sideMaterial;
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  finish(): CityGeometry {
    return {
      position: this.pos.finish(),
      normal: this.nrm.finish(),
      color: this.col.finish(),
      ground: this.gnd.finish(),
      wall: this.wal.finish(),
      paint: this.pnt.finish(),
      soft: this.sft.finish(),
      triangles: this.pos.length / 9,
    };
  }
}

/** Corners of an oriented box (counterclockwise) in local coordinates. */
function corners(x: number, y: number, a: number, hl: number, hw: number): number[] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    x - hl * c + hw * s,
    y - hl * s - hw * c,
    x + hl * c + hw * s,
    y + hl * s - hw * c,
    x + hl * c - hw * s,
    y + hl * s + hw * c,
    x - hl * c - hw * s,
    y - hl * s + hw * c,
  ];
}

const dim = (c: readonly [number, number, number], k: number) =>
  [c[0] * k, c[1] * k, c[2] * k] as const;

/** Heights (m) of the drawn ground: lowest and highest under a footprint, or null if unknown. */
export type GroundAt = (x: number, y: number) => number | null;

function footprintGround(g: GroundAt, cs: number[], x: number, y: number): [number, number] | null {
  // The corners, every FOOT_STEP m along the walls (WP-2.98a), and the center.
  const edge = outlineGround(g, cs);
  if (edge === null) return null;
  const [lo, hi] = edge;
  const hc = g(x, y);
  if (hc === null) return null;
  return [Math.min(lo, hc), Math.max(hi, hc)];
}

/** Adds one building at `lod` (Box or Kit). Returns false if its ground is not loaded. */
export function writeBuilding(
  w: GeometryWriter,
  plan: PackedPlan,
  i: number,
  lod: Lod,
  ground: GroundAt,
  ruin = 0,
): boolean {
  const b = plan.buildings;
  const o = i * BUILDING_FIELDS;
  const x = b[o]!;
  const y = b[o + 1]!;
  const angle = b[o + 2]!;
  const hl = b[o + 3]!;
  const hw = b[o + 4]!;
  let height = b[o + 5]!;
  let rise = b[o + 6]!;
  const roof = b[o + 7]!;
  const kind = b[o + 11]!;
  const extras = b[o + 10]!;
  const cs = corners(x, y, angle, hl, hw);
  const g = footprintGround(ground, cs, x, y);
  if (!g) return false;
  const [lo, hi] = g;
  const floor = hi - lo;
  const base = -floor - PLINTH[lod]!;
  let wall = srgb(b[o + 8]!);
  let roofColor = srgb(b[o + 9]!);
  const hash = ((i * 2654435761) >>> 0) / 4294967296;
  const flatRoof = roof === Roof.Flat || rise <= 0.05;
  const mats = cityMaterials(plan.style, b[o + 8]!, b[o + 9]!, flatRoof);
  w.material = MATERIAL.stone;
  if (ruin === Ruin.Ruined) {
    // A low mound of rubble: a frustum-ish box, dark and dusty.
    const rc = srgb(0x6e655a);
    w.box(
      corners(x, y, angle, hl * 0.95, hw * 0.95),
      base,
      Math.min(2.5, height * 0.25),
      rc,
      dim(rc, 1.1),
      hi,
    );
    return true;
  }
  if (ruin === Ruin.Damaged) {
    wall = dim(wall, 0.35);
    roofColor = dim(roofColor, 0.25);
    height *= 0.85;
    rise *= 0.3;
  }
  const windows = WINDOWS.has(kind) ? 1 : 0;
  // Plinth band (below the floor) in a darker shade, then the walls; where a box on level ground
  // has no band, its walls reach the plinth's depth themselves (WP-2.98a), no triangle more.
  const band = floor > 0.3 || lod === Lod.Kit;
  if (band) w.box(cs, base, 0, dim(wall, 0.72), dim(wall, 0.72), hi, 0, hash, false);
  const flatTop = roof === Roof.Flat || rise <= 0.05;
  w.material = mats.wall;
  // The soft forms' gradient (WP-2.55b, D-380): walls and gables lighten toward the eaves and
  // the ridge, a roof toward its ridge.
  w.gradeRise = [0, height + (flatTop ? 0 : rise)];
  w.box(cs, band ? 0 : base, height, wall, roofColor, hi, windows, hash, flatTop, mats.roof);
  if (!flatTop) {
    // Pitched roofs over eaves: ridge along the length axis.
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const L = hl + EAVE;
    const W = hw + EAVE;
    const P = (u: number, v: number, z: number): [number, number, number] => [
      x + u * c - v * s,
      y + u * s + v * c,
      z,
    ];
    const top = height + rise;
    const eave = height - EAVE * (rise / Math.max(hw, 0.1));
    const roofRise: [number, number] = [roof === Roof.Shed ? height : eave, top];
    const wallRise: [number, number] = [0, top];
    // The roof's slopes in its material, the gables in the wall's.
    if (roof === Roof.Gable) {
      w.material = mats.roof;
      w.gradeRise = roofRise;
      w.quad(P(-L, -W, eave), P(L, -W, eave), P(L, 0, top), P(-L, 0, top), roofColor, hi);
      w.quad(P(L, W, eave), P(-L, W, eave), P(-L, 0, top), P(L, 0, top), roofColor, hi);
      w.material = mats.wall;
      w.gradeRise = wallRise;
      w.tri(P(-hl, -hw, height), P(-hl, 0, top), P(-hl, hw, height), wall, hi);
      w.tri(P(hl, hw, height), P(hl, 0, top), P(hl, -hw, height), wall, hi);
    } else if (roof === Roof.Hip) {
      const r = Math.max(0, L - W);
      w.material = mats.roof;
      w.gradeRise = roofRise;
      w.quad(P(-L, -W, eave), P(L, -W, eave), P(r, 0, top), P(-r, 0, top), roofColor, hi);
      w.quad(P(L, W, eave), P(-L, W, eave), P(-r, 0, top), P(r, 0, top), roofColor, hi);
      w.tri(P(L, -W, eave), P(L, W, eave), P(r, 0, top), dim(roofColor, 0.92), hi);
      w.tri(P(-L, W, eave), P(-L, -W, eave), P(-r, 0, top), dim(roofColor, 0.92), hi);
    } else {
      // Shed: one slope from the front (low) to the back (high).
      w.material = mats.roof;
      w.gradeRise = roofRise;
      w.quad(P(-L, -W, height), P(L, -W, height), P(L, W, top), P(-L, W, top), roofColor, hi);
      w.material = mats.wall;
      w.gradeRise = wallRise;
      w.tri(P(-hl, -hw, height), P(-hl, hw, top), P(-hl, hw, height), wall, hi);
      w.tri(P(hl, hw, height), P(hl, hw, top), P(hl, -hw, height), wall, hi);
      w.quad(P(-hl, hw, height), P(hl, hw, height), P(hl, hw, top), P(-hl, hw, top), wall, hi);
    }
  }
  w.gradeRise = null;
  if (lod === Lod.Kit) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    w.material = MATERIAL.stone;
    if (extras & Extra.Chimney && !flatTop) {
      // Chunky chimney (slightly oversized) near one gable end.
      const cx = x + hl * 0.55 * c - hw * 0.25 * s;
      const cy = y + hl * 0.55 * s + hw * 0.25 * c;
      const chim = srgb(0x8a5a48);
      w.box(
        corners(cx, cy, angle, 0.55, 0.55),
        height,
        height + rise + 1.4,
        chim,
        dim(chim, 0.6),
        hi,
      );
    }
    if (extras & Extra.Cistern && flatTop) {
      const tank = srgb(0x7a6a58);
      w.box(
        corners(x - hl * 0.4 * c, y - hl * 0.4 * s, angle + 0.6, 1.4, 1.4),
        height,
        height + 3.2,
        tank,
        dim(tank, 0.8),
        hi,
      );
    }
  }
  return true;
}

/** The settlement kit's model for each standalone landmark kind (WP-2.4d), at its size. */
const LANDMARK_MODELS: Partial<Record<LandmarkKind, { id: string; size: number }>> = {
  [LandmarkKind.Keep]: { id: 'keep', size: 9.5 },
  [LandmarkKind.Tower]: { id: 'watchtower', size: 3.7 },
  [LandmarkKind.Monument]: { id: 'monument', size: 2.5 },
  [LandmarkKind.Well]: { id: 'well', size: 1.4 },
  [LandmarkKind.Market]: { id: 'market-stalls', size: 6 },
  [LandmarkKind.Windmill]: { id: 'windmill', size: 4.4 },
  [LandmarkKind.Kiln]: { id: 'kiln', size: 4.6 },
  [LandmarkKind.Crane]: { id: 'crane', size: 4 },
};

const builtModels = new Map<string, BuiltModel>();
function kitModel(id: string): BuiltModel {
  let m = builtModels.get(id);
  if (!m) builtModels.set(id, (m = buildModel(modelSpec(id), { noAo: true })));
  return m;
}

const footReach = new Map<string, number>();
/**
 * How far (m, model units) a kit model's foot reaches from its origin: its vertices within 5 cm
 * of its lowest (WP-2.98a). A model's `size` is its body's, and a square tower's corners, a
 * gatehouse's flanking towers or a keep's turret stand past it.
 */
function modelFoot(id: string): number {
  let r = footReach.get(id);
  if (r === undefined) {
    const p = kitModel(id).position;
    let y0 = Infinity;
    for (let i = 1; i < p.length; i += 3) y0 = Math.min(y0, p[i]!);
    r = 0;
    for (let i = 0; i < p.length; i += 3)
      if (p[i + 1]! < y0 + 0.05) r = Math.max(r, Math.hypot(p[i]!, p[i + 2]!));
    footReach.set(id, r);
  }
  return r;
}

/**
 * Writes a kit model (model frame: +x forward, +y up, +z right) at local (x, y), its
 * forward along `angle`, scaled by `scale`; the vertices at its foot sink `sink` m so it
 * meets sloping ground. `dropBottoms` leaves out the faces that look straight down.
 */
export function writeModel(
  w: GeometryWriter,
  m: BuiltModel,
  x: number,
  y: number,
  angle: number,
  scale: number,
  ground: number,
  sink: number,
  dropBottoms = false,
): void {
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  // Right of forward, seen from above: x→forward, y→up, z→right keeps the handedness.
  const rx = fy;
  const ry = -fx;
  const p = m.position;
  const c = m.color;
  const v = (i: number): [number, number, number] => {
    const mx = p[i]! * scale;
    const my = p[i + 1]!;
    const mz = p[i + 2]! * scale;
    return [x + mx * fx + mz * rx, y + mx * fy + mz * ry, my * scale - (my < 0.05 ? sink : 0)];
  };
  const sn: number[] = new Array<number>(9);
  const gr: number[] = new Array<number>(3);
  for (let t = 0; t < m.triangles; t++) {
    const o = t * 9;
    // Faces that look straight down stand on or under the ground: left out where asked.
    if (dropBottoms && modelNormalY(p, o) < -0.99) continue;
    w.material = m.material[t]!;
    // The soft forms (WP-2.55b): the model's smooth normals turned as its positions are, and
    // its gradient.
    for (let k = 0; k < 3; k++) {
      const q = (t * 3 + k) * 4;
      const nx = m.soft[q]!;
      const nz = m.soft[q + 2]!;
      sn[k * 3] = nx * fx + nz * rx;
      sn[k * 3 + 1] = nx * fy + nz * ry;
      sn[k * 3 + 2] = m.soft[q + 1]!;
    }
    modelGrades(m, t, gr);
    w.softNormals = sn;
    w.grades = gr;
    w.tri(v(o), v(o + 3), v(o + 6), [c[o]!, c[o + 1]!, c[o + 2]!], ground);
  }
  w.softNormals = null;
  w.grades = null;
}

/**
 * A kit model's gradient factors at triangle `t`'s vertices (WP-2.55b): its soft color over its
 * flat color, the same in each channel where the part takes one color (the city's kit has no
 * patch schemes).
 */
function modelGrades(m: BuiltModel, t: number, out: number[]): void {
  for (let k = 0; k < 3; k++) {
    const i = (t * 3 + k) * 3;
    const flat = m.color[i]! + m.color[i + 1]! + m.color[i + 2]!;
    const soft = m.tint[i]! + m.tint[i + 1]! + m.tint[i + 2]!;
    out[k] = flat > 1e-6 ? soft / flat : 1;
  }
}

/** The wall kit (WP-2.39): spec ids and the sizes the specs are drawn at (m). */
const WALL_KIT = {
  curtain: 'wall-curtain',
  curtainFar: 'wall-curtain-lod',
  /** A bay's length, height to the wall walk and thickness in the curtain specs. */
  bay: [7, 8, 2.4] as const,
  /** Bay lengths by level (m): kit, boxes, prisms. */
  bayAt: [0, 30, 14, 7] as const,
  towers: [
    { near: 'wall-tower', far: 'wall-tower-lod', size: 4.2 },
    { near: 'wall-tower-square', far: 'wall-tower-square-lod', size: 4.0 },
  ],
  gates: ['wall-gatehouse', 'wall-gatehouse-square'],
  /** A gatehouse spec's half length along the wall (m). */
  gateHalf: 7,
};

/**
 * One section of a town's wall (WP-2.39): its center line cut into bays of the level's
 * length, each the curtain spec stretched to the bay and sheared between the ground at its
 * ends, its foot sunk to the lowest ground under it. Bays meeting along a straight run leave
 * out their touching ends; at a bend both run on to close the outer corner. False until the
 * ground under it is loaded.
 */
export function writeWallSection(
  w: GeometryWriter,
  wall: TownWall,
  si: number,
  lod: Lod,
  ground: GroundAt,
): boolean {
  const p = wall.sections[si]!.points;
  const m = kitModel(lod === Lod.Kit ? WALL_KIT.curtain : WALL_KIT.curtainFar);
  const [B, H, T] = WALL_KIT.bay;
  const sy = wall.height / H;
  const sz = wall.thickness / T;
  const half = wall.thickness / 2;
  const n = p.length / 2;
  const grades: number[] = [1, 1, 1];
  for (let i = 0; i + 1 < n; i++) {
    const ax = p[i * 2]!;
    const ay = p[i * 2 + 1]!;
    const bx = p[i * 2 + 2]!;
    const by = p[i * 2 + 3]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.2) continue;
    const fx = (bx - ax) / L;
    const fy = (by - ay) / L;
    // Outward, the model's +z: right of the wall's direction.
    const rx = fy;
    const ry = -fx;
    // At a bend inside the section, each side runs on to close the outer corner.
    const turn = (k: number) => {
      if (k <= 0 || k >= n - 1) return 0;
      const a0 = Math.atan2(p[k * 2 + 1]! - p[k * 2 - 1]!, p[k * 2]! - p[k * 2 - 2]!);
      const a1 = Math.atan2(p[k * 2 + 3]! - p[k * 2 + 1]!, p[k * 2 + 2]! - p[k * 2]!);
      let d = Math.abs(a1 - a0) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return Math.min(2.5, half * Math.tan(d / 2) + 0.05);
    };
    const e0 = turn(i);
    const e1 = turn(i + 1);
    const bays = Math.max(1, Math.round(L / WALL_KIT.bayAt[lod]!));
    const lo = -e0;
    const span = L + e0 + e1;
    // Ground along the center line at each bay's ends.
    const gs: number[] = [];
    for (let k = 0; k <= bays; k++) {
      const t = lo + (span * k) / bays;
      const g = ground(ax + fx * t, ay + fy * t);
      if (g === null) return false;
      gs.push(g);
    }
    for (let k = 0; k < bays; k++) {
      const t0 = lo + (span * k) / bays;
      const t1 = lo + (span * (k + 1)) / bays;
      const g0 = gs[k]!;
      const g1 = gs[k + 1]!;
      // The deepest the ground falls under the sheared foot: along the middle and both faces
      // every FOOT_STEP m (WP-2.98a; the middle and the faces' ends before).
      let dip = 0;
      const steps = Math.max(2, Math.ceil((t1 - t0) / FOOT_STEP));
      for (let j = 0; j <= steps; j++) {
        const u = t0 + ((t1 - t0) * j) / steps;
        for (const v of [0, half, -half]) {
          const g = ground(ax + fx * u + rx * v, ay + fy * u + ry * v);
          if (g === null) return false;
          const line = g0 + ((g1 - g0) * (u - t0)) / Math.max(1e-6, t1 - t0);
          dip = Math.max(dip, line - g);
        }
      }
      const sink = dip + PLINTH[lod]!;
      const len = t1 - t0;
      const cullStart = k > 0;
      const cullEnd = k < bays - 1;
      const pos = m.position;
      const col = m.color;
      const v = (o: number): [number, number, number] => {
        const u = (pos[o]! + B / 2) / B;
        const my = pos[o + 1]!;
        const mz = pos[o + 2]! * sz;
        const along = t0 + u * len;
        const rise = (g1 - g0) * u + my * sy - (my < 0.05 ? sink : 0);
        return [ax + fx * along + rx * mz, ay + fy * along + ry * mz, rise];
      };
      for (let tr = 0; tr < m.triangles; tr++) {
        const o = tr * 9;
        // Faces down (the bottoms) never show; nor do the ends where two bays meet.
        const ny = modelNormalY(pos, o);
        if (ny < -0.99) continue;
        const xs = [pos[o]!, pos[o + 3]!, pos[o + 6]!];
        if (xs.every((x) => x <= -B / 2 + 1e-3) && cullStart) continue;
        if (xs.every((x) => x >= B / 2 - 1e-3) && cullEnd) continue;
        w.material = m.material[tr]!;
        // The soft forms (WP-2.55b): the curtain's gradient; its faces are planes, sheared
        // along the ground, and keep their own normals.
        modelGrades(m, tr, grades);
        w.grades = grades;
        w.tri(v(o), v(o + 3), v(o + 6), [col[o]!, col[o + 1]!, col[o + 2]!], g0);
      }
    }
  }
  w.grades = null;
  return true;
}

/** The y component of a model triangle's unit normal (its first vertex at `o`). */
function modelNormalY(p: Float32Array, o: number): number {
  const ux = p[o + 3]! - p[o]!;
  const uy = p[o + 4]! - p[o + 1]!;
  const uz = p[o + 5]! - p[o + 2]!;
  const vx = p[o + 6]! - p[o]!;
  const vy = p[o + 7]! - p[o + 1]!;
  const vz = p[o + 8]! - p[o + 2]!;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return ny / (Math.hypot(nx, ny, nz) || 1);
}

/**
 * A model's foot over the lowest ground round (x, y) within `r` m, or null until loaded: the
 * center and rings at `r` and half of it, every FOOT_STEP m round the outer one at most
 * (WP-2.98a; eight points at `r` before).
 */
function footGround(ground: GroundAt, x: number, y: number, r: number): [number, number] | null {
  const h0 = ground(x, y);
  if (h0 === null) return null;
  const outer = outlineGround(ground, circle(x, y, r * 1.1));
  const inner = outlineGround(ground, circle(x, y, r * 0.5));
  if (!outer || !inner) return null;
  return [h0, Math.min(h0, outer[0], inner[0])];
}

/** One of a wall's towers (WP-2.39): round or square by the wall's shape, plainer for prisms. */
export function writeWallTower(
  w: GeometryWriter,
  wall: TownWall,
  ti: number,
  lod: Lod,
  ground: GroundAt,
): boolean {
  const t = wall.towers[ti]!;
  const kit = WALL_KIT.towers[wall.shape === TowerShape.Square ? 1 : 0]!;
  const scale = t.size / kit.size;
  const id = lod === Lod.Prism ? kit.far : kit.near;
  const g = footGround(ground, t.x, t.y, Math.max(t.size, modelFoot(id) * scale));
  if (!g) return false;
  const [h0, lo] = g;
  const m = kitModel(id);
  writeModel(w, m, t.x, t.y, t.angle, scale, h0, h0 - lo + PLINTH[lod]!, true);
  return true;
}

/** One of a wall's gatehouses (WP-2.39), its passage along the street, at every level. */
export function writeWallGate(
  w: GeometryWriter,
  wall: TownWall,
  gi: number,
  lod: Lod,
  ground: GroundAt,
): boolean {
  const gate = wall.gates[gi]!;
  const scale = gate.halfLength / WALL_KIT.gateHalf;
  const id = WALL_KIT.gates[wall.shape === TowerShape.Square ? 1 : 0]!;
  const g = footGround(ground, gate.x, gate.y, Math.max(gate.halfLength, modelFoot(id) * scale));
  if (!g) return false;
  const [h0, lo] = g;
  writeModel(w, kitModel(id), gate.x, gate.y, gate.angle, scale, h0, h0 - lo + PLINTH[lod]!, true);
  return true;
}

/** The landmark structures that stand on their own: the kit's models, an arena's oval, a temple's tower. */
export function writeLandmark(
  w: GeometryWriter,
  plan: PackedPlan,
  li: number,
  lod: Lod,
  ground: GroundAt,
): boolean {
  w.material = MATERIAL.stone;
  const l = plan.landmarks[li]!;
  const h0 = ground(l.x, l.y);
  if (h0 === null) return false;
  const kit = LANDMARK_MODELS[l.kind];
  if (kit) {
    // Its foot over the lowest ground under it, the model scaled to the landmark's size.
    const scale = l.size / kit.size;
    const g = footGround(ground, l.x, l.y, Math.max(l.size, modelFoot(kit.id) * scale));
    if (!g) return false;
    const lo = g[1];
    // Turned by a hash of its place, so a row of kilns or mills does not repeat.
    const angle = ((((l.x * 12.9898 + l.y * 78.233) % 1) + 1) % 1) * 2 * Math.PI;
    writeModel(w, kitModel(kit.id), l.x, l.y, angle, scale, h0, h0 - lo + PLINTH[lod]!);
    return true;
  }
  switch (l.kind) {
    case LandmarkKind.Arena: {
      // An oval of stands round its green: an outer wall, an inner rim, stepped tiers.
      const a = l.angle ?? 0;
      const hl = l.size;
      const hw = l.width ?? l.size * 0.7;
      const sides = lod === Lod.Kit ? 20 : 14;
      const stone = srgb(0xb8ad98);
      const seat = srgb(0x9c9280);
      const ring = (k: number, s: number): [number, number] => {
        const t = (k / sides) * 2 * Math.PI;
        const u = Math.cos(t) * hl * s;
        const v = Math.sin(t) * hw * s;
        return [l.x + u * Math.cos(a) - v * Math.sin(a), l.y + u * Math.sin(a) + v * Math.cos(a)];
      };
      const top = l.height;
      // The stands' foot under the lowest ground round the oval and its rim (WP-2.98a: the
      // center's ground before, so on a slope the downhill side stood in the air).
      const outline: number[] = [];
      for (let k = 0; k < sides; k++) outline.push(...ring(k, 1));
      const rim: number[] = [];
      for (let k = 0; k < sides; k++) rim.push(...ring(k, 0.72));
      const go = outlineGround(ground, outline);
      const gr = outlineGround(ground, rim);
      if (!go || !gr) return false;
      const foot = Math.min(0, go[0] - h0, gr[0] - h0) - PLINTH[lod]!;
      for (let k = 0; k < sides; k++) {
        const [ax, ay] = ring(k, 1);
        const [bx, by] = ring(k + 1, 1);
        const [cx, cy] = ring(k + 1, 0.72);
        const [dx, dy] = ring(k, 0.72);
        // Outer wall, the stands sloping in to the rim, and the rim's inner face.
        w.quad([bx, by, foot], [ax, ay, foot], [ax, ay, top], [bx, by, top], stone, h0, [
          [0, 0, 1, 0.3],
          [1, 0, 1, 0.3],
          [1, top, 1, 0.3],
          [0, top, 1, 0.3],
        ]);
        w.quad([ax, ay, top], [dx, dy, 2.5], [cx, cy, 2.5], [bx, by, top], seat, h0);
        w.quad([dx, dy, foot], [cx, cy, foot], [cx, cy, 2.5], [dx, dy, 2.5], stone, h0);
      }
      return true;
    }
    case LandmarkKind.Temple:
    case LandmarkKind.GreatTemple:
    case LandmarkKind.Hall: {
      // The tower beside the landmark's building.
      if (l.building < 0) return true;
      const o = l.building * BUILDING_FIELDS;
      const b = plan.buildings;
      const a = b[o + 2]!;
      const tx = b[o]! + Math.cos(a) * (b[o + 3]! - 3);
      const ty = b[o + 1]! + Math.sin(a) * (b[o + 3]! - 3);
      const th =
        l.kind === LandmarkKind.GreatTemple
          ? l.height * 2.4
          : l.kind === LandmarkKind.Temple
            ? l.height * 2
            : l.height * 1.6;
      const ts = l.kind === LandmarkKind.GreatTemple ? 5 : 3.5;
      const hb = ground(tx, ty);
      if (hb === null) return false;
      // Its foot under the lowest ground round it (WP-2.98a: its center's before).
      const tc = corners(tx, ty, a, ts, ts);
      const tg = outlineGround(ground, tc);
      if (!tg) return false;
      const stone = srgb(0xd0c6b2);
      w.box(tc, Math.min(0, tg[0] - hb) - PLINTH[lod]!, th, stone, stone, hb, 1, 0.5);
      // A spire over a temple's tower, a lantern roof over a hall's.
      const roof = srgb(l.kind === LandmarkKind.Hall ? 0x6e7275 : 0x5e6a62);
      const cs = corners(tx, ty, a, ts * 1.1, ts * 1.1);
      const peak: [number, number, number] = [
        tx,
        ty,
        th + ts * (l.kind === LandmarkKind.Hall ? 1.4 : 3),
      ];
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        w.tri([cs[k * 2]!, cs[k * 2 + 1]!, th], [cs[j * 2]!, cs[j * 2 + 1]!, th], peak, roof, hb);
      }
      return true;
    }
    default:
      return true;
  }
}

/**
 * Block prisms (5–15 km) for blocks whose center lies in a chunk: the polygon simplified
 * to 8 m, at the mean building height times how much of the block is built.
 */
export function writePrisms(
  w: GeometryWriter,
  plan: PackedPlan,
  blocks: number[],
  coverage: Float32Array,
  ground: GroundAt,
): boolean {
  w.material = MATERIAL.none;
  const { blockPoints: bp, blockOffsets: bo, blockInfo: bi } = plan;
  for (const b of blocks) {
    const h = bi[b * 4 + 2]!;
    if (h <= 0) continue;
    const poly = simplify(Array.from(bp.subarray(bo[b]!, bo[b + 1]!)), 8);
    if (poly.length < 6) continue;
    // Heights follow the ground at each corner, so a prism on a slope steps with it
    // instead of standing as a flat table over its low side.
    const gs: number[] = [];
    for (let i = 0; i < poly.length; i += 2) {
      const g = ground(poly[i]!, poly[i + 1]!);
      if (g === null) return false;
      gs.push(g);
    }
    const built = Math.min(1, 2 * coverage[b]!);
    const top = h * built;
    if (top < 1) continue;
    const d = bi[b * 4]!;
    const c = srgb(
      d === District.Crafts || d === District.Waterfront || d === District.Civic
        ? 0x8e8a82
        : 0x9a6a58,
    );
    const wall = dim(c, 0.9);
    const ref = gs[0]!;
    const n = poly.length / 2;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = poly[i * 2]!;
      const ay = poly[i * 2 + 1]!;
      const bx = poly[j * 2]!;
      const by = poly[j * 2 + 1]!;
      const ga = gs[i]! - ref;
      const gb = gs[j]! - ref;
      const len = Math.hypot(bx - ax, by - ay);
      // Windows: far away their mean glow at night (the wall shader).
      const hash = b / 997;
      w.quad(
        [ax, ay, ga - PLINTH[Lod.Prism]!],
        [bx, by, gb - PLINTH[Lod.Prism]!],
        [bx, by, gb + top],
        [ax, ay, ga + top],
        wall,
        ref,
        [
          [along, -PLINTH[Lod.Prism]!, 1, hash],
          [along + len, -PLINTH[Lod.Prism]!, 1, hash],
          [along + len, top, 1, hash],
          [along, top, 1, hash],
        ],
      );
      along += len;
    }
    for (let i = 1; i + 1 < n; i++) {
      // Flag 2: a far roof that carries the block's mean light at night.
      const roof: [number, number, number, number] = [0, 0, 2, b / 997];
      w.tri(
        [poly[0]!, poly[1]!, gs[0]! - ref + top],
        [poly[i * 2]!, poly[i * 2 + 1]!, gs[i]! - ref + top],
        [poly[i * 2 + 2]!, poly[i * 2 + 3]!, gs[i + 1]! - ref + top],
        c,
        ref,
        [roof, roof, roof],
      );
    }
  }
  return true;
}

/**
 * Writes `g` over the triangles [start, start + count) of a built geometry, filling any
 * left over with degenerate triangles: a ruin state changes one
 * building's vertices in place. False if `g` has more triangles than the range.
 */
export function patchRange(
  target: CityGeometry,
  start: number,
  count: number,
  g: CityGeometry,
): boolean {
  if (g.triangles > count) return false;
  const v0 = start * 3;
  const nv = count * 3;
  const gv = g.triangles * 3;
  const put = (dst: Float32Array, src: Float32Array, k: number) => {
    dst.set(src.subarray(0, gv * k), v0 * k);
    dst.fill(0, (v0 + gv) * k, (v0 + nv) * k);
  };
  put(target.position, g.position, 3);
  put(target.normal, g.normal, 3);
  put(target.color, g.color, 3);
  put(target.ground, g.ground, 1);
  put(target.wall, g.wall, 4);
  put(target.paint, g.paint, 3);
  put(target.soft, g.soft, 4);
  return true;
}
