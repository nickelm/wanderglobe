/**
 * Districts: each block's use from its ward (`oldCore.ts`), its distance from the center
 * (as a share of the extent toward it), its nearness to water and roads, its slope, the
 * tier and the style, drawn from rng(seed, "settlements/districts").fork(key) in block
 * order.
 *
 * - The market square's ward is civic ground; the wards inside the ring are the old core.
 * - Outside the ring, suburb wards near the ring or a radial street are terraced rows in
 *   towns and cities, the rest detached houses; villages are detached throughout.
 * - A few wards are parks, greens and churchyards, more of them on steep ground.
 * - Workshops and their yards (the crafts quarter) by the water and the roads at the
 *   edge; a port's quays and warehouses on the shore of the sea or a lake (`QUAY`), or on a
 *   river's bank where no block has one.
 */
import type { Rng } from '../../core/rng';
import { WardState } from './oldCore';
import { District, Ground, Style, Tier } from './types';

export interface BlockContext {
  /** Centroid (m, local frame). */
  cx: number;
  cy: number;
  share: number;
  /** Distances (m) to the nearest water and arterial. */
  water: number;
  arterial: number;
  /** Distance (m) from the block's own edge to the shore of the sea or a lake. */
  shore: number;
  /** Distance (m) to the settlement's center. */
  center: number;
  slope: number;
  area: number;
  /** The state of the ward the block lies in. */
  ward: WardState;
  /** Distance (m) beyond the ring (negative inside it), and to the nearest radial street. */
  beyondRing: number;
  radial: number;
}

/** Where a port's quays lie: on the shore first, and not far from the center. */
const QUAY = {
  /** The most (m) between a quay block's edge and the shore. */
  shore: 120,
  /** A meter from the center counts as this many from the shore. */
  center: 0.2,
  /** Without such a block: the most (m) between a block's middle and any water. */
  water: 160,
};

/** Share of suburb blocks that become terraced rows, by style. */
const TERRACED: readonly number[] = [0.5, 0.6, 0.15, 0.3, 0.2];

export function assignDistricts(
  blocks: BlockContext[],
  tier: Tier,
  style: Style,
  port: boolean,
  r: Rng,
): District[] {
  const out: District[] = blocks.map(() => District.Detached);
  const city = tier === Tier.City;
  const village = tier === Tier.Village;
  const ports = new Set(port ? quays(blocks, city ? 5 : village ? 1 : 2) : []);
  blocks.forEach((b, i) => {
    const u = r.nextFloat();
    const v = r.nextFloat();
    if (b.ward === WardState.Square) out[i] = District.Civic;
    else if (ports.has(i)) out[i] = District.Waterfront;
    else if (b.ward === WardState.Core) out[i] = village ? District.Detached : District.OldCore;
    else if (!village && b.water < 150 && b.share > 0.4 && u < 0.35) out[i] = District.Crafts;
    else if (!village && b.share > 0.6 && b.arterial < 120 && u < 0.12) out[i] = District.Crafts;
    else if (b.slope > 0.2 && v < 0.5) out[i] = District.Civic;
    else if (v < (city ? 0.07 : village ? 0.03 : 0.05)) out[i] = District.Civic;
    else if (
      !village &&
      (b.beyondRing < 250 || b.radial < 60) &&
      u < 0.35 + TERRACED[style]! * 0.65
    )
      out[i] = District.Terraced;
    else out[i] = District.Detached;
  });
  // Every town keeps a crafts quarter (a city three): the suburb blocks off the core
  // nearest a road or radial street, where none fell to chance.
  const want = city ? 3 : village ? 0 : 1;
  const have = out.filter((d) => d === District.Crafts).length;
  if (have < want) {
    blocks
      .map((b, i) => ({ i, s: Math.min(b.arterial, b.radial) + (b.share < 0.35 ? 1e4 : 0) }))
      .filter((x) => out[x.i] === District.Detached || out[x.i] === District.Terraced)
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .slice(0, want - have)
      .forEach((x) => (out[x.i] = District.Crafts));
  }
  return out;
}

/** The indices of a port's `count` quay blocks. */
function quays(blocks: readonly BlockContext[], count: number): number[] {
  const all = blocks.map((b, i) => ({ b, i })).filter((x) => x.b.ward !== WardState.Square);
  const far = (b: BlockContext) => b.shore + QUAY.center * b.center;
  const shore = all.filter((x) => x.b.shore < QUAY.shore);
  const best = shore.length
    ? shore.sort((a, b) => far(a.b) - far(b.b) || a.i - b.i)
    : all.filter((x) => x.b.water < QUAY.water).sort((a, b) => a.b.share - b.b.share || a.i - b.i);
  return best.slice(0, count).map((x) => x.i);
}

/** The ground between a district's buildings. */
export function districtGround(d: District, r: Rng): Ground {
  switch (d) {
    // Old-core blocks keep gardens behind their rows, some a paved yard.
    case District.OldCore:
      return r.nextFloat() < 0.65 ? Ground.Garden : Ground.Courtyard;
    case District.Detached:
    case District.Terraced:
      return Ground.Garden;
    case District.Crafts:
      return r.nextFloat() < 0.35 ? Ground.Gravel : Ground.Yard;
    case District.Waterfront:
      return Ground.Paving;
    case District.Civic: {
      const u = r.nextFloat();
      return u < 0.55
        ? Ground.Park
        : u < 0.75
          ? Ground.Square
          : u < 0.9
            ? Ground.Green
            : Ground.Cemetery;
    }
    default:
      return Ground.Garden;
  }
}
