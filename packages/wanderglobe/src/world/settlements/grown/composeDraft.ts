/**
 * The workbench of a house being composed (P-065, stage 4): the lists a `HouseBuild` is made of,
 * with the sums that place a kit part on a wall, a roof or the ground.
 */
import type { Rng } from '../../../core/rng';
import type { KitManifest } from './kitManifest';
import type { HouseRule, Slot, StylePack } from './stylePack';
import type { House } from './types';
import { partOf, type GrammarPart } from './grammarParts';
import type { Ladder } from './composeLadders';
import type { Rect, Shape, Side } from './grammarMasses';
import {
  BOTH,
  type HouseNiche,
  type HouseStair,
  type HouseStand,
  type BoxPiece,
  type Clip,
  type Face,
  type HouseSolid,
  type RoofPlane,
  type PartPlacement,
  type Tints,
} from './composeTypes';
import { cross, quatOfAxes, UPRIGHT, type Quat, type V3 } from './warp';

export const UP: V3 = [0, 1, 0];

/** The level direction out of each side. */
export const OUT: Record<Side, V3> = {
  front: [0, 0, 1],
  right: [1, 0, 0],
  back: [0, 0, -1],
  left: [-1, 0, 0],
};

/** A run of wall seen from outside: from its left end along `ax`, facing `out`. */
export interface Run {
  side: Side;
  out: V3;
  ax: V3;
  /** The left end on the outer face at y = 0. */
  x: number;
  z: number;
  length: number;
}

/** A side of a rectangle as a run, or the part of it between `from` and `to` along x or z. */
export function runOf(r: Rect, side: Side, from = -Infinity, to = Infinity): Run {
  const out = OUT[side];
  const ax = cross(UP, out);
  const alongX = side === 'front' || side === 'back';
  const lo = Math.max(from, alongX ? r.x0 : r.z0);
  const hi = Math.min(to, alongX ? r.x1 : r.z1);
  const face = side === 'front' ? r.z1 : side === 'back' ? r.z0 : side === 'right' ? r.x1 : r.x0;
  // `ax` points along +x or +z on the front and the left, and against it on the others.
  const start = side === 'front' || side === 'left' ? lo : hi;
  return {
    side,
    out,
    ax,
    x: alongX ? start : face,
    z: alongX ? face : start,
    length: Math.max(0, hi - lo),
  };
}

/** The point `s` m along a run, `y` up and `off` m out of its face. */
export function onRun(run: Run, s: number, y: number, off = 0): V3 {
  return [run.x + run.ax[0] * s + run.out[0] * off, y, run.z + run.ax[2] * s + run.out[2] * off];
}

/** Where along a run the build-frame coordinate `c` (x or z, whichever it runs in) lies. */
export const alongRun = (run: Run, c: number): number =>
  run.ax[0] !== 0 ? (c - run.x) * run.ax[0] : (c - run.z) * run.ax[2];

/** The rotation of a part that stands on a run's face. */
export const facing = (out: V3): Quat => quatOfAxes(cross(UP, out), UP, out);

export interface PartOptions {
  tint?: Tints;
  lods?: number;
  clip?: number[];
  about?: V3;
  spin?: number;
}

/** One bay of a run: its middle and width along it. */
export interface Bay {
  at: number;
  width: number;
  half: boolean;
}

/**
 * Bays that tile `length` exactly: whole ones of `bay` m, and a half one where that fits better,
 * all stretched alike by 0.8 to 1.25 (more only on stubs shorter than a bay).
 */
export function baysOf(length: number, bay: number, halfFirst: boolean): Bay[] {
  if (length < 0.02) return [];
  const halves = Math.max(1, Math.round((length / bay) * 2));
  const unit = length / halves;
  const out: Bay[] = [];
  let at = 0;
  const put = (half: boolean) => {
    const width = half ? unit : 2 * unit;
    out.push({ at: at + width / 2, width, half });
    at += width;
  };
  const odd = halves % 2 === 1;
  if (odd && halfFirst) put(true);
  for (let i = 0; i < Math.floor(halves / 2); i++) put(false);
  if (odd && !halfFirst) put(true);
  return out;
}

export class Draft {
  readonly parts: PartPlacement[] = [];
  readonly faces: Face[] = [];
  readonly boxes: BoxPiece[] = [];
  readonly clips: Clip[] = [];
  readonly roofs: RoofPlane[] = [];
  readonly outside: HouseSolid[] = [];
  readonly stands: HouseStand[] = [];
  stair: HouseStair | null = null;
  readonly niches: HouseNiche[] = [];
  /** Ladders set on a massive house, the ways up them, and what stands on its roofs. */
  readonly ladders: Ladder[] = [];
  readonly climbs: HouseStair[] = [];
  /** The back door of its kitchen, where it has one: its middle along x, and its width (m). */
  backDoor: { x: number; width: number } | null = null;
  readonly onRoof: { mass: number; x: number; z: number; r: number }[] = [];

  constructor(
    readonly house: House,
    readonly rule: HouseRule,
    readonly pack: StylePack,
    readonly kit: KitManifest | null,
    readonly shape: Shape,
    readonly rng: Rng,
    readonly colors: Record<Slot, string>,
  ) {}

  part(id: string): GrammarPart {
    return partOf(this.kit, id);
  }

  /** The kit's wall grid (m). */
  get bay(): number {
    return this.kit?.bay ?? 2.4;
  }

  /** Whether the long walls run in a curve: of a house that stands free and that nobody enters. */
  get bowed(): boolean {
    const { partyLeft, partyRight, wing } = this.house;
    return (
      !!this.pack.warp.bow && this.rule.interior === undefined && !partyLeft && !partyRight && !wing
    );
  }

  clip(n: V3, d: number): number {
    this.clips.push({ n, d });
    return this.clips.length - 1;
  }

  /** Places a part; returns its index. */
  put(id: string, at: V3, turn: Quat, scale: V3, seed: Rng, o: PartOptions = {}): number {
    const p = this.part(id);
    this.parts.push({
      part: p.id,
      cls: p.info.class,
      at,
      turn,
      scale,
      seed: seed.nextUint32(),
      lods: o.lods ?? BOTH,
      ...(o.tint ? { tint: o.tint } : {}),
      ...(o.clip?.length ? { clip: o.clip } : {}),
      ...(o.about ? { about: o.about } : {}),
      ...(o.spin ? { spin: o.spin } : {}),
    });
    return this.parts.length - 1;
  }

  /** Places a part on a run's face, centered `s` m along it, stretched to `width` × `height`. */
  onWall(
    id: string,
    run: Run,
    s: number,
    y: number,
    size: { width?: number; height?: number; depth?: number; off?: number },
    seed: Rng,
    o: PartOptions = {},
  ): number {
    const [w, h, d] = this.part(id).info.size;
    const scale: V3 = [
      size.width === undefined ? 1 : size.width / w,
      size.height === undefined ? 1 : size.height / h,
      size.depth === undefined ? 1 : size.depth / d,
    ];
    return this.put(id, onRun(run, s, y, size.off ?? 0), facing(run.out), scale, seed, o);
  }

  face(points: number[], slot: Slot, o: Partial<Omit<Face, 'points' | 'slot'>> = {}): void {
    this.faces.push({ points, slot, cut: 1.2, lods: BOTH, ...o });
  }

  box(
    what: string,
    slot: Slot,
    at: V3,
    half: V3,
    o: Partial<Omit<BoxPiece, 'what' | 'slot' | 'at' | 'half'>> = {},
  ): void {
    this.boxes.push({ what, slot, at, half, turn: UPRIGHT, lods: BOTH, ...o });
  }

  /** A collision box beside the house, from a run's stretch and distances out of its face. */
  solid(
    what: string,
    cls: HouseSolid['cls'],
    run: Run,
    s0: number,
    s1: number,
    off0: number,
    off1: number,
    base: number,
    top: number,
  ): void {
    const a = onRun(run, s0, 0, off0);
    const b = onRun(run, s1, 0, off1);
    this.outside.push({
      what,
      cls,
      x: (a[0] + b[0]) / 2,
      z: (a[2] + b[2]) / 2,
      halfX: Math.abs(a[0] - b[0]) / 2,
      halfZ: Math.abs(a[2] - b[2]) / 2,
      base,
      top,
    });
  }
}
