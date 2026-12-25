/**
 * Possible sites that no peoples have touched yet: slopes to dig a hall into, banks to dig a dwelling
 * under, necks of land between two seas, and valleys that could hold a dam. They are found on the
 * coarse ground (cells of about 6 km, before erosion). Every height here is an estimate of the finished
 * ground's (`CoarseGround.finished`), so each site is a candidate that the engine must confirm.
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
  hall: 800,
  halls: 3,
  /** Rise near a bank or low hill to dig under (m), the least habitable ground round it, and most a region. */
  hill: [30, 200],
  farmed: 0.12,
  hills: 5,
  /** A river of this size (m³/s) floods the ground beside it. */
  stream: 8,
  /** A neck: most cells of land and most height (m) on its line, least way round by sea (m), and least distance between two. */
  neck: 4,
  low: 120,
  detour: 230e3,
  necksApart: 60e3,
  /** How far a neck's mouths look out (m). */
  outlook: 250e3,
  /** Rivers that could be dammed (m³/s), least and greatest height of a dam (m; the engine's `DAM_TUNING.tallest`), its share of the lower slope, and least distance between two. */
  dammed: [15, 3000],
  dam: [20, 60],
  slope: 0.25,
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
  deep: number;
  /** Index into the caves, −1 for none. */
  cave: number;
}

/** How far down from a door people could dig (m): in rock that stands, and not below the sea. */
function deepOf(ground: CoarseGround, c: number): number {
  let firm = 0;
  for (const { rock, thickness } of ground.layers(c, DEEPEST)) {
    if (!STANDS[rock] && firm > 0) break;
    firm += thickness;
  }
  return Math.max(0, Math.min(firm, ground.finished(c)));
}
/** Deeper than any people digs (m). */
const DEEPEST = 200;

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
      const common = { cell: c, region, cave, deep: deepOf(ground, c) };
      if (rise >= T.hall && stands > 0)
        halls.push({
          ...common,
          kind: 'mountain hall',
          overhead: rise / 2,
          quality: clamp01(
            stands * (0.25 + 0.45 * ramp(rise, 500, 2500) + 0.3 * fields) + (cave >= 0 ? 0.25 : 0),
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

/**
 * Cells of sea within reach of one by ship, with the length of the way there (m). A ship goes round
 * the ice where it can: a way through it counts for four when one is chosen, and once in its length.
 */
function sail(
  ground: CoarseGround,
  from: number,
  limit: number,
  until?: ReadonlySet<number>,
): Map<number, number> {
  const best = new Map([[from, 0]]);
  const length = new Map([[from, 0]]);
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
      const step = ground.between(c, nb);
      const next = d + step * (ground.biome(nb) === 'sea ice' ? 4 : 1);
      if (next > limit || next >= (best.get(nb) ?? Infinity)) continue;
      best.set(nb, next);
      length.set(nb, length.get(c)! + step);
      heap.push(next, nb);
    }
  }
  return length;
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

const padded = (list: readonly number[], width: number): number[] =>
  Array.from({ length: width }, (_, k) => list[k] ?? -1);

export function necksOf(ground: CoarseGround): SnapshotNecks {
  const T = SITE_TUNING;
  const { m, region } = ground;
  const { of } = ground.seas;
  const height = new Map(ground.landCells.map((c) => [c, ground.finished(c)]));
  const shore = new Map<number, number>();
  for (const c of ground.landCells) {
    const w = height.get(c)! < T.low ? (ground.seaBeside(c)[0] ?? -1) : -1;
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
          if (!ground.isLand(nb) || came.has(nb) || height.get(nb)! >= T.low) continue;
          came.set(nb, c);
          next.push(nb);
          if (nb > start && shore.has(nb)) ends.push(nb);
        }
      ring = next;
    }
    // A single cell of land between two waters is the narrowest neck of all.
    const opposite = ground.seaBeside(start).filter((nb) => nb !== sea);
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
      // From shore to shore: each lies halfway between the last cell of land and its water.
      let length = (ground.between(sea, cells[0]) + ground.between(end, w)) / 2;
      for (let k = 1; k < cells.length; k++) length += ground.between(cells[k - 1], cells[k]);
      const top = Math.max(...cells.map((c) => height.get(c)!));
      const gain = detour < 0 ? 1 : ramp(detour, 100e3, 1200e3);
      lines.push({
        cells,
        seas: [sea, w],
        length,
        top,
        detour,
        score: (0.3 + gain) / ((length / ground.cellSize) * (1 + top / 120)),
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
    ground.midway(side === 0 ? l.cells[0] : l.cells[l.cells.length - 1], l.seas[side]);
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
  const down = new Map(ground.landCells.map((c) => [c, ground.downstream(c)]));
  /** The largest stream that flows into a cell, however small. */
  const up = new Map<number, number>();
  for (const [c, d] of down)
    if (d >= 0 && (!up.has(d) || m.discharge[c] > m.discharge[up.get(d)!])) up.set(d, c);
  /** How far the finished ground of a cell stands over that of another (m), as it is round the other. */
  const over = (a: number, c: number): number => (m.height[a] - m.height[c]) * ground.gain(c);

  const found: { c: number; height: number; score: number }[] = [];
  for (const c of ground.landCells) {
    if (m.discharge[c] < T.dammed[0] || m.discharge[c] > T.dammed[1]) continue;
    if (ground.isCoast(c) || m.lakeDepth[c] > 0 || down.get(c)! < 0) continue;
    // The two slopes: the highest ground on each bank.
    const wall = [0, 0];
    for (const nb of ground.neighbors(c)) {
      const bank = ground.bank(nb, c, up.get(c) ?? -1, down.get(c)!);
      if (bank >= 0) wall[bank] = Math.max(wall[bank], over(nb, c));
    }
    const height = Math.min(T.dam[1], T.slope * Math.min(...wall));
    if (height < T.dam[0]) continue;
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

  /** The regions along a river from a cell, its own first, for so far (m). */
  const along = (from: number, next: ReadonlyMap<number, number>, far: number): number[] => {
    const out = [region[from]];
    for (let c = from, way = 0, k = 0; k < 200; k++) {
      const to = next.get(c) ?? -1;
      if (to < 0) break;
      // The next cell's ground begins halfway to it.
      if (way + ground.between(c, to) / 2 >= far) break;
      way += ground.between(c, to);
      if (!out.includes(region[to])) out.push(region[to]);
      c = to;
    }
    return out;
  };
  /** How far up its river a dam's water stands (m): to where the bed is as high as the dam. */
  const reach = (c: number, height: number): number => {
    // A river that rises in the dam's own cell falls there about as it does below it.
    if (!up.has(c)) {
      const fall = Math.max(height, -over(down.get(c)!, c));
      return (ground.between(c, down.get(c)!) * height) / fall / 2;
    }
    let way = 0;
    let bed = 0;
    for (let at = c, k = 0; k < 200; k++) {
      const to = up.get(at) ?? -1;
      if (to < 0) return way;
      const step = ground.between(at, to);
      const next = Math.max(bed, over(to, c));
      if (next >= height) return way + (step * (height - bed)) / (next - bed);
      way += step;
      bed = next;
      at = to;
    }
    return way;
  };
  const water = kept.map(({ c, height }) => reach(c, height));
  const above = kept.map(({ c }, k) => along(c, up, water[k]));
  const below = kept.map(({ c }) => along(c, down, 160e3));
  return {
    count: kept.length,
    dir: Float32Array.from(kept.flatMap(({ c }) => ground.dir(c))),
    region: Int16Array.from(kept, ({ c }) => region[c]),
    river: Float32Array.from(kept, ({ c }) => m.discharge[c]),
    height: Float32Array.from(kept, (x) => x.height),
    water: Float32Array.from(water),
    above: Int16Array.from(above.flatMap((x) => padded(x, DAM_REACH))),
    below: Int16Array.from(below.flatMap((x) => padded(x, DAM_REACH))),
  };
}
