/**
 * The canopy height field in TSL: the twin of
 * `worldgen/canopy.ts`, with the same integer hash in 32-bit unsigned
 * arithmetic, so a shader picks the same stands as the CPU. `tests/gpu/canopy`
 * checks the two against each other.
 *
 * Positions are points on the sea-level sphere (the unit direction times the
 * planet radius, m), which float32 holds to about 0.1 m on a planet of
 * 1,000 km: stands and lumps do not shift with height or exaggeration.
 */
import type { Node } from 'three/webgpu';
import {
  Fn,
  clamp,
  float,
  floor,
  ivec3,
  length,
  max,
  min,
  select,
  smoothstep,
  uint,
  vec3,
  vec4,
} from 'three/tsl';
import {
  BORDER_MIX,
  CLEARING,
  CONIFER_T,
  EDGE_ROUGH,
  SEED_CLEARING,
  SEED_EDGE,
  SEED_WARP,
  STAND_WARP,
  STEEP,
  FIELD_CELL,
  SEED_FIELD,
  LUMP,
  LUMP_CELL,
  SEED_LUMP,
  SEED_SHADE,
  SEED_SITE,
  SEED_STAND,
  STAND_CELL,
  STAND_HEIGHTS,
  STAND_SHADE,
  YOUNG_HEIGHT,
  YOUNG_SHARE,
} from '../../world/canopy';

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I3 = Node<'ivec3'>;

const imul = (a: U, k: number) => a.mul(uint(k >>> 0)) as U;

/**
 * `cellHash` of worldgen/canopy.ts: an unsigned 32-bit hash of a lattice cell
 * and a seed. Inlined: call it inside a `Fn`. (Pass an ivec3: `.toInt()` on a
 * vector converts it to a scalar.)
 */
export function cellHashNode(c: I3, seed: U): U {
  const v = ivec3(c).toVar();
  const h = imul(uint(v.x), 0x8da6b343)
    .bitXor(imul(uint(v.y), 0xd8163841))
    .bitXor(imul(uint(v.z), 0xcb1ab31f))
    .bitXor(seed)
    .toVar();
  h.assign(h.bitXor(h.shiftRight(uint(16))));
  h.assign(imul(h as unknown as U, 0x7feb352d));
  h.assign(h.bitXor(h.shiftRight(uint(15))));
  h.assign(imul(h as unknown as U, 0x846ca68b));
  h.assign(h.bitXor(h.shiftRight(uint(16))));
  return h as unknown as U;
}

/** `hashBits`: ten bits of a hash from bit `shift`, as [0, 1]. */
export function hashBitsNode(h: U, shift: number): F {
  return float(h.shiftRight(uint(shift)).bitAnd(uint(1023))).div(1023) as F;
}

const seeded = (seed: U, k: number) => seed.bitXor(uint(k)) as U;

/**
 * The stand at sea-level point `p` given the conifer and tropical shares:
 * vec4(mature height m, conifer 0/1, shade, stand hash's low 24 bits / 2²⁴).
 */
/**
 * `voronoi` of worldgen/canopy.ts: the lattice cell of the nearest site to `p`
 * (m) in a 3D Voronoi diagram with one jittered site per cell of `size` m.
 * Inlined: call it inside a `Fn`.
 */
export function voronoiCellNode(p: V3, size: number, seed: U): I3 {
  const q = p.div(size);
  const i = ivec3(floor(q)).toVar();
  const f = q.sub(floor(q)).toVar();
  const best = float(1e9).toVar();
  const cell = ivec3(i).toVar();
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = i.add(ivec3(dx, dy, dz));
        const h = cellHashNode(c as I3, seed);
        const r = vec3(
          float(dx).add(hashBitsNode(h, 0).mul(0.8)).add(0.1),
          float(dy).add(hashBitsNode(h, 10).mul(0.8)).add(0.1),
          float(dz).add(hashBitsNode(h, 20).mul(0.8)).add(0.1),
        ).sub(f);
        const d = r.dot(r);
        cell.assign(select(d.lessThan(best), c, cell));
        best.assign(select(d.lessThan(best), d, best));
      }
    }
  }
  return cell as unknown as I3;
}

/** The field's lattice cell at sea-level point `p`, as `fieldAt`. */
export function fieldCellNode(p: V3, seed: U): I3 {
  return voronoiCellNode(p, FIELD_CELL, seeded(seed, SEED_FIELD));
}

/**
 * Value noise in [-1, 1] on a lattice of `cell` m, seeded `seed` as given: `canopyLumpAt`.
 * Inlined: call it inside a `Fn`.
 */
export function valueNoiseNode(p: V3, cell: number, seed: U): F {
  const q = p.div(cell);
  const i = ivec3(floor(q)).toVar();
  const t = q.sub(floor(q));
  const u = t.mul(t).mul(t.mul(-2).add(3)).toVar();
  const at = (dx: number, dy: number, dz: number) =>
    hashBitsNode(cellHashNode(i.add(ivec3(dx, dy, dz)) as I3, seed), 0);
  const lerp = (a: F, b: F, k: F) => a.add(b.sub(a).mul(k)) as F;
  const x0 = lerp(
    lerp(at(0, 0, 0), at(1, 0, 0), u.x as F),
    lerp(at(0, 1, 0), at(1, 1, 0), u.x as F),
    u.y as F,
  );
  const x1 = lerp(
    lerp(at(0, 0, 1), at(1, 0, 1), u.x as F),
    lerp(at(0, 1, 1), at(1, 1, 1), u.x as F),
    u.y as F,
  );
  return lerp(x0, x1, u.z as F)
    .mul(2)
    .sub(1) as F;
}

/** `standPoint`: the warped point the stands' lattice reads (D-294). Inlined. */
export function standPointNode(p: V3, seed: U): V3 {
  const s = seeded(seed, SEED_WARP);
  const { cell, amp } = STAND_WARP;
  return p.add(
    vec3(
      valueNoiseNode(p, cell, s),
      valueNoiseNode(p, cell, seeded(s, 0x1f3)),
      valueNoiseNode(p, cell, seeded(s, 0x2e7)),
    ).mul(amp),
  ) as V3;
}

/**
 * `voronoi` with the second-nearest site: the nearest and second-nearest cells and the distance
 * (m) to the bisector between them. Inlined: call it inside a `Fn`.
 */
export function voronoi2Node(p: V3, size: number, seed: U): { cell: I3; cell2: I3; edge: F } {
  const q = p.div(size);
  const i = ivec3(floor(q)).toVar();
  const f = q.sub(floor(q)).toVar();
  const best = float(1e9).toVar();
  const second = float(1e9).toVar();
  const cell = ivec3(i).toVar();
  const cell2 = ivec3(i).toVar();
  const site = vec3(0).toVar();
  const site2 = vec3(0).toVar();
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = i.add(ivec3(dx, dy, dz));
        const h = cellHashNode(c as I3, seed);
        const sv = vec3(
          float(dx).add(hashBitsNode(h, 0).mul(0.8)).add(0.1),
          float(dy).add(hashBitsNode(h, 10).mul(0.8)).add(0.1),
          float(dz).add(hashBitsNode(h, 20).mul(0.8)).add(0.1),
        ).toVar();
        const r = sv.sub(f);
        const d = r.dot(r).toVar();
        const nearer = d.lessThan(best);
        const between = d.lessThan(second).and(nearer.not());
        second.assign(select(nearer, best, select(between, d, second)));
        cell2.assign(select(nearer, cell, select(between, c, cell2)));
        site2.assign(select(nearer, site, select(between, sv, site2)));
        best.assign(select(nearer, d, best));
        cell.assign(select(nearer, c, cell));
        site.assign(select(nearer, sv, site));
      }
    }
  }
  const gap = max(length(site2.sub(site)), 1e-6);
  return {
    cell: cell as unknown as I3,
    cell2: cell2 as unknown as I3,
    edge: second.sub(best).div(gap.mul(2)).mul(size) as F,
  };
}

/** `coniferFraction`: a stand's share of conifers from the climate's share and its draw (D-295). */
export function coniferFractionNode(conifer: F, u: F): F {
  const v = smoothstep(0, 1, smoothstep(0, 1, u));
  return conifer
    .add(
      v
        .sub(0.5)
        .mul(2)
        .mul(min(conifer, float(1).sub(conifer))),
    )
    .clamp(0, 1) as F;
}

/**
 * `standOfCell`: vec4(height m, conifer fraction, shade, the stand hash's low 24 bits / 2²⁴).
 * Inlined: call it inside a `Fn`.
 */
export function standOfCellNode(cell: I3, conifer: F, tropical: F, seed: U): V4 {
  const h = cellHashNode(cell, seeded(seed, SEED_STAND)).toVar();
  const frac = coniferFractionNode(conifer, hashBitsNode(h, 0));
  const isConifer = select(frac.greaterThanEqual(0.5), float(1), float(0));
  const age = hashBitsNode(h, 10);
  const mature = select(
    isConifer.greaterThan(0.5),
    age.mul(STAND_HEIGHTS.conifer[1]).add(STAND_HEIGHTS.conifer[0]),
    age.mul(STAND_HEIGHTS.broadleaf[1]).add(STAND_HEIGHTS.broadleaf[0]),
  );
  const tall = age.mul(STAND_HEIGHTS.tropical[1]).add(STAND_HEIGHTS.tropical[0]);
  const height = mature.add(tall.sub(mature).mul(tropical));
  const young = select(hashBitsNode(h, 20).lessThan(YOUNG_SHARE), float(YOUNG_HEIGHT), float(1));
  const shadeHash = cellHashNode(cell, seeded(seed, SEED_SHADE));
  const shade = hashBitsNode(shadeHash, 0).mul(STAND_SHADE[1]).add(STAND_SHADE[0]);
  return vec4(height.mul(young), frac, shade, float(h.bitAnd(uint(0xffffff))).div(2 ** 24)) as V4;
}

/**
 * The stand at sea-level point `p` (warped, D-294) given the conifer and tropical shares:
 * vec4(mature height m, conifer 0/1 by the stand's majority, shade, the stand hash's low 24
 * bits / 2²⁴), as `standAt`.
 */
export const standNode = Fn(([p, conifer, tropical, seed]: [V3, F, F, U]) => {
  const cell = voronoiCellNode(standPointNode(p, seed), STAND_CELL, seeded(seed, SEED_SITE));
  const s = standOfCellNode(cell, conifer, tropical, seed);
  return vec4(s.x, select(s.y.greaterThanEqual(0.5), float(1), float(0)), s.z, s.w);
}) as unknown as (p: V3, conifer: F, tropical: F, seed: U) => V4;

/**
 * Both stands round a point's nearest border (D-294): `own` and `other` as `standOfCellNode`, and
 * `share`, the share of the point's crowns that belong to `other` (`borderShare`). Inlined.
 */
export function standPairNode(
  p: V3,
  conifer: F,
  tropical: F,
  seed: U,
): { own: V4; other: V4; share: F } {
  const v = voronoi2Node(standPointNode(p, seed), STAND_CELL, seeded(seed, SEED_SITE));
  return {
    own: standOfCellNode(v.cell, conifer, tropical, seed).toVar() as unknown as V4,
    other: standOfCellNode(v.cell2, conifer, tropical, seed).toVar() as unknown as V4,
    share: float(1)
      .sub(smoothstep(0, BORDER_MIX, v.edge))
      .mul(0.5) as F,
  };
}

/** `clearingNoise` (D-296). Inlined. */
export function clearingNoiseNode(p: V3, seed: U): F {
  const s = seeded(seed, SEED_CLEARING);
  return valueNoiseNode(p, CLEARING.cells[0], s)
    .mul(CLEARING.weights[0])
    .add(valueNoiseNode(p, CLEARING.cells[1], seeded(s, 0x9e37)).mul(CLEARING.weights[1])) as F;
}

/** `forestCover`: the map's density roughened at its edge, through the clearings and the steep ground (D-296, D-297, D-299). `steepCut`
 * false drops the steep term, for the ground's forest floor (WP-2.108, D-559): the canopy's
 * sheet opens on steep ground, the litter under the trees does not — the map's own density
 * already thins past the kernel's forest slope, so cliffs stay bare of floor on their own. */
export function forestCoverNode(p: V3, forest0: F, slope: F, seed: U, steepCut = true): F {
  const bell = forest0.mul(float(1).sub(min(forest0, 1))).mul(4);
  const forest = clamp(
    forest0.add(
      bell.mul(valueNoiseNode(p, EDGE_ROUGH.cell, seeded(seed, SEED_EDGE))).mul(EDGE_ROUGH.amp),
    ),
    0,
    1,
  ).toVar();
  const n = clearingNoiseNode(p, seed).toVar();
  const t0 = smoothstep(0.45, 0.95, forest)
    .mul(CLEARING.dense - CLEARING.sparse)
    .add(CLEARING.sparse);
  const gap = smoothstep(t0, t0.add(CLEARING.width), n);
  const steep = steepCut
    ? smoothstep(STEEP.from, STEEP.to, slope.add(n.mul(STEEP.spots)))
    : float(0);
  return max(forest.mul(float(1).sub(steep)).sub(gap.mul(CLEARING.depth)), 0).mul(
    select(forest0.greaterThan(0), float(1), float(0)),
  ) as F;
}

/** The slope (m/m) of ground whose unit normal is `normal` under the unit up `up`. */
export function slopeOfNormal(normal: V3, up: V3): F {
  const c = max(normal.dot(up), 0.05);
  return float(1).sub(c.mul(c)).max(0).sqrt().div(c) as F;
}

/** `canopyLump`: value noise in [-1, 1] on a lattice of LUMP_CELL m. */
export const lumpNode = Fn(([p, seed]: [V3, U]) => {
  const q = p.div(LUMP_CELL);
  const i = ivec3(floor(q)).toVar();
  const t = q.sub(floor(q));
  const u = t.mul(t).mul(t.mul(-2).add(3)).toVar();
  const s = seeded(seed, SEED_LUMP);
  const at = (dx: number, dy: number, dz: number) =>
    hashBitsNode(cellHashNode(i.add(ivec3(dx, dy, dz)) as I3, s), 0);
  const lerp = (a: F, b: F, k: F) => a.add(b.sub(a).mul(k)) as F;
  const x0 = lerp(
    lerp(at(0, 0, 0), at(1, 0, 0), u.x as F),
    lerp(at(0, 1, 0), at(1, 1, 0), u.x as F),
    u.y as F,
  );
  const x1 = lerp(
    lerp(at(0, 0, 1), at(1, 0, 1), u.x as F),
    lerp(at(0, 1, 1), at(1, 1, 1), u.x as F),
    u.y as F,
  );
  return lerp(x0, x1, u.z as F)
    .mul(2)
    .sub(1);
}) as unknown as (p: V3, seed: U) => F;

/** The stand's canopy top with lumps (m), as `standTop`. */
export function standTopNode(stand: V4, p: V3, seed: U): F {
  return stand.x.mul(lumpNode(p, seed).mul(LUMP).add(1)) as F;
}

/** Conifer and tropical shares at an annual mean temperature (°C), as `coniferShare`, `tropicalShare`. */
export function sharesNode(meanT: F): { conifer: F; tropical: F } {
  return {
    conifer: smoothstep(CONIFER_T[0], CONIFER_T[1], meanT) as F,
    tropical: smoothstep(18, 24, meanT) as F,
  };
}

/**
 * The gradient of trilinear value noise with smoothstep weights, per lattice unit: `at` gives the
 * lattice value at a corner offset (0 or 1 on each axis), `f` the point's place in its cell
 * (0..1 on each axis). Analytic, so it takes no derivatives and may run in any branch (WP-2.42b).
 */
export function valueNoiseGradient(at: (dx: number, dy: number, dz: number) => F, f: V3): V3 {
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const du = f.mul(float(1).sub(f)).mul(6);
  const c000 = at(0, 0, 0);
  const c100 = at(1, 0, 0);
  const c010 = at(0, 1, 0);
  const c001 = at(0, 0, 1);
  const c110 = at(1, 1, 0);
  const c101 = at(1, 0, 1);
  const c011 = at(0, 1, 1);
  const c111 = at(1, 1, 1);
  const kx = c100.sub(c000);
  const ky = c010.sub(c000);
  const kz = c001.sub(c000);
  const kxy = c110.sub(c010).sub(c100).add(c000);
  const kyz = c011.sub(c010).sub(c001).add(c000);
  const kxz = c101.sub(c001).sub(c100).add(c000);
  const kxyz = c111.sub(c011).sub(c101).sub(c110).add(c100).add(c010).add(c001).sub(c000);
  const gx = kx.add(kxy.mul(u.y)).add(kxz.mul(u.z)).add(kxyz.mul(u.y).mul(u.z)).mul(du.x);
  const gy = ky.add(kxy.mul(u.x)).add(kyz.mul(u.z)).add(kxyz.mul(u.x).mul(u.z)).mul(du.y);
  const gz = kz.add(kyz.mul(u.y)).add(kxz.mul(u.x)).add(kxyz.mul(u.x).mul(u.y)).mul(du.z);
  return vec3(gx, gy, gz) as V3;
}

/**
 * The gradient of `lumpNode` (per meter, on the sea-level sphere's frame): the canopy's lumps
 * as a bump on the shell's smooth normal (WP-2.42b).
 */
export const lumpGradientNode = Fn(([p, seed]: [V3, U]) => {
  const q = p.div(LUMP_CELL);
  const i = ivec3(floor(q)).toVar();
  const s = seeded(seed, SEED_LUMP);
  const at = (dx: number, dy: number, dz: number) =>
    hashBitsNode(cellHashNode(i.add(ivec3(dx, dy, dz)) as I3, s), 0);
  // lumpNode is twice the trilinear value less one.
  return valueNoiseGradient(at, q.sub(floor(q)) as V3).mul(2 / LUMP_CELL);
}) as unknown as (p: V3, seed: U) => V3;

/** Seed of the crowns' snow pattern (WP-2.42b). */
const SEED_CROWN_SNOW = 0x4d2a61;

/**
 * Value noise in [-1, 1] on a lattice of `cell` m at sea-level point `p`: the pattern of crowns
 * that hold snow on the canopy shell's soft faces (WP-2.42b). Inlined: call it inside a `Fn`.
 */
export function crownNoiseNode(p: V3, cell: number, seed: U): F {
  const q = p.div(cell);
  const i = ivec3(floor(q)).toVar();
  const t = q.sub(floor(q));
  const u = t.mul(t).mul(t.mul(-2).add(3)).toVar();
  const s = seeded(seed, SEED_CROWN_SNOW);
  const at = (dx: number, dy: number, dz: number) =>
    hashBitsNode(cellHashNode(i.add(ivec3(dx, dy, dz)) as I3, s), 0);
  const lerp = (a: F, b: F, k: F) => a.add(b.sub(a).mul(k)) as F;
  const x0 = lerp(
    lerp(at(0, 0, 0), at(1, 0, 0), u.x as F),
    lerp(at(0, 1, 0), at(1, 1, 0), u.x as F),
    u.y as F,
  );
  const x1 = lerp(
    lerp(at(0, 0, 1), at(1, 0, 1), u.x as F),
    lerp(at(0, 1, 1), at(1, 1, 1), u.x as F),
    u.y as F,
  );
  return lerp(x0, x1, u.z as F)
    .mul(2)
    .sub(1) as F;
}
