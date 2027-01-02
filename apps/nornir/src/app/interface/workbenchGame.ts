/**
 * What the workbench has of the game (P-084, WP-2.264): a Healer of level 50 with five friends, headless, its
 * bars, and the pages of the main window, all by the rules. Nothing moves, and nobody fights.
 */
import type { Company } from '../../game/group';
import { TANK_AND_ASSIST } from '../../game/group';
import { homesOf, learn, NO_BARS } from '../../game/bars';
import type { Deed } from '../../game/bars';
import { armorWorn } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import { arm, Combat } from '../../game/combat';
import { partCatalog } from '../../game/items';
import type { Part } from '../../game/items';
import type { WeaponTypeId } from '../../game/rules';
import { currentCharacter, setCurrentCharacter } from '../character/current';
import { Bag } from '../proving/bag';
import { BarsStore } from '../proving/barsStore';
import { BarsView } from '../proving/barsView';
import type { BarsHost } from '../proving/barsView';
import { Deeds } from '../proving/deedView';
import { MainPages } from '../proving/mainPages';
import type { PagesOf } from '../proving/mainPages';
import type { Trained } from '../proving/fight';
import type { Keeper } from './stores';

const PLAYER = 'player';
const FRIENDS: readonly (readonly [name: string, of: ClassId, holds: WeaponTypeId])[] = [
  ['Ketil', 'tank', 'sword'],
  ['Ragna', 'shaman', 'mace'],
  ['Orm', 'lightTank', 'axe'],
  ['Åsa', 'mage', 'staff'],
  ['Leif', 'archer', 'bow'],
];
const HOLDS: Readonly<Partial<Record<ClassId, WeaponTypeId>>> = {
  priest: 'mace',
  shaman: 'mace',
  mage: 'staff',
  summoner: 'staff',
  archer: 'bow',
};

export function workbenchGame(
  host: BarsHost,
  keep: Keeper,
  of: Trained,
  /** What stands on the bars at first. */
  first: readonly (Deed | null)[],
  keysOf: (deed: Deed) => string,
  tell: { act(deed: string): void; say(text: string): void } & Pick<
    PagesOf,
    'ask' | 'isOn' | 'keyOf' | 'keys'
  >,
) {
  const combat = new Combat({ seed: 1983, attempt: 1, styles: 'lines' });
  const make = (id: string, name: string, one: Trained, weapon: WeaponTypeId) => {
    combat.add(combat.playerSpec(id, name));
    const built = { ...one, people: 'human', geared: true };
    const shield = one.class === 'tank' || one.class === 'priest';
    arm(combat, id, built, { weapons: [weapon], shield, armor: armorWorn(built) });
    return combat.get(id);
  };
  const me = make(PLAYER, 'You', of, HOLDS[of.class] ?? 'sword');
  me.mana = me.fullMana;
  const friends = FRIENDS.map(([name, id, holds]) =>
    make(name, name, { class: id, level: 50 }, holds),
  );
  friends[1].health *= 0.71;
  friends[2].health *= 0.33;
  const group = {
    all: [me, ...friends],
    members: friends.map((fighter) => ({ id: fighter.id, fighter })),
    chosen: null as string | null,
    get assist() {
      return friends.find((f) => f.id === this.chosen) ?? friends[0];
    },
    byWeakness: () => friends,
    has: (id: string) => friends.some((f) => f.id === id),
    plan: TANK_AND_ASSIST,
  };
  const deeds = new Deeds(combat, PLAYER, { swap: () => undefined, refuse: tell.say });
  deeds.group = group as unknown as Company;
  const store = new BarsStore(keep);
  if (first.length && !store.get(of.class)) {
    const { seen } = learn(NO_BARS, homesOf(deeds.having)).bars;
    store.set(of.class, { places: NO_BARS.places.map((_, at) => first[at] ?? null), seen });
  }
  const bars = new BarsView(deeds, store, false, { ...tell, tab: () => undefined }, host);
  bars.take(of.class);
  const bag = (deeds.bag = new Bag({ character: currentCharacter, change: setCurrentCharacter }));
  void fetch(`${import.meta.env.BASE_URL}characters/manifest.json`)
    .then((r) => r.json())
    .then((m: { parts: readonly Part[] }) => bag.fill(partCatalog(m.parts)))
    .catch((e: unknown) => console.warn('An empty bag:', e));
  const pages = new MainPages({
    fight: {
      combat,
      playerClass: of,
      ready: 'full',
      follow: (id) => (group.chosen = group.chosen === id ? null : id),
      hud: { deeds, bare: false },
    },
    bag,
    character: currentCharacter,
    keysOf,
    refuse: tell.say,
    train: () => undefined,
    script: () => undefined,
    ask: tell.ask,
    keyOf: tell.keyOf,
    isOn: tell.isOn,
    keys: tell.keys,
  });
  return { bars, deeds, pages, combat };
}
