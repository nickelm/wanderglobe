import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  BREAKERS,
  rowFront,
  ROW_BENDS,
  ROW_LOBES,
  ROW_STRETCHES,
  rowHeight,
  rowIn,
  rowPhase,
  rowShape,
  rowStrength,
  rowsTo,
  runUpMost,
  runUpShape,
  tongueStrength,
} from '../src/render/world/water/surface/breakers';
import { MIRROR, mirrorStrength } from '../src/render/world/water/surface/mirror';
import {
  breeze,
  RAIN_RINGS,
  rainRing,
  RIPPLES,
  rippleSlope,
} from '../src/render/world/water/surface/ripples';
import { SHEET } from '../src/render/world/water/surface/sheetMesh';
import { SHORE_FIELD, shoreFields, WaveReach } from '../src/render/world/water/surface/shoreField';
import { swellShare, swellStrength } from '../src/render/world/water/surface/swell';
import { SheetReader } from '../src/render/world/water/surface/waveLift';
import { havensOf } from '../src/render/world/infra/infraScene';
import { SETTLEMENT_PILES, SETTLEMENT_PORT } from '../src/world/graph/graph';
import { samplePoint, SAMPLE_RADIUS } from './helpers/channels';
import { at as tileOver, buildOnCoast } from './waterSheets';

const R = 500_000;

describe('rows of waves on a shore', () => {
  it('roll toward the shore and arrive one period apart', () => {
    // The place of one phase, at two times.
    const at = (phase: number, clock: number) => {
      let [lo, hi] = [0, 400];
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        if (rowPhase(mid, 10, 20, clock) < phase) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const phase = Math.floor(rowPhase(60, 10, 20, 0));
    const [a, b, c] = [at(phase, 0), at(phase, 1), at(phase, 2)];
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
    // Slower and closer together the nearer they are.
    expect(b - c).toBeLessThan(a - b);
    expect(rowPhase(0, 10, 20, BREAKERS.period) - rowPhase(0, 10, 20, 0)).toBeCloseTo(1, 9);
    const length = (x: number) => 1 / (rowsTo(x + 0.5) - rowsTo(x - 0.5));
    expect(length(1)).toBeGreaterThan(BREAKERS.length[0]);
    expect(length(60)).toBeGreaterThan(1.8 * length(1));
  });

  it('repeat with the texture coordinates, so that no tile shows where they begin again', () => {
    for (const { n } of [...ROW_BENDS, ...ROW_STRETCHES, ...ROW_LOBES])
      for (const k of n) expect(Number.isInteger(k)).toBe(true);
    const P = SHEET.period;
    expect(rowPhase(20, 5 + P, 9 - P, 3)).toBeCloseTo(rowPhase(20, 5, 9, 3), 9);
    expect(rowStrength(12, 5 + P, 9)).toBeCloseTo(rowStrength(12, 5, 9), 9);
  });

  it('have no height where one row ends and the next begins, and one crest between', () => {
    const { crest } = BREAKERS;
    for (const front of [0.1, 0.2, BREAKERS.frontMost]) {
      expect(rowShape(0, front)).toBe(0);
      expect(rowShape(1, front)).toBe(0);
      expect(rowShape(crest, front)).toBe(1);
      for (let u = 0.01; u < 1; u += 0.01) {
        const rise = rowShape(u, front) - rowShape(u - 0.01, front);
        if (u <= crest - front) expect(rise).toBe(0);
        else expect(rise > 0).toBe(u <= crest + 1e-9);
      }
    }
    expect(BREAKERS.frontMost).toBeLessThan(crest);
  });

  it('stand up as a person on the beach sees them', () => {
    // A beach that falls 1 in 30, from 70 m: over a person's eye on a bare coast in a storm.
    const highest = (wind: number) => {
      let most = 0;
      for (let row = 0; row < 40; row++)
        for (let x = 30; x < 110; x += 5)
          most = Math.max(
            most,
            rowIn(rowHeight(3, wind) * rowStrength(row, 100, 200), x / 30, x).height,
          );
      return most;
    };
    expect(highest(14)).toBeGreaterThan(2.2);
    expect(highest(14)).toBeLessThanOrEqual(BREAKERS.most);
    expect(highest(2)).toBeGreaterThan(1.1);
    expect(highest(2)).toBeLessThan(1.7);
    // The front is a wall, not a ramp: at its middle steeper than 1 in 3, and gentler from afar.
    const wide = (away: number) =>
      rowFront(2, 60, away) * (BREAKERS.length[0] + 60 * BREAKERS.length[1]);
    expect((1.5 * 2) / wide(60)).toBeGreaterThan(1 / 3);
    expect(wide(400)).toBeGreaterThan(1.5 * wide(60));
  });

  it('are stronger on an open coast and in a wind, and break in shallow water only', () => {
    expect(rowHeight(3, 5)).toBeGreaterThan(5 * rowHeight(0.4, 5));
    expect(rowHeight(3, 15)).toBeGreaterThan(rowHeight(3, 0));
    expect(rowHeight(9, 20)).toBe(BREAKERS.most);
    expect(rowIn(0.6, 3, 20).broken).toBe(0);
    expect(rowIn(1.2, 0.5, 8).broken).toBe(1);
    expect(rowIn(0.6, 3, 20).spilling).toBe(0);
    // The crest spills first, while the front is still clear.
    expect(rowIn(1.5, 2, 60).spilling).toBeGreaterThan(0.9);
    expect(rowIn(1.5, 2, 60).broken).toBe(0);
    // Never higher than the water carries, and none far out.
    expect(rowIn(0.6, 0.2, 3).height).toBeCloseTo(0.2 * BREAKERS.limit, 9);
    expect(rowIn(0.6, 5, BREAKERS.far[0] + 1).height).toBe(0);
  });

  it('stand along stretches of the shore, taper to nothing and leave gaps', () => {
    const whole = Array.from({ length: 12 }, (_, n) =>
      Math.max(...Array.from({ length: 200 }, (_, i) => rowStrength(n, i * 5, 200))),
    );
    expect(Math.max(...whole) - Math.min(...whole)).toBeGreaterThan(0.1);
    // Along shores of every heading, whichever way the texture coordinates run.
    for (let turn = 0; turn < 180; turn += 15) {
      const [cs, sn] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      const lengths: number[] = [];
      let flat = 0;
      let beside = 0;
      for (let row = 0; row < 60; row++) {
        let since = -1;
        let before = 0;
        for (let m = 0; m < 1500; m += 2) {
          const [s, t] = [300 * row + m * cs, 170 * row + m * sn];
          const h = rowStrength(row, s, t);
          expect(h).toBeGreaterThanOrEqual(0);
          expect(h).toBeLessThanOrEqual(1);
          // It thins out over tens of meters.
          if (m > 0) expect(Math.abs(h - before)).toBeLessThan(0.12);
          if (h < 0.1) flat++;
          if (h > 0.4 && rowStrength(row + 1, s, t) < 0.2) beside++;
          if (h > 0.4 && !(before > 0.4)) since = m > 0 ? m : -1;
          if (!(h > 0.4) && before > 0.4 && since >= 0) lengths.push(m - since);
          before = h;
        }
      }
      lengths.sort((p, q) => p - q);
      const middle = lengths[lengths.length >> 1]!;
      expect(middle, `${turn}°`).toBeGreaterThan(40);
      expect(middle, `${turn}°`).toBeLessThan(120);
      expect(flat / 45000, `${turn}°`).toBeGreaterThan(0.12);
      expect(flat / 45000, `${turn}°`).toBeLessThan(0.45);
      expect(beside / 45000, `${turn}°`).toBeGreaterThan(0.05);
    }
  });

  it('run up the beach and drain before the next', () => {
    expect(runUpShape(0)).toBe(0);
    expect(runUpShape(BREAKERS.up)).toBe(1);
    expect(runUpShape(1)).toBe(0);
    expect(runUpMost(0.5, 5)).toBeCloseTo(0.5 * BREAKERS.runUp, 9);
    // On a flat beach the tongue is held to its length.
    expect(runUpMost(0.5, 200)).toBeCloseTo(BREAKERS.tongue / 200, 9);
    // The mesh leaves room for the highest.
    expect(BREAKERS.most * BREAKERS.runUp).toBeLessThan(SHEET.washed + 0.06);
    for (let n = 0; n < 20; n++) expect(tongueStrength(n, 31 * n, 7)).toBeLessThanOrEqual(1);
  });

  it('have a mesh under their tongues past the highest tide', () => {
    // The sample's beach rises by 0.004 m/m; the tide's range of 3 m brings the sea to x = 2350 m.
    const slope = 0.004;
    const highest = (strength: number) => {
      const { water, tide } = buildOnCoast(tileOver(2350, -2500, 12), strength)!.attributes;
      let most = -Infinity;
      for (let v = 0; v < water.length; v += 4) most = Math.max(most, -water[v]! - tide[v]!);
      return most;
    };
    expect(highest(1)).toBeGreaterThan(runUpMost(1, 1 / slope));
    expect(highest(1)).toBeLessThan(SHEET.washed);
  });

  it('move without a jump, at a place and from place to place', () => {
    const height = (x: number, clock: number) => {
      const p = rowPhase(x, 40, 80, clock);
      const n = Math.floor(p);
      const strength = rowStrength(n, 40, 80);
      return rowIn(0.6 * strength, 0.05 * x + 0.3, x).height * rowShape(p - n, 0.3);
    };
    for (let c = 0; c < 30; c += 0.02) {
      expect(Math.abs(height(12, c + 0.02) - height(12, c))).toBeLessThan(0.01);
      expect(Math.abs(height(4 * c + 0.05, 7) - height(4 * c, 7))).toBeLessThan(0.02);
    }
  });
});

describe('the shore the waves come in on', () => {
  const k = { face: 4, level: 11, x: 700, y: 900 } as const;
  const n = 128;
  /** Ground that rises evenly along the tile's first axis, 0 at `at` m into it. */
  const metersIn = (d: Readonly<Vec3d>) => {
    // Along the face's own warped coordinate, which its cells divide evenly.
    const u = (Math.atan(d.x / d.z) / (Math.PI / 4) + 1) / 2;
    return (u - k.x / 2 ** k.level) * (Math.PI / 2) * R;
  };
  const beach = (at: number, slope: number) => ({
    height: (d: Readonly<Vec3d>) => (metersIn(d) - at) * slope,
  });

  it('is as far off as it is, at low, mean and high water', () => {
    const f = shoreFields(k, n, 1, R, beach(200, 0.05), [2, 2, 2, 2])!;
    const step = ((Math.PI / 2) * R) / (n * 2 ** k.level);
    const W = n + 2;
    for (const i of [30, 50, 64, 80]) {
      const x = (i - 0.5) * step;
      const q = 3 * (60 * W + i);
      for (const [field, shift] of [
        [0, -20],
        [1, 0],
        [2, 20],
      ] as const) {
        const off = 200 + shift - x;
        if (Math.abs(off) < 90) expect(Math.abs(f.distance[q + field]! - off)).toBeLessThan(1);
      }
    }
  });

  it('is the same in two tiles that meet', () => {
    const wavy = {
      height: (d: Readonly<Vec3d>) => (metersIn(d) - 380 + 40 * Math.sin((d.y * R) / 50)) * 0.04,
    };
    const step = SHORE_FIELD.cells / 2 ** (k.level - SHORE_FIELD.level);
    expect(Number.isInteger(step)).toBe(true);
    const a = shoreFields(k, n, 1, R, wavy, [1, 1, 1, 1])!;
    const b = shoreFields({ ...k, x: k.x + 1 }, n, 1, R, wavy, [1, 1, 1, 1])!;
    const W = n + 2;
    for (let j = 0; j < W; j++)
      for (let c = 0; c < 3; c++) {
        expect(a.distance[3 * (j * W + n) + c]).toBeCloseTo(b.distance[3 * (j * W) + c]!, 3);
        expect(a.distance[3 * (j * W + n + 1) + c]).toBeCloseTo(
          b.distance[3 * (j * W + 1) + c]!,
          3,
        );
      }
  });

  it('is not looked for where none is near, nor from afar', () => {
    expect(shoreFields(k, n, 1, R, { height: () => 30 }, [1, 1, 1, 1])).toBeNull();
    expect(shoreFields(k, n, 1, R, { height: () => -30 }, [1, 1, 1, 1])).toBeNull();
    const far = { face: 4, level: SHORE_FIELD.coarsest - 1, x: 80, y: 90 } as const;
    expect(shoreFields(far, n, 1, R, { height: (d) => d.x }, [1, 1, 1, 1])).toBeNull();
  });

  it('has the sea of the water before it: strong when open, faint in a bay', () => {
    const middle = cubeFaceUvToDirection(4, 0.5, 0.5);
    /** Land to the west; to the east sea, for `wide` m. */
    const sea = (wide: number) => ({
      heightAt: (d: Readonly<Vec3d>) => {
        const x = (d.x - middle.x) * R;
        return x > 0 && x < wide ? -10 : 5;
      },
    });
    const open = new WaveReach(sea(1e9), R).heightOf(middle);
    const bay = new WaveReach(sea(700), R).heightOf(middle);
    expect(open).toBeGreaterThan(1.5);
    expect(bay).toBeGreaterThan(0);
    expect(bay).toBeLessThan(0.2 * open);
    expect(new WaveReach({ heightAt: () => 5 }, R).heightOf(middle)).toBe(0);
  });

  it('gives neighboring tiles one strength at their common corners, whatever their levels', () => {
    const reach = new WaveReach({ heightAt: (d) => Math.sin(d.x * 900) }, R);
    const a = reach.tile({ face: 4, level: 12, x: 1401, y: 1800 });
    const b = reach.tile({ face: 4, level: 11, x: 701, y: 900 });
    const c = reach.tile({ face: 4, level: 12, x: 1402, y: 1800 });
    expect(a[1]).toBeCloseTo(b[0]!, 6);
    expect(c[0]).toBeCloseTo(b[0]!, 6);
    expect(c[1]).toBeCloseTo((b[0]! + b[1]!) / 2, 5);
  });
});

describe('calm water round harbors and villages on piles', () => {
  const middle = cubeFaceUvToDirection(4, 0.5, 0.5);
  const off = (m: number) =>
    new Vec3d(middle.x + m / R, middle.y, middle.z).normalize() as Readonly<Vec3d>;
  const flags = (f: number, people: number) =>
    havensOf({
      settlements: {
        points: Float64Array.of(middle.x, middle.y, middle.z),
        population: Float32Array.of(people),
        flags: Uint8Array.of(f),
      },
    } as unknown as Parameters<typeof havensOf>[0]);

  it('is kept for ports and pile villages alone, past their jetties', () => {
    expect(flags(0, 5000)).toHaveLength(0);
    expect(flags(SETTLEMENT_PILES, 90)[0]!.radius).toBeGreaterThanOrEqual(640);
    const [town] = flags(SETTLEMENT_PORT, 5000);
    // A quay within 1.35 built-up radii and a jetty of 84 m.
    expect(town!.radius).toBeGreaterThan(1.35 * 10 * Math.sqrt(5000) + 84);
  });

  it('has no waves whatever the coast, wind or level of the tile, and no edge', () => {
    const sea = { heightAt: () => -20 };
    const haven = flags(SETTLEMENT_PILES, 90);
    const { radius } = haven[0]!;
    const reach = new WaveReach(sea, R, haven);
    const open = new WaveReach(sea, R);
    for (const level of [9, 10, 11, 12]) {
      const n = 2 ** level;
      const cell = ((Math.PI / 2) * R) / n;
      const m = Math.sqrt(reach.tile({ face: 4, level, x: n / 2, y: n / 2 }).length) - 1;
      expect(cell / m).toBeLessThan(400);
      // From the middle out along u: what lies between two corners is the mean of theirs.
      for (let x = 0; x * cell < radius; x++) {
        const s = reach.tile({ face: 4, level, x: n / 2 + x, y: n / 2 });
        for (let i = 0; i <= m; i++)
          if ((x + (i - 1) / m) * cell < radius) expect(s[i], `${level} ${x} ${i}`).toBe(0);
      }
    }
    let was = 0;
    for (let d = 0; d < 4000; d += 50) {
      const share = reach.openTo(off(d));
      expect(share).toBeGreaterThanOrEqual(was);
      expect(share - was).toBeLessThan(0.08);
      was = share;
    }
    expect(was).toBe(1);
    expect(reach.heightOf(off(5000))).toBe(open.heightOf(off(5000)));
  });
});

describe('what floats on the drawn waves', () => {
  const S = SAMPLE_RADIUS;
  const moment = { clock: 12, tide: 0, wind: 14, waves: 1 };
  /** The lift at a place of the sample, meters east and north of its origin. */
  const lifts = (x: number, y: number, level: number, strength = 4, o = {}) => {
    const k = tileOver(x, y, level);
    const sheet = buildOnCoast(k, strength)!;
    const reader = new SheetReader(sheet, 64);
    return (e: number, clock = moment.clock) =>
      reader.liftAt(samplePoint(x + e, y), S, { ...moment, ...o, clock }, 0);
  };

  it('goes smoothly up and down on them, and stands never under the flat water', () => {
    // The sample's sea falls by 0.004 m/m: 13 m deep here, where the sheet's squares are wide.
    const at = lifts(6000, -2500, 12);
    let [lo, hi, was] = [Infinity, -Infinity, at(0, 0)!];
    for (let t = 0.05; t < 60; t += 0.05) {
      const h = at(0, t)!;
      expect(Math.abs(h - was)).toBeLessThan(0.25);
      was = h;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi - lo).toBeGreaterThan(3.5);
    expect(hi - lo).toBeLessThan(7.5);
  });

  it('has none in sheltered water, nor with the waves off, nor off the sheet', () => {
    expect(lifts(3400, -2500, 12, 0.05)(0)).toBeLessThan(0.02);
    expect(lifts(3400, -2500, 12, 4, { waves: 0 })(0)).toBe(0);
    expect(lifts(3400, -2500, 12)(5000)).toBeNull();
  });

  it('grows with the wind without moving the pattern', () => {
    expect(swellStrength(5, 14)).toBeGreaterThan(2 * swellStrength(5, 3));
    expect(swellShare(5, 100)).toBeGreaterThan(0);
    const [calm, windy] = [3, 14].map((wind) => lifts(3700, -2500, 12, 4, { wind }));
    const ratio = windy!(0)! / calm!(0)!;
    for (let e = 0; e < 30; e += 3)
      if (calm!(e)! > 0.02) expect(windy!(e)! / calm!(e)!).toBeCloseTo(ratio, 6);
  });
});

describe('ripples', () => {
  it('grow with the wind and with its gusts', () => {
    expect(breeze(0)).toBe(0);
    expect(breeze(RIPPLES.wind[1])).toBe(1);
    expect(rippleSlope(9, 0, 1)).toBeGreaterThan(3 * rippleSlope(0.5, 0, 1));
    expect(rippleSlope(9, 1, 0)).toBeGreaterThan(rippleSlope(9, 0, 1));
    expect(rippleSlope(5, 0, 1, 0.2)).toBeGreaterThan(rippleSlope(5, 0, 1, -0.2));
    // A river's own current makes them, not the gusts.
    expect(rippleSlope(5, 0, 0, 0.2)).toBe(rippleSlope(5, 0, 0));
  });

  it('are rings where rain falls, as many as it is strong', () => {
    const count = (rain: number) => {
      let n = 0;
      for (let i = 0; i < 40; i++)
        for (let j = 0; j < 40; j++) if (rainRing(i, j, 0, 3.7, rain)) n++;
      return n;
    };
    expect(count(0)).toBe(0);
    expect(count(0.3)).toBeGreaterThan(20);
    expect(count(1)).toBeGreaterThan(3 * count(0.3));
  });

  it('keep a ring in its cell, and end it before another begins', () => {
    for (const [layer, cell] of RAIN_RINGS.cells.entries()) {
      expect((SHEET.period / cell) % 1).toBe(0);
      for (let i = 0; i < 30; i++)
        for (let t = 0; t < 3; t += 0.1) {
          const ring = rainRing(i, 5, layer as 0 | 1, t, 1);
          if (!ring) continue;
          expect(ring.age).toBeGreaterThanOrEqual(0);
          expect(ring.age).toBeLessThan(1);
          const most = Math.max(Math.abs(ring.x), Math.abs(ring.y));
          expect(most + ring.age * RAIN_RINGS.radius * cell).toBeLessThan(cell / 2);
        }
    }
  });
});

describe('the mirror', () => {
  it('is whole in calm air and broken by wind, rain and current', () => {
    expect(mirrorStrength(0, 0, 0)).toBe(MIRROR.strength[0]);
    expect(mirrorStrength(1, 0, 0)).toBeCloseTo(MIRROR.strength[1], 9);
    expect(mirrorStrength(0, 1, 0)).toBeLessThan(0.3);
    expect(mirrorStrength(0, 0, MIRROR.current[1])).toBe(0);
  });

  it('is clear on a lowland river, weaker on a fast smooth one, and gone on rapids', () => {
    expect(mirrorStrength(0, 0, 2, 0)).toBe(MIRROR.strength[0]);
    const fast = mirrorStrength(0, 0, 7, 0.4);
    expect(fast).toBeGreaterThan(0.5);
    expect(fast).toBeLessThan(0.8);
    expect(mirrorStrength(0, 0, 4, 0.7)).toBe(0);
  });
});
