/**
 * The map's and the timeline's colors, in light and dark. Fills are worked out in OKLab, where a
 * step in lightness looks the same in every hue, so the dark theme's fills are the light ones
 * lowered by a quarter and keep their distances from each other.
 */
import { BASES, kindsOf, raceName } from '../../history/record/kinds';
import type { Base, PeopleKind } from '../../history/record/kinds';
import type { Aspect } from '../../history/record/types';

export type Rgb = [r: number, g: number, b: number];
type Lab = [l: number, a: number, b: number];

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function toLab([r8, g8, b8]: Rgb): Lab {
  const [r, g, b] = [linear(r8 / 255), linear(g8 / 255), linear(b8 / 255)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromLab([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const byte = (x: number): number =>
    Math.round(255 * gamma(Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0))));
  return [
    byte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    byte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    byte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export const hex = (h: string): Rgb => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
export const css = ([r, g, b]: Rgb, alpha = 1): string =>
  alpha === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const p = toLab(a);
  const q = toLab(b);
  return fromLab([0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * t) as Lab);
}
export function lighten(c: Rgb, by: number): Rgb {
  const [l, a, b] = toLab(c);
  return fromLab([l + by, a, b]);
}

/** WCAG's contrast ratio. */
export function contrast(a: Rgb, b: Rgb): number {
  const y = (c: Rgb): number =>
    0.2126 * linear(c[0] / 255) + 0.7152 * linear(c[1] / 255) + 0.0722 * linear(c[2] / 255);
  const [hi, lo] = [y(a), y(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Twenty-four fills for realms, muted enough to carry black names and brown borders and kept off
 * the sea's pale blue. Annealed for the largest least distance between any two, as seen with
 * normal vision, protanopia and deuteranopia: 5.6 and 4.1 (OKLab × 100). That is as far as 24
 * go, and less than identity by color alone asks for, so realms are named on the map.
 */
const REALMS = [
  '#d4a47d',
  '#9277b8',
  '#e4cfe8',
  '#7b8d70',
  '#f0d589',
  '#8ea7d8',
  '#9fc0b3',
  '#cac072',
  '#c3e2b9',
  '#ad8694',
  '#b6734d',
  '#7796b6',
  '#66b0b5',
  '#baa35a',
  '#d2919d',
  '#f2bc97',
  '#c2c4e5',
  '#b06d95',
  '#9f987a',
  '#99d8c1',
  '#f4a19c',
  '#c28953',
  '#8a8ed1',
  '#b2b1d5',
].map(hex);

/**
 * Three realms and up to three neutral sides share the map, so these are farther apart than the realms': at least 11
 * in OKLab (×100) between any two with red or green weakness, 18 without; the first three most.
 */
const FACTIONS = ['#b19ff1', '#73d1b1', '#ad5e6d', '#447ab9', '#db984f', '#efe6b4'].map(hex);

export interface Theme {
  dark: boolean;
  surface: Rgb;
  /** Text on the surface: names, and what is less. */
  ink: Rgb;
  soft: Rgb;
  /** Hairlines. */
  line: Rgb;
  /** Selection and the year's hand. */
  accent: Rgb;
  sea: Rgb;
  deep: Rgb;
  coast: Rgb;
  river: Rgb;
  border: Rgb;
  halo: Rgb;
  /** What war, ruin and sickness are drawn in, and the sundered god's power. */
  war: Rgb;
  plague: Rgb;
  shard: Rgb;
  /** Unclaimed land is this, over the ground. */
  wild: Rgb;
}

const LIGHT: Theme = {
  dark: false,
  surface: hex('#faf6ec'),
  ink: hex('#2b2620'),
  soft: hex('#6a6152'),
  line: hex('#ddd4c1'),
  accent: hex('#8c2f1d'),
  sea: hex('#d5dfdf'),
  deep: hex('#2b5594'),
  coast: hex('#6d7f86'),
  river: hex('#7f9cab'),
  border: hex('#4a3527'),
  halo: hex('#fbf8f0'),
  war: hex('#a3271a'),
  plague: hex('#5d6b1c'),
  shard: hex('#5b2a86'),
  wild: hex('#ece5d3'),
};
const DARK: Theme = {
  dark: true,
  surface: hex('#1d1b18'),
  ink: hex('#ece5d8'),
  soft: hex('#a89f8f'),
  line: hex('#3b362f'),
  accent: hex('#e58a6d'),
  sea: hex('#263237'),
  deep: hex('#1d272c'),
  coast: hex('#7d9098'),
  river: hex('#5b7887'),
  border: hex('#e6d9c4'),
  halo: hex('#1b1916'),
  war: hex('#f08a72'),
  plague: hex('#b9c96a'),
  shard: hex('#c9a4ee'),
  wild: hex('#3a362e'),
};
export const themeOf = (dark: boolean): Theme => (dark ? DARK : LIGHT);

const lower = (c: Rgb, by: number): Rgb => {
  const [l, a, b] = toLab(c);
  return fromLab([l - by, a * 0.95, b * 0.95]);
};
const REALMS_DARK = REALMS.map((c) => lower(c, 0.27));
const FACTIONS_DARK = FACTIONS.map((c) => lower(c, 0.2));

export const realmFill = (index: number, dark: boolean): Rgb =>
  (dark ? REALMS_DARK : REALMS)[((index % REALMS.length) + REALMS.length) % REALMS.length];
export const factionFill = (index: number, dark: boolean): Rgb =>
  (dark ? FACTIONS_DARK : FACTIONS)[index % FACTIONS.length];
/**
 * The schools of magic by aspect, any two of which can lie side by side: told apart by the color-blind
 * too (OKLab ΔE at least 9 for all pairs). The shard's own sign stands on the map beside its color.
 */
const SCHOOLS: Readonly<Record<Aspect, Rgb>> = {
  fire: hex('#c23c22'),
  ice: hex('#97d5ea'),
  deep: hex('#3f72a8'),
  storm: hex('#c592ee'),
  stone: hex('#8a847c'),
  bloom: hex('#70bd55'),
  sand: hex('#f6e07a'),
};
const SCHOOL_WILD = { light: hex('#ece5d3'), dark: hex('#3a362e') };
export const schoolColor = (aspect: Aspect, dark: boolean): Rgb =>
  dark ? lower(SCHOOLS[aspect], 0.09) : SCHOOLS[aspect];
/** Land under its two strongest schools: paler where they are weak, and between the two where both are strong. */
export function schoolFill(
  first: readonly [Aspect, number],
  second: readonly [Aspect, number] | null,
  dark: boolean,
): Rgb {
  const wild = toLab(SCHOOL_WILD[dark ? 'dark' : 'light']);
  const mix = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  let c = toLab(schoolColor(first[0], dark));
  if (second && second[1] > 0.5)
    c = mix(c, toLab(schoolColor(second[0], dark)), second[1] / (first[1] + second[1]));
  return fromLab(mix(wild, c, first[1]));
}
/** The land of the tribes, whom no faction has: one gray. */
/** Steps of lightness of a realm's races, those who farm first. */
const RACE_STEPS = {
  light: [0.86, 0.72, 0.6, 0.47, 0.36],
  dark: [0.72, 0.59, 0.47, 0.35, 0.26],
} as const;
const RACE_HUES: Record<Base, readonly [hue: number, turn: number]> = {
  norse: [235, 14],
  celtic: [145, 14],
  english: [75, -16],
};
/**
 * The race's color: its homeland's hue, whoever it lives with now; a step darker for each kind. Humans,
 * at home in every realm, have that of the realm they belong to, and are gray in neutral lands.
 */
export function raceFills(dark: boolean): (race: PeopleKind, base: Base | null) => Rgb {
  const fills = new Map<string, Rgb>([['humans', hex(dark ? '#77736a' : '#aba597')]]);
  for (const base of BASES)
    kindsOf(base).forEach((kind, k) => {
      const [hue, turn] = RACE_HUES[base];
      const a = ((hue + turn * k) * Math.PI) / 180;
      const light = RACE_STEPS[dark ? 'dark' : 'light'][k];
      fills.set(raceName(kind, base), fromLab([light, 0.095 * Math.cos(a), 0.095 * Math.sin(a)]));
    });
  return (race, base) => fills.get(raceName(race, base))!;
}
export const tribeFill = (dark: boolean): Rgb => hex(dark ? '#5d5a54' : '#c3bfb5');

/**
 * Fills for things that descend from each other, cultures and faiths: a family shares a hue, and
 * a daughter is lighter or darker than her mother.
 */
export function familyFills(parents: readonly number[], dark: boolean): Rgb[] {
  const root = (i: number): number => (parents[i] < 0 ? i : root(parents[i]));
  const roots = parents.map((_, i) => root(i));
  const families = [...new Set(roots)];
  const seen = new Map<number, number>();
  // Lightness and hue of the first, second, third … of a family.
  const steps = [
    [0, 0],
    [0.08, 14],
    [-0.08, -12],
    [0.05, -26],
    [-0.04, 26],
    [0.1, -10],
    [-0.11, 10],
  ];
  return parents.map((_, i) => {
    const k = seen.get(roots[i]) ?? 0;
    seen.set(roots[i], k + 1);
    const [dl, dh] = steps[k % steps.length];
    const f = families.indexOf(roots[i]);
    // From violet to teal the long way round, the blues being the sea's; families born one after
    // another stand far apart, and three lightnesses tell those apart whose hues come close.
    const h = ((292 + 255 * ((f * 0.618034) % 1) + dh) * Math.PI) / 180;
    const l = (dark ? 0.47 : 0.75) + dl + [0, 0.05, -0.07][f % 3];
    const c = 0.08;
    return fromLab([l, c * Math.cos(h), c * Math.sin(h)]);
  });
}

/** One hue from the paper to its depth, for how many or how much (0..1). */
export type Ramp = (t: number, dark: boolean) => Rgb;
const rampOf =
  (light: readonly string[], dark: readonly string[]): Ramp =>
  (t, isDark) => {
    const stops = (isDark ? dark : light).map(hex);
    const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(x));
    return mix(stops[k], stops[k + 1], x - k);
  };
export const peopleRamp = rampOf(
  ['#efe8d6', '#dcb98a', '#bd7f4a', '#8b4a27', '#4f2413'],
  ['#2f2b25', '#5f452f', '#94623a', '#cb8f55', '#f6cf95'],
);
export const corruptionRamp = rampOf(
  ['#efe8d6', '#cdb4d0', '#a07bb5', '#6d4493', '#3a1a5c'],
  ['#2f2b25', '#4c3a5c', '#745494', '#a47fcb', '#dcc2f7'],
);

/** The ground by biome, in the order of `BIOMES`: an old map's washes. */
const GROUND = [
  '#c3d1d5', // deep ocean
  '#c9d6d9', // ocean
  '#d5dfdf', // shelf
  '#eef1ef', // sea ice
  '#f3f4f0', // ice sheet
  '#d6d6c4', // tundra
  '#a9b89c', // taiga
  '#d4d3a2', // temperate grassland
  '#aebf90', // temperate forest
  '#98b391', // temperate rainforest
  '#dbcfb4', // cold desert
  '#ead7a9', // hot desert
  '#cfc69a', // shrubland
  '#dccb8c', // savanna
  '#b4be7f', // tropical seasonal forest
  '#8fb07f', // tropical rainforest
  '#c3cda6', // alpine meadow
  '#93b096', // cloud forest
  '#8fae98', // mangrove
  '#d7c1a0', // rocky desert
  '#dcab86', // red rock desert
  '#ddd3bd', // fog desert
  '#c0b898', // moorland and heath
  '#a9bda5', // wetland
].map(hex);
const GROUND_DARK = GROUND.map((c) => {
  const [l, a, b] = toLab(c);
  return fromLab([0.12 + l * 0.38, a * 0.8, b * 0.8]);
});
export const groundOf = (biome: number, dark: boolean): Rgb =>
  (dark ? GROUND_DARK : GROUND)[biome] ?? [128, 128, 128];
