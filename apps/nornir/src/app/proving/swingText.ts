/**
 * A fighter's swing in words for the fight's interface (WP-2.172): how often it strikes and how
 * hard, and in a second line what makes it so: the weapons and their speed, the quickness, the
 * haste. From the rules' own account (`Combat.explain`), so that what is read is what is fought by.
 */
import type { SwingAccount } from '../../game/combat';

export interface SwingWords {
  /** `Swing 3.5 s · blow 27–37`. */
  swing: string;
  /** `sword 3.6 s, quickness −2%`; empty for one that strikes with neither weapon nor haste. */
  made: string;
}

const seconds = (x: number): string => `${x.toFixed(1)} s`;

/** A change as a signed share, with a true minus sign: `−2%`; empty where it rounds to none. */
function share(x: number): string {
  const p = Math.round(100 * x);
  return p === 0 ? '' : `${p < 0 ? '−' : '+'}${Math.abs(p)}%`;
}

/** `bare`: the hands are empty, which strike as the account's weapon does (`playerSwing`). */
export function swingWords(a: Readonly<SwingAccount>, bare = false): SwingWords {
  const [least, most] = a.critical ?? a.blow;
  const parts: string[] = [];
  if (a.weapons.length > 0) {
    const held = a.weapons.map((w) => w.type).join(' and ');
    parts.push(`${bare ? `bare hands, as a ${held}` : held} ${seconds(a.speed)}`);
  }
  const quick = a.quickness ? share(a.quickness.adds / a.speed) : '';
  if (quick) parts.push(`quickness ${quick}`);
  // Haste shortens the swing and is a plus to whoever has it; the slowed are told so.
  const haste = Math.round(100 * a.haste.share);
  if (haste > 0) parts.push(`haste ${haste}%`);
  if (haste < 0) parts.push(`slowed ${-haste}%`);
  if (a.floor) parts.push(`no swing is under ${seconds(a.every)}`);
  return {
    swing: `Swing ${seconds(a.every)} · blow ${least}–${most}${a.critical ? ' critical' : ''}`,
    made: parts.join(', '),
  };
}

/** Whether something lies on a fighter that makes it swing or strike as it does not when calm. */
export const swingsOtherwise = (
  f: Readonly<{ haste: number; swift: number; might: number; critical: boolean }>,
): boolean => f.haste + f.swift !== 0 || f.might !== 1 || f.critical;
