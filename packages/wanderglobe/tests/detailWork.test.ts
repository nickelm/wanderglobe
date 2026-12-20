/**
 * The detail kernel's edit work bounded (WP-2.92a): the runs `packAnchorEdits` groups a
 * spline's packed segments in (each a sphere round its chords, so the kernel skips a run that
 * cannot reach a vertex), the work estimate per vertex, and the split of a job into
 * submissions. The GPU side (the same bits with and without the culling, in one submission or
 * many) is in tests/gpu/detailKernel.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { corridorOperator, offsetPoint, packAnchorEdits, TerrainEdits } from '../src/world/edits';
import {
  anchorWork,
  opLength,
  RUN_SEGMENTS,
  RUN_SLACK,
  RUN_WORDS,
  SEG_WORDS,
} from '../src/world/edits/gpuEdits';
import type { AnchorEdits } from '../src/world/edits/gpuEdits';
import { FOOTPRINT_CODE, OP_HEAD, OP_PARAMS } from '../src/world/edits/stack';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { dispatchRanges } from '../src/render/common/terrain/detailKernel';

const R = DEFAULT_PLANET_PARAMS.radius;
const HEAD = OP_HEAD + OP_PARAMS + 4;

/** Two switchbacks' worth of a winding road round `c`: hundreds of segments. */
function winding(c: Vec3d): TerrainEdits {
  const pts: Vec3d[] = [];
  for (let k = 0; k <= 400; k++) {
    const t = k / 400;
    pts.push(offsetPoint(c, 0.3, -2000 + 4000 * t, 300 * Math.sin(t * 6 * Math.PI), R));
  }
  const station = [0];
  for (let i = 1; i < pts.length; i++)
    station.push(station[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R);
  return new TerrainEdits({
    radius: R,
    operators: [
      corridorOperator(
        {
          points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
          elevation: Float64Array.from(station.map((s) => 500 + 0.05 * s)),
          halfWidth: 4,
          fillRun: 1.5,
          cutRun: 1,
          reach: 40,
          fade: 10,
          priority: 2,
        },
        0,
      ),
    ],
  });
}

/** Distance (m) from p to the chord a–b (relative positions in meters) and its parameter. */
function nearest(p: number[], a: number[], b: number[]): [number, number] {
  const ab = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const ap = [p[0]! - a[0]!, p[1]! - a[1]!, p[2]! - a[2]!];
  const l2 = ab[0]! ** 2 + ab[1]! ** 2 + ab[2]! ** 2;
  const t =
    l2 > 0
      ? Math.min(1, Math.max(0, (ap[0]! * ab[0]! + ap[1]! * ab[1]! + ap[2]! * ab[2]!) / l2))
      : 0;
  return [Math.hypot(ap[0]! - t * ab[0]!, ap[1]! - t * ab[1]!, ap[2]! - t * ab[2]!), t];
}

describe('the detail kernel’s edit work (WP-2.92a)', () => {
  const c = new Vec3d(0.3, 0.5, 0.8).normalize();
  const edits = winding(c);
  const t = tileForDirection(c, 7);
  const lists = edits.tileLists(t)!;
  const anchor = offsetPoint(c, 0, 500, -200, R);
  const packed = packAnchorEdits(edits, lists, [anchor], [500], 3000);
  const e: AnchorEdits = packed.anchors[0]!;
  const d = packed.data;

  it('packs a spline’s segments in runs, each a sphere round its chords', () => {
    expect(e.forms).toBe(1);
    const o = e.formAt;
    expect(d[o]).toBe(FOOTPRINT_CODE.spline);
    const n = d[o + 3]!;
    expect(n).toBeGreaterThan(4 * RUN_SEGMENTS);
    const runs = Math.ceil(n / RUN_SEGMENTS);
    expect(opLength(d, o)).toBe(HEAD + n * SEG_WORDS + runs * RUN_WORDS);
    // The lists follow one another: the walk ends where the next begins.
    expect(o + opLength(d, o)).toBe(e.gradeAt);
    for (let q = 0; q < runs; q++) {
      const r = o + HEAD + n * SEG_WORDS + q * RUN_WORDS;
      const center = [d[r]!, d[r + 1]!, d[r + 2]!];
      for (let k = q * RUN_SEGMENTS; k < Math.min(n, (q + 1) * RUN_SEGMENTS); k++) {
        const s = o + HEAD + k * SEG_WORDS;
        for (const at of [s, s + 3]) {
          const dist = Math.hypot(
            d[at]! - center[0]!,
            d[at + 1]! - center[1]!,
            d[at + 2]! - center[2]!,
          );
          expect(dist).toBeLessThanOrEqual(d[r + 3]! + 1e-3);
        }
        expect(Math.max(d[s + 8]!, d[s + 9]!)).toBeLessThanOrEqual(d[r + 4]!);
      }
    }
  });

  it('bounds every segment’s signed distance from below by its run’s', () => {
    const o = e.formAt;
    const n = d[o + 3]!;
    let skipped = 0;
    for (let i = 0; i < 400; i++) {
      // Points round the anchor, within its cell.
      const p = [Math.sin(i * 12.9898) * 2500, Math.cos(i * 78.233) * 2500, Math.sin(i * 3.7) * 50];
      let sdMin = Infinity;
      for (let q = 0; q < Math.ceil(n / RUN_SEGMENTS); q++) {
        const r = o + HEAD + n * SEG_WORDS + q * RUN_WORDS;
        const low =
          Math.hypot(p[0]! - d[r]!, p[1]! - d[r + 1]!, p[2]! - d[r + 2]!) -
          d[r + 3]! -
          RUN_SLACK -
          d[r + 4]!;
        for (let k = q * RUN_SEGMENTS; k < Math.min(n, (q + 1) * RUN_SEGMENTS); k++) {
          const s = o + HEAD + k * SEG_WORDS;
          const [dist, u] = nearest(
            p,
            [d[s]!, d[s + 1]!, d[s + 2]!],
            [d[s + 3]!, d[s + 4]!, d[s + 5]!],
          );
          const sd = dist - (d[s + 8]! + (d[s + 9]! - d[s + 8]!) * u);
          expect(low).toBeLessThan(sd - 0.5 * RUN_SLACK);
          sdMin = Math.min(sdMin, sd);
        }
        if (low >= sdMin) skipped++;
      }
    }
    // The bound is of use: most runs lie beyond a point's nearest segment.
    expect(skipped).toBeGreaterThan(100);
  });

  it('walks every run without culling', () => {
    const plain = packAnchorEdits(edits, lists, [anchor], [500], 3000, false);
    const pd = plain.data;
    const o = plain.anchors[0]!.formAt;
    const n = pd[o + 3]!;
    expect(pd.length).toBe(d.length);
    for (let q = 0; q < Math.ceil(n / RUN_SEGMENTS); q++)
      expect(pd[o + HEAD + n * SEG_WORDS + q * RUN_WORDS + 3]).toBeGreaterThan(1e29);
  });

  it('estimates an anchor’s work from its packed lists', () => {
    const n = d[e.formAt + 3]!;
    const w = anchorWork(d, e);
    expect(w.height).toBe(e.channels + 1 + 4 * (n + Math.ceil(n / RUN_SEGMENTS)));
    // A road's corridor lays its formation bare: its cover is walked as well.
    expect(w.cover).toBe(w.height - e.channels);
  });

  it('splits a job into contiguous submissions within the budget', () => {
    const work = new Float64Array(4225);
    for (let v = 0; v < work.length; v++) work[v] = v % 97 === 0 ? 5e4 : (v * 7919) % 300;
    work[1000] = 1e6;
    for (const budget of [Infinity, 1e6, 2e5, 1e4]) {
      const ranges = dispatchRanges(work, budget);
      expect(ranges[0]![0]).toBe(0);
      expect(ranges[ranges.length - 1]![1]).toBe(work.length);
      for (let k = 0; k < ranges.length; k++) {
        const [a, b] = ranges[k]!;
        expect(b).toBeGreaterThan(a);
        if (k > 0) expect(a).toBe(ranges[k - 1]![1]);
        let sum = 0;
        for (let v = a; v < b; v++) sum += work[v]!;
        // Over the budget only a vertex alone.
        if (sum > budget) expect(b - a).toBe(1);
      }
      if (budget === Infinity) expect(ranges).toHaveLength(1);
    }
    expect(dispatchRanges(new Float64Array(4225), 1)).toEqual([[0, 4225]]);
  });
});
