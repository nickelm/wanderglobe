/**
 * Walks the tracks to the hamlets (WP-2.191a): a body with the game's own limits goes the way of a
 * sample of a world's tracks, both ways, over the drawn ground's own tiles, with the roads' ground, the
 * channels, the dams and the terraces in it, its aim half a meter ahead on the line as a player's is.
 *
 *   ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/trackWalk.preview.ts --disable-console-intercept
 *
 * ALIGNMENTS is a whole record of SEED (1983) from `timings.preview.ts` (SAVE=path). The sample is
 * SAMPLE (240) tracks to hamlets drawn at random and STEEP (60) more whose record climbs most over
 * 50 m. Where the body is held on the line it goes round the place as a player does, by a way beside
 * the line (`ASIDE`): within the track's own width, or up to 8 m off it. Where none is found it is set
 * on 2 m farther and the place is told as a stop, with what held it. A
 * footbridge carries it over its span; at a ford the bed's depth under the water plan is told where a
 * body does not wade it (over 1.1 m) and no stones lie. Trees, houses and rocks are not in the ground:
 * they keep off a track by its clearing. First, of all tracks, what the record itself says. ONLY=line,line
 * walks those alone; RELAY=1 lays the sample again first, to try a change of the router on it. Writes `tools/out/wp2191/walk-<seed>.json`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { rng } from '../src/core/rng';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { hamletStart } from '../src/world/graph/graph';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CROSSING_FIELDS, NETWORK } from '../src/world/networks/link';
import { linkTasks } from '../src/world/networks/tasks';
import { walkHostOf } from '../src/world/open/walkHost';
import { SettlementFrame } from '../src/world/settlements/frame';
import { fordRecords } from '../src/world/structures/bridgeRecords';
import { PATH_LIMITS } from '../src/world/walk';
import { tilesUnder } from '../src/world/walk/build';
import { plainGround, walkGround, walkRelief } from '../src/world/walk/ground';
import type { WalkGround } from '../src/world/walk';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const OUT = join(import.meta.dirname, 'out/wp2191');
/** The body goes on by so much a tick, its aim so far ahead (m). */
const [AHEAD, STRIDE] = [0.5, 0.15];
/** How far aside of the line a held body tries to pass (m), and over how long a stretch. */
const ASIDE = [0.5, 1, 2, 4, 8];
const STRETCH = [4, 10, 24];

interface Held {
  lat: number;
  lon: number;
  at: number;
  why: string;
  /** The rise over the next 0.6 m of its way (rise over run). */
  grade: number;
  /** How far aside of the line the body passed (m); null where it did not. */
  aside: number | null;
  /** The slope of the hill there over 100 m (rise over run). */
  hill?: number;
  /** Within 30 m of a crossing's middle, its stream's width (m). */
  stream?: number;
}

const latLon = (d: Readonly<Vec3d>) => ({
  lat: Number((Math.asin(d.y) / DEG).toFixed(6)),
  lon: Number((Math.atan2(d.x, d.z) / DEG).toFixed(6)),
});

it('walks the tracks', async () => {
  mkdirSync(OUT, { recursive: true });
  const record = deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments;
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const { graph } = w.built;
  const s = graph.settlements;
  const key = (p: ArrayLike<number>, i: number) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join();
  const hamlets = new Map<string, number>();
  for (let i = hamletStart(s); i < s.population.length; i++) hamlets.set(key(s.points, i), i);
  const hamletOf = (line: number): number | undefined => {
    const { offsets, points } = graph.tracks;
    return (
      hamlets.get(key(points, offsets[line]!)) ?? hamlets.get(key(points, offsets[line + 1]! - 1))
    );
  };
  const tracks = [...record.network.keys()].filter((k) => record.network[k] === NETWORK.Track);
  const crossingsOf = (of: Alignments) => {
    const by = new Map<number, number[]>();
    of.crossingLink.forEach((k, c) => by.set(k, [...(by.get(k) ?? []), c]));
    return by;
  };

  // What the record says of all.
  const steepest = new Map<number, number>();
  const reached = new Set<number>();
  for (const k of tracks) {
    const h = hamletOf(record.line[k]!);
    if (h !== undefined) reached.add(h);
    const [o, e] = [record.offsets[k]!, record.offsets[k + 1]!];
    let most = 0;
    let [i, run] = [o, 0];
    const p = alignedPoint(record, k, o);
    const steps: number[] = [];
    for (let q = o + 1; q < e; q++) {
      const n = alignedPoint(record, k, q);
      steps.push(n.distanceTo(p) * R);
      run += steps.at(-1)!;
      p.copy(n);
      while (run - steps[i - o]! >= 50) run -= steps[i++ - o]!;
      if (run >= 50) most = Math.max(most, Math.abs(record.ground[q]! - record.ground[i]!) / run);
    }
    steepest.set(k, most);
  }
  const grades = [...steepest.values()].sort((a, b) => a - b);
  const share = (q: number) => (100 * grades[Math.floor(q * (grades.length - 1))]!).toFixed(0);
  const ownCrossings = crossingsOf(record);
  const recorded = (c: number) => record.crossings[c * CROSSING_FIELDS + 5]!;
  const own = [...ownCrossings]
    .filter(([k]) => record.network[k] === NETWORK.Track)
    .flatMap(([, c]) => c);
  console.log(
    `${tracks.length} tracks laid of ${graph.tracks.count}; ${reached.size} of ${hamlets.size} hamlets ` +
      `have one. Steepest 50 m by the record: median ${share(0.5)}%, 95% under ${share(0.95)}%, ` +
      `most ${share(1)}%. Crossings ${own.length}, ${own.filter((c) => recorded(c) > 24).length} by footbridge`,
  );

  const r = rng(1983, 'track-walk');
  const toHamlets = tracks.filter((k) => hamletOf(record.line[k]!) !== undefined);
  const drawn = toHamlets
    .map((k) => ({ k, at: r.nextFloat() }))
    .sort((a, b) => a.at - b.at)
    .slice(0, Number(env.SAMPLE ?? 240))
    .map(({ k }) => k);
  const steep = [...toHamlets]
    .sort((a, b) => steepest.get(b)! - steepest.get(a)!)
    .filter((k) => !drawn.includes(k))
    .slice(0, Number(env.STEEP ?? 60));
  const only = env.ONLY?.split(',').map(Number);
  const asked = only ? tracks.filter((k) => only.includes(record.line[k]!)) : [...drawn, ...steep];

  // RELAY=1: the sample laid again by the code as it is, over the record's roads.
  const lines = asked.map((k) => record.line[k]!);
  const relaid = env.RELAY
    ? await w.lay(
        linkTasks(graph, R, { paths: true, tracks: record }).filter(
          (t) => t.network === NETWORK.Track && lines.includes(t.line),
        ),
      )
    : null;
  const al = relaid ?? record;
  const placeOf = new Map(
    [...al.line.keys()].flatMap((k) =>
      al.network[k] === NETWORK.Track ? [[al.line[k]!, k] as const] : [],
    ),
  );
  const crossings = crossingsOf(al);
  const width = (c: number) => al.crossings[c * CROSSING_FIELDS + 5]!;
  if (relaid)
    console.log(
      `${relaid.count} laid again in ${(relaid.ms / 1000).toFixed(0)} s: ` +
        `${relaid.forced.reduce((a, b) => a + b, 0)} over any slope`,
    );

  const world = await w.whole(record);
  const host = walkHostOf(world, { trimStreams: true });
  const relief = walkRelief(host.data);
  const fords = new Set(fordRecords(al).map((f) => f.crossing));
  let tilesMs = 0;
  let tileCount = 0;

  const rows = [];
  let km = 0;
  const t0 = performance.now();
  for (const was of asked) {
    const k = placeOf.get(record.line[was]!);
    if (k === undefined) continue;
    const [o, e] = [al.offsets[k]!, al.offsets[k + 1]!];
    const points = Array.from({ length: e - o }, (_, i) => alignedPoint(al, k, o + i));
    const mid = points[0]!.clone().add(points.at(-1)!).normalize();
    const frame = new SettlementFrame([mid.x, mid.y, mid.z], R);
    const places = points.map((p) => frame.toPlane(p.x, p.y, p.z));
    const keys = new Map<string, TileKey>();
    for (let i = 1; i < places.length; i++) {
      const [a, b] = [places[i - 1]!, places[i]!];
      const box = [
        Math.min(a[0], b[0]) - 20,
        Math.min(a[1], b[1]) - 20,
        Math.max(a[0], b[0]) + 20,
        Math.max(a[1], b[1]) + 20,
      ] as const;
      for (const [name, tile] of tilesUnder(frame, ...box, 40)) keys.set(String(name), tile);
    }
    const t = performance.now();
    const list = [...new Map([...keys.values()].map((q) => [tileKeyString(q), q])).values()];
    const tiles: Awaited<ReturnType<typeof host.synthesize>> = [];
    for (let i = 0; i < list.length; i += 8)
      tiles.push(...(await host.synthesize(list.slice(i, i + 8))));
    tilesMs += performance.now() - t;
    tileCount += tiles.length;
    const ground = walkGround(host.data, relief, plainGround(host, tiles));
    /** The runs of the line the ground carries: a footbridge takes the body over the rest. */
    const runs: [number, number][][] = [];
    for (let i = 0; i < places.length; i++) {
      if (al.structure[o + i] !== STRUCTURE.Corridor) continue;
      if (i === 0 || al.structure[o + i - 1] !== STRUCTURE.Corridor) runs.push([]);
      runs.at(-1)!.push(places[i]!);
    }
    const streams = (crossings.get(k) ?? []).map((c) => ({
      c,
      p: new Vec3d(...al.crossings.slice(c * CROSSING_FIELDS + 1, c * CROSSING_FIELDS + 4)),
    }));
    const held = [false, true].flatMap((back) =>
      runs.filter((run) => run.length > 1).flatMap((run) => walked(frame, ground, run, R, back)),
    );
    // How steep the hill is that the line crosses, over 100 m, every 50 m of it (rise over run).
    const hill = (d: Vec3d): number => {
      const { east, north } = localFrame(d);
      const rise = (v: Vec3d) => {
        const [a, b] = [1, -1].map((q) =>
          ground.height(
            d
              .clone()
              .addScaled(v, (q * 50) / R)
              .normalize(),
          ),
        );
        return ((a ?? 0) - (b ?? 0)) / 100;
      };
      const [x, y] = [rise(east), rise(north)];
      return Math.sqrt(x * x + y * y);
    };
    for (const h of held) {
      const d = new Vec3d(
        Math.cos(h.lat * DEG) * Math.sin(h.lon * DEG),
        Math.sin(h.lat * DEG),
        Math.cos(h.lat * DEG) * Math.cos(h.lon * DEG),
      );
      const near = streams.find((q) => q.p.distanceTo(d) * R < 30);
      if (near) h.stream = Math.round(width(near.c));
      h.hill = Number(hill(d).toFixed(2));
    }
    // Water over a body's wade where no stones and no bridge help it over.
    const deep: { lat: number; lon: number; depth: number }[] = [];
    let since = Infinity;
    for (let i = 1; i < points.length; i++) {
      if (
        al.structure[o + i] !== STRUCTURE.Corridor ||
        al.structure[o + i - 1] !== STRUCTURE.Corridor
      )
        continue;
      const long = points[i]!.distanceTo(points[i - 1]!) * R;
      for (let m = 0; m < long; m += 1, since++) {
        const p = points[i - 1]!.clone()
          .scale(1 - m / long)
          .addScaled(points[i]!, m / long)
          .normalize();
        const depth = (ground.waterLevel?.(p) ?? -Infinity) - (ground.height(p) ?? 0);
        if (depth <= PATH_LIMITS.wade || since < 40) continue;
        if (streams.some((q) => fords.has(q.c) && q.p.distanceTo(p) * R < width(q.c) + 10))
          continue;
        deep.push({ ...latLon(p), depth: Number(depth.toFixed(2)) });
        since = 0;
      }
    }
    const hills: number[] = [];
    for (let i = 1, run = 0; i < points.length; i++) {
      const step = points[i]!.distanceTo(points[i - 1]!) * R;
      for (; run < step; run += 50)
        hills.push(
          hill(
            points[i - 1]!.clone()
              .scale(1 - run / step)
              .addScaled(points[i]!, run / step)
              .normalize(),
          ),
        );
      run -= step;
    }
    const long = points.reduce((n, p, i) => n + (i ? p.distanceTo(points[i - 1]!) * R : 0), 0);
    km += long / 1000;
    const line = al.line[k]!;
    const row = {
      line,
      hamlet: s.names[hamletOf(line) ?? 0] ?? '',
      sample: drawn.includes(was) ? 'drawn' : 'steep',
      m: Math.round(long),
      steepest: Number(steepest.get(was)!.toFixed(3)),
      hills: hills.map((v) => Number(v.toFixed(2))),
      held,
      deep,
    };
    rows.push(row);
    const stops = held.filter((h) => h.aside === null);
    if (stops.length + deep.length > 0)
      console.log(
        `track ${line} to ${row.hamlet}, ${row.m} m: ${stops.length} stops ` +
          `${stops
            .slice(0, 3)
            .map(
              (h) =>
                `(${h.lat},${h.lon} ${h.why} ${h.grade}${h.stream ? ` stream ${h.stream} m` : ''})`,
            )
            .join(' ')}; deep ${deep.map((q) => `(${q.lat},${q.lon} ${q.depth} m)`).join(' ')}`,
      );
  }
  for (const sample of ['drawn', 'steep']) {
    const of = rows.filter((q) => q.sample === sample);
    const by = (f: (h: Held) => boolean) => of.filter((q) => q.held.some(f)).length;
    const on = of.filter((q) => q.held.every((h) => h.aside !== null && h.aside <= 1));
    const beside = of.filter((q) => q.held.every((h) => h.aside !== null));
    console.log(
      `${sample}: ${of.length} tracks; ${of.length - by(() => true)} walked both ways on the line, ` +
        `${on.length} within the track's width, ${beside.length} up to 8 m beside it; ` +
        `${by((h) => h.aside === null)} with a stop; water over ${PATH_LIMITS.wade} m on ` +
        `${of.filter((q) => q.deep.length > 0).length}`,
    );
  }
  console.log(
    `${km.toFixed(0)} km in ${((performance.now() - t0) / 1000).toFixed(0)} s, ` +
      `${tileCount} tiles in ${(tilesMs / 1000).toFixed(0)} s of it`,
  );
  writeFileSync(join(OUT, `walk-${SEED}.json`), JSON.stringify(rows, null, 1));
}, 7_200_000);

/** Walks a body along `line` (m in the frame's plane) and tells where it is held (`peakTrails.preview.ts`). */
function walked(
  frame: SettlementFrame,
  ground: WalkGround,
  line: readonly [number, number][],
  R: number,
  back: boolean,
): Held[] {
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
  const P = back ? [...line].reverse() : line;
  const s = [0];
  for (let i = 1; i < P.length; i++)
    s.push(s[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
  const total = s.at(-1)!;
  let k = 1;
  const at = (m: number, off = 0): Vec3d => {
    while (k < P.length - 1 && s[k]! < m) k++;
    while (k > 1 && s[k - 1]! > m) k--;
    const long = Math.max(1e-9, s[k]! - s[k - 1]!);
    const t = Math.max(0, Math.min(1, (m - s[k - 1]!) / long));
    const [a, b] = [P[k - 1]!, P[k]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    return new Vec3d(
      ...frame.toSphere(a[0] + dx * t - (dy / long) * off, a[1] + dy * t + (dx / long) * off),
    );
  };
  /** Whether a body gets from `from` to `to` (m along the line) by a way `off` m aside of it. */
  const passes = (from: number, to: number, off: number): boolean => {
    const ease = Math.max(2, Math.abs(off));
    const aside = (m: number) => {
      const t = Math.max(0, Math.min(1, (m - from) / ease, (to - m) / ease));
      return off * t * t * (3 - 2 * t);
    };
    body.place(at(from));
    let aim = from + AHEAD;
    for (let ticks = 0; aim < to && ticks < 40 * (to - from + 2 * Math.abs(off)); ticks++) {
      const goal = at(aim, aside(aim));
      move.copy(goal).addScaled(body.spot, -goal.dot(body.spot)).scale(R);
      const left = move.length();
      if (left < AHEAD - 0.1) {
        aim += 0.1;
        continue;
      }
      const step = body.step(move.clone().scale(STRIDE / left), 1 / 60);
      if (step.moved < 0.01) return false;
    }
    return aim >= to;
  };
  const round = (m: number): { to: number; aside: number } | null => {
    for (const aside of ASIDE)
      for (const long of STRETCH) {
        const from = Math.max(0, m - Math.max(3, aside + 1));
        const to = Math.min(total, m + long + aside);
        if (passes(from, to, aside) || passes(from, to, -aside)) return { to, aside };
      }
    return null;
  };
  const held: Held[] = [];
  const move = new Vec3d();
  body.place(at(0));
  let aim = AHEAD;
  for (let ticks = 0; aim < total && ticks < 20 * total + 1000; ticks++) {
    const to = at(aim);
    move.copy(to).addScaled(body.spot, -to.dot(body.spot)).scale(R);
    const left = move.length();
    if (left < AHEAD - 0.1) {
      aim += 0.1;
      continue;
    }
    const was = body.height;
    const spot = body.spot.clone();
    const step = body.step(move.clone().scale(STRIDE / left), 1 / 60);
    if (step.moved >= 0.01 || step.blocked === null) continue;
    const on = spot.addScaled(move, 0.6 / left / R).normalize();
    const grade = ((ground.height(on) ?? NaN) - was) / 0.6;
    const where = latLon(body.spot);
    const why = String(step.blocked);
    const way = round(aim);
    held.push({
      ...where,
      at: Math.round(back ? total - aim : aim),
      why,
      grade: Number(grade.toFixed(3)),
      aside: way?.aside ?? null,
    });
    aim = way ? way.to + AHEAD : aim + 2;
    body.place(at(Math.min(total, aim - AHEAD)));
  }
  if (aim < total) throw new Error('a body did not come to the end of its line');
  return held;
}
