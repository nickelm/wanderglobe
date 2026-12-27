/**
 * The settlements that stand on piles over the water (P-068, D-1250): chosen by hand, one so far.
 * A site is known by its key and by where it lies, so another world's settlement of the same number
 * is never taken for it. Every other settlement is planned as if this list did not exist.
 */
import type { SettlementInput } from '../../types';

export interface PileSite {
  /** The world it is in, and its name there. */
  seed: number;
  name: string;
  key: string;
  /** Unit direction of its middle. */
  center: readonly [number, number, number];
  /** How far round its middle the ground is read (m): past the shore its walkway starts from. */
  reach: number;
}

export const PILE_SITES: readonly PileSite[] = [
  {
    seed: 1983,
    name: 'Salreiberg',
    key: 's1385',
    center: [0.490105582, -0.620129176, -0.612565362],
    reach: 640,
  },
];

/** A settlement's middle may lie this far from the list's (as a share of the radius: 10 m). */
const SAME = 1e-5;

/** The site a settlement is, or null: nearly every one is none. */
export function pileSite(s: Partial<Pick<SettlementInput, 'key' | 'center'>>): PileSite | null {
  const { key, center } = s;
  if (key === undefined || !center) return null;
  return (
    PILE_SITES.find(
      (p) => p.key === key && p.center.every((v, i) => Math.abs(v - center[i]!) < SAME),
    ) ?? null
  );
}
