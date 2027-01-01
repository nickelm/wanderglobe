/**
 * What the player carries (P-084, WP-2.264): what it wears is its character's. A hero on its journey has its
 * own things in the bag (`hold`, WP-3.39). Anybody else, on the proving ground or on a visit, has samples
 * from the item generator, the same ones every time, for as long as the page lasts.
 */
import { peopleById } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import type { Good } from '../../game/finds';
import { carriedItem, putOn, REFUSAL_TEXT, SLOTS, takeOff, wornAt } from '../../game/items';
import type { CarryResult, Item, PartCatalog, Slot } from '../../game/items';
import { madeItem } from './armory';

/** One of each way to fight, with an axe for the left hand, and a few things to wear. */
const SAMPLES = [
  'sword',
  'axe',
  'axe.2',
  'mace',
  'shield',
  'greatsword',
  'spear',
  'staff',
  'bow',
  'helm',
  'hood',
  'hauberk',
  'jerkin',
  'gloves',
  'boots',
  'cloak',
] as const;
const LEVEL = 50;

/** So many of a thing. */
export interface Counted {
  id: string;
  name: string;
  sort: Good['sort'] | 'coins';
}

export interface Wearer {
  character(): PlayerCharacter;
  change(c: PlayerCharacter): void;
}

export class Bag {
  private lies: readonly Item[] = [];
  private samples: readonly Item[] = [];
  private own = false;

  constructor(private readonly wearer: Wearer) {}

  /** Fills the bag, once the parts that items are made of are known. */
  fill(catalog: PartCatalog): void {
    const { appearance } = this.wearer.character();
    const people = peopleById(appearance.people)!;
    this.samples = SAMPLES.flatMap(
      (what) => madeItem(what.split('.')[0], `bag/${what}`, catalog, people, LEVEL) ?? [],
    );
    if (!this.own) this.lies = this.samples;
  }

  /** What is only counted: hides, meat, coins, as they are said. Nobody has any without a hero's bag. */
  counted: () => readonly Counted[] = () => [];

  /** Whether what is in it is for trying only. */
  get isSample(): boolean {
    return !this.own;
  }

  /** The bag is a hero's own, with this in it; null for the samples again. */
  hold(items: readonly Item[] | null): void {
    this.own = items !== null;
    this.lies = items ?? this.samples;
  }

  /** One thing more. */
  add(item: Item): void {
    this.lies = [...this.items, item];
  }

  private get carried() {
    const { equipment } = this.wearer.character();
    // What was put on in another way is in the bag no more.
    return { equipment, bag: this.lies.filter((i) => !wornAt(equipment, i.id)) };
  }

  /** What is in the bag. */
  get items(): readonly Item[] {
    return this.carried.bag;
  }

  get ids(): string[] {
    const { equipment, bag } = this.carried;
    const worn = SLOTS.flatMap((s) => equipment.items[s] ?? []);
    return [...worn, ...bag].map((i) => i.id);
  }

  find(id: string): Item | null {
    return carriedItem(this.carried, id);
  }

  wears(id: string): boolean {
    return wornAt(this.carried.equipment, id) !== null;
  }

  private carry(done: CarryResult): string | null {
    if (!done.ok) return REFUSAL_TEXT[done.reason];
    this.lies = done.carried.bag;
    this.wearer.change({ ...this.wearer.character(), equipment: done.carried.equipment });
    return null;
  }

  /** Puts an item on, or takes it in hand, the left one where it is told so; says why not. */
  wear(id: string, slot?: Slot): string | null {
    const people = peopleById(this.wearer.character().appearance.people)!;
    return this.carry(putOn(this.carried, id, { people, slot }));
  }

  /** Takes an item off, into the bag; says why not. */
  takeOff(id: string): string | null {
    return this.carry(takeOff(this.carried, id));
  }
}
