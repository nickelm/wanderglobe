/**
 * Detail retention (WP-2.102, P-043, D-535, D-546): a road keeps `κ` of the ground's high band on
 * its running surface and its banks, its targets read over the ground less that detail, so `κ = 0`
 * and a ground without a high band leave the edit as it was, a bank meets the drawn ground at its
 * catch line, and the retention fades to 0 at a corridor's pinned ends. The render detail's high
 * band is its octaves weighted at the cutoff, as the detail kernel sums them.
 */
import { describe, expect, it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { CORRIDOR_BANKS, TerrainEdits } from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import { DETAIL, highBandWeight, retentionAt } from '../src/world/edits/stack';
import { TERRAFORM } from '../src/world/edits/mouth';
import { MOUTH_PIN, ROAD_RETENTION, retentionSpan } from '../src/world/networks/alignments';
import { detailOctaves, renderDetail, renderDetailBands } from '../src/world/tileSurface';
import { frame, R } from './helpers/tunnelSample';

/** A straight road along x from 0 to 400 m at 100 m, half-width 5 m, over ground at `ground`. */
function road(retain?: CorridorEdit['retain']): CorridorEdit {
  const pts: number[] = [];
  const z: number[] = [];
  for (let x = 0; x <= 400; x += 10) {
    const q = frame.toSphere(x, 0);
    pts.push(q.x, q.y, q.z);
    z.push(100);
  }
  return {
    points: Float64Array.from(pts),
    elevation: Float64Array.from(z),
    halfWidth: 5,
    ...CORRIDOR_BANKS,
    reach: 40,
    priority: 0,
    ...(retain ? { retain } : {}),
  };
}

const at = (x: number, y: number): Vec3d => frame.toSphere(x, y);
/** A cutting: the ground rises across the road, 10 m over the design at its edge. */
const ground = (_x: number, y: number) => 108 + 0.4 * Math.abs(y);

describe('detail retention', () => {
  const kept = { surface: 0.15, bank: 1, from: 0, to: 400, fade: [10, 40] as const };
  const plain = new TerrainEdits({ radius: R, corridors: [road()] });
  const edits = new TerrainEdits({ radius: R, corridors: [road(kept)] });

  it('changes nothing without a high band, or without retention', () => {
    for (const [x, y] of [
      [200, 0],
      [200, 3],
      [200, 9],
      [200, 25],
      [5, 0],
    ] as const) {
      const d = at(x, y);
      const h = ground(x, y);
      expect(edits.apply(d, h)).toBe(plain.apply(d, h));
      expect(edits.apply(d, h, 0)).toBe(plain.apply(d, h));
      expect(plain.apply(d, h, 0.7)).toBe(plain.apply(d, h));
    }
  });

  it('keeps κ times the high band on the running surface, away from the ends', () => {
    const d = at(200, 0);
    const hi = 0.8;
    const base = plain.apply(d, ground(200, 0));
    expect(edits.apply(d, ground(200, 0) + hi, hi) - base).toBeCloseTo(kept.surface * hi, 9);
  });

  it('keeps the whole high band on a bank still standing off the ground', () => {
    // 9 m out: the cut bank, beyond the 2 m hand-over at the edge.
    const d = at(200, 9);
    const hi = 0.6;
    const was = plain.apply(d, ground(200, 9));
    expect(was).toBeLessThan(ground(200, 9) - 1);
    expect(edits.apply(d, ground(200, 9) + hi, hi) - was).toBeCloseTo(hi, 6);
  });

  it('meets the drawn ground where it did: the catch line moves with the detail', () => {
    // Across the bank to the catch, the retained surface is continuous and ends on the ground.
    // Its steps are the old surface's, give or take the retained detail's own change.
    const hi = 0.5;
    let last = NaN;
    let was = NaN;
    for (let y = 0; y <= 45; y += 0.25) {
      const d = at(200, y);
      const h = ground(200, y) + hi;
      const e = edits.apply(d, h, hi);
      const p = plain.apply(d, ground(200, y));
      if (!Number.isNaN(last)) expect(Math.abs(e - last - (p - was))).toBeLessThan(0.1);
      last = e;
      was = p;
      if (y >= 40) expect(e).toBeCloseTo(h, 6);
    }
  });

  it('fades to nothing at the pinned ends', () => {
    const hi = 0.8;
    const base = (x: number) => plain.apply(at(x, 0), ground(x, 0));
    const kept0 = (x: number) => edits.apply(at(x, 0), ground(x, 0) + hi, hi) - base(x);
    expect(kept0(5)).toBe(0);
    expect(kept0(395)).toBe(0);
    expect(kept0(25)).toBeGreaterThan(0);
    expect(kept0(25)).toBeLessThan(kept.surface * hi);
  });

  it('reads the retention from the record as the GPU twin does', () => {
    const ops = Float64Array.from(edits.stack.ops);
    const o = edits.stack.opAt[0]!;
    expect(retentionAt(ops, o, -1, 200)).toBeCloseTo(0.15, 12);
    expect(retentionAt(ops, o, DETAIL.edge, 200)).toBeCloseTo(1, 12);
    expect(retentionAt(ops, o, -1, 5)).toBe(0);
  });

  it('keeps the pinned cores exact: a pad, a mouth and a road near its pinned end', () => {
    const center = at(120, 60);
    const apex = at(300, -80);
    const axis = at(310, -80).sub(apex).normalize();
    const cores = new TerrainEdits({
      radius: R,
      corridors: [road(kept)],
      pads: [
        {
          center,
          heading: 0.4,
          along0: -30,
          along1: 30,
          across0: -15,
          across1: 20,
          elevation: 104,
          margin: 15,
        },
      ],
      mouths: [
        {
          apex,
          axis,
          floor: 95,
          gradeOut: 0.05,
          gradeIn: 0.08,
          halfWidth: 7,
          skirt: 30,
          fade: TERRAFORM.fade,
        },
      ],
    });
    let moved = 0;
    for (let x = -40; x <= 440; x += 3)
      for (let y = -120; y <= 120; y += 3) {
        const d = at(x, y);
        const h = ground(x, y);
        const was = cores.apply(d, h, 0);
        const now = cores.apply(d, h, 0.5);
        // The pad and the mouth keep nothing of the high band (`κ` = 0) wherever they act, and
        // the road nothing within its fade's inner 10 m of either pinned end, banks included.
        const nearRoad = Math.abs(y) < 60 && x > -70 && x < 470;
        const nearEnd = nearRoad && (x < 10 || x > 390);
        if (!nearRoad) expect(now, `${x}, ${y}`).toBe(was);
        else if (nearEnd) expect(Math.abs(now - was), `${x}, ${y}`).toBeLessThan(1e-9);
        else if (now !== was) moved++;
      }
    expect(moved).toBeGreaterThan(100);
  });

  it("keeps a road's retention clear of every portal its banks pass (D-663)", () => {
    const c = road(kept);
    // A portal 20 m off the road at 300 m: the hole is cut round it, the longer side kept.
    const [from, to] = retentionSpan(c.points, 30, 0, 400, [at(300, 20)], R);
    expect(from).toBe(0);
    expect(to).toBeCloseTo(300 - MOUTH_PIN - 30, 3);
    // One at 80 m: the far side kept.
    const [a, b] = retentionSpan(c.points, 30, 0, 400, [at(80, -10)], R);
    expect(a).toBeCloseTo(80 + MOUTH_PIN + 30, 3);
    expect(b).toBe(400);
    // One beyond the banks' reach and the pin: nothing changes.
    expect(retentionSpan(c.points, 30, 0, 400, [at(200, 90)], R)).toEqual([0, 400]);
  });

  it('has D-541 figures per class', () => {
    expect(ROAD_RETENTION.main.surface).toBe(0.05);
    expect(ROAD_RETENTION.local.surface).toBe(0.15);
    expect(ROAD_RETENTION.track.surface).toBe(0.3);
    expect(ROAD_RETENTION.main.fade).toEqual([10, 40]);
    expect(ROAD_RETENTION.track.fade).toEqual([5, 20]);
  });
});

describe('the render detail’s high band', () => {
  it('weighs each octave at the cutoff, at half power there', () => {
    expect(highBandWeight(DETAIL.cutoff)).toBeCloseTo(0.5, 12);
    expect(highBandWeight(100)).toBeLessThan(0.05);
    expect(highBandWeight(6.25)).toBeGreaterThan(0.99);
  });

  it('sums the same octaves the render detail does', () => {
    const noise = new Noise3(rng(1983, 'render-detail'));
    const lambdas = detailOctaves(6);
    const d = at(123, 45);
    const b = renderDetailBands(d, 12, lambdas, R, noise);
    expect(b.detail).toBe(renderDetail(d, 12, lambdas, R, noise));
    let high = 0;
    for (const l of lambdas) high += highBandWeight(l) * renderDetail(d, 12, [l], R, noise);
    expect(b.high).toBeCloseTo(high, 12);
  });
});
