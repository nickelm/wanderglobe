/**
 * Where a waterfall's mist stands: the foot of the face, from the water plan's own segments. The
 * world's list of water places gives each fall's lip; the segment flagged as a face that begins
 * there runs from the lip to the foot, with the water's level and width at both, and it is what
 * the terrain and the water's surface draw. Nothing is read from the ground, so the mist stands
 * where it stands before a tile is loaded.
 */
import { Vec3d } from '../../../../core/vec3d';
import { tileForDirection } from '../../../../core/tiles';
import { RIVER_SEGMENT_FIELDS } from '../../../../world/riverIndex';
import type { SectionSource } from '../../../../world/water/channelSection';
import type { WaterFeature } from '../../../../world/water/features';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../../../../world/water/types';
import { mistOf } from './mistAmounts';
import type { MistSize } from './mistAmounts';

/** A fall as its mist needs it. */
export interface MistFall {
  /** The middle of the foot at the water's level there (planet-centered, m). */
  foot: Vec3d;
  /** Unit vectors at the foot: away from the planet, downstream and level, and to the flow's right. */
  up: Vec3d;
  out: Vec3d;
  side: Vec3d;
  /** From the foot's level to the lip's (m), and the water's width at the foot (m). */
  drop: number;
  width: number;
  /** How far the lip stands behind the foot (m). */
  face: number;
  /** Tells one fall's mist from another's. */
  seed: number;
  size: MistSize;
}

/** The planned rivers' tiles are listed at this level: too coarse for the small streams' cells. */
const LIST_LEVEL = 8;
/** A face that begins farther than this from the listed lip (m) is another fall's. */
const LIP_GAP = 30;

/** The face segment that begins at a listed fall's lip, or −1. */
export function faceSegment(f: WaterFeature, source: SectionSource, radius: number): number {
  const lip = new Vec3d(f.x, f.y, f.z);
  const ids = source.forTile(tileForDirection(lip, LIST_LEVEL), 2 * LIP_GAP, radius);
  const { data } = source.segments;
  let best = LIP_GAP;
  let found = -1;
  for (const id of ids) {
    if ((source.extra[id * EXTRA_FIELDS + EX.type]! & EX_FLAGS.fall) === 0) continue;
    const o = id * RIVER_SEGMENT_FIELDS;
    const gap =
      Math.sqrt(
        (data[o]! - lip.x) ** 2 + (data[o + 1]! - lip.y) ** 2 + (data[o + 2]! - lip.z) ** 2,
      ) * radius;
    if (gap < best) {
      best = gap;
      found = id;
    }
  }
  return found;
}

/** The mist's place at a listed fall; null where the plan holds no face there. */
export function mistFall(
  f: WaterFeature,
  source: SectionSource,
  radius: number,
  seed: number,
): MistFall | null {
  const id = faceSegment(f, source, radius);
  if (id < 0) return null;
  const { data } = source.segments;
  const o = id * RIVER_SEGMENT_FIELDS;
  const lip = new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!);
  const up = new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!).normalize();
  const level = data[o + 11]!;
  const drop = data[o + 10]! - level;
  const out = up.clone().sub(lip);
  out.addScaled(up, -out.dot(up));
  const face = out.length() * radius;
  if (!(drop > 0) || !(face > 0)) return null;
  out.normalize();
  const width = data[o + 7]!;
  return {
    foot: up.clone().scale(radius + level),
    up,
    out,
    side: out.clone().cross(up),
    drop,
    width,
    face,
    seed,
    size: mistOf(drop, f.flood, width),
  };
}
