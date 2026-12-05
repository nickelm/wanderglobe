/**
 * Carved tunnels near the camera (D-100, D-102): the alignment tier's tunnels
 * (`tunnelRecords`), built by the tunnel kit (`tunnelKit.ts`) in chunks of bore that
 * come within `range` of the camera, so a long tunnel costs nothing until approached.
 * Each chunk is two meshes: the bore with its torches' brackets and, at the mouths, the
 * portals; and the torches' flames.
 *
 * - **Torch light** with no real lights: every vertex carries its place in the bore's
 *   frame (arc length, offset, height) and its normal in that frame, and the material
 *   sums the warm light of the three torches nearest along the run and the two that
 *   flank the nearer portal, each falling off with its distance and turned by the
 *   face's facing, flickering a little. A dim warm floor keeps the rock from black
 *   between torches.
 * - **Daylight** reaches in from the mouths: outside a portal face the kit is shaded as
 *   the world (sun, sky, night), fading over the first meters in.
 * - **Flames** are emissive, brighter than anything lit, so the bloom takes them.
 *
 * - **Plugs** (WP-2.35a, D-110): a portal's openings in the terrain open only while the chunk
 *   holding it is drawn (`TerrainRenderer.setPlugged`), and while the terrain keeps the opening
 *   into the hill closed (the drawn surface too far off the true one), the portal shows a dark
 *   recess behind its face instead (`syncRecesses`, after the terrain's update).
 *
 * Hidden above `maxAltitude` and while the terrain is exaggerated (the bores keep their
 * true heights, and the terrain opens its mouths only at true scale).
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  max,
  min,
  mod,
  modelWorldMatrix,
  normalize,
  positionWorld,
  pow,
  select,
  sin,
  sqrt,
  time,
  uniform,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import type { WorldSeed } from '../../../core/rng';
import { Vec3d } from '../../../core/vec3d';
import type { Alignments } from '../../../world/networks/alignments';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { buildTunnelChunk, chunksNear, portalTorches, tunnelChunks, tunnelKey } from './tunnelKit';
import type { TunnelChunk } from './tunnelKit';
import {
  mouthPlug,
  torchLayout,
  TUNNEL,
  tunnelFrame,
  tunnelPoint,
  tunnelRecords,
} from '../../../world/networks/tunnels';
import { portalRecess } from './openingKit';
import { recessMaterial, throatMesh } from './openingLayer';
import type { TunnelRecord } from '../../../world/networks/tunnels';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

const NONE = new Vector4();

/** The torches' light: warm, as the effects' fire (linear). */
export const TORCH_COLOR = [1, 0.58, 0.26] as const;
/** The floor of light in a tunnel between torches (linear, display units). */
export const TUNNEL_AMBIENT = [0.03, 0.024, 0.019] as const;

interface Built {
  bore: Mesh;
  flames: Mesh | null;
  /** The dark recess at each portal the chunk holds, and the portal's plug (`mouthPlug`). */
  recesses: { mesh: Mesh; plug: number }[];
  origin: Vec3d;
  lastUsed: number;
  triangles: number;
}

export class TunnelLayer {
  readonly group = new Group();
  enabled = true;
  /** Chunks of bore within this distance of the camera are built and drawn (m). */
  range = 2500;
  /** Above this height over the ground, no tunnels are drawn (m). */
  maxAltitude = 6000;
  /** Chunks built per frame at most. */
  buildPerFrame = 2;
  /** A torch's light on a wall facing it at a meter (display units, before albedo). */
  readonly torchLight = uniform(5);
  /** A torch's light falls to a quarter at this distance (m), and on as its inverse fourth power. */
  readonly torchReach = uniform(3.2);
  /** The flames' brightness (display units). */
  readonly flameBrightness = uniform(3.5);
  readonly stats = { tunnels: 0, chunks: 0, drawn: 0, triangles: 0 };
  private records: TunnelRecord[] = [];
  private chunks: TunnelChunk[] = [];
  private keys: number[] = [];
  private radius = 1;
  private readonly built = new Map<number, Built>();
  private readonly material: MeshBasicNodeMaterial;
  private readonly flameMaterial: MeshBasicNodeMaterial;
  private readonly recessMaterial: MeshBasicNodeMaterial;
  /** The plugs of the portals drawn this frame. */
  private readonly plugs = new Set<number>();
  private frame = 0;
  private near: number[] = [];

  constructor(
    private readonly terrain: TerrainRenderer | null,
    private readonly lighting: PlanetLighting,
  ) {
    this.material = this.boreMaterial();
    this.flameMaterial = this.flamesMaterial();
    this.recessMaterial = recessMaterial(lighting);
  }

  /** The world's tunnels; null clears them. */
  setAlignments(al: Alignments | null, seed: WorldSeed = 0): void {
    this.clear();
    this.records = al ? tunnelRecords(al) : [];
    this.radius = al?.radius ?? 1;
    this.keys = this.records.map((t) => tunnelKey(seed, t));
    this.chunks = this.records.flatMap((t, i) => tunnelChunks(t, i, this.radius));
    this.stats.tunnels = this.records.length;
    this.stats.chunks = this.chunks.length;
  }

  /** The bore's material: the kit's colors under torch light and the mouths' daylight. */
  private boreMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const apIn = varyingProperty('vec3', 'vTunnelInscatter');
    const apTr = varyingProperty('vec3', 'vTunnelTransmittance');
    const local = attribute('position', 'vec3');
    m.positionNode = Fn(() => {
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(local, 1)).xyz as V3, 6);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return local;
    })();
    const objectVector = (key: string) =>
      uniform(new Vector4()).onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | undefined)?.userData[key] as Vector4 | undefined) ?? NONE,
      );
    // Per chunk: (first torch's arc length, spacing, count, first side) and
    // (entry face, exit face, half-width, the portal torches' offset).
    const torch = objectVector('torch');
    const mouth = objectVector('mouth');
    m.colorNode = Fn(() => {
      const bore = attribute('bore', 'vec3');
      const s = bore.x;
      const u = bore.y;
      const v = bore.z;
      const nb = normalize(attribute('boreNormal', 'vec3'));
      const normal = normalize(attribute('normal', 'vec3')) as V3;
      const albedo = attribute('color', 'vec3') as V3;
      // Daylight from the mouths, full outside their faces.
      const inward = min(s.sub(mouth.x), mouth.y.sub(s));
      const day = exp(max(inward, 0).div(-3.5));
      const outdoor = L.shadeDiffuse(albedo, normal, positionWorld as V3).mul(day);
      const reach2 = this.torchReach.mul(this.torchReach);
      /** One torch's light at the fragment: its falloff, the face's facing and a flicker. */
      const light = (ts: F, tu: F, tv: F, k: F): F => {
        const d = vec3(ts.sub(s), tu.sub(u), tv.sub(v));
        const d2 = max(dot(d, d), 0.04);
        const facing = max(dot(nb, d.div(sqrt(d2))), 0)
          .mul(0.75)
          .add(0.25);
        const fall = pow(reach2.div(reach2.add(d2)), 2);
        const flicker = sin(time.mul(8.7).add(k.mul(2.3)))
          .mul(0.08)
          .add(sin(time.mul(15.1).add(k.mul(5.1))).mul(0.05))
          .add(1);
        return fall.mul(facing).mul(flicker) as F;
      };
      const first = torch.x;
      const spacing = max(torch.y, 1e-3);
      const count = torch.z;
      const k0 = clamp(floor(s.sub(first).div(spacing).add(0.5)), 0, max(count.sub(1), 0));
      const sum = float(0).toVar();
      for (const dk of [-1, 0, 1]) {
        const k = k0.add(dk);
        const valid = k.greaterThanEqual(0).and(k.lessThan(count));
        const side = torch.w.mul(float(1).sub(mod(k, 2).mul(2)));
        const ts = first.add(k.mul(spacing));
        const tu = side.mul(mouth.z.sub(TUNNEL.torchInset + 0.03));
        sum.addAssign(select(valid, light(ts, tu, float(TUNNEL.torchHeight), k), float(0)));
      }
      // The portals' torches, at the nearer mouth.
      const entry = abs(s.sub(mouth.x)).lessThan(abs(s.sub(mouth.y)));
      const ps = select(entry, mouth.x.sub(0.44), mouth.y.add(0.44));
      for (const side of [-1, 1])
        sum.addAssign(light(ps, mouth.w.mul(side), float(3.5), float(side * 7)));
      const torches = vec3(...TORCH_COLOR)
        .mul(this.torchLight.mul(sum))
        .add(vec3(...TUNNEL_AMBIENT));
      return L.applyAerial(outdoor.add(albedo.mul(torches)) as V3, apIn as V3, apTr as V3);
    })();
    return m;
  }

  /** The flames' material: emissive, flickering in size and brightness. */
  private flamesMaterial(): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const foot = attribute('foot', 'vec4');
    const flicker = sin(time.mul(11.3).add(foot.w.mul(3.1)))
      .mul(0.12)
      .add(sin(time.mul(17.9).add(foot.w.mul(1.7))).mul(0.06))
      .add(1);
    m.positionNode = foot.xyz.add(attribute('position', 'vec3').sub(foot.xyz).mul(flicker));
    m.colorNode = attribute('color', 'vec3').mul(this.flameBrightness.mul(flicker));
    return m;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    this.frame++;
    const show =
      this.enabled &&
      this.chunks.length > 0 &&
      heightAboveGround < this.maxAltitude &&
      (this.terrain?.exaggerationUniform.value ?? 1) === 1;
    this.group.visible = show;
    this.plugs.clear();
    if (!show) {
      this.terrain?.setPlugged('tunnels', new Set());
      return;
    }
    const R = this.radius;
    const radial = eye.clone().normalize();
    // Which chunks are near: refreshed every 30 frames (the camera moves little meanwhile).
    if (this.frame % 30 === 1 || this.near.length === 0) {
      this.near = chunksNear(this.chunks, radial, this.range, R);
    }
    let built = 0;
    let drawn = 0;
    let tris = 0;
    for (const i of this.near) {
      let b = this.built.get(i);
      if (!b) {
        if (built >= this.buildPerFrame) continue;
        built++;
        b = this.build(this.chunks[i]!);
        this.built.set(i, b);
      }
      b.lastUsed = this.frame;
      placeCameraRelative(b.bore, b.origin, eye);
      b.bore.visible = true;
      for (const r of b.recesses) {
        placeCameraRelative(r.mesh, r.mesh.userData.origin as Vec3d, eye);
        this.plugs.add(r.plug);
      }
      if (b.flames) {
        placeCameraRelative(b.flames, b.origin, eye);
        b.flames.visible = true;
      }
      drawn++;
      tris += b.triangles;
    }
    for (const [i, b] of this.built) {
      if (b.lastUsed === this.frame) continue;
      b.bore.visible = false;
      if (b.flames) b.flames.visible = false;
      for (const r of b.recesses) r.mesh.visible = false;
      if (this.frame - b.lastUsed > 300) {
        this.drop(b);
        this.built.delete(i);
      }
    }
    this.stats.drawn = drawn;
    this.stats.triangles = tris;
    this.terrain?.setPlugged('tunnels', new Set(this.plugs));
  }

  /**
   * Shows a drawn portal's recess while the terrain keeps its opening into the hill closed;
   * after the terrain's update, which decides it.
   */
  syncRecesses(): void {
    for (const b of this.built.values()) {
      const drawn = b.lastUsed === this.frame && this.group.visible;
      for (const r of b.recesses)
        r.mesh.visible = drawn && !(this.terrain?.plugOpen(r.plug) ?? false);
    }
  }

  /** Builds chunk `c`'s meshes (exposed for previews and tests). */
  build(c: TunnelChunk): Built {
    const t = this.records[c.tunnel]!;
    const g = buildTunnelChunk(t, c, this.radius, this.keys[c.tunnel] ?? 0);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(g.position, 3));
    geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
    geo.setAttribute('color', new BufferAttribute(g.color, 3));
    geo.setAttribute('bore', new BufferAttribute(g.bore, 3));
    geo.setAttribute('boreNormal', new BufferAttribute(g.boreNormal, 3));
    const bore = new Mesh(geo, this.material);
    bore.frustumCulled = false;
    const tl = torchLayout(t);
    const portal = portalTorches(t, t.portals[0], 1)[1]![1];
    bore.userData.torch = new Vector4(tl.first, tl.spacing, tl.count, tl.side);
    bore.userData.mouth = new Vector4(t.portals[0], t.portals[1], t.halfWidth, portal);
    this.group.add(bore);
    const recesses: Built['recesses'] = [];
    const point = (s: number, u: number, v: number) =>
      tunnelPoint(t, s, this.radius, v).addScaled(tunnelFrame(t, s).r, u);
    for (const end of [0, 1] as const) {
      if (!(end === 0 ? c.entry : c.exit)) continue;
      const g = portalRecess(point, t.portals[end], end === 0 ? 1 : -1, t.halfWidth, TUNNEL.spring);
      const mesh = throatMesh(g, this.recessMaterial);
      mesh.visible = false;
      this.group.add(mesh);
      recesses.push({ mesh, plug: mouthPlug(c.tunnel, end) });
    }
    let flames: Mesh | null = null;
    if (g.flames.triangles > 0) {
      const fg = new BufferGeometry();
      fg.setAttribute('position', new BufferAttribute(g.flames.position, 3));
      fg.setAttribute('color', new BufferAttribute(g.flames.color, 3));
      fg.setAttribute('foot', new BufferAttribute(g.flames.foot, 4));
      flames = new Mesh(fg, this.flameMaterial);
      flames.frustumCulled = false;
      this.group.add(flames);
    }
    return {
      bore,
      flames,
      recesses,
      origin: g.origin,
      lastUsed: this.frame,
      triangles: g.triangles + g.flames.triangles,
    };
  }

  /** The tunnels and their chunks (for previews and tests). */
  get tunnels(): readonly TunnelRecord[] {
    return this.records;
  }

  get allChunks(): readonly TunnelChunk[] {
    return this.chunks;
  }

  /** Indices of the chunks drawn at the last update. */
  get nearChunks(): readonly number[] {
    return this.near;
  }

  private drop(b: Built): void {
    this.group.remove(b.bore);
    b.bore.geometry.dispose();
    for (const r of b.recesses) {
      this.group.remove(r.mesh);
      r.mesh.geometry.dispose();
    }
    if (b.flames) {
      this.group.remove(b.flames);
      b.flames.geometry.dispose();
    }
  }

  clear(): void {
    for (const b of this.built.values()) this.drop(b);
    this.built.clear();
    this.near = [];
    this.terrain?.setPlugged('tunnels', new Set());
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.flameMaterial.dispose();
    this.recessMaterial.dispose();
  }
}
