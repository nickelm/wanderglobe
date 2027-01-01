/**
 * The inside of the one room near the eye (P-065, WP-2.226): a grown settlement's inn or guild
 * hall. One room at a time, the nearest within `ROOM_REACH`.
 *
 * - **Light.** A fragment inside the room's box takes the warm light of up to `ROOM_LIGHTS` points,
 *   the hearth's flickering, and little of the sky's, which its roof keeps out; outside the box
 *   nothing changes, so no light leaks through the walls. A figure in it takes the same
 *   (`lightFigure`).
 * - **Windows.** While the eye is in the room, what the house has outside a window is let go along
 *   the lines of sight through it (`lookOut`), and the panes with it but for their leading, so one
 *   sees the world itself. From outside a window is as it was.
 */
import { MathUtils, Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  cross,
  Discard,
  dot,
  float,
  fract,
  fwidth,
  If,
  int,
  Loop,
  max,
  normalize,
  uniform,
  vec3,
} from 'three/tsl';
import type { Vec3d } from '../../../core/vec3d';
import type { SettlementFrame } from '../../../world/settlements/frame';
import type { HouseBuild, Interior } from '../../../world/settlements/grown/composeTypes';
import type { House } from '../../../world/settlements/grown/types';
import { warpPoint } from '../../../world/settlements/grown/warp';
import type { V3 as Point } from '../../../world/settlements/grown/warp';
import { along, planBasis } from '../../common/kit/cellMesh';
import type { IndoorLight } from '../infra/tunnelLayer';
import { sceneArray } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export const ROOM_LIGHTS = 8;
/** The farthest (m) a room's house may stand from the eye to be lit, over the open door's view. */
export const ROOM_REACH = 60;

export const ROOM_LOOK = {
  /** Firelight (linear), and its strength at a light of 1. */
  warm: [1, 0.56, 0.24] as const,
  strength: 1.25,
  /** What is left of it by day, when the eye is used to more. */
  byDay: 0.62,
  /** How far the hearth's strength swings as it burns, as a share. */
  flicker: 0.14,
  /** By day: the distance (m) over which it falls to a half, how steeply it falls past that, what a
   * surface turned from the flame still takes, and what the walls throw on everywhere. */
  day: { half: 2.1, fall: 1, wrap: 0.4, even: 0.06, gain: 1 },
  /** By night the flames alone light the room, in pools with dark between them. */
  night: { half: 3.1, fall: 2.2, wrap: 0.16, even: 0.008, gain: 1.35 },
  /** The share of the outdoors' light that is left inside: small, so that the fire is seen by day. */
  sky: 0.13,
  /** Slack round the room's box (m): the house leans, its outer walls stand 0.32 m off. */
  slack: 0.12,
  /** What a house has from this far inside the room's walls, which lean, to this far outside (m)
   * is let go behind a window. */
  wall: [-0.4, 1.1] as const,
  /** The leading of a pane one sees through: its lattice (m) and a bar's share of it. */
  lead: [0.36, 0.06] as const,
  /** The largest share a bar widens to where the pane is far off or seen along. */
  leadMost: 0.3,
  /** How much brighter than outdoors a thing must be to bloom while the eye is in the room. */
  glare: 4,
  /** A figure takes the room's light whole from this deep inside its box (m). */
  step: 0.7,
} as const;

/** The most windows one can look out of; the nearest where a room has more. */
export const ROOM_WINDOWS = 32;

/** How the light falls at a share `night` of the night (0 to 1), from `ROOM_LOOK`'s two ends. */
export function lightFall(night: number) {
  const { day, night: dark } = ROOM_LOOK;
  const now = (k: keyof typeof day): number => MathUtils.lerp(day[k], dark[k], night);
  return {
    half: now('half'),
    fall: now('fall'),
    wrap: now('wrap'),
    even: now('even'),
    strength: ROOM_LOOK.strength * now('gain') * MathUtils.lerp(ROOM_LOOK.byDay, 1, night),
  };
}

/** What a figure, half turned to it, takes of a light of `weight` at a squared distance `q` (m²). */
export const lightAt = (
  weight: number,
  q: number,
  f: { half2: number; fall: number; wrap: number },
) => weight * MathUtils.lerp(f.wrap, 1, 1 / 3) * (q / f.half2 + 1) ** -f.fall;

/** What a room is lit by: its box and lights in the house's build frame. */
export type LitRoom = Pick<Interior, 'rooms' | 'lights' | 'fire' | 'unglazed'> & {
  /** The panes, as they hang in the bent house: the middle and half its width and height. */
  windows?: { at: Point; across: Point; up: Point }[];
};

/** The room of a composed house, its windows found among its faces. */
export function litRoomOf(b: HouseBuild): LitRoom | null {
  if (!b.interior) return null;
  const { rooms, lights, faces, fire, unglazed } = b.interior;
  const windows = faces
    .filter((f) => f.slot === 'pane' && f.points.length === 12)
    .map((f) => {
      const p = [0, 3, 6, 9].map((k) =>
        warpPoint(b.warp, f.points[k]!, f.points[k + 1]!, f.points[k + 2]!, [0, 0, 0]),
      );
      // Corners run round: a, along to b, up, and back.
      const mix = (w: readonly number[]) =>
        [0, 1, 2].map((c) => p.reduce((n, q, i) => n + q[c]! * w[i]!, 0) / 4) as Point;
      return { at: mix([1, 1, 1, 1]), across: mix([-1, 1, 1, -1]), up: mix([-1, -1, 1, 1]) };
    });
  return { rooms, lights, windows, fire, unglazed };
}

/** A box no rain or snow falls in (build frame, m; from its floor to its ceiling). */
export interface Shelter {
  min: Point;
  max: Point;
}

/** What of a house a body can stand in under a roof: its room, and an earthen one's niches. */
export function sheltersOf(b: HouseBuild): Shelter[] {
  const out: Shelter[] = (b.interior?.rooms ?? []).map(({ min, max }) => ({
    // To the walls' outer faces: the door's opening is under the lintel.
    min: [min[0] - 0.25, min[1], min[2] - 0.25],
    max: [max[0] + 0.25, max[1], max[2] + 0.25],
  }));
  for (const n of b.niches ?? []) {
    const f = b.footprint[n.mass];
    if (!f) continue;
    const [x0, x1, z0, z1] = [f[0]!, f[2]!, -f[5]!, -f[1]!];
    const [lo, hi] =
      n.side === 'front'
        ? [z1 - n.deep, z1]
        : n.side === 'back'
          ? [z0, z0 + n.deep]
          : n.side === 'right'
            ? [x1 - n.deep, x1]
            : [x0, x0 + n.deep];
    out.push(
      n.side === 'front' || n.side === 'back'
        ? { min: [n.from, 0, lo], max: [n.to, n.head, hi] }
        : { min: [lo, 0, n.from], max: [hi, n.head, n.to] },
    );
  }
  return out;
}

/**
 * A point of a house's build frame about the eye (m), in the rigid basis its mesh is laid by: the
 * plan's own coordinates would stretch it with the ground's height.
 */
export function placeIn(
  house: House,
  frame: SettlementFrame,
  eye: Readonly<Vec3d>,
): (x: number, y: number, z: number) => Point {
  const b = planBasis(frame, house.x, house.y, house.floorZ, house.angle, [eye.x, eye.y, eye.z]);
  return (x, y, z) => {
    const v = along(b, [x, y, z]);
    return [b.o[0] + v[0], b.o[1] + v[1], b.o[2] + v[2]];
  };
}

/** A shelter as `InteriorAir` takes it, 12 numbers about the eye, appended to `out`. */
export function pushShelter(
  q: Shelter,
  place: ReturnType<typeof placeIn>,
  out: number[],
  at: number,
): void {
  const mid = [(q.min[0] + q.max[0]) / 2, q.min[1], (q.min[2] + q.max[2]) / 2] as const;
  const o = place(...mid);
  const unit = (p: Point): Point => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const box = [
    ...o,
    (q.max[0] - q.min[0]) / 2,
    ...unit(place(mid[0] + 1, mid[1], mid[2])),
    (q.max[2] - q.min[2]) / 2,
    ...unit(place(mid[0], mid[1], mid[2] + 1)),
    q.max[1] - q.min[1],
  ];
  box.forEach((v, k) => (out[at * 12 + k] = v));
}

/** How strongly a hearth burns at `time` (s), about 1: slow breath and quick licks. */
export function flicker(time: number): number {
  const w =
    0.45 * Math.sin(time * 2.1) +
    0.35 * Math.sin(time * 7.3 + 1.7 * Math.sin(time * 1.3)) +
    0.2 * Math.sin(time * 17.9 + 0.6);
  return 1 + ROOM_LOOK.flicker * w;
}

const ORIGIN = new Vector3();
const AWAY = new Vector3();
const FIGURE = new Vector3();

export class RoomLight {
  private readonly on = uniform(0);
  private readonly center = uniform(new Vector3());
  private readonly half = uniform(new Vector3());
  private readonly axes = [new Vector3(), new Vector3(), new Vector3()].map((v) => uniform(v));
  /** About the eye (m), and strength. */
  private readonly at = Array.from({ length: ROOM_LIGHTS }, () => new Vector4());
  private readonly lights = sceneArray(this.at, 'vec4');
  /** 1 while the eye is in the room. */
  readonly eyeIn = uniform(0);
  private readonly strength = uniform(ROOM_LOOK.strength as number);
  /**
   * Three a window: its middle about the eye, and its width and height as vectors that measure
   * 1 at its edges.
   */
  private readonly panes = Array.from({ length: ROOM_WINDOWS * 3 }, () => new Vector4());
  private readonly windows = sceneArray(this.panes, 'vec4');
  private readonly windowCount = uniform(0, 'int');
  /** 1 where the windows are leaded, 0 where they are open holes. */
  private readonly leaded = uniform(1);
  /** How the light falls now: the half distance squared, steepness, wrap, even (`ROOM_LOOK`). */
  private readonly fall = uniform(new Vector4(2.1 ** 2, 1, 0.4, 0.06));

  get lit(): boolean {
    return this.on.value > 0;
  }

  /** Lights the room of `house`, or none. */
  set(
    room: LitRoom | null,
    house: House | null,
    frame: SettlementFrame | null,
    eye: Readonly<Vec3d>,
    /** The hearth's strength now (`flicker`). */
    burning = 1,
    /** 1 by night, 0 by day. */
    night = 1,
  ): void {
    const box = room?.rooms[0];
    this.on.value = box && house && frame ? 1 : 0;
    this.eyeIn.value = this.windowCount.value = 0;
    const f = lightFall(night);
    this.fall.value.set(f.half ** 2, f.fall, f.wrap, f.even);
    this.strength.value = f.strength;
    if (!box || !house || !frame) return;
    const place = placeIn(house, frame, eye);
    const put = (x: number, y: number, z: number, out: Vector3 | Vector4): void => {
      [out.x, out.y, out.z] = place(x, y, z);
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
      v.w = (l?.strength ?? 0) * (l?.kind === 'hearth' ? burning : 1);
    });
    if (this.depth(ORIGIN) <= 0) return;
    this.eyeIn.value = 1;
    this.leaded.value = room.unglazed ? 0 : 1;
    const open = (room.windows ?? []).map((w) => {
      const at = place(...w.at);
      return { w, at, d: at[0] ** 2 + at[1] ** 2 + at[2] ** 2 };
    });
    if (open.length > ROOM_WINDOWS) open.sort((a, b) => a.d - b.d);
    this.windowCount.value = Math.min(open.length, ROOM_WINDOWS);
    open.slice(0, ROOM_WINDOWS).forEach(({ w, at }, k) => {
      this.panes[k * 3]!.set(...at, 0);
      for (const [i, half] of [w.across, w.up].entries()) {
        const p = place(w.at[0] + half[0], w.at[1] + half[1], w.at[2] + half[2]);
        const v = [p[0] - at[0], p[1] - at[1], p[2] - at[2]] as const;
        const q = v[0] ** 2 + v[1] ** 2 + v[2] ** 2 || 1;
        this.panes[k * 3 + 1 + i]!.set(v[0] / q, v[1] / q, v[2] / q, 0);
      }
    });
  }

  /** How deep inside the room a point about the eye lies (m); under 0 outside it, or with none. */
  private depth(p: Readonly<Vector3>): number {
    if (!this.lit) return -Infinity;
    const d = AWAY.subVectors(p, this.center.value);
    const { x, y, z } = this.half.value;
    return Math.min(...[x, y, z].map((half, k) => half - Math.abs(d.dot(this.axes[k]!.value))));
  }

  /** The room's light at a figure `light.at`, where it stands in the room and no tunnel lights it. */
  lightFigure(light: IndoorLight, eye: Readonly<Vec3d>): void {
    if (!light.active || light.shelter.value > 0) return;
    const p = FIGURE.set(light.at.x - eye.x, light.at.y - eye.y, light.at.z - eye.z);
    // Its feet are on the floor: a little over them is inside.
    p.addScaledVector(this.axes[1]!.value, 1);
    const inside = MathUtils.smoothstep(this.depth(p), 0, ROOM_LOOK.step);
    if (inside <= 0) return;
    const { x: half2, y: fall, z: wrap, w: even } = this.fall.value;
    let sum = even;
    for (const l of this.at) {
      const q = (l.x - p.x) ** 2 + (l.y - p.y) ** 2 + (l.z - p.z) ** 2;
      sum += lightAt(l.w, q, { half2, fall, wrap });
    }
    const share = 1 - ROOM_LOOK.sky;
    light.shelter.value = inside * share;
    const [r, g, b] = ROOM_LOOK.warm;
    light.torches.value.set(r, g, b).multiplyScalar((sum * this.strength.value) / share);
  }

  /**
   * Lets the fragment at `relative` go where the eye, in the room, looks out through a window: the
   * wall, the panes and the shutters outside it, and of the pane itself (`within`, 1 on it) all but
   * its leading. In uniform control flow, before the surface is shaded.
   */
  lookOut(relative: V3, within: F, uv: Node<'vec2'>): void {
    const [size, bar] = ROOM_LOOK.lead;
    // A lattice of lozenges, its bars never thinner than a pixel: far off they would shimmer.
    const across = uv.x.add(uv.y).div(size).toVar();
    const along = uv.x.sub(uv.y).div(size).toVar();
    const wide = (q: F): F =>
      clamp(fwidth(q).mul(1.2), bar, ROOM_LOOK.leadMost).mul(this.leaded) as F;
    const [barA, barB] = [wide(across as F).toVar(), wide(along as F).toVar()];
    If(this.eyeIn.greaterThan(0.5), () => {
      If(within.greaterThan(0.5), () => {
        If(fract(across).greaterThanEqual(barA).and(fract(along).greaterThanEqual(barB)), () => {
          Discard();
        });
      }).Else(() => {
        const d = relative.sub(this.center);
        const past = max(
          abs(dot(d, this.axes[0]!)).sub(this.half.x),
          abs(dot(d, this.axes[2]!)).sub(this.half.z),
        );
        const [from, to] = ROOM_LOOK.wall;
        If(past.greaterThan(from).and(past.lessThan(to)), () => {
          Loop(this.windowCount, ({ i }) => {
            const k = int(i).mul(3);
            const at = this.windows.element(k) as unknown as Node<'vec4'>;
            const across = this.windows.element(k.add(1)) as unknown as Node<'vec4'>;
            const up = this.windows.element(k.add(2)) as unknown as Node<'vec4'>;
            const n = cross(across.xyz, up.xyz);
            // Where the line of sight meets the window's plane, as a share of the way here.
            const t = dot(n, at.xyz).div(dot(n, relative));
            const q = relative.mul(t).sub(at.xyz);
            If(
              t
                .greaterThan(0)
                .and(t.lessThan(0.9999))
                .and(abs(dot(q, across.xyz)).lessThan(1))
                .and(abs(dot(q, up.xyz)).lessThan(1)),
              () => {
                Discard();
              },
            );
          });
        });
      });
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
          const { x: half2, y: steep, z: wrap, w: even } = this.fall;
          const sum = float(even).toVar();
          for (let i = 0; i < ROOM_LIGHTS; i++) {
            const l = this.lights.element(i) as unknown as Node<'vec4'>;
            const to = l.xyz.sub(relative);
            const q = dot(to, to);
            const facing = max(dot(normal, normalize(to)).mul(wrap.oneMinus()).add(wrap), 0);
            const fall = q.div(half2).add(1).pow(steep.negate());
            sum.addAssign(l.w.mul(facing).mul(fall));
          }
          warm.assign(vec3(...ROOM_LOOK.warm).mul(sum.mul(this.strength)));
          outdoors.assign(ROOM_LOOK.sky);
        });
      });
    }
    return { warm: warm as unknown as V3, outdoors: outdoors as unknown as F };
  }
}
