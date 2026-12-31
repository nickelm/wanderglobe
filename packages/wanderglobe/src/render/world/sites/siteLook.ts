/**
 * How a site's stones have aged (P-079): their own stone's color with the kit's courses and grain,
 * darker toward the ground they stand on, moss where they are turned up and at their feet, the soot
 * of a fire, and the dust of the land around (P-083). The host says how much of each there is
 * (`SiteLook`); two attributes a corner carry it, so that every site shares one material
 * (`siteMesh.ts`).
 */
import type { Node } from 'three/webgpu';
import {
  attribute,
  dot,
  float,
  Fn,
  length,
  max,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  vec3,
} from 'three/tsl';
import { kitRock, MATERIAL_KIT_READY } from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import { ROCK_LOOK } from '../ground/coverPaint';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export const SITE_LOOK = {
  /** The parts' own middle tone, which the host's color takes the place of. */
  base: '#8C857A',
  /** The light left at a stone's foot, and the height (m) by which all of it is back. */
  foot: 0.6,
  open: 1.2,
  /** The kit's rock on the blocks, its patterns so many times their size. */
  grain: 2,
  /** The height (m) to which moss climbs a wall's face. */
  climb: 1.3,
  /** Patches of moss, their frayed edges and soot's tongues (m). */
  patch: 1.1,
  fray: 0.22,
  tongue: 0.8,
  /** Soot's color, linear, what smoke leaves of a stone's brightness, and the most that soot hides. */
  soot: [0.05, 0.046, 0.043],
  smoke: 0.45,
  most: 0.86,
  /** The height to which dust climbs a face (m), its patches (m), and the most of the stone it hides. */
  settle: 2.2,
  drift: 1.7,
  hides: 0.82,
  /** The share of the land's color that a stone under all the dust there can be has taken on. */
  patina: 0.45,
} as const;

/**
 * The stone's albedo as the years have left it, from its painted one; `facing` is how far up its
 * face looks, `up` the way from the planet's middle.
 */
export const agedStone = (albedo: V3, normal: V3, facing: F, up: V3): V3 =>
  Fn(() => {
    const L = SITE_LOOK;
    const age = attribute('age', 'vec4');
    const [over, moss, soot, dust] = [age.x, age.y, age.z, age.w];
    const local = attribute('position', 'vec3') as V3;
    const footprint = pixelFootprint(length(positionWorld)) as F;
    const rock = kitRock(local, normal, footprint, float(L.grain) as F);
    const grain = mix(float(1), rock.value, MATERIAL_KIT_READY);
    const stone = albedo.mul(grain).toVar();
    // Patches of a meter, and what frays their edges; from afar only the patches are left.
    const near = smoothstep(0.12, 0.03, footprint);
    const patch = mx_noise_float(local.mul(1 / L.patch));
    const fray = mx_noise_float(local.mul(1 / L.fray)).mul(near);

    // Soot hangs on the upper walls in tongues; rain has washed it off in between.
    const rising = local.sub(up.mul(dot(local, up).mul(0.72))).mul(1 / L.tongue);
    const flame = mx_noise_float(rising).add(fray.mul(0.35));
    const black = smoothstep(-0.5, 0.62, flame.add(soot.mul(0.8)).sub(0.3))
      .mul(mix(float(0.5), float(1), smoothstep(0.1, 1.6, over)))
      .mul(smoothstep(0, 0.2, soot))
      .toVar();
    // Smoke grays a stone before soot covers it, and what is covered has lost its grain.
    const gray = dot(stone, vec3(0.3, 0.55, 0.15)).mul(L.smoke);
    stone.assign(mix(stone, vec3(1.03, 1, 0.96).mul(gray), smoothstep(0.02, 0.6, black)) as V3);
    const sooty = vec3(...L.soot).mul(mix(float(1), grain, 0.5));
    stone.assign(mix(stone, sooty, smoothstep(0.45, 1.05, black).mul(L.most)) as V3);

    // Dust and earth lie on what is turned up and at the foot, thinner up the faces.
    const cloud = mx_noise_float(local.mul(1 / L.drift)).add(fray.mul(0.25));
    const settled = max(smoothstep(0.25, 0.9, facing), smoothstep(L.settle, 0, over).mul(0.9))
      .mul(0.8)
      .add(0.2)
      .add(cloud.mul(0.35));
    const sand = (attribute('dust', 'vec3') as V3).mul(mix(float(1), grain, 0.6));
    stone.assign(mix(stone, sand, smoothstep(0.05, 0.95, settled.mul(dust)).mul(L.hides)) as V3);

    // Moss sits on what is turned up and creeps from the ground up the faces.
    const lies = smoothstep(0.35, 0.85, facing).mul(0.75);
    const climbs = smoothstep(L.climb, -0.1, over).mul(0.7);
    const grown = max(lies, climbs).add(patch.mul(0.45)).add(fray.mul(0.3));
    const share = smoothstep(0, 0.16, grown.sub(mix(float(1.05), float(0.34), moss))).mul(
      smoothstep(0, 0.1, moss),
    );
    const green = vec3(...ROCK_LOOK.moss)
      .mul(fray.mul(0.5).add(patch.mul(0.35)).add(1.35))
      .mul(grain);
    stone.assign(mix(stone, green, share.mul(0.95)) as V3);

    // Less of the sky reaches a wall's foot.
    return stone.mul(mix(float(L.foot), float(1), smoothstep(-0.1, L.open, over))) as V3;
  })() as V3;
