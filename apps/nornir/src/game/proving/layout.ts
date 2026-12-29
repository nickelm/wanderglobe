/**
 * The proving ground's layout (WP-2.143, P-050, D-813): a test level of analytic pieces on a
 * flat patch, stored as JSON (`layout.json`) and read here into typed pieces. Every figure is
 * SI (Rule 1): meters, and radians for the angles and headings; a piece's `label` is the text
 * the page shows beside it.
 *
 * Coordinates are local to the patch: `x` east and `y` north of its center (m), heights over the
 * patch's ground (m), headings clockwise from north (rad). The patch itself is a square of
 * `half` m to either side of the center at `origin.elevation` m above sea level, on the sphere
 * of the planet's radius at `origin` (lat, lon in radians).
 *
 * - **ramp**: a slope of `angle` rising `rise` m toward `heading` from its foot's center
 *   (`x`, `y`), `width` m across, then a level top `top` m long; its far side and its flanks
 *   drop straight to the ground.
 * - **box**: a block `height` m tall, `length` m along `heading` and `width` m across, centered
 *   on (`x`, `y`): a single rise to step or not, a wall to jump against.
 * - **ledge**: a square platform `size` m wide and `height` m tall whose front faces `heading`
 *   and drops straight to the ground, reached by a ramp of `rampAngle` and `rampWidth` up its back.
 * - **bump**: a raised cosine `height` m tall and `radius` m round, added to whatever lies under it.
 * - **pool**: a basin `length` m along `heading` and `width` m across, `depth` m deep, filled to
 *   the patch's ground; its first `beach` m along `heading` shelve from the rim to the bed.
 * - **trunk**, **boulder**: solid (WP-2.122, `provingObstacles`): a body stops at them and slides
 *   round; they do not change the ground.
 * - **dummy**: a training dummy (WP-2.126) standing at (`x`, `y`) and facing `heading`, its
 *   `label` its name; `strikesBack` (true or false) makes it hit back. It does not change the
 *   ground; the combat rules hold it as a fighter (`provingDummies`).
 * - **den**: a wolf den (WP-2.127) at (`x`, `y`), where the page starts its packs resting;
 *   `radius` is how far round it they roam. It does not change the ground.
 */
import raw from './layout.json';

export interface RampPiece {
  kind: 'ramp';
  label?: string;
  x: number;
  y: number;
  heading: number;
  width: number;
  rise: number;
  angle: number;
  top: number;
}

export interface BoxPiece {
  kind: 'box';
  label?: string;
  x: number;
  y: number;
  heading: number;
  length: number;
  width: number;
  height: number;
}

export interface LedgePiece {
  kind: 'ledge';
  label?: string;
  x: number;
  y: number;
  heading: number;
  size: number;
  height: number;
  rampWidth: number;
  rampAngle: number;
}

export interface BumpPiece {
  kind: 'bump';
  label?: string;
  x: number;
  y: number;
  height: number;
  radius: number;
}

export interface PoolPiece {
  kind: 'pool';
  label?: string;
  x: number;
  y: number;
  heading: number;
  length: number;
  width: number;
  depth: number;
  beach: number;
}

export interface TrunkPiece {
  kind: 'trunk';
  label?: string;
  x: number;
  y: number;
  radius: number;
  height: number;
}

export interface BoulderPiece {
  kind: 'boulder';
  label?: string;
  x: number;
  y: number;
  radius: number;
}

export interface DummyPiece {
  kind: 'dummy';
  label?: string;
  x: number;
  y: number;
  heading: number;
  strikesBack: boolean;
}

export interface DenPiece {
  kind: 'den';
  label?: string;
  x: number;
  y: number;
  /** How far round the den its packs rest and roam (m). */
  radius: number;
}

export type ProvingPiece =
  | RampPiece
  | BoxPiece
  | LedgePiece
  | BumpPiece
  | PoolPiece
  | TrunkPiece
  | BoulderPiece
  | DummyPiece
  | DenPiece;

export interface ProvingLayout {
  name: string;
  /** The patch's center: latitude and longitude (rad) and its ground's height above sea level (m). */
  origin: { lat: number; lon: number; elevation: number };
  /** Half the patch's side (m). */
  half: number;
  /** Where the character starts and faces (m, rad). */
  spawn: { x: number; y: number; heading: number };
  pieces: ProvingPiece[];
  /** The foes' spots are this share as far from the middle as on the course (`foes.ts`); 1 without it. */
  spread?: number;
}

const KINDS = new Set(['ramp', 'box', 'ledge', 'bump', 'pool', 'trunk', 'boulder', 'dummy', 'den']);

/** Checks a layout read from JSON: known kinds, finite numbers, positive sizes. Throws on a fault. */
export function parseLayout(data: unknown): ProvingLayout {
  const l = data as ProvingLayout;
  const fail = (what: string): never => {
    throw new Error(`Proving ground layout: ${what}`);
  };
  if (!l || typeof l !== 'object') fail('not an object');
  const finite = (v: unknown, what: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what} is not a number`);
  };
  finite(l.origin?.lat, 'origin.lat');
  finite(l.origin?.lon, 'origin.lon');
  finite(l.origin?.elevation, 'origin.elevation');
  finite(l.half, 'half');
  if (l.half <= 0) fail('half must be positive');
  if (l.spread !== undefined) finite(l.spread, 'spread');
  finite(l.spawn?.x, 'spawn.x');
  finite(l.spawn?.y, 'spawn.y');
  finite(l.spawn?.heading, 'spawn.heading');
  if (!Array.isArray(l.pieces)) fail('pieces is not a list');
  l.pieces.forEach((p, i) => {
    if (!KINDS.has(p.kind)) fail(`piece ${i} has an unknown kind ${String(p.kind)}`);
    for (const [k, v] of Object.entries(p)) {
      if (k === 'kind' || k === 'label') continue;
      if (k === 'strikesBack') {
        if (typeof v !== 'boolean') fail(`piece ${i}.strikesBack is not true or false`);
        continue;
      }
      finite(v, `piece ${i}.${k}`);
    }
    const positive = (v: number, what: string) => {
      if (!(v > 0)) fail(`piece ${i}.${what} must be positive`);
    };
    switch (p.kind) {
      case 'ramp':
        positive(p.width, 'width');
        positive(p.rise, 'rise');
        if (!(p.angle > 0 && p.angle < Math.PI / 2)) fail(`piece ${i}.angle must be in (0, π/2)`);
        break;
      case 'box':
        positive(p.length, 'length');
        positive(p.width, 'width');
        positive(p.height, 'height');
        break;
      case 'ledge':
        positive(p.size, 'size');
        positive(p.height, 'height');
        positive(p.rampWidth, 'rampWidth');
        if (!(p.rampAngle > 0 && p.rampAngle < Math.PI / 2))
          fail(`piece ${i}.rampAngle must be in (0, π/2)`);
        break;
      case 'bump':
        positive(p.radius, 'radius');
        break;
      case 'pool':
        positive(p.length, 'length');
        positive(p.width, 'width');
        positive(p.depth, 'depth');
        if (!(p.beach >= 0 && p.beach < p.length)) fail(`piece ${i}.beach must be in [0, length)`);
        break;
      case 'trunk':
        positive(p.radius, 'radius');
        positive(p.height, 'height');
        break;
      case 'boulder':
        positive(p.radius, 'radius');
        break;
      case 'den':
        positive(p.radius, 'radius');
        break;
      case 'dummy':
        finite(p.heading, 'heading');
        if (typeof p.strikesBack !== 'boolean') fail(`piece ${i}.strikesBack is not true or false`);
        break;
    }
  });
  return l;
}

/** The layout of `layout.json`, checked. */
export const PROVING_LAYOUT: ProvingLayout = parseLayout(raw);
