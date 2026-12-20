/**
 * Diagnoses the concept alignment (D-651, D-624): recomputes the locked metric's steps
 * (tools/artloop/metrics/alignment.ts, never edited, replicated here so its findings can be
 * seen) and draws each paint-over beside its still with the rows the metric found: the
 * still's horizon from the sky mask (red, with the skyline profile dotted and p10/p90 in
 * yellow) and the concept's strongest horizontal edge row (green, the still's horizon as
 * the red target, the other strong rows in blue). One WebP per (shot, concept) and one
 * JSON under OUT.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/artloop/alignDiag.preview.ts
 *   env: RENDERS (a capture dir; required), SHOTS (ids; default the D-651 sample),
 *        CONCEPT (default docs/art-references/concept), OUT (default
 *        tools/out/artloop/align-diag)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng } from '../png';
import { drawText } from '../sheet';
import { thumbnail } from './sheet';
import { ALIGNMENT } from './metrics/alignment';
import { skyMask } from './depth';
import { decodeImage, encodeWebp, withPage } from './webp';

const root = join(import.meta.dirname, '..', '..');
const env = (name: string, fallback = ''): string => process.env[name] ?? fallback;
const GAP = 4;
const LINE_H = 21;
const RED: readonly number[] = [255, 50, 50];
const GREEN: readonly number[] = [50, 255, 60];
const BLUE: readonly number[] = [70, 140, 255];
const YELLOW: readonly number[] = [255, 220, 0];

/** The locked metric's block means, replicated (alignment.ts). */
function blocks(rgb: Uint8Array, width: number, height: number, factor: number): {
  w: number;
  h: number;
  g: Float32Array;
} {
  const w = Math.ceil(width / factor);
  const h = Math.ceil(height / factor);
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let by = y * factor; by < Math.min(height, (y + 1) * factor); by++)
        for (let bx = x * factor; bx < Math.min(width, (x + 1) * factor); bx++) {
          const i = (by * width + bx) * 3;
          sum += (rgb[i]! + rgb[i + 1]! + rgb[i + 2]!) / 3;
          n++;
        }
      g[y * w + x] = sum / n;
    }
  return { w, h, g };
}

/** The locked metric's edge map, replicated (alignment.ts). */
function edgeMap(b: { w: number; h: number; g: Float32Array }): Float32Array {
  const e = new Float32Array(b.w * b.h);
  for (let y = 1; y < b.h - 1; y++)
    for (let x = 1; x < b.w - 1; x++) {
      const i = y * b.w + x;
      e[i] = Math.abs(b.g[i + 1]! - b.g[i - 1]!) + Math.abs(b.g[i + b.w]! - b.g[i - b.w]!);
    }
  return e;
}

/** The locked metric's correlation, replicated (alignment.ts). */
function pearson(x: Float32Array, y: Float32Array): number {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i]!;
    const b = y[i]!;
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    n++;
    sx += a;
    sy += b;
    sxx += a * a;
    syy += b * b;
    sxy += a * b;
  }
  if (!n) return 0;
  const cov = sxy - (sx * sy) / n;
  const vx = sxx - (sx * sx) / n;
  const vy = syy - (sy * sy) / n;
  return vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0;
}

/** A horizontal line onto the sheet. */
function hline(
  c: Uint8Array,
  w: number,
  h: number,
  x0: number,
  x1: number,
  y: number,
  color: readonly number[],
  t: number,
): void {
  for (let dy = 0; dy < t; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
      const i = (yy * w + x) * 3;
      c[i] = color[0]!;
      c[i + 1] = color[1]!;
      c[i + 2] = color[2]!;
    }
  }
}

/** A small square onto the sheet. */
function dot(
  c: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  color: readonly number[],
  s: number,
): void {
  for (let dy = 0; dy < s; dy++)
    for (let dx = 0; dx < s; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const i = (py * w + px) * 3;
      c[i] = color[0]!;
      c[i + 1] = color[1]!;
      c[i + 2] = color[2]!;
    }
}

/** Copies a thumbnail onto the sheet. */
function blit(
  c: Uint8Array,
  w: number,
  img: { width: number; height: number; rgb: Uint8Array },
  x: number,
  y: number,
): void {
  for (let ty = 0; ty < img.height; ty++)
    c.set(
      img.rgb.subarray(ty * img.width * 3, (ty + 1) * img.width * 3),
      ((y + ty) * w + x) * 3,
    );
}

it('diagnoses the concept alignment against the stills it was painted over', async () => {
  const renders = env('RENDERS');
  if (!renders)
    throw new Error('RENDERS names the capture dir to read (see this file\'s header)');
  const shots = env('SHOTS', 'moorland-vista,beach-vista,cloud-forest-vista')
    .split(',')
    .filter(Boolean);
  const conceptDir = env('CONCEPT', join(root, 'docs', 'art-references', 'concept'));
  const outDir = env('OUT', join(root, 'tools', 'out', 'artloop', 'align-diag'));
  mkdirSync(outDir, { recursive: true });
  const index = JSON.parse(readFileSync(join(conceptDir, 'index.json'), 'utf8')) as {
    concepts: { shot: string; variant: string; file: string; date: string; status: string }[];
  };
  const report: Record<string, unknown>[] = [];
  await withPage(async (page) => {
    for (const id of shots) {
      const stillFile = join(renders, `${id}.png`);
      if (!existsSync(stillFile)) throw new Error(`${id}: no still in ${renders}`);
      const still = decodePng(readFileSync(stillFile));
      const skyPng = decodePng(readFileSync(join(renders, `${id}-sky.png`)));
      if (skyPng.width !== still.width)
        throw new Error(`${id}: the sky sidecar is not the still's size`);
      const sky = skyMask(skyPng.rgb, skyPng.width, skyPng.height);
      const { width, height } = still;
      const factor = Math.max(1, Math.round(width / 320));
      // The still's horizon and skyline roughness, as the metric takes them: the first
      // ground row per column, the median over the columns that hold ground.
      const firstByColumn: number[] = [];
      const firsts: number[] = [];
      for (let x = 0; x < width; x++) {
        let first = -1;
        for (let y = 0; y < height; y++)
          if (sky[y * width + x]! === 0) {
            first = y;
            break;
          }
        firstByColumn.push(first);
        if (first >= 0) firsts.push(first);
      }
      firsts.sort((a, b) => a - b);
      const stillRow = firsts.length ? firsts[firsts.length >> 1]! : null;
      const skyline = firsts.length
        ? {
            columns: firsts.length,
            min: firsts[0]!,
            p10: firsts[Math.floor(firsts.length * 0.1)]!,
            p90: firsts[Math.min(firsts.length - 1, Math.floor(firsts.length * 0.9))]!,
            max: firsts[firsts.length - 1]!,
          }
        : null;
      const sb = blocks(still.rgb, width, height, factor);
      const se = edgeMap(sb);
      // The control: the still's own strongest horizontal edge row, by the same finder the
      // concept faces. If the still itself sits far from its mask's median horizon, no
      // faithful paint of the scene can pass the horizon check on it (D-624).
      const stillEnergy = new Float32Array(sb.h);
      for (let y = 1; y < sb.h - 1; y++)
        for (let x = 1; x < sb.w - 1; x++) {
          const i = y * sb.w + x;
          stillEnergy[y] += Math.abs(sb.g[i + sb.w]! - sb.g[i - sb.w]!);
        }
      const stillSmooth = new Float32Array(sb.h);
      for (let y = 1; y < sb.h - 1; y++)
        stillSmooth[y] =
          0.25 * stillEnergy[y - 1]! + 0.5 * stillEnergy[y]! + 0.25 * stillEnergy[y + 1]!;
      let stillBestRow = -1;
      let stillBestEnergy = 0;
      for (let y = 1; y < sb.h - 1; y++)
        if (stillSmooth[y]! > stillBestEnergy) {
          stillBestEnergy = stillSmooth[y]!;
          stillBestRow = y;
        }
      const stillOwnRow = stillBestRow >= 0 ? stillBestRow * factor : null;
      // Every accepted strict concept of the shot: the newest paints and their elders.
      const concepts = index.concepts
        .filter((c) => c.shot === id && c.variant === 'strict' && c.status === 'accepted')
        .sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
      for (const concept of concepts) {
        const rgb = await decodeImage(page, join(conceptDir, concept.file), width, height);
        const cb = blocks(rgb, width, height, factor);
        const ce = edgeMap(cb);
        // The concept's horizon row: the strongest smoothed horizontal edge.
        const rowEnergy = new Float32Array(cb.h);
        for (let y = 1; y < cb.h - 1; y++)
          for (let x = 1; x < cb.w - 1; x++) {
            const i = y * cb.w + x;
            rowEnergy[y] += Math.abs(cb.g[i + cb.w]! - cb.g[i - cb.w]!);
          }
        const smooth = new Float32Array(cb.h);
        for (let y = 1; y < cb.h - 1; y++)
          smooth[y] = 0.25 * rowEnergy[y - 1]! + 0.5 * rowEnergy[y]! + 0.25 * rowEnergy[y + 1]!;
        let bestRow = -1;
        let bestEnergy = 0;
        for (let y = 1; y < cb.h - 1; y++)
          if (smooth[y]! > bestEnergy) {
            bestEnergy = smooth[y]!;
            bestRow = y;
          }
        const conceptRow = bestRow >= 0 ? bestRow * factor : null;
        // The other strong rows: local maxima kept 5 blocks apart, by energy.
        const maxima: Array<{ row: number; energy: number }> = [];
        for (let y = 2; y < cb.h - 2; y++)
          if (smooth[y]! >= smooth[y - 1]! && smooth[y]! >= smooth[y + 1]! && smooth[y]! > 0)
            maxima.push({ row: y * factor, energy: smooth[y]! });
        maxima.sort((a, b) => b.energy - a.energy);
        const peaks: Array<{ row: number; energy: number }> = [];
        for (const p of maxima) {
          if (peaks.length >= 5) break;
          if (peaks.every((t) => Math.abs(t.row - p.row) >= 5 * factor)) peaks.push(p);
        }
        // The best integer shift of the concept's edge map onto the still's.
        const reach = 4;
        let best = { x: 0, y: 0, corr: -1 };
        const xs = new Float32Array(se.length);
        const ys = new Float32Array(se.length);
        for (let dy = -reach; dy <= reach; dy++)
          for (let dx = -reach; dx <= reach; dx++) {
            xs.fill(NaN);
            ys.fill(NaN);
            let k = 0;
            for (let y = 1; y < sb.h - 1; y++)
              for (let x = 1; x < sb.w - 1; x++) {
                const cx = x + dx;
                const cy = y + dy;
                if (cx < 1 || cx >= cb.w - 1 || cy < 1 || cy >= cb.h - 1) continue;
                xs[k] = se[y * sb.w + x]!;
                ys[k] = ce[cy * cb.w + cx]!;
                k++;
              }
            const corr = pearson(xs.subarray(0, k), ys.subarray(0, k));
            if (corr > best.corr) best = { x: dx, y: dy, corr };
          }
        const corr = Math.max(0, best.corr);
        const shift = { x: best.x * factor, y: best.y * factor };
        const offset =
          conceptRow !== null && stillRow !== null
            ? conceptRow - best.y * factor - stillRow
            : null;
        // Where the correlation lives: the still's sky blocks against its ground blocks.
        const hb = stillRow !== null ? Math.floor(stillRow / factor) : 1;
        const split = (skySide: boolean): number => {
          const a: number[] = [];
          const b: number[] = [];
          for (let y = 1; y < sb.h - 1; y++)
            for (let x = 1; x < sb.w - 1; x++) {
              const cx = x + best.x;
              const cy = y + best.y;
              if (cx < 1 || cx >= cb.w - 1 || cy < 1 || cy >= cb.h - 1) continue;
              if (skySide ? y >= hb : y < hb) continue;
              a.push(se[y * sb.w + x]!);
              b.push(ce[cy * cb.w + cx]!);
            }
          return pearson(Float32Array.from(a), Float32Array.from(b));
        };
        const corrSky = split(true);
        const corrGround = split(false);
        // The metric's own verdict chain, in its own order.
        let reason: string | null = null;
        if (stillRow === null) reason = 'the still holds no ground to place the horizon';
        else if (conceptRow === null) reason = 'the concept holds no edge to place the horizon';
        else if (offset !== null && Math.abs(offset) > ALIGNMENT.maxHorizonOffsetPx)
          reason = `the horizon sits ${offset} px off`;
        else if (
          Math.abs(shift.x) > ALIGNMENT.maxEdgeShiftPx ||
          Math.abs(shift.y) > ALIGNMENT.maxEdgeShiftPx
        )
          reason = `the edge maps need a shift of ${shift.x},${shift.y} px`;
        else if (corr < ALIGNMENT.minEdgeCorrelation)
          reason = `the edge maps correlate at only ${corr.toFixed(2)}`;
        // The overlay: the still and the concept at half size, the rows drawn on both.
        const half = 2;
        const panelW = Math.floor(width / half);
        const panelH = Math.floor(height / half);
        const sheetW = 2 * panelW + 3 * GAP;
        const sheetH = GAP + LINE_H + GAP + panelH + GAP + 4 * (LINE_H + 2) + GAP;
        const canvas = new Uint8Array(sheetW * sheetH * 3).fill(24);
        const label = concept.file.replace(/\.webp$/, '');
        drawText(canvas, sheetW, sheetH, GAP, GAP, `${id} ${label} ALIGNMENT DIAG`.toUpperCase());
        const yPanels = GAP + LINE_H + GAP;
        const stillX = GAP;
        const conceptX = GAP + panelW + GAP;
        blit(canvas, sheetW, thumbnail(still.rgb, width, height, half), stillX, yPanels);
        blit(canvas, sheetW, thumbnail(rgb, width, height, half), conceptX, yPanels);
        if (stillRow !== null && skyline) {
          hline(canvas, sheetW, sheetH, stillX, stillX + panelW, Math.round(stillRow / half), RED, 4);
          hline(canvas, sheetW, sheetH, stillX, stillX + panelW, Math.round(skyline.p10 / half), YELLOW, 2);
          hline(canvas, sheetW, sheetH, stillX, stillX + panelW, Math.round(skyline.p90 / half), YELLOW, 2);
          for (let x = 0; x < width; x += 16)
            if (firstByColumn[x]! >= 0)
              dot(canvas, sheetW, sheetH, stillX + Math.round(x / half), Math.round(firstByColumn[x]! / half), [0, 0, 0], 2);
        }
        if (conceptRow !== null && stillRow !== null) {
          hline(canvas, sheetW, sheetH, conceptX, conceptX + panelW, Math.round(conceptRow / half), GREEN, 4);
          hline(canvas, sheetW, sheetH, conceptX, conceptX + panelW, Math.round(stillRow / half), RED, 4);
          for (const p of peaks)
            if (p.row !== conceptRow)
              hline(canvas, sheetW, sheetH, conceptX, conceptX + panelW, Math.round(p.row / half), BLUE, 2);
        }
        let y = yPanels + panelH + GAP;
        drawText(
          canvas,
          sheetW,
          sheetH,
          GAP,
          y,
          `STILL ROW ${stillRow} P10 ${skyline?.p10 ?? '-'} P90 ${skyline?.p90 ?? '-'} MAX ${skyline?.max ?? '-'} COLUMNS ${skyline?.columns ?? 0}`,
        );
        y += LINE_H + 2;
        drawText(
          canvas,
          sheetW,
          sheetH,
          GAP,
          y,
          `CONCEPT ROW ${conceptRow ?? '-'} PEAKS ${peaks.map((p) => p.row).join(' ')}`,
        );
        y += LINE_H + 2;
        drawText(
          canvas,
          sheetW,
          sheetH,
          GAP,
          y,
          `OFFSET ${offset ?? '-'} SHIFT ${shift.x},${shift.y} CORR ${corr.toFixed(3)} SKY ${corrSky.toFixed(3)} GROUND ${corrGround.toFixed(3)}`,
        );
        y += LINE_H + 2;
        drawText(
          canvas,
          sheetW,
          sheetH,
          GAP,
          y,
          reason ? `NOT ALIGNED: ${reason}`.toUpperCase() : 'ALIGNED',
        );
        writeFileSync(
          join(outDir, `${id}-${label}.webp`),
          await encodeWebp(page, canvas, sheetW, sheetH),
        );
        report.push({
          shot: id,
          concept: concept.file,
          stillRow,
          stillOwnRow,
          stillSelfOffset: stillOwnRow !== null && stillRow !== null ? stillOwnRow - stillRow : null,
          skyline,
          conceptRow,
          peaks,
          offset,
          shift,
          corr,
          corrSky,
          corrGround,
          reason,
          aligned: reason === null,
        });
      }
    }
    writeFileSync(join(outDir, 'align-diag.json'), `${JSON.stringify(report, null, 1)}\n`);
  });
  if (!report.length) throw new Error('no accepted strict concepts for the given shots');
});
