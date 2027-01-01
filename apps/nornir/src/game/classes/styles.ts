/**
 * The styles of the Viking's lines (WP-2.197; P-066, part C): the sixteen places of each pattern line
 * (`pattern.ts`) with a name, what they add and what they do to a foe; and the shield's ten, which
 * have ranks of their own. All go with the swing.
 *
 * A style grows with its line (Niklas, 2026-12-27; D-1282): what it adds and what it leaves on a foe go
 * by how far the line is trained, however early the style was learned, and a new one is for a new
 * opening or, at any time, the stronger. So the original has it since its version 1.38, but that there
 * the first style of a line stays as it is. `LINE_STYLES` has each as it is when it is learned, for the
 * plain fighter's level, and `stylesOf` as it is with its bearer.
 *
 * How strong and how long an effect is by the rank are the original's figures, read off the maker's
 * pages of 24 classes: 169 styles that wound, slow the swing, snare or stun. What a style adds is
 * given there in words alone (`GROWTH`), and the points for the words are ours. The names are ours.
 */
import { WEAPON_LINE } from './lines';
import type { Build } from './build';
import { shareAt } from './build';
import { ranksAt, weaponRank } from './guard';
import { STYLE_LINES, STYLE_RANKS } from './pattern';
import type { Effect, Opening } from './pattern';
import { CLASSES } from './sheets';
import { along } from '../rules';
import type { WeaponTypeId } from '../rules';

export type StyleLineId = keyof typeof STYLE_LINES | 'shield';
/** A style by its line and the rank it is learned at. */
export type LineStyleId = `${StyleLineId}.${number}`;

/** What a style does to whom it hits, beyond its damage. */
export type StyleEffect =
  /** Points at every tick, for so long (s). */
  | { kind: 'bleed'; points: number; lasts: number }
  /** The foe's swing is the longer by this share. */
  | { kind: 'slowSwing'; share: number; lasts: number }
  /** The foe goes at this share of its speed. */
  | { kind: 'snare'; factor: number; lasts: number }
  | { kind: 'stun'; lasts: number }
  /** Of its anger: a taunt adds to it (`COMBAT.anger`), and what calms does nothing (D-1269). */
  | { kind: 'taunt' | 'calm' };

export type StyleOpening = Exclude<Opening, number> | { after: LineStyleId };

export interface LineStyle {
  id: LineStyleId;
  line: StyleLineId;
  rank: number;
  name: string;
  opens: StyleOpening;
  does?: StyleEffect;
  /** What it adds to a blow for each second of the swing (points), as `COMBAT.abilities.strike.base`. */
  base: number;
  /** Vigor for each second of the swing. */
  vigorPerSecond: number;
}

/** What a style adds for each second of the swing, by the pages' word for it. `medium` is _Strike_'s. */
export const GROWTH = { none: 0, veryLow: 13, low: 26, medium: 39, high: 58 } as const;
/** The vigor a second of the swing: 10 is what comes back in one. */
const FATIGUE = { low: 7, medium: 10 } as const;

type Steps = readonly (readonly [rank: number, value: number])[];
/** What a table of steps has at a rank, straight from one step to the next, in whole numbers. */
const step = (steps: Steps, rank: number): number => Math.round(along(steps, rank));

/** By rank: what a wound costs at each tick, a swing's delay in percent, the seconds of a snare and a stun. */
const BLEED: Steps = [
  [1, 8],
  [12, 14],
  [25, 20],
  [44, 26],
  [50, 32],
];
const SLOW_SWING: Steps = [
  [1, 16],
  [8, 19],
  [18, 21],
  [25, 26],
  [39, 30],
  [50, 34],
];
const SNARE: Steps = [
  [1, 11],
  [12, 12],
  [15, 14],
  [21, 15],
  [29, 19],
  [50, 23],
];
const STUN: Steps = [
  [1, 3],
  [8, 4],
  [12, 5],
  [29, 6],
  [34, 7],
  [44, 8],
  [50, 9],
];
/** All but a snare last this long (s), and a snare takes this share of the speed. */
const LASTS = 20;
const SNARED = 0.6;

function effect(does: Effect, rank: number): StyleEffect {
  switch (does) {
    case 'bleed':
      return { kind: 'bleed', points: step(BLEED, rank), lasts: LASTS };
    case 'slowSwing':
      return { kind: 'slowSwing', share: step(SLOW_SWING, rank) / 100, lasts: LASTS };
    case 'snare':
      return { kind: 'snare', factor: SNARED, lasts: step(SNARE, rank) };
    case 'stun':
      return { kind: 'stun', lasts: step(STUN, rank) };
    default:
      return { kind: does };
  }
}

/** The word for what a style adds: what most of the original's of its kind and rank have. */
function growth(opens: Opening, does: Effect | undefined, rank: number): keyof typeof GROWTH {
  if (does === 'calm') return 'none';
  if (does === 'taunt') return 'medium';
  if (opens === 'any') return rank === 1 ? 'veryLow' : rank >= 34 ? 'high' : 'low';
  if (opens === 'side' || opens === 'behind' || opens === 'front')
    return rank >= 44 ? 'high' : 'medium';
  if (typeof opens === 'number') return rank < 8 ? 'low' : rank < 34 ? 'medium' : 'high';
  return 'high';
}

const NAMES: Readonly<Record<keyof typeof STYLE_LINES, readonly string[]>> = {
  sword: [
    'Cut',
    'Red edge',
    'Backstroke',
    'Turned blade',
    'Lowered point',
    'Knee cut',
    'Long furrow',
    'Pommel blow',
    'Bright challenge',
    'Reaping arc',
    'Forehand press',
    'Old scar',
    'Broad stroke',
    'Answering steel',
    'Temple blow',
    'Harvest stroke',
  ],
  axe: [
    'Chop',
    'Second chop',
    'Backcut',
    'Loud chop',
    'Quiet haft',
    'Shin chop',
    'Felling chop',
    'Heel notch',
    'Bark stripper',
    'Hooked guard',
    'Numbing edge',
    'Notched limb',
    'Timber stroke',
    'Deep notch',
    'Stump blow',
    'Windfall',
  ],
  hammer: [
    'Knock',
    'Second knock',
    'Nail',
    'Anvil ring',
    'Short swing',
    'Soft knock',
    'Driven nail',
    'Ankle tap',
    'Bent guard',
    'Ember blow',
    'Heavy air',
    'Wedge',
    'Forge stroke',
    'Bell blow',
    'Quenching blow',
    'Broken gate',
  ],
  spear: [
    'Thrust',
    'Second thrust',
    'Thigh thrust',
    'Beckoning point',
    'Lingering point',
    'Lowered shaft',
    'Crowding shaft',
    'Catching shaft',
    'Straight through',
    'Trailing thrust',
    'Barbed point',
    'Shaft’s answer',
    'Long reach',
    'Tripping shaft',
    'Butt strike',
    'Winter thrust',
  ],
  twoWeapons: [
    'Left and right',
    'Right and left',
    'Slipping cut',
    'Loud pair',
    'Slipstream',
    'Quiet pair',
    'Crossed shins',
    'Twin furrows',
    'Tangled arms',
    'Whirl',
    'Raking pair',
    'Twin rakes',
    'Wide pair',
    'Sidestep',
    'Closing shears',
    'Landslide',
  ],
};

const id = (line: StyleLineId, rank: number): LineStyleId => `${line}.${rank}`;

function pattern(line: keyof typeof STYLE_LINES): LineStyle[] {
  return STYLE_LINES[line].places.map(({ opens, ...p }: { opens: Opening; does?: Effect }, i) => {
    const rank = STYLE_RANKS[i];
    const defense = opens === 'parry' || opens === 'evade' || opens === 'block';
    const place = opens === 'side' || opens === 'behind' || opens === 'front';
    return {
      id: id(line, rank),
      line,
      rank,
      name: NAMES[line][i],
      opens: typeof opens === 'number' ? { after: id(line, STYLE_RANKS[opens]) } : opens,
      ...(p.does ? { does: effect(p.does, rank) } : {}),
      base: GROWTH[growth(opens, p.does, rank)],
      vigorPerSecond: defense || place ? FATIGUE.low : FATIGUE.medium,
    };
  });
}

/**
 * The shield's, the Warrior's by rank, opening and seconds of stun. Its sweep at rank 41 strikes all
 * around and waits for what strikes many (part H).
 */
const SHIELD: readonly (readonly [
  number,
  string,
  Exclude<Opening, number>,
  number,
  keyof typeof GROWTH,
])[] = [
  [1, 'Push', 'any', 0, 'veryLow'],
  [3, 'Rim tap', 'any', 2, 'veryLow'],
  [8, 'Boss blow', 'block', 3, 'high'],
  [13, 'Edge blow', 'side', 4, 'medium'],
  [18, 'Shut door', 'block', 5, 'high'],
  [23, 'Rim to the back', 'behind', 6, 'medium'],
  [29, 'Barred door', 'block', 7, 'high'],
  [35, 'Side gate', 'side', 8, 'medium'],
  [42, 'Iron door', 'any', 9, 'medium'],
  [50, 'Falling gate', 'block', 10, 'high'],
];

export const LINE_STYLES: Readonly<Record<StyleLineId, readonly LineStyle[]>> = {
  sword: pattern('sword'),
  axe: pattern('axe'),
  hammer: pattern('hammer'),
  spear: pattern('spear'),
  twoWeapons: pattern('twoWeapons'),
  shield: SHIELD.map(([rank, name, opens, stun, word]) => ({
    id: id('shield', rank),
    line: 'shield' as const,
    rank,
    name,
    opens,
    ...(stun > 0 ? { does: { kind: 'stun' as const, lasts: stun } } : {}),
    base: GROWTH[word],
    vigorPerSecond: FATIGUE.medium,
  })),
};

/** The seconds of the shield's stuns by its rank: every style of it stuns as long. */
const SHIELD_STUN: Steps = SHIELD.filter(([, , , stun]) => stun > 0).map(([at, , , stun]) => [
  at,
  stun,
]);

/** A style as it is with its line trained to `rank`. */
export function grownStyle(style: LineStyle, rank: number): LineStyle {
  const { does, line } = style;
  return {
    ...style,
    base: style.base * shareAt(rank).blow,
    ...(does?.kind === 'stun' && line === 'shield'
      ? { does: { ...does, lasts: step(SHIELD_STUN, rank) } }
      : does
        ? { does: effect(does.kind, rank) }
        : {}),
  };
}

/** The styles of one of its class's lines that one has by its level, whatever is in its hands. */
export function lineStyles(of: Build, line: StyleLineId): LineStyle[] {
  if (!CLASSES[of.class].lines.includes(line)) return [];
  const weapon = Object.values(WEAPON_LINE).includes(line);
  const rank = weapon ? weaponRank(of) : (ranksAt(of)[line] ?? 0);
  return LINE_STYLES[line].filter((s) => s.rank <= rank).map((s) => grownStyle(s, rank));
}

/** The styles one of a class has by its level with that in its hands, as they are with it. */
export function stylesOf(
  of: Build,
  { weapons, shield }: { weapons: readonly WeaponTypeId[]; shield: boolean },
): LineStyle[] {
  const held = weapons.length > 0 ? WEAPON_LINE[weapons[0]] : null;
  return [
    ...(held && held in STYLE_LINES ? lineStyles(of, held as StyleLineId) : []),
    ...(weapons.length > 1 ? lineStyles(of, 'twoWeapons') : []),
    ...(shield ? lineStyles(of, 'shield') : []),
  ];
}
