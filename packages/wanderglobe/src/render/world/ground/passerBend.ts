/**
 * Plants that give way, in the vertex stage (WP-2.228b): the nodes beside `passers.ts`, which says
 * what they do. The passers stand in one table and two values of the shared render group, written
 * once a render call for every plant material there is (`sceneUniforms.ts`).
 *
 * What it costs: a plant whose foot lies outside the sphere round all passers compares one distance
 * and branches past the rest, and with nobody near, or switched off, every plant does and stands as
 * it stood to the bit. A corner inside it goes through the passers, at most `PASSERS.most`.
 */
import { Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  clamp,
  dot,
  float,
  If,
  int,
  length,
  Loop,
  max,
  min,
  smoothstep,
  sqrt,
  vec3,
} from 'three/tsl';
import { sceneArray, sceneUniform } from '../../common/sceneUniforms';
import { PASSER_FLOATS, PASSERS } from './passers';
import type { Passers, Standing } from './passers';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const ROWS = PASSER_FLOATS / 4;
const rows = Array.from({ length: PASSERS.most * ROWS }, () => new Vector4());
const table = sceneArray(rows, 'vec4');
const count = sceneUniform(0, 'int') as unknown as { value: number } & Node<'int'>;
/** The sphere round all passers: its middle and the square of its radius, −1 for nobody. */
const near = sceneUniform(new Vector4(0, 0, 0, -1));

/** Hands the view's passers to the plants' shaders: each frame, before it is drawn. */
export function showPassers(passers: Passers): void {
  count.value = passers.count;
  for (let i = 0; i < passers.count * ROWS; i++) rows[i]!.fromArray(passers.data, i * 4);
  const { x, y, z, radius } = passers.near;
  near.value.set(x, y, z, passers.count > 0 ? radius * radius : -1);
}

/**
 * Where a plant's point goes as the passers bend it: `at` and the plant's foot camera-relative, the
 * shift to be added to the point in whatever frame it is in. To be called inside a `Fn`, for it
 * branches; `bentPoint` is its twin.
 */
export function bentNode(at: V3, plant: Standing<V3, F>): V3 {
  const P = PASSERS;
  const shift = vec3(0).toVar();
  const foot = plant.foot.toVar();
  const reached = foot.sub(near.xyz);
  If(dot(reached, reached).lessThan(near.w), () => {
    const up = plant.up.toVar();
    const point = at.toVar();
    const away = vec3(0).toVar();
    const press = float(0).toVar();
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }) => {
      const at0 = int(i as unknown as Node<'int'>)
        .mul(ROWS)
        .toVar();
      const row = (k: number) => (table.element(at0.add(k)) as unknown as V4).toVar();
      const a = row(0);
      const rel = point.sub(a.xyz).toVar();
      const rise = dot(rel, up).toVar();
      const h = rel.sub(up.mul(rise)).toVar();
      const b = row(1);
      const long = max(length(b.xyz), 1e-4).toVar();
      const wake = b.xyz.div(long).toVar();
      const along = dot(h, wake).toVar();
      const beside = sqrt(max(dot(h, h).sub(along.mul(along)), 0));
      const slope = a.w.div(long).toVar();
      const s = float(0).toVar();
      If(slope.lessThan(1), () => {
        s.assign(
          clamp(
            along.sub(beside.mul(slope).div(sqrt(max(slope.mul(slope).oneMinus(), 1e-6)))),
            0,
            long,
          ),
        );
      });
      const e = length(h.sub(wake.mul(s)))
        .add(slope.mul(s))
        .toVar();
      If(e.lessThan(a.w), () => {
        const c = row(2);
        const core = max(a.w.sub(P.reach[1]).div(P.reach[0]), 0);
        const m = b.w
          .mul(smoothstep(core, a.w, e).oneMinus())
          .mul(smoothstep(c.w, c.w.add(P.over), rise).oneMinus())
          .mul(smoothstep(P.under[0], P.under[1], rise))
          .toVar();
        const line = clamp(along, 0, long).mul(smoothstep(...P.line, slope).oneMinus());
        const out = h.sub(wake.mul(line)).add(c.xyz).toVar();
        away.addAssign(out.mul(m.div(sqrt(dot(out, out).add(P.soft ** 2)))));
        press.addAssign(m);
      });
    });
    If(press.greaterThan(0), () => {
      const arm = point.sub(foot).toVar();
      const rho = max(length(arm), 1e-4).toVar();
      const dir = arm.div(rho).toVar();
      away.divAssign(max(length(away), 1));
      const push = away.sub(up.mul(min(press, 1).mul(P.down))).toVar();
      const turned = push.sub(dir.mul(dot(push, dir))).toVar();
      const s = min(rho.div(max(plant.height, 1e-3)), 1).toVar();
      const k = plant.flex
        .mul(s)
        .mul(s.negate().add(2))
        .mul(min(float(P.shift).div(rho), P.tan))
        .toVar();
      const t2 = dot(turned, turned).mul(k).mul(k).toVar();
      const fold = max(dot(away, dir).negate(), 0)
        .mul(k)
        .mul(P.fold / P.tan)
        .oneMinus();
      const to = dir
        .add(turned.mul(k))
        .mul(rho.mul(fold).div(sqrt(t2.add(1)).mul(t2.mul(P.bow).add(1))))
        .toVar();
      const was = dot(arm, up).toVar();
      const least = min(was, was.mul(P.clear));
      shift.assign(to.add(up.mul(max(least.sub(dot(to, up)), 0))).sub(arm));
    });
  });
  return shift as unknown as V3;
}
