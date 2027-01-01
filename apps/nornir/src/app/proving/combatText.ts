/**
 * What happened in a fight, for the messages (WP-2.290, WP-2.291b): who hit whom for how much, what came
 * of a blow that did nothing, who holds whom, who fell. Each line has its kind, by which a tab shows it.
 * The number over a head says how much at once; the line says what it was.
 */
import { LINE_STYLES, spellName } from '../../game/classes';
import type { LineStyleId, SpellId } from '../../game/classes';
import { isAvoided } from '../../game/combat';
import type { CombatEvent, SprintEnd, Undone } from '../../game/combat';
import type { MessageKind } from '../interface/talk';

export interface CombatWords {
  readonly text: string;
  readonly kind: MessageKind;
  /** A critical hit. */
  readonly strong?: boolean;
}

/** Whom it is told to: the player's id, who is of the player's group, and what everybody is called. */
export interface Hearer {
  readonly id: string;
  ours(id: string): boolean;
  nameOf(id: string): string;
}

const STYLES = new Map(
  Object.values(LINE_STYLES)
    .flat()
    .map((s) => [s.id, s.name]),
);
const HELD = { sleep: 'Sleep', stun: 'Stun', root: 'Root' } as const;
const SPRINT: Readonly<Record<'on' | SprintEnd, string>> = {
  on: 'You sprint.',
  asked: 'You run on.',
  spent: 'You are out of breath.',
  rested: 'You run on.',
  death: '',
};
/** What who was to be hit does instead, as `You` do it and as another does. */
const AVOIDS: Readonly<Record<Exclude<Undone, 'missed' | 'turned'>, readonly [string, string]>> = {
  evaded: ['evade', 'evades'],
  parried: ['parry', 'parries'],
  blocked: ['block', 'blocks'],
};

/** What of a hit is the style's, the left hand's and the critical hit's (D-1668). */
function parts({ style, second, more, critical }: Extract<CombatEvent, { type: 'hit' }>): string {
  const all = [
    ...(style ? [`style ${style}`] : []),
    ...(second ? [`left hand ${second}`] : []),
    ...(critical ? [more ? `critical ${more}` : 'critical'] : []),
  ];
  return all.length ? ` (${all.join(', ')})` : '';
}

/** Null for what is no concern of the player's, and for what needs no words. */
export function combatWords(
  e: Readonly<CombatEvent>,
  { id: me, ours, nameOf }: Hearer,
): CombatWords | null {
  const say = (text: string, kind: MessageKind | null, strong = false): CombatWords | null =>
    text && kind ? { text, kind, ...(strong && { strong }) } : null;
  /** A deed of one to another. */
  const kindOf = (from: string, to: string): MessageKind | null =>
    from === me ? 'dealt' : to === me ? 'taken' : ours(from) || ours(to) ? 'group' : null;
  const who = (id: string) => (id === me ? 'You' : nameOf(id));
  const whom = (id: string) => (id === me ? 'you' : nameOf(id));
  const whose = (id: string) => (id === me ? 'Your' : `${nameOf(id)}’s`);
  const does = (id: string, you: string, another: string) => (id === me ? you : another);
  /** `You hit`, `Your Jab hits`, `Ketil’s Frost hits`. */
  const strikes = (id: string, line?: LineStyleId, spell?: SpellId): string => {
    const by = spell ? spellName(spell) : line && STYLES.get(line);
    return by ? `${whose(id)} ${by} hits` : `${who(id)} ${does(id, 'hit', 'hits')}`;
  };

  switch (e.type) {
    case 'hit':
      if (e.amount <= 0) return null;
      return say(
        `${strikes(e.id, e.line, e.spell)} ${whom(e.target)} for ${e.amount}${parts(e)}.`,
        kindOf(e.id, e.target),
        e.critical,
      );
    case 'miss': {
      if (!isAvoided(e.reason)) return null;
      const kind = kindOf(e.id, e.target);
      if (e.reason === 'missed')
        return say(`${who(e.id)} ${does(e.id, 'miss', 'misses')} ${whom(e.target)}.`, kind);
      if (e.reason === 'turned')
        return say(`${whose(e.target)} ward turns ${does(e.id, 'your', whose(e.id))} blow.`, kind);
      const by = e.by ?? e.target;
      const [you, another] = AVOIDS[e.reason];
      const blow = `${who(by)} ${does(by, you, another)} ${does(e.id, 'your', whose(e.id))} blow`;
      return say(by === e.target ? `${blow}.` : `${blow} for ${whom(e.target)}.`, kind);
    }
    case 'bleed': {
      const of = e.spell ? spellName(e.spell) : 'bleeding';
      const loses = does(e.target, 'take', 'takes');
      return say(
        `${who(e.target)} ${loses} ${e.amount} damage from ${of}.`,
        kindOf(e.id, e.target),
      );
    }
    case 'attack':
      if (e.id !== me) return null;
      return say(
        !e.on
          ? 'You leave off.'
          : e.target
            ? `You attack ${nameOf(e.target)}.`
            : 'You are ready to attack.',
        'dealt',
      );
    case 'fall':
      return e.id === me ? say(`You take ${e.amount} damage from falling.`, 'taken') : null;
    case 'heal': {
      if (e.amount <= 0) return null;
      const on = e.id === e.target ? does(e.id, 'yourself', 'itself') : whom(e.target);
      return say(
        `${who(e.id)} ${does(e.id, 'heal', 'heals')} ${on} for ${e.amount}.`,
        kindOf(e.id, e.target),
      );
    }
    case 'death':
      return e.id === me ? null : say(`${nameOf(e.id)} falls.`, 'death');
    case 'revive':
      return e.by ? say(`${who(e.id)} ${does(e.id, 'are', 'is')} raised.`, 'death') : null;
    case 'sleep':
    case 'stun':
    case 'root':
      return ours(e.id) || ours(e.target)
        ? say(`${HELD[e.type]} holds ${whom(e.target)}.`, 'effect')
        : null;
    case 'sprint':
      if (e.id !== me) return null;
      return say(SPRINT[e.on ? 'on' : e.how], !e.on && e.how === 'spent' ? 'game' : 'effect');
    case 'intercept':
      return say(
        `${who(e.id)} ${does(e.id, 'take', 'takes')} the blow for ${whom(e.friend)}.`,
        kindOf(e.id, e.friend),
      );
    default:
      return null;
  }
}
