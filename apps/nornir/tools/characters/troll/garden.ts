/** What has settled on the troll (P-051): ferns and mushrooms on its shoulders and its hump. */
import { rng } from '@nickelm/wanderglobe/core';
import type { MeshData } from '../skinMesh';
import { cross } from '../vec';
import type { V3 } from '../vec';
import { trollForms, trollMarks } from './body';
import { figure, gradient, settle } from './sdf';
import type { Stand } from './stand';
import { Growth, unit } from './strand';
import type { Patch } from './strand';

export const FERN_PATCH: Patch = [512 / 1024, 888 / 1024, 636 / 1024, 1018 / 1024];
export const CAP_PATCH: Patch = [648 / 1024, 888 / 1024, 824 / 1024, 1018 / 1024];
export const STEM_PATCH: Patch = [836 / 1024, 888 / 1024, 896 / 1024, 1018 / 1024];

/** Where they stand, as places from above: x and z from the hump's top (m), and their size. */
const FERNS: readonly (readonly [number, number, number])[] = [
  [0.42, -0.06, 1.05],
  [-0.36, -0.2, 0.95],
  [0.12, -0.3, 1.1],
  [-0.56, -0.02, 0.7],
  [-0.1, -0.12, 0.6],
];
const MUSHROOMS: readonly (readonly [number, number, number])[] = [
  [-0.42, 0.02, 1.25],
  [-0.48, -0.07, 0.8],
  [-0.36, -0.06, 0.65],
  [0.26, -0.16, 1.0],
  [0.31, -0.24, 0.7],
  [0.6, -0.1, 0.9],
  [0.66, -0.16, 0.55],
  [-0.14, -0.34, 0.85],
  [-0.2, -0.27, 0.6],
];

export function trollGarden(s: Stand, level: number): MeshData {
  const forms = trollForms(s).filter((f) => ['trunk', 'shoulder', 'arm', 'neck'].includes(f.name));
  const skin = figure(forms);
  const [, py, pz] = trollMarks(s).hip;
  const g = new Growth(s, forms);
  const r = rng(1983, 'troll/garden');
  const on = (x: number, z: number): { p: V3; n: V3 } => {
    // Straight down onto it.
    let y = py + 1.6;
    for (let i = 0; i < 60; i++) y -= Math.max(0.002, 0.8 * skin(x, y, pz + z));
    const p = settle(skin, [x, y, pz + z], 3);
    return { p, n: gradient(skin, ...p, 5e-3) };
  };
  for (const [i, [x, z, size]] of FERNS.entries()) {
    const { p, n } = on(x, z);
    const up = unit([n[0] * 0.6, n[1] * 0.6 + 0.6, n[2] * 0.6]);
    const count = [8, 5, 3][level];
    const turn = r.range(0, 6);
    for (let k = 0; k < count; k++) {
      const a = turn + (k / count) * 2 * Math.PI;
      const flat = unit(cross(up, [Math.cos(a), 0.01, Math.sin(a)]));
      const out = cross(flat, up);
      const long = size * (0.2 + 0.05 * Math.sin(k * 2.3 + i));
      const steps = [5, 3, 2][level];
      const rib: V3[] = [];
      const wide: number[] = [];
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        // Up, over, and down at the tip.
        const [f, h] = [long * (0.25 * t + 0.85 * t * t), long * (1.25 * t - 0.95 * t * t)];
        rib.push(
          [0, 1, 2].map((c) => p[c] - 0.012 * n[c] + f * out[c] + h * up[c]) as unknown as V3,
        );
        wide.push(size * [1, 1.15, 1.6][level] * 0.052 * (0.25 + 2.6 * t - 2.8 * t * t));
      }
      g.blade(
        rib,
        wide,
        rib.map(() => flat),
        FERN_PATCH,
        p,
      );
    }
  }
  for (const [i, [x, z, size]] of MUSHROOMS.entries()) {
    if (level === 2 && i % 3 !== 0) continue;
    const { p, n } = on(x, z);
    const up = unit([n[0] * 0.5 + 0.1 * Math.sin(i * 7), 0.9, n[2] * 0.5 + 0.1 * Math.cos(i * 5)]);
    const at = (h: number): V3 => [0, 1, 2].map((c) => p[c] + size * h * up[c]) as unknown as V3;
    const ring = (h: number, w: number) => ({ at: at(h), wide: size * w, thick: size * w });
    const face: V3 = Math.abs(up[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const sides = [8, 6, 4][level];
    if (level < 2)
      g.tube(
        [ring(-0.02, 0.022), ring(0.06, 0.016), ring(0.105, 0.017)],
        face,
        Math.max(4, sides - 3),
        STEM_PATCH,
        p,
      );
    const cap =
      level === 0
        ? [ring(0.098, 0), ring(0.09, 0.062), ring(0.112, 0.064), ring(0.14, 0.045), ring(0.153, 0)]
        : [ring(0.09, 0), ring(0.092, 0.063), ring(0.153, 0)];
    g.tube(cap, face, sides, CAP_PATCH, p);
  }
  return g.mesh();
}
