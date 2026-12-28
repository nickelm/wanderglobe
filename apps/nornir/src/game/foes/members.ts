/**
 * The members of a group as kinds (WP-2.220, P-070): one a class, of any people, with what its class
 * carries. They are no foes by themselves and stand in no list of them (`FOE_KINDS`); `Foes.spawn` puts
 * one at a leader's side (`SpawnOptions.friendOf`), on the body of its people's rövare.
 */
import type { ClassId } from '../classes';
import type { FoeKind, KindName } from './kinds';
import type { FoeGear } from './numbers';

const name = (
  singular: string,
  plural: string,
  definite: string,
  definitePlural: string,
): KindName => ({ gender: 'utrum', singular, plural, definite, definitePlural });

const NAMES: Readonly<Record<ClassId, KindName>> = {
  tank: name('huskarl', 'huskarlar', 'huskarlen', 'huskarlarna'),
  lightTank: name('bärsärk', 'bärsärkar', 'bärsärken', 'bärsärkarna'),
  mage: name('runristare', 'runristare', 'runristaren', 'runristarna'),
  summoner: name('besvärjare', 'besvärjare', 'besvärjaren', 'besvärjarna'),
  priest: name('helare', 'helare', 'helaren', 'helarna'),
  archer: name('bågskytt', 'bågskyttar', 'bågskytten', 'bågskyttarna'),
  assassin: name('lönnmördare', 'lönnmördare', 'lönnmördaren', 'lönnmördarna'),
};

export const MEMBER_KINDS = Object.entries(NAMES).map(([id, names]): FoeKind => ({
  id: id as ClassId,
  name: names,
  being: 'people',
  peoples: ['human', 'dvarg', 'alv', 'vatte', 'troll'],
  mixed: true,
  body: 'humanoid',
  lands: [],
  role: [],
  learn: [],
}));

/** What one of a class carries: the type of its weapon, and what a pair adds is in `looks.ts`. */
export const MEMBER_GEAR: Readonly<Record<ClassId, FoeGear>> = {
  tank: { weapon: 'oneHanded', type: 'sword', offHand: 'shield', weight: 'mail', wear: 0.1 },
  lightTank: { weapon: 'oneHanded', offHand: 'none', weight: 'leather', wear: 0.2 },
  mage: { weapon: 'staff', type: 'staff', offHand: 'none', weight: 'cloth', wear: 0.1 },
  summoner: { weapon: 'staff', type: 'staff', offHand: 'none', weight: 'cloth', wear: 0.1 },
  priest: { weapon: 'oneHanded', type: 'mace', offHand: 'shield', weight: 'mail', wear: 0.1 },
  archer: { weapon: 'bow', type: 'bow', offHand: 'none', weight: 'leather', wear: 0.1 },
  assassin: { weapon: 'oneHanded', offHand: 'none', weight: 'leather', wear: 0.1 },
};

export const isMember = (id: string): id is ClassId => Object.hasOwn(NAMES, id);
