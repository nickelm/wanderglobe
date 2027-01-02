/**
 * A grown tree in the world view (P-078, WP-2.248): the trees of `tools/treeKit/` with the forest's
 * own paint and light. `grownForest.ts` draws them in the woods, behind a switch.
 *
 * - **One shader for every kind.** What differs is a few numbers (`GROWN_KINDS`: the ramp of greens,
 *   the bark, the fall's hue), held in uniforms, so the kinds' materials share one pipeline and the
 *   one leaf atlas.
 * - **The same instance** as the forest layer's trees (`iBase`, `iUp`, `iParams`), so a list of them
 *   can take either.
 * - **Wood** wears the baked bark (`barkToneOn`), laid along each limb.
 * - **Leaves** are cards cut out of the leaf atlas (`leafKit.ts`). A card seen edge-on would be a
 *   line, so the vertex shader turns it toward the eye (`CARD_EASE`): the further from facing, the
 *   more. A card that faces the eye stands as it was grown, one that is exactly edge-on is not
 *   turned either (it is about to show its other side) and has faded by then, so nothing jumps.
 * - **The cut** is by MSAA's coverage where there are samples, else by a plain test; the atlas's
 *   levels keep their cover, so a crown stays as full from afar.
 * - **Light** as on the near crowns: normals out of the leaf masses, the baked clusters' lean and
 *   tone over them, `canopyLight` with the low sun through the leaves, the seasons and the snow.
 * - **Winter.** Where a leafy tree has lost its leaves, by the same temperature and the same draw as
 *   today's trees, its cards show the atlas's tile of bare twigs: the same geometry, no other model.
 * - **Shadows** come from the cards at rest, cut out too, so they do not move with the eye.
 * - **Low boughs give way** to who walks among them (WP-2.228c, `swungNode`): a field of the place, so
 *   leaves keep to their wood. Trunks and thick limbs stand. The shadows leave it out: they are soft
 *   over more than a bough is moved, and the pass stays as cheap as it was.
 * - **Wind**: the crown sways, the limbs swing each in its own time, the leaves flutter
 *   (`TreeWind`).
 */
import {
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  acos,
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  Fn,
  fract,
  fwidth,
  If,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  pow,
  select,
  sign,
  sin,
  sqrt,
  smoothstep,
  step,
  texture,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { BARK, BARK_MEANS } from '../../../workers/forestKit';
import {
  leafAtlas,
  LEAF_CUT,
  LEAF_GRID,
  LEAF_SPRAY_TONE,
  TWIG_TILE,
} from '../../../workers/leafKit';
import type { LeafAtlas } from '../../../workers/leafKit';
import { leavesFromWorker } from './leafWorker';
import type { ClimateTexture } from '../../common/climateTexture';
import { hexToLinear, MODEL_COLORS } from '../../common/models/palettes';
import { CARD_REACH, WOOD_GIRTH } from '../../common/models/treeKit';
import type { TreeMesh } from '../../common/models/treeKit';
import { LUMA } from '../atmosphere/model';
import type { PlanetLighting } from '../lighting/planetLighting';
import { castShadows, CROWN_RECEIVE } from '../lighting/objectShadow';
import type { LandShading } from '../terrain/landShading';
import { canopyLight, rampColor } from './canopyPaint';
import { FALL, foliage, LEAFLESS_JITTER, LEAFLESS_T } from './foliage';
import { swungNode } from '../ground/passerBend';
import { LIMBS } from '../ground/passers';
import { screenDither } from './impostorMaterial';
import {
  BARK_LOOK,
  barkToneOn,
  FOREST_PAINT,
  LEAF_FOOTPRINT_MAX,
  leafTone,
  leanedNormal,
  pixelFootprint,
} from './forestPaint';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/**
 * How cards turn toward the eye: the cosine between the card and the view becomes its power `ease`
 * (1 not at all, 0 always facing); under `fade` of it the leaves drop out.
 */
export const CARD_EASE = { ease: 0.36, fade: [0.2, 0.42] as const } as const;

/** The look of a grown tree's leaves: the least of its color a leaf without sky keeps, and so on. */
export const GROWN_LOOK = {
  /** The share of its color that a leaf, and bark, which sees no sky keeps. */
  shade: 0.5,
  barkShade: 0.8,
  /** Bark over today's trunks': it stands under a wide crown, where those are dark. */
  barkLight: 1.25,
  /** The radii (m) between which a limb goes from its twigs' color to its bark's. */
  stout: [0.03, 0.09],
  /** The least share of the sun's light on leaves turned from it: it comes through them. */
  fill: 0.26,
  /** How much of the forest's baked leaf clusters lies over the painted leaves. */
  clusters: 0.6,
  /** How far a painted leaf leans the light. */
  lean: 0.45,
  /** The hue's spread from card to card. */
  hue: 0.14,
  /** The painted leaves' own tint over the kind's green: a little less blue. */
  tint: [1.05, 1.02, 0.82],
  /**
   * How far the eye is taken as in front of the leaves when the low sun's warm rim is found (0 as
   * it is): cards have so many edges that the full rim turns a whole crown to sand.
   */
  rim: 0.45,
  /** The same on needles, which are dark against a low sun but for a thin edge. */
  needleRim: 1.1,
  /** The snow on leaves in the shade of others, and on bare twigs, as shares of the full cover. */
  snow: 0.35,
  /**
   * The least and the most of it on needles. The least is small: they are dark, and a third of
   * white over them is a pale gray already.
   */
  needleSnow: [0.06, 0.75],
  bareSnow: 0.45,
  /** Fall colors over the painted leaves, which are lighter than today's crowns: their value, and its most. */
  fall: [0.68, 1.3],
} as const;

/** The wind on the grown trees: m/s in the world's frame, and the clock (s). */
export interface TreeWind {
  velocity: { value: Vector3 };
  time: { value: number };
}

/** What a kind's crown and bark are painted with (MODEL_COLORS' names). */
export interface GrownColors {
  bark: string;
  /** Wood too thin for the bark's color, and bare twigs. */
  twig: string;
  dark: string;
  mid: string;
  light: string;
}
export const OAK_COLORS: GrownColors = {
  bark: 'bark-dark',
  twig: 'bark-dark',
  dark: 'leaf-dark',
  mid: 'leaf',
  light: 'leaf-light',
};
const NEEDLES: GrownColors = {
  bark: 'bark',
  twig: 'bark',
  dark: 'leaf-conifer-dark',
  mid: 'leaf-conifer',
  light: 'leaf-conifer-light',
};

/** What a kind of the trees' file is drawn with: `grownTreeMaterial` takes it as it is. */
export interface GrownKind {
  colors: GrownColors;
  bark: number;
  fall: readonly [number, number];
  /** Keeps its leaves: no fall, no winter. */
  evergreen: boolean;
}
export const GROWN_KINDS: Readonly<Record<string, GrownKind>> = {
  oak: { colors: OAK_COLORS, bark: BARK.furrowed, fall: [0.7, 0.6], evergreen: false },
  broadleaf: {
    colors: { ...OAK_COLORS, bark: 'bark', twig: 'bark' },
    bark: BARK.furrowed,
    fall: [0.5, 1],
    evergreen: false,
  },
  birch: {
    colors: {
      bark: 'bark-pale',
      twig: 'bark',
      dark: 'leaf-birch-dark',
      mid: 'leaf-birch',
      light: 'leaf-birch-light',
    },
    bark: BARK.birch,
    fall: [0.05, 0.1],
    evergreen: false,
  },
  poplar: {
    colors: { ...OAK_COLORS, bark: 'bark', twig: 'bark' },
    bark: BARK.furrowed,
    fall: [0.08, 0.15],
    evergreen: false,
  },
  fir: { colors: NEEDLES, bark: BARK.plated, fall: [0, 0], evergreen: true },
  pine: { colors: NEEDLES, bark: BARK.plated, fall: [0, 0], evergreen: true },
};

let atlasTexture: DataTexture | null = null;
/** The leaf atlas behind the texture, for its size and its baking time. */
export let grownLeafAtlas: LeafAtlas | null = null;

/**
 * Has the leaves painted beside the page, in the forest kit's worker, and waits for them: to call
 * before a material is made. Where there is no worker, `leafTexture` paints them.
 */
export async function paintLeaves(): Promise<void> {
  if (!atlasTexture) grownLeafAtlas ??= await leavesFromWorker({ leaves: 'oak' });
}

/** The leaves' texture; painted here on the first call if `paintLeaves` has not had them painted. */
export function leafTexture(): DataTexture {
  if (atlasTexture) return atlasTexture;
  return (atlasTexture = atlasOf((grownLeafAtlas ??= leafAtlas('oak')), 'tree leaves'));
}

/** A painted atlas as a texture with its own levels. */
export function atlasOf(a: LeafAtlas, name: string): DataTexture {
  const t = new DataTexture(a.mips[0] as Uint8Array<ArrayBuffer>, a.size, a.size);
  t.name = name;
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  t.mipmaps = a.mips.map((data, i) => ({
    data: data as Uint8Array<ArrayBuffer>,
    width: a.size >> i,
    height: a.size >> i,
  }));
  t.needsUpdate = true;
  return t;
}

/** A form's geometry: three vertex buffers (floats, signed and unsigned bytes) and the index. */
export function grownGeometry(m: TreeMesh): BufferGeometry {
  const n = m.position.length / 3;
  const f = new Float32Array(n * 5);
  const s = new Int8Array(n * 12);
  const u = new Uint8Array(n * 8);
  for (let i = 0; i < n; i++) {
    f.set(m.position.subarray(i * 3, i * 3 + 3), i * 5);
    f.set(m.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
    s.set(m.normal.subarray(i * 4, i * 4 + 4), i * 12);
    s.set(m.card.subarray(i * 4, i * 4 + 4), i * 12 + 4);
    s.set(m.offset.subarray(i * 4, i * 4 + 4), i * 12 + 8);
    u.set(m.color.subarray(i * 4, i * 4 + 4), i * 8);
    u.set(m.wind.subarray(i * 4, i * 4 + 4), i * 8 + 4);
  }
  const g = new BufferGeometry();
  const fb = new InterleavedBuffer(f, 5);
  const sb = new InterleavedBuffer(s, 12);
  const ub = new InterleavedBuffer(u, 8);
  g.setAttribute('position', new InterleavedBufferAttribute(fb, 3, 0));
  g.setAttribute('leafUv', new InterleavedBufferAttribute(fb, 2, 3));
  g.setAttribute('normal', new InterleavedBufferAttribute(sb, 4, 0, true));
  g.setAttribute('card', new InterleavedBufferAttribute(sb, 4, 4, true));
  g.setAttribute('offset', new InterleavedBufferAttribute(sb, 4, 8, true));
  g.setAttribute('color', new InterleavedBufferAttribute(ub, 4, 0, true));
  g.setAttribute('wind', new InterleavedBufferAttribute(ub, 4, 4, true));
  g.setIndex(new BufferAttribute(n < 65536 ? Uint16Array.from(m.index) : m.index, 1));
  return g;
}

/** Room for `count` trees of one form; the caller writes the instances as the forest layer does. */
export function grownMesh(form: BufferGeometry, material: GrownTreeMaterial, count: number): Mesh {
  const g = new InstancedBufferGeometry();
  for (const name of Object.keys(form.attributes)) g.setAttribute(name, form.getAttribute(name));
  g.setIndex(form.getIndex());
  g.setAttribute('iBase', new InstancedBufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('iUp', new InstancedBufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(count * 4), 4));
  g.instanceCount = count;
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  castShadows(mesh, 'trees');
  return mesh;
}

export type GrownTreeMaterial = MeshBasicNodeMaterial & { maskShadowNode: Node<'bool'> | null };

export interface GrownTreeOptions {
  lighting: PlanetLighting;
  climate: ClimateTexture;
  land: LandShading;
  exaggeration: F;
  wind: TreeWind;
  colors: GrownColors;
  /** The bark's kind (`BARK`). */
  bark: number;
  /** Fall hue: base and spread across trees (0 yellow, 0.5 orange, 1 red). */
  fall: readonly [number, number];
  /** Keeps its leaves through the year (none if left out). */
  evergreen?: boolean;
  /** Whether the scene is drawn with several samples a pixel. */
  multisampled: boolean;
  /**
   * The share of the screen's dither (`screenDither`) in which a tree at a distance (m) is drawn in
   * the form its mesh holds, from and to: where forms hand over to each other (`grownForest.ts`).
   */
  band?: (distance: F) => { from: F; to: F };
  /** Draws the frames of the tree's impostor instead of a tree in the world (`grownBake.ts`). */
  bake?: GrownBake;
  /** Draws the forest floor's saplings or bushes instead of trees (`undergrowth.ts`). */
  plant?: GrownPlant;
}

/** A plant of the forest floor (WP-2.159): where it stands and which corner is drawn, in the vertex stage. */
export interface GrownPlant {
  /** Its foot in the mesh's frame, exaggeration and all (m), its up (unit), its raw height (m). */
  ground: V3;
  up: V3;
  raw: F;
  /** Its size as it is drawn, its turn (rad) and its shade. */
  size: F;
  turn: F;
  shade: F;
  /** The corner, as `TreeMesh` has it, with `offset` in meters from the spray's foot. */
  corner: { position: V3; normal: V3; card: V4; offset: V4; color: V4; uv: V2; wind: V4 };
  /** A card's own axis across (unit). */
  axis: V3;
  /**
   * The sprays' atlas, `LEAF_GRID` tiles a side as the leaves', and its tile of a bare twig; null where
   * the leaves stay and wither, as a fern's.
   */
  atlas: DataTexture;
  bare: number | null;
  /** What its living leaves' color is multiplied with, by the climate's texel. */
  tint?: (climate: V4) => V3;
  /**
   * How far toward the sun its light is looked up (m): past the plant itself, so that the trees shade
   * it and its own leaves, thinner than the shadow map's texels, do not go in and out of their shadow.
   */
  past: F;
  /** The light its shaded side keeps (`GROWN_LOOK.fill` is the trees'). */
  fill: number;
  /**
   * How its cards turn toward the eye: the tangent of what they lack grows by this. A tree's
   * (`CARD_EASE`) turn over within a degree or two of the eye's way round them, which shows at arm's
   * length. Under `fade` of the cosine that is left a leaf drops out.
   */
  ease: number;
  fade: readonly [number, number];
  /**
   * How far who passes moves a point of it (m, in the mesh's frame as the point is): a spray goes as
   * a whole, by its foot. `limb` is how far out on a limb it hangs (`wind`'s second).
   */
  bent?: (at: V3, limb: F) => V3;
}

/** How a frame of an impostor is looked at, all in the tree's own frame (m). */
export interface GrownBake {
  /** Toward the eye (unit). */
  view: V3;
  /** 1 for the frames of a leafless tree. */
  bare: F;
  /** A point's place in the target (clip space). */
  place(p: V3): V4;
  /** The leaf's or bark's own color, unlit, as it is written; its normal and point are kept for `out`. */
  write(albedo: V3, normal: V3, point: V3): V4;
  /** What the fragment writes, from `write`'s color. */
  out(color: V4): Node;
}

/** A palette color as a uniform, so that every kind's shader is the same text. */
const linear = (name: string) =>
  vec3(uniform(new Color(...hexToLinear(MODEL_COLORS[name]!))) as unknown as V3) as V3;

/** The material of a kind's grown trees, both forms, wood and leaves in one draw. */
export function grownTreeMaterial(o: GrownTreeOptions): GrownTreeMaterial {
  const { lighting, climate, land } = o;
  const m = new MeshBasicNodeMaterial({ side: DoubleSide }) as GrownTreeMaterial;
  m.name = 'grown trees';
  m.alphaToCoverage = o.multisampled;
  const { bake, band, plant } = o;
  const base = (bake || plant ? vec3(0) : attribute('iBase', 'vec3')) as V3;
  const up = (plant?.up ?? (bake ? vec3(0, 1, 0) : normalize(attribute('iUp', 'vec3')))) as V3;
  // Raw height, scale, angle, shade.
  const params = (bake || plant ? vec4(0, 1, 0, 1) : attribute('iParams', 'vec4')) as V4;
  const { raw, size, turn, shade } = plant ?? {
    raw: params.x as F,
    size: params.y as F,
    turn: params.z as F,
    shade: params.w as F,
  };
  const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
  const t1 = cross(up, t0);
  const ca = cos(turn);
  const sa = sin(turn);
  const ax = t0.mul(ca).add(t1.mul(sa));
  const az = t1.mul(ca).sub(t0.mul(sa));
  const ground = plant?.ground ?? base.add(up.mul(max(raw, 0).mul(o.exaggeration)));
  const own = plant?.corner;
  const local = own?.position ?? attribute('position', 'vec3');
  const card = own?.card ?? attribute('card', 'vec4');
  const offset = own?.offset ?? attribute('offset', 'vec4');
  const sway = own?.wind ?? attribute('wind', 'vec4');
  const color = own?.color ?? attribute('color', 'vec4');
  const reach = plant ? 1 : CARD_REACH;
  const isCard = offset.w;
  const toWorld = (v: V3) => (bake ? v : (ax.mul(v.x).add(up.mul(v.y)).add(az.mul(v.z)) as V3));
  const toTree = (v: V3) => (bake ? v : (vec3(dot(v, ax), dot(v, up), dot(v, az)) as V3));

  const inscatter = varyingProperty('vec3', 'vGrownInscatter');
  const transmittance = varyingProperty('vec3', 'vGrownTransmittance');
  const treePoint = varyingProperty('vec3', 'vGrownPoint');
  const across = varyingProperty('vec3', 'vGrownAcross');
  const over = varyingProperty('vec3', 'vGrownOver');
  // How squarely a card is seen, 1 on wood.
  const facing = varyingProperty('float', 'vGrownFacing');
  // The dither's share that is this form's.
  const forms = varyingProperty('vec2', 'vGrownForms');

  const place = (eye: boolean) =>
    Fn(() => {
      const mid = local.sub(offset.xyz.mul(reach)).toVar();
      const arm = offset.xyz.mul(reach).toVar();
      const n = card.xyz.toVar();
      // The card's own axes, from where its corner lies.
      const sx = sign(card.w);
      const sy = select(abs(card.w).greaterThan(0.7), float(1), float(-1));
      if (eye) {
        facing.assign(1);
        If(isCard.greaterThan(0.5), () => {
          n.assign(normalize(n));
          const u = (plant?.axis ?? normalize(arm.mul(sx).sub(cross(n, arm).mul(sy)))).toVar();
          const v = cross(n, u).toVar();
          const rel = modelWorldMatrix.mul(vec4(ground.add(toWorld(mid as V3).mul(size)), 1)).xyz;
          const view = (bake ? bake.view : normalize(toTree(rel.negate() as V3))).toVar();
          const c = dot(n, view).toVar();
          const a = clamp(abs(c), 0, 1).toVar();
          const eased = (
            plant
              ? a.div(
                  sqrt(
                    a.mul(a).add(
                      a
                        .mul(a)
                        .oneMinus()
                        .div(plant.ease ** 2),
                    ),
                  ),
                )
              : pow(a, float(CARD_EASE.ease))
          ).toVar();
          facing.assign(eased);
          // Turn the card by what the ease asks, in the plane of its normal and the view.
          const swung = acos(a).sub(acos(clamp(eased, 0, 1)));
          const toward = view.mul(select(c.lessThan(0), float(-1), float(1))).sub(n.mul(a));
          const w = toward.div(max(length(toward), 1e-4)).toVar();
          const swing = (x: V3) => {
            const k = dot(x, w);
            return x.add(
              w
                .mul(cos(swung).sub(1))
                .sub(n.mul(sin(swung)))
                .mul(k),
            ) as V3;
          };
          arm.assign(swing(arm as V3));
          across.assign(toWorld(swing(u as V3)));
          over.assign(toWorld(swing(v as V3)));
        });
      }
      const p = mid.add(arm).toVar();
      // Wind, in the tree's frame: the crown leans and sways, limbs swing, leaves flutter.
      const wind = toTree(vec3(o.wind.velocity as unknown as V3) as V3).toVar();
      const strength = length(wind);
      const t = o.wind.time as unknown as F;
      const ownGust = turn.mul(3.7);
      const limb = sway.w.mul(6.283);
      const gust = sin(t.mul(0.9).add(ownGust))
        .mul(0.5)
        .add(sin(t.mul(0.37).add(ownGust.mul(1.7))).mul(0.35))
        .add(0.55);
      const lean = wind.mul(sway.x.mul(gust).mul(0.012));
      const swingOf = sin(t.mul(1.7).add(limb).add(ownGust)).mul(sway.y).mul(strength).mul(0.007);
      const flutter = sin(t.mul(5.3).add(limb).add(sway.z.mul(43)).add(mid.x.mul(2.1)))
        .mul(sway.z)
        .mul(strength)
        .mul(0.0045);
      p.addAssign(lean);
      // The shadow leans with the crown and does no more: a leaf that flutters over the shadow
      // map's texels opens and shuts its holes, and spots of sun blinked on the plants below.
      if (eye) {
        p.addAssign(vec3(sin(limb), 0.8, cos(limb)).mul(swingOf));
        p.addAssign(vec3(0.6, 1, -0.5).mul(flutter));
      }
      const world = ground.add(toWorld(p as V3).mul(size)).toVar();
      if (plant?.bent) {
        world.addAssign(plant.bent(ground.add(toWorld(mid as V3).mul(size)) as V3, sway.y as F));
      } else if (eye && !bake) {
        const thick = smoothstep(...LIMBS.girth, color.w.mul(size).mul(WOOD_GIRTH));
        const rel = (v: V3) => modelWorldMatrix.mul(vec4(v, 1)).xyz as V3;
        world.addAssign(
          swungNode(rel(world as V3), {
            foot: rel(ground),
            up,
            flex: max(isCard, thick.oneMinus()) as F,
          }),
        );
      }
      if (bake) {
        treePoint.assign(p);
        return bake.place(p as V3);
      }
      if (band) {
        const b = band(length(modelWorldMatrix.mul(vec4(ground, 1)).xyz) as F);
        if (eye) forms.assign(vec2(b.from, b.to));
        // None of it is this form's: no triangle.
        world.assign(select(b.to.lessThanEqual(b.from), ground, world));
      }
      if (eye) {
        if (!plant) treePoint.assign(p.mul(size));
        const ap = lighting.atmosphere.aerialPerspective(
          modelWorldMatrix.mul(vec4(world, 1)).xyz as V3,
          3,
          true,
        );
        inscatter.assign(ap.inscatter);
        transmittance.assign(ap.transmittance);
      }
      return world;
    })();
  if (bake) m.vertexNode = place(true);
  else {
    m.positionNode = place(true);
    m.castShadowPositionNode = place(false);
  }

  // The climate is the tree's, so it is read once a vertex; its temperature decides the leaves.
  const climateHere = varying(climate.sample(up as V3) as V4) as V4;
  const evergreen = uniform(o.evergreen ? 1 : 0) as unknown as F;
  const fell = float(LEAFLESS_T).add(
    fract(turn.mul(3.17))
      .sub(0.5)
      .mul(2 * LEAFLESS_JITTER),
  );
  // A plant of the floor turns by its own place's year, as an orchard does: where midsummer itself is
  // cold, a bush is green then. No leafy tree stands there to ask for the same.
  const leafTemperature = (c: V4, h: F): F =>
    plant ? land.plantedTemperature(c, h, up as V3) : land.surfaceTemperature(c, h, up as V3);
  const leafless = () =>
    isCard
      .mul(step(leafTemperature(climate.sample(up as V3) as V4, raw), fell))
      .mul(step(0, shade))
      .mul(evergreen.oneMinus()) as F;
  // A plant's corners are read in the vertex stage alone: what the fragment needs goes over together,
  // for there are sixteen inter-stage variables.
  const carried = plant ? (varying(vec3(raw, isCard, leafless())) as V3) : null;
  const rawHere = (carried?.x ?? raw) as F;
  const onCard = (carried?.y ?? isCard) as F;
  const bare = (carried?.z ?? (bake ? isCard.mul(bake.bare) : varying(leafless()))) as F;
  const temperature = land.surfaceTemperature(climateHere, rawHere, up as V3);
  // Bare, a card shows the twigs' tile in place of its own; its corner is in the sign of `card.w`.
  const leafUv = own?.uv ?? (attribute('leafUv', 'vec2') as V2);
  const twigTile = (plant ? plant.bare : TWIG_TILE) ?? TWIG_TILE;
  const twig = vec2(twigTile % LEAF_GRID, Math.floor(twigTile / LEAF_GRID))
    .add(vec2(step(0, card.w), step(0.7, abs(card.w))))
    .div(LEAF_GRID);
  const uv = varying(
    plant?.bare === null ? leafUv : mix(leafUv, twig, step(0.5, plant ? leafless() : bare)),
  ) as V2;
  const atlas = plant?.atlas ?? leafTexture();
  const cut = texture(atlas, uv).a;
  m.maskShadowNode = onCard.lessThan(0.5).or(cut.greaterThan(LEAF_CUT)) as Node<'bool'>;

  const normal = normalize(
    own ? varying(toWorld(own.normal)) : toWorld(attribute('normal', 'vec4').xyz as V3),
  ) as V3;
  const tint = own ? (varying(own.color) as V4) : color;
  const dark = linear(o.colors.dark);
  const mid = linear(o.colors.mid);
  const light = linear(o.colors.light);
  const bark = linear(o.colors.bark);
  const thinWood = linear(o.colors.twig);
  const crownLuma = uniform(
    hexToLinear(MODEL_COLORS[o.colors.mid]!).reduce((s, c, i) => s + c * LUMA[i]!, 0),
  ) as unknown as F;
  const barkKind = uniform(o.bark) as unknown as F;
  const barkMean = vec3(uniform(new Vector3(...BARK_MEANS[o.bark]!)) as unknown as V3);
  const fall = uniform(new Vector3(o.fall[0], o.fall[1], 0)) as unknown as V3;
  const painted = Fn(() => {
    if (band) {
      const at = screenDither(0);
      If(at.lessThan(forms.x).or(at.greaterThanEqual(forms.y)), () => {
        Discard();
      });
    }
    // Read where the control flow is still uniform: the level comes from the screen's derivatives.
    const leaf = texture(atlas, uv).toVar() as V4;
    const crown = step(0.5, onCard).toVar();
    // In winter a card is of twigs.
    const twigs = crown.mul(step(0.5, bare)).toVar();
    const soft = max(fwidth(leaf.a), 1e-3);
    const [gone, whole] = plant?.fade ?? CARD_EASE.fade;
    const edge = smoothstep(gone, whole, facing);
    // Seen from the side, a card's leaves shrink away before it is a line.
    const a = leaf.a.sub(float(1).sub(edge).mul(0.55));
    const cover = (
      o.multisampled ? clamp(a.sub(LEAF_CUT).div(soft).add(0.5), 0, 1) : step(LEAF_CUT, a)
    ).toVar();
    cover.assign(mix(float(1), cover, crown));
    If(cover.lessThan(0.05), () => {
      Discard();
    });
    const footprint = pixelFootprint(length(positionWorld) as F).toVar();
    // The forest's baked paint lies over an impostor as it is drawn.
    const plain = bake !== undefined;
    const paint = vec3(1).toVar();
    const lean = vec3(0).toVar();
    const thin = float(0.5).toVar();
    const lightNormal = normal.toVar();
    const albedo = vec3(0).toVar();
    // The sky it sees: all of its color from half a sky up.
    const seen = mix(
      mix(float(GROWN_LOOK.barkShade), GROWN_LOOK.shade, crown),
      1,
      smoothstep(0.02, 0.62, tint.y),
    );
    If(crown.greaterThan(0.5), () => {
      albedo.assign(
        rampColor(dark, mid, light, tint.x as F, tint.z.mul(2).sub(1) as F, GROWN_LOOK.hue).mul(
          vec3(...GROWN_LOOK.tint).mul(leaf.x.mul(LEAF_SPRAY_TONE)),
        ),
      );
      if (plant?.tint) albedo.mulAssign(plant.tint(climateHere));
      const lx = leaf.y.mul(2).sub(1);
      const ly = leaf.z.mul(2).sub(1);
      lightNormal.assign(
        normalize(normal.add(across.mul(lx).add(over.mul(ly)).mul(GROWN_LOOK.lean))),
      );
      thin.assign(tint.w.mul(0.25).add(leaf.a.oneMinus().mul(0.5)));
      albedo.assign(
        mix(
          albedo,
          mix(thinWood, FALL.twigs as unknown as V3, 0.4).mul(leaf.x.mul(LEAF_SPRAY_TONE)),
          twigs,
        ),
      );
      if (plain || plant) return;
      If(FOREST_PAINT.leaves.greaterThan(0.5).and(footprint.lessThan(LEAF_FOOTPRINT_MAX)), () => {
        const cluster = leafTone(treePoint as V3, footprint as F, turn as F);
        paint.assign(vec3(mix(float(1), cluster.tone, GROWN_LOOK.clusters)));
        lean.assign(cluster.lean.mul(GROWN_LOOK.clusters));
      });
    }).Else(() => {
      const stout = smoothstep(...GROWN_LOOK.stout, tint.w.mul(WOOD_GIRTH));
      albedo.assign(
        mix(thinWood, bark, stout).mul(tint.x.mul(0.6).add(0.75)).mul(GROWN_LOOK.barkLight),
      );
      if (plain || plant) return;
      If(FOREST_PAINT.bark.greaterThan(0.5).and(footprint.lessThan(BARK_LOOK.patchFade[1])), () => {
        const tone = barkToneOn(
          {
            around: uv.x as F,
            along: uv.y as F,
            radius: max(tint.w.mul(WOOD_GIRTH), 0.05) as F,
            over: treePoint.y as F,
          },
          barkKind,
          footprint as F,
          turn as F,
        );
        // Where two limbs' barks meet, the paint fades instead of breaking off.
        paint.assign(mix(barkMean, tone, tint.z));
      });
    });
    // A negative shade marks an evergreen tree of a deciduous kind (tropical forest).
    const toned = albedo.mul(paint).mul(seen).mul(abs(shade)).toVar();
    if (bake) return bake.write(toned as V3, lightNormal as V3, treePoint as V3);
    const sample = climateHere;
    const t = temperature.toVar() as F;
    const hue = fall.x
      .add(fract(turn.mul(7.31)).sub(0.5).mul(fall.y))
      .add(tint.z.sub(0.5).mul(0.25));
    const value = clamp(
      dot(toned, vec3(...LUMA))
        .div(crownLuma)
        .mul(GROWN_LOOK.fall[0]),
      0.2,
      GROWN_LOOK.fall[1],
    );
    let color: V3 = mix(
      toned,
      foliage(toned as V3, plant ? leafTemperature(climateHere, rawHere) : t, hue as F, value as F),
      crown.mul(step(0, shade)).mul(evergreen.oneMinus()).mul(twigs.oneMinus()),
    ) as V3;
    const snow = land
      .snowCover(
        t.add(land.snowLineShift({ up: up as V3 })),
        float(0),
        sample.z,
        fract(turn.mul(5.71)).sub(0.5).mul(0.35),
      )
      .mul(crown)
      // It lies on what faces up, and the needles and twigs under the uppermost show through it.
      .mul(smoothstep(0.05, 0.4, dot(lightNormal, up)))
      .mul(mix(float(1), GROWN_LOOK.bareSnow, twigs))
      .mul(
        mix(
          mix(float(GROWN_LOOK.snow), GROWN_LOOK.needleSnow[0], evergreen),
          mix(float(1), GROWN_LOOK.needleSnow[1], evergreen),
          smoothstep(mix(float(0.22), 0.34, evergreen), mix(float(0.46), 0.52, evergreen), leaf.x),
        ),
      );
    color = mix(land.wet(color), land.snowColor, snow.mul(0.95)) as V3;
    const n = leanedNormal(lightNormal as V3, lean as V3, ax as V3, up as V3, az as V3);
    const at = plant
      ? lighting.at(
          positionWorld.add(lighting.sunDirection.mul(plant.past)) as V3,
          n,
          undefined,
          undefined,
          float(1),
        )
      : lighting.at(positionWorld as V3, n, mix(float(1), CROWN_RECEIVE, crown));
    const lit = canopyLight(
      lighting,
      color,
      n,
      positionWorld as V3,
      at,
      normalize(
        normalize(positionWorld.negate()).add(
          n.mul(crown).mul(mix(float(GROWN_LOOK.rim), GROWN_LOOK.needleRim, evergreen)),
        ),
      ) as V3,
      crown.mul(plant?.fill ?? GROWN_LOOK.fill) as F,
      thin as F,
      crown as F,
    );
    return vec4(lighting.applyAerial(lit as V3, inscatter as V3, transmittance as V3), cover);
  })();
  if (bake) m.fragmentNode = bake.out(painted as V4);
  else m.colorNode = painted as V4;
  return m;
}

/** The wind's uniforms, calm until set. */
export function treeWind(): TreeWind {
  return { velocity: uniform(new Vector3()), time: uniform(0) };
}
