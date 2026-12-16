/**
 * Samples the shadow blotch's hue from the concept paint-over and from captures with known
 * shadow tints, so the tint's hue step to the concept's own shadow color is measured, not
 * guessed (T-001, the art loop, 2026-12-16: the tint's green landed warm; this sizes the teal
 * step). Writes tools/out/artloop/shadow-sample.json; reads nothing else.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decodePng } from '../png';
import { decodeImage, withPage } from './webp';

const W = 2560;
const H = 1080;

/** The blotch regions, in full-size coordinates: the big right patch, the mid band, the near left. */
const boxes: Array<[string, number, number, number, number]> = [
  ['bigRight', 1950, 600, 2560, 880],
  ['midBand', 1420, 660, 1780, 800],
  ['nearLeft', 400, 860, 700, 1030],
];

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const hueDeg = (r: number, g: number, b: number) => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) % 360 + 360) % 360;
};

/** The darkest quarter of a box's pixels, averaged: the blotch's core color. */
const core = (rgb: Uint8Array, x0: number, y0: number, x1: number, y1: number) => {
  const pixels: Array<[number, number, number]> = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 3;
      pixels.push([rgb[i]!, rgb[i + 1]!, rgb[i + 2]!]);
    }
  }
  pixels.sort((a, b) => luma(a[0], a[1], a[2]) - luma(b[0], b[1], b[2]));
  const quarter = pixels.slice(0, Math.max(1, Math.floor(pixels.length / 4)));
  const mean = quarter.reduce(
    (acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]],
    [0, 0, 0],
  ).map((s) => s / quarter.length);
  const [r, g, b] = mean;
  const hex = [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  return {
    pixels: pixels.length,
    core: `#${hex}`,
    r: +r.toFixed(1),
    g: +g.toFixed(1),
    b: +b.toFixed(1),
    luma: +luma(r, g, b).toFixed(1),
    hueDeg: +hueDeg(r, g, b).toFixed(1),
  };
};

test('samples the shadow hue from the concept and two tinted captures', async () => {
  await withPage(async (page) => {
    const concept = await decodeImage(
      page,
      'docs/art-references/concept/temperate-grassland-vista--strict--1.webp',
      W,
      H,
    );
    const sources: Array<[string, Uint8Array]> = [
      ['concept', concept],
      ['iter5Blue', decodePng(readFileSync('tools/out/artloop/iter5/temperate-grassland-vista.png')).rgb],
      ['iter8Green', decodePng(readFileSync('tools/out/artloop/iter8/temperate-grassland-vista.png')).rgb],
    ];
    const out: Record<string, Record<string, unknown>> = {};
    for (const [name, rgb] of sources) {
      out[name] = {};
      for (const [box, x0, y0, x1, y1] of boxes) out[name][box] = core(rgb, x0, y0, x1, y1);
    }
    writeFileSync('tools/out/artloop/shadow-sample.json', JSON.stringify(out, null, 1));
    expect(Object.keys(out).sort()).toEqual(['concept', 'iter5Blue', 'iter8Green']);
  });
});
