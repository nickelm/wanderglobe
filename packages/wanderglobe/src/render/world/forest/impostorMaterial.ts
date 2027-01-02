/**
 * The impostor tier's material (WP-2.50): one camera-facing quad per tree, the tree's frame
 * picked from the atlas by the eye's direction in the tree's own frame (impostors.ts), shaded
 * live with the near trees' palette, seasons, snow and light (canopyPaint.ts's `canopyLight`).
 *
 * - **Instance data** as the near trees' (ground point, up, raw height, scale, angle, shade), and
 *   `iImpostor`: the species' layer in the atlas and the tree's crest height (m, the ground over
 *   its surroundings; D-279).
 * - **Range.** A tree shows from the mesh band's edge (dithered against the mesh tree,
 *   `forestTierShare`) to `range`, dithering out over `fade`; a tree on a crest (crest height of
 *   `crestRise` and more) on to `crestRange`. Out of range, its quad collapses.
 * - **Frames.** The three frames round the eye's direction are blended by their barycentric
 *   weights; the surface point the eye's ray meets in the strongest frame (its depth) is
 *   projected into the other two, so they agree where they overlap. Texture level from the
 *   frame's size on screen, at most IMPOSTOR_MAX_LOD.
 * - **Coverage** by a screen dither: no blending, no sorting, depth written as an opaque tree's.
 */
import { DoubleSide, MeshBasicNodeMaterial, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  log2,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  screenCoordinate,
  screenSize,
  select,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { ClimateTexture } from '../../common/climateTexture';
import { LUMA } from '../atmosphere/model';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import { canopyLight } from './canopyPaint';
import { foliage } from './foliage';
import {
  FOREST_PAINT,
  LEAF_FOOTPRINT_MAX,
  leafTone,
  leanedNormal,
  pixelFootprint,
  switched,
} from './forestPaint';
import { IMPOSTOR_CELL, IMPOSTOR_FRAMES, IMPOSTOR_MAX_LOD } from './impostors';
import type { ImpostorAtlas } from './impostors';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { sceneArray } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/**
 * The forest's tiers (D-277): where the near trees give way to impostors, the impostors to the
 * canopy shell, and how far crests keep their trees. Distances in meters from the eye to a
 * tree's foot (the shell: to its surface). The ranges are the ground profile's (WP-2.138).
 */
const GROUND_LAYERS = GROUND_PROFILE.layers;
export const FOREST_TIERS = {
  /** Mesh trees out to `meshRange`, dithered into impostors over `meshFade` centered on it. */
  meshRange: GROUND_LAYERS.trees.range[1],
  meshFade: 60,
  /** Impostors out to `impostorRange`, dithered out over the last `impostorFade`. */
  impostorRange: GROUND_LAYERS.impostors.range[1],
  impostorFade: 500,
  /** Trees on crests, `crestRise` m and more over their surroundings, out to `crestRange`. */
  crestRange: GROUND_LAYERS.impostors.bands!.crests!,
  crestFade: 600,
  crestRise: 12,
  /**
   * The shell: absent within `shellNear`, rising over `shellRise` to `shellSink` of the canopy
   * height, so the impostors' crowns stand out of it as they dither away, and to its full height
   * over `shellFull` (from, to), past the crests' trees.
   */
  shellNear: GROUND_LAYERS.canopy.range[0],
  shellRise: 400,
  shellSink: 0.85,
  shellFull: [5000, 6000] as const,
} as const;

/** How the grown trees' impostors are lit (`GROWN_LOOK`), and how thin their leaves are on the whole. */
export interface GrownImpostorLook {
  clusters: number;
  fall: readonly [number, number];
  thin: number;
}

/** Settings of the impostor tier the forest layer changes at run time. */
export class ImpostorStyle {
  readonly meshRange = uniform(FOREST_TIERS.meshRange);
  readonly meshFade = uniform(FOREST_TIERS.meshFade);
  readonly range = uniform(FOREST_TIERS.impostorRange);
  readonly fade = uniform(FOREST_TIERS.impostorFade);
  readonly crestRange = uniform(FOREST_TIERS.crestRange);
  readonly crestFade = uniform(FOREST_TIERS.crestFade);
  readonly crestRise = uniform(FOREST_TIERS.crestRise);
  /** 1 draws impostors (and dithers the mesh trees into them), 0 none (`OFF=impostors`). */
  readonly enabled = uniform(1);
}

/** A screen-space dither in [0, 1): interleaved gradient noise, `offset` decorrelating uses. */
export function screenDither(offset = 0): F {
  const p = screenCoordinate.xy.add(offset * 17.3);
  return fract(fract(dot(p, vec2(0.06711056, 0.00583715))).mul(52.9829189)) as F;
}

/**
 * The impostor's share of a tree at `dist` m from its foot: 0 a mesh tree, 1 an impostor,
 * dithered between over the mesh band's fade. The near trees' material draws a pixel where the
 * dither is at least this, the impostor's where it is under: never both, never neither.
 */
export function forestTierShare(style: ImpostorStyle, dist: F): F {
  const half = style.meshFade.mul(0.5);
  return smoothstep(style.meshRange.sub(half), style.meshRange.add(half), dist).mul(
    style.enabled,
  ) as F;
}

/** Per species of the atlas: bounds and the seasons' parameters, for the material's arrays. */
export interface ImpostorLayer {
  /** Bounding sphere center (model space, m) and radius. */
  center: [number, number, number];
  radius: number;
  /** 1 if its crowns turn in the fall. */
  deciduous: number;
  fallBase: number;
  fallSpread: number;
  /** Mean luminance of its crown, and its fill on the side turned from the sun (D-255). */
  crownLuma: number;
  crownFill: number;
  /** A grown tree (WP-2.248c), lit and turned as its mesh is (`GROWN_LOOK`); with `ImpostorDeps.grown`. */
  grown?: boolean;
  /** A grown crown's rim under the low sun (`GROWN_LOOK.rim`): its leaves', or its needles'. */
  rim?: number;
  /** The share of the snow's cover its crown takes, on the whole (all of it without). */
  snow?: number;
  /** A leafless grown tree: from this height (m) up it is twigs, lit and snowed on as a crown is. */
  twigs?: number;
}

export interface ImpostorDeps {
  style: ImpostorStyle;
  atlas: ImpostorAtlas;
  layers: ImpostorLayer[];
  lighting: PlanetLighting;
  climate: ClimateTexture;
  land: LandShading;
  exaggeration: F;
  /** Trees people planted: their leaves follow the local summer (`plantedTemperature`). */
  planted?: boolean;
  /** Some layers are grown trees; the shader is the older one to the letter without. */
  grown?: GrownImpostorLook;
}

export function impostorMaterial(d: ImpostorDeps): MeshBasicNodeMaterial {
  const { style, atlas, lighting, climate, land } = d;
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = d.planted ? 'planted tree impostors' : 'tree impostors';
  const N = IMPOSTOR_FRAMES;
  const bounds = sceneArray(
    d.layers.map((l) => new Vector4(l.center[0], l.center[1], l.center[2], l.radius)),
    'vec4',
  );
  const seasons = sceneArray(
    d.layers.map((l) => new Vector4(l.deciduous, l.fallBase, l.fallSpread, l.crownLuma)),
    'vec4',
  );
  const fills = sceneArray(
    d.layers.map(
      (l) => new Vector4(l.crownFill, l.grown ? 1 + (l.twigs ?? 0) : 0, l.snow ?? 1, l.rim ?? 0),
    ),
    'vec4',
  );

  const base = attribute('iBase', 'vec3');
  const up = normalize(attribute('iUp', 'vec3'));
  const params = attribute('iParams', 'vec4'); // raw height, scale, angle, shade
  const imp = attribute('iImpostor', 'vec2'); // layer, crest height
  const layer = int(imp.x.add(0.5));
  const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
  const t1 = cross(up, t0);
  const ca = cos(params.z);
  const sa = sin(params.z);
  const ax = t0.mul(ca).add(t1.mul(sa));
  const az = t1.mul(ca).sub(t0.mul(sa));
  const ground = base.add(up.mul(max(params.x, 0).mul(d.exaggeration)));

  const vCenter = varyingProperty('vec4', 'vImpCenter');
  const vUp = varyingProperty('vec4', 'vImpUp');
  const vAx = varyingProperty('vec4', 'vImpAx');
  const vMisc = varyingProperty('vec4', 'vImpMisc');
  const vFall = varyingProperty('vec4', 'vImpFall');
  // The tree's center over its foot, in its own frame (m): the leaf clusters' frame (WP-2.54a).
  const vOffset = varyingProperty('vec3', 'vImpOffset');
  // Of a grown tree: where its twigs begin (m), 1 (0 on the others), its snow and its rim.
  const vOwn = varyingProperty('vec4', 'vImpOwn');
  /** What a grown tree takes in place of an older one's `was`. */
  const own = (was: F, grown: (look: GrownImpostorLook) => F): F =>
    d.grown ? (mix(was, grown(d.grown), vOwn.y) as F) : was;
  const apInscatter = varyingProperty('vec3', 'vImpInscatter');
  const apTransmittance = varyingProperty('vec3', 'vImpTransmittance');

  m.positionNode = Fn(() => {
    const b = bounds.element(layer) as unknown as Node<'vec4'>;
    const s = params.y;
    const center = ground.add(ax.mul(b.x).add(up.mul(b.y)).add(az.mul(b.z)).mul(s));
    const rel = modelWorldMatrix.mul(vec4(center, 1)).xyz;
    const foot = length(modelWorldMatrix.mul(vec4(ground, 1)).xyz);
    const dist = max(length(rel), 1e-3);
    // In range: past the mesh band's start, before the range's end; crests to their own range.
    const near = forestTierShare(style, foot);
    const far = smoothstep(style.range, style.range.sub(style.fade), foot);
    const crest = smoothstep(style.crestRise.mul(0.5), style.crestRise, imp.y).mul(
      smoothstep(style.crestRange, style.crestRange.sub(style.crestFade), foot),
    );
    const keep = near.mul(max(far, crest)).mul(style.enabled);
    const radius = b.w.mul(s);
    // Facing the eye, upright where it can be.
    const view = rel.div(dist).negate();
    const side = cross(up, view);
    const right = normalize(select(dot(side, side).greaterThan(1e-6), side, ax));
    const upright = cross(view, right);
    const corner = attribute('position', 'vec3');
    // A scale below zero is a part's trees that are not to draw for now (`impostorPages.ts`).
    const size = radius.mul(step(1e-3, keep)).mul(step(0, s));
    const p = center.add(right.mul(corner.x).add(upright.mul(corner.y)).mul(size));
    // The frame's size on screen picks the texture level.
    const pixels = radius
      .mul(
        (cameraProjectionMatrix as unknown as { element(i: Node): Node<'vec4'> }).element(int(1)).y,
      )
      .mul(screenSize.y)
      .div(dist);
    const lod = clamp(log2(float(IMPOSTOR_CELL).div(max(pixels, 1e-3))), 0, IMPOSTOR_MAX_LOD);
    vCenter.assign(vec4(rel, radius));
    vOffset.assign(b.xyz.mul(s));
    vUp.assign(vec4(up, params.w));
    vAx.assign(vec4(ax, imp.x));
    vMisc.assign(vec4(params.x, params.z, keep, lod));
    const sn = seasons.element(layer) as unknown as Node<'vec4'>;
    vFall.assign(
      vec4(
        sn.x,
        sn.y.add(fract(params.z.mul(7.31)).sub(0.5).mul(sn.z)),
        sn.w,
        (fills.element(layer) as unknown as Node<'vec4'>).x,
      ),
    );
    if (d.grown) {
      const f = fills.element(layer) as unknown as Node<'vec4'>;
      vOwn.assign(vec4(max(f.y.sub(1), 0).mul(s), clamp(f.y, 0, 1), f.z, f.w));
    }
    const ap = lighting.atmosphere.aerialPerspective(rel as V3, 3, true);
    apInscatter.assign(ap.inscatter);
    apTransmittance.assign(ap.transmittance);
    return p;
  })();

  m.colorNode = Fn(() => {
    const C = vCenter.xyz;
    const Rr = vCenter.w;
    const tUp = normalize(vUp.xyz);
    const tAx = normalize(vAx.xyz);
    const tAz = cross(tUp, tAx);
    const keep = vMisc.z;
    const lod = vMisc.w;
    // The coverage's dither against the tier's: decorrelated.
    If(keep.lessThan(screenDither(0)), () => {
      Discard();
    });
    const view = normalize(C.negate()).toVar();
    const local = vec3(dot(view, tAx), max(dot(view, tUp), 0), dot(view, tAz));
    const l1 = abs(local.x).add(local.y).add(abs(local.z));
    const ox = local.x.div(l1);
    const oz = local.z.div(l1);
    const g = clamp(vec2(ox.add(oz), ox.sub(oz)).mul(0.5).add(0.5), 0, 1).mul(N - 1);
    const cellBase = min(floor(g), vec2(N - 2)).toVar();
    const f = g.sub(cellBase);
    const upper = f.x.add(f.y).greaterThan(1);
    const frames: { at: V2; w: F }[] = [
      {
        at: select(upper, cellBase.add(vec2(1, 1)), cellBase) as V2,
        w: select(upper, f.x.add(f.y).sub(1), float(1).sub(f.x).sub(f.y)) as F,
      },
      { at: cellBase.add(vec2(1, 0)) as V2, w: select(upper, float(1).sub(f.y), f.x) as F },
      { at: cellBase.add(vec2(0, 1)) as V2, w: select(upper, float(1).sub(f.x), f.y) as F },
    ];
    // Each frame's basis, in the world.
    const basis = (at: V2) => {
      const p = at
        .div(N - 1)
        .mul(2)
        .sub(1);
      const x = p.x.add(p.y).mul(0.5);
      const z = p.x.sub(p.y).mul(0.5);
      const fl = normalize(vec3(x, max(float(1).sub(abs(x)).sub(abs(z)), 0), z));
      const ref = select(abs(fl.y).greaterThan(0.999), vec3(0, 0, -1), vec3(0, 1, 0));
      const rl = normalize(cross(ref, fl));
      const ul = cross(fl, rl);
      const toWorld = (v: V3) => tAx.mul(v.x).add(tUp.mul(v.y)).add(tAz.mul(v.z));
      return {
        forward: toWorld(fl as V3).toVar(),
        right: toWorld(rl as V3).toVar(),
        up: toWorld(ul as V3).toVar(),
      };
    };
    const bases = frames.map((fr) => basis(fr.at));
    const columns = atlas.columns;
    const W = columns * N * IMPOSTOR_CELL;
    const H = atlas.rows * N * IMPOSTOR_CELL;
    const li = int(vAx.w.add(0.5));
    const col = float(li.mod(int(columns)));
    const row = floor(float(li).div(columns));
    const half = float(0.5).div(IMPOSTOR_CELL).mul(lod.exp2());
    /** Atlas coordinates of frame `at` at the frame-plane point (x, y) (of the radius). */
    const atlasUv = (at: V2, x: F, y: F) => {
      const u = clamp(x.mul(0.5).add(0.5), half, float(1).sub(half));
      const v = clamp(y.mul(0.5).add(0.5), half, float(1).sub(half));
      return vec2(
        col
          .mul(N)
          .add(at.x)
          .add(u)
          .mul(IMPOSTOR_CELL / W),
        row
          .mul(N)
          .add(at.y)
          .add(v)
          .mul(IMPOSTOR_CELL / H),
      ) as V2;
    };
    const ray = normalize(positionWorld).toVar();
    // The strongest frame finds the surface point along the ray from its depth.
    const w0 = frames[0]!.w;
    const w1 = frames[1]!.w;
    const w2 = frames[2]!.w;
    const pick = (a: V3, b: V3, c: V3) =>
      select(w0.greaterThanEqual(max(w1, w2)), a, select(w1.greaterThanEqual(w2), b, c)) as V3;
    const pickAt = select(
      w0.greaterThanEqual(max(w1, w2)),
      frames[0]!.at,
      select(w1.greaterThanEqual(w2), frames[1]!.at, frames[2]!.at),
    ) as V2;
    const fw = pick(bases[0]!.forward as V3, bases[1]!.forward as V3, bases[2]!.forward as V3);
    const rw = pick(bases[0]!.right as V3, bases[1]!.right as V3, bases[2]!.right as V3);
    const uw = pick(bases[0]!.up as V3, bases[1]!.up as V3, bases[2]!.up as V3);
    const denom = (v: V3) => {
      const k = dot(ray, v);
      return select(abs(k).lessThan(1e-4), select(k.lessThan(0), float(-1e-4), float(1e-4)), k);
    };
    const hit = ray.mul(dot(C, fw).div(denom(fw))).sub(C);
    const ref = texture(
      atlas.normal,
      atlasUv(pickAt, dot(hit, rw).div(Rr) as F, dot(hit, uw).div(Rr) as F),
    ).level(lod);
    const depth = ref.w.mul(2).sub(1).mul(Rr);
    const surface = ray
      .mul(dot(C.add(fw.mul(depth)), fw).div(denom(fw)))
      .sub(C)
      .toVar();
    const color = vec3(0).toVar();
    const normalSum = vec3(0).toVar();
    const alpha = float(0).toVar();
    frames.forEach((fr, k) => {
      const b = bases[k]!;
      const x = dot(surface, b.right).div(Rr);
      const y = dot(surface, b.up).div(Rr);
      const inside = step(abs(x), 1).mul(step(abs(y), 1));
      const uv = atlasUv(fr.at, x as F, y as F);
      const c = texture(atlas.color, uv).level(lod);
      const n = texture(atlas.normal, uv).level(lod);
      const wa = fr.w.mul(c.w).mul(inside);
      color.addAssign(c.xyz.mul(c.xyz).mul(wa));
      normalSum.addAssign(n.xyz.mul(2).sub(1).mul(wa));
      alpha.addAssign(wa);
    });
    If(alpha.lessThan(screenDither(1).mul(0.9).add(0.05)), () => {
      Discard();
    });
    const nl = normalize(normalSum.add(vec3(0, 1e-4, 0)));
    const normal = normalize(tAx.mul(nl.x).add(tUp.mul(nl.y)).add(tAz.mul(nl.z))).toVar();
    const shade = vUp.w;
    const plain = color.div(max(alpha, 1e-4)).mul(abs(shade)).toVar();
    // The near trees' seasons (forestLayer.ts): crowns by their green, fall colors by value.
    const green = clamp(plain.y.sub(plain.x).mul(20), 0, 1) as F;
    // A grown crown's shaded leaves are too dark for that: how green, not how much green.
    const crown = own(green, () => {
      const leafy = clamp(plain.y.sub(plain.x).div(max(plain.y, 1e-4)).mul(6), 0, 1);
      const height = dot(surface, tUp).add(vOffset.y);
      const twigs = smoothstep(vOwn.x, vOwn.x.mul(1.12), height).mul(step(0.01, vOwn.x));
      return max(leafy, twigs) as F;
    }).toVar();
    // The near crowns' leaf clusters (WP-2.54a) at the point the depth gives, in the tree's frame
    // from its foot, as the mesh trees read them.
    const paintMul = float(1).toVar();
    const lean = vec3(0).toVar();
    const footprint = pixelFootprint(length(C.add(surface)) as F).toVar();
    If(
      FOREST_PAINT.leaves
        .greaterThan(0.5)
        .and(crown.greaterThan(0.01))
        .and(footprint.lessThan(LEAF_FOOTPRINT_MAX)),
      () => {
        const p = vec3(dot(surface, tAx), dot(surface, tUp), dot(surface, tAz)).add(vOffset);
        const leaf = leafTone(p as V3, footprint as F, vMisc.y as F);
        const much = own(crown as F, (g) => crown.mul(g.clusters) as F);
        paintMul.assign(mix(float(1), leaf.tone, much));
        lean.assign(leaf.lean.mul(much));
      },
    );
    const raw = plain.mul(paintMul).toVar();
    const sample = climate.sample(tUp as V3);
    const t = land.surfaceTemperature(sample, vMisc.x as F, tUp as V3);
    // Planted trees keep to their own summer; the snow keeps to the ground's.
    const leafT = d.planted ? land.plantedTemperature(sample, vMisc.x as F, tUp as V3) : t;
    const turns = vFall.x.mul(step(0, shade));
    const luma = dot(raw, vec3(...LUMA)).div(max(vFall.z, 1e-4)) as F;
    const value = own(
      clamp(luma, 0.35, 1.8) as F,
      (g) => clamp(luma.mul(g.fall[0]), 0.2, g.fall[1]) as F,
    );
    let albedo: V3 = mix(
      raw,
      foliage(raw as V3, leafT, vFall.y as F, value as F),
      crown.mul(turns),
    ) as V3;
    const snow = land
      .snowCover(
        // The snow line's noise as on the ground and the mesh trees (WP-2.80).
        t.add(land.snowLineShift({ up: tUp as V3 })),
        float(0),
        sample.z,
        fract(vMisc.y.mul(5.71)).sub(0.5).mul(0.35),
      )
      .mul(crown)
      .mul(smoothstep(0.05, 0.4, dot(normal, tUp)));
    albedo = land.wet(albedo);
    albedo = mix(
      albedo,
      land.snowColor,
      d.grown ? snow.mul(vOwn.z).mul(0.95) : snow.mul(0.95),
    ) as V3;
    // Lit from the sky's side as the far crowns are (D-255), with the forest's light.
    const skyward = smoothstep(250, 1200, length(C)).mul(0.8).mul(crown);
    const clustered = switched(
      FOREST_PAINT.leaves,
      leanedNormal(normal as V3, lean as V3, tAx as V3, tUp as V3, tAz as V3),
      normal as V3,
    );
    const lightNormal = normalize(mix(clustered, tUp, skyward)) as V3;
    const at = lighting.at(positionWorld as V3, lightNormal);
    const lit = canopyLight(
      lighting,
      albedo,
      lightNormal,
      positionWorld as V3,
      at,
      (d.grown ? normalize(view.add(lightNormal.mul(crown).mul(vOwn.w))) : view) as unknown as V3,
      vFall.w.mul(crown) as F,
      own(float(0.6).sub(ref.w.mul(0.3)) as F, (g) => float(g.thin) as F),
      crown as F,
    );
    return lighting.applyAerial(lit, apInscatter as V3, apTransmittance as V3);
  })();
  return m;
}
