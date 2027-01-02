/**
 * Which peoples may take up which class (D-1705), as the original has it for the peoples ours stand for:
 * the människor its Norsemen, the dvärgar its dwarfs, the kobolds and trolls by their names, the frostalver
 * its Frostalf. The firbolgs are of another realm there and take what answers to their classes at home:
 * the Warrior to the Hero, the Berserker to the Blademaster, the Healer to the Druid, the Shaman to the Warden.
 */
import { CLASS_IDS, CLASSES, classesOf } from './sheets';
import type { BaseId, ClassId } from './sheets';
import { LEVELS } from './levels';

export const CLASS_PEOPLES: Readonly<Record<ClassId, readonly string[]>> = {
  tank: ['human', 'dvarg', 'vatte', 'firbolg', 'troll'],
  lightTank: ['human', 'dvarg', 'firbolg', 'troll'],
  mage: ['human', 'dvarg', 'alv', 'vatte'],
  summoner: ['human', 'alv', 'vatte'],
  priest: ['human', 'dvarg', 'alv', 'firbolg'],
  shaman: ['alv', 'vatte', 'firbolg', 'troll'],
  archer: ['human', 'dvarg', 'alv', 'vatte'],
  assassin: ['human', 'alv', 'vatte'],
};

export const mayBe = (people: string, id: ClassId): boolean => CLASS_PEOPLES[id].includes(people);

/** The classes of a base that a people may take up; none where the base is not for it. */
export const callingsOf = (people: string, base: BaseId): ClassId[] =>
  classesOf(base).filter((id) => mayBe(people, id));

/**
 * The peoples open to who is of a class at a level: up to the level that chooses the class, those of any
 * class of its base.
 */
export function peoplesFor(id: ClassId, level: number): string[] {
  const of = level <= LEVELS.classAt ? classesOf(CLASSES[id].base) : [id];
  return [...new Set(of.flatMap((c) => CLASS_PEOPLES[c]))];
}

/** All a people may become. */
export const allCallings = (people: string): ClassId[] =>
  CLASS_IDS.filter((id) => mayBe(people, id));
