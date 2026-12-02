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
 * - Workshops and yards by the water and the roads at the edge; a port's quay on the
 *   water nearest the center; a city's utilities on one large outer block.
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
  slope: number;
  area: number;
  /** The state of the ward the block lies in. */
  ward: WardState;
  /** Distance (m) beyond the ring (negative inside it), and to the nearest radial street. */
  beyondRing: number;
  radial: number;
}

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
  // Ports: water-side blocks of a port settlement, nearest the center first.
  const quay = port
    ? blocks
        .map((b, i) => ({ b, i }))
        .filter((x) => x.b.water < 160 && x.b.ward !== WardState.Square)
        .sort((a, b) => a.b.share - b.b.share || a.i - b.i)
        .slice(0, city ? 5 : village ? 1 : 2)
        .map((x) => x.i)
    : [];
  const ports = new Set(quay);
  blocks.forEach((b, i) => {
    const u = r.nextFloat();
    const v = r.nextFloat();
    if (b.ward === WardState.Square) out[i] = District.Civic;
    else if (ports.has(i)) out[i] = District.Port;
    else if (b.ward === WardState.Core) out[i] = village ? District.Detached : District.OldCore;
    else if (!village && b.water < 150 && b.share > 0.4 && u < 0.35) out[i] = District.Industrial;
    else if (!village && b.share > 0.6 && b.arterial < 120 && u < 0.12)
      out[i] = District.Industrial;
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
  // Power and utilities: a city's outer industrial or water-side block.
  if (city) {
    let best = -1;
    let score = Infinity;
    blocks.forEach((b, i) => {
      if (out[i] === District.OldCore || out[i] === District.Port || out[i] === District.Civic)
        return;
      if (b.share < 0.5 || b.area < 15_000) return;
      const s =
        Math.min(b.water, 400) + (out[i] === District.Industrial ? 0 : 200) + b.slope * 2000;
      if (s < score) {
        score = s;
        best = i;
      }
    });
    if (best >= 0) out[best] = District.Utilities;
  }
  return out;
}

/** The ground between a district's buildings. */
export function districtGround(d: District, r: Rng): Ground {
  switch (d) {
    case District.OldCore:
      return Ground.Courtyard;
    case District.Detached:
    case District.Terraced:
      return Ground.Garden;
    case District.Industrial:
      return r.nextFloat() < 0.35 ? Ground.Gravel : Ground.Concrete;
    case District.Port:
      return Ground.Concrete;
    case District.Utilities:
      return Ground.Gravel;
    case District.Civic: {
      const u = r.nextFloat();
      return u < 0.55
        ? Ground.Park
        : u < 0.75
          ? Ground.Square
          : u < 0.9
            ? Ground.Sports
            : Ground.Cemetery;
    }
    default:
      return Ground.Garden;
  }
}
