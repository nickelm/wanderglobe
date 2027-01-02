/**
 * The map's path layer (WP-2.6 part E): footpaths and game trails from the
 * aligned record, simplified to the map's scale, under the tracks in the
 * Region band alone.
 */
import { describe, expect, it } from 'vitest';
import {
  buildPathOverlays,
  PATH_SIMPLIFY,
  PATH_STYLES,
  TRACK_STYLE,
} from '../src/render/map/infra/pathModel';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import type { Alignments } from '../src/world/networks/alignments';
import { PathClass } from '../src/world/graph/graph';
import { laidRoads, ROAD_SIMPLIFY } from '../src/render/map/infra/roadLines';

const R = 500_000;
const FOOT = CLASS_KEYS.indexOf('footpath');
const TRAIL = CLASS_KEYS.indexOf('trail');

/** A unit direction `meters` east along the equator from (0, 0, 1), `north` m to its left. */
function dirAt(meters: number, north = 0): [number, number, number] {
  const t = meters / R;
  const p: [number, number, number] = [Math.sin(t), north / R, Math.cos(t)];
  const l = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / l, p[1] / l, p[2] / l];
}

/** One stored link: unit directions become the record's origin + offsets (m). */
function link(dirs: [number, number, number][]): {
  origin: [number, number, number];
  offsets: number[][];
} {
  const origin: [number, number, number] = [dirs[0]![0] * R, dirs[0]![1] * R, dirs[0]![2] * R];
  return {
    origin,
    offsets: dirs.map((d) => [d[0] * R - origin[0], d[1] * R - origin[1], d[2] * R - origin[2]]),
  };
}

/** A record of one road link and two path links: a straight footpath with a
 * wiggle under the simplification, a trail with a wiggle far over it. */
function record(): Alignments {
  const road = link([dirAt(0), dirAt(300), dirAt(600)]);
  const foot = link([dirAt(0), dirAt(300, 30), dirAt(600)]);
  const trail = link([dirAt(0), dirAt(300, 400), dirAt(600)]);
  const links = [
    { network: NETWORK.Road, cls: CLASS_KEYS.indexOf('main'), ...road },
    { network: NETWORK.Path, cls: FOOT, ...foot },
    { network: NETWORK.Path, cls: TRAIL, ...trail },
  ];
  const offsets = new Uint32Array(links.length + 1);
  let n = 0;
  let o = 0;
  const origin = new Float64Array(links.length * 3);
  const offset: number[] = [];
  const cls: number[] = [];
  for (let k = 0; k < links.length; k++) {
    const l = links[k]!;
    offsets[k] = o;
    origin.set(l.origin, k * 3);
    for (const p of l.offsets) {
      offset.push(p[0]!, p[1]!, p[2]!);
      cls.push(l.cls);
      o++;
    }
    n++;
  }
  offsets[links.length] = o;
  return {
    version: 10,
    radius: R,
    count: n,
    network: Uint8Array.from(links.map((l) => l.network)),
    line: new Int32Array(n),
    offsets,
    origin,
    offset: Float32Array.from(offset),
    design: new Float32Array(o),
    ground: new Float32Array(o),
    structure: new Uint8Array(o),
    cls: Uint8Array.from(cls),
    fellBack: new Uint16Array(n),
    forced: new Uint16Array(n),
    unrouted: new Uint16Array(n),
    ms: 0,
    tiles: 0,
    crossings: new Float64Array(0),
    crossingLink: new Int32Array(0),
    crossingBridge: new Int32Array(0),
  };
}

describe('the map path layer (WP-2.6 part E)', () => {
  const o = buildPathOverlays(record());

  it('draws each path link once in the Region band, and nothing else of the record', () => {
    expect(o.marks).toEqual([]);
    expect(o.lines).toHaveLength(2);
    for (const l of o.lines) {
      expect(l.layer).toBe('paths');
      expect(l.bands).toEqual(['region']);
      expect(l.style.casing).toBe(0);
      expect(l.style.dash).toBeGreaterThan(0);
      expect(l.style.roundEnds).toBe(false);
    }
  });

  it('draws the fainter trail under the footpath, both finer than the tracks', () => {
    const [trail, foot] = o.lines;
    expect(trail!.style.width).toBe(PATH_STYLES[PathClass.Trail]!.width);
    expect(foot!.style.width).toBe(PATH_STYLES[PathClass.Footpath]!.width);
    expect(trail!.style.width).toBeLessThan(foot!.style.width);
    // The map's smallest routes: under the tracks in ink as well as order.
    expect(foot!.style.width).toBeLessThan(TRACK_STYLE.width);
    expect(trail!.style.width).toBeLessThan(TRACK_STYLE.width);
    expect(trail!.style.duty).toBeLessThan(foot!.style.duty);
  });

  it('simplifies to the map scale: a wiggle under the tolerance goes, one far over stays', () => {
    const [trail, foot] = o.lines;
    // The footpath's 30 m wiggle is under PATH_SIMPLIFY: two points, the ends.
    expect(foot!.points.length / 3).toBe(2);
    const a = [foot!.points[0]!, foot!.points[1]!, foot!.points[2]!];
    const b = [foot!.points[3]!, foot!.points[4]!, foot!.points[5]!];
    expect(Math.abs(a[1])).toBeLessThan(1e-6);
    expect(Math.abs(b[1])).toBeLessThan(1e-6);
    expect(Math.atan2(b[0], b[2])).toBeCloseTo(600 / R, 10);
    // The trail's 400 m wiggle is far over: it stays.
    expect(trail!.points.length / 3).toBe(3);
    const mid = [trail!.points[3]!, trail!.points[4]!, trail!.points[5]!];
    expect(mid[1]).toBeGreaterThan(300 / R);
    expect(PATH_SIMPLIFY).toBeGreaterThanOrEqual(30);
    expect(PATH_SIMPLIFY).toBeLessThan(400);
  });
});

describe('the laid roads on the map (WP-2.295)', () => {
  it('follow the record within the error, at their own heights, the ends kept', () => {
    const al = record();
    al.design.set([120, 150, 180]);
    const laid = laidRoads(al);
    // The record's one road; the paths are not its business.
    expect([...laid.keys()]).toEqual([0]);
    const [line] = laid.get(0)!;
    // Straight: its middle goes.
    expect(line!.points.length).toBe(6);
    expect([...line!.heights]).toEqual([120, 180]);
  });

  it('keeps a bend, and points of its own on a long straight', () => {
    const al = record();
    // The second road point 200 m off the chord.
    al.offset[3 + 1] = 200;
    expect(laidRoads(al).get(0)![0]!.points.length / 3).toBe(3);
    expect(ROAD_SIMPLIFY).toBeLessThan(200);
    const long = record();
    for (let i = 0; i < 9; i++) long.offset[i] = long.offset[i]! * 10;
    const kept = laidRoads(long).get(0)![0]!.points.length / 3;
    expect(kept).toBe(3);
  });
});
