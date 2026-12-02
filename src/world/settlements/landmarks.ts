/**
 * Landmark and place names: temples, halls, keeps, towers, arenas, monuments, wells,
 * markets, windmills, kilns and cranes, named in the settlement's naming flavor
 * (worldgen/names). Draws from the stream it is given, rng(seed,
 * "settlements/landmarks").fork(key) in the plan.
 */
import type { Rng } from '../../core/rng';
import { Toponymy } from '../names/toponymy';
import { LandmarkKind, PlaceKind, Style } from './types';

export function landmarkName(
  kind: LandmarkKind,
  settlement: string,
  flavor: number,
  style: Style,
  r: Rng,
): string {
  const t = new Toponymy(r);
  switch (kind) {
    case LandmarkKind.GreatTemple:
      return `the Great Temple of ${t.proper(flavor, 2)}`;
    case LandmarkKind.Temple:
      return style === Style.Arid
        ? `the ${t.proper(flavor)} Shrine`
        : `Temple of ${t.proper(flavor, 2)}`;
    case LandmarkKind.Hall:
      return `${settlement} Hall`;
    case LandmarkKind.Keep:
      return `${t.proper(flavor)} Keep`;
    case LandmarkKind.Tower:
      return `the ${t.proper(flavor)} Tower`;
    case LandmarkKind.Arena:
      return `the ${t.proper(flavor, 2)} Arena`;
    case LandmarkKind.Monument:
      return `the ${t.proper(flavor, 2)} Stone`;
    case LandmarkKind.Well:
      return `${settlement} Well`;
    case LandmarkKind.Market:
      return `${settlement} Market`;
    case LandmarkKind.Windmill:
      return `${t.proper(flavor)} Mill`;
    case LandmarkKind.Kiln:
      return `${t.proper(flavor)} Kiln`;
    case LandmarkKind.Crane:
      return `${settlement} Quay Crane`;
  }
}

/** A place's name: the settlement's, or a fresh one in its flavor. */
export function placeName(kind: PlaceKind, settlement: string, flavor: number, r: Rng): string {
  const t = new Toponymy(r);
  switch (kind) {
    case PlaceKind.Mill:
      return `${t.proper(flavor)} Mill`;
    case PlaceKind.Forge:
      return `${t.proper(flavor)} Forge`;
    case PlaceKind.Kiln:
      return `${settlement} Kilns`;
    case PlaceKind.Quarry:
      return `${t.proper(flavor)} Quarry`;
    case PlaceKind.Market:
      return `${settlement} Market`;
    case PlaceKind.Warehouse:
      return `${settlement} Warehouses`;
    case PlaceKind.Port:
      return `${settlement} Harbor`;
    case PlaceKind.Bridge:
      return `${settlement} Bridge`;
  }
}
