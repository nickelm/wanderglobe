/**
 * The world queries under the tide (`world/query/tide.ts`): the water they answer with stands where
 * the drawn surface's own formula puts it, a flat is dry at low tide and under water at high, and
 * what no tide reaches keeps its level. Without a tide nothing changes.
 */
import { describe, expect, it } from 'vitest';
import { EARTH_ORBIT } from '../src/core/calendar';
import { rng } from '../src/core/rng';
import { HOUR, MINUTE } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { SURFACE_LOOK } from '../src/render/world/water/surface/sheetMaterial';
import { openShore } from '../src/render/world/water/surface/sheetReach';
import { buildSheet } from '../src/render/world/water/surface/sheetMesh';
import { KinematicBody } from '../src/world/body';
import type { ChannelSource } from '../src/world/edits';
import { groundOf, WorldQuery } from '../src/world/query';
import type { QueryTide } from '../src/world/query';
import { TIDE_TUNING, tideLevel, tidePhase, TideWave } from '../src/world/water/tides';
import { NO_WATER } from '../src/world/water/waterData';
import { SAMPLE_RADIUS as R, samplePoint } from './helpers/channels';
import { at as tileAt, builtAt, input, RANGE } from './waterSheets';

const here = samplePoint(2600, -900);
/** The first time from `t0` on at which the tide at the sample's coast is at its lowest or highest. */
function extreme(sign: 1 | -1, t0 = 0): number {
  let best = t0;
  // A spring tide lies in any half month.
  for (let t = t0; t < t0 + 16 * 24 * HOUR; t += 5 * MINUTE)
    if (sign * tidePhase(here, t) > sign * tidePhase(here, best)) best = t;
  return best;
}
const LOW = extreme(-1);
const HIGH = extreme(1);

const clock = { t: 0 };
const tide: QueryTide = { now: () => clock.t, coast: input.coast! };
const rivers: ChannelSource = {
  segments: input.source.segments,
  forTile: (k, m) => input.source.forTile(k, m),
  source: input.source,
};
/** Standing water as the drawn ground answers it: a lake, and the sea wherever the bed is below it. */
const standing = (d: Readonly<Vec3d>): number | null => {
  const lake = input.lake!(d);
  return lake !== NO_WATER ? lake : input.ground(d) <= 0 ? 0 : null;
};
const make = (withTide: boolean, more: Partial<ConstructorParameters<typeof WorldQuery>[0]> = {}) =>
  new WorldQuery({
    radius: R,
    ground: groundOf(input.ground, standing),
    rivers,
    tide: withTide ? tide : null,
    ...more,
  });
const mean = make(false);
const tidal = make(true);

describe('the tide of one moment', () => {
  it('is tidePhase everywhere', () => {
    const wave = new TideWave();
    const r = rng(7, 'tide-wave');
    const d = new Vec3d();
    for (let k = 0; k < 2000; k++) {
      d.set(r.nextFloat() - 0.5, r.nextFloat() - 0.5, r.nextFloat() - 0.5).normalize();
      const t = 4e7 * r.nextFloat();
      expect(wave.phase(d, t)).toBeCloseTo(tidePhase(d, t, EARTH_ORBIT), 9);
    }
    expect(wave.phase(new Vec3d(0, 1, 0), 0)).toBe(0);
  });

  it('leaves a channel the depth the drawn water keeps', () => {
    expect(TIDE_TUNING.kept).toBe(SURFACE_LOOK.kept);
  });
});

describe('the queries under the tide', () => {
  it('stand where the drawn surface stands, at every tide', () => {
    expect(tidePhase(here, LOW)).toBeLessThan(-0.95);
    expect(tidePhase(here, HIGH)).toBeGreaterThan(0.95);
    let wet = 0;
    let apart = 0;
    const d = new Vec3d();
    for (const [x, y] of [
      [2300, -900],
      [2700, -900],
      [2500, -1500],
      [1500, -900],
    ] as const) {
      const k = tileAt(x, y, 11);
      const b = builtAt(k);
      const s = buildSheet(b.cells, R, b.shown, openShore(k, b.cells.size, b.cells.border, input))!;
      const { position: P, water: W, tide: T } = s.attributes;
      for (const t of [LOW, HIGH, LOW + 1.5 * HOUR, LOW + 3 * HOUR, HIGH + 2 * HOUR]) {
        clock.t = t;
        for (let v = 0; v < s.vertices; v += 3) {
          const p = [P[3 * v]!, P[3 * v + 1]!, P[3 * v + 2]!] as const;
          d.set(s.origin.x + p[0], s.origin.y + p[1], s.origin.z + p[2]);
          const level = d.length() - R;
          d.normalize();
          // The vertex stage's own lines (`sheetMaterial.ts`).
          const amp = tidePhase(d, t) * T[4 * v]!;
          const deep = W[4 * v]!;
          let ebb = Math.min(amp, 0);
          const running = Math.max(ebb, Math.max(deep, 0) * (SURFACE_LOOK.kept - 1));
          ebb = running + (ebb - running) * T[4 * v + 3]!;
          const moved = Math.max(amp, 0) + ebb;
          const a = tidal.water(d)!;
          if (deep + moved > 0.05 && T[4 * v + 2]! > 0.5 && a.kind !== null) {
            wet++;
            if (Math.abs(a.surface - (level + moved)) > 0.05) apart++;
          }
          // Wet in one alone: no more than the shore's cell.
          if (deep + moved > 0.25 && T[4 * v + 2]! > 0.5 && a.kind === null) apart++;
        }
      }
    }
    expect(wet).toBeGreaterThan(9000);
    expect(apart / wet).toBeLessThan(0.01);
  });

  it('bare a flat at low tide and cover it at high', () => {
    // The foreshore falls 0.4 m in 100 m; its shore lies at x = 2725.
    const flat = samplePoint(3000, -1500);
    const beach = samplePoint(2500, -1500);
    expect(mean.water(flat)).toMatchObject({ kind: 'sea', surface: 0 });
    expect(mean.water(beach)).toMatchObject({ kind: null });
    clock.t = LOW;
    const bed = input.ground(flat);
    expect(bed).toBeLessThan(-1);
    expect(tidal.water(flat)).toMatchObject({ kind: null, surface: bed, bed, depth: 0 });
    expect(tidal.ground(flat)).toMatchObject({ height: bed, surface: bed });
    expect(tidal.surface(flat)!.water).toBeNull();
    const body = { height: 1.8, radius: 0.35, stand: 1, wade: 0.05 };
    expect(tidal.walkable(flat, body)!.ok).toBe(true);
    expect(tidal.body.waterLevel!(flat)).toBeNull();
    clock.t = HIGH;
    const level = tideLevel(input.coast!, beach, HIGH);
    const a = tidal.water(beach)!;
    expect(a.kind).toBe('sea');
    expect(a.surface).toBeCloseTo(level, 9);
    expect(a.depth).toBeCloseTo(level - input.ground(beach), 9);
    expect(tidal.walkable(beach, body)!.blocked).toBe('water');
    expect(tidal.seaLevel(beach)).toBeCloseTo(level, 9);
    // A ray meets the water where it stands now, and the water hides what lies under it.
    const eye = beach.clone().scale(R + 10);
    const down = beach.clone().scale(-1);
    expect(tidal.raycast(eye, down, 30, { water: true }).hit).toMatchObject({ what: 'water' });
    expect(tidal.raycast(eye, down, 30, { water: true }).hit!.distance).toBeCloseTo(10 - level, 1);
    const under = beach.clone().scale(R + 0.5 * (a.surface + a.bed));
    expect(tidal.sight(eye, under)).toBe(false);
    expect(mean.sight(eye, under)).toBe(true);
  });

  it('keep a channel running at low tide, and carry the tide up it as far as it reaches', () => {
    // The river that runs into the sea: its level is 0 from x = 2600 on, 0.4 m at 1600.
    for (const [x, reached] of [
      [2590, true],
      [2000, true],
      [-1500, false],
    ] as const) {
      const p = samplePoint(x, x > 0 ? -900 : 0);
      const m = mean.water(p)!;
      if (x < 0) {
        // The meandering river of the uplands, 300 m up.
        expect(m.surface).toBeGreaterThan(290);
      } else expect(m.kind).not.toBeNull();
      clock.t = LOW;
      const l = tidal.water(p)!;
      clock.t = HIGH;
      const h = tidal.water(p)!;
      if (!reached) {
        expect(l).toEqual(m);
        expect(h).toEqual(m);
        continue;
      }
      expect(l.surface).toBeLessThan(m.surface - 0.3);
      expect(l.depth).toBeGreaterThanOrEqual(TIDE_TUNING.kept * m.depth - 1e-9);
      expect(h.surface).toBeGreaterThan(m.surface + 0.3);
    }
  });

  it('leave the lakes, and low ground far from the sea, as they are', () => {
    const lake = samplePoint(-900, 700);
    clock.t = HIGH;
    expect(tidal.water(lake)).toEqual(mean.water(lake));
    clock.t = LOW;
    expect(tidal.water(lake)).toEqual(mean.water(lake));
    // A plain 0.3 m high, the sea from x = 0 on: the tide covers it within 1.5 km of the sea.
    const xOf = (d: Readonly<Vec3d>) =>
      (Math.atan2(d.x, d.z) - Math.PI / 6) * R * Math.cos((20 * Math.PI) / 180);
    const h = (d: Readonly<Vec3d>) => (xOf(d) > 0 ? -5 : 0.3);
    const q = new WorldQuery({
      radius: R,
      ground: groundOf(h, (d) => (h(d) <= 0 ? 0 : null)),
      tide: { now: () => HIGH, coast: { tidalRange: () => RANGE, heightAt: h } },
    });
    expect(q.water(samplePoint(-900, 0))!.kind).toBe('sea');
    expect(q.water(samplePoint(-1800, 0))!.kind).toBeNull();
  });

  it('answer as ever without a tide, at mean tide, and without a coast', () => {
    // A moment at which the tide crosses the mean.
    let t = LOW;
    let hi = LOW + 7 * HOUR;
    for (let k = 0; k < 60; k++) {
      const m = (t + hi) / 2;
      if (tidePhase(here, m) < 0) t = m;
      else hi = m;
    }
    clock.t = t;
    const plain = make(true, { tide: { now: () => HIGH } });
    const r = rng(3, 'tide-mean');
    let cut = 0;
    for (let k = 0; k < 400; k++) {
      const p = samplePoint(1500 + 2500 * r.nextFloat(), -1700 + 1100 * r.nextFloat());
      const m = mean.water(p)!;
      expect(plain.water(p)).toEqual(m);
      const w = tidal.water(p)!;
      if (w.kind === 'river' && m.kind === 'sea') {
        // A bed cut below the sea's level: the river's own level, as the meshes draw it.
        cut++;
        expect(m.bed).toBeLessThan(0);
        expect(w.surface).toBeGreaterThan(-0.01);
        expect(w.surface).toBeLessThan(0.5);
      } else expect(Math.abs(w.surface - m.surface)).toBeLessThan(0.01);
    }
    expect(cut).toBeGreaterThan(0);
    expect(plain.seaLevel(here)).toBe(0);
  });

  it('put a body down on a bared flat, and on the level of a sea that lies lower', () => {
    const spec = {
      height: 1.8,
      footprint: 0.5,
      step: 0.4,
      stepDown: 0.5,
      climb: 1,
      probe: 0.6,
      stand: 1.03,
      gravity: 9.81,
    };
    const flat = samplePoint(3000, -1500);
    clock.t = LOW;
    const b = new KinematicBody(R, tidal.body, spec);
    b.place(flat);
    expect(b.height).toBeCloseTo(input.ground(flat), 9);
    expect(b.onGround).toBe(true);
    expect(b.step(new Vec3d(), 1 / 60).landed).toBeNull();
    const sea = samplePoint(4500, -1500);
    b.place(sea);
    expect(b.height).toBeCloseTo(tidal.seaLevel(sea), 9);
    // Without a tide, on the sea's own level as ever.
    const m = new KinematicBody(R, mean.body, spec);
    m.place(sea);
    expect(m.height).toBe(0);
  });
});
