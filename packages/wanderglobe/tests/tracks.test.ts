/**
 * The graph's tracks laid on the ground (WP-2.191a, D-1220): where they begin and end, the list they
 * are laid by, two ruts with grass between them, the fords and footbridges, and the map.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { TRACK_CODE } from '../src/render/world/infra/causeways';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { GAUGE } from '../src/render/world/infra/roadProfile';
import {
  buildDashOverlays,
  buildPathOverlays,
  PATH_STYLES,
  TRACK_STYLE,
} from '../src/render/map/infra/pathModel';
import { VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import {
  alignedPoint,
  firstLinks,
  packAlignments,
  withoutTracks,
} from '../src/world/networks/alignments';
import { NETWORK, pathLink } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { linkTasks } from '../src/world/networks/tasks';
import { trackEnds, tracksAtSettlements } from '../src/world/networks/trackEnds';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { bridgeRecords, fordRecords } from '../src/world/structures/bridgeRecords';
import { RoadLines } from '../src/world/query/roads';
import { buildWorld } from '../src/world/worldBuild';
import { markPlan } from './helpers/pathSample';

const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid: new CubeGrid(128) });
const g = w.graph;
const R = g.radius;
const ends = trackEnds(g, null, R);
const at = tracksAtSettlements(g);
const point = (p: ArrayLike<number>, i: number) =>
  new Vec3d(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);

const key = (p: ArrayLike<number>, i: number) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join();

describe('a track of the graph', () => {
  it('leaves each settlement at its edge, on the graph\u2019s bearing', () => {
    expect(g.tracks.count).toBeGreaterThan(500);
    const s = g.settlements;
    const of = new Map([...s.cells].map((_, i) => [key(s.points, i), i]));
    let seen = 0;
    ends.forEach((e, k) => {
      if (!e) return;
      const [a, b] = [g.tracks.offsets[k]!, g.tracks.offsets[k + 1]! - 1];
      for (const [end, p, other] of [
        [0, a, b],
        [1, b, a],
      ] as const) {
        const i = of.get(key(g.tracks.points, p));
        expect(((at[k]! >> end) & 1) === 1).toBe(i !== undefined);
        if (i === undefined) continue;
        seen++;
        const middle = point(s.points, i);
        const off = e[end].distanceTo(middle) * R;
        expect(off).toBeGreaterThan(5);
        // No farther out than the outline is drawn, and on the straight line to the other end.
        expect(off).toBeLessThanOrEqual(1.5 * builtUpRadius(s.population[i]!) + 1);
        const to = point(g.tracks.points, other);
        const chord = middle.distanceTo(to) * R;
        expect(off + e[end].distanceTo(to) * R - chord).toBeLessThan(0.5);
      }
    });
    expect(seen).toBeGreaterThan(500);
    expect(VILLAGE_MIN_POPULATION).toBeGreaterThan(0);
  });

  it('comes after the roads and the paths in the list, which keep their places', () => {
    const before = linkTasks(g, R, { paths: true });
    const all = linkTasks(g, R, { paths: true, tracks: null });
    expect(all.slice(0, before.length)).toEqual(before);
    const tracks = all.slice(before.length);
    expect(tracks).toHaveLength(ends.filter(Boolean).length);
    expect(tracks.every((t) => t.network === NETWORK.Track && t.cls === 'track')).toBe(true);
    all.forEach((t, id) => expect(t.id).toBe(id));
  });
});

const track = (wide = false) => pathLink({ ...markPlan('track', wide), line: 0 }, R);

describe('a laid track', () => {
  const al = packAlignments([track()], R, { ms: 0, tiles: 0 });
  const o = al.offsets[0]!;
  const e = al.offsets[1]!;
  const mid = Math.floor((o + e) / 2);
  const across = (m: number): Vec3d => {
    const [c, a, b] = [0, -1, 1].map((d) => alignedPoint(al, 0, mid + d)) as [Vec3d, Vec3d, Vec3d];
    const way = b.clone().sub(a).normalize();
    return c
      .clone()
      .addScaled(c.clone().cross(way).normalize(), m / R)
      .normalize();
  };

  it('is painted with its own code, and its ruts fade out at a settlement', () => {
    const scene = new InfraScene(g, R, al);
    const { count, data, codes } = scene.pathSegments;
    expect(count).toBeGreaterThan(2);
    const full = 2 * FORMATION_HALF_WIDTH.track;
    const widths: number[] = [];
    for (let i = 0; i < count; i++) {
      expect(codes![i]).toBe(TRACK_CODE);
      widths.push(data[i * 8 + 6]!, data[i * 8 + 7]!);
    }
    expect(Math.max(...widths)).toBeCloseTo(full, 6);
    expect(widths[0]! < 0.2 * full).toBe((at[0]! & 1) > 0);
    expect(widths.at(-1)! < 0.2 * full).toBe((at[0]! & 2) > 0);
    // The chords go on from one to the next.
    for (let i = 1; i < count; i++)
      expect([...data.slice(i * 8, i * 8 + 3)].map((v) => v.toFixed(9))).toEqual(
        [...data.slice(i * 8 - 5, i * 8 - 2)].map((v) => v.toFixed(9)),
      );
  });

  it('keeps trees and all cover off, and lets the cover stand beside it', () => {
    const scene = new InfraScene(g, R, al);
    expect(scene.isClear(across(0), false)).toBe(true);
    expect(scene.isClear(across(1.8), false)).toBe(true);
    expect(scene.isClear(across(0), false, 0, 'tall')).toBe(true);
    for (const side of [-1, 1]) {
      expect(scene.isClear(across((side * GAUGE) / 2), false, 0, 'grass')).toBe(true);
      expect(scene.isClear(across(side * 1.7), false, 0, 'grass')).toBe(false);
      expect(scene.isClear(across(side * 6), false)).toBe(false);
    }
    // Nor does a tuft stand in the cart's way: the middle's short grass is the grass layer's.
    expect(scene.isClear(across(0.1), true, 0, 'grass')).toBe(true);
  });

  it('fords a stream, crosses a wide one on a footbridge, and edits no ground', () => {
    const fords = fordRecords(al);
    expect(fords).toHaveLength(1);
    expect(fords[0]!.key).toMatch(/^t/);
    expect(bridgeRecords(al)).toHaveLength(0);
    const wide = packAlignments([track(true)], R, { ms: 0, tiles: 0 });
    expect(fordRecords(wide)).toHaveLength(0);
    const [bridge] = bridgeRecords(wide);
    expect(bridge!.foot).toBe(true);
    expect(bridge!.line.width).toBeCloseTo(2 * FORMATION_HALF_WIDTH.track, 6);
    for (let i = o; i < e; i++) expect(al.design[i]).toBe(al.ground[i]);
  });

  it('is known underfoot', () => {
    const roads = new RoadLines(al);
    const found = roads.at(across(0.3));
    expect(found).toBe('track');
    expect(roads.at(across(4))).toBeNull();
  });

  it('is a line on the map, over the paths, and a dash before', () => {
    const [line] = buildPathOverlays(al).lines;
    expect(line!.style).toBe(TRACK_STYLE);
    expect(line!.style.dash).toBe(0);
    const tasks = linkTasks(g, R, { paths: true, tracks: null }).filter(
      (t) => t.network !== NETWORK.Road,
    );
    const { lines } = buildDashOverlays(tasks);
    expect(lines).toHaveLength(tasks.length);
    expect(lines.at(-1)!.style).toMatchObject({
      color: TRACK_STYLE.color,
      width: TRACK_STYLE.width,
    });
    expect(lines.at(-1)!.style.dash).toBeGreaterThan(0);
    expect(PATH_STYLES).toHaveLength(3);
  });

  it('is left out of what the trails up the peaks are laid by', () => {
    const both = packAlignments(
      [pathLink({ ...markPlan('footpath', false), id: 0 }, R), { ...track(), id: 1 }],
      R,
      { ms: 0, tiles: 0 },
    );
    const without = withoutTracks(both);
    expect([...without.network]).toEqual([NETWORK.Path]);
    expect(firstLinks(both, 1).count).toBe(1);
    expect([...without.offset]).toEqual([...firstLinks(both, 1).offset]);
  });
});
