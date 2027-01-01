/**
 * What color a house's slots take (P-065, stage 4): drawn from the style pack's palette by the
 * house's wealth, state and seed, with the settlement's own rock for its stone.
 */
import type { Rng } from '../../../core/rng';
import { RockKind } from '../../geology/rocks';
import { SLOTS } from './composeTypes';
import type { RoofRule, Slot, StylePack } from './stylePack';
import type { House } from './types';

/**
 * Building stone per `RockKind` (sRGB): the rock's first two shades as the terrain draws them
 * (render/world/terrain/rockPaint.ts, `ROCK_SHADES`), mixed and a little dulled by weather.
 * A cover has no stone to cut, so its houses stand on fieldstone of its color.
 */
export const BUILDING_STONE: readonly string[] = [
  '#9D9486', // none: the engine's own stone
  '#A39C92', // granite
  '#87827B', // gneiss
  '#7B7D70', // schist
  '#5A606A', // slate
  '#B4B8BB', // quartzite
  '#CBC7BD', // marble
  '#B4966C', // sandstone
  '#7A6E61', // shale
  '#BFB8A6', // limestone
  '#C8C0AC', // dolomite
  '#C3AEA6', // evaporite
  '#4C4844', // basalt
  '#B3A27B', // tuff
  '#66715E', // serpentine
  '#97846E', // conglomerate
  '#8E826D', // alluvium
  '#A5946E', // loess
  '#8C8477', // till
  '#8A857B', // ash fall
  '#B09A6E', // dune sand
];

const DEFAULTS: Record<Slot, string> = {
  post: '#5A4632',
  board: '#8A6A45',
  plaster: '#D8CDB8',
  stone: '#9D9486',
  thatch: '#93804F',
  ridge: '#7C6739',
  shingle: '#756B5E',
  turf: '#647239',
  paint: '#7E4038',
  iron: '#2C2A28',
  pane: '#C99A5E',
  cloth: '#C8B48A',
  canvas: '#C8B48A',
  leaf: '#5E6B3C',
  earth: '#6B5A44',
};

export type Rgb = [number, number, number];

export function rgbOf(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexOf(c: Readonly<Rgb>): string {
  const b = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${b(c[0])}${b(c[1])}${b(c[2])}`;
}

/** A color brought toward another by `t`. */
export function toward(hex: string, other: string, t: number): string {
  const a = rgbOf(hex);
  const b = rgbOf(other);
  return hexOf([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

/** A color a little lighter or darker and warmer or cooler: no two houses match. */
export function jitter(hex: string, r: Rng, value = 0.06, warmth = 0.025): string {
  const v = 1 + r.range(-value, value);
  const w = r.range(-warmth, warmth);
  const c = rgbOf(hex);
  return hexOf([c[0] * v * (1 + w), c[1] * v, c[2] * v * (1 - w)]);
}

/** A palette is ordered from the poorest or oldest to the richest or freshest. */
function byWealth(list: readonly string[], wealth: number, r: Rng): string {
  const at = Math.max(0, Math.min(0.999, wealth + r.range(-0.3, 0.3)));
  return list[Math.floor(at * list.length)]!;
}

const SOOT = '#231F1C';
const CHAR = '#2E2A26';
const GRAYED = '#7F7A6C';
const MOSS = '#5C6340';

/** The slots a fire blackens, in how far each goes. */
const BURNS: Partial<Record<Slot, number>> = {
  post: 0.85,
  board: 0.8,
  plaster: 0.55,
  stone: 0.45,
  thatch: 0.8,
  ridge: 0.8,
  shingle: 0.75,
  turf: 0.5,
  paint: 0.85,
};

/** The house's colors. `roof` is its roof's rule, whose own tints win over the slot's palette. */
export function houseColors(
  house: House,
  pack: StylePack,
  stone: RockKind,
  roof: RoofRule | null,
  r: Rng,
): Record<Slot, string> {
  const out = { ...DEFAULTS };
  const fresh = house.state === 'new' ? 0.35 : house.state === 'abandoned' ? -0.5 : 0;
  for (const slot of SLOTS) {
    const f = r.fork(slot);
    const list =
      roof?.slot === slot && roof.tints?.length ? roof.tints : (pack.palette[slot] ?? []);
    if (list.length) {
      // Paint is a matter of taste once a house can afford any.
      const c =
        slot === 'paint' && house.wealth > 0.3 && list.length > 1
          ? f.pick(list.slice(1))
          : byWealth(list, house.wealth + fresh, f);
      out[slot] = c;
    }
    if (slot === 'plaster' && house.stuff?.plaster) out.plaster = house.stuff.plaster;
    if (slot === 'stone' && stone !== RockKind.None) out.stone = BUILDING_STONE[stone]!;
    out[slot] = jitter(out[slot], f);
  }
  // The ridge's palette is straw; a roof of anything else is capped with its own boards or sods.
  if (roof?.slot && roof.slot !== 'thatch') out.ridge = toward(out[roof.slot], out.post, 0.35);
  weather(house, out);
  return out;
}

/** What the state does to every color. */
function weather(house: House, c: Record<Slot, string>): void {
  const all = (slots: readonly Slot[], to: string, t: number) => {
    for (const s of slots) c[s] = toward(c[s], to, t);
  };
  switch (house.state) {
    case 'burnt':
      for (const s of SLOTS) if (BURNS[s]) c[s] = toward(c[s], CHAR, BURNS[s]);
      c.pane = SOOT;
      break;
    case 'abandoned':
      all(['board', 'post', 'paint', 'plaster'], GRAYED, 0.35);
      all(['thatch', 'shingle', 'ridge', 'stone'], MOSS, 0.3);
      c.pane = '#3A362F';
      break;
    case 'ruined':
      all(['board', 'post', 'paint', 'plaster'], GRAYED, 0.5);
      all(['stone', 'thatch', 'shingle'], MOSS, 0.3);
      c.pane = '#3A362F';
      break;
    default:
  }
}
