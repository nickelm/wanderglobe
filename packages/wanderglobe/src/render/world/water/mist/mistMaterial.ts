/**
 * The mist's look: soft cards that face the camera, painted with the water's own brushwork.
 *
 * - **Shape.** A card's middle is thick and its rim thin; the dabs of the brush texture break both
 *   up, more as the card ages, so a billow comes apart into strokes rather than fading as a disc.
 *   One read of the texture per fragment, one of the scene's depth.
 * - **Soft edges.** A card fades where it nears the surface behind it, over a share of its own
 *   size, and as a whole when the lens comes close, so the camera never passes through a sheet.
 * - **Light** is worked out at the card's corners by `PlanetLighting` as for smoke: the sun through
 *   the air, the clouds' and the mountains' shadow, the sky, the moon. The corners' normals lean
 *   apart and away from the cloud's middle, so the cloud is round and the card is not flat. Mist is
 *   brightest against the sun. The dabs' slopes add strokes of light and shade. At night nothing
 *   but the moon and the stars lights it. The air in front lies over the result.
 * - **The rainbow** (`rainbow.ts`) is the sun's light at the card times the bow at the fragment's
 *   line of sight, blended with the card's own cover: where cards overlap they cover each other and
 *   the bow with them, so there is one bow, as strong as the whole mist is thick.
 *
 * Two forms: in the pipeline's overlay (`sceneDistance` given) the scene's depth is read; without a
 * pipeline the cards are drawn in the scene, tested against its depth and cut off by it.
 */
import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import {
  attribute,
  cameraWorldMatrix,
  cross,
  dot,
  exp,
  float,
  Fn,
  length,
  max,
  normalize,
  positionGeometry,
  pow,
  select,
  smoothstep,
  texture,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { LUMA } from '../../atmosphere/model';
import { RAMP } from '../../lighting/planetLighting';
import type { PlanetLighting } from '../../lighting/planetLighting';
import { bowAngleNode, bowNode } from './rainbow';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const MIST_LOOK = {
  /** The mist's own color (linear): white, a breath cool. */
  albedo: [0.86, 0.9, 0.93] as [number, number, number],
  /** Light sent on toward the camera against the sun, as a share of the sunlight, and its power. */
  forward: [0.5, 5] as [number, number],
  /** Strokes of light and shade from the dabs' slopes, as a share of the card's light. */
  strokes: 0.35,
  /** How much of the brush texture's edge a card shows. */
  window: 0.17,
  /** The rainbow's light over the sunlight. */
  bow: 0.42,
  /** Sun left past cloud and mountain under which there is no bow, and from which it is whole. */
  bowSun: [0.35, 0.8] as [number, number],
  /** A card fades over this share of its radius where it meets the scene. */
  soft: 0.8,
  /**
   * Over the water it fades by its height above it, over this share of its half height: seen from a low
   * bank, the line of sight meets the water far behind the place where the card dips into it.
   */
  dip: 0.35,
  /** It is gone where the lens is this near and whole from there (in its radii). */
  near: [0.6, 1.7] as [number, number],
};

/** The attributes of a card, four numbers each (`waterfallMist.ts` fills them). */
export const MIST_ATTRIBUTES = ['mistPlace', 'mistShape', 'mistBrush', 'mistTurn'] as const;

export function mistUniforms() {
  return {
    /** Extinction of the weather's fog and dust (1/m). */
    murk: uniform(0),
    /** The rainbow: 1 as it is, 0 none. */
    bow: uniform(1),
  };
}
export type MistUniforms = ReturnType<typeof mistUniforms>;

export function mistMaterial(
  L: PlanetLighting,
  brush: Texture,
  u: MistUniforms,
  sceneDistance: F | null,
): MeshBasicNodeMaterial {
  const look = MIST_LOOK;
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: sceneDistance === null,
    depthWrite: false,
    side: DoubleSide,
    // A card faces one way at a time: one draw, where three would take two.
    forceSinglePass: true,
  });
  m.name = sceneDistance ? 'waterfall mist' : 'waterfall mist, direct';
  /** The card's middle from the eye (m), and its radius. */
  const place = attribute<'vec4'>('mistPlace', 'vec4');
  /** Height over width, the turn's cosine and sine, cover. */
  const shape = attribute<'vec4'>('mistShape', 'vec4');
  /** The brushwork's place, wear, brightness. */
  const paint = attribute<'vec4'>('mistBrush', 'vec4');
  /** Away from the cloud's middle (unit), and the card's height over the foot's level (m). */
  const lean = attribute<'vec4'>('mistTurn', 'vec4');

  const vRel = varyingProperty('vec3', 'vMistRel');
  const vCard = varyingProperty('vec4', 'vMistCard');
  const vPaint = varyingProperty('vec4', 'vMistPaint');
  const vColor = varyingProperty('vec3', 'vMistColor');
  const vSun = varyingProperty('vec4', 'vMistSun');
  /** The sun in the card's plane, and the height over the water in fades. */
  const vToward = varyingProperty('vec3', 'vMistToward');

  m.positionNode = Fn(() => {
    const center = place.xyz as V3;
    const radius = place.w;
    const dist = length(center).toVar();
    const view = center.div(max(dist, 1e-3)).toVar() as V3;
    const camUp = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const right = normalize(cross(view, camUp)).toVar();
    const above = cross(right, view).toVar();
    // The card's own axes, turned in the picture.
    const across = right.mul(shape.y).add(above.mul(shape.z)).toVar();
    const along = above.mul(shape.y).sub(right.mul(shape.z)).toVar();
    const q = positionGeometry.xy;
    const p = center
      .add(across.mul(q.x.mul(radius)))
      .add(along.mul(q.y.mul(radius).mul(shape.x)))
      .toVar();

    const at = L.atVertex(center);
    // The corners lean apart, all of them away from the cloud's middle and toward the eye.
    const n = normalize(
      lean.xyz
        .mul(0.9)
        .add(across.mul(q.x.mul(0.55)))
        .add(along.mul(q.y.mul(0.55)))
        .add(at.up.mul(0.35))
        .sub(view.mul(0.35)),
    ) as V3;
    const against = max(dot(view, L.sunDirection), 0);
    const lit = L.shadeDiffuse(vec3(...look.albedo) as V3, n, center, at, RAMP.smoke)
      .add(at.sunlight.mul(pow(against, look.forward[1]).mul(look.forward[0])))
      .mul(paint.w);
    const air = L.atmosphere.aerialPerspective(center, 4);
    vColor.assign(L.applyAerial(lit as V3, air.inscatter as V3, air.transmittance as V3));
    // How much of the sun gets past the clouds and the mountains there: a bow needs it whole.
    const open = L.atmosphere
      .sunTransmittance(at.p, true)
      .mul(L.sunIlluminance.mul(L.surfaceGain)) as V3;
    const past = dot(at.sunlight, vec3(...LUMA)).div(max(dot(open, vec3(...LUMA)), 1e-5));
    const bow = smoothstep(look.bowSun[0], look.bowSun[1], past).mul(u.bow);
    vSun.assign(vec4(at.sunlight.mul(air.transmittance), bow));
    const high = lean.w.add(dot(p.sub(center), at.up)).div(radius.mul(shape.x).mul(look.dip));
    vToward.assign(vec3(dot(L.sunDirection, across), dot(L.sunDirection, along), high));
    vRel.assign(p);
    const fade = smoothstep(look.near[0], look.near[1], dist.div(radius)).mul(
      exp(dist.mul(u.murk).negate()),
    );
    vCard.assign(vec4(q, shape.w.mul(fade), radius));
    vPaint.assign(
      vec4(paint.xy.add(q.mul(vec2(1, shape.x)).mul(0.5 * look.window)), paint.z, shape.x),
    );
    // A card that does not show is a point behind the camera: nothing of it is drawn.
    const behind = cameraWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz.mul(10);
    return select(vCard.z.greaterThan(0.002), p, behind) as V3;
  })();

  m.colorNode = Fn(() => {
    const dab = texture(brush, vPaint.xy as V2).toVar() as V4;
    const r2 = dot(vCard.xy, vCard.xy);
    const middle = float(1).sub(r2);
    const wear = vPaint.z;
    // The dabs eat into the card from its rim, and deeper as it ages.
    const paint = dab.x.mul(0.85).add(dab.w.mul(0.15));
    const body = middle.mul(1.2).add(paint.sub(0.55).mul(wear.mul(0.7).add(0.8)));
    let cover = smoothstep(0, 1.3, body)
      .mul(smoothstep(0, 0.6, middle))
      .mul(smoothstep(0, 1, vToward.z))
      .mul(vCard.z) as F;
    const dist = length(vRel).toVar();
    if (sceneDistance)
      cover = cover.mul(smoothstep(0, vCard.w.mul(look.soft), sceneDistance.sub(dist))) as F;
    const slope = dab.yz.mul(2).sub(1);
    const stroke = dot(slope, vToward.xy)
      .negate()
      .mul(look.strokes * 2.5)
      .clamp(-0.8, 0.8);
    const angle = bowAngleNode(dot(vRel.div(max(dist, 1e-3)), L.sunDirection) as F);
    const bow = bowNode(angle).mul(vSun.w.mul(look.bow));
    const color = vColor.mul(stroke.add(1)).add(vSun.xyz.mul(bow));
    return vec4(color, cover);
  })();
  return m;
}
