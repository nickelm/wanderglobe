/**
 * The summit and the landforms as they were checked on the tiles (`summitOnTiles`,
 * `landformsOnTiles`), kept with their world (WP-2.175), so that a stored world does not read those
 * tiles again. Plain data: a direction is stored as its three numbers.
 */
import { Vec3d } from '../../core/vec3d';
import type { LandformSite, Summit } from './landformSites';

/** Bump whenever the sites, their checks or their tuning change. */
export const SIGHTS_VERSION = 1;

export interface CheckedSights {
  summit: Summit | null;
  landforms: LandformSite[];
}

/** Where the checked sights of an opened world are kept (`OpenedWorld.sights`). */
export interface SightShelf {
  load(): Promise<CheckedSights | null>;
  save(sights: CheckedSights): Promise<void>;
}

/** The record beside a world. */
export interface StoredSights {
  key: string;
  world: string;
  sights: unknown;
}

const DIRECTION = 'xyz';

export function packSights(v: unknown): unknown {
  if (v instanceof Vec3d) return { [DIRECTION]: [v.x, v.y, v.z] };
  if (Array.isArray(v)) return v.map(packSights);
  if (typeof v !== 'object' || v === null) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, packSights(x)]));
}

function unpack(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unpack);
  if (typeof v !== 'object' || v === null) return v;
  const d = (v as Record<string, unknown>)[DIRECTION];
  if (Array.isArray(d)) return new Vec3d(...(d as [number, number, number]));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
}

export const unpackSights = (v: unknown): CheckedSights => unpack(v) as CheckedSights;
