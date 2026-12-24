/**
 * What a style looks like in the air (WP-2.166, D-1030): a style, an ability of melee, is melee's
 * magic, and draws a trace of its own as a spell has its graphics. This table is the whole of it as
 * data: color, width, life, form, and what it does where it lands. The app draws it
 * (`app/fx/styleTraces.ts`); it changes no rule.
 *
 * - **Every ability has one** and the plain blow has none, so that a trace always means a style.
 * - **A critical hit** has a mark of its own beside the style's (D-1029): three claws in the
 *   beast's color. A plain blow that is critical has the claws alone.
 * - **Light, never blood.** No trace is red.
 *
 * Lengths are for a body of 1.8 m and grow with it.
 */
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

/** The claws of a critical hit; their colors are the beast's (`clawColors`). */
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

/** A shape's own color in the air: what glows in its coat, not the coat, which may be black. */
const BEASTS: Readonly<Record<string, TraceColors>> = {
  // Bone in a dark brown, which stands out beside the strike's own orange.
  bear: { core: '#ffe6c2', body: '#7d3c10', rim: '#2e1405' },
};
const ANY_BEAST: TraceColors = { core: '#ffeab8', body: '#d8b060', rim: '#8a6a34' };

export const clawColors = (shape: string | null): TraceColors =>
  (shape !== null && BEASTS[shape]) || ANY_BEAST;

/** The trace of an attack; null for the plain blow. */
export const traceOf = (attack: AttackId): StyleTrace | null =>
  attack === 'auto' ? null : STYLE_TRACES[attack];
