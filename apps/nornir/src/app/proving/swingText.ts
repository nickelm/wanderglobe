/**
 * A fighter's swing in words for the fight's interface (WP-2.172): how often it strikes and how
 * hard, and in a second line what makes it so: the weapons and their speed, what the quickness and
 * the haste take off that or add to it, and a shape's heavier blow. In seconds, all of them, so that
 * a minus is a faster swing whatever it comes from. From the rules' own account (`Combat.explain`), so that what is read is what is fought by.
 */
import type { SwingAccount } from '../../game/combat';

export interface SwingWords {
  /** `27–37 · 3.5 s`: the blow, and how often. */
  swing: string;
  /** `sword 3.6 s, quickness −0.1 s`; empty for one that strikes with neither weapon nor haste. */
  made: string;
}

const seconds = (x: number): string => `${x.toFixed(1)} s`;

/** A signed figure with a true minus sign: `−0.1`; empty where it rounds to none. */
function signed(x: number, digits: number): string {
  const size = Math.abs(x).toFixed(digits);
  return Number(size) === 0 ? '' : `${x < 0 ? '−' : '+'}${size}`;
}

/** `bare`: the hands are empty, which strike as the account's weapon does (`playerSwing`). */
export function swingWords(a: Readonly<SwingAccount>, bare = false): SwingWords {
  const [least, most] = a.critical ?? a.blow;
  const parts: string[] = [];
  if (a.weapons.length > 0) {
    const held = a.weapons.map((w) => w.type).join(' and ');
    parts.push(`${bare ? `bare hands, as a ${held}` : held} ${seconds(a.speed)}`);
  }
  const quick = a.quickness ? signed(a.quickness.adds, 1) : '';
  if (quick) parts.push(`quickness ${quick} s`);
  // `slowed` is said of a walk, in the line above: a spent one's swing has words of its own.
  const haste = signed(a.haste.adds, 1);
  if (haste) parts.push(`${a.haste.adds < 0 ? 'haste' : 'slow swing'} ${haste} s`);
  const might = signed(100 * (a.might - 1), 0);
  if (might) parts.push(`blow ${might}%`);
  if (a.floor) parts.push(`no swing is under ${seconds(a.every)}`);
  return {
    swing: `${least}–${most}${a.critical ? ' critical' : ''} · ${seconds(a.every)}`,
    made: parts.join(', '),
  };
}

/** Whether something lies on a fighter that makes it swing or strike as it does not when calm. */
export const swingsOtherwise = (
  f: Readonly<{ haste: number; swift: number; might: number; critical: boolean }>,
): boolean => f.haste + f.swift !== 0 || f.might !== 1 || f.critical;
