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
import { MathUtils, Vector2, Vector3, Vector4 } from 'three/webgpu';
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
  length,
  Loop,
  max,
  mix,
  normalize,
  select,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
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
  /** The same under a room's open roof, and what reaches the walls round it, so far from its edge (m). */
  open: { under: 0.85, round: 0.3, reach: 5 },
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
export type LitRoom = Pick<
  Interior,
  'rooms' | 'lights' | 'fire' | 'unglazed' | 'open' | 'cut' | 'tint'
> & {
  /** The kit built it whole: only what is marked as inside is lit by it, whatever its box holds. */
  marked?: boolean;
  /** The panes, as they hang in the bent house: the middle and half its width and height. */
  windows?: { at: Point; across: Point; up: Point }[];
};

/** The room of a composed house, its windows found among its faces. */
export function litRoomOf(b: HouseBuild): LitRoom | null {
  if (!b.interior) return null;
  const { rooms, lights, faces, fire, unglazed, open, cut, tint } = b.interior;
  const marked = b.interior.windows !== undefined;
  const panes = faces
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
  const windows = b.interior.windows ?? panes;
  return { rooms, lights, windows, fire, unglazed, open, cut, tint, marked };
}

/** A box no rain or snow falls in (build frame, m; from its floor to its ceiling). */
export interface Shelter {
  min: Point;
  max: Point;
  /** Turned about the house's upright axis, as a part's `ry` turns it (rad). */
  turn?: number;
}

/** The middle of a shelter's floor. */
export function shelterFoot({ min, max, turn = 0 }: Shelter): Point {
  const [x, z] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return [x * c + z * s, min[1], z * c - x * s];
}

/** A room whose roof is open over its middle, as boxes round the opening: rain falls in by it. */
function roundOpening(
  { min, max }: { min: Point; max: Point },
  open: { x: number; z: number },
  cut: readonly [number, number, number] = [0, 0, 1],
): Shelter[] {
  const [floor, top] = [min[1], max[1]];
  const wall = 0.25;
  const [a, b, c] = cut;
  if (a > 0 && Math.abs(a - b) < 1e-3) {
    // Eight walls: a box from the opening to each.
    const half = (max[2] + wall) * Math.tan(Math.PI / 8);
    return Array.from({ length: 8 }, (_, k) => ({
      min: [-half, floor, open.z],
      max: [half, top, max[2] + wall],
      turn: (k * Math.PI) / 4,
    }));
  }
  /** How far the room reaches to its sides at `z`. */
  const wide = (z: number): number => wall + (a > 0 ? Math.min(max[0], (c - b * z) / a) : max[0]);
  const out: Shelter[] = [];
  const side = wide(open.z / 2);
  const mid = (open.z + max[2]) / 2;
  for (const s of [-1, 1]) {
    const lie = (p: number, q: number): [number, number] => (s < 0 ? [-q, -p] : [p, q]);
    const [x0, x1] = lie(open.x, side);
    out.push({ min: [x0, floor, -open.z], max: [x1, top, open.z] });
    for (const [p, q] of [
      [open.z, mid],
      [mid, max[2] + wall],
    ] as const) {
      const [z0, z1] = lie(p, q);
      // As wide as at its wider end: the eaves keep that much dry outside.
      const half = wide(p);
      out.push({ min: [-half, floor, z0], max: [half, top, z1] });
    }
  }
  return out;
}

/** What of a house a body can stand in under a roof: its room, and an earthen one's niches. */
export function sheltersOf(b: HouseBuild): Shelter[] {
  const { rooms = [], open, cut } = b.interior ?? {};
  const out: Shelter[] = open
    ? rooms.flatMap((r) => roundOpening(r, open, cut))
    : rooms.map(({ min, max }) => ({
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
  const mid = shelterFoot(q);
  const [c, s] = [Math.cos(q.turn ?? 0), Math.sin(q.turn ?? 0)];
  const o = place(...mid);
  const unit = (p: Point): Point => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const box = [
    ...o,
    (q.max[0] - q.min[0]) / 2,
    ...unit(place(mid[0] + c, mid[1], mid[2] - s)),
    (q.max[2] - q.min[2]) / 2,
    ...unit(place(mid[0] + s, mid[1], mid[2] + c)),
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
  private readonly lights = uniformArray(this.at, 'vec4');
  /** 1 while the eye is in the room. */
  readonly eyeIn = uniform(0);
  private readonly strength = uniform(ROOM_LOOK.strength as number);
  /**
   * Three a window: its middle about the eye, and its width and height as vectors that measure
   * 1 at its edges.
   */
  private readonly panes = Array.from({ length: ROOM_WINDOWS * 3 }, () => new Vector4());
  private readonly windows = uniformArray(this.panes, 'vec4');
  private readonly windowCount = uniform(0, 'int');
  /** 1 where the windows are leaded, 0 where they are open holes. */
  private readonly leaded = uniform(1);
  /** How the light falls now: the half distance squared, steepness, wrap, even (`ROOM_LOOK`). */
  private readonly fall = uniform(new Vector4(2.1 ** 2, 1, 0.4, 0.06));

  /** 1 where only what is marked as inside belongs to the room (`LitRoom.marked`). */
  private readonly marked = uniform(0);
  /** The color of its flames' light. */
  private readonly warm = uniform(new Vector3(...ROOM_LOOK.warm));
  /** |x| · a + |z| · b < c within its walls; and the opening in its roof, half sizes (0: none). */
  private readonly cut = uniform(new Vector3(0, 0, 1));
  private readonly opening = uniform(new Vector2());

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
    this.marked.value = room.marked ? 1 : 0;
    this.warm.value.fromArray(room.tint ?? ROOM_LOOK.warm);
    this.cut.value.set(...(room.cut ?? [0, 0, 1]));
    this.opening.value.set(room.open?.x ?? 0, room.open?.z ?? 0);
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
    const along = this.axes.map((axis) => Math.abs(d.dot(axis.value))) as [number, number, number];
    const { x: a, y: b, z: c } = this.cut.value;
    return Math.min(x - along[0], y - along[1], z - along[2], c - a * along[0] - b * along[2]);
  }

  /** The outdoors' share of the light at a point about the eye, under the room's roof. */
  private skyAt(p: Readonly<Vector3>): number {
    const { x, y: z } = this.opening.value;
    if (x <= 0) return ROOM_LOOK.sky;
    const d = AWAY.subVectors(p, this.center.value);
    const off = (k: number, half: number) =>
      Math.max(0, Math.abs(d.dot(this.axes[k]!.value)) - half);
    const { under, round, reach } = ROOM_LOOK.open;
    return MathUtils.lerp(
      under,
      round,
      MathUtils.smoothstep(Math.hypot(off(0, x), off(2, z)), 0, reach),
    );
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
    const share = 1 - this.skyAt(p);
    light.shelter.value = inside * share;
    const { x: r, y: g, z: b } = this.warm.value;
    light.torches.value.set(r, g, b).multiplyScalar((sum * this.strength.value) / share);
  }

  /**
   * Lets the fragment at `relative` go where the eye, in the room, looks out through a window: the
   * wall, the panes and the shutters outside it, and of the pane itself (`within`, 1 on it) all but
   * its leading. What a room built whole has inside (`roofed`) stays. In uniform control flow, before the surface is shaded.
   */
  lookOut(relative: V3, within: F, roofed: F, uv: Node<'vec2'>): void {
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
        // A room built whole has windows that stand in from its box: what is outside is not marked.
        const whole = this.marked.greaterThan(0.5);
        const behind = select(whole, roofed.lessThan(0.5), past.greaterThan(from));
        If(behind.and(past.lessThan(to)), () => {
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
  shade(relative: V3, normal: V3, roofed: F): { warm: V3; outdoors: F } {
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
        If(inside.and(this.marked.lessThan(0.5).or(roofed.greaterThan(0.5))), () => {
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
          warm.assign(this.warm.mul(sum.mul(this.strength)));
          const { under, round, reach } = ROOM_LOOK.open;
          const off = vec2(abs(dot(d, this.axes[0]!)), abs(dot(d, this.axes[2]!)));
          const far = smoothstep(0, reach, length(max(off.sub(this.opening), 0)));
          outdoors.assign(
            select(this.opening.x.greaterThan(0), mix(float(under), round, far), ROOM_LOOK.sky),
          );
        });
      });
    }
    return { warm: warm as unknown as V3, outdoors: outdoors as unknown as F };
  }
}
