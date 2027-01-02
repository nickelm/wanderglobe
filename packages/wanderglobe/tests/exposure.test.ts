/**
 * The banks' exposure (WP-2.95b, D-589 (c)): the shading's twin of the stack's organic shoulder
 * finds a carved bank's slope, its cut or fill and its rock face from the road's own design, at
 * any level drawn; the rock threshold by rock (D-591); the spike check's crease floor (D-587).
 */
import { describe, expect, it } from 'vitest';
import {
  CARVE,
  CARVE_WORDS,
  CARVING,
  CORRIDOR_BANKS,
  roadOrganic,
  runOf,
  TerrainEdits,
} from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import {
  bankCreaseFloor,
  bankReach,
  EXPOSURE_RECORD_WORDS,
  EXPOSURE_SEGMENT_WORDS,
  exposureAt,
  packSegment,
  roadExposure,
  rockBare,
  rockFaceFull,
  ROCK_BARE,
} from '../src/world/edits/exposure';
import { RockKind } from '../src/world/geology/rocks';
import { frame, R } from './helpers/tunnelSample';

const N = 61;

function road(kind: RockKind, design: number, cover = 0): CorridorEdit {
  const pts: number[] = [];
  const el: number[] = [];
  const carve = new Float64Array(N * CARVE_WORDS);
  const k = CARVING[kind]!;
  const ck = CARVING[RockKind.Till]!;
  for (let i = 0; i < N; i++) {
    const q = frame.toSphere(-600 + 20 * i, 0);
    pts.push(q.x, q.y, q.z);
    el.push(design);
    const c = i * CARVE_WORDS;
    carve[c] = runOf(k.faceDeg);
    carve[c + 1] = cover > 0 ? runOf(ck.faceDeg) : carve[c]!;
    carve[c + 2] = cover > 0 ? ck.fillRun : k.fillRun;
    carve[c + 3] = cover;
    carve[c + 4] = cover > 0 ? CARVE.berm : 0;
    carve[c + 5] = k.bench;
    carve[c + 6] = cover > 0 ? ck.crest : k.crest;
  }
  return {
    points: Float64Array.from(pts),
    elevation: Float64Array.from(el),
    halfWidth: 4,
    ...CORRIDOR_BANKS,
    reach: 4 + 40 * 3 + CORRIDOR_BANKS.fade + 2,
    priority: 2,
    organic: { ...roadOrganic(1983, 7, 2), age: 0.3 },
    carve,
    source: { link: 0, first: 0 },
  };
}

/** Level ground at 200 m. */
const flat = () => 200;

function setup(c: CorridorEdit) {
  const edits = new TerrainEdits({ radius: R, corridors: [c] });
  const ex = roadExposure(N, [c], R);
  const ground = new Float64Array(N).fill(200);
  const seg = new Float32Array(EXPOSURE_SEGMENT_WORDS);
  // The segment from x = 0 to x = 20 (points 30 and 31).
  expect(packSegment(ex, 30, ground, seg, 0)).toBe(true);
  const at = (x: number, y: number) => edits.apply(frame.toSphere(x, y), flat());
  const exp = (y: number) => exposureAt(seg, 0, ex.records, 0, Math.abs(y), 0.5, at(10, y));
  return { at, exp, seg, ex };
}

describe('the banks’ exposure', () => {
  it('finds a granite cut’s face, steep and rock, and none beyond its crest', () => {
    const { at, exp } = setup(road(RockKind.Granite, 188));
    let onFace = 0;
    let agree = 0;
    for (let y = 4.5; y < 40; y += 0.25) {
      const truth = (at(10, y + 0.1) - at(10, y - 0.1)) / 0.2;
      const e = exp(y);
      if (truth > 1 && at(10, y) < 199.5) {
        onFace++;
        expect(e.cut).toBeGreaterThan(0.9);
        expect(e.rock).toBeGreaterThan(0.5);
        if (Math.abs(e.steep - truth) < 0.25 * truth) agree++;
      }
      // Well past the crest the ground is level and nothing is exposed.
      if (at(10, y) > 199.99 && at(10, y - 3) > 199.99) expect(e.steep).toBeLessThan(0.05);
    }
    expect(onFace).toBeGreaterThan(8);
    expect(agree / onFace).toBeGreaterThan(0.8);
  });

  it('reads a fill as made ground, never rock', () => {
    const { at, exp } = setup(road(RockKind.Granite, 206));
    let onBank = 0;
    for (let y = 4.5; y < 30; y += 0.25) {
      const truth = Math.abs(at(10, y + 0.1) - at(10, y - 0.1)) / 0.2;
      const e = exp(-y);
      if (truth > 0.5 && at(10, y) > 200.5) {
        onBank++;
        expect(e.fill).toBeGreaterThan(0.9);
        expect(e.cut).toBe(0);
        expect(e.rock).toBe(0);
        expect(e.rubble).toBe(1);
        expect(Math.abs(e.steep - truth)).toBeLessThan(0.25 * truth + 0.05);
      }
    }
    expect(onBank).toBeGreaterThan(8);
  });

  it('heaps a low bank of soil, not of broken rock', () => {
    const { at, exp } = setup(road(RockKind.Granite, 201.2));
    let onBank = 0;
    for (let y = 4.5; y < 12; y += 0.1) {
      const e = exp(-y);
      if (e.fill > 0.9 && at(10, y) > 200.2) {
        onBank++;
        expect(e.rubble).toBe(0);
      }
    }
    expect(onBank).toBeGreaterThan(0);
  });

  it('shows the rock under a cover’s rockhead and the cover above it', () => {
    const { at, exp } = setup(road(RockKind.Limestone, 180, 6));
    let rock = 0;
    let cover = 0;
    for (let y = 4.5; y < 50; y += 0.25) {
      const e = exp(y);
      const rise = at(10, y) - 180;
      if (e.cut > 0.9 && rise < 20 - 6 - 1) {
        rock++;
        expect(e.rock).toBeGreaterThan(0.5);
      }
      if (e.cut > 0.9 && rise > 20 - 6 + 1 && at(10, y) < 199) {
        cover++;
        expect(e.rock).toBeLessThan(0.5);
      }
    }
    expect(rock).toBeGreaterThan(2);
    expect(cover).toBeGreaterThan(4);
  });

  it('follows a sidelong cut to its true crest and its rockhead', () => {
    const c = road(RockKind.Basalt, 180, 12);
    const edits = new TerrainEdits({ radius: R, corridors: [c] });
    const ex = roadExposure(N, [c], R);
    const seg = new Float32Array(EXPOSURE_SEGMENT_WORDS);
    // The ground rises 0.3 across the road; the alignment knows its centerline's 200 m only.
    packSegment(ex, 30, new Float64Array(N).fill(200), seg, 0);
    const ground = (y: number) => 200 + 0.3 * y;
    const at = (y: number) => edits.apply(frame.toSphere(10, y), ground(y));
    let n = 0;
    let close = 0;
    for (let y = 5; y < 70; y += 0.5) {
      const truth = Math.abs(at(y + 0.25) - at(y - 0.25)) / 0.5;
      const e = exposureAt(seg, 0, ex.records, 0, y, 0.5, at(y));
      if (ground(y) - at(y) < 0.5) continue;
      n++;
      if (Math.abs(e.steep - truth) < 0.1 * truth + 0.02) close++;
      // The rock face below the rockhead (the ground less the 12 m of cover), the cover above.
      const hr = ground(y) - 12 - 180;
      if (at(y) - 180 < hr - 1) expect(e.rock).toBeGreaterThan(0.5);
      if (at(y) - 180 > hr + 1) expect(e.rock).toBeLessThan(0.5);
    }
    expect(n).toBeGreaterThan(60);
    expect(close / n).toBeGreaterThan(0.9);
  });

  it('stays off the formation', () => {
    const { exp } = setup(road(RockKind.Granite, 188));
    for (const y of [0, 1, 2.5, 3.9]) expect(exp(y).steep).toBe(0);
  });

  it('leaves records whole and segments without a corridor empty', () => {
    const c = road(RockKind.Shale, 190);
    const ex = roadExposure(N + 5, [c], R);
    expect(ex.records.length).toBe(EXPOSURE_RECORD_WORDS);
    const seg = new Float32Array(EXPOSURE_SEGMENT_WORDS);
    expect(packSegment(ex, N - 1, new Float64Array(N + 5), seg, 0)).toBe(false);
    expect(packSegment(ex, N + 2, new Float64Array(N + 5), seg, 0)).toBe(false);
    expect(seg.every((v) => v === 0)).toBe(true);
  });
});

describe('the rock threshold by rock', () => {
  it('keeps 0.52 where no rock is known, lowers it on soft rock and raises it on hard', () => {
    expect(rockBare(RockKind.None)).toBeCloseTo(ROCK_BARE, 9);
    expect(rockBare(99)).toBe(ROCK_BARE);
    expect(rockBare(RockKind.Shale)).toBeLessThan(ROCK_BARE);
    expect(rockBare(RockKind.Granite)).toBeGreaterThan(ROCK_BARE);
    // A face is whole by 0.9 · tan faceDeg, at most 1.2: gentler on rocks of gentle faces.
    expect(rockFaceFull(RockKind.Granite)).toBe(1.2);
    expect(rockFaceFull(RockKind.Shale)).toBeLessThan(0.7);
    for (let k = 0; k < 21; k++) expect(rockFaceFull(k)).toBeGreaterThan(rockBare(k) * 0.5);
  });
});

describe('the banks’ crease floor and reach', () => {
  it('takes twice the steepest run’s slope, never under the floor', () => {
    const { seg } = setup(road(RockKind.Limestone, 188));
    expect(bankCreaseFloor(seg, 0, 2)).toBeCloseTo(2 / runOf(82), 3);
    const none = new Float32Array(EXPOSURE_SEGMENT_WORDS);
    expect(bankCreaseFloor(none, 0, 2)).toBe(2);
  });

  it('reaches a granite cut’s crest, a sand cut farther, a fill by its run', () => {
    const c = new Float64Array(CARVE_WORDS);
    const g = CARVING[RockKind.Granite]!;
    c.set([runOf(g.faceDeg), runOf(g.faceDeg), g.fillRun, 0, 0, g.bench, g.crest]);
    const granite = bankReach(188, 200, c, 0, 1, 1.5, 1);
    const s = new Float64Array(CARVE_WORDS);
    const d = CARVING[RockKind.DuneSand]!;
    s.set([runOf(d.faceDeg), runOf(d.faceDeg), d.fillRun, 0, 0, 0, d.crest]);
    expect(bankReach(188, 200, s, 0, 1, 1.5, 1)).toBeGreaterThan(granite + 20);
    expect(bankReach(212, 200, c, 0, 1, 1.5, 1)).toBeGreaterThan(12 * 1.3);
    expect(bankReach(200, 200.1, c, 0, 1, 1.5, 1)).toBe(0);
  });
});
