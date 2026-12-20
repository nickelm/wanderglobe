/**
 * WP-2.96b: the portal built from its seam. The bore cutter's coordinates (`locate`,
 * `pointAt`), the profile's parameter, a seamed mouth's lining ending on the seam, the rough
 * rings starting past it, and the discard cut to the hole's reach.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { archProfile, ChordCutter } from '../src/world/edits/cutters';
import { seamPoint } from '../src/world/edits/seams';
import type { SeamHeight } from '../src/world/edits/seams';
import {
  LINING,
  liningSurfaces,
  onTube,
  ProfileParam,
  seamMouth,
} from '../src/render/world/infra/portalLining';
import { boreProfile, boreRings, seamedMouths } from '../src/render/world/infra/tunnelKit';
import {
  portalSeam,
  portalSeamReach,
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

describe('the bore cutter’s coordinates', () => {
  it('locates a point and puts it back', () => {
    const at = (x: number, y: number, h: number) =>
      new Vec3d(x / R, y / R, 1).normalize().scale(R + h);
    const pts: Vec3d[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k * 8) / 40;
      pts.push(at(40 - 40 * Math.cos(a), 40 * Math.sin(a), 100 + 0.8 * k));
    }
    const c = new ChordCutter(pts, archProfile(4.5, 3.2), true);
    for (const [u, v] of [
      [0, 1],
      [-4.5, 2],
      [4.5, 0.5],
      [2, 5.5],
      [-3, -0.8],
    ] as const)
      for (const sigma of [0.3, 1.5, 2.9, 4.2]) {
        const p = c.pointAt(sigma, u, v);
        const loc = c.locate(p);
        expect(loc.sigma).toBeCloseTo(sigma, 4);
        expect(loc.u).toBeCloseTo(u, 4);
        expect(loc.v).toBeCloseTo(v, 4);
        expect(c.pointAt(loc.sigma, loc.u, loc.v).distanceTo(p)).toBeLessThan(1e-4);
        const f = c.frameAt(sigma);
        expect(Math.abs(f.r.dot(f.up))).toBeLessThan(1e-9);
      }
  });
});

describe('the profile’s parameter', () => {
  it('runs up a wall, over the arch and down the other, and inverts', () => {
    const pr = archProfile(4.5, 3.2);
    const P = new ProfileParam(pr);
    expect(P.at(0)).toMatchObject({ u: -4.5, v: -pr.below });
    expect(P.at(P.length).u).toBeCloseTo(4.5, 9);
    expect(P.at(P.length).v).toBeCloseTo(-pr.below, 9);
    expect(P.at(P.length / 2).u).toBeCloseTo(0, 9);
    expect(P.at(P.length / 2).v).toBeCloseTo(pr.spring + pr.rise, 9);
    for (let k = 0; k <= 40; k++) {
      const lam = (k / 40) * P.length;
      const { u, v, nu, nv } = P.at(lam);
      expect(P.of(u, v)).toBeCloseTo(lam, 6);
      expect(Math.hypot(nu, nv)).toBeCloseTo(1, 9);
    }
  });
});

/** The ground level before the face of `t`'s portal `end`, rising `slope` : 1 into the hill. */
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

describe('a mouth built from its seam', () => {
  for (const [name, road] of [
    ['straight', STRAIGHT],
    ['winding', WINDING],
  ] as const)
    it(`ends its lining on the seam (${name})`, () => {
      const t = tunnelRecords(sampleAlignments(road))[0]!;
      const seams = new Map<number, ReturnType<typeof portalSeam> & object>();
      for (const end of [0, 1] as const) {
        const s = portalSeam(t, 0, end, R, rampAt(t, end, 1))!;
        expect(s).not.toBeNull();
        seams.set(end, s);
        const m = seamMouth(t, end, R, s.seam)!;
        expect(m).not.toBeNull();
        // A 1 : 1 slope clears the crown about its height in.
        expect(m.reach).toBeGreaterThan(4);
        expect(m.reach).toBeLessThan(10);
        expect(m.depth).toBeCloseTo(m.reach + LINING.ringPast, 9);
        expect(portalSeamReach(t, end, R, s.seam)).toBeCloseTo(m.reach, 9);
        const ring = boreProfile(t.halfWidth).map(([u, v]) => [u, v] as [number, number]);
        const L = liningSurfaces(t, m, R, ring, m.depth);
        expect(L.soffit.length).toBeGreaterThan(0);
        expect(L.extrados.length).toBeGreaterThan(0);
        expect(L.rock.length).toBeGreaterThan(0);
        // Every seam vertex on the tube is a corner of the extrados, within the tube tolerance.
        const corners = L.extrados.flat().map((v) => v.p);
        const p = new Vec3d();
        let tube = 0;
        for (let q = 0; q < s.seam.vertices.length / 3; q++) {
          seamPoint(s.seam, q, p);
          if (!onTube(m.cutter.profile, m.cutter.locate(p))) continue;
          tube++;
          let best = Infinity;
          for (const c of corners) best = Math.min(best, c.distanceTo(p));
          expect(best).toBeLessThan(LINING.onTube + 1e-4);
        }
        expect(tube).toBeGreaterThan(10);
        // The soffit stays on the cutter's surface; the rock runs no further than the ring.
        for (const tri of L.soffit)
          for (const v of tri) expect(Math.abs(m.cutter.sdf(v.p))).toBeLessThan(0.01);
        for (const tri of L.rock) for (const v of tri) expect(v.g).toBeLessThan(m.depth + 1e-6);
        // Every vertex stands where its offsets in the bore's frame say (the kit's frame: at the
        // exit the cutter's right is the kit's left), within the chords' sag on a winding bore
        // (8 m chords on a curve of about 60 m), and the rock ends on the first ring.
        for (const tri of [...L.soffit, ...L.rock])
          for (const v of tri) {
            const { r } = tunnelFrame(t, v.s);
            const want = tunnelPoint(t, v.s, R, v.v).addScaled(r, v.u);
            expect(v.p.distanceTo(want)).toBeLessThan(0.2);
            if (v.g > m.depth - 1e-6) expect(v.p.distanceTo(want)).toBeLessThan(1e-3);
          }
      }

      // The rough rings start at the seamed mouths' first rings; without seams, as before.
      const byPortal = new Map([...seams].map(([end, s]) => [end, s.seam]));
      const mouths = seamedMouths(t, 0, R, byPortal);
      const rings = boreRings(t, mouths);
      expect(rings.s[0]).toBeCloseTo(t.portals[0] + mouths[0]!.depth, 9);
      expect(rings.s.at(-1)).toBeCloseTo(t.portals[1] - mouths[1]!.depth, 9);
      const kit = boreRings(t);
      expect(kit.linings).toEqual([kit.lining, kit.lining]);
      expect(kit.mouths).toEqual([null, null]);
      expect(kit.s[0]).toBeCloseTo(t.portals[0] + kit.lining - 0.5, 9);

      // The discard cut to the hole's reach and a meter past it, not the kit's 15 m.
      const holes = seamHoles([t], R, [...byPortal.values()]);
      expect(holes[0]).toBeCloseTo(mouths[0]!.reach, 9);
      const furthest = (o: ReturnType<typeof tunnelMouthSegments>) => {
        const face = tunnelPoint(t, t.portals[0], R);
        const f = tunnelFrame(t, t.portals[0]).f;
        const F = o.fields ?? 8;
        let far = 0;
        for (let i = 0; i < o.count; i++) {
          if (o.plug[i] !== 0) continue;
          const b = new Vec3d(o.data[i * F + 3]!, o.data[i * F + 4]!, o.data[i * F + 5]!);
          far = Math.max(far, b.scale(R).sub(face).dot(f));
        }
        return far;
      };
      // A hole shorter than the kit's discard keeps it (D-620); a deep one, under a gentle
      // slope, carries it a meter past the hole.
      expect(furthest(tunnelMouthSegments([t], R, holes))).toBeCloseTo(TUNNEL.open, 1);
      expect(furthest(tunnelMouthSegments([t], R))).toBeCloseTo(TUNNEL.open, 1);
      const deep = portalSeam(t, 0, 0, R, rampAt(t, 0, 0.25))!;
      const far = seamHoles([t], R, [deep.seam]);
      expect(far[0]).toBeGreaterThan(TUNNEL.open);
      expect(furthest(tunnelMouthSegments([t], R, far))).toBeCloseTo(far[0]! + TUNNEL.holePast, 1);
    });

  it('leaves a tunnel too short for its throats to the kit', () => {
    const t = tunnelRecords(sampleAlignments(STRAIGHT))[0]!;
    const s = portalSeam(t, 0, 0, R, rampAt(t, 0, 1))!;
    const short = { ...t, length: 2 * (s ? 10 : 0), portals: [t.portals[0], t.portals[0] + 20] };
    const mouths = seamedMouths(short as TunnelRecord, 0, R, new Map([[0, s.seam]]));
    expect(mouths).toEqual([null, null]);
  });
});
