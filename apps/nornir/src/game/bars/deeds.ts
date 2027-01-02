/**
 * What a fighter can do (WP-2.244): all of it by kind, for the book, and what stands on a new
 * character's bars. The first place is for coming at the enemy (D-1512), the next four are the styles'
 * or the spells', and the third bar begins with _Second wind_ and the ways to move by oneself.
 */
import { CARES, placed, placedSecond, tending } from '../classes';
import type { Spell } from '../classes';
import { CHARM_SLOTS, charmSlotOf, STYLE_SLOTS } from '../combat';
import type { FighterSpec } from '../combat';
import { BAR_PLACES, itemOf } from './bars';
import type { Deed, Homes } from './bars';

export interface Having {
  spec: Pick<FighterSpec, 'spells' | 'styles' | 'cares' | 'surge' | 'quickCast' | 'breaksFree'>;
  /** Whether the styles are the lines' (`Combat.styles`), and whether there is another weapon to take. */
  lines: boolean;
  swap: boolean;
  /** The ids of the items one carries, worn or in the bag. */
  items?: readonly string[];
}

const spell = (s: Spell): Deed => `spell:${s.id}`;
/** Whoever has a bar of spells has no styles. */
export const casts = (spells?: readonly Spell[]): boolean => placed(spells).some(Boolean);
const strengthens = (s: Spell): boolean => s.does?.kind === 'strengthen';

/** The charms that choose for themselves; a healer has its chant in `rally` instead. */
const charmsOf = ({ spells = [] }: Having['spec']) =>
  tending(spells) ? [] : CHARM_SLOTS.filter((c) => spells.some((s) => charmSlotOf(s) === c));
const rallies = ({ spells = [] }: Having['spec']): boolean =>
  tending(spells) && spells.some((s) => s.id === 'groupHaste' || s.id === 'travel');
const buffs = ({ spells = [] }: Having['spec']): boolean =>
  spells.some((s) => strengthens(s) && s.id !== 'groupHaste');
const caresOf = ({ cares }: Having['spec']) => CARES.filter((c) => cares?.[c]);

/** What stands on the bars from the start, and where. */
export function homesOf({ spec, lines, swap }: Having): Homes {
  const { spells } = spec;
  const second = (i: number) => BAR_PLACES + i;
  const third = (i: number) => 2 * BAR_PLACES + i;
  const all: [Deed, number][] = [['engage', 0]];
  placed(spells).forEach((s, i) => s && all.push([spell(s), i + 1]));
  if (!casts(spells))
    if (lines) STYLE_SLOTS.forEach((s, i) => all.push([`slot:${s}`, i + 1]));
    else all.push(['ability:strike', 1], ['ability:hamstring', 2]);
  all.push(
    ['ability:secondWind', third(0)],
    ['face', third(1)],
    ['stick', third(2)],
    ['follow', third(3)],
    ['sprint', third(4)],
    ['attack', third(5)],
  );
  if (swap) all.push(['swap', 5]);
  for (const c of charmsOf(spec)) all.push([`charm:${c}`, 5 + CHARM_SLOTS.indexOf(c)]);
  for (const c of caresOf(spec)) all.push([`care:${c}`, 5 + CARES.indexOf(c)]);
  if (spec.surge) all.push(['surge', 8]);
  if (buffs(spec)) all.push(['buffs', 9]);
  placedSecond(spells).forEach((s, i) => s && all.push([spell(s), second(i)]));
  if (rallies(spec)) all.push(['rally', second(7)]);
  if (spec.breaksFree) all.push(['free', second(9)]);
  // After three spells; a Runemaster has a fourth there, and _Quick Cast_ where it has nothing.
  if (spec.quickCast) {
    const taken = new Set(all.map(([, at]) => at));
    all.push(['quick', [4, 8, second(8)].find((at) => !taken.has(at))!]);
  }
  return all;
}

/** A heading of the book, and what is under it. */
export interface Chapter {
  name: string;
  deeds: Deed[];
}

/** All that one can do, by kind; no chapter is empty and nothing stands in two. */
export function bookOf({ spec, lines, swap }: Having): Chapter[] {
  const { spells = [], styles = [] } = spec;
  const some = (is: (s: Spell) => boolean) => spells.filter(is).map(spell);
  const strikes = (s: Spell) => !!(s.damage || s.shot);
  const heals = (s: Spell) => !!(s.heals || s.raises);
  const charm = (s: Spell) => charmSlotOf(s) !== null;
  const chapters: Chapter[] = [
    {
      name: 'Always',
      deeds: [
        'ability:secondWind',
        'sprint',
        ...(spec.quickCast ? (['quick'] as const) : []),
        ...(spec.surge ? (['surge'] as const) : []),
        ...(spec.breaksFree ? (['free'] as const) : []),
        ...caresOf(spec).map((c): Deed => `care:${c}`),
        ...(swap ? (['swap'] as const) : []),
        'attack',
        'engage',
        'stick',
        'face',
        'follow',
        'target',
      ],
    },
    {
      name: 'Styles',
      deeds: casts(spells)
        ? []
        : lines
          ? [
              ...STYLE_SLOTS.map((s): Deed => `slot:${s}`),
              ...styles.map((s): Deed => `style:${s.id}`),
            ]
          : ['ability:strike', 'ability:hamstring'],
    },
    { name: spells.some((s) => s.shot) ? 'Shots' : 'Strikes', deeds: some(strikes) },
    { name: 'Heals', deeds: some((s) => heals(s) && !strikes(s)) },
    {
      name: 'Charms',
      deeds: [
        ...charmsOf(spec).map((c): Deed => `charm:${c}`),
        ...(rallies(spec) ? (['rally'] as const) : []),
        ...some((s) => charm(s) && !strikes(s) && !heals(s)),
      ],
    },
    {
      name: 'Holds and ills',
      deeds: some((s) => !!s.does && !charm(s) && !strengthens(s) && !strikes(s) && !heals(s)),
    },
    {
      name: 'Buffs',
      deeds: [...(buffs(spec) ? (['buffs'] as const) : []), ...some(strengthens)],
    },
  ];
  return chapters.filter((c) => c.deeds.length > 0);
}

/** Whether one can do it as one is now: a class, a level or a weapon may have taken it away. */
export function has(having: Having, deed: Deed): boolean {
  const item = itemOf(deed);
  return item === null
    ? bookOf(having).some((c) => c.deeds.includes(deed))
    : having.items?.includes(item) === true;
}
