/** The rounding of a low-poly model when it loads (WP-3.22c). */
import { BoxGeometry, IcosahedronGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { giveCoat } from '../src/app/proving/coat';
import { soften } from '../src/app/proving/softened';

const rounded = (g: BufferGeometry, options?: Parameters<typeof soften>[1]): BufferGeometry => {
  const m = new Mesh(g);
  soften(m, options);
  return m.geometry;
};
const each = (g: BufferGeometry, name: string): Vector3[] => {
  const a = g.getAttribute(name);
  return Array.from({ length: a.count }, (_, i) => new Vector3().fromBufferAttribute(a, i));
};

describe('a softened model', () => {
  it('turns a faceted ball round: its normals point out, and its new corners lie near the sphere', () => {
    const g = rounded(new IcosahedronGeometry(1, 1));
    const p = each(g, 'position');
    expect(p.length).toBe(4 * 80 * 3);
    each(g, 'normal').forEach((n, i) => expect(n.angleTo(p[i]!)).toBeLessThan(0.05));
    const flat = Math.min(
      ...each(rounded(new IcosahedronGeometry(1, 1), { cuts: 0 }), 'position').map((q) =>
        q.length(),
      ),
    );
    expect(flat).toBeCloseTo(1, 6);
    // Halfway along an edge the plain ball lies 4% and more within the sphere.
    for (const q of p) expect(Math.abs(q.length() - 1)).toBeLessThan(0.012);
  });

  it('keeps the edges of what is square', () => {
    const g = rounded(new BoxGeometry(1, 1, 1), { cuts: 0 });
    for (const n of each(g, 'normal'))
      expect(Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z))).toBeCloseTo(1, 6);
  });

  it('opens no seam: every edge is shared by two triangles, as before', () => {
    const edges = new Map<string, number>();
    const p = each(rounded(new IcosahedronGeometry(1, 1)), 'position').map((v) =>
      v
        .toArray()
        .map((x) => Math.round(x * 1e5))
        .join(),
    );
    for (let i = 0; i < p.length; i += 3)
      for (let c = 0; c < 3; c++) {
        const key = [p[i + c]!, p[i + ((c + 1) % 3)]!].sort().join('|');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    expect(new Set(edges.values())).toEqual(new Set([2]));
  });
});

describe('a coat', () => {
  const shades = (name: string): number[] => {
    const m = new Mesh(new IcosahedronGeometry(0.5, 2), new MeshBasicMaterial({ name }));
    giveCoat(m, 1);
    const [p, c] = [m.geometry.getAttribute('position'), m.geometry.getAttribute('color')];
    const mean = (side: number) => {
      const all = Array.from({ length: p.count }, (_, i) => i).filter(
        (i) => side * p.getY(i) > 0.3,
      );
      return all.reduce((s, i) => s + c.getX(i), 0) / all.length;
    };
    return [mean(1), mean(-1)];
  };

  it('is darker on the back than under the belly, and leaves an eye alone', () => {
    const [back, belly] = shades('Main');
    expect(back).toBeLessThan(0.95);
    expect(belly).toBeGreaterThan(1.1);
    expect(shades('Eye_Black')).toEqual([1, 1]);
  });
});
