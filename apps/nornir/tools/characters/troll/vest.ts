/** The troll's vest (P-051): three hides and the fur left on, the one thing that ever fit it. */
import type { V3 } from '../vec';
import type { Painter } from './bake';
import { trollForms, trollMarks } from './body';
import { cloud, noise } from './noise';
import { clamp01, figure, limb, mix, smooth } from './sdf';
import type { Form } from './sdf';
import type { Stand } from './stand';

/** How far it stands off the skin (m). */
const THICK = 0.042;

interface Cut {
  /** The trunk under it, whose bones carry it. */
  under: Form[];
  /** How far a point is inside the vest's edges (m, about); under 0 outside them. */
  inside: (x: number, y: number, z: number) => number;
}

export function vestCut(s: Stand): Cut {
  const [, py, pz] = trollMarks(s).hip;
  const under = trollForms(s).filter((f) => f.name === 'trunk' || f.name === 'shoulder');
  const reach = s.joint('upperarm_l')[0];
  const neck = limb([0, py + 1.18, pz + 0.12], 0.33, [0, py + 1.5, pz + 0.6], 0.36);
  const inside = (x: number, y: number, z: number) => {
    const a = Math.atan2(x, z - pz);
    const torn = 0.05 * noise(5 * Math.cos(a), 5 * Math.sin(a), 0, 401);
    const hem = y - (py + 0.2 + torn - 0.06 * Math.cos(a));
    // It has not met over the belly for some hundred years.
    const gap = z > pz ? Math.abs(x) - (0.13 + 0.16 * smooth(py + 1.0, py + 0.35, y)) : 1;
    const arm = reach + 0.06 + 0.3 * smooth(py + 0.95, py + 0.5, y) - Math.abs(x);
    return Math.min(hem, gap, arm, neck(x, y, z));
  };
  return { under, inside };
}

export function vestForms(s: Stand): Form[] {
  const { under, inside } = vestCut(s);
  const skin = figure(under);
  return [
    {
      name: 'hide',
      at: (x, y, z) => Math.max(skin(x, y, z) - THICK, -0.9 * inside(x, y, z)),
      join: 0.01,
      carry: () => [['spine_03', 1]],
    },
  ];
}

export function vestPaint(s: Stand): Painter {
  const { inside } = vestCut(s);
  const [, py] = trollMarks(s).hip;
  return ([x, y, z]: V3, n) => {
    const edge = inside(x, y, z);
    // Fur along every edge, turned out.
    const wave = 0.02 * noise(x * 14, y * 14, z * 14, 411);
    const fur = smooth(0.085 + wave, 0.055 + wave, edge);
    const strand = cloud(x * 34, y * 12, z * 34, 421, 2);
    const grain = cloud(x * 9, y * 6, z * 9, 431, 3);
    let tone = 0.47 + 0.18 * (grain - 0.5) + 0.05 * n[1];
    let height = 0.003 * grain;
    // Patches with big stitches, where a branch won.
    let patch = 0;
    let sewn = 0;
    for (const [a, b, c, r] of [
      [0.3, 0.52, 1, 0.1],
      [-0.22, 0.78, -1, 0.13],
      [0.17, 0.42, -1, 0.09],
    ]) {
      if (z * c < 0) continue;
      const [u, v] = [Math.abs(x - a), Math.abs(y - py - b)];
      const d = Math.max(u, v, 0.75 * (u + v)) - r;
      patch = Math.max(patch, smooth(0.008, -0.008, d));
      const along = (Math.atan2(y - py - b, x - a) * 14) / (2 * Math.PI);
      const dash = smooth(0.25, 0.4, Math.abs((((along % 1) + 1) % 1) - 0.5) * 2);
      sewn = Math.max(sewn, smooth(0.024, 0.012, Math.abs(d)) * dash);
    }
    tone += 0.06 * patch - 0.16 * sewn;
    height += 0.004 * patch + 0.003 * sewn;
    tone = mix(tone, 0.32 + 0.4 * strand, fur);
    height = mix(height, 0.006 + 0.012 * strand, fur);
    const plain = 1 - fur;
    const accent = clamp01(patch * 0.8) * plain;
    return { tone, g: Math.max(fur, accent), b: accent, height };
  };
}
