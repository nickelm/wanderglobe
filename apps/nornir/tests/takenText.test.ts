/** What the player lost, in the messages (WP-2.290). */
import { describe, expect, it } from 'vitest';
import { takenWords } from '../src/app/proving/takenText';
import type { CombatEvent } from '../src/game/combat';
import { foesArena } from './foesArena';

const nameOf = (id: string) => (id === 'wolf' ? 'Gråben' : id);
const told = (e: CombatEvent) => takenWords(e, 'player', nameOf);
const hit = (more: object): CombatEvent => ({
  type: 'hit',
  time: 0,
  id: 'wolf',
  target: 'player',
  ability: 'auto',
  amount: 45,
  health: 100,
  ...more,
});

describe('what one lost, in words', () => {
  it('says by whom and how much, and marks a critical hit', () => {
    expect(told(hit({}))).toEqual({ text: 'Gråben hits you for 45.', critical: false });
    expect(told(hit({ critical: true }))).toEqual({
      text: 'Gråben hits you for 45, a critical hit.',
      critical: true,
    });
  });

  it('is silent of what others took, and of what took nothing', () => {
    expect(told(hit({ target: 'wolf', id: 'player' }))).toBeNull();
    expect(told(hit({ amount: 0 }))).toBeNull();
    expect(told({ type: 'combat', time: 0, id: 'player', on: true })).toBeNull();
  });

  it('tells of a fall as the rules give it, and of a wound', () => {
    const { combat } = foesArena();
    combat.fall('player', 0.2);
    const fall = combat.drain().find((e) => e.type === 'fall')!;
    const { amount } = fall as { amount: number };
    expect(amount).toBeGreaterThan(0);
    expect(told(fall)?.text).toBe(`You take ${amount} damage from falling.`);
    const bleed = { type: 'bleed', time: 0, id: 'wolf', target: 'player', amount: 7, health: 9 };
    expect(told(bleed as CombatEvent)?.text).toBe('You take 7 damage from bleeding.');
  });
});
