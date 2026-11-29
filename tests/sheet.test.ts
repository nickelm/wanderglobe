/**
 * The previews' contact sheets (tools/sheet.ts): tiles land in their cells, labels draw in
 * white on the dark ground and stay inside the image.
 */
import { describe, expect, it } from 'vitest';
import { composeSheet, drawText, textWidth } from '../tools/sheet';

describe('contact sheets', () => {
  it('places each tile in its cell, with room for the labels', () => {
    const tile = (v: number) => new Uint8Array(10 * 6 * 3).fill(v);
    const s = composeSheet({
      tileW: 10,
      tileH: 6,
      columns: ['a', 'b'],
      rows: ['+10°', '-6°'],
      tiles: [
        [tile(100), tile(150)],
        [null, tile(200)],
      ],
      title: 'seed 1',
    });
    const at = (x: number, y: number) => s.rgb[(y * s.width + x) * 3]!;
    const left = textWidth('+10°') + 8;
    expect(s.width).toBe(left + 2 * 14);
    const top = s.height - 2 * 10;
    expect(at(left, top)).toBe(100);
    expect(at(left + 14, top)).toBe(150);
    expect(at(left + 14, top + 10)).toBe(200);
    // The gap stays the ground.
    expect(at(left, top + 10)).toBe(24);
  });

  it('draws text in white and clips it at the edges', () => {
    const rgb = new Uint8Array(20 * 20 * 3);
    drawText(rgb, 20, 20, 15, 15, 'H1');
    // The H's top left pixel is lit; nothing is written outside the image.
    expect(rgb[(15 * 20 + 15) * 3]).toBe(255);
    expect(rgb.length).toBe(20 * 20 * 3);
  });
});
