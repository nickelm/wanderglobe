/**
 * Bridges near the camera: the alignment tier's
 * structures (`bridgeRecords`) and the paths' fords (`fordRecords`, WP-2.6), assembled
 * from the bridge kit (`bridgeKit.ts`) when they come within `range`, one merged mesh
 * each, lit like the buildings. Hidden above `maxAltitude` and while the terrain is
 * exaggerated (structures keep their true heights). The retaining walls over the tunnel
 * mouths (WP-2.134, `retainingWalls.ts`) ride the same layer: the terrain's edits carry them.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  Fn,
  modelWorldMatrix,
  normalize,
  positionWorld,
  varyingProperty,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { materialTone } from '../../common/models/materialPaint';
import { soften } from '../../common/models/softForms';
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import { MAX_TILE_LEVEL, TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { dataTileFor, lakeSampler, surfaceSampler } from '../../common/terrain/tileMesh';
import { waterDistance } from '../../common/water/naturalBanks';
import type { WaterStretch } from '../../common/water/naturalBanks';
import { riverStretches } from '../forest/forestLayer';
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import type { Alignments, NetworkBridges } from '../../../world/networks/alignments';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { assembleBridge } from './bridgeKit';
import type { BridgeGeometry, BridgeLine } from './bridgeKit';
import { bridgeRecords, fordRecords } from './bridgeRecords';
import type { BridgeRecord, FordRecord } from './bridgeRecords';
import { castShadows } from '../lighting/objectShadow';
import type { RetainingWall } from '../../../world/edits/retaining';
import { assembleRetainingWall, retainingWallExtent } from './retainingWalls';

type V3 = Node<'vec3'>;

/** The level of the tile whose river stretches a ford reads (about 1.5 km a side, as the trees'). */
const FORD_RIVER_LEVEL = 9;
/** Half the span (m) over which a ford reads the ground's slope, for the natural banks. */
const FORD_SLOPE_STEP = 3;

interface Built {
  mesh: Mesh;
  origin: Vec3d;
  lastUsed: number;
}

/**
 * A ford's line as the kit lays it (WP-2.135, D-755): the stones across the water the world draws
 * — the rivers' natural banks close up (`waterDistance`, as the trees keep out of them) and a lake
 * or pool where its level stands over the ground — on a stream of their own per crossing,
 * `rng(seed, 'ford-stones')` forked by the crossing's index.
 */
export function fordLine(
  line: BridgeLine,
  crossing: number,
  seed: WorldSeed,
  groundAt: (d: Readonly<Vec3d>) => number | null,
  lake: (d: Readonly<Vec3d>) => number | null,
  stretches: readonly WaterStretch[],
  R: number,
): BridgeLine {
  const waterAt = (d: Readonly<Vec3d>) => {
    const g = groundAt(d);
    if (g === null) return null;
    const l = lake(d) ?? NO_LAKE;
    if (l > g) return { level: l, edge: -1 };
    if (stretches.length === 0) return { level: Math.max(g, 0), edge: Infinity };
    // Dry under both the full banks and the channel's own: no slope needed.
    const full = waterDistance(stretches, d, g, R, false);
    const plain = waterDistance(stretches, d, g, R, false, Infinity);
    if (full >= 0 && plain >= 0) return { level: Math.max(g, 0), edge: Math.min(full, plain) };
    // The ground's slope, as the shader's natural banks read it (they keep to level ground).
    const east = new Vec3d(0, 1, 0).cross(d).normalize();
    const north = d.clone().cross(east);
    const step = (v: Vec3d, k: number) => groundAt(d.clone().addScaled(v, k / R).normalize()) ?? g;
    const steep = Math.hypot(
      (step(east, FORD_SLOPE_STEP) - step(east, -FORD_SLOPE_STEP)) / (2 * FORD_SLOPE_STEP),
      (step(north, FORD_SLOPE_STEP) - step(north, -FORD_SLOPE_STEP)) / (2 * FORD_SLOPE_STEP),
    );
    return { level: Math.max(g, 0), edge: waterDistance(stretches, d, g, R, false, steep) };
  };
  const stream = rng(seed, 'ford-stones').fork(String(crossing));
  // Square across the river nearest the line's middle.
  const p = line.points[0]!.clone().add(line.points[line.points.length - 1]!).normalize();
  let across: Vec3d | undefined;
  let best = Infinity;
  for (const s of stretches) {
    const ab = s.b.clone().sub(s.a);
    const l2 = ab.dot(ab);
    if (l2 < 1e-24) continue;
    const t = Math.min(1, Math.max(0, p.clone().sub(s.a).dot(ab) / l2));
    const dist = s.a.clone().addScaled(ab, t).distanceTo(p) - s.width / 2 / R;
    if (dist < best) {
      best = dist;
      across = ab.cross(p).normalize();
    }
  }
  return { ...line, groundAt, waterAt, random: () => stream.nextFloat(), across };
}

export class BridgeLayer {
  readonly group = new Group();
  enabled = true;
  /** Structures within this distance of the camera are drawn (m). */
  range = 12_000;
  maxAltitude = 15_000;
  /** Structures built per frame at most. */
  buildPerFrame = 4;
  /** `pending`: near structures not yet built (the build budget, or their ground still loading). */
  readonly stats = { records: 0, drawn: 0, triangles: 0, pending: 0 };
  private records: (BridgeRecord | FordRecord)[] = [];
  /**
   * The retaining walls over the tunnel mouths (WP-2.134): the terrain's edits' own (their
   * holds are in the stack), drawn with the bridges' stone; keyed −1 − index in `built`.
   */
  private walls: { wall: RetainingWall; center: Vec3d; length: number }[] = [];
  private wallsOf: readonly RetainingWall[] | null = null;
  private wallRadius = 1;

  private radius = 1;
  private readonly built = new Map<number, Built>();
  private readonly material: MeshBasicNodeMaterial;
  private frame = 0;
  private near: number[] = [];

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
  ) {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const apIn = varyingProperty('vec3', 'vBridgeInscatter');
    const apTr = varyingProperty('vec3', 'vBridgeTransmittance');
    const local = attribute('position', 'vec3');
    m.positionNode = Fn(() => {
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(local, 1)).xyz as V3,
        6,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return local;
    })();
    // The soft forms (WP-2.55b): smooth normals, the soft color and occlusion.
    const soft = attribute('soft', 'vec4');
    const normal = normalize(soften(attribute('normal', 'vec3') as V3, soft.xyz as V3)) as V3;
    // The painted kit's stone and timber (WP-2.55a).
    const paint = attribute('paint', 'vec3');
    const flat = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
    const round = attribute('tint', 'vec3').mul(soft.w) as V3;
    const albedo = soften(flat, round).mul(
      materialTone(paint.z as Node<'float'>, paint.xy as Node<'vec2'>),
    ) as V3;
    const shaded = lighting.shadeDiffuse(albedo, normal, positionWorld as V3);
    m.colorNode = lighting.applyAerial(shaded, apIn as V3, apTr as V3);
    this.material = m;
  }

  /** The world's structures; null clears them. */
  setAlignments(al: Alignments | null, nb: NetworkBridges | null = null): void {
    this.clear();
    // The paths' fords ride the same layer (WP-2.6): the stones' line is assembled by
    // the kit like any structure's, its style 'ford'.
    this.records = al ? [...bridgeRecords(al, nb), ...fordRecords(al)] : [];
    this.radius = al?.radius ?? 1;
    this.stats.records = this.records.length;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    this.frame++;
    this.syncWalls();
    const show =
      this.enabled &&
      (this.records.length > 0 || this.walls.length > 0) &&
      heightAboveGround < this.maxAltitude &&
      this.terrain.exaggerationUniform.value === 1;
    this.group.visible = show;
    if (!show) return;
    const R = this.radius;
    const radial = eye.clone().normalize();
    // Which structures are near: refreshed every 30 frames (the camera moves little meanwhile).
    if (this.frame % 30 === 1 || this.near.length === 0) {
      const cos = Math.cos((this.range + 2000) / R);
      this.near = [];
      this.records.forEach((r, i) => {
        if (r.center.dot(radial) >= Math.cos(Math.acos(cos) + r.length / 2 / R)) this.near.push(i);
      });
      this.walls.forEach((w, j) => {
        if (w.center.dot(radial) >= Math.cos(Math.acos(cos) + w.length / 2 / this.wallRadius))
          this.near.push(-1 - j);
      });
    }
    let built = 0;
    let drawn = 0;
    let tris = 0;
    let pending = 0;
    for (const i of this.near) {
      let b = this.built.get(i);
      if (!b && i < 0) {
        // A wall carries its own levels: built at once, within the frame's budget.
        if (built >= this.buildPerFrame) {
          pending++;
          continue;
        }
        built++;
        b = this.mesh(assembleRetainingWall(this.walls[-1 - i]!.wall, this.wallRadius));
        this.built.set(i, b);
      }
      if (!b) {
        pending++;
        if (built >= this.buildPerFrame) continue;
        // The footings reach under the drawn ground (WP-2.98a): built once its data is in.
        const ground = this.groundFor(this.records[i]!.line);
        if (!ground) continue;
        pending--;
        built++;
        b = this.build(this.records[i]!, ground.ground, ground.lake);
        this.built.set(i, b);
      }
      b.lastUsed = this.frame;
      placeCameraRelative(b.mesh, b.origin, eye);
      b.mesh.visible = true;
      drawn++;
      tris += (b.mesh.geometry.getAttribute('position').count / 3) | 0;
    }
    for (const [i, b] of this.built) {
      if (b.lastUsed === this.frame) continue;
      b.mesh.visible = false;
      if (this.frame - b.lastUsed > 300) {
        this.group.remove(b.mesh);
        b.mesh.geometry.dispose();
        this.built.delete(i);
      }
    }
    this.stats.drawn = drawn;
    this.stats.triangles = tris;
    this.stats.pending = pending;
  }

  /**
   * The drawn ground at the finest level under a structure's line (the city layer's surface,
   * edits included), or null while a data tile under it is still loading (it is requested).
   * The line is probed every 10 m and 15 m to either side, so every footprint's tiles are in.
   */
  private groundFor(line: BridgeLine): {
    ground: NonNullable<BridgeLine['groundAt']>;
    lake: (d: Readonly<Vec3d>) => number | null;
  } | null {
    const opts = this.terrain.meshOptions();
    if (!opts) return null;
    type Samplers = {
      ground: (sx: number, sy: number, d: Readonly<Vec3d>) => number;
      lake: (sx: number, sy: number) => number;
    };
    const samplers = new Map<string, Samplers | null>();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const at = <T>(d: Readonly<Vec3d>, f: (s: Samplers, sx: number, sy: number) => T): T | null => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (s === undefined) {
        const data = this.terrain.dataTile(dataTileFor(t));
        if (!data) {
          this.terrain.requestDataTile(dataTileFor(t), 1);
          s = null;
        } else s = { ground: surfaceSampler(t, t.level, data, opts), lake: lakeSampler(t, data) };
        samplers.set(key, s);
      }
      if (!s) return null;
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      return f(s, uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS);
    };
    const sample = (d: Readonly<Vec3d>): number | null => at(d, (s, sx, sy) => s.ground(sx, sy, d));
    const lake = (d: Readonly<Vec3d>): number | null => at(d, (s, sx, sy) => s.lake(sx, sy));
    const R = this.radius;
    const p = line.points;
    let ready = true;
    for (let i = 0; i < p.length; i++) {
      const a = p[i]!;
      const b = p[Math.min(i + 1, p.length - 1)]!;
      const n = Math.max(1, Math.ceil((a.distanceTo(b) * R) / 10));
      const side = b.clone().sub(a).cross(a).normalize();
      if (!Number.isFinite(side.x)) side.set(0, 0, 0);
      for (let k = 0; k < (i + 1 < p.length ? n : 1); k++) {
        const c = a
          .clone()
          .scale(1 - k / n)
          .addScaled(b, k / n);
        for (const o of [-15, 0, 15])
          if (
            sample(
              c
                .clone()
                .addScaled(side, o / R)
                .normalize(),
            ) === null
          )
            ready = false;
      }
    }
    return ready ? { ground: sample, lake } : null;
  }

  /** The walls of the terrain's current edits, when they change (a new world, a new build). */
  private syncWalls(): void {
    const walls = this.terrain.meshOptions()?.edits?.walls ?? null;
    if (walls === this.wallsOf) return;
    this.wallsOf = walls;
    for (const [i, b] of this.built)
      if (i < 0) {
        this.group.remove(b.mesh);
        b.mesh.geometry.dispose();
        this.built.delete(i);
      }
    const R = (this.wallRadius = this.terrain.meshOptions()?.radius ?? this.radius);
    this.walls = (walls ?? []).map((wall) => ({ wall, ...retainingWallExtent(wall, R) }));
    this.near = [];
  }

  private build(
    r: BridgeRecord | FordRecord,
    groundAt: NonNullable<BridgeLine['groundAt']>,
    lake: (d: Readonly<Vec3d>) => number | null,
  ): Built {
    if (r.line.style !== 'ford')
      return this.mesh(assembleBridge({ ...r.line, groundAt }, this.radius));
    const world = this.terrain.currentWorld;
    const stretches = world?.rivers
      ? riverStretches(world.rivers, tileForDirection(r.center, FORD_RIVER_LEVEL), this.radius)
      : [];
    return this.mesh(
      assembleBridge(
        fordLine(r.line, r.crossing, world?.seed ?? 0, groundAt, lake, stretches, this.radius),
        this.radius,
      ),
    );
  }

  private mesh(g: BridgeGeometry): Built {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(g.position, 3));
    geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
    geo.setAttribute('color', new BufferAttribute(g.color, 3));
    geo.setAttribute('ao', new BufferAttribute(g.ao, 1));
    geo.setAttribute('paint', new BufferAttribute(g.paint, 3));
    geo.setAttribute('soft', new BufferAttribute(g.soft, 4));
    geo.setAttribute('tint', new BufferAttribute(g.tint, 3));
    const mesh = new Mesh(geo, this.material);
    mesh.frustumCulled = false;
    castShadows(mesh, 'buildings');
    this.group.add(mesh);
    return { mesh, origin: g.origin, lastUsed: this.frame };
  }

  clear(): void {
    for (const b of this.built.values()) {
      this.group.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.built.clear();
    this.near = [];
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
