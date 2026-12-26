/**
 * How much mist a waterfall makes: every number behind it, in one place.
 *
 * Falling water spends the power P = ρ·g·Q·H (kW: 9.81 × m³/s × m) at its foot, and that is what
 * throws the drops up. The cloud's height grows with the cube root of it, as a blast's does with
 * its energy, and is held between a share of the drop (a trickle down a cliff blows away before it
 * rises again) and a height no fall's cloud passes.
 *
 * | fall                          | power    | cloud |
 * | ----------------------------- | -------- | ----- |
 * | 3 m, a stream of 2 m³/s       | 59 kW    | 3.9 m |
 * | 10 m, 50 m³/s                 | 4.9 MW   | 14 m  |
 * | 40 m, 400 m³/s                | 157 MW   | 54 m  |
 */

export const MIST_AMOUNTS = {
  /** ρ·g (kW per m³/s and m). */
  weight: 9.81,
  /** The cloud's height (m) per cube root of the power (kW). */
  height: 1,
  /**
   * The least height (m) and the greatest (m); and the greatest over the drop, plus a meter: the
   * first share of it at falls of the first drop (m) and lower, whose mist stays about under the
   * lip, the second from the second drop on, where the cloud stands over the fall and is seen
   * against what lies behind it.
   */
  least: 1.2,
  tallest: 90,
  overDrop: { low: 1.1, high: 1.8, from: 5, to: 20 },
  /** How far the cloud reaches downstream, in its heights. */
  reach: 1.5,
  /** The share of the light behind it that the densest part takes, by the cloud's height (m). */
  cover: { thin: 0.4, thick: 0.9, from: 2, to: 30 },
  /** Falls this high (m) and up let veils of spray blow off the face; in full from the second on. */
  veil: [14, 45] as [number, number],
  /** Cards near by: of mist per cloud's height of width, with the least and the most; of spray; of veil. */
  cards: { mist: [12, 10, 120], spray: [8, 5, 40], veil: [0, 12] } as {
    mist: [number, number, number];
    spray: [number, number, number];
    veil: [number, number];
  },
  /** The mist is drawn to this many of its heights away, and to this distance (m) at the most. */
  range: [280, 12_000] as [number, number],
};

/** A fall's mist, in numbers. */
export interface MistSize {
  /** The power of the falling water (kW). */
  power: number;
  /** Height of the cloud over the foot, and its reach downstream (m). */
  height: number;
  reach: number;
  /** The share of the light behind it that the densest part takes, 0 to 1. */
  cover: number;
  /** How much spray leaves the face on the way down, 0 to 1. */
  veil: number;
  /** Cards of each kind near by. */
  mist: number;
  spray: number;
  veils: number;
  /** The mist is drawn to this distance (m). */
  range: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The mist of a fall of `drop` m, with a flood of `flood` m³/s, `width` m wide. */
export function mistOf(drop: number, flood: number, width: number): MistSize {
  const m = MIST_AMOUNTS;
  const power = m.weight * Math.max(0, flood) * Math.max(0, drop);
  const o = m.overDrop;
  const over = (o.low + (o.high - o.low) * smooth(o.from, o.to, drop)) * drop + 1;
  const height = Math.max(m.least, Math.min(m.tallest, over, m.height * Math.cbrt(power)));
  const c = m.cover;
  const veil = smooth(m.veil[0], m.veil[1], drop);
  const wide = width / height;
  const count = ([base, more, most]: [number, number, number]) =>
    Math.round(Math.min(most, base + more * wide));
  return {
    power,
    height,
    reach: m.reach * height,
    cover: c.thin + (c.thick - c.thin) * smooth(c.from, c.to, height),
    veil,
    mist: count(m.cards.mist),
    spray: count(m.cards.spray),
    veils: Math.round(m.cards.veil[0] + (m.cards.veil[1] - m.cards.veil[0]) * veil),
    range: Math.min(m.range[1], m.range[0] * height),
  };
}
