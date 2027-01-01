/**
 * The player in the rules, in a world that has no fights yet (WP-2.275): its class, its gear, its bars and
 * its bag, for its own frame and the main window's pages. Nothing here moves or strikes; the health it has
 * lost by falling is the walk's to say.
 */
import { armorWorn } from '../../game/classes';
import { arm, Combat } from '../../game/combat';
import type { Fighter } from '../../game/combat';
import { gearSwiftness, heldSpeeds, heldWeapons, partCatalog } from '../../game/items';
import type { Part } from '../../game/items';
import { currentCharacter, onCharacterChange, setCurrentCharacter } from '../character/current';
import type { Keeper } from '../interface/stores';
import { Bag } from '../proving/bag';
import { BarsStore } from '../proving/barsStore';
import { BarsView } from '../proving/barsView';
import type { BarsHost } from '../proving/barsView';
import { Deeds } from '../proving/deedView';
import { PLAIN_CLASS, PLAYER } from '../proving/fight';
import type { Trained } from '../proving/fight';
import { ClassStore } from '../proving/classStore';

export class WorldPlayer {
  readonly combat = new Combat({ seed: 1, attempt: 1, styles: 'lines' });
  readonly deeds: Deeds;
  readonly bars: BarsView;
  readonly bag = new Bag({ character: currentCharacter, change: setCurrentCharacter });
  private readonly kept: ClassStore;
  private of: Trained;
  private bare = false;

  constructor(host: BarsHost, keep: Keeper, say: (text: string) => void) {
    this.kept = new ClassStore(keep);
    this.of = this.kept.read() ?? PLAIN_CLASS;
    this.combat.add(this.combat.playerSpec());
    this.deeds = new Deeds(this.combat, PLAYER, { swap: () => undefined, refuse: say });
    this.bars = new BarsView(
      this.deeds,
      new BarsStore(keep),
      false,
      { act: () => undefined, say, tab: () => undefined },
      host,
    );
    this.arm();
    onCharacterChange(() => this.arm());
    void fetch(`${import.meta.env.BASE_URL}characters/manifest.json`)
      .then((r) => r.json())
      .then((m: { parts: readonly Part[] }) => this.bag.fill(partCatalog(m.parts)))
      .catch((e: unknown) => console.warn('An empty bag:', e));
  }

  get me(): Fighter {
    return this.combat.get(PLAYER);
  }

  get playerClass(): Trained {
    return this.of;
  }

  /** What the main window's pages read of a fight. */
  get fight() {
    const { combat, deeds, bare } = this;
    return {
      combat,
      playerClass: this.of,
      ready: 'gear' as const,
      follow: () => undefined,
      hud: { deeds, bare },
    };
  }

  train(of: Trained): void {
    this.of = of;
    this.kept.write(of);
    this.arm();
  }

  private arm(): void {
    const { appearance, equipment } = currentCharacter();
    const weapons = heldWeapons(equipment);
    const of = { ...this.of, people: appearance.people, geared: true };
    const { offHand, chest } = equipment.items;
    arm(
      this.combat,
      PLAYER,
      of,
      { weapons, shield: offHand?.type === 'shield', armor: armorWorn(of, chest?.armorWeight) },
      { speeds: heldSpeeds(equipment), gear: gearSwiftness(equipment) },
    );
    const { me } = this;
    me.mana = me.fullMana;
    this.deeds.other = of.class !== 'archer' ? null : weapons[0] === 'bow' ? 'Spear' : 'Bow';
    this.bare = weapons.length === 0;
    this.bars.take(of.class + (this.deeds.other === 'Bow' ? '.spear' : ''));
  }
}
