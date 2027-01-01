/**
 * What the player lost, for the messages (WP-2.290): by whose blow, by which spell, by a wound or by a
 * fall. The number over the head says how much at once; the line says what it was.
 */
import { spellName } from '../../game/classes';
import type { CombatEvent } from '../../game/combat';

export interface TakenWords {
  readonly text: string;
  readonly critical: boolean;
}

/** Null for what cost `id` nothing. */
export function takenWords(
  e: Readonly<CombatEvent>,
  id: string,
  nameOf: (id: string) => string,
): TakenWords | null {
  const told = (text: string, critical = false): TakenWords => ({ text, critical });
  switch (e.type) {
    case 'fall':
      return e.id === id ? told(`You take ${e.amount} damage from falling.`) : null;
    case 'bleed':
      return e.target === id
        ? told(`You take ${e.amount} damage from ${e.spell ? spellName(e.spell) : 'bleeding'}.`)
        : null;
    case 'hit': {
      if (e.target !== id || e.amount <= 0) return null;
      const by = nameOf(e.id);
      const what = e.spell ? `${by}’s ${spellName(e.spell)}` : by;
      return e.critical
        ? told(`${what} hits you for ${e.amount}, a critical hit.`, true)
        : told(`${what} hits you for ${e.amount}.`);
    }
    default:
      return null;
  }
}
