/**
 * Cells and portals for a camera inside a bore (WP-2.36b, D-271): which mouths show through the
 * bore, within which screen rectangles, and how far along the bore the camera can see; and the
 * frame's clear. The culled frames are judged by renders (`VIEWS=walkin` in
 * tools/render.preview.ts) and timed by the benchmark's tunnel path.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  tunnelDirection,
  tunnelFrame,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import {
  BoreSections,
  CELLS,
  InteriorClear,
  mouthView,
} from '../src/render/world/infra/portalCells';
import type { CellCamera, Rect } from '../src/render/world/infra/portalCells';
import { BoreSampler } from '../src/render/world/infra/tunnelLight';
import { R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';
import type { SampleRoad } from './helpers/tunnelSample';

/** A long, tightly winding road under a mountain: its mouths hidden past the first bends. */
const SNAKE: SampleRoad = {
  from: -1500,
  to: 1500,
  y: (x) => 90 * Math.sin(x / 70),
  ground: (x) => 100 + 300 * Math.exp(-((x / 1300) ** 4)),
  design: () => 100,
};

const FOV = (60 * Math.PI) / 180;

/** A camera at arc length `s`, `h` m over the floor, looking along the bore toward `toward`. */
function camera(t: TunnelRecord, s: number, toward: number, h = 2, turn = 0): CellCamera {
  const eye = tunnelPoint(t, s, R, h);
  const up = tunnelDirection(t, s);
  const { r } = tunnelFrame(t, s);
  const ahead = tunnelPoint(t, toward, R, h).sub(eye);
  ahead.addScaled(up, -ahead.dot(up)).normalize();
  // Turned about the vertical by `turn` (rad, toward the right).
  const side = ahead.clone().cross(up).normalize();
  const forward = ahead.scale(Math.cos(turn)).addScaled(side, Math.sin(turn)).normalize();
  expect(Math.abs(r.dot(up))).toBeLessThan(1e-9);
  return { eye, forward, up, fovY: FOV, aspect: 16 / 9, width: 1280, height: 720 };
}

/** The NDC of a point seen by the camera, or null behind it. */
function project(c: CellCamera, p: Readonly<Vec3d>): [number, number] | null {
  const d = p.clone().sub(c.eye);
  const right = c.forward.clone().cross(c.up).normalize();
  const up = right.clone().cross(c.forward).normalize();
  const z = d.dot(c.forward);
  if (z <= 1e-6) return null;
  const tanY = Math.tan(c.fovY / 2);
  return [d.dot(right) / (z * tanY * c.aspect), d.dot(up) / (z * tanY)];
}

const within = (r: Rect, [x, y]: [number, number]) =>
  x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];

describe('the cells and portals of a straight bore', () => {
  const t = tunnelRecords(sampleAlignments(STRAIGHT))[0]!;
  const sec = new BoreSections(t, R);
  const mid = (t.portals[0] + t.portals[1]) / 2;

  it('cuts the bore into sections every few meters from face to face', () => {
    expect(sec.s[0]).toBeCloseTo(t.portals[0], 9);
    expect(sec.s[sec.count - 1]).toBeCloseTo(t.portals[1], 9);
    for (let k = 1; k < sec.count; k++)
      expect(sec.s[k]! - sec.s[k - 1]!).toBeLessThanOrEqual(CELLS.step + 1e-9);
  });

  it('shows the mouth ahead within a small rectangle, and not the one behind', () => {
    const c = camera(t, mid, t.portals[1]);
    const v = mouthView(sec, mid, c);
    expect(v.mouths[0]).toBeNull();
    const r = v.mouths[1]!;
    expect(r).not.toBeNull();
    // The exit's middle lies within it; the rectangle is a small part of the screen.
    const face = project(c, tunnelPoint(t, t.portals[1], R, 2))!;
    expect(within(r, face)).toBe(true);
    expect((r[2] - r[0]) * (r[3] - r[1])).toBeLessThan(0.25 * 4);
    // Nothing of the bore behind the eye shows past a section or two; ahead, all of it.
    expect(v.reach[0]).toBeGreaterThan(mid - 2 * CELLS.step - CELLS.slack - 1);
    expect(v.reach[1]).toBeGreaterThanOrEqual(t.portals[1]);
  });

  it('shows the entry when the camera turns round, and neither mouth facing the wall', () => {
    const back = mouthView(sec, mid, camera(t, mid, t.portals[0]));
    expect(back.mouths[0]).not.toBeNull();
    expect(back.mouths[1]).toBeNull();
    const wall = mouthView(sec, mid, camera(t, mid, t.portals[1], 2, Math.PI / 2));
    expect(wall.mouths).toEqual([null, null]);
  });

  it('keeps every ray that leaves by the mouth within the rectangle', () => {
    const c = camera(t, mid, t.portals[1]);
    const r = mouthView(sec, mid, c).mouths[1]!;
    const sm = new BoreSampler(t, 1, R, t.length);
    const inward = t.portals[1] - mid;
    for (const p of sm.outline) {
      if (!sm.sees(c.eye, inward, p)) continue;
      const q = project(c, p);
      if (q) expect(within(r, q)).toBe(true);
    }
  });
});

describe('the cells and portals of a winding bore', () => {
  it('keeps every ray that leaves by a mouth within its rectangle, near the mouth and far', () => {
    const t = tunnelRecords(sampleAlignments(WINDING))[0]!;
    const sec = new BoreSections(t, R);
    const sm = new BoreSampler(t, 0, R, t.length);
    let checked = 0;
    for (const g of [3, 8, 20, 45, 90]) {
      const s = t.portals[0] + g;
      for (const turn of [0, 0.4, -0.4]) {
        const c = camera(t, s, t.portals[0], 1.8, turn);
        const r = mouthView(sec, s, c).mouths[0];
        // A grid over the opening: whatever the bore lets the eye see of it is in the rectangle.
        for (const p of sm.outline) {
          for (const f of [0.25, 0.5, 0.75]) {
            const target = p
              .clone()
              .scale(f)
              .addScaled(sm.targets[0]!, 1 - f);
            const q = project(c, target);
            if (!q || Math.abs(q[0]) > 1 || Math.abs(q[1]) > 1) continue;
            if (!sm.sees(c.eye, g, target)) continue;
            checked++;
            expect(r).not.toBeNull();
            expect(within(r!, q)).toBe(true);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('hides both mouths and the bore beyond the bends deep in a snaking bore', () => {
    const t = tunnelRecords(sampleAlignments(SNAKE))[0]!;
    const sec = new BoreSections(t, R);
    const s = (t.portals[0] + t.portals[1]) / 2;
    for (const toward of [t.portals[0], t.portals[1]]) {
      const v = mouthView(sec, s, camera(t, s, toward));
      expect(v.mouths).toEqual([null, null]);
      expect(v.reach[1] - v.reach[0]).toBeLessThan(400);
    }
  });
});

describe('the clear', () => {
  it('is the sky in the open, the rock inside but within the mouths’ rectangles', () => {
    const c = new InteriorClear();
    expect(c.mode.value).toBe(0);
    c.inside([null, [-0.1, -0.2, 0.3, 0.4]]);
    expect(c.mode.value).toBe(1);
    expect(c.rect0.value.toArray()).toEqual([-0.1, -0.2, 0.3, 0.4]);
    expect(c.rect1.value.x).toBeGreaterThan(c.rect1.value.z);
    c.inside([null, null]);
    expect(c.mode.value).toBe(2);
    c.open();
    expect(c.mode.value).toBe(0);
    // The rock behind a crack is dark: the bore's rock under its floor of light.
    expect(Math.max(...c.color.value.toArray())).toBeLessThan(0.001);
  });
});
