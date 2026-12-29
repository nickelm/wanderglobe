/**
 * Banks, trees and houses mirrored in quiet water (docs/water/water-surface.md). The sheet's own
 * material mirrors the sky alone. This one draws the sheets near the eye a second time, in the post
 * pipeline's overlay, when the scene is finished: from each fragment it follows the mirrored line
 * of sight over the picture until that runs behind something the picture shows, and lays that
 * thing's color over the water, as strongly as the angle and the water's calm allow.
 *
 * What the picture does not show cannot be mirrored: where the line of sight leaves it, the
 * reflection fades into the sheet's sky. No second view of the world is drawn for it, whose
 * terrain, forests and towns would each have to be cut and placed again for every level of water.
 *
 * It is broken as the water is: ripples, gusts, rain and current turn the mirrored line, in dabs of
 * the sheet's own brush, and foam, waves and rapids end it.
 */
import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Break,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  Discard,
  dot,
  exp,
  float,
  Fn,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  texture,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { PostPipeline } from '../../post/postPipeline';
import { SKY_DISTANCE } from '../../post/viewRays';
import type { SheetShared } from './sheetMaterial';
import { BRUSHWORK, SURFACE_LOOK } from './sheetMaterial';
import { SHEET } from './sheetMesh';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const MIRROR = {
  /** Sheets whose tiles begin nearer than this (m) are drawn again. */
  range: 700,
  /** The mirror fades out from the first to the second distance (m). */
  fade: [320, 650] as const,
  /** Steps along the mirrored line, evenly over the picture, and halvings where it has met something. */
  steps: 18,
  halvings: 4,
  /** The first step's share of the way: before it there is only water. */
  first: 0.03,
  /** What stands before the line by more than this share of its depth is not what it meets. */
  behind: 0.35,
  /** How far apart the color is taken up and down the picture, in parts of the mirrored way. */
  smear: 0.05,
  /** The share of the picture's edge over which the mirror fades. */
  rim: 0.07,
  /** Its strength in calm air, and what is left of it in a full wind; a light one takes little. */
  strength: [0.92, 0.12] as const,
  /** How far the brush's dabs turn the line (slope), in calm air and in a full wind. */
  ripple: [0.012, 0.075] as const,
  /** What a current adds to that (slope per m/s), and the most it adds. */
  shear: [0.01, 0.04] as const,
  /** Currents (m/s) from which it fades, and that leave none. A river in the lowlands has up to
   *  about 3 in its middle; a fast one with a smooth surface 5 to 7. */
  current: [5, 11] as const,
  /** The same for white water, which tells a smooth river from rapids better than its speed, and
   *  for the height of breaking waves (m). */
  white: [0.4, 0.7] as const,
  waves: [0.06, 0.4] as const,
  /** Rain takes this much of it. */
  rain: 0.75,
};

/** How strong the mirror is on open water at a wind, a rain, a current and white water, 0 to 1. */
export function mirrorStrength(breeze: number, rain: number, speed: number, white = 0): number {
  const m = MIRROR;
  const calm = m.strength[0] + (m.strength[1] - m.strength[0]) * breeze * breeze;
  const left = ([from, to]: readonly [number, number], x: number): number => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return 1 - t * t * (3 - 2 * t);
  };
  const wet = Math.min(1, Math.max(0, rain));
  return calm * (1 - m.rain * wet) * left(m.current, speed) * left(m.white, white);
}

export function mirrorUniforms() {
  return {
    /** 1 as painted, 0 none. */
    strength: uniform(1),
    /** Extinction of the weather's fog and dust (1/m): the overlay lies over them. */
    murk: uniform(0),
  };
}
export type MirrorUniforms = ReturnType<typeof mirrorUniforms>;

export function mirrorMaterial(
  sheet: SheetShared,
  rain: F,
  clock: F,
  u: MirrorUniforms,
  picture: Pick<PostPipeline, 'sceneDistance' | 'viewDepthAt' | 'colorAt'>,
): MeshBasicNodeMaterial {
  const c = MIRROR;
  const m = new MeshBasicNodeMaterial({
    side: DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  m.name = 'water mirror';
  const vUp = varyingProperty('vec3', 'vMirrorUp') as V3;
  /** The water's depth, the current, white water, and the share of the sheet that is drawn. */
  const vWater = varyingProperty('vec4', 'vMirrorWater') as V4;
  const vPlace = varyingProperty('vec4', 'vMirrorPlace') as V4;
  /** The breaking waves' height. */
  const vWaves = varyingProperty('float', 'vMirrorWaves') as F;

  m.positionNode = Fn(() => {
    const { at, rel, p, up, moved, wave } = sheet.stand();
    vUp.assign(up);
    vWater.assign(
      vec4(
        sheet.water.x.add(moved).add(wave.z),
        length(sheet.flow.xy),
        sheet.water.z,
        sheet.tide.z,
      ),
    );
    vPlace.assign(sheet.place);
    vWaves.assign(wave.y);
    return at.add(p.sub(rel)) as V3;
  })();

  m.colorNode = Fn(() => {
    const from = positionWorld as unknown as V3;
    const away = length(from).toVar();
    const v = from.div(away).toVar() as unknown as V3;
    const up = normalize(vUp).toVar() as unknown as V3;
    const st = vPlace.xy as V2;
    const tile = vPlace.zw;
    const downward = dot(v, up).negate().toVar();
    const fresnel = float(0.02).add(
      float(0.98).mul(pow(clamp(float(1).sub(downward), 0, 1), SURFACE_LOOK.sheen)),
    );
    // The sheet has laid the sky's share over the water already: most of that goes too.
    const share = fresnel.mul(float(2).sub(fresnel));
    const strength = mix(float(c.strength[0]), float(c.strength[1]), sheet.breeze.mul(sheet.breeze))
      .mul(float(1).sub(clamp(rain, 0, 1).mul(c.rain)))
      .mul(float(1).sub(smoothstep(c.current[0], c.current[1], vWater.y)))
      .mul(float(1).sub(smoothstep(c.white[0], c.white[1], vWater.z)))
      .mul(float(1).sub(smoothstep(c.waves[0], c.waves[1], vWaves)))
      .mul(smoothstep(0, 0.12, vWater.x))
      .mul(clamp(vWater.w, 0, 1))
      .mul(float(1).sub(smoothstep(c.fade[0], c.fade[1], away)))
      .mul(exp(away.mul(u.murk).mul(-2)))
      .mul(u.strength)
      .mul(share)
      .toVar();
    const outside = tile.x
      .lessThan(0)
      .or(tile.y.lessThan(0))
      .or(tile.x.greaterThanEqual(1))
      .or(tile.y.greaterThanEqual(1));
    // Something stands before the water here.
    const hidden = picture.sceneDistance.lessThan(away.mul(0.996).sub(0.08));
    Discard(outside.or(hidden).or(strength.lessThan(0.012)).or(downward.lessThan(1e-4)));

    // The dabs that turn the line: broad ones and small ones, each gone before a pixel holds it.
    const drift = vec2(0.09, 0.04).mul(clock);
    const wide = texture(sheet.brush, st.sub(drift).mul(BRUSHWORK.dabs[0] / SHEET.period)).yz;
    const small = texture(sheet.brush, st.add(drift).mul(BRUSHWORK.stones[0] / SHEET.period)).yz;
    const slopes = wide
      .sub(0.5)
      .add(small.sub(0.5).mul(0.7))
      .mul(2)
      .mul(
        mix(float(c.ripple[0]), float(c.ripple[1]), sheet.breeze).add(
          min(vWater.y.mul(c.shear[0]), c.shear[1]),
        ),
      )
      // From low over the water only the slopes' near sides show.
      .mul(smoothstep(0, 0.25, downward).mul(0.75).add(0.25));
    const normal = normalize(up.sub(sheet.dualS.mul(slopes.x)).sub(sheet.dualT.mul(slopes.y)));
    const turned = v.sub(normal.mul(dot(v, normal).mul(2))).toVar();
    // Never into the water.
    turned.addAssign(up.mul(max(float(0.012).sub(dot(turned, up)), 0)));
    const ray = normalize(turned).toVar() as unknown as V3;

    // The line in the picture: `w` is the depth along the view's axis. Even steps over the picture
    // from here to where the line would end, infinitely far away.
    const clip = (q: V4) => cameraProjectionMatrix.mul(cameraViewMatrix.mul(q)) as unknown as V4;
    const p0 = clip(vec4(from, 1) as V4).toVar();
    const p1 = clip(vec4(ray, 0) as V4).toVar();
    const place = (t: F): V4 => {
      const q = p0.add(p1.mul(t)).toVar();
      return vec4(q.x.div(q.w).mul(0.5).add(0.5), q.y.div(q.w).mul(-0.5).add(0.5), q.w, 0) as V4;
    };
    /** The way along the line (m) at a share of its picture. */
    const way = (s: F): F => s.mul(p0.w).div(max(p1.w.mul(float(1).sub(s)), 1e-3)) as F;
    const met = float(0).toVar();
    const lo = float(c.first).toVar();
    const hi = float(c.first).toVar();
    // Toward the eye the line leaves the picture at once.
    If(p1.w.greaterThan(0.02), () => {
      Loop(c.steps, ({ i }) => {
        const s = float(i)
          .add(1)
          .div(c.steps + 0.35)
          .mul(1 - c.first)
          .add(c.first);
        hi.assign(s);
        const q = place(way(s as F)).toVar();
        const out = q.x.lessThan(0).or(q.x.greaterThan(1)).or(q.y.lessThan(0));
        If(out, () => {
          Break();
        });
        const shown = picture.viewDepthAt(q.xy as V2).toVar();
        const before = place(way(lo)).z;
        // Behind what the picture shows here, and in front of it a step ago.
        If(shown.lessThan(q.z).and(shown.greaterThan(before.mul(1 - c.behind))), () => {
          met.assign(1);
          Break();
        });
        lo.assign(s);
      });
    });
    Discard(met.lessThan(0.5));
    Loop(c.halvings, () => {
      const s = lo.add(hi).mul(0.5).toVar();
      const q = place(way(s as F)).toVar();
      If(picture.viewDepthAt(q.xy as V2).lessThan(q.z), () => {
        hi.assign(s);
      }).Else(() => {
        lo.assign(s);
      });
    });
    const at = place(way(hi)).toVar();
    const depth = picture.viewDepthAt(at.xy as V2);
    // What it met may be the edge of a thing far in front of the line.
    const real = depth
      .greaterThan(at.z.mul(1 - 1.3 * c.behind))
      .and(depth.lessThan(SKY_DISTANCE / 2));
    const rim = min(min(at.x, at.x.oneMinus()), at.y);
    const shown = strength.mul(real.select(1, 0)).mul(smoothstep(0, c.rim, rim));
    // A little of the water's own dark in it.
    const reach = at.y.sub(p0.y.div(p0.w).mul(-0.5).add(0.5)).mul(c.smear);
    let color = picture.colorAt(at.xy as V2);
    for (const [k, w] of [
      [-0.5, 0.75],
      [0.5, 0.75],
      [-1, 0.5],
    ] as const)
      color = color.add(
        picture.colorAt(vec2(at.x, clamp(at.y.add(reach.mul(k)), 0, 1)) as V2).mul(w),
      ) as V3;
    return vec4(color.div(3).mul(vec3(0.86, 0.9, 0.92)), clamp(shown, 0, 1));
  })();
  return m;
}
