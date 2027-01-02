/**
 * What the eight pages of the main window say (P-084, WP-2.264), from the rules' own data: the class's
 * sheet and its lines, its styles and spells at every level, the character's gear, the group. Only the bag
 * holds samples, and says so. Nothing here draws.
 */
import type { Action, TabAction } from '../input/actions';
import type { MainHost } from '../interface/mainWindow';
import type { CardView, MoreView, SectionView } from '../interface/view';
import { bookOf, casts, has, itemDeed } from '../../game/bars';
import type { Chapter, Deed } from '../../game/bars';
import { peopleById } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import {
  CARES,
  callingOf,
  CLASSES,
  fightsLeft,
  LEVELS,
  LINE_STYLES,
  LINES,
  lineCost,
  lineStyles,
  pointsAt,
  ranksAt,
  spellLine,
  trainable,
  WEAPON_LINE,
} from '../../game/classes';
import type {
  Build,
  Care,
  ClassAbility,
  LineId,
  LineStyle,
  Spell,
  StyleLineId,
} from '../../game/classes';
import { allSpells, explainAttribute } from '../../game/combat';
import type { Fighter } from '../../game/combat';
import { heldWeapons, RARITY, SLOTS } from '../../game/items';
import type { Item } from '../../game/items';
import { ARMOR, blockChance, evadeChance, parryChance } from '../../game/rules';
import type { AttributeId } from '../../game/rules';
import type { Bag } from './bag';
import type { BarsView } from './barsView';
import { lookOf } from './deedLook';
import type { Deeds } from './deedView';
import type { Fight, Trained } from './fight';
import { PLAYER } from './fight';
import { signName, signsOn } from './icons';
import { itemFacts, itemLook, kindOf, SLOT_ICONS, SLOT_NAMES } from './itemLook';
import {
  armorSums,
  attributeSums,
  defenseSums,
  giftSums,
  healthSums,
  manaSums,
  swingSums,
} from './mainAccounts';
import { effectWords, spellLook } from './styleText';
import { swingWords } from './swingText';

/** A card with what there is to say and to do about it. */
interface Entry extends CardView {
  readonly more: Omit<MoreView, 'acts'> & {
    readonly acts: readonly (MoreView['acts'][number] & { do(): void })[];
  };
}
interface Page extends SectionView {
  readonly cards: readonly Entry[];
}

/** What the pages read of the fight, and change of it. */
export type FightOf = Pick<Fight, 'combat' | 'playerClass' | 'ready' | 'follow'> & {
  readonly hud: Pick<Fight['hud'], 'deeds' | 'bare'>;
};

export interface PagesOf {
  readonly fight: FightOf;
  readonly bag: Bag;
  character(): PlayerCharacter;
  /** The keys of the places where a deed stands. */
  keysOf(deed: Deed): string;
  /** Says why something was not done. */
  refuse(text: string): void;
  /** Makes the player's points go to another line. */
  train(of: Trained): void;
  /** Opens the editor of the group's script. */
  script(): void;
  /** Asks the input layer for an action, as a key would, and what its key is called. */
  ask(a: Action): void;
  keyOf(a: Action): string;
  /** Whether what an action switches is on; null where it switches nothing. */
  isOn(a: Action): boolean | null;
  /** The list of keys as they are now. */
  keys(): readonly SectionView[];
}

/** What the Game tab opens or does, each by its action. */
const SETTINGS: readonly (readonly [
  a: Action,
  icon: CardView['icon'],
  name: string,
  line: string,
  act: string,
])[] = [
  ['talk', 'talk', 'Messages', 'Which tab shows what, and in which color', 'Open'],
  ['quickbinds', 'keys', 'Quickbinds', 'Keys of your own for the quickbars', 'Open'],
  ['look', 'brush', 'Skin and size', 'The colors and the size of all this', 'Open'],
  [
    'sky',
    'sun',
    'Hour and weather',
    'A small window with time, date, weather and wind',
    'On or off',
  ],
  ['lockWindows', 'unlocked', 'Windows', 'Move them, and keep layouts', 'Move them'],
  ['fullScreen', 'screen', 'Full screen', 'The game alone on the screen', 'On or off'],
  [
    'fullOnEntering',
    'screen',
    'Full screen on entering',
    'The whole screen as soon as you press Play',
    'On or off',
  ],
  ['copyView', 'copy', 'Copy the view', 'Where you are, as a line to paste into a report', 'Copy'],
];

const big = (s: string): string => s[0].toUpperCase() + s.slice(1);
const percent = (x: number): string => `${Math.round(100 * x)}%`;

/** What stands for each sort of goods. */
const GOODS_ICONS = { hide: 'armor', meat: 'drop', trophy: 'horn', coins: 'ring' } as const;

/** What each role is called. */
const ROLES = { tank: 'Tank', damage: 'Damage', healer: 'Healer' } as const;

/** What each attribute does in our rules, by the original's. */
const ATTRIBUTES: Readonly<
  Record<AttributeId, readonly [icon: CardView['icon'], line: string, facts: readonly string[]]>
> = {
  strength: ['up', 'Harder blows', ['Raises the damage of blows struck with a hand']],
  constitution: ['heart', 'More health', ['Raises your health, more so at higher levels']],
  dexterity: [
    'hand',
    'Defense, bows, casting',
    [
      'Raises the chances to evade, parry and block',
      'Shortens the time to cast',
      'Raises the damage of a bow',
    ],
  ],
  quickness: ['quick', 'A faster swing', ['Shortens the time between blows', 'Helps to evade']],
  intelligence: ['book', 'Harder spells', ['Raises a caster’s damage and mana']],
  piety: ['rise', 'A healer’s spells', ['Raises a healer’s spells and mana']],
  empathy: ['sprig', 'For classes to come', ['No class of this realm uses it']],
  charisma: ['star', 'For classes to come', ['No class of this realm uses it']],
};

/** What of a class one neither presses nor casts, by the sheet's ids, and the parts whose rules are still to come. */
const PASSIVE: ReadonlySet<string> = new Set([
  'largeShield',
  'evasion',
  'advancedEvasion',
  'hardened',
  'stag',
  'hamn',
]);
const TO_COME: ReadonlySet<ClassAbility['part']> = new Set(['G', 'H', 'I', 'J', 'K'] as const);
/** The sheet's words for what is not a name yet. */
const named = (id: string): string => big(id.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`));

/** When a style can be struck, in words. */
export function openingWords({ opens }: LineStyle): string {
  if (typeof opens === 'object') {
    const [line] = opens.after.split('.') as [StyleLineId];
    return `After ${LINE_STYLES[line].find((s) => s.id === opens.after)?.name ?? 'another style'}`;
  }
  switch (opens) {
    case 'any':
      return 'At any time';
    case 'side':
      return 'From the side';
    case 'behind':
      return 'From behind';
    case 'front':
      return 'From the front';
    default:
      return `After you ${opens}`;
  }
}

/** What one has, or will have, and the level it comes at. */
interface Learned<T> {
  readonly at: number;
  readonly now: boolean;
  readonly what: T;
}

/**
 * All that `having` gives at one level or another: as it is now for what one has, and as it is at first
 * for what comes later.
 */
function learned<T extends { id: string }>(
  of: Build,
  having: (of: Build) => readonly T[],
): Learned<T>[] {
  const first = new Map<string, { at: number; what: T }>();
  for (let level = 1; level <= LEVELS.most; level++)
    for (const what of having({ ...of, level }))
      if (!first.has(what.id)) first.set(what.id, { at: level, what });
  const now = new Map(having(of).map((x) => [x.id, x]));
  return [...first.values()].map(({ at, what }) => ({
    at,
    now: now.has(what.id),
    what: now.get(what.id) ?? what,
  }));
}

export class MainPages {
  private last: readonly Page[] = [];
  private known = '';
  private styles: Learned<LineStyle>[] = [];
  private spells: Learned<Spell>[] = [];
  /** The lines of styles that go with what is in the hands. */
  private inHand: ReadonlySet<LineId> = new Set();
  /** The spells that a line alone gives a caster. */
  private readonly gives = new Map<LineId, readonly string[]>();

  constructor(private readonly host: PagesOf) {}

  private get me(): Fighter {
    return this.host.fight.combat.get(PLAYER);
  }

  private get deeds(): Deeds {
    return this.host.fight.hud.deeds;
  }

  private get of(): Build {
    const { fight, character } = this.host;
    return {
      ...fight.playerClass,
      people: character().appearance.people,
      geared: fight.ready !== 'none',
    };
  }

  /** Reckons what comes at which level, once for a class, its line and what is in its hands. */
  private learn(): void {
    const { of } = this;
    const { equipment } = this.host.character();
    const weapons = heldWeapons(equipment);
    const shield = equipment.items.offHand?.type === 'shield';
    const known = JSON.stringify([of, weapons, shield]);
    if (known === this.known) return;
    this.known = known;
    this.styles = learned(of, (b) =>
      STYLED.filter((l) => CLASSES[of.class].lines.includes(l)).flatMap((l) => lineStyles(b, l)),
    );
    this.inHand = new Set([
      ...weapons.slice(0, 1).flatMap((w) => WEAPON_LINE[w] ?? []),
      ...(weapons.length > 1 ? (['twoWeapons'] as const) : []),
      ...(shield ? (['shield'] as const) : []),
    ]);
    this.spells = learned(of, (b) => allSpells(b, weapons));
    this.gives.clear();
    const by = trainable(of.class).map((trains) => {
      const all = allSpells({ ...of, level: LEVELS.most, trains }, weapons);
      return [trains, all.map((s) => s.name)] as const;
    });
    for (const [line, names] of by)
      this.gives.set(
        line,
        names.filter((n) => !by.every(([, all]) => all.includes(n))),
      );
  }

  page(tab: TabAction): readonly SectionView[] {
    this.learn();
    const all: Readonly<Record<TabAction, () => Page[]>> = {
      tabCharacter: () => this.character(),
      tabInventory: () => this.inventory(),
      tabAbilities: () => this.abilities(),
      tabStyles: () => this.styled(),
      tabMagic: () => this.magic(),
      tabSpecialization: () => this.lines(),
      tabGroup: () => this.group(),
      tabGame: () => this.game(),
    };
    return (this.last = all[tab]());
  }

  private find(card: string): Entry | undefined {
    return this.last.flatMap((s) => s.cards).find((c) => c.id === card);
  }

  more(card: string): MoreView | null {
    return this.find(card)?.more ?? null;
  }

  does(card: string, act: string): void {
    this.find(card)
      ?.more.acts.find((a) => a.id === act)
      ?.do();
  }

  /** A card of what can go into a slot, from the words its slot says. */
  private card(
    deed: Deed,
    more: Partial<Entry> & { lead?: string; facts?: readonly string[] } = {},
  ): Entry {
    const { look } = this.deeds.view(deed, '');
    const { lead = '', facts = factsOf(look.title), ...rest } = more;
    return {
      ...lookOf(deed),
      id: deed,
      name: this.deeds.title(deed),
      line: facts.slice(0, 2).join(' · '),
      side: '',
      // What is not learned yet does nothing in a slot.
      button: rest.later ? null : deed,
      keys: this.host.keysOf(deed),
      more: { lead, facts: facts.map(asked), acts: [] },
      ...rest,
    };
  }

  // ---- The pages.

  private character(): Page[] {
    const { of, me } = this;
    const { combat } = this.host.fight;
    const { appearance } = this.host.character();
    const sheet = CLASSES[of.class];
    const people = peopleById(appearance.people)!;
    const plain = (
      id: string,
      icon: CardView['icon'],
      name: string,
      line: string,
      side: string,
      facts: readonly string[] = [],
      rest: Partial<Entry> = {},
    ): Entry => ({
      id,
      icon,
      tile: 'plain',
      aim: 'none',
      name,
      line,
      side,
      button: null,
      more: { lead: side, facts: [line, ...facts].filter(Boolean), acts: [] },
      ...rest,
    });
    const vital = (
      id: 'health' | 'endurance' | 'mana',
      icon: CardView['icon'],
      tile: CardView['tile'],
      name: string,
      has: number,
      most: number,
      pays = '',
      sums: MoreView['sums'] = [],
    ) => {
      const side = `${Math.round(has)} of ${Math.round(most)}`;
      return plain(id, icon, name, '', side, [], {
        tile,
        of: id,
        share: most > 0 ? has / most : 0,
        more: { lead: side, facts: [pays].filter(Boolean), sums, acts: [] },
      });
    };
    /** A plain card with its sums at the right. */
    const summed = (card: Entry, sums: MoreView['sums']): Entry => ({
      ...card,
      more: { ...card.more, facts: card.more.facts.filter((f) => f !== card.line), sums },
    });
    const { time } = combat;
    // A Healer is one by name already.
    const role = ROLES[sheet.role] === big(sheet.name.one) ? '' : ROLES[sheet.role];
    const words = swingWords(combat.explain(PLAYER), this.host.fight.hud.bare);
    const guard = combat.guardNow(me);
    const evade = evadeChance(guard);
    const parry = parryChance(guard);
    const block = blockChance(guard);
    const { armor } = guard;
    return [
      {
        name: appearance.name,
        cards: [
          plain('class', 'star', big(callingOf(of.class, of.level)), role, `Level ${of.level}`, [
            sheet.thing,
            `Grows by ${sheet.grows.join(', ')}`,
          ]),
          plain('people', 'person', people.name, '', ''),
        ],
      },
      {
        name: 'Health and strength',
        cards: [
          vital('health', 'heart', 'red', 'Health', me.health, me.full, '', healthSums(me, of)),
          vital(
            'endurance',
            'wind',
            'gold',
            'Endurance',
            me.vigor,
            combat.n.vigor.max,
            casts(me.spec.spells) ? '' : 'Pays for styles and shots',
          ),
          ...(me.fullMana
            ? [
                vital(
                  'mana',
                  'drop',
                  'blue',
                  'Mana',
                  me.mana,
                  me.fullMana,
                  'Pays for spells',
                  manaSums(me, of),
                ),
              ]
            : []),
        ],
      },
      {
        name: 'Attributes',
        cards: (Object.keys(ATTRIBUTES) as AttributeId[]).map((a) => {
          const [icon, line, facts] = ATTRIBUTES[a];
          const { total } = explainAttribute(me, of, a, time);
          const card = plain(`attribute:${a}`, icon, big(a), line, `${Math.round(total)}`, facts, {
            later: line === 'For classes to come',
          });
          return summed(card, attributeSums(combat, me, of, a));
        }),
      },
      ...this.lying(),
      {
        name: 'In a fight',
        note: 'against your own level, from the front',
        cards: [
          summed(
            plain('swing', 'sword', 'Your swing', big(words.made || 'bare hands'), words.swing),
            swingSums(combat, me),
          ),
          summed(
            plain(
              'evade',
              'swap',
              'Evade',
              guard.evadesAround ? 'From every side' : 'From the front',
              percent(evade),
            ),
            defenseSums(combat, me, 'evade'),
          ),
          summed(
            plain('parry', 'spear', 'Parry', 'From the front', percent(parry)),
            defenseSums(combat, me, 'parry'),
          ),
          summed(
            plain('block', 'shield', 'Block', 'From the front', percent(block)),
            defenseSums(combat, me, 'block'),
          ),
          ...(armor
            ? [
                summed(
                  plain(
                    'armor',
                    'armor',
                    'Armor',
                    big(armor.weight),
                    percent(ARMOR[armor.weight].absorbs),
                  ),
                  armorSums(combat, me),
                ),
              ]
            : []),
        ],
      },
    ];
  }

  /** What lies on the player now: what strengthens it, with what it adds, and all else by its sign. */
  private lying(): Page[] {
    const { me, of } = this;
    const { combat } = this.host.fight;
    const { time } = combat;
    const gifts = [...me.charmed.strengths.held.values()].map((h): Entry => {
      const { spell, by, until, felt } = h;
      const { view, line, why } = giftSums(me, of, h);
      const left = until - time;
      const side =
        h.does.holds !== undefined
          ? `Held by ${by === PLAYER ? 'you' : combat.get(by).name}`
          : left < Infinity
            ? left > 90
              ? `${Math.ceil(left / 60)} min`
              : `${Math.ceil(left)} s`
            : 'Until you fall';
      return {
        ...lookOf(`spell:${spell.id}`),
        aim: 'none',
        id: `on:${spell.id}`,
        name: spell.name,
        line,
        side,
        button: null,
        later: !felt,
        more: { lead: side, facts: [why].filter(Boolean), sums: [view], acts: [] },
      };
    });
    const signs = signsOn(me, time)
      .filter(({ id }) => id !== 'strong' && id !== 'haste')
      .map(({ id, text }): Entry => ({
        id: `on:sign.${id}`,
        icon: `sign.${id}`,
        tile: 'plain',
        aim: 'none',
        name: big(signName(id)),
        line: '',
        side: text,
        button: null,
        more: { lead: text, facts: [], acts: [] },
      }));
    const cards = [...signs, ...gifts];
    return cards.length ? [{ name: 'On you now', folds: 'open', cards }] : [];
  }

  private inventory(): Page[] {
    const { bag, character, refuse } = this.host;
    const { items } = character().equipment;
    const counted = bag.counted();
    const act = (id: string, name: string, does: () => string | null) => ({
      id,
      name,
      do: () => {
        const no = does();
        if (no) refuse(no);
      },
    });
    const card = (item: Item, where: string, id: string, acts: Entry['more']['acts']): Entry => {
      const deed = itemDeed(item.id);
      const { label } = RARITY[item.rarity];
      return {
        ...itemLook(item),
        id,
        name: item.name,
        line: [where, big(kindOf(item))].filter(Boolean).join(' · '),
        side: label,
        button: deed,
        keys: this.host.keysOf(deed),
        more: { lead: big(kindOf(item)), facts: [label, ...itemFacts(item)], acts },
      };
    };
    return [
      {
        name: 'Worn',
        cards: SLOTS.map((slot): Entry => {
          const item = items[slot];
          if (item)
            return card(item, SLOT_NAMES[slot], `worn:${slot}`, [
              act('off', 'Take off', () => bag.takeOff(item.id)),
            ]);
          return {
            id: `worn:${slot}`,
            icon: SLOT_ICONS[slot],
            tile: 'plain',
            aim: 'none',
            name: SLOT_NAMES[slot],
            line: 'Nothing',
            side: '',
            button: null,
            later: true,
            more: { lead: 'Nothing', facts: [], acts: [] },
          };
        }),
      },
      {
        name: 'Bag',
        sample: bag.isSample,
        cards: bag.items.map((item) =>
          card(item, '', `bag:${item.id}`, [
            act('on', item.slot === 'mainHand' ? 'Take in hand' : 'Put on', () =>
              bag.wear(item.id),
            ),
            ...(fightsLeft(this.host.fight.playerClass.class, item.type)
              ? [act('left', 'In the left hand', () => bag.wear(item.id, 'offHand'))]
              : []),
          ]),
        ),
      },
      ...(counted.length
        ? [
            {
              name: 'Goods and coins',
              cards: counted.map(({ id, name, sort }): Entry => ({
                id: `goods:${id}`,
                icon: GOODS_ICONS[sort],
                tile: 'plain',
                aim: 'none',
                name: big(name),
                line: '',
                side: '',
                button: null,
                more: { lead: big(name), facts: [], acts: [] },
              })),
            },
          ]
        : []),
    ];
  }

  /** The book of all one can do, with what one will be able to at a later level. */
  private book(): Chapter[] {
    const { having } = this.deeds;
    const spec = {
      ...having.spec,
      spells: this.spells.map((s) => s.what),
      styles: this.styles.filter((s) => this.inHand.has(s.what.line)).map((s) => s.what),
    };
    return bookOf({ ...having, spec });
  }

  private abilities(): Page[] {
    const { class: id, level } = this.of;
    const [always] = this.book();
    const ranks = ranksAt(this.of);
    const ability = (a: ClassAbility): Entry => {
      const [from] = a.at;
      const comes = TO_COME.has(a.part);
      const has = !comes && (a.line ? (ranks[a.line] ?? 0) : level) >= from;
      const by = a.line ? LINES[a.line].name : 'Level';
      return {
        id: `ability-of:${a.id}`,
        icon: ICON_OF[a.id] ?? 'star',
        tile: 'plain',
        aim: 'none',
        name: named(a.id),
        line: a.text,
        side: comes ? 'To come' : `${by} ${from}`,
        button: null,
        later: !has,
        more: {
          lead: comes ? 'To come' : 'Passive',
          facts: [a.text, ...(a.at.length > 1 ? [`${by} ${a.at.join(', ')}`] : [])],
          acts: [],
        },
      };
    };
    const { abilities } = CLASSES[id];
    return [
      {
        name: 'Always at hand',
        cards: always.deeds.map((d) =>
          this.card(d, d === 'target' ? { facts: ['The next enemy'] } : {}),
        ),
      },
      {
        name: `Of a ${CLASSES[id].name.one}`,
        cards: abilities.filter((a) => PASSIVE.has(a.id)).map(ability),
      },
      { name: 'To come', cards: abilities.filter((a) => TO_COME.has(a.part)).map(ability) },
    ].filter((s) => s.cards.length > 0);
  }

  /** The class's lines of blows, each to open and close: those of what is in the hands stand open. */
  private styled(): Page[] {
    const { styles, spells, of, inHand } = this;
    const ranks = ranksAt(of);
    const mine = CLASSES[of.class].lines.filter((l) => LINES[l].kind === 'styles' || l === 'parry');
    if (!mine.length) return [{ name: 'No styles', note: 'your blows are spells', cards: [] }];
    const [, book] = this.book();
    const slots = (book?.deeds ?? []).filter(
      (d) => d.startsWith('slot:') && has(this.deeds.having, d),
    );
    const shots = spells.filter((s) => s.what.shot);
    const line = (l: LineId): Page => {
      const { name } = LINES[l];
      const own = styles.filter((s) => s.what.line === l);
      const held = inHand.has(l);
      const open = { folds: held ? ('open' as const) : ('closed' as const) };
      if (l === 'parry')
        return {
          name,
          folds: 'closed',
          note: 'no styles',
          cards: [this.parrying(ranks.parry ?? 0)],
        };
      if (l === 'bow')
        return { name, ...open, note: 'shots', cards: shots.map((s) => this.spell(s)) };
      if (!own.length) return { name, folds: 'closed', note: 'to come', cards: [] };
      const learned = own.filter((s) => s.now).length;
      const count = `${learned} of ${own.length}`;
      return {
        name,
        ...open,
        note: held ? count : `${count}, not in hand`,
        cards: own.map((s) => this.style(s)),
      };
    };
    const first = (l: LineId) => (inHand.has(l) ? 0 : l === 'parry' ? 2 : 1);
    return [
      ...(slots.length && styles.some((s) => s.now && inHand.has(s.what.line))
        ? [
            {
              name: 'The best one now',
              cards: slots.map((d) => this.card(d, { facts: [WHEN[d] ?? ''] })),
            },
          ]
        : []),
      ...[...mine].sort((a, b) => first(a) - first(b)).map(line),
    ];
  }

  private parrying(rank: number): Entry {
    const { combat } = this.host.fight;
    const side = `Rank ${rank}`;
    return {
      id: 'parrying',
      icon: LINE_ICONS.parry!,
      tile: 'plain',
      aim: 'none',
      name: 'Parry',
      line: 'Wards off blows from the front',
      side,
      button: null,
      later: rank === 0,
      more: {
        lead: side,
        facts: ['Works by itself with a weapon in hand'],
        sums: defenseSums(combat, this.me, 'parry'),
        acts: [],
      },
    };
  }

  private style({ at, now, what }: Learned<LineStyle>): Entry {
    const deed: Deed = `style:${what.id}`;
    const opens = openingWords(what);
    const does = effectWords(what);
    const held = this.inHand.has(what.line);
    const facts =
      now && held
        ? factsOf(this.deeds.view(deed, '').look.title)
        : [...(does ? [big(does)] : []), ...(held ? [] : [NOT_IN_HAND])];
    return this.card(deed, {
      name: what.name,
      line: [opens, does].filter(Boolean).join(' · '),
      side: `Level ${at}`,
      later: !now,
      lead: `${LINES[what.line].name} ${what.rank}`,
      facts: [opens, ...facts.filter((f) => f !== 'not open')],
    });
  }

  private spell({ at, now, what }: Learned<Spell>): Entry {
    const { combat } = this.host.fight;
    const facts = factsOf(spellLook(combat, PLAYER, what, '').title);
    return this.card(`spell:${what.id}`, {
      name: what.name,
      line: facts.slice(0, 2).join(' · '),
      side: `Level ${at}`,
      later: !now,
      lead: now ? '' : `Comes at level ${at}`,
      facts,
    });
  }

  /** The spells by the line that gives them; the level's own, and what chooses for itself, come first. */
  private magic(): Page[] {
    const { of } = this;
    const spells = this.spells.filter((s) => !s.what.shot);
    const { name, lines } = CLASSES[of.class];
    if (!spells.length)
      return [{ name: 'No magic', note: `${name.many} cast no spells`, cards: [] }];
    const chooses = this.book()
      .filter((c) => c.name !== 'Always' && c.name !== 'Styles')
      .flatMap((c) => c.deeds.filter((d) => !d.startsWith('spell:')));
    const by = new Map<LineId | null, Learned<Spell>[]>();
    for (const s of spells) {
      const line = spellLine(s.now ? of : { ...of, level: s.at }, s.what.id);
      by.set(line, [...(by.get(line) ?? []), s]);
    }
    const ranks = ranksAt(of);
    const section = (name: string, own: Learned<Spell>[], none: string): Page => {
      const learned = own.filter((s) => s.now).length;
      return {
        name,
        folds: learned ? 'open' : 'closed',
        note: own.length ? `${learned} of ${own.length}` : none,
        cards: own.map((s) => this.spell(s)),
      };
    };
    return [
      ...(chooses.length
        ? [{ name: 'The best one now', cards: chooses.map((d) => this.card(d)) }]
        : []),
      ...(by.has(null) ? [section('By level', by.get(null)!, '')] : []),
      ...lines
        .filter((l) => LINES[l].kind === 'spells')
        .map((l) => section(LINES[l].name, by.get(l) ?? [], ranks[l] ? 'to come' : 'untrained')),
    ];
  }

  private lines(): Page[] {
    const { of } = this;
    const { lines, points } = CLASSES[of.class];
    const ranks = ranksAt(of);
    const chosen = trainable(of.class);
    const spent = lines.reduce((sum, l) => sum + lineCost(ranks[l] ?? 0), 0);
    return [
      {
        name: 'Lines',
        note: `${spent} of ${pointsAt(of.level, points)} points spent`,
        cards: lines.map((l) => this.line(l, ranks[l] ?? 0, chosen.includes(l))),
      },
    ];
  }

  private line(id: LineId, rank: number, choice: boolean): Entry {
    const { name, kind } = LINES[id];
    const { of } = this;
    const styles = LINE_STYLES[id as StyleLineId] ?? [];
    const gives = {
      styles: 'Styles',
      spells: 'Spells',
      skill: 'Skill',
    };
    return {
      id: `line:${id}`,
      icon: LINE_ICONS[id] ?? (kind === 'spells' ? 'book' : 'star'),
      tile: kind === 'spells' ? 'blue' : 'plain',
      aim: 'none',
      name,
      line: gives[kind],
      side: rank ? `Rank ${rank}` : 'Untrained',
      button: null,
      share: rank / LEVELS.most,
      later: rank === 0,
      more: {
        lead: rank ? `Rank ${rank} of ${LEVELS.most}` : 'Untrained',
        facts: [
          gives[kind],
          ...(rank ? [`Cost ${lineCost(rank)} points`] : []),
          ...(rank < of.level ? [`The next rank costs ${rank + 1}`] : []),
          // D-1244: a rank in one weapon counts for all until a player spends the points.
          ...(!rank && WEAPONS_OF.has(id) ? ['For now your best weapon’s rank counts for it'] : []),
          ...styles.map((s) => `${s.rank}: ${s.name}`),
          ...(this.gives.get(id) ?? []),
        ],
        acts: choice
          ? [
              {
                id: 'train',
                name: 'Train this line',
                on: of.trains === id,
                do: () => this.host.train({ ...this.host.fight.playerClass, trains: id }),
              },
            ]
          : [],
      },
    };
  }

  private game(): Page[] {
    const { ask, isOn, keyOf, keys } = this.host;
    return [
      {
        name: 'Settings',
        cards: SETTINGS.map(([a, icon, name, line, act]): Entry => {
          const on = isOn(a);
          return {
            id: `game:${a}`,
            icon,
            tile: 'plain',
            aim: 'none',
            name,
            line,
            side: on === null ? '' : on ? 'On' : 'Off',
            button: null,
            keys: keyOf(a),
            more: {
              lead: line,
              facts: [],
              acts: [
                {
                  id: 'do',
                  name: on === null ? act : on ? 'Turn off' : 'Turn on',
                  do: () => ask(a),
                },
              ],
            },
          };
        }),
      },
      ...(keys() as Page[]),
    ];
  }

  private group(): Page[] {
    const { fight, script } = this.host;
    const { deeds } = this;
    const { group } = deeds;
    const all = group?.all ?? [this.me];
    const assist = group?.assist?.id;
    const cares = CARES.filter((c) => this.me.spec.cares?.[c]);
    const member = (f: Fighter): Entry => {
      const of = f.spec.class ? CLASSES[f.spec.class] : null;
      const { role = 'damage' } = of ?? {};
      const own = f.id === PLAYER;
      const care = (c: Care) => ({
        id: c,
        name: big(c),
        on: this.me.cares[c] === f.id,
        do: () => deeds.act(`care:${c}`, f.id),
      });
      const kind = own ? this.of.level : f.spec.level;
      return {
        id: `member:${f.id}`,
        icon: ({ tank: 'shield', healer: 'cross', damage: 'sword' } as const)[role],
        tile: ({ tank: 'gold', healer: 'green', damage: 'red' } as const)[role],
        aim: own ? 'self' : 'friend',
        name: own ? this.host.character().appearance.name : f.name,
        line: [of ? big(of.name.one) : '', ROLES[role], assist === f.id ? 'main assist' : '']
          .filter(Boolean)
          .join(' · '),
        side: kind ? `Level ${kind}` : '',
        button: null,
        of: 'health',
        share: f.health / f.full,
        more: {
          lead: of ? big(of.name.one) : '',
          facts: [`Health ${percent(f.health / f.full)}`, ...(of ? [of.thing] : [])],
          acts: [
            {
              id: 'target',
              name: 'Friendly target',
              on: deeds.chosen === f.id,
              do: () => deeds.choose(f.id),
            },
            ...(own
              ? []
              : [
                  {
                    id: 'lead',
                    name: 'Main assist',
                    on: group?.chosen === f.id,
                    do: () => fight.follow(f.id),
                  },
                  ...cares.map(care),
                ]),
          ],
        },
      };
    };
    const plan = group?.plan.name;
    return [
      {
        name: all.length > 1 ? 'Your group' : 'You are alone',
        note: `${all.length} of 8`,
        cards: all.map(member),
      },
      {
        name: 'How it fights',
        cards: [
          {
            id: 'script',
            icon: 'branch',
            tile: 'plain',
            aim: 'none',
            name: 'Script',
            line: plan ?? '',
            side: '',
            button: null,
            more: {
              lead: plan ?? '',
              facts: [],
              acts: [{ id: 'edit', name: 'Edit the script', do: script }],
            },
          },
        ],
      },
    ];
  }
}

/** What the main window asks of its host: the pages, and the bars that are filled in it. */
export function mainHost(
  pages: MainPages,
  { deeds, bars }: { deeds: Deeds; bars: BarsView },
  /** What was said a moment ago. */
  news: () => string,
  /** Something was changed: it shows at once. */
  changed: () => void,
): MainHost {
  return {
    page: (tab) => pages.page(tab),
    more: (_, card) => pages.more(card),
    does: (_, card, act) => {
      pages.does(card, act);
      changed();
    },
    take: (e, deed) => bars.pick(e, deed as Deed),
    get held() {
      const { held } = bars;
      return held && { name: deeds.title(held.deed), placed: held.from !== null };
    },
    letGo: () => bars.letGo(),
    clearHeld: () => bars.placeHeld(null),
    startOver: () => bars.startOver(),
    get news() {
      return news();
    },
    opened: (on) => (bars.editing = on),
  };
}

/** The facts of a title: all after its name. */
const factsOf = (title: string): string[] => {
  const at = title.indexOf(': ');
  return at < 0
    ? []
    : title
        .slice(at + 2)
        .split(' · ')
        .map(big);
};

/** A bare figure of a spell's says what it is where there is room for it. */
const asked = (fact: string): string =>
  /^[\d.]+ s$/.test(fact) ? `${fact} to cast` : /^\d+ m$/.test(fact) ? `Reaches ${fact}` : fact;

/** Said of a style whose weapon is not in the hands. */
export const NOT_IN_HAND = 'Not with what you hold now';
/** Every line that has styles. */
const STYLED = Object.keys(LINE_STYLES) as StyleLineId[];

/** What each of the four buttons waits for. */
const WHEN: Readonly<Partial<Record<Deed, string>>> = {
  'slot:plain': 'A style that needs no opening',
  'slot:place': 'From behind, the side or the front',
  'slot:answer': 'After you evade, parry or block',
  'slot:follow': 'The next style of a chain',
};
const ICON_OF: Readonly<Record<string, CardView['icon']>> = {
  largeShield: 'shield',
  evasion: 'swap',
  advancedEvasion: 'swap',
  hardened: 'armor',
  stag: 'horn',
  hamn: 'flame',
};
const WEAPONS_OF: ReadonlySet<LineId> = new Set(['sword', 'axe', 'hammer', 'spear'] as const);
const LINE_ICONS: Readonly<Partial<Record<LineId, CardView['icon']>>> = {
  sword: 'sword',
  axe: 'axe',
  hammer: 'mace',
  spear: 'spear',
  shield: 'shield',
  twoWeapons: 'swap',
  bow: 'bow',
  parry: 'spear',
  stealth: 'eye',
  poison: 'flask',
  hiddenStrike: 'dagger',
  healing: 'cross',
  strengthening: 'up',
};
