/**
 * The generation's stage timings as one report: the coarse pass (the tectonic world and its
 * graph, in the worker), the global pass (GPU detail and erosion, then drainage, rivers and
 * biomes in the worker) and the alignment of roads, each with its stages and a total. The
 * build screen shows it behind `?dev`; tools/timings.preview.ts prints it for a seed.
 *
 * The stage lists come as the pipeline records them (`StageTiming`, src/world/pipeline.ts);
 * the helpers below untangle the two that nest: the coarse pass's list ends with its own
 * total, and the global pass times the worker's whole stage, whose parts the worker reports.
 */
import type { ExactMode } from './gpu/exact/exactLib';
import type { StageTiming } from './pipeline';

/**
 * What tells whether two machines made the same rivers from a seed (D-1010): the water plan's
 * fingerprint (`riverFingerprint`), and what it holds for.
 */
export interface RiverMark {
  /** 16 hexadecimal digits. */
  print: string;
  /** `GENERATOR_VERSION`, and the global grid's cells along a face. */
  generator: number;
  gridN: number;
  /** How this GPU runs the exact kernels (`prepareExact`); the rivers are the same in either mode. */
  kernels: ExactMode;
}

/** The mark as a line of the report and the console. */
export function riverLine({ print, generator, gridN, kernels }: RiverMark): string {
  return `Rivers ${print} (generator ${generator}, ${gridN}², ${kernels} kernels)`;
}

/** One phase of a build: its stages, and its wall time when that differs from their sum. */
export interface TimingPhase {
  phase: string;
  stages: StageTiming[];
  /** Wall time of the phase (ms); the sum of the stages when absent. */
  totalMs?: number;
  /** A remark printed under the phase (e.g. "from the stored world"). */
  note?: string;
}

/** The stage the worker appends to the coarse pass: its wall time, not a stage of it. */
export const COARSE_TOTAL_STAGE = 'coarse pass total';
/** The global pass's lap that waits for the worker's finish stage. */
export const FINISH_LAP_STAGE = 'drainage, rivers, biomes (worker)';

/** The coarse pass as a phase: its stages, with the worker's total as the wall time. */
export function coarsePhase(timings: readonly StageTiming[]): TimingPhase {
  const total = timings.find((t) => t.stage === COARSE_TOTAL_STAGE);
  return {
    phase: 'Planet and its graph',
    stages: timings.filter((t) => t.stage !== COARSE_TOTAL_STAGE),
    totalMs: total?.ms,
  };
}

/**
 * The global pass as a phase: the GPU laps, with the worker's lap replaced by the worker's
 * own stages and what is left of the lap (transfers, queueing) as one more stage.
 * `global` is empty for a world loaded from the cache, which keeps only the worker's list.
 */
export function globalPhase(
  global: readonly StageTiming[],
  finish: readonly StageTiming[],
  gridN: number,
): TimingPhase {
  const stages: StageTiming[] = [];
  let total = 0;
  for (const t of global) {
    total += t.ms;
    if (t.stage !== FINISH_LAP_STAGE) {
      stages.push({ ...t });
      continue;
    }
    const inner = finish.reduce((s, f) => s + f.ms, 0);
    for (const f of finish) stages.push({ stage: `worker: ${f.stage}`, ms: f.ms });
    if (t.ms > inner) stages.push({ stage: 'worker: transfer and wait', ms: t.ms - inner });
  }
  if (global.length === 0) {
    for (const f of finish) stages.push({ stage: `worker: ${f.stage}`, ms: f.ms });
  }
  return {
    phase: `Terrain at ${gridN}²`,
    stages,
    totalMs: global.length > 0 ? total : undefined,
    note: global.length === 0 ? 'GPU stages not stored with the world' : undefined,
  };
}

/**
 * The main thread's own work between the phases (showing the coarse world, preparing the
 * terrain, building the scenes), with what is left of the wall time once every phase and
 * lap is counted (hand-offs between threads, structured clones, waits) as one more stage.
 */
export function mainThreadPhase(
  phase: string,
  laps: readonly StageTiming[],
  wallMs: number,
  others: readonly TimingPhase[],
): TimingPhase {
  const counted = timingReport(others).totalMs + outerStages(laps).reduce((s, t) => s + t.ms, 0);
  const stages = [...laps];
  if (wallMs > counted)
    stages.push({ stage: 'hand-offs between threads, waits', ms: wallMs - counted });
  return { phase, stages };
}

export interface TimingReport {
  phases: { phase: string; ms: number; note?: string; stages: StageTiming[] }[];
  totalMs: number;
}

/**
 * The stages without those nested in another: a stage named `<other>: <part>` is a lap inside
 * `<other>` when that stage exists too (the graph's "features" and its "features: water").
 */
export function outerStages(stages: readonly StageTiming[]): StageTiming[] {
  const names = new Set(stages.map((t) => t.stage));
  return stages.filter((t) => {
    for (let i = t.stage.indexOf(': '); i > 0; i = t.stage.indexOf(': ', i + 2)) {
      if (names.has(t.stage.slice(0, i))) return false;
    }
    return true;
  });
}

export function timingReport(phases: readonly TimingPhase[]): TimingReport {
  const out = phases.map((p) => {
    const stages = outerStages(p.stages);
    return {
      phase: p.phase,
      ms: p.totalMs ?? stages.reduce((s, t) => s + t.ms, 0),
      note: p.note,
      stages,
    };
  });
  return { phases: out, totalMs: out.reduce((s, p) => s + p.ms, 0) };
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(ms < 10_000 ? 2 : 1).padStart(7);
}

/**
 * The report as monospaced text: each phase with its total and share, then its stages
 * slowest first (`top` of them, the rest summed into one line), then the total.
 */
export function formatTimingReport(report: TimingReport, top = 8): string {
  const lines: string[] = [];
  const share = (ms: number) =>
    `${((100 * ms) / Math.max(1e-9, report.totalMs)).toFixed(0).padStart(3)}%`;
  const width = 44;
  for (const p of report.phases) {
    lines.push(`${p.phase.padEnd(width)} ${seconds(p.ms)} s ${share(p.ms)}`);
    if (p.note) lines.push(`  (${p.note})`);
    const sorted = [...p.stages].sort((a, b) => b.ms - a.ms);
    for (const t of sorted.slice(0, top)) {
      lines.push(`  ${t.stage.slice(0, width - 2).padEnd(width - 2)} ${seconds(t.ms)} s`);
    }
    const rest = sorted.slice(top);
    if (rest.length > 0) {
      const ms = rest.reduce((s, t) => s + t.ms, 0);
      lines.push(`  ${`${rest.length} more stages`.padEnd(width - 2)} ${seconds(ms)} s`);
    }
  }
  lines.push(`${'Total'.padEnd(width)} ${seconds(report.totalMs)} s`);
  return lines.join('\n');
}
