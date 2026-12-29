import { GpuTally } from '../src/world/gpu/gpuContext';
import { describe, expect, it } from 'vitest';
import { NETWORK } from '../src/world/networks/link';
import { LinkClock } from '../src/world/networks/linkClock';
import {
  coarsePhase,
  COARSE_TOTAL_STAGE,
  FINISH_LAP_STAGE,
  formatTimingReport,
  globalPhase,
  mainThreadPhase,
  outerStages,
  PartLaps,
  kernelLine,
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

  it('tells what the large kernels and the bare ground took', () => {
    const tally = new GpuTally();
    Object.assign(tally, { kernels: 3, compileMs: 21_040, waitedMs: 5000 });
    Object.assign(tally, { bareCalls: 40, bareTiles: 160.4, bareMs: 12_300 });
    expect(kernelLine(tally)).toBe(
      'Ground kernels: 3 compiled beside the build, the slowest in 21.0 s, waited for 5.0 s; ' +
        'bare ground: 160 tiles in 40 dispatches, 12.3 s',
    );
    // Which of them it was, where they are named (WP-2.175).
    tally.each.push(['the tiles', 21_040], ['the bare ground at level 3', 9000]);
    expect(kernelLine(tally)).toContain(
      'the slowest in 21.0 s (the tiles 21.0 s, the bare ground at level 3 9.0 s), waited for 5.0 s;',
    );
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

  it('says so where more is counted than the wall time, and lists what ran beside', () => {
    const p = mainThreadPhase('Main', [{ stage: 's', ms: 3000 }], 1000, []);
    expect(p.note).toMatch(/^2\.00 s overlap/);
    const report = timingReport([
      { phase: 'A', stages: [{ stage: 'a', ms: 100 }], beside: [{ stage: 'pool', ms: 9000 }] },
    ]);
    expect(report.totalMs).toBe(100);
    expect(formatTimingReport(report)).toMatch(/beside these.*\n {4}pool\s+9\.00 s/);
  });

  it('times the parts of a stage by their starts', () => {
    let t = 0;
    const parts = new PartLaps(() => t);
    parts.start('a');
    t = 5;
    parts.start('b');
    t = 12;
    parts.end();
    expect(parts.stages).toEqual([
      { stage: 'a', ms: 5 },
      { stage: 'b', ms: 7 },
    ]);
  });
});

describe("the links' clock", () => {
  it('counts every moment once, and the roads apart from the paths', async () => {
    let t = 0;
    const clock = new LinkClock(() => t);
    const make = (ms: number) => clock.ground(async () => void (await Promise.resolve((t += ms))));
    // Two calls for tiles that overlap, and a lookup in the midst of one.
    let done = () => undefined as void;
    const slow = clock.ground(() => new Promise<void>((r) => (done = r)));
    t = 10;
    clock.lookup(() => (t += 3));
    await make(4);
    t += 1;
    done();
    await slow;
    t += 20;
    clock.roadsDone();
    await make(5);
    t += 7;
    const work = {
      planMs: [100, 200, 50] as const,
      groundMs: 1,
      profileMs: 2,
      slowestMs: 3,
    };
    const [roads, paths] = clock.phases(4, work);
    expect(roads!.stages.map((s) => s.ms)).toEqual([15, 3, 20]);
    expect(paths!.stages.map((s) => s.ms)).toEqual([5, 0, 7]);
    expect(timingReport([roads!, paths!]).totalMs).toBe(t);
    expect(roads!.beside![0]!.ms).toBe(work.planMs[NETWORK.Road]);
    expect(paths!.beside).toEqual([
      { stage: 'routing', ms: 200 },
      { stage: 'routing the tracks', ms: 50 },
    ]);
  });
});
