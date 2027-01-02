/**
 * The painted sea under the tide. Its level is 0 unless it is told otherwise. The water's surface, a
 * layer of its own over the paint, moves with the tide, and where it sinks under the sea's level the
 * terrain has to give way: its water vertices go down to their bed, or by `drop`, whichever is
 * less, and the bed they lay bare is shaded as wet ground. Where that layer is not drawn (phones and
 * tablets) `paintTide` moves the paint itself: down to the tide's level the same way, and up by
 * `rise` at high tide, when it also covers the low ground the tide gets to (`FloodReach`): the
 * ground's own vertices rise to the sea's level, and what lies under it is shaded as sea. All are 0
 * unless set, and the terrain then draws what it always drew.
 *
 * This is the picture alone. What the world answers with is the queries' (`world/query/tide.ts`).
 */
import type { Node } from 'three/webgpu';
import { clamp, float, max, min, smoothstep } from 'three/tsl';
import { cubeFaceUvToDirection } from '../../../core/coords';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { localFrame } from '../../../world/edits/frame';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;

export const LOW_SEA = {
  /** The sea sinks in full out to the first distance from the eye (m), not at all from the second. */
  range: [4200, 6650] as const,
  /** How far the painted sea keeps under the lowest water near the eye: a share of it, and m. */
  under: 0.05,
  deeper: 0.1,
};

/**
 * The water's surface is drawn this share of its distance nearer to the eye than it lies, along the
 * line of sight: a lift of a pixel uncovers the painted water at every near shore. What floats on
 * it comes as much nearer (`city/pileWorks.ts`).
 */
export const SURFACE_PULL = 4e-3;

/** The share of the low tide that is drawn at a distance (m) from the eye. */
export const lowShare = (distance: F): F =>
  float(1).sub(smoothstep(LOW_SEA.range[0], LOW_SEA.range[1], distance)) as F;

/** A height (m, 0 or more) rounded up in steps, for bounds that need not follow every frame. */
export const boundStep = (m: number): number => Math.ceil(4 * m) / 4;

export class LowSea {
  /** How far the painted sea sinks (m); less than 0 where the paint is the sea, at high tide. */
  readonly drop = sceneUniform(0);
  /** Water from this height (m over the mean sea) up does not move; under it, by its share. */
  readonly high = sceneUniform(1);
  /** Where the painted sea covers dry ground at high tide; nowhere without. */
  flood: FloodReach | null = null;

  /** How far painted water standing at `level` (m) sinks at a distance from the eye (m). */
  lower(level: F, distance: F): F {
    return this.drop
      .mul(lowShare(distance))
      .mul(clamp(float(1).sub(level.div(this.high)), 0, 1)) as F;
  }

  /**
   * How far a vertex sinks (m): from its drawn height toward its raw one, never under it. At high
   * tide less than 0: a vertex under water rises, by no more than its depth, so the sea climbs from
   * its shore and does not stand over it as behind a dam. Nothing but bounds round the drop, so at
   * mean tide not a bit of the picture changes.
   */
  sink(shown: F, raw: F, distance: F): F {
    const deep = max(shown.sub(raw), 0);
    return max(min(deep, this.lower(shown, distance)), deep.negate()) as F;
  }

  /**
   * The share of the sea that is drawn on a surface at a height over the mean sea (m): all of it to
   * a meter over the level the tide has raised it to, none from three.
   */
  gate(elevation: F): F {
    return float(1).sub(smoothstep(1, 3, elevation.add(min(this.drop, 0)))) as F;
  }

  /** How deep the ebb has laid the sea's floor bare at a distance from the eye (m), 0 or more. */
  ebb(distance: F): F {
    return max(this.lower(float(0) as F, distance), 0) as F;
  }

  /** The level the painted sea has risen to at a distance from the eye (m), 0 or more. */
  risenAt(distance: F): F {
    return max(this.drop.negate().mul(lowShare(distance)), 0) as F;
  }

  /** How far the sea has sunk under its mean level (m), 0 or more. */
  get sunk(): number {
    return Math.max(0, this.drop.value);
  }

  /** How far the painted sea has risen over its mean level (m), 0 or more. */
  get risen(): number {
    return Math.max(0, -this.drop.value);
  }

  /** Sets all for a tide (`seaDrop`, `paintedSea`), or for none. */
  set(low: { drop: number; high: number; rise?: number } | null, flood?: FloodReach): void {
    this.drop.value = low ? low.drop - (low.rise ?? 0) : 0;
    this.high.value = low?.high ?? 1;
    this.flood = flood ?? null;
    if (this.risen > 0) flood?.beginFrame();
  }
}

/** The lattice the flood's reach is known on: the corners of the tiles of this level, 770 m apart. */
const FLOOD_LEVEL = 10;
/** The tide gets to low ground this near the sea (m), as in the queries (`world/query/tide.ts`). */
const SEA_NEAR = 1500;
/** A corner's share is kept in 16ths, which the finest tiles' corners fall on. */
const SHARES = 16;
/** Bits per corner of a tile's packed shares (`FloodReach.tile`). */
export const FLOOD_BITS = 5;
/** The packed shares of a tile the tide gets to all over. */
const ALL_FLOODED = [0, 1, 2, 3].reduce((a, k) => a + SHARES * 2 ** (FLOOD_BITS * k), 0);

/**
 * Where the tide gets to dry ground: within 1.5 km of the sea, as the walk has it. Asked per corner
 * of level 10 tiles and even between them, so tiles that share an edge agree on it, whatever their
 * level from there down. A place takes nine readings of the coast, a few milliseconds' worth a view,
 * so each frame asks for some and the rest read as dry until then.
 */
export class FloodReach {
  private readonly nodes = new Map<number, number>();
  private readonly p = new Vec3d();
  private readonly q = new Vec3d();
  private left: number;

  constructor(
    readonly coast: { heightAt(d: Readonly<Vec3d>): number },
    private readonly radius: number,
    /** Corners asked in a frame. */
    private readonly most = 48,
  ) {
    this.left = most;
  }

  beginFrame(): void {
    this.left = this.most;
  }

  /** Whether the last frame had more to ask than its share. */
  get pending(): boolean {
    return this.left < 0;
  }

  /** The shares at a tile's four corners, `FLOOD_BITS` each: (0, 0), (1, 0), (0, 1), (1, 1). */
  tile(t: TileKey): number {
    const deep = Math.max(0, t.level - FLOOD_LEVEL);
    const wide = 2 ** Math.max(0, FLOOD_LEVEL - t.level);
    const n = 2 ** deep;
    const [bx, by] = [Math.floor(t.x / n) * wide, Math.floor(t.y / n) * wide];
    const c = [0, 1, 2, 3].map((k) =>
      this.node(t.face, bx + (k & 1) * wide, by + (k >> 1) * wide),
    ) as [number, number, number, number];
    const reached = c[0] + c[1] + c[2] + c[3];
    if (reached === 0) return 0;
    if (reached === 4) return ALL_FLOODED;
    let packed = 0;
    for (let k = 3; k >= 0; k--) {
      const x = ((t.x % n) + (k & 1)) / n;
      const y = ((t.y % n) + (k >> 1)) / n;
      const share = (c[0] * (1 - x) + c[1] * x) * (1 - y) + (c[2] * (1 - x) + c[3] * x) * y;
      packed = packed * 2 ** FLOOD_BITS + Math.floor(SHARES * share);
    }
    return packed;
  }

  private node(face: TileKey['face'], x: number, y: number): number {
    const edge = 2 ** FLOOD_LEVEL;
    const key = (face * (edge + 1) + x) * (edge + 1) + y;
    const known = this.nodes.get(key);
    if (known !== undefined) return known;
    if (--this.left < 0) return 0;
    const d = cubeFaceUvToDirection(face, x / edge, y / edge, this.p);
    let near = this.coast.heightAt(d) < 0;
    const { east, north } = localFrame(d);
    for (let k = 0; k < 8 && !near; k++) {
      const a = (Math.PI / 4) * k;
      this.q
        .copy(d)
        .addScaled(east, (SEA_NEAR / this.radius) * Math.cos(a))
        .addScaled(north, (SEA_NEAR / this.radius) * Math.sin(a))
        .normalize();
      near = this.coast.heightAt(this.q) < 0;
    }
    if (this.nodes.size >= 8192) this.nodes.clear();
    this.nodes.set(key, near ? 1 : 0);
    return near ? 1 : 0;
  }
}

/** A corner's share from a tile's packed ones, 0 to 1. */
export const floodShare = (packed: number, corner: number): number =>
  (Math.floor(packed / 2 ** (FLOOD_BITS * corner)) % 2 ** FLOOD_BITS) / SHARES;

const probe = new Vec3d();

/**
 * How far the painted sea sinks (m) round an eye over unit direction `d` at a tide given as a share
 * of half its range (−1 to 1), and the height from which water keeps its level. The range differs
 * along a coast, so the widest near the eye counts: the paint then lies under the water's surface
 * everywhere. Null at mean tide and over it. A continuous function of the place and the tide.
 */
export function seaDrop(
  coast: { tidalRange(d: Readonly<Vec3d>): number } | undefined,
  d: Readonly<Vec3d>,
  radius: number,
  tide: number,
): { drop: number; high: number } | null {
  if (!coast || !(tide < 0)) return null;
  let range = coast.tidalRange(d);
  const { east, north } = localFrame(d);
  for (const r of LOW_SEA.range)
    for (let k = 0; k < 8; k++) {
      const a = (Math.PI / 4) * k;
      probe
        .copy(d)
        .addScaled(east, (r / radius) * Math.cos(a))
        .addScaled(north, (r / radius) * Math.sin(a))
        .normalize();
      range = Math.max(range, coast.tidalRange(probe));
    }
  const high = 0.5 * range * (1 + LOW_SEA.under) + LOW_SEA.deeper;
  return { drop: -tide * high, high };
}

/**
 * The painted sea's own tide, where no layer of water is drawn over it: at the level a body floats
 * at under `d` (m, `drop` under the mean or `rise` over it), and the height from which water keeps
 * its level. Null at mean tide.
 */
export function paintedSea(
  coast: { tidalRange(d: Readonly<Vec3d>): number } | null,
  d: Readonly<Vec3d>,
  tide: number,
): { drop: number; rise: number; high: number } | null {
  if (!coast || !tide) return null;
  const high = Math.max(0.05, 0.5 * coast.tidalRange(d));
  return { drop: Math.max(0, -tide * high), rise: Math.max(0, tide * high), high };
}
