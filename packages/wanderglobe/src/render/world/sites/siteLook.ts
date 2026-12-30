/**
 * How a site's stones have aged (P-079): their own stone's color with the kit's courses and grain,
 * darker toward the ground they stand on, moss where they are turned up and at their feet, and the
 * soot of a fire. The host says how much of each there is (`SiteLook`); one attribute a corner
 * carries it, so that every site shares one material.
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
import type { SiteLook } from '../../../world/sites/site';
import { hexToLinear } from '../../common/models/palettes';
import { kitRock, MATERIAL_KIT_READY } from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import type { BridgeGeometry } from '../infra/bridgeKit';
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
  /** Soot's color, linear, and the most of the stone it hides. */
  soot: [0.026, 0.023, 0.021],
  most: 0.88,
} as const;

/** Gives each corner of a site's stones its height over the ground (m), moss and soot, and the parts the stone's color. */
export function ageStones(
  g: BridgeGeometry,
  look: SiteLook | undefined,
  /** Per stone: its corners' count, its ground's distance from the planet's middle (m). */
  stones: readonly { corners: number; ground: number }[],
): Float32Array {
  const age = new Float32Array((g.position.length / 3) * 3);
  const { x, y, z } = g.origin;
  let v = 0;
  for (const { corners, ground } of stones)
    for (const end = v + corners; v < end; v++) {
      const px = x + g.position[v * 3]!;
      const py = y + g.position[v * 3 + 1]!;
      const pz = z + g.position[v * 3 + 2]!;
      age[v * 3] = Math.sqrt(px * px + py * py + pz * pz) - ground;
      age[v * 3 + 1] = look?.moss ?? 0;
      age[v * 3 + 2] = look?.soot ?? 0;
    }
  if (look?.color) {
    const [to, from] = [hexToLinear(look.color), hexToLinear(SITE_LOOK.base)];
    for (const c of [g.color, g.tint])
      for (let i = 0; i < c.length; i++) c[i]! *= to[i % 3]! / from[i % 3]!;
  }
  return age;
}

/**
 * The stone's albedo as the years have left it, from its painted one; `facing` is how far up its
 * face looks, `up` the way from the planet's middle.
 */
export const agedStone = (albedo: V3, normal: V3, facing: F, up: V3): V3 =>
  Fn(() => {
    const L = SITE_LOOK;
    const age = attribute('age', 'vec3');
    const [over, moss, soot] = [age.x, age.y, age.z];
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
    const black = smoothstep(-0.25, 0.3, flame.add(soot.mul(0.75)).sub(0.22))
      .mul(mix(float(0.45), float(1), smoothstep(0.1, 1.6, over)))
      .mul(smoothstep(0, 0.2, soot))
      .mul(L.most);
    stone.assign(mix(stone, vec3(...L.soot).mul(grain), black) as V3);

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
