/** The planned rivers' shading in TSL, run as a compute kernel on Dawn against its CPU twins. */
import { describe, expect, it } from 'vitest';
import {
  bool,
  Fn,
  float,
  instanceIndex,
  instancedArray,
  normalize,
  uniform,
  vec4,
} from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { tileForDirection } from '../../src/core/tiles';
import { PLANET_RADIUS } from '../../src/core/units';
import type { Vec3d } from '../../src/core/vec3d';
import { PlannedShading } from '../../src/render/common/water/plannedShading';
import type { PlannedWater } from '../../src/render/common/water/plannedShading';
import { RiverStyle } from '../../src/render/common/water/riverShading';
import { WaterTables } from '../../src/render/common/water/waterTables';
import { sectionsAt } from '../../src/world/water/channelSection';
import { ChannelType, EX_FLAGS } from '../../src/world/water/types';
import { curve, PlannedByHand } from '../plannedRivers';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const R = PLANET_RADIUS;
type F = Node<'float'>;
type V3 = Node<'vec3'>;

interface Probe {
  /** The points as unit directions, the ground's height over the sphere (m). */
  points: Vec3d[];
  footprint: number;
  /** The mesh: its spacing, and the standing water's depth per point. */
  spacing?: number;
  lake?: number[];
  /** The distance to a lake's shore (m), positive in it. */
  shore?: number;
  /** Whether meshes carry channels. */
  carved?: boolean;
  /** The facet's rise per meter. */
  steep?: number;
}

const HEIGHT = 50;

/** Two vec4 per point of what the shading finds there. */
async function probe(
  rivers: PlannedByHand,
  level: number,
  at: Vec3d,
  p: Probe,
  read: (w: PlannedWater) => [F, F, F, F],
): Promise<Float32Array> {
  const tables = new WaterTables(rivers, R, 4096);
  const style = new RiverStyle();
  style.carved.value = p.carved ? 1 : 0;
  const eye = at.clone().scale(R + HEIGHT + 30);
  const whole = new Vector3(Math.round(eye.x), Math.round(eye.y), Math.round(eye.z));
  const high = uniform(whole);
  const low = uniform(new Vector3(eye.x - whole.x, eye.y - whole.y, eye.z - whole.z));
  const shading = new PlannedShading(tables, R, style, {
    high: high as unknown as V3,
    low: low as unknown as V3,
  });
  const range = tables.rangeFor(tileForDirection(at, level));
  expect(range.count).toBeGreaterThan(0);
  const n = p.points.length;
  const input = new Float32Array(n * 4);
  p.points.forEach((d, i) => {
    const q = d.clone().scale(R + HEIGHT);
    input.set([q.x - eye.x, q.y - eye.y, q.z - eye.z, p.lake?.[i] ?? -1], i * 4);
  });
  const head = await headlessRenderer(gpu!.device, 64, 64);
  const inBuf = instancedArray(input, 'vec4');
  const outBuf = instancedArray(n, 'vec4');
  const kernel = Fn(() => {
    const v = inBuf.element(instanceIndex);
    const planet = v.xyz.add(high).add(low).toVar();
    const w = shading.sample({
      relative: v.xyz as unknown as V3,
      planet: planet as unknown as V3,
      up: normalize(planet) as unknown as V3,
      start: float(range.start) as F,
      count: float(range.count) as F,
      footprint: float(p.footprint) as F,
      gate: bool(true) as Node<'bool'>,
      spacing: float(p.spacing ?? 0) as F,
      lake: v.w as F,
      lakeWidth: float(0.01) as F,
      shore: float(p.shore ?? -1e4) as F,
      height: float(HEIGHT) as F,
      steep: float(p.steep ?? 0) as F,
    });
    outBuf.element(instanceIndex).assign(vec4(...read(w)));
  })().compute(n);
  await head.renderer.computeAsync(kernel);
  const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
  head.dispose();
  expect(gpu!.errors).toEqual([]);
  return out;
}

/** Points `step` m apart from −half to half across the line at its point `i`, left positive. */
function across(line: Vec3d[], i: number, half: number, step: number): Vec3d[] {
  const p = line[i]!;
  const along = line[i + 1]!.clone().addScaled(line[i - 1]!, -1);
  const left = p.clone().cross(along).normalize();
  const n = Math.floor((2 * half) / step);
  return Array.from({ length: n + 1 }, (_, k) =>
    p
      .clone()
      .addScaled(left, (-half + k * step) / R)
      .normalize(),
  );
}

/** The segment of the line nearest to `p`. */
function nearest(line: Vec3d[], p: Vec3d): number {
  let best = Infinity;
  let at = 0;
  for (let s = 0; s + 1 < line.length; s++) {
    const [a, b] = [line[s]!, line[s + 1]!];
    const u = b.clone().addScaled(a, -1);
    const q = p.clone().addScaled(a, -1);
    const t = Math.min(1, Math.max(0, q.dot(u) / u.dot(u)));
    const gap = q.addScaled(u, -t).length();
    if (gap < best) [best, at] = [gap, s];
  }
  return at;
}

const line = curve(12, 30, 60, 90, 160);

describe.skipIf(!gpu)('planned rivers (TSL on Dawn)', () => {
  it('draws a channel to the edge its section has, a belt by its threads', async () => {
    for (const braid of [0, 1]) {
      const rivers = new PlannedByHand().river(
        line,
        200,
        braid ? ChannelType.Braided : ChannelType.Meandering,
        { braid, bar: 0.5 },
      );
      const points = [28, 29, 30, 31, 32].flatMap((i) => across(line, i, 150, 0.5));
      const out = await probe(rivers, 10, line[30]!, { points, footprint: 0.5 }, (w) => [
        w.cover,
        w.physical,
        w.sediment,
        w.depth,
      ]);
      const section = { h: 0, water: 0 };
      let wrong = 0;
      let wet = 0;
      points.forEach((p, i) => {
        // The bed under its level by more than a hand, in the channel itself and not on low
        // ground beside it.
        // Of the nearest reach alone: over a belt wider than its segments are long, the sections of
        // several overlap, each with its own threads.
        const s = sectionsAt(rivers.source, [nearest(line, p)], p, HEIGHT, R, section);
        const under = s.water - s.h > 0.02;
        if (under) wet++;
        if (under !== out[i * 4]! > 0.5) wrong++;
        expect(out[i * 4]).toBeCloseTo(out[i * 4 + 1]!, 5);
        // Bare ground and water share a pixel, they do not add up past it.
        expect(out[i * 4]! + out[i * 4 + 2]!).toBeLessThan(1.001);
      });
      expect(wet).toBeGreaterThan(points.length * 0.2);
      // A pixel or two at each edge.
      expect(wrong / points.length, `braid ${braid}`).toBeLessThan(0.02);
    }
  });

  it('carries a tributary and a stream over the bars of a belt to its water', async () => {
    const start = line[30]!;
    // Due north from the belt's middle.
    const brook = Array.from({ length: 12 }, (_, i) => {
      const p = start.clone();
      p.y += ((11 - i) * 40) / R;
      return p.normalize();
    });
    const draw = (waiting: Vec3d[] | null) =>
      probe(
        new PlannedByHand(waiting).river(line, 500, ChannelType.Anastomosing, { braid: 1 }),
        10,
        start,
        { points: brook.slice(0, 11), footprint: 0.2 },
        (w) => [w.cover, w.white, w.depth, w.sediment],
      );
    const out = await draw([...brook]);
    const belt = await draw(null);
    let [threads, bars] = [0, 0];
    for (let i = 0; i < 11; i++) {
      expect(out[i * 4], `point ${i}`).toBeGreaterThan(0.99);
      if (belt[i * 4]! > 0.99) {
        // In a thread the water is the belt's: its depth, and none of the brook's foam.
        threads++;
        expect(out[i * 4 + 2], `depth at ${i}`).toBeCloseTo(belt[i * 4 + 2]!, 4);
        expect(out[i * 4 + 1], `foam at ${i}`).toBeCloseTo(belt[i * 4 + 1]!, 4);
      } else if (belt[i * 4]! < 0.01) {
        bars++;
        expect(out[i * 4 + 1], `foam at ${i}`).toBeGreaterThan(0.5);
      }
    }
    expect(threads).toBeGreaterThan(0);
    expect(bars).toBeGreaterThan(0);
  });

  it('lets no water stand on the face of a fall but what the river pours over it', async () => {
    const rivers = new PlannedByHand().river(line, 60, ChannelType.Meandering);
    const points = across(line, 30, 60, 5);
    const draw = (steep: number) =>
      probe(
        rivers,
        10,
        line[30]!,
        // The depth the mesh interpolates between a deep pool and the river over it.
        { points, footprint: 0.5, spacing: 3, carved: true, lake: points.map(() => 3), steep },
        (w) => [w.cover, w.channel, w.white, w.depth],
      );
    const [level, face] = [await draw(0), await draw(3)];
    points.forEach((_, i) => {
      const x = Math.abs(-60 + i * 5);
      // Beside the river the level ground holds a lake; the face is rock.
      if (x > 55) expect(level[i * 4 + 1], `level, ${x} m off`).toBeLessThan(0.5);
      expect(face[i * 4 + 1], `face, ${x} m off`).toBe(1);
      if (x < 20) expect(face[i * 4], `face, ${x} m off`).toBeGreaterThan(0.99);
      if (x > 40) expect(face[i * 4], `face, ${x} m off`).toBe(0);
    });
  });

  it('leaves the lake a river runs into to the lake, up to the end of the river', async () => {
    const rivers = new PlannedByHand().river(line, 60, ChannelType.Meandering);
    const end = line.at(-1)!;
    const along = end.clone().addScaled(line.at(-2)!, -1).normalize();
    // 10 m apart from 20 m before the river's end to 50 m past it.
    const points = Array.from({ length: 8 }, (_, k) =>
      end
        .clone()
        .addScaled(along, (-20 + 10 * k) / R)
        .normalize(),
    );
    const out = await probe(
      rivers,
      10,
      end,
      { points, footprint: 0.5, spacing: 12, carved: true, lake: points.map(() => 3) },
      (w) => [w.cover, w.channel, w.sediment, w.bank],
    );
    points.forEach((_, i) => {
      const past = -20 + 10 * i;
      if (past < 0) expect(out[i * 4], `river at ${past} m`).toBeGreaterThan(0.99);
      if (past < 35) return;
      expect(out[i * 4 + 1], `channel at ${past} m`).toBeLessThan(0.01);
      expect(out[i * 4 + 2], `sand at ${past} m`).toBeLessThan(0.01);
      expect(out[i * 4 + 3], `wet ground at ${past} m`).toBeLessThan(0.01);
    });
  });

  it('paints a dry wash as ground, and fades a brook where a pixel swallows it', async () => {
    const wash = new PlannedByHand().river(line, 30, ChannelType.Wash | EX_FLAGS.dry);
    const points = [line[30]!];
    const read = (w: PlannedWater): [F, F, F, F] => [w.cover, w.sediment, w.bank, w.white];
    const dry = await probe(wash, 10, line[30]!, { points, footprint: 0.2 }, read);
    expect(dry[0]).toBe(0);
    expect(dry[1]).toBeGreaterThan(0.8);
    expect(dry[2]).toBe(0);
    const brook = new PlannedByHand().river(line, 3, ChannelType.Meandering | EX_FLAGS.stream);
    const near = await probe(brook, 10, line[30]!, { points, footprint: 0.2 }, read);
    const far = await probe(brook, 8, line[30]!, { points, footprint: 40 }, read);
    expect(near[0]).toBeCloseTo(1, 3);
    expect(far[0]).toBeLessThan(0.2);
    // A river as far keeps its line.
    const river = new PlannedByHand().river(line, 40);
    const wide = await probe(river, 6, line[30]!, { points, footprint: 200 }, read);
    expect(wide[0]).toBeGreaterThan(0.6);
  });

  it("takes the shoreline from the mesh where it carries the channel, and a lake's alone", async () => {
    const rivers = new PlannedByHand().river(line, 200);
    // Across the river: the mesh's water stands 1 m deep to 120 m on the left, not on the right.
    const points = across(line, 30, 300, 5);
    const lake = points.map((_, k) => (-300 + 5 * k > -60 && -300 + 5 * k < 120 ? 1 : -1));
    const read = (w: PlannedWater): [F, F, F, F] => [w.cover, w.channel, w.depth, w.sediment];
    const at = (out: Float32Array, m: number, k: number) => out[((m + 300) / 5) * 4 + k]!;
    const mesh = await probe(
      rivers,
      10,
      line[30]!,
      { points, footprint: 0.5, spacing: 6, lake, carved: true },
      read,
    );
    expect(at(mesh, 0, 0)).toBeCloseTo(1, 3);
    expect(at(mesh, 0, 2)).toBeCloseTo(1, 3);
    expect(at(mesh, 115, 0)).toBeGreaterThan(0.5);
    expect(at(mesh, -80, 0)).toBe(0);
    expect(at(mesh, 0, 1)).toBeCloseTo(1, 3);
    // Standing water away from the river is a pond's or a marsh's, and a lake's in a lake.
    expect(at(mesh, 280, 1)).toBe(0);
    expect(at(mesh, 280, 0)).toBe(0);
    const inLake = await probe(
      rivers,
      10,
      line[30]!,
      { points, footprint: 0.5, spacing: 6, lake, shore: 20, carved: true },
      read,
    );
    expect(at(inLake, 0, 1)).toBe(0);

    // A mesh too coarse for a brook lifts whole cells where a vertex falls into it: no water is
    // drawn there but the brook's own, and a pond past the cell's diagonal stays one.
    const brook = new PlannedByHand().river(line, 8, ChannelType.Meandering | EX_FLAGS.stream);
    const cells = await probe(
      brook,
      10,
      line[30]!,
      { points, footprint: 0.5, spacing: 24, lake: points.map(() => 1), carved: true },
      read,
    );
    expect(at(cells, 0, 0)).toBeCloseTo(1, 3);
    expect(at(cells, 35, 1)).toBeCloseTo(1, 3);
    expect(at(cells, 35, 0)).toBe(0);
    expect(at(cells, 60, 1)).toBe(0);
    // Without carved meshes, or on a mesh too coarse, the river is its distance.
    for (const p of [
      { spacing: 6, carved: false },
      { spacing: 0, carved: true },
      { spacing: 192, carved: true },
    ]) {
      const plain = await probe(
        rivers,
        10,
        line[30]!,
        { points, footprint: 0.5, lake, ...p },
        read,
      );
      expect(at(plain, -75, 0)).toBeGreaterThan(0.99);
      expect(at(plain, 125, 0)).toBe(0);
    }
  });
});
