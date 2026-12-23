/**
 * Quick changes of the player's character for trying things out: `?people=troll`,
 * `?weapon=axe`, `?armor=watch` in a page's address, and the next one along for a button. The
 * choices are the starting sets (`items/starting.ts`). Headless.
 */
import { clampAppearance, typicalLook } from '../../game/character/appearance';
import { BODY_FRAMES, peopleById, PEOPLES } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import {
  defaultStart,
  NOTHING,
  startingArms,
  startingChoiceOf,
  startingEquipment,
  startingSets,
} from '../../game/items';

export interface Wardrobe {
  people?: string | null;
  frame?: string | null;
  weapon?: string | null;
  armor?: string | null;
}

export const wardrobeOf = (query: URLSearchParams): Wardrobe => ({
  people: query.get('people'),
  frame: query.get('frame'),
  weapon: query.get('weapon'),
  armor: query.get('armor'),
});

/** The character changed as asked; itself where nothing is asked, or nothing of it is known. */
export function changed(c: PlayerCharacter, w: Wardrobe): PlayerCharacter {
  let { appearance, equipment } = c;
  const other = w.people ? peopleById(w.people) : null;
  const frame = BODY_FRAMES.find((f) => f === w.frame);
  if (other || frame) {
    const people = other ?? peopleById(appearance.people)!;
    const { name } = appearance;
    const body = people.frames.find((f) => f === (frame ?? appearance.body.frame));
    const look = typicalLook(people, body ?? people.frames[0]);
    appearance = clampAppearance({ name, body: { frame: body }, ...look }, people);
  }
  const people = peopleById(appearance.people)!;
  const arms = [NOTHING, ...startingArms(people).map((a) => a.id)].find((id) => id === w.weapon);
  const set = [NOTHING, ...startingSets(people).map((s) => s.id)].find((id) => id === w.armor);
  if (arms !== undefined || set !== undefined || appearance.people !== c.appearance.people) {
    const from = startingChoiceOf(equipment, people) ?? defaultStart();
    equipment = startingEquipment(
      { ...from, arms: arms ?? from.arms, set: set ?? from.set },
      people,
    );
  }
  return appearance === c.appearance && equipment === c.equipment ? c : { appearance, equipment };
}

/** What comes after the character's own in the list of `what`, and its name. */
export function next(c: PlayerCharacter, what: 'people' | 'weapon' | 'armor'): Wardrobe {
  const people = peopleById(c.appearance.people)!;
  const now = startingChoiceOf(c.equipment, people) ?? defaultStart();
  const after = (ids: readonly string[], id: string) => ids[(ids.indexOf(id) + 1) % ids.length];
  if (what === 'people')
    return {
      people: after(
        PEOPLES.map((p) => p.id),
        people.id,
      ),
    };
  if (what === 'weapon')
    return { weapon: after([...startingArms(people).map((a) => a.id), NOTHING], now.arms) };
  return { armor: after([...startingSets(people).map((s) => s.id), NOTHING], now.set) };
}
