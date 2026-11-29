/**
 * Contact sheets for the previews: tiles in a grid with a label over each column and beside
 * each row, in a small pixel font, so a sheet reads without an index (the sky study,
 * WP-2.9a). RGB, 8 bits per channel, rows top to bottom.
 */

/** A 3 × 5 pixel font: five rows of three bits per glyph, top row first. */
const GLYPHS: Record<string, string> = {
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '111001111100111',
  '3': '111001111001111',
  '4': '101101111001001',
  '5': '111100111001111',
  '6': '111100111101111',
  '7': '111001001001001',
  '8': '111101111101111',
  '9': '111101111001111',
  '-': '000000111000000',
  '+': '000010111010000',
  '.': '000000000000010',
  ',': '000000000010100',
  '°': '010101010000000',
  ' ': '000000000000000',
  A: '010101111101101',
  B: '110101110101110',
  C: '011100100100011',
  D: '110101101101110',
  E: '111100110100111',
  F: '111100110100100',
  G: '011100101101011',
  H: '101101111101101',
  I: '111010010010111',
  J: '001001001101010',
  K: '101101110101101',
  L: '100100100100111',
  M: '101111111101101',
  N: '110101101101101',
  O: '010101101101010',
  P: '110101110100100',
  Q: '010101101110011',
  R: '110101110101101',
  S: '011100010001110',
  T: '111010010010010',
  U: '101101101101111',
  V: '101101101101010',
  W: '101101111111101',
  X: '101101010101101',
  Y: '101101010010010',
  Z: '111001010100111',
};

/** Pixels per font pixel. */
const SCALE = 3;
const GLYPH_W = 4 * SCALE;
const LINE_H = 7 * SCALE;

/** Width of `text` in pixels as drawText draws it. */
export function textWidth(text: string): number {
  return text.length * GLYPH_W;
}

/** Draws `text` (upper-cased; unknown characters as spaces) in white with its top left at x, y. */
export function drawText(
  rgb: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  text: string,
): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const g = GLYPHS[ch] ?? GLYPHS[' ']!;
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 3; c++) {
        if (g[r * 3 + c] !== '1') continue;
        for (let dy = 0; dy < SCALE; dy++)
          for (let dx = 0; dx < SCALE; dx++) {
            const px = cx + c * SCALE + dx;
            const py = y + r * SCALE + dy;
            if (px < 0 || py < 0 || px >= width || py >= height) continue;
            const i = (py * width + px) * 3;
            rgb[i] = rgb[i + 1] = rgb[i + 2] = 255;
          }
      }
    cx += GLYPH_W;
  }
}

/** A sheet's tiles: `tiles[row][col]`, each `tileW × tileH` RGB, or null for a gap. */
export interface SheetSpec {
  tileW: number;
  tileH: number;
  columns: readonly string[];
  rows: readonly string[];
  tiles: readonly (readonly (Uint8Array | null)[])[];
  /** A title over the column labels. */
  title?: string;
}

/** Lays the tiles out with their labels on a dark ground; returns the image and its size. */
export function composeSheet(s: SheetSpec): { width: number; height: number; rgb: Uint8Array } {
  const gap = 4;
  const left = Math.max(...s.rows.map(textWidth), 0) + 2 * gap;
  const top = (s.title ? LINE_H : 0) + LINE_H + gap;
  const width = left + s.columns.length * (s.tileW + gap);
  const height = top + s.rows.length * (s.tileH + gap);
  const rgb = new Uint8Array(width * height * 3).fill(24);
  if (s.title) drawText(rgb, width, height, left, gap, s.title);
  s.columns.forEach((label, c) =>
    drawText(rgb, width, height, left + c * (s.tileW + gap), top - LINE_H, label),
  );
  s.rows.forEach((label, r) => {
    const y0 = top + r * (s.tileH + gap);
    drawText(rgb, width, height, gap, y0 + Math.floor((s.tileH - 5 * SCALE) / 2), label);
    s.tiles[r]?.forEach((tile, c) => {
      if (!tile) return;
      const x0 = left + c * (s.tileW + gap);
      for (let y = 0; y < s.tileH; y++)
        rgb.set(tile.subarray(y * s.tileW * 3, (y + 1) * s.tileW * 3), ((y0 + y) * width + x0) * 3);
    });
  });
  return { width, height, rgb };
}
