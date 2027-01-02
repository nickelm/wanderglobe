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
  dot,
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
import { tileForDirection } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { riverStretches } from '../../../world/placement/rivers';
import type { Alignments, NetworkBridges } from '../../../world/networks/alignments';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { assembleBridge } from './bridgeKit';
import type { BridgeGeometry, BridgeLine } from './bridgeKit';
import { bridgeRecords, fordRecords } from '../../../world/structures/bridgeRecords';
import type { ChannelSource } from '../../../world/edits/channels';
import { RiverWater } from '../../../world/query/river';
import { FORD_RIVER_LEVEL, fordLine } from '../../../world/structures/fordLine';
import type { BridgeRecord, FordRecord } from '../../../world/structures/bridgeRecords';
import { bounceOn, fillOn } from '../city/kitMaterial';
import { castShadows, SHADOW_REACH } from '../lighting/objectShadow';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import type { RetainingWall } from '../../../world/edits/retaining';
import { finestGround } from '../terrain/finestGround';
import { bridgeSolids, retainingSolids } from '../../../world/obstacles';
import type { StructureItem } from '../../../world/obstacles';
import { placeBridge } from '../../../world/structures/bridges';
import { assembleRetainingWall, placeRetainingWall, retainingWallExtent } from './retainingWalls';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';

type V3 = Node<'vec3'>;

export { fordLine };

interface Built {
  mesh: Mesh;
  origin: Vec3d;
  lastUsed: number;
}

/** The merged kit parts' material: soft forms, the painted stone and timber, the scene's light. */
export function kitStoneMaterial(
  lighting: PlanetLighting,
  {
    bounce = false,
    aged,
  }: {
    bounce?: boolean;
    /** What the years have made of the painted stone, by its normal and how far up it faces. */
    aged?: (albedo: V3, normal: V3, facing: Node<'float'>, up: V3) => V3;
  } = {},
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'kit stone';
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
  // Aged stone has its occlusion in its color, and the attribute's place for what aged it.
  const bare = attribute('color', 'vec3') as V3;
  const flat = aged ? bare : (bare.mul(attribute('ao', 'float')) as V3);
  const round = attribute('tint', 'vec3').mul(soft.w) as V3;
  const painted = soften(flat, round).mul(
    materialTone(paint.z as Node<'float'>, paint.xy as Node<'vec2'>),
  ) as V3;
  const relative = positionWorld as V3;
  const at = lighting.at(relative, normal);
  const facing = dot(normal, at.up) as Node<'float'>;
  const albedo = aged ? aged(painted, normal, facing, at.up as V3) : painted;
  let shaded = lighting.shadeDiffuse(albedo, normal, relative, at) as V3;
  // The lit ground's light on a face turned from the sun, as on the houses' walls.
  // Aged stone takes the least light a house takes, and knows the land it stands in: bare sand
  // throws back more than a meadow.
  if (aged) shaded = shaded.add(fillOn(lighting, albedo, facing, normal, at)) as V3;
  const land = aged ? (attribute('dust', 'vec3') as V3) : undefined;
  if (bounce)
    shaded = shaded.add(bounceOn(lighting, albedo, facing, at.up, relative, at, land)) as V3;
  m.colorNode = lighting.applyAerial(shaded, apIn as V3, apTr as V3);
  return m;
}

/** A mesh of merged kit parts, its attributes as `kitStoneMaterial` reads them. */
export function kitMesh(g: BridgeGeometry, material: MeshBasicNodeMaterial): Mesh {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(g.position, 3));
  geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
  geo.setAttribute('color', new BufferAttribute(g.color, 3));
  geo.setAttribute('ao', new BufferAttribute(g.ao, 1));
  geo.setAttribute('paint', new BufferAttribute(g.paint, 3));
  geo.setAttribute('soft', new BufferAttribute(g.soft, 4));
  geo.setAttribute('tint', new BufferAttribute(g.tint, 3));
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  castShadows(mesh, 'buildings');
  return mesh;
}

/** Round a structure's length for the view test (m): its towers, its approaches, its footings. */
const BOUND_MARGIN = 60;

export class BridgeLayer {
  readonly group = new Group();
  enabled = true;
  /** Structures within this distance of the camera are drawn (m). */
  range = GROUND_PROFILE.layers.bridges.range[1];
  maxAltitude = GROUND_PROFILE.layers.bridges.ceiling!;
  /** Structures built per frame at most. */
  buildPerFrame = 4;
  /** `pending`: near structures not yet built (the build budget, or their ground still loading). */
  readonly stats = { records: 0, drawn: 0, triangles: 0, pending: 0 };
  /** The aligned roads its structures lie on, null without. */
  roads: Alignments | null = null;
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
    this.material = kitStoneMaterial(lighting);
  }

  /** The world's structures; null clears them. */
  setAlignments(al: Alignments | null, nb: NetworkBridges | null = null): void {
    this.clear();
    // The paths' fords ride the same layer (WP-2.6): the stones' line is assembled by
    // the kit like any structure's, its style 'ford'.
    this.records = al ? [...bridgeRecords(al, nb), ...fordRecords(al)] : [];
    this.roads = al;
    this.radius = al?.radius ?? 1;
    this.stats.records = this.records.length;
  }

  /**
   * Adds the footbridges and fords of paths laid since (WP-2.174b, `PathLayer.take`); what is built
   * stands.
   */
  addPaths(al: Alignments): void {
    // A new list: the obstacles' records follow it (`obstacles`).
    this.records = [...this.records, ...bridgeRecords(al), ...fordRecords(al)];
    this.stats.records = this.records.length;
    this.near = [];
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number, view?: CullView): void {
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
      // Drawn where the view can hold any of it, or where its shadow can fall into the view; it
      // is in the objects' shadow map only within that map's reach (WP-2.312).
      // Its whole length round its origin, wherever along it the origin lies.
      const reach = (i < 0 ? this.walls[-1 - i]!.length : this.records[i]!.length) + BOUND_MARGIN;
      const away = eye.distanceTo(b.origin) - reach;
      const casts = away < SHADOW_REACH * 2;
      b.mesh.castShadow = casts;
      b.mesh.visible = casts || !view || !sphereOutsideView(b.origin, reach, view);
      if (!b.mesh.visible) continue;
      placeCameraRelative(b.mesh, b.origin, eye);
      drawn++;
      tris += (b.mesh.geometry.getAttribute('position').count / 3) | 0;
    }
    for (const [i, b] of this.built) {
      if (b.lastUsed === this.frame) continue;
      b.mesh.visible = false;
      if (this.frame - b.lastUsed > 300) {
        dropMesh(b.mesh);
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
    const drawn = finestGround(this.terrain);
    if (!drawn) return null;
    const { ground: sample, lake } = drawn;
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
        dropMesh(b.mesh);
        this.built.delete(i);
      }
    const R = (this.wallRadius = this.terrain.meshOptions()?.radius ?? this.radius);
    this.walls = (walls ?? []).map((wall) => ({ wall, ...retainingWallExtent(wall, R) }));
    this.near = [];
  }

  /**
   * The layer's structures for the obstacle records (WP-2.119): the parts it draws, from the same
   * placement on the same ground. A new list where the records or the walls are new.
   */
  obstacles(): readonly StructureItem[] {
    this.syncWalls();
    if (this.items?.records === this.records && this.items.walls === this.walls)
      return this.items.list;
    const R = this.radius;
    const list: StructureItem[] = this.records.map((r) => ({
      center: r.center,
      reach: r.length / 2 + 40,
      solids: (put) => {
        const ground = this.groundFor(r.line);
        if (!ground) return false;
        bridgeSolids(
          placeBridge(this.lineOf(r, ground.ground, ground.lake), R),
          R,
          ground.ground,
          put,
          'ways' in r ? r.ways : null,
        );
        return true;
      },
    }));
    for (const { wall, center, length } of this.walls)
      list.push({
        center,
        reach: length / 2 + 5,
        solids: (put) => {
          retainingSolids(placeRetainingWall(wall, this.wallRadius), this.wallRadius, put);
          return true;
        },
      });
    this.items = { records: this.records, walls: this.walls, list };
    return list;
  }
  private items: { records: unknown; walls: unknown; list: StructureItem[] } | null = null;

  /** A structure's line on the drawn ground, a ford's across the drawn water. */
  private lineOf(
    r: BridgeRecord | FordRecord,
    groundAt: NonNullable<BridgeLine['groundAt']>,
    lake: (d: Readonly<Vec3d>) => number | null,
  ): BridgeLine {
    if (!('key' in r)) return { ...r.line, groundAt, ways: r.ways };
    const world = this.terrain.currentWorld;
    const stretches = world?.rivers
      ? riverStretches(world.rivers, tileForDirection(r.center, FORD_RIVER_LEVEL), this.radius)
      : [];
    return fordLine(
      r.line,
      r.key,
      world?.seed ?? 0,
      groundAt,
      lake,
      stretches,
      this.radius,
      this.riverOf(world?.rivers),
    );
  }

  private river: RiverWater | null = null;
  private riverOf(source: ChannelSource | null | undefined): RiverWater | null {
    if (!source) return null;
    if (this.river?.source !== source) this.river = new RiverWater(source, this.radius);
    return this.river;
  }

  private build(
    r: BridgeRecord | FordRecord,
    groundAt: NonNullable<BridgeLine['groundAt']>,
    lake: (d: Readonly<Vec3d>) => number | null,
  ): Built {
    return this.mesh(assembleBridge(this.lineOf(r, groundAt, lake), this.radius));
  }

  private mesh(g: BridgeGeometry): Built {
    const mesh = kitMesh(g, this.material);
    this.group.add(mesh);
    return { mesh, origin: g.origin, lastUsed: this.frame };
  }

  clear(): void {
    for (const b of this.built.values()) dropMesh(b.mesh);
    this.built.clear();
    this.near = [];
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
