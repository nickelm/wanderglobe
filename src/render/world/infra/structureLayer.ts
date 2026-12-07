/**
 * Instanced buildings near the camera: town clusters scaled by population and
 * industrial plants with stacks. Every building is an instance of a model built
 * from a spec (render/common/models), turned and scaled per instance, one
 * instanced mesh per model and tile.
 *
 * - Placed per level-8 tile within `range` of the camera and below
 *   `maxAltitude`, like the trees, on the same level-9 surface.
 * - **Towns:** candidates on a jittered 45 m lattice from
 *   rng(seed, "buildings").fork(tileKey); every candidate draws all its
 *   values. A candidate is kept with probability 0.55 × exp(−2 (d / r)²)
 *   within the town's urban extent, r its radius toward the candidate
 *   (the urban polygon), off roads and water. Houses in the outskirts,
 *   townhouses in town cores, stone tower houses among them in city cores (the
 *   settlement kit, WP-2.4d).
 * - **Works yards:** a fixed layout per site from rng(seed, "buildings").fork(site
 *   key), workshops, kilns and granaries; a building is placed by the tile that
 *   contains it.
 * - Buildings keep their real size; only the ground point is exaggerated.
 */
import {
  BackSide,
  BufferAttribute,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  cos,
  cross,
  dot,
  float,
  Fn,
  max,
  modelWorldMatrix,
  mul,
  normalize,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { rng } from '../../../core/rng';
import type { Rng, WorldSeed } from '../../../core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import { treeDataTile } from '../forest/forestLayer';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { lakeSampler, surfaceSampler } from '../../common/terrain/tileMesh';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { instanceExtent, instanceSphere } from '../instanceBounds';
import type { InstanceExtent } from '../instanceBounds';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { nightFactor } from './roadShading';
import { offsetPoint, townRadiusToward, urbanRadius } from './infraScene';
import { buildable, townLocal } from './urbanPattern';

/** Half-size (m) a town building keeps clear of the urban ground's streets. */
const TOWN_MARGIN = 7;
import { INK_LINEAR, libraryModel } from '../../common/models/threeModel';
import {
  inkScale,
  inkShown,
  painterly,
  softNormals,
  styledInk,
  styledSurface,
} from '../../common/models/painterly';

/** The painterly study's soft normals of a library model (WP-2.49), shared by its tiles. */
const softCache = new Map<string, BufferAttribute>();
function softAttribute(id: string): BufferAttribute {
  let a = softCache.get(id);
  if (!a) {
    const m = libraryModel(id);
    softCache.set(id, (a = new BufferAttribute(softNormals(m.position, m.normal), 3)));
  }
  return a;
}
import { LIGHT_FLOATS, LIGHT_KINDS, lightPointMaterial, lightQuad } from './lightPoints';
import type { BuiltSite, InfraScene } from './infraScene';
import { castShadows } from '../lighting/objectShadow';

type V3 = Node<'vec3'>;

export const BUILDING_TILE_LEVEL = 8;
/** Level whose surface the structures stand on: the finest mesh's (WP-2.14c). */
const GROUND_LEVEL = MAX_TILE_LEVEL;
const LATTICE = 45;

/** Per instance: base xyz (relative to origin), up xyz, ground height, angle, scale x, y, z, tint. */
export const BUILDING_FLOATS = 12;

/** Building models from the spec library. */
export const BUILDING_MODELS = [
  'house',
  'house-large',
  'townhouse',
  'tower-house',
  'granary',
  'workshop',
  'kiln',
] as const;
export type BuildingModel = (typeof BUILDING_MODELS)[number];

export interface BuildingInstances {
  tile: TileKey;
  origin: Vec3d;
  /** BUILDING_FLOATS per instance, by model. */
  data: Map<BuildingModel, Float32Array>;
  /** Night lights, LIGHT_FLOATS each (lightPoints.ts): emissive anchors. */
  lights: Float32Array;
}

/** Share of town buildings with a lit window at night. */
export const LIT_WINDOWS = 0.55;

/** A stable 0..1 hash of a direction, for choices that must not draw from a stream. */
function directionHash(d: Readonly<Vec3d>): number {
  const x = Math.sin(d.x * 12_989.8 + d.y * 78_233.1 + d.z * 37_719.3) * 43_758.5453;
  return x - Math.floor(x);
}

interface Building {
  d: Vec3d;
  model: BuildingModel;
  /** Shader angle (see `angleForHeading`). */
  angle: number;
  scale: [number, number, number];
  /** Brightness multiplier for variety. */
  tint: number;
}

/**
 * The instance angle that points a model's +x (its front) along a compass heading
 * (rad clockwise from north). The shader measures angles from its own tangent pair,
 * west then south (see the material).
 */
export function angleForHeading(heading: number): number {
  return -Math.PI / 2 - heading;
}

function townBuilding(r: Rng, core: boolean, city: boolean): Omit<Building, 'd'> {
  const tall = core && city && r.chance(0.3);
  const block = !tall && core && r.chance(city ? 0.7 : 0.35);
  const large = !tall && !block && r.chance(0.35);
  const s = r.range(0.8, 1.3);
  const angle = r.range(0, 2 * Math.PI);
  const tint = r.range(0.85, 1.12);
  if (tall) return { model: 'tower-house', angle, scale: [s, r.range(0.8, 1.2), s], tint };
  if (block) return { model: 'townhouse', angle, scale: [s, r.range(0.9, 1.15), s], tint };
  return { model: large ? 'house-large' : 'house', angle, scale: [s, s, s], tint };
}

/** Fixed buildings of a works yard (all of them, wherever they fall). */
function siteBuildings(site: BuiltSite, radius: number, seed: WorldSeed): Building[] {
  const r = rng(seed, 'buildings').fork(site.key);
  const out: Building[] = [];
  const p = site.point;
  const h = site.heading;
  const at = (along: number, across: number) => offsetPoint(p, h, along, across, radius);
  const put = (d: Vec3d, model: BuildingModel, heading: number) =>
    out.push({ d, model, angle: angleForHeading(heading), scale: [1, 1, 1], tint: 1 });
  if (site.kind === 'industry') {
    const halls = 6 + r.int(6);
    for (let i = 0; i < halls; i++) {
      out.push({
        d: at(r.range(-150, 150), r.range(-100, 100)),
        model: 'workshop',
        angle: angleForHeading(h),
        scale: [r.range(0.8, 1.3), r.range(0.9, 1.2), r.range(0.9, 1.2)],
        tint: r.range(0.85, 1.1),
      });
    }
    const kilns = 1 + r.int(3);
    for (let i = 0; i < kilns; i++) {
      out.push({
        d: at(r.range(-80, 80), r.range(-60, 60)),
        model: 'kiln',
        angle: 0,
        scale: [1, r.range(0.9, 1.2), 1],
        tint: 1,
      });
    }
    const granaries = r.int(4);
    for (let i = 0; i < granaries; i++) put(at(r.range(-200, -160), -45 + i * 30), 'granary', 0);
  }
  return out;
}

/**
 * The world directions of an instance's model +x (`ax`) and +z (`az`) at unit
 * direction `up` for shader angle `angle`: the material's frame, in float64.
 */
export function instanceAxes(up: Readonly<Vec3d>, angle: number, ax: Vec3d, az: Vec3d): void {
  const t0 = new Vec3d(up.x, up.y, up.z).cross(new Vec3d(0.0001, 1, 0.0002)).normalize();
  const t1 = new Vec3d(up.x, up.y, up.z).cross(t0);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  ax.set(0, 0, 0).addScaled(t0, c).addScaled(t1, s);
  az.set(0, 0, 0).addScaled(t0, s).addScaled(t1, -c);
}

/** Places the buildings of level-8 tile `t`, deterministically. Pure: no GPU. */
export function placeBuildings(
  t: TileKey,
  data: TileData,
  opts: MeshOptions,
  scene: InfraScene,
  seed: WorldSeed,
  townsOn = true,
): BuildingInstances {
  const R = opts.radius;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  const center = cubeFaceUvToDirection(
    t.face,
    (t.x + 0.5) / (1 << t.level),
    (t.y + 0.5) / (1 << t.level),
  );
  const origin = center.clone().scale(R);
  const tileRadius = (TILE_TEXELS * sampleM) / Math.SQRT2 + 200;
  const sites = scene.sitesNear(center, tileRadius);
  const out = new Map<BuildingModel, number[]>();
  const lights: number[] = [];
  const result = (): BuildingInstances => ({
    tile: t,
    origin,
    data: new Map([...out].map(([m, v]) => [m, Float32Array.from(v)])),
    lights: Float32Array.from(lights),
  });
  const pushLight = (d: Vec3d, h: number, offset: Vec3d, kind: string) => {
    const k = LIGHT_KINDS[kind];
    if (!k) return;
    lights.push(
      d.x * R - origin.x,
      d.y * R - origin.y,
      d.z * R - origin.z,
      d.x,
      d.y,
      d.z,
      offset.x,
      offset.y,
      offset.z,
      h,
      ...k.color,
      k.size,
    );
  };
  if (sites.length === 0) return result();
  const ground = surfaceSampler(t, GROUND_LEVEL, data, opts);
  const lake = lakeSampler(t, data);
  const uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>;
  /** Ground height under `d` if this tile places it (on dry land), else null. */
  const groundAt = (d: Vec3d): number | null => {
    directionToCubeFace(d, uv);
    if (uv.face !== t.face) return null;
    const sx = uv.u * size - t.x * TILE_TEXELS;
    const sy = uv.v * size - t.y * TILE_TEXELS;
    if (sx < 0 || sy < 0 || sx >= TILE_TEXELS || sy >= TILE_TEXELS) return null;
    const h = ground(sx, sy, d);
    const level = lake(sx, sy);
    if (h <= 0 || (level > NO_LAKE / 2 && level > h)) return null;
    return h;
  };
  const ax = new Vec3d();
  const az = new Vec3d();
  const off = new Vec3d();
  const emit = (b: Building, town = false) => {
    const h = groundAt(b.d);
    if (h === null) return;
    let list = out.get(b.model);
    if (!list) out.set(b.model, (list = []));
    list.push(
      b.d.x * R - origin.x,
      b.d.y * R - origin.y,
      b.d.z * R - origin.z,
      b.d.x,
      b.d.y,
      b.d.z,
      h,
      b.angle,
      ...b.scale,
      b.tint,
    );
    // The model's emissive anchors, turned and scaled like the instance (the material's frame).
    const emissives = libraryModel(b.model).emissives;
    if (emissives.length === 0) return;
    if (town && directionHash(b.d) >= LIT_WINDOWS) return;
    instanceAxes(b.d, b.angle, ax, az);
    for (const e of emissives) {
      const [x, y, z] = e.position;
      off
        .set(0, 0, 0)
        .addScaled(ax, x * b.scale[0])
        .addScaled(b.d, y * b.scale[1])
        .addScaled(az, z * b.scale[2]);
      pushLight(b.d, h, off, e.kind);
    }
  };

  for (const site of sites) {
    if (site.kind === 'town') continue;
    for (const b of siteBuildings(site, R, seed)) emit(b);
  }

  const towns = townsOn ? sites.filter((s) => s.kind === 'town') : [];
  if (towns.length > 0) {
    const r = rng(seed, 'buildings').fork(tileKeyString(t));
    const step = LATTICE / sampleM;
    const cells = Math.ceil(TILE_TEXELS / step);
    const d = new Vec3d();
    for (let b = 0; b < cells; b++) {
      for (let a = 0; a < cells; a++) {
        const jx = r.nextFloat();
        const jy = r.nextFloat();
        const keep = r.nextFloat();
        const sx = Math.min(TILE_TEXELS, (a + 0.15 + 0.7 * jx) * step);
        const sy = Math.min(TILE_TEXELS, (b + 0.15 + 0.7 * jy) * step);
        cubeFaceUvToDirection(
          t.face,
          (t.x * TILE_TEXELS + sx) / size,
          (t.y * TILE_TEXELS + sy) / size,
          d,
        );
        let best: BuiltSite | null = null;
        let bestF = 0;
        let bestR = 1;
        for (const s of towns) {
          const dist = Math.acos(Math.min(1, s.point.dot(d))) * R;
          const reach = townRadiusToward(s, d);
          const f = dist / reach;
          const p = 0.55 * Math.exp(-2 * f * f);
          if (f < 1.3 && p > bestF) {
            bestF = p;
            best = s;
            bestR = reach;
          }
        }
        if (!best || keep >= bestF) continue;
        if (scene.isClear(d, true)) continue;
        const dist = Math.acos(Math.min(1, best.point.dot(d))) * R;
        // Off the urban ground's streets, squares and parks, and square to its grid.
        const grid = best.grid;
        if (grid) {
          const [x, y] = townLocal(best.point, d, R);
          if (!buildable(x, y, dist / urbanRadius(best.population), grid, TOWN_MARGIN)) continue;
        }
        const shape = townBuilding(
          r.fork(`${a},${b}`),
          dist < 0.3 * bestR,
          best.population >= 200_000,
        );
        if (grid) {
          const quarter =
            Math.floor((-Math.PI / 2 - shape.angle + 8 * Math.PI) / (Math.PI / 2)) % 4;
          shape.angle = angleForHeading(Math.PI / 2 - grid.angle + (quarter * Math.PI) / 2);
        }
        emit({ d: d.clone(), ...shape }, true);
      }
    }
  }
  return result();
}

interface BuiltTile {
  meshes: Mesh[];
  origin: Vec3d;
  lastUsed: number;
  /** Where its buildings and lights stand, for the frustum test. */
  extent: InstanceExtent;
}

/** The largest building's height and half-length, with a mast's (m): the bounding sphere's margin. */
const BUILDING_MARGIN = 150;

export class StructureLayer {
  readonly group = new Group();
  /** Off by default: the map view draws towns as built-up patches on the terrain. */
  enabled = false;
  /** Buildings appear within this distance of the camera (m). */
  readonly range = uniform(12_000);
  /** Buildings shrink away over this last stretch of the range (m). */
  readonly fade = uniform(2500);
  /** Above this height over the ground, no buildings are built or drawn (m). */
  maxAltitude = 15_000;
  /** The world view's shared build budget (WP-2.12a); null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** Milliseconds per frame spent placing buildings without a shared budget. */
  buildBudgetMs = 4;
  private townsOn = true;
  readonly stats = { tiles: 0, instances: 0, pending: 0 };
  private scene: InfraScene | null = null;
  private readonly tiles = new Map<string, BuiltTile>();
  private readonly center = new Vec3d();
  private readonly material: MeshBasicNodeMaterial;
  private readonly inkMaterial: MeshBasicNodeMaterial;
  /** Ink outlines on buildings (GUI toggle). */
  ink = true;
  /** Outline width: radians per pixel × width in pixels (set with `setInk`). */
  readonly inkPixel = uniform(0);
  /** Outlines fade out by this distance (m), where buildings are a few pixels across. */
  readonly inkRange = uniform(5000);
  private inkWidthPx = 1.6;
  /** Night light strength (GUI); 0 hides them. */
  readonly lightBrightness = uniform(3);
  private readonly lightMaterial: MeshBasicNodeMaterial;
  private readonly quad = lightQuad();
  private frame = 0;
  private lastWorld: unknown = null;

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
  ) {
    this.material = this.buildMaterial(lighting);
    this.inkMaterial = this.buildMaterial(lighting, true);
    this.lightMaterial = lightPointMaterial(
      lighting,
      terrain.exaggerationUniform,
      this.range,
      this.lightBrightness,
    );
  }

  /** Outline width in pixels and the camera's radians per pixel. */
  setInk(widthPx: number, pixelAngle: number): void {
    this.inkWidthPx = widthPx;
    // The painterly study (WP-2.49): B's thinner outline.
    this.inkPixel.value = widthPx * inkScale() * pixelAngle;
  }

  get inkWidth(): number {
    return this.inkWidthPx;
  }

  /** Whether towns get scattered buildings (off where settlement plans draw them). */
  get towns(): boolean {
    return this.townsOn;
  }

  set towns(on: boolean) {
    if (on === this.townsOn) return;
    this.townsOn = on;
    this.clear();
  }

  setScene(scene: InfraScene | null): void {
    this.scene = scene;
    this.clear();
  }

  /**
   * The building material, or with `outline` its ink outline: the same
   * instance, inflated along the model's outline normals by `inkWidth` pixels at its
   * distance, back faces only, in ink, fading out toward `inkRange`.
   */
  private buildMaterial(lighting: PlanetLighting, outline = false): MeshBasicNodeMaterial {
    // Double-sided like the other world-view layers; shading uses the builder's outward
    // face normals, so either side shades the same.
    const m = new MeshBasicNodeMaterial({ side: outline ? BackSide : DoubleSide });
    const base = attribute('iBase', 'vec3');
    const up = normalize(attribute('iUp', 'vec3'));
    const params = attribute('iParams', 'vec4'); // ground height, angle, scale x, scale y
    const style = attribute('iStyle', 'vec4'); // scale z, tint
    const ex = this.terrain.exaggerationUniform;
    // Tangents west (t0) and south (t1); the model's +x turns by the angle from t0,
    // its +z is to the right of +x (right-handed, as specs are).
    const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
    const t1 = cross(up, t0);
    const ca = cos(params.y);
    const sa = sin(params.y);
    const ax = t0.mul(ca).add(t1.mul(sa));
    const az = t0.mul(sa).sub(t1.mul(ca));
    const local = attribute('position', 'vec3');
    // A little below the ground point, so bases do not float on slopes.
    const ground = base.add(up.mul(max(params.x, 0).mul(ex).sub(1.5)));
    const apIn = varyingProperty('vec3', 'vBuildInscatter');
    const apTr = varyingProperty('vec3', 'vBuildTransmittance');
    m.positionNode = Fn(() => {
      // Shrink buildings away toward the edge of the range, like the trees.
      const dist = modelWorldMatrix.mul(vec4(ground, 1)).xyz.length();
      const k = smoothstep(this.range, this.range.sub(this.fade), dist);
      let p = ground
        .add(ax.mul(local.x.mul(params.z).mul(k)))
        .add(up.mul(local.y.mul(params.w).mul(k)))
        .add(az.mul(local.z.mul(style.x).mul(k)));
      if (outline) {
        const on = attribute('outlineNormal', 'vec3');
        const n = normalize(
          ax
            .mul(on.x.div(params.z))
            .add(up.mul(on.y.div(params.w)))
            .add(az.mul(on.z.div(style.x))),
        );
        const fadeInk = float(1).sub(smoothstep(this.inkRange.mul(0.6), this.inkRange, dist));
        p = p.add(n.mul(dist.mul(this.inkPixel).mul(fadeInk).mul(k)));
      }
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
        6,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return p;
    })();
    // The face normal under the instance's non-uniform scale (inverse transpose).
    const n0 = attribute('normal', 'vec3');
    const normal = normalize(
      ax
        .mul(n0.x.div(params.z))
        .add(up.mul(n0.y.div(params.w)))
        .add(az.mul(n0.z.div(style.x))),
    ) as V3;
    const roof = dot(normal, up).greaterThan(0.5);
    // Spec colors with their baked ambient occlusion, varied per instance.
    const albedo = attribute('color', 'vec3').mul(attribute('ao', 'float')).mul(style.y) as V3;
    // Lit windows on walls at night.
    const night = nightFactor(up as V3, lighting.sunDirection);
    const glow = mul(night, roof.select(0, 0.004));
    const windows = vec3(1, 0.75, 0.45).mul(glow) as V3;
    let shaded: V3 = lighting.shadeDiffuse(albedo, normal, positionWorld as V3).add(windows) as V3;
    let ink: V3 = vec3(...INK_LINEAR) as V3;
    if (painterly.compiled) {
      // The painterly study (WP-2.49): the treatment the uniform picks.
      const s0 = attribute('softNormal', 'vec3');
      const soft = normalize(
        ax
          .mul(s0.x.div(params.z))
          .add(up.mul(s0.y.div(params.w)))
          .add(az.mul(s0.z.div(style.x))),
      ) as V3;
      const flat = shaded;
      shaded = styledSurface(() => flat, lighting, {
        albedo,
        soft,
        local: vec3(local.x.mul(params.z), local.y.mul(params.w), local.z.mul(style.x)) as V3,
        localNormal: n0 as V3,
        relative: positionWorld as V3,
        extra: windows,
      });
      ink = styledInk(ink, lighting, albedo, normal, positionWorld as V3);
    }
    m.colorNode = lighting.applyAerial((outline ? ink : shaded) as V3, apIn as V3, apTr as V3);
    return m;
  }

  /**
   * Builds and places the building tiles around `eye`. With `view`, tiles whose
   * bounding sphere lies outside its frustum are not drawn.
   */
  update(eye: Readonly<Vec3d>, heightAboveGround: number, view?: CullView): void {
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    if (world !== this.lastWorld) {
      this.clear();
      this.lastWorld = world;
    }
    const scene = this.scene;
    const show =
      this.enabled &&
      scene !== null &&
      world !== null &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude;
    this.group.visible = show;
    if (!show) return;
    const R = opts.radius;
    const tileSize = ((Math.PI / 2) * R) / (1 << BUILDING_TILE_LEVEL);
    const reach = this.range.value + tileSize;
    const radial = eye.clone().normalize();
    const near = scene.sitesNear(radial, reach);
    const wanted = new Map<string, TileKey>();
    if (near.length > 0) {
      const east = new Vec3d(0, 1, 0).cross(radial);
      if (east.length() < 1e-6) east.set(1, 0, 0);
      east.normalize();
      const north = radial.clone().cross(east);
      const step = tileSize / 2;
      const n = Math.ceil(reach / step);
      const d = new Vec3d();
      for (let j = -n; j <= n; j++) {
        for (let i = -n; i <= n; i++) {
          if ((i * i + j * j) * step * step > reach * reach) continue;
          d.copy(radial)
            .addScaled(east, (i * step) / R)
            .addScaled(north, (j * step) / R)
            .normalize();
          if (!near.some((s) => Math.acos(Math.min(1, s.point.dot(d))) * R <= s.radius + tileSize))
            continue;
          const k = tileForDirection(d, BUILDING_TILE_LEVEL);
          wanted.set(tileKeyString(k), k);
        }
      }
    }
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'buildings');
    let pending = 0;
    for (const [s, k] of wanted) {
      if (this.tiles.has(s)) continue;
      const data = this.terrain.dataTile(treeDataTile(k));
      // Low priority: after the terrain's own tiles (whose priorities are pixels of error).
      if (!data) this.terrain.requestDataTile(treeDataTile(k), 1);
      if (!data || !lease.next()) {
        pending++;
        continue;
      }
      this.tiles.set(s, this.build(placeBuildings(k, data, opts, scene, world.seed, this.townsOn)));
    }
    lease.close();
    this.stats.pending = pending;
    let instances = 0;
    const ex = this.terrain.exaggerationUniform.value;
    for (const [s, tile] of this.tiles) {
      if (wanted.has(s)) {
        tile.lastUsed = this.frame;
        const radius = instanceSphere(tile.origin, tile.extent, ex, BUILDING_MARGIN, this.center);
        const seen = !view || !sphereOutsideView(this.center, radius, view);
        for (const m of tile.meshes) {
          if (seen && !m.userData.ink && !m.userData.light)
            instances += (m.geometry as InstancedBufferGeometry).instanceCount;
          placeCameraRelative(m, tile.origin, eye);
          m.visible = seen && (!m.userData.ink || (this.ink && inkShown()));
        }
      } else {
        for (const m of tile.meshes) m.visible = false;
        if (this.frame - tile.lastUsed > 120) {
          this.dropTile(tile);
          this.tiles.delete(s);
        }
      }
    }
    this.stats.tiles = this.tiles.size;
    this.stats.instances = instances;
  }

  private build(inst: BuildingInstances): BuiltTile {
    const meshes: Mesh[] = [];
    for (const [model, data] of inst.data) {
      const count = data.length / BUILDING_FLOATS;
      if (count === 0) continue;
      const m = libraryModel(model);
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(m.position, 3));
      g.setAttribute('normal', new BufferAttribute(m.normal, 3));
      g.setAttribute('color', new BufferAttribute(m.color, 3));
      g.setAttribute('ao', new BufferAttribute(m.ao, 1));
      g.setAttribute('outlineNormal', new BufferAttribute(m.outlineNormal, 3));
      if (painterly.compiled) g.setAttribute('softNormal', softAttribute(model));
      const base = new Float32Array(count * 3);
      const up = new Float32Array(count * 3);
      const params = new Float32Array(count * 4);
      const style = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        const o = i * BUILDING_FLOATS;
        base.set(data.subarray(o, o + 3), i * 3);
        up.set(data.subarray(o + 3, o + 6), i * 3);
        params.set(data.subarray(o + 6, o + 10), i * 4);
        style.set(data.subarray(o + 10, o + 12), i * 4);
      }
      g.setAttribute('iBase', new InstancedBufferAttribute(base, 3));
      g.setAttribute('iUp', new InstancedBufferAttribute(up, 3));
      g.setAttribute('iParams', new InstancedBufferAttribute(params, 4));
      g.setAttribute('iStyle', new InstancedBufferAttribute(style, 4));
      g.instanceCount = count;
      for (const material of [this.material, this.inkMaterial]) {
        const mesh = new Mesh(g, material);
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.userData.ink = material === this.inkMaterial;
        if (material === this.material) castShadows(mesh, 'buildings');
        this.group.add(mesh);
        meshes.push(mesh);
      }
    }
    const lights = inst.lights.length / LIGHT_FLOATS;
    if (lights > 0) {
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', this.quad.getAttribute('position'));
      g.setIndex(this.quad.getIndex());
      const base = new Float32Array(lights * 3);
      const up = new Float32Array(lights * 3);
      const offset = new Float32Array(lights * 4);
      const color = new Float32Array(lights * 4);
      for (let i = 0; i < lights; i++) {
        const o = i * LIGHT_FLOATS;
        const d = inst.lights;
        base.set(d.subarray(o, o + 3), i * 3);
        up.set(d.subarray(o + 3, o + 6), i * 3);
        offset.set(d.subarray(o + 6, o + 10), i * 4);
        color.set(d.subarray(o + 10, o + 14), i * 4);
      }
      g.setAttribute('lBase', new InstancedBufferAttribute(base, 3));
      g.setAttribute('lUp', new InstancedBufferAttribute(up, 3));
      g.setAttribute('lOffset', new InstancedBufferAttribute(offset, 4));
      g.setAttribute('lColor', new InstancedBufferAttribute(color, 4));
      g.instanceCount = lights;
      const mesh = new Mesh(g, this.lightMaterial);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 1;
      mesh.userData.light = true;
      this.group.add(mesh);
      meshes.push(mesh);
    }
    const extent = instanceExtent([...inst.data.values()], BUILDING_FLOATS);
    instanceExtent([inst.lights], LIGHT_FLOATS, 9, extent);
    return { meshes, origin: inst.origin, lastUsed: this.frame, extent };
  }

  private dropTile(tile: BuiltTile): void {
    for (const m of tile.meshes) {
      this.group.remove(m);
      if (!m.userData.ink) m.geometry.dispose();
    }
  }

  clear(): void {
    for (const tile of this.tiles.values()) this.dropTile(tile);
    this.tiles.clear();
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.inkMaterial.dispose();
    this.lightMaterial.dispose();
    this.quad.dispose();
  }
}
