/**
 * The proving ground's meshes (WP-2.143): the layout's pieces as flat-shaded, vertex-colored
 * geometry in the visual style's palette (`visual-style.md`, Part I, _Palette_), built once.
 *
 * Every vertex is placed on the planet: a point given in the patch's local frame (x east, y
 * north, z up over the patch's ground, m) goes through `ProvingGround.point`, onto the sphere of
 * the planet's radius, and is stored relative to the patch's anchor, the subtraction made in
 * float64 before the value is written to float32 (Rule 4). The page then places the whole group
 * at the anchor less the eye each frame (`placeCameraRelative`), so nothing planet-sized ever
 * reaches the GPU. Offsets stay within about 150 m of the anchor, where float32 holds a tenth of
 * a millimeter.
 *
 * Colors (sRGB hex, converted to linear for the vertex colors): the patch is temperate grassland
 * in a 10 m checker (`#8DB255`, `#7FA34A`) so distances read at a glance; what the character
 * climbs or steps under today's tuning is light stone (`#B9B09E`, sides `#9D9486`), what it does
 * not is red rock (`#B46A3C`, sides `#A85E36`); the wall and the jump block are rock (`#857B70`,
 * `#6E665E`), the ledges granite (`#C9C2B6`, `#9C958C`); the pool is river gravel (`#999185`)
 * with sand on its beach (`#C9B48A`) under shallow water (`#2F6B73`); trunks are timber
 * (`#6B4F32`), boulders rock (`#857B70`).
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  IcosahedronGeometry,
  Vector3,
} from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CHARACTER_TUNING } from '../../game/character/controller';
import type { CharacterTuning } from '../../game/character/controller';
import { ledgeRampRun, rampRun } from '../../game/proving';
import type {
  BoulderPiece,
  BoxPiece,
  BumpPiece,
  DenPiece,
  LedgePiece,
  PoolPiece,
  ProvingGround,
  RampPiece,
  TrunkPiece,
} from '../../game/proving';

export const PALETTE = {
  grass: 0x8db255,
  grassDark: 0x7fa34a,
  stone: 0xb9b09e,
  stoneSide: 0x9d9486,
  redRock: 0xb46a3c,
  redRockSide: 0xa85e36,
  rock: 0x857b70,
  rockDark: 0x6e665e,
  granite: 0xc9c2b6,
  graniteSide: 0x9c958c,
  gravel: 0x999185,
  sand: 0xc9b48a,
  water: 0x2f6b73,
  timber: 0x6b4f32,
  sky: 0xc9d8e3,
  zenith: 0x7fa7c9,
} as const;

/** Local frame point: east, north, up (m). */
type P3 = readonly [number, number, number];

/** Deep under the patch: faces turned away from it look up. */
const BELOW: P3 = [0, 0, -1e6];

/** Collects triangles in the patch's local frame and writes them relative to the anchor. */
export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly p = new Vec3d();
  private readonly c = new Color();

  constructor(private readonly ground: ProvingGround) {}

  /**
   * A triangle in one color, wound so its face looks away from `from` (toward it with `toward`),
   * which sets its normal: the solids are convex, so their middle tells outside from in.
   */
  tri(a: P3, b: P3, c: P3, hex: number, from: P3 = BELOW, toward = false): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - from[0];
    const my = (a[1] + b[1] + c[1]) / 3 - from[1];
    const mz = (a[2] + b[2] + c[2]) / 3 - from[2];
    const out = nx * mx + ny * my + nz * mz > 0;
    if (out === toward) [b, c] = [c, b];
    this.c.setHex(hex);
    for (const v of [a, b, c]) {
      this.ground.point(v[0], v[1], v[2], this.p).sub(this.ground.anchor);
      this.pos.push(this.p.x, this.p.y, this.p.z);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  /** A quad a → b → c → d (a loop), facing as `tri`. */
  quad(a: P3, b: P3, c: P3, d: P3, hex: number, from: P3 = BELOW, toward = false): void {
    this.tri(a, b, c, hex, from, toward);
    this.tri(a, c, d, hex, from, toward);
  }

  /**
   * Adds a closed, convex three.js geometry given in a y-up frame (x east, y up, z south), moved
   * to local (x, y, z), its faces turned out from its middle.
   */
  geometry(g: BufferGeometry, x: number, y: number, z: number, hex: number): void {
    const src = g.index ? g.toNonIndexed() : g;
    const a = src.getAttribute('position');
    g.computeBoundingBox();
    const mid = g.boundingBox!.getCenter(new Vector3());
    const from: P3 = [x + mid.x, y - mid.z, z + mid.y];
    for (let i = 0; i < a.count; i += 3) {
      const v = (k: number): P3 => [x + a.getX(i + k), y - a.getZ(i + k), z + a.getY(i + k)];
      this.tri(v(0), v(1), v(2), hex, from);
    }
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  /** The geometry: non-indexed, positions relative to the anchor, face normals, linear colors. */
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** A piece's frame: `u` along its heading, `v` to its right, to local (x, y). */
function framer(x0: number, y0: number, heading: number) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return (u: number, v: number, z: number): P3 => [x0 + u * s + v * c, y0 + u * c - v * s, z];
}

/**
 * A prism: the convex profile `(u, z)` (its bottom edge on z = 0 left open) extruded across v
 * from −w/2 to w/2. Faces looking up (the profile's edges running forward) take `top`, the
 * rest `side`.
 */
function prism(
  m: MeshBuilder,
  at: (u: number, v: number, z: number) => P3,
  profile: readonly (readonly [number, number])[],
  w: number,
  top: number,
  side: number,
): void {
  const n = profile.length;
  const L = -w / 2;
  const R = w / 2;
  let cu = 0;
  let cz = 0;
  for (const [u, z] of profile) {
    cu += u / n;
    cz += z / n;
  }
  const mid = at(cu, 0, cz);
  // The two ends, fanned from the first point.
  for (let i = 1; i < n - 1; i++) {
    const [u0, z0] = profile[0];
    const [u1, z1] = profile[i];
    const [u2, z2] = profile[i + 1];
    m.tri(at(u0, R, z0), at(u1, R, z1), at(u2, R, z2), side, mid);
    m.tri(at(u0, L, z0), at(u1, L, z1), at(u2, L, z2), side, mid);
  }
  // The faces round the profile, but its bottom.
  for (let i = 0; i < n; i++) {
    const [u0, z0] = profile[i];
    const [u1, z1] = profile[(i + 1) % n];
    if (z0 === 0 && z1 === 0) continue;
    const c = Math.abs(u1 - u0) > 1e-9 && z1 >= z0 - 1e-9 ? top : side;
    m.quad(at(u0, L, z0), at(u1, L, z1), at(u1, R, z1), at(u0, R, z0), c, mid);
  }
}

/** Whether the tuning climbs a slope of `angle`. */
const climbs = (angle: number, t: CharacterTuning) => Math.tan(angle) <= t.maxSlope;

function ramp(m: MeshBuilder, p: RampPiece, t: CharacterTuning): void {
  const run = rampRun(p);
  const ok = climbs(p.angle, t);
  prism(
    m,
    framer(p.x, p.y, p.heading),
    [
      [0, 0],
      [run, p.rise],
      [run + p.top, p.rise],
      [run + p.top, 0],
    ],
    p.width,
    ok ? PALETTE.stone : PALETTE.redRock,
    ok ? PALETTE.stoneSide : PALETTE.redRockSide,
  );
}

function box(m: MeshBuilder, p: BoxPiece, t: CharacterTuning): void {
  const tall = p.height > 1;
  const ok = p.height <= t.stepHeight;
  const top = tall ? PALETTE.rock : ok ? PALETTE.stone : PALETTE.redRock;
  const side = tall ? PALETTE.rockDark : ok ? PALETTE.stoneSide : PALETTE.redRockSide;
  const h = p.length / 2;
  prism(
    m,
    framer(p.x, p.y, p.heading),
    [
      [-h, 0],
      [-h, p.height],
      [h, p.height],
      [h, 0],
    ],
    p.width,
    top,
    side,
  );
}

function ledge(m: MeshBuilder, p: LedgePiece): void {
  const at = framer(p.x, p.y, p.heading);
  const h = p.size / 2;
  prism(
    m,
    at,
    [
      [-h, 0],
      [-h, p.height],
      [h, p.height],
      [h, 0],
    ],
    p.size,
    PALETTE.granite,
    PALETTE.graniteSide,
  );
  // The access ramp up its back: rising toward the platform, so its profile runs from the far end.
  const run = ledgeRampRun(p);
  prism(
    m,
    (u, v, z) => at(-h - run + u, v, z),
    [
      [0, 0],
      [run, p.height],
      [run, 0],
    ],
    p.rampWidth,
    PALETTE.stone,
    PALETTE.stoneSide,
  );
}

/** The bump as a small height field over the ground under it, a centimeter proud of it. */
function bump(m: MeshBuilder, p: BumpPiece, ground: ProvingGround): void {
  const r = p.radius;
  // A hill is of grass, in squares of about 2 m.
  const hill = r > 5;
  const n = hill ? Math.round(r) : 10;
  const [light, dark] = hill
    ? [PALETTE.grass, PALETTE.grassDark]
    : [PALETTE.stone, PALETTE.stoneSide];
  const z = (x: number, y: number) => (ground.groundAt(x, y) ?? 0) + 0.01;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x0 = p.x - r + (2 * r * i) / n;
      const x1 = p.x - r + (2 * r * (i + 1)) / n;
      const y0 = p.y - r + (2 * r * j) / n;
      const y1 = p.y - r + (2 * r * (j + 1)) / n;
      if (hill && Math.hypot((x0 + x1) / 2 - p.x, (y0 + y1) / 2 - p.y) > r + 1) continue;
      const c = (i + j) % 2 === 0 ? light : dark;
      m.quad([x0, y0, z(x0, y0)], [x1, y0, z(x1, y0)], [x1, y1, z(x1, y1)], [x0, y1, z(x0, y1)], c);
    }
  }
}

/** The pool's basin: the bed (sand on the beach, gravel in the deep) and its walls, facing in. */
function pool(m: MeshBuilder, p: PoolPiece): void {
  const at = framer(p.x, p.y, p.heading);
  const a = -p.length / 2;
  const b = p.length / 2;
  const w = p.width / 2;
  const s = a + p.beach;
  const d = -p.depth;
  const bed = (u: number) => (u - a < p.beach ? (d * (u - a)) / p.beach : d);
  // Every face looks toward the basin's middle, over the water.
  const mid = at(0, 0, 1);
  m.quad(at(a, -w, 0), at(a, w, 0), at(s, w, d), at(s, -w, d), PALETTE.sand, mid, true);
  m.quad(at(s, -w, d), at(s, w, d), at(b, w, d), at(b, -w, d), PALETTE.gravel, mid, true);
  for (const [u0, u1] of [
    [a, s],
    [s, b],
  ]) {
    for (const v of [-w, w])
      m.quad(
        at(u0, v, 0),
        at(u1, v, 0),
        at(u1, v, bed(u1)),
        at(u0, v, bed(u0)),
        PALETTE.gravel,
        mid,
        true,
      );
  }
  m.quad(at(b, w, 0), at(b, w, d), at(b, -w, d), at(b, -w, 0), PALETTE.gravel, mid, true);
}

/** The water's surface over a pool, a few centimeters under the rim. */
export function waterSurface(ground: ProvingGround, p: PoolPiece): BufferGeometry {
  const m = new MeshBuilder(ground);
  const at = framer(p.x, p.y, p.heading);
  const a = p.length / 2;
  const w = p.width / 2;
  const z = -0.04;
  m.quad(at(-a, -w, z), at(-a, w, z), at(a, w, z), at(a, -w, z), PALETTE.water);
  return m.build();
}

function trunk(m: MeshBuilder, p: TrunkPiece): void {
  const g = new CylinderGeometry(p.radius * 0.85, p.radius, p.height, 7, 1, true);
  m.geometry(g, p.x, p.y, p.height / 2, PALETTE.timber);
  g.dispose();
}

/** A wolf den (WP-2.127): an arc of low rocks on its north side, no collision (D-824). */
function den(m: MeshBuilder, p: DenPiece): void {
  const rocks = [
    [-70, 5.2, 0.7],
    [-35, 5.8, 0.95],
    [0, 6.2, 1.1],
    [30, 5.6, 0.8],
    [62, 5.0, 0.6],
  ] as const;
  for (const [deg, r, size] of rocks) {
    const a = (deg * Math.PI) / 180;
    const g = new IcosahedronGeometry(size, 0);
    g.scale(1.2, 0.65, 1);
    m.geometry(g, p.x + Math.sin(a) * r, p.y + Math.cos(a) * r, size * 0.3, PALETTE.rockDark);
    g.dispose();
  }
}

function boulder(m: MeshBuilder, p: BoulderPiece): void {
  const g = new IcosahedronGeometry(p.radius, 0);
  g.scale(1, 0.7, 1);
  m.geometry(g, p.x, p.y, p.radius * 0.4, PALETTE.rock);
  g.dispose();
}

/**
 * The patch's ground: a grid of `cell` m squares on the sphere in a 10 m checker, with the
 * pools' squares left out (their basins fill them; a pool's outline lies on the grid).
 */
function patch(m: MeshBuilder, ground: ProvingGround, cell: number): void {
  const half = ground.layout.half;
  const n = Math.round((2 * half) / cell);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x0 = -half + i * cell;
      const y0 = -half + j * cell;
      const x1 = x0 + cell;
      const y1 = y0 + cell;
      if (ground.waterAt((x0 + x1) / 2, (y0 + y1) / 2) !== null) continue;
      const dark = (Math.floor(x0 / 10) + Math.floor(y0 / 10)) % 2 !== 0;
      m.quad(
        [x0, y0, 0],
        [x1, y0, 0],
        [x1, y1, 0],
        [x0, y1, 0],
        dark ? PALETTE.grassDark : PALETTE.grass,
      );
    }
  }
}

/** The whole proving ground but the water, in one geometry. */
export function provingGeometry(
  ground: ProvingGround,
  tuning: CharacterTuning = CHARACTER_TUNING,
): BufferGeometry {
  const m = new MeshBuilder(ground);
  patch(m, ground, 5);
  for (const p of ground.layout.pieces) {
    switch (p.kind) {
      case 'ramp':
        ramp(m, p, tuning);
        break;
      case 'box':
        box(m, p, tuning);
        break;
      case 'ledge':
        ledge(m, p);
        break;
      case 'bump':
        bump(m, p, ground);
        break;
      case 'pool':
        pool(m, p);
        break;
      case 'trunk':
        trunk(m, p);
        break;
      case 'boulder':
        boulder(m, p);
        break;
      case 'den':
        den(m, p);
        break;
    }
  }
  return m.build();
}

/** Where a piece's label stands: local (x, y) and its height over the patch's ground (m). */
export function labelSpot(p: { kind: string } & Record<string, unknown>): P3 | null {
  const n = (k: string) => p[k] as number;
  switch (p.kind) {
    case 'ramp':
      // Before its foot, head high, so it reads from the approach.
      return framer(n('x'), n('y'), n('heading'))(-1.2, 0, 2.4);
    case 'box':
      return [n('x'), n('y'), n('height') + 1.1];
    case 'ledge':
      return framer(n('x'), n('y'), n('heading'))(n('size') / 2 + 1, 0, n('height') + 1.2);
    case 'pool':
      return framer(n('x'), n('y'), n('heading'))(-n('length') / 2 - 1.5, 0, 1.8);
    case 'bump':
      return [n('x') + 2.2, n('y'), n('height') + 2.5];
    case 'den':
      return [n('x'), n('y') + 4, 2.2];
    default:
      return null;
  }
}
