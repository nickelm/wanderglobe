/**
 * Who gets how much of a heal (WP-2.218; P-066, part F), a part of `Combat`.
 *
 * One spread over a group has an amount for each and as much again for each of the group: it lifts
 * the most hurt first, to the same share of their health as the next, and gives nobody more than
 * twice the amount, as OpenDAoC has it.
 */
import type { Fighter } from './combat';

/** What each of `group` gets of a heal of `amount`, spread (points), over what it can use too. */
export function spread(group: readonly Fighter[], amount: number): Map<Fighter, number> {
  const hurt = group.filter((f) => f.health < f.full);
  const out = new Map<Fighter, number>();
  if (hurt.length === 0) return out;
  const most = group.length > 1 ? 2 * amount : amount;
  const share = (f: Fighter) => f.health / f.full;
  const worst = hurt.reduce((a, b) => (share(b) < share(a) ? b : a));
  // As high as the most hurt can be lifted, all are.
  const level = share(worst) + most / worst.full;
  const wants = hurt.map((f) => Math.max(0, f.full * (level - share(f))));
  const sum = wants.reduce((s, x) => s + x, 0);
  const part = Math.min(1, (amount * group.length) / sum);
  hurt.forEach((f, i) => out.set(f, Math.min(most, wants[i] * part)));
  return out;
}
