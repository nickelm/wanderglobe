/**
 * The build's cheap checks (WP-2.99, P-042's _Invariants and checks_ stage 8, D-501, D-510): the
 * checks of a world's edits that cost a fraction of a second, run as the build's last stage and
 * reported in `?dev` and the debug panel, never stopping a build (D-510). Two halves, by what
 * they read:
 *
 * - **The record's checks** (`recordChecks`): plain data only — the alignment record and the
 *   stored seams — so they run in a worker (`alignment.worker.ts`, `kind: 'checks'`) beside the
 *   main thread's scenes, and the tools run them inline:
 *   - _grades_: the length of road on the ground over its class's maximum (0 m), and the
 *     steepest grade in a tunnel (≤ 25%, `TUNNEL_GRADE`), from the design profile
 *     (`gradeHistograms`);
 *   - _seams_ (P-042's zero gaps and watertight openings at the portals, the part that the
 *     record holds): every portal of every bore has a seam, closed, of finite vertices, each loop
 *     of three or more; that the seams lie on the drawn surface within 1 cm is the trace's own
 *     bound, measured by `tools/seams.preview.ts`.
 * - **The edits' checks** (`editsChecks`): they read the one height function's edits, built on
 *   the main thread, so they run there, a few milliseconds at a time once the world is shown
 *   (`editsChecksBeside`, WP-2.175):
 *   - _channels_: no raise inside a protected channel (`channelRaises`, over the global grid),
 *     sampled every `channelStep` m (the stack's protection, applied last, holds it by
 *     construction; the tools check every 2 m);
 *   - _cover_: the bores' hold, rock of at least `BORE_HOLD.margin` over the crown on the axis
 *     along every bore clear of its faces' ramps (the final surface over the record's drawn
 *     ground at its points; the tools' comb across the bore's width is `tools/edits.report`'s);
 *   - _folding_: layer 0's record and folding checks (`layerZeroCheck`, WP-2.101b);
 *   - _berms_ (only where the berms are drawn, `?berms=1`, D-721): the volume balance of a sample
 *     of them within 2% (`bermBalance`, D-547).
 *
 * The spikes, continuity and material checks and the gap measure at the faces need the drawn
 * tiles and stay in the tools (`tools/edits.report.preview.ts`), as P-042 places them.
 *
 * Pure: no three.js.
 */
import { Vec3d } from '../../core/vec3d';
import { BORE_HOLD } from '../edits/boreHold';
import { layerZeroCheck } from '../edits/checks';
import type { DeformField } from '../edits/deform';
import { decodeSeams } from '../edits/seams';
import type { Seam } from '../edits/seams';
import type { TerrainEdits } from '../edits/terrainEdits';
import type { RiverSegments } from '../riverIndex';
import { STRUCTURE, TUNNEL_GRADE } from './alignment';
import { alignedPoint } from './alignments';
import type { Alignments } from './alignments';
import { bermBalance } from './berms';
import type { BermEdit } from './berms';
import { channelRaiseSteps, GRADE_SLACK, gradeHistograms } from './editChecks';
import { onGround } from './link';
import { crownHeight, tunnelRecords } from './tunnels';

/** The checks' figures (tuning values). */
export const WORLD_CHECKS = {
  /** Whether the build runs them (`?checks=0` and `CHECKS=0` turn them off). */
  enabled: true,
  /** Berms whose balance the build checks, evenly through the list (the tools check every one). */
  bermSample: 200,
  /** A berm's balance within this share of its spoil (D-547). */
  bermBalance: 0.02,
  /**
   * The channels' check: a sample every this many m along a carved segment (m; the tools' full
   * check, `tools/edits.report.preview.ts`, every 2 m: some 1.4 million samples and 20 s a world
   * on the machine of the tools, against about 50,000 and 1 s here)...
   */
  channelStep: 20,
  /** ...whose middle lies in a tile of this level that an edit reaches (the tools' is 8). */
  channelLevel: 12,
} as const;

/** One check's row of the report. */
export interface CheckRow {
  check: string;
  /** What was measured, and its value. */
  measure: string;
  value: string;
  threshold: string;
  pass: boolean;
  /** Its own cost (ms). */
  ms: number;
}

/** The record's checks of a world: plain data, for a worker. */
export interface RecordChecksInput {
  alignments: Alignments;
  /** The stored seams (`encodeSeams`), or null when none were traced. */
  seams: ArrayBuffer | null;
}

const timed = (fn: () => Omit<CheckRow, 'ms'>): CheckRow => {
  const t0 = performance.now();
  const row = fn();
  return { ...row, ms: performance.now() - t0 };
};

/** `timed` for a check in steps: what the steps themselves take. */
function* timedSteps(fn: () => Generator<void, Omit<CheckRow, 'ms'>>): Generator<void, CheckRow> {
  const steps = fn();
  let ms = 0;
  for (;;) {
    const t0 = performance.now();
    const { done, value } = steps.next();
    ms += performance.now() - t0;
    if (done) return { ...value, ms };
    yield;
  }
}

const km = (m: number) => (m / 1000).toFixed(1);

/** The length of tunnel steeper than `limit` (m), by link (the most first), and the steepest grade. */
export function tunnelSteep(
  al: Alignments,
  limit: number,
): { over: number; links: [number, number][]; steepest: number } {
  const a = new Vec3d();
  const b = new Vec3d();
  const by = new Map<number, number>();
  let over = 0;
  let steepest = 0;
  for (let k = 0; k < al.count; k++) {
    if (onGround(al.network[k]!)) continue;
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      if (al.structure[i - 1] !== STRUCTURE.Tunnel && al.structure[i] !== STRUCTURE.Tunnel)
        continue;
      const len = alignedPoint(al, k, i - 1, a).distanceTo(alignedPoint(al, k, i, b)) * al.radius;
      if (len <= 0) continue;
      const g = Math.abs(al.design[i]! - al.design[i - 1]!) / len;
      steepest = Math.max(steepest, g);
      if (g > limit) {
        over += len;
        by.set(k, (by.get(k) ?? 0) + len);
      }
    }
  }
  return { over, links: [...by].sort((x, y) => y[1] - x[1]).slice(0, 6), steepest };
}

/** The grades and the seams, from the record (worker-safe). */
export function recordChecks(input: RecordChecksInput): CheckRow[] {
  const al = input.alignments;
  const rows: CheckRow[] = [];
  rows.push(
    timed(() => {
      const hs = gradeHistograms(al);
      const over = hs.reduce((a, h) => a + h.overOpen, 0);
      const open = hs.reduce((a, h) => a + h.open.reduce((x, y) => x + y, 0), 0);
      const byClass = hs
        .filter((h) => h.overOpen > 0)
        .map(
          (h) =>
            `${h.cls} ${h.overOpen.toFixed(0)} m, links ${h.worst.map(([k, m]) => `${k} (${m.toFixed(0)} m)`).join(', ')}`,
        )
        .join('; ');
      return {
        check: 'grades, open',
        measure: `road on the ground over its class's maximum, of ${km(open)} km`,
        value: over > 0 ? `${over.toFixed(0)} m (${byClass})` : '0 m',
        threshold: '0 m',
        pass: over === 0,
      };
    }),
  );
  rows.push(
    timed(() => {
      const t = tunnelSteep(al, TUNNEL_GRADE + GRADE_SLACK);
      return {
        check: 'grades, tunnels',
        measure: `length in tunnels over ${(TUNNEL_GRADE * 100).toFixed(0)}% (past the record's rounding), its links; the steepest`,
        value:
          `${t.over.toFixed(1)} m` +
          (t.links.length
            ? ` (links ${t.links.map(([k, m]) => `${k}: ${m.toFixed(1)} m`).join(', ')})`
            : '') +
          `; ${(t.steepest * 100).toFixed(2)}%`,
        threshold: '0 m',
        pass: t.over === 0,
      };
    }),
  );
  rows.push(
    timed(() => {
      const bores = tunnelRecords(al).length;
      const portals = 2 * bores;
      const seams: Seam[] = input.seams ? decodeSeams(input.seams) : [];
      const at = new Set<number>();
      let open = 0;
      let bad = 0;
      for (const s of seams) {
        if (s.owner.kind !== 'tunnel' || s.kind !== 'opening') continue;
        at.add(s.id);
        if (!s.closed) open++;
        let finite = s.vertices.length >= 9;
        for (let i = 0; finite && i < s.vertices.length; i++)
          finite = Number.isFinite(s.vertices[i]!);
        const loops = s.hole ?? Uint32Array.of(0, s.vertices.length / 3);
        for (let l = 0; finite && l + 1 < loops.length; l += 2)
          finite = loops[l + 1]! - loops[l]! >= 3;
        if (!finite) bad++;
      }
      const missing = portals - at.size;
      return {
        check: 'seams',
        measure: `portals of ${bores} bores with a closed seam of finite loops; missing, open, broken`,
        value: `${at.size - open - bad} of ${portals}; ${missing}, ${open}, ${bad}`,
        threshold: 'every portal',
        pass: missing === 0 && open === 0 && bad === 0,
      };
    }),
  );
  return rows;
}

/** What the main thread's checks read. */
export interface EditsChecksInput {
  alignments: Alignments;
  edits: TerrainEdits;
  /** The carved rivers' segments (the river index's). */
  channels: RiverSegments;
  /** The ground before the edits on the global grid, for the channels' check. */
  base: (dir: Readonly<Vec3d>) => number;
  /** Layer 0's records, if any. */
  deform: DeformField | null;
  /** The berms, where they are drawn (`?berms=1`). */
  berms?: readonly BermEdit[] | null;
}

/** The channels, the bores' cover, layer 0 and the berms, from the edits (main thread). */
export function editsChecks(input: EditsChecksInput): CheckRow[] {
  const steps = editsCheckSteps(input);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/**
 * `editsChecks` beside a page that is in use: at most `EDITS_CHECKS_SLICE` ms at a time, with a
 * pause as long as a frame between. Null once `stop` turns true.
 */
export async function editsChecksBeside(
  input: EditsChecksInput,
  stop: () => boolean,
): Promise<CheckRow[] | null> {
  const steps = editsCheckSteps(input);
  while (!stop()) {
    const t0 = performance.now();
    while (performance.now() - t0 < EDITS_CHECKS_SLICE) {
      const { done, value } = steps.next();
      if (done) return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  return null;
}

/** The longest `editsChecksBeside` holds the thread (ms), but for one step. */
const EDITS_CHECKS_SLICE = 4;

function* editsCheckSteps(input: EditsChecksInput): Generator<void, CheckRow[]> {
  const { alignments: al, edits } = input;
  const R = edits.radius;
  const rows: CheckRow[] = [];
  rows.push(
    yield* timedSteps(function* () {
      const c = yield* channelRaiseSteps(
        edits,
        input.channels,
        input.base,
        WORLD_CHECKS.channelStep,
        0.01,
        WORLD_CHECKS.channelLevel,
      );
      return {
        check: 'channels',
        measure: `samples raised over 1 cm inside a protected channel, of ${c.checked}; worst`,
        value: `${c.violations}; ${c.worst.toFixed(2)} m`,
        threshold: '0',
        pass: c.violations === 0,
      };
    }),
  );
  yield;
  rows.push(
    timed(() => {
      const d = new Vec3d();
      let stations = 0;
      let thin = 0;
      let worst = Infinity;
      for (const t of tunnelRecords(al)) {
        const crown = crownHeight(t.halfWidth);
        for (let j = 0; j < t.points.length; j++) {
          const s = t.s[j]!;
          if (s < t.portals[0] + BORE_HOLD.alongFade || s > t.portals[1] - BORE_HOLD.alongFade)
            continue;
          d.copy(t.points[j]!);
          const cover = edits.apply(d, al.ground[t.i0 + j]!) - (t.design[j]! + crown);
          stations++;
          worst = Math.min(worst, cover);
          if (cover < BORE_HOLD.margin - 0.01) thin++;
        }
      }
      return {
        check: 'cover',
        measure: `record points on a bore's axis under ${BORE_HOLD.margin} m of rock over the crown, of ${stations}; least`,
        value: `${thin}; ${stations ? worst.toFixed(2) : '–'} m`,
        threshold: '0',
        pass: thin === 0,
      };
    }),
  );
  yield;
  rows.push(
    timed(() => {
      const r = layerZeroCheck(input.deform);
      const folds = r.fold?.folds ?? 0;
      return {
        check: 'folding',
        measure: "layer 0's records outside D-545, folding triangles",
        value: `${r.records} records; ${r.failing.length}, ${folds}`,
        threshold: '0, 0',
        pass: r.failing.length === 0 && folds === 0,
      };
    }),
  );
  const berms = input.berms;
  if (berms && berms.length > 0)
    rows.push(
      timed(() => {
        const n = Math.min(berms.length, WORLD_CHECKS.bermSample);
        let off = 0;
        let worst = 1;
        for (let q = 0; q < n; q++) {
          const b = berms[Math.floor(((q + 0.5) * berms.length) / n)]!;
          const { ratio } = bermBalance(b, R);
          if (Math.abs(ratio - 1) > Math.abs(worst - 1)) worst = ratio;
          if (Math.abs(ratio - 1) > WORLD_CHECKS.bermBalance) off++;
        }
        return {
          check: 'berms',
          measure: `berms of a sample of ${n} (of ${berms.length}) off their spoil by over ${WORLD_CHECKS.bermBalance * 100}%; worst ratio`,
          value: `${off}; ${worst.toFixed(4)}`,
          threshold: '0',
          pass: off === 0,
        };
      }),
    );
  return rows;
}

/** The report's lines: a summary, then a row per check. */
export function checkLines(rows: readonly CheckRow[]): string[] {
  const failed = rows.filter((r) => !r.pass);
  const ms = rows.reduce((a, r) => a + r.ms, 0);
  const head =
    `Checks: ${rows.length - failed.length} of ${rows.length} pass in ${ms.toFixed(0)} ms` +
    (failed.length ? `; failing: ${failed.map((r) => r.check).join(', ')}` : '');
  return [
    head,
    ...rows.map(
      (r) =>
        `  ${r.pass ? 'pass' : 'FAIL'}  ${r.check}: ${r.measure}: ${r.value} (${r.threshold}; ${r.ms.toFixed(0)} ms)`,
    ),
  ];
}
