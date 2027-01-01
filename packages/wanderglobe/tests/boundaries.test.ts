/**
 * The fields' boundaries (WP-2.64c, world/farmland/boundaries.ts): deterministic, a path meets
 * every boundary it crosses at a gate or a stile, nothing stands on a path, a road or a river, and
 * the walls' wear keeps its shares.
 */
import { CHANNEL_PROTECTION } from '../src/world/edits/channels';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { FIELD_CELL, SEED_FIELD, voronoi } from '../src/world/canopy';
import {
  BoundaryMarkKind,
  BoundaryStyle,
  boundedCell,
  cellBoundaries,
  cellKey,
  FIELD_BOUNDARY,
  FieldSystem,
  lineDistance,
  Wear,
  wearAt,
} from '../src/world/farmland';
import type { BoundaryContext, BoundedCell, LineSource } from '../src/world/farmland';
import { URBAN_VERTICES } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import { localFrame } from '../src/world/edits/frame';

const R = 500_000;
const center = new Vec3d(0.3, 0.5, 0.8).normalize();
const { east, north } = localFrame(center);
const at = (e: number, n: number) =>
  center
    .clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();

/** A polyline of unit directions through local (east, north) points every 10 m. */
function line(points: [number, number][], halfWidth: number, kind: LineSource['kind']): LineSource {
  const out: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ae, an] = points[i]!;
    const [be, bn] = points[i + 1]!;
    const n = Math.ceil(Math.hypot(be - ae, bn - an) / 10);
    for (let k = 0; k < n; k++) {
      const d = at(ae + ((be - ae) * k) / n, an + ((bn - an) * k) / n);
      out.push(d.x, d.y, d.z);
    }
  }
  const d = at(...points[points.length - 1]!);
  out.push(d.x, d.y, d.z);
  return { points: Float64Array.from(out), halfWidth, kind };
}

const path = line(
  [
    [-1400, -300],
    [-200, 100],
    [600, 0],
    [1400, 500],
  ],
  0.8,
  'path',
);
const road = line(
  [
    [300, -1400],
    [100, 1400],
  ],
  3,
  'road',
);
/** A river's protected inner bank beyond its half width (edits/channels.ts): no bank stands in it. */
const bankOf = (l: { halfWidth: number }) =>
  Math.max(CHANNEL_PROTECTION.minBank, CHANNEL_PROTECTION.bankShare * 2 * l.halfWidth);
const river = line(
  [
    [-1400, 900],
    [1400, 700],
  ],
  6,
  'river',
);

function context(style: BoundaryStyle, system: FieldSystem): BoundaryContext {
  return {
    radius: R,
    fieldSeed: 0x1234567,
    settlements: {
      points: Float64Array.from([center.x, center.y, center.z]),
      population: Float32Array.from([400]),
      system: Uint8Array.from([system]),
    },
    boundary: Uint8Array.from([style]),
    habitability: () => 1,
    biome: () => Biome.TemperateGrassland,
    ground: () => 10,
    settlementsNear: () => [0],
    linesNear: () => [path, road, river],
  };
}

/** The cells within `reach` m of the center. */
function cells(ctx: BoundaryContext, reach: number): [number, number, number][] {
  const seen = new Map<string, [number, number, number]>();
  for (let e = -reach; e <= reach; e += 32)
    for (let n = -reach; n <= reach; n += 32) {
      const d = at(e, n);
      const v = voronoi(d.x * R, d.y * R, d.z * R, FIELD_CELL, ctx.fieldSeed ^ SEED_FIELD);
      seen.set(cellKey(v.cell), v.cell);
    }
  return [...seen.values()];
}

/** Local (east, north) of a unit direction. */
const local = (d: Readonly<Vec3d>): [number, number] => {
  const q = d.clone().sub(center);
  return [q.dot(east) * R, q.dot(north) * R];
};
const toLocalLine = (l: LineSource) => {
  const out: number[] = [];
  for (let k = 0; k < l.points.length; k += 3)
    out.push(...local(new Vec3d(l.points[k]!, l.points[k + 1]!, l.points[k + 2]!)));
  return Float64Array.from(out);
};

describe('field boundaries', () => {
  it('keep off the outline of a settlement, which reaches past its built-up circle (D-1409)', () => {
    const plain = { ...context(BoundaryStyle.Hedge, FieldSystem.Enclosed), linesNear: () => [] };
    const r0 = builtUpRadius(400);
    // A long place: 1.4 times as far to the east and west, less to the north and south.
    const out = (a: number) => r0 * (1 + 0.4 * Math.cos(2 * a));
    const outlines = new Float64Array(URBAN_VERTICES * 3);
    for (let k = 0; k < URBAN_VERTICES; k++) {
      const a = (k / URBAN_VERTICES) * 2 * Math.PI;
      const d = at(out(a) * Math.cos(a), out(a) * Math.sin(a));
      outlines.set([d.x, d.y, d.z], 3 * k);
    }
    const count = (ctx: BoundaryContext): number => {
      let n = 0;
      for (const c of cells(ctx, 700))
        for (const l of cellBoundaries(c, ctx).lines)
          for (let k = 0; k < l.points.length; k += 3) {
            const [x, y] = local(new Vec3d(l.points[k]!, l.points[k + 1]!, l.points[k + 2]!));
            if (Math.hypot(x, y) < 0.97 * out(Math.atan2(y, x))) n++;
          }
      return n;
    };
    expect(count(plain)).toBeGreaterThan(5);
    expect(count({ ...plain, outlines })).toBe(0);
  });

  for (const style of [BoundaryStyle.Wall, BoundaryStyle.Hedge]) {
    const name = style === BoundaryStyle.Wall ? 'walls' : 'hedges';
    const ctx = context(
      style,
      style === BoundaryStyle.Wall ? FieldSystem.SmallWalled : FieldSystem.Enclosed,
    );
    const cache = new Map<string, BoundedCell | null>();
    const all = cells(ctx, 1600).map((c) => ({ cell: c, b: cellBoundaries(c, ctx, cache) }));

    it(`${name}: are deterministic`, () => {
      for (const { cell, b } of all.slice(0, 40)) {
        const c2 = cellBoundaries(cell, ctx);
        expect(c2.lines.length).toBe(b.lines.length);
        expect(c2.marks.length).toBe(b.marks.length);
        c2.lines.forEach((l, i) =>
          expect(Array.from(l.points)).toEqual(Array.from(b.lines[i]!.points)),
        );
      }
      expect(all.reduce((s, x) => s + x.b.lines.length, 0)).toBeGreaterThan(20);
    });

    it(`${name}: keep off the path, the road and the river's protected channel`, () => {
      const lines = [path, road, river].map((l) => ({
        pts: toLocalLine(l),
        clear: l.halfWidth + FIELD_BOUNDARY.clear[l.kind] + (l.kind === 'river' ? bankOf(l) : 0),
      }));
      let checked = 0;
      for (const { b } of all)
        for (const l of b.lines) {
          // The ends of a run stop within a test step of the clearance.
          for (let k = 3; k + 3 < l.points.length; k += 3) {
            const [x, y] = local(new Vec3d(l.points[k]!, l.points[k + 1]!, l.points[k + 2]!));
            for (const o of lines)
              expect(Math.abs(lineDistance(o.pts, x, y))).toBeGreaterThan(o.clear - 0.05);
            checked++;
          }
        }
      expect(checked).toBeGreaterThan(100);
    });

    it(`${name}: a path meets every boundary it crosses at a gate or a stile`, () => {
      // Walk the path: every change of cell where either side is bounded is a crossing.
      const pts = toLocalLine(path);
      const expected: [number, number][] = [];
      let prev: string | null = null;
      let prevCell: number[] | null = null;
      const roadPts = toLocalLine(road);
      const riverPts = toLocalLine(river);
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const ax = pts[k]!;
        const ay = pts[k + 1]!;
        const bx = pts[k + 2]!;
        const by = pts[k + 3]!;
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25);
        for (let s = 0; s < steps; s++) {
          const x = ax + ((bx - ax) * s) / steps;
          const y = ay + ((by - ay) * s) / steps;
          const d = at(x, y);
          const v = voronoi(d.x * R, d.y * R, d.z * R, FIELD_CELL, ctx.fieldSeed ^ SEED_FIELD);
          const key = cellKey(v.cell);
          if (prev !== null && key !== prev && prevCell) {
            const bounded = boundedCell(v.cell, ctx, cache) || boundedCell(prevCell, ctx, cache);
            const clearOfOthers =
              Math.abs(lineDistance(roadPts, x, y)) > road.halfWidth + FIELD_BOUNDARY.clear.road &&
              Math.abs(lineDistance(riverPts, x, y)) >
                river.halfWidth + FIELD_BOUNDARY.clear.river + bankOf(river);
            if (bounded && clearOfOthers && Math.hypot(x, y) < 1400) expected.push([x, y]);
          }
          prev = key;
          prevCell = v.cell;
        }
      }
      const marks = all.flatMap(({ b }) =>
        b.marks.filter((m) => m.kind !== BoundaryMarkKind.Cairn).map((m) => local(m.dir)),
      );
      expect(expected.length).toBeGreaterThan(2);
      for (const [x, y] of expected) {
        const near = marks.some(([mx, my]) => Math.hypot(mx - x, my - y) < 1);
        expect(near, `a crossing at ${x.toFixed(1)}, ${y.toFixed(1)} has a gate or a stile`).toBe(
          true,
        );
      }
      // Every mark stands on the path.
      for (const [x, y] of marks) expect(Math.abs(lineDistance(pts, x, y))).toBeLessThan(0.05);
    });

    it(`${name}: run beside the path between the fields`, () => {
      const beside = all.flatMap(({ b }) => b.lines.filter((l) => l.beside));
      expect(beside.length).toBeGreaterThan(0);
      const pts = toLocalLine(path);
      for (const l of beside)
        for (let k = 0; k < l.points.length; k += 3) {
          const [x, y] = local(new Vec3d(l.points[k]!, l.points[k + 1]!, l.points[k + 2]!));
          expect(Math.abs(lineDistance(pts, x, y))).toBeCloseTo(
            path.halfWidth + FIELD_BOUNDARY.pathSide,
            0,
          );
        }
    });
  }

  it('a cart track meets no stile', () => {
    const kinds = (half: number) => {
      const ctx = {
        ...context(BoundaryStyle.Wall, FieldSystem.SmallWalled),
        linesNear: () => [{ ...path, halfWidth: half }],
      };
      return cells(ctx, 1200).flatMap((c) => cellBoundaries(c, ctx).marks.map((m) => m.kind));
    };
    expect(kinds(0.8)).toContain(BoundaryMarkKind.Stile);
    expect(kinds(1.1)).toContain(BoundaryMarkKind.Gate);
    expect(kinds(1.1)).not.toContain(BoundaryMarkKind.Stile);
  });

  it('cairns stand only in small walled fields', () => {
    const walled = context(BoundaryStyle.Wall, FieldSystem.SmallWalled);
    const enclosed = context(BoundaryStyle.Wall, FieldSystem.Enclosed);
    const count = (ctx: BoundaryContext) =>
      cells(ctx, 1200)
        .flatMap((c) => cellBoundaries(c, ctx).marks)
        .filter((m) => m.kind === BoundaryMarkKind.Cairn).length;
    expect(count(walled)).toBeGreaterThan(0);
    expect(count(enclosed)).toBe(0);
  });

  it('open fields, terraces and fences draw no boundary', () => {
    for (const [style, system] of [
      [BoundaryStyle.Open, FieldSystem.OpenField],
      [BoundaryStyle.Wall, FieldSystem.Terraces],
      [BoundaryStyle.Fence, FieldSystem.Enclosed],
    ] as const) {
      const ctx = context(style, system);
      expect(cells(ctx, 800).every((c) => cellBoundaries(c, ctx).lines.length === 0)).toBe(true);
    }
  });

  it('the wear keeps its shares', () => {
    const n = [0, 0, 0, 0];
    for (let seed = 0; seed < 200; seed++)
      for (let s = 0; s < 600; s += FIELD_BOUNDARY.wear.block) n[wearAt(seed * 7919, s)]!++;
    const all = n.reduce((a, b) => a + b, 0);
    expect(n[Wear.Intact]! / all).toBeCloseTo(FIELD_BOUNDARY.wear.intact, 1);
    expect(n[Wear.Gap]! / all).toBeGreaterThan(0.02);
    expect(n[Wear.Gap]! / all).toBeLessThan(0.1);
  });
});
