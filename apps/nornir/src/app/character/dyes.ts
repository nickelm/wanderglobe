/**
 * The colors of every character on the page in one small texture (P-051): a row a character,
 * eight texels a piece. It is what lets one material and one pipeline draw them all, and lets a
 * dye change without a new mesh.
 */
import {
  Color,
  DataTexture,
  DataUtils,
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
} from 'three/webgpu';
import { MAX_PIECES } from './plan';
import type { PieceDyes, PieceKind } from './plan';

/** Texels a piece: four dyes (rgb, roughness), their metalness, the trim, and the rest. */
export const TEXELS = 8;
/** The characters there is room for. */
export const ROWS = 128;
export const KINDS: Readonly<Record<PieceKind, number>> = {
  skin: 0,
  eye: 1,
  hair: 2,
  /** A beast's, which is hair as well; its cards look the same from both sides. */
  fur: 2.25,
  gear: 3,
};

/** A piece's kind and, in steps of this, its layer of the texture arrays go in one number. */
export const KIND_STEP = 4;

/** The figures of a trim, by their number in the table. */
export const FIGURES = ['band', 'dash', 'dot', 'wave', 'rune'] as const;

export class DyeTable {
  readonly texture: DataTexture;
  private readonly data = new Uint16Array(ROWS * MAX_PIECES * TEXELS * 4);
  private readonly free = Array.from({ length: ROWS }, (_, i) => ROWS - 1 - i);

  constructor() {
    const t = new DataTexture(this.data, MAX_PIECES * TEXELS, ROWS, RGBAFormat, HalfFloatType);
    t.name = 'character dyes';
    t.minFilter = t.magFilter = NearestFilter;
    t.needsUpdate = true;
    this.texture = t;
  }

  /** A row for one more character. */
  take(): number {
    const row = this.free.pop();
    if (row === undefined) throw new Error(`No more than ${ROWS} characters can be drawn at once`);
    return row;
  }

  release(row: number): void {
    this.free.push(row);
  }

  /** `layerOf` says where a texture set lies in the arrays. */
  write(row: number, pieces: readonly PieceDyes[], layerOf: (set: string) => number): void {
    let o = row * MAX_PIECES * TEXELS * 4;
    const put = (...v: number[]) => {
      for (const x of v) this.data[o++] = DataUtils.toHalfFloat(x);
    };
    for (const p of pieces) {
      for (const c of p.channels) put(...linear(c.color), c.roughness);
      put(...p.channels.map((c) => c.metalness));
      const { trim } = p;
      put(...(trim ? linear(trim.color) : [0, 0, 0]), trim?.treatment.width ?? 0);
      put(
        p.wear,
        KINDS[p.kind] + KIND_STEP * layerOf(p.set),
        trim?.treatment.repeat ?? 0,
        trim?.metalness ?? 0,
      );
      put(
        p.bark,
        p.moss,
        FIGURES.indexOf(trim?.treatment.figure ?? 'band'),
        trim?.treatment.inset ?? 0,
      );
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

const scratch = new Color();

/** An sRGB hex color in linear light. */
export function linear(hex: string): [number, number, number] {
  const { r, g, b } = scratch.set(hex);
  return [r, g, b];
}
