/**
 * Where a hero stands in a world that may have been made anew since (WP-3.37, P-097): in the same world
 * where it stood; else by the settlement it was near, if the new world has one of that name; else in the
 * village where its realm begins.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Near, PlacePart, Realm } from './record';

/** What of a world's settlements this needs. */
export interface Towns {
  names: readonly string[];
  /** Unit directions, xyz interleaved. */
  points: ArrayLike<number>;
}

/** Nearer than this to a settlement's middle (m) one is said to be at it. */
const AT = 3000;

export function nearest(towns: Towns, at: Readonly<Vec3d>, radius: number): Near | null {
  const k = nearestOf(towns, at);
  if (k < 0) return null;
  return {
    name: towns.names[k],
    off: Math.round(townAt(towns, k).distanceTo(at) * radius),
  };
}

/** The settlement nearest to a place, null in a world without any. */
export function townNear(towns: Towns, at: Readonly<Vec3d>): { name: string; dir: Vec3d } | null {
  const k = nearestOf(towns, at);
  return k < 0 ? null : { name: towns.names[k], dir: townAt(towns, k) };
}

/** The names of the `n` settlements nearest to a place. */
export const townsNear = (towns: Towns, at: Readonly<Vec3d>, n: number): string[] =>
  towns.names
    .map((name, k) => ({ name, away: townAt(towns, k).distanceTo(at) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, n)
    .map((t) => t.name);

const townAt = ({ points: p }: Towns, k: number) => new Vec3d(p[3 * k], p[3 * k + 1], p[3 * k + 2]);

function nearestOf({ names, points: p }: Towns, at: Readonly<Vec3d>): number {
  let best = -Infinity;
  let found = -1;
  for (let k = 0; k < names.length; k++) {
    const c = p[3 * k] * at.x + p[3 * k + 1] * at.y + p[3 * k + 2] * at.z;
    if (c > best) {
      best = c;
      found = k;
    }
  }
  return found;
}

export interface Start {
  realm: Realm;
  /** The village's middle, a unit direction, and its name. */
  dir: Readonly<Vec3d>;
  village: string;
}

export interface Woken {
  dir: Vec3d;
  village: string;
  /** What the player is told. */
  say: string;
}

/**
 * Where the hero wakes in a world made anew. `starts` are the villages its realms begin in, null while
 * they are not laid out: null is then the answer if the name is not there, and the caller asks again.
 */
export function wakesAt(
  place: PlacePart,
  realm: Realm | undefined,
  towns: Towns,
  starts: readonly Start[] | null,
): Woken | null {
  const was = place.near?.name;
  const k = was ? towns.names.indexOf(was) : -1;
  if (k >= 0)
    return {
      dir: townAt(towns, k),
      village: was!,
      say: `The world has changed since you were here. You wake in ${was}.`,
    };
  if (!starts) return null;
  const start = starts.find((s) => s.realm === realm) ?? starts[0];
  if (start)
    return {
      dir: new Vec3d(start.dir.x, start.dir.y, start.dir.z),
      village: start.village,
      say: `The world has changed${was ? `, and ${was} with it` : ''}. You wake in ${start.village}.`,
    };
  // A world without realms: whatever lies nearest to where the hero stood.
  const near = nearestOf(towns, new Vec3d(...place.position).normalize());
  return near < 0
    ? null
    : {
        dir: townAt(towns, near),
        village: towns.names[near],
        say: `The world has changed. You wake in ${towns.names[near]}.`,
      };
}

/** Nearer than this one stands in the village (m). */
const IN = 500;

/** A heading for a place: the village's name where one is in it, else how it lies to the nearest. */
export function placeTitle(near: Near | undefined): string {
  if (near && near.off < IN) return near.name;
  const words = near && near.off < AT ? `near ${near.name}` : placeWords({ near });
  return words[0].toUpperCase() + words.slice(1);
}

/** The hero's place in words, for the list. */
export const placeWords = ({ near }: Pick<PlacePart, 'near'>): string =>
  !near
    ? 'far from any village'
    : near.off < AT
      ? `in or near ${near.name}`
      : `${Math.round(near.off / 1000)} km from ${near.name}`;
