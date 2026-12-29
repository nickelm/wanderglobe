/**
 * The language of the plans (WP-2.221; P-072, section 2; D-1369, D-1379): a text of rules in order, read
 * into the data of `lists.ts`. It is never run as code, has no loops and no state, and can ask only what
 * a player could see. So a script from a stranger can play badly, and do nothing else.
 *
 *     script Tank and assist
 *
 *     tank:
 *       fight a loose foe, the leader's target, the nearest foe
 *       care for the weakest
 *       when in a fight and I am under 40%: second wind
 *
 * - `script` names it. A line that begins with a role (`tank`, `damage`, `healer`) or a class's name, and
 *   ends with a colon, begins a list. A role that is left out keeps the first plan's.
 * - `fight` says whom to fight: the first of these that is there.
 * - A rule is what to do, after `when … :` if something has to hold, with `and` between two.
 * - `#` begins a note.
 */
import {
  CHARM_IDS,
  CLASS_IDS,
  classNamed,
  CLASSES,
  HEAL_IDS,
  HOLD_IDS,
  ILL_IDS,
  LINE_STYLES,
  SHOT_IDS,
  spellName,
  SPELLS,
  STRENGTH_IDS,
} from '../classes';
import type { ClassId, Hold, LineStyleId, SpellId } from '../classes';
import type {
  Action,
  Aim,
  Condition,
  Foe,
  For,
  Friend,
  Plan,
  Role,
  RoleList,
  Rule,
  State,
  Who,
} from './lists';

/** What a text may be at most: its characters, and the rules of one list. */
export const SCRIPT = { length: 20_000, rules: 40, name: 60 } as const;

export interface ScriptError {
  line: number;
  says: string;
}
export interface Read {
  plan: Plan;
  errors: ScriptError[];
}

/** As it is compared: small letters, single spaces, plain quotes, and Swedish letters as one may type them. */
const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[äå]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/\s+/g, ' ')
    .trim();

const ROLES: readonly Role[] = ['tank', 'damage', 'healer'];
/** One of a role, as one speaks of a foe. */
/**
 * The word for a class. The Healer has its role's name, so where only the class is meant one says
 * _healer class_.
 */
const classWord = (id: ClassId): string => {
  const { one } = CLASSES[id].name;
  return ROLES.some((r) => r === one) ? `${one} class` : one;
};
const classIn = (words: string): ClassId | undefined =>
  CLASS_IDS.find((id) => classWord(id) === words) ?? classNamed(words);

const ROLE_WORDS: Readonly<Record<Role, string>> = {
  tank: 'tank',
  damage: 'damage dealer',
  healer: 'healer',
};

export const AIM_WORDS: Readonly<Record<Aim, string>> = {
  loose: 'a loose foe',
  assist: "the main assist's target",
  leader: "the leader's target",
  nearest: 'the nearest foe',
  mine: 'a foe on me',
  weakest: 'the weakest foe',
};
const FRIENDS: Readonly<Record<Friend, string>> = {
  tank: 'the tank',
  healer: 'the healer',
  leader: 'the leader',
  assist: 'the main assist',
};
const WHO: Readonly<Record<Who, string>> = { me: 'me', ...FRIENDS };
const FOR: Readonly<Record<For, string>> = { them: 'them', ...WHO };

/** The actions that are always the same words. */
const DOES = {
  raise: 'raise them',
  secondWind: 'second wind',
  breakFree: 'break free',
  care: 'care for the weakest',
  taunt: 'taunt',
  style: 'use a style',
  charge: 'charge',
  quicken: 'quick cast',
  swap: 'change weapon',
  curse: 'curse',
  strike: 'strike',
  ward: 'ward myself',
  haste: 'haste for all',
  strengthen: 'strengthen all',
} as const;
type Does = keyof typeof DOES;
const HOLD: Readonly<Record<Hold, string>> = { sleep: 'sleep', root: 'root', stun: 'stun' };
const FOES: Readonly<Record<Foe, string>> = {
  spare: 'a spare foe',
  mine: 'a foe on me',
  casting: 'a casting foe',
  crowd: 'the crowd',
};
const STATES: readonly State[] = [
  'asleep',
  'rooted',
  'stunned',
  'held',
  'slowed',
  'cursed',
  'diseased',
  'blighted',
  'casting',
];
const CARE = { guard: 'guard', protect: 'protect', intercept: 'step in for' } as const;

const SPELL_IDS: readonly SpellId[] = [
  ...(Object.keys(SPELLS) as SpellId[]),
  ...CHARM_IDS,
  ...SHOT_IDS,
  ...HEAL_IDS,
  ...STRENGTH_IDS,
  ...HOLD_IDS,
  ...ILL_IDS,
  'giveHealth',
];
const SPELL_BY_NAME = new Map(SPELL_IDS.map((id) => [plain(spellName(id)), id]));
const STYLES = Object.values(LINE_STYLES).flat();
const STYLE_BY_NAME = new Map(STYLES.map((s) => [plain(s.name), s.id]));
const styleName = (id: LineStyleId): string => STYLES.find((s) => s.id === id)!.name;

const keyOf = <K extends string>(all: Readonly<Record<K, string>>, words: string): K | undefined =>
  (Object.keys(all) as K[]).find((k) => plain(all[k]) === words);

/** What was not understood, in words for its writer. */
class Unread extends Error {}

function share(digits: string): number {
  const n = Number(digits);
  if (n < 1 || n > 100) throw new Unread(`${digits}% is no share from 1% to 100%`);
  return n / 100;
}

function whoIs(words: string): Who {
  const who = keyOf(WHO, words);
  if (!who) throw new Unread(`Nobody is called “${words}”: ${Object.values(WHO).join(', ')}`);
  return who;
}

function condition(words: string): Condition {
  const is = (re: RegExp) => re.exec(words);
  let m: RegExpExecArray | null;
  if (words === 'in a fight') return { is: 'fight' };
  if (words === 'at rest') return { is: 'rest' };
  if (words === 'a friend has fallen') return { is: 'fallen' };
  if (words === 'my target is after me') return { is: 'after', me: true };
  if (words === 'my target is after another') return { is: 'after', me: false };
  if ((m = is(/^(?:a friend is|([1-8]) friends are) under (\d+)%$/)))
    return { is: 'hurt', count: Number(m[1] ?? 1), share: share(m[2]) };
  if ((m = is(/^my mana is (under|over) (\d+)%$/)))
    return { is: 'mana', under: m[1] === 'under', share: share(m[2]) };
  if ((m = is(/^my target is (under|over) (\d+) m away$/)))
    return { is: 'away', under: m[1] === 'under', m: Number(m[2]) };
  if ((m = is(/^(?:i am|(.+) is) (under|over) (\d+)%$/))) {
    const of = m[1] === undefined ? 'me' : m[1] === 'my target' ? 'target' : whoIs(m[1]);
    return { is: 'health', of, under: m[2] === 'under', share: share(m[3]) };
  }
  if ((m = is(/^(no foe is|a foe is|([1-8]) foes are) on (.+)$/)))
    return {
      is: 'beset',
      of: whoIs(m[3]),
      count: m[1] === 'no foe is' ? 0 : Number(m[2] ?? 1),
    };
  if ((m = is(/^([2-8]) foes are near (me|my target)$/)))
    return { is: 'crowd', of: m[2] === 'me' ? 'me' : 'target', count: Number(m[1]) };
  if (
    (m = is(
      /^(i am|.+ is)( not)? (asleep|rooted|stunned|held|slowed|cursed|diseased|blighted|casting)$/,
    ))
  ) {
    const who = m[1].replace(/ is$/, '');
    const of =
      who === 'i am'
        ? 'me'
        : who === 'my target'
          ? 'target'
          : who === 'a friend'
            ? 'friend'
            : whoIs(who);
    const state = STATES.find((s) => s === m![3])!;
    return { is: 'state', of, state, ...(m[2] ? { not: true } : {}) };
  }
  if ((m = is(/^my target is (?:an? )?(.+)$/))) {
    const role = ROLES.find((r) => ROLE_WORDS[r] === m![1]);
    if (role) return { is: 'kind', role };
    const id = classIn(m[1]);
    if (id) return { is: 'kind', class: id };
  }
  throw new Unread(`“${words}” is nothing one can ask`);
}

function action(words: string): Action {
  const same = keyOf<Does>(DOES, words);
  if (same) return { do: same };
  let m: RegExpExecArray | null;
  if ((m = /^cast (.+?)(?: on (them|me|the .+))?$/.exec(words))) {
    const on = m[2] === undefined ? undefined : keyOf(FOR, m[2]);
    if (m[2] !== undefined && !on) throw new Unread(`Nobody is called “${m[2]}”`);
    const spells = m[1].split(' or ').map((name) => {
      const id = SPELL_BY_NAME.get(name);
      if (!id) throw new Unread(`There is no spell “${name}”`);
      return id;
    });
    return { do: 'cast', spells, ...(on ? { on } : {}) };
  }
  if ((m = /^(sleep|root|stun) (a .+|the crowd)$/.exec(words))) {
    const foe = keyOf(FOES, m[2]);
    if (!foe) throw new Unread(`“${m[2]}” is no foe: ${Object.values(FOES).join(', ')}`);
    return { do: 'hold', hold: keyOf(HOLD, m[1])!, foe };
  }
  if (words === 'burst') return { do: 'burst' };
  if (words === 'burst around me') return { do: 'burst', round: true };
  if ((m = /^(guard|protect|step in for) (.+)$/.exec(words))) {
    const on = whoIs(m[2]);
    if (on === 'me') throw new Unread(`One cannot ${m[1]} oneself`);
    return { do: 'keep', care: keyOf(CARE, m[1])!, on };
  }
  if ((m = /^use (.+)$/.exec(words))) {
    const style = STYLE_BY_NAME.get(m[1]);
    if (!style) throw new Unread(`There is no style “${m[1]}”`);
    return { do: 'use', style };
  }
  throw new Unread(`“${words}” is nothing one can do`);
}

/** Whether a condition says who `them` is. */
const names = (c: Condition): boolean =>
  c.is === 'hurt' ||
  c.is === 'fallen' ||
  (c.is === 'health' && c.of !== 'target') ||
  (c.is === 'state' && c.of !== 'target' && !c.not) ||
  (c.is === 'beset' && c.count > 0);

function rule(words: string, line: number): Rule {
  let when: Condition[] = [];
  let does = words;
  if (words.startsWith('when ')) {
    const colon = words.indexOf(':');
    if (colon < 0)
      throw new Unread('A rule that begins with “when” needs a colon before what to do');
    when = words
      .slice(5, colon)
      .split(' and ')
      .map((c) => condition(c.trim()));
    does = words.slice(colon + 1).trim();
  }
  const act = action(does);
  if (act.do === 'cast' && act.on === 'them' && !when.some(names))
    throw new Unread('Who is “them”? The rule needs a condition about a friend');
  if (act.do === 'raise' && !when.some((c) => c.is === 'fallen'))
    when = [...when, { is: 'fallen' }];
  return { when, act, line };
}

function aims(words: string): Aim[] {
  return words.split(',').map((w) => {
    const aim = keyOf(AIM_WORDS, w.trim());
    if (!aim)
      throw new Unread(`“${w.trim()}” is nobody to fight: ${Object.values(AIM_WORDS).join(', ')}`);
    return aim;
  });
}

type Head = { role: Role } | { class: ClassId };
function head(words: string): Head {
  const role = ROLES.find((r) => r === words);
  if (role) return { role };
  const id = classIn(words);
  if (id) return { class: id };
  const all = [...ROLES, ...CLASS_IDS.map(classWord)];
  throw new Unread(`No list is called “${words}”: ${all.join(', ')}`);
}

/**
 * Reads a text. A line that is not understood is left out and told of, and the rest holds. What the text
 * does not have for a role comes from `base`.
 */
export function readScript(text: string, base?: Plan): Read {
  const errors: ScriptError[] = [];
  const roles: Partial<Record<Role, RoleList>> = {};
  const classes: Partial<Record<ClassId, RoleList>> = {};
  let name = '';
  let list: { aims: Aim[]; rules: Rule[] } | null = null;
  /** After a heading that was not understood, its rules are not told of one by one. */
  let lost = false;
  if (text.length > SCRIPT.length)
    errors.push({ line: 1, says: `Longer than ${SCRIPT.length} characters: the rest is left out` });
  text
    .slice(0, SCRIPT.length)
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = i + 1;
      const said = raw.replace(/#.*/, '').trim();
      const words = plain(said);
      if (!words) return;
      try {
        if (/^script /.test(words)) {
          name = said.slice(7).trim().slice(0, SCRIPT.name);
          return;
        }
        if (words.endsWith(':') && !words.startsWith('when ')) {
          lost = true;
          const of = head(words.slice(0, -1).trim());
          lost = false;
          const has = 'role' in of ? roles[of.role] : classes[of.class];
          if (has) throw new Unread(`There is a list for “${words.slice(0, -1)}” already`);
          list = { aims: [], rules: [] };
          if ('role' in of) roles[of.role] = list;
          else classes[of.class] = list;
          return;
        }
        if (lost) return;
        if (!list) throw new Unread('A rule stands under a role or a class: “healer:”');
        if (words.startsWith('fight ')) {
          list.aims.push(...aims(words.slice(6)));
          return;
        }
        if (list.rules.length >= SCRIPT.rules)
          throw new Unread(`More than ${SCRIPT.rules} rules in one list`);
        list.rules.push(rule(words, line));
      } catch (e) {
        if (!(e instanceof Unread)) throw e;
        errors.push({ line, says: e.message });
      }
    });
  const none: RoleList = { aims: [], rules: [] };
  const of = (r: Role): RoleList => roles[r] ?? stripped(base?.roles[r]) ?? none;
  return {
    plan: {
      name: name || 'Without a name',
      text,
      roles: { tank: of('tank'), damage: of('damage'), healer: of('healer') },
      classes,
    },
    errors,
  };
}

/** Another plan's list: its lines are not this text's. */
const stripped = (l: RoleList | undefined): RoleList | undefined =>
  l && { aims: l.aims, rules: l.rules.map((r) => ({ ...r, line: 0 })) };

// --- Back into words ----------------------------------------------------------------------------

const percent = (s: number): string => `${Math.round(s * 100)}%`;
const side = (under: boolean): string => (under ? 'under' : 'over');

function conditionText(c: Condition): string {
  switch (c.is) {
    case 'fight':
      return 'in a fight';
    case 'rest':
      return 'at rest';
    case 'fallen':
      return 'a friend has fallen';
    case 'hurt':
      return `${c.count === 1 ? 'a friend is' : `${c.count} friends are`} under ${percent(c.share)}`;
    case 'health': {
      const who = c.of === 'me' ? 'I am' : `${c.of === 'target' ? 'my target' : WHO[c.of]} is`;
      return `${who} ${side(c.under)} ${percent(c.share)}`;
    }
    case 'mana':
      return `my mana is ${side(c.under)} ${percent(c.share)}`;
    case 'away':
      return `my target is ${side(c.under)} ${c.m} m away`;
    case 'after':
      return `my target is after ${c.me ? 'me' : 'another'}`;
    case 'state': {
      const who =
        c.of === 'me'
          ? 'I am'
          : c.of === 'target'
            ? 'my target is'
            : c.of === 'friend'
              ? 'a friend is'
              : `${WHO[c.of]} is`;
      return `${who}${c.not ? ' not' : ''} ${c.state}`;
    }
    case 'kind':
      return `my target is a ${'role' in c ? ROLE_WORDS[c.role] : classWord(c.class)}`;
    case 'crowd':
      return `${c.count} foes are near ${c.of === 'me' ? 'me' : 'my target'}`;
    case 'beset': {
      const foes = c.count === 0 ? 'no foe is' : c.count === 1 ? 'a foe is' : `${c.count} foes are`;
      return `${foes} on ${WHO[c.of]}`;
    }
  }
}

export function actionText(a: Action): string {
  switch (a.do) {
    case 'cast': {
      const spells = a.spells.map((id) => spellName(id).toLowerCase()).join(' or ');
      return `cast ${spells}${a.on ? ` on ${FOR[a.on]}` : ''}`;
    }
    case 'keep':
      return `${CARE[a.care]} ${FRIENDS[a.on]}`;
    case 'burst':
      return a.round ? 'burst around me' : 'burst';
    case 'hold':
      return `${HOLD[a.hold]} ${FOES[a.foe]}`;
    case 'use':
      return `use ${styleName(a.style).toLowerCase()}`;
    default:
      return DOES[a.do];
  }
}

export const ruleText = (r: Rule): string =>
  (r.when.length ? `when ${r.when.map(conditionText).join(' and ')}: ` : '') + actionText(r.act);

/** Everything one may write, for the page's help. */
export const SCRIPT_WORDS = {
  fight: Object.values(AIM_WORDS),
  when: [
    'in a fight',
    'at rest',
    'a friend is under 50%',
    '2 friends are under 75%',
    'the tank is under 50%',
    'I am under 40%',
    'my target is over 60%',
    'my mana is under 20%',
    'a friend has fallen',
    'my target is over 12 m away',
    'my target is after another',
    'a foe is on the healer',
    'no foe is on me',
    'I am held',
    'a friend is asleep',
    'a friend is diseased',
    'my target is not blighted',
    'my target is casting',
    'my target is not slowed',
    'my target is a healer',
    '3 foes are near my target',
    '3 foes are near me',
  ],
  do: [
    'cast great heal or heal on them',
    'guard the healer',
    'protect the healer',
    'step in for the healer',
    'sleep a spare foe',
    'root a foe on me',
    'stun a casting foe',
    'sleep the crowd',
    'stun the crowd',
    'burst',
    'burst around me',
    'cast wake on them',
    'cast cure on them',
    ...Object.values(DOES),
  ],
} as const;
