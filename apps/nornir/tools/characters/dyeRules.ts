/**
 * The materials of each set, where to find one of each in its texture, and what each part dyes
 * them as (P-051). The chest pieces take the arms' sleeves with them, so a sleeve goes into the
 * accent, the one channel its body leaves for it.
 */
import type { DyeChannel } from '../../src/game/items';
import type { MaterialRule, PartRule } from './dye';

export interface OutfitRules {
  materials: readonly MaterialRule[];
  parts: readonly PartRule[];
  /** The part whose colors stand for the set's. */
  main: string;
  /** An island that is this much of one material is all of it. */
  whole: number;
}

// prettier-ignore
export const RANGER: OutfitRules = {
  main: 'Male_Ranger_Body',
  whole: 0.5,
  materials: [
    { name: 'cloth', at: [[0.22, 0.31], [0.13, 0.35], [0.66, 0.41], [0.76, 0.6], [0.36, 0.34]] },
    { name: 'undercloth', at: [[0.13, 0.83], [0.4, 0.83], [0.37, 0.43], [0.62, 0.66]] },
    { name: 'lining', at: [[0.389, 0.25], [0.012, 0.4]], keep: true },
    { name: 'leather', at: [[0.05, 0.2], [0.35, 0.13], [0.85, 0.16]] },
    { name: 'dark leather', at: [[0.2, 0.62], [0.19, 0.51], [0.04, 0.6]] },
    { name: 'quilt', at: [[0.37, 0.035], [0.17, 0.03], [0.68, 0.04], [0.79, 0.07]] },
    { name: 'metal', at: [[0.53, 0.21], [0.69, 0.17]], metal: true },
  ],
  parts: [
    { part: 'Ranger_Body', channels: { cloth: 'primary', quilt: 'secondary', leather: 'secondary', metal: 'metal' } },
    { part: 'Ranger_Arms', channels: { undercloth: 'accent', leather: 'primary' } },
    { part: 'Ranger_Arms_Bracer', channels: { leather: 'primary', 'dark leather': 'secondary', metal: 'metal' } },
    { part: 'Ranger_Body_Belts', channels: { leather: 'primary', 'dark leather': 'secondary', metal: 'metal' } },
    { part: 'Ranger_Feet_Boots', channels: { leather: 'primary', 'dark leather': 'secondary', metal: 'metal' } },
    { part: 'Ranger_Feet_KneePads', channels: { leather: 'primary', 'dark leather': 'secondary', metal: 'metal' } },
    { part: 'Ranger_Head_Hood', channels: { cloth: 'primary', lining: 'secondary' } },
    { part: 'Ranger_Legs', channels: { undercloth: 'primary', leather: 'secondary' } },
    { part: 'Ranger_Acc_Pauldron', channels: { leather: 'secondary', metal: 'metal' } },
  ],
};

// prettier-ignore
export const PEASANT: OutfitRules = {
  main: 'Male_Peasant_Body',
  whole: 0.85,
  materials: [
    { name: 'linen', at: [[0.25, 0.6], [0.83, 0.2], [0.2, 0.7]] },
    { name: 'band', at: [[0.1875, 0.775], [0.4125, 0.55]], keep: true },
    { name: 'trousers', at: [[0.52, 0.8], [0.64, 0.42], [0.25, 0.25], [0.74, 0.8]] },
    { name: 'mustard', at: [[0.5, 0.55], [0.07, 0.17], [0.86, 0.62], [0.37, 0.93]] },
    { name: 'boot', at: [[0.51, 0.3]] },
    { name: 'leather', at: [[0.67, 0.2], [0.13, 0.22], [0.36, 0.36], [0.37, 0.7]] },
    { name: 'violet', at: [[0.4, 0.17], [0.86, 0.79]] },
    { name: 'metal', at: [[0.832, 0.882], [0.31, 0.79]], metal: true },
  ],
  parts: [
    { part: 'Male_Peasant_Body', channels: { linen: 'primary', leather: 'secondary', metal: 'metal', band: 'accent' } },
    { part: 'Male_Peasant_Arms', channels: { violet: 'accent', leather: 'secondary', metal: 'metal' } },
    { part: 'Female_Peasant_Body', channels: { mustard: 'primary', leather: 'secondary', metal: 'metal', linen: 'accent' } },
    { part: 'Female_Peasant_Arms', channels: { linen: 'accent', leather: 'primary', metal: 'metal' } },
    { part: 'Peasant_Legs', channels: { trousers: 'primary', metal: 'metal' } },
    { part: 'Peasant_Feet', channels: { boot: 'primary', leather: 'secondary', metal: 'metal' } },
  ],
};

/** The first is the skin and the second the underwear, as the channels are numbered. */
// prettier-ignore
const SKIN = { name: 'skin', at: [[0.19, 0.1], [0.19, 0.02], [0.45, 0.6], [0.85, 0.6], [0.31, 0.38], [0.1875, 0.268], [0.72, 0.06], [0.16, 0.25]] } as const;
export const BODY_MATERIALS: Record<'Male' | 'Female', readonly MaterialRule[]> = {
  Male: [
    SKIN,
    {
      name: 'underwear',
      at: [
        [0.6, 0.54],
        [0.4, 0.95],
        [0.1, 0.4],
      ],
      keep: true,
    },
  ],
  Female: [
    SKIN,
    {
      name: 'underwear',
      at: [
        [0.56, 0.51],
        [0.33, 0.95],
        [0.1, 0.775],
        [0.05, 0.363],
        [0.245, 0.363],
      ],
      keep: true,
    },
  ],
};

/** The middle of the painted mouth in both bodies' textures (u, v), and a radius within the lips. */
export const LIPS: readonly [number, number, number] = [0.185, 0.268, 0.012];

type Span = readonly [number, number];

export interface PropsRules {
  /** Places are given in the sheet they are in. `empty` is what no prop draws. */
  materials: readonly (Omit<MaterialRule, 'at'> & {
    at: readonly (readonly [string, number, number])[];
  })[];
  /** Rectangles of the trim sheets; together they cover the atlas. */
  regions: readonly {
    name: string;
    sheet: string;
    u: Span;
    v: Span;
    channels: Readonly<Record<string, DyeChannel>>;
  }[];
  /**
   * What the packs' props use, for `partColors`. `tint` is the vertex color the author lays over
   * a channel (linear): the bronze of the weapons is in no texture.
   */
  parts: Readonly<
    Record<
      string,
      {
        regions: Readonly<Record<string, readonly DyeChannel[]>>;
        tint?: Partial<Record<DyeChannel, readonly [number, number, number]>>;
      }
    >
  >;
}

const P = 'T_Trim_Props';
const M = 'T_Trim_Metal';
const F = 'T_Trim_Furniture';
const C = 'T_Trim_Cloth';
const BRONZE = [0.72, 0.25, 0.01] as const;

// prettier-ignore
export const PROPS: PropsRules = {
  materials: [
    { name: 'pages', at: [[P, 0.15, 0.05], [P, 0.5, 0.05]] },
    { name: 'leather', at: [[P, 0.3, 0.12], [P, 0.5, 0.165], [P, 0.48, 0.56]], keep: true },
    { name: 'cover', at: [[P, 0.17, 0.22], [P, 0.52, 0.25], [P, 0.95, 0.3], [P, 0.22, 0.42]] },
    { name: 'ornament', at: [[P, 0.33, 0.29], [P, 0.5, 0.24], [P, 0.64, 0.4]], keep: true },
    { name: 'pale', at: [[P, 0.1, 0.55], [P, 0.85, 0.5], [P, 0.4, 0.45]] },
    { name: 'gold', at: [[P, 0.03, 0.7], [P, 0.25, 0.7], [P, 0.38, 0.77], [P, 0.1, 0.8]] },
    { name: 'wood', at: [[P, 0.3, 0.95], [P, 0.6, 0.93]] },
    { name: 'plank', at: [[F, 0.3, 0.65]] },
    { name: 'rope', at: [[F, 0.3, 0.95]] },
    { name: 'canvas', at: [[C, 0.8, 0.6]] },
    { name: 'metal', at: [], metal: true },
    { name: 'empty', at: [[F, 0.8, 0.8], [C, 0.7, 0.75], [C, 0.3, 0.7]], keep: true },
  ],
  regions: [
    { name: 'pages', sheet: P, u: [0, 1], v: [0, 0.0915], channels: { pages: 'secondary' } },
    { name: 'strap', sheet: P, u: [0, 1], v: [0.0915, 0.1825], channels: { leather: 'secondary' } },
    { name: 'cover', sheet: P, u: [0, 1], v: [0.1825, 0.4345], channels: { cover: 'primary', ornament: 'accent' } },
    { name: 'pouch', sheet: P, u: [0, 1], v: [0.4345, 0.64], channels: { pale: 'primary', leather: 'secondary', metal: 'metal' } },
    { name: 'gold', sheet: P, u: [0, 0.4125], v: [0.64, 0.83], channels: { gold: 'accent', metal: 'metal' } },
    { name: 'metal', sheet: P, u: [0.4125, 1], v: [0.64, 0.83], channels: { metal: 'metal', pale: 'metal' } },
    { name: 'metal low', sheet: P, u: [0, 1], v: [0.83, 0.8935], channels: { metal: 'metal', gold: 'accent', pale: 'metal' } },
    { name: 'haft', sheet: P, u: [0, 1], v: [0.8935, 1], channels: { wood: 'primary' } },
    { name: 'iron', sheet: M, u: [0, 1], v: [0, 1], channels: { metal: 'metal' } },
    { name: 'plank', sheet: F, u: [0, 1], v: [0.55, 0.9045], channels: { plank: 'primary', empty: 'primary' } },
    { name: 'rope', sheet: F, u: [0, 1], v: [0.9045, 1], channels: { rope: 'secondary' } },
    { name: 'canvas', sheet: C, u: [0.62, 1], v: [0.5, 0.78], channels: { canvas: 'primary', empty: 'primary' } },
    { name: 'banner', sheet: C, u: [0, 0.62], v: [0.5, 0.78], channels: { empty: 'primary' } },
  ],
  parts: {
    Sword_Bronze: { regions: { strap: ['secondary'], metal: ['metal'] }, tint: { metal: BRONZE, secondary: [0.21, 0.07, 0.04] } },
    Axe_Bronze: { regions: { haft: ['primary'], metal: ['metal'] }, tint: { metal: BRONZE } },
    Pickaxe_Bronze: { regions: { haft: ['primary'], metal: ['metal'] }, tint: { metal: BRONZE } },
    Shield_Wooden: { regions: { plank: ['primary'], strap: ['secondary'], iron: ['metal'] }, tint: { metal: [0.28, 0.28, 0.36] } },
    Table_Knife: { regions: { iron: ['metal'] } },
    Torch_Metal: { regions: { iron: ['metal'] } },
    Bag: { regions: { canvas: ['primary'], rope: ['secondary'] } },
    Pouch_Large: { regions: { pouch: ['primary'], strap: ['secondary'], iron: ['metal'] } },
    Book_5: { regions: { cover: ['primary', 'accent'], pages: ['secondary'] }, tint: { primary: [0.02, 0.04, 0.07], accent: [0.02, 0.04, 0.07] } },
    Rope_1: { regions: { rope: ['secondary'] } },
  },
};
