/**
 * The mouths' terraform (WP-2.89, D-475): the hillside round a portal cut under its graded
 * shoulder — the anisotropic cap of `world/edits/mouth.ts` — over the sample road's ridge
 * (a plateau 29 m over the floor beside the mouth, the very shape that tore wedges), as the
 * one height function reads it (D-111). The GPU twin runs in tests/gpu (gpuEdits).
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { corridorAt, CORRIDOR_SEGMENT_FIELDS, corridorSegments } from '../src/world/edits/corridor';
import { mouthAt, mouthCut, prepareMouth, TERRAFORM } from '../src/world/edits/mouth';
import { terrainEditsFor } from '../src/world/edits';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { frame, R, sampleAlignments, STRAIGHT } from './helpers/tunnelSample';
import { tunnelDirection, tunnelFloor, tunnelRecords } from '../src/world/networks/tunnels';
import type { SampleRoad } from './helpers/tunnelSample';

/** The terrain of a sample road, as the one height function composes it: corridors, then the mouths. */
function surfaceOf(al: Alignments, road: SampleRoad, withMouths = true) {
  const corridors = alignmentCorridors(al, null);
  const seg = corridorSegments(corridors);
  const ids: number[][] = corridors.map(() => []);
  for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
    ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
  const mouths = withMouths ? mouthTerraform(al).map((m) => prepareMouth(m, R)) : [];
  return (d: Readonly<Vec3d>) => {
    const [x, y] = frame.toPlane(d);
    let h = road.ground(x, y);
    for (const list of ids) {
      const e = corridorAt(seg, list, d, h, R);
      if (e) h += (e.target - h) * e.weight;
    }
    for (const m of mouths) h = mouthCut(m, d, h, R);
    return h;
  };
}

describe('the mouths’ terraform (D-475)', () => {
  const al = sampleAlignments(STRAIGHT);
  const edits = mouthTerraform(al);
  const surface = surfaceOf(al, STRAIGHT);
  const plain = surfaceOf(al, STRAIGHT, false);
  const at = (x: number, y: number) => frame.toSphere(x, y);
  const floor = 100;
  // The mouth's bench: the cone's formation (main: the class's own 7 m).
  const w = 7;
  // The ridge stands 32.5 m over the floor at the entry's apex, so the shoulder reaches its cap.
  const skirt = TERRAFORM.reach;

  it('gives each of the sample tunnel’s two mouths one edit', () => {
    expect(edits).toHaveLength(2);
    const [entry, exit] = edits;
    // The apexes stand `foot` outside each face: the run's first tunnel point at the entry,
    // the neighbor past its last point at the exit (where the portals' arcs place them).
    expect(frame.toPlane(entry!.apex)[0]).toBeCloseTo(-160, 4);
    expect(frame.toPlane(exit!.apex)[0]).toBeCloseTo(170, 4);
    expect(entry!.floor).toBe(floor);
    expect(entry!.halfWidth).toBe(w);
    expect(entry!.skirt).toBe(skirt);
  });

  it('never cuts along the bore, so the cone’s closure and the discard stand as they were', () => {
    // Along the axis into the hill the cap reaches no further than the bench: the surface is
    // the corridors’ alone, exactly (D-456’s passage still covers the cone’s 1:1 crossing).
    for (let x = -158; x <= -128; x += 2) {
      const d = at(x, 0);
      expect(surface(d)).toBe(plain(d));
    }
  });

  it('keeps the road, its bench and the approach untouched', () => {
    // The cut is a pure min: the road’s formation and everything under the cap stand.
    for (const [x, y] of [
      [-160, 0],
      [-160, 3],
      [-200, 0],
      [-130, 2],
    ] as const) {
      const d = at(x, y);
      expect(surface(d)).toBe(plain(d));
    }
  });

  it('grades the hillside beside the mouth into a 1 : 4 shoulder', () => {
    // Beside the entry’s apex the plateau (32 m over the floor) flares at the shoulder’s run
    // from the bench’s rim, not the cone’s 1 : 1: at 10 m out the ground stands 0.75 m over
    // the floor, at 20 m 3.25 m.
    expect(surface(at(-160, 10))).toBeCloseTo(floor + (10 - w) / TERRAFORM.run, 5);
    expect(surface(at(-160, -10))).toBeCloseTo(floor + (10 - w) / TERRAFORM.run, 5);
    expect(surface(at(-160, 20))).toBeCloseTo(floor + (20 - w) / TERRAFORM.run, 5);
    // The cone alone would have cut 1 : 1: 3 m and 13 m over the floor there.
    expect(plain(at(-160, 10))).toBeCloseTo(floor + 10 - w, 5);
    expect(plain(at(-160, 20))).toBeCloseTo(floor + 20 - w, 5);
  });

  it('blends back into the hillside at the shoulder’s rim, without a step', () => {
    // From the bench out to the natural plateau the surface rises and never falls, and it
    // reaches the natural ground within the rim’s fade of the shoulder’s reach.
    let prev = -Infinity;
    for (let y = 1; y <= 80; y += 1) {
      const s = surface(at(-160, y));
      expect(s).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = s;
    }
    expect(surface(at(-160, w + skirt + TERRAFORM.fade + 1))).toBeCloseTo(
      STRAIGHT.ground(-160, 0),
      5,
    );
  });

  it('reads through the one height function (terrainEditsFor, D-111)', () => {
    const edits2 = terrainEditsFor({
      radius: R,
      corridors: alignmentCorridors(al, null),
      mouths: mouthTerraform(al),
    });
    for (const [x, y] of [
      [-160, 10],
      [-160, 20],
      [-155, 6],
      [-150, 0],
    ] as const) {
      const d = at(x, y);
      const h = STRAIGHT.ground(x, y);
      expect(edits2.apply(d, h)).toBeCloseTo(surface(d), 6);
    }
  });

  it('follows the road’s climb out behind the apex, and never cuts below the floor', () => {
    // A mouth whose road climbs away from the tunnel at 8%: behind the apex the cap rides
    // up with it, so the approach’s bench (its own design, the corridor’s target) is never
    // shaved into a dip. Straight at the sample’s flat road the climb is 0.
    expect(edits[0]!.gradeOut).toBe(0);
    const climbing = prepareMouth(
      {
        apex: frame.toSphere(-160, 0),
        axis: frame.toSphere(-150, 0).sub(frame.toSphere(-160, 0)).normalize(),
        floor,
        gradeOut: 0.08,
        halfWidth: w,
        skirt,
        fade: TERRAFORM.fade,
      },
      R,
    );
    for (const s of [3, 7, 12, 20, 30]) {
      const behind = mouthAt(climbing, at(-160 - s, 0), R);
      expect(behind).not.toBeNull();
      // Behind: the floor plus the road’s own climb (and the shoulder beyond the bench).
      expect(behind!.cap).toBeCloseTo(floor + s * 0.08 + Math.max(0, s - w) / TERRAFORM.run, 5);
    }
    // Ahead, into the hill: the terraform is bench-only on the bore’s axis (the cone and
    // the discard own the ground past it), and the climb never lowers the cone’s closure.
    expect(mouthAt(climbing, at(-157, 0), R)!.cap).toBeCloseTo(floor, 5);
    expect(mouthAt(climbing, at(-152, 0), R)).toBeNull();
    expect(mouthAt(climbing, at(-148, 0), R)).toBeNull();
    // The cap never falls below the floor, anywhere in the mouth’s reach.
    for (let a = 0; a < 360; a += 15)
      for (const r of [0, 3, 7, 12, 20, 30, 45]) {
        const at2 = mouthAt(
          climbing,
          frame.toSphere(
            -160 + r * Math.cos((a * Math.PI) / 180),
            r * Math.sin((a * Math.PI) / 180),
          ),
          R,
        );
        if (at2) expect(at2.cap).toBeGreaterThanOrEqual(floor - 1e-9);
      }
  });
});

describe('the mouth meets the graded floor at the face (WP-2.91, D-511)', () => {
  // A road climbing at 20% under a hill: the bore's floor climbs into the hill at the entry
  // and falls into it at the exit. The cone's end once held the apex's elevation level, so at
  // the face, `foot` m further in, the ground and the floor disagreed by grade × foot.
  const STEEP: SampleRoad = {
    from: -320,
    to: 320,
    y: () => 0,
    ground: (x) => 100 + 0.2 * x + 60 * Math.exp(-((x / 200) ** 2)),
    design: (x) => 100 + 0.2 * x,
  };
  const al = sampleAlignments(STEEP);
  const t = tunnelRecords(al)[0]!;
  const edits = terrainEditsFor({
    radius: R,
    corridors: alignmentCorridors(al, null),
    mouths: mouthTerraform(al),
  });
  const ground = (d: Readonly<Vec3d>) => {
    const [x, y] = frame.toPlane(d);
    return STEEP.ground(x, y);
  };

  it('stands the ground at the floor across the face, climbing in or falling in', () => {
    expect(mouthTerraform(al).map((m) => m.gradeIn)).toEqual([expect.closeTo(0.2, 3), 0]);
    for (const end of [0, 1] as const) {
      const face = t.portals[end];
      const c = tunnelDirection(t, face);
      const [x] = frame.toPlane(c);
      for (const y of [-4, 0, 4]) {
        const d = frame.toSphere(x, y);
        expect(Math.abs(edits.apply(d, ground(d)) - tunnelFloor(t, face))).toBeLessThan(0.02);
      }
    }
  });
});
