/**
 * The surface of houses in a wet land (P-069, WP-2.212): plaited mats, split bamboo, palm thatch
 * and timber that rain, moss and mud have worn, from the baked damp kit (`src/workers/dampKit.ts`)
 * and from what the geometry knows of the weather on it (`weathering.ts` in the world's
 * settlements). It takes the place of `earthSurface` (earthMaterial.ts) for a pack with `damp`,
 * under the same light, and follows its rules: every pattern from a texture with mipmaps, tones
 * with a mean near 1, and a light version without relief.
 *
 * - **Thatch** is read by its place on the house, so nothing repeats by the strip: blades and the
 *   courses' tips; silver where the sun has bleached it, dark runs of rain down it, and moss that
 *   comes up from the eaves, more on a house let go.
 * - **Mats and split bamboo** keep the part's own coordinates, across and up it: the plait and the
 *   stems, sheets of unlike age, mildew at the foot, and faint runs of rain.
 * - **Timber** is gray, green where it stays wet, and dark at the foot of the posts, where rain
 *   throws up the mud. Paint chips and fades.
 */
import {
  abs,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  If,
  int,
  length,
  max,
  mix,
  positionWorld,
  select,
  sign,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { DAMP_KIT, DAMP_LAYER } from '../../../workers/dampKit';
import { EARTH_KIT } from '../../../workers/earthKit';
import { MATERIAL } from '../../../workers/materialKit';
import { materialTone, OBJECT_PAINT } from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import { reliefOn, skinTexture, type EarthLook, type EarthSurface } from './earthMaterial';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Tuning of the look: colors in linear light. */
export const DAMP_LOOK = {
  /** Moss on thatch, in the shade and in the sun. */
  moss: [0.075, 0.1, 0.028] as const,
  mossLight: [0.17, 0.2, 0.06] as const,
  /** The film on wood and mats that stay wet. */
  algae: [0.62, 0.7, 0.5] as const,
  /** Wet earth thrown up on the posts. */
  mud: [0.175, 0.115, 0.066] as const,
  /** Bare wood under old paint. */
  wood: [0.21, 0.18, 0.145] as const,
} as const;

const luma = (c: V3): F => dot(c, vec3(0.2126, 0.7152, 0.0722)) as F;

/** The surface's color and normal. Call it in uniform control flow. */
export function dampSurface(s: EarthSurface): EarthLook {
  const { texture: tex, ready } = skinTexture('damp');
  const [dx, dy] = [dFdx(s.place).toVar(), dFdy(s.place).toVar()];
  const [ux, uy] = [dFdx(s.uv).toVar(), dFdy(s.uv).toVar()];
  const [px, py] = [dFdx(positionWorld).toVar(), dFdy(positionWorld).toVar()];
  const plainTone = materialTone(s.id.x.mul(255) as F, s.uv).toVar();
  const footprint = pixelFootprint(length(positionWorld) as F).toVar();
  const read = (layer: number, q: V2, gx: V2, gy: V2) => {
    const m = DAMP_KIT.meters[layer]!;
    return texture(tex, q.div(m)).depth(int(layer)).grad(gx.div(m), gy.div(m)) as unknown as V4;
  };
  const slopeOf = (t: V4) => t.yz.sub(0.5).mul(2 * EARTH_KIT.slope) as V2;
  const material = s.id.x.mul(255);
  const is = (k: number) => abs(material.sub(k)).lessThan(0.5);
  const albedo = s.color.mul(plainTone).toVar();
  const rise = vec2(0).toVar();
  const neglect = clamp(s.neglect, 0, 1).toVar();
  const own = s.id.y;

  // Where the point lies on the plane it belongs to: along the house's side, and up the slope or
  // the wall. Rise and run count alike, which keeps a meter near a meter at either roof's pitch.
  const turned = step(abs(s.side.y), abs(s.side.x)).toVar();
  const roof = is(MATERIAL.thatch);
  const inward = select(roof, float(0.7), float(0)).toVar();
  const upward = select(roof, float(0.7), float(1)).toVar();
  const lie = (v: V3): V2 =>
    vec2(
      mix(v.x, v.z, turned),
      v.y
        .mul(upward)
        .sub(mix(v.z.mul(sign(s.side.y)), v.x.mul(sign(s.side.x)), turned).mul(inward)),
    ) as V2;
  const shift = vec2(own.mul(select(roof, float(0), float(37))), 0);
  const q = lie(s.place).add(shift).toVar() as unknown as V2;
  const [gx, gy] = [
    lie(dx as unknown as V3).toVar() as unknown as V2,
    lie(dy as unknown as V3).toVar() as unknown as V2,
  ];
  const m = read(DAMP_LAYER.macro, q, gx, gy).toVar();
  // Broad clouds, a ragged edge and runs of water, each 0..1 evenly.
  const [cloud, ragged, runs] = [m.x, m.y, m.z];
  const edge = footprint.mul(0.3).add(0.07).toVar();
  const under = smoothstep(0.05, -0.25, s.facing).toVar();

  If(roof, () => {
    const t = read(DAMP_LAYER.palm, q, gx, gy).toVar();
    const slope = slopeOf(t as unknown as V4).mul(under.oneMinus());
    rise.assign(vec2(dot(slope, gx), dot(slope, gy)));
    const tone = t.x.mul(2);
    const value = luma(s.color);
    const c = s.color.mul(tone).toVar();
    // Sun and rain take the straw's color: silver in great patches, brown between them.
    const silver = smoothstep(0.15, 0.95, cloud.add(ragged.sub(0.5).mul(0.2)));
    c.assign(
      mix(c, vec3(1.07, 1.08, 0.9).mul(value).mul(tone).mul(1.12), silver.mul(0.5).add(0.25)),
    );
    c.mulAssign(mix(vec3(1), vec3(0.74, 0.66, 0.57), smoothstep(0.5, 0.05, cloud).mul(0.55)));
    // Rain runs dark down it, the more the lower.
    const low = clamp(s.stain, 0, 1);
    const run = smoothstep(0.62, 0.95, runs).mul(low.mul(0.5).add(0.35));
    c.mulAssign(mix(vec3(1), vec3(0.55, 0.52, 0.5), run.mul(neglect.mul(0.35).add(0.6))));
    // Moss holds where it stays wet: at the eaves first, in cushions with an edge.
    const want = ragged
      .mul(0.5)
      .add(cloud.oneMinus().mul(0.35))
      .add(low.mul(low).mul(0.42))
      .add(neglect.mul(0.36))
      .add(t.w.mul(-0.12));
    const moss = smoothstep(float(1).sub(edge.mul(1.8)), float(1).add(edge.mul(1.8)), want).mul(
      under.oneMinus(),
    );
    const tint = mix(vec3(...DAMP_LOOK.moss), vec3(...DAMP_LOOK.mossLight), ragged);
    c.assign(mix(c, tint.mul(tone.mul(0.7).add(0.3)), moss.mul(0.82)));
    // A bloom of green round the cushions, before one sees any moss.
    const bloom = smoothstep(0.55, 1.0, want).mul(under.oneMinus()).mul(0.45);
    c.assign(mix(c, c.mul(vec3(0.82, 0.95, 0.6)), bloom));
    c.mulAssign(under.mul(-0.25).add(1));
    albedo.assign(c);
  })
    .ElseIf(is(MATERIAL.plaster).or(is(MATERIAL.shingle)), () => {
      const plaited = select(is(MATERIAL.plaster), float(1), float(0)).toVar();
      const at = s.uv.add(vec2(0, own.mul(7))) as V2;
      const [ax, ay] = [ux as unknown as V2, uy as unknown as V2];
      const a = read(DAMP_LAYER.mat, at, ax, ay).toVar();
      const b = read(DAMP_LAYER.split, at, ax, ay).toVar();
      const t = mix(b, a, plaited).toVar();
      const slope = slopeOf(t as unknown as V4);
      rise.assign(vec2(dot(slope, ax), dot(slope, ay)));
      const tone = t.x.mul(2);
      const value = luma(s.color);
      // One sheet is new and yellow, the next old and gray.
      const old = clamp(own.mul(0.75).add(neglect.mul(0.5)).add(cloud.sub(0.5).mul(0.5)), 0, 1);
      const c = mix(
        s.color.mul(vec3(1.08, 1.03, 0.9)),
        vec3(1.05, 1.0, 0.9).mul(value).mul(0.88),
        old.mul(0.75),
      )
        .mul(tone)
        .toVar();
      c.mulAssign(mix(float(1), float(0.45), t.w.mul(plaited).mul(0.6)));
      // Rain finds the wall in streaks, and mildew climbs from the floor.
      const wall = smoothstep(0.7, 0.4, abs(s.facing)).toVar();
      c.mulAssign(runs.sub(0.5).mul(neglect.mul(0.35).add(0.2)).mul(wall).add(1));
      const damp = smoothstep(0.95, 0.0, s.place.y.add(ragged.sub(0.5).mul(1.3)))
        .mul(step(-0.02, s.place.y))
        .mul(wall)
        .mul(neglect.mul(0.4).add(0.5));
      c.mulAssign(mix(vec3(1), vec3(0.5, 0.52, 0.42), damp));
      const spots = smoothstep(float(0.8).sub(edge), float(0.8).add(edge), ragged)
        .mul(smoothstep(0.55, 0.25, cloud))
        .mul(neglect.mul(0.5).add(0.15))
        .mul(wall);
      c.mulAssign(mix(vec3(1), vec3(0.6, 0.62, 0.52), spots));
      // Feet have worn the floor smooth and pale down its middle.
      const floor = smoothstep(0.7, 0.9, s.facing);
      c.assign(
        mix(c, vec3(1.1, 1.02, 0.88).mul(value).mul(tone.mul(0.6).add(0.4)), floor.mul(0.5)),
      );
      albedo.assign(c);
    })
    .ElseIf(is(MATERIAL.timber), () => {
      const t = read(
        DAMP_LAYER.wood,
        s.uv.add(vec2(own.mul(97), own.mul(53))) as V2,
        ux as unknown as V2,
        uy as unknown as V2,
      ).toVar();
      const grain = t.x.mul(2);
      const slope = slopeOf(t as unknown as V4);
      rise.assign(vec2(dot(slope, ux), dot(slope, uy)));
      const value = luma(s.color).toVar();
      // Weathered to gray, some pieces more than others.
      const gray = mix(
        s.color,
        value.add(0.03).mul(vec3(1.07, 1.03, 0.9)),
        clamp(own.mul(0.35).add(neglect.mul(0.4)).add(0.25), 0, 0.85),
      ).mul(grain.sub(1).mul(1.25).add(1));
      const faded = mix(
        s.color,
        value.add(0.06).mul(vec3(1.06, 1.04, 0.98)),
        neglect.mul(0.4).add(0.3),
      );
      const hold = float(0.9).sub(neglect.mul(0.42));
      const w = footprint.mul(3).add(0.05);
      const off = smoothstep(hold.sub(w), hold.add(w), t.w);
      const painted = mix(
        faded.mul(grain.mul(0.5).add(0.5)),
        vec3(...DAMP_LOOK.wood).mul(grain),
        off,
      );
      const c = mix(gray, painted, step(0.5, s.id.w)).toVar();
      // Green where it stays wet: on what lies flat, on the shaded side and low down.
      const wet = smoothstep(0.45, 0.8, ragged.mul(0.6).add(cloud.oneMinus().mul(0.5)))
        .mul(max(smoothstep(0.3, 0.9, s.facing).mul(0.5), smoothstep(1.7, 0.2, s.over)))
        .mul(neglect.mul(0.4).add(0.6));
      c.assign(mix(c, c.mul(vec3(...DAMP_LOOK.algae)).mul(1.05), wet.mul(0.8)));
      // Mud: a coat at the foot, spatters over it.
      const h = s.over.add(ragged.sub(0.5).mul(0.55));
      const coat = smoothstep(0.42, 0.08, h).mul(0.85);
      const spatter = smoothstep(0.95, 0.2, h)
        .mul(smoothstep(0.55, 0.85, runs))
        .mul(0.55);
      c.assign(mix(c, vec3(...DAMP_LOOK.mud).mul(grain.mul(0.35).add(0.65)), max(coat, spatter)));
      albedo.assign(c);
    })
    .Else(() => {
      // Stone, jars and cloth: green on the stones, mud at the foot of what stands on the ground.
      const stone = select(is(MATERIAL.stone), float(1), float(0));
      const c = albedo.toVar();
      const green = smoothstep(0.4, 0.75, ragged).mul(stone).mul(0.7);
      c.assign(mix(c.mul(mix(float(1), float(0.62), stone)), vec3(...DAMP_LOOK.moss), green));
      const splash = smoothstep(0.24, 0.02, s.over.add(ragged.sub(0.5).mul(0.22))).mul(0.7);
      const bare = step(s.id.x.mul(255), 254.5);
      c.assign(mix(c, vec3(...DAMP_LOOK.mud), splash.mul(max(bare, stone))));
      albedo.assign(c);
    });

  const on = ready.mul(OBJECT_PAINT.built) as F;
  return {
    albedo: mix(s.color, albedo, on) as V3,
    normal: reliefOn(s.normal, rise as unknown as V2, px as unknown as V3, py as unknown as V3, on),
    soil: float(0) as F,
    level: float(0) as F,
  };
}
