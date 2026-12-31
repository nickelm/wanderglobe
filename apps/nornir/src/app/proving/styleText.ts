/**
 * The styles in words and signs for the fight's interface (WP-2.173, D-1067), under either rule
 * (`Combat.styles`): what a style's button shows and says, what the line of the swing carries, a
 * hit's number and the style's part of it, and the page's switch between the two rules. From the
 * rules' own account (`Combat.styleAccount`, `Combat.check`), so that what is read is what is fought
 * by. No DOM here.
 */
import { LINE_STYLES, spellName, DISEASE, RENEWAL } from '../../game/classes';
import type { Enchantment, Healing, LineStyle, Spell, Strengthening } from '../../game/classes';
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
  SwingState,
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
export const BARS_HELP =
  '1–0, with Ctrl and with Alt: the three bars · 1 first: stick to the enemy, or face it · filled in the main window (K, L, B)';

/** What a thumb is told of the abilities' buttons. */
export const abilityHelpTouch = (mode: StyleMode, casts = false): string =>
  casts
    ? 'Stand still to cast'
    : mode === 'atOnce'
      ? 'Styles strike at once'
      : 'Styles go with the next swing';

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
  const { held, spec } = combat.get(id);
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
      title: facts(SLOT_NAMES[slot], key, ['not open']),
    };
  return { ...styleLook(combat, id, style, key), name: style.name, style };
}

/** Whether a style follows another, or a defense: its moment is short. */
const answers = ({ opens }: LineStyle): boolean =>
  typeof opens === 'object' || opens === 'block' || opens === 'parry' || opens === 'evade';

/** One style's button. */
export function styleLook(combat: Combat, id: string, style: LineStyle, key: string): AbilityLook {
  const a = combat.styleAccount(id, style.id);
  const does = effectWords(style);
  const adds = [...(a.adds[1] > 0 ? [`+${a.adds[0]}–${a.adds[1]}`] : []), ...(does ? [does] : [])];
  const badge = !a.enough ? 'short' : a.state === 'swinging' ? 'next' : 'waits';
  const reason = combat.checkStyle(id, style.id)?.reason;
  return {
    cost: `${a.vigor}`,
    held: a.held,
    badge: a.held ? badge : style.does?.kind === 'stun' ? 'stun' : does,
    short: !a.enough || combat.get(id).dead || reason === 'opening',
    out: false,
    off: OFF[a.state],
    lacks: a.enough ? undefined : 'endurance',
    open: reason === undefined && !a.held && answers(style),
    title: facts(style.name, key, [
      ...adds,
      `${a.vigor} endurance`,
      reason === 'opening' && 'not open',
    ]),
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
  /** What keeps the target from it: too far, not in front, hidden by something. */
  off?: 'far' | 'turn' | 'hidden';
  /** What it needs more of than there is. */
  lacks?: 'mana' | 'endurance';
  /** Its opening is there now: the next style of a chain, or the answer to what was just warded off. */
  open?: boolean;
  /** What pressing it does now. */
  title: string;
}

/** What keeps a target from a blow or a spell, and what is short, off a refusal or a swing's state. */
const OFF: Readonly<Partial<Record<RefusalReason | SwingState, AbilityLook['off']>>> = {
  range: 'far',
  friendFar: 'far',
  facing: 'turn',
  sight: 'hidden',
};
const LACKS: Readonly<Partial<Record<RefusalReason, AbilityLook['lacks']>>> = {
  mana: 'mana',
  vigor: 'endurance',
};
const reasons = (reason: RefusalReason | undefined): Pick<AbilityLook, 'off' | 'lacks'> => ({
  off: reason && OFF[reason],
  lacks: reason && LACKS[reason],
});

const OUT: readonly (RefusalReason | undefined)[] = [
  'range',
  'friendFar',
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
  if (combat.styles === 'swing' && isStyle(ability)) {
    const a = combat.styleAccount(id, ability);
    const badge = !a.enough ? 'short' : a.state === 'swinging' ? 'next' : 'waits';
    return {
      cost: `${a.vigor}`,
      held: a.held,
      badge: a.held ? badge : '',
      short: !a.enough || combat.get(id).dead,
      out: false,
      off: OFF[a.state],
      lacks: a.enough ? undefined : 'endurance',
      title: facts(name, key, [
        a.adds[1] > 0 && `+${a.adds[0]}–${a.adds[1]}`,
        ability === 'hamstring' && 'slows',
        `${a.vigor} endurance`,
      ]),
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
    ...reasons(reason),
    title:
      ability === 'secondWind'
        ? facts(name, key, [`heals ${percent(s.heal)} in ${s.duration} s`, `every ${s.cooldown} s`])
        : facts(name, key, ['at once', `${vigor} endurance`]),
  };
}

/** What a button says when it is pointed at: its facts, and no sentence. */
const facts = (name: string, key: string, all: readonly (string | false | undefined)[]): string =>
  `${name}${key && ` (${key})`}: ${all.filter(Boolean).join(' · ')}`;
const percent = (x: number): string => `${Math.round(100 * x)}%`;
const range = (least: number, most: number): string => `${Math.round(least)}–${Math.round(most)}`;

/** How a spell's button looks and what it says (WP-2.206). */
export function spellLook(
  combat: Combat,
  id: string,
  spell: Spell,
  key: string,
  friend: string | null = null,
): AbilityLook {
  const { casting, next, spec } = combat.get(id);
  const reason = combat.checkSpell(id, spell.id, friend)?.reason;
  const {
    damage,
    heals,
    raises,
    slows,
    drains,
    does: charm,
    shot,
    mana,
    vigor,
    area,
    over,
  } = spell;
  // A shot is a blow of the bow besides.
  const [least, most] = (shot && spec.swing?.damage) || [0, 0];
  return {
    cost: mana || vigor ? `${mana || vigor}` : '',
    held: next === spell.id || casting?.spell.id === spell.id,
    badge: next === spell.id ? 'next' : '',
    // Not while it is being cast itself, though a bolt cannot follow itself.
    short: reason !== undefined && !OUT.includes(reason) && casting?.spell.id !== spell.id,
    out: OUT.includes(reason),
    ...reasons(reason),
    title: facts(spell.name, key, [
      damage && range(damage[0] + least, damage[1] + most),
      over && `at once and every ${over.every} s for ${over.lasts} s`,
      heals && healWords(heals),
      raises &&
        `raises a friend with ${percent(raises.health)} health, ${percent(raises.mana)} mana`,
      charm && charmWords(charm),
      area !== undefined && `all within ${area} m of ${spell.own ? 'you' : 'the target'}`,
      slows && `slow ${percent(1 - slows.factor)}, ${slows.lasts} s`,
      drains !== undefined && `heals ${percent(drains)}`,
      spell.cast ? `${combat.castTime(id, spell).toFixed(1)} s` : 'at once',
      !spell.own && `${Math.round(spell.range)} m`,
      mana > 0 && `${mana} mana`,
      vigor !== undefined && vigor > 0 && `${vigor} endurance`,
      spell.waits !== undefined && `every ${spell.waits} s`,
    ]),
  };
}

/** What a heal gives, in figures (WP-2.218). */
export function healWords({ to, points, share, own, over }: Healing): string {
  if (own) return `gives ${percent(share!)} of your health, costs ${percent(share! / 2)}`;
  if (over) {
    const each = Math.round(points![0]);
    const less = Math.round(points![0] * RENEWAL.fighting);
    return `+${each} every ${over.every} s (${less} in a fight), ${over.lasts} s${to === 'one' ? '' : ', group'}`;
  }
  const much = points ? `+${range(points[0], points[1])}` : `+${percent(share!)} of your health`;
  return to === 'one'
    ? much
    : to === 'group'
      ? `${much}, group`
      : `${much}, group, most hurt first`;
}

/** What strengthens, in figures (WP-2.219). */
function giftWords({ gives, lasts, group }: Strengthening): string {
  const share = (x: number) => `+${Math.round(100 * x)}%`;
  const all = Object.entries(gives).map(([k, x]) => {
    if (k === 'haste') return `${share(x)} swing speed`;
    if (k === 'edge') return `+${x.toFixed(1)} damage a second`;
    if (k === 'thorns') return `${x.toFixed(1)} a second to who strikes`;
    return `+${Math.round(x)} ${k}`;
  });
  const long = lasts === undefined ? 'held' : lasts < 60 ? `${lasts} s` : `${lasts / 60} min`;
  return `${all.join(', ')}${group ? ', group' : ''}, ${long}`;
}

/** What a charm does, in figures (WP-2.213). */
export function charmWords(does: Enchantment): string {
  switch (does.kind) {
    case 'curse':
      return `−${does.points} ${does.attribute}, ${does.lasts} s`;
    case 'sloth':
      return `−${percent(does.share)} swing speed, ${Math.round(does.lasts)} s`;
    case 'armor':
      return `+${does.factor} armor${does.absorbs ? `, absorbs ${percent(does.absorbs)}` : ''}, ${does.lasts / 60} min`;
    case 'ward':
      return `turns 1 blow, ${does.chant ? `group, again every ${does.chant.every} s for ${does.chant.mana} mana` : does.friend ? 'you and a friend' : 'you'}`;
    case 'travel':
      return `+${percent(does.speed - 1)} speed, group, out of combat`;
    case 'strengthen':
      return giftWords(does);
    case 'hold':
      return `${Math.round(does.lasts)} s${does.hold === 'stun' ? '' : ', until hurt'}`;
    case 'wake':
      return 'wakes a friend';
    case 'disease':
      return `slow ${percent(DISEASE.slower)}, −${100 * DISEASE.weaker}% strength, heals ${percent(DISEASE.heals)}, ${Math.round(does.lasts)} s`;
    case 'cure':
      return does.blights ? 'ends disease and blight' : 'ends disease';
    case 'burst':
      return `+${percent(does.speed - 1)} speed, ${Math.round(does.lasts)} s, out of combat`;
  }
}

/** What a caster is told as its cast is broken off; null where it knows by itself. */
export function brokenWords(how: CastEnd): string | null {
  switch (how) {
    case 'struck':
      return 'Interrupted';
    case 'moved':
      return 'You moved';
    case 'target':
      return 'No target';
    case 'sight':
      return 'Out of sight';
    case 'facing':
      return 'Not in front of you';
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
  /** Under it, the part that is the style's, in its color: `+46`; empty where there is none. */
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
  const part = name && style ? `+${style}` : '';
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
