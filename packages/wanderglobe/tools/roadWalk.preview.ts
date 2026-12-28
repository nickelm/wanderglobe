/**
 * Walks from villages to their nearest towns by the world's roads and footpaths (WP-3.6): a body with the game's
 * own limits goes along them as laid, over the drawn ground's own tiles with the roads, the
 * channels and the terraces in it. Bridges and tunnels, which are not in that ground, are left out
 * and their length is told. Where the body is held it goes round the place as a player does
 * (`lineWalk.ts`); where it finds no way the place is told as a stop.
 *
 *   GIVEN=<file> npx vitest run --config vitest.tools.config.ts tools/roadWalk.preview.ts
 *
 * GIVEN is the world as its history settled it (`previewWorld.ts`); without it the engine's own
 * towns are walked. Env: SEED (1983), PAIRS (3), LEAST and MOST (the way's length, 2000 to 15000 m),
 * FROM (villages' names, comma separated, in place of the first that fit). Writes
 * `tools/out/road-walk-<seed>[-given].json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { walkHostOf } from '../src/world/open/walkHost';
import { SettlementFrame } from '../src/world/settlements/frame';
import { TOWN_POPULATION } from '../src/world/settlements/tiers';
import { tilesUnder } from '../src/world/walk/build';
import { plainGround, walkGround, walkRelief } from '../src/world/walk/ground';
import { latLon, walked } from './lineWalk';
import { previewGiven } from './previewWorld';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const [LEAST, MOST] = [Number(env.LEAST ?? 2000), Number(env.MOST ?? 15_000)];
const OUT = join(import.meta.dirname, 'out');

interface Leg {
  net: number;
  line: number;
  from: number;
  to: number;
}

interface Way {
  village: number;
  town: number;
  /** The roads taken, each from one of its points to another. */
  legs: Leg[];
  m: number;
}

it('walks from villages to towns', async () => {
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const { graph } = w.built;
  const { settlements: s } = graph;
  const nets = [
    [NETWORK.Road, graph.roads],
    [NETWORK.Path, graph.paths],
  ] as const;
  const point = (p: ArrayLike<number>, i: number) =>
    new Vec3d(p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!);
  const key = (p: Vec3d) => [p.x, p.y, p.z].map((v) => v.toFixed(7)).join();

  // The roads step by step: a road passes through villages and meets others on its way.
  const steps = new Map<
    string,
    { to: string; net: number; line: number; i: number; m: number }[]
  >();
  for (const [net, roads] of nets)
    for (let line = 0; line < roads.count; line++)
      for (let i = roads.offsets[line]! + 1; i < roads.offsets[line + 1]!; i++) {
        const [p, q] = [point(roads.points, i - 1), point(roads.points, i)];
        const m = p.distanceTo(q) * R;
        const add = (from: Vec3d, to: Vec3d, i: number) =>
          steps.set(key(from), [...(steps.get(key(from)) ?? []), { to: key(to), net, line, i, m }]);
        add(p, q, i);
        add(q, p, i - 1);
      }
  const at = new Map([...s.population.keys()].map((i) => [key(point(s.points, i)), i]));

  /** The shortest way by road from a village to a town. */
  const wayFrom = (village: number): Way | null => {
    const seen = new Set<string>();
    const open = new Map([[key(point(s.points, village)), { m: 0, legs: [] as Leg[] }]]);
    while (open.size > 0) {
      const [here, got] = [...open].reduce((a, b) => (b[1].m < a[1].m ? b : a));
      open.delete(here);
      if (got.m > MOST) return null;
      seen.add(here);
      const i = at.get(here);
      if (i !== undefined && s.population[i]! >= TOWN_POPULATION)
        return { village, town: i, ...got };
      for (const next of steps.get(here) ?? []) {
        const m = got.m + next.m;
        if (seen.has(next.to) || (open.get(next.to)?.m ?? Infinity) <= m) continue;
        const last = got.legs.at(-1);
        const legs =
          last?.line === next.line && last.net === next.net
            ? [...got.legs.slice(0, -1), { ...last, to: next.i }]
            : [
                ...got.legs,
                {
                  net: next.net,
                  line: next.line,
                  from: steps
                    .get(next.to)!
                    .find((q) => q.net === next.net && q.line === next.line && q.to === here)!.i,
                  to: next.i,
                },
              ];
        open.set(next.to, { m, legs });
      }
    }
    return null;
  };

  const wanted = env.FROM?.split(',');
  const ways: Way[] = [];
  const count = Number(env.PAIRS ?? 3);
  for (const i of s.population.keys()) {
    if (ways.length >= (wanted?.length ?? count)) break;
    if (wanted && !wanted.includes(s.names[i]!)) continue;
    const people = s.population[i]!;
    if (people < 100 || people >= TOWN_POPULATION) continue;
    // Those a history gave, where one did.
    if (s.given && s.given[i]! < 0) continue;
    const p = point(s.points, i);
    // One a region.
    if (ways.some((q) => p.distanceTo(point(s.points, q.village)) * R < 100_000)) continue;
    const way = wayFrom(i);
    if (way && way.m >= LEAST) ways.push(way);
  }
  expect(ways.length).toBeGreaterThan(0);

  const rows = [];
  for (const way of ways) {
    const [a, b] = [point(s.points, way.village), point(s.points, way.town)];
    const mid = a.clone().add(b).normalize();
    const world = await w.open(mid, way.m);
    const al = world.alignments!;
    const host = walkHostOf(world, { trimStreams: true });
    const relief = walkRelief(host.data);
    const frame = new SettlementFrame([mid.x, mid.y, mid.z], R);
    let [ground, built, unlaid] = [0, 0, 0];
    const held = [];
    for (const { net, line, from, to } of way.legs) {
      const { points } = net === NETWORK.Road ? graph.roads : graph.paths;
      const links = [...al.line.keys()].filter((k) => al.network[k] === net && al.line[k] === line);
      if (links.length === 0) unlaid++;
      for (const k of links) {
        // The stretch of the link nearest the leg's two ends.
        const nearest = (i: number): number => {
          const p = point(points, i);
          let best = al.offsets[k]!;
          for (let q = best; q < al.offsets[k + 1]!; q++)
            if (alignedPoint(al, k, q).dot(p) > alignedPoint(al, k, best).dot(p)) best = q;
          return best;
        };
        const [o, last] = [nearest(from), nearest(to)].sort((a, b) => a - b) as [number, number];
        const e = last + 1;
        const places = Array.from({ length: e - o }, (_, i) => {
          const p = alignedPoint(al, k, o + i);
          return frame.toPlane(p.x, p.y, p.z);
        });
        const keys = new Map<string, TileKey>();
        const runs: [number, number][][] = [];
        places.forEach((p, i) => {
          const on = al.structure[o + i] === STRUCTURE.Corridor;
          const q = places[i - 1];
          if (q) {
            const step = Math.hypot(p[0] - q[0], p[1] - q[1]);
            if (on && al.structure[o + i - 1] === STRUCTURE.Corridor) ground += step;
            else built += step;
            const [x, y] = [
              [q[0], p[0]],
              [q[1], p[1]],
            ] as const;
            const box = [
              Math.min(...x) - 20,
              Math.min(...y) - 20,
              Math.max(...x) + 20,
              Math.max(...y) + 20,
            ] as const;
            for (const [, tile] of tilesUnder(frame, ...box, 40))
              keys.set(tileKeyString(tile), tile);
          }
          if (!on) return;
          if (i === 0 || al.structure[o + i - 1] !== STRUCTURE.Corridor) runs.push([]);
          runs.at(-1)!.push(p);
        });
        const tiles: Awaited<ReturnType<typeof host.synthesize>> = [];
        const list = [...keys.values()];
        for (let i = 0; i < list.length; i += 8)
          tiles.push(...(await host.synthesize(list.slice(i, i + 8))));
        const under = walkGround(host.data, relief, plainGround(host, tiles));
        for (const run of runs)
          if (run.length > 1)
            for (const h of walked(frame, under, run, R, to < from)) {
              const at = new Vec3d(
                Math.cos(h.lat * DEG) * Math.sin(h.lon * DEG),
                Math.sin(h.lat * DEG),
                Math.cos(h.lat * DEG) * Math.cos(h.lon * DEG),
              );
              const p = frame.toPlane(at.x, at.y, at.z);
              // How far off a bridge or a tunnel begins or ends (m); null where the road has none near.
              const near = places
                .filter((_, i) => al.structure[o + i] !== STRUCTURE.Corridor)
                .reduce((n, q) => Math.min(n, Math.hypot(q[0] - p[0], q[1] - p[1])), Infinity);
              held.push({ ...h, structure: near < 200 ? Math.round(near) : null });
            }
      }
    }
    const stops = held.filter((h) => h.aside === null);
    const row = {
      village: s.names[way.village],
      town: s.names[way.town],
      people: [s.population[way.village], s.population[way.town]],
      from: latLon(a),
      to: latLon(b),
      roads: way.legs.length,
      ground: Math.round(ground),
      bridgesAndTunnels: Math.round(built),
      unlaid,
      held,
    };
    rows.push(row);
    console.log(
      `${row.village} (${row.people[0]}) to ${row.town} (${row.people[1]}): ${row.ground} m on the ground, ` +
        `${row.bridgesAndTunnels} m of bridges and tunnels, ${row.roads} roads and paths, ${unlaid} not laid; ` +
        `held ${held.length} times, ${stops.length} stops ${JSON.stringify(stops.slice(0, 3))}`,
    );
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `road-walk-${SEED}${previewGiven ? '-given' : ''}.json`),
    JSON.stringify(rows, null, 1),
  );
}, 7_200_000);
