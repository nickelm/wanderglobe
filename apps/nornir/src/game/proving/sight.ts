/**
 * Line of sight on the proving ground (WP-2.127, D-838): the combat rules' pluggable sight test
 * over the proving ground's height field. The line runs from 80% of the looker's height over
 * its feet to 60% of the other's, and the ground hides it where it rises over the line at any
 * sample along it, every `step` m (the ramps, boxes and ledges; water and the dummies do not).
 * Headless: it reads only the proving ground. On a world the test goes through the one height
 * function (Rule 12), the world track's to publish.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Fighter } from '../combat';
import type { ProvingGround } from './provingGround';

const a = new Vec3d();
const b = new Vec3d();
const p = new Vec3d();

/** The sight test for `Combat.sight`: true where nothing of the ground stands between the two. */
export function provingSight(
  ground: ProvingGround,
  step = 0.5,
): (from: Fighter, to: Fighter) => boolean {
  const base = ground.radius + ground.elevation;
  return (from, to) => {
    a.copy(from.feet).addScaled(from.up, from.spec.height * 0.8);
    b.copy(to.feet).addScaled(to.up, to.spec.height * 0.6);
    const len = a.distanceTo(b);
    const n = Math.floor(len / step);
    for (let i = 1; i < n; i++) {
      p.copy(a)
        .scale(1 - i / n)
        .addScaled(b, i / n);
      const r = p.length();
      const { x, y } = ground.local(p.scale(1 / r));
      const g = ground.groundAt(x, y);
      if (g !== null && g > r - base) return false;
    }
    return true;
  };
}
