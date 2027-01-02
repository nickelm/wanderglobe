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
import {
  CustomBlending,
  DoubleSide,
  MeshLambertNodeMaterial,
  OneFactor,
  Vector4,
  ZeroFactor,
} from 'three/webgpu';
import type { DirectionalLight, Material, Node, NodeMaterial, WebGPURenderer } from 'three/webgpu';
import {
  atan,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  cos,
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
  normalLocal,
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
  sin,
  smoothstep,
  step,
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
import { DyeTable, KIND_STEP, KINDS, TEXELS } from './dyes';
import { CUT } from '../../game/character/manifest';
import { ARM, ARM_Y, EDGE_REACH, LEG_X, RING_LEG, RING_STEP } from './rim';
import { HANGS, HELD_RANK, RANK } from './plan';
import { CharacterTextures } from './textures';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** What a mesh of a character says of itself, in `userData.character`. */
export interface DrawnCharacter {
  /** Its row in the dye table. */
  row: number;
  /** 0 there, 1 gone. */
  dissolve: number;
  /** The same for what it bears in its hands or on its back, while that goes by itself. */
  held: number | null;
  /** A flash of light on it, 0 to 1. */
  flash: number;
  /** A ghost: nearly white, and one sees through it (D-1694). */
  ghost?: boolean;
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
  /**
   * The same for a skirt below the hips, over the legs that stride through it, and for a cloak over
   * both (m); it grows from none at the upper of the two heights of the bind pose to the lower.
   */
  skirt: 0.06,
  cloak: 0.1,
  /**
   * The same for what lies on the shoulders, over the sleeves that push up through it with a raised
   * arm (m). In front it grows from none at the nearer of the two distances from the middle of the
   * bind pose, so that no collar is drawn over a chin; behind, over the depth of `capeBack`.
   */
  cape: 0.034,
  capeEnds: [0.07, 0.15] as readonly [number, number],
  capeBack: [-0.01, 0.04] as readonly [number, number],
  skirtEnds: [0.68, 0.94],
  /** A tail lower than this over the ground settles on it (m). */
  tailRoom: 0.2,
  /** From so many texels a pixel on a cut's edge begins to blur, and is all share at the other. */
  cutFar: [0.8, 2.6],
  /**
   * How far a coat's normals lean up, and how much of their looking down is left out: light goes
   * through hair, and its dark side is not black.
   */
  furUp: 0.4,
  furDown: 0.8,
  /** The share of its own normal on a lock's back. */
  furBehind: -0.25,
  /** What light a coat has in a plain scene's shade, of its color: no ground there throws any back. */
  furShade: 0.26,
  /** How far under itself a beast's coat casts its shadow (m), or every tuft would darken the next. */
  fur: 0.05,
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
  /**
   * A ghost: how white it is, how much of it there is where it is seen head on and at its rim, and
   * up to which height (m, in the bind pose) its feet fade.
   */
  ghost: { white: 0.85, there: [0.5, 1], feet: [-0.15, 0.55] },
  /**
   * A ghost's own light by night (D-1715), blue to green (linear): the body's where it is seen head on and
   * how much more at its rim, and that of the haze round it, with how much wider than it is tall that
   * is and how far before it (m). It is gone at its feet, where the ground would cut it.
   */
  ghostlight: {
    color: [0.22, 1, 0.78],
    body: 0.11,
    rim: 0.4,
    haze: 0.022,
    wide: 1.7,
    before: 0.4,
  },
  /** The widest edge on metal and round a wrist or an ankle, where no figures go (m). */
  gilt: 0.012,
  /** What a metal sees of the sky, of the ground, and its highlight. */
  metal: { sky: 1.4, ground: 0.34, glint: 2.2 },
} as const;

/** A material for all characters of one host, the table of their dyes and their textures. */
export interface CharacterSurface {
  readonly material: Material;
  readonly dyes: DyeTable;
  readonly textures: CharacterTextures;
  /** The haze of light round a ghost by night, where the host draws one. */
  readonly haze?: Material;
  dispose(): void;
}

/**
 * In a plain scene with three's lights (the creator, the proving ground): `sun` is the light that
 * makes the highlights, wherever it is moved to. The textures lie with `renderer`; without one
 * nothing can be drawn (a test).
 */
export function sceneSurface(
  assets: CharacterAssets,
  sun: DirectionalLight,
  renderer: WebGPURenderer | null,
): CharacterSurface {
  const dyes = new DyeTable();
  const textures = new CharacterTextures(assets, renderer);
  const toSun = uniform(sun.position.clone().normalize()).onRenderUpdate((_, u) => {
    u.value.copy(sun.position).sub(sun.target.position).normalize();
  });
  const n = surfaceNodes(textures, dyes, toSun as unknown as V3, SURFACE_TUNING.skin.pale.scene);
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  material.positionNode = n.position;
  material.castShadowPositionNode = n.cast;
  material.colorNode = n.albedo;
  material.emissiveNode = n.albedo.mul(n.fur).mul(SURFACE_TUNING.furShade);
  // The normal is turned to the eye already, and three turns a back face's once more.
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(n.normal, 0)).xyz).mul(faceDirection);
  material.maskNode = n.opacity.greaterThan(interleavedGradientNoise(screenCoordinate.xy));
  cutOut(material, n.cover, renderer, n.there);
  return surfaceOf(material, dyes, textures);
}

/**
 * Leaves out what a mask's alpha cuts out of a card (a beast's fur). Its edge takes as many of a
 * pixel's samples as it covers, so that hairs are as smooth as a mesh's outline; with one sample a
 * pixel is there or not. Everything else has all of its samples, but for a ghost: of it only a share
 * is `there`, by the samples too, and by dots where a pixel has one.
 */
export function cutOut(
  material: NodeMaterial,
  cover: F,
  renderer: WebGPURenderer | null,
  there: F = float(1) as F,
): void {
  const smooth = (renderer?.samples ?? 0) > 1;
  material.alphaToCoverage = smooth;
  if (smooth) {
    // The alpha says which samples it takes and is not kept: the page behind would shine through.
    material.blending = CustomBlending;
    material.blendSrc = OneFactor;
    material.blendDst = ZeroFactor;
    material.blendSrcAlpha = ZeroFactor;
    material.blendDstAlpha = OneFactor;
  }
  // In whole quarters: between two of them a GPU takes now more samples, now fewer, in dots.
  const samples = there.mul(4).round().div(4);
  material.opacityNode = smooth ? cover.mul(samples) : cover;
  const mask = (material.maskNode as Node<'bool'>).and(cover.greaterThan(smooth ? 0.06 : 0.5));
  material.maskNode = smooth
    ? mask
    : mask.and(there.greaterThan(interleavedGradientNoise(screenCoordinate.xy)));
}

/** A surface of a host's material: named, and given back with its dyes and textures. */
export function surfaceOf(
  material: Material,
  dyes: DyeTable,
  textures: CharacterTextures,
  haze?: Material,
): CharacterSurface {
  material.name = 'Character';
  return {
    material,
    dyes,
    textures,
    ...(haze ? { haze } : {}),
    dispose() {
      material.dispose();
      haze?.dispose();
      dyes.dispose();
      textures.dispose();
    },
  };
}

interface SurfaceNodes {
  /** In the mesh's frame, after the skin's matrices. */
  position: V3;
  /** The same without the layers' way toward the eye: what casts its shadow, or its hems darken themselves. */
  cast: V3;
  albedo: V3;
  /** Unit, in the world's axes, toward the eye's side of the sheet. */
  normal: V3;
  wrap: F;
  soft: F;
  opacity: F;
  /** How much of the pixel there is, where the mask cuts something out of its card. */
  cover: F;
  /** How much of it there is: 1, and less on a ghost. */
  there: F;
  /** A ghost's own light, as a share of `ghostlight.color`; 0 on everybody else. */
  glow: F;
  /** 1 on a beast's coat, 0 elsewhere. */
  fur: F;
}

const NOBODY: DrawnCharacter = { row: 0, dissolve: 0, held: null, flash: 0, hold: 0 };

/** What a character looks like at a point, before the host's light. `toSun` is a unit vector. */
export function surfaceNodes(
  textures: CharacterTextures,
  dyes: DyeTable,
  toSun: V3,
  pale: number,
): SurfaceNodes {
  const T = SURFACE_TUNING;
  const who = uniform(new Vector4()).onObjectUpdate((f, u) => {
    const c = (f.object?.userData.character as DrawnCharacter | undefined) ?? NOBODY;
    // A ghost's flash is told from another's by being over 2.
    u.value.set(c.row, c.dissolve, c.flash + (c.ghost ? 2 : 0), c.hold);
  }) as unknown as V4;
  const heldGone = uniform(0).onObjectUpdate((f, u) => {
    const c = (f.object?.userData.character as DrawnCharacter | undefined) ?? NOBODY;
    u.value = c.held ?? c.dissolve;
  }) as unknown as F;

  // The row and the layer are the same at a triangle's three corners; the edge's distance is not.
  const piece = varying(vec4(attribute('piece', 'vec4')), 'vPiece') as unknown as V4;
  const ring = varying(attribute('piece', 'vec4').y, 'vRing').setInterpolation(
    'flat',
  ) as unknown as F;
  const bind = varying(positionGeometry, 'vBind') as unknown as V3;
  const bindNormal = varying(normalGeometry, 'vBindNormal') as unknown as V3;
  const at = int(piece.x.add(0.5)).mul(TEXELS).toVar();
  const row = int(who.x.add(0.5));
  const ghost = step(1.5, who.z) as unknown as F;
  const texel = (k: number) => textureLoad(dyes.texture, ivec2(at.add(k), row)) as unknown as V4;
  const rest = texel(6).toVar();
  const layer = int(rest.y.div(KIND_STEP));
  const kind = rest.y.sub(float(layer).mul(KIND_STEP)).toVar();
  const mask = texture(textures.mask, uv()).depth(layer).toVar() as unknown as V4;
  const relief = texture(textures.surface, uv()).depth(layer).toVar() as unknown as V4;

  // The cut's edge a pixel wide, however near; from afar what is left of it is its share.
  const left = mask.a
    .sub(CUT)
    .div(1 - CUT)
    .toVar() as unknown as F;
  const texels = max(dFdx(uv()).length(), dFdy(uv()).length()).mul(textures.sizes.mask);
  const width = max(
    dFdx(left).abs().add(dFdy(left).abs()),
    max(smoothstep(T.cutFar[0], T.cutFar[1], texels), 1e-3),
  );
  const cover = saturate(left.sub(0.5).div(width).add(0.5)) as unknown as F;

  const isGear = kind.greaterThan(KINDS.gear - 0.5);
  const isHair = kind.greaterThan(KINDS.hair - 0.5).and(isGear.not());
  const isEye = kind.greaterThan(KINDS.eye - 0.5).and(kind.lessThan(KINDS.eye + 0.5));

  /** Whether a place of the bind pose is on an arm: they are held out, the rest of it upright. */
  const isArm = bind.x.abs().greaterThan(ARM[0]).and(bind.y.greaterThan(ARM[1]));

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
  const isFur = kind.greaterThan((KINDS.hair + KINDS.fur) / 2).and(isGear.not());
  // A lock seen from behind stands out into the light: it is lit from above, whatever it lies on.
  const behind = faceDirection.lessThan(0);
  const side = select(
    isFur,
    select(behind, float(T.furBehind), float(1)),
    faceDirection,
  ) as unknown as F;
  const bare = normalize(normalWorldGeometry).mul(side).toVar() as unknown as V3;
  // Hair that hangs over hair lets the light through: hardly any of it looks down.
  const upward = normalize(modelWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz);
  const lean = upward.mul(min(dot(bare, upward), 0).mul(-T.furDown).add(T.furUp));
  const flat = normalize(bare.add(select(isFur, lean, vec3(0)))).toVar() as unknown as V3;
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

    // The trimmed edge: a band, or figures in a row along the piece's open rim.
    const trim = texel(5);
    const repeat = rest.z;
    const edge = piece.z.mul(EDGE_REACH / 255).toVar();
    // The way along it: round the limb at the hem's own radius, or up and down a side.
    const isLeg = ring.greaterThan(RING_LEG - 0.5);
    const radius = ring
      .sub(select(isLeg, float(RING_LEG), float(0)))
      .mul(RING_STEP)
      .toVar();
    const turn = select(
      isArm,
      atan(bind.y.sub(ARM_Y), bind.z),
      atan(select(isLeg, bind.x.abs().sub(LEG_X), bind.x), bind.z),
    );
    const [bx, by] = [dFdx(bind), dFdy(bind)] as unknown as [V3, V3];
    const tangent = bx
      .mul(dFdy(edge))
      .sub(by.mul(dFdx(edge)))
      .toVar();
    const upright = tangent.y.abs().greaterThan(tangent.xz.length().mul(1.5)).and(isArm.not());
    // As many figures as fit round it whole.
    const girth = radius.mul(2 * Math.PI);
    const pace = girth.div(max(girth.div(repeat.max(1e-3)).round(), 1)).toVar();
    const round = select(upright, bind.y, turn.mul(radius)).toVar();
    // Round a wrist or an ankle there is only room for a plain edge, and plates are gilt.
    const narrow = radius.lessThan(0.09).and(upright.not()).or(metalness.greaterThan(0.5));
    const width = select(narrow, trim.w.min(T.gilt), trim.w).toVar();
    const across = edge.sub(select(narrow, float(0), growth.w)).toVar();
    const span = max(dFdx(bind).length(), dFdy(bind).length()).toVar();
    const hem = Fn(() => {
      const out = float(0).toVar();
      If(width.greaterThan(1e-4).and(across.lessThan(width.mul(1.2))), () => {
        const fig = select(narrow, float(0), growth.z);
        const inBand = smoothstep(-0.0015, 0.0005, across).mul(
          float(1).sub(smoothstep(width.sub(0.001), width.add(0.001), across)),
        );
        const cell = round.div(pace).toVar();
        // From the middle of its cell and of the band (m).
        const x = fract(cell).sub(0.5).mul(pace).toVar();
        const y = across.sub(width.mul(0.5)).toVar();
        const line = (away: F, half: number) =>
          float(1).sub(smoothstep(half * 0.65, half * 1.35, away.abs()));
        const dash = float(1).sub(smoothstep(repeat.mul(0.27), repeat.mul(0.33), x.abs()));
        const dot_ = float(1).sub(smoothstep(0.0095, 0.012, vec2(x, y).length()));
        const swing = cos(cell.mul(2 * Math.PI)).mul(width.mul(0.3));
        const leaf = float(1).sub(
          smoothstep(0.007, 0.0095, vec2(x.abs().sub(repeat.mul(0.25)), y).length()),
        );
        const wave = max(
          max(line(y.sub(swing) as unknown as F, 0.0042), leaf),
          line(across, 0.004),
        );
        // A staff and an arm or two, other ones in each cell.
        const pick = fract(sin(cell.floor().mul(12.9898)).mul(43758.5453)).toVar();
        const lean = pick.sub(0.5).mul(0.9);
        const arm = select(pick.greaterThan(0.5), float(1), float(-1));
        const staff = line(x.add(0.007), 0.0038);
        const first = line(x.sub(0.006).add(y.mul(lean)), 0.0036).mul(
          step(pick.mul(0.018).sub(0.015), y.mul(arm)),
        );
        const second = line(y.sub(lean.mul(0.018)).sub(x.mul(arm).mul(0.8)), 0.0036)
          .mul(step(-0.009, x))
          .mul(step(x, 0.013));
        const rune = max(max(staff, first), second);
        const figure = select(
          fig.lessThan(0.5),
          float(1),
          select(
            fig.lessThan(1.5),
            dash,
            select(fig.lessThan(2.5), dot_, select(fig.lessThan(3.5), wave, rune)),
          ),
        );
        // From afar the figures melt into an even, fainter tone.
        const mean = select(fig.lessThan(0.5), float(1), float(0.42));
        out.assign(inBand.mul(mix(figure, mean, smoothstep(0.005, 0.012, span))));
      });
      return out;
    })().toVar();
    color.assign(mix(color, trim.rgb, hem));
    metalness.assign(mix(metalness, rest.w, hem));

    // The painted detail, softer where the world's own light does the modeling.
    const painted = mask.r.mul(2).max(0.02).toVar();
    const power = select(
      isGear,
      float(T.value.gear),
      select(isHair, float(T.value.hair), float(T.value.skin)),
    );
    const value = pow(painted, power).min(1.55).toVar();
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
    const white = mix(out, GHOST, ghost.mul(T.ghost.white));
    return vec4(mix(white, FLASH, who.z.sub(ghost.mul(2)).mul(0.75)), metalness);
  })().toVar() as unknown as V4;

  const isHeld = piece.w.greaterThan(HELD_RANK - 0.5).and(piece.w.lessThan(HANGS - 0.5));
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const marked = (attribute('piece', 'vec4') as unknown as V4).w;
  const hangs = marked.greaterThan(HANGS - 0.5);
  const worn = select(hangs, marked.sub(HANGS), marked);
  const skirt = select(
    hangs,
    float(1)
      .sub(smoothstep(...T.skirtEnds, positionGeometry.y))
      .mul(select(worn.greaterThan(RANK.cloak - 0.5), float(T.cloak), float(T.skirt))),
    float(0),
  );
  const cape = select(
    worn.greaterThan(RANK.shoulders - 0.5).and(worn.lessThan(RANK.back + 0.5)),
    max(
      smoothstep(...T.capeEnds, positionGeometry.x.abs()),
      smoothstep(...T.capeBack, positionGeometry.z.negate()),
    ).mul(T.cape),
    float(0),
  );
  const rank = select(worn.greaterThan(HELD_RANK - 0.5), who.w, worn);
  const nearer = normalize(eye.sub(positionLocal)).mul(rank.mul(T.layer).add(skirt).add(cape));
  // A tail and a cloak's hem go with the hips and know no ground: where they bend low they lie on it.
  const tail = positionGeometry.z.lessThan(-0.25).and(positionGeometry.y.lessThan(0.95));
  const low = positionLocal.y
    .lessThan(T.tailRoom)
    .and(tail)
    .and(hangs.or(marked.lessThan(1.5)));
  const lies = exp(positionLocal.y.div(T.tailRoom).sub(1)).mul(T.tailRoom);
  // A tuft throws no shade on the next: the coat's own is painted, and the body's is the skin's.
  const own = textureLoad(
    dyes.texture,
    ivec2(
      int((attribute('piece', 'vec4') as unknown as V4).x.add(0.5))
        .mul(TEXELS)
        .add(6),
      row,
    ),
  ) as unknown as V4;
  const kindHere = own.y.sub(own.y.div(KIND_STEP).floor().mul(KIND_STEP));
  const furry = normalize(normalLocal).mul(
    step((KINDS.hair + KINDS.fur) / 2, kindHere).mul(step(kindHere, (KINDS.fur + KINDS.gear) / 2)),
  );
  const place = vec3(positionLocal.x, select(low, lies, positionLocal.y), positionLocal.z);
  const rim = normal
    .dot(normalize(cameraPosition.sub(positionWorld)))
    .abs()
    .oneMinus();
  const sheer = mix(float(T.ghost.there[0]), float(T.ghost.there[1]), rim.mul(rim)).mul(
    smoothstep(T.ghost.feet[0], T.ghost.feet[1], bind.y),
  );
  return {
    position: place.add(nearer) as unknown as V3,
    cast: place.sub(furry.mul(T.fur)) as unknown as V3,
    albedo: shaded.rgb as V3,
    normal,
    // Skin and hair let a little light round the edge; metal turns sharply.
    wrap: mix(select(isGear, float(0.1), float(0.22)), float(0), shaded.w) as F,
    soft: mix(select(isGear, float(0.14), float(0.22)), float(0.08), shaded.w) as F,
    opacity: float(1).sub(select(isHeld, heldGone, who.y)) as F,
    cover,
    there: mix(float(1), sheer, ghost) as F,
    glow: ghost.mul(rim.mul(rim).mul(T.ghostlight.rim).add(T.ghostlight.body)) as F,
    fur: select(isFur, float(1), float(0)) as unknown as F,
  };
}

const LUMA = vec3(0.2126, 0.7152, 0.0722);
const FLASH = vec3(1.4, 1.05, 0.75);
/** And of a ghost. */
const GHOST = vec3(0.72, 0.82, 0.9);
