/**
 * The vertical profile over a world's stored plans (WP-2.93): designs every link's profile,
 * bridges and structures again from the plans `tools/alignment.preview.ts` saved (PLANS), with
 * the profile optimization or, with LEGACY=1, the moving averages before it, and measures
 * the result: the profile's cost, the grade histograms per class, the bores (D-457's and
 * D-474's tables) and the gorges, cut and fill per class, and the earthworks.
 *
 *   npx vitest run tools/profile.preview.ts --config vitest.tools.config.ts --disable-console-intercept
 *
 * Env: PLANS (required), SEED (a label), LEGACY=1, SAVE (writes the record, as the alignment
 * tool's SAVE does), BEFORE (a record to compare the bores and the gorges against: which bores
 * opened as gorges), CHECK (a record that LEGACY=1 must reproduce bit for bit, the plans'
 * proof), LINKS (ids: a line per point of these links), OUT (tools/out/wp293), TAG, GROUND_COST=1
 * (WP-2.93a: the cost of reading the profile's ground at the plans' points, per link), ON (plans:
 * the designs' cut and fill on their ground, WP-2.93a).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  alignedPoint,
  alignmentStats,
  causeways,
  packAlignments,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { GRADE_BINS, gradeHistograms } from '../src/world/networks/editChecks';
import { CLASS_KEYS, profileLink, UNROUTED } from '../src/world/networks/link';
import type { AlignedLink, LinkPlan } from '../src/world/networks/link';
import {
  classifyAlignment,
  EARTHWORK_NAMES,
  earthworkLengths,
  gorgeRuns,
} from '../src/world/networks/structures';
import { crownHeight, tunnelRecords } from '../src/world/networks/tunnels';
import { coveredLength } from '../src/world/networks/profile';
import { tileKeyString, TILE_STRIDE } from '../src/core/tiles';
import {
  drawnGroundSampler,
  planGroundTiles,
  regroundPlan,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import { TUNNEL_COVER } from '../src/world/networks/alignment';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import * as legacy from '../tests/helpers/legacyProfile';

const env = process.env;
const DEG = 180 / Math.PI;
const latlon = (d: Readonly<Vec3d>) =>
  `${(Math.asin(d.y) * DEG).toFixed(5)}, ${(Math.atan2(d.x, d.z) * DEG).toFixed(5)}`;

/** The bores of a record: length, covered length, least rock over the crown, middle. */
function boreTable(al: Alignments) {
  return tunnelRecords(al).map((t) => {
    const crown = crownHeight(t.halfWidth);
    let least = Infinity;
    for (let i = 0; i < t.points.length; i++)
      least = Math.min(least, al.ground[t.i0 + i]! - (t.design[i]! + crown));
    const ground = Array.from(t.design, (_, i) => al.ground[t.i0 + i]!);
    const covered = coveredLength(
      ground,
      t.design,
      t.s,
      ground.map(() => crown),
      // The bore's own points: the record's run holds a neighbor on either side.
      1,
      t.points.length - 2,
    );
    return { link: t.link, length: t.length, covered, least, center: t.center };
  });
}

/** Km of road on the ground (corridor to corridor) steeper than `g`. */
function openSteeper(al: Alignments, g: number): number {
  let km = 0;
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++)
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      if (al.structure[i] !== STRUCTURE.Corridor || al.structure[i - 1] !== STRUCTURE.Corridor)
        continue;
      if (al.cls[i] === UNROUTED) continue;
      const d = alignedPoint(al, k, i - 1, a).distanceTo(alignedPoint(al, k, i, b)) * al.radius;
      if (d > 0 && Math.abs(al.design[i]! - al.design[i - 1]!) / d > g) km += d / 1000;
    }
  return km;
}

/** Per class: cut and fill on the ground (m² of the centerline's section: Σ |e| ds) and length. */
function cutFill(al: Alignments) {
  const out = CLASS_KEYS.map(() => ({ km: 0, cut: 0, fill: 0, deepCut: 0, deepFill: 0 }));
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++)
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      const c = al.cls[i]!;
      if (c === UNROUTED || al.structure[i] !== STRUCTURE.Corridor) continue;
      const d = alignedPoint(al, k, i - 1, a).distanceTo(alignedPoint(al, k, i, b)) * al.radius;
      const e = al.design[i]! - al.ground[i]!;
      const r = out[c]!;
      r.km += d / 1000;
      if (e > 0) r.fill += e * d;
      else r.cut -= e * d;
      r.deepCut = Math.max(r.deepCut, -e);
      r.deepFill = Math.max(r.deepFill, e);
    }
  return out;
}

it('designs the profile over stored plans', () => {
  if (!env.PLANS) throw new Error('PLANS=path to saved plans is required');
  const seed = env.SEED ?? '?';
  const tag = env.TAG ?? (env.LEGACY === '1' ? 'legacy' : 'profile');
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp293');
  mkdirSync(outDir, { recursive: true });
  const lines: string[] = [];
  const say = (s: string) => {
    lines.push(s);
    console.log(s);
  };
  const plans = deserialize(readFileSync(env.PLANS)) as LinkPlan[];
  const radius = DEFAULT_PLANET_PARAMS.radius;
  const t0 = performance.now();
  let profileMs = 0;
  let slowest = 0;
  const links: AlignedLink[] = [];
  for (const plan of plans) {
    const link = profileLink(plan, radius, env.LEGACY === '1' ? legacy : null);
    profileMs += link.profileMs ?? 0;
    slowest = Math.max(slowest, link.profileMs ?? 0);
    links.push(link);
  }
  const wall = performance.now() - t0;
  if (env.SLOW)
    for (const l of [...links]
      .sort((a, b) => (b.profileMs ?? 0) - (a.profileMs ?? 0))
      .slice(0, +env.SLOW))
      console.log(
        `slow link ${l.id}: ${(l.profileMs ?? 0).toFixed(0)} ms, ${l.length.toFixed(0)} m, ${plans.find((p) => p.id === l.id)!.s.length} points`,
      );
  const points = plans.reduce((n, p) => n + p.s.length, 0);
  // GROUND_COST=1 (WP-2.93a): the profile's ground read again at every plan's points, as the
  // workers read it, over stand-in data tiles (one array of heights for every key: the cost
  // does not depend on the heights, only on land), timed per link with the link's profile.
  if (env.GROUND_COST === '1') {
    const stand = new Float32Array(TILE_STRIDE * TILE_STRIDE);
    for (let i = 0; i < stand.length; i++) stand[i] = 500 + 40 * Math.sin(i * 0.37);
    const noise = renderDetailNoise(1983);
    let groundMs = 0;
    let worst = 0;
    let worstId = -1;
    links.forEach((link, j) => {
      const plan = plans[j]!;
      const tiles = new Map(planGroundTiles(plan.points).map((k) => [tileKeyString(k), stand]));
      const g0 = performance.now();
      regroundPlan(plan, drawnGroundSampler(tiles, radius, noise).height);
      const ms = performance.now() - g0;
      groundMs += ms;
      if (ms + (link.profileMs ?? 0) > worst)
        [worst, worstId] = [ms + (link.profileMs ?? 0), link.id];
    });
    const total = groundMs + profileMs;
    say(
      `Ground cost: the profile's ground read at ${points} points in ${(groundMs / 1000).toFixed(2)} s on one core (${((groundMs * 1000) / points).toFixed(2)} µs a point); ground and profile ${(total / 1000).toFixed(2)} s, over the pool of 8 about ${(total / 8000).toFixed(2)} s; the slowest link's ground and profile ${(worst / 1000).toFixed(2)} s (link ${worstId}); the pool's share ${(Math.max(total / 8, worst) / 1000).toFixed(2)} s.`,
    );
  }
  const al = packAlignments(links, radius, { ms: 0, tiles: 0 });
  if (env.SAVE) writeFileSync(env.SAVE, serialize(al));
  say(`# Profile over plans: seed ${seed}, ${tag}`);
  say('');
  say(
    `${plans.length} links, ${points} points; profile and structures ${(profileMs / 1000).toFixed(2)} s ` +
      `on one core (${((1000 * profileMs) / points).toFixed(2)} µs a point; the whole stage with ` +
      `thinning ${(wall / 1000).toFixed(2)} s); on a pool of 8 workers about ${(profileMs / 8000).toFixed(2)} s; the slowest link ${(slowest / 1000).toFixed(2)} s`,
  );
  if (env.CHECK) {
    const ref = deserialize(readFileSync(env.CHECK)) as Alignments;
    const same = (a: ArrayLike<number>, b: ArrayLike<number>) =>
      a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
    const fields = [
      'offsets',
      'origin',
      'offset',
      'design',
      'ground',
      'structure',
      'cls',
      'crossings',
    ] as const;
    const diff = fields.filter((f) => !same(al[f], ref[f]));
    say(
      `check against ${env.CHECK}: ${diff.length ? `differs in ${diff.join(', ')}` : 'identical'}`,
    );
  }
  const st = alignmentStats(al);
  say('');
  say(
    '## Grades on the ground per class (km per bin, ≤ the bin; over: m beyond the class maximum)',
  );
  say('');
  say(
    `| class | ${GRADE_BINS.map((b) => `≤${(b * 100).toFixed(0)}%`).join(' | ')} | more | over max (m) | steepest | steepest in a bore |`,
  );
  say(`| --- | ${GRADE_BINS.map(() => '---').join(' | ')} | --- | --- | --- | --- |`);
  for (const h of gradeHistograms(al)) {
    const km = h.open.reduce((x, y) => x + y, 0);
    if (km === 0 && h.tunnel.reduce((x, y) => x + y, 0) === 0) continue;
    say(
      `| ${h.cls} | ${h.open.map((m) => (m / 1000).toFixed(1)).join(' | ')} | ${h.overOpen.toFixed(0)} | ` +
        `${(h.steepestOpen * 100).toFixed(1)}% | ${(h.steepestTunnel * 100).toFixed(1)}% |`,
    );
  }
  say('');
  say(
    `Road on the ground steeper than 16%: ${openSteeper(al, 0.16).toFixed(2)} km; than 14.05%: ${openSteeper(al, 0.1405).toFixed(2)} km.`,
  );
  say('');
  say('## Cut and fill on the ground per class');
  say('');
  say(
    '| class | km | cut (m², Σ depth × length) | fill (m²) | cut : fill | deepest cut | deepest fill |',
  );
  say('| --- | --- | --- | --- | --- | --- | --- |');
  cutFill(al).forEach((r, c) => {
    if (r.km === 0) return;
    say(
      `| ${CLASS_KEYS[c]} | ${r.km.toFixed(0)} | ${(r.cut / 1e6).toFixed(2)} M | ${(r.fill / 1e6).toFixed(2)} M | ` +
        `${(r.cut / Math.max(1, r.fill)).toFixed(2)} | ${r.deepCut.toFixed(1)} | ${r.deepFill.toFixed(1)} |`,
    );
  });
  // ON=<plans> (WP-2.93a): the same designs' cut and fill on those plans' ground — the drawn
  // ground, for the plans of generator 28 — at the stored points (the plans' points are the
  // router's, the same in both).
  if (env.ON) {
    const on = new Map((deserialize(readFileSync(env.ON)) as LinkPlan[]).map((p) => [p.id, p]));
    const ground = new Float32Array(al.ground.length);
    const p = new Vec3d();
    for (let k = 0; k < al.count; k++) {
      const plan = on.get(links[k]!.id)!;
      let j = 0;
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        alignedPoint(al, k, i, p);
        let best = Infinity;
        // The stored points are the plan's, in order: the nearest from the last one on.
        for (let q = j; q < plan.s.length; q++) {
          const dd =
            (plan.points[q * 3]! - p.x) ** 2 +
            (plan.points[q * 3 + 1]! - p.y) ** 2 +
            (plan.points[q * 3 + 2]! - p.z) ** 2;
          if (dd < best) [best, j] = [dd, q];
          // Found (within a meter) and well past it: the rest lie further on.
          else if (best * radius * radius < 1 && dd * radius * radius > 2500) break;
        }
        ground[i] = plan.ground[j]!;
      }
    }
    say('');
    say(`## Cut and fill on the ground of ${env.ON} per class`);
    say('');
    say('| class | km | cut (m²) | fill (m²) | cut : fill | deepest cut | deepest fill |');
    say('| --- | --- | --- | --- | --- | --- | --- |');
    cutFill({ ...al, ground }).forEach((r, c) => {
      if (r.km === 0) return;
      say(
        `| ${CLASS_KEYS[c]} | ${r.km.toFixed(0)} | ${(r.cut / 1e6).toFixed(2)} M | ${(r.fill / 1e6).toFixed(2)} M | ` +
          `${(r.cut / Math.max(1, r.fill)).toFixed(2)} | ${r.deepCut.toFixed(1)} | ${r.deepFill.toFixed(1)} |`,
      );
    });
  }
  const kinds = classifyAlignment(al);
  const lengths = earthworkLengths(al, kinds);
  say('');
  say('## Earthworks per class (km)');
  say('');
  const names = Object.values(EARTHWORK_NAMES);
  say(`| class | ${names.join(' | ')} |`);
  say(`| --- | ${names.map(() => '---').join(' | ')} |`);
  lengths.forEach((row, c) => {
    if (row.every((v) => v === 0)) return;
    say(
      `| ${CLASS_KEYS[c] ?? 'unrouted'} | ${row.map((m) => (m / 1000).toFixed(2)).join(' | ')} |`,
    );
  });
  // The bores: D-457's lengths and D-474's table.
  const bores = boreTable(al);
  const sorted = [...bores].sort((x, y) => x.length - y.length);
  const q = (p: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]?.length ?? 0;
  say('');
  say('## Bores');
  say('');
  say(
    `${bores.length} bores, ${st.tunnel.km.toFixed(2)} km, longest ${(st.tunnel.longest * 1000).toFixed(0)} m; ` +
      `lengths: min ${q(0).toFixed(1)}, median ${q(0.5).toFixed(1)}, max ${q(0.999).toFixed(1)} m; ` +
      `covered under ${TUNNEL_COVER.minLength} m: ${bores.filter((b) => b.covered < TUNNEL_COVER.minLength).length}; ` +
      `least rock over a crown ${Math.min(...bores.map((b) => b.least)).toFixed(1)} m; ` +
      `steepest in a bore ${(st.tunnel.steepest * 100).toFixed(1)}%`,
  );
  say('');
  say('| link | length (m) | covered (m) | least rock over the crown (m) | at |');
  say('| --- | --- | --- | --- | --- |');
  for (const b of sorted)
    say(
      `| ${b.link} | ${b.length.toFixed(1)} | ${b.covered.toFixed(1)} | ${b.least.toFixed(1)} | ${latlon(b.center)} |`,
    );
  const gorges = gorgeRuns(al, kinds);
  say('');
  say(
    `## Gorges (cut deeper than the class's deepest cut): ${gorges.length}, ${(gorges.reduce((n, g) => n + g.length, 0) / 1000).toFixed(2)} km`,
  );
  say('');
  say('| link | length (m) | deepest cut (m) | at |');
  say('| --- | --- | --- | --- |');
  for (const g of [...gorges].sort((x, y) => y.deepest - x.deepest).slice(0, 40))
    say(`| ${g.link} | ${g.length.toFixed(0)} | ${g.deepest.toFixed(1)} | ${latlon(g.center)} |`);
  say('');
  say(
    `Causeways ${causeways(al).length} (${st.causeway.toFixed(1)} km); arches ${st.arches.count} (${st.arches.km.toFixed(1)} km); ` +
      `left to the edits: deepest fill ${st.deepestFill.toFixed(1)} m, cut ${st.deepestCut.toFixed(1)} m.`,
  );
  if (env.BEFORE) {
    // The bores of the record before: where each stands now (a bore, a gorge, a cutting).
    const before = deserialize(readFileSync(env.BEFORE)) as Alignments;
    const was = boreTable(before);
    say('');
    say(`## The bores before (${env.BEFORE}): what stands there now`);
    say('');
    say('| link | length before (m) | covered before (m) | now | deepest cut now (m) | at |');
    say('| --- | --- | --- | --- | --- | --- |');
    const p = new Vec3d();
    for (const b of [...was].sort((x, y) => x.length - y.length)) {
      // The points of the same link within the old bore's half length of its middle (at least
      // 30 m: the record keeps a point every 10 to 30 m), by their earthwork.
      const count = new Map<number, number>();
      let deepest = 0;
      for (let i = al.offsets[b.link]!; i < al.offsets[b.link + 1]!; i++) {
        if (
          alignedPoint(al, b.link, i, p).distanceTo(b.center) * radius >
          Math.max(30, b.length / 2)
        )
          continue;
        count.set(kinds[i]!, (count.get(kinds[i]!) ?? 0) + 1);
        if (al.structure[i] === STRUCTURE.Corridor)
          deepest = Math.max(deepest, al.ground[i]! - al.design[i]!);
      }
      const now =
        [...count]
          .sort((x, y) => y[1] - x[1])
          .map(([kind]) => EARTHWORK_NAMES[kind as keyof typeof EARTHWORK_NAMES])
          .join(', ') || 'no point';
      say(
        `| ${b.link} | ${b.length.toFixed(1)} | ${b.covered.toFixed(1)} | ${now} | ${deepest.toFixed(1)} | ${latlon(b.center)} |`,
      );
    }
  }
  if (env.LINKS) {
    for (const k of env.LINKS.split(',').map(Number)) {
      say('');
      say(`## Link ${k}`);
      say('');
      say('| i | s (m) | ground | design | e | structure | earthwork | at |');
      say('| --- | --- | --- | --- | --- | --- | --- | --- |');
      let sAcc = 0;
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        if (i > al.offsets[k]!)
          sAcc += alignedPoint(al, k, i, p0).distanceTo(alignedPoint(al, k, i - 1, p1)) * radius;
        say(
          `| ${i - al.offsets[k]!} | ${sAcc.toFixed(0)} | ${al.ground[i]!.toFixed(1)} | ${al.design[i]!.toFixed(1)} | ` +
            `${(al.design[i]! - al.ground[i]!).toFixed(1)} | ${al.structure[i]} | ${EARTHWORK_NAMES[kinds[i]! as 0]} | ${latlon(alignedPoint(al, k, i, p0))} |`,
        );
      }
    }
  }
  writeFileSync(join(outDir, `profile-${seed}-${tag}.md`), lines.join('\n') + '\n');
});

const p0 = new Vec3d();
const p1 = new Vec3d();
