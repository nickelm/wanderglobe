/**
 * The trails up the named peaks (WP-2.124), laid on a cached world by the app's own workers: per
 * peak its village, where the trail ends and why, its length, climb and hairpins, what it took, and
 * every place of it, read every meter, that a walker does not pass. Env: `SEED` (1983), `ONLY`
 * (peaks by name, `Stust,Kaarlost`; all by default), `WORKERS` (3), `FIELDS=1` also asks the
 * walkability field for the peaks whose trail is short (minutes each), `DRAW=1` draws the lines over the shaded
 * ground, `BODY=1` walks a body up and down each, its aim half a meter ahead on the line, `ROADS=<m>` lays the roads and paths within so
 * many meters of each peak's trail first (aligned once, then kept; slow), `KEEP=0` makes the
 * world's water and peaks anew. Writes `tools/out/wp2124/`: `<seed>.json`, `<seed>-report.md`,
 * the lines themselves (`<seed>-lines.v8`, for `peakTrailViews.preview.ts`) and `<seed>-<peak>.png`;
 * with `ONLY` the files are named after the first peak.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serialize } from 'node:v8';
import { it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { walkHostOf } from '../src/world/open/walkHost';
import type { WalkedWorld } from '../src/world/open/walkHost';
import { SettlementFrame } from '../src/world/settlements/frame';
import { layPeakTrails, PATH_LIMITS } from '../src/world/walk';
import type { LaidTrail } from '../src/world/walk';
import { tilesUnder } from '../src/world/walk/build';
import { plainGround, walkGround, walkRelief } from '../src/world/walk/ground';
import type { WalkGround } from '../src/world/walk';
import { encodePng } from './png';
import { walkabilityWorld } from './walkabilityWorld';
import { nodeWalkWorkers } from './walkWorkers';

const SEED = process.env.SEED ?? '1983';
const ONLY = process.env.ONLY?.split(',').map((n) => n.trim().toLowerCase());
const ROADS = Number(process.env.ROADS ?? 0);
const OUT = join(import.meta.dirname, 'out/wp2124');
const TAG = ONLY ? `${SEED}-${ONLY[0]!}` : SEED;
const num = (v: number, d = 1) => Number(v.toFixed(d));

interface Held {
  lat: number;
  lon: number;
  why: string;
  /** The rise over the next 0.6 m of its way there (rise over run). */
  grade: number;
}

interface Row {
  peak: string;
  height: number;
  village: string;
  km: number;
  end: LaidTrail['end'];
  by: LaidTrail['by'];
  reason: LaidTrail['reason'];
  /** The end under the ground's top near the peak, and from it to the peak's point (m). */
  under: number;
  short: number;
  lengthKm: number;
  climb: number;
  /** The share of it over 45% (%), and what of it is footpath (%). */
  steep: number;
  soft: number;
  hairpins: number;
  /** Turns of 90° and more at a radius under 1 m. */
  sharp: number;
  points: number;
  tries: number;
  fixes: number;
  reads: number;
  coreS: number;
  fails: { lat: number; lon: number; why: string; value: number; climb: number }[];
  /** Where a body was held on its way up and coming down, and by what. */
  held?: [Held[], Held[]];
}

it('the trails up the peaks', async () => {
  mkdirSync(OUT, { recursive: true });
  const t0 = performance.now();
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const { graph } = w.built;
  const pairs = graph.peakTrails!;
  const { features: f, settlements: s } = graph;
  const nameOf = (k: number) => f.names[pairs.peak[k]!]!;
  const asked = Array.from({ length: pairs.count }, (_, k) => k).filter(
    (k) => !ONLY || ONLY.includes(nameOf(k).replace('Mount ', '').toLowerCase()),
  );
  if (asked.length === 0) throw new Error(`no such peak: ${ONLY?.join()}`);
  const runner = await nodeWalkWorkers(Number(process.env.WORKERS ?? 3), OUT);
  console.log(`${SEED}: ${asked.length} of ${pairs.count} pairs, open ${since(t0)} s`);

  const rows: Row[] = [];
  const lines: LaidTrail[] = [];
  const took = { layS: 0, fieldS: 0, gpuS: 0, coreS: 0, fields: 0, tiles: 0 };
  const lay = async (opened: WalkedWorld, only: number[]) => {
    const host = walkHostOf(opened, { trimStreams: true });
    const { trails, stats } = await layPeakTrails({
      graph,
      alignments: opened.alignments,
      host,
      runner,
      only,
      fields: process.env.FIELDS === '1',
      onProgress: (done, total) => done % 10 === 0 && console.log(`  ${done} of ${total}`),
    });
    took.layS += stats.layMs / 1000;
    took.fieldS += stats.fieldMs / 1000;
    took.gpuS += stats.gpuMs / 1000;
    took.coreS += stats.jobMs / 1000;
    took.fields += stats.fields;
    took.tiles += stats.tiles;
    lines.push(...trails);
    for (const t of trails) {
      const row = rowOf(t);
      if (process.env.BODY === '1' || process.env.DRAW === '1') {
        const line = await lineOf(t, opened);
        if (process.env.BODY === '1') row.held = [walked(line, R), walked(line, R, true)];
        if (process.env.DRAW === '1')
          draw(
            t,
            line,
            opened.alignments,
            join(OUT, `${SEED}-${row.peak.replace('Mount ', '')}.png`),
          );
      }
      rows.push(row);
      console.log(lineFor(row));
    }
    for (const k of only)
      if (!trails.some((t) => t.path === pairs.path[k])) console.log(`${nameOf(k)}: no line`);
  };

  const rowOf = (t: LaidTrail): Row => {
    const at = (P: Float64Array, i: number) => new Vec3d(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
    const n = t.heights.length;
    const P = Array.from({ length: n }, (_, i) => at(t.points, i));
    let soft = 0;
    for (let i = 1; i < n; i++) {
      if (t.soft[i - 1]) soft += P[i]!.distanceTo(P[i - 1]!) * R;
    }
    const from = at(s.points, t.settlement);
    return {
      peak: f.names[t.peak]!,
      height: Math.round(f.height[t.peak]!),
      village: s.names[t.settlement]!,
      km: num((from.distanceTo(at(f.anchor, t.peak)) * R) / 1000, 2),
      end: t.end,
      by: t.by,
      reason: t.reason,
      under: num(t.under),
      short: num(t.short, 0),
      lengthKm: num(t.length / 1000, 2),
      climb: Math.round(t.climb),
      steep: num((100 * t.steep) / Math.max(1, t.length)),
      soft: num((100 * soft) / Math.max(1, t.length), 0),
      hairpins: hairpinsOf(P, R),
      sharp: t.sharp,
      points: n,
      tries: t.tries,
      fixes: t.fixes,
      reads: t.reads,
      coreS: num(t.jobMs / 1000),
      fails: t.fails.map(({ at, why, value, climb }) => ({
        ...latLon(...at),
        why,
        value: num(value, 3),
        climb: num(climb, 3),
      })),
    };
  };

  if (ROADS > 0)
    for (const k of asked) {
      const p = pairs.peak[k]!;
      const v = pairs.settlement[k]!;
      const top = new Vec3d(f.anchor[p * 3]!, f.anchor[p * 3 + 1]!, f.anchor[p * 3 + 2]!);
      const from = new Vec3d(s.points[v * 3]!, s.points[v * 3 + 1]!, s.points[v * 3 + 2]!);
      const reach = (top.distanceTo(from) * R) / 2 + ROADS;
      await lay(await w.open(top.addScaled(from, 1).normalize(), reach), [k]);
    }
  else await lay(w.bare(), asked);
  runner.dispose();

  const report = { seed: SEED, roads: ROADS, pairs: asked.length, took, rows };
  writeFileSync(join(OUT, `${TAG}.json`), JSON.stringify(report, null, 1));
  writeFileSync(join(OUT, `${TAG}-lines.v8`), serialize(lines));
  const text = markdown(rows, took);
  writeFileSync(join(OUT, `${TAG}-report.md`), text);
  console.log(text.slice(0, text.indexOf('| Peak')));
  console.log(`all ${since(t0)} s`);
}, 7_200_000);

const latLon = (x: number, y: number, z: number) => ({
  lat: num((Math.asin(y) * 180) / Math.PI, 5),
  lon: num((Math.atan2(x, z) * 180) / Math.PI, 5),
});

const since = (t: number) => num((performance.now() - t) / 1000);

/** How often a line turns back: over 90° between the ways 15 m before and after, once per 30 m. */
function hairpinsOf(P: readonly Vec3d[], R: number): number {
  const s = [0];
  for (let i = 1; i < P.length; i++) s.push(s[i - 1]! + P[i]!.distanceTo(P[i - 1]!) * R);
  const at = (m: number): Vec3d => {
    const k = Math.min(
      P.length - 1,
      Math.max(
        1,
        s.findIndex((v) => v >= m),
      ),
    );
    const t = (m - s[k - 1]!) / Math.max(1e-6, s[k]! - s[k - 1]!);
    return P[k - 1]!.clone()
      .scale(1 - t)
      .addScaled(P[k]!, t);
  };
  let n = 0;
  for (let m = 15; m < s[s.length - 1]! - 15; m += 3) {
    const p = at(m);
    if (
      at(m - 15)
        .sub(p)
        .dot(at(m + 15).sub(p)) <= 0
    )
      continue;
    n++;
    m += 27;
  }
  return n;
}

function lineFor(r: Row): string {
  const ends =
    r.end === 'top' ? 'top' : `${r.end} (${r.reason}, ${r.under} m under, ${r.short} m off)`;
  const held = r.held ? `, body held ${r.held.map((h) => h.length).join(' and ')}` : '';
  return (
    `${r.peak} from ${r.village}, ${r.km} km: ${ends} by ${r.by}, ${r.lengthKm} km, climb ${r.climb} m, ` +
    `${r.steep}% over 45%, ${r.hairpins} hairpins, ${r.sharp} sharp, ${r.points} points; tries ${r.tries}, fixes ${r.fixes}, ` +
    `${r.reads} reads, ${r.coreS} s${held}; not walkable ${r.fails.length}`
  );
}

function markdown(rows: readonly Row[], took: Record<string, number>): string {
  const count = (end: Row['end']) => rows.filter((r) => r.end === end).length;
  const by = (b: Row['by']) => rows.filter((r) => r.by === b).length;
  const fails = rows.reduce((n, r) => n + r.fails.length, 0);
  const km = rows.reduce((n, r) => n + r.lengthKm, 0);
  const coreOf = (b: Row['by']) => num(rows.reduce((n, r) => n + (r.by === b ? r.coreS : 0), 0));
  const slowest = rows.reduce((a, r) => (r.coreS > a.coreS ? r : a));
  const pins = rows.reduce((n, r) => n + r.hairpins, 0);
  const sharp = rows.reduce((n, r) => n + r.sharp, 0);
  const capped = rows.filter((r) => r.reason === 'effort').map((r) => r.peak);
  const heldOf = (on: readonly Row[], k: 0 | 1) =>
    on.reduce((n, r) => n + (r.held?.[k].length ?? 0), 0);
  const clean = rows.filter((r) => r.fails.length === 0);
  const out = [
    `# Trails up the named peaks, seed ${SEED}${ROADS ? ', with the roads near them' : ', no roads'}`,
    '',
    `${rows.length} trails: ${count('top')} to the top, ${count('shoulder')} to a shoulder, ${count('short')} short. ` +
      `By a guide ${by('guide')}, over the whole lattice ${by('wide')}, by a field ${by('field45') + by('field')}. ` +
      `${num(km)} km, ${pins} hairpins, ${rows.reduce((n, r) => n + r.points, 0)} points.`,
    `Turns of 90° and more at a radius under 1 m: ${sharp}.`,
    `Places read every meter that a walker does not pass: ${fails}, on ${rows.length - clean.length} trails.`,
    ...(capped.length > 0
      ? [`Not settled, the search stopped at its count: ${capped.join(', ')}.`]
      : []),
    ...(rows.some((r) => r.held)
      ? [
          `A body was held ${heldOf(rows, 0)} times going up and ${heldOf(rows, 1)} coming down; ` +
            `on the ${clean.length} trails without such a place ${heldOf(clean, 0)} and ${heldOf(clean, 1)}.`,
        ]
      : []),
    `Wall ${num(took.layS!)} s for the searches and ${num(took.fieldS!)} s for ${took.fields} fields; ` +
      `${num(took.coreS!)} core-seconds of jobs (${coreOf('guide')} along guides, ${coreOf('wide')} over the lattice), ` +
      `${num(took.gpuS!)} s of tiles (${took.tiles}). Slowest: ${slowest.peak}, ${slowest.coreS} s.`,
    '',
    '| Peak | Height | Village | Km | Ends | By | Under, off (m) | Length (km) | Climb (m) | Over 45% | Footpath | Hairpins | Sharp | Tries | Fixes | Reads | Core-s | Not walkable |',
    `|${' --- |'.repeat(18)}`,
    ...rows.map((r) =>
      [
        '',
        r.peak,
        r.height,
        r.village,
        r.km,
        r.reason ? `${r.end}: ${r.reason}` : r.end,
        r.by,
        `${r.under}, ${r.short}`,
        r.lengthKm,
        r.climb,
        `${r.steep}%`,
        `${r.soft}%`,
        r.hairpins,
        r.sharp,
        r.tries,
        r.fixes,
        r.reads,
        r.coreS,
        r.fails.length,
        '',
      ]
        .join(' | ')
        .trim(),
    ),
    '',
  ];
  if (fails > 0) {
    out.push(
      '| Peak | Latitude | Longitude | Fails by | Value | Climb |',
      `|${' --- |'.repeat(6)}`,
    );
    for (const r of rows)
      for (const b of r.fails)
        out.push(`| ${r.peak} | ${b.lat} | ${b.lon} | ${b.why} | ${b.value} | ${b.climb} |`);
    out.push('');
  }
  return out.join('\n');
}

/** A trail in the plane of its middle, with the ground about it. */
interface Line {
  frame: SettlementFrame;
  ground: WalkGround;
  places: [number, number][];
  box: [number, number, number, number];
}

async function lineOf(t: LaidTrail, opened: WalkedWorld): Promise<Line> {
  const R = opened.params.radius;
  const n = t.heights.length;
  const at = (i: number) => new Vec3d(t.points[i * 3]!, t.points[i * 3 + 1]!, t.points[i * 3 + 2]!);
  const m = at(0)
    .addScaled(at(n - 1), 1)
    .normalize();
  const frame = new SettlementFrame([m.x, m.y, m.z], R);
  const places = Array.from({ length: n }, (_, i) => {
    const p = at(i);
    return frame.toPlane(p.x, p.y, p.z);
  });
  const xs = places.map((p) => p[0]);
  const ys = places.map((p) => p[1]);
  const box: Line['box'] = [
    Math.min(...xs) - 400,
    Math.min(...ys) - 400,
    Math.max(...xs) + 400,
    Math.max(...ys) + 400,
  ];
  const host = walkHostOf(opened, { trimStreams: true });
  const keys = [...tilesUnder(frame, ...box, 60).values()];
  const tiles = new Map<string, Awaited<ReturnType<typeof host.synthesize>>[number]>();
  for (let i = 0; i < keys.length; i += 8)
    for (const d of await host.synthesize(keys.slice(i, i + 8))) tiles.set(tileKeyString(d.key), d);
  const ground = walkGround(
    host.data,
    walkRelief(host.data),
    plainGround(host, [...tiles.values()]),
  );
  return { frame, ground, places, box };
}

/**
 * Walks a body along a line, its aim half a meter ahead on it, as a player's is; where it is held it
 * starts again 2 m further on.
 */
function walked({ frame, ground, places }: Line, R: number, back = false): Held[] {
  // The game's body (Nornir's `movement.ts`, D-700).
  const { climb, stand, footprint } = PATH_LIMITS;
  const body = new KinematicBody(
    R,
    { height: (d) => ground.height(d) ?? null, waterLevel: () => null },
    {
      ...{ height: 1.8, radius: 0.35, footprint, step: 0.35, stepDown: 0.3 },
      ...{ climb: climb + 1e-5, probe: 0.6, stand: stand + 1e-5, gravity: 9.81 },
    },
  );
  const P = back ? [...places].reverse() : places;
  const s = [0];
  for (let i = 1; i < P.length; i++)
    s.push(s[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
  const total = s[s.length - 1]!;
  let k = 1;
  const at = (m: number): Vec3d => {
    while (k < P.length - 1 && s[k]! < m) k++;
    while (k > 1 && s[k - 1]! > m) k--;
    const t = Math.min(1, (m - s[k - 1]!) / Math.max(1e-9, s[k]! - s[k - 1]!));
    const [a, b] = [P[k - 1]!, P[k]!];
    return new Vec3d(...frame.toSphere(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
  };
  const [ahead, stride] = [0.5, 0.15];
  const held: Held[] = [];
  const move = new Vec3d();
  body.place(at(0));
  let aim = ahead;
  for (let ticks = 0; aim < total && ticks < 20 * total; ticks++) {
    const to = at(aim);
    move.copy(to).addScaled(body.spot, -to.dot(body.spot)).scale(R);
    const left = move.length();
    if (left < ahead - 0.1) {
      aim += 0.1;
      continue;
    }
    const was = body.height;
    const spot = body.spot.clone();
    const step = body.step(move.clone().scale(stride / left), 1 / 60);
    if (step.moved >= 0.01 || step.blocked === null) continue;
    const on = spot.addScaled(move, 0.6 / left / R).normalize();
    const grade = ((ground.height(on) ?? NaN) - was) / 0.6;
    const { x, y, z } = body.spot;
    held.push({ ...latLon(x, y, z), why: step.blocked, grade: num(grade, 3) });
    aim += 2;
    body.place(at(aim - ahead));
  }
  if (aim < total) throw new Error('a body did not come to the end of its line');
  return held;
}

/**
 * The trail from above over the shaded ground, north up: footpath green, goat path white, over 45%
 * orange, the places that fail red, the village and the end ringed; roads and paths laid black.
 */
function draw(
  t: LaidTrail,
  { frame, ground, places, box }: Line,
  roads: Alignments | null,
  file: string,
): void {
  const scale = Math.max(4, Math.max(box[2] - box[0], box[3] - box[1]) / 1100);
  const W = Math.floor((box[2] - box[0]) / scale);
  const H = Math.floor((box[3] - box[1]) / scale);
  const rgb = new Uint8Array(W * H * 3);
  const d = new Vec3d();
  const p: [number, number, number] = [0, 0, 0];
  const z = new Float32Array((W + 1) * (H + 1));
  const wet = new Uint8Array((W + 1) * (H + 1));
  for (let j = 0; j <= H; j++)
    for (let i = 0; i <= W; i++) {
      frame.toSphere(box[0] + i * scale, box[3] - j * scale, p);
      d.set(p[0], p[1], p[2]);
      const h = ground.height(d) ?? 0;
      z[j * (W + 1) + i] = h;
      wet[j * (W + 1) + i] = (ground.waterLevel?.(d) ?? -Infinity) > h ? 1 : 0;
    }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * (W + 1) + i;
      const gx = (z[k + 1]! - z[k]!) / scale;
      const gy = (z[k]! - z[k + W + 1]!) / scale;
      // Light from the northwest; ground over 46° darker and red.
      const light = (0.55 + 0.6 * gx - 0.6 * gy) / Math.sqrt(1 + gx * gx + gy * gy) + 0.2;
      const base = wet[k]
        ? [60, 110, 170]
        : Math.sqrt(gx * gx + gy * gy) > PATH_LIMITS.stand
          ? [150, 80, 80]
          : [150, 150, 140];
      rgb.set(
        base.map((v) => Math.min(255, Math.max(0, v * (0.4 + light)))),
        (j * W + i) * 3,
      );
    }
  const put = (x: number, y: number, c: readonly number[], size: number) => {
    const px = Math.round((x - box[0]) / scale - size / 2);
    const py = Math.round((box[3] - y) / scale - size / 2);
    for (let dy = 0; dy < size; dy++)
      for (let dx = 0; dx < size; dx++)
        if (px + dx >= 0 && py + dy >= 0 && px + dx < W && py + dy < H)
          rgb.set(c, ((py + dy) * W + px + dx) * 3);
  };
  const line = (a: readonly number[], b: readonly number[], c: readonly number[], size: number) => {
    const n = Math.ceil((2 * Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!)) / scale) + 1;
    for (let q = 0; q <= n; q++)
      put(a[0]! + ((b[0]! - a[0]!) * q) / n, a[1]! + ((b[1]! - a[1]!) * q) / n, c, size);
  };
  for (let k = 0; k < (roads?.count ?? 0); k++)
    for (let i = roads!.offsets[k]! + 1; i < roads!.offsets[k + 1]!; i++) {
      const [a, b] = [alignedPoint(roads!, k, i - 1), alignedPoint(roads!, k, i)];
      if (a.distanceTo(d) < 0.1)
        line(frame.toPlane(a.x, a.y, a.z), frame.toPlane(b.x, b.y, b.z), [0, 0, 0], 4);
    }
  for (let i = 1; i < places.length; i++) {
    const [a, b] = [places[i - 1]!, places[i]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const grade = Math.abs(t.heights[i]! - t.heights[i - 1]!) / Math.max(1e-6, length);
    const c = grade > 0.45 ? [255, 170, 0] : t.soft[i - 1] ? [60, 230, 90] : [255, 255, 255];
    line(a, b, c, 2);
  }
  for (const b of t.fails) put(...frame.toPlane(...b.at), [255, 0, 0], 5);
  for (const e of [places[0]!, places[places.length - 1]!])
    for (let q = 0; q < 60; q++)
      put(
        e[0] + 9 * scale * Math.cos(q / 9.5),
        e[1] + 9 * scale * Math.sin(q / 9.5),
        [255, 40, 220],
        2,
      );
  writeFileSync(file, encodePng(W, H, rgb));
}
