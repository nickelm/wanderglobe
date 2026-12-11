/**
 * The bores' rock hold (WP-2.89): the raised ground over a tunnel's tube. The
 * hold is a pure raise to the crown plus a margin of rock within a capsule
 * round the bore's line, ramping in from each mouth's face and fading out
 * laterally; above the cap and beyond the reach it does nothing.
 */
import { describe, expect, it } from 'vitest';
import {
  boreHoldRaise,
  boreSegments,
  BORE_HOLD,
  BORE_MAX_SEGMENT,
  BORE_SEGMENT_FIELDS,
} from '../src/world/edits/boreHold';
import type { BoreHoldEdit } from '../src/world/edits/boreHold';
import { terrainEditsFor } from '../src/world/edits';
import { offsetPoint } from '../src/world/edits/frame';
import { Vec3d } from '../src/core/vec3d';

const R = 500_000;
/** A unit direction straight up from the sphere; the bore runs east through it. */
const up = new Vec3d(0, 1, 0);
const EAST = Math.PI / 2;

/** A straight bore along the east axis, `len` m, its floor at `floor` m. */
function bore(len: number, floor: number): BoreHoldEdit {
  const a = offsetPoint(up, EAST, -len / 2, 0, R);
  const b = offsetPoint(up, EAST, len / 2, 0, R);
  return {
    points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
    elevation: Float64Array.from([floor, floor]),
    s: Float64Array.from([0, len]),
    portals: [0, len],
    halfWidth: 7,
    crown: 6,
  };
}

/** The direction `d` m north of the bore's middle (across it). */
const across = (d: number): Vec3d => offsetPoint(up, 0, d, 0, R);
/** The direction `x` m east of the bore's middle (along it). */
const along = (x: number): Vec3d => offsetPoint(up, EAST, x, 0, R);
/** Every segment of a table, as the tile lists hand them to the raise. */
const ids = (seg: Float64Array): number[] =>
  Array.from({ length: seg.length / BORE_SEGMENT_FIELDS }, (_, i) => i);

describe('boreHold', () => {
  it('splits the line into chords no longer than BORE_MAX_SEGMENT', () => {
    const seg = boreSegments([bore(1000, 100)], R);
    // A 1000 m line becomes 4 chords of 250 m; each is one record.
    expect(seg.length / BORE_SEGMENT_FIELDS).toBe(Math.ceil(1000 / BORE_MAX_SEGMENT));
    const all = ids(seg);
    const a = all.map((s) => seg[s * BORE_SEGMENT_FIELDS + 11]!);
    expect(Math.min(...a)).toBeGreaterThan(0);
  });

  it('raises the ground to the cap within the capsule and no further', () => {
    const seg = boreSegments([bore(1000, 100)], R);
    const id = ids(seg);
    const cap = 100 + 6 + BORE_HOLD.margin;
    // Over the bore's line, 40 m under the cap: raised to the cap.
    expect(boreHoldRaise(seg, id, up, cap - 40, R)).toBeCloseTo(cap, 6);
    // Just over the cap: untouched, and never lowered.
    expect(boreHoldRaise(seg, id, up, cap + 0.5, R)).toBeCloseTo(cap + 0.5, 6);
    expect(boreHoldRaise(seg, id, up, cap + 5, R)).toBeCloseTo(cap + 5, 6);
  });

  it('fades out laterally and stays silent beyond its reach', () => {
    const seg = boreSegments([bore(1000, 100)], R);
    const id = ids(seg);
    const cap = 100 + 6 + BORE_HOLD.margin;
    const under = cap - 30;
    const r0 = 7 + BORE_HOLD.capExtra;
    // At the cap's radius the hold is still full; into the fade, part; past the reach, none.
    expect(boreHoldRaise(seg, id, across(r0), under, R)).toBeCloseTo(cap, 3);
    const fading = boreHoldRaise(seg, id, across(r0 + BORE_HOLD.fade * 0.4), under, R);
    expect(fading).toBeGreaterThan(under + 1);
    expect(fading).toBeLessThan(cap - 5);
    expect(boreHoldRaise(seg, id, across(r0 + BORE_HOLD.fade + 5), under, R)).toBeCloseTo(
      under,
      6,
    );
  });

  it("ramps in from each mouth's face", () => {
    const len = 1000;
    const b = bore(len, 100);
    b.portals = [200, 800];
    const seg = boreSegments([b], R);
    const id = ids(seg);
    const cap = 100 + 6 + BORE_HOLD.margin;
    const under = cap - 30;
    // At the faces the hold does nothing; `alongFade` in from each, it is full.
    expect(boreHoldRaise(seg, id, along(-len / 2 + 200), under, R)).toBeCloseTo(under, 6);
    expect(
      boreHoldRaise(seg, id, along(-len / 2 + 200 + BORE_HOLD.alongFade), under, R),
    ).toBeCloseTo(cap, 3);
    expect(boreHoldRaise(seg, id, along(len / 2 - 200), under, R)).toBeCloseTo(under, 6);
  });

  it('splits long chords so the cap follows the line', () => {
    const len = 1200;
    const b = bore(len, 100);
    // The middle point's floor 30 m lower: a sag the chords must follow.
    const a = offsetPoint(up, EAST, -len / 2, 0, R);
    const m = offsetPoint(up, EAST, 0, 0, R);
    const z = offsetPoint(up, EAST, len / 2, 0, R);
    b.points = Float64Array.from([a.x, a.y, a.z, m.x, m.y, m.z, z.x, z.y, z.z]);
    b.elevation = Float64Array.from([100, 70, 100]);
    b.s = Float64Array.from([0, len / 2, len]);
    const seg = boreSegments([b], R);
    const id = ids(seg);
    // Two chords of 600 m, each split at BORE_MAX_SEGMENT.
    expect(id.length).toBe(2 * Math.ceil(len / 2 / BORE_MAX_SEGMENT));
    const midCap = 70 + 6 + BORE_HOLD.margin;
    expect(boreHoldRaise(seg, id, up, 0, R)).toBeCloseTo(midCap, 3);
    const quarter = boreHoldRaise(seg, id, along(-len / 4), 0, R);
    expect(quarter).toBeGreaterThan(midCap);
    expect(quarter).toBeLessThan(100 + 6 + BORE_HOLD.margin);
  });

  it('reads through the one height function (terrainEditsFor, D-111)', () => {
    const edits = terrainEditsFor({ radius: R, bores: [bore(1000, 100)] });
    const cap = 100 + 6 + BORE_HOLD.margin;
    expect(edits.apply(up, cap - 40)).toBeCloseTo(cap, 6);
    expect(edits.apply(up, cap + 5)).toBeCloseTo(cap + 5, 6);
    // No bores, no edit.
    const none = terrainEditsFor({ radius: R });
    expect(none.apply(up, cap - 40)).toBeCloseTo(cap - 40, 6);
  });
});
