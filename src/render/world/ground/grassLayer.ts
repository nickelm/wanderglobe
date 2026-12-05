/**
 * The painterly style study's grass carpet (WP-2.49, P-037): grass thick enough to hide the
 * ground near the camera, moving in the weather's wind, in three treatments the study renders
 * side by side. Off by default (`mode` 'off': the layer builds nothing and draws nothing); the
 * render preview's `GRASS` and `TREATMENTS`, the app's `?grass=` and the bench's trials turn it
 * on. WP-2.33 (D-118) is the carpet's eventual home; this is its study.
 *
 * - **The field.** A patch round the eye's ground point on a 1 m lattice of the cube face
 *   (so it stays put as the eye moves), rebuilt when the eye has moved FIELD_STEP: each node's
 *   height on the finest facets (`displaySurfaceAt`, where the walker stands), the open
 *   ground's color (the tile's vertex color, as the cover's tufts take it), and how much grass
 *   grows there, 0..1: none in water, on roads (the cover's road profile), on a planned town's
 *   streets, buildings and courtyards, under closed forest, little on fields, on steep ground
 *   or where the ground is not green.
 * - **(G1) Clumps.** Instances of one clump of seven wide, blunt blades (42 triangles), on a
 *   jittered lattice of the cube face at `spacing`, out to `range`, each kept by the field's
 *   grass there, sized by it, shrinking into the ground over the last 30% of the range. Dark at
 *   the base, light at the tip, in the ground's color, a tone per blade; lit as one rounded mass
 *   (the normal bent to the vertical) with light through the blades against the sun.
 * - **(G2) Shells.** The field's patch drawn SHELLS times, each layer a little higher, cut by a
 *   lattice of blade sections (14 cm cells) that narrow and thin out with height; the layers
 *   sink into the ground and thin out over the last third of their range, so the carpet ends
 *   in the painted ground without a line.
 * - **Wind.** The weather's air at the eye's ground point (`airVelocity`), across the ground;
 *   gusts roll over the meadow as waves along the wind (WIND_WAVE and a longer swell), each
 *   clump fluttering at its own phase, as the cover's tufts do.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  mx_cell_noise_vec3,
  normalize,
  positionWorld,
  pow,
  sin,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { tileForDirection, tileKeyString, TILE_TEXELS } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import { airVelocity } from '../../../world/weather/wind';
import { FARMABLE_BIOMES, srgbToLinear } from '../../common/palette';
import { habitabilityAt } from '../../common/habitabilityTexture';
import {
  colorFor,
  lakeSampler,
  mapSample,
  materialAt,
  organicMaterialAt,
} from '../../common/terrain/tileMesh';
import { treeDataTile } from '../forest/forestLayer';
import { TOWN_GREEN } from '../city/cityLayer';
import { coverClass } from '../infra/roadProfile';
import type { InfraScene } from '../infra/infraScene';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import type { CoverAir } from './groundCoverLayer';

type V3 = Node<'vec3'>;
type F = Node<'float'>;

export type GrassMode = 'off' | 'g1' | 'g1d' | 'g2' | 'mix';
export const GRASS_MODES: readonly GrassMode[] = ['off', 'g1', 'g1d', 'g2', 'mix'];

/** Each treatment: clumps' lattice spacing (m) and range (m), shells' range (m; 0 none). */
export const GRASS_TREATMENTS: Readonly<
  Record<Exclude<GrassMode, 'off'>, { spacing: number; clumps: number; shells: number }>
> = {
  // G1 at two densities: about 3.3 and 7 clumps per square meter.
  g1: { spacing: 0.55, clumps: 30, shells: 0 },
  g1d: { spacing: 0.38, clumps: 40, shells: 0 },
  // G2: shells alone.
  g2: { spacing: 0, clumps: 0, shells: 60 },
  // G1 near, G2 beyond: clumps to 20 m over shells to 60 m.
  mix: { spacing: 0.42, clumps: 20, shells: 60 },
};

/** The field's lattice (m) and how far the eye moves before it is rebuilt (m). */
const FIELD_CELL = 1;
const FIELD_STEP = 4;
/** Shell layers and the shells' height (m). */
export const SHELLS = 12;
const SHELL_HEIGHT = 0.36;
/** Blade sections per meter in the shells. */
const SHELL_CELLS = 7;
/** A clump's blades, segments per blade, its height (m) at scale 1. */
const BLADES = 7;
const SEGMENTS = 3;
const CLUMP_HEIGHT = 0.42;
/** Wind: tip lean per m/s and its most, the gusts' wave lengths (m). */
const LEAN_PER_SPEED = 0.05;
const MAX_LEAN = 0.8;
const WIND_WAVE = 9;
const WIND_SWELL = 31;
/** A town green's ground (sRGB `#7FA860`, cityGround.ts), linear. */
const TOWN_GREEN_COLOR = [0x7f, 0xa8, 0x60].map((c) => srgbToLinear(c / 255));
/** Part I's middle grassland shade (sRGB `#7A8C4A`), for fields with no data yet. */
const FALLBACK: [number, number, number] = [0.195, 0.262, 0.07];

/** The blades' shade at the base and at the tip, and how much more saturated than the ground. */
const BASE_SHADE = 0.42;
const TIP_SHADE = 1.08;
const SATURATION = 1.3;

/** The ground's color a little more saturated: grass greener than the ground it hides. */
function saturate(c: V3): V3 {
  const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return max(mix(vec3(l), c, SATURATION), vec3(0)) as V3;
}

/** A small integer hash to 0..1. */
function hash2(i: number, j: number, k: number): number {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The clump model: BLADES wide, blunt blades, each SEGMENTS quads tall, leaning out. */
export function clumpGeometry(): BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const tip: number[] = [];
  const tone: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const yaw = (b / BLADES) * 2 * Math.PI + hash2(b, 1, 7) * 0.7;
    const out = [Math.cos(yaw), Math.sin(yaw)];
    const side = [-out[1]!, out[0]!];
    const root = 0.03 + 0.08 * hash2(b, 2, 7);
    const lean = 0.18 + 0.3 * hash2(b, 3, 7);
    const tall = CLUMP_HEIGHT * (0.7 + 0.3 * hash2(b, 4, 7)) * (b === 0 ? 1.1 : 1);
    const width = 0.075 + 0.03 * hash2(b, 5, 7);
    const t0 = hash2(b, 6, 7);
    const row = (k: number) => {
      const t = k / SEGMENTS;
      const reach = root + lean * tall * t ** 1.6;
      // Wide to the tip, then blunt: the last row narrows to just over half.
      const w = width * (k === SEGMENTS ? 0.55 : 1 - 0.15 * t);
      const cx = out[0]! * reach;
      const cz = out[1]! * reach;
      const y = tall * t * (1 - 0.18 * t * lean);
      return {
        a: [cx - side[0]! * w * 0.5, y, cz - side[1]! * w * 0.5],
        b: [cx + side[0]! * w * 0.5, y, cz + side[1]! * w * 0.5],
        t,
      };
    };
    // The blade faces out and up: a rounded clump lights as a mass.
    const n = [out[0]! * 0.6, 0.8, out[1]! * 0.6];
    for (let k = 0; k < SEGMENTS; k++) {
      const r0 = row(k);
      const r1 = row(k + 1);
      for (const [p, t] of [
        [r0.a, r0.t],
        [r0.b, r0.t],
        [r1.b, r1.t],
        [r0.a, r0.t],
        [r1.b, r1.t],
        [r1.a, r1.t],
      ] as const) {
        pos.push(...(p as number[]));
        nrm.push(...n);
        tip.push(t as number);
        tone.push(t0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('bladeT', new BufferAttribute(new Float32Array(tip), 1));
  g.setAttribute('bladeTone', new BufferAttribute(new Float32Array(tone), 1));
  return g;
}

/** The field round the eye: nodes on the cube face's 1 m lattice. */
interface Field {
  face: number;
  /** Lattice index of node (0, 0) and nodes across. */
  i0: number;
  j0: number;
  n: number;
  /** Per node: position relative to the anchor (3), up (3), color (3), grass. */
  pos: Float32Array;
  up: Float32Array;
  color: Float32Array;
  grass: Float32Array;
  /** Nodes per unit of the face's uv. */
  scale: number;
}

export class GrassLayer {
  readonly group = new Group();
  /** The treatment drawn; 'off' draws nothing (the default). */
  mode: GrassMode = 'off';
  readonly stats = { clumps: 0, shellTriangles: 0, fieldMs: 0, clumpMs: 0, triangles: 0 };
  private built: GrassMode = 'off';
  private materials: { clump: MeshBasicNodeMaterial; shell: MeshBasicNodeMaterial } | null = null;
  private clumps: Mesh | null = null;
  private shells: Mesh | null = null;
  private readonly clumpModel = clumpGeometry();
  private field: Field | null = null;
  private readonly anchor = new Vec3d();
  private builtAt: Vec3d | null = null;
  private infra: InfraScene | null = null;
  /** A planned town's grass at a direction (the city layer's `grassTester`). */
  townGrass:
    ((center: Readonly<Vec3d>, reach: number) => ((d: Readonly<Vec3d>) => number) | null) | null =
    null;
  private readonly air = {
    time: uniform(0),
    wind: uniform(new Vector3()),
    range: uniform(30),
    shellRange: uniform(60),
  };

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
  ) {}

  setInfrastructure(scene: InfraScene | null): void {
    this.infra = scene;
    this.builtAt = null;
  }

  /** Builds and places the carpet round `eye`. Call once per frame after the terrain. */
  update(eye: Readonly<Vec3d>, heightAboveGround: number, air?: CoverAir): void {
    const opts = this.terrain.meshOptions();
    const show =
      this.mode !== 'off' && opts !== null && opts.mode === 'biome' && heightAboveGround < 60;
    this.group.visible = show;
    if (!show) {
      // Hidden: nothing drawn, and the field is built afresh when it shows again.
      this.built = 'off';
      this.stats.clumps = 0;
      this.stats.triangles = 0;
      return;
    }
    this.materials ??= {
      clump: this.clumpMaterial(),
      shell: this.shellMaterial(),
    };
    const t = GRASS_TREATMENTS[this.mode as Exclude<GrassMode, 'off'>];
    const R = opts.radius;
    const ground = eye
      .clone()
      .normalize()
      .scale(eye.length() - Math.max(0, heightAboveGround));
    if (this.built !== this.mode || !this.builtAt || this.builtAt.distanceTo(ground) > FIELD_STEP) {
      const reach = Math.max(t.clumps, t.shells) + 2;
      const f0 = performance.now();
      this.anchor.copy(ground);
      this.field = this.buildField(ground, reach, R);
      const f1 = performance.now();
      this.stats.fieldMs = f1 - f0;
      if (this.field) {
        this.builtAt = ground.clone();
        this.built = this.mode;
        this.fillClumps(t.spacing, t.clumps);
        this.fillShells(t.shells);
        this.stats.clumpMs = performance.now() - f1;
      }
    }
    this.air.range.value = t.clumps;
    this.air.shellRange.value = t.shells;
    this.updateAir(ground, R, air);
    for (const m of [this.clumps, this.shells]) if (m) placeCameraRelative(m, this.anchor, eye);
    this.stats.triangles =
      (this.clumps?.visible ? this.stats.clumps * BLADES * SEGMENTS * 2 : 0) +
      (this.shells?.visible ? this.stats.shellTriangles : 0);
  }

  private updateAir(ground: Vec3d, R: number, a?: CoverAir): void {
    this.air.time.value += a?.dt ?? 0;
    const w = airVelocity(a?.view ?? null, ground, R, a?.gameTime ?? 0, 0.5, new Vec3d());
    this.air.wind.value.set(w.x, w.y, w.z);
  }

  /** The field's nodes within `reach` of the ground point; null until the data has loaded. */
  private buildField(ground: Vec3d, reach: number, R: number): Field | null {
    const up0 = ground.clone().normalize();
    const uv = directionToCubeFace(up0);
    const scale = ((Math.PI / 2) * R) / FIELD_CELL;
    const n = 2 * Math.ceil(reach / FIELD_CELL) + 1;
    const i0 = Math.floor(uv.u * scale) - (n >> 1);
    const j0 = Math.floor(uv.v * scale) - (n >> 1);
    const pos = new Float32Array(n * n * 3);
    const up = new Float32Array(n * n * 3);
    const color = new Float32Array(n * n * 3);
    const grass = new Float32Array(n * n);
    // Roads and pavement keep the grass off; a town's built-up ground is the plan's to say.
    const clear = this.infra?.clearTester(up0, reach, true) ?? null;
    const town = this.townGrass?.(up0, reach) ?? null;
    const tuft = coverClass('cover-tuft');
    const opts = this.terrain.meshOptions()!;
    const tiles = new Map<string, { data: TileData; lake: (sx: number, sy: number) => number }>();
    const d = new Vec3d();
    let missing = 0;
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = b * n + a;
        cubeFaceUvToDirection(uv.face, (i0 + a) / scale, (j0 + b) / scale, d);
        const h = this.terrain.displaySurfaceAt(d) ?? 0;
        const r = R + h;
        pos[k * 3] = d.x * r - ground.x;
        pos[k * 3 + 1] = d.y * r - ground.y;
        pos[k * 3 + 2] = d.z * r - ground.z;
        up[k * 3] = d.x;
        up[k * 3 + 1] = d.y;
        up[k * 3 + 2] = d.z;
        // The ground's facts at the node, from the level-9 tile's view of its data.
        const t = tileForDirection(d, 9);
        const key = tileKeyString(t);
        let tile = tiles.get(key);
        if (!tile) {
          const data = this.terrain.dataTile(treeDataTile(t));
          if (data) tiles.set(key, (tile = { data, lake: lakeSampler(t, data) }));
          else this.terrain.requestDataTile(treeDataTile(t), 1);
        }
        if (!tile || h <= 0.05) {
          if (!tile) missing++;
          color.set(FALLBACK, k * 3);
          grass[k] = 0;
          continue;
        }
        const size = TILE_TEXELS << t.level;
        const cuv = directionToCubeFace(d);
        const sx = cuv.u * size - t.x * TILE_TEXELS;
        const sy = cuv.v * size - t.y * TILE_TEXELS;
        const [fx, fy] = mapSample(t, tile.data.key, sx, sy);
        const mat = organicMaterialAt(tile.data, t, Math.floor(sx), Math.floor(sy), fx, fy);
        const forest = (materialAt(tile.data, fx, fy) >>> 24) / 255;
        const rgb = colorFor('biome', h, mat, t.level, false, opts.reliefScale);
        // The cover's tint at a middling moisture (landShading.ts).
        color[k * 3] = srgbToLinear(rgb[0]);
        color[k * 3 + 1] = srgbToLinear(rgb[1]) * 1.015;
        color[k * 3 + 2] = srgbToLinear(rgb[2]) * 0.9;
        let g = smooth(0.015, 0.06, rgb[1] - Math.max(rgb[0], rgb[2]));
        g *= smooth(0.6, 0.3, forest);
        const hab = this.infra
          ? habitabilityAt(this.infra.habitability, this.infra.habitabilityResolution, d)
          : 0;
        const farm = smooth(0.25, 0.45, hab) * (FARMABLE_BIOMES.has(mat & 0xff) ? 1 : 0);
        g *= 1 - 0.85 * farm;
        // A planned town's greens and parks grow grass whatever the cell's forest or fields,
        // in the green the ground draws there (cityGround.ts); its streets and houses none.
        const tw = town ? town(d) : 1;
        if (tw >= TOWN_GREEN) {
          g = 1;
          color.set(TOWN_GREEN_COLOR, k * 3);
        } else g *= tw;
        const level = tile.lake(sx, sy);
        if (level > NO_LAKE / 2 && level > h - 0.1) g = 0;
        if (g > 0 && clear?.(d, 0.5, tuft)) g = 0;
        grass[k] = g;
      }
    if (missing > n * n * 0.5) return null;
    // Steep ground keeps less: the slope from the neighbors' heights.
    const slope = new Float32Array(grass);
    for (let b = 1; b < n - 1; b++)
      for (let a = 1; a < n - 1; a++) {
        const k = b * n + a;
        const dh = (k1: number, k2: number) => {
          const ux = up[k * 3]!;
          const uy = up[k * 3 + 1]!;
          const uz = up[k * 3 + 2]!;
          return (
            (pos[k1 * 3]! - pos[k2 * 3]!) * ux +
            (pos[k1 * 3 + 1]! - pos[k2 * 3 + 1]!) * uy +
            (pos[k1 * 3 + 2]! - pos[k2 * 3 + 2]!) * uz
          );
        };
        const s = Math.hypot(dh(k + 1, k - 1), dh(k + n, k - n)) / (2 * FIELD_CELL);
        slope[k] = grass[k]! * smooth(1.1, 0.7, s);
      }
    return { face: uv.face, i0, j0, n, pos, up, color, grass: slope, scale };
  }

  /** The clumps on the jittered lattice at `spacing`, within `range` of the ground point. */
  private fillClumps(spacing: number, range: number): void {
    const f = this.field!;
    if (spacing <= 0 || range <= 0) {
      if (this.clumps) this.clumps.visible = false;
      this.stats.clumps = 0;
      return;
    }
    const per = FIELD_CELL / spacing;
    const ci0 = Math.ceil(f.i0 * per);
    const cj0 = Math.ceil(f.j0 * per);
    const cn = Math.floor((f.n - 1) * per);
    const base: number[] = [];
    const up: number[] = [];
    const color: number[] = [];
    const params: number[] = [];
    const range2 = range * range;
    const node = new Float32Array(10);
    for (let j = 0; j < cn; j++)
      for (let i = 0; i < cn; i++) {
        const gi = ci0 + i;
        const gj = cj0 + j;
        const jx = hash2(gi, gj, 1);
        const jy = hash2(gi, gj, 2);
        // Field coordinates of the clump.
        const fx = (gi + jx) / per - f.i0;
        const fy = (gj + jy) / per - f.j0;
        if (!this.sample(fx, fy, node)) continue;
        const dx = node[0]!;
        const dy = node[1]!;
        const dz = node[2]!;
        const ux = node[3]!;
        const uy = node[4]!;
        const uz = node[5]!;
        // Distance along the ground from the ground point (the anchor).
        const along2 = dx * dx + dy * dy + dz * dz;
        if (along2 > range2) continue;
        const g = node[9]!;
        if (hash2(gi, gj, 3) > g * 1.15) continue;
        base.push(dx, dy, dz);
        up.push(ux, uy, uz);
        color.push(node[6]!, node[7]!, node[8]!);
        params.push(
          (0.8 + 0.45 * hash2(gi, gj, 4)) * (0.55 + 0.45 * Math.min(1, g * 1.3)),
          hash2(gi, gj, 5) * 2 * Math.PI,
          hash2(gi, gj, 6),
          0.85 + 0.3 * hash2(gi, gj, 7),
        );
      }
    const count = base.length / 3;
    this.stats.clumps = count;
    if (this.clumps) {
      this.group.remove(this.clumps);
      this.clumps.geometry.dispose();
    }
    const g = new InstancedBufferGeometry();
    for (const name of ['position', 'normal', 'bladeT', 'bladeTone'])
      g.setAttribute(name, this.clumpModel.getAttribute(name));
    g.setAttribute('iBase', new InstancedBufferAttribute(new Float32Array(base), 3));
    g.setAttribute('iUp', new InstancedBufferAttribute(new Float32Array(up), 3));
    g.setAttribute('iColor', new InstancedBufferAttribute(new Float32Array(color), 3));
    g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(params), 4));
    g.instanceCount = count;
    this.clumps = new Mesh(g, this.materials!.clump);
    this.clumps.frustumCulled = false;
    this.clumps.visible = count > 0;
    this.group.add(this.clumps);
  }

  /** Bilinear field values at field coordinates (x, y): position, up, color, grass. */
  private sample(x: number, y: number, out: Float32Array): boolean {
    const f = this.field!;
    const a = Math.floor(x);
    const b = Math.floor(y);
    if (a < 0 || b < 0 || a >= f.n - 1 || b >= f.n - 1) return false;
    const u = x - a;
    const v = y - b;
    const k00 = b * f.n + a;
    const w = [
      [k00, (1 - u) * (1 - v)],
      [k00 + 1, u * (1 - v)],
      [k00 + f.n, (1 - u) * v],
      [k00 + f.n + 1, u * v],
    ] as const;
    out.fill(0);
    for (const [k, wt] of w) {
      for (let c = 0; c < 3; c++) {
        out[c] += f.pos[k * 3 + c]! * wt;
        out[3 + c] += f.up[k * 3 + c]! * wt;
        out[6 + c] += f.color[k * 3 + c]! * wt;
      }
      out[9] += f.grass[k]! * wt;
    }
    return true;
  }

  /** The shells: the field's patch as triangles, drawn SHELLS times. */
  private fillShells(range: number): void {
    const f = this.field!;
    if (this.shells) {
      this.group.remove(this.shells);
      this.shells.geometry.dispose();
      this.shells = null;
    }
    this.stats.shellTriangles = 0;
    if (range <= 0) return;
    const n = f.n;
    const flat = new Float32Array(n * n * 2);
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        // Lattice meters, wrapped so float32 keeps the blade cells sharp.
        flat[(b * n + a) * 2] = ((((f.i0 + a) % 4096) + 4096) % 4096) * FIELD_CELL;
        flat[(b * n + a) * 2 + 1] = ((((f.j0 + b) % 4096) + 4096) % 4096) * FIELD_CELL;
      }
    const index: number[] = [];
    for (let b = 0; b < n - 1; b++)
      for (let a = 0; a < n - 1; a++) {
        const k = b * n + a;
        // Skip quads with no grass at any corner.
        if (f.grass[k]! + f.grass[k + 1]! + f.grass[k + n]! + f.grass[k + n + 1]! <= 0) continue;
        // A quad across the lattice's wrap would smear the blade cells.
        if (flat[(k + 1) * 2]! < flat[k * 2]! || flat[(k + n) * 2 + 1]! < flat[k * 2 + 1]!)
          continue;
        index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(f.pos, 3));
    g.setAttribute('gUp', new BufferAttribute(f.up, 3));
    g.setAttribute('gColor', new BufferAttribute(f.color, 3));
    g.setAttribute('gGrass', new BufferAttribute(f.grass, 1));
    g.setAttribute('gFlat', new BufferAttribute(flat, 2));
    g.setIndex(index);
    g.instanceCount = SHELLS;
    this.stats.shellTriangles = (index.length / 3) * SHELLS;
    this.shells = new Mesh(g, this.materials!.shell);
    this.shells.frustumCulled = false;
    this.group.add(this.shells);
  }

  /** The wind's sway at a ground point: lean (m per m of height) along the breeze, and its drop. */
  private sway(foot: V3, up: V3, phase: F): { along: V3; lean: F } {
    const air = this.air;
    const breeze = air.wind.sub(up.mul(dot(air.wind, up)));
    const speed = length(breeze);
    const dir = breeze.div(max(speed, 1e-3));
    const x = dot(foot, dir);
    const t = air.time.mul(speed.mul(0.25).add(1.2));
    // Gusts roll along the wind: a wave and a slower swell.
    const waves = sin(
      x
        .div(WIND_WAVE)
        .mul(2 * Math.PI)
        .sub(t),
    )
      .mul(0.22)
      .add(
        sin(
          x
            .div(WIND_SWELL)
            .mul(2 * Math.PI)
            .sub(t.mul(0.45)),
        ).mul(0.18),
      )
      .add(0.7);
    const gust = speed.mul(waves);
    const flutter = sin(air.time.mul(gust.mul(0.3).add(5)).add(phase.mul(40))).mul(
      min(gust, 15).mul(0.012).add(0.025),
    );
    const lean = min(gust.mul(LEAN_PER_SPEED), MAX_LEAN).add(flutter);
    return { along: dir as V3, lean: lean as F };
  }

  private clumpMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const base = attribute('iBase', 'vec3');
    const up = normalize(attribute('iUp', 'vec3')) as V3;
    const params = attribute('iParams', 'vec4'); // scale, angle, phase, shade
    const local = attribute('position', 'vec3');
    const tipT = attribute('bladeT', 'float');
    const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
    const t1 = cross(up, t0);
    const ax = t0.mul(cos(params.y)).add(t1.mul(sin(params.y)));
    const az = t0.mul(sin(params.y)).sub(t1.mul(cos(params.y)));
    const apIn = varyingProperty('vec3', 'vGrassInscatter');
    const apTr = varyingProperty('vec3', 'vGrassTransmittance');
    m.positionNode = Fn(() => {
      const dist = modelWorldMatrix.mul(vec4(base, 1)).xyz.length();
      // Shrink into the ground over the last 30% of the range.
      const k = clamp(this.air.range.sub(dist).div(this.air.range.mul(0.3)), 0, 1);
      const s = params.x.mul(k.mul(k).mul(k.mul(-2).add(3)));
      const { along, lean } = this.sway(base as V3, up, params.z as F);
      const tall = s.mul(CLUMP_HEIGHT);
      const w = tipT.mul(tipT);
      const bend = along
        .mul(lean.mul(tall).mul(w))
        .sub(up.mul(lean.mul(lean).mul(0.5).mul(tall).mul(w)));
      const p = base
        .add(ax.mul(local.x).add(up.mul(local.y)).add(az.mul(local.z)).mul(s))
        .add(bend);
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, 3);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return p;
    })();
    const n0 = attribute('normal', 'vec3');
    const normal = normalize(ax.mul(n0.x).add(up.mul(n0.y)).add(az.mul(n0.z)));
    // Lit as a rounded mass: the blade's normal bent most of the way to the vertical.
    const bent = normalize(mix(normal, up, 0.55)) as V3;
    const tone = mix(0.86, 1.14, attribute('bladeTone', 'float')).mul(params.w);
    const shade = mix(BASE_SHADE, TIP_SHADE, pow(tipT, 0.8));
    const albedo = saturate(attribute('iColor', 'vec3') as V3)
      .mul(tone)
      .mul(shade) as V3;
    m.colorNode = Fn(() => {
      const lit = L.shadeDiffuse(albedo, bent, positionWorld as V3);
      // Light through the blades with the sun behind them, most at the tips.
      const toEye = normalize(positionWorld.negate());
      const through = max(dot(toEye.negate(), L.sunDirection), 0)
        .mul(max(dot(up, L.sunDirection), 0))
        .mul(tipT)
        .mul(0.35);
      const glow = albedo.mul(L.sunlightAt(L.planetPosition(positionWorld as V3))).mul(through);
      return L.applyAerial(lit.add(glow) as V3, apIn as V3, apTr as V3);
    })();
    return m;
  }

  private shellMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const up = normalize(attribute('gUp', 'vec3')) as V3;
    const grass = attribute('gGrass', 'float');
    const layerV = varyingProperty('float', 'vShellLayer');
    const fadeV = varyingProperty('float', 'vShellFade');
    m.positionNode = Fn(() => {
      const p0 = attribute('position', 'vec3');
      const dist = modelWorldMatrix.mul(vec4(p0, 1)).xyz.length();
      const range = this.air.shellRange;
      // The layers sink into the ground over the last third of the range.
      const fade = clamp(range.sub(dist).div(range.mul(0.33)), 0, 1);
      const layer = float(instanceIndex).add(1).div(SHELLS);
      layerV.assign(layer);
      fadeV.assign(fade.mul(grass));
      const height = layer
        .mul(SHELL_HEIGHT)
        .mul(fade)
        .mul(min(grass.mul(1.4), 1));
      const { along, lean } = this.sway(p0 as V3, up, float(0) as F);
      const w = layer.mul(layer);
      return p0.add(up.mul(height)).add(along.mul(lean.mul(SHELL_HEIGHT).mul(w).mul(fade)));
    })();
    m.colorNode = Fn(() => {
      const layer = layerV;
      const c = attribute('gFlat', 'vec2').mul(SHELL_CELLS);
      const cell = floor(c);
      const r = mx_cell_noise_vec3(vec3(cell, 0.5));
      const a = r.x.mul(Math.PI);
      const dir = vec2(cos(a), sin(a));
      const f = fract(c).sub(0.5);
      // A wide, blunt blade's section: an ellipse narrowing with height.
      const q = vec2(dot(f, dir), dot(f, vec2(dir.y.negate(), dir.x)));
      const d = length(q.mul(vec2(1, 2.2)));
      const tall = mix(0.45, 1, r.y).mul(fadeV);
      If(
        d.greaterThan(float(0.46).mul(float(1).sub(layer.mul(0.4)))).or(layer.greaterThan(tall)),
        () => {
          Discard();
        },
      );
      const h = clamp(layer.div(max(tall, 1e-3)), 0, 1);
      const albedo = saturate(attribute('gColor', 'vec3') as V3)
        .mul(mix(BASE_SHADE, TIP_SHADE, pow(h, 0.8)))
        .mul(mix(0.88, 1.12, r.z)) as V3;
      return L.shadeDiffuse(albedo, up, positionWorld as V3);
    })();
    return m;
  }

  dispose(): void {
    for (const mesh of [this.clumps, this.shells]) mesh?.geometry.dispose();
    this.materials?.clump.dispose();
    this.materials?.shell.dispose();
    this.clumpModel.dispose();
  }
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
