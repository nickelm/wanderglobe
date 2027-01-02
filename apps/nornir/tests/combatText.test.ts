/** What happened in a fight, in words and by kind (WP-2.290, WP-2.291b). */
import { describe, expect, it } from 'vitest';
import { combatWords } from '../src/app/proving/combatText';
import type { CombatEvent } from '../src/game/combat';
import { foesArena } from './foesArena';

const NAMES: Readonly<Record<string, string>> = {
  wolf: 'Gråben',
  friend: 'Ketil',
  other: 'Raider',
};
const told = (e: CombatEvent) =>
  combatWords(e, {
    id: 'player',
    ours: (id) => id === 'player' || id === 'friend',
    nameOf: (id) => NAMES[id] ?? id,
  });
const of = (type: string, more: object): CombatEvent =>
  ({ type, time: 0, ...more }) as unknown as CombatEvent;
const hit = (id: string, target: string, more: object = {}) =>
  of('hit', { id, target, ability: 'auto', amount: 45, health: 100, ...more });
const miss = (id: string, target: string, reason: string, more: object = {}) =>
  of('miss', { id, target, ability: 'auto', reason, ...more });

describe('a blow in words', () => {
  it('says by whom and how much, and marks a critical hit', () => {
    expect(told(hit('wolf', 'player'))).toEqual({ text: 'Gråben hits you for 45.', kind: 'taken' });
    expect(told(hit('wolf', 'player', { critical: true, more: 12 }))).toEqual({
      text: 'Gråben hits you for 45 (critical 12).',
      kind: 'taken',
      strong: true,
    });
  });

  it('is one’s own, or one’s group’s, by kind', () => {
    expect(told(hit('player', 'wolf'))).toEqual({ text: 'You hit Gråben for 45.', kind: 'dealt' });
    expect(told(hit('friend', 'wolf'))).toEqual({
      text: 'Ketil hits Gråben for 45.',
      kind: 'group',
    });
    expect(told(hit('wolf', 'friend'))?.kind).toBe('group');
  });

  it('tells the style’s part, the left hand’s and the critical hit’s', () => {
    const all = hit('player', 'wolf', { style: 9, second: 14, critical: true, more: 11 });
    expect(told(all)?.text).toBe('You hit Gråben for 45 (style 9, left hand 14, critical 11).');
  });

  it('says that one attacks, or leaves off, and not that others do', () => {
    const at = (id: string, on: boolean, target: string | null = 'wolf') =>
      told(of('attack', { id, on, target }))?.text;
    expect([at('player', true), at('player', true, null), at('player', false)]).toEqual([
      'You attack Gråben.',
      'You are ready to attack.',
      'You leave off.',
    ]);
    expect(at('friend', true)).toBeUndefined();
  });

  it('names the spell', () => {
    expect(told(hit('player', 'wolf', { spell: 'shardStrike' }))?.text).toMatch(
      /^Your \S.* hits Gråben for 45\.$/,
    );
  });

  it('is silent of strangers, and of what took nothing', () => {
    expect(told(hit('wolf', 'other'))).toBeNull();
    expect(told(hit('wolf', 'player', { amount: 0 }))).toBeNull();
    expect(told(of('combat', { id: 'player', on: true }))).toBeNull();
  });

  it('says what came of one that did nothing', () => {
    expect(told(miss('player', 'wolf', 'missed'))?.text).toBe('You miss Gråben.');
    expect(told(miss('player', 'wolf', 'evaded'))?.text).toBe('Gråben evades your blow.');
    expect(told(miss('wolf', 'player', 'parried'))?.text).toBe('You parry Gråben’s blow.');
    expect(told(miss('wolf', 'player', 'blocked', { by: 'friend' }))?.text).toBe(
      'Ketil blocks Gråben’s blow for you.',
    );
    expect(told(miss('wolf', 'player', 'turned'))?.text).toBe('Your ward turns Gråben’s blow.');
    expect(told(miss('wolf', 'player', 'targetDead'))).toBeNull();
  });
});

describe('what else a fight tells', () => {
  it('a fall as the rules give it, and a wound', () => {
    const { combat } = foesArena();
    combat.fall('player', 0.2);
    const fall = combat.drain().find((e) => e.type === 'fall')!;
    const { amount } = fall as { amount: number };
    expect(amount).toBeGreaterThan(0);
    expect(told(fall)).toEqual({ text: `You take ${amount} damage from falling.`, kind: 'taken' });
    const bleed = of('bleed', { id: 'wolf', target: 'player', amount: 7, health: 9 });
    expect(told(bleed)?.text).toBe('You take 7 damage from bleeding.');
  });

  it('a heal, by who gave it', () => {
    const heal = (id: string, target: string) => of('heal', { id, target, amount: 80, health: 9 });
    expect(told(heal('player', 'friend'))).toEqual({
      text: 'You heal Ketil for 80.',
      kind: 'dealt',
    });
    expect(told(heal('player', 'player'))?.text).toBe('You heal yourself for 80.');
    expect(told(heal('friend', 'player'))?.kind).toBe('taken');
  });

  it('who falls, and what holds whom', () => {
    expect(told(of('death', { id: 'wolf', by: null, shares: {} }))).toEqual({
      text: 'Gråben falls.',
      kind: 'death',
    });
    expect(told(of('death', { id: 'player', by: null, shares: {} }))).toBeNull();
    expect(told(of('root', { id: 'friend', target: 'wolf', duration: 9 }))).toEqual({
      text: 'Root holds Gråben.',
      kind: 'effect',
    });
    expect(told(of('root', { id: 'wolf', target: 'other', duration: 9 }))).toBeNull();
  });
});
