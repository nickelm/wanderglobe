/**
 * What a style looks like in the air (WP-2.166, D-1030): a style, an ability of melee, is melee's
 * magic, and draws a trace of its own as a spell has its graphics. This table is the whole of it as
 * data: color, width, life, form, and what it does where it lands. The app draws it
 * (`app/fx/styleTraces.ts`); it changes no rule.
 *
 * - **Every ability has one** and the plain blow has none, so that a trace always means a style.
 * - **A shape** marks every hit that lands in it, beside the style's or alone (`shapeMark`): the
 *   bear with three claws in its color (D-1029), the wolf with two thin streaks of pale silver,
 *   there and gone, so that it is seen how fast they come (WP-2.169), the boar with two tusks that
 *   curve up from below (WP-2.170), the stag with the five thin tines of an antler (WP-2.171). The
 *   mark is the shape's and not the critical hit's: every hit of the bärsärk's three is one
 *   (D-1040) and none of the stag's (D-1205), and that a hit is critical is told by its number. A critical hit outside every shape has claws in gold; nothing has it yet.
 * - **A charge** (D-1070) leaves a short streak behind the body for as long as it lasts
 *   (`CHARGE_TRACE`).
 * - **Light, never blood.** No trace is red.
 *
 * Lengths are for a body of 1.8 m and grow with it.
 */
import type { SpellId } from '../classes';
import type { AbilityId, AttackId } from './numbers';

/** The colors of a trace, sRGB: its core, its body, and the rim that fades out. */
export interface TraceColors {
  core: string;
  body: string;
  rim: string;
}

/** What follows the weapon's edge. */
export interface EdgeTrace {
  colors: TraceColors;
  /** How far in from the tip its sheet goes, as a share of the traced edge (0 to 1). */
  width: number;
  /** How thick the line of its outer edge is (m), the soft rim included. */
  line: number;
  /** How long a point of it is seen (s). */
  life: number;
  /** How much of what is behind it hides, where it is densest (0 to 1). */
  dense: number;
  /** Motes shed along it. */
  motes: number;
}

/** What it does where it lands. */
export interface TraceBurst {
  colors: TraceColors;
  /** How high on the struck one's body, as a share of its height. */
  height: number;
  /** How wide the flash is (m), how many sparks fly, and how long both are seen (s). */
  size: number;
  sparks: number;
  life: number;
  /**
   * `star`: a flash with rays. `crescent`: a flat arc round the front of the legs, as wide as
   * `size`.
   */
  form: 'star' | 'crescent';
}

/** A wisp round the legs of one who is slowed, for as long as it is. */
export interface TraceWisp {
  colors: TraceColors;
  /** Its strands, how high the highest goes as a share of the height, and how fast they go round (rad/s). */
  strands: number;
  height: number;
  turn: number;
  /** How thick a strand is, the rim included (m). */
  line: number;
}

/** A sign round the user's own body, which rises and is gone. */
export interface TraceSign {
  colors: TraceColors;
  life: number;
  /** How far it rises, as a share of the height, and how thick its lines are (m). */
  rise: number;
  line: number;
  motes: number;
}

export interface StyleTrace {
  edge?: EdgeTrace;
  burst?: TraceBurst;
  wisp?: TraceWisp;
  sign?: TraceSign;
}

const WARM: TraceColors = { core: '#ffe9a6', body: '#ff9206', rim: '#d65a00' };
const COLD: TraceColors = { core: '#d9f8ff', body: '#2fb0ff', rim: '#1450dc' };
const LEAF: TraceColors = { core: '#f1ffb4', body: '#5fdc34', rim: '#0f8f4c' };

export const STYLE_TRACES: Readonly<Record<AbilityId, StyleTrace>> = {
  /** A broad, bright, warm arc. */
  strike: {
    edge: { colors: WARM, width: 1, line: 0.2, life: 0.38, dense: 1, motes: 14 },
    burst: { colors: WARM, height: 0.62, size: 1.15, sparks: 14, life: 0.34, form: 'star' },
  },
  /** A thin, cold crescent, a second one low at the legs, and a wisp that stays there. */
  hamstring: {
    edge: { colors: COLD, width: 0.42, line: 0.12, life: 0.42, dense: 0.8, motes: 6 },
    burst: { colors: COLD, height: 0.17, size: 1.15, sparks: 7, life: 0.5, form: 'crescent' },
    wisp: { colors: COLD, strands: 3, height: 0.24, turn: 2.6, line: 0.1 },
  },
  /** A sign round the body that rises and is gone. */
  secondWind: {
    sign: { colors: LEAF, life: 1.5, rise: 0.95, line: 0.11, motes: 18 },
  },
};

/** Every heal's: a warm white over green. */
const MEND: TraceColors = { core: '#fffbe6', body: '#8fdc7a', rim: '#2f7a4a' };
/** What makes stronger: gold. */
const GIFT: TraceColors = { core: '#fffbe0', body: '#f2c85a', rim: '#8a5a1a' };
const FLETCH: TraceColors = { core: '#fffaf0', body: '#d8c7a0', rim: '#6d5a3a' };
const STONE: TraceColors = { core: '#f4efe6', body: '#a8937a', rim: '#43372d' };
const SPORE: TraceColors = { core: '#f0ffd2', body: '#8bbf2f', rim: '#33501a' };
const SICK: TraceColors = { core: '#f6f3c8', body: '#a7a63a', rim: '#4b4a1c' };
/** The colors of each spell: the slowing one's are the cut's that slows (WP-2.206). */
export const SPELL_COLORS: Readonly<Record<SpellId, TraceColors>> = {
  shardStrike: { core: '#ffe9ff', body: '#cf4ae2', rim: '#56209c' },
  shardBolt: { core: '#fff3e0', body: '#e8742c', rim: '#7a2316' },
  heavyStrike: { core: '#f3e8ff', body: '#8f5cf0', rim: '#2e1f86' },
  greatBolt: { core: '#fffbe0', body: '#f0b428', rim: '#8a4210' },
  slowingStrike: COLD,
  shardBurst: { core: '#fff3e0', body: '#e8742c', rim: '#7a2316' },
  heavyBurst: { core: '#f3e8ff', body: '#8f5cf0', rim: '#2e1f86' },
  slowingBurst: COLD,
  ringBurst: { core: '#ffe9ff', body: '#cf4ae2', rim: '#56209c' },
  drain: { core: '#e2fff5', body: '#19b394', rim: '#0b4a58' },
  // The cave's: stone, and what grows in the dark.
  stoneStrike: STONE,
  stoneBolt: STONE,
  blight: SPORE,
  blightCloud: SPORE,
  disease: SICK,
  diseaseCloud: SICK,
  weakness: { core: '#ffe3e0', body: '#c43d4b', rim: '#4c1030' },
  clumsiness: { core: '#fdf3d4', body: '#b98a2e', rim: '#4d3010' },
  sloth: { core: '#e6ecff', body: '#5a6fc0', rim: '#1f2357' },
  shardArmor: { core: '#f2ffff', body: '#5cc3d6', rim: '#1d4a6b' },
  ward: { core: '#ffffff', body: '#a9c4f5', rim: '#3a4c94' },
  travel: LEAF,
  burst: LEAF,
  smallHeal: MEND,
  heal: MEND,
  greatHeal: MEND,
  groupHeal: MEND,
  spreadHeal: MEND,
  instantHeal: MEND,
  giveHealth: MEND,
  renewal: MEND,
  groupRenewal: MEND,
  cure: { core: '#ffffff', body: '#bdf0e4', rim: '#2f7a78' },
  instantGroupHeal: MEND,
  lendArmor: GIFT,
  lendStrength: GIFT,
  lendConstitution: GIFT,
  lendDexterity: GIFT,
  lendMight: GIFT,
  lendGrace: GIFT,
  lendInsight: GIFT,
  lendEdge: GIFT,
  hardArmor: GIFT,
  haste: GIFT,
  ownMight: GIFT,
  ownEdge: GIFT,
  groupHaste: GIFT,
  keenEdge: GIFT,
  thorns: { core: '#fff0ea', body: '#e0764a', rim: '#5a2320' },
  lendThorns: { core: '#fff0ea', body: '#e0764a', rim: '#5a2320' },
  raise: { core: '#ffffff', body: '#ffe08a', rim: '#8a6a24' },
  // Night, the ground, and a flash: asleep, rooted, stunned.
  sleep: { core: '#f0f0ff', body: '#7f8fe6', rim: '#272a6b' },
  root: { core: '#f3ecd0', body: '#9a8447', rim: '#3c3016' },
  stun: { core: '#fffde8', body: '#ffd84a', rim: '#7d5a10' },
  sleepCrowd: { core: '#f0f0ff', body: '#7f8fe6', rim: '#272a6b' },
  sleepRound: { core: '#f0f0ff', body: '#7f8fe6', rim: '#272a6b' },
  rootCrowd: { core: '#f3ecd0', body: '#9a8447', rim: '#3c3016' },
  stunCrowd: { core: '#fffde8', body: '#ffd84a', rim: '#7d5a10' },
  wake: { core: '#ffffff', body: '#ffe9b0', rim: '#7f8fe6' },
  shot: FLETCH,
  closeShot: FLETCH,
  powerShot: { core: '#fff3d0', body: '#e8a13a', rim: '#7a4212' },
  longShot: { core: '#f0fbff', body: '#9cc7d8', rim: '#35586b' },
};

/** What an arrow leaves behind it on its way. */
export const arrowTrace = (spell: SpellId): EdgeTrace => ({
  colors: SPELL_COLORS[spell],
  width: 0,
  line: 0.05,
  life: 0.03,
  dense: 0.7,
  motes: 0,
});
/** The flash where a spell strikes. */
export const spellBurst = (spell: SpellId): TraceBurst => ({
  colors: SPELL_COLORS[spell],
  height: 0.62,
  size: 1.3,
  sparks: 16,
  life: 0.36,
  form: 'star',
});

/** The flash where a charm takes hold, and the smaller one where a ward turns a blow (WP-2.213). */
export const charmBurst = (spell: SpellId, small = false): TraceBurst => ({
  colors: SPELL_COLORS[spell],
  height: 0.55,
  size: small ? 0.9 : 1.15,
  sparks: small ? 8 : 12,
  life: 0.45,
  form: 'crescent',
});

/** Strokes beside the weapon's own path as a hit lands: a shape's mark, or a critical hit's claws. */
export interface ClawTrace {
  claws: number;
  /** Between two of them, and from the weapon's own path (m). */
  apart: number;
  off: number;
  line: number;
  /** They are torn through the air in this time, and seen until `life` (s). */
  tear: number;
  life: number;
  /** How long a stretch of the weapon's path they follow, and how much of it after the landing (s). */
  reach: number;
  into: number;
  sparks: number;
}

/** Three claws: the bear's, and those of a critical hit that no shape has a part in. */
export const CRITICAL_TRACE: ClawTrace = {
  claws: 3,
  apart: 0.24,
  off: 0.2,
  line: 0.52,
  tear: 0.07,
  life: 0.5,
  reach: 0.15,
  into: 0.075,
  sparks: 8,
};
/** The colors of a critical hit's claws outside every shape. */
export const CRITICAL_COLORS: TraceColors = { core: '#ffeab8', body: '#d8b060', rim: '#8a6a34' };

/** Two tusks on the struck one, which go by no weapon's path. */
export interface TuskTrace {
  /** Their middle, as a share of the struck one's height. */
  height: number;
  /** How far they part, come up, and reach toward the striker (m). */
  apart: number;
  rise: number;
  deep: number;
  line: number;
  /** They are there in this time, and seen until `life` (s). */
  tear: number;
  life: number;
  sparks: number;
}

/**
 * The mark of every hit that lands while its fighter is in a shape by the rules, and its colors:
 * strokes beside the weapon's path, or tusks.
 */
export interface ShapeMark {
  strokes?: ClawTrace;
  tusks?: TuskTrace;
  colors: TraceColors;
}

/** What a charge leaves behind the body: lines, each how far to its side (radii), how high (share of
 * the height) and how long a point of it is seen (s). */
export interface ChargeTrace {
  colors: TraceColors;
  line: number;
  /** The longest a point of it is seen (s). */
  life: number;
  dense: number;
  lines: readonly (readonly [out: number, high: number, life: number])[];
}

/** Each shape's own, by its id. One without a row has a critical hit's claws. */
const MARKS: Readonly<Record<string, ShapeMark>> = {
  bear: {
    strokes: CRITICAL_TRACE,
    // What glows in its coat, not the coat, which may be black: bone in a dark brown, which stands
    // out beside the strike's own orange.
    colors: { core: '#ffe6c2', body: '#7d3c10', rim: '#2e1405' },
  },
  // Its next blow comes 1.8 s later at the soonest: each is gone long before that.
  wolf: {
    strokes: {
      claws: 2,
      apart: 0.13,
      off: 0.05,
      line: 0.17,
      tear: 0.05,
      life: 0.26,
      reach: 0.13,
      into: 0.05,
      sparks: 0,
    },
    // Without a hue: the Hamstring cut's is the only cold trace.
    colors: { core: '#fbfaf5', body: '#c6c6c0', rim: '#83837d' },
  },
  // Ivory, and the ochre of the ground it roots in: lighter and yellower than the bear's bone.
  boar: {
    tusks: {
      height: 0.6,
      apart: 0.34,
      rise: 0.5,
      deep: 0.42,
      line: 0.34,
      tear: 0.07,
      life: 0.45,
      sparks: 6,
    },
    colors: { core: '#fff3d2', body: '#a8823f', rim: '#4d3a1c' },
  },
  // The tines of an antler: five strokes close together, where the bear has three broad ones.
  // The violet of heather, which no other trace has: green would be lost on the grass.
  stag: {
    strokes: {
      claws: 5,
      apart: 0.15,
      off: 0.1,
      line: 0.27,
      tear: 0.06,
      life: 0.42,
      reach: 0.15,
      into: 0.07,
      sparks: 4,
    },
    colors: { core: '#f0e4f3', body: '#9464a4', rim: '#42294c' },
  },
};

/** The dust it raises, caught in the light: pale, and gone within a quarter of a second. */
export const CHARGE_TRACE: ChargeTrace = {
  colors: { core: '#f3e7cd', body: '#cdb68d', rim: '#8f7b58' },
  line: 0.13,
  life: 0.24,
  dense: 0.6,
  lines: [
    [-1.05, 0.3, 0.17],
    [1.05, 0.34, 0.2],
    [-1.15, 0.6, 0.24],
    [1.15, 0.56, 0.18],
    [0.1, 0.8, 0.22],
  ],
};

export const shapeMark = (shape: string | null): ShapeMark | null =>
  (shape !== null && MARKS[shape]) || null;

/** The trace of an attack; null for the plain blow. */
export const traceOf = (attack: AttackId): StyleTrace | null =>
  attack === 'auto' || attack === 'spell' ? null : STYLE_TRACES[attack];
