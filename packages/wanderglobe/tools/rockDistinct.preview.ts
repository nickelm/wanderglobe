/**
 * P-040's distinct-ranges check (WP-2.74): the Jensen-Shannon divergence between the color
 * histograms of the rock pixels in far views of ranges of different rock (tools/rockRanges.preview.ts
 * lays them out; `VIEWS=geology` with `GEOLOGY_VIEWS=<OUT>/ranges.json GEO_SHOTS=far` renders
 * them), before and after.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/rockDistinct.preview.ts
 *
 * Env: OUT (tools/out/wp274), SETS (ranges-before,ranges-after: folders under OUT), PASS (0.3 bits),
 * VALUE=0 (hue and saturation alone; `distinct-hs.md`).
 *
 * Rock pixels, from the image alone: not sky (blue over red by 25 and over green, in the upper
 * half or brighter than 150), not snow (every channel over 175 and chroma under 30), not green
 * cover (green the largest channel by 6 with chroma over 18), not near black (value under 18).
 * Histograms of hue (12 bins), saturation (4) and value (4), weighted per pixel; the divergence in
 * bits (0 the same, 1 disjoint). Writes `distinct.md`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng } from './png';

const BINS = 12 * 4 * 4;
/** VALUE=0: hue and saturation only (the value bins merged), what lighting moves least. */
const VALUE_BINS = process.env.VALUE === '0' ? 1 : 4;

function histogram(file: string): { hist: Float64Array; share: number } {
  const { width, height, rgb } = decodePng(readFileSync(file));
  const hist = new Float64Array(BINS);
  let n = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = 3 * (y * width + x);
      const r = rgb[o]!;
      const g = rgb[o + 1]!;
      const b = rgb[o + 2]!;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const c = mx - mn;
      if (b > r + 25 && b >= g && (y < height / 2 || mx > 150)) continue;
      if (mn > 175 && c < 30) continue;
      if (g === mx && g > Math.max(r, b) + 6 && c > 18) continue;
      if (mx < 18) continue;
      let h = 0;
      if (c > 0) {
        if (mx === r) h = ((g - b) / c + 6) % 6;
        else if (mx === g) h = (b - r) / c + 2;
        else h = (r - g) / c + 4;
      }
      const hb = Math.min(11, Math.floor((h / 6) * 12));
      const sb = Math.min(3, Math.floor((c / Math.max(1, mx)) * 4));
      const vb = Math.min(VALUE_BINS - 1, Math.floor((mx / 256) * VALUE_BINS));
      hist[(hb * 4 + sb) * 4 + vb]! += 1;
      n++;
    }
  for (let i = 0; i < BINS; i++) hist[i]! /= Math.max(1, n);
  return { hist, share: n / (width * height) };
}

function jsd(p: Float64Array, q: Float64Array): number {
  let d = 0;
  for (let i = 0; i < BINS; i++) {
    const m = (p[i]! + q[i]!) / 2;
    if (p[i]! > 0) d += 0.5 * p[i]! * Math.log2(p[i]! / m);
    if (q[i]! > 0) d += 0.5 * q[i]! * Math.log2(q[i]! / m);
  }
  return d;
}

it('measures how distinct ranges of different rock read', () => {
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp274');
  const sets = (env.SETS ?? 'ranges-before,ranges-after').split(',');
  const pass = Number(env.PASS ?? 0.3);
  const views = JSON.parse(readFileSync(join(out, 'ranges.json'), 'utf8')) as {
    seed: string;
    kind: string;
    rock: string;
  }[];
  const lines = [
    '# Distinct ranges (P-040)',
    '',
    `Jensen-Shannon divergence (bits) of the rock pixels' hue, saturation and value histograms between far views of ranges of different rock; the check passes at ${pass} bits or more for every pair.`,
    '',
  ];
  for (const set of sets) {
    const h = views
      .map((v) => ({ v, file: join(out, set, `render-${v.seed}-geo-${v.kind}-far.png`) }))
      .filter((x) => existsSync(x.file))
      .map((x) => ({ ...x, ...histogram(x.file) }));
    lines.push(`## ${set}`, '');
    lines.push(`| | ${h.map((x) => `${x.v.seed} ${x.v.rock}`).join(' | ')} |`);
    lines.push(`| --- | ${h.map(() => '---').join(' | ')} |`);
    const all: number[] = [];
    for (const a of h) {
      const row = h.map((b) => {
        if (a === b) return '–';
        const d = jsd(a.hist, b.hist);
        if (h.indexOf(b) > h.indexOf(a)) all.push(d);
        return d.toFixed(2);
      });
      lines.push(
        `| ${a.v.seed} ${a.v.rock} (${(100 * a.share).toFixed(0)}% rock) | ${row.join(' | ')} |`,
      );
    }
    all.sort((x, y) => x - y);
    const passed = all.filter((d) => d >= pass).length;
    lines.push(
      '',
      `Pairs: ${all.length}; least ${all[0]?.toFixed(2)}, median ${all[Math.floor(all.length / 2)]?.toFixed(2)}; at ${pass} bits or more: ${passed} of ${all.length}.`,
      '',
    );
  }
  writeFileSync(
    join(out, VALUE_BINS === 1 ? 'distinct-hs.md' : 'distinct.md'),
    lines.join('\n') + '\n',
  );
  console.log(lines.join('\n'));
});
