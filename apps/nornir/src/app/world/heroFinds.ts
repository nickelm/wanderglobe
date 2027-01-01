/**
 * What the hero finds on its journey (WP-3.39, P-097): a foe that falls leaves something where it fell,
 * whoever steps there takes it up, and it goes into the bag, which is a part of the hero's record. On any
 * other walk nobody leaves anything, and the bag has its samples.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Vec3d, WorldSeed } from '@nickelm/wanderglobe/core';
import {
  coinWords,
  EMPTY_PACK,
  GOODS,
  goodWords,
  isGood,
  leaves,
  Lying,
  someGear,
  sureGear,
} from '../../game/finds';
import type { Finder, Left, Makers, Pack, SureId } from '../../game/finds';
import type { LogBook } from '../../game/hero';
import type { Item } from '../../game/items';
import type { Bag } from '../proving/bag';

/** After so long (s) one is told that something lies there. */
const TOLD = 2;

export interface FindsHost {
  readonly bag: Bag;
  readonly log: LogBook;
  /** Who finds it, now. */
  finder(): Finder;
  /** What gear is made from, or null while it is being fetched. */
  makers(): Makers | null;
  say(text: string): void;
  /** Something worth keeping was taken up. */
  worth(gear: readonly Item[]): void;
}

interface What {
  name: string;
  left: Left;
  gear: readonly { item: Item; sure?: SureId }[];
  /** Where it stands (planet-centered, m). */
  on: Vec3d;
  since: number;
}

export class HeroFinds {
  readonly lying: Lying<What>;
  private pack: Pack | null = null;
  private seed: WorldSeed = '';
  private hero = '';
  private readonly told = new Set<string>();

  constructor(
    private readonly host: FindsHost,
    radius: number,
  ) {
    this.lying = new Lying(radius);
    host.bag.counted = () => {
      const { goods = {}, coins = 0 } = this.pack ?? {};
      return [
        ...(coins ? [{ id: 'coins', name: coinWords(coins), sort: 'coins' as const }] : []),
        ...Object.entries(goods).flatMap(([id, n]) =>
          isGood(id) ? [{ id, name: goodWords(id, n), sort: GOODS[id].sort }] : [],
        ),
      ];
    };
  }

  /** The hero sets out in this world with what it carried. */
  begin(seed: WorldSeed, hero: string, pack: Pack = EMPTY_PACK): void {
    this.lying.clear();
    this.told.clear();
    [this.seed, this.hero, this.pack] = [seed, hero, pack];
    this.host.bag.hold(pack.items);
  }

  /** The walk is no hero's. */
  end(): void {
    this.lying.clear();
    this.pack = null;
    this.host.bag.hold(null);
  }

  /** What the hero carries now, for its record. */
  get carried(): Pack | undefined {
    return this.pack ? { ...this.pack, items: this.host.bag.items } : undefined;
  }

  private had(sure: SureId): boolean {
    return this.pack!.had.includes(`${this.seed}/${sure}`);
  }

  /** A foe fell, and it was the hero's. */
  fell(
    id: string,
    { name, kind, level }: { name: string; kind: string; level: number },
    on: Readonly<Vec3d>,
    time: number,
    sure?: SureId,
  ): void {
    if (!this.pack) return;
    const roll = this.pack.rolls;
    this.pack = { ...this.pack, rolls: roll + 1 };
    const stream = rng(this.seed, 'nornir-finds').fork(`${this.hero}/${roll}`);
    const left = leaves(kind, level, stream);
    const makers = this.host.makers();
    const finder = this.host.finder();
    const gear: { item: Item; sure?: SureId }[] = [];
    if (makers && sure && !this.had(sure)) {
      const item = sureGear(sure, level, stream.fork('sure'), finder, makers);
      if (item) gear.push({ item, sure });
    }
    if (makers && left.gear) {
      const item = someGear(level, stream.fork('some'), finder, makers);
      if (item) gear.push({ item });
    }
    if (!gear.length && !left.coins && !Object.keys(left.goods).length) return;
    this.lying.put(id, on, { name, left, gear, on: on.clone(), since: time }, time);
  }

  /** The hero is at `spot`; one that is dead takes nothing. */
  step(spot: Readonly<Vec3d>, time: number, dead: boolean): void {
    if (!this.pack || !this.lying.all.length || dead) return;
    for (const { what } of this.lying.take(spot, time)) this.take(what);
    for (const { id, what } of this.lying.all)
      if (time - what.since > TOLD && !this.told.has(id)) {
        this.told.add(id);
        this.host.say(`${what.name} left something where it fell.`);
      }
  }

  private take({ left, gear }: What): void {
    const pack = this.pack!;
    const goods = { ...pack.goods };
    const words: string[] = [];
    for (const [id, n] of Object.entries(left.goods)) {
      goods[id] = (goods[id] ?? 0) + n;
      if (isGood(id)) words.push(goodWords(id, n));
    }
    if (left.coins) words.push(coinWords(left.coins));
    const items: Item[] = [];
    const had = [...pack.had];
    for (const { item, sure } of gear) {
      // Two of those who surely leave it may have fallen before the first was taken up.
      if (sure && this.had(sure)) continue;
      if (sure) had.push(`${this.seed}/${sure}`);
      items.push(item);
      this.host.bag.add(item);
    }
    this.pack = { ...pack, goods, had, coins: pack.coins + left.coins };
    if (words.length) this.host.say(`You take up ${words.join(', ')}.`);
    for (const { name } of items) this.host.say(`You find a piece of gear: ${name}.`);
    this.host.log.took(
      left.coins,
      items.map((i) => i.name),
    );
    if (items.length) this.host.worth(items);
  }
}
