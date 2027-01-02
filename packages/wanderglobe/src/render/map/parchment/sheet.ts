/**
 * What the parchment map (WP-2.295) draws, as plain data: `gather.ts` reads it from a world on the
 * page's thread, and the worker's pens (`drawSheet.ts`) turn it into a picture. Everything lies in
 * the sheet's own plane: meters east (x) and north (y) of its middle.
 */

/** Polylines: points `[offsets[k], offsets[k + 1])` of line k, x and y interleaved. */
export interface SheetLines {
  points: Float32Array;
  offsets: Uint32Array;
}

/** What a tree sign stands for. */
export const TreeSign = { Broadleaf: 0, Conifer: 1, Palm: 2, Acacia: 3 } as const;
export type TreeSign = (typeof TreeSign)[keyof typeof TreeSign];

/** What covers open ground, where that has a sign of its own. */
export const OpenSign = { None: 0, Sand: 1, Marsh: 2, Ice: 3, Heath: 4 } as const;
export type OpenSign = (typeof OpenSign)[keyof typeof OpenSign];

/** Ways, the widest first. */
export const WaySign = {
  Main: 0,
  Local: 1,
  Track: 2,
  Path: 3,
  Trail: 4,
  Old: 5,
} as const;
export type WaySign = (typeof WaySign)[keyof typeof WaySign];
/** How a stretch of a way runs. */
export const WayForm = { Ground: 0, Bridge: 1, Tunnel: 2, Water: 3 } as const;
export type WayForm = (typeof WayForm)[keyof typeof WayForm];

/** What a roof stands for; the later ones win where a sheet has no room for all. */
export const HouseSign = {
  Shed: 0,
  Barn: 1,
  House: 2,
  Craft: 3,
  Inn: 4,
  Smithy: 5,
  Mill: 6,
  Hall: 7,
  Temple: 8,
  Keep: 9,
} as const;
export type HouseSign = (typeof HouseSign)[keyof typeof HouseSign];

/** Small things with a sign of their own in and about a settlement. */
export const MarkSign = { Well: 0, Fire: 1, Market: 2, Tower: 3, Tree: 4, Practice: 5 } as const;
export type MarkSign = (typeof MarkSign)[keyof typeof MarkSign];

/**
 * What a place is, as a sign drawn at it (`signs.ts`): houses of a settlement, and the marks that a
 * game sets; `sought` is a star, `place` a plain point.
 */
export type PlaceSign =
  | 'inn'
  | 'smithy'
  | 'mill'
  | 'hall'
  | 'temple'
  | 'shrine'
  | 'camp'
  | 'animals'
  | 'monsters'
  | 'sought'
  | 'place';

/** Values per roof: x, y, the ridge's cosine and sine, half its length, half its width, `HouseSign`. */
export const HOUSE_FIELDS = 7;
/** Values per fence: x0, y0, x1, y1, kind (0 a fence, 1 a hedge, 2 a stone wall). */
export const FENCE_FIELDS = 5;

export interface SheetPlace {
  name: string;
  /** 0 a city, 1 a town, 2 a village, 3 a hamlet. */
  tier: number;
  x: number;
  y: number;
  /** How far its houses reach from there (m). */
  radius: number;
  /** Whether its houses are known; without them it is drawn as a few roofs for its size. */
  planned: boolean;
  houses: Float32Array;
  streets: SheetLines;
  /** Half the width of each street (m). */
  streetHalf: Float32Array;
  /** Closed rings of the ground its people use, with `plotUse`: 0 a croft or yard, 1 a garden or orchard, 2 a square. */
  plots: SheetLines;
  plotUse: Uint8Array;
  fences: Float32Array;
  /** The standing wall's runs; its towers (x, y, radius) and gates (x, y, angle, half length). */
  walls: SheetLines;
  palisade: boolean;
  towers: Float32Array;
  gates: Float32Array;
  /** Middle lines of jetties and decks: x0, y0, x1, y1, half width. */
  jetties: Float32Array;
  /** x, y, `MarkSign`. */
  marks: Float32Array;
  /** Houses and places with a word beside them where the sheet is large enough. */
  words: { x: number; y: number; text: string; weight: number; sign: PlaceSign | null }[];
}

/**
 * What a name belongs to: a river's line; a lake or bay at its middle; a peak; a stretch of land
 * whose middle lies here; a wonder; a wood, a plain or hills the sheet lies in; the sea it looks
 * on; and where a way leads that leaves the sheet.
 */
export type NameSign = 'river' | 'water' | 'peak' | 'land' | 'sign' | 'area' | 'sea' | 'way';
export interface SheetName {
  text: string;
  sign: NameSign;
  x: number;
  y: number;
  /** 0..1, larger first. */
  weight: number;
  /** A river's own line, along which its name is written. */
  line?: Float32Array;
}

/** What the world could not give when the sheet was gathered. */
export type ParchmentLack = 'ground' | 'streams' | 'roads' | 'paths' | 'plans';

export interface ParchmentSheet {
  /** For the pens' hand alone. */
  seed: string;
  /** The side of the framed ground (m). */
  side: number;
  /** The grid's samples per side and their spacing (m); row 0 is the southernmost, centered on the middle. */
  n: number;
  cell: number;
  height: Float32Array;
  /** Depth of a lake or the sea (m); at most 0 on dry land. */
  depth: Float32Array;
  /** The cover's grid, twice as coarse: samples per side, the trees' cover 0..1, `TreeSign` and `OpenSign`. */
  coverN: number;
  cover: Float32Array;
  treeSign: Uint8Array;
  openSign: Uint8Array;
  /** Rivers and streams with their width (m) at every point. */
  rivers: SheetLines;
  riverWidth: Float32Array;
  /** Per river line: 1 where it carries water only after rain. */
  riverDry: Uint8Array;
  /** Waterfalls: x, y, drop (m). */
  falls: Float32Array;
  ways: SheetLines;
  waySign: Uint8Array;
  wayForm: Uint8Array;
  /** Plowed and bounded fields: rings, the direction of their furrows (rad from east; NaN: none) and their edge (0 none, 1 hedge, 2 wall, 3 fence). */
  fields: SheetLines;
  furrows: Float32Array;
  fieldEdge: Uint8Array;
  places: SheetPlace[];
  /** Old stones: x, y, and the height (m) of each. */
  stones: Float32Array;
  names: SheetName[];
  /** The caller's own marks, with how far the ground reaches that each means (m; 0: a point). */
  marks: { x: number; y: number; reach: number; text: string; sign: PlaceSign }[];
}

/** Collects polylines. */
export class LineList {
  private readonly xy: number[] = [];
  private readonly ends: number[] = [0];
  get count(): number {
    return this.ends.length - 1;
  }
  get open(): number {
    return this.xy.length / 2 - this.ends[this.ends.length - 1]!;
  }
  point(x: number, y: number): void {
    this.xy.push(x, y);
  }
  /** Ends the line; one of fewer than `least` points is dropped, and false returned. */
  end(least = 2): boolean {
    const from = this.ends[this.ends.length - 1]!;
    if (this.xy.length / 2 - from < least) {
      this.xy.length = from * 2;
      return false;
    }
    this.ends.push(this.xy.length / 2);
    return true;
  }
  add(points: ArrayLike<number>, least = 2): boolean {
    for (let i = 0; i < points.length; i++) this.xy.push(points[i]!);
    return this.end(least);
  }
  done(): SheetLines {
    return { points: Float32Array.from(this.xy), offsets: Uint32Array.from(this.ends) };
  }
}

/** Line k of `l`: a view of its x, y pairs. */
export const lineOf = (l: SheetLines, k: number): Float32Array =>
  l.points.subarray(l.offsets[k]! * 2, l.offsets[k + 1]! * 2);

/** The sheet's buffers, to hand over to the worker. */
export function sheetBuffers(s: ParchmentSheet): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>();
  const look = (v: unknown) => {
    if (ArrayBuffer.isView(v)) found.add(v.buffer as ArrayBuffer);
    else if (Array.isArray(v)) v.forEach(look);
    else if (v && typeof v === 'object') Object.values(v).forEach(look);
  };
  look(s);
  return [...found];
}
