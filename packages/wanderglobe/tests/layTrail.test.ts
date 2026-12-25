/** The search that lays a trail up a mountain, on made ground (WP-2.124). */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { TILE_BORDER, TILE_STRIDE, tileSampleUv } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import type { WorldGraph } from '../src/world/graph/graph';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint, packAlignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { SettlementFrame } from '../src/world/settlements/frame';
import { layPeakTrails, PATH_LIMITS, WalkCancelled, walkInline } from '../src/world/walk';
import type { LaidTrail, WalkGround, WalkHost } from '../src/world/walk';
import { fillPatch } from '../src/world/walk/fill';
import type { WalkJob, WalkRunner } from '../src/world/walk/jobs';
import { LAY, layTrail } from '../src/world/walk/lay';
import type { Laid, LayAsk } from '../src/world/walk/lay';
import { LayGround, PASS } from '../src/world/walk/layGround';
import type { BadPlace } from '../src/world/walk/layGround';
import { checkLine, finishLine, sharpTurns, storedPoints } from '../src/world/walk/layLine';
import { refineWay } from '../src/world/walk/refine';
import { cellWay } from '../src/world/walk/way';
import { nodeWalkWorkers } from '../tools/walkWorkers';

const R = 500_000;
const CENTER = new Vec3d(0.3, 0.4, 0.87).normalize();
const frame = new SettlementFrame([CENTER.x, CENTER.y, CENTER.z], R);
const at = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
const noise = new Noise3(rng('lay', 'peak-trails'));
type Fn<T> = (x: number, y: number) => T;

/** A ground over the plane round the center: x east, y north (m). */
const made = (
  h: Fn<number>,
  more: { water?: Fn<number | null>; soil?: Fn<boolean> } = {},
): WalkGround => {
  const plane = (d: Readonly<Vec3d>) => frame.toPlane(d.x, d.y, d.z);
  return {
    height: (d) => h(...plane(d)),
    waterLevel: (d) => more.water?.(...plane(d)) ?? null,
    soil: (d) => more.soil?.(...plane(d)) ?? true,
  };
};
const worldOf = (g: WalkGround) => ({
  ground: g,
  bare: { height: (d: Readonly<Vec3d>) => g.height(d)! },
  radius: R,
  noise,
});
const lay = (
  g: WalkGround,
  from: [number, number],
  to: [number, number],
  more: Partial<LayAsk> = {},
): Laid =>
  layTrail(worldOf(g), {
    center: [frame.cx, frame.cy, frame.cz],
    box: [-1500, -1500, 1500, 1500],
    from,
    to,
    rails: new Float32Array(0),
    shut: new Float32Array(0),
    ...more,
  });
/** A line's points in the plane. */
const placesOf = (l: Pick<Laid, 'points'>): [number, number][] =>
  Array.from({ length: l.points.length / 3 }, (_, i) =>
    frame.toPlane(l.points[i * 3]!, l.points[i * 3 + 1]!, l.points[i * 3 + 2]!),
  );
/** Places every `step` m along a line, each with the way it runs there. */
const along = (l: Pick<Laid, 'points'>, step = 0.25) => {
  const P = placesOf(l);
  const out: { x: number; y: number; run: number }[] = [];
  for (let i = 1; i < P.length; i++) {
    const [a, b] = [P[i - 1]!, P[i]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.ceil(length / step);
    for (let k = 1; k <= n; k++)
      out.push({
        x: a[0] + ((b[0] - a[0]) * k) / n,
        y: a[1] + ((b[1] - a[1]) * k) / n,
        run: length / n,
      });
  }
  return out;
};
/** The steepest rise or fall of the ground under a line, over 2 m. */
const steepest = (l: Pick<Laid, 'points'>, h: Fn<number>): number => {
  const p = along(l, 2);
  let most = 0;
  for (let i = 1; i < p.length; i++)
    most = Math.max(
      most,
      Math.abs(h(p[i]!.x, p[i]!.y) - h(p[i - 1]!.x, p[i - 1]!.y)) / Math.max(1, p[i]!.run),
    );
  return most;
};
const hairpins = (l: Laid): number => {
  // Turns over 90° between places 30 m before and after: a turn is a few meters round.
  const p = along(l, 1);
  let n = 0;
  for (let i = 30; i + 30 < p.length; i++) {
    const [a, b, c] = [p[i - 30]!, p[i]!, p[i + 30]!];
    if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) >= 0) continue;
    n++;
    i += 60;
  }
  return n;
};

/** The most a line turns within so many meters of its length (rad). */
const turnWithin = (P: readonly (readonly [number, number])[], reach: number): number => {
  let most = 0;
  for (let i = 1; i < P.length - 1; i++) {
    let [turn, run] = [0, 0];
    for (let j = i; j < P.length - 1 && run <= reach; j++) {
      const [a, b, c] = [P[j - 1]!, P[j]!, P[j + 1]!];
      const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
      turn += Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      most = Math.max(most, Math.abs(turn));
      run += Math.hypot(vx, vy);
    }
  }
  return most;
};

/** A wall 5 m thick across the way, between two columns of the lattice, with a gap from y0 to y1. */
const wall =
  (y0 = 1, y1 = 0): Fn<number> =>
  (x, y) =>
    100 + (x > 1.5 && x < 6.5 && !(y > y0 && y < y1) ? 30 : 0);
const crosses = (l: Laid): number[] =>
  along(l)
    .filter((p) => p.x > 1.5 && p.x < 6.5)
    .map((p) => p.y);

afterEach(() => vi.restoreAllMocks());

describe('a laid trail', () => {
  it('climbs a cone of 35° in hairpins, no steeper than 0.70', () => {
    const h: Fn<number> = (x, y) => 2000 - Math.sqrt(x * x + y * y + 400) * 0.7002;
    const got = lay(made(h), [-900, 0], [0, 0]);
    expect(got.found).toBe(true);
    expect(got.fails).toEqual([]);
    expect(got.under).toBeLessThan(5);
    expect(got.short).toBeLessThanOrEqual(LAY.endWithin);
    expect(steepest(got, h)).toBeLessThanOrEqual(0.701);
    expect(hairpins(got)).toBeGreaterThanOrEqual(2);
    // Mostly at a goat path's grade: longer than the straight way by its own share.
    expect(got.steep / got.length).toBeLessThan(0.1);
    expect(got.length).toBeGreaterThan(1200);
    expect(got.climb).toBeGreaterThan(590);
    // Its own word for its end is the line's.
    const last = placesOf(got).at(-1)!;
    expect(Math.hypot(...last)).toBeCloseTo(got.short, 3);
  });

  it('turns round in its hairpins, on ground steeper than a walker climbs', () => {
    const h: Fn<number> = (x, y) => 2000 - Math.sqrt(x * x + y * y + 400) * 0.9;
    const got = lay(made(h), [-900, 0], [0, 0]);
    expect(got).toMatchObject({ fails: [], sharp: 0 });
    expect(hairpins(got)).toBeGreaterThanOrEqual(2);
    expect(turnWithin(placesOf(got), 3)).toBeLessThan(Math.PI / 2);
  });

  it('takes its corners no steeper than 0.68 where its legs are flatter', () => {
    const h: Fn<number> = (x, y) => 2000 - Math.sqrt(x * x + y * y + 400) * 0.78;
    const got = lay(made(h), [-900, 0], [0, 0]);
    expect(got).toMatchObject({ fails: [], sharp: 0 });
    // Read from point to point: a tip may be shorter than 2 m.
    const P = placesOf(got);
    for (let i = 1; i < P.length; i++) {
      const run = Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]);
      expect(Math.abs(h(...P[i]!) - h(...P[i - 1]!)) / run).toBeLessThan(0.69);
    }
  });

  it('does not jump a wall thinner than a move, and goes through its gap', () => {
    const h = wall(300, 340);
    const got = lay(made(h), [-600, 0], [600, 0]);
    expect(got.found).toBe(true);
    expect(got.fails).toEqual([]);
    const ys = crosses(got);
    expect(ys.length).toBeGreaterThan(0);
    for (const y of ys) expect(y > 300 && y < 340).toBe(true);
    expect(steepest(got, h)).toBeLessThan(0.05);
  });

  it('needs its read of every 2 m for that: by the nodes alone it jumps the wall', () => {
    vi.spyOn(LayGround.prototype, 'passes').mockReturnValue(true);
    const h = wall(300, 340);
    const got = lay(made(h), [-600, 0], [600, 0]);
    expect(got.found).toBe(true);
    expect(crosses(got).some((y) => y < 300)).toBe(true);
    expect(steepest(got, h)).toBeGreaterThan(5);
  });

  it('ends before a closed wall, in a bounded number of reads', () => {
    // All of the ground on this side of it is looked at.
    const got = lay(made(wall()), [-600, 0], [600, 0], { box: [-700, -300, 700, 300] });
    expect(got).toMatchObject({ found: true, by: 'wide', wides: 1, reason: 'slope', fails: [] });
    // As near as the lattice comes.
    expect(placesOf(got).at(-1)![0]).toBeLessThan(1.5);
    expect(placesOf(got).at(-1)![0]).toBeGreaterThan(-20);
    expect(got.tries).toBeLessThanOrEqual(LAY.tries);
    expect(got.reads).toBeLessThan(8_000_000);
    expect(got.end).not.toBeNull();
    expect(got.top).toBeCloseTo(100, 3);
  });

  it('says that its count stopped it where there was more ground to look at', () => {
    const got = lay(made(wall()), [-600, 0], [600, 0]);
    expect(got).toMatchObject({ found: true, by: 'wide', reason: 'effort', fails: [] });
    expect(placesOf(got).at(-1)![0]).toBeLessThan(1.5);
  });

  it('wades 0.9 m and does not enter 1.2 m of water', () => {
    const river: Fn<number | null> = (x, y) =>
      Math.abs(x) < 20 ? (y > 200 && y < 240 ? 100.9 : 101.2) : null;
    const got = lay(
      made(() => 100, { water: river }),
      [-600, 0],
      [600, 0],
    );
    expect(got.found).toBe(true);
    expect(got.fails).toEqual([]);
    for (const p of along(got).filter((p) => Math.abs(p.x) < 19))
      expect(p.y > 200 && p.y < 240).toBe(true);
    const shut = lay(
      made(() => 100, { water: (x) => (Math.abs(x) < 20 ? 102 : null) }),
      [-600, 0],
      [600, 0],
      { box: [-700, -300, 700, 300] },
    );
    expect(shut).toMatchObject({ found: true, reason: 'water', fails: [] });
  });

  it.each([24, 60])('goes over a deep river of %i m by 16 places at most', (wide) => {
    const got = lay(
      made(() => 100, { water: (x) => (Math.abs(x) < wide / 2 ? 101.3 : null) }),
      [-300, 0],
      [300, 0],
      { box: [-500, -300, 500, 300] },
    );
    expect(got.found).toBe(true);
    const end = along(got).at(-1)!.x;
    if (wide === 24) expect(end).toBeGreaterThan(280);
    else expect(end).toBeLessThan(wide / 2);
  });

  it('keeps off a tunnel mouth', () => {
    const flat = made(() => 100);
    const free = lay(flat, [-600, 0], [600, 0]);
    // The mouth stands on the way it would take.
    const mid = along(free).find((p) => p.x > 0)!;
    const kept = lay(flat, [-600, 0], [600, 0], {
      shut: Float32Array.of(mid.x, mid.y, LAY.mouthOff),
    });
    expect(kept.found).toBe(true);
    expect(kept.fails).toEqual([]);
    const least = Math.min(...along(kept).map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
    expect(least).toBeGreaterThan(LAY.mouthOff - 0.1);
  });

  it('takes to a path that runs its way', () => {
    const rail = Float32Array.of(-400, 40, 400, 40, NaN, NaN);
    const got = lay(
      made(() => 100),
      [-600, 0],
      [600, 0],
      { rails: rail },
    );
    const on = along(got).filter((p) => p.x > -200 && p.x < 200);
    expect(on.length).toBeGreaterThan(100);
    for (const p of on) expect(Math.abs(p.y - 40)).toBeLessThan(0.1);
  });

  it('is a footpath on soil and a goat path on rock and steep ground', () => {
    const soil = lay(
      made(() => 100, { soil: (x) => x < 0 }),
      [-600, 0],
      [600, 0],
    );
    const P = placesOf(soil);
    P.slice(0, -1).forEach(([x], i) => {
      if (Math.abs(x) > LAY.lattice * 4) expect(soil.soft[i]).toBe(x < 0 ? 1 : 0);
    });
    // One change of class, where the soil ends.
    const runs = soil.soft.filter((c, i) => i > 0 && c !== soil.soft[i - 1]).length;
    expect(runs).toBe(1);
    const steep = lay(
      made((x, y) => 2000 - Math.hypot(x, y) * 0.7),
      [-900, 0],
      [0, 0],
    );
    expect(steep.soft.every((c) => c === 0)).toBe(true);
  });

  it('holds on rough ground at every 2 m, and gives the same bytes twice', () => {
    const n = new Noise3(rng('rough', 'ground'));
    const h: Fn<number> = (x, y) =>
      900 -
      0.35 * Math.hypot(x, y) +
      90 * n.noise(x / 400, y / 400, 0) +
      16 * n.noise(x / 60, y / 60, 3) +
      3 * n.noise(x / 14, y / 14, 7);
    const got = lay(made(h), [-1300, 200], [0, 0]);
    expect(got.found).toBe(true);
    expect(got.fails).toEqual([]);
    // Read here by other means than the search's own.
    expect(steepest(got, h)).toBeLessThanOrEqual(PATH_LIMITS.climb + 1e-3);
    expect(lay(made(h), [-1300, 200], [0, 0])).toEqual(got);
  });
});

describe('a way found elsewhere', () => {
  /** A bank 12 m high across the way, with a ramp by it from y 60 to 160. */
  const bank: Fn<number> = (x, y) => {
    const ramp = y > 60 && y < 160;
    const run = ramp ? 60 : 10;
    return 100 + 12 * Math.min(1, Math.max(0, x / run));
  };
  const way = Float64Array.from({ length: 101 * 2 }, (_, i) =>
    i % 2 === 0 ? -500 + 10 * (i / 2) : 0,
  );

  it('is laid anew where it does not pass, and only there', () => {
    const got = lay(made(bank), [-500, 0], [500, 0], { way });
    expect(got.found).toBe(true);
    expect(got.fails).toEqual([]);
    for (const p of along(got)) {
      // Low on the ramp it may be stepped onto from the side.
      if (p.x > 4 && p.x < 9) expect(p.y > 58 && p.y < 162).toBe(true);
      if (Math.abs(p.x) > 300) expect(Math.abs(p.y)).toBeLessThan(1);
    }
  });

  it('is kept, its places that fail named, where there is no other', () => {
    const got = lay(made(wall()), [-500, 0], [500, 0], { way, box: [-700, -200, 700, 200] });
    expect(got.found).toBe(true);
    expect(got.fails.length).toBeGreaterThan(0);
    for (const f of got.fails) {
      const [x] = frame.toPlane(...f.at);
      expect(x > 0 && x < 8).toBe(true);
      expect(f.value).toBeGreaterThan(PATH_LIMITS.climb);
    }
  });
});

describe('the line of a way', () => {
  it('rounds a corner on gentle ground', () => {
    const ground = new LayGround(
      made((x, y) => 100 + 0.2 * x + 0.1 * y),
      frame,
      noise,
    );
    // 80°, not sharp: the easing of sharp turns leaves it alone.
    const turn = (80 * Math.PI) / 180;
    const end: [number, number] = [60 * Math.cos(turn), 60 * Math.sin(turn)];
    const got = finishLine([[-60, 0], [0, 0], end], ground);
    expect(got.bad).toEqual([]);
    expect(turnWithin(placesOf(got), 3)).toBeLessThan(turn / 2);
  });

  it('eases a turn back, and counts one that no wider one passes for', () => {
    const way: [number, number][] = [
      [-60, 0],
      [0, 0],
      [-55, 20],
    ];
    const flat = new LayGround(
      made(() => 100),
      frame,
      noise,
    );
    expect(finishLine(way, flat)).toMatchObject({ bad: [], sharp: 0 });
    // The same turn in a trench 2 m wide.
    const off = (x: number, y: number, [bx, by]: readonly [number, number]) => {
      const t = Math.min(1, Math.max(0, (x * bx + y * by) / (bx * bx + by * by)));
      return Math.hypot(x - bx * t, y - by * t);
    };
    const trench: Fn<number> = (x, y) =>
      Math.min(off(x, y, way[0]!), off(x, y, way[2]!)) < 1 ? 100 : 130;
    const got = finishLine(way, new LayGround(made(trench), frame, noise));
    expect(got).toMatchObject({ bad: [], sharp: 1 });
    expect(sharpTurns(way)).toEqual([[1, 1]]);
  });

  it('keeps a point that thinning leaves out where the chord meets a wall', () => {
    // The way passes the wall's end by 0.8 m; thinned to 1 m it would go straight through it.
    const h: Fn<number> = (x, y) => 100 + (Math.abs(x) < 0.3 && y < 0.1 ? 30 : 0);
    const got = finishLine(
      [
        [-30, 0],
        [0, 0.9],
        [30, 0],
      ],
      new LayGround(made(h), frame, noise),
    );
    expect(got.bad).toEqual([]);
    for (const { x, y } of along(got)) if (Math.abs(x) < 0.3) expect(y).toBeGreaterThan(0.6);
  });
});

/** An aligned link through some places, on the ground but where `structure` says otherwise. */
const linkOf = (dirs: Vec3d[], structure = new Uint8Array(dirs.length)): AlignedLink => {
  const n = dirs.length;
  return {
    id: 0,
    network: NETWORK.Path,
    line: 0,
    points: Float64Array.from(dirs.flatMap((d) => [d.x, d.y, d.z])),
    design: new Float32Array(n),
    ground: new Float32Array(n),
    structure,
    cls: new Uint8Array(n),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: 0,
    crossings: new Float64Array(0),
  };
};

describe('the read of a line', () => {
  it('names the places that fail, and why', () => {
    const g = made(wall(), { water: (x) => (x > 100 && x < 110 ? 102 : null) });
    const ground = new LayGround(g, frame, noise);
    const line = [-20, 20, 90, 120].flatMap((x) => {
      const d = at(x, 0);
      return [d.x, d.y, d.z];
    });
    const { bad, segments } = checkLine(line, ground);
    expect(segments).toEqual([0, 2]);
    // Beside the wall its foot is too steep to stand on.
    expect(new Set(bad.map((b) => b.why))).toEqual(new Set(['stand', 'climb', 'water']));
    for (const b of bad)
      expect(b.why === 'water' ? b.x > 100 && b.x < 110 : b.x > 0 && b.x < 8).toBe(true);
    expect(ground.passes(-20, 0, 0, 0, PASS)).toBe(true);
    expect(ground.passes(-20, 0, 20, 0, PASS)).toBe(false);
  });

  it('sees a step between two of its places, as a body meets it', () => {
    // 0.6 m up within half a meter, on a slope whose places 2 m apart rise by 0.6 of their run.
    const step = made((x) => 100 + 0.3 * x + 0.6 * Math.min(1, Math.max(0, (x - 0.6) / 0.5)));
    const ground = new LayGround(step, frame, noise);
    expect(ground.passes(-4, 0, 0, 0, PASS)).toBe(true);
    expect(ground.passes(0, 0, 2, 0, PASS)).toBe(false);
    const bad: BadPlace[] = [];
    ground.passes(0, 0, 2, 0, PATH_LIMITS, bad);
    expect(bad.map((b) => b.why)).toEqual(['climb']);
    expect(bad[0]!.value).toBeGreaterThan(1);
  });

  it('answers for a way whatever was read before', () => {
    // A bump between two places of one height, the first of them on a slope.
    const h: Fn<number> = (x) =>
      100 + (x < 0.8 ? 0.3 * Math.min(x, 0.5) : Math.max(0, 0.75 - Math.max(0, x - 1.1)));
    const fresh = () => new LayGround(made(h), frame, noise);
    const read = fresh();
    read.passes(-4, 0, 0, 0, PASS);
    expect(Math.abs(h(2, 0) - h(0, 0))).toBeLessThan(0.1);
    expect(read.passes(0, 0, 2, 0, PASS)).toBe(false);
    expect(fresh().passes(0, 0, 2, 0, PASS)).toBe(false);
  });

  it('finds a lip narrower than its steps, wherever between them it stands', () => {
    for (let q = 0; q < 20; q++) {
      const from = 3.1 + 0.1 * q;
      const h: Fn<number> = (x) => 100 + (x > from && x < from + 0.25 ? 0.6 : 0);
      const drawn = new LayGround(made(h), frame, noise, { drawn: true });
      expect(drawn.passes(0, 0, 8, 0, PASS)).toBe(false);
    }
  });

  it('reads the line as the alignment record gives it back', () => {
    const dirs = Array.from({ length: 40 }, (_, i) => at(i * 173.3, i * i * 7.1));
    const link = linkOf(dirs);
    const flat = link.points;
    const al = packAlignments([link], R, { ms: 0, tiles: 0 });
    const back = dirs.flatMap((_, i) => {
      const d = alignedPoint(al, 0, i);
      return [d.x, d.y, d.z];
    });
    expect([...storedPoints(flat, R)]).toEqual(back);
  });
});

/** A graph with nothing but the pairs: from a place of the plane to a peak. */
const graphOf = (pairs: [[number, number], [number, number]][]): WorldGraph => {
  const ends = pairs.flatMap((p) => p.map((q) => at(...q)));
  const ids = Int32Array.from(pairs, (_, k) => k);
  return {
    paths: {
      points: Float64Array.from(ends.flatMap((d) => [d.x, d.y, d.z])),
      offsets: Uint32Array.from({ length: pairs.length + 1 }, (_, k) => k * 2),
    },
    peakTrails: { count: pairs.length, path: ids, peak: ids, settlement: ids },
  } as unknown as WorldGraph;
};
/** The level-6 tiles of a height over the plane, as the synthesizer would give them. */
const hostOf = (h: Fn<number>): WalkHost => ({
  radius: R,
  edits: null,
  rivers: null,
  alignments: null,
  data: {
    seed: 'walk',
    radius: R,
    relief: null,
    settlements: { points: new Float64Array(0), population: new Float32Array(0) },
  },
  synthesize: (keys) => Promise.resolve(keys.map((key) => tileOf(key, h))),
});
const tileOf = (key: TileKey, h: Fn<number>) => {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = Float32Array.from({ length: n }, (_, i) => {
    const sx = (i % TILE_STRIDE) - TILE_BORDER;
    const sy = Math.floor(i / TILE_STRIDE) - TILE_BORDER;
    const d = cubeFaceUvToDirection(key.face, ...tileSampleUv(key, sx, sy));
    return d.dot(CENTER) > 0.9 ? h(...frame.toPlane(d.x, d.y, d.z)) : 100;
  });
  return {
    key,
    height,
    material: new Uint32Array(n).fill(4),
    lake: new Float32Array(n).fill(-1e30),
    minHeight: 0,
    maxHeight: 0,
  };
};
/** Runs the jobs over a made ground, in place of the tiles they are given. */
const onGround = (g: WalkGround, asked: string[] = []): WalkRunner => ({
  size: 1,
  world: () => {},
  dispose: () => {},
  run: (given) => {
    const job = given as WalkJob;
    asked.push(job.kind);
    const v = (d: [number, number, number]) => new Vec3d(...d);
    const result =
      job.kind === 'lay'
        ? layTrail(worldOf(g), job.ask)
        : job.kind === 'fill'
          ? fillPatch(g, job.region, job.patch)
          : job.kind === 'way'
            ? cellWay(job.field, job)
            : job.kind === 'refine'
              ? refineWay(g, job.field, job.way, job.gait, v(job.from), v(job.to))
              : null;
    return Promise.resolve({ result: result as never, ms: 0 });
  },
});
const trailsOn = async (h: Fn<number>, from: [number, number], to: [number, number]) => {
  const { trails, stats } = await layPeakTrails({
    graph: graphOf([[from, to]]),
    alignments: null,
    host: hostOf(() => 100),
    runner: onGround(made(h)),
  });
  expect(trails.length).toBe(1);
  return { trail: trails[0]!, stats };
};
/** A cone with a closed wall of 30 m, 5 m thick, `r` from its top. */
const walled =
  (slope: number, r: number): Fn<number> =>
  (x, y) => {
    const off = Math.hypot(x, y);
    return 2000 - slope * off + (Math.abs(off - r) < 2.5 ? 30 : 0);
  };

describe('the trails up the peaks', () => {
  it('ends at a shoulder where the top is walled off', async () => {
    const h = walled(0.5, 120);
    const { trail, stats } = await trailsOn(h, [-1000, 0], [0, 0]);
    expect(stats).toMatchObject({ guide: 0, wide: 1, fields: 0 });
    expect(trail).toMatchObject({ end: 'shoulder', reason: 'slope', fails: [] });
    expect(trail.by).toBe('wide');
    expect(trail.under).toBeGreaterThan(55);
    expect(trail.under).toBeLessThanOrEqual(100);
    for (const p of along(trail)) expect(Math.hypot(p.x, p.y)).toBeGreaterThan(122);
  });

  it('goes to a shoulder that the search for the top did not come to', async () => {
    // A tower on a plain, and a hill 850 m past it that is climbed from its far side only.
    const h: Fn<number> = (x, y) => {
      const off = Math.hypot(x, y);
      const hill = Math.hypot(x - 850, y);
      const tower = off < 140 ? 200 - 0.5 * Math.max(0, off - 40) : 0;
      const wall = off > 115 && off < 120 ? 30 : 0;
      const fence = Math.abs(hill - 338) < 3 && x < 1150 ? 40 : 0;
      return 1000 + Math.max(tower + wall, Math.min(120, Math.max(0, 0.5 * (330 - hill)))) + fence;
    };
    const { trail } = await trailsOn(h, [-700, 0], [0, 0]);
    expect(trail).toMatchObject({ end: 'shoulder', by: 'wide', reason: 'slope', fails: [] });
    expect(along(trail).at(-1)!.x).toBeGreaterThan(550);
  });

  it('takes a few places over the limits and names them', async () => {
    // A river across the way, too deep to wade by a hand, then by a man's height.
    const over = async (deep: number) => {
      const ground = made((x) => 100 + Math.max(0, 0.3 * (x + 300)), {
        water: (x) => (Math.abs(x + 402) < 4 ? 100 + deep : null),
      });
      const { trails } = await layPeakTrails({
        graph: graphOf([
          [
            [-900, 0],
            [0, 0],
          ],
        ]),
        alignments: null,
        host: hostOf(() => 100),
        runner: onGround(ground),
      });
      return trails[0]!;
    };
    const ford = await over(1.3);
    expect(ford).toMatchObject({ end: 'top', by: 'wide', reason: null });
    expect(ford.fails.length).toBeGreaterThan(0);
    expect(ford.fails.length).toBeLessThanOrEqual(10);
    for (const { why, value } of ford.fails) {
      expect(why).toBe('water');
      expect(value).toBeCloseTo(1.3, 5);
    }
    const deep = await over(2);
    expect(deep).toMatchObject({ end: 'short', by: 'wide', reason: 'effort', fails: [] });
    expect(along(deep).at(-1)!.x).toBeLessThan(-406);
  });

  it('leaves a ledge by a gap between the nodes of the lattice', async () => {
    // A wall 30 m thick round the top with a way through 3 m wide, off every node.
    const gap: Fn<number> = (x, y) => (x < 0 && Math.abs(y - 4) < 1.5 ? 0 : 1);
    const h: Fn<number> = (x, y) =>
      2000 - 0.5 * Math.hypot(x, y) + (Math.abs(Math.hypot(x, y) - 124) < 15 ? 30 * gap(x, y) : 0);
    const { trail } = await trailsOn(h, [-1000, 0], [0, 0]);
    expect(trail).toMatchObject({ end: 'top', fails: [] });
    for (const p of along(trail))
      if (Math.abs(Math.hypot(p.x, p.y) - 124) < 15) expect(Math.abs(p.y - 4)).toBeLessThan(1.5);
  });

  it('comes as high as it can where a wall is far under the top', async () => {
    const h = walled(0.65, 190);
    const { trail } = await trailsOn(h, [-700, 0], [0, 0]);
    expect(trail).toMatchObject({ end: 'short', reason: 'slope', fails: [] });
    expect(trail.under).toBeGreaterThan(120);
    // As high as the ground outside the wall lets it, but for a cell or two of the field.
    expect(trail.under).toBeLessThan(150);
    expect(steepest(trail, h)).toBeLessThanOrEqual(PATH_LIMITS.climb + 1e-3);
  });

  it('goes down toward a peak only as far as a walker comes back', async () => {
    // The peak is a tower on ground below the village's, past a step that can only be jumped down.
    const tower: Fn<number> = (x, y) => (Math.hypot(x, y) < 100 ? 1300 : 0);
    const h: Fn<number> = (x, y) =>
      Math.max(tower(x, y), 1000 - 1.2 * Math.min(1, Math.max(0, (x + 297.4) / 0.5)));
    const { trail } = await trailsOn(h, [-1000, 0], [0, 0]);
    expect(trail).toMatchObject({ end: 'short', reason: 'slope', fails: [] });
    const p = along(trail);
    expect(Math.max(...p.map(({ x }) => x))).toBeLessThan(-297);
    expect(p.at(-1)!.x).toBeGreaterThan(-340);
  });

  it('lays the same bytes inline and in one worker or three', async () => {
    // Two mountains with a rough skin, one of them too steep for the quick search at its foot.
    const n = new Noise3(rng('two', 'ground'));
    const h: Fn<number> = (x, y) =>
      200 +
      Math.max(0, 700 - 0.5 * Math.hypot(x + 2500, y)) +
      Math.max(0, 900 - 0.9 * Math.hypot(x - 2500, y)) +
      25 * n.noise(x / 300, y / 300, 0);
    const graph = graphOf([
      [
        [-3900, 300],
        [-2500, 0],
      ],
      [
        [3900, -300],
        [2500, 0],
      ],
      [
        [-1000, -900],
        [-2500, 0],
      ],
    ]);
    const bytes = async (runner: WalkRunner) => {
      const { trails } = await layPeakTrails({ graph, alignments: null, host: hostOf(h), runner });
      runner.dispose();
      return trails.map(({ jobMs: _jobMs, fieldMs: _fieldMs, ...t }: LaidTrail) => t);
    };
    const dir = mkdtempSync(join(tmpdir(), 'wanderglobe-lay-'));
    try {
      const inline = await bytes(walkInline());
      expect(inline.map((t) => t.settlement)).toEqual([0, 1, 2]);
      expect(inline.map((t) => t.end)).toEqual(['top', 'top', 'top']);
      expect(inline.map((t) => t.by)).toContain('guide');
      expect(await bytes(await nodeWalkWorkers(1, dir))).toEqual(inline);
      expect(await bytes(await nodeWalkWorkers(3, dir))).toEqual(inline);
    } finally {
      rmSync(dir, { recursive: true });
    }
  }, 120_000);

  it('goes by the roads on the ground and keeps off the mouths of their tunnels', async () => {
    // A road beside the way, in a tunnel from x 0 to 200 and on the ground on either side.
    const xs = Array.from({ length: 61 }, (_, i) => -600 + i * 20);
    const structure = Uint8Array.from(xs, (x) => (x >= 0 && x < 200 ? STRUCTURE.Tunnel : 0));
    const roads = packAlignments(
      [
        linkOf(
          xs.map((x) => at(x, 30)),
          structure,
        ),
      ],
      R,
      {
        ms: 0,
        tiles: 0,
      },
    );
    const jobs: LayAsk[] = [];
    const runner = onGround(made(() => 100));
    const { trails } = await layPeakTrails({
      graph: graphOf([
        [
          [-900, 0],
          [900, 0],
        ],
      ]),
      alignments: roads,
      host: hostOf(() => 100),
      runner: {
        ...runner,
        run: (job) => {
          const given = job as WalkJob;
          if (given.kind === 'lay') jobs.push(given.ask);
          return runner.run(job);
        },
      },
    });
    expect(jobs.length).toBe(1);
    expect(jobs[0]!.shut.length).toBe(6);
    const trail = trails[0]!;
    expect(trail).toMatchObject({ end: 'top', by: 'guide', fails: [] });
    const p = along(trail);
    // On the road before the tunnel, off its mouths, and not led over the hill by it.
    for (const { y } of p.filter(({ x }) => x > -400 && x < -200))
      expect(Math.abs(y - 30)).toBeLessThan(1);
    for (const mouth of [0, 200])
      expect(Math.min(...p.map(({ x, y }) => Math.hypot(x - mouth, y - 30)))).toBeGreaterThan(
        LAY.mouthOff - 0.1,
      );
    const rails = jobs[0]!.rails;
    for (let i = 0; i < rails.length; i += 2) expect(rails[i]! > 5 && rails[i]! < 195).toBe(false);
  });

  it('stops when it is told to, and passes a job on that fails', async () => {
    const graph = graphOf([
      [
        [-900, 0],
        [0, 0],
      ],
    ]);
    const host = hostOf(() => 100);
    const ask = { graph, alignments: null, host };
    await expect(
      layPeakTrails({ ...ask, runner: walkInline(), cancelled: () => true }),
    ).rejects.toThrow(WalkCancelled);
    const broken = { ...walkInline(), run: () => Promise.reject(new Error('no')) };
    await expect(layPeakTrails({ ...ask, runner: broken })).rejects.toThrow('no');
    const none = await layPeakTrails({
      ...ask,
      graph: { ...graph, peakTrails: null } as unknown as WorldGraph,
      runner: walkInline(),
    });
    expect(none.trails).toEqual([]);
  });
});
