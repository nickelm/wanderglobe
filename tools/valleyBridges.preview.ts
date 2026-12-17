/**
 * Valley bridges and why they stand (D-660): reads saved alignment records and their plans
 * (`tools/alignment.preview.ts` with `SAVE` and `PLANS`), counts each seed's valley bridges by
 * length, measures which of them the ground does not call for, and finds the ones a river
 * crossing's deck lifted: the profile is designed again over each plan with every deck set from
 * the drawn ground under it instead of the river's surface (`crossingDeck` with no water), and
 * a valley bridge that is gone then was the deck's.
 *
 *   DIR=dir (align-<seed>.bin and plans-<seed>.bin in it), SEEDS=1983,4,7,27,
 *   SITE=seed:lat,lon (draws the longest valley bridge within 3 km of it, its ground, design and deck, and the
 *   profile with the ground's deck, into OUT/profile.png; where none stands, the road nearest it,
 *   LINK=k to name it; WINDOW=a,b the stretch in km along the link), OUT=tools/out/wp2102/arches-a,
 *   LIST=1 (each unwarranted site with its measure, WP-2.112b), BEFORE=dir (compares DIR's records with the ones in BEFORE, WP-2.111: valley bridges, river
 *   bridges and tunnels per seed, the valley bridges gone and new, into OUT/compare.md and
 *   OUT/compare.json), REDECK=dir (writes align-<seed>.bin and plans-<seed>.bin into dir from DIR's
 *   plans with their decks set again by today's `crossingDeck` over their own drawn ground and
 *   the lake each plan's crossing recorded, as `regroundPlan` sets them: the after of a change to
 *   the decks alone, without the GPU; plans saved before generator 32 record no lake)
 *
 * A valley bridge is "unwarranted" by a simple measure: between the points where the design
 * meets the ground on either side, the ground never falls below the straight line joining them
 * by ARCH_FILL (25 m) or a fiftieth of that length, whichever is more, and that line is no
 * steeper than the class's grade: a road on the ground could have crossed with no more than
 * ordinary embankments.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { BridgeKind } from '../src/world/graph/graph';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  alignedPoint,
  archSites,
  packAlignments,
  structureRuns,
} from '../src/world/networks/alignments';
import type { Alignments, ArchSite } from '../src/world/networks/alignments';
import { CLASS_KEYS, crossingDeck, profileLink } from '../src/world/networks/link';
import type { AlignedLink, LinkPlan } from '../src/world/networks/link';
import { ROUTE_CLASSES } from '../src/world/networks/router';
import { encodePng } from './png';
import { drawText } from './sheet';

const env = process.env;
const DIR = env.DIR ?? 'tools/out/alignments';
const SEEDS = (env.SEEDS ?? '1983,4,7,27').split(',');
const OUT = env.OUT ?? 'tools/out/wp2102/arches-a';
const ARCH_FILL = 25;
const BINS = [100, 300, 1000, Infinity];

/** The plan with every deck set from the drawn ground under it (the river's surface ignored). */
function groundDecks(plan: LinkPlan): LinkPlan {
  return {
    ...plan,
    crossings: plan.crossings.map((c) => {
      const { deck } = crossingDeck(plan.ground, c.lo, c.hi, null, c.clearance ?? 5);
      const record = [...c.record];
      record[7] = deck;
      return { ...c, deck, record };
    }),
  };
}

/** A stand-in site of no span at the point of `al` nearest `at` (on link `link`, if given). */
function nearestPoint(al: Alignments, at: Readonly<Vec3d>, link?: string): ArchSite {
  let best = { k: 0, i: 0, d: Infinity };
  const p = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    if (link !== undefined && k !== Number(link)) continue;
    for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
      const d = alignedPoint(al, k, i, p).distanceTo(at);
      if (d < best.d) best = { k, i, d };
    }
  }
  return {
    link: best.k,
    i0: best.i,
    i1: best.i,
    span: 0,
    height: 0,
    kind: BridgeKind.Stone,
    arches: 0,
    center: alignedPoint(al, best.k, best.i, new Vec3d()),
  };
}

/** Runs of arches in an aligned link: [first, last] point, with their span (m). */
function archRuns(a: AlignedLink, radius: number): { i0: number; i1: number; span: number }[] {
  const out: { i0: number; i1: number; span: number }[] = [];
  const p = new Vec3d();
  const q = new Vec3d();
  const pt = (i: number, v: Vec3d) =>
    v.set(a.points[i * 3]!, a.points[i * 3 + 1]!, a.points[i * 3 + 2]!);
  for (let i = 0; i < a.structure.length; i++) {
    if (a.structure[i] !== STRUCTURE.Arches) continue;
    const i0 = Math.max(0, i - 1);
    while (i + 1 < a.structure.length && a.structure[i + 1] === STRUCTURE.Arches) i++;
    const i1 = Math.min(a.structure.length - 1, i + 1);
    let span = 0;
    for (let k = i0 + 1; k <= i1; k++) span += pt(k, p).distanceTo(pt(k - 1, q)) * radius;
    out.push({ i0, i1, span });
  }
  return out;
}

/** Arc length of each point of link k (m). */
function arcOf(al: Alignments, k: number): number[] {
  const s = [0];
  const a = new Vec3d();
  const b = new Vec3d();
  for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++)
    s.push(
      s[s.length - 1]! +
        alignedPoint(al, k, i, a).distanceTo(alignedPoint(al, k, i - 1, b)) * al.radius,
    );
  return s;
}

/** Whether the ground under a site calls for it (the header's measure), and its depth (m). */
function warrant(
  al: Alignments,
  site: ArchSite,
): { depth: number; grade: number; length: number; deficit: number; warranted: boolean } {
  const s = arcOf(al, site.link);
  const o = al.offsets[site.link]!;
  const n = al.offsets[site.link + 1]! - o;
  // Out from the arches to where the design meets the ground (within 2 m), through the
  // embankments and any river bridge on the way.
  const off = (l: number) => al.design[o + l]! - al.ground[o + l]!;
  let l0 = site.i0 - o;
  let l1 = site.i1 - o;
  while (l0 > 0 && off(l0) > 2) l0--;
  while (l1 < n - 1 && off(l1) > 2) l1++;
  const g0 = al.ground[o + l0]!;
  const g1 = al.ground[o + l1]!;
  const length = Math.max(1, s[l1]! - s[l0]!);
  let depth = 0;
  for (let l = l0; l <= l1; l++) {
    const t = (s[l]! - s[l0]!) / length;
    depth = Math.max(depth, g0 + (g1 - g0) * t - al.ground[o + l]!);
  }
  const grade = Math.abs(g1 - g0) / length;
  const key = CLASS_KEYS[al.cls[Math.min(site.i1, site.i0 + 1)]!];
  const max = key ? ROUTE_CLASSES[key].maxGrade : 0.1;
  // The deficit at the class's grade (D-670) over the stretch and 2 km either side: the most by
  // which the ground between two of its points climbs or falls more than the grade allows.
  let k0 = l0;
  let k1 = l1;
  while (k0 > 0 && s[l0]! - s[k0]! < 2000) k0--;
  while (k1 < n - 1 && s[k1]! - s[l1]! < 2000) k1++;
  let deficit = 0;
  let lowUp = Infinity;
  let highDown = -Infinity;
  for (let l = k0; l <= k1; l++) {
    const z = al.ground[o + l]!;
    const up = z - max * s[l]!;
    const down = z + max * s[l]!;
    deficit = Math.max(deficit, up - lowUp, highDown - down);
    lowUp = Math.min(lowUp, up);
    highDown = Math.max(highDown, down);
  }
  return {
    depth,
    grade,
    length,
    deficit,
    warranted: depth >= Math.max(ARCH_FILL, length / 50) || grade > max,
  };
}

const bin = (span: number) => BINS.findIndex((b) => span < b);
const BIN_NAMES = ['< 100 m', '100–300 m', '300 m–1 km', '≥ 1 km'];

it('counts the valley bridges and their causes', () => {
  const lines: string[] = ['# Valley bridges by seed (D-660)', ''];
  lines.push(
    '| seed | valley bridges | ' +
      BIN_NAMES.join(' | ') +
      ' | unwarranted | deck-lifted | of them ≥ 300 m | of them unwarranted | of them on a road over a drawn lake | crossings with water > 10 m over the floor |',
  );
  lines.push('|' + ' --- |'.repeat(BIN_NAMES.length + 8));
  for (const seed of SEEDS) {
    let al: Alignments;
    let plans: LinkPlan[];
    try {
      al = deserialize(readFileSync(join(DIR, `align-${seed}.bin`))) as Alignments;
      plans = deserialize(readFileSync(join(DIR, `plans-${seed}.bin`))) as LinkPlan[];
    } catch {
      lines.push(`| ${seed} | (no record) |`);
      continue;
    }
    if (plans.length !== al.count)
      throw new Error(`seed ${seed}: ${plans.length} plans, ${al.count} links`);
    const sites = archSites(al);
    const bins = BIN_NAMES.map(() => 0);
    let unwarranted = 0;
    let lifted = 0;
    let liftedLong = 0;
    let both = 0;
    let lake = 0;
    const loose = new Set<ArchSite>();
    const liftedSites = new Set<ArchSite>();
    let highWater = 0;
    const byLink = new Map<number, ArchSite[]>();
    for (const st of sites) {
      bins[bin(st.span)]!++;
      if (!warrant(al, st).warranted) {
        unwarranted++;
        loose.add(st);
      }
      byLink.set(st.link, [...(byLink.get(st.link) ?? []), st]);
    }
    for (const plan of plans)
      for (const c of plan.crossings) {
        let floor = Infinity;
        for (let k = c.lo; k <= c.hi; k++) floor = Math.min(floor, plan.ground[k]!);
        if (c.water != null && c.water - floor > 10) highWater++;
      }
    for (const [k, list] of byLink) {
      const plan = plans[k]!;
      if (plan.crossings.length === 0) continue;
      const alt = profileLink(groundDecks(plan), al.radius);
      const runs = archRuns(alt, al.radius);
      // A site is the deck's where no arches of the redesign lie within its extent.
      const sOf = arcOf(al, k);
      const o = al.offsets[k]!;
      const altS: number[] = [0];
      for (let i = 1; i < alt.structure.length; i++) {
        const a = new Vec3d(alt.points[i * 3]!, alt.points[i * 3 + 1]!, alt.points[i * 3 + 2]!);
        const b = new Vec3d(alt.points[i * 3 - 3]!, alt.points[i * 3 - 2]!, alt.points[i * 3 - 1]!);
        altS.push(altS[i - 1]! + a.distanceTo(b) * al.radius);
      }
      for (const st of list) {
        const a = sOf[st.i0 - o]!;
        const b = sOf[st.i1 - o]!;
        const kept = runs.some((r) => altS[r.i1]! > a && altS[r.i0]! < b);
        if (!kept) {
          liftedSites.add(st);
          lifted++;
          if (st.span >= 300) liftedLong++;
          if (loose.has(st)) both++;
          if (plan.crossings.some((c) => c.lake != null)) lake++;
        }
      }
    }
    lines.push(
      `| ${seed} | ${sites.length} | ${bins.join(' | ')} | ${unwarranted} | ${lifted} | ${liftedLong} | ${both} | ${lake} | ${highWater} |`,
    );
    // LIST=1 (WP-2.112b): each unwarranted site, its measure and whether a deck lifted it.
    if (env.LIST === '1')
      for (const st of loose) {
        const w = warrant(al, st);
        const deck = liftedSites.has(st) ? ', deck-lifted' : '';
        console.log(
          `  seed ${seed} link ${st.link}: ${st.span.toFixed(0)} m, ${st.height.toFixed(0)} m high; ` +
            `the ground ${w.depth.toFixed(0)} m below the chord of ${w.length.toFixed(0)} m at ` +
            `${(w.grade * 100).toFixed(1)}%, class ${CLASS_KEYS[al.cls[Math.min(st.i1, st.i0 + 1)]!]}, ` +
            `${w.deficit.toFixed(0)} m of deficit at its grade within 2 km${deck}`,
        );
      }
    console.log(lines[lines.length - 1]);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'counts.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
});

it('draws the profile at a site', () => {
  if (!env.SITE) return;
  const [seed, where] = env.SITE.split(':') as [string, string];
  const [lat, lon] = where.split(',').map(Number) as [number, number];
  const al = deserialize(readFileSync(join(DIR, `align-${seed}.bin`))) as Alignments;
  const plans = deserialize(readFileSync(join(DIR, `plans-${seed}.bin`))) as LinkPlan[];
  const at = latLonToDirection(lat * DEG, lon * DEG);
  // The longest valley bridge within 3 km of the point (the one a review names by its middle).
  // Where none stands there (WP-2.111's after), the road's point nearest the site in its stead,
  // and LINK=k names the road where several pass.
  const site =
    archSites(al)
      .filter((x) => x.center.distanceTo(at) * al.radius < 3000)
      .sort((x, y) => y.span - x.span)[0] ?? nearestPoint(al, at, env.LINK);
  const k = site.link;
  const plan = plans[k]!;
  const alt = profileLink(groundDecks(plan), al.radius);
  const now = profileLink(plan, al.radius);
  const s = arcOf(al, k);
  const o = al.offsets[k]!;
  const w = warrant(al, site);
  // The plan's arc length of the site's ends: the record's points are the plan's, thinned.
  // WINDOW=a,b (km along the link) sets the stretch drawn instead.
  const win = env.WINDOW ? env.WINDOW.split(',').map((x) => Number(x) * 1000) : null;
  const s0 = win ? win[0]! : s[site.i0 - o]! - 1200;
  const s1 = win ? win[1]! : s[site.i1 - o]! + 1200;
  const W = 1800;
  const H = 700;
  const rgb = new Uint8Array(W * H * 3).fill(24);
  const altS: number[] = [0];
  for (let i = 1; i < alt.structure.length; i++) {
    const a = new Vec3d(alt.points[i * 3]!, alt.points[i * 3 + 1]!, alt.points[i * 3 + 2]!);
    const b = new Vec3d(alt.points[i * 3 - 3]!, alt.points[i * 3 - 2]!, alt.points[i * 3 - 1]!);
    altS.push(altS[i - 1]! + a.distanceTo(b) * al.radius);
  }
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < plan.s.length; i++)
    if (plan.s[i]! >= s0 && plan.s[i]! <= s1) {
      zMin = Math.min(zMin, plan.ground[i]!);
      zMax = Math.max(zMax, plan.ground[i]!);
    }
  for (let l = 0; l < s.length; l++)
    if (s[l]! >= s0 && s[l]! <= s1) zMax = Math.max(zMax, al.design[o + l]!);
  zMin -= 20;
  zMax += 40;
  const L = 70;
  const T = 80;
  const X = (x: number) => Math.round(L + ((x - s0) / (s1 - s0)) * (W - L - 20));
  const Y = (z: number) => Math.round(H - 40 - ((z - zMin) / (zMax - zMin)) * (H - 40 - T));
  const px = (x: number, y: number, c: readonly number[]) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    rgb.set(c, (y * W + x) * 3);
  };
  const line = (xs: number[], zs: number[], c: number[], thick = 2, dash = 0) => {
    for (let i = 1; i < xs.length; i++) {
      const xa = X(xs[i - 1]!);
      const xb = X(xs[i]!);
      const ya = Y(zs[i - 1]!);
      const yb = Y(zs[i]!);
      const n = Math.max(Math.abs(xb - xa), Math.abs(yb - ya), 1);
      for (let t = 0; t <= n; t++) {
        const x = Math.round(xa + ((xb - xa) * t) / n);
        if (dash && Math.floor(x / dash) % 2) continue;
        const y = Math.round(ya + ((yb - ya) * t) / n);
        for (let d = 0; d < thick; d++) px(x, y + d, c);
      }
    }
  };
  // Grid: every 50 m up, every 500 m along.
  for (let z = Math.ceil(zMin / 50) * 50; z <= zMax; z += 50) {
    for (let x = L; x < W - 20; x++) px(x, Y(z), [48, 48, 48]);
    drawText(rgb, W, H, 8, Y(z) - 6, `${z}`);
  }
  for (let x = Math.ceil(s0 / 500) * 500; x <= s1; x += 500) {
    for (let y = T; y < H - 40; y++) px(X(x), y, [48, 48, 48]);
    drawText(rgb, W, H, X(x) - 20, H - 30, `${(x / 1000).toFixed(1)} KM`);
  }
  // The arches as they stand: shaded from the ground to the design, between the points.
  for (let l = 1; l < s.length; l++) {
    if (al.structure[o + l] !== STRUCTURE.Arches && al.structure[o + l - 1] !== STRUCTURE.Arches)
      continue;
    if (s[l]! < s0 || s[l - 1]! > s1) continue;
    const xa = X(s[l - 1]!);
    const xb = X(s[l]!);
    for (let x = xa; x <= xb; x++) {
      const t = xb > xa ? (x - xa) / (xb - xa) : 0;
      const zd = al.design[o + l - 1]! + (al.design[o + l]! - al.design[o + l - 1]!) * t;
      const zg = al.ground[o + l - 1]! + (al.ground[o + l]! - al.ground[o + l - 1]!) * t;
      for (let y = Y(zd); y <= Y(zg); y++) px(x, y, [92, 70, 52]);
    }
  }
  // The ground (the plan's, every sample), the design, the river deck, the redesign.
  const ps: number[] = [];
  const pg: number[] = [];
  for (let i = 0; i < plan.s.length; i++)
    if (plan.s[i]! >= s0 - 50 && plan.s[i]! <= s1 + 50) {
      ps.push(plan.s[i]!);
      pg.push(plan.ground[i]!);
    }
  line(ps, pg, [150, 200, 110], 3);
  const ds: number[] = [];
  const dz: number[] = [];
  for (let l = 0; l < s.length; l++)
    if (s[l]! >= s0 - 50 && s[l]! <= s1 + 50) {
      ds.push(s[l]!);
      dz.push(al.design[o + l]!);
    }
  line(ds, dz, [240, 240, 240], 2);
  const as: number[] = [];
  const az: number[] = [];
  for (let i = 0; i < alt.design.length; i++)
    if (altS[i]! >= s0 - 50 && altS[i]! <= s1 + 50) {
      as.push(altS[i]!);
      az.push(alt.design[i]!);
    }
  line(as, az, [90, 170, 255], 2, 6);
  for (const c of plan.crossings) {
    const a = plan.s[c.lo]!;
    const b = plan.s[c.hi]!;
    if (b < s0 || a > s1) continue;
    line([a, b], [c.deck, c.deck], [255, 200, 60], 4);
    if (c.water != null) line([a - 60, b + 60], [c.water, c.water], [80, 140, 255], 2);
    drawText(
      rgb,
      W,
      H,
      X(b) - 560,
      Y(c.deck) - 18,
      `RIVER DECK ${c.deck.toFixed(0)} M: WATER ${(c.water ?? NaN).toFixed(0)} M, GROUND ${Math.min(...Array.from(plan.ground.subarray(c.lo, c.hi + 1))).toFixed(0)} M`,
    );
  }
  const nowRuns = archRuns(now, al.radius).filter((r) => r.span > 0);
  const altRuns = archRuns(alt, al.radius).filter((r) => altS[r.i1]! > s0 && altS[r.i0]! < s1);
  const [la, lo] = [Math.asin(site.center.y) / DEG, Math.atan2(site.center.x, site.center.z) / DEG];
  drawText(
    rgb,
    W,
    H,
    10,
    10,
    `SEED ${seed} LINK ${plan.id} (${CLASS_KEYS[al.cls[site.i0 + 1]!]}) VALLEY BRIDGE ${site.span.toFixed(0)} M LONG, ${site.height.toFixed(0)} M HIGH, AT ${la.toFixed(3)}, ${lo.toFixed(3)}`,
  );
  drawText(
    rgb,
    W,
    H,
    10,
    30,
    'GREEN GROUND, WHITE DESIGN, BROWN ARCHES, GOLD RIVER DECK, BLUE WATER',
  );
  drawText(
    rgb,
    W,
    H,
    10,
    50,
    `BLUE DASHED: THE DESIGN WITH THE DECK FROM THE GROUND, ${altRuns.length} ARCH RUNS. GROUND UNDER THE CHORD ${w.depth.toFixed(0)} M AT MOST`,
  );
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'profile.png'), encodePng(W, H, rgb));
  const report = {
    seed,
    link: plan.id,
    class: CLASS_KEYS[al.cls[site.i0 + 1]!],
    span: site.span,
    height: site.height,
    center: [la, lo],
    window: [s0 / 1000, s1 / 1000],
    chordDepth: w.depth,
    chordGrade: w.grade,
    warranted: w.warranted,
    crossings: plan.crossings.map((c) => ({
      s: [plan.s[c.lo], plan.s[c.hi]],
      deck: c.deck,
      water: c.water,
      clearance: c.clearance,
      floor: Math.min(...Array.from(plan.ground.subarray(c.lo, c.hi + 1))),
      banks: Math.max(plan.ground[c.lo]!, plan.ground[c.hi]!),
    })),
    reproduced: nowRuns.length,
    withGroundDeck: altRuns.map((r) => r.span),
  };
  writeFileSync(join(OUT, 'profile.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
});

/** A record's runs of `kind` as [link, from s, to s, length] (m along the link). */
function runsOf(al: Alignments, kind: number): { link: number; a: number; b: number }[] {
  const out: { link: number; a: number; b: number }[] = [];
  for (let k = 0; k < al.count; k++) {
    const runs = structureRuns(al, k, kind);
    if (!runs.length) continue;
    const s = arcOf(al, k);
    const o = al.offsets[k]!;
    for (const [i0, i1] of runs) out.push({ link: k, a: s[i0 - o]!, b: s[i1 - o]! });
  }
  return out;
}

it('compares two records (WP-2.111)', () => {
  if (!env.BEFORE) return;
  const lines: string[] = ['# Valley bridges, river bridges and tunnels, before and after', ''];
  lines.push(
    '| seed | valley bridges | km | ≥ 300 m | unwarranted | river bridges | tunnels | km | valley bridges gone | of them ≥ 300 m | new | new unwarranted | tunnels gone | new tunnels | links changed | tunnels on them |',
  );
  lines.push('|' + ' --- |'.repeat(16));
  const json: Record<string, unknown> = {};
  const deg = (v: Vec3d) => [
    Number((Math.asin(v.y) / DEG).toFixed(4)),
    Number((Math.atan2(v.x, v.z) / DEG).toFixed(4)),
  ];
  for (const seed of SEEDS) {
    let before: Alignments;
    let after: Alignments;
    try {
      before = deserialize(readFileSync(join(env.BEFORE, `align-${seed}.bin`))) as Alignments;
      after = deserialize(readFileSync(join(DIR, `align-${seed}.bin`))) as Alignments;
    } catch {
      lines.push(`| ${seed} | (no record) |`);
      continue;
    }
    if (before.count !== after.count) throw new Error(`seed ${seed}: links differ`);
    const count = (al: Alignments) => {
      const sites = archSites(al);
      const tunnels = runsOf(al, STRUCTURE.Tunnel);
      return {
        sites,
        km: sites.reduce((t, x) => t + x.span, 0) / 1000,
        long: sites.filter((x) => x.span >= 300).length,
        loose: sites.filter((x) => !warrant(al, x).warranted),
        river: runsOf(al, STRUCTURE.Bridge).length,
        tunnels,
        tunnelKm: tunnels.reduce((t, x) => t + x.b - x.a, 0) / 1000,
      };
    };
    const b = count(before);
    const a = count(after);
    // A site of one record is matched where a site of the other, on the same link, lies
    // within its extent (the points of a link's record move where its profile changed).
    const extent = (al: Alignments, st: ArchSite) => {
      const s = arcOf(al, st.link);
      const o = al.offsets[st.link]!;
      return [s[st.i0 - o]!, s[st.i1 - o]!] as const;
    };
    const unmatched = (from: Alignments, list: ArchSite[], to: Alignments, other: ArchSite[]) =>
      list.filter((st) => {
        const [x0, x1] = extent(from, st);
        return !other.some((o) => {
          if (o.link !== st.link) return false;
          const [y0, y1] = extent(to, o);
          return y1 > x0 && y0 < x1;
        });
      });
    const gone = unmatched(before, b.sites, after, a.sites);
    const fresh = unmatched(after, a.sites, before, b.sites);
    const freshLoose = fresh.filter((st) => !warrant(after, st).warranted);
    const runGone = (x: typeof b.tunnels, y: typeof b.tunnels) =>
      x.filter((t) => !y.some((u) => u.link === t.link && u.b > t.a && u.a < t.b));
    const tunnelsGone = runGone(b.tunnels, a.tunnels);
    const tunnelsNew = runGone(a.tunnels, b.tunnels);
    const changedLinks = new Set<number>();
    for (let k = 0; k < after.count; k++) {
      const o0 = before.offsets[k]!;
      const o1 = after.offsets[k]!;
      const n = before.offsets[k + 1]! - o0;
      let same = n === after.offsets[k + 1]! - o1;
      for (let i = 0; same && i < n; i++)
        same =
          before.design[o0 + i] === after.design[o1 + i] &&
          before.structure[o0 + i] === after.structure[o1 + i];
      if (!same) changedLinks.add(k);
    }
    const changed = changedLinks.size;
    const tunnelsTouched = b.tunnels.filter((t) => changedLinks.has(t.link)).length;
    lines.push(
      `| ${seed} | ${b.sites.length} → ${a.sites.length} | ${b.km.toFixed(1)} → ${a.km.toFixed(1)} | ${b.long} → ${a.long} | ${b.loose.length} → ${a.loose.length} | ${b.river} → ${a.river} | ${b.tunnels.length} → ${a.tunnels.length} | ${b.tunnelKm.toFixed(2)} → ${a.tunnelKm.toFixed(2)} | ${gone.length} | ${gone.filter((x) => x.span >= 300).length} | ${fresh.length} | ${freshLoose.length} | ${tunnelsGone.length} | ${tunnelsNew.length} | ${changed} of ${after.count} | ${tunnelsTouched} |`,
    );
    console.log(lines[lines.length - 1]);
    const site = (al: Alignments, st: ArchSite) => ({
      link: st.link,
      span: Math.round(st.span),
      height: Math.round(st.height),
      center: deg(st.center),
      warranted: warrant(al, st).warranted,
    });
    json[seed] = {
      gone: gone.sort((x, y) => y.span - x.span).map((st) => site(before, st)),
      new: fresh.sort((x, y) => y.span - x.span).map((st) => site(after, st)),
      tunnelsGone: tunnelsGone.map((t) => ({ link: t.link, length: Math.round(t.b - t.a) })),
      tunnelsNew: tunnelsNew.map((t) => ({ link: t.link, length: Math.round(t.b - t.a) })),
    };
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'compare.md'), lines.join('\n') + '\n');
  writeFileSync(join(OUT, 'compare.json'), JSON.stringify(json, null, 2));
  console.log(lines.join('\n'));
});

it('designs the plans again with their decks set again (WP-2.111)', () => {
  if (!env.REDECK) return;
  mkdirSync(env.REDECK, { recursive: true });
  for (const seed of SEEDS) {
    const al = deserialize(readFileSync(join(DIR, `align-${seed}.bin`))) as Alignments;
    const plans = deserialize(readFileSync(join(DIR, `plans-${seed}.bin`))) as LinkPlan[];
    // `regroundPlan` over the plan's own ground: the ground stays, the decks are set again.
    const again = plans.map((plan) => ({
      ...plan,
      crossings: plan.crossings.map((c) => {
        if (c.clearance === undefined) return c;
        const { deck, surface } = crossingDeck(
          plan.ground,
          c.lo,
          c.hi,
          c.water ?? null,
          c.clearance,
          { width: c.record[5]!, lake: c.lake ?? null },
        );
        const record = c.record.slice();
        record[7] = deck;
        record[9] = deck - surface;
        return { ...c, deck, record };
      }),
    }));
    const links = again.map((plan) => profileLink(plan, al.radius));
    const out = packAlignments(links, al.radius, { ms: 0, tiles: 0, groundTiles: 0 });
    // The network bridges matched by the crossings' places, which a change of decks keeps.
    if (out.crossingBridge.length === al.crossingBridge.length)
      out.crossingBridge.set(al.crossingBridge);
    writeFileSync(join(env.REDECK, `align-${seed}.bin`), serialize(out));
    writeFileSync(join(env.REDECK, `plans-${seed}.bin`), serialize(again));
    console.log(`seed ${seed}: ${links.length} links designed again → ${env.REDECK}`);
  }
});
