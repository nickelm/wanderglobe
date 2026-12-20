/**
 * The organic roads' measures (WP-2.104a, P-043's _Benchmarks_): the plan's and the profile's
 * spectra (the root mean square of the lateral deviation, and of the design's, in the 20–60,
 * 60–300 and 300–1000 m bands, per class), the grades against the class's bound, the stored
 * points (the edits' segments), the structures, and the profile's time.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/organicRoads.preview.ts
 *
 * Two modes:
 * - PLANS=path (a seed's stored plans, `tools/alignment.preview.ts` PLANS): every road's profile
 *   designed again with the organic terms off and on (ORGANIC, ROAD_WOBBLE, ROAD_UNDULATION),
 *   the ground at the moved points taken from the plan's own ground along it (a lateral shift
 *   of a meter or two moves no stored height: the quick check; the records' check is below).
 *   SAVE_BEFORE, SAVE_AFTER write the records.
 * - BEFORE=record AFTER=record: the same measures on two records of the whole stage.
 *
 * Env: SEED (a label), OUT (tools/out/wp2104), TAG.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  alignedPoint,
  alignmentCorridors,
  alignmentStats,
  packAlignments,
} from '../src/world/networks/alignments';
import { SECTION_WORDS, undulationAt } from '../src/world/edits/organic';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK, profileLink, UNROUTED } from '../src/world/networks/link';
import { gradeHistograms } from '../src/world/networks/editChecks';
import type { AlignedLink, LinkPlan } from '../src/world/networks/link';
import { organicProfile } from '../src/world/networks/fineGround';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { ROUTE_CLASSES } from '../src/world/networks/router';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';

const env = process.env;
const BANDS = [
  [20, 60],
  [60, 300],
  [300, 1000],
] as const;
const STEP = 5;

/** Box filter of `x` (n×dim) over ±r samples, three times: a Gaussian of σ ≈ r. */
function blur(x: Float64Array, dim: number, r: number): Float64Array {
  let a = x;
  const n = x.length / dim;
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float64Array(a.length);
    for (let d = 0; d < dim; d++) {
      let sum = 0;
      let cnt = 0;
      for (let i = -r; i <= r; i++)
        if (i >= 0 && i < n) {
          sum += a[i * dim + d]!;
          cnt++;
        }
      for (let i = 0; i < n; i++) {
        out[i * dim + d] = sum / cnt;
        const add = i + r + 1;
        const drop = i - r;
        if (add < n) {
          sum += a[add * dim + d]!;
          cnt++;
        }
        if (drop >= 0) {
          sum -= a[drop * dim + d]!;
          cnt--;
        }
      }
    }
    a = out;
  }
  return a;
}

/** The σ (samples) of a low-pass at wavelength λ (m): σ = λ / (2π) · √2 … half power near λ. */
const sigma = (lambda: number) => Math.max(1, Math.round(lambda / (2 * Math.PI) / STEP));

interface Run {
  key: string;
  link: number;
  /** Resampled every STEP m: positions (m, xyz on the sphere) and the design. */
  p: Float64Array;
  z: Float64Array;
}

/** The ground stretches of a record's roads of one class, resampled every STEP m. */
/** The surface's lift on the centerline at a record point and a fraction toward the next. */
type Lift = (q: number, f: number) => number;
const LIFTS = new WeakMap<Alignments, Lift>();

function runsOf(al: Alignments): Run[] {
  const lift = LIFTS.get(al);
  const out: Run[] = [];
  const R = al.radius;
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    if (al.network[k] !== NETWORK.Road) continue;
    const o0 = al.offsets[k]!;
    const o1 = al.offsets[k + 1]!;
    let i = o0;
    while (i < o1) {
      const c = al.cls[i]!;
      if (al.structure[i] !== STRUCTURE.Corridor || c === UNROUTED) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < o1 && al.structure[j + 1] === STRUCTURE.Corridor && al.cls[j + 1] === c) j++;
      if (j > i) {
        const pts: number[] = [];
        const zs: number[] = [];
        let carry = 0;
        for (let q = i; q < j; q++) {
          alignedPoint(al, k, q, a);
          alignedPoint(al, k, q + 1, b);
          const L = a.distanceTo(b) * R;
          for (let t = carry; t < L; t += STEP) {
            const f = L > 0 ? t / L : 0;
            pts.push(
              (a.x + (b.x - a.x) * f) * R,
              (a.y + (b.y - a.y) * f) * R,
              (a.z + (b.z - a.z) * f) * R,
            );
            zs.push(
              al.design[q]! + (al.design[q + 1]! - al.design[q]!) * f + (lift ? lift(q, f) : 0),
            );
            carry = t + STEP - L;
          }
          if (carry < 0) carry = 0;
        }
        if (zs.length * STEP > 2200)
          out.push({
            key: CLASS_KEYS[c]!,
            link: k,
            p: Float64Array.from(pts),
            z: Float64Array.from(zs),
          });
      }
      i = j + 1;
    }
  }
  return out;
}

/**
 * The organic surface's lift on the centerline (the undulation, WP-2.104a, as the edit writes
 * it: the crown and the crossfall leave the centerline at the design) registered for `al`'s runs,
 * evaluated at every sample between the stored points. LIFT=0 measures the stored design alone.
 */
function lifted(al: Alignments, seed: string): Alignments {
  if (env.LIFT === '0') return al;
  const sw = organicSwitchesFromEnv(env);
  const n = al.offsets[al.count]!;
  const corr = new Int32Array(n).fill(-1);
  const local = new Int32Array(n);
  const station = new Float64Array(n);
  const cs = alignmentCorridors(al, seed, null, sw);
  cs.forEach((c, ci) => {
    if (!c.surface || !c.source) return;
    let st = 0;
    for (let q = 0; q < c.elevation.length; q++) {
      if (q > 0)
        st +=
          Math.hypot(
            c.points[q * 3]! - c.points[q * 3 - 3]!,
            c.points[q * 3 + 1]! - c.points[q * 3 - 2]!,
            c.points[q * 3 + 2]! - c.points[q * 3 - 1]!,
          ) * al.radius;
      corr[c.source.first + q] = ci;
      local[c.source.first + q] = q;
      station[c.source.first + q] = st;
    }
  });
  let most = 0;
  const lift: Lift = (q, f) => {
    const ci = corr[q]!;
    if (ci < 0 || corr[q + 1] !== ci) return 0;
    const sf = cs[ci]!.surface!;
    const a = local[q]! * SECTION_WORDS + 2;
    const m = sf.section[a]! + (sf.section[a + SECTION_WORDS]! - sf.section[a]!) * f;
    if (m === 0) return 0;
    const v = m * undulationAt(sf.waves, 0, station[q]! + (station[q + 1]! - station[q]!) * f);
    most = Math.max(most, Math.abs(v));
    return v;
  };
  LIFTS.set(al, lift);
  queueMicrotask(() => console.log(`the undulation on the centerline: up to ${most.toFixed(2)} m`));
  return al;
}

/** Per class: the drawn road's steepest grade over 10 m on its open runs, and the km past it. */
function runGrades(al: Alignments) {
  const acc: Record<string, { steepest: number; over: number; km: number }> = {};
  for (const run of runsOf(al)) {
    const e = (acc[run.key] ??= { steepest: 0, over: 0, km: 0 });
    const bound = ROUTE_CLASSES[run.key as keyof typeof ROUTE_CLASSES].maxGrade;
    for (let i = 2; i < run.z.length; i += 2) {
      const g = Math.abs(run.z[i]! - run.z[i - 2]!) / (2 * STEP);
      e.steepest = Math.max(e.steepest, g);
      if (g > bound + 1e-4) e.over += 2 * STEP;
      e.km += (2 * STEP) / 1000;
    }
  }
  return acc;
}

/** The bands' energy (RMS, m) of the lateral deviation and of the design, per class. */
function spectra(al: Alignments) {
  const acc: Record<string, { n: number; plan: number[]; prof: number[] }> = {};
  for (const run of runsOf(al)) {
    const n = run.z.length;
    const e = (acc[run.key] ??= { n: 0, plan: BANDS.map(() => 0), prof: BANDS.map(() => 0) });
    // Leave out a kilometer at each end (the filters' edges).
    const edge = Math.round(1000 / STEP);
    if (n <= 2 * edge) continue;
    const ref = blur(run.p, 3, sigma(1000));
    BANDS.forEach(([lo, hi], bi) => {
      const pl = blur(run.p, 3, sigma(lo));
      const ph = blur(run.p, 3, sigma(hi));
      const zl = blur(run.z, 1, sigma(lo));
      const zh = blur(run.z, 1, sigma(hi));
      let sp = 0;
      let sz = 0;
      for (let i = edge; i < n - edge; i++) {
        // The lateral direction: across the reference's tangent, in the ground's plane.
        const i0 = Math.max(0, i - 2);
        const i1 = Math.min(n - 1, i + 2);
        const tx = ref[i1 * 3]! - ref[i0 * 3]!;
        const ty = ref[i1 * 3 + 1]! - ref[i0 * 3 + 1]!;
        const tz = ref[i1 * 3 + 2]! - ref[i0 * 3 + 2]!;
        const ux = ref[i * 3]!;
        const uy = ref[i * 3 + 1]!;
        const uz = ref[i * 3 + 2]!;
        let lx = uy * tz - uz * ty;
        let ly = uz * tx - ux * tz;
        let lz = ux * ty - uy * tx;
        const l = Math.hypot(lx, ly, lz) || 1;
        lx /= l;
        ly /= l;
        lz /= l;
        const dx = pl[i * 3]! - ph[i * 3]!;
        const dy = pl[i * 3 + 1]! - ph[i * 3 + 1]!;
        const dz = pl[i * 3 + 2]! - ph[i * 3 + 2]!;
        const y = dx * lx + dy * ly + dz * lz;
        sp += y * y;
        const w = zl[i]! - zh[i]!;
        sz += w * w;
      }
      e.plan[bi]! += sp;
      e.prof[bi]! += sz;
    });
    e.n += n - 2 * edge;
  }
  return Object.fromEntries(
    Object.entries(acc).map(([k, v]) => [
      k,
      {
        km: (v.n * STEP) / 1000,
        plan: v.plan.map((x) => Math.sqrt(x / Math.max(1, v.n))),
        profile: v.prof.map((x) => Math.sqrt(x / Math.max(1, v.n))),
      },
    ]),
  );
}

/** Per sample of a run: the lateral deviation (m) in each band, and the design's. */
function bandsOf(run: Run): { plan: Float64Array[]; prof: Float64Array[] } {
  const n = run.z.length;
  const ref = blur(run.p, 3, sigma(1000));
  const plan: Float64Array[] = [];
  const prof: Float64Array[] = [];
  for (const [lo, hi] of BANDS) {
    const pl = blur(run.p, 3, sigma(lo));
    const ph = blur(run.p, 3, sigma(hi));
    const zl = blur(run.z, 1, sigma(lo));
    const zh = blur(run.z, 1, sigma(hi));
    const y = new Float64Array(n);
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 2);
      const i1 = Math.min(n - 1, i + 2);
      const tx = ref[i1 * 3]! - ref[i0 * 3]!;
      const ty = ref[i1 * 3 + 1]! - ref[i0 * 3 + 1]!;
      const tz = ref[i1 * 3 + 2]! - ref[i0 * 3 + 2]!;
      const ux = ref[i * 3]!;
      const uy = ref[i * 3 + 1]!;
      const uz = ref[i * 3 + 2]!;
      let lx = uy * tz - uz * ty;
      let ly = uz * tx - ux * tz;
      let lz = ux * ty - uy * tx;
      const l = Math.hypot(lx, ly, lz) || 1;
      lx /= l;
      ly /= l;
      lz /= l;
      y[i] =
        (pl[i * 3]! - ph[i * 3]!) * lx +
        (pl[i * 3 + 1]! - ph[i * 3 + 1]!) * ly +
        (pl[i * 3 + 2]! - ph[i * 3 + 2]!) * lz;
      w[i] = zl[i]! - zh[i]!;
    }
    plan.push(y);
    prof.push(w);
  }
  return { plan, prof };
}

/**
 * The bands on the before's smooth stretches (P-043: "energy in the 20 to 300 m bands where
 * there was none"): 2 km windows of the before's ground runs whose 20–60 and 60–300 m lateral
 * energy is under 0.3 m together, and the after's energy on the window round the after's nearest
 * point of the same link.
 */
function smoothWindows(before: Alignments, after: Alignments) {
  const W = Math.round(2000 / STEP);
  const edge = Math.round(1000 / STEP);
  const bRuns = runsOf(before);
  const aRuns = runsOf(after);
  const aBy = new Map<number, { run: Run; bands: ReturnType<typeof bandsOf> }[]>();
  for (const run of aRuns) {
    const l = aBy.get(run.link) ?? [];
    l.push({ run, bands: bandsOf(run) });
    aBy.set(run.link, l);
  }
  const acc: Record<string, { n: number; b: number[]; a: number[]; bz: number[]; az: number[] }> =
    {};
  for (const run of bRuns) {
    const n = run.z.length;
    if (n < W + 2 * edge) continue;
    const bb = bandsOf(run);
    for (let c = edge + W / 2; c + W / 2 + edge < n; c += W / 2) {
      const rms = (x: Float64Array, i0: number, i1: number) => {
        let s = 0;
        for (let i = i0; i < i1; i++) s += x[i]! * x[i]!;
        return s / Math.max(1, i1 - i0);
      };
      const lo = c - W / 2;
      const hi = c + W / 2;
      if (Math.sqrt(rms(bb.plan[0]!, lo, hi) + rms(bb.plan[1]!, lo, hi)) > 0.3) continue;
      // The after's nearest point of the same link.
      let best = Infinity;
      let hit: { run: Run; bands: ReturnType<typeof bandsOf> } | null = null;
      let at = 0;
      for (const cand of aBy.get(run.link) ?? []) {
        const m = cand.run.z.length;
        for (let i = 0; i < m; i += 4) {
          const d = Math.hypot(
            cand.run.p[i * 3]! - run.p[c * 3]!,
            cand.run.p[i * 3 + 1]! - run.p[c * 3 + 1]!,
            cand.run.p[i * 3 + 2]! - run.p[c * 3 + 2]!,
          );
          if (d < best) {
            best = d;
            hit = cand;
            at = i;
          }
        }
      }
      if (!hit || best > 50) continue;
      const m = hit.run.z.length;
      const alo = at - W / 2;
      const ahi = at + W / 2;
      if (alo < edge || ahi + edge > m) continue;
      const e = (acc[run.key] ??= {
        n: 0,
        b: [0, 0, 0],
        a: [0, 0, 0],
        bz: [0, 0, 0],
        az: [0, 0, 0],
      });
      e.n++;
      for (let k = 0; k < 3; k++) {
        e.b[k]! += rms(bb.plan[k]!, lo, hi);
        e.a[k]! += rms(hit.bands.plan[k]!, alo, ahi);
        e.bz[k]! += rms(bb.prof[k]!, lo, hi);
        e.az[k]! += rms(hit.bands.prof[k]!, alo, ahi);
      }
    }
  }
  return Object.fromEntries(
    Object.entries(acc).map(([k, v]) => [
      k,
      {
        km: (v.n * 2000) / 1000 / 2,
        windows: v.n,
        planBefore: v.b.map((x) => Math.sqrt(x / v.n)),
        planAfter: v.a.map((x) => Math.sqrt(x / v.n)),
        profileBefore: v.bz.map((x) => Math.sqrt(x / v.n)),
        profileAfter: v.az.map((x) => Math.sqrt(x / v.n)),
      },
    ]),
  );
}

function windowsReport(before: Alignments, after: Alignments, say: (s: string) => void) {
  const w = smoothWindows(before, after);
  say(
    "The before's smooth stretches (2 km windows, 20–300 m lateral RMS under 0.3 m), RMS by band 20–60 / 60–300 / 300–1000 m:",
  );
  const f = (x: number[]) => x.map((v) => v.toFixed(3)).join(' / ');
  for (const [k, v] of Object.entries(w))
    say(
      `  ${k.padEnd(13)} ${String(v.windows).padStart(5)} windows  plan ${f(v.planBefore)} → ${f(v.planAfter)} m   profile ${f(v.profileBefore)} → ${f(v.profileAfter)} m`,
    );
  return w;
}

function report(al: Alignments, label: string, say: (s: string) => void) {
  const st = alignmentStats(al);
  say(
    `${label}: ${al.offsets[al.count]} points; tunnels ${st.tunnel.count} (${st.tunnel.km.toFixed(1)} km), arches ${st.arches.count} (${st.arches.km.toFixed(1)} km), causeways ${st.causeway.toFixed(1)} km`,
  );
  const sp = spectra(al);
  for (const [k, v] of Object.entries(sp))
    say(
      `  ${k.padEnd(13)} ${v.km.toFixed(0).padStart(6)} km  plan ${v.plan.map((x) => x.toFixed(3)).join(' / ')} m   profile ${v.profile.map((x) => x.toFixed(3)).join(' / ')} m`,
    );
  const gr = gradeHistograms(al).filter((h) => h.cls !== 'unrouted' && h.open.some((x) => x > 0));
  for (const h of gr)
    say(
      `  ${h.cls.padEnd(13)} grade on the ground: steepest ${(h.steepestOpen * 100).toFixed(2)}% (bound ${(h.maxGrade * 100).toFixed(0)}%), ${(h.overOpen / 1000).toFixed(3)} km past it`,
    );
  const rg = runGrades(al);
  for (const [k, v] of Object.entries(rg))
    say(
      `  ${k.padEnd(13)} grade of the drawn centerline (5 m samples, over 10 m): steepest ${(v.steepest * 100).toFixed(2)}% (bound ${(ROUTE_CLASSES[k as keyof typeof ROUTE_CLASSES].maxGrade * 100).toFixed(0)}%), ${(v.over / 1000).toFixed(3)} km past it of ${v.km.toFixed(0)}`,
    );
  return { stats: st, spectra: sp, grades: gr, runGrades: rg, points: al.offsets[al.count] };
}

it('measures the organic roads', () => {
  const seed = env.SEED ?? '?';
  const tag = env.TAG ?? 'organic';
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2104');
  mkdirSync(outDir, { recursive: true });
  const lines: string[] = [];
  const say = (s: string) => {
    lines.push(s);
    console.log(s);
  };
  const result: Record<string, unknown> = { seed, tag };
  if (env.BEFORE && env.AFTER) {
    say(`# Organic roads: seed ${seed}, records`);
    result.before = report(deserialize(readFileSync(env.BEFORE)) as Alignments, 'before', say);
    const b = deserialize(readFileSync(env.BEFORE)) as Alignments;
    const a = lifted(deserialize(readFileSync(env.AFTER)) as Alignments, seed);
    result.after = report(a, 'after', say);
    result.windows = windowsReport(b, a, say);
  } else {
    if (!env.PLANS) throw new Error('PLANS=path or BEFORE= and AFTER= are required');
    const plans = deserialize(readFileSync(env.PLANS)) as LinkPlan[];
    const R = DEFAULT_PLANET_PARAMS.radius;
    const switches = organicSwitchesFromEnv(env);
    say(`# Organic roads: seed ${seed}, stored plans; ${JSON.stringify(switches)}`);
    // The plan's ground along its line, by the nearest of its points: the shift is a meter or two.
    const before: AlignedLink[] = [];
    const after: AlignedLink[] = [];
    let tBefore = 0;
    let tAfter = 0;
    let again = 0;
    const d = new Vec3d();
    for (const plan of plans) {
      const t0 = performance.now();
      before.push(profileLink(plan, R));
      tBefore += performance.now() - t0;
      const n = plan.s.length;
      const P = plan.points;
      // Nearest stored point by a walk from the last found (the moved points stay in order).
      let last = 0;
      const height = (q: Readonly<Vec3d>) => {
        let best = Infinity;
        let at = last;
        for (let i = Math.max(0, last - 20); i < Math.min(n, last + 40); i++) {
          d.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
          const e = d.distanceTo(q);
          if (e < best) {
            best = e;
            at = i;
          }
        }
        if (best * R > 50)
          for (let i = 0; i < n; i++) {
            d.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
            const e = d.distanceTo(q);
            if (e < best) {
              best = e;
              at = i;
            }
          }
        last = at;
        return plan.ground[at]!;
      };
      const stats = { again: false, most: 0 };
      const t1 = performance.now();
      const { link } = organicProfile(plan, height, null, R, 1983, switches, stats);
      tAfter += performance.now() - t1;
      if (stats.again) again++;
      after.push(link);
    }
    say(
      `profiles: ${(tBefore / 1000).toFixed(2)} s plain, ${(tAfter / 1000).toFixed(2)} s organic on one core (×${(tAfter / tBefore).toFixed(2)}, ground reads included); ${again} links designed twice for their structures`,
    );
    const alB = packAlignments(before, R, { ms: 0, tiles: 0 });
    const alA = packAlignments(after, R, { ms: 0, tiles: 0 });
    if (env.SAVE_BEFORE) writeFileSync(env.SAVE_BEFORE, serialize(alB));
    if (env.SAVE_AFTER) writeFileSync(env.SAVE_AFTER, serialize(alA));
    result.before = report(alB, 'before', say);
    result.after = report(alA, 'after', say);
    result.windows = windowsReport(alB, alA, say);
    result.profileMs = { before: tBefore, after: tAfter, again };
  }
  writeFileSync(join(outDir, `organic-${seed}-${tag}.md`), lines.join('\n') + '\n');
  writeFileSync(
    join(outDir, `organic-${seed}-${tag}.json`),
    JSON.stringify(result, null, 2) + '\n',
  );
}, 3_600_000);
