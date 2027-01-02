/**
 * Skins (P-084): how the interface looks and nothing else. A skin is one JSON file of colors, corners,
 * borders, fonts and how icons are drawn; where windows stand (`layout.ts`) and what the slots hold
 * (`game/bars`) are kept apart from it.
 *
 * **Text one can read** (D-1515). A window's background can be thinned out, and the world comes through:
 * snow, night, bright grass. `outlined` says from which background on its ink needs an outline of the
 * background's color, which it then reads against whatever lies behind.
 */
import contrast from './skins/contrast.json';
import fjord from './skins/fjord.json';
import night from './skins/night.json';
import vellum from './skins/vellum.json';

/** The colors a slot's tile may have, by what is in it. */
export const TILES = ['plain', 'blue', 'violet', 'green', 'gold', 'red'] as const;
export type Tile = (typeof TILES)[number];

const COLORS = [
  /** A window's background, a card on it, its text and its lesser text, its border. */
  'back',
  'panel',
  'ink',
  'soft',
  'edge',
  /** What is on or open, and the text on that; the border of what is chosen. */
  'accent',
  'accentInk',
  'chosen',
  /** Text without a window, its headings, and what lies behind it or outlines it. */
  'words',
  'wordsTitle',
  'shade',
  /** A cell of the group and its text; the empty part of a bar. */
  'cell',
  'cellInk',
  'trough',
  'health',
  'hurt',
  'low',
  'endurance',
  'mana',
  'thinMana',
  'learned',
  'enemy',
  'friend',
  'tileInk',
] as const;
type Color = (typeof COLORS)[number];

export interface Skin extends Readonly<Record<Color, string>> {
  readonly name: string;
  /** The tile that stands for it on its card, beside its background and accent. */
  readonly swatch: Tile;
  readonly names: Readonly<Record<'enemy' | 'chief' | 'friend' | 'taken', string>>;
  readonly tiles: Readonly<Record<Tile, string>>;
  /** Corners in px. */
  readonly corner: {
    readonly shape: 'round' | 'bevel';
    readonly large: number;
    readonly small: number;
  };
  readonly border: { readonly thin: number; readonly strong: number };
  readonly fonts: { readonly text: string; readonly title: string };
  /** The stroke in a square of 24; a tile is filled with its color or has it for a border. */
  readonly icons: {
    readonly weight: number;
    readonly ends: 'round' | 'butt';
    readonly tile: 'filled' | 'outlined';
  };
}

export const SKINS = { vellum, night, fjord, contrast } as unknown as Readonly<
  Record<'vellum' | 'night' | 'fjord' | 'contrast', Skin>
>;
export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as readonly SkinId[];
export const isSkin = (x: unknown): x is SkinId => typeof x === 'string' && Object.hasOwn(SKINS, x);

/** The skin as the style sheet's variables. */
export function skinVars(s: Skin): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const c of COLORS) vars[`--${c}`] = s[c];
  for (const [k, v] of Object.entries(s.names)) vars[`--name-${k}`] = v;
  for (const [k, v] of Object.entries(s.tiles)) vars[`--tile-${k}`] = v;
  vars['--corner'] = `${s.corner.large}px`;
  vars['--corner-small'] = `${s.corner.small}px`;
  vars['--corner-shape'] = s.corner.shape;
  vars['--thin'] = `${s.border.thin}px`;
  vars['--strong'] = `${s.border.strong}px`;
  vars['--font'] = `'${s.fonts.text}', Optima, Candara, 'Gill Sans', sans-serif`;
  vars['--font-title'] = `'${s.fonts.title}', 'Iowan Old Style', Palatino, Georgia, serif`;
  vars['--stroke'] = String(s.icons.weight);
  vars['--stroke-ends'] = s.icons.ends;
  return vars;
}

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** The relative luminance of WCAG 2. */
const luminance = (c: Rgb): number => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** How well one color reads on another, 1 to 21 (WCAG 2). */
export const contrastOf = (ink: string, on: string): number =>
  ratio(luminance(rgb(ink)), luminance(rgb(on)));

/** What may lie behind a window, at its worst: snow, a night, grass in the sun. */
export const GROUNDS = { snow: '#fbfdff', night: '#04060a', grass: '#a6cf4a' } as const;
/** The least contrast for text of this size. */
export const READABLE = 4.5;

/** How text of color `ink` reads on `back` drawn over the world at `opacity`, on the worst ground. */
export function worstOver(ink: string, back: string, opacity: number): number {
  const b = rgb(back);
  return Math.min(
    ...Object.values(GROUNDS).map((ground) => {
      const g = rgb(ground);
      const mix = b.map((v, i) => v * opacity + g[i] * (1 - opacity)) as unknown as Rgb;
      return ratio(luminance(rgb(ink)), luminance(mix));
    }),
  );
}

/** Whether a window's text needs its outline at this background (D-1515). */
export const outlined = (s: Skin, opacity: number): boolean =>
  Math.min(worstOver(s.ink, s.back, opacity), worstOver(s.soft, s.back, opacity)) < READABLE;
