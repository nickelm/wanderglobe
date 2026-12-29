/**
 * Settlements founded ashore (WP-2.202, P-068): who moves out of the water, who stands on piles,
 * which ports go to their shore, and what of the graph goes with them. On made-up coasts.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileSampleDirection, TILE_TEXELS } from '../src/core/tiles';
import { SETTLEMENT_PILES, SETTLEMENT_PORT, URBAN_VERTICES } from '../src/world/graph/graph';
import type { SettlementList } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import { ASHORE, Ashore } from '../src/world/settlements/ashore';
import type { AshoreReport, AshoreWorld } from '../src/world/settlements/ashore';
import { movedOn, putAshore } from '../src/world/settlements/ashoreGraph';
import type { AshoreGraph } from '../src/world/settlements/ashoreGraph';
import { TILE_PART } from '../src/world/gpu/tilePart';
import { tileSettlements } from '../src/world/gpu/tileSynth';
import { SettlementFrame } from '../src/world/settlements/frame';

const R = 500_000;
const N = 512;
/** The middle of face +Z's plane, near a face's center so that all of it lies on one. */
const frame = new SettlementFrame([0.02, 0.03, Math.sqrt(1 - 0.0013)], R);
type Ground = (x: number, y: number) => number;

/** A world whose ground is `h` m over the sea on the plane about `frame`. */
function world(h: Ground, more: Partial<AshoreWorld> = {}): AshoreWorld {
  const height = new Float32Array(6 * N * N).fill(50);
  for (let face = 0; face < 6; face++)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const d = cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / N, (j + 0.5) / N);
        if (d.x * frame.cx + d.y * frame.cy + d.z * frame.cz < 0.995) continue;
        height[(face * N + j) * N + i] = h(...frame.toPlane(d.x, d.y, d.z));
      }
  return {
    radius: R,
    n: N,
    height,
    lakeDepth: new Float32Array(6 * N * N),
    rivers: {
      count: 0,
      offsets: new Uint32Array(1),
      points: new Float64Array(0),
      width: new Float32Array(0),
    },
    tidalRange: () => 1,
    landmass: () => 0,
    parts: (keys) =>
      Promise.resolve(
        keys.map((key) => ({
          key,
          over: Float32Array.from({ length: TILE_PART.samples ** 2 }, (_, q) => {
            const step = TILE_TEXELS / TILE_PART.texels;
            const d = tileSampleDirection(
              key,
              step * (q % TILE_PART.samples),
              step * Math.floor(q / TILE_PART.samples),
            );
            return h(...frame.toPlane(d.x, d.y, d.z));
          }),
        })),
      ),
    ...more,
  };
}

type Who = [x: number, y: number, people: number, flags?: number];

function list(who: readonly Who[]): SettlementList {
  return {
    cells: Int32Array.from(who, (_, i) => i),
    points: Float64Array.from(who.flatMap(([x, y]) => frame.toSphere(x, y))),
    population: Float64Array.from(who, (w) => w[2]),
    node: Int32Array.from(who, () => 0),
    flags: Uint8Array.from(who, (w) => w[3] ?? 0),
    names: who.map((_, i) => `Place ${i}`),
  } as unknown as SettlementList;
}

const find = (w: AshoreWorld, who: readonly Who[]): Promise<AshoreReport> =>
  new Ashore(w).find(list(who));
const spot = (to: readonly [number, number, number]): [number, number] => frame.toPlane(...to);

/** Land to the north, rising gently; a sea to the south, soon deep. */
const coast: Ground = (_, y) => (y > 0 ? 1 + 0.012 * y : 0.04 * y);
/** A lagoon 2 m deep, 3 km across, with land all round it. */
const lagoon: Ground = (x, y) => {
  const d = Math.hypot(x, y) - 1500;
  return d > 0 ? 0.5 + 0.012 * d : Math.max(-2, 0.02 * d);
};

describe('settlements in the water', () => {
  it('leaves those on dry land where they are', async () => {
    const r = await find(world(coast), [
      [0, 900, 3000],
      [2500, 800, 400],
      [-2500, 700, 60],
    ]);
    expect(r.asked).toBe(3);
    expect(r.moves).toEqual([]);
    expect(r.stuck).toEqual([]);
  });

  it('moves one in deep water to the nearest dry land, clear of the others', async () => {
    const who: Who[] = [
      [0, 900, 3000],
      [0, -1500, 1500],
      [300, -1400, 80],
    ];
    const r = await find(world(coast), who);
    expect(r.moves.map((m) => [m.settlement, m.kind])).toEqual([
      [1, 'land'],
      [2, 'land'],
    ]);
    const at = who.map(([x, y]) => [x, y]);
    for (const m of r.moves) at[m.settlement] = spot(m.to);
    for (const m of r.moves) {
      const [x, y] = spot(m.to);
      expect(coast(x, y)).toBeGreaterThan(ASHORE.land.over);
      expect(m.distance).toBeLessThan(4000);
      expect(Math.hypot(x - who[m.settlement]![0], y - who[m.settlement]![1])).toBeCloseTo(
        m.distance,
        -1,
      );
    }
    for (const [i, j] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const)
      expect(Math.hypot(at[i]![0]! - at[j]![0]!, at[i]![1]! - at[j]![1]!)).toBeGreaterThan(
        builtUpRadius(who[i]![2]) + builtUpRadius(who[j]![2]) + ASHORE.apart - 10,
      );
  });

  it('keeps to its own land, and off a cliff', async () => {
    // Nearer land to the south is another's; the north rises from a cliff with a shelf farther on.
    const h: Ground = (_, y) =>
      y < -1200 ? 1 - 0.012 * (y + 1200) : y < 1500 ? -15 : y < 2300 ? 0.6 * (y - 1500) : 480;
    const w = world(h, {
      landmass: (d) => (frame.toPlane(d.x, d.y, d.z)[1] < -1200 ? 1 : 0),
    });
    const r = await find(w, [[0, 0, 200]]);
    expect(r.moves).toHaveLength(1);
    expect(spot(r.moves[0]!.to)[1]).toBeGreaterThan(2300);
  });

  it('says so where there is no land to go to', async () => {
    const r = await find(
      world(() => -30),
      [[0, 0, 200]],
    );
    expect(r.moves).toEqual([]);
    expect(r.stuck).toEqual([0]);
  });

  it('is the same each time', async () => {
    const who: Who[] = [
      [0, -1500, 1500],
      [900, -1200, 700],
      [-700, -1000, 90],
    ];
    expect(await find(world(coast), who)).toEqual(await find(world(coast), who));
  });
});

describe('villages on piles', () => {
  it('stand in calm shallow water, with a way to the shore', async () => {
    const r = await find(world(lagoon), [[0, 1050, 350]]);
    expect(r.moves).toHaveLength(1);
    const [m] = r.moves;
    expect(m!.kind).toBe('piles');
    expect(m!.distance).toBe(0);
    // Its road ends on the shore straight behind it, a few steps inland.
    const [x, y] = spot(m!.foot!);
    expect(Math.abs(x)).toBeLessThan(60);
    expect(y).toBeGreaterThan(1500);
    expect(y).toBeLessThan(1530);
  });

  it('move over the same shallows where the shore is too far, no farther than they must', async () => {
    const r = await find(world(lagoon), [[0, 500, 350]]);
    const [m] = r.moves;
    expect(m!.kind).toBe('piles');
    expect(m!.distance).toBeGreaterThan(300);
    expect(m!.distance).toBeLessThan(700);
  });

  it('have their walkway from the land their road comes by, not from an island', async () => {
    const isle: Ground = (x, y) =>
      Math.max(lagoon(x, y), Math.min(4, 0.02 * (220 - Math.hypot(x, y - 500))));
    const who: Who[] = [[0, 1050, 350]];
    const feet = async (from?: [number, number]): Promise<number> => {
      const r = await new Ashore(world(isle)).find(
        list(who),
        undefined,
        from && (() => [frame.toSphere(...from)]),
      );
      expect(r.moves.map((m) => [m.kind, m.distance])).toEqual([['piles', 0]]);
      return spot(r.moves[0]!.foot!)[1];
    };
    expect(await feet()).toBeLessThan(770);
    expect(await feet([200, 4000])).toBeGreaterThan(1500);
    expect(await feet([0, 600])).toBeLessThan(770);
  });

  it('stand clear of the land a great river will build', async () => {
    const [cx, cy, cz] = frame.toSphere(0, 1500);
    const w = world(lagoon, { deltas: Float64Array.from([cx, cy, cz, 900]) });
    const [m] = (await find(w, [[0, 1050, 350]])).moves;
    expect(m!.kind).toBe('piles');
    const [x, y] = spot(m!.to);
    expect(Math.hypot(x, y - 1500)).toBeGreaterThan(900);
  });

  it('are looked for on the ground as it is once they hold no shore', async () => {
    // Its own hold shoals a hole 12 m deep in the lagoon; the water under a village is that deep.
    const hole: Ground = (x, y) => (Math.hypot(x, y - 1050) < 260 ? -12 : lagoon(x, y));
    const held = world(lagoon).parts;
    const bare = world(hole).parts;
    const asked: number[][] = [];
    const w = world(lagoon, {
      parts: (keys, afloat) => {
        if (!afloat) return held(keys);
        asked.push([...afloat]);
        return bare(keys);
      },
    });
    const [m] = (await find(w, [[0, 1050, 350]])).moves;
    expect(m!.kind).toBe('piles');
    expect(m!.distance).toBeGreaterThan(260);
    expect(new Set(asked.flat())).toEqual(new Set([0]));
  });

  it('are no towns, and none in deep water, in open water or under a wide tide', async () => {
    const kind = async (w: AshoreWorld, people: number) =>
      (await find(w, [[0, 1050, people]])).moves[0]?.kind;
    expect(await kind(world(lagoon), 1200)).toBe('land');
    expect(
      await kind(
        world((x, y) => (lagoon(x, y) > 0 ? lagoon(x, y) : -7)),
        350,
      ),
    ).toBe('land');
    expect(await kind(world(lagoon, { tidalRange: () => 2.4 }), 350)).toBe('land');
    const open: Ground = (_, y) => (y > 1500 ? 0.5 + 0.012 * (y - 1500) : -2);
    expect(await kind(world(open), 350)).toBe('land');
  });
});

describe('ports', () => {
  const people = 2500;
  const r0 = builtUpRadius(people);

  it('are founded at their water, which a harbor reaches', async () => {
    const r = await find(world(coast), [[0, 2600, people, SETTLEMENT_PORT]]);
    expect(r.moves.map((m) => m.kind)).toEqual(['port']);
    const [, y] = spot(r.moves[0]!.to);
    expect(y).toBeGreaterThan(0.2 * r0);
    expect(y).toBeLessThan(ASHORE.port.to * r0 + 2 * ASHORE.step);
  });

  it('stay where they have it, and by a river that carries boats', async () => {
    expect((await find(world(coast), [[0, 0.5 * r0, people, SETTLEMENT_PORT]])).moves).toEqual([]);
    const river = world(coast, {
      rivers: {
        count: 1,
        offsets: Uint32Array.from([0, 2]),
        points: Float64Array.from([...frame.toSphere(200, 5000), ...frame.toSphere(200, 0)]),
        width: Float32Array.from([60, 60]),
      },
    });
    expect((await find(river, [[0, 2600, people, SETTLEMENT_PORT]])).moves).toEqual([]);
  });

  it('keep clear of the land a great river will build', async () => {
    const [cx, cy, cz] = frame.toSphere(0, 0);
    const delta = world(coast, { deltas: Float64Array.from([cx, cy, cz, 1800]) });
    const r = await find(delta, [[0, 2600, people, SETTLEMENT_PORT]]);
    expect(r.moves.map((m) => m.kind)).toEqual(['port']);
    // Its water, straight south of it, lies outside the delta now.
    const [x, y] = spot(r.moves[0]!.to);
    expect(Math.hypot(x, y)).toBeGreaterThan(1500);
    expect(y).toBeLessThan(ASHORE.port.to * r0 + 2 * ASHORE.step);
  });

  it('stay on dry ground where no shore in reach can take a harbor', async () => {
    const flats: Ground = (_, y) => (y > 0 ? 1 + 0.012 * y : Math.max(-0.3, 0.04 * y));
    const r = await find(world(flats), [[0, 2600, people, SETTLEMENT_PORT]]);
    expect(r.moves).toEqual([]);
    expect(r.stuck).toEqual([0]);
    // One in the water leaves it all the same.
    const wet = await find(world(flats), [[0, -1500, people, SETTLEMENT_PORT]]);
    expect(wet.moves.map((m) => m.kind)).toEqual(['port']);
    expect(spot(wet.moves[0]!.to)[1]).toBeGreaterThan(0);
  });

  it('are looked at where a corner of the window lies on a sliver of a part', async () => {
    // The net that names the parts misses that sliver, and the first point read lies on it: seed 7
    // could not be built.
    const over = new Float32Array(TILE_PART.samples ** 2).fill(50);
    const flat = world(() => 50, {
      parts: (keys) => Promise.resolve(keys.map((key) => ({ key, over }))),
    });
    const who = list([[0, 0, 900, SETTLEMENT_PORT]]);
    who.points.set([0.48190589390416405, 0.743524822429568, 0.4636135760000002]);
    const r = await new Ashore(flat).find(who);
    expect(r.asked).toBe(1);
    expect(r.moves).toEqual([]);
  });

  it('that are none stay inland', async () => {
    expect((await find(world(coast), [[0, 2600, people]])).moves).toEqual([]);
  });
});

describe('the graph afterwards', () => {
  it('counts the way of a port that moved twice from where it began', async () => {
    const from = list([[0, 1500, 2500, SETTLEMENT_PORT]]);
    const first = (await find(world(coast), [[0, 1500, 2500, SETTLEMENT_PORT]])).moves;
    expect(first).toHaveLength(1);
    const to = frame.toSphere(900, 500);
    const [m] = movedOn(first, [{ ...first[0]!, to, distance: 5 }], from, R);
    expect(m!.to).toEqual(to);
    expect(m!.distance).toBeCloseTo(Math.hypot(900, 1000), 0);
    expect(movedOn(first, [], from, R)).toEqual(first);
  });

  it('looks at none but those asked for', async () => {
    const who = list([
      [0, -1500, 350],
      [2500, -1500, 300],
    ]);
    const r = await new Ashore(world(coast)).find(who, new Set([1]));
    expect(r.moves.map((m) => m.settlement)).toEqual([1]);
  });

  it('tells the tile kernel which villages hold no shore', () => {
    const s = list([
      [0, 0, 350],
      [0, 3000, 40, SETTLEMENT_PILES],
    ]);
    expect(tileSettlements(s).map((t) => t.piles)).toEqual([undefined, true]);
  });

  const at = (x: number, y: number) => frame.toSphere(x, y);
  const net = (points: number[]) => ({
    count: 1,
    offsets: Uint32Array.from([0, points.length / 3]),
    points: Float64Array.from(points),
    cells: Int32Array.from({ length: points.length / 3 }, (_, k) => 10 + k),
    roadClass: Uint8Array.from([1]),
  });
  const graph = (): AshoreGraph => {
    const settlements = list([
      [0, 0, 1500],
      [8000, 0, 700],
      [0, 8000, 60],
    ]);
    const polygon = (x: number, y: number): number[] =>
      Array.from({ length: URBAN_VERTICES }, (_, k) => {
        const a = (2 * Math.PI * k) / URBAN_VERTICES;
        return at(x + 300 * Math.cos(a), y + 300 * Math.sin(a));
      }).flat();
    return {
      settlements,
      radius: R,
      roads: net([...at(0, 0), ...at(4000, 300), ...at(8000, 0)]),
      tracks: net([...at(0, 0), ...at(0, 8000)]),
      paths: net([...at(8000, 0), ...at(8000, 5000)]),
      nodes: [{ ports: { points: Float64Array.from(at(0, 0)) } }],
      lanes: [{ points: Float64Array.from([...at(0, 0), ...at(-9000, 0)]) }],
      urban: {
        points: Float64Array.from([...polygon(0, 0), ...polygon(8000, 0)]),
        area: Float64Array.from([1, 1]),
      },
    } as unknown as AshoreGraph;
  };
  const base = { distance: 0, depth: 3, wet: 1, lake: false };

  it('carries the ways, the port and the routes along with a settlement that moved', () => {
    const g = graph();
    const old = graph();
    const to = at(0, 2000);
    putAshore(g, [{ ...base, settlement: 0, kind: 'land', to, distance: 2000 }], 7);
    for (const p of [g.roads, g.tracks, g.nodes[0]!.ports, g.lanes[0]!])
      expect(Array.from(p.points.subarray(0, 3))).toEqual(to);
    expect(g.roads.points.subarray(3)).toEqual(old.roads.points.subarray(3));
    expect(g.paths).toEqual(old.paths);
    expect(g.settlements.points.subarray(3)).toEqual(old.settlements.points.subarray(3));
    expect(g.settlements.flags).toEqual(old.settlements.flags);
    // Its built-up ground lies round the new place; the other's is untouched.
    const own = 3 * URBAN_VERTICES;
    for (let k = 0; k < own; k += 3) {
      const [x, y] = frame.toPlane(
        ...(Array.from(g.urban.points.subarray(k, k + 3)) as [number, number, number]),
      );
      expect(Math.hypot(x, y - 2000)).toBeLessThan(2500);
    }
    expect(g.urban.points.subarray(own)).toEqual(old.urban.points.subarray(own));
  });

  it('ends the ways to a village on piles on its shore', () => {
    const g = graph();
    const foot = at(7600, 0);
    putAshore(g, [{ ...base, settlement: 1, kind: 'piles', to: at(8000, 0), foot }], 7);
    expect(g.settlements.flags[1]! & SETTLEMENT_PILES).toBe(SETTLEMENT_PILES);
    expect(g.settlements.points).toEqual(graph().settlements.points);
    expect(Array.from(g.roads.points.subarray(6))).toEqual(foot);
    expect(Array.from(g.paths.points.subarray(0, 3))).toEqual(foot);
    expect(g.urban).toEqual(graph().urban);
  });
});
