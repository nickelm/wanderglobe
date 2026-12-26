/**
 * The light inside the one room near the eye (P-065): a grown settlement's inn, lit by its hearth
 * and lamps. A fragment inside the room's box takes the warm light of up to `ROOM_LIGHTS` points
 * and less of the sky's, which its roof keeps out; outside the box nothing changes, so no light
 * leaks through the walls. One room at a time, the nearest within `ROOM_REACH`.
 */
import { Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { abs, dot, float, If, max, normalize, uniform, uniformArray, vec3 } from 'three/tsl';
import type { Vec3d } from '../../../core/vec3d';
import type { SettlementFrame } from '../../../world/settlements/frame';
import type { Interior } from '../../../world/settlements/grown/composeTypes';
import type { House } from '../../../world/settlements/grown/types';
import { planPoint } from '../../common/kit/cellMesh';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export const ROOM_LIGHTS = 8;
/** The farthest (m) a room's house may stand from the eye to be lit, over the open door's view. */
export const ROOM_REACH = 60;

export const ROOM_LOOK = {
  /** Firelight (linear), and its strength at a light of 1. */
  warm: [1, 0.56, 0.24] as const,
  strength: 1.25,
  /** The distance (m) over which it falls to a half. */
  half: 2.1,
  /** What the walls throw on, everywhere in the room. */
  even: 0.07,
  /** The share of the outdoors' light that is left inside. */
  sky: 0.45,
  /** Slack round the room's box (m): the house leans, its outer walls stand 0.32 m off. */
  slack: 0.12,
} as const;

/** What a room is lit by: its box and lights in the house's build frame. */
export type LitRoom = Pick<Interior, 'rooms' | 'lights'>;

export class RoomLight {
  private readonly on = uniform(0);
  private readonly center = uniform(new Vector3());
  private readonly half = uniform(new Vector3());
  private readonly axes = [new Vector3(), new Vector3(), new Vector3()].map((v) => uniform(v));
  /** About the eye (m), and strength. */
  private readonly at = Array.from({ length: ROOM_LIGHTS }, () => new Vector4());
  private readonly lights = uniformArray(this.at, 'vec4');

  get lit(): boolean {
    return this.on.value > 0;
  }

  /** Lights the room of `house`, or none. */
  set(
    room: LitRoom | null,
    house: House | null,
    frame: SettlementFrame | null,
    eye: Readonly<Vec3d>,
  ): void {
    const box = room?.rooms[0];
    this.on.value = box && house && frame ? 1 : 0;
    if (!box || !house || !frame) return;
    const c = Math.cos(house.angle);
    const s = Math.sin(house.angle);
    const put = (x: number, y: number, z: number, out: Vector3 | Vector4): void => {
      const p = planPoint(
        frame,
        house.x + c * x + s * z,
        house.y + s * x - c * z,
        house.floorZ + y,
      );
      out.x = p[0] - eye.x;
      out.y = p[1] - eye.y;
      out.z = p[2] - eye.z;
    };
    const mid = [0, 1, 2].map((k) => (box.min[k]! + box.max[k]!) / 2) as [number, number, number];
    const o = this.center.value;
    put(...mid, o);
    this.half.value.set(mid[0] - box.min[0], mid[1] - box.min[1], mid[2] - box.min[2]);
    this.axes.forEach((axis, k) => {
      put(mid[0] + Number(k === 0), mid[1] + Number(k === 1), mid[2] + Number(k === 2), axis.value);
      axis.value.sub(o).normalize();
    });
    // The strongest, where a room has more than there is place for.
    const list = [...room.lights].sort((a, b) => b.strength - a.strength).slice(0, ROOM_LIGHTS);
    this.at.forEach((v, k) => {
      const l = list[k];
      if (l) put(l.at[0], l.at[1], l.at[2], v);
      v.w = l?.strength ?? 0;
    });
  }

  /** (warm light on a surface of `normal` at `relative`, xyz; the outdoors' share, w). */
  shade(relative: V3, normal: V3): { warm: V3; outdoors: F } {
    const warm = vec3(0).toVar();
    const outdoors = float(1).toVar();
    // In the caller's own flow: its variables are the caller's.
    {
      If(this.on.greaterThan(0.5), () => {
        const d = relative.sub(this.center);
        const inside = this.axes
          .map((axis, k) =>
            abs(dot(d, axis)).lessThan(
              (k === 0 ? this.half.x : k === 1 ? this.half.y : this.half.z).add(ROOM_LOOK.slack),
            ),
          )
          .reduce((a, b) => a.and(b));
        If(inside, () => {
          const sum = float(ROOM_LOOK.even).toVar();
          for (let i = 0; i < ROOM_LIGHTS; i++) {
            const l = this.lights.element(i) as unknown as Node<'vec4'>;
            const to = l.xyz.sub(relative);
            const q = dot(to, to);
            const facing = max(dot(normal, normalize(to)).mul(0.6).add(0.4), 0);
            const fall = float(1).div(q.div(ROOM_LOOK.half ** 2).add(1));
            sum.addAssign(l.w.mul(facing).mul(fall));
          }
          warm.assign(vec3(...ROOM_LOOK.warm).mul(sum.mul(ROOM_LOOK.strength)));
          outdoors.assign(ROOM_LOOK.sky);
        });
      });
    }
    return { warm: warm as unknown as V3, outdoors: outdoors as unknown as F };
  }
}
