/**
 * The styles in words and signs for the fight's interface (WP-2.173, D-1067), under either rule
 * (`Combat.styles`): what a style's button shows and says, what the line of the swing carries, a
 * hit's number and the style's part of it, and the page's switch between the two rules. From the
 * rules' own account (`Combat.styleAccount`, `Combat.check`), so that what is read is what is fought
 * by. No DOM here.
 */
import { LINE_STYLES, spellName } from '../../game/classes';
import type { Enchantment, LineStyle, Spell } from '../../game/classes';
import { isStyle, slotOf, STYLE_TRACES } from '../../game/combat';
import type {
  AbilityId,
  CastEnd,
  Combat,
  CombatEvent,
  HeldStyle,
  RefusalReason,
  StyleId,
  StyleMode,
  StyleSlot,
} from '../../game/combat';

/** `?styles=once` and `?styles=swing` for the two of the slice, anything else for the lines' styles. */
export const stylesOf = (query: URLSearchParams): StyleMode => {
  const asked = query.get('styles');
  return asked === 'swing' ? 'swing' : asked === 'once' ? 'atOnce' : 'lines';
};

/** The page's address with the rule that is on now: an address without the switch has the lines'. */
export function withStyles(url: URL, mode: StyleMode): void {
  if (stylesOf(url.searchParams) !== mode)
    url.searchParams.set('styles', mode === 'atOnce' ? 'once' : mode);
}

/** The rules as the page's row names them. */
export const STYLE_RULES: readonly { mode: StyleMode; name: string; title: string }[] = [
  {
    mode: 'lines',
    name: 'Lines',
    title: 'The styles your class has learned for what you hold go with the next swing',
  },
  {
    mode: 'atOnce',
    name: 'At once',
    title: 'Strike and Hamstring cut strike at once, beside the swing, on the global cooldown',
  },
  {
    mode: 'swing',
    name: 'Swing',
    title: 'Strike and Hamstring cut are held and go with the next swing, in one blow',
  },
];

/** The keys' part of the help line. */
export const abilityHelp = (mode: StyleMode, casts = false): string =>
  casts
    ? '1 to 3 cast, during a cast for the next, 4 quick cast, 5 second wind, 6 curse, 7 ward, 8 travel'
    : mode === 'lines'
      ? '1 to 4 hold a style for the next swing, again to let it go, 5 second wind'
      : mode === 'swing'
        ? '1 2 hold a style for the next swing, again to let it go, 3 second wind'
        : '1 2 3 abilities';

/** What a thumb is told of the abilities' buttons. */
export const abilityHelpTouch = (mode: StyleMode, casts = false): string =>
  casts
    ? 'Tap a spell to cast it, standing still; during a cast it waits for the end'
    : mode === 'lines'
      ? 'Tap a style to hold it for the next swing, again to let it go'
      : mode === 'swing'
        ? 'Tap Strike or Hamstring cut to hold it for the next swing, again to let it go'
        : 'Strike and Hamstring cut strike at once';

/** The color of a style's trace, which its button and the line of the swing have too. */
export const styleColor = (style: StyleId): string => STYLE_TRACES[style].edge!.colors.body;

/** A line's style by its id. */
export const lineStyle = (id: string): LineStyle | undefined =>
  LINE_STYLES[id.split('.')[0] as LineStyle['line']]?.find((s) => s.id === id);

/** The color of what is held: a line's style has that of the one of the two it looks like. */
export const heldColor = (style: HeldStyle): string =>
  styleColor(
    isStyleId(style) ? style : lineStyle(style)?.does?.kind === 'snare' ? 'hamstring' : 'strike',
  );
const isStyleId = (s: HeldStyle): s is StyleId => s === 'strike' || s === 'hamstring';

/** The four buttons of the lines' styles while nothing in them is open. */
export const SLOT_NAMES: Readonly<Record<StyleSlot, string>> = {
  plain: 'Any time',
  place: 'By place',
  answer: 'After a defense',
  follow: 'After a style',
};

/** What a line's style does, in a word or two; empty for damage alone. */
export function effectWords({ does }: LineStyle): string {
  switch (does?.kind) {
    case 'stun':
      return `stun ${does.lasts} s`;
    case 'snare':
      return 'slows';
    case 'bleed':
      return 'bleeds';
    case 'slowSwing':
      return 'dulls';
    default:
      return '';
  }
}

/** A slot's button: the style it offers now, or the one of it that is held. */
export function slotLook(
  combat: Combat,
  id: string,
  slot: StyleSlot,
  key: string,
): AbilityLook & { name: string; style: LineStyle | null } {
  const { held, dead, spec } = combat.get(id);
  const own = spec.styles?.find((s) => s.id === held);
  const style = own && slotOf(own) === slot ? own : combat.offered(id, slot);
  if (!style)
    return {
      name: SLOT_NAMES[slot],
      style,
      cost: '',
      held: false,
      badge: '',
      short: true,
      out: false,
      title: `${SLOT_NAMES[slot]} (${key}): nothing open now`,
    };
  const a = combat.styleAccount(id, style.id);
  const does = effectWords(style);
  const adds = [
    ...(a.adds[1] > 0 ? [`adds ${a.adds[0]}–${a.adds[1]}`] : []),
    ...(does ? [does] : []),
  ];
  const badge = !a.enough ? 'short' : a.state === 'swinging' ? 'next' : 'waits';
  return {
    name: style.name,
    style,
    cost: `${a.vigor}`,
    held: a.held,
    badge: a.held ? badge : style.does?.kind === 'stun' ? 'stun' : does,
    short: !a.enough || dead,
    out: false,
    title: `${style.name} (${key}): goes with your next swing, ${adds.join(', ')}, for ${a.vigor} vigor`,
  };
}

/** How an ability's button looks and what it says. */
export interface AbilityLook {
  /** The vigor it costs as things are, in points; empty where it costs none. */
  cost: string;
  /** Held for the next swing. */
  held: boolean;
  /**
   * Beside the lit border: `next` where the swing goes as it is due, `waits` where it cannot, and
   * `short` where it would go without the style, for want of vigor.
   */
  badge: string;
  /** Dimmed: the vigor will not suffice, or its user is down. */
  short: boolean;
  /** Red: the target is out of reach, behind or not there. */
  out: boolean;
  /** What pressing it does now. */
  title: string;
}

const OUT: readonly (RefusalReason | undefined)[] = [
  'range',
  'facing',
  'noTarget',
  'targetDead',
  'sight',
];

export function abilityLook(
  combat: Combat,
  id: string,
  ability: AbilityId,
  key: string,
): AbilityLook {
  const n = combat.n.abilities;
  const { name, vigor } = n[ability];
  const head = `${name} (${key})`;
  if (combat.styles === 'swing' && isStyle(ability)) {
    const a = combat.styleAccount(id, ability);
    const does = [
      ...(a.adds[1] > 0 ? [`adds ${a.adds[0]}–${a.adds[1]}`] : []),
      ...(ability === 'hamstring' ? ['slows'] : []),
    ].join(' and ');
    const badge = !a.enough ? 'short' : a.state === 'swinging' ? 'next' : 'waits';
    return {
      cost: `${a.vigor}`,
      held: a.held,
      badge: a.held ? badge : '',
      short: !a.enough || combat.get(id).dead,
      out: false,
      title: a.held
        ? `${head}: goes with your next swing, for ${a.vigor} vigor. Press again to let it go`
        : `${head}: goes with your next swing and ${does}, for ${a.vigor} vigor as it lands`,
    };
  }
  const reason = combat.check(id, ability)?.reason;
  const s = n.secondWind;
  return {
    cost: vigor > 0 ? `${vigor}` : '',
    held: false,
    badge: '',
    short: reason === 'vigor' || reason === 'dead',
    out: OUT.includes(reason),
    title:
      ability === 'secondWind'
        ? `${head}: ${Math.round(100 * s.heal)}% of your health back over ${s.duration} s, at once; again after ${s.cooldown} s`
        : `${head}: strikes at once, beside the swing, for ${vigor} vigor`,
  };
}

/** How a spell's button looks and what it says (WP-2.206). */
export function spellLook(combat: Combat, id: string, spell: Spell, key: string): AbilityLook {
  const { casting, next } = combat.get(id);
  const reason = combat.checkSpell(id, spell.id)?.reason;
  const { damage, slows, drains, does: charm } = spell;
  const does = [
    ...(damage ? [`${damage.map(Math.round).join('–')} damage`] : []),
    ...(charm ? [charmWords(charm)] : []),
    ...(slows ? [`slows by ${Math.round(100 * (1 - slows.factor))}% for ${slows.lasts} s`] : []),
    ...(drains ? [`${Math.round(100 * drains)}% of it back as health`] : []),
  ].join(', ');
  return {
    cost: spell.mana ? `${spell.mana}` : '',
    held: next === spell.id || casting?.spell.id === spell.id,
    badge: next === spell.id ? 'next' : '',
    // Not while it is being cast itself, though a bolt cannot follow itself.
    short: reason !== undefined && !OUT.includes(reason) && casting?.spell.id !== spell.id,
    out: OUT.includes(reason),
    title: `${spell.name} (${key}): ${does}, ${spell.cast ? `in ${spell.cast.toFixed(1)} s` : 'at once'}${spell.own ? '' : `, from ${Math.round(spell.range)} m`}${spell.mana ? `, for ${spell.mana} mana` : ''}${spell.waits ? `, every ${spell.waits} s` : ''}`,
  };
}

/** What a charm does, in words (WP-2.213). */
export function charmWords(does: Enchantment): string {
  const percent = (x: number) => `${Math.round(100 * x)}%`;
  switch (does.kind) {
    case 'curse':
      return `${does.points} less ${does.attribute} for ${does.lasts} s`;
    case 'sloth':
      return `swings ${percent(does.share)} slower for ${Math.round(does.lasts)} s`;
    case 'armor':
      return `armor for yourself for ${does.lasts / 60} min${does.absorbs ? `, ${percent(does.absorbs)} less from blows` : ''}`;
    case 'ward':
      return does.chant
        ? `turns a blow for you and your friends, again every ${does.chant.every} s for ${does.chant.mana} mana; once more to end it`
        : `turns a blow for you${does.friend ? ' and a friend near' : ''}`;
    case 'travel':
      return `you and your friends move ${percent(does.speed - 1)} faster until you fight; once more to end it`;
  }
}

/** What a caster is told as its cast is broken off; null where it knows by itself. */
export function brokenWords(how: CastEnd): string | null {
  switch (how) {
    case 'struck':
      return 'Interrupted';
    case 'moved':
      return 'You moved: the spell is lost';
    case 'target':
      return 'The target is gone';
    case 'sight':
      return 'Target out of sight';
    case 'facing':
      return 'The target must be in front of you';
    default:
      return null;
  }
}

/** What the line of the swing shows: whether the blow goes when due, and the style it carries. */
export interface SwingLook {
  goes: boolean;
  /** The rule on trial, in which a color on the line is a style. */
  trial: boolean;
  /** The held style's color, or null for a plain blow. */
  color: string | null;
}

export function swingLook(combat: Combat, id: string): SwingLook {
  const { held } = combat.get(id);
  return {
    goes: combat.swingState(id) === 'swinging',
    trial: combat.styles !== 'atOnce',
    color: held && heldColor(held),
  };
}

export interface HitWords {
  /** The whole hit, one number. */
  amount: string;
  /** Under it, the part that is the style's: `Strike +46`; empty where there is none. */
  part: string;
  /** The style's color, or null. */
  color: string | null;
  /** In one line: `Strike 78 (46 of it the style)`. */
  log: string;
}

type Hit = Pick<
  Extract<CombatEvent, { type: 'hit' }>,
  'amount' | 'ability' | 'style' | 'critical' | 'line' | 'spell'
>;

/** A hit in words. Only one that a style went with has a part. */
export function hitWords(
  { amount, ability, style, critical, line, spell }: Readonly<Hit>,
  combat: Combat,
): HitWords {
  const own = ability === 'auto' || ability === 'spell' ? null : ability;
  const name = spell
    ? spellName(spell)
    : own && ((line && lineStyle(line)?.name) ?? combat.n.abilities[own].name);
  const part = name && style ? `${name} +${style}` : '';
  const log = [
    `${name ?? 'Blow'} ${amount}`,
    ...(style ? [`(${style} of it the style)`] : []),
    ...(critical ? ['critical'] : []),
  ].join(' ');
  return {
    amount: `${amount}`,
    part,
    color: own && style !== undefined ? styleColor(own) : null,
    log,
  };
}
