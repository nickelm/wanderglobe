/**
 * The ground water builds: strips of land along a delta's arms, fans at the foot of mountains and
 * ridges of rock debris. A form only raises the ground, before the valleys are cut, and is one
 * record of the tile kernel's water block (`tileWater.ts`), of the length of a reach's.
 */
import { Vec3d } from '../../core/vec3d';

/** Values of a record's `kind` word from here on are forms. */
export const FORM_STRIP = 3;
export const FORM_FAN = 4;

export interface Strip {
  kind: 'strip';
  a: Readonly<Vec3d>;
  b: Readonly<Vec3d>;
  /** Half-widths of the level ground at the ends (m). */
  halfA: number;
  halfB: number;
  /** Its heights (m). */
  levelA: number;
  levelB: number;
  /** Slope down from its edge (m/m). */
  slope: number;
  /** 1 where the ground is wet and fertile. */
  fertile: number;
}

export interface Fan {
  kind: 'fan';
  /** Where the water leaves the mountains, and the middle of the fan's toe. */
  a: Readonly<Vec3d>;
  b: Readonly<Vec3d>;
  levelA: number;
  levelB: number;
}

export type WaterForm = Strip | Fan;

/** A form that came from a worker as plain data, its points vectors again. */
export function formOf<F extends WaterForm>(f: F): F {
  const { a, b } = f;
  return { ...f, a: new Vec3d(a.x, a.y, a.z), b: new Vec3d(b.x, b.y, b.z) };
}

/** How far a fan's fall has come at the share `x` of its radius: steeper at the apex. */
export function fanFall(x: number): number {
  return x * (1.25 - 0.25 * x);
}
