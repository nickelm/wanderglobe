/**
 * Roads nobody keeps up (P-079, WP-3.8b): their coarse way over the land and round its water, the pieces
 * a layer of their own lays, where a piece ends, and how the view takes them.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { KM } from '../src/core/units';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { dressOldWays } from '../src/render/oldWays';
import { alignedPoint, packAlignments } from '../src/world/networks/alignments';
import type { AlignedLink } from '../src/world/networks/link';
import { NETWORK } from '../src/world/networks/link';
import { joinToday } from '../src/world/networks/oldJoins';
import { findOldWays, OLD_WAYS, oldWayPieces, placedPiece } from '../src/world/networks/oldWays';
import type { OldWay, OldWayPiece } from '../src/world/networks/oldWays';

const R = 500 * KM;
const N = 512;
/** Level land, but for a lake across the equator from 10 to 12 degrees east, 6 degrees to each side. */
const D = Math.PI / 180;
const at = (lat: number, lon: number): [number, number, number] => {
  const c = Math.cos(lat * D);
  return [c * Math.sin(lon * D), Math.sin(lat * D), c * Math.cos(lon * D)];
};
const degrees = (d: Readonly<Vec3d>) => [Math.asin(d.y) / D, Math.atan2(d.x, d.z) / D] as const;
const inLake = (d: Readonly<Vec3d>) => {
  const [lat, lon] = degrees(d);
  return Math.abs(lat) < 6 && lon > 10 && lon < 12;
};
const lakeDepth = new Float32Array(6 * N * N);
for (let c = 0; c < lakeDepth.length; c++) {
  const [f, j, i] = [Math.floor(c / (N * N)), Math.floor(c / N) % N, c % N];
  if (inLake(cubeFaceUvToDirection(f as CubeFace, (i + 0.5) / N, (j + 0.5) / N))) lakeDepth[c] = 5;
}
const land = {
  n: N,
  height: new Float32Array(6 * N * N).fill(50),
  discharge: new Float32Array(6 * N * N),
  lakeDepth,
};
/** One settlement of 500 at the far end of the first way. */
const town = at(0, 20);
const graph = {
  settlements: { points: Float64Array.from(town), population: Int32Array.of(500) },
  urban: { offsets: Int32Array.of(0, 0) },
} as unknown as Parameters<typeof oldWayPieces>[2];
const ways: OldWay[] = [
  { from: at(0, 2), to: town, ends: ['ruin', 'never asked'] },
  { from: at(20, 0), to: at(20, 3), ends: [null, null] },
];
const pieces = oldWayPieces(ways, land, graph, R);
const ends = (p: OldWayPiece) => {
  const a = p.task.anchors;
  return [new Vec3d(a[0]!, a[1]!, a[2]!), new Vec3d(a[3]!, a[4]!, a[5]!)] as const;
};

describe('the pieces of an old way', () => {
  it('follow one another from its beginning to its end, each a link of its own', () => {
    expect(pieces.map((p) => p.task.id)).toEqual(pieces.map((_, i) => i));
    for (const w of [0, 1]) {
      const own = pieces.filter((p) => p.way === w);
      expect(own.map((p) => p.piece)).toEqual(own.map((_, i) => i));
      for (let i = 1; i < own.length; i++) expect(ends(own[i]!)[0]).toEqual(ends(own[i - 1]!)[1]);
      expect(own.every((p) => p.task.network === NETWORK.Old && p.task.cls === 'track')).toBe(true);
    }
  });

  it('go round a lake, and stand on dry land', () => {
    const own = pieces.filter((p) => p.way === 0);
    // The way straight on is 18 degrees; round the lake it is longer.
    const long = own.reduce((sum, p) => sum + ends(p)[0].distanceTo(ends(p)[1]) * R, 0);
    expect(long).toBeGreaterThan(1.1 * 18 * D * R);
    for (const p of own) for (const d of ends(p)) expect(inLake(d)).toBe(false);
    for (const p of own)
      expect(ends(p)[0].distanceTo(ends(p)[1]) * R).toBeLessThan(OLD_WAYS.piece * 1.8);
  });

  it('are one where two ways run together, with an anchor where they part', () => {
    // Both begin at one place and go the same way for a while.
    const fork: OldWay[] = [
      { from: at(20, 0), to: at(20, 6), ends: ['ruin', null] },
      { from: at(20, 0), to: at(22, 6), ends: ['ruin', null] },
    ];
    const both = oldWayPieces(fork, land, graph, R);
    const key = (d: Vec3d) => [d.x, d.y, d.z].join();
    const [first, second] = [0, 1].map((w) => both.filter((p) => p.way === w));
    expect(second!.length).toBeGreaterThan(0);
    // The second leaves the first at one of the first's anchors, and no two pieces are the same.
    const start = ends(second![0]!)[0];
    expect(first!.flatMap((p) => ends(p).map(key))).toContain(key(start));
    expect(start.distanceTo(new Vec3d(...at(20, 0))) * R).toBeGreaterThan(4 * KM);
    expect(second!.flatMap((p) => p.ends).filter((e) => e !== null)).toEqual([]);
    const all = both.map((p) => ends(p).map(key).sort().join('|'));
    expect(new Set(all).size).toBe(all.length);
  });

  it('are one road for a way there and a way back', () => {
    const back: OldWay = { from: ways[1]!.to, to: ways[1]!.from, ends: [null, null] };
    expect(oldWayPieces([ways[1]!, back], land, graph, R)).toHaveLength(
      pieces.filter((p) => p.way === 1).length,
    );
  });

  it('come in short steps too', () => {
    const run = findOldWays(ways, land, graph, R);
    let steps = 0;
    for (let step = run.next(); !step.done; step = run.next()) steps++;
    expect(steps).toBeGreaterThan(ways.length);
  });

  it('are none where water parts the two places', () => {
    const sea = { ...land, height: new Float32Array(6 * N * N).fill(-10) };
    expect(oldWayPieces(ways, sea, graph, R)).toEqual([]);
  });
});

describe('the ends of an old way', () => {
  const own = pieces.filter((p) => p.way === 0);
  it('are at the edge of a town of today, which the host is not asked for', () => {
    const last = own.at(-1)!;
    const off = ends(last)[1].distanceTo(new Vec3d(...town)) * R;
    expect(off).toBeGreaterThan(20);
    expect(off).toBeLessThan(1 * KM);
    expect(own.flatMap((p) => p.ends).filter((e) => e !== null)).toEqual(['ruin']);
  });

  it('are where the host has put what stands there, seen from the way', async () => {
    const gate = new Vec3d(...at(0.1, 2.1));
    const asked: [string, Vec3d][] = [];
    const task = await placedPiece(own[0]!, async (key, toward) => {
      asked.push([key, toward.clone()]);
      return gate;
    });
    expect(asked).toEqual([['ruin', ends(own[0]!)[1]]]);
    expect([...task.anchors.slice(0, 3)]).toEqual([gate.x, gate.y, gate.z]);
    expect(task.anchors.slice(3)).toEqual(own[0]!.task.anchors.slice(3));
    // The piece itself is as it was: it may be asked for again.
    expect(ends(own[0]!)[0]).not.toEqual(gate);
  });

  it('are its anchors where it stands nowhere', async () => {
    const task = await placedPiece(own[0]!, () => Promise.resolve(null));
    expect(task.anchors).toEqual(own[0]!.task.anchors);
  });
});

describe('the old ways the view takes', () => {
  it('go to the host piece by piece, and what stands along them to the sites', () => {
    const [a, b] = ends(pieces[1]!);
    const mid = a.clone().add(b).normalize();
    const points = Float64Array.from([a, mid, b].flatMap((d) => [d.x, d.y, d.z]));
    const link = {
      id: 1,
      line: 1,
      network: NETWORK.Old,
      points,
      ground: new Float32Array(3),
      design: new Float32Array(3),
      structure: new Uint8Array(3),
      cls: new Uint8Array(3),
      length: 1000,
      crossings: new Float64Array(0),
    } as unknown as AlignedLink;
    const part = packAlignments([link], R, { ms: 0, tiles: 0 });
    const site = { key: 's' } as never;
    const seen: unknown[] = [];
    const lines = dressOldWays(
      part,
      pieces,
      {
        endAt: () => Promise.resolve(null),
        dress: (piece, line) => {
          expect(piece).toBe(pieces[1]);
          expect(line[0]!.distanceTo(alignedPoint(part, 0, 0))).toBeLessThan(1e-9);
          return {
            line: { points: new Float64Array(0), left: new Float32Array(0) },
            sites: [site],
          };
        },
      },
      (sites) => seen.push(...sites),
    );
    expect(lines).toHaveLength(1);
    expect(seen).toEqual([site]);
  });
});

describe('an old way beside a road of today', () => {
  /** Meters east and north of a place. */
  const o = new Vec3d(...at(10, 30));
  const east = new Vec3d(0, 1, 0).cross(o).normalize();
  const north = o.clone().cross(east);
  const p = (x: number, y: number) =>
    o
      .clone()
      .addScaled(east, x / R)
      .addScaled(north, y / R)
      .normalize();
  const xy = (d: Readonly<Vec3d>) => [d.dot(east) * R, d.dot(north) * R] as const;
  const road = (network: number, line: Vec3d[], structure = 0) =>
    packAlignments(
      [
        {
          id: 0,
          line: 0,
          network,
          points: Float64Array.from(line.flatMap((d) => [d.x * R, d.y * R, d.z * R])),
          ground: new Float32Array(line.length),
          design: new Float32Array(line.length),
          structure: new Uint8Array(line.length).fill(structure),
          cls: new Uint8Array(line.length),
          length: 1000,
          crossings: new Float64Array(0),
        } as unknown as AlignedLink,
      ],
      R,
      { ms: 0, tiles: 0 },
    );
  /** Due east, 25 m north of the old way from 300 to 700 m, and off to the north at both ends. */
  const track = road(NETWORK.Track, [p(0, 400), p(300, 25), p(700, 25), p(1000, 400)]);
  const old = Array.from({ length: 11 }, (_, i) => p(i * 100, 0));

  it('bends onto it, is gone along it, and bends off again', () => {
    const way = joinToday(old, [track], R)!;
    const places = way.points.map(xy);
    const along = places.filter(([x]) => x > 320 && x < 680);
    for (const [, y] of along) expect(y).toBeCloseTo(25, 1);
    way.gone.forEach((g, i) => {
      const [x] = places[i]!;
      if (x > 320 && x < 680) expect(g).toBe(true);
      if (x < 250 || x > 750) expect(g).toBe(false);
    });
    // It keeps to itself farther off, and nowhere turns by more than 45 degrees.
    for (const [x, y] of places) if (x < 180 || x > 820) expect(Math.abs(y)).toBeLessThan(0.1);
    for (let i = 1; i < places.length; i++) {
      const [dx, dy] = [places[i]![0] - places[i - 1]![0], places[i]![1] - places[i - 1]![1]];
      expect(dx).toBeGreaterThan(0);
      expect(Math.abs(dy)).toBeLessThan(dx);
    }
    // The first and the last place of what is left lie on the road.
    const first = way.gone.indexOf(true);
    expect(places[first - 1]![1]).toBeGreaterThan(20);
  });

  it('keeps its own line over a road that crosses it, by a bridge, a footpath, or far off', () => {
    const across = road(NETWORK.Road, [p(500, -400), p(500, 400)]);
    const line = [p(0, 25), p(1000, 25)];
    expect(joinToday(old, [across], R)).toBeNull();
    expect(joinToday(old, [road(NETWORK.Road, line, 3)], R)).toBeNull();
    expect(joinToday(old, [road(NETWORK.Path, line)], R)).toBeNull();
    expect(joinToday(old, [road(NETWORK.Road, [p(0, 90), p(1000, 90)])], R)).toBeNull();
    expect(joinToday(old, [], R)).toBeNull();
  });

  it('leads the last of the way to what stands at its end', () => {
    const line = road(NETWORK.Road, [p(-100, 25), p(1100, 25)]);
    const open = joinToday(old, [line], R)!;
    expect(open.gone.every(Boolean)).toBe(true);
    const way = joinToday(old, [line], R, [false, true])!;
    expect(way.gone[0]).toBe(true);
    expect(way.gone.at(-1)).toBe(false);
    expect(xy(way.points.at(-1)!)[1]).toBeCloseTo(0, 1);
  });

  it('leaves nothing of the host’s line there', () => {
    const part = road(NETWORK.Old, old);
    const points = Float64Array.from(
      [p(50, 0), p(500, 25), p(950, 0)].flatMap((d) => [d.x, d.y, d.z]),
    );
    const host = {
      endAt: () => Promise.resolve(null),
      dress: () => ({ line: { points, left: Float32Array.of(1, 0.8, 0.5) } }),
    };
    const piece = { ...pieces[0]!, ends: [null, null] as const };
    const [line] = dressOldWays(part, [piece], host, () => {}, [track]);
    expect([...line!.left]).toEqual([1, 0, 0.5]);
  });
});
