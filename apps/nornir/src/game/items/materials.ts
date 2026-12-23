/**
 * What gear is made of and how it looks (P-051): the dye materials, the treatments of wear and
 * trim, and the style a faction or a culture gives its gear.
 *
 * Colors are sRGB hex, muted as if mixed from earth and plant pigments, to sit in the painted
 * world (visual-style.md, Part I). An item stores material ids; `itemPalette` resolves them, with
 * the item's wear and trim, to the few colors the character's mesh indexes. All of it is data and
 * tuning values.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { ARMOR_WEIGHTS, DYE_CHANNELS, MATERIAL_KINDS, STYLE_VERSION, TRIM_IDS } from './types';
import type { ArmorWeight, DyeChannel, Item, MaterialKind, TrimId } from './types';

export interface DyeMaterial {
  id: string;
  kind: MaterialKind;
  /** Its color in a name: "Madder", "Oak". */
  label: string;
  /** Its stuff in a plain name: "Wool", "Oak". */
  stuff: string;
  color: string;
  /** Surface roughness and metalness, 0..1, for the lit material. */
  roughness: number;
  metalness: number;
}

const SURFACE: Readonly<Record<MaterialKind, { roughness: number; metalness: number }>> = {
  cloth: { roughness: 0.95, metalness: 0 },
  leather: { roughness: 0.75, metalness: 0 },
  metal: { roughness: 0.45, metalness: 0.8 },
  wood: { roughness: 0.8, metalness: 0 },
  bone: { roughness: 0.6, metalness: 0 },
  gem: { roughness: 0.2, metalness: 0 },
};

/** [name in the id, color word, stuff word, color]. */
const TABLE: Readonly<
  Record<MaterialKind, readonly (readonly [string, string, string, string])[]>
> = {
  cloth: [
    ['undyed', 'Undyed', 'Linen', '#c9bda3'],
    ['chalk', 'Chalk', 'Linen', '#dad3c3'],
    ['madder', 'Madder', 'Wool', '#97493f'],
    ['rust', 'Rust', 'Wool', '#a5674a'],
    ['ochre', 'Ochre', 'Wool', '#b8955a'],
    ['moss', 'Moss', 'Wool', '#6f7a4c'],
    ['pine', 'Pine', 'Wool', '#47604f'],
    ['woad', 'Woad', 'Wool', '#4d6a86'],
    ['dusk', 'Dusk', 'Linen', '#5f5a7d'],
    ['heather', 'Heather', 'Wool', '#866a85'],
    ['slate', 'Slate', 'Wool', '#626b73'],
    ['soot', 'Soot', 'Wool', '#413f42'],
  ],
  leather: [
    ['tan', 'Tan', 'Leather', '#a27c56'],
    ['chestnut', 'Chestnut', 'Leather', '#7b5038'],
    ['umber', 'Umber', 'Leather', '#5b4535'],
    ['grey', 'Grey', 'Leather', '#77716a'],
    ['black', 'Black', 'Leather', '#3d3936'],
    ['oxblood', 'Oxblood', 'Leather', '#6b3e38'],
  ],
  metal: [
    ['iron', 'Iron', 'Iron', '#7d7f82'],
    ['steel', 'Steel', 'Steel', '#a3a9ae'],
    ['darkIron', 'Dark Iron', 'Iron', '#55575c'],
    ['bronze', 'Bronze', 'Bronze', '#94744c'],
    ['copper', 'Copper', 'Copper', '#a5714f'],
    ['silver', 'Silver', 'Silver', '#c2c4c1'],
    ['gold', 'Gold', 'Gold', '#c0a05c'],
  ],
  wood: [
    ['oak', 'Oak', 'Oak', '#8f7150'],
    ['ash', 'Ash', 'Ash', '#b7a07c'],
    ['yew', 'Yew', 'Yew', '#9a6447'],
    ['pine', 'Pine', 'Pine', '#ab8a5f'],
    ['bogOak', 'Bog Oak', 'Oak', '#4d4138'],
  ],
  bone: [
    ['ivory', 'Pale Bone', 'Bone', '#d8ccb0'],
    ['antler', 'Antler', 'Antler', '#ab9475'],
    ['dark', 'Dark Bone', 'Bone', '#6e6254'],
  ],
  gem: [
    ['amber', 'Amber', 'Amber', '#c08d47'],
    ['garnet', 'Garnet', 'Garnet', '#8c3f49'],
    ['jade', 'Jade', 'Jade', '#5c8f77'],
    ['lapis', 'Lapis', 'Lapis', '#466296'],
    ['amethyst', 'Amethyst', 'Amethyst', '#7a5f9a'],
    ['moonstone', 'Moonstone', 'Moonstone', '#aebccb'],
  ],
};

/** Every material by id: `kind.name`. */
export const DYE_MATERIALS: Readonly<Record<string, DyeMaterial>> = Object.fromEntries(
  MATERIAL_KINDS.flatMap((kind) =>
    TABLE[kind].map(([name, label, stuff, color]) => {
      const id = `${kind}.${name}`;
      return [id, { id, kind, label, stuff, color, ...SURFACE[kind] }];
    }),
  ),
);

/** The material ids of a kind, in the table's order. */
export function materialsOf(kind: MaterialKind): readonly string[] {
  return TABLE[kind].map(([name]) => `${kind}.${name}`);
}

/** The metals too soft or dear for a whole suit or blade: fittings only. */
export const FITTING_METALS: readonly string[] = ['metal.copper', 'metal.silver', 'metal.gold'];

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (c: Rgb): string =>
  '#' +
  c
    .map((x) =>
      Math.round(Math.max(0, Math.min(255, x)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** Mixes two hex colors in sRGB; `t` 0 gives the first. */
export function mixHex(a: string, b: string, t: number): string {
  const p = parseHex(a);
  const q = parseHex(b);
  return toHex([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
}

/** What full wear does to each stuff: the color it goes toward, how far, and the roughness added. */
export const WEAR_TREATMENT: Readonly<
  Record<MaterialKind, { toward: string; amount: number; roughen: number }>
> = {
  // Cloth fades to dust, leather greys, metal browns with rust, wood silvers, bone yellows.
  cloth: { toward: '#a59d8c', amount: 0.45, roughen: 0.05 },
  leather: { toward: '#8f8373', amount: 0.4, roughen: 0.15 },
  metal: { toward: '#6f5846', amount: 0.5, roughen: 0.35 },
  wood: { toward: '#8d8779', amount: 0.45, roughen: 0.1 },
  bone: { toward: '#a08e69', amount: 0.35, roughen: 0.15 },
  gem: { toward: '#77756f', amount: 0.2, roughen: 0.3 },
};

/** How a trim is drawn along the pieces' edges. */
export interface TrimTreatment {
  /** The channel whose color the edge takes; none for a plain edge. */
  channel: DyeChannel | null;
  /** How far the edge goes from the primary color to the channel's (0..1). */
  strength: number;
  /** The edge's width on the piece (m). */
  width: number;
  /** How often the pattern repeats along the edge (m); 0 for an unbroken band. */
  repeat: number;
  /** The word a name uses. */
  word: string;
}

/** The trims, plainest first. */
export const TRIMS: Readonly<Record<TrimId, TrimTreatment>> = {
  none: { channel: null, strength: 0, width: 0, repeat: 0, word: '' },
  stitched: { channel: 'secondary', strength: 0.7, width: 0.008, repeat: 0.02, word: 'Stitched' },
  banded: { channel: 'secondary', strength: 0.9, width: 0.025, repeat: 0, word: 'Banded' },
  studded: { channel: 'metal', strength: 1, width: 0.012, repeat: 0.04, word: 'Studded' },
  filigree: { channel: 'metal', strength: 1, width: 0.02, repeat: 0.09, word: 'Chased' },
  runed: { channel: 'accent', strength: 1, width: 0.03, repeat: 0.06, word: 'Runed' },
};

/** A color ready to draw. */
export interface ResolvedMaterial {
  color: string;
  roughness: number;
  metalness: number;
}

/** A material at a wear of 0..1. */
export function wornMaterial(id: string, wear: number): ResolvedMaterial | null {
  const m = Object.hasOwn(DYE_MATERIALS, id) ? DYE_MATERIALS[id] : undefined;
  if (!m) return null;
  const w = Math.max(0, Math.min(1, wear));
  const t = WEAR_TREATMENT[m.kind];
  return {
    color: mixHex(m.color, t.toward, t.amount * w),
    roughness: Math.min(1, m.roughness + t.roughen * w),
    metalness: m.metalness * (1 - 0.5 * w),
  };
}

/** The colors of an item: one row per dye channel, and its trimmed edge. */
export interface ItemPalette {
  channels: Record<DyeChannel, ResolvedMaterial>;
  /** The edge's color and the treatment that draws it; null for a plain edge. */
  trim: (ResolvedMaterial & { treatment: TrimTreatment }) | null;
}

/**
 * An item's colors with its wear and trim. A channel the item has no material for takes the
 * primary's, and an item without any draws in undyed cloth, so a part never lacks a color.
 */
export function itemPalette(item: Pick<Item, 'materials' | 'wear' | 'trim'>): ItemPalette {
  const at = (c: DyeChannel): ResolvedMaterial | null => {
    const id = item.materials[c];
    return id === undefined ? null : wornMaterial(id, item.wear);
  };
  const primary = at('primary') ?? wornMaterial('cloth.undyed', item.wear)!;
  const channels = Object.fromEntries(DYE_CHANNELS.map((c) => [c, at(c) ?? primary])) as Record<
    DyeChannel,
    ResolvedMaterial
  >;
  const treatment = TRIMS[item.trim];
  if (!treatment.channel) return { channels, trim: null };
  const edge = channels[treatment.channel];
  return {
    channels,
    trim: { ...edge, color: mixHex(primary.color, edge.color, treatment.strength), treatment },
  };
}

/** The materials a style prefers, by stuff: the first of each is its signature. */
export type StylePalette = Record<MaterialKind, string[]>;

/**
 * How a people's or a faction's gear looks. A culture gives cut and habit, a faction its colors;
 * both are the same record, told apart by `kind`. The history simulation will write real ones.
 */
export interface GearStyle {
  v: 1;
  id: string;
  kind: 'culture' | 'faction';
  palette: StylePalette;
  trim: TrimId;
  /** How much each armor weight is favored; the generator uses their shares. */
  weights: Record<ArmorWeight, number>;
  /**
   * Added to an item's wear, as a share of the most its rarity shows: below 0 for a people that
   * keeps its gear bright (−0.3..0.3).
   */
  wearBias: number;
}
export type CultureStyle = GearStyle & { kind: 'culture' };
export type FactionStyle = GearStyle & { kind: 'faction' };

/** Two or three distinct picks of a list. */
function pickSome(r: Rng, from: readonly string[], n: number): string[] {
  const left = [...from];
  const out: string[] = [];
  while (out.length < n && left.length > 0) out.push(left.splice(r.int(left.length), 1)[0]);
  return out;
}

/** A style invented from the world's seed and an id: a stub until the history writes them. */
export function deriveStyle(seed: WorldSeed, id: string, kind?: 'culture'): CultureStyle;
export function deriveStyle(seed: WorldSeed, id: string, kind: 'faction'): FactionStyle;
export function deriveStyle(
  seed: WorldSeed,
  id: string,
  kind: 'culture' | 'faction' = 'culture',
): GearStyle {
  const r = rng(seed, 'nornir-gear').fork(`style/${kind}/${id}`);
  const palette = Object.fromEntries(
    MATERIAL_KINDS.map((k) => [
      k,
      pickSome(r.fork(`palette/${k}`), materialsOf(k), k === 'cloth' ? 3 : 2),
    ]),
  ) as StylePalette;
  // A suit needs one metal that can carry it, whatever the fittings are.
  if (palette.metal.every((m) => FITTING_METALS.includes(m))) palette.metal.push('metal.iron');
  const w = r.fork('weights');
  return {
    v: STYLE_VERSION,
    id,
    kind,
    palette,
    trim: r.fork('trim').pick(TRIM_IDS.slice(1)),
    weights: Object.fromEntries(
      ARMOR_WEIGHTS.map((a) => [a, Math.round(w.range(0.3, 2) * 100) / 100]),
    ) as Record<ArmorWeight, number>,
    // Adding 0 turns −0, which JSON does not keep, into 0.
    wearBias: Math.round(r.fork('wear').range(-0.25, 0.25) * 100) / 100 + 0,
  };
}
