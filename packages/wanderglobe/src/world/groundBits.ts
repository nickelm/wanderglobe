/**
 * What a slot's vertex (cutGrid.ts) and a root (groundRoots.ts) keep of the ground besides its
 * heights and color, in bits (WP-2.15a): the landform masks as the tiles' material word has them
 * (aridity 4 bits, glaciation 3), the farmable bit, how far the place lies in a hollow
 * (groundHollow.ts) in 12 bits signed, for the vertex and for its parent's level, and the talus
 * fans' share of the ground (fineStamps.ts) in 8, with a bit for whether the parent's level draws
 * the fans too (the share is the place's, so where it does it has the same), and in 4 the unit of
 * its wall's column the rubble is of.
 *
 * The hollow needs its 12 bits: the snow's edge follows it, and 15 steps drew each step's own line
 * beside the edge, in scraps and stairs.
 */

/** Steps from no hollow to a whole hollow or rib. */
export const HOLLOW_STEPS = 2047;
/** Steps of the fans' share. */
export const FAN_STEPS = 255;

export interface GroundBits {
  /** 0..1, in steps of 1/15 and 1/7. */
  aridity: number;
  glaciation: number;
  /** 0 or 1. */
  farm: number;
  /** −1..1, the vertex's and its parent's. */
  hollow: number;
  hollowParent: number;
  /** 0..1, the vertex's and its parent's: the same, or 0 where that draws none. */
  fan: number;
  fanParent: number;
  /** The unit of its wall's column (0..15) a fan is of. */
  unit: number;
}

const hollowBits = (h: number) => Math.floor(h * HOLLOW_STEPS + 0.5) & 0xfff;
const fanBits = (x: number) => Math.min(FAN_STEPS, Math.max(0, Math.floor(x * FAN_STEPS + 0.5)));
const hollowOf = (bits: number) => ((bits << 20) >> 20) / HOLLOW_STEPS;

/** A vertex's word and the half word beside it. */
export function packGround(g: GroundBits): [word: number, half: number] {
  return [
    (hollowBits(g.hollow) | (hollowBits(g.hollowParent) << 12) | (fanBits(g.fan) << 24)) >>> 0,
    (g.fanParent > 0 ? 1 : 0) |
      ((g.unit & 15) << 1) |
      (Math.round(g.aridity * 15) << 8) |
      (Math.round(g.glaciation * 7) << 12) |
      (g.farm > 0.5 ? 1 << 15 : 0),
  ];
}

export function unpackGround(word: number, half: number): GroundBits {
  return {
    aridity: ((half >>> 8) & 15) / 15,
    glaciation: ((half >>> 12) & 7) / 7,
    farm: (half >>> 15) & 1,
    hollow: hollowOf(word),
    hollowParent: hollowOf(word >>> 12),
    fan: (word >>> 24) / FAN_STEPS,
    fanParent: half & 1 ? (word >>> 24) / FAN_STEPS : 0,
    unit: (half >>> 1) & 15,
  };
}

/** A root's farmable bit, hollow and fan as one whole number a float32 holds exactly. */
export const packRoot = (farm: number, hollow: number, fan: number): number =>
  (farm > 0.5 ? 1 : 0) + hollowBits(hollow) * 2 + fanBits(fan) * 8192;

/** WGSL: `packGround`, from the material word's masks; x the vertex's own, y its parent's; `unit` a fan's. */
export const GROUND_BITS_WGSL = /* wgsl */ `
fn hollowBits(h: f32) -> u32 {
  return bitcast<u32>(i32(floor(h * ${HOLLOW_STEPS}.0 + 0.5))) & 0xfffu;
}
fn packGround(material: u32, farm: f32, hollow: vec2f, fan: vec2f, unit: u32) -> vec2u {
  let laid = u32(floor(clamp(fan.x, 0.0, 1.0) * ${FAN_STEPS}.0 + 0.5));
  return vec2u(
    hollowBits(hollow.x) | (hollowBits(hollow.y) << 12u) | (laid << 24u),
    select(0u, 1u, fan.y > 0.0) | ((unit & 15u) << 1u) | (((material >> 17u) & 127u) << 8u) | select(0u, 0x8000u, farm > 0.5),
  );
}
`;
