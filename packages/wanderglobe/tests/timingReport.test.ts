import { describe, expect, it } from 'vitest';
import {
  coarsePhase,
  COARSE_TOTAL_STAGE,
  FINISH_LAP_STAGE,
  formatTimingReport,
  globalPhase,
  mainThreadPhase,
  outerStages,
  riverLine,
  timingReport,
} from '../src/world/timingReport';

describe('timing report', () => {
  it('takes the coarse pass total as the wall time, not as a stage', () => {
    const p = coarsePhase([
      { stage: 'plates', ms: 100 },
      { stage: 'graph: roads', ms: 50 },
      { stage: COARSE_TOTAL_STAGE, ms: 180 },
    ]);
    expect(p.stages.map((s) => s.stage)).toEqual(['plates', 'graph: roads']);
    expect(p.totalMs).toBe(180);
  });

  it("replaces the global pass's worker lap by the worker's stages and the remainder", () => {
    const p = globalPhase(
      [
        { stage: 'detail + upsample', ms: 300 },
        { stage: 'erosion', ms: 2000 },
        { stage: FINISH_LAP_STAGE, ms: 1000 },
      ],
      [
        { stage: 'drainage', ms: 400 },
        { stage: 'rivers', ms: 500 },
      ],
      1024,
    );
    expect(p.phase).toBe('Terrain at 1024²');
    expect(p.totalMs).toBe(3300);
    expect(p.stages).toEqual([
      { stage: 'detail + upsample', ms: 300 },
      { stage: 'erosion', ms: 2000 },
      { stage: 'worker: drainage', ms: 400 },
      { stage: 'worker: rivers', ms: 500 },
      { stage: 'worker: transfer and wait', ms: 100 },
    ]);
  });

  it("keeps a stored world's worker stages and says the GPU stages are missing", () => {
    const p = globalPhase([], [{ stage: 'rivers', ms: 500 }], 512);
    expect(p.totalMs).toBeUndefined();
    expect(p.stages).toEqual([{ stage: 'worker: rivers', ms: 500 }]);
    expect(p.note).toMatch(/not stored/);
  });

  it('drops stages nested in another, by name', () => {
    const stages = [
      { stage: 'graph: roads', ms: 1 },
      { stage: 'graph: features: water', ms: 2 },
      { stage: 'graph: features', ms: 5 },
      { stage: 'worker: zones', ms: 3 },
    ];
    expect(outerStages(stages).map((s) => s.stage)).toEqual([
      'graph: roads',
      'graph: features',
      'worker: zones',
    ]);
    expect(timingReport([{ phase: 'P', stages }]).phases[0]!.ms).toBe(9);
  });

  it("counts the main thread's laps and leaves the rest of the wall time as hand-offs", () => {
    const others = [
      { phase: 'A', stages: [{ stage: 'a', ms: 100 }] },
      { phase: 'B', stages: [{ stage: 'b', ms: 50 }], totalMs: 60 },
    ];
    const p = mainThreadPhase('Main', [{ stage: 'scenes', ms: 30 }], 250, others);
    expect(p.stages).toEqual([
      { stage: 'scenes', ms: 30 },
      { stage: 'hand-offs between threads, waits', ms: 60 },
    ]);
    // No remainder when the wall time is all counted.
    expect(mainThreadPhase('Main', [{ stage: 's', ms: 10 }], 10, []).stages).toHaveLength(1);
  });

  it('names the rivers with what their fingerprint holds for', () => {
    const mark = { print: '1d64f4649eeb0da9', generator: 40, gridN: 512 };
    expect(riverLine({ ...mark, kernels: 'guarded' })).toBe(
      'Rivers 1d64f4649eeb0da9 (generator 40, 512², guarded kernels)',
    );
    expect(riverLine({ ...mark, kernels: 'integer' })).toContain('integer kernels');
  });

  it('sums phases and prints the slowest stages first, the rest on one line', () => {
    const stages = Array.from({ length: 10 }, (_, i) => ({ stage: `s${i}`, ms: (i + 1) * 10 }));
    const report = timingReport([
      { phase: 'A', stages },
      { phase: 'B', stages: [{ stage: 'align', ms: 450 }], totalMs: 500 },
    ]);
    expect(report.phases.map((p) => p.ms)).toEqual([550, 500]);
    expect(report.totalMs).toBe(1050);
    const text = formatTimingReport(report, 3);
    const lines = text.split('\n');
    expect(lines[0]).toMatch(/^A\s+0\.55 s\s+52%$/);
    expect(lines[1]).toMatch(/^ {2}s9\s+0\.10 s$/);
    expect(lines[4]).toMatch(/^ {2}7 more stages\s+0\.28 s$/);
    expect(lines.at(-1)).toMatch(/^Total\s+1\.05 s$/);
  });
});
