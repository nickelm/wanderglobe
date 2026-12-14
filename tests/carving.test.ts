/**
 * Carving by the ground (WP-2.95a, P-042's _Ground-dependent carving_, D-496, D-586): the rock
 * face with its benches and their inverse, the cut through a cover to the rockhead with a berm,
 * the banks a road takes from its carving in the stack, continuous along a change of rock and
 * plain where the organic shape fades.
 */
import { describe, expect, it } from 'vitest';
import {
  CARVE,
  CARVE_WORDS,
  CARVING,
  CORRIDOR_BANKS,
  cutRise,
  plainCarve,
  roadOrganic,
  rockRise,
  rockRiseInverse,
  runOf,
  TerrainEdits,
} from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import { RockKind, ROCK_KIND_COUNT } from '../src/world/geology/rocks';
import { frame, R } from './helpers/tunnelSample';

describe('the carving table', () => {
  it('holds every rock kind, the hard rocks steeper than the soft, the covers gentlest', () => {
    for (let k = 0; k < ROCK_KIND_COUNT; k++) {
      const c = CARVING[k]!;
      expect(c.faceDeg).toBeGreaterThan(15);
      expect(c.faceDeg).toBeLessThan(90);
      expect(c.fillRun).toBeGreaterThanOrEqual(1.3);
      expect(c.crest).toBeGreaterThan(0);
    }
    expect(CARVING[RockKind.Granite]!.faceDeg).toBeGreaterThan(CARVING[RockKind.Shale]!.faceDeg);
    expect(CARVING[RockKind.Limestone]!.faceDeg).toBeGreaterThan(
      CARVING[RockKind.Granite]!.faceDeg,
    );
    expect(runOf(CARVING[RockKind.DuneSand]!.faceDeg)).toBeCloseTo(2.75, 6);
    expect(CARVING[RockKind.Granite]!.bench).toBeGreaterThan(0);
    expect(CARVING[RockKind.Shale]!.bench).toBe(0);
    // The plain carving is today's banks: cut 1 : 1, fill 1 : 1.5.
    const p = plainCarve();
    expect(p[0]).toBeCloseTo(CORRIDOR_BANKS.cutRun, 9);
    expect(p[2]).toBe(CORRIDOR_BANKS.fillRun);
  });
});

describe('the rock face', () => {
  const run = runOf(65);
  it('rises with benches every benchEvery m, strictly and continuously, and inverts', () => {
    let prev = -1;
    let flat = 0;
    for (let b = 0; b <= 60; b += 0.01) {
      const h = rockRise(b, run, 2.5);
      expect(h).toBeGreaterThan(prev);
      if (prev >= 0) expect(h - prev).toBeLessThan(0.01 / run + 1e-6);
      if (prev >= 0 && h - prev < 0.002) flat += 0.01;
      prev = h;
      expect(rockRiseInverse(h, run, 2.5)).toBeCloseTo(b, 6);
    }
    // The benches: 2.5 m flat (rising 1 in 10) every period.
    const periods = Math.floor(60 / (CARVE.benchEvery * run + 2.5));
    expect(flat).toBeGreaterThan(2.4 * periods);
    // Without benches, a plain face.
    expect(rockRise(7, run, 0)).toBeCloseTo(7 / run, 9);
    expect(rockRiseInverse(3, run, 0)).toBeCloseTo(3 * run, 9);
  });

  it('cuts the cover at its run down to the rockhead, a berm, the rock below', () => {
    const rockRun = runOf(82);
    const coverRun = 1.75;
    // A cut 20 m deep under a 4 m cover: the rockhead 16 m over the design.
    const hr = 16;
    const top = rockRiseInverse(hr, rockRun, 0);
    expect(cutRise(top / 2, hr, rockRun, coverRun, 1.5, 0)).toBeCloseTo(hr / 2, 6);
    // The berm: level at the rockhead for 1.5 m.
    expect(cutRise(top + 0.75, hr, rockRun, coverRun, 1.5, 0)).toBeCloseTo(hr, 6);
    expect(cutRise(top + 1.5, hr, rockRun, coverRun, 1.5, 0)).toBeCloseTo(hr, 6);
    // Above it the cover's slope.
    expect(cutRise(top + 1.5 + 3.5, hr, rockRun, coverRun, 1.5, 0)).toBeCloseTo(hr + 2, 6);
    // A cut that never reaches the rockhead: the cover's run alone.
    expect(cutRise(5, -2, rockRun, coverRun, 1.5, 0)).toBeCloseTo(5 / coverRun, 9);
    // Continuous in the offset and in the rockhead's height.
    let worst = 0;
    for (let b = 0; b < 40; b += 0.01)
      worst = Math.max(
        worst,
        Math.abs(
          cutRise(b + 0.01, hr, rockRun, coverRun, 1.5, 2) -
            cutRise(b, hr, rockRun, coverRun, 1.5, 2),
        ),
      );
    expect(worst).toBeLessThan(0.01 / rockRun + 1e-6);
    let worstH = 0;
    for (let h = -3; h < 30; h += 0.01)
      worstH = Math.max(
        worstH,
        Math.abs(
          cutRise(12, h + 0.01, rockRun, coverRun, 1.5, 2) -
            cutRise(12, h, rockRun, coverRun, 1.5, 2),
        ),
      );
    // On a bench the rock face reaches a rockhead 10 times as far per m (its rise of 1 in 10).
    expect(worstH).toBeLessThan(0.08);
  });

  it('keeps a cover steeper than its rock continuous (loess over shale)', () => {
    // Found by the edits report on seed 1983's loess site: with the rock's line taken as a
    // minimum, a steep cover handed the bank back to the gentler rock above the rockhead, an
    // 8.9 m step where the rockhead reached the cut.
    const rockRun = runOf(45);
    const coverRun = runOf(80);
    let worstB = 0;
    for (const hr of [0.5, 3, 11])
      for (let b = 0; b < 30; b += 0.01)
        worstB = Math.max(
          worstB,
          Math.abs(
            cutRise(b + 0.01, hr, rockRun, coverRun, 1.5, 0) -
              cutRise(b, hr, rockRun, coverRun, 1.5, 0),
          ),
        );
    expect(worstB).toBeLessThan(0.01 / coverRun + 1e-6);
    let worstH = 0;
    for (const b of [0.2, 2, 8])
      for (let h = -3; h < 20; h += 0.01)
        worstH = Math.max(
          worstH,
          Math.abs(
            cutRise(b, h + 0.01, rockRun, coverRun, 1.5, 0) -
              cutRise(b, h, rockRun, coverRun, 1.5, 0),
          ),
        );
    // As the rockhead rises the bank above it moves out by the rock face and the berm, at the
    // cover's slope: Lipschitz, no step.
    expect(worstH).toBeLessThan(0.01 * (1 + (rockRun + 1) / coverRun) + 1e-6);
    // Above the rockhead the cover stands at its own run, never the rock's.
    const top = rockRiseInverse(3, rockRun, 0);
    expect(cutRise(top + 1.5 + 1, 3, rockRun, coverRun, 1.5, 0)).toBeCloseTo(3 + 1 / coverRun, 6);
  });
});

/** A hillside rising 0.1 m/m to +y, the road along x across it, 12 m into the hill. */
const hill = (_x: number, y: number) => 200 + 0.1 * y;

function road(carve: Float64Array | undefined, over: Partial<CorridorEdit> = {}): CorridorEdit {
  const pts: number[] = [];
  const el: number[] = [];
  for (let x = -600; x <= 600; x += 20) {
    const q = frame.toSphere(x, 0);
    pts.push(q.x, q.y, q.z);
    el.push(188);
  }
  return {
    points: Float64Array.from(pts),
    elevation: Float64Array.from(el),
    halfWidth: 4,
    ...CORRIDOR_BANKS,
    reach: 4 + 40 * 3 + CORRIDOR_BANKS.fade + 2,
    priority: 2,
    // A young road whose waves barely move its banks.
    organic: { ...roadOrganic(1983, 7, 2), age: 0, warp: 0 },
    ...(carve ? { carve } : {}),
    ...over,
  };
}

/** One kind's carving at every one of the road's 61 points; `pick` per point, by its x. */
function carving(
  pick: (x: number) => RockKind,
  cover = 0,
  coverKind = RockKind.Till,
): Float64Array {
  const out = new Float64Array(61 * CARVE_WORDS);
  for (let i = 0; i < 61; i++) {
    const k = CARVING[pick(-600 + 20 * i)]!;
    const c = i * CARVE_WORDS;
    const ck = CARVING[coverKind]!;
    out[c] = runOf(k.faceDeg);
    out[c + 1] = cover > 0 ? runOf(ck.faceDeg) : out[c]!;
    out[c + 2] = cover > 0 ? ck.fillRun : k.fillRun;
    out[c + 3] = cover;
    out[c + 4] = cover > 0 ? CARVE.berm : 0;
    out[c + 5] = k.bench;
    out[c + 6] = cover > 0 ? ck.crest : k.crest;
  }
  return out;
}

const at = (edits: TerrainEdits, x: number, y: number) =>
  edits.apply(frame.toSphere(x, y), hill(x, y));

/** The steepest slope of the cut bank across the road at station x (m/m over 0.25 m). */
function steepest(edits: TerrainEdits, x: number): number {
  let s = 0;
  for (let y = 5; y < 40; y += 0.25)
    s = Math.max(s, (at(edits, x, y + 0.25) - at(edits, x, y)) / 0.25);
  return s;
}

describe('a road carved by its ground', () => {
  const plain = new TerrainEdits({ radius: R, corridors: [road(undefined)] });
  const granite = new TerrainEdits({
    radius: R,
    corridors: [road(carving(() => RockKind.Granite))],
  });
  const shale = new TerrainEdits({ radius: R, corridors: [road(carving(() => RockKind.Shale))] });
  const sand = new TerrainEdits({ radius: R, corridors: [road(carving(() => RockKind.DuneSand))] });

  it('holds the design within the half-width', () => {
    for (const e of [granite, shale, sand])
      for (let x = -500; x <= 500; x += 37) expect(at(e, x, 0)).toBeCloseTo(188, 5);
  });

  it('cuts granite steep, shale as the plain bank, sand at its repose', () => {
    const g = steepest(granite, 0);
    const p = steepest(plain, 0);
    const s = steepest(shale, 0);
    expect(g).toBeGreaterThan(1.8);
    expect(p).toBeLessThan(1.15);
    expect(Math.abs(s - p)).toBeLessThan(0.15);
    // Sand reaches farther into the hill: its bank meets the ground past the granite's.
    let gTop = 0;
    let sTop = 0;
    for (let y = 4; y < 120; y += 0.25) {
      if (gTop === 0 && at(granite, 0, y) >= hill(0, y) - 0.05) gTop = y;
      if (sTop === 0 && at(sand, 0, y) >= hill(0, y) - 0.05) sTop = y;
    }
    expect(sTop).toBeGreaterThan(gTop + 10);
  });

  it('takes the cover down to the rockhead, then a berm and the rock face', () => {
    const e = new TerrainEdits({
      radius: R,
      corridors: [road(carving(() => RockKind.Limestone, 3, RockKind.Till))],
    });
    // A level stretch (the berm) about 3 m under the ground, the steep face below, the gentle
    // cover above.
    let berm = 0;
    let steep = 0;
    for (let y = 4.5; y < 40; y += 0.25) {
      const g = (at(e, 0, y + 0.25) - at(e, 0, y)) / 0.25;
      const below = hill(0, y) - at(e, 0, y);
      if (g < 0.15 && below > 2 && below < 4.5) berm += 0.25;
      if (g > 3) steep += 0.25;
    }
    expect(berm).toBeGreaterThan(0.75);
    expect(steep).toBeGreaterThan(0.5);
  });

  it('stays continuous where the rock changes along the road', () => {
    const mixed = new TerrainEdits({
      radius: R,
      corridors: [road(carving((x) => (x < 0 ? RockKind.Granite : RockKind.DuneSand)))],
    });
    let worst = 0;
    for (const y of [6, 10, 15, 20, 30])
      for (let x = -60; x < 60; x += 0.25)
        worst = Math.max(worst, Math.abs(at(mixed, x + 0.25, y) - at(mixed, x, y)));
    // A bank between a 65° face and sand's repose, blended over the 20 m between two points.
    expect(worst).toBeLessThan(0.75);
  });

  it('is the plain bank where the shape fades before a mouth', () => {
    const faded = new TerrainEdits({
      radius: R,
      corridors: [
        road(
          carving(() => RockKind.Granite),
          { plain: [1e7, 1e7] },
        ),
      ],
    });
    const flat = new TerrainEdits({
      radius: R,
      corridors: [road(undefined, { plain: [1e7, 1e7] })],
    });
    for (let y = 4; y < 40; y += 1.5) expect(at(faded, 0, y)).toBeCloseTo(at(flat, 0, y), 6);
  });
});
