/**
 * Possible sites that no peoples have touched yet: slopes to dig a hall into, banks to dig a dwelling
 * under, necks of land between two seas, and valleys that could hold a dam. Facts of the coarse
 * ground (cells of about 6 km), so each is a candidate that the fine ground may still refuse.
 */
import { MinHeap } from '@nickelm/wanderglobe/core';
import { clamp01, ramp } from '../maths';
import type { PotentialCave } from './caves';
import { DAM_REACH, NECK_COASTS, NECK_WIDTH } from './format';
import type { PlaceKind, SnapshotDams, SnapshotNecks } from './format';
import type { CoarseGround } from './ground';
import type { RockName } from './tables';
import { ROCKS } from './tables';

export const SITE_TUNING = {
  /** Least rise within two cells (m) of a mountain that has room for a hall, and most halls a region. */
  hall: 150,
  halls: 3,
  /** Rise near a bank or low hill to dig under (m), the least habitable ground round it, and most a region. */
  hill: [6, 70],
  farmed: 0.12,
  hills: 5,
  /** A river of this size (m³/s) floods the ground beside it. */
  stream: 8,
  /** A neck: most cells of land and most height (m) on its line, least way round by sea (m), and least distance between two. */
  neck: 4,
  low: 90,
  detour: 230e3,
  necksApart: 60e3,
  /** Smallest sea with coasts worth joining, in cells. */
  sea: 400,
  /** How far a neck's mouths look out (m). */
  outlook: 250e3,
  /** Rivers that could be dammed (m³/s), the tallest dam (m; the engine's `DAM_TUNING.tallest`) and least distance between two. */
  dammed: [15, 3000],
  tallest: 60,
  damsApart: 40e3,
} as const;

/** How well a rock stands over a wide room, 0..1; what is not here caves in. */
const STANDS: Partial<Record<RockName, number>> = {
  granite: 1,
  gneiss: 1,
  quartzite: 1,
  marble: 0.95,
  basalt: 0.9,
  limestone: 0.9,
  dolomite: 0.9,
  sandstone: 0.85,
  tuff: 0.75,
  conglomerate: 0.7,
  schist: 0.6,
  slate: 0.6,
};
/** Ground soft enough for a small people with spades, and firm enough to hold. */
const DUG: Partial<Record<RockName, number>> = {
  loess: 1,
  till: 0.9,
  tuff: 0.9,
  sandstone: 0.85,
  limestone: 0.75,
  'ash fall': 0.6,
  shale: 0.6,
  conglomerate: 0.6,
};

export interface UnderSite {
  cell: number;
  region: number;
  kind: PlaceKind;
  quality: number;
  overhead: number;
  /** Index into the caves, −1 for none. */
  cave: number;
}

/** Halls, dwellings and caves to live in, a few in every region that has any, clear of `taken` cells. */
export function underSites(
  ground: CoarseGround,
  regions: readonly (readonly number[])[],
  caves: readonly PotentialCave[],
  taken: ReadonlySet<number>,
): UnderSite[] {
  const T = SITE_TUNING;
  const habitable = ground.world.graph.habitability;
  const caveAt = new Map(caves.map((x, i) => [x.cell, i]));
  const out: UnderSite[] = [];
  regions.forEach((cells, region) => {
    const used = new Set<number>();
    const halls: UnderSite[] = [];
    const hills: UnderSite[] = [];
    const rest: UnderSite[] = [];
    for (const c of cells) {
      if (taken.has(c) || ground.isWet(c, T.stream)) continue;
      const cave = caveAt.get(c) ?? -1;
      const fields = habitable[c] / 255;
      const rise = ground.rise(c, 2);
      const stands = STANDS[ROCKS[ground.bedrock[c]]] ?? 0;
      const common = { cell: c, region, cave };
      if (rise >= T.hall && stands > 0)
        halls.push({
          ...common,
          kind: 'mountain hall',
          overhead: rise / 2,
          quality: clamp01(
            stands * (0.25 + 0.45 * ramp(rise, 100, 450) + 0.3 * fields) + (cave >= 0 ? 0.25 : 0),
          ),
        });
      const near = ground.rise(c, 1);
      const soft = DUG[ROCKS[ground.surface[c]]] ?? 0.35;
      if (near >= T.hill[0] && near <= T.hill[1] && rise < T.hall && fields >= T.farmed)
        hills.push({
          ...common,
          kind: 'low hill',
          overhead: near / 2,
          quality: clamp01(fields * (0.55 + 0.45 * soft) + (cave >= 0 ? 0.15 : 0)),
        });
      else if (cave >= 0 && rise < T.hall && caves[cave].kind !== 'sea cave')
        rest.push({ ...common, kind: 'cave', overhead: caves[cave].overhead, quality: fields });
    }
    const pick = (list: UnderSite[], most: number): void => {
      list.sort((a, b) => b.quality - a.quality || a.cell - b.cell);
      let had = 0;
      for (const s of list) {
        if (had >= most || used.has(s.cell)) continue;
        used.add(s.cell);
        for (const nb of ground.neighbors(s.cell)) used.add(nb);
        out.push(s);
        had++;
      }
    };
    pick(halls, T.halls);
    pick(hills, T.hills);
    pick(rest, 1);
  });
  return out;
}

/** Cells of sea within reach of one by ship, with the way (m); ice slows it. */
function sail(
  ground: CoarseGround,
  from: number,
  limit: number,
  until?: ReadonlySet<number>,
): Map<number, number> {
  const best = new Map([[from, 0]]);
  const done = new Set<number>();
  const heap = new MinHeap();
  heap.push(0, from);
  let left = until?.size ?? -1;
  while (heap.size > 0) {
    const c = heap.pop();
    if (done.has(c)) continue;
    done.add(c);
    if (until?.has(c) && --left === 0) break;
    const d = best.get(c)!;
    for (const nb of ground.neighbors(c)) {
      if (ground.isLand(nb) || done.has(nb)) continue;
      const next = d + ground.between(c, nb) * (ground.biome(nb) === 'sea ice' ? 4 : 1);
      if (next > limit || next >= (best.get(nb) ?? Infinity)) continue;
      best.set(nb, next);
      heap.push(next, nb);
    }
  }
  return best;
}

/** The coasts a ship reaches first from a shore, `skip` left out. */
function coastsNear(
  ground: CoarseGround,
  sea: number,
  skip: ReadonlySet<number>,
): [region: number, distance: number][] {
  const first = new Map<number, number>();
  for (const [c, d] of sail(ground, sea, SITE_TUNING.outlook))
    for (const nb of ground.neighbors(c)) {
      const r = ground.region[nb];
      if (r >= 0 && !skip.has(r) && d < (first.get(r) ?? Infinity)) first.set(r, d);
    }
  return [...first].sort((a, b) => a[1] - b[1] || a[0] - b[0]).slice(0, NECK_COASTS);
}

/** Labels each sea cell with its body of water, and says how large each is. */
function seas(ground: CoarseGround): { of: Int32Array; size: number[] } {
  const n = ground.grid.cellCount;
  const of = new Int32Array(n).fill(-1);
  const size: number[] = [];
  for (let c = 0; c < n; c++) {
    if (ground.isLand(c) || of[c] >= 0) continue;
    const queue = [c];
    of[c] = size.length;
    for (let i = 0; i < queue.length; i++)
      for (const nb of ground.neighbors(queue[i]))
        if (!ground.isLand(nb) && of[nb] < 0) {
          of[nb] = size.length;
          queue.push(nb);
        }
    size.push(queue.length);
  }
  return { of, size };
}

const padded = (list: readonly number[], width: number): number[] =>
  Array.from({ length: width }, (_, k) => list[k] ?? -1);

export function necksOf(ground: CoarseGround): SnapshotNecks {
  const T = SITE_TUNING;
  const { m, region } = ground;
  const { of, size } = seas(ground);
  /** A sea cell beside a shore cell, −1 where only a pond touches it. */
  const water = (c: number): number =>
    ground.neighbors(c).find((nb) => !ground.isLand(nb) && size[of[nb]] >= T.sea) ?? -1;
  const shore = new Map<number, number>();
  for (const c of ground.landCells) {
    const w = m.height[c] < T.low ? water(c) : -1;
    if (w >= 0) shore.set(c, w);
  }

  interface Line {
    cells: number[];
    seas: [number, number];
    length: number;
    top: number;
    detour: number;
    score: number;
  }
  const lines: Line[] = [];
  for (const [start, sea] of shore) {
    // Land lines of a few low cells from this shore to another.
    const came = new Map([[start, -1]]);
    let ring = [start];
    const ends: number[] = [];
    for (let k = 1; k < T.neck; k++) {
      const next: number[] = [];
      for (const c of ring)
        for (const nb of ground.neighbors(c)) {
          if (!ground.isLand(nb) || came.has(nb) || m.height[nb] >= T.low) continue;
          came.set(nb, c);
          next.push(nb);
          if (nb > start && shore.has(nb)) ends.push(nb);
        }
      ring = next;
    }
    // A single cell of land between two waters is the narrowest neck of all.
    const opposite = ground
      .neighbors(start)
      .filter((nb) => !ground.isLand(nb) && size[of[nb]] >= T.sea && nb !== sea);
    const local = sail(ground, sea, 10 * ground.cellSize);
    const targets = new Map<number, number>();
    for (const w of opposite) if (!local.has(w)) targets.set(w, start);
    for (const e of ends) {
      const w = shore.get(e)!;
      if (!local.has(w) && !targets.has(w)) targets.set(w, e);
    }
    if (targets.size === 0) continue;
    const joined = [...targets.keys()].filter((w) => of[w] === of[sea]);
    const way =
      joined.length > 0 ? sail(ground, sea, Infinity, new Set(joined)) : new Map<number, number>();
    for (const [w, end] of targets) {
      const detour = of[w] === of[sea] ? (way.get(w) ?? Infinity) : -1;
      if (detour >= 0 && detour < T.detour) continue;
      const cells = [end];
      while (came.get(cells[0])! >= 0) cells.unshift(came.get(cells[0])!);
      let length = ground.cellSize;
      for (let k = 1; k < cells.length; k++) length += ground.between(cells[k - 1], cells[k]);
      const top = Math.max(...cells.map((c) => m.height[c]));
      const gain = detour < 0 ? 1 : ramp(detour, 100e3, 1200e3);
      lines.push({
        cells,
        seas: [sea, w],
        length,
        top,
        detour,
        score: (0.3 + gain) / ((length / ground.cellSize) * (1 + top / 40)),
      });
    }
  }
  lines.sort((a, b) => b.score - a.score || a.cells[0] - b.cells[0] || a.seas[1] - b.seas[1]);
  const kept: Line[] = [];
  for (const l of lines)
    if (kept.every((k) => ground.between(k.cells[0], l.cells[0]) >= T.necksApart)) kept.push(l);
  kept.sort((a, b) => a.cells[0] - b.cells[0]);

  const across = kept.map((l) => [...new Set(l.cells.map((c) => region[c]))]);
  const coasts = [0, 1].map((side) =>
    kept.map((l, k) => coastsNear(ground, l.seas[side], new Set(across[k]))),
  );
  const shoreDir = (l: Line, side: 0 | 1): number[] =>
    ground.dir(side === 0 ? l.cells[0] : l.cells[l.cells.length - 1]);
  const regionsOf = (list: [number, number][][]): Int16Array =>
    Int16Array.from(list.flatMap((x) => padded(x.map((y) => y[0]), NECK_COASTS))); // prettier-ignore
  const waysOf = (list: [number, number][][]): Float32Array =>
    Float32Array.from(list.flatMap((x) => padded(x.map((y) => y[1]), NECK_COASTS))); // prettier-ignore
  return {
    count: kept.length,
    from: Float32Array.from(kept.flatMap((l) => shoreDir(l, 0))),
    to: Float32Array.from(kept.flatMap((l) => shoreDir(l, 1))),
    regions: Int16Array.from(across.flatMap((x) => padded(x, NECK_WIDTH))),
    length: Float32Array.from(kept, (l) => l.length),
    top: Float32Array.from(kept, (l) => l.top),
    river: Float32Array.from(kept, (l) => Math.max(...l.cells.map((c) => m.discharge[c]))),
    detour: Float32Array.from(kept, (l) => l.detour),
    fromCoasts: regionsOf(coasts[0]),
    fromDistance: waysOf(coasts[0]),
    toCoasts: regionsOf(coasts[1]),
    toDistance: waysOf(coasts[1]),
  };
}

export function damSites(ground: CoarseGround): SnapshotDams {
  const T = SITE_TUNING;
  const { m, region } = ground;
  const rivers = ground.landCells.filter((c) => m.discharge[c] >= T.dammed[0]);
  const down = new Map(rivers.map((c) => [c, ground.downstream(c)]));
  /** The largest river that flows into a cell. */
  const up = new Map<number, number>();
  for (const [c, d] of down)
    if (d >= 0 && (!up.has(d) || m.discharge[c] > m.discharge[up.get(d)!])) up.set(d, c);

  const found: { c: number; height: number; score: number }[] = [];
  for (const c of rivers) {
    if (m.discharge[c] > T.dammed[1] || ground.isCoast(c) || m.lakeDepth[c] > 0) continue;
    const course = new Set([down.get(c)!, up.get(c) ?? -1]);
    // The two slopes: the lower of the best pair of cells that face each other over the river.
    const sides = ground.neighbors(c).filter((nb) => !course.has(nb) && ground.isLand(nb));
    let wall = 0;
    for (const a of sides)
      for (const b of sides) {
        if (a >= b || ground.between(a, b) < 1.7 * ground.cellSize) continue;
        wall = Math.max(wall, Math.min(m.height[a], m.height[b]) - m.height[c]);
      }
    const height = Math.min(T.tallest, 0.5 * wall);
    if (height < 10) continue;
    found.push({
      c,
      height,
      score: height * ramp(m.discharge[c], 5, 200) * (0.4 + ramp(m.moisture[c], 0.7, 0.2)),
    });
  }
  found.sort((a, b) => b.score - a.score || a.c - b.c);
  const kept: typeof found = [];
  for (const x of found)
    if (kept.every((k) => ground.between(k.c, x.c) >= T.damsApart)) kept.push(x);
  kept.sort((a, b) => a.c - b.c);

  /** The regions along a river from a cell, its own first, while `go` says so; and how far that was. */
  const along = (
    from: number,
    next: (c: number) => number,
    go: (c: number, way: number) => boolean,
  ): [regions: number[], way: number] => {
    const out: number[] = [];
    let way = 0;
    for (let c = from, k = 0; k < 200; k++) {
      if (!out.includes(region[c])) out.push(region[c]);
      const to = next(c);
      if (to < 0 || !go(to, way)) break;
      way += ground.between(c, to);
      c = to;
    }
    return [out, way];
  };
  const above = kept.map(({ c, height }) => {
    const [regions, way] = along(
      c,
      (x) => up.get(x) ?? -1,
      (x) => m.height[x] < m.height[c] + height,
    );
    return { regions, way: Math.max(way, 0.5 * ground.cellSize) };
  });
  const below = kept.map(({ c }) => {
    const [regions] = along(
      c,
      (x) => down.get(x) ?? -1,
      (_, way) => way < 160e3,
    );
    return regions;
  });
  return {
    count: kept.length,
    dir: Float32Array.from(kept.flatMap(({ c }) => ground.dir(c))),
    region: Int16Array.from(kept, ({ c }) => region[c]),
    river: Float32Array.from(kept, ({ c }) => m.discharge[c]),
    height: Float32Array.from(kept, (x) => x.height),
    water: Float32Array.from(above, (x) => x.way),
    above: Int16Array.from(above.flatMap((x) => padded(x.regions, DAM_REACH))),
    below: Int16Array.from(below.flatMap((x) => padded(x, DAM_REACH))),
  };
}
