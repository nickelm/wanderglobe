/**
 * The light the lanterns throw on what is round them: the `LANTERN_LIGHTS` lanterns nearest the
 * eye as warm points, added to every lit surface through `PlanetLighting.localLight`. A lantern
 * fades out before its place goes to a nearer one, so none comes or goes at once, and past
 * `LANTERN_LOOK.reach` the glow alone (grownLayer.ts) stands for it. By day the loop is skipped.
 */
import { Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { dot, Fn, If, int, Loop, max, mix, smoothstep, step, vec3 } from 'three/tsl';

import type { Vec3d } from '../../../core/vec3d';
import { sceneArray, sceneUniform } from '../../common/sceneUniforms';

type V3 = Node<'vec3'>;

export const LANTERN_LIGHTS = 16;

export const LANTERN_LOOK = {
  /** Lantern light (linear, display units). */
  color: [1, 0.5, 0.18] as const,
  strength: 0.85,
  /** The distance (m) over which it falls to a half, and where it ends. */
  half: 1.8,
  end: 11,
  /** Its hood keeps the light off what is above it (m, over which it falls), but for this share. */
  hood: 1.6,
  above: 0.12,
  /** The farthest lantern (m) from the eye that lights its surroundings; a light that reaches
   * farther than a lantern's does so from farther away. */
  reach: 110,
} as const;

interface Candidate {
  x: number;
  y: number;
  z: number;
  /** How near it is, as a lantern's distance would be (m). */
  d: number;
  color: readonly [number, number, number];
  strength: number;
  /** Where it ends (m); below 0 for a fire, which no hood covers. */
  end: number;
}

export class LanternLights {
  /** Of each light its place about the eye (m) and its strength, and after all of them the colors,
   * each with where its light ends (m; below 0 without a hood). */
  readonly values = Array.from({ length: 2 * LANTERN_LIGHTS }, () => new Vector4());
  private readonly data = sceneArray(this.values, 'vec4');
  private readonly up = sceneUniform(new Vector3(0, 1, 0));
  private readonly lit = sceneUniform(0, 'int');
  private readonly found: Candidate[] = [];

  get count(): number {
    return this.lit.value;
  }

  begin(): void {
    this.found.length = 0;
  }

  /**
   * A burning lantern at an offset from the eye (m), and the color it burns in (linear rgb); or, with
   * `fire`, an open fire: where its light ends (m) and its strength.
   */
  add(
    x: number,
    y: number,
    z: number,
    color: readonly [number, number, number] = LANTERN_LOOK.color,
    fire?: { end: number; strength: number },
  ): void {
    const { end, strength, reach } = LANTERN_LOOK;
    const d = (Math.hypot(x, y, z) * end) / (fire?.end ?? end);
    if (d >= reach) return;
    if (fire) this.found.push({ x, y, z, d, color, strength: fire.strength, end: -fire.end });
    else this.found.push({ x, y, z, d, color, strength, end });
  }

  /** Lights the nearest of those added; `night` 0..1 is the hour's share, `eye` tells what is up. */
  finish(night: number, eye?: Readonly<Vec3d>): void {
    if (eye) this.up.value.set(eye.x, eye.y, eye.z).normalize();
    const { found, values } = this;
    found.sort((a, b) => a.d - b.d);
    // The first left out, or the reach, is where a light must have faded.
    const edge = Math.max(found[LANTERN_LIGHTS]?.d ?? LANTERN_LOOK.reach, 1);
    const n = night > 0 ? Math.min(LANTERN_LIGHTS, found.length) : 0;
    for (let i = 0; i < n; i++) {
      const c = found[i]!;
      const fade = Math.min(1, Math.max(0, (edge - c.d) / (0.25 * edge)));
      values[i]!.set(c.x, c.y, c.z, fade * night * c.strength);
      values[LANTERN_LIGHTS + i]!.set(...c.color, c.end);
    }
    this.lit.value = n;
  }

  /** The lanterns' light at a camera-relative point, taken like sky light. */
  at(relative: V3): V3 {
    return Fn(() => {
      const sum = vec3(0).toVar();
      If(this.lit.greaterThan(int(0)), () => {
        Loop(this.lit, ({ i }) => {
          const l = this.data.element(i) as unknown as Node<'vec4'>;
          const to = l.xyz.sub(relative);
          const q = dot(to, to).toVar();
          const color = this.data.element(i.add(LANTERN_LIGHTS)) as unknown as Node<'vec4'>;
          // Its distance as a share of where it ends, squared.
          const share = q.div(color.w.mul(color.w)).toVar();
          const end = max(share.oneMinus(), 0);
          const half = LANTERN_LOOK.half / LANTERN_LOOK.end;
          const fall = end.mul(end).div(share.div(half ** 2).add(1));
          const over = dot(to, this.up).negate();
          const shade = smoothstep(0, LANTERN_LOOK.hood, over).mul(step(0, color.w));
          const hood = mix(1, LANTERN_LOOK.above, shade);
          sum.addAssign(color.xyz.mul(l.w.mul(fall).mul(hood)));
        });
      });
      return sum;
    })() as V3;
  }
}
