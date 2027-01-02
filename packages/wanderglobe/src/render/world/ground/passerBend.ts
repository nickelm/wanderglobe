/**
 * Plants that give way, in the vertex stage (WP-2.228b): the nodes beside `passers.ts`, which says
 * what they do. The passers stand in one table and two values of the shared render group, written
 * once a render call for every plant material there is (`sceneUniforms.ts`).
 *
 * What it costs: a plant whose foot lies outside the sphere round all passers compares one distance
 * and branches past the rest, and with nobody near, or switched off, every plant does and stands as
 * it stood to the bit. A corner inside it goes through the passers, at most `PASSERS.most`. Trees
 * (`swungNode`, WP-2.228c) ask for each corner, so that a crown over the heads costs no more.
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
  mix,
  smoothstep,
  sqrt,
  vec3,
} from 'three/tsl';
import { sceneArray, sceneUniform } from '../../common/sceneUniforms';
import { LIMBS, PASSER_FLOATS, PASSERS } from './passers';
import type { Passers, Rooted, Standing } from './passers';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const ROWS = PASSER_FLOATS / 4;
const rows = Array.from({ length: PASSERS.most * ROWS }, () => new Vector4());
const table = sceneArray(rows, 'vec4');
const count = sceneUniform(0, 'int') as unknown as { value: number } & Node<'int'>;
/** The sphere round all passers: its middle and the square of its radius, −1 for nobody. */
const near = sceneUniform(new Vector4(0, 0, 0, -1));
/** The square of its radius and of what a tree's bough reaches beyond it (`LIMBS.trail`). */
const wide = sceneUniform(-1);

/** Hands the view's passers to the plants' shaders: each frame, before it is drawn. */
export function showPassers(passers: Passers): void {
  count.value = passers.count;
  for (let i = 0; i < passers.count * ROWS; i++) rows[i]!.fromArray(passers.data, i * 4);
  const { x, y, z, radius } = passers.near;
  near.value.set(x, y, z, passers.count > 0 ? radius * radius : -1);
  wide.value = passers.count > 0 ? (radius + LIMBS.trail) ** 2 : -1;
}

/**
 * The push of all passers at a camera-relative point, added up over them (`pushAt`, its twin): the
 * way, not yet held to a length of 1, and how hard.
 */
function pushNode(point: V3, up: V3, bough?: { dir: V3; rho: F }): { away: V3; press: F } {
  const P = PASSERS;
  const L = LIMBS;
  const away = vec3(0).toVar();
  const press = float(0).toVar();
  Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }) => {
    const at0 = int(i as unknown as Node<'int'>)
      .mul(ROWS)
      .toVar();
    const row = (k: number) => (table.element(at0.add(k)) as unknown as V4).toVar();
    const a = row(0);
    const rel = point.sub(a.xyz).toVar();
    const lever = bough ? float(1).toVar() : null;
    if (bough) {
      const back = min(max(dot(rel, bough.dir), -L.lead), min(bough.rho, L.trail)).toVar();
      rel.subAssign(bough.dir.mul(back));
      const share = bough.rho.div(bough.rho.add(max(back.negate(), 0))).toVar();
      lever!.assign(share.mul(share));
    }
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
      const core = max(a.w.sub(P.reach[1]).div(P.reach[0]), 0).toVar();
      const m = b.w
        .mul(smoothstep(core, a.w, e).oneMinus())
        .mul(smoothstep(c.w, c.w.add(P.over), rise).oneMinus())
        .mul(smoothstep(P.under[0], P.under[1], rise))
        .toVar();
      const out = h.toVar();
      if (bough) {
        const way = c.xyz.sub(bough.dir.mul(dot(c.xyz, bough.dir))).toVar();
        out.addAssign(way.mul(L.past / P.ahead));
        const before = dot(out, way).div(max(core.mul(core).mul(P.ahead), 1e-6));
        m.mulAssign(mix(float(L.behind), 1, smoothstep(-0.5, 0.5, before)).mul(lever!));
      } else {
        const line = clamp(along, 0, long).mul(smoothstep(...P.line, slope).oneMinus());
        out.addAssign(c.xyz.sub(wake.mul(line)));
      }
      away.addAssign(out.mul(m.div(sqrt(dot(out, out).add(P.soft ** 2)))));
      press.addAssign(m);
    });
  });
  return { away, press };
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
    const { away, press } = pushNode(point, up);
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

/**
 * Where a point of a tree's bough goes, as `bentNode` for a plant: `swungPoint` is its twin. A point
 * outside the sphere round all passers, with what a bough trails on top, compares one distance; of
 * those in it, all that no passer's sphere holds skip the loop, the crown over the heads first.
 */
export function swungNode(at: V3, tree: Rooted<V3, F>): V3 {
  const L = LIMBS;
  const shift = vec3(0).toVar();
  const point = at.toVar();
  const apart = point.sub(near.xyz).toVar();
  If(dot(apart, apart).lessThan(wide), () => {
    const up = tree.up.toVar();
    const from = point.sub(tree.foot).toVar();
    const high = dot(from, up).toVar();
    const arm = from.sub(up.mul(high)).toVar();
    const rho = max(length(arm), 1e-4).toVar();
    const dir = arm.div(rho).toVar();
    const flex = tree.flex.mul(smoothstep(...L.give, rho)).toVar();
    // The place of it nearest to them all: no passer meets it nearer.
    const back = min(max(dot(apart, dir), -L.lead), min(rho, L.trail));
    const met = apart.sub(dir.mul(back)).toVar();
    If(flex.greaterThan(0).and(dot(met, met).lessThan(near.w)), () => {
      const { away, press } = pushNode(point, up, { dir, rho });
      If(press.greaterThan(0), () => {
        away.divAssign(max(length(away), 1));
        const along = dot(away, dir).toVar();
        const down = min(press, 1)
          .mul(clamp(high.div(L.low), 0, 1))
          .mul(L.down);
        const turned = away.sub(dir.mul(along)).sub(up.mul(down)).toVar();
        const k = flex.mul(min(float(L.shift).div(rho), L.tan)).toVar();
        const long = rho.add(
          min(along, 0)
            .mul(flex)
            .mul(min(rho.mul(0.5), L.fold * L.shift)),
        );
        const t2 = dot(turned, turned).mul(k).mul(k);
        shift.assign(
          dir
            .add(turned.mul(k))
            .mul(long.div(sqrt(t2.add(1))))
            .sub(arm),
        );
      });
    });
  });
  return shift as unknown as V3;
}
