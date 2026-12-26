/**
 * The cards a waterfall's mist is drawn with: where each hangs, how large and how thick it is, as
 * a pure function of the fall, the card's number, the clock and the wind. There is no state and no
 * step from frame to frame, so the same moment gives the same picture.
 *
 * A card lives a span of its own, over and over: its age is the clock over the span plus an offset,
 * so that at any moment cards of every age are about, and each life draws its numbers anew. It is
 * born and dies at nothing, so no life is seen to begin or to end. Three kinds:
 *
 * - **mist** rolls out from the foot of the curtain, fast at first, rises and swells while it
 *   slows down, takes up the wind as it leaves the gorge's lee, and thins out; a third of it
 *   stays low, as a bank on the pool;
 * - **spray** leaps from the foot in short bursts and falls back;
 * - **veils**, at high falls, leave the face on the way down, sink with it and drift off.
 */
import type { MistFall } from './mistPlaces';

export type MistKind = 'mist' | 'spray' | 'veil';
export const MIST_KINDS: readonly MistKind[] = ['mist', 'spray', 'veil'];

export interface MistCard {
  /** From the foot's middle (m): downstream, to the flow's right, up. */
  out: number;
  side: number;
  up: number;
  /** Half the card's width (m), and its height over its width. */
  radius: number;
  stretch: number;
  /** Turned by this angle in the picture (rad). */
  turn: number;
  /** The share of the light behind it that its middle takes, 0 to 1. */
  cover: number;
  /** How far its shape has broken up: 0 whole, 1 as an old cloud, more for spray. */
  worn: number;
  /** Where in the brushwork its shape lies (0 to 1). */
  u: number;
  v: number;
  /** Its light over the mist's: the foot lies in the cloud's own shade, bursts glint. */
  bright: number;
}

export const mistCard = (): MistCard => ({
  out: 0,
  side: 0,
  up: 0,
  radius: 0,
  stretch: 1,
  turn: 0,
  cover: 0,
  worn: 0,
  u: 0,
  v: 0,
  bright: 1,
});

/** The wind at a fall, in its own axes (m/s). */
export interface MistWind {
  out: number;
  side: number;
  up: number;
}

/** The mist's motion; lengths are shares of the cloud's height or reach. */
export const MIST_MOTION = {
  /** A life (s): `span[0] + span[1] · √height`, and how unequal lives are. */
  mist: { span: [4.5, 1.15], uneven: 0.35, grow: [0.24, 0.6], in: 0.22, out: 0.34 },
  spray: { span: [0.75, 0.12], uneven: 0.4, grow: [0.05, 0.13], in: 0.2, out: 0.4 },
  veil: { span: [2.6, 0.3], uneven: 0.35, grow: [0.09, 0.22], in: 0.3, out: 0.45 },
  /** The share of the wind the mist takes up by the end of its life, and how far it goes (reaches). */
  wind: 0.45,
  farthest: 1.2,
  /** The share of a wind blowing against the cliff that reaches the mist at its foot. */
  lee: 0.1,
  /**
   * The mist's cards one behind another where the cloud is densest: this times their number, over
   * the cloud's length in its heights. It counts how thick a card is over its life and its shape.
   */
  overlap: 0.1,
  /** The most of the light one card takes, near by, and how much more where few are drawn. */
  most: [0.56, 0.3],
} as const;

/** A number in [0, 1) from three whole ones. */
export function mistHash(a: number, b: number, c: number): number {
  let h =
    Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b, 0xc2b2ae35) ^ Math.imul(c, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How many cards of a kind a fall has near by. */
export function mistCount(fall: Pick<MistFall, 'size'>, kind: MistKind): number {
  const { size } = fall;
  return kind === 'mist' ? size.mist : kind === 'spray' ? size.spray : size.veils;
}

/**
 * Card `i` of a kind at `clock` seconds. `detail` is the share of the cards that is drawn: with
 * fewer, each is larger and takes more of the light, so that the cloud stays as thick from afar.
 */
export function mistCardAt(
  fall: Pick<MistFall, 'size' | 'width' | 'drop' | 'face' | 'seed'>,
  kind: MistKind,
  i: number,
  clock: number,
  wind: MistWind,
  card: MistCard,
  detail = 1,
): MistCard {
  const { size } = fall;
  const own = MIST_KINDS.indexOf(kind) * 4096 + i;
  const m = MIST_MOTION[kind];
  const span =
    (m.span[0] + m.span[1] * Math.sqrt(kind === 'veil' ? fall.drop : size.height)) *
    (1 + m.uneven * (mistHash(fall.seed, own, 1) - 0.5));
  const lives = clock / span + mistHash(fall.seed, own, 2);
  const life = Math.floor(lives);
  const a = lives - life;
  const h = (n: number) => mistHash(fall.seed + Math.imul(life, 7919), own, 3 + n);

  const H = size.height;
  // Cards are dealt evenly along the foot, and stray half a place either way.
  const n = Math.max(1, mistCount(fall, kind));
  const place = kind === 'veil' ? h(0) : ((i * 0.618034) % 1) + (h(0) - 0.5) / n;
  const along = 2 * Math.min(1, Math.max(0, place)) - 1;
  const half = 0.5 * fall.width;
  // The middle of the cloud stands higher than its ends.
  const dome = 1 - 0.45 * along * along;
  const slow = 1 - (1 - a) ** 2.2;
  card.u = h(5);
  card.v = h(6);
  card.stretch = 1;
  card.turn = 0;
  // What the wind has done by this age: nothing at first, down in the lee of the fall.
  const far = MIST_MOTION.farthest * size.reach;
  const drift = MIST_MOTION.wind * span * a * a;
  // The cliff stops a wind that blows against it, and the falling water drags the air out.
  const windOut = wind.out > 0 ? wind.out : MIST_MOTION.lee * wind.out;
  const speed = Math.hypot(windOut, wind.side, wind.up);
  const blown = speed * drift > 1e-6 ? (far * Math.tanh((speed * drift) / far)) / speed : 0;

  if (kind === 'mist') {
    const spread = h(1) - 0.5;
    // Every third card belongs to the bank that lies on the pool and hides the curtain's foot.
    const low = i % 3 === 0;
    card.out = size.reach * (0.05 + ((low ? 0.1 : 0.18) + (low ? 0.5 : 0.72) * h(2)) * slow);
    card.side = along * half * 0.92 + (0.25 * along + 0.55 * spread) * H * slow;
    card.up = low
      ? H * (0.07 + 0.07 * slow)
      : H * dome * (0.07 + (0.18 + 0.75 * h(3)) * (1 - (1 - a) ** 1.5));
    card.radius = H * (m.grow[0] + (m.grow[1] - m.grow[0]) * a ** 0.7) * (0.8 + 0.4 * h(4));
    card.turn = low ? (h(7) - 0.5) * 0.2 : 2 * Math.PI * h(7) + (h(8) - 0.5) * 0.9 * a;
    card.stretch = low ? 0.5 : 1;
    card.worn = a;
    card.bright = 0.82 + 0.18 * Math.min(1, card.up / (0.4 * H));
  } else if (kind === 'spray') {
    const leap = H * dome * (0.1 + 0.3 * h(3) ** 2);
    card.out = size.reach * (0.02 + (0.05 + 0.2 * h(2)) * a);
    card.side = along * half * 0.97 + (h(1) - 0.5) * 0.25 * H * a;
    card.up = leap * 4 * a * (1 - a) + 0.02 * H;
    card.radius = H * (m.grow[0] + (m.grow[1] - m.grow[0]) * Math.sqrt(a)) * (0.7 + 0.6 * h(4));
    card.stretch = 2.3 - 0.6 * a;
    card.turn = (h(7) - 0.5) * 0.7;
    card.worn = 0.7 + 0.8 * a;
    card.bright = 1.04;
  } else {
    // Off the face at some height, sinking a little slower than it spreads.
    const from = 0.22 + 0.68 * h(3);
    card.up = fall.drop * Math.max(0.05, from - 0.2 * a);
    card.out = -fall.face * (card.up / fall.drop) + 0.012 * fall.drop + 0.05 * fall.drop * a;
    card.side = along * half * 0.8;
    card.radius =
      Math.min(
        0.9 * half + 0.03 * fall.drop,
        fall.drop * (m.grow[0] + (m.grow[1] - m.grow[0]) * a),
      ) *
      (0.8 + 0.4 * h(4));
    card.stretch = 2.4 - 0.8 * a;
    card.turn = (h(7) - 0.5) * 0.3;
    card.worn = 0.1 + 0.6 * a;
    card.bright = 1;
  }
  card.out += windOut * blown;
  card.side += wind.side * blown;
  card.up += Math.max(0, wind.up) * blown;
  const share = kind === 'mist' ? 1 : kind === 'spray' ? 0.9 : 0.35 * size.veil;
  const { overlap, most } = MIST_MOTION;
  const deep = (overlap * size.mist * Math.sqrt(detail) * H) / (fall.width + H);
  const each = Math.min(most[0] + most[1] * (1 - detail), 1 - (1 - size.cover) ** (1 / deep));
  card.radius *= detail ** -0.4;
  // What is thrown highest is thinnest.
  const thin = kind !== 'mist' ? 1 : i % 3 === 0 ? 1.15 : 1 - 0.3 * h(3);
  card.cover = share * thin * each * smooth(0, m.in, a) * (1 - smooth(m.out, 1, a));
  return card;
}
