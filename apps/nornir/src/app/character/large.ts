/**
 * How large the things in a character's hands are drawn (D-1219, WP-2.199): far over their real size,
 * for the eye alone; no reach, speed or damage changes by it. A thing grows from the grip on: the grip
 * and what is under it stay as they are, so that the fingers close round it and no pommel runs into a
 * belly, and from a hand's breadth over it the blade, the head or the limbs have their full size. The
 * mesh is built so (`merge.ts`), and all that reads it, sheaths and traces too, goes by what is drawn.
 */
import type { OffHandClass, WeaponClass } from '../../game/items';

export type HeldKind = WeaponClass | OffHandClass;

/** Times the real size, by kind: the third of the four sizes Niklas saw. */
export const HELD_LARGE: Readonly<Record<HeldKind, number>> = {
  oneHanded: 1.65,
  twoHanded: 1.55,
  // Those already as tall as their bearer grow less.
  bow: 1.25,
  staff: 1.2,
  shield: 1.35,
  focus: 1.35,
};

/** From the grip (m): a thing has its real size up to the first, and its full one from the second on. */
const GROWS = { from: 0.04, full: 0.2 };
/** Over the hand's middle (m): from here on what stands out from the haft grows with the rest. */
const OVER = 0.05;

/** What is done to a held thing's mesh: how it grows, by its kind, and how many times. */
export interface Large {
  kind: HeldKind;
  size: number;
}

/**
 * How large somebody's thing is drawn. A troll has everything made larger as it is (`held.size`),
 * so that one-handed things grow half as much for it: a long blade else goes through its belly as
 * it is drawn, and the heads of two axes stay in each other for longer.
 */
export function largeFor(kind: HeldKind, own: number): Large {
  const size = HELD_LARGE[kind];
  return { kind, size: own > 1 && kind === 'oneHanded' ? 1 + (size - 1) / 2 : size };
}

/** Moves a point of a held thing, in the grip's frame: +y along the haft, +z the way its edge looks. */
export function enlarge({ kind, size }: Large, p: [number, number, number]): void {
  if (kind === 'shield') {
    // Broader and taller, and as near the arm and the back as it was.
    p[0] *= size;
    p[1] *= size;
    return;
  }
  let by = size;
  if (kind !== 'focus') {
    const far = Math.hypot(p[1], p[2]) * (kind === 'bow' ? 1 : clamp(p[1] / OVER));
    const t = clamp((far - GROWS.from) / (GROWS.full - GROWS.from));
    by = 1 + (size - 1) * t * t * (3 - 2 * t);
  }
  for (let k = 0; k < 3; k++) p[k] *= by;
}

const clamp = (x: number): number => Math.max(0, Math.min(1, x));
