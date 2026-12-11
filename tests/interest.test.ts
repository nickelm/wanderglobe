import { describe, expect, it } from 'vitest';
import { appearance, APPEAR_DISTANCES, meshSpacing } from '../src/app/bench/appearance';
import { benchInterest, pathRoute } from '../src/app/bench/interestBench';
import type { BenchPath } from '../src/app/bench/path';
import { Vec3d } from '../src/core/vec3d';
import { offsetPoint } from '../src/world/edits/frame';
import {
  detectAlongRoutes,
  detectForms,
  INTEREST,
  legibility,
  routeInterest,
  routeSamples,
  sizeClass,
  summarizeInterest,
} from '../src/world/graph/interest';
import type { InterestFeature, InterestGround } from '../src/world/graph/interest';

const R = 500_000;
const START = new Vec3d(0.3, 0.5, 0.8).normalize();
/** Due east from the start. */
const HEADING = Math.PI / 2;
const at = (along: number, across = 0) => offsetPoint(START, HEADING, along, across, R);
const flat: InterestGround = { height: () => 100 };
const straight = (length: number) => routeSamples([at(0), at(length)], R);

/** Small features (6 m across, 1.5 m high: legible within about 145 m) beside the route. */
function every(spacing: number, length: number, kinds: string[], size = 1.5): InterestFeature[] {
  const out: InterestFeature[] = [];
  for (let k = 0, d = 30; d < length; k++, d += spacing) {
    const p = at(d, 8);
    out.push({
      kind: kinds[k % kinds.length]!,
      source: 'record',
      point: [p.x, p.y, p.z],
      width: 6,
      height: size,
      top: 100 + size,
      flat: false,
      landmark: false,
      size,
    });
  }
  return out;
}

describe('interest metric (P-039, D-309)', () => {
  it('samples a route every 5 m along great circles', () => {
    const s = straight(1000);
    expect(s.length).toBe(201);
    expect(s[200]!.along).toBeCloseTo(1000, 1);
    expect(s[100]!.point.dot(at(500))).toBeCloseTo(1, 12);
    expect(s[0]!.forward.dot(s[0]!.point)).toBeCloseTo(0, 12);
  });

  it('scores a median gap of 11 s with a feature every 60 m', () => {
    const length = 6000;
    // Features run on past the end, so the last stretch is not a quiet gap.
    const features = every(60, length + 400, ['knoll', 'pond', 'copse', 'wall', 'bridge']);
    const r = routeInterest(straight(length), features, flat, R);
    const s = summarizeInterest([r]);
    // 60 m at the run (5.5 m/s) is 10.9 s.
    expect(s.g50).toBeCloseTo(60 / INTEREST.speed, 6);
    expect(Math.round(s.g50)).toBe(11);
    expect(s.g90).toBeCloseTo(60 / INTEREST.speed, 6);
    expect(s.quiet).toBe(0);
    expect(s.coverage).toBeGreaterThan(0.99);
    expect(s.meets.g50 && s.meets.g90 && s.meets.quiet && s.meets.coverage).toBe(true);
    expect(s.variety.kinds).toBe(5);
  });

  it('counts a row of one kind once per 30 s (habituation)', () => {
    const length = 3000;
    const r = routeInterest(straight(length), every(60, length, ['knoll']), flat, R);
    const gaps = r.gaps.slice(1, -1);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(INTEREST.habituation - 1e-9);
    // A size class apart counts again: alternate knolls of 1.5 m and 4 m (2.5 times).
    expect(sizeClass(1.5)).not.toBe(sizeClass(4));
    const mixed = every(60, length, ['knoll']).map((f, k) =>
      k % 2 ? { ...f, height: 4, top: 104, size: 4 } : f,
    );
    const r2 = routeInterest(straight(length), mixed, flat, R);
    expect(r2.beats.length).toBeGreaterThan(r.beats.length * 1.4);
  });

  it('reads a bare route as all quiet and a sparse one as mostly quiet', () => {
    const empty = summarizeInterest([routeInterest(straight(2000), [], flat, R)]);
    expect(empty.beats).toBe(0);
    expect(empty.coverage).toBe(0);
    expect(empty.quiet).toBe(1);
    expect(empty.meets.quiet).toBe(false);
    const sparse = summarizeInterest([
      routeInterest(straight(3000), every(300, 3000, ['a', 'b']), flat, R),
    ]);
    expect(sparse.g50).toBeCloseTo(300 / INTEREST.speed, 6);
    expect(sparse.quiet).toBeGreaterThan(0.9);
    expect(sparse.meets.g90).toBe(false);
  });

  it('needs a feature in the forward field, legible and in line of sight', () => {
    const route = straight(400);
    // Behind the start, out of the field: never in view.
    const back = at(-100, 0);
    const behind: InterestFeature = {
      kind: 'knoll',
      source: 'record',
      point: [back.x, back.y, back.z],
      width: 40,
      height: 10,
      top: 110,
      flat: false,
      landmark: false,
      size: 10,
    };
    expect(routeInterest(route, [behind], flat, R).beats).toHaveLength(0);
    // A bank 10 m high across the way at 200 m hides a knoll at 300 m until the route is on it.
    const ahead = at(300, 0);
    const knoll = { ...behind, point: [ahead.x, ahead.y, ahead.z] as [number, number, number] };
    const wall: InterestGround = {
      height: (d) => {
        const along = Math.acos(Math.min(1, d.dot(START))) * R;
        return along > 170 && along < 230 ? 110 : 100;
      },
    };
    const knollBeats = (g: InterestGround) =>
      routeInterest(route, [knoll], g, R).beats.filter((b) => b.kind === 'knoll');
    const open = knollBeats(flat);
    const hidden = knollBeats(wall);
    expect(open[0]!.along).toBe(0);
    expect(hidden[0]!.along).toBeGreaterThan(150);
    // Legibility: 24 effective pixels.
    expect(legibility(0.02, 0.02, 0, false)).toBeCloseTo(0.02 * 1158, 6);
    expect(legibility(0.02, 0.02, 0, true)).toBeCloseTo(0.02 * 1158 * 1.5, 6);
  });

  it('beats on a reveal: cresting a rise over a valley', () => {
    // A ridge 30 m high at 500 m, falling to a valley 80 m below the start beyond it.
    const ridge: InterestGround = {
      height: (d) => {
        const along = Math.acos(Math.min(1, d.dot(START))) * R;
        if (along < 500) return 100 + (30 * along) / 500;
        return Math.max(20, 130 - (along - 500) * 0.4);
      },
    };
    const r = routeInterest(straight(700), [], ridge, R);
    const reveals = r.beats.filter((b) => b.kind === 'reveal');
    expect(reveals.length).toBe(1);
    expect(reveals[0]!.along).toBeGreaterThan(400);
    expect(reveals[0]!.along).toBeLessThan(560);
  });

  it('excuses one flat quiet stretch per 10 km that ends in a landmark', () => {
    const length = 10_400;
    const p = at(450, 0);
    const village: InterestFeature = {
      kind: 'village',
      source: 'record',
      point: [p.x, p.y, p.z],
      width: 6,
      height: 1.5,
      top: 101.5,
      flat: false,
      landmark: true,
      size: 6,
    };
    const features = [village, ...every(60, length, ['a', 'b', 'c', 'd']).slice(8)];
    const r = routeInterest(straight(length), features, flat, R);
    expect(r.excused).toBeGreaterThan(INTEREST.quietGap);
    const s = summarizeInterest([r]);
    expect(s.quietExcused).toBeLessThan(s.quiet);
  });

  it('detects a knoll by its prominence and a low swell only near the route', () => {
    const bumps = [
      { at: at(300, 200), height: 10, sigma: 40 },
      { at: at(600, 40), height: 2, sigma: 30 },
      { at: at(600, 500), height: 2, sigma: 30 },
    ];
    const ground: InterestGround = {
      height: (d) => {
        let h = 50;
        for (const b of bumps) {
          const r = Math.acos(Math.min(1, d.dot(b.at))) * R;
          h += b.height * Math.exp((-r * r) / (2 * b.sigma * b.sigma));
        }
        return h;
      },
    };
    const route = routeSamples([at(0), at(1200)], R);
    const found = detectAlongRoutes([route], ground, R);
    const rises = found.filter((f) => f.kind === 'rise');
    const near = (p: Vec3d) =>
      rises.find((f) => Math.acos(Math.min(1, p.dot(new Vec3d(...f.point)))) * R < 40);
    const knoll = near(bumps[0]!.at)!;
    expect(knoll).toBeDefined();
    expect(knoll.height).toBeGreaterThan(6);
    expect(knoll.height).toBeLessThan(11);
    expect(near(bumps[1]!.at)).toBeDefined();
    expect(near(bumps[2]!.at)).toBeUndefined();
    expect(found.filter((f) => f.kind === 'hollow')).toHaveLength(0);
    // Deterministic.
    expect(detectAlongRoutes([route], ground, R)).toEqual(found);
  });

  it('finds ponds, copses, clearings and forest edges in the cover', () => {
    const pond = at(200, 150);
    const copse = at(-300, -200);
    const wood = at(400, -400);
    const dist = (d: Readonly<Vec3d>, c: Vec3d) => Math.acos(Math.min(1, d.dot(c))) * R;
    const forms = detectForms(START, 1000, flat, R, {
      cover: {
        water: (d) => dist(d, pond) < 60,
        forest: (d) => {
          if (dist(d, copse) < 50) return 1;
          // A wood 300 m round with a clearing 80 m round in it.
          const w = dist(d, wood);
          return w < 300 && w > 80 ? 1 : 0;
        },
      },
    });
    const kinds = forms.map((f) => f.kind);
    expect(kinds).toContain('pond');
    expect(kinds).toContain('copse');
    expect(kinds).toContain('clearing');
    expect(kinds.filter((k) => k === 'forest edge').length).toBeGreaterThan(5);
    const p = forms.find((f) => f.kind === 'pond')!;
    expect(dist(new Vec3d(...p.point), pond)).toBeLessThan(25);
    expect(p.flat).toBe(true);
  });

  it('walks a benchmark path every 5 m at its own eye', () => {
    const lat = (d: Vec3d) => Math.asin(d.y);
    const lon = (d: Vec3d) => Math.atan2(d.x, d.z);
    const end = at(550);
    const path: BenchPath = {
      name: 'test',
      description: '',
      seed: '1',
      generatorVersion: 0,
      globalResolution: 0,
      keys: [
        { t: 0, lat: lat(START), lon: lon(START), height: 2.7, pitch: 0 },
        { t: 100, lat: lat(end), lon: lon(end), height: 2.7, pitch: 0 },
      ],
    };
    const route = pathRoute(path, R)!;
    expect(route.length).toBeGreaterThanOrEqual(110);
    expect(route[1]!.along).toBe(5);
    expect(route[0]!.eye).toBe(2.7);
    // Facing along the way.
    const ahead = at(100);
    expect(route[0]!.forward.dot(ahead.clone().sub(START).normalize())).toBeGreaterThan(0.999);
    const r = benchInterest(path, { heightAt: () => 100, groundAt: () => null }, null, R)!;
    expect(r.summary.beats).toBe(0);
    expect(r.missing).toBe(0);
    // A tunnel's path has none.
    const bore = { ...path, keys: path.keys.map((k) => ({ ...k, floor: 50 })) };
    expect(pathRoute(bore, R)).toBeNull();
  });

  it('turns the drawn levels ahead into the distance a wavelength appears at', () => {
    expect(meshSpacing(12, R)).toBeCloseTo(3.0, 1);
    // Level 12 to 20 m, then one level coarser per doubling of distance.
    const levels = APPEAR_DISTANCES.map((d) =>
      Math.max(0, 12 - Math.max(0, Math.round(Math.log2(d / 20)))),
    );
    const a = appearance([levels, levels, levels], R);
    const f12 = a.factors.find((f) => f.wavelength === 12)!;
    // 12 m needs a spacing of 6 m: level 11, drawn to 40 m.
    expect(f12.distance).toBe(40);
    expect(f12.factor).toBeCloseTo(40 / 12, 1);
    const f6 = a.factors.find((f) => f.wavelength === 6)!;
    expect(f6.distance).toBeGreaterThanOrEqual(20);
    expect(f6.distance).toBeLessThan(40);
  });
});
