/**
 * Bridges near the camera: the alignment tier's
 * structures (`bridgeRecords`) and the paths' fords (`fordRecords`, WP-2.6), assembled
 * from the bridge kit (`bridgeKit.ts`) when they come within `range`, one merged mesh
 * each, lit like the buildings. Hidden above `maxAltitude` and while the terrain is
 * exaggerated (structures keep their true heights).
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
import { dataTileFor, surfaceSampler } from '../../common/terrain/tileMesh';
import type { Alignments, NetworkBridges } from '../../../world/networks/alignments';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { assembleBridge } from './bridgeKit';
import type { BridgeLine } from './bridgeKit';
import { bridgeRecords, fordRecords } from './bridgeRecords';
import type { BridgeRecord, FordRecord } from './bridgeRecords';
import { castShadows } from '../lighting/objectShadow';

type V3 = Node<'vec3'>;

interface Built {
  mesh: Mesh;
  origin: Vec3d;
  lastUsed: number;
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
    const show =
      this.enabled &&
      this.records.length > 0 &&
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
    }
    let built = 0;
    let drawn = 0;
    let tris = 0;
    let pending = 0;
    for (const i of this.near) {
      let b = this.built.get(i);
      if (!b) {
        pending++;
        if (built >= this.buildPerFrame) continue;
        // The footings reach under the drawn ground (WP-2.98a): built once its data is in.
        const ground = this.groundFor(this.records[i]!.line);
        if (!ground) continue;
        pending--;
        built++;
        b = this.build(this.records[i]!, ground);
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
  private groundFor(line: BridgeLine): BridgeLine['groundAt'] | null {
    const opts = this.terrain.meshOptions();
    if (!opts) return null;
    const samplers = new Map<
      string,
      ((sx: number, sy: number, d: Readonly<Vec3d>) => number) | null
    >();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const sample = (d: Readonly<Vec3d>): number | null => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (s === undefined) {
        const data = this.terrain.dataTile(dataTileFor(t));
        if (!data) {
          this.terrain.requestDataTile(dataTileFor(t), 1);
          s = null;
        } else s = surfaceSampler(t, t.level, data, opts);
        samplers.set(key, s);
      }
      if (!s) return null;
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      return s(uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS, d);
    };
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
    return ready ? sample : null;
  }

  private build(r: BridgeRecord | FordRecord, groundAt: BridgeLine['groundAt']): Built {
    const g = assembleBridge({ ...r.line, groundAt }, this.radius);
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
