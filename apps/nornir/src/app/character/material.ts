/**
 * The one material every character is drawn with (P-051): the packs' painted detail in the
 * character's dyes, their relief and occlusion, wear, trimmed edges, metal, and a troll's bark and
 * moss. It works out a color and a normal; the light is the host's. In the world that is the
 * engine's painted light (`worldSurface.ts`), in a plain scene three's lights (here).
 *
 * The world's light on a figure is diffuse, so metal is painted as a painter does it: a bright sky
 * and a dark ground seen in it, and a highlight on its lit side, both as part of its color.
 *
 * Which character is drawn comes from the mesh (`userData.character`), what its pieces look like
 * from the dye table, so all of them share one pipeline.
 */
import { DoubleSide, MeshLambertNodeMaterial, Vector4 } from 'three/webgpu';
import type { DirectionalLight, Material, Node } from 'three/webgpu';
import {
  atan,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  cross,
  dFdx,
  dFdy,
  dot,
  exp,
  exp2,
  faceDirection,
  float,
  Fn,
  fract,
  If,
  int,
  interleavedGradientNoise,
  ivec2,
  max,
  min,
  mix,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalGeometry,
  normalize,
  normalWorldGeometry,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  saturate,
  screenCoordinate,
  select,
  smoothstep,
  texture,
  textureLoad,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { CharacterAssets } from './assets';
import { DyeTable, KINDS, TEXELS } from './dyes';
import { EDGE_REACH } from './library';
import { HANGS, HELD_RANK } from './plan';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** What a mesh of a character says of itself, in `userData.character`. */
export interface DrawnCharacter {
  /** Its row in the dye table. */
  row: number;
  /** 0 there, 1 gone. */
  dissolve: number;
  /** A flash of light on it, 0 to 1. */
  flash: number;
  /** The rank of what is in its hands or hangs at rest (`plan.ts`). */
  hold: number;
}

export const SURFACE_TUNING = {
  /**
   * How much nearer to the eye each layer of clothing is drawn than the one under it (m). The
   * garments come from packs that were not cut for each other and meet in many poses; moved along
   * the line of sight an outer one stays where it is on the screen and hides what pokes through.
   */
  layer: 0.008,
  /** The same for a skirt and a cloak below the hips, over the legs that stride through them (m). */
  skirt: 0.055,
  /** A tail lower than this over the ground settles on it (m). */
  tailRoom: 0.2,
  /** How deep the packs' relief is drawn: soft, as if painted. */
  relief: 0.8,
  /** How much of the packs' occlusion darkens the color. */
  occlusion: 0.75,
  /**
   * The painted value under each kind of surface goes by this power of the pack's: skin and hair
   * are painted with much light in them already, and the world's light comes on top.
   */
  value: { skin: 1.5, hair: 1.9, gear: 2.0 },
  /** The lightest a color gets (linear), so that nothing burns out in the sun. */
  brightest: 0.72,
  /**
   * Skin: how much more color than its dye a deep one gets and a pale one, in the world and in a
   * plain scene (the world's sun and tone curve bleach a pale one gray), the light through it,
   * the lightest it gets, and the gloss that models a deep one, whose color alone is too dark.
   */
  skin: {
    deep: 1.05,
    pale: { world: 2.4, scene: 1.45 },
    tint: [1.07, 0.968, 0.87],
    brightest: 0.46,
    gloss: 0.02,
  },
  /**
   * The light the ground throws back up onto what stands on it: a share of the sky's light and of
   * the sun's on level ground, in the ground's color. The engine's light leaves it out, and
   * without it the back of a figure in the sun is black.
   */
  bounce: { sky: 1.1, sun: 0.2, tint: [1.1, 1, 0.74] },
  /** What a metal sees of the sky, of the ground, and its highlight. */
  metal: { sky: 1.75, ground: 0.42, glint: 2.6 },
} as const;

/** A material for all characters of one host, and the table of their dyes. */
export interface CharacterSurface {
  readonly material: Material;
  readonly dyes: DyeTable;
  dispose(): void;
}

/**
 * In a plain scene with three's lights (the creator, the proving ground): `sun` is the light that
 * makes the highlights, wherever it is moved to.
 */
export function sceneSurface(assets: CharacterAssets, sun: DirectionalLight): CharacterSurface {
  const dyes = new DyeTable();
  const toSun = uniform(sun.position.clone().normalize()).onRenderUpdate((_, u) => {
    u.value.copy(sun.position).sub(sun.target.position).normalize();
  });
  const n = surfaceNodes(assets, dyes, toSun as unknown as V3, SURFACE_TUNING.skin.pale.scene);
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  material.positionNode = n.position;
  material.colorNode = n.albedo;
  // The normal is turned to the eye already, and three turns a back face's once more.
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(n.normal, 0)).xyz).mul(faceDirection);
  material.maskNode = n.opacity.greaterThan(interleavedGradientNoise(screenCoordinate.xy));
  return surfaceOf(material, dyes);
}

/** A surface of a host's material: named, and given back with its dyes. */
export function surfaceOf(material: Material, dyes: DyeTable): CharacterSurface {
  material.name = 'Character';
  return {
    material,
    dyes,
    dispose() {
      material.dispose();
      dyes.dispose();
    },
  };
}

interface SurfaceNodes {
  /** In the mesh's frame, after the skin's matrices. */
  position: V3;
  albedo: V3;
  /** Unit, in the world's axes, toward the eye's side of the sheet. */
  normal: V3;
  wrap: F;
  soft: F;
  opacity: F;
}

const NOBODY: DrawnCharacter = { row: 0, dissolve: 0, flash: 0, hold: 0 };

/** What a character looks like at a point, before the host's light. `toSun` is a unit vector. */
export function surfaceNodes(
  assets: CharacterAssets,
  dyes: DyeTable,
  toSun: V3,
  pale: number,
): SurfaceNodes {
  const T = SURFACE_TUNING;
  const who = uniform(new Vector4()).onObjectUpdate((f, u) => {
    const c = (f.object?.userData.character as DrawnCharacter | undefined) ?? NOBODY;
    u.value.set(c.row, c.dissolve, c.flash, c.hold);
  }) as unknown as V4;

  // The row and the layer are the same at a triangle's three corners; the edge's distance is not.
  const piece = varying(vec4(attribute('piece', 'vec4')), 'vPiece') as unknown as V4;
  const bind = varying(positionGeometry, 'vBind') as unknown as V3;
  const bindNormal = varying(normalGeometry, 'vBindNormal') as unknown as V3;
  const at = int(piece.x.add(0.5)).mul(TEXELS).toVar();
  const row = int(who.x.add(0.5));
  const texel = (k: number) => textureLoad(dyes.texture, ivec2(at.add(k), row)) as unknown as V4;
  const layer = int(piece.y.add(0.5));
  const mask = texture(assets.textures.mask, uv()).depth(layer).toVar() as unknown as V4;
  const relief = texture(assets.textures.surface, uv()).depth(layer).toVar() as unknown as V4;

  const rest = texel(6).toVar();
  const kind = rest.y;
  const isGear = kind.greaterThan(KINDS.gear - 0.5);
  const isHair = kind.greaterThan(KINDS.hair - 0.5).and(isGear.not());
  const isEye = kind.greaterThan(KINDS.eye - 0.5).and(kind.lessThan(KINDS.eye + 0.5));

  /** Whether a place of the bind pose is on an arm: they are held out, the rest of it upright. */
  const isArm = bind.x.abs().greaterThan(0.24).and(bind.y.greaterThan(1.1));

  // What of a troll is bark, by its place on the body in the bind pose, so that nothing swims.
  const growth = texel(7).toVar();
  const bark = Fn(() => {
    const height = float(0).toVar();
    const moss = float(0).toVar();
    If(growth.x.greaterThan(0.5), () => {
      const p = bind;
      // Long plates down the body and along the arms, split by furrows, with a fiber and a grain.
      const l = select(isArm, vec3(p.y, p.x, p.z), p);
      const warp = mx_noise_float(l.mul(vec3(13, 7, 13))) as unknown as F;
      const bent = l.add(vec3(warp.mul(0.018), 0, warp.mul(-0.016)));
      const furrows = (mx_noise_float(bent.mul(vec3(38, 5, 38))) as unknown as F).abs();
      const fibers = mx_noise_float(bent.mul(vec3(120, 9, 120))) as unknown as F;
      const grain = mx_noise_float(l.mul(vec3(150, 60, 150))) as unknown as F;
      height.assign(
        smoothstep(0, 0.2, furrows).mul(fibers.mul(0.45).add(0.8)).mul(grain.mul(0.2).add(0.95)),
      );
      // Moss sits on what looks up when the body stands with its back bent, in tufts.
      const up = bindNormal.y.add(bindNormal.z.mul(-0.45)).add(smoothstep(1.3, 1.6, p.y).mul(0.25));
      const tuft = (mx_noise_float(p.mul(13)) as unknown as F)
        .mul(0.55)
        .add((mx_noise_float(p.mul(60)) as unknown as F).mul(0.35));
      moss.assign(smoothstep(0, 0.22, up.add(tuft).sub(float(1.05).sub(growth.y.mul(1.1)))));
    });
    return vec2(height, moss);
  })().toVar() as unknown as Node<'vec2'>;

  // ---- The normal ----
  const side = faceDirection as unknown as F;
  const flat = normalize(normalWorldGeometry).mul(side).toVar() as unknown as V3;
  const normal = Fn(() => {
    const [px, py] = [dFdx(positionWorld), dFdy(positionWorld)] as unknown as [V3, V3];
    const [tx, ty] = [dFdx(uv()), dFdy(uv())];
    // The tangent frame from the screen's derivatives. The images' rows run down, their relief up.
    const across = cross(py, flat);
    const along = cross(flat, px);
    const t = across.mul(tx.x).add(along.mul(ty.x));
    const b = across.mul(tx.y).add(along.mul(ty.y));
    const size = max(dot(t, t), dot(b, b));
    const k = select(size.greaterThan(1e-20), size.inverseSqrt(), float(0));
    const n = relief.xy.mul(2).sub(1).mul(T.relief);
    const turned = normalize(
      t
        .mul(n.x.mul(k))
        .sub(b.mul(n.y.mul(k)))
        .add(flat),
    ).toVar() as unknown as V3;
    // Bark and moss stand out by their own height.
    const height = bark.x
      .mul(0.006)
      .add(bark.y.mul(0.008))
      .mul(float(1).sub(max(mask.g.sub(mask.b), 0)));
    const det = dot(px, across);
    const slope = across
      .mul(dFdx(height))
      .add(along.mul(dFdy(height)))
      .mul(det.sign());
    // No steeper than a furrow is, and flat where a pixel spans more than the grain, from afar and
    // where the sheet turns away from the eye: there the screen's derivatives draw dots.
    const tilt = slope.div(det.abs().max(1e-12)).toVar();
    const steep = min(float(1), float(0.6).div(tilt.length().max(1e-3)));
    const span = max(dFdx(bind).length(), dFdy(bind).length());
    const fine = float(1).sub(smoothstep(0.0007, 0.0022, span));
    return normalize(turned.sub(tilt.mul(steep).mul(fine)));
  })().toVar() as unknown as V3;

  // ---- The color ----
  const shaded = Fn(() => {
    const accent = min(mask.g, mask.b);
    const secondary = max(mask.g.sub(mask.b), 0);
    const metalShare = max(mask.b.sub(mask.g), 0);
    const share = vec4(float(1).sub(max(mask.g, mask.b)), secondary, metalShare, accent).toVar();
    // DYE_CHANNELS' order: primary, secondary, metal, accent.
    const dye = texel(0)
      .mul(share.x)
      .add(texel(1).mul(share.y))
      .add(texel(2).mul(share.z))
      .add(texel(3).mul(share.w))
      .toVar();
    const metalness = dot(texel(4), share).toVar();
    const color = dye.rgb.toVar();
    const roughness = dye.a.toVar();

    // Blood under the skin: without it a pale face under a blue sky is a gray one.
    const isSkin = kind.lessThan(KINDS.skin + 0.5);
    const luma = dot(color, LUMA).toVar();
    const full = mix(float(T.skin.deep), float(pale), smoothstep(0.02, 0.8, luma));
    const warm = mix(vec3(luma), color, full)
      .max(0)
      .mul(vec3(...T.skin.tint));
    color.assign(select(isSkin.and(growth.x.lessThan(0.5)), warm, color));

    // The trimmed edge: a band, stitches or studs along the piece's open rim.
    const trim = texel(5);
    const width = trim.w;
    const edge = piece.z.mul(EDGE_REACH);
    const round = select(
      isArm,
      atan(bind.y.sub(1.42), bind.z).mul(0.055),
      atan(bind.x, bind.z).mul(0.17).add(bind.y),
    );
    const repeat = rest.z;
    const beat = fract(round.div(repeat.max(1e-3)));
    const inBand = float(1).sub(smoothstep(width.mul(0.75), width.mul(1.1).add(1e-5), edge));
    const broken = select(
      repeat.greaterThan(1e-3),
      smoothstep(0.2, 0.3, beat.sub(0.5).abs().mul(2)),
      float(1),
    );
    const hem = select(width.greaterThan(1e-4), inBand.mul(broken), float(0)).toVar();
    color.assign(mix(color, trim.rgb, hem));
    metalness.assign(mix(metalness, rest.w, hem));

    // The painted detail, softer where the world's own light does the modeling.
    const painted = mask.r.mul(2).max(0.02).toVar();
    const power = select(
      isGear,
      float(T.value.gear),
      select(isHair, float(T.value.hair), float(T.value.skin)),
    );
    const value = pow(painted, power).min(2.2).toVar();
    const cavity = mix(float(1), relief.b, float(T.occlusion)).toVar();

    // Wear: rubbed pale or bright where the paint is light, grime in what lies deep.
    const wear = rest.x;
    const rub = smoothstep(1.02, 1.35, painted).mul(wear).mul(0.6);
    const gray = dot(color, LUMA);
    color.assign(mix(color, mix(vec3(gray.mul(1.5).add(0.03)), color.mul(1.5), metalness), rub));
    const grime = float(1)
      .sub(smoothstep(0.35, 0.85, painted.mul(relief.b)))
      .mul(wear)
      .mul(0.55);
    color.assign(mix(color, vec3(0.045, 0.033, 0.022), grime));

    // Bark and moss.
    const cracked = mix(0.34, 1.2, bark.x);
    // Not on the cloth round the hips.
    const skinShare = growth.x.mul(float(1).sub(secondary));
    color.assign(mix(color, color.mul(cracked), skinShare));
    const green = mix(vec3(0.05, 0.075, 0.018), vec3(0.17, 0.2, 0.055), bark.x);
    color.assign(mix(color, green, bark.y.mul(float(1).sub(secondary))));

    // Metal, and the light in an eye.
    const toEye = normalize(cameraPosition.sub(positionWorld)).toVar();
    const up = normalize(modelWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz);
    const seen = dot(reflect(toEye.negate(), normal), up);
    const spread = roughness.mul(0.6).add(0.12);
    const sky = smoothstep(spread.negate().sub(0.12), spread.sub(0.02), seen);
    const mirror = mix(float(T.metal.ground), float(T.metal.sky), sky);
    const half = saturate(dot(normal, normalize(toEye.add(toSun))));
    const sharp = exp2(float(8).sub(roughness.mul(7)));
    const glint = pow(half, sharp).mul(float(1.15).sub(roughness));
    const wet = select(isEye, pow(half, float(220)).mul(5), float(0));
    const sheen = select(isHair, pow(half, float(18)).mul(0.35), pow(half, float(9)).mul(0.1));
    const gloss = select(
      isSkin.and(growth.x.lessThan(0.5)),
      pow(half, float(7))
        .mul(T.skin.gloss)
        .mul(float(1).sub(smoothstep(0.03, 0.2, luma))),
      float(0),
    );
    const shone = mix(
      color.mul(sheen.add(1)).add(vec3(wet.add(gloss))),
      color.mul(mirror.add(glint.mul(T.metal.glint))),
      metalness,
    );
    const lit = shone.mul(value).mul(cavity);
    // Eased toward the lightest a color may be, not cut off at it.
    const most = max(max(lit.r, lit.g), lit.b).toVar();
    const top = select(
      isEye,
      float(3),
      mix(select(isSkin, float(T.skin.brightest), float(T.brightest)), float(1.6), metalness),
    );
    const eased = most.div(
      most
        .div(top)
        .pow(3)
        .add(1)
        .pow(1 / 3),
    );
    const out = lit.mul(eased.div(most.max(1e-4)));
    return vec4(mix(out, FLASH, who.z.mul(0.75)), metalness);
  })().toVar() as unknown as V4;

  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const marked = (attribute('piece', 'vec4') as unknown as V4).w;
  const hangs = marked.greaterThan(HANGS - 0.5);
  const worn = select(hangs, marked.sub(HANGS), marked);
  const skirt = select(
    hangs,
    float(1)
      .sub(smoothstep(0.62, 0.88, positionGeometry.y))
      .mul(T.skirt),
    float(0),
  );
  const rank = select(worn.greaterThan(HELD_RANK - 0.5), who.w, worn);
  const nearer = normalize(eye.sub(positionLocal)).mul(rank.mul(T.layer).add(skirt));
  // A tail and a cloak's hem go with the hips and know no ground: where they bend low they lie on it.
  const tail = positionGeometry.z.lessThan(-0.25).and(positionGeometry.y.lessThan(0.95));
  const low = positionLocal.y
    .lessThan(T.tailRoom)
    .and(tail)
    .and(hangs.or(marked.lessThan(1.5)));
  const lies = exp(positionLocal.y.div(T.tailRoom).sub(1)).mul(T.tailRoom);
  const place = vec3(positionLocal.x, select(low, lies, positionLocal.y), positionLocal.z);
  return {
    position: place.add(nearer) as unknown as V3,
    albedo: shaded.rgb as V3,
    normal,
    // Skin and hair let a little light round the edge; metal turns sharply.
    wrap: mix(select(isGear, float(0.1), float(0.22)), float(0), shaded.w) as F,
    soft: mix(select(isGear, float(0.14), float(0.22)), float(0.08), shaded.w) as F,
    opacity: float(1).sub(who.y) as F,
  };
}

const LUMA = vec3(0.2126, 0.7152, 0.0722);
const FLASH = vec3(1.4, 1.05, 0.75);
