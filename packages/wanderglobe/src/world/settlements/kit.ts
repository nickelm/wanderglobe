/**
 * How a plan's walls and landmarks take the settlement kit's models: the wall kit's sizes, a
 * section's legs and the landmarks' models and turns. The city's meshes draw them and the
 * obstacle records stand on them (WP-2.119).
 */
import * as exact from '../../core/exact';
import { LandmarkKind } from './types';
import type { Landmark, TownWall } from './types';

/** The settlement kit's model for each standalone landmark kind (WP-2.4d), at its size. */
export const LANDMARK_MODELS: Partial<Record<LandmarkKind, { id: string; size: number }>> = {
  [LandmarkKind.Keep]: { id: 'keep', size: 9.5 },
  [LandmarkKind.Tower]: { id: 'watchtower', size: 3.7 },
  [LandmarkKind.Monument]: { id: 'monument', size: 2.5 },
  [LandmarkKind.Well]: { id: 'well', size: 1.4 },
  [LandmarkKind.Market]: { id: 'market-stalls', size: 6 },
  [LandmarkKind.Windmill]: { id: 'windmill', size: 4.4 },
  [LandmarkKind.Kiln]: { id: 'kiln', size: 4.6 },
  [LandmarkKind.Crane]: { id: 'crane', size: 4 },
};

/** A standalone landmark's turn (rad): a hash of its place, so a row of kilns or mills does not repeat. */
export function landmarkAngle(l: Pick<Landmark, 'x' | 'y'>): number {
  return ((((l.x * 12.9898 + l.y * 78.233) % 1) + 1) % 1) * 2 * Math.PI;
}

/** The wall kit (WP-2.39): spec ids and the sizes the specs are drawn at (m). */
export const WALL_KIT = {
  curtain: 'wall-curtain',
  curtainFar: 'wall-curtain-lod',
  /** A bay's length, height to the wall walk and thickness in the curtain specs. */
  bay: [7, 8, 2.4] as const,
  /** Bay lengths by level (m): kit, boxes, prisms. */
  bayAt: [0, 30, 14, 7] as const,
  towers: [
    { near: 'wall-tower', far: 'wall-tower-lod', size: 4.2 },
    { near: 'wall-tower-square', far: 'wall-tower-square-lod', size: 4.0 },
  ],
  gates: ['wall-gatehouse', 'wall-gatehouse-square'],
  /** A gatehouse spec's half length along the wall (m). */
  gateHalf: 7,
};

/** A straight leg of a wall section, in the plan's frame. */
export interface WallLeg {
  /** Its start, its way (unit) and the way out (right of it, the curtain model's +z). */
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  rx: number;
  ry: number;
  /** Its length (m), and where the curtain starts along it and how long it is, the bends closed. */
  length: number;
  lo: number;
  span: number;
}

/** The legs of section `si` of a town's wall: at a bend both run on to close the outer corner. */
export function wallLegs(wall: TownWall, si: number): WallLeg[] {
  const p = wall.sections[si]!.points;
  const half = wall.thickness / 2;
  const n = p.length / 2;
  const legs: WallLeg[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const ax = p[i * 2]!;
    const ay = p[i * 2 + 1]!;
    const bx = p[i * 2 + 2]!;
    const by = p[i * 2 + 3]!;
    const L = exact.hypot(bx - ax, by - ay);
    if (L < 0.2) continue;
    const fx = (bx - ax) / L;
    const fy = (by - ay) / L;
    // At a bend inside the section, each side runs on to close the outer corner.
    const turn = (k: number) => {
      if (k <= 0 || k >= n - 1) return 0;
      const a0 = exact.atan2(p[k * 2 + 1]! - p[k * 2 - 1]!, p[k * 2]! - p[k * 2 - 2]!);
      const a1 = exact.atan2(p[k * 2 + 3]! - p[k * 2 + 1]!, p[k * 2 + 2]! - p[k * 2]!);
      let d = Math.abs(a1 - a0) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return Math.min(2.5, half * exact.tan(d / 2) + 0.05);
    };
    const e0 = turn(i);
    const e1 = turn(i + 1);
    legs.push({ ax, ay, fx, fy, rx: fy, ry: -fx, length: L, lo: -e0, span: L + e0 + e1 });
  }
  return legs;
}
