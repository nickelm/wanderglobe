/**
 * Buildings: one per parcel from district and style
 * rules, turned to the parcel's frontage, inset by the district's setbacks and checked
 * to stand inside the parcel. Draws from rng(seed, "settlements/buildings").fork(key),
 * parcel by parcel.
 */
import * as exact from '../../core/exact';
import type { Rng } from '../../core/rng';
import { boxCorners, pointInPoly } from './geom';
import type { Poly } from './geom';
import type { StylePalette } from './styles';
import { BuildingKind, District, Extra, Roof, Style } from './types';
import type { Building } from './types';

export const FLOOR_HEIGHT = 3;

/** Parcel rules per district: target area (m²), least frontage (m), setbacks and depth (m). */
export interface DistrictRule {
  parcelArea: number;
  frontage: number;
  front: number;
  side: number;
  depth: [number, number];
  floors: [number, number];
  kind: BuildingKind;
}

export const DISTRICT_RULES: Readonly<Record<number, DistrictRule>> = {
  [District.OldCore]: {
    parcelArea: 240,
    frontage: 6,
    front: 0.5,
    side: 0.3,
    depth: [10, 16],
    floors: [2, 4],
    kind: BuildingKind.Perimeter,
  },
  [District.Terraced]: {
    parcelArea: 170,
    frontage: 5,
    front: 3,
    side: 0.2,
    depth: [9, 11],
    floors: [2, 3],
    kind: BuildingKind.Terrace,
  },
  [District.Detached]: {
    parcelArea: 750,
    frontage: 12,
    front: 6,
    side: 3,
    depth: [8, 12],
    floors: [1, 2],
    kind: BuildingKind.House,
  },
  [District.Crafts]: {
    parcelArea: 1400,
    frontage: 16,
    front: 3,
    side: 3,
    depth: [10, 16],
    floors: [1, 2],
    kind: BuildingKind.Workshop,
  },
  [District.Waterfront]: {
    parcelArea: 1600,
    frontage: 16,
    front: 4,
    side: 2,
    depth: [12, 20],
    floors: [2, 3],
    kind: BuildingKind.Warehouse,
  },
  [District.Civic]: {
    parcelArea: 1e9,
    frontage: 10,
    front: 10,
    side: 10,
    depth: [10, 20],
    floors: [1, 2],
    kind: BuildingKind.Civic,
  },
};

/** Parcel size by style: Nordic and Tropical plots are generous, Mediterranean and Arid ones tight. */
export const STYLE_PARCEL: readonly number[] = [1, 0.7, 1.5, 0.6, 1.2];

function pickRoof(u: number, weights: readonly [Roof, number][]): Roof {
  for (const [roof, w] of weights) {
    if (u < w) return roof;
    u -= w;
  }
  return weights[weights.length - 1]![0];
}

/** True if every corner of the box lies inside the polygon. */
export function boxInside(
  p: Poly,
  x: number,
  y: number,
  angle: number,
  hl: number,
  hw: number,
): boolean {
  const c = boxCorners(x, y, angle, hl, hw);
  for (let i = 0; i < 4; i++) if (!pointInPoly(c[i * 2]!, c[i * 2 + 1]!, p)) return false;
  return true;
}

/**
 * The building on a parcel, or null if none fits. `share` is the distance from the
 * center as a share of the extent, for heights.
 */
export function parcelBuilding(
  polygon: Poly,
  frontage: [number, number, number, number],
  district: District,
  style: Style,
  palette: StylePalette,
  share: number,
  r: Rng,
): Omit<Building, 'parcel' | 'block' | 'landmark'> | null {
  const rule = DISTRICT_RULES[district]!;
  const [ax, ay, bx, by] = frontage;
  const fl = exact.hypot(bx - ax, by - ay);
  if (fl < 1e-6) return null;
  const ux = (bx - ax) / fl;
  const uy = (by - ay) / fl;
  // Inward normal of a counterclockwise polygon's edge.
  const nx = -uy;
  const ny = ux;
  let u0 = Infinity;
  let u1 = -Infinity;
  let n1 = 0;
  for (let i = 0; i < polygon.length; i += 2) {
    const dx = polygon[i]! - ax;
    const dy = polygon[i + 1]! - ay;
    const u = dx * ux + dy * uy;
    const n = dx * nx + dy * ny;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    n1 = Math.max(n1, n);
  }
  const depthWant = rule.depth[0] + r.nextFloat() * (rule.depth[1] - rule.depth[0]);
  const front = rule.front * (0.8 + 0.4 * r.nextFloat());
  const depth = Math.min(depthWant, n1 - front - 1.5);
  let length = u1 - u0 - 2 * rule.side;
  if (rule.kind === BuildingKind.House) length = Math.min(length, 8 + r.nextFloat() * 6);
  if (rule.kind === BuildingKind.Workshop || rule.kind === BuildingKind.Warehouse)
    length = Math.min(length * 0.9, 18 + r.nextFloat() * 14);
  const along = (u0 + u1) / 2 + (rule.kind === BuildingKind.House ? (r.nextFloat() - 0.5) * 3 : 0);
  const floorsU = r.nextFloat();
  const roofU = r.nextFloat();
  const extraU = r.nextFloat();
  const colorU = r.nextFloat();
  if (depth < 5 || length < 5) return null;
  let hl = length / 2;
  let hw = depth / 2;
  const angle = exact.atan2(uy, ux);
  let cx = ax + ux * along + nx * (front + hw);
  let cy = ay + uy * along + ny * (front + hw);
  let fits = false;
  for (let tries = 0; tries < 5 && !fits; tries++) {
    fits = boxInside(polygon, cx, cy, angle, hl, hw);
    if (!fits) {
      hl *= 0.85;
      hw *= 0.85;
      cx = ax + ux * along + nx * (front + hw);
      cy = ay + uy * along + ny * (front + hw);
      if (hl < 2.5 || hw < 2.5) break;
    }
  }
  if (!fits) return null;
  // Floors: taller toward the center for perimeter blocks.
  let floors = rule.floors[0] + Math.floor(floorsU * (rule.floors[1] - rule.floors[0] + 1));
  if (rule.kind === BuildingKind.House) {
    floors =
      palette.houseFloors[0] +
      Math.floor(floorsU * (palette.houseFloors[1] - palette.houseFloors[0] + 1));
  }
  if (rule.kind === BuildingKind.Perimeter && share < 0.15) floors += 1;
  if (style === Style.Nordic && rule.kind === BuildingKind.Perimeter)
    floors = Math.max(2, floors - 2);
  // Workshops and warehouses: timber and stone halls under pitched roofs, taller floors.
  const works = rule.kind === BuildingKind.Workshop || rule.kind === BuildingKind.Warehouse;
  const height = works ? floors * 3.6 + 0.5 : floors * FLOOR_HEIGHT + 0.5;
  let roof: Roof;
  if (works)
    roof =
      style === Style.Arid
        ? Roof.Flat
        : roofU < 0.65
          ? Roof.Gable
          : roofU < 0.85
            ? Roof.Hip
            : Roof.Shed;
  else if (rule.kind === BuildingKind.Perimeter)
    roof =
      style === Style.Arid || (style === Style.Mediterranean && roofU < 0.5)
        ? Roof.Flat
        : roofU < 0.5
          ? Roof.Hip
          : Roof.Gable;
  else roof = pickRoof(roofU, palette.houseRoofs);
  const span = Math.min(hw, hl) * 2;
  const roofHeight =
    roof === Roof.Flat ? 0 : roof === Roof.Shed ? span * 0.15 : span * palette.pitch * 0.5;
  let extras = 0;
  // Workshops keep a forge's or an oven's chimney more often than houses.
  if (roof !== Roof.Flat && extraU < (works ? 0.7 : palette.chimneys)) extras |= Extra.Chimney;
  if (rule.kind === BuildingKind.Perimeter && style === Style.Western && extraU > 0.7)
    extras |= Extra.Dormer;
  if (rule.kind === BuildingKind.Perimeter && style === Style.Mediterranean && extraU > 0.5)
    extras |= Extra.Balcony;
  if (roof === Roof.Flat && !works && extraU < 0.2) extras |= Extra.Cistern;
  if (style === Style.Arid && rule.kind === BuildingKind.House) extras |= Extra.Courtyard;
  const walls = palette.walls;
  const roofs = roof === Roof.Flat ? palette.flatRoofs : palette.roofs;
  return {
    kind: rule.kind,
    x: cx,
    y: cy,
    angle,
    halfLength: hl,
    halfWidth: hw,
    height,
    floors,
    roof,
    roofHeight,
    wall: walls[Math.floor(colorU * walls.length) % walls.length]!,
    roofColor: roofs[Math.floor(((colorU * 7.31) % 1) * roofs.length) % roofs.length]!,
    extras,
  };
}
