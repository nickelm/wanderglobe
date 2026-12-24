/**
 * Where a river's water stands and how deep it is (WP-2.118, D-702). The world paints a river on
 * the drawn ground, between the banks of `channels/naturalBanks.ts`, and lays a ford's stones 5 cm
 * over that ground (D-755). So the river's level is the drawn ground, and its bed lies under it by
 * the carved channel's profile across the drawn width: `channelDepth` at the middle, nothing at the
 * banks. The river index's own surface is not the level: away from the finest ground it follows
 * the coarse grid and stands far over or under the ground that is drawn (D-660, D-666).
 *
 * With a water plan (`world/water/`) the channels are carved and hold water at a level of their
 * own: the plan's sections give it, and the bed, at a point (`sectionsAt`). Streams are in it.
 */
import type { CubeFaceUv } from '../../core/coords';
import { directionToCubeFace } from '../../core/coords';
import type { Vec3d } from '../../core/vec3d';
import { NATURAL_BANKS, bankLevel, naturalBank } from '../channels/naturalBanks';
import type { ChannelSource } from '../edits/channels';
import { channelDepth, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import { sectionsAt } from '../water/channelSection';
import type { SectionOut, SectionSource } from '../water/channelSection';
import { EDGE_REACH, plannedNear, plannedSource } from '../water/plannedWater';

/** The tiles whose segments are listed and kept: level 10, about 770 m a side. */
const LIST_LEVEL = 10;
/** How far the drawn bank can lie from the smooth one, in half-widths beyond the wander. */
const SWELL_REACH = NATURAL_BANKS.swell + NATURAL_BANKS.rough + NATURAL_BANKS.fine;
/** How far past its edge (m) a planned channel's water can stand on low ground: its bank's run. */
const PLAN_REACH = 60;
/** Water shallower than this (m) over a planned bed is dry ground. */
const PLAN_DRY = 0.01;

/** A river at a point of its water. */
export interface RiverRead {
  /** The water's depth over the bed (m). */
  depth: number;
  /** The river's width there (m), as the index has it. */
  width: number;
  /** The water's level (m): the plan's, or without one the drawn ground. */
  surface: number;
}

export class RiverWater {
  private readonly lists = new Map<number, readonly number[]>();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  /** The farthest a segment's drawn water reaches from its line (m). */
  private readonly reach: number;
  /** The water plan's source, null for a world without one, and its widest half-width (m). */
  private readonly plan: SectionSource | null;
  private readonly widest: number;
  /** The plan's `era` the lists were made in. */
  private era: number | undefined;
  private readonly section: SectionOut = { h: 0, water: -Infinity };

  constructor(
    readonly source: ChannelSource,
    readonly radius: number,
  ) {
    const { data, count } = source.segments;
    const F = source.segments.fields ?? RIVER_SEGMENT_FIELDS;
    this.plan = plannedSource(source);
    let widest = 0;
    for (let s = 0; s < count; s++) widest = Math.max(widest, data[s * F + 6]!, data[s * F + 7]!);
    this.widest = widest / 2;
    this.reach = (widest / 2) * (1 + SWELL_REACH) + 1.1 * NATURAL_BANKS.wanderMax;
  }

  /** Whether the rivers have a water plan, whose channels the meshes carry. */
  get planned(): boolean {
    return this.plan !== null;
  }

  /** The segments that can hold water in the listed tile over `d`. */
  private near(d: Readonly<Vec3d>): readonly number[] {
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const n = 1 << LIST_LEVEL;
    const x = Math.min(n - 1, Math.max(0, Math.floor(u * n)));
    const y = Math.min(n - 1, Math.max(0, Math.floor(v * n)));
    const k = (face * n + x) * n + y;
    if (this.plan && this.plan.era !== this.era) {
      this.lists.clear();
      this.era = this.plan.era;
    }
    let list = this.lists.get(k);
    if (!list) {
      if (this.lists.size >= 64) this.lists.delete(this.lists.keys().next().value!);
      const tile = { face, level: LIST_LEVEL, x, y };
      list = this.plan
        ? plannedNear(this.plan, tile, PLAN_REACH, this.widest, this.radius)
        : this.source.forTile(tile, this.reach, this.radius);
      this.lists.set(k, list);
    }
    return list;
  }

  /**
   * The river's water at unit direction `d` over drawn ground `ground` m high, into `out`; false
   * where it is dry. With a plan `ground` may be the bed or the ground before the channel is carved
   * into it. `steep` gives the ground's rise per meter there, asked only near a river
   * (the banks keep to level ground, D-753).
   */
  at(d: Readonly<Vec3d>, ground: number, steep: () => number, out: RiverRead): boolean {
    const list = this.near(d);
    if (list.length === 0) return false;
    const { data } = this.plan ? this.plan.segments : this.source.segments;
    const F = this.source.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const R = this.radius;
    // The nearest river, as the shader chooses it: by the distance to its smooth bank.
    let best = Infinity;
    let signed = 0;
    let half = 0;
    for (const s of list) {
      const o = s * F;
      const ax = data[o]!;
      const ay = data[o + 1]!;
      const az = data[o + 2]!;
      const bx = data[o + 3]! - ax;
      const by = data[o + 4]! - ay;
      const bz = data[o + 5]! - az;
      const px = d.x - ax;
      const py = d.y - ay;
      const pz = d.z - az;
      const l2 = bx * bx + by * by + bz * bz;
      const t = l2 > 1e-30 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / l2)) : 0;
      const ox = px - t * bx;
      const oy = py - t * by;
      const oz = pz - t * bz;
      const dist = Math.sqrt(ox * ox + oy * oy + oz * oz) * R;
      const w = (data[o + 6]! + (data[o + 7]! - data[o + 6]!) * t) / 2;
      if (dist - w >= best) continue;
      best = dist - w;
      half = w;
      // The side: the offset against the segment's sideways direction a × ab.
      const side =
        ox * (ay * bz - az * by) + oy * (az * bx - ax * bz) + oz * (ax * by - ay * bx) >= 0;
      signed = side ? dist : -dist;
    }
    if (this.plan) {
      if (half <= 0 || best > half * EDGE_REACH + PLAN_REACH) return false;
      const c = sectionsAt(this.plan, list, d, ground, R, this.section);
      if (!(c.water - c.h > PLAN_DRY)) return false;
      out.width = 2 * half;
      out.surface = c.water;
      out.depth = c.water - c.h;
      return true;
    }
    const N = NATURAL_BANKS;
    if (half <= 0 || best > 1.1 * Math.min(half * N.wander, N.wanderMax) + half * SWELL_REACH)
      return false;
    const r = R + ground;
    const bank = naturalBank(d.x * r, d.y * r, d.z * r, half, bankLevel(steep()));
    const drawn = half * bank.swell + bank.rough;
    const x = Math.abs(signed - bank.offset) / drawn;
    if (!(drawn > 0) || x >= 1) return false;
    out.width = 2 * half;
    out.surface = ground;
    out.depth = channelDepth(2 * half) * (1 - x * x);
    return true;
  }
}
