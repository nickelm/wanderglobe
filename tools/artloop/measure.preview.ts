/**
 * The art loop's measure runner (WP-2.110a, P-046, Sections 1, 3 and 4): reads a capture's
 * stills with their depth and sky sidecars (tools/biomeShots.capture.mjs, DEPTHPASS=1),
 * measures the bands' metrics (tools/artloop/metrics/), compares a second capture and the
 * shot's concept, checks D-605's regression figures from docs/art-loop/gates.json, and
 * writes one JSON per shot under tools/out/artloop/TASK/ (P-046, Section 7) and, with
 * SHEET=1, the comparison WebP sheets of P-046's review layout under
 * docs/art-loop/review/TASK/, committed on the task's branch and left out of the merge
 * (D-608).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/artloop/measure.preview.ts
 *   env: BEFORE (a capture dir; required) holding each shot's <id>.png, <id>-depth.png,
 *        <id>-sky.png and <id>-frame.json;
 *        AFTER (a second capture dir; the change before to after, and the gates);
 *        SHOTS (ids or words; default every shot with a depth sidecar in BEFORE);
 *        CONCEPT (default docs/art-references/concept), TASK (a task id T-nnn: the sheets'
 *        title and both outputs' subfolder), OUT (default tools/out/artloop/TASK, the
 *        per-shot JSONs, gitignored), REVIEW (default docs/art-loop/review/TASK, the WebP
 *        sheets — committed on the task's branch, left out of the merge, D-608),
 *        SHEET=1 (the WebP sheets; needs Playwright's Chromium), GRID=1 (the regression
 *        grid over the AFTER shots).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { it } from 'vitest';
import { decodePng } from '../png';
import { BANDS, type Band } from './metrics/bands';
import { alignConcept } from './metrics/alignment';
import { compare, measure, type Measurement } from './metrics/metrics';
import { composeRegressionSheet, composeShotSheet } from './sheet';
import { depthMeters, skyMask } from './depth';
import { decodeImage, encodeWebp, withPage } from './webp';

const root = join(import.meta.dirname, '..', '..');
const env = (name: string, fallback = ''): string => process.env[name] ?? fallback;

/** A capture's frame with its sidecars. */
interface Capture {
  width: number;
  height: number;
  rgb: Uint8Array;
  depth: Float32Array;
  sky: Uint8Array;
  frame: Record<string, unknown> | null;
}

function load(dir: string, id: string): Capture {
  const file = (suffix: string) => join(dir, `${id}${suffix}`);
  const still = decodePng(readFileSync(file('.png')));
  const depth = decodePng(readFileSync(file('-depth.png')));
  const sky = decodePng(readFileSync(file('-sky.png')));
  if (depth.width !== still.width || sky.width !== still.width)
    throw new Error(`${id}: the sidecars are not the still's size`);
  const frameFile = file('-frame.json');
  return {
    width: still.width,
    height: still.height,
    rgb: still.rgb,
    depth: depthMeters(depth.rgb, depth.width, depth.height),
    sky: skyMask(sky.rgb, sky.width, sky.height),
    frame: existsSync(frameFile)
      ? (JSON.parse(readFileSync(frameFile, 'utf8')) as Record<string, unknown>)
      : null,
  };
}

it(
  'measures the art loop captures',
  async () => {
    const beforeDir = env('BEFORE');
    if (!beforeDir)
      throw new Error('BEFORE names the capture dir to measure (see this file\'s header)');
    const afterDir = env('AFTER') || null;
    const words = env('SHOTS').split(',').filter(Boolean);
    const task = env('TASK', 'measure');
    // The metrics' JSONs go to tools/out/artloop (P-046, Section 7; gitignored there); the
    // sheets go under docs/art-loop/review, committed on the task's branch and left out of
    // the merge (D-608).
    const outDir = env('OUT') || join(root, 'tools', 'out', 'artloop', task);
    const reviewDir = env('REVIEW') || join(root, 'docs', 'art-loop', 'review', task);
    mkdirSync(outDir, { recursive: true });
    mkdirSync(reviewDir, { recursive: true });
    const conceptDir = env('CONCEPT') || join(root, 'docs', 'art-references', 'concept');
    const gates = JSON.parse(
      readFileSync(join(root, 'docs', 'art-loop', 'gates.json'), 'utf8'),
    ) as {
      regression: { meanDeltaE100WithoutConcept: number; movedFromConceptDeltaE100: number };
      shadows: { darkestDecileLightness100Drop: number };
    };
    const sheet = env('SHEET') === '1';
    const grid = env('GRID') === '1';
    const ids = readdirSync(beforeDir)
      .filter((f) => f.endsWith('-depth.png'))
      .map((f) => f.slice(0, -'-depth.png'.length))
      .filter((id) => !words.length || words.some((w) => id.includes(w)))
      .sort();
    if (!ids.length) throw new Error(`no shots with a depth sidecar in ${beforeDir}`);
    // The concepts: accepted entries of the shot, strict first (it feeds tuning), the
    // newest of a variant (P-046, Section 1).
    const index = JSON.parse(readFileSync(join(conceptDir, 'index.json'), 'utf8')) as {
      concepts: {
        shot: string;
        variant: string;
        file: string;
        date: string;
        status: string;
      }[];
    };
    const conceptFor = (id: string) => {
      const mine = index.concepts.filter((c) => c.shot === id && c.status === 'accepted');
      mine.sort(
        (a, b) =>
          (a.variant === 'strict' ? 0 : 1) - (b.variant === 'strict' ? 0 : 1) ||
          b.date.localeCompare(a.date) ||
          b.file.localeCompare(a.file),
      );
      return mine[0] ?? null;
    };
    const needPage = sheet || ids.some((id) => conceptFor(id));
    const run = async (page: Page | null): Promise<void> => {
      const gridRows: {
        shot: string;
        before: Capture;
        after: Capture;
        deltaEMax100: number | null;
        fail: boolean;
      }[] = [];
      for (const id of ids) {
        const before = load(beforeDir, id);
        const m0 = measure(before.rgb, before.depth, before.sky, before.width, before.height);
        const concept = conceptFor(id);
        let mc: Measurement | null = null;
        let conceptRgb: Uint8Array | null = null;
        let alignment: ReturnType<typeof alignConcept> | null = null;
        if (concept && page) {
          conceptRgb = await decodeImage(
            page,
            join(conceptDir, concept.file),
            before.width,
            before.height,
          );
          alignment = alignConcept(
            { width: before.width, height: before.height, sky: before.sky, rgb: before.rgb },
            conceptRgb,
          );
          if (alignment.aligned)
            mc = measure(conceptRgb, before.depth, before.sky, before.width, before.height);
        }
        const after =
          afterDir && existsSync(join(afterDir, `${id}.png`)) ? load(afterDir, id) : null;
        const m1 = after
          ? measure(after.rgb, after.depth, after.sky, after.width, after.height)
          : null;
        const ab = m1 ? compare(m0, m1) : null;
        const bc = mc ? compare(m0, mc) : null;
        const ac = mc ? compare(m1 ?? m0, mc) : null;
        // D-605's regression figures, judged only where something changed.
        let failedBands: Band[] = [];
        let shadow: {
          before: number;
          after: number | null;
          concept: number | null;
          fail: boolean;
        } | null = null;
        if (m1) {
          if (mc && bc && ac) {
            failedBands = BANDS.filter((band) => {
              const d0 = bc[band].deltaE;
              const d1 = ac[band].deltaE;
              return (
                d0 !== null &&
                d1 !== null &&
                (d1 - d0) * 100 > gates.regression.movedFromConceptDeltaE100
              );
            });
            const drop100 =
              (mc.metrics.darkestDecile - m1.metrics.darkestDecile) * 100;
            shadow = {
              before: m0.metrics.darkestDecile,
              after: m1.metrics.darkestDecile,
              concept: mc.metrics.darkestDecile,
              fail: drop100 > gates.shadows.darkestDecileLightness100Drop,
            };
          } else if (ab) {
            failedBands = BANDS.filter(
              (band) =>
                (ab[band].deltaE ?? 0) * 100 > gates.regression.meanDeltaE100WithoutConcept,
            );
            shadow = {
              before: m0.metrics.darkestDecile,
              after: m1.metrics.darkestDecile,
              concept: null,
              fail: false,
            };
          }
        }
        const gateFail = m1 !== null && (failedBands.length > 0 || (shadow?.fail ?? false));
        writeFileSync(
          join(outDir, `${id}.json`),
          `${JSON.stringify(
            {
              shot: id,
              task,
              concept: concept
                ? {
                    file: concept.file,
                    variant: concept.variant,
                    aligned: alignment ? alignment.aligned : null,
                    reason: alignment ? alignment.reason : null,
                  }
                : null,
              frame: before.frame,
              gates: m1
                ? {
                    rule: mc ? 'movedFromConcept' : 'meanDeltaE',
                    failedBands,
                    shadowDrop100: shadow?.concept
                      ? (shadow.concept - (shadow.after ?? shadow.before)) * 100
                      : null,
                    fail: gateFail,
                  }
                : null,
              metrics: {
                before: m0.metrics,
                ...(m1 ? { after: m1.metrics } : {}),
                ...(mc ? { concept: mc.metrics } : {}),
              },
              comparison: {
                ...(ab ? { beforeAfter: ab } : {}),
                ...(bc ? { beforeConcept: bc } : {}),
                ...(ac ? { afterConcept: ac } : {}),
              },
            },
            null,
            2,
          )}\n`,
        );
        if (sheet && page) {
          const composed = composeShotSheet({
            task,
            shot: id,
            before,
            after,
            concept: conceptRgb ? { width: before.width, height: before.height, rgb: conceptRgb } : null,
            conceptLabel: concept ? concept.file.replace(/\.webp$/, '') : null,
            alignment: alignment
              ? { aligned: alignment.aligned, reason: alignment.reason }
              : null,
            beforeMetrics: m0.metrics,
            afterMetrics: m1?.metrics ?? null,
            comparisonBeforeAfter: ab,
            comparisonConcept: ac,
            failedBands,
            shadow,
          });
          writeFileSync(
            join(reviewDir, `${id}.webp`),
            await encodeWebp(page, composed.rgb, composed.width, composed.height),
          );
        }
        if (after && ab) {
          const worst = Math.max(
            ...BANDS.map((band) => (ab[band].deltaE ?? 0) * 100),
          );
          gridRows.push({
            shot: id,
            before,
            after,
            deltaEMax100: Number.isFinite(worst) ? worst : null,
            fail: gateFail,
          });
        }
        console.log(
          `${id}: ${m1 ? 'measured before and after' : 'measured'}` +
            (mc ? ', concept aligned and measured' : concept ? ', concept not aligned' : '') +
            (m1 ? (gateFail ? `, GATE FAIL ${failedBands.join(' ')}` : ', gate pass') : ''),
        );
      }
      if (grid && gridRows.length) {
        const composed = composeRegressionSheet(
          task,
          gridRows.map((r) => ({
            shot: r.shot,
            before: r.before,
            after: r.after,
            deltaEMax100: r.deltaEMax100,
            fail: r.fail,
          })),
        );
        if (page)
          writeFileSync(
            join(reviewDir, 'grid.webp'),
            await encodeWebp(page, composed.rgb, composed.width, composed.height),
          );
      }
    };
    if (needPage) await withPage(run);
    else await run(null);
  },
  3_600_000,
);
