/**
 * The review places (D-643): the sites a package's handover asks Niklas to look at, as places
 * of the Places list (`places.ts`, kind `review`), so he jumps to them in the world he has open
 * instead of reloading it from a URL. The entries live in `src/data/reviewPlaces.json`, one per
 * site: the world's seed, the package, the date, a short name, a line saying what to look at,
 * and the pose in one of three forms:
 *
 * - `eye`: the eye `height` m over the drawn ground at `lat`, `lon` (degrees), facing `heading`
 *   (degrees clockwise from north) and `pitch` (degrees, negative down): the free camera stands
 *   there with collision on, so it keeps its height over the ground the edits draw;
 * - `cam`: the free camera's `cam=` (`lat,lon,altitude,heading,pitch,fov`, degrees and meters
 *   above the sea; P in the free camera copies it): the eye exactly there, collision off (a
 *   cutting or a bore, where the terrain mesh's coarse ground stands over the eye);
 * - `place`: another place of the list as `?goto=` names it (`tunnel:46`): its pose, under the
 *   review's name and line.
 *
 * `trail` names the peak whose trail an entry shows (WP-2.124a): trails are laid on demand, so the
 * jump waits for that one.
 *
 * `town` names what an entry shows in a grown settlement (`townStops.ts`): its own pose brings the
 * camera near, and the settlement's plan, once made, says where the door or the street is.
 *
 * `settled` says which towns the world has where the entry holds: absent, the engine's own; `given`,
 * those a game's history gave it (P-059); `any`, either, since the entry shows the land alone. The
 * list leaves out what belongs to the other world, and `reviewsElsewhere` counts it.
 *
 * `history` goes with `given`: the key of the history the entry was written for (`nornir-10`, as the
 * world is opened with it). A newer history moves the towns and renames them, so an entry of an older
 * one, or of none it names, stays in the list and says that it is out of date (`reviewIsStale`).
 *
 * An entry may also set the world's clock (`clock`: a day and a local hour), for a sight that
 * needs its hour: a coast at low tide.
 *
 * Only the entries of the world's seed are listed, newest package first (by date, then by the
 * package's id, then in file order). `appendReviewPlace` adds or replaces an entry (by seed,
 * package and name); the render preview writes one per view with `REVIEW=<package>`
 * (tools/render.preview.ts), from the eye the frame was drawn from. Pure: no three.js.
 *
 * A package's entries go when it is signed off (Niklas, 2026-12-31: "We should get rid of some review
 * places"), so that the list holds what is still to be looked at; git keeps the old ones.
 */
import { withLocalTime } from '../core/calendar';
import type { OrbitParams, WorldCalendar } from '../core/calendar';
import { normalizeSeed } from '../core/rng';
import type { WorldSeed } from '../core/rng';
import { DEG, HOUR } from '../core/units';
import type { Radians, WorldTime } from '../core/units';
import { Vec3d } from '../core/vec3d';
import { latLonToDirection } from '../core/coords';
import { TOWN_SIGHTS } from './townStops';
import type { TownSight } from './townStops';

/** An eye over the drawn ground (degrees, m). */
export interface ReviewEye {
  lat: number;
  lon: number;
  height: number;
  heading: number;
  pitch: number;
}

/**
 * When a place is seen: whole days since the world's first (the render preview's `DAY`) and the
 * local hour. A day of the calendar would not do, because the moon stands elsewhere each year.
 */
export interface PlaceClock {
  day: number;
  hour: number;
}

export interface ReviewEntry {
  /** The world's seed, as the URL's `seed=` gives it. */
  seed: string;
  /** The package whose handover names it (`WP-2.98a`). */
  package: string;
  /** The handover's date (YYYY-MM-DD). */
  date: string;
  /** A short name: what stands there. */
  name: string;
  /** What to look at. */
  look: string;
  eye?: ReviewEye;
  /** The free camera's `cam=`: lat,lon,altitude,heading,pitch,fov (degrees, m above the sea). */
  cam?: string;
  /** Another place, as `?goto=` names it. */
  place?: string;
  /** The peak whose trail it shows, by name: the trail is laid before the player arrives (WP-2.124a). */
  trail?: string;
  /** What it shows in a grown settlement, found in the plan once the player is there. */
  town?: TownSight;
  /** The towns it needs: the engine's own (absent), those a history gave (`given`) or `any`. */
  settled?: 'given' | 'any';
  /** With `given`: the key of the history whose towns it shows (`nornir-10`). */
  history?: string;
  /** The time the jump sets; without it the clock stays. */
  clock?: PlaceClock;
  /** The render preview's view it frames, where one does. */
  view?: string;
}

export interface ReviewFile {
  description?: string;
  places: ReviewEntry[];
}

/** A review entry's pose as the Places list frames it, or null for a `place` entry. */
export interface ReviewPose {
  spot: Vec3d;
  heading: number;
  pitch: number;
  height: number;
  altitude?: number;
}

/** Whether two seeds name the same world (12345 and "12345" do). */
export function sameSeed(a: WorldSeed, b: WorldSeed): boolean {
  try {
    return normalizeSeed(a) === normalizeSeed(b);
  } catch {
    return false;
  }
}

/** The package ids compared as version numbers: WP-2.101a after WP-2.98b after WP-2.98a. */
export function comparePackages(a: string, b: string): number {
  const parts = (s: string) => s.match(/\d+|[a-z]+/gi) ?? [];
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = Number(x);
    const ny = Number(y);
    const c = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : x < y ? -1 : x > y ? 1 : 0;
    if (c !== 0) return c;
  }
  return 0;
}

/** Whether an entry holds in a world with the engine's towns, or with those a history gave it. */
const holdsIn = (e: ReviewEntry, given: boolean): boolean =>
  e.settled === 'any' || (e.settled === 'given') === given;

/**
 * Whether an entry shows the towns of another history than the world's, or does not say of which:
 * its pose may then stand in an empty field. Nothing is said where the world's history is not known.
 */
export const reviewIsStale = (e: ReviewEntry, history: string | undefined): boolean =>
  e.settled === 'given' && history !== undefined && e.history !== history;

/** What the list says of an entry: what to look at, after a warning where it is out of date. */
export const reviewLine = (e: ReviewEntry, history: string | undefined): string =>
  reviewIsStale(e, history)
    ? `Out of date: the towns have moved since this was written. ${e.look}`
    : e.look;

/** How many of a seed's entries need the other world: its own towns, or the ones a history gives. */
export const reviewsElsewhere = (file: ReviewFile, seed: WorldSeed, given: boolean): number =>
  file.places.filter((e) => sameSeed(e.seed, seed) && !holdsIn(e, given)).length;

/**
 * The entries of one world, newest package first (date, then package id, then file order); `given`
 * where a history settled it.
 */
export function reviewEntriesFor(
  file: ReviewFile,
  seed: WorldSeed | undefined,
  given = false,
): ReviewEntry[] {
  if (seed === undefined) return [];
  return file.places
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => sameSeed(e.seed, seed) && holdsIn(e, given))
    .sort(
      (a, b) =>
        b.e.date.localeCompare(a.e.date) || comparePackages(b.e.package, a.e.package) || a.i - b.i,
    )
    .map(({ e }) => e);
}

/** The list's label of an entry: `Review: WP-2.98a — rope bridge landing on a stone pier`. */
export function reviewLabel(e: ReviewEntry): string {
  return `Review: ${e.package} — ${e.name}`;
}

/** Parses `cam=` (six numbers), or null. */
function parseCamText(text: string): number[] | null {
  const v = text.split(',').map(Number);
  return v.length === 6 && v.every((x) => Number.isFinite(x)) ? v : null;
}

/** An entry's own pose (`eye` or `cam`), or null for one that names another place. */
export function reviewPose(e: ReviewEntry): ReviewPose | null {
  if (e.eye) {
    return {
      spot: latLonToDirection(e.eye.lat * DEG, e.eye.lon * DEG),
      heading: e.eye.heading * DEG,
      pitch: e.eye.pitch * DEG,
      height: e.eye.height,
    };
  }
  if (e.cam) {
    const v = parseCamText(e.cam);
    if (!v) return null;
    return {
      spot: latLonToDirection(v[0]! * DEG, v[1]! * DEG),
      heading: v[3]! * DEG,
      pitch: v[4]! * DEG,
      height: 2,
      altitude: v[2]!,
    };
  }
  return null;
}

/** The world's time at a place's clock (the next day's where day 0 starts after that hour). */
export function clockTime(
  clock: Readonly<PlaceClock>,
  lon: Radians,
  orbit: OrbitParams,
  cal: WorldCalendar,
): WorldTime {
  const t = withLocalTime(clock.day * orbit.solarDay, lon, clock.hour * HOUR, orbit, cal);
  return t < 0 ? t + orbit.solarDay : t;
}

/** What is wrong with an entry ('' for nothing): the test holds the file to it. */
export function reviewEntryProblem(e: ReviewEntry): string {
  if (!e.seed || !/^WP-\d+\.\d+[a-z]?$/.test(e.package)) return 'a seed and a package id';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return 'a date as YYYY-MM-DD';
  if (!e.name.trim() || !e.look.trim()) return 'a name and a line to look at';
  const forms = [e.eye, e.cam, e.place].filter((x) => x !== undefined).length;
  if (forms !== 1) return 'exactly one of eye, cam and place';
  if (e.cam && !parseCamText(e.cam)) return 'cam as six numbers';
  if (
    e.eye &&
    ![e.eye.lat, e.eye.lon, e.eye.height, e.eye.heading, e.eye.pitch].every(Number.isFinite)
  )
    return 'eye as five numbers';
  if (e.place !== undefined && !/^[a-z ]+(:\d+)?$/i.test(e.place)) return 'place as kind:n';
  if (e.town !== undefined && (e.place !== undefined || !TOWN_SIGHTS.includes(e.town)))
    return `town as one of ${TOWN_SIGHTS.join(', ')}, with a pose`;
  if (e.settled !== undefined && e.settled !== 'given' && e.settled !== 'any')
    return 'settled as given or any';
  if (e.history !== undefined && (e.settled !== 'given' || !/^[a-z]+-\d+$/.test(e.history)))
    return 'history as a key (nornir-10), with settled as given';
  if (e.clock && !(e.clock.day >= 0 && e.clock.hour >= 0 && e.clock.hour < 24))
    return 'clock as a day from 0 and an hour of 24';
  return '';
}

/**
 * The file with `entry` added, or put in place of the entry of the same seed, package and name
 * (the tools' helper: the render preview's `REVIEW=`). Returns a new file.
 */
export function appendReviewPlace(file: ReviewFile, entry: ReviewEntry): ReviewFile {
  const same = (e: ReviewEntry) =>
    sameSeed(e.seed, entry.seed) && e.package === entry.package && e.name === entry.name;
  const places = file.places.slice();
  const at = places.findIndex(same);
  if (at >= 0) places[at] = entry;
  else places.push(entry);
  return { ...file, places };
}

/** An eye entry's pose from a view: a direction, heading and pitch (rad), meters over the ground. */
export function eyeOf(
  spot: Readonly<Vec3d>,
  heading: number,
  pitch: number,
  height: number,
): ReviewEye {
  const d = spot.clone().normalize();
  const round = (x: number, k: number) => Math.round(x * 10 ** k) / 10 ** k;
  let h = heading / DEG;
  h = ((h % 360) + 360) % 360;
  return {
    lat: round(Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG, 6),
    lon: round(Math.atan2(d.x, d.z) / DEG, 6),
    height: round(height, 2),
    heading: round(h, 2),
    pitch: round(pitch / DEG, 2),
  };
}

/** A `cam=` text from a pose (rad, m above the sea), as the free camera writes it. */
export function camOf(
  lat: number,
  lon: number,
  altitude: number,
  heading: number,
  pitch: number,
  fov: number,
): string {
  return [
    (lat / DEG).toFixed(6),
    (lon / DEG).toFixed(6),
    altitude.toFixed(2),
    (heading / DEG).toFixed(2),
    (pitch / DEG).toFixed(2),
    (fov / DEG).toFixed(1),
  ].join(',');
}
