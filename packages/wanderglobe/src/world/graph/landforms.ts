/**
 * Landform stamps (WP-2.63, P-039 section 3, D-311): small landforms as discrete objects with a
 * kind, a position, a size, an orientation and a variant, placed by a seeded point process per
 * kind and gated by the ground's own properties, drawn into the tiles by the tile kernel
 * (`src/world/gpu/landformStamps.ts`, the WGSL of what this module computes on the CPU) and
 * enumerable here, without tiles, as the world graph's records (Rule 9).
 *
 * - **Lattices.** Each kind has a lattice in integer face coordinates: every global cell is cut
 *   into `sub` × `sub` lattice cells of about the kind's spacing. A lattice cell's integer hash
 *   (the stream `landform-stamps`, forked per kind, salts the hash) gives one candidate: a
 *   position in 1/65536 of the cell, a rank, and the variates its size, shape and orientation
 *   come from.
 * - **Gates.** A candidate becomes a stamp when its rank is under the kind's density times the
 *   gate at its global cell times its group's intensity there. The gates are bytes per global
 *   cell (`buildStampGates`): the glaciation, the rock's hardness, the aridity and the crest age,
 *   blurred over kilometers as the landform masks are, the layered rock, the ice's flow, and
 *   flags for water, the shore, settlements, steep ground, mountainsides and the ice sheet of
 *   today. Drumlins, kames and kettles stand on soft unlayered rock the ice left (tundra and
 *   taiga included, the ice sheet itself not), knolls on hard old rock off the layered beds or
 *   on any hard rock the ice scoured. The CPU builds them and the GPU reads the
 *   same bytes, and the decision is integer arithmetic throughout, so the two agree on every
 *   stamp bit for bit.
 * - **Groups.** Drumlins, kettles and kames belong to glacial swarms (a lattice of about 6 km,
 *   each swarm a disk of 3.5 to 6 km, whole over its inner half and falling to its rim); a swarm is a drumlin
 *   swarm or a kame-and-kettle field, and draws its own axis, fan, density, grain and shape.
 *   Knolls gather in clusters (a lattice of a global cell). A district lattice of about 18 km
 *   sets which kind of swarm leads and how many swarms and clusters there are. Two drumlin
 *   fields on the same till differ in grain and shape (P-039, Variation).
 * - **Profiles.** A drumlin is a whaleback, blunt up-ice and tapering down-ice; knolls and kames
 *   are domes, elliptic in plan; a kettle is a bowl with a flat pond in it, its banks cut into
 *   higher ground and built up over lower ground as a corridor's banks are (`kettleGround`).
 * - **Kinds here.** Drumlins and knolls (moved from the hill country, smaller and many more),
 *   kettle ponds with their water and the kames among them. Hummocks (20 to 80 m, below the
 *   level-6 data's reach), eskers and moraine ridges follow in a later package.
 *
 * Stamps of 3 m of prominence or more are records (`LandformRecord`, `landformsNear`): kind,
 * position, size, orientation, the swarm they belong to and a kettle's water level. The records
 * carry the stamp's own height; the tile kernel calms it on floodplains and 250 m past them, in
 * lakes, in the last cell before the sea, in the settlements' folds and on uplift of 1.5 to 3 km
 * (D-485), and anchors a kettle's water on the ground it draws at the kettle's center (D-484).
 */
import * as exact from '../../core/exact';
import { CUBE_FACES, directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { CubeGrid } from '../../core/cubeGrid';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import { isLayered, rockOf, Rock } from '../lithology';
import { Province } from '../provinces';

export const LandformKind = { Drumlin: 0, Knoll: 1, Kettle: 2, Kame: 3 } as const;
export type LandformKind = (typeof LandformKind)[keyof typeof LandformKind];
export const LANDFORM_KIND_NAMES = ['drumlin', 'knoll', 'kettle pond', 'kame'] as const;

/** The kinds' lattices and sizes (m), densities and the groups'. */
export const LANDFORM_STAMPS = {
  /** Target lattice spacing per kind (m): drumlin, knoll, kettle, kame. */
  spacing: [300, 250, 380, 250],
  /** Lattice cells looked up round a sample per kind (1: 3 × 3, 2: 5 × 5). */
  reach: [2, 1, 1, 1],
  /** Share of lattice cells holding a stamp where the gate and the group are full. */
  density: [0.92, 0.8, 0.6, 0.42],
  /** Glacial swarms' lattice, knolls' clusters' and the districts' (m). */
  swarm: 6000,
  cluster: 1500,
  district: 18_000,
  /** Districts: the share of glacial swarms that are drumlin swarms, and of swarms present. */
  drumlinShare: [0.35, 0.85] as [number, number],
  swarmShare: [0.75, 1] as [number, number],
  clusterShare: [0.35, 0.9] as [number, number],
  /** The steepest flank (m/m) per kind on its soft or hard ground. */
  flank: [0.4, 0.7, 0.45, 0.42],
  /** One stamp in fifty is large for its kind (P-039, Variation). */
  large: 1311,
  /** A kettle: its banks' slope above its water and the run of its fill, flat rim (m), reach (m). */
  kettleCut: 0.45,
  kettleFill: 3,
  kettleRim: 75,
  kettleReach: 230,
  /** Height of a kettle's rim over its water (m). */
  kettleFreeboard: 0.3,
  /** The kernel's calm at which a kettle holds its pond (its floor kept under the water). */
  kettleCalm: 0.75,
  /** Least prominence of a record (m). */
  recordProminence: 3,
};

// Gate bytes: word 0 glaciation, hardness, aridity, crest age; word 1 layered rock, flow angle,
// flags, the kinds that may stand within a cell.
export const GATE_WET = 1;
export const GATE_SETTLED = 2;
export const GATE_STEEP = 4;
/** The cell itself is sea or lake: no stamp stands there. */
export const GATE_WATER = 8;
/**
 * Within the skerry coasts' reach of the sea (the sea proximity the tiles flatten glaciated
 * shores by, `landformMasks.ts`): no kettle, for the shore's shelf would let its pond out.
 */
export const GATE_SHORE = 16;
/**
 * Under an ice sheet today (the biome): no stamp stands on the ice. The glaciation's own byte
 * cannot tell the ice sheet from the tundra the ice left, which both stand at 1.
 */
export const GATE_ICE = 32;
/**
 * Mountainsides (a fall of more than 10% to a neighbor cell): no drumlin, kame or kettle, which
 * belong to the lowland the ice spread over and would push a steep slope past 45°.
 */
export const GATE_RUGGED = 64;
/**
 * Ground no ice sheet melted from (set only with `StampGateInput.iceSheetKettles`, the water
 * stage's): no kettle and no kame, whatever the climate's own ice.
 */
export const GATE_NO_KETTLE = 128;
/** Cells from the sea within which `GATE_SHORE` holds. */
const SHORE_CELLS = 5;

/** What the gates are built from: the global maps the tile synthesizer is given. */
export interface StampGateInput {
  n: number;
  radius: number;
  biome: Uint8Array;
  height: Float32Array;
  treeline: Float32Array;
  lakeDepth: Float32Array;
  lithology?: Uint8Array;
  province?: Uint8Array;
  /** Villages, towns and cities (unit direction, built-up radius m), as `tileSettlements` gives. */
  settlements?: readonly { dir: readonly [number, number, number]; radius: number }[];
  /**
   * Keeps kettles and kames to the glaciated lowlands in a cold climate (`GATE_NO_KETTLE`): a
   * kettle is where a block of a melting ice sheet lay, so a cold volcanic arc has none, nor a
   * range's own snow, nor ground that is warm today.
   */
  iceSheetKettles?: boolean;
}

/** Glaciation per biome and below the tree line, as the landform masks have it. */
const ICE: Record<number, number> = {
  [Biome.IceSheet]: 1,
  [Biome.Alpine]: 1,
  [Biome.Tundra]: 1,
  [Biome.Taiga]: 0.85,
};
const ARID: Record<number, number> = {
  [Biome.HotDesert]: 1,
  [Biome.ColdDesert]: 1,
  [Biome.RockyDesert]: 1,
  [Biome.RedRockDesert]: 1,
  [Biome.FogDesert]: 1,
  [Biome.Shrubland]: 0.75,
  [Biome.Savanna]: 0.25,
  [Biome.TemperateGrassland]: 0.2,
};
const HARD: Record<number, number> = {
  [Rock.None]: 0.5,
  [Rock.Granite]: 1,
  [Rock.Schist]: 0.8,
  [Rock.Sandstone]: 0.85,
  [Rock.Shale]: 0.2,
  [Rock.Limestone]: 0.6,
  [Rock.Basalt]: 0.85,
  [Rock.Ash]: 0.3,
  [Rock.Loess]: 0.15,
  [Rock.Till]: 0.1,
};
const AGE: Record<number, number> = {
  [Province.None]: 0.5,
  [Province.YoungCollision]: 0,
  [Province.HighPlateau]: 0.5,
  [Province.OldMountains]: 1,
  [Province.Shield]: 1,
  [Province.BasinAndRange]: 0,
  [Province.Rift]: 0,
  [Province.VolcanicArc]: 0,
  [Province.Hotspot]: 0,
  [Province.SedimentaryBasin]: 0.5,
  [Province.KarstPlatform]: 0.5,
  [Province.SoftSediment]: 0.5,
  [Province.GlaciatedLowland]: 1,
};

/** The cold climates an ice sheet's lowland keeps its kettles in, and the rocks that never do. */
const KETTLE_BIOMES: ReadonlySet<number> = new Set([
  Biome.Tundra,
  Biome.Taiga,
  Biome.Moorland,
  Biome.Wetland,
  Biome.TemperateGrassland,
  Biome.TemperateForest,
]);
const VOLCANIC_ROCK: ReadonlySet<number> = new Set([Rock.Basalt, Rock.Ash]);

const grids = new Map<number, CubeGrid>();
function cubeGrid(n: number): CubeGrid {
  let g = grids.get(n);
  if (!g) grids.set(n, (g = new CubeGrid(n)));
  return g;
}

/** The kernel's `pcg3` hash on three u32. */
export function stampHash(a: number, b: number, c: number): [number, number, number] {
  let x = (Math.imul(a, 1664525) + 1013904223) >>> 0;
  let y = (Math.imul(b, 1664525) + 1013904223) >>> 0;
  let z = (Math.imul(c, 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  y = (y ^ (y >>> 16)) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  return [x, y, z];
}

/** Integer ramp of a byte from `lo` to `hi` (bytes), 0..32767. */
export function ramp15(x: number, lo: number, hi: number): number {
  if (x <= lo) return 0;
  if (x >= hi) return 32767;
  return Math.floor(((x - lo) * 32767) / (hi - lo));
}
const mul15 = (a: number, b: number) => Math.floor((a * b) / 32768);
const byte = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255);

/**
 * The ground's gates (integer thresholds in bytes), shared with the kernel: each kind's gate at
 * a global cell from its two words, 0..32767.
 */
export const GATE_RAMPS = {
  // Drumlins: glaciated (from 0.3, none on the ice sheet itself, `GATE_ICE`), soft rock, not
  // layered (the layered rock's remap would steepen them past 45°).
  drumlin: {
    ice: [byte(0.3), byte(0.42)],
    soft: [byte(0.3), byte(0.55)],
  },
  // Knolls: hard rock on old ground off the layered rock (shields, old ranges), or any hard
  // ground the ice scoured.
  knoll: {
    hard: [byte(0.55), byte(0.72)],
    age: [byte(0.6), byte(0.88)],
    ice: [byte(0.4), byte(0.6)],
  },
  // Kettles and kames: ground the ice left (from 0.28), soft, not layered, not dry.
  kettle: {
    ice: [byte(0.28), byte(0.38)],
    soft: [byte(0.3), byte(0.55)],
    arid: [byte(0.2), byte(0.35)],
  },
  layered: [byte(0.3), byte(0.6)],
} as const;

/** The gate (0..32767) of `kind` at a cell whose words are `w0`, `w1`, before the groups. */
export function kindGate(kind: number, w0: number, w1: number): number {
  const ice = w0 & 0xff;
  const hard = (w0 >>> 8) & 0xff;
  const arid = (w0 >>> 16) & 0xff;
  const age = (w0 >>> 24) & 0xff;
  const layered = w1 & 0xff;
  const flags = (w1 >>> 16) & 0xff;
  const G = GATE_RAMPS;
  if ((flags & (GATE_WATER | GATE_ICE)) !== 0) return 0;
  const unlayered = 32767 - ramp15(layered, G.layered[0], G.layered[1]);
  // Knolls: old ground off the layered rock, or any ground the ice scoured.
  if (kind === LandformKind.Knoll)
    return mul15(
      ramp15(hard, G.knoll.hard[0], G.knoll.hard[1]),
      Math.max(
        mul15(ramp15(age, G.knoll.age[0], G.knoll.age[1]), unlayered),
        ramp15(ice, G.knoll.ice[0], G.knoll.ice[1]),
      ),
    );
  if ((flags & GATE_RUGGED) !== 0) return 0;
  if (kind === LandformKind.Drumlin) {
    const D = G.drumlin;
    return mul15(
      ramp15(ice, D.ice[0], D.ice[1]),
      mul15(32767 - ramp15(hard, D.soft[0], D.soft[1]), unlayered),
    );
  }
  if ((flags & GATE_NO_KETTLE) !== 0) return 0;
  const K = G.kettle;
  let g = mul15(
    ramp15(ice, K.ice[0], K.ice[1]),
    mul15(32767 - ramp15(hard, K.soft[0], K.soft[1]), unlayered),
  );
  g = mul15(g, 32767 - ramp15(arid, K.arid[0], K.arid[1]));
  // Kettles hold water: none by lakes, rivers' cells, the sea, settlements or on steep ground.
  if (
    kind === LandformKind.Kettle &&
    (flags & (GATE_WET | GATE_SETTLED | GATE_STEEP | GATE_SHORE)) !== 0
  )
    return 0;
  return g;
}

/**
 * The gates per global cell, two words each (see the byte layout above), from the global maps:
 * the glaciation, hardness, aridity and crest age as the landform masks derive them (blurred
 * over kilometers on the CPU here), the ice's flow (toward the equator and down the regional
 * slope, an angle in the cell's east-north frame, 0..255 a turn), and the flags.
 */
export function buildStampGates(input: StampGateInput): Uint32Array {
  const { n, radius: R } = input;
  const grid = cubeGrid(n);
  const count = grid.cellCount;
  const nb = grid.neighbors8;
  const ice = new Float32Array(count);
  const hard = new Float32Array(count);
  const arid = new Float32Array(count);
  const age = new Float32Array(count);
  const layered = new Float32Array(count);
  for (let c = 0; c < count; c++) {
    const b = input.biome[c]!;
    const h = input.height[c]!;
    arid[c] = ARID[b] ?? 0;
    const above = h > 0 ? (h - input.treeline[c]! + 900) / 900 : 0;
    ice[c] = Math.max(ICE[b] ?? 0, Math.min(1, Math.max(0, above)) * (1 - arid[c]!));
    const lith = input.lithology?.[c];
    hard[c] = lith !== undefined ? (HARD[rockOf(lith)] ?? 0.5) : 0.5;
    layered[c] = lith !== undefined ? (isLayered(lith) ? 1 : 0) : 1;
    const prov = input.province?.[c];
    age[c] = prov !== undefined ? (AGE[prov] ?? 0.5) : 0;
  }
  const tmp = new Float32Array(count);
  const spread = (v: Float32Array, decay: number, passes: number) => {
    for (let p = 0; p < passes; p++) {
      for (let c = 0; c < count; c++) {
        let m = v[c]!;
        for (let k = 0; k < 8; k++) {
          const q = nb[c * 8 + k]!;
          if (q >= 0) m = Math.max(m, decay * v[q]!);
        }
        tmp[c] = m;
      }
      v.set(tmp);
    }
  };
  const blur = (v: Float32Array, passes: number) => {
    for (let p = 0; p < passes; p++) {
      for (let c = 0; c < count; c++) {
        let s = 2 * v[c]!;
        let w = 2;
        for (let k = 0; k < 8; k++) {
          const q = nb[c * 8 + k]!;
          if (q >= 0) {
            s += v[q]!;
            w += 1;
          }
        }
        tmp[c] = s / w;
      }
      v.set(tmp);
    }
  };
  spread(ice, 0.97, 8);
  for (const v of [ice, hard, arid, age, layered]) blur(v, 6);
  // The regional ground for the ice's flow: the height blurred over a few cells.
  const smooth = Float32Array.from(input.height, (h) => Math.max(0, h));
  blur(smooth, 3);
  const flags = new Uint8Array(count);
  const centers = grid.centers;
  for (let c = 0; c < count; c++) {
    if (input.biome[c] === Biome.IceSheet) flags[c] |= GATE_ICE;
    if (input.height[c]! <= 0 || input.lakeDepth[c]! > 0) {
      flags[c] |= GATE_WET | GATE_WATER;
      for (let k = 0; k < 8; k++) {
        const q = nb[c * 8 + k]!;
        if (q >= 0) flags[q] |= GATE_WET;
      }
    }
  }
  if (input.iceSheetKettles)
    for (let c = 0; c < count; c++)
      if (
        input.province?.[c] !== Province.GlaciatedLowland ||
        !KETTLE_BIOMES.has(input.biome[c]!) ||
        (input.lithology && VOLCANIC_ROCK.has(rockOf(input.lithology[c]!)))
      )
        flags[c] |= GATE_NO_KETTLE;
  // The shore: within a few cells of the sea, by steps over the neighbors.
  let front: number[] = [];
  const shore = new Uint8Array(count);
  for (let c = 0; c < count; c++)
    if (input.height[c]! <= 0) {
      shore[c] = 1;
      front.push(c);
    }
  for (let pass = 0; pass < SHORE_CELLS; pass++) {
    const next: number[] = [];
    for (const c of front)
      for (let k = 0; k < 8; k++) {
        const q = nb[c * 8 + k]!;
        if (q >= 0 && shore[q] === 0) {
          shore[q] = 1;
          flags[q] |= GATE_SHORE;
          next.push(q);
        }
      }
    front = next;
  }
  // Settlements: their built-up radius, the fold's margin and a kettle's reach.
  const cellM = ((Math.PI / 2) * R) / n;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const dv = new Vec3d();
  for (const s of input.settlements ?? []) {
    const reach = s.radius * 1.6 + 350 + 400;
    dv.set(s.dir[0], s.dir[1], s.dir[2]);
    directionToCubeFace(dv, uv);
    const ci = Math.floor(uv.u * n);
    const cj = Math.floor(uv.v * n);
    const k = Math.ceil(reach / cellM) + 1;
    const cosR = exact.cos((reach + cellM) / R);
    for (let dj = -k; dj <= k; dj++)
      for (let di = -k; di <= k; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const c = (uv.face * n + j) * n + i;
        const dot =
          centers[c * 3]! * s.dir[0] +
          centers[c * 3 + 1]! * s.dir[1] +
          centers[c * 3 + 2]! * s.dir[2];
        if (dot >= cosR) flags[c] |= GATE_SETTLED;
      }
  }
  const out = new Uint32Array(count * 2);
  const e = new Vec3d();
  const no = new Vec3d();
  const d = new Vec3d();
  const t = new Vec3d();
  for (let c = 0; c < count; c++) {
    d.set(centers[c * 3]!, centers[c * 3 + 1]!, centers[c * 3 + 2]!);
    eastNorth(d, e, no);
    // The regional gradient (m/m) by least squares over the four edge neighbors.
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    let bx = 0;
    let by = 0;
    let steep = 0;
    for (let k = 0; k < 4; k++) {
      const q = nb[c * 8 + k]!;
      t.set(centers[q * 3]! - d.x, centers[q * 3 + 1]! - d.y, centers[q * 3 + 2]! - d.z);
      const tx = t.dot(e) * R;
      const ty = t.dot(no) * R;
      const dh = smooth[q]! - smooth[c]!;
      sxx += tx * tx;
      sxy += tx * ty;
      syy += ty * ty;
      bx += tx * dh;
      by += ty * dh;
      const raw = Math.abs(input.height[q]! - input.height[c]!) / exact.hypot(tx, ty);
      steep = Math.max(steep, raw);
    }
    const det = sxx * syy - sxy * sxy || 1;
    const gx = (syy * bx - sxy * by) / det;
    const gy = (sxx * by - sxy * bx) / det;
    const gl = exact.hypot(gx, gy);
    // Toward the equator, and downhill where the ground falls.
    const eq = d.y >= 0 ? -1 : 1;
    const down = 0.6 * Math.min(1, Math.max(0, (gl - 0.002) / 0.008));
    const fx = -(gl > 1e-9 ? gx / gl : 0) * down;
    const fy = eq - (gl > 1e-9 ? gy / gl : 0) * down;
    const angle = exact.atan2(fy, fx);
    const a8 = Math.round((angle / (2 * Math.PI)) * 256) & 0xff;
    if (steep > 0.03) flags[c] |= GATE_STEEP;
    if (steep > 0.1) flags[c] |= GATE_RUGGED;
    out[c * 2] =
      byte(ice[c]!) | (byte(hard[c]!) << 8) | (byte(arid[c]!) << 16) | (byte(age[c]!) << 24);
    out[c * 2 + 1] = (byte(layered[c]!) | (a8 << 8) | (flags[c]! << 16)) >>> 0;
  }
  // The kinds that may stand at a cell: any whose gate holds there or in a neighbor.
  const may = new Uint8Array(count);
  for (let c = 0; c < count; c++) {
    let bits = 0;
    for (let k = 0; k < 4; k++) if (kindGate(k, out[c * 2]!, out[c * 2 + 1]!) > 0) bits |= 1 << k;
    may[c] = bits;
  }
  for (let c = 0; c < count; c++) {
    let bits = may[c]!;
    for (let k = 0; k < 8; k++) {
      const q = nb[c * 8 + k]!;
      if (q >= 0) bits |= may[q]!;
    }
    out[c * 2 + 1] = (out[c * 2 + 1]! | (bits << 24)) >>> 0;
  }
  return out;
}

/** The local frame at unit direction d: east and north (as the kernel's e0 and n0). */
export function eastNorth(d: Readonly<Vec3d>, east: Vec3d, north: Vec3d): void {
  // cross((0,1,0), d) + (1e-7, 0, 0), as the kernel nudges it at the poles.
  east.set(d.z + 1e-7, 0, -d.x);
  east.normalize();
  north.set(d.y * east.z - d.z * east.y, d.z * east.x - d.x * east.z, d.x * east.y - d.y * east.x);
}

/** The lattices and salts of a world: grid size, radius and the stream's salts. */
export interface StampLayout {
  n: number;
  radius: number;
  /** Lattice cells per global cell edge, per kind. */
  sub: number[];
  reach: number[];
  /** The kinds' densities (0..32767). */
  density: number[];
  /** Global cells per swarm, cluster and district cell. */
  swarm: number;
  cluster: number;
  district: number;
  /** Per kind three salts; then the swarms', the clusters' and the districts'. */
  salt: [number, number, number][];
  swarmSalt: [number, number, number];
  clusterSalt: [number, number, number];
  districtSalt: [number, number, number];
}

export function stampLayout(seed: WorldSeed, n: number, radius: number): StampLayout {
  const t = LANDFORM_STAMPS;
  const cellM = ((Math.PI / 2) * radius) / n;
  const r = rng(seed, 'landform-stamps');
  const salts = (name: string): [number, number, number] => {
    const s = r.fork(name);
    return [s.nextUint32(), s.nextUint32(), s.nextUint32()];
  };
  return {
    n,
    radius,
    sub: t.spacing.map((s) => Math.max(1, Math.round(cellM / s))),
    reach: [...t.reach],
    density: t.density.map((x) => Math.round(x * 32767)),
    swarm: Math.max(1, Math.round(t.swarm / cellM)),
    cluster: Math.max(1, Math.round(t.cluster / cellM)),
    district: Math.max(1, Math.round(t.district / cellM)),
    salt: LANDFORM_KIND_NAMES.map((k) => salts(k)),
    swarmSalt: salts('swarm'),
    clusterSalt: salts('cluster'),
    districtSalt: salts('district'),
  };
}

/**
 * A candidate's decision and its integer variates, the part the CPU and the GPU agree on bit for
 * bit: kind, face, lattice cell, the hash words, the group's hash words, the gate and the
 * group's intensity (0..32767), and whether it stands.
 */
export interface StampCandidate {
  kind: number;
  face: number;
  i: number;
  j: number;
  h: [number, number, number];
  /** The second hash (sizes and shape). */
  h2: [number, number, number];
  group: [number, number, number];
  /** The group's second hash (its parameters). */
  group2: [number, number, number];
  district: [number, number, number];
  /** The group's center in 1/64 global cells on the face. */
  groupCenter: [number, number];
  gate: number;
  intensity: number;
  accept: boolean;
}

const u16 = (x: number) => x & 0xffff;
const hi16 = (x: number) => x >>> 16;

/** The decision for lattice cell (i, j) of `kind` on `face` (see `StampCandidate`). */
export function stampCandidate(
  L: StampLayout,
  gates: Uint32Array,
  kind: number,
  face: number,
  i: number,
  j: number,
): StampCandidate {
  const n = L.n;
  const sub = L.sub[kind]!;
  const s = L.salt[kind]!;
  const h = stampHash(
    (i + s[0]) >>> 0,
    (j + s[1]) >>> 0,
    (Math.imul(face, 0x9e3779b9) + s[2]) >>> 0,
  );
  const h2 = stampHash(h[0], h[1], (h[2] ^ 0x68e31da4) >>> 0);
  const gi = Math.floor(i / sub);
  const gj = Math.floor(j / sub);
  const cell = (face * n + gj) * n + gi;
  const w0 = gates[cell * 2]!;
  const w1 = gates[cell * 2 + 1]!;
  const gate = kindGate(kind, w0, w1);
  // The position in 1/64 global cells.
  const px = gi * 64 + Math.floor(((i % sub) * 65536 + u16(h[0])) / (sub * 1024));
  const py = gj * 64 + Math.floor(((j % sub) * 65536 + u16(h[1])) / (sub * 1024));
  const knoll = kind === LandformKind.Knoll;
  const G = knoll ? L.cluster : L.swarm;
  const gs = knoll ? L.clusterSalt : L.swarmSalt;
  const si = Math.floor(gi / G);
  const sj = Math.floor(gj / G);
  const group = stampHash((si + gs[0]) >>> 0, (sj + gs[1]) >>> 0, (face + gs[2]) >>> 0);
  const group2 = stampHash(group[0], group[1], (group[2] ^ 0x5bd1e995) >>> 0);
  const ds = L.districtSalt;
  const district = stampHash(
    (Math.floor(gi / L.district) + ds[0]) >>> 0,
    (Math.floor(gj / L.district) + ds[1]) >>> 0,
    (face + ds[2]) >>> 0,
  );
  // The group's center (jittered within the middle half of its cell) and radius (0.30 to 0.48
  // of its cell), in 1/64 global cells; the intensity is whole over the inner half of its area
  // and falls to 0 at its rim.
  const G64 = G * 64;
  const cx = si * G64 + Math.floor((G64 * (16384 + (u16(group[0]) >>> 1))) / 65536);
  const cy = sj * G64 + Math.floor((G64 * (16384 + (u16(group[1]) >>> 1))) / 65536);
  const rs = Math.floor((G64 * (19661 + Math.floor((u16(group2[0]) * 11796) / 65536))) / 65536);
  const dx = px - cx;
  const dy = py - cy;
  const d2 = dx * dx + dy * dy;
  const r2 = rs * rs;
  let intensity = d2 >= r2 ? 0 : Math.min(32767, Math.floor(((r2 - d2) * 65534) / r2));
  // The district: which swarms lead and how many groups there are.
  const t = LANDFORM_STAMPS;
  const share = (range: [number, number], bits: number) =>
    Math.round(range[0] * 65535) +
    Math.floor((bits * Math.round((range[1] - range[0]) * 65535)) / 65536);
  if (knoll) {
    if (u16(group[2]) >= share(t.clusterShare, u16(district[2]))) intensity = 0;
  } else {
    if (u16(group[2]) >= share(t.swarmShare, u16(district[1]))) intensity = 0;
    const drumlins = hi16(group[2]) < share(t.drumlinShare, u16(district[0]));
    if (drumlins !== (kind === LandformKind.Drumlin)) intensity = 0;
  }
  // The group's density factor, 0.6 to 1.
  const dens = Math.floor(
    (L.density[kind]! * (19661 + Math.floor((u16(group2[2]) * 13107) / 65536))) / 32768,
  );
  const p = mul15(mul15(gate, intensity), dens);
  return {
    kind,
    face,
    i,
    j,
    h,
    h2,
    group,
    group2,
    district,
    groupCenter: [cx, cy],
    gate,
    intensity,
    accept: (h[2] & 0x7fff) < p,
  };
}

/** A stamp's shape, in meters and radians, from its candidate (floating point). */
export interface StampShape {
  kind: number;
  /** Unit direction of its center. */
  center: Vec3d;
  /** Unit tangent along its long axis (drumlins: the ice's flow, down-ice). */
  axis: Vec3d;
  /** Along the axis: the extent up-ice (or the semi-axis) and down-ice (m). */
  lengthUp: number;
  lengthDown: number;
  /** Across: the semi-axis (m). */
  halfWidth: number;
  /** Height of a dome or drumlin, or a kettle's depth to its water (m). */
  height: number;
  /** The profile's exponent. */
  power: number;
  /** A kettle's water radius (m) and water depth (m). */
  waterRadius: number;
  waterDepth: number;
  /** The heading of the axis from east toward north (rad). */
  heading: number;
}

const unit = (x: number) => x / 65536;
/** An Irwin-Hall approximation of a standard normal from three 16-bit variates. */
const normal3 = (a: number, b: number, c: number) => 2 * (unit(a) + unit(b) + unit(c) - 1.5);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The center direction of lattice cell (i, j)'s candidate on `face`. */
export function candidateCenter(L: StampLayout, c: StampCandidate, out = new Vec3d()): Vec3d {
  const nm = L.n * L.sub[c.kind]!;
  const u = (c.i + u16(c.h[0]) / 65536) / nm;
  const v = (c.j + u16(c.h[1]) / 65536) / nm;
  return faceUvDir(c.face, u, v, out);
}

function faceUvDir(face: number, u: number, v: number, out: Vec3d): Vec3d {
  const f = CUBE_FACES[face as 0]!;
  const su = exact.tan((Math.PI / 4) * (2 * u - 1));
  const sv = exact.tan((Math.PI / 4) * (2 * v - 1));
  return out
    .set(
      f.normal.x + su * f.uAxis.x + sv * f.vAxis.x,
      f.normal.y + su * f.uAxis.y + sv * f.vAxis.y,
      f.normal.z + su * f.uAxis.z + sv * f.vAxis.z,
    )
    .normalize();
}

/**
 * The shape of an accepted candidate: sizes from log-normal draws scaled by the group's grain,
 * capped so the flanks stay under the kind's steepest (`flank`) and the footprint within the
 * lattice's reach; one in fifty large; drumlins along the swarm's axis, fanning across it.
 */
export function stampShape(L: StampLayout, gates: Uint32Array, c: StampCandidate): StampShape {
  const t = LANDFORM_STAMPS;
  const kind = c.kind;
  const center = candidateCenter(L, c);
  const east = new Vec3d();
  const north = new Vec3d();
  eastNorth(center, east, north);
  const [a, b, cc] = [hi16(c.h[0]), hi16(c.h[1]), hi16(c.h[2])];
  const [d0, d1, d2, d3, d4, d5] = [
    u16(c.h2[0]),
    hi16(c.h2[0]),
    u16(c.h2[1]),
    hi16(c.h2[1]),
    u16(c.h2[2]),
    hi16(c.h2[2]),
  ];
  const zs = normal3(a, b, cc);
  const zh = normal3(d0, d1, d2);
  const large = d3 < t.large;
  // The group's grain (0.75 to 1.3), elongation bias (−0.4 to 0.4), roundness (0..1).
  const grain = 0.75 + 0.55 * unit(hi16(c.group2[0]));
  const stretch = -0.4 + 0.8 * unit(hi16(c.group2[1]));
  const round = unit(hi16(c.group2[2]));
  const cellM = ((Math.PI / 2) * L.radius) / L.n / L.sub[kind]!;
  const room = 0.97 * L.reach[kind]! * cellM;
  let heading = (2 * Math.PI * unit(d4)) % Math.PI;
  let lengthUp: number;
  let lengthDown: number;
  let halfWidth: number;
  let height: number;
  let power: number;
  let waterRadius = 0;
  let waterDepth = 0;
  if (kind === LandformKind.Drumlin) {
    const width = large ? 520 : clamp(170 * exact.exp(0.38 * zs) * grain, 90, 320);
    const elong = clamp(2 + 3 * unit(d4) + stretch, 2, 5);
    const length = clamp(width * elong, 200, large ? 1300 : 1000);
    const stoss = 0.34 + 0.1 * unit(d5);
    lengthUp = stoss * length;
    lengthDown = Math.min((1 - stoss) * length, room);
    halfWidth = width / 2;
    const h = large ? 50 : clamp(24 * exact.exp(0.45 * (0.6 * zs + 0.8 * zh)) * grain, 8, 50);
    // Flanks: the profile (1 − e)^p is at most about 1.54 h / semi-axis steep.
    height = Math.min(h, (t.flank[kind]! * Math.min(halfWidth, lengthUp)) / 1.54);
    power = 1.7 + 0.6 * round;
    // The swarm's axis: the ice's flow at its center, turned by up to ±15°, fanning by up to
    // 30° across the swarm.
    const nm = L.n;
    const gx = clamp(Math.floor(c.groupCenter[0] / 64), 0, nm - 1);
    const gy = clamp(Math.floor(c.groupCenter[1] / 64), 0, nm - 1);
    const w1 = gates[((c.face * nm + gy) * nm + gx) * 2 + 1]!;
    const flow = (((w1 >>> 8) & 0xff) / 256) * 2 * Math.PI;
    const turn = ((unit(u16(c.group2[1])) - 0.5) * 30 * Math.PI) / 180;
    const fan = (unit(hi16(c.group[0])) * 30 * Math.PI) / 180;
    const G64 = L.swarm * 64;
    const rs = (G64 * (19661 + (u16(c.group2[0]) * 11796) / 65536)) / 65536;
    const across = -exact.sin(flow + turn);
    const along = exact.cos(flow + turn);
    // The candidate's offset from the swarm's center (face axes, as east-north is close enough
    // for the fan's share).
    const px = (c.i / L.sub[kind]!) * 64 - c.groupCenter[0];
    const py = (c.j / L.sub[kind]!) * 64 - c.groupCenter[1];
    const lateral = clamp((px * across + py * along) / Math.max(rs, 1), -1, 1);
    heading = flow + turn + fan * lateral + ((unit(d5) - 0.5) * 8 * Math.PI) / 180;
  } else if (kind === LandformKind.Kettle) {
    waterRadius = Math.min(
      large ? 130 : clamp(50 * exact.exp(0.35 * zs) * grain, 30, 100),
      room - t.kettleReach,
    );
    height = clamp(4 * exact.exp(0.4 * zh), 2, 9);
    waterDepth = 1 + 2 * unit(d0);
    lengthUp = lengthDown = halfWidth = waterRadius + t.kettleReach;
    power = 1;
  } else {
    // Knolls and kames: domes, elliptic in plan.
    const knoll = kind === LandformKind.Knoll;
    const diameter = large
      ? knoll
        ? 380
        : 300
      : clamp(
          (knoll ? 110 : 120) * exact.exp((knoll ? 0.42 : 0.35) * zs) * grain,
          knoll ? 70 : 80,
          250,
        );
    const aspect = 1 + 0.6 * unit(d5);
    lengthUp = lengthDown = Math.min((diameter / 2) * Math.sqrt(aspect), room);
    halfWidth = diameter / 2 / Math.sqrt(aspect);
    const h = large
      ? knoll
        ? 60
        : 18
      : knoll
        ? clamp(15 * exact.exp(0.45 * zh) * grain, 8, 40)
        : clamp(7 * exact.exp(0.4 * zh) * grain, 4, 15);
    height = Math.min(h, (t.flank[kind]! * halfWidth) / 1.6);
    power = knoll ? 1.3 + 1.1 * round : 1.5 + unit(d0);
  }
  const axis = new Vec3d(
    exact.cos(heading) * east.x + exact.sin(heading) * north.x,
    exact.cos(heading) * east.y + exact.sin(heading) * north.y,
    exact.cos(heading) * east.z + exact.sin(heading) * north.z,
  );
  return {
    kind,
    center,
    axis,
    lengthUp,
    lengthDown,
    halfWidth,
    height,
    power,
    waterRadius,
    waterDepth,
    heading,
  };
}

/** The faces (and the sample's u, v on each) whose lattices may hold a stamp reaching d. */
function facesNear(d: Readonly<Vec3d>, margin: number): { face: number; u: number; v: number }[] {
  const out: { face: number; u: number; v: number }[] = [];
  for (let face = 0; face < 6; face++) {
    const f = CUBE_FACES[face as 0]!;
    const dn = d.x * f.normal.x + d.y * f.normal.y + d.z * f.normal.z;
    if (dn <= 0.5) continue;
    const su = (d.x * f.uAxis.x + d.y * f.uAxis.y + d.z * f.uAxis.z) / dn;
    const sv = (d.x * f.vAxis.x + d.y * f.vAxis.y + d.z * f.vAxis.z) / dn;
    const u = (exact.atan(su) / (Math.PI / 4) + 1) / 2;
    const v = (exact.atan(sv) / (Math.PI / 4) + 1) / 2;
    if (u < -margin || u > 1 + margin || v < -margin || v > 1 + margin) continue;
    out.push({ face, u, v });
  }
  return out;
}

/** The candidates of `kind` whose lattice cells lie within the kind's reach of d. */
export function candidatesNear(
  L: StampLayout,
  gates: Uint32Array,
  kind: number,
  d: Readonly<Vec3d>,
): StampCandidate[] {
  const nm = L.n * L.sub[kind]!;
  const reach = L.reach[kind]!;
  const out: StampCandidate[] = [];
  for (const { face, u, v } of facesNear(d, (reach + 1) / nm)) {
    const ci = Math.floor(u * nm);
    const cj = Math.floor(v * nm);
    for (let dj = -reach; dj <= reach; dj++)
      for (let di = -reach; di <= reach; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= nm || j >= nm) continue;
        out.push(stampCandidate(L, gates, kind, face, i, j));
      }
  }
  return out;
}

/** A stamp's resolution on a tile of this sample spacing (m): 0 where it cannot be drawn. */
export function stampResolved(s: StampShape, spacing: number): number {
  const w = s.kind === LandformKind.Kettle ? 2 * s.waterRadius : 2 * s.halfWidth;
  const x = clamp((w / spacing - 1) / 0.8, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * A dome's or drumlin's height (m) and gradient (a tangent vector, m/m) at unit direction d: the
 * profile h · (1 − e)^p, e the squared elliptic distance, with the up-ice and down-ice extents.
 */
export function domeAt(
  s: StampShape,
  d: Readonly<Vec3d>,
  R: number,
): [number, number, number, number] {
  const ex = (d.x - s.center.x) * R;
  const ey = (d.y - s.center.y) * R;
  const ez = (d.z - s.center.z) * R;
  const ax = s.axis;
  // The side axis: center × axis.
  const c = s.center;
  const sx = c.y * ax.z - c.z * ax.y;
  const sy = c.z * ax.x - c.x * ax.z;
  const sz = c.x * ax.y - c.y * ax.x;
  const a = ex * ax.x + ey * ax.y + ez * ax.z;
  const b = ex * sx + ey * sy + ez * sz;
  const L = a < 0 ? s.lengthUp : s.lengthDown;
  const W = s.halfWidth;
  const e = (a * a) / (L * L) + (b * b) / (W * W);
  if (e >= 1) return [0, 0, 0, 0];
  const t = 1 - e;
  const h = s.height * exact.pow(t, s.power);
  const dh = -s.height * s.power * exact.pow(t, s.power - 1);
  const ga = (dh * 2 * a) / (L * L);
  const gb = (dh * 2 * b) / (W * W);
  return [h, ga * ax.x + gb * sx, ga * ax.y + gb * sy, ga * ax.z + gb * sz];
}

/**
 * A kettle's ground at unit direction d over ground of height h (m): the pond's bowl inside its
 * water radius, anchored at `anchor` m (the global grid's height at its center), and beyond it
 * the ground held between a fill falling from the rim and a cut bank rising from it, as a
 * corridor's banks are, fading to h at its reach. Returns the ground, the edit's weight and
 * whether d lies on the pond.
 */
export function kettleGround(
  s: StampShape,
  d: Readonly<Vec3d>,
  h: number,
  anchor: number,
  R: number,
): [number, number, boolean] {
  const t = LANDFORM_STAMPS;
  const ex = (d.x - s.center.x) * R;
  const ey = (d.y - s.center.y) * R;
  const ez = (d.z - s.center.z) * R;
  const r = Math.sqrt(ex * ex + ey * ey + ez * ez);
  const reach = s.waterRadius + t.kettleReach;
  if (r >= reach) return [h, 0, false];
  const water = anchor - s.height;
  const rim = water + t.kettleFreeboard;
  const rw = s.waterRadius;
  let target: number;
  if (r < rw) {
    const q = r / rw;
    target = rim - (s.waterDepth + t.kettleFreeboard) * (1 - q * q);
  } else {
    const lo = rim - Math.max(0, r - rw - t.kettleRim) / t.kettleFill;
    const hi = rim + t.kettleCut * (r - rw);
    target = Math.min(hi, Math.max(lo, h));
  }
  const x = clamp((r - (reach - 40)) / 40, 0, 1);
  const w = 1 - x * x * (3 - 2 * x);
  return [target, w, r < rw];
}

/** A landform stamp as the world graph records it (P-039, section 3, item 4). */
export interface LandformRecord {
  kind: LandformKind;
  /** The lattice cell that holds it: its identity. */
  face: number;
  i: number;
  j: number;
  /** Unit direction of its center. */
  point: [number, number, number];
  /** Length along its axis and width across it (m). */
  length: number;
  width: number;
  /** Height of a rise, or a kettle's depth to the floor of its water (m). */
  height: number;
  /** The axis' heading from east toward north (rad). */
  heading: number;
  /** The swarm or cluster it belongs to (face, cell), as one number. */
  group: number;
  /** A kettle's water level (m), with the anchor sampler; NaN without one or for other kinds. */
  waterLevel: number;
}

/**
 * The landform stamps of a world: the gates, the layout and the records near any point,
 * enumerated from the seed and the global maps alone.
 */
export class LandformStamps {
  readonly layout: StampLayout;
  readonly gates: Uint32Array;

  constructor(
    seed: WorldSeed,
    input: StampGateInput,
    /** The global grid's height at a direction (m), for kettles' water levels. */
    private readonly anchor?: (d: Readonly<Vec3d>) => number,
    gates?: Uint32Array,
  ) {
    this.layout = stampLayout(seed, input.n, input.radius);
    this.gates = gates ?? buildStampGates(input);
  }

  /** The stamps of 3 m of prominence or more within `radius` m of unit direction d. */
  near(d: Readonly<Vec3d>, radius: number): LandformRecord[] {
    const L = this.layout;
    const out: LandformRecord[] = [];
    const R = L.radius;
    const cosR = exact.cos(radius / R);
    for (let kind = 0; kind < 4; kind++) {
      const nm = L.n * L.sub[kind]!;
      const cellM = ((Math.PI / 2) * R) / nm;
      const k = Math.ceil(radius / cellM) + 1;
      for (const { face, u, v } of facesNear(d, (k + 1) / nm)) {
        const ci = Math.floor(u * nm);
        const cj = Math.floor(v * nm);
        for (let dj = -k; dj <= k; dj++)
          for (let di = -k; di <= k; di++) {
            const i = ci + di;
            const j = cj + dj;
            if (i < 0 || j < 0 || i >= nm || j >= nm) continue;
            const c = stampCandidate(L, this.gates, kind, face, i, j);
            if (!c.accept) continue;
            const s = stampShape(L, this.gates, c);
            if (s.center.dot(d) < cosR) continue;
            const height = s.kind === LandformKind.Kettle ? s.height + s.waterDepth : s.height;
            if (height < LANDFORM_STAMPS.recordProminence) continue;
            const knoll = kind === LandformKind.Knoll;
            const G = knoll ? L.cluster : L.swarm;
            const gn = Math.ceil(L.n / G);
            out.push({
              kind: kind as LandformKind,
              face,
              i,
              j,
              point: [s.center.x, s.center.y, s.center.z],
              length:
                s.kind === LandformKind.Kettle ? 2 * s.waterRadius : s.lengthUp + s.lengthDown,
              width: s.kind === LandformKind.Kettle ? 2 * s.waterRadius : 2 * s.halfWidth,
              height,
              heading: s.heading,
              group:
                ((knoll ? 1 : 0) * 6 + face) * gn * gn +
                Math.floor(Math.floor(j / L.sub[kind]!) / G) * gn +
                Math.floor(Math.floor(i / L.sub[kind]!) / G),
              waterLevel:
                s.kind === LandformKind.Kettle && this.anchor
                  ? this.anchor(s.center) - s.height
                  : NaN,
            });
          }
      }
    }
    return out;
  }

  /**
   * The CPU twin of the kernel's stamps at unit direction d on a tile of this sample spacing:
   * the rises' height (the highest of the drumlins, knolls and kames there) and its gradient,
   * before the kernel's calm (rivers, lakes, coasts, folds, mountains).
   */
  rises(d: Readonly<Vec3d>, spacing: number): [number, number, number, number] {
    let best: [number, number, number, number] = [0, 0, 0, 0];
    for (const kind of [LandformKind.Drumlin, LandformKind.Knoll, LandformKind.Kame]) {
      for (const c of candidatesNear(this.layout, this.gates, kind, d)) {
        if (!c.accept) continue;
        const s = stampShape(this.layout, this.gates, c);
        const res = stampResolved(s, spacing);
        if (res <= 0) continue;
        const v = domeAt(s, d, this.layout.radius);
        if (v[0] * res > best[0]) best = [v[0] * res, v[1] * res, v[2] * res, v[3] * res];
      }
    }
    return best;
  }

  /**
   * The CPU twin of the kernel's kettles at unit direction d over ground h (m), at the kernel's
   * calm: the ground and the pond's water level (NaN off the ponds). `anchor` is the global
   * grid's height at a center, as the kernel's `stampAnchor`.
   */
  kettles(
    d: Readonly<Vec3d>,
    h0: number,
    spacing: number,
    calm: number,
    anchor: (c: Readonly<Vec3d>) => number,
  ): [number, number] {
    let h = h0;
    let level = NaN;
    if (calm <= 0) return [h, level];
    for (const c of candidatesNear(this.layout, this.gates, LandformKind.Kettle, d)) {
      if (!c.accept) continue;
      const s = stampShape(this.layout, this.gates, c);
      const res = stampResolved(s, spacing);
      if (res <= 0) continue;
      const a = anchor(s.center);
      const [target, w, on] = kettleGround(s, d, h, a, this.layout.radius);
      const pond = calm >= LANDFORM_STAMPS.kettleCalm && res >= 0.5;
      h += (target - h) * w * (pond ? 1 : res * calm);
      if (pond && on) {
        level = Math.max(Number.isNaN(level) ? -Infinity : level, a - s.height);
        h = Math.min(h, target);
      }
    }
    return [h, level];
  }
}
