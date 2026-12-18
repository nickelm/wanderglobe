/**
 * WP-2.97a: the joins between the terrain and a portal's fixed geometry, hidden by overlap. The
 * terrain's opening into the hill lies inside the lining's extrados along its whole reach (D-635);
 * the paved floor before a face is edged by kerbs whose inner face stands inside the discard
 * box's side and skirted `PAVING.skirt` m under the floor along both edges and across both ends
 * (D-634); the headwall and the wing walls stand 5 m into the ground (D-636). The drawn ground of
 * real worlds against these figures is measured by tools/joins.preview.ts.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { insideOpening, OPENING_KIND } from '../src/world/edits/openings';
import type { SeamHeight } from '../src/world/edits/seams';
import { LINING, liningSurfaces, seamMouth } from '../src/render/world/infra/portalLining';
import {
  boreProfile,
  pavedFloor,
  pavedStations,
  PAVING,
  wingWallPlacement,
  WING,
} from '../src/render/world/infra/tunnelKit';
import { buildModel } from '../src/render/common/models/builder';
import { modelSpec } from '../src/render/common/models/library';
import { MATERIAL } from '../src/workers/materialKit';
import {
  mouthOpenReach,
  portalSeam,
  seamHoles,
  TUNNEL,
  tunnelFloor,
  tunnelFrame,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';

/** The ground before the face of `t`'s portal `end`, rising `slope` : 1 into the hill. */
function rampAt(t: TunnelRecord, end: 0 | 1, slope: number): SeamHeight {
  const face = t.portals[end];
  const dir = end === 0 ? 1 : -1;
  const o = tunnelPoint(t, face, R);
  const f = tunnelFrame(t, face).f.scale(dir);
  const floor = tunnelFloor(t, face);
  return (d) => {
    const along = d.clone().scale(R).sub(o).dot(f);
    return floor + slope * Math.max(0, along);
  };
}

describe('the lining covers the terrain’s opening (D-635)', () => {
  for (const [name, road, slope] of [
    ['straight, 1 : 1', STRAIGHT, 1],
    ['winding, 1 : 1', WINDING, 1],
    ['straight, 1 : 4 (a hole past the kit’s 15 m)', STRAIGHT, 0.25],
  ] as const)
    it(`keeps every point the ground opens at within the extrados (${name})`, () => {
      const t = tunnelRecords(sampleAlignments(road))[0]!;
      for (const end of [0, 1] as const) {
        const traced = portalSeam(t, 0, end, R, rampAt(t, end, slope))!;
        const m = seamMouth(t, end, R, traced.seam)!;
        const holes = seamHoles([t], R, [traced.seam]);
        const reach = mouthOpenReach(t, holes[2 * 0 + end]);
        const cover = reach + LINING.coverPast;
        const ring = boreProfile(t.halfWidth).map(([u, v]) => [u, v] as [number, number]);
        const L = liningSurfaces(t, m, R, ring, m.depth, cover);
        // The extrados runs the opening's whole reach and a little more.
        const gMax = Math.max(...L.extrados.flat().map((v) => v.g));
        expect(gMax).toBeGreaterThanOrEqual(reach);
        expect(gMax).toBeCloseTo(cover, 6);
        // Every point of the bore's openings at this mouth (not its apron's or cutting's boxes)
        // lies inside the cutter's surface pushed out by the extrados' thickness: the hole's edge
        // falls within the lining's stone, never past it.
        const o = tunnelMouthSegments([t], R, holes);
        const face = t.portals[end];
        const dir = end === 0 ? 1 : -1;
        const plug = end;
        let inside = 0;
        for (let g = 0.25; g < reach; g += 0.5)
          for (let u = -t.halfWidth - 0.5; u <= t.halfWidth + 0.5; u += 0.25)
            for (let v = -0.5; v < 7.5; v += 0.25) {
              const s = face + dir * g;
              const p = tunnelPoint(t, s, R, v).addScaled(tunnelFrame(t, s).r, u);
              let hit = false;
              for (let i = 0; i < o.count && !hit; i++)
                hit =
                  o.plug[i] === plug &&
                  o.kind[i] === OPENING_KIND.bore &&
                  o.data[i * 8 + 7]! > 0 &&
                  insideOpening(o, i, p, R);
              if (!hit || v < 0) continue;
              inside++;
              expect(m.cutter.sdf(p), `g ${g} u ${u} v ${v}`).toBeLessThan(LINING.thickness - 0.02);
            }
        expect(inside).toBeGreaterThan(500);
      }
    });
});

describe('the paved floor before a face (D-634)', () => {
  for (const [name, road] of [
    ['straight', STRAIGHT],
    ['winding', WINDING],
    // A cart road's cutting is as wide as the throat: no verge, a kerb across its outer end.
    ['winding cart road', { ...WINDING, cls: 'local' }],
  ] as const)
    it(`is kerbed inside the box and skirted into the ground (${name})`, () => {
      const t = tunnelRecords(sampleAlignments(road))[0]!;
      for (const end of [0, 1] as const) {
        const face = t.portals[end];
        const dir = end === 0 ? 1 : -1;
        const ap = t.approaches[end];
        const { stations, halfWidth: H } = pavedStations(t, face, dir, ap, R);
        const tris = pavedFloor(t, face, dir, ap, R, MATERIAL.gravel);
        const verts = tris.flatMap((tri) => tri.q);
        const box = ap ? t.halfWidth + TUNNEL.holeMargin : t.halfWidth;
        // The kerbs' inner faces stand inside the box's sides, their tops over the paving.
        const kerb = verts.filter(
          ([, , v]) => Math.abs(v - TUNNEL.pave - PAVING.kerbHeight) < 1e-6,
        );
        expect(kerb.length).toBeGreaterThan(0);
        expect(Math.min(...kerb.map(([, u]) => Math.abs(u)))).toBeLessThan(box);
        // Every station's two edges reach the skirt's foot, and so do both ends across.
        for (const st of stations)
          for (const side of [-1, 1]) {
            const foot = verts.some(
              ([s, u, v]) =>
                Math.abs(s - st.s) < 1e-6 &&
                Math.sign(u) === side &&
                Math.abs(u) >= H &&
                Math.abs(v + PAVING.skirt) < 1e-6,
            );
            expect(foot, `station ${st.d} side ${side}`).toBe(true);
          }
        const ends = tris.filter((tri) =>
          tri.q.every(([s]) => Math.abs(s - stations[0]!.s) < 1e-6),
        );
        expect(ends.some((tri) => tri.q.some(([, , v]) => Math.abs(v + PAVING.skirt) < 1e-6))).toBe(
          true,
        );
        const outer = stations[stations.length - 1]!.s;
        expect(
          tris.some((tri) =>
            tri.q.every(([s, , v]) => Math.abs(s - outer) < 1e-6 && v <= TUNNEL.pave + 1),
          ),
        ).toBe(true);
        // The box's side falls within the kerb's width: the slot a box cuts in a bank standing
        // over the paving lies behind the kerb's inner face, under its top.
        expect(Math.max(...kerb.map(([, u]) => Math.abs(u)))).toBeGreaterThan(box);
        // Where no verge runs on past the kerbs (a cutting as wide as the throat), the outer end's
        // kerb runs across the paving, a block like the side kerbs (WP-2.133): a top over the
        // road's middle and an inner face a kerb's width in.
        const k = Math.max(
          0.5,
          Math.min(H - PAVING.kerbWidth, box - PAVING.kerbInside),
        );
        if (k + PAVING.kerbWidth >= H - 1e-3) {
          const prev = stations[stations.length - 2]!.s;
          const K = TUNNEL.pave + PAVING.kerbHeight;
          const top = tris.filter(
            (tri) =>
              tri.q.every(([, , v]) => Math.abs(v - K) < 1e-6) &&
              tri.q.some(([s]) => Math.abs(s - outer) < 1e-6) &&
              tri.q.some(([s]) => Math.abs(s - outer) > 1e-3) &&
              tri.q.some(([, u]) => u < 0) &&
              tri.q.some(([, u]) => u > 0),
          );
          expect(top.length).toBeGreaterThan(0);
          const innerS = top.flatMap((tri) => tri.q.map(([s]) => s)).find(
            (s) => Math.abs(s - outer) > 1e-3,
          )!;
          expect(Math.abs(innerS - outer)).toBeLessThanOrEqual(Math.abs(prev - outer) + 1e-6);
          const face = tris.filter(
            (tri) =>
              tri.q.every(([s]) => Math.abs(s - innerS) < 1e-6) &&
              tri.q.some(([, , v]) => Math.abs(v - K) < 1e-6) &&
              tri.q.some(([, , v]) => Math.abs(v - TUNNEL.pave) < 1e-6),
          );
          expect(face.length).toBe(2);
        }
      }
    });
});

describe('the headwall’s and wing walls’ feet (D-636)', () => {
  it('stand 5 m under the floor, the wing walls splayed out of the hill', () => {
    const head = buildModel(modelSpec('tunnel-headwall'));
    const wing = buildModel(modelSpec('tunnel-wingwall'));
    const lowest = (m: typeof head) => {
      let y = Infinity;
      for (let i = 1; i < m.position.length; i += 3) y = Math.min(y, m.position[i]!);
      return y;
    };
    expect(lowest(head)).toBeLessThanOrEqual(-5 + 1e-6);
    expect(lowest(wing)).toBeLessThanOrEqual(-5 + 1e-6);
    const t = tunnelRecords(sampleAlignments(STRAIGHT))[0]!;
    for (const end of [0, 1] as const) {
      const face = t.portals[end];
      const dir = end === 0 ? 1 : -1;
      const out = tunnelFrame(t, face).f.scale(-dir);
      for (const side of [-1, 1] as const) {
        const p = wingWallPlacement(t, face, dir, side, R);
        // Out of the hill along the road, splayed away from it to its side.
        expect(p.x.dot(out)).toBeCloseTo(Math.cos(WING.splay), 6);
        const off = p.at
          .clone()
          .sub(tunnelPoint(t, face, R))
          .dot(tunnelFrame(t, face).r);
        expect(Math.sign(off)).toBe(side);
        expect(Math.sign(p.x.dot(tunnelFrame(t, face).r))).toBe(side);
        expect(Math.abs(p.y.dot(new Vec3d().copy(p.at).normalize()))).toBeCloseTo(1, 3);
      }
    }
  });
});
