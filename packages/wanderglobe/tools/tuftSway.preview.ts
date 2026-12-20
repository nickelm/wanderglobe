/**
 * The tufts' sway before and after WP-2.79 (D-367), measured on the formulas the cover's vertex
 * stage uses (groundCoverLayer.ts), evaluated on the CPU for one tuft (stiffness 1, 0.5 m) and
 * its neighbor 1 m downwind, under a synthetic wind: a mean across the ground of WIND m/s (4)
 * with gusts of ±GUST m/s (1.5) from three sines of 7, 13 and 29 s, (the direction held: both
 * versions lean along the local wind). Each is sampled at 60 Hz over 20 s starting AT s into the session (60 and
 * 600), since the old phase grew with the clock. Writes tools/out/wp279/sway.md (the tip's
 * RMS swing, its RMS speed, the share of its motion above 1 Hz, the dominant frequency, the
 * correlation with the neighbor) and sway.svg (the tip's lean over time, before and after).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/tuftSway.preview.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { TUFT_SWAY } from '../src/render/world/ground/coverPaint';

const env = process.env;
const WIND = Number(env.WIND ?? 4);
const GUST = Number(env.GUST ?? 1.5);
const HZ = 60;
const SPAN = 20;
const HEIGHT = 0.5;

/** The wind's speed across the ground at time t (s) and along-wind place x (m). */
function wind(t: number, x: number): { speed: number } {
  // Gusts drift downwind at the mean speed, so neighbors see them a moment apart.
  const s = t - x / WIND;
  const g =
    (Math.sin((2 * Math.PI * s) / 7) * 0.5 +
      Math.sin((2 * Math.PI * s) / 13 + 1) * 0.3 +
      Math.sin((2 * Math.PI * s) / 29 + 2) * 0.2) *
    GUST;
  return { speed: Math.max(0, WIND + g) };
}

/** The tip's lean (m along the wind) before WP-2.79: the shader's formulas. */
function before(t: number, x: number, phase: number): number {
  const w = wind(t, x);
  const waves = Math.sin((x / 9) * 2 * Math.PI - t * (w.speed * 0.25 + 1.2)) * 0.25 + 0.75;
  const speed = w.speed * waves;
  const lean = Math.min(speed * 0.05, 0.85);
  const flutter =
    Math.sin(t * (speed * 0.3 + 5) + phase * 7) * (Math.min(speed, 15) * 0.012 + 0.03);
  return (lean + flutter) * HEIGHT;
}

/** After: the phases advanced by dt at the eye's wind (here the plant's own). */
function after(): (t: number, dt: number, x: number, phase: number) => number {
  const W = TUFT_SWAY;
  let wave = 0;
  let swell = 0;
  let stir = 0;
  return (t, dt, x, phase) => {
    const eye = wind(t, 0);
    const c = W.waveSpeed[0] * eye.speed + W.waveSpeed[1];
    wave += (dt * 2 * Math.PI * c) / W.wave;
    swell += (dt * 2 * Math.PI * 0.7 * c) / (3 * W.wave);
    stir += dt * W.stirRate;
    const w = wind(t, x);
    const waves =
      Math.sin((x * 2 * Math.PI) / W.wave - wave) * W.swing +
      Math.sin((x * 2 * Math.PI) / (3 * W.wave) - swell) * W.swellSwing +
      W.mean;
    const speed = w.speed * waves;
    const lean = Math.min(speed * W.leanPerSpeed, W.maxLean);
    const flutter = Math.sin(stir + phase * 7) * (Math.min(speed, 15) * W.stir[1] + W.stir[0]);
    return (lean + flutter) * HEIGHT;
  };
}

interface Measure {
  rmsSwing: number;
  rmsSpeed: number;
  above1Hz: number;
  dominantHz: number;
  neighbor: number;
}

function measure(a: number[], b: number[]): Measure {
  const n = a.length;
  const mean = a.reduce((s, v) => s + v, 0) / n;
  const d = a.map((v) => v - mean);
  const rmsSwing = Math.sqrt(d.reduce((s, v) => s + v * v, 0) / n);
  let sp = 0;
  for (let i = 1; i < n; i++) sp += ((a[i]! - a[i - 1]!) * HZ) ** 2;
  const rmsSpeed = Math.sqrt(sp / (n - 1));
  // A plain DFT of the deviations.
  let total = 0;
  let high = 0;
  let best = 0;
  let bestHz = 0;
  for (let k = 1; k < n / 2; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const w = (2 * Math.PI * k * i) / n;
      re += d[i]! * Math.cos(w);
      im -= d[i]! * Math.sin(w);
    }
    const p = re * re + im * im;
    const hz = (k * HZ) / n;
    total += p;
    if (hz > 1) high += p;
    if (p > best) {
      best = p;
      bestHz = hz;
    }
  }
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let ab = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += d[i]! * (b[i]! - mb);
    bb += (b[i]! - mb) ** 2;
  }
  const neighbor = ab / Math.sqrt(d.reduce((s, v) => s + v * v, 0) * bb);
  return { rmsSwing, rmsSpeed, above1Hz: high / total, dominantHz: bestHz, neighbor };
}

function series(at: number, which: 'before' | 'after', x: number, phase: number): number[] {
  const out: number[] = [];
  const dt = 1 / HZ;
  const f = after();
  // Run the phases up from 0 so `after` has advanced as in a session of `at` s.
  for (let t = 0; t < at + SPAN; t += dt) {
    const v = which === 'before' ? before(t, x, phase) : f(t, dt, x, phase);
    if (t >= at) out.push(v);
  }
  return out;
}

it('measures the tufts’ sway', () => {
  const out = join(import.meta.dirname, 'out', 'wp279');
  mkdirSync(out, { recursive: true });
  const rows: string[] = [];
  const curves: { label: string; v: number[]; color: string }[] = [];
  for (const at of [60, 600])
    for (const which of ['before', 'after'] as const) {
      const a = series(at, which, 3, 0.37);
      const b = series(at, which, 4, 0.81);
      const m = measure(a, b);
      rows.push(
        `| ${which} | ${at} s | ${(m.rmsSwing * 100).toFixed(1)} cm | ${(m.rmsSpeed * 100).toFixed(1)} cm/s | ${(m.above1Hz * 100).toFixed(0)}% | ${m.dominantHz.toFixed(2)} Hz | ${m.neighbor.toFixed(2)} |`,
      );
      if (at === 600)
        curves.push({
          label: `${which}, 600 s`,
          v: a,
          color: which === 'before' ? '#c0392b' : '#2c6e49',
        });
    }
  const md = `# The tufts' sway before and after WP-2.79 (D-367)

A tuft 0.5 m tall (stiffness 1) and its neighbor 1 m downwind, under a synthetic wind of ${WIND} m/s across the ground with gusts of ±${GUST} m/s (sines of 7, 13 and 29 s, drifting downwind at the mean speed), its direction held; the cover shader's formulas evaluated on the CPU at 60 Hz for 20 s from 60 s and from 600 s into the session. \`tools/tuftSway.preview.ts\`.

| Sway | From | Tip swing (RMS) | Tip speed (RMS) | Motion above 1 Hz | Dominant | Neighbor correlation |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

\`sway.svg\`: the tip's lean along the wind over 20 s from 600 s, before (red) and after (green).
`;
  writeFileSync(join(out, 'sway.md'), md);
  const W = 900;
  const H = 260;
  const lo = Math.min(...curves.flatMap((c) => c.v));
  const hi = Math.max(...curves.flatMap((c) => c.v));
  const path = (v: number[]) =>
    v
      .map(
        (y, i) =>
          `${i ? 'L' : 'M'}${(40 + (i / (v.length - 1)) * (W - 60)).toFixed(1)},${(H - 30 - ((y - lo) / (hi - lo || 1)) * (H - 60)).toFixed(1)}`,
      )
      .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif">
<rect width="${W}" height="${H}" fill="#fff"/>
<text x="40" y="18" font-size="13">A tuft's tip lean along the wind (m), 20 s from 600 s into the session: before (red), after WP-2.79 (green)</text>
${curves.map((c) => `<path d="${path(c.v)}" fill="none" stroke="${c.color}" stroke-width="1.2"/>`).join('\n')}
<text x="36" y="34" font-size="11" text-anchor="end">${hi.toFixed(2)}</text>
<text x="36" y="${H - 30}" font-size="11" text-anchor="end">${lo.toFixed(2)}</text>
</svg>
`;
  writeFileSync(join(out, 'sway.svg'), svg);
  console.log(md);
});
