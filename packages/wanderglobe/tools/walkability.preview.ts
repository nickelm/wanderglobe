/**
 * The walkability field of a region of a world (WP-2.123): builds it with the app's own workers,
 * packs it and reads it back, holds it against the body's rules, seeks ways from villages to the
 * named peaks near them, walks the first with a body, times the way round what holds a body, and
 * draws the region. Env: `SEED` (1983), `PAIR` (which village and peak, 0 the highest peak and the village nearest it, or names: `Brostak>Mount Lan`), `AT` (x,y,z, a direction: the region about it and its two most peopled places instead),
 * `SIDE` (40000 m), `WORKERS` (3), `WAYS` (how many pairs are sought, 8), `DRAWN` (how many ways between places drawn at random, 4 to 10 km apart, 0), `FRESH=1` builds the field
 * although one is kept. Writes `tools/out/wp2123/`: `<seed>.json`, `<seed>-region.png`,
 * `<seed>-way.png` and the packed field.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { expect, it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import { rng as stream } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import type { BodySpec } from '../src/world/body';
import { featuresOfKind, FeatureKind, VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import { walkHostOf } from '../src/world/open/walkHost';
import { tileGround, WorldQuery } from '../src/world/query';
import {
  buildWalkField,
  findWalk,
  nearWay,
  packWalkField,
  SLOPE_CLASS,
  SLOPE_CLASS_NAMES,
  slopeClass,
  unpackWalkField,
  WalkField,
  walkFieldBytes,
  walkFieldKey,
  WATER_CLASS,
} from '../src/world/walk';
import type { WalkAnswer, WalkBuildStats, WalkFieldData, WalkFieldRecord } from '../src/world/walk';
import { tilesUnder } from '../src/world/walk/build';
import { newWalkSample, sampleWalk } from '../src/world/walk/fill';
import { walkRelief } from '../src/world/walk/ground';
import { encodePng } from './png';
import { walkabilityWorld } from './walkabilityWorld';
import { nodeWalkWorkers } from './walkWorkers';

const SEED = process.env.SEED ?? '1983';
const SIDE = Number(process.env.SIDE ?? 40_000);
const AT = process.env.AT?.split(',').map(Number);
const NAMED = process.env.PAIR?.includes('>') ? process.env.PAIR.split('>') : null;
const OUT = join(import.meta.dirname, 'out/wp2123');
/** What the files are called: a named pair's keep apart. */
const TAG = AT ? `${SEED}-at` : NAMED ? `${SEED}-${NAMED[0]}` : SEED;
const num = (v: number, d = 1) => Number(v.toFixed(d));

/** The game's numbers (Nornir's `movement.ts`, D-700): the field's limits and the body's. */
const LIMITS = {
  climb: Math.tan(40 * DEG) + 1e-5,
  stand: Math.tan(46 * DEG) + 1e-5,
  wade: 1.1,
  footprint: 0.5,
};
const GAIT = { speed: 9, swim: 4, least: 0.4 };
const SPEC: BodySpec = {
  height: 1.8,
  radius: 0.35,
  footprint: 0.5,
  step: 0.35,
  stepDown: 0.3,
  climb: LIMITS.climb,
  probe: 0.6,
  stand: LIMITS.stand,
  gravity: 9.81,
};
const WOLF = { climb: Math.tan(35 * DEG), stand: Math.tan(41 * DEG), wade: 0.4, footprint: 0.5 };

it('the walkability field', async () => {
  mkdirSync(OUT, { recursive: true });
  const report: Record<string, unknown> = { seed: SEED };
  const say = (what: string, v: unknown) => {
    report[what] = v;
    console.log(`${what}: ${JSON.stringify(v)}`);
  };
  let t0 = performance.now();
  const lap = () => {
    const ms = performance.now() - t0;
    t0 = performance.now();
    return num(ms / 1000);
  };
  const w = await walkabilityWorld(SEED);
  const R = w.params.radius;
  say('worldS', lap());

  // The villages and the named peaks within 15 km of them.
  const { settlements: s, features: f } = w.built.graph;
  const peaks = featuresOfKind(f, FeatureKind.Peak);
  const pairs: { from: Vec3d; to: Vec3d; d: number; h: number; name: string }[] = [];
  for (let i = 0; i < s.population.length; i++) {
    if (NAMED ? s.names[i] !== NAMED[0] : s.population[i]! < VILLAGE_MIN_POPULATION) continue;
    const from = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    for (const p of AT ? [] : peaks) {
      if (NAMED && f.names[p] !== NAMED[1]) continue;
      const to = new Vec3d(
        f.anchor[p * 3]!,
        f.anchor[p * 3 + 1]!,
        f.anchor[p * 3 + 2]!,
      ).normalize();
      const d = 2 * R * Math.asin(from.distanceTo(to) / 2);
      if (d >= 4000 && d <= 15_000)
        pairs.push({
          from,
          to,
          d,
          h: f.height[p]!,
          name: `${s.names[i]} to ${f.names[p]} (${Math.round(f.height[p]!)} m)`,
        });
    }
  }
  let middle: Vec3d | null = null;
  if (AT) {
    // The two most peopled places within 9 km.
    const list = (P: Float64Array) =>
      Array.from(
        { length: P.length / 3 },
        (_, i) => new Vec3d(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]),
      );
    const near = (a: Vec3d, b: Vec3d, m: number) => a.distanceTo(b) * R < m;
    middle = new Vec3d(AT[0], AT[1], AT[2]).normalize();
    const at = middle;
    const [from, to] = list(s.points)
      .map((at, i) => ({ at, i }))
      .filter((v) => near(v.at, at, 9000))
      .sort((x, y) => s.population[y.i]! - s.population[x.i]!);
    const d = from!.at.distanceTo(to!.at) * R;
    pairs.push({
      from: from!.at,
      to: to!.at,
      d,
      h: 0,
      name: `${s.names[from!.i]} to ${s.names[to!.i]}`,
    });
  }
  pairs.sort((a, b) => b.h - a.h || a.d - b.d);
  const pair = pairs[NAMED || AT ? 0 : Number(process.env.PAIR ?? 0)]!;
  say('pairs', pairs.length);
  const center = middle ?? new Vec3d().copy(pair.from).addScaled(pair.to, 1).normalize();
  const opened = await w.open(center, (SIDE / 2) * 1.5);
  say('openS', lap());
  say('roads', { lines: opened.alignments?.count, edits: opened.edits.stack.operatorCount });
  const host = walkHostOf(opened, { trimStreams: true });
  const runner = await nodeWalkWorkers(Number(process.env.WORKERS ?? 3), OUT);
  const key = walkFieldKey({
    world: w.key,
    alignments: opened.alignments,
    center,
    side: SIDE,
    limits: LIMITS,
  });

  // Built, packed, read back.
  const file = join(OUT, `${TAG}-field.v8`);
  let field: WalkFieldData | null = null;
  if (existsSync(file) && process.env.FRESH !== '1') {
    const r = deserialize(readFileSync(file)) as { record: WalkFieldRecord; stats: WalkBuildStats };
    if (r.record.key === key) {
      field = await unpackWalkField(r.record);
      say('build', { ...r.stats, kept: true });
    }
  }
  if (!field) {
    const h0 = process.memoryUsage().rss;
    let most = h0;
    const got = await buildWalkField(host, {
      center,
      limits: LIMITS,
      side: SIDE,
      runner,
      onProgress: () => (most = Math.max(most, process.memoryUsage().rss)),
    });
    field = got.field;
    const stats = Object.fromEntries(
      Object.entries(got.stats).map(([k, v]) => [k, Math.round(v)]),
    ) as unknown as WalkBuildStats;
    say('build', { ...stats, rssRiseMiB: Math.round((most - h0) / 2 ** 20) });
    writeFileSync(file, serialize({ record: await packWalkField(key, field), stats }));
  }
  t0 = performance.now();
  const record = await packWalkField(key, field);
  const packMs = performance.now() - t0;
  t0 = performance.now();
  const again = await unpackWalkField(record);
  say('record', {
    bytes: walkFieldBytes(field),
    packed: record.packed.byteLength,
    packMs: Math.round(packMs),
    unpackMs: Math.round(performance.now() - t0),
  });
  expect(Buffer.compare(again!.cells, field.cells)).toBe(0);
  expect(Buffer.compare(again!.rise, field.rise)).toBe(0);
  const links = { tunnel: 0, bridge: 0, ford: 0 };
  for (const l of field.links) links[l.kind]++;

  // The shares by class: the land, and what lies high.
  const F = new WalkField(field);
  const N = field.w * field.h;
  const rows: Record<string, number[]> = { land: [], over600: [], over1500: [] };
  for (const r of Object.values(rows)) r.push(...SLOPE_CLASS_NAMES.map(() => 0), 0);
  for (let c = 0; c < N; c++) {
    if (F.water(c) === WATER_CLASS.deep) continue;
    const h = F.height(c);
    for (const [name, least] of [
      ['land', -Infinity],
      ['over600', 600],
      ['over1500', 1500],
    ] as const)
      if (h >= least) {
        rows[name]![F.slope(c)]!++;
        rows[name]![SLOPE_CLASS_NAMES.length]!++;
      }
  }
  say(
    'shares',
    Object.fromEntries(
      Object.entries(rows).map(([name, r]) => {
        const all = r[r.length - 1]!;
        return [
          name,
          {
            km2: num((all * field.cell ** 2) / 1e6, 0),
            ...Object.fromEntries(
              SLOPE_CLASS_NAMES.map((n, i) => [n, num((100 * r[i]!) / Math.max(1, all), 2)]),
            ),
          },
        ];
      }),
    ),
  );

  // The world's own ground, with every edit and river: what the controller stands on.
  const relief = walkRelief(host.data);
  const data = new Map<string, Awaited<ReturnType<typeof w.tiles>>[number]>();
  const need = async (x0: number, y0: number, x1: number, y1: number) => {
    const keys = [...tilesUnder(F.frame, x0, y0, x1, y1, 60).values()].filter(
      (k) => !data.has(tileKeyString(k)),
    );
    for (let i = 0; i < keys.length; i += 8)
      for (const t of await w.tiles(keys.slice(i, i + 8))) data.set(tileKeyString(t.key), t);
  };
  const ground = tileGround({
    radius: R,
    seed: w.params.seed,
    edits: opened.edits,
    fineRelief: relief,
    tile: (k) => (k.level === 6 ? data.get(tileKeyString(k)) : null),
  });
  const query = new WorldQuery({
    radius: R,
    ground,
    rivers: opened.riverIndex,
    layers: opened.edits.layers,
  });
  const body = new KinematicBody(R, query.body, SPEC);
  const at = (x: number, y: number) => new Vec3d(...F.frame.toSphere(x, y));

  // A thousand cells against the body, a hundred to each of ten squares of 3 km.
  const rng = stream(1983, 'walk-check');
  t0 = performance.now();
  const seen = { cells: 0, sameClass: 0, sameStand: 0, sameWater: 0, places: 0, placesStand: 0 };
  const off: Record<string, number> = {};
  const moves = { asked: 0, bothPass: 0, bothStop: 0, fieldOnly: 0, bodyOnly: 0 };
  const smp = newWalkSample();
  const stands = (slope: number) => slope <= LIMITS.stand;
  for (let q = 0; q < 10; q++) {
    const x0 = rng.range(-SIDE / 2, SIDE / 2 - 3100);
    const y0 = rng.range(-SIDE / 2, SIDE / 2 - 3100);
    data.clear();
    await need(x0 - 20, y0 - 20, x0 + 3020, y0 + 3020);
    for (let k = 0; k < 100; k++) {
      const c = F.cellOf(x0 + rng.nextFloat() * 3000, y0 + rng.nextFloat() * 3000);
      const d = F.direction(c, new Vec3d());
      body.place(d);
      const slope = body.slopeAt(d, body.height)?.slope ?? NaN;
      const w0 = query.body.waterLevel!(d);
      const deep = w0 !== null && w0 - query.body.height(d)! > LIMITS.wade;
      const own = slopeClass(slope, LIMITS);
      seen.cells++;
      if (own === F.slope(c)) seen.sameClass++;
      else {
        const pairOf = `field ${SLOPE_CLASS_NAMES[F.slope(c)]}, body ${SLOPE_CLASS_NAMES[own]}`;
        off[pairOf] = (off[pairOf] ?? 0) + 1;
      }
      const says = F.slope(c) <= SLOPE_CLASS.slant;
      if (stands(slope) === says) seen.sameStand++;
      else {
        const why = says ? 'field stands, body slides' : 'field slides, body stands';
        off[why] = (off[why] ?? 0) + 1;
      }
      if (deep === (F.water(c) === WATER_CLASS.deep)) seen.sameWater++;
      // Four places anywhere in the cell.
      for (let m = 0; m < 4; m++) {
        const p = at(F.x(c) + (rng.nextFloat() - 0.5) * 16, F.y(c) + (rng.nextFloat() - 0.5) * 16);
        sampleWalk(query.body, p, R, LIMITS.footprint, smp);
        seen.places++;
        if (stands(smp.slope) === says) seen.placesStand++;
      }
      // A body walks straight to the next cell east, on land.
      const n = c + 1;
      if (n % field.w === 0 || F.water(c) === 2 || F.water(n) === 2 || !stands(slope)) continue;
      const grade = (F.height(n) - F.height(c)) / field.cell;
      const passes = F.slope(n) <= SLOPE_CLASS.slant && says && grade <= LIMITS.climb;
      const went = walkTo(body, R, F.direction(n, new Vec3d()), 200) < 0.3;
      moves.asked++;
      if (passes && went) moves.bothPass++;
      else if (passes) moves.fieldOnly++;
      else if (went) moves.bodyOnly++;
      else moves.bothStop++;
    }
  }
  say('agreement', { ...seen, off, ms: Math.round(performance.now() - t0) });
  say('straightTo16m', moves);

  // The ways.
  const answers: (WalkAnswer & { name: string; d: number })[] = [];
  const near = [pair, ...pairs.filter((p) => p !== pair)]
    .filter((p) => F.cellAt(p.from) >= 0 && F.cellAt(p.to) >= 0)
    .slice(0, Number(process.env.WAYS ?? 8));
  for (const p of near) {
    t0 = performance.now();
    const a = await findWalk(field, { from: p.from, to: p.to, gait: GAIT, runner, host });
    const wall = performance.now() - t0;
    answers.push({ ...a, name: p.name, d: p.d });
    console.log(
      `way ${p.name}, ${num(p.d / 1000)} km: ${a.found ? 'found' : `none (${a.reason}, ${Math.round(a.short)} m short)`}, ` +
        `${num(a.line.length / 1000)} km, climb ${Math.round(a.line.climb)} m, ${num(a.line.time / 60)} min, ` +
        `tries ${a.tries}, ${a.closed} cells, ${a.reads} reads, ${Math.round(wall)} ms (jobs ${Math.round(a.jobMs)}, tiles ${Math.round(a.gpuMs)})`,
    );
  }
  report.ways = answers.map((a) => ({
    name: a.name,
    km: num(a.d / 1000),
    found: a.found,
    reason: a.reason,
    shortM: Math.round(a.short),
    lengthKm: num(a.line.length / 1000, 2),
    climbM: Math.round(a.line.climb),
    minutes: num(a.line.time / 60),
    tries: a.tries,
    reads: a.reads,
    jobMs: Math.round(a.jobMs),
    gpuMs: Math.round(a.gpuMs),
  }));

  // The links: whether a walker who does not swim goes from end to end, and by the link; and a body
  // through the tunnels, whose floors are the ground's.
  const over: Record<string, number> = {};
  const count = (what: string) => (over[what] = (over[what] ?? 0) + 1);
  for (const l of field.links.slice(0, 40)) {
    const a = await findWalk(field, {
      from: F.direction(l.a, new Vec3d()),
      to: F.direction(l.b, new Vec3d()),
      gait: { ...GAIT, swim: 0 },
      runner,
      host,
    });
    const middle = l.points.slice(3, 6).join();
    const at3 = (i: number) => a.line.points.slice(i * 3, i * 3 + 3).join() === middle;
    const by = a.found && a.line.heights.some((_, i) => at3(i));
    count(`${l.kind} ${!a.found ? `no way (${a.reason})` : by ? 'taken' : 'gone round'}`);
    if (l.kind !== 'tunnel') continue;
    data.clear();
    const Q = Array.from(
      l.heights,
      (_, i) => new Vec3d(l.points[i * 3], l.points[i * 3 + 1], l.points[i * 3 + 2]),
    );
    for (const p of Q) {
      const [x, y] = F.frame.toPlane(p.x, p.y, p.z);
      await need(x, y, x, y);
    }
    body.place(Q[0]!);
    const ends = Q.slice(1).every((p) => walkTo(body, R, p, 200) < 0.5);
    const off = Math.abs(body.height - l.heights[l.heights.length - 1]!);
    count(ends && off < 2 ? 'tunnel walked by a body' : 'tunnel that held a body');
  }
  say('links', { ...links, ...over });

  // Ways between places drawn at random, on land a body stands on.
  const drawn = Number(process.env.DRAWN ?? 0);
  if (drawn > 0) {
    const tally: Record<string, number> = {};
    const took: number[] = [];
    const foundIn: number[] = [];
    let km = 0;
    let straight = 0;
    const land = (c: number) => c >= 0 && F.slope(c) <= SLOPE_CLASS.steep && F.water(c) === 0;
    for (let k = 0; k < drawn;) {
      const x = rng.range(-SIDE / 2, SIDE / 2);
      const y = rng.range(-SIDE / 2, SIDE / 2);
      const th = rng.range(0, 2 * Math.PI);
      const d = rng.range(4000, 10_000);
      const x1 = x + d * Math.cos(th);
      const y1 = y + d * Math.sin(th);
      if (!land(F.cellOf(x, y)) || !land(F.cellOf(x1, y1))) continue;
      k++;
      const s0 = performance.now();
      const a = await findWalk(field, { from: at(x, y), to: at(x1, y1), gait: GAIT, runner, host });
      took.push(performance.now() - s0);
      const what = a.found ? 'found' : a.reason!;
      tally[what] = (tally[what] ?? 0) + 1;
      if (!a.found) continue;
      foundIn.push(a.tries);
      km += a.line.length / 1000;
      straight += d / 1000;
    }
    took.sort((a, b) => a - b);
    say('random', {
      ...tally,
      detour: num(km / Math.max(1, straight), 2),
      tries: foundIn.sort((a, b) => a - b).join(' '),
      s: took.map((t) => num(t / 1000)).join(' '),
    });
  }

  // A body walks the first way: straight from point to point, its links left out.
  const line = answers[0]!.line;
  const P = Array.from(
    { length: line.heights.length },
    (_, i) => new Vec3d(line.points[i * 3]!, line.points[i * 3 + 1]!, line.points[i * 3 + 2]!),
  );
  data.clear();
  for (const p of P) {
    const [x, y] = F.frame.toPlane(p.x, p.y, p.z);
    await need(x, y, x, y);
  }
  let pieces = 0;
  let held = 0;
  let mended = 0;
  const why: Record<string, number> = {};
  let water = 0;
  body.place(P[0]!);
  for (let i = 1; i < P.length; i++) {
    const run = P[i]!.distanceTo(P[i - 1]!) * R;
    pieces++;
    sampleWalk(query.body, P[i]!, R, LIMITS.footprint, smp);
    if (smp.depth > LIMITS.wade) water++;
    if (walkTo(body, R, P[i]!, run * 4 + 20) > 0.5) {
      held++;
      const b = body.last.blocked ?? 'slid';
      why[b] = (why[b] ?? 0) + 1;
      const mend = nearWay({
        ground: query.body,
        radius: R,
        from: body.spot,
        to: P[i]!,
        limits: { ...LIMITS, step: SPEC.step },
        body: { radius: 0.35, height: 1.8 },
      });
      if (mend.arrives) mended++;
      body.place(P[i]!);
    }
  }
  say('bodyOnTheWay', { points: P.length, pieces, held, why, mended, swims: water });

  // The way round what holds a wolf: places on the ground where the straight way of 20 m is shut.
  const times: number[] = [];
  const reads: number[] = [];
  let arrives = 0;
  data.clear();
  const [cx, cy] = F.frame.toPlane(pair.to.x, pair.to.y, pair.to.z);
  await need(cx - 3000, cy - 3000, cx + 3000, cy + 3000);
  const wolf = new KinematicBody(R, query.body, {
    ...SPEC,
    height: 0.9,
    step: 0.25,
    climb: WOLF.climb,
    stand: WOLF.stand,
  });
  for (let k = 0; k < 4000 && times.length < 200; k++) {
    const x = cx + (rng.nextFloat() - 0.5) * 5900;
    const y = cy + (rng.nextFloat() - 0.5) * 5900;
    const th = rng.nextFloat() * 2 * Math.PI;
    const from = at(x, y);
    const to = at(x + 20 * Math.cos(th), y + 20 * Math.sin(th));
    if (!(sampleWalk(query.body, from, R, 0.5, smp).slope <= WOLF.stand) || smp.depth > 0) continue;
    if (!(sampleWalk(query.body, to, R, 0.5, smp).slope <= WOLF.stand) || smp.depth > 0.4) continue;
    wolf.place(from);
    if (walkTo(wolf, R, to, 60) < 1) continue;
    const s0 = performance.now();
    const got = nearWay({
      ground: query.body,
      radius: R,
      from,
      to,
      limits: { ...WOLF, step: 0.25 },
      body: { radius: 0.35, height: 0.9 },
    });
    times.push(performance.now() - s0);
    reads.push(got.reads);
    if (got.arrives) arrives++;
  }
  times.sort((a, b) => a - b);
  reads.sort((a, b) => a - b);
  const mid = (v: number[], q: number) => num(v[Math.floor(v.length * q)] ?? 0, 2);
  say('nearWay', {
    asked: times.length,
    arrives,
    ms: {
      half: mid(times, 0.5),
      p95: mid(times, 0.95),
      most: num(times[times.length - 1] ?? 0, 2),
    },
    reads: { half: mid(reads, 0.5), p95: mid(reads, 0.95) },
  });

  writeFileSync(join(OUT, `${TAG}.json`), JSON.stringify(report, null, 1));
  draw(F, answers, 2, join(OUT, `${TAG}-region.png`));
  draw(F, answers.slice(0, 1), -3, join(OUT, `${TAG}-way.png`));
  runner.dispose();
}, 3_600_000);

/** Walks the body straight toward `to` at most `most` m; how far it ends from it (m). */
function walkTo(body: KinematicBody, R: number, to: Vec3d, most: number): number {
  const move = new Vec3d();
  let left = Infinity;
  for (let went = 0; went < most; went += 0.15) {
    move.copy(to).addScaled(body.spot, -to.dot(body.spot)).scale(R);
    left = Math.sqrt(move.dot(move));
    if (left < 0.1) return left;
    if (left > 0.15) move.scale(0.15 / left);
    const s = body.step(move, 1 / 60);
    if (s.moved < 0.01 && s.blocked !== null) return left;
  }
  return left;
}

/**
 * The field from above, north up: `scale` cells a pixel over the whole region, or −`scale` pixels a
 * cell round the first way. Ground by slope class, shaded; water blue; the ways white where found and
 * black where they end short, their goals ringed; links magenta.
 */
function draw(F: WalkField, ways: WalkAnswer[], scale: number, file: string): void {
  const f = F.data;
  const COLOR = [
    [122, 158, 100],
    [170, 186, 116],
    [222, 204, 124],
    [226, 160, 84],
    [204, 100, 64],
    [150, 52, 60],
    [84, 40, 74],
    [20, 20, 20],
  ];
  const zoom = Math.max(1, -scale);
  const skip = Math.max(1, scale);
  let i0 = 0;
  let j0 = 0;
  let i1 = f.w - 1;
  let j1 = f.h - 1;
  const cellsOf = (a: WalkAnswer): [number, number][] =>
    Array.from({ length: a.line.heights.length }, (_, k) => {
      const [x, y] = F.frame.toPlane(
        a.line.points[k * 3]!,
        a.line.points[k * 3 + 1]!,
        a.line.points[k * 3 + 2]!,
      );
      return [x / f.cell - f.ox, y / f.cell - f.oy];
    });
  if (scale < 0) {
    const all = ways.flatMap(cellsOf);
    i0 = Math.max(0, Math.floor(Math.min(...all.map((c) => c[0]))) - 60);
    i1 = Math.min(f.w - 1, Math.ceil(Math.max(...all.map((c) => c[0]))) + 60);
    j0 = Math.max(0, Math.floor(Math.min(...all.map((c) => c[1]))) - 60);
    j1 = Math.min(f.h - 1, Math.ceil(Math.max(...all.map((c) => c[1]))) + 60);
  }
  const W = Math.floor(((i1 - i0 + 1) * zoom) / skip);
  const H = Math.floor(((j1 - j0 + 1) * zoom) / skip);
  const rgb = new Uint8Array(W * H * 3);
  const put = (x: number, y: number, c: readonly number[], size = 1) => {
    for (let dy = 0; dy < size; dy++)
      for (let dx = 0; dx < size; dx++) {
        const px = Math.round(x) + dx;
        const py = Math.round(y) + dy;
        if (px >= 0 && py >= 0 && px < W && py < H) rgb.set(c as number[], (py * W + px) * 3);
      }
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = i0 + Math.floor((x * skip) / zoom);
      const j = j1 - Math.floor((y * skip) / zoom);
      const c = j * f.w + i;
      const e = i + 1 < f.w ? F.height(c + 1) : F.height(c);
      const n = j + 1 < f.h ? F.height(c + f.w) : F.height(c);
      const light = Math.min(
        1.25,
        Math.max(0.55, 1 + (0.7 * (e - F.height(c) + F.height(c) - n)) / 32),
      );
      const wet = F.water(c);
      const base = wet === 2 ? [52, 104, 168] : wet === 1 ? [120, 170, 206] : COLOR[F.slope(c)]!;
      put(
        x,
        y,
        base.map((v) => Math.min(255, v * (wet ? 1 : light))),
      );
    }
  const px = (i: number, j: number): [number, number] => [
    ((i - i0) * zoom) / skip,
    ((j1 + 1 - j) * zoom) / skip,
  ];
  const path = (cells: [number, number][], c: readonly number[], size: number) => {
    for (let k = 1; k < cells.length; k++) {
      const [x0, y0] = px(...cells[k - 1]!);
      const [x1, y1] = px(...cells[k]!);
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let q = 0; q <= n; q++)
        put(x0 + ((x1 - x0) * q) / n - size / 2, y0 + ((y1 - y0) * q) / n - size / 2, c, size);
    }
  };
  for (const l of f.links)
    path(
      Array.from({ length: l.heights.length }, (_, k): [number, number] => {
        const [x, y] = F.frame.toPlane(
          l.points[k * 3]!,
          l.points[k * 3 + 1]!,
          l.points[k * 3 + 2]!,
        );
        return [x / f.cell - f.ox, y / f.cell - f.oy];
      }),
      [230, 40, 200],
      2,
    );
  for (const a of ways) {
    const cells = cellsOf(a);
    path(cells, a.found ? [255, 255, 255] : [0, 0, 0], 2);
    const [ex, ey] = px(...cells[cells.length - 1]!);
    for (let q = 0; q < 40; q++)
      put(ex + 7 * Math.cos(q / 6.4), ey + 7 * Math.sin(q / 6.4), [255, 0, 0], 2);
  }
  writeFileSync(file, encodePng(W, H, rgb));
}
