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
    ['undyed', 'Undyed', 'Linen', '#c0ae8b'],
    ['chalk', 'Chalk', 'Linen', '#d6c9ae'],
    ['madder', 'Madder', 'Wool', '#8c372d'],
    ['rust', 'Rust', 'Wool', '#9a5532'],
    ['ochre', 'Ochre', 'Wool', '#ad8745'],
    ['moss', 'Moss', 'Wool', '#626d3b'],
    ['pine', 'Pine', 'Wool', '#365443'],
    ['woad', 'Woad', 'Wool', '#355c82'],
    ['dusk', 'Dusk', 'Linen', '#4e4a77'],
    ['heather', 'Heather', 'Wool', '#785179'],
    ['slate', 'Slate', 'Wool', '#55606a'],
    ['soot', 'Soot', 'Wool', '#383639'],
  ],
  leather: [
    ['tan', 'Tan', 'Leather', '#96693f'],
    ['chestnut', 'Chestnut', 'Leather', '#6f432c'],
    ['umber', 'Umber', 'Leather', '#523b2c'],
    ['grey', 'Grey', 'Leather', '#6b655d'],
    ['black', 'Black', 'Leather', '#35312f'],
    ['oxblood', 'Oxblood', 'Leather', '#63312b'],
  ],
  metal: [
    ['iron', 'Iron', 'Iron', '#6c6d6f'],
    ['steel', 'Steel', 'Steel', '#8e959b'],
    ['darkIron', 'Dark Iron', 'Iron', '#48494e'],
    ['bronze', 'Bronze', 'Bronze', '#8c683c'],
    ['copper', 'Copper', 'Copper', '#87502f'],
    ['silver', 'Silver', 'Silver', '#b3b6b5'],
    ['gold', 'Gold', 'Gold', '#b08d4a'],
  ],
  wood: [
    ['oak', 'Oak', 'Oak', '#7e5f3e'],
    ['ash', 'Ash', 'Ash', '#957d56'],
    ['yew', 'Yew', 'Yew', '#7d5131'],
    ['pine', 'Pine', 'Pine', '#957347'],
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
  // Cloth and leather take the color of the road (a red that only paled would be pink), metal browns with rust, wood silvers, bone yellows.
  cloth: { toward: '#6f6450', amount: 0.42, roughen: 0.05 },
  leather: { toward: '#6d5f4d', amount: 0.4, roughen: 0.15 },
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
  /** Where it begins, from the edge, and how wide it is (m). */
  inset: number;
  width: number;
  /** How often the pattern repeats along the edge (m); 0 for an unbroken band. */
  repeat: number;
  /** What is drawn at each repeat. */
  figure: 'band' | 'dash' | 'dot' | 'wave' | 'rune';
  /** The word a name uses. */
  word: string;
}

const trim = (
  word: string,
  figure: TrimTreatment['figure'],
  channel: DyeChannel | null,
  [strength, inset, width, repeat]: readonly [number, number, number, number],
): TrimTreatment => ({ word, figure, channel, strength, inset, width, repeat });

/** The trims, plainest first. */
export const TRIMS: Readonly<Record<TrimId, TrimTreatment>> = {
  none: trim('', 'band', null, [0, 0, 0, 0]),
  stitched: trim('Stitched', 'dash', 'accent', [0.9, 0.012, 0.011, 0.04]),
  banded: trim('Banded', 'band', 'accent', [0.95, 0, 0.026, 0]),
  studded: trim('Studded', 'dot', 'metal', [1, 0.006, 0.026, 0.055]),
  filigree: trim('Chased', 'wave', 'metal', [1, 0.004, 0.044, 0.1]),
  runed: trim('Runed', 'rune', 'accent', [1, 0.006, 0.044, 0.046]),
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

/**
 * The materials a style prefers, by stuff, each in a place of its own: the cloths are `CLOTHS`
 * (its color, a light one, a dark one and one that stands against them), the leathers its main
 * and its second, the metals the one it forges and the one it fits. Of the others the first is
 * its signature.
 */
export type StylePalette = Record<MaterialKind, string[]>;
export const CLOTHS = ['main', 'light', 'dark', 'accent'] as const;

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

/** Distinct picks of a list. */
function pickSome(r: Rng, from: readonly string[], n: number): string[] {
  const left = [...from];
  const out: string[] = [];
  while (out.length < n && left.length > 0) out.push(left.splice(r.int(left.length), 1)[0]);
  return out;
}

/**
 * Cloths that look well together, in the order of `CLOTHS`. A draw of four would seldom: what makes
 * a people's dress its own is one color worn in the same place by all of them.
 */
const SCHEMES: readonly string[] = [
  'madder undyed soot ochre',
  'madder chalk slate woad',
  'rust undyed pine ochre',
  'rust chalk soot woad',
  'ochre undyed soot madder',
  'ochre chalk pine rust',
  'moss undyed soot rust',
  'moss chalk slate ochre',
  'pine undyed soot ochre',
  'pine chalk slate madder',
  'woad undyed soot ochre',
  'woad chalk slate rust',
  'dusk undyed soot ochre',
  'dusk chalk slate heather',
  'heather undyed slate moss',
  'heather chalk soot ochre',
  'slate chalk soot madder',
  'soot undyed slate madder',
];
/** The metals a suit and a blade are forged of, and those its fittings may be of. */
const FORGED = ['metal.iron', 'metal.steel', 'metal.darkIron', 'metal.bronze'] as const;
const FITTED = ['metal.bronze', 'metal.copper', 'metal.silver', 'metal.gold'] as const;

export function deriveStyle(seed: WorldSeed, id: string, kind?: 'culture'): CultureStyle;
export function deriveStyle(seed: WorldSeed, id: string, kind: 'faction'): FactionStyle;
export function deriveStyle(
  seed: WorldSeed,
  id: string,
  kind: 'culture' | 'faction' = 'culture',
): GearStyle {
  const r = rng(seed, 'nornir-gear').fork(`style/${kind}/${id}`);
  const two = (k: MaterialKind) => pickSome(r.fork(`palette/${k}`), materialsOf(k), 2);
  const m = r.fork('palette/metal');
  const forged = m.pick(FORGED);
  const palette: StylePalette = {
    cloth: r
      .fork('palette/cloth')
      .pick(SCHEMES)
      .split(' ')
      .map((c) => `cloth.${c}`),
    leather: two('leather'),
    metal: [forged, m.pick(FITTED.filter((x) => x !== forged))],
    wood: two('wood'),
    bone: two('bone'),
    gem: two('gem'),
  };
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
