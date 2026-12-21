/**
 * The proving ground's meshes (WP-2.143): within a phone's triangle budget, every face turned
 * out (the patch and the tops looking up, none down), and the vertices placed on the planet
 * relative to the anchor, small enough for float32.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { ProvingGround } from '../src/game/proving';
import { provingGeometry } from '../src/app/proving/meshes';

describe("the proving ground's meshes", () => {
  const ground = new ProvingGround();
  const g = provingGeometry(ground);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const up = ground.origin;

  it('stay well inside the budget of 50,000 triangles', () => {
    const triangles = pos.count / 3;
    expect(triangles).toBeLessThan(10_000);
    console.info('proving ground triangles', triangles);
  });

  it('keep every vertex within 150 m of the anchor', () => {
    let far = 0;
    for (let i = 0; i < pos.count; i++)
      far = Math.max(far, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
    expect(far).toBeLessThan(150);
  });

  it('turn no face toward the ground: nothing in the open looks down', () => {
    // A face looking down, but for the boulders' and the den's rocks' undersides, would be wound
    // inside out.
    const boulders = ground.layout.pieces.filter((p) => p.kind === 'boulder');
    const dens = ground.layout.pieces.filter((p) => p.kind === 'den');
    const mid = new Vec3d();
    let down = 0;
    let faces = 0;
    for (let i = 0; i < nor.count; i += 3) {
      mid.set(0, 0, 0);
      for (let k = 0; k < 3; k++) mid.x += pos.getX(i + k) / 3;
      for (let k = 0; k < 3; k++) mid.y += pos.getY(i + k) / 3;
      for (let k = 0; k < 3; k++) mid.z += pos.getZ(i + k) / 3;
      const at = ground.local(mid.add(ground.anchor).normalize());
      if (boulders.some((b) => Math.hypot(at.x - b.x, at.y - b.y) < b.radius * 1.1)) continue;
      if (dens.some((b) => Math.hypot(at.x - b.x, at.y - b.y) < 8)) continue;
      faces++;
      const d = nor.getX(i) * up.x + nor.getY(i) * up.y + nor.getZ(i) * up.z;
      if (d < -0.5) down++;
    }
    expect(faces).toBeGreaterThan(3000);
    expect(down).toBe(0);
  });

  it('turn the patch and the tops up, and the ramps at their angle', () => {
    const r30 = ground.layout.pieces.find((p) => p.label === '30°')!;
    const at = (x: number, y: number) => {
      // The face whose middle lies nearest local (x, y), on top.
      let best = -1;
      let bestD = Infinity;
      const mid = new Vec3d();
      for (let i = 0; i < pos.count; i += 3) {
        mid.set(
          (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3,
          (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3,
          (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3,
        );
        const l = ground.local(mid.add(ground.anchor).normalize());
        const dd = Math.hypot(l.x - x, l.y - y) - 0.001 * mid.length();
        if (dd < bestD) {
          bestD = dd;
          best = i;
        }
      }
      return nor.getX(best) * up.x + nor.getY(best) * up.y + nor.getZ(best) * up.z;
    };
    expect(at(-80, -80)).toBeCloseTo(1, 3);
    expect(Math.acos(at(r30.x, r30.y + 3))).toBeCloseTo(Math.PI / 6, 2);
  });
});
