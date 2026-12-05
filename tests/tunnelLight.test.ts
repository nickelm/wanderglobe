/**
 * Light inside a carved tunnel (WP-2.36a, D-114): the form factor of a mouth's opening, the
 * portal light baked per vertex, where a point lies in a bore, the enclosure, the bore's air
 * boxes for precipitation, and a figure's light. The shaders are judged by renders
 * (`VIEWS=walkin` in tools/render.preview.ts).
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { linePlanes } from '../src/world/edits/ground';
import {
  crownHeight,
  TUNNEL,
  tunnelFrame,
  tunnelPlace,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { buildTunnelChunk, tunnelChunks } from '../src/render/world/infra/tunnelKit';
import {
  apertureOutline,
  boreBoxes,
  BoreSampler,
  enclosure,
  figurePortalLight,
  formFactor,
  INDOOR,
  inwardDistance,
  shelter,
  torchLightAt,
} from '../src/render/world/infra/tunnelLight';
import { torchLayout } from '../src/world/networks/tunnels';
import { R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';
import type { SampleRoad } from './helpers/tunnelSample';

/** A long, tightly winding main road under a mountain: its mouths hidden past the first bends. */
const SNAKE: SampleRoad = {
  from: -1500,
  to: 1500,
  y: (x) => 90 * Math.sin(x / 70),
  ground: (x) => 100 + 300 * Math.exp(-((x / 1300) ** 4)),
  design: () => 100,
};

/** The form factor of a w × h rectangle with a corner on the normal at distance d, parallel. */
function cornerRectangle(w: number, h: number, d: number): number {
  const x = w / d;
  const y = h / d;
  const ax = x / Math.sqrt(1 + x * x);
  const ay = y / Math.sqrt(1 + y * y);
  return (
    (ax * Math.atan(y / Math.sqrt(1 + x * x)) + ay * Math.atan(x / Math.sqrt(1 + y * y))) /
    (2 * Math.PI)
  );
}

describe('the form factor', () => {
  const x = new Vec3d(0, 0, 0);
  const n = new Vec3d(0, 0, 1);
  const square = (a: number, d: number) => [
    new Vec3d(-a, -a, d),
    new Vec3d(a, -a, d),
    new Vec3d(a, a, d),
    new Vec3d(-a, a, d),
  ];

  it('agrees with the closed form for a parallel square, at every distance', () => {
    for (const d of [0.5, 2, 10, 50]) {
      const want = 4 * cornerRectangle(1.5, 1.5, d);
      expect(formFactor(x, n, square(1.5, d))).toBeCloseTo(want, 6);
    }
  });

  it('is the same for either winding, near 1 for a huge polygon, and 0 behind the surface', () => {
    const sq = square(2, 3);
    expect(formFactor(x, n, [...sq].reverse())).toBeCloseTo(formFactor(x, n, sq), 12);
    expect(formFactor(x, n, square(1e4, 1))).toBeGreaterThan(0.999);
    expect(formFactor(x, n, square(2, -3))).toBe(0);
  });

  it('clips a polygon that straddles the surface’s plane to the half in front', () => {
    // A wall square standing across the plane: the half above it, a corner rectangle pair.
    const wall = [
      new Vec3d(-1, 2, -1),
      new Vec3d(1, 2, -1),
      new Vec3d(1, 2, 1),
      new Vec3d(-1, 2, 1),
    ];
    const half = [new Vec3d(-1, 2, 0), new Vec3d(1, 2, 0), new Vec3d(1, 2, 1), new Vec3d(-1, 2, 1)];
    expect(formFactor(x, n, wall)).toBeCloseTo(formFactor(x, n, half), 12);
    expect(formFactor(x, n, wall)).toBeGreaterThan(0);
  });
});

describe('the portal light baked per vertex', () => {
  const al = sampleAlignments(STRAIGHT);
  const t = tunnelRecords(al)[0]!;
  const chunks = tunnelChunks(t, 0, R);
  const g = buildTunnelChunk(t, chunks[0]!, R, 7);

  /** The floor's vertices on the axis (|u| < 1.5 m): arc length and entry view, bounce, sight. */
  const floor = () => {
    const out: { s: number; f: number; b: number; seen: number }[] = [];
    for (let v = 0; v < g.triangles * 3; v++) {
      const [s, u, h] = [g.bore[v * 3]!, g.bore[v * 3 + 1]!, g.bore[v * 3 + 2]!];
      if (Math.abs(h) > 1e-3 || Math.abs(u) > t.halfWidth + 0.1) continue;
      if (s <= t.portals[0] || s >= t.portals[1]) continue;
      out.push({ s, f: g.portal[v * 4]!, b: g.portal[v * 4 + 2]!, seen: g.sight[v * 2]! });
    }
    return out.sort((a, b) => a.s - b.s);
  };

  it('gives every vertex its view of each mouth and the bounce, falling off inward', () => {
    expect(g.portal.length).toBe(g.triangles * 3 * 4);
    expect(g.sight.length).toBe(g.triangles * 3 * 2);
    const f = floor();
    expect(f.length).toBeGreaterThan(20);
    const near = f.filter((p) => p.s - t.portals[0] < 6);
    const deep = f.filter((p) => p.s - t.portals[0] > 40 && t.portals[1] - p.s > 40);
    expect(near.length).toBeGreaterThan(0);
    expect(deep.length).toBeGreaterThan(0);
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    // Near the mouth the floor sees a good part of the opening; 40 m in, little.
    expect(mean(near.map((p) => p.f))).toBeGreaterThan(0.02);
    expect(Math.max(...deep.map((p) => p.f))).toBeLessThan(0.005);
    // The bounce: exp(−d / λ), λ the passage's width.
    for (const p of f) {
      const d = p.s - t.portals[0];
      if (d < INDOOR.reach) expect(p.b).toBeCloseTo(Math.exp(-d / (2 * t.halfWidth)), 4);
    }
    // A straight bore sees its mouth all the way, within the bake's reach.
    for (const p of f) expect(p.seen).toBe(p.s - t.portals[0] < INDOOR.reach ? 1 : 0);
  });

  it('lights nothing outside a face from the bake: the world shades it', () => {
    for (let v = 0; v < g.triangles * 3; v++) {
      const s = g.bore[v * 3]!;
      if (s >= t.portals[0]) continue;
      expect(g.portal[v * 4]).toBe(0);
      expect(g.portal[v * 4 + 2]).toBe(1);
    }
  });

  it('hides a mouth past the bends of a winding bore', () => {
    const w = tunnelRecords(sampleAlignments(SNAKE))[0]!;
    const sm = new BoreSampler(w, 0, R);
    // Along the axis from the face in: the opening is seen near it, not beyond the bends.
    const seen = (g: number) => sm.sightOf(tunnelPoint(w, w.portals[0] + g, R, 1.5), g);
    expect(seen(5)).toBe(1);
    expect(seen(150)).toBe(0);
  });
});

describe('a place in a tunnel', () => {
  const t = tunnelRecords(sampleAlignments(WINDING))[0]!;
  const planes = linePlanes(t.points);

  it('reads back the arc length, offset and height of a point in the bore', () => {
    for (const s of [t.portals[0] + 3, (t.portals[0] + t.portals[1]) / 2, t.portals[1] - 5]) {
      for (const [u, h] of [
        [0, 1.5],
        [-3, 0.2],
        [3.5, 4],
      ] as const) {
        const p = tunnelPoint(t, s, R, h).addScaled(tunnelFrame(t, s).r, u);
        const at = tunnelPlace(t, planes, p, R)!;
        expect(at.s).toBeCloseTo(s, 0);
        expect(at.lateral).toBeCloseTo(u, 1);
        expect(at.height).toBeCloseTo(h, 1);
      }
    }
  });

  it('rises from no enclosure at a face to full a few meters in, none outside', () => {
    const at = (s: number, h = 1.7) =>
      inwardDistance(t, tunnelPlace(t, planes, tunnelPoint(t, s, R, h), R)!);
    expect(enclosure(at(t.portals[0] - 3))).toBe(0);
    expect(enclosure(at(t.portals[0] + 0.5))).toBeLessThan(0.03);
    expect(enclosure(at(t.portals[0] + INDOOR.depth / 2))).toBeCloseTo(0.5, 1);
    expect(enclosure(at(t.portals[0] + INDOOR.depth + 5))).toBe(1);
    expect(shelter(at(t.portals[0] + 0.5))).toBeLessThan(0.5);
    expect(shelter(at(t.portals[0] + 3))).toBe(1);
    // Over the bore, on the hill: outside.
    expect(at((t.portals[0] + t.portals[1]) / 2, crownHeight(t.halfWidth) + 20)).toBe(0);
  });
});

describe('the bore’s air', () => {
  const t = tunnelRecords(sampleAlignments(WINDING))[0]!;

  it('is boxed between the faces near a place, so rain stays out and falls past the mouth', () => {
    const out: number[] = [];
    const s = t.portals[0] + 20;
    const n = boreBoxes(t, s - 56, s + 56, R, 14, 8, out);
    expect(n).toBeGreaterThan(3);
    expect(out.length).toBe(n * 12);
    const inside = (p: Vec3d) => {
      for (let k = 0; k < n; k++) {
        const o = k * 12;
        const c = new Vec3d(out[o]!, out[o + 1]!, out[o + 2]!);
        const f = new Vec3d(out[o + 4]!, out[o + 5]!, out[o + 6]!);
        const r = new Vec3d(out[o + 8]!, out[o + 9]!, out[o + 10]!);
        const u = r.clone().cross(f);
        const d = p.clone().sub(c);
        if (
          Math.abs(d.dot(f)) < out[o + 3]! &&
          Math.abs(d.dot(r)) < out[o + 7]! &&
          d.dot(u) > -1 &&
          d.dot(u) < out[o + 11]!
        )
          return true;
      }
      return false;
    };
    for (let q = t.portals[0] + 0.5; q < s + 50; q += 2) {
      const { r } = tunnelFrame(t, q);
      for (const [u, h] of [
        [0, 1],
        [t.halfWidth - 0.3, 2.5],
        [-(t.halfWidth - 0.3), 3],
        [0, crownHeight(t.halfWidth) - 0.3],
      ] as const)
        expect(inside(tunnelPoint(t, q, R, h).addScaled(r, u))).toBe(true);
    }
    // Beyond the face, in the cutting, and over the hill: open air.
    expect(inside(tunnelPoint(t, t.portals[0] - 2, R, 2))).toBe(false);
    expect(inside(tunnelPoint(t, s, R, crownHeight(t.halfWidth) + 4))).toBe(false);
  });
});

describe('a figure in a tunnel', () => {
  const t = tunnelRecords(sampleAlignments(STRAIGHT))[0]!;
  const planes = linePlanes(t.points);
  const samplers = [new BoreSampler(t, 0, R), new BoreSampler(t, 1, R)] as const;

  it('sees the nearer mouth more than the far one, and takes the torches near it', () => {
    const s = t.portals[0] + 8;
    const x = tunnelPoint(t, s, R, 1.1);
    const place = tunnelPlace(t, planes, x, R)!;
    const p = figurePortalLight(samplers, x, place);
    expect(p[0]).toBeGreaterThan(p[1]);
    expect(p[2]).toBeGreaterThan(p[3]);
    const layout = torchLayout(t);
    const atTorch = tunnelPlace(
      t,
      planes,
      tunnelPoint(t, layout.first, R, 1.1).addScaled(
        tunnelFrame(t, layout.first).r,
        layout.side * (t.halfWidth - 1),
      ),
      R,
    )!;
    const between = tunnelPlace(
      t,
      planes,
      tunnelPoint(t, layout.first + layout.spacing / 2, R, 1.1),
      R,
    )!;
    expect(torchLightAt(t, layout, t.halfWidth + 1, atTorch)).toBeGreaterThan(
      2 * torchLightAt(t, layout, t.halfWidth + 1, between),
    );
  });

  it('outlines the opening as the bore’s profile', () => {
    const o = apertureOutline(t.halfWidth);
    expect(Math.max(...o.map(([, v]) => v))).toBeCloseTo(crownHeight(t.halfWidth), 6);
    expect(Math.max(...o.map(([u]) => Math.abs(u)))).toBe(t.halfWidth);
    expect(o.filter(([, v]) => v === 0).length).toBe(2);
    expect(TUNNEL.spring).toBeLessThan(crownHeight(t.halfWidth));
  });
});
