/**
 * The sums of the main window (WP-2.291a): where a number comes from, part by part, and what ten points
 * more would do. Words only; the figures are the rules' (`combat/account.ts`, `explainDefense`,
 * `explainSwing`).
 */
import { build, CLASSES, dexterityFactor, healthAt } from '../../game/classes';
import type { Build, Gifts } from '../../game/classes';
import { castsBy, explainAttribute, explainHealth, explainMana } from '../../game/combat';
import type { Account, Combat, Fighter, Held, Part } from '../../game/combat';
import {
  ARMOR,
  armorFactor,
  attributeFactor,
  attributeFor,
  explainDefense,
  meanBlow,
  quicknessFactor,
  RULES,
  WEAPONS,
  weaponDamage,
} from '../../game/rules';
import type { AttributeId, Attributes, SwingMade } from '../../game/rules';
import type { AccountView } from '../interface/view';

type Row = AccountView['rows'][number];
/** The points whose worth is told. */
const MORE = 10;

const percent = (x: number, digits = 0): string => `${(100 * x).toFixed(digits)}%`;
/** With its sign, and a true minus. */
const signed = (x: number, text: (x: number) => string): string =>
  `${x < 0 ? '−' : '+'}${text(Math.abs(x))}`;
const whole = (x: number): string => `${Math.round(x)}`;
const share = (x: number): string => signed(x, (y) => percent(y, y < 0.2 ? 1 : 0));
const seconds = (x: number): string => signed(x, (y) => `${y.toFixed(2)} s`);

const FROM: Readonly<Record<Exclude<Part['from'], 'spell'>, string>> = {
  people: 'Your people',
  given: 'Your own points',
  level: 'Your level',
  gear: 'Your gear',
  curse: 'A curse',
  disease: 'Disease',
  shape: 'Your shape',
  least: 'Never under 0',
};
const partName = ({ from, held }: Part): string =>
  from === 'spell' ? held!.spell.name : FROM[from];

/** The parts of a sum: the first as it is, the others as what they add. */
const sumOf = (name: string, { parts, total }: Account): AccountView => ({
  name,
  total: whole(total),
  rows: parts.map((p, i) => ({
    name: partName(p),
    value: i === 0 ? whole(p.adds) : signed(p.adds, whole),
  })),
});

/** How much of a point of an attribute the weapon in hand goes by. */
const weighs = ({ weapons }: SwingMade, id: AttributeId): number =>
  weapons.reduce(
    (s, w) => s + ((WEAPONS[w].by as Partial<Attributes>)[id] ?? 0) / weapons.length,
    0,
  );

/** The attributes as they are now, curses and spells on one counted. */
function attributesNow(c: Combat, f: Fighter, of: Build): Attributes {
  const { attributes } = build(of);
  const ids = Object.keys(attributes) as AttributeId[];
  return Object.fromEntries(
    ids.map((id) => [id, explainAttribute(f, of, id, c.time).total]),
  ) as unknown as Attributes;
}

/** An attribute: its points, what they do now, and what ten more would. */
export function attributeSums(c: Combat, f: Fighter, of: Build, id: AttributeId): AccountView[] {
  const now = attributesNow(c, f, of);
  const points = now[id];
  const does: Row[] = [];
  const more: Row[] = [];
  /** What something is with `p` points, against none and against now. */
  const tell = (name: string, at: (p: number) => number, text: (x: number) => string, none = 0) => {
    does.push({ name, value: text(at(points) - at(none)) });
    const gains = at(points + MORE) - at(points);
    more.push({ name, value: Math.abs(gains) < 1e-9 ? 'nothing' : text(gains) });
  };
  const made = f.spec.swing?.made;
  const part = made ? weighs(made, id) : 0;
  if (made && part > 0) {
    const all = attributeFor(made.weapons, now);
    // Against the blow of one with none of it, and for ten more against the blow as it is.
    const blow = (p: number) => attributeFactor(all + part * (p - points));
    does.push({ name: 'Damage of your blows', value: share(blow(points) / blow(0) - 1) });
    more.push({
      name: 'Damage of your blows',
      value: share(blow(points + MORE) / blow(points) - 1),
    });
  }
  if (id === castsBy(of)) {
    const spell = (p: number) => attributeFactor(p);
    does.push({ name: 'Damage of your spells', value: share(spell(points) / spell(0) - 1) });
    more.push({
      name: 'Damage of your spells',
      value: share(spell(points + MORE) / spell(points) - 1),
    });
    more.push({ name: 'Mana', value: signed(MORE, whole) });
  }
  if (id === 'quickness' && made) {
    const { interval } = f.spec.swing!;
    const first = interval / quicknessFactor(made.attributes.quickness);
    tell(
      'Time of a swing',
      (p) => first * quicknessFactor(p),
      seconds,
      RULES.swing.quickness.plain,
    );
  }
  if (id === 'dexterity' && f.spec.spells?.length)
    tell('Time of a cast', (p) => dexterityFactor(p), share, 60);
  if (id === 'dexterity' || id === 'quickness') {
    const guard = c.guardNow(f);
    const ways = id === 'dexterity' ? (['evade', 'parry', 'block'] as const) : (['evade'] as const);
    for (const how of ways)
      if (explainDefense(how, guard))
        tell(
          { evade: 'Evade', parry: 'Parry', block: 'Block' }[how],
          (p) => explainDefense(how, { ...guard, [id]: p })!.total,
          share,
        );
  }
  if (id === 'constitution') {
    const { health, heavy } = CLASSES[of.class];
    const own = build({ ...of, geared: false }).attributes.constitution;
    const added = build(of).attributes.constitution - own;
    const at = (p: number) => healthAt(of.level, health, own, { heavy, added: added + p });
    const scale = f.full / f.spec.health;
    more.push({ name: 'Health', value: signed(scale * (at(MORE) - at(0)), whole) });
  }
  return [
    sumOf('Points', explainAttribute(f, of, id, c.time)),
    ...(does.length ? [{ name: 'What they do', rows: does }] : []),
    ...(more.length ? [{ name: `${MORE} more would give`, rows: more }] : []),
  ];
}

export const healthSums = (f: Fighter, of: Build): AccountView[] => [
  sumOf('Health', explainHealth(f, of)),
];
export function manaSums(f: Fighter, of: Build): AccountView[] {
  const mana = explainMana(f, of);
  return mana ? [sumOf('Mana', mana)] : [];
}

/** The time of a swing, and the blow. */
export function swingSums(c: Combat, f: Fighter): AccountView[] {
  const a = c.explain(f.id);
  const made = f.spec.swing?.made;
  const gifts = f.charmed.strengths;
  const time: Row[] = [
    {
      name: a.weapons.length > 1 ? 'Your weapons, their mean' : 'Your weapon',
      value: `${a.speed.toFixed(2)} s`,
    },
  ];
  const adds = (name: string, x: number) => {
    if (Math.abs(x) >= 0.005) time.push({ name, value: seconds(x) });
  };
  adds('Quickness', a.quickness?.adds ?? 0);
  adds('Your gear', a.gear.adds);
  const interval = a.speed + (a.quickness?.adds ?? 0) + a.gear.adds;
  let others = a.haste.share;
  for (const { held, adds: x } of gifts.parts('haste')) {
    adds(held.spell.name, -interval * x);
    others -= x;
  }
  adds(others < 0 ? 'Slowed' : 'Your shape', -interval * others);
  if (a.floor) adds(`Never under ${RULES.swing.least} s`, a.every - interval - a.haste.adds);
  const out: AccountView[] = [
    { name: 'Time of a swing', total: `${a.every.toFixed(2)} s`, rows: time },
  ];
  if (!made) return out;
  const { weapons, perSecond, attributes } = made;
  const hands = weapons.length === 1 && 'bothHands' in WEAPONS[weapons[0]];
  const plain = weaponDamage(perSecond, a.speed, hands);
  const mean = meanBlow(made);
  const times = (x: number) => `×${x.toFixed(2)}`;
  const [lo, hi] = f.spec.swing!.damage;
  const by = attributeFactor(attributeFor(weapons, attributes));
  const edge = gifts.gifts.edge ?? 0;
  out.push({
    name: 'A blow',
    total: `${a.blow[0]}–${a.blow[1]}`,
    rows: [
      { name: 'Weapon, class and level', value: plain.toFixed(1) },
      { name: 'Attributes', value: times(by) },
      { name: 'Training', value: `×${(lo / mean).toFixed(2)}–${(hi / mean).toFixed(2)}` },
      ...(Math.abs(a.might - 1) > 0.005
        ? [{ name: 'Spells and ills on you', value: times(a.might) }]
        : []),
    ],
  });
  out.push({
    name: 'In a second',
    total: (a.perSecond + edge).toFixed(1),
    rows: [
      { name: 'Your blows', value: a.perSecond.toFixed(1) },
      ...gifts.parts('edge').map(({ held, adds: x }) => ({
        name: held.spell.name,
        value: signed(x, (y) => y.toFixed(1)),
      })),
    ],
  });
  return out;
}

/** One way to defend oneself. */
export function defenseSums(
  c: Combat,
  f: Fighter,
  how: 'evade' | 'parry' | 'block',
): AccountView[] {
  const a = explainDefense(how, c.guardNow(f));
  if (!a) return [];
  const { base, rank, attributes, most, total } = a;
  const over = base + rank + attributes - total;
  const rows: Row[] = [
    ...(base ? [{ name: 'Everyone', value: percent(base, 1) }] : []),
    {
      name: how === 'evade' ? 'Your ranks' : 'Your rank',
      value: signed(rank, (x) => percent(x, 1)),
    },
    {
      name: how === 'evade' ? 'Dexterity and quickness' : 'Dexterity',
      value: signed(attributes, (x) => percent(x, 1)),
    },
    ...(over > 1e-9
      ? [{ name: `At most ${percent(most)}`, value: signed(-over, (x) => percent(x, 1)) }]
      : []),
  ];
  return [{ name: 'The chance', total: percent(total, 1), rows }];
}

/** What the armor makes of a blow of one of the same level, against leather. */
export function armorSums(c: Combat, f: Fighter): AccountView[] {
  const { armor } = f.spec.guard ?? {};
  if (!armor) return [];
  const { absorbs, factor } = ARMOR[armor.weight];
  const own = f.charmed.armor && c.time < f.charmed.armor.until ? f.charmed.armor : null;
  const over = f.charmed.over(c.time);
  const gifts = f.charmed.strengths.parts('armor');
  const spell = own ? [{ name: 'Your shard armor', value: signed(own.factor, whole) }] : [];
  return [
    {
      name: 'Armor',
      total: whole(factor * armor.level + (over?.factor ?? 0)),
      rows: [
        { name: 'Its level', value: whole(factor * armor.level) },
        ...spell,
        ...gifts.map(({ held, adds }) => ({ name: held.spell.name, value: signed(adds, whole) })),
      ],
    },
    {
      name: 'Absorbs',
      total: percent(absorbs + (over?.absorbs ?? 0)),
      rows: [
        { name: 'Its weight', value: percent(absorbs) },
        ...(own?.absorbs ? [{ name: 'Your shard armor', value: share(own.absorbs) }] : []),
      ],
    },
    {
      name: 'A blow of your level',
      rows: [
        {
          name: 'Against one in leather',
          value: share(armorFactor(armor, armor.level, over) - 1),
        },
      ],
    },
  ];
}

const GIFTS: Readonly<Record<keyof Gifts, readonly [name: string, text: (x: number) => string]>> = {
  strength: ['Strength', (x) => signed(x, whole)],
  constitution: ['Constitution', (x) => signed(x, whole)],
  dexterity: ['Dexterity', (x) => signed(x, whole)],
  quickness: ['Quickness', (x) => signed(x, whole)],
  acuity: ['What your spells go by', (x) => signed(x, whole)],
  armor: ['Armor', (x) => signed(x, whole)],
  haste: ['Time of a swing', (x) => share(-x)],
  edge: ['Damage a second', (x) => signed(x, (y) => y.toFixed(1))],
  thorns: ['A second, to who strikes you', (x) => x.toFixed(1)],
};

const wordsOf = ({ name, value }: Row): string =>
  value === 'nothing' ? name : `${value} ${name.toLowerCase()}`;

/** What one strengthening adds as things are, and the words for why it is less than it says. */
export function giftSums(
  f: Fighter,
  of: Build,
  h: Held,
): { view: AccountView; line: string; why: string } {
  const { strengths } = f.charmed;
  const kinds = Object.keys(h.does.gives) as (keyof Gifts)[];
  const rows = kinds.map((k): Row & { less: boolean } => {
    const own = k === 'acuity' ? castsBy(of) : null;
    // Insight is for whoever casts.
    if (k === 'acuity' && !own) return { name: 'For casters', value: 'nothing', less: false };
    const adds = strengths.parts(k).find((p) => p.held === h)?.adds ?? 0;
    const [told, text] = GIFTS[k];
    const name = own ? own[0].toUpperCase() + own.slice(1) : told;
    return { name, value: adds ? text(adds) : 'nothing now', less: adds !== h.does.gives[k] };
  });
  const why = !h.felt
    ? 'Too far from who holds it'
    : rows.some((r) => r.less)
      ? strengths.lesser(h) || kinds.includes('haste')
        ? 'A greater one counts in its place'
        : 'Counts in part beside a greater one'
      : '';
  return {
    view: { name: 'It adds', rows: rows.map(({ name, value }) => ({ name, value })) },
    line: why || rows.map(wordsOf).join(', '),
    why,
  };
}
