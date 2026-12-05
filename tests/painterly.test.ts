import { describe, expect, it } from 'vitest';
import {
  enablePainterly,
  inkScale,
  inkShown,
  painterly,
  setObjectStyle,
  softNormals,
} from '../src/render/common/models/painterly';
import { buildModel } from '../src/render/common/models/builder';
import { modelSpec } from '../src/render/common/models/library';
import { clumpGeometry, GRASS_TREATMENTS } from '../src/render/world/ground/grassLayer';

/** Two triangles meeting along the z axis at `angle` (rad) between their normals. */
function hinge(angle: number) {
  const a = angle / 2;
  // Two faces through the edge (0,0,0)–(0,0,1), their normals ±a off +y.
  const n1 = [-Math.sin(a), Math.cos(a), 0];
  const n2 = [Math.sin(a), Math.cos(a), 0];
  const p1 = [Math.cos(a), Math.sin(a), 0];
  const p2 = [-Math.cos(a), Math.sin(a), 0];
  const position = new Float32Array([0, 0, 0, 0, 0, 1, ...p1, 0, 0, 0, ...p2, 0, 0, 1]);
  const normal = new Float32Array([...n1, ...n1, ...n1, ...n2, ...n2, ...n2]);
  return { position, normal };
}

describe('the painterly study (WP-2.49)', () => {
  it('smooths shallow edges and keeps sharp ones', () => {
    // 30° between faces: the shared edge's vertices take the mean, straight up.
    const shallow = hinge((30 * Math.PI) / 180);
    const s = softNormals(shallow.position, shallow.normal);
    expect(s[1]).toBeCloseTo(1, 5);
    expect(s[0]).toBeCloseTo(0, 5);
    // The vertex alone on its face keeps the face's normal.
    expect(s[6]).toBeCloseTo(shallow.normal[6]!, 5);
    // 90°, a box's corner: both sides keep their own normals.
    const sharp = hinge(Math.PI / 2);
    const h = softNormals(sharp.position, sharp.normal);
    for (let i = 0; i < h.length; i++) expect(h[i]).toBeCloseTo(sharp.normal[i]!, 5);
    // A crease of 180° smooths everything (the outline's normals).
    const all = softNormals(sharp.position, sharp.normal, Math.PI);
    expect(all[1]).toBeCloseTo(1, 5);
  });

  it('keeps unit normals on the kit models', () => {
    for (const id of ['house', 'keep', 'figure-walker']) {
      const m = buildModel(modelSpec(id));
      const s = softNormals(m.position, m.normal);
      expect(s.length).toBe(m.normal.length);
      for (let i = 0; i < s.length; i += 3)
        expect(Math.hypot(s[i]!, s[i + 1]!, s[i + 2]!)).toBeCloseTo(1, 4);
    }
  });

  it('is off by default and turns on from a switch', () => {
    expect(painterly.compiled).toBe(false);
    expect(painterly.style).toBe('a');
    expect(inkShown()).toBe(true);
    expect(inkScale()).toBe(1);
    expect(enablePainterly(undefined)).toBe(false);
    expect(enablePainterly('0')).toBe(false);
    expect(painterly.compiled).toBe(false);
    expect(enablePainterly('C')).toBe(true);
    expect(painterly.style).toBe('c');
    expect(inkShown()).toBe(false);
    setObjectStyle('b');
    expect(inkScale()).toBeLessThan(1);
    setObjectStyle('a');
    painterly.compiled = false;
  });

  it('builds a clump of wide blades and treatments that hide the ground', () => {
    const g = clumpGeometry();
    const n = g.getAttribute('position').count;
    expect(n / 3).toBe(42);
    const t = g.getAttribute('bladeT');
    let top = 0;
    for (let i = 0; i < n; i++) top = Math.max(top, g.getAttribute('position').getY(i));
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThan(0.6);
    expect(Math.min(...(t.array as Float32Array))).toBe(0);
    expect(Math.max(...(t.array as Float32Array))).toBe(1);
    // The denser G1 has about twice the clumps per square meter of the other.
    const density = (s: number) => 1 / (s * s);
    expect(
      density(GRASS_TREATMENTS.g1d.spacing) / density(GRASS_TREATMENTS.g1.spacing),
    ).toBeGreaterThan(1.8);
    expect(GRASS_TREATMENTS.mix.shells).toBeGreaterThan(GRASS_TREATMENTS.mix.clumps);
  });
});
