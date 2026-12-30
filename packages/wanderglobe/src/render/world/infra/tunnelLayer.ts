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
 *   between torches. Set for the indoor exposure (`tunnelLight.ts`).
 * - **Daylight** enters only through the mouths (WP-2.36a, D-114): outside a portal face
 *   the kit is shaded as the world (sun, sky, night); inside, after `INDOOR.shelter` m, a
 *   surface takes no sky light and no terrain shadow, only each mouth's light (the outdoor
 *   light on level ground there, computed per vertex) times its baked view of the opening and
 *   bounce (`bakePortalLight`), and the sun at the mouth where its ray leaves by the opening.
 * - **Enclosure** (`update`): where the camera stands in a bore, for the scene's exposure,
 *   the boxes of its air that fog and precipitation keep out of (`enclosure`, `boxes`); the bore's own aerial
 *   perspective drops out once the camera is inside. Figures in a bore take its light through
 *   `IndoorLight` (`lightFigure`).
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
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  mod,
  modelWorldMatrix,
  normalize,
  normalWorld,
  positionWorld,
  pow,
  select,
  sin,
  smoothstep,
  sqrt,
  time,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { modelSurface } from '../../common/models/threeModel';
import { soften } from '../../common/models/softForms';
import {
  kitFloor,
  kitRock,
  materialTone,
  MATERIAL_KIT_READY,
  TUNNEL_GROWTH,
} from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import { ROCK_LOOK } from '../ground/coverPaint';
import { MATERIAL } from '../../../workers/materialKit';
import type { WorldSeed } from '../../../core/rng';
import { Vec3d } from '../../../core/vec3d';
import { linePlanes } from '../../../world/edits/ground';
import type { Alignments } from '../../../world/networks/alignments';
import type { PlanetLighting, RampClass } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import {
  boreRings,
  buildTunnelChunk,
  chunksNear,
  portalTorches,
  seamedMouths,
  tunnelChunks,
  tunnelKey,
} from './tunnelKit';
import type { SeamMouth } from './portalLining';
import type { Seam } from '../../../world/edits/seams';
import type { TunnelChunk } from './tunnelKit';
import {
  crownHeight,
  mouthPlug,
  torchLayout,
  TUNNEL,
  tunnelFrame,
  tunnelPlace,
  tunnelPoint,
  tunnelRecords,
} from '../../../world/networks/tunnels';
import { INTERIOR_BOXES } from './interiorAir';
import { BoreSections, mouthView } from './portalCells';
import type { CellCamera, MouthView } from './portalCells';
import { portalRecess } from './openingKit';
import { recessMaterial, throatMesh } from './openingLayer';
import type { TorchLayout, TunnelPlace, TunnelRecord } from '../../../world/networks/tunnels';
import {
  boreBoxes,
  BoreSampler,
  enclosure,
  figurePortalLight,
  INDOOR,
  inwardDistance,
  shelter,
  TORCH_COLOR,
  TORCH_LIGHT,
  TORCH_OPEN,
  FLAME_INDOOR,
  TORCH_REACH,
  torchLightAt,
  TUNNEL_AMBIENT,
} from './tunnelLight';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const NONE = new Vector4();

/** No plugs forced open: the empty set `setInside` is given whenever no bore holds the camera. */
const NO_PLUGS: ReadonlySet<number> = new Set();

/**
 * How many updates a bore's mouths stay forced open after the camera's profile test last held
 * (D-424's grace, WP-2.83): the chase camera leaves the profile for a few frames at a bend or
 * at a mouth's plane, and the plug that answered the collar's verdict there swings with the
 * tile churn — the green flicker along the bore.
 */
const INSIDE_GRACE = 30;

export { TORCH_COLOR, TUNNEL_AMBIENT };

/**
 * The bore's own rock on the painted kit (WP-2.82, D-384): its patterns this many times
 * their size, as the landform props' are larger than the cover stones' — a hewn passage's
 * walls read in longer strokes than a boulder.
 */
const BORE_ROCK_SCALE = 2;

/** Most boxes of a bore's air handed to the precipitation (`boxes`). */
export const MAX_BOXES = INTERIOR_BOXES;

/**
 * The outdoor light that comes in at a mouth, at camera-relative point `rel` there: the opening's
 * brightness (`INDOOR.aperture` of the light on level ground, sun, sky, night and flashes) and the
 * sunlight there (after the air, the clouds and the terrain's shadow). Any shader stage; in a
 * vertex stage pass `vertex`, which drops the objects' shadow map (a depth comparison cannot be
 * emitted there, WP-2.82).
 */
export function mouthLight(L: PlanetLighting, rel: V3, vertex = false): { opening: V3; sun: V3 } {
  // The carried light at the mouth is not the opening's: a face inside takes it where it stands.
  const at = { ...(vertex ? L.atVertex(rel) : L.at(rel)), carried: undefined };
  return {
    opening: L.shadeDiffuse(vec3(1) as V3, at.up, rel, at).mul(INDOOR.aperture) as V3,
    sun: at.sunlight,
  };
}

/**
 * The light of a tunnel at a figure in it (an actor), as uniforms its material reads
 * (`indoorModelMaterial`): how far it stands under the rock, the torches' light there (CPU),
 * its view of each mouth and their bounce (`figurePortalLight`), and the mouths (camera-relative).
 */
export class IndoorLight {
  /** 0 under the sky, 1 under the rock (`shelter`). */
  readonly shelter = uniform(0);
  /** Torch light and the warm floor of light at the figure (linear, display units, before albedo). */
  readonly torches = uniform(new Vector3());
  /** Entry's and exit's view, entry's and exit's bounce. */
  readonly portal = uniform(new Vector4());
  readonly mouth0 = uniform(new Vector3());
  readonly mouth1 = uniform(new Vector3());
  /** The figure's place (planet-centered, m), set by its owner each frame before the scene draws. */
  readonly at = new Vec3d();
  /** Whether `at` holds a figure this frame. */
  active = false;

  /** Back to the open air. */
  clear(): void {
    this.shelter.value = 0;
    this.torches.value.set(0, 0, 0);
    this.portal.value.set(0, 0, 0, 0);
  }
}

/**
 * A figure's surface lit as `PlanetLighting.shadeDiffuse` lights it under the sky and by the
 * tunnel's light under the rock (`IndoorLight`): what `indoorModelMaterial` and the entities'
 * `entityMaterial` share. `world` is the unit shading normal.
 */
export function indoorDiffuse(
  L: PlanetLighting,
  indoor: IndoorLight,
  albedo: V3,
  world: V3,
  ramp?: RampClass,
): V3 {
  return Fn(() => {
    const outdoor = L.shadeDiffuse(albedo, world, positionWorld as V3, undefined, ramp).toVar();
    const lit = outdoor.toVar();
    If(indoor.shelter.greaterThan(0), () => {
      const m0 = mouthLight(L, indoor.mouth0 as unknown as V3).opening;
      const m1 = mouthLight(L, indoor.mouth1 as unknown as V3).opening;
      const p = indoor.portal;
      const inside = albedo.mul(
        m0
          .mul(p.x.add(p.z.mul(INDOOR.bounce)))
          .add(m1.mul(p.y.add(p.w.mul(INDOOR.bounce))))
          .add(indoor.torches),
      );
      const carried = L.carriedDiffuse(albedo, world, L.carriedAt(positionWorld as V3));
      lit.assign(mix(outdoor, carried ? inside.add(carried) : inside, indoor.shelter));
    });
    return lit;
  })() as V3;
}

/**
 * A model material lit as `litModelMaterial` under the sky and by the tunnel's light under the
 * rock (`IndoorLight`), for figures that walk into a bore.
 */
export function indoorModelMaterial(
  L: PlanetLighting,
  indoor: IndoorLight,
  ramp?: RampClass,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'indoor model';
  // The model's surface: its soft forms and kit material (WP-2.55b, `modelSurface`).
  const { albedo, normal } = modelSurface();
  const world = soften(
    normalWorld as V3,
    normalize(modelWorldMatrix.mul(vec4(normal, 0)).xyz) as V3,
  );
  m.colorNode = indoorDiffuse(L, indoor, albedo, world, ramp);
  return m;
}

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
  range = GROUND_PROFILE.layers.tunnelInteriors.range[1];
  /** Above this height over the ground, no tunnels are drawn (m). */
  maxAltitude = GROUND_PROFILE.layers.tunnelInteriors.ceiling!;
  /** Chunks built per frame at most. */
  buildPerFrame = 2;
  /** A torch's light on a wall facing it at a meter (display units, before albedo). */
  readonly torchLight = uniform(TORCH_LIGHT);
  /** A torch's light falls to a quarter at this distance (m), and on as its inverse fourth power. */
  readonly torchReach = uniform(TORCH_REACH);
  /** The torches' light at a meter under the open sky, at a face and in a cutting (D-268). */
  readonly torchLightOpen = uniform(TORCH_OPEN.light);
  /** The flames' brightness (display units) in the bore: bright under the indoor exposure too. */
  readonly flameBrightness = uniform(FLAME_INDOOR);
  /** The portals' flames' brightness, under the open sky. */
  readonly flameBrightnessOpen = uniform(TORCH_OPEN.flame);
  /**
   * The camera's enclosure, 0..1 (`enclosure`): 0 outside every bore, rising to 1 at
   * `INDOOR.depth` m in. As of the last `update`.
   */
  enclosure = 0;
  /** How far in from the nearer face the camera stands (m; 0 outside every bore). */
  inward = 0;
  /** The bore's aerial perspective: 1 seen from outside, 0 once the camera is inside. */
  private readonly boreAir = uniform(1);
  /** The bore the camera stands in, and where (as of the last update); null in the open. */
  private inside: { index: number; place: TunnelPlace } | null = null;
  /** Per tunnel, lazily: its sections for the cells and portals (`cells`). */
  private sections: (BoreSections | undefined)[] = [];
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
  /** Per tunnel, lazily: the planes of its line (`linePlanes`), its torches and its samplers. */
  private planes: (Vec3d[] | undefined)[] = [];
  private layouts: (TorchLayout | undefined)[] = [];
  private samplers: ([BoreSampler, BoreSampler] | undefined)[] = [];
  /** Per tunnel: each mouth's point of light (planet-centered) and its face's frame. */
  private mouths: ({ at: [Vec3d, Vec3d]; frames: ReturnType<typeof tunnelFrame>[] } | undefined)[] =
    [];
  /** The tunnels near the camera, and where the camera lies in each (as of the last update). */
  private nearTunnels: { index: number; place: TunnelPlace }[] = [];
  /** The plugs whose mouths were forced open at the last update that forced any (D-424's grace). */
  private lastForced: readonly number[] = [];
  /** The frame `lastForced` was set at. */
  private lastForcedFrame = -Infinity;
  private readonly eyeAt = new Vec3d();
  private readonly scratch = new Vec3d();

  constructor(
    private readonly terrain: TerrainRenderer | null,
    private readonly lighting: PlanetLighting,
  ) {
    this.material = this.boreMaterial();
    this.flameMaterial = this.flamesMaterial();
    this.recessMaterial = recessMaterial(lighting);
  }

  /** Each tunnel's mouths built from their seams (WP-2.96b), or the portal kit's (null). */
  private seamed: [SeamMouth | null, SeamMouth | null][] = [];

  /**
   * The world's tunnels; null clears them. With the world's `seams` (`bakeSeams`, WP-2.96b) a
   * mouth's lining is built from its seam, the headwall at its face as dressing (D-616 (a)).
   */
  setAlignments(al: Alignments | null, seed: WorldSeed = 0, seams: readonly Seam[] = []): void {
    this.clear();
    this.records = al ? tunnelRecords(al) : [];
    this.radius = al?.radius ?? 1;
    const byPortal = new Map(
      seams.filter((m) => m.owner.kind === 'tunnel' && m.kind === 'opening').map((m) => [m.id, m]),
    );
    this.seamed = this.records.map((t, i) =>
      byPortal.size > 0 ? seamedMouths(t, i, this.radius, byPortal) : [null, null],
    );
    this.planes = [];
    this.layouts = [];
    this.samplers = [];
    this.mouths = [];
    this.sections = [];
    this.nearTunnels = [];
    this.inside = null;
    this.keys = this.records.map((t) => tunnelKey(seed, t));
    this.chunks = this.records.flatMap((t, i) =>
      tunnelChunks(t, i, this.radius, boreRings(t, this.seamed[i]!)),
    );
    this.stats.tunnels = this.records.length;
    this.stats.chunks = this.chunks.length;
  }

  /**
   * The bore's material: the kit's colors under torch light, shaded as the world outside the
   * portal faces and by the mouths' light inside (D-114); its rock reads the painted kit's
   * rock layer and its placed parts the built models' material, with the soft forms
   * (WP-2.82, D-384).
   */
  private boreMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'tunnel bore';
    const apIn = varyingProperty('vec3', 'vTunnelInscatter');
    const apTr = varyingProperty('vec3', 'vTunnelTransmittance');
    const mouthOpening = [0, 1].map((k) => varyingProperty('vec3', `vTunnelMouth${k}`));
    const mouthSun = [0, 1].map((k) => varyingProperty('vec3', `vTunnelMouthSun${k}`));
    const local = attribute('position', 'vec3');
    const objectVector = (key: string) =>
      uniform(new Vector4()).onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | undefined)?.userData[key] as Vector4 | undefined) ?? NONE,
      );
    // Per chunk: (first torch's arc length, spacing, count, first side) and
    // (entry face, exit face, half-width, the portal torches' offset); per mouth, its point of
    // light (camera-relative) and the sun in its face's frame (along, right, up).
    const torch = objectVector('torch');
    const mouth = objectVector('mouth');
    const mouthAt = [objectVector('mouthAt0'), objectVector('mouthAt1')];
    const sunAt = [objectVector('sun0'), objectVector('sun1')];
    m.positionNode = Fn(() => {
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(local, 1)).xyz as V3, 6);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      // The light at each mouth, the same for the whole chunk: worked out per vertex.
      for (const k of [0, 1]) {
        const light = mouthLight(L, mouthAt[k]!.xyz as V3, true);
        mouthOpening[k]!.assign(light.opening);
        mouthSun[k]!.assign(light.sun);
      }
      return local;
    })();
    m.colorNode = Fn(() => {
      const bore = attribute('bore', 'vec3');
      const s = bore.x;
      const u = bore.y;
      const v = bore.z;
      const frame = attribute('boreNormal', 'vec4');
      const nb = normalize(frame.xyz);
      const sight = attribute('sight', 'vec4');
      // The surface (D-379, D-383, D-424): the normals are smooth in both frames — the
      // bore's own rock on the nominal arch, the placed parts on the builder's — and the
      // color is the patch, read per vertex so it blends across the quads' edges, without
      // the per-face tone (the flat Lambert look is retired
      // inside bores, whatever the soft-forms switch): the torches' pools and the sun
      // through a mouth shade round. The kit parts among the bore (the portal's masonry,
      // the torches' brackets) take the built models' material at
      // their face's coordinates (D-331), their patch colors with their occlusion; the
      // bore's own rock reads the kit's rock layer below.
      const normal = normalize(attribute('normal', 'vec3')) as V3;
      // The screen's gradients of the bore's frame, taken here where control flow is uniform:
      // along a bore every wall and the floor lie at a graze, where a level from the distance
      // alone undersamples the pattern along the run and it crawls and sparkles as the eye
      // moves. The rock and floor reads below take them, anisotropic (16 ×), so a face keeps
      // its detail across the run and averages it along.
      const boreDx = dFdx(bore).toVar();
      const boreDy = dFdy(bore).toVar();
      // The floors take the kit's own floor layers (D-441); the footprint from the distance
      // alone still sets the fades.
      const footprint = pixelFootprint(length(positionWorld)) as F;
      const floorMat = frame.w
        .greaterThan(float(MATERIAL.endgrain + 0.5))
        .and(frame.w.lessThan(float(MATERIAL.sett + 0.5)));
      const built = select(
        floorMat,
        kitFloor(frame.w, vec2(s, u), footprint, { dx: boreDx.xy, dy: boreDy.xy }),
        materialTone(
          select(frame.w.equal(float(MATERIAL.rock)), float(MATERIAL.none), frame.w),
          sight.zw,
        ),
      ) as V3;
      const surface = attribute('color', 'vec3').mul(built) as V3;
      // The bore's own rock (D-384): the kit's rock layer at the fragment's place in the
      // bore's frame, three reads on the frame's planes — grain, speckle, cracks and vein
      // in its value, the mottle — and the growth only where the daylight reaches. Until
      // the kit lands the patch stands alone (D-377).
      const grain = vec3(1).toVar();
      const growth = vec3(0).toVar();
      const grown = float(0).toVar();
      const portal = attribute('portal', 'vec4');
      // Under the sky outside the faces, under the rock from INDOOR.shelter m in.
      const inward = min(s.sub(mouth.x), mouth.y.sub(s));
      const open = float(1)
        .sub(smoothstep(0, INDOOR.shelter, inward))
        .toVar();
      If(
        MATERIAL_KIT_READY.greaterThan(0.5).and(
          frame.w.equal(float(MATERIAL.bore)).or(frame.w.equal(float(MATERIAL.rock))),
        ),
        () => {
          // The bore's own rock at its place in the bore's frame, and a rock part among it
          // (the dressing's boulders, D-442) at its own place there — the same rock, so a
          // fallen block matches the wall it came from.
          const k = kitRock(bore, nb, footprint, float(BORE_ROCK_SCALE), {
            dx: boreDx as V3,
            dy: boreDy as V3,
          });
          const mottle = k.mottle.mul(
            smoothstep(ROCK_LOOK.mottleFade[1], ROCK_LOOK.mottleFade[0], footprint),
          );
          grain.assign(
            vec3(1)
              .add(vec3(1.0, 0.85, 0.7).mul(mottle))
              .mul(k.value),
          );
          // WP-2.54b's growth, the bore's share of daylight for the climate's wet: lichen
          // where the light comes in, moss above it on faces that hold it.
          const daylit = smoothstep(0.05, 0.7, open);
          const lichen = k.lichen.mul(daylit).mul(0.75);
          const moss = k.moss
            .mul(daylit)
            .mul(smoothstep(0.2, 0.8, nb.z))
            .mul(0.5);
          grown.assign(max(lichen, moss).mul(TUNNEL_GROWTH));
          const [l0, l1, l2] = ROCK_LOOK.lichenColors;
          growth.assign(
            mix(
              mix(vec3(...l0), vec3(...l1), smoothstep(-0.05, 0.05, k.mottle)),
              vec3(...l2),
              smoothstep(0.1, 0.2, k.mottle),
            ),
          );
          growth.assign(
            mix(
              growth,
              vec3(...ROCK_LOOK.moss) as V3,
              clamp(moss.div(max(lichen.add(moss), 1e-4)), 0, 1),
            ),
          );
        },
      );
      const albedo = mix(surface.mul(grain), growth as V3, grown) as V3;
      const outdoor = vec3(0).toVar();
      If(open.greaterThan(0), () => {
        outdoor.assign(L.shadeDiffuse(albedo, normal, positionWorld as V3));
      });
      // The mouths' light: the opening's view and its bounce, baked per vertex.
      const fromMouths = (mouthOpening[0] as V3)
        .mul(portal.x.add(portal.z.mul(INDOOR.bounce)))
        .add((mouthOpening[1] as V3).mul(portal.y.add(portal.w.mul(INDOOR.bounce))));
      // The sun through a mouth: the fragment's ray toward it, followed in the face's frame
      // back to the face, passes inside the opening's profile.
      const B = mouth.z;
      const rho = min(float(TUNNEL.rise), B);
      const through = (sun: V4, face: F, dir: number, seen: F): F => {
        const g = s.sub(face).mul(dir);
        const out = sun.x.mul(-dir);
        const t = g.div(max(out, 1e-4));
        const uu = u.add(t.mul(sun.y));
        const vv = v.add(t.mul(sun.z));
        const x = abs(uu).div(B);
        const arch = rho.mul(sqrt(max(float(1).sub(x.mul(x)), 0))).add(TUNNEL.spring);
        const inside = smoothstep(-0.08, 0.08, B.sub(abs(uu)))
          .mul(smoothstep(-0.08, 0.08, vv))
          .mul(smoothstep(-0.08, 0.08, arch.sub(vv)));
        return select(
          out.greaterThan(0.01).and(g.greaterThan(0)),
          inside.mul(smoothstep(0.3, 0.8, seen)),
          float(0),
        ) as F;
      };
      const facing = max(dot(normal, L.sunDirection), 0);
      const sunlit = (mouthSun[0] as V3)
        .mul(through(sunAt[0]!, mouth.x as F, 1, sight.x as F))
        .add((mouthSun[1] as V3).mul(through(sunAt[1]!, mouth.y as F, -1, sight.y as F)))
        .mul(facing);
      const carried = L.carriedDiffuse(albedo, normal, L.carriedAt(positionWorld as V3));
      const daylit = albedo.mul(fromMouths.add(sunlit));
      const indoor = carried ? daylit.add(carried) : daylit;
      const daylight = select(open.greaterThanEqual(1), outdoor, mix(indoor, outdoor, open));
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
      // Under the sky, the torches at the outdoor exposure's levels; under the rock, the
      // indoor ones (D-268).
      const torchesOpen = vec3(...TORCH_COLOR)
        .mul(this.torchLightOpen.mul(sum))
        .add(vec3(...TORCH_OPEN.ambient));
      const torchesIn = vec3(...TORCH_COLOR)
        .mul(this.torchLight.mul(sum))
        .add(vec3(...TUNNEL_AMBIENT));
      const torches = select(
        open.greaterThanEqual(1),
        torchesOpen,
        mix(torchesIn, torchesOpen, open),
      );
      // Seen from inside, the air in the bore is the bore's: no haze.
      const air = this.boreAir;
      const inscatter = select(air.lessThan(1), (apIn as V3).mul(air), apIn as V3);
      const transmittance = select(air.lessThan(1), mix(vec3(1), apTr as V3, air), apTr as V3);
      return L.applyAerial(
        daylight.add(albedo.mul(torches)) as V3,
        inscatter as V3,
        transmittance as V3,
      );
    })();
    return m;
  }

  /** The flames' material: emissive, flickering in size and brightness. */
  private flamesMaterial(): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'flames';
    const foot = attribute('foot', 'vec4');
    const flicker = sin(time.mul(11.3).add(foot.w.mul(3.1)))
      .mul(0.12)
      .add(sin(time.mul(17.9).add(foot.w.mul(1.7))).mul(0.06))
      .add(1);
    m.positionNode = foot.xyz.add(attribute('position', 'vec3').sub(foot.xyz).mul(flicker));
    // The portals' flames (numbered below zero) burn under the sky, the rest in the bore.
    const brightness = select(foot.w.lessThan(0), this.flameBrightnessOpen, this.flameBrightness);
    m.colorNode = attribute('color', 'vec3').mul(brightness.mul(flicker));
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
    this.nearTunnels = [];
    this.inside = null;
    this.enclosure = 0;
    this.inward = 0;
    if (!show) {
      this.boreAir.value = 1;
      this.lastForced = [];
      this.lastForcedFrame = -Infinity;
      this.terrain?.setPlugged('tunnels', new Set());
      this.terrain?.setInside(NO_PLUGS);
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
      this.setMouths(b.bore, this.chunks[i]!.tunnel, eye);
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
    // The bore the camera stands in: its mouths open whatever the drawn ground's error,
    // for from inside they are the frame of the view (D-424) — the collar's rule serves
    // looks from outside, where a coarse cut would tear. Since WP-2.83 a bore whose mouth
    // the camera stands at opens its mouths too: within the bore's profile and a shelter
    // band of a face the drawn ground is at its finest, and the face's plane alone decided
    // the rule before, so a walker crossing it toggled the plug against the light (the
    // green flicker at the mouths).
    const inBore = this.locate(eye);
    const forced: number[] = [];
    if (inBore) forced.push(mouthPlug(inBore.index, 0), mouthPlug(inBore.index, 1));
    for (const { index, place } of this.nearTunnels) {
      if (inBore && index === inBore.index) continue;
      const t = this.records[index]!;
      if (Math.abs(place.lateral) > t.halfWidth + 0.5) continue;
      if (place.height < -1.5 || place.height > crownHeight(t.halfWidth) + 1.5) continue;
      const atFace = Math.min(Math.abs(place.s - t.portals[0]), Math.abs(place.s - t.portals[1]));
      if (atFace <= INDOOR.shelter) forced.push(mouthPlug(index, 0), mouthPlug(index, 1));
    }
    // And the force outlasts the test by a few frames (INSIDE_GRACE): a bend or a mouth's
    // plane takes the camera off the profile for a moment, and handing the mouths back to
    // the collar there is what toggled the plug (WP-2.83).
    if (forced.length) {
      this.lastForced = forced;
      this.lastForcedFrame = this.frame;
    } else if (this.frame - this.lastForcedFrame <= INSIDE_GRACE) {
      forced.push(...this.lastForced);
    }
    this.terrain?.setInside(forced.length ? new Set(forced) : NO_PLUGS);
  }

  /** The tunnel's mouths for chunk mesh `mesh`: their points of light and the sun in their faces' frames. */
  private setMouths(mesh: Mesh, index: number, eye: Readonly<Vec3d>): void {
    const m = this.mouthsOf(index);
    const sun = this.lighting.sunDirection.value;
    for (const end of [0, 1] as const) {
      const at = m.at[end];
      const rel = (mesh.userData[`mouthAt${end}`] ??= new Vector4()) as Vector4;
      rel.set(at.x - eye.x, at.y - eye.y, at.z - eye.z, 0);
      const { f, r, u } = m.frames[end]!;
      const v = (mesh.userData[`sun${end}`] ??= new Vector4()) as Vector4;
      v.set(
        sun.x * f.x + sun.y * f.y + sun.z * f.z,
        sun.x * r.x + sun.y * r.y + sun.z * r.z,
        sun.x * u.x + sun.y * u.y + sun.z * u.z,
        0,
      );
    }
  }

  /**
   * Each mouth's point of light: on the bore's line 2 m out from its face, half the crown's
   * height over the floor, where the opening's light is read (sun, sky, clouds, the terrain's
   * shadow); and the face's frame.
   */
  private mouthsOf(index: number): NonNullable<TunnelLayer['mouths'][number]> {
    let m = this.mouths[index];
    if (!m) {
      const t = this.records[index]!;
      const R = this.radius;
      const lift = crownHeight(t.halfWidth) / 2;
      const point = (end: 0 | 1) => {
        const face = t.portals[end];
        const s = Math.min(t.s.at(-1)!, Math.max(0, face + (end === 0 ? -2 : 2)));
        return tunnelPoint(t, s, R, lift);
      };
      m = {
        at: [point(0), point(1)],
        frames: [tunnelFrame(t, t.portals[0]), tunnelFrame(t, t.portals[1])],
      };
      this.mouths[index] = m;
    }
    return m;
  }

  private planesOf(index: number): Vec3d[] {
    return (this.planes[index] ??= linePlanes(this.records[index]!.points));
  }

  /**
   * Where the camera stands among the near tunnels: its enclosure, the bore's air and the
   * near tunnels for `boxes` and `lightFigure`. Returns the bore it stands in, or null.
   */
  private locate(eye: Readonly<Vec3d>): { index: number; place: TunnelPlace } | null {
    const R = this.radius;
    const seen = new Set<number>();
    let best: { index: number; place: TunnelPlace; inward: number } | null = null;
    const radial = this.scratch.copy(eye).normalize();
    for (const i of this.near) {
      const c = this.chunks[i]!;
      if (seen.has(c.tunnel)) continue;
      // Only chunks whose bounding circle comes within 100 m of the eye, along the ground.
      const along = Math.acos(Math.min(1, c.center.dot(radial))) * R;
      if (along > c.radius + 100) continue;
      seen.add(c.tunnel);
      const place = tunnelPlace(this.records[c.tunnel]!, this.planesOf(c.tunnel), eye, R);
      if (!place) continue;
      this.nearTunnels.push({ index: c.tunnel, place });
      const inward = inwardDistance(this.records[c.tunnel]!, place);
      if (inward > 0 && (!best || inward > best.inward)) best = { index: c.tunnel, place, inward };
    }
    if (!best) {
      this.boreAir.value = 1;
      return null;
    }
    this.inward = best.inward;
    this.enclosure = enclosure(best.inward);
    this.boreAir.value = 1 - shelter(best.inward);
    this.inside = { index: best.index, place: best.place };
    return this.inside;
  }

  /**
   * Cells and portals (WP-2.36b, D-271): what the camera sees of the outdoors from inside a
   * bore, or null where it does not stand in one (in the open, in a cutting, or off the bore's
   * profile, where everything is drawn as before). Hides this frame's chunks of bore beyond
   * what the camera sees along its own, and every other tunnel's while no mouth shows: they are
   * cells reached only through the outdoors. `update` shows them again on the next frame.
   */
  cells(camera: CellCamera): MouthView | null {
    const at = this.inside;
    if (!at || !this.group.visible) return null;
    const t = this.records[at.index]!;
    const p = at.place;
    // Only an eye well within the bore's profile: outside it the bore cannot bound its view.
    if (
      Math.abs(p.lateral) > t.halfWidth + 0.5 ||
      p.height < -0.3 ||
      p.height > crownHeight(t.halfWidth) + 0.5
    )
      return null;
    const sec = (this.sections[at.index] ??= new BoreSections(t, this.radius));
    const view = mouthView(sec, p.s, camera);
    const shown = view.mouths[0] !== null || view.mouths[1] !== null;
    const [lo, hi] = view.reach;
    for (const [i, b] of this.built) {
      if (b.lastUsed !== this.frame) continue;
      const c = this.chunks[i]!;
      const seen = c.tunnel === at.index ? c.s1 >= lo && c.s0 <= hi : shown;
      if (seen) continue;
      b.bore.visible = false;
      if (b.flames) b.flames.visible = false;
      for (const r of b.recesses) r.mesh.visible = false;
    }
    return view;
  }

  /**
   * Boxes of bore air around the camera that precipitation and the volumetrics keep out of
   * (`boreBoxes`), as 12 numbers each with the centers camera-relative: 14 m pieces within 56 m
   * along the bore, then 100 m pieces out to 456 m each way, at most `MAX_BOXES`. Returns how
   * many.
   */
  boxes(eye: Readonly<Vec3d>, out: number[]): number {
    out.length = 0;
    let n = 0;
    const R = this.radius;
    for (const { index, place } of this.nearTunnels) {
      if (Math.abs(place.lateral) > 60 || Math.abs(place.height) > 60) continue;
      const t = this.records[index]!;
      const s = place.s;
      const at = out.length;
      n += boreBoxes(t, s - 56, s + 56, R, 14, Math.min(8, MAX_BOXES - n), out);
      n += boreBoxes(t, s - 456, s - 56, R, 100, Math.min(4, MAX_BOXES - n), out);
      n += boreBoxes(t, s + 56, s + 456, R, 100, Math.min(4, MAX_BOXES - n), out);
      for (let k = at; k < out.length; k += 12) {
        out[k] = out[k]! - eye.x;
        out[k + 1] = out[k + 1]! - eye.y;
        out[k + 2] = out[k + 2]! - eye.z;
      }
      if (n >= MAX_BOXES) break;
    }
    return n;
  }

  /**
   * Sets `light`'s uniforms for a figure at `light.at` (planet-centered), camera at `eye`: the
   * tunnel's light under the rock, the open air elsewhere.
   */
  lightFigure(light: IndoorLight, eye: Readonly<Vec3d>): void {
    light.clear();
    if (!light.active || !this.group.visible) return;
    const R = this.radius;
    const x = this.eyeAt.copy(light.at);
    for (const { index } of this.nearTunnels) {
      const t = this.records[index]!;
      const place = tunnelPlace(t, this.planesOf(index), x, R);
      if (!place) continue;
      const inward = inwardDistance(t, place);
      if (inward <= 0) continue;
      light.shelter.value = shelter(inward);
      const layout = (this.layouts[index] ??= torchLayout(t));
      const offset = portalTorches(t, t.portals[0], 1)[1]![1];
      const torch = torchLightAt(
        t,
        layout,
        offset,
        place,
        this.torchLight.value,
        this.torchReach.value,
      );
      light.torches.value.set(
        TORCH_COLOR[0] * torch + TUNNEL_AMBIENT[0],
        TORCH_COLOR[1] * torch + TUNNEL_AMBIENT[1],
        TORCH_COLOR[2] * torch + TUNNEL_AMBIENT[2],
      );
      const samplers = (this.samplers[index] ??= [
        new BoreSampler(t, 0, R),
        new BoreSampler(t, 1, R),
      ]);
      const p = figurePortalLight(samplers, x, place);
      light.portal.value.set(...p);
      const m = this.mouthsOf(index);
      light.mouth0.value.set(m.at[0].x - eye.x, m.at[0].y - eye.y, m.at[0].z - eye.z);
      light.mouth1.value.set(m.at[1].x - eye.x, m.at[1].y - eye.y, m.at[1].z - eye.z);
      return;
    }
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
    const g = buildTunnelChunk(
      t,
      c,
      this.radius,
      this.keys[c.tunnel] ?? 0,
      this.seamed[c.tunnel] ?? [null, null],
    );
    // The material rides the frame normal and the kit's face coordinates the sight, so the
    // mesh keeps within the renderer's eight vertex buffers (WP-2.82).
    const frame = new Float32Array(g.material.length * 4);
    const sight = new Float32Array(g.material.length * 4);
    for (let j = 0; j < g.material.length; j++) {
      frame.set(g.boreNormal.slice(j * 3, j * 3 + 3), j * 4);
      frame[j * 4 + 3] = g.material[j]!;
      sight.set(g.sight.slice(j * 2, j * 2 + 2), j * 4);
      sight.set(g.uv.slice(j * 2, j * 2 + 2), j * 4 + 2);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(g.position, 3));
    geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
    geo.setAttribute('color', new BufferAttribute(g.color, 3));
    geo.setAttribute('bore', new BufferAttribute(g.bore, 3));
    geo.setAttribute('boreNormal', new BufferAttribute(frame, 4));
    geo.setAttribute('portal', new BufferAttribute(g.portal, 4));
    geo.setAttribute('sight', new BufferAttribute(sight, 4));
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
    dropMesh(b.bore);
    for (const r of b.recesses) dropMesh(r.mesh);
    if (b.flames) dropMesh(b.flames);
  }

  clear(): void {
    for (const b of this.built.values()) this.drop(b);
    this.built.clear();
    this.near = [];
    this.lastForced = [];
    this.lastForcedFrame = -Infinity;
    this.terrain?.setPlugged('tunnels', new Set());
    this.terrain?.setInside(NO_PLUGS);
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.flameMaterial.dispose();
    this.recessMaterial.dispose();
  }
}
