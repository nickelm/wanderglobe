/**
 * Where the land would bear a great work: the snapshot's necks and dam sites, and the narrow waters
 * a causeway could cross. All of it follows from the snapshot and is read once a land.
 */
import type { Land, Site } from './land';
import { apartKm } from './spots';
import type { Dir } from './spots';
import { STRAIT } from './state';

/** The highest dam a people may plan (m): what the engine's water can hold (P-059). */
export const DAM_MOST = 60;
/** The widest water anyone lays a causeway through (km), from shore to shore. */
export const CAUSEWAY_MOST = 17;
/** How far from a neck's shore its harbors lie at most, and the landing at its mouth (km by sea). */
const HARBORS = 220;
const MOUTH = 26;

/** A neck of land between two waters. */
export interface Neck {
  id: number;
  /** The regions a canal would run through, from the first shore. */
  regions: number[];
  shores: [Dir, Dir];
  /** Meters: over land from shore to shore, and the highest ground on the way. */
  length: number;
  top: number;
  /** The way round by sea (km), −1 where there is none. */
  detour: number;
  /** Coasts off each shore, the nearest first, and how far (km). */
  coasts: [{ region: number; km: number }[], { region: number; km: number }[]];
  /** Those and the coasts one crossing from them, on one side only. */
  waters: [ReadonlySet<number>, ReadonlySet<number>];
  /** The place nearest each shore where a town could stand by the water. */
  mouths: [Site | undefined, Site | undefined];
}

export interface DamSite {
  id: number;
  region: number;
  dir: Dir;
  /** Cubic meters a second. */
  river: number;
  /** The most the slopes bear, at most `DAM_MOST`, and how far the water would then stand (m). */
  height: number;
  water: number;
  above: number[];
  below: number[];
}

/** Narrow water between two lands with no way on foot from one to the other. */
export interface Narrows {
  a: number;
  b: number;
  km: number;
}

export interface WorkSites {
  necks: readonly Neck[];
  dams: readonly DamSite[];
  narrows: readonly Narrows[];
}

const known = new WeakMap<Land, WorkSites>();
export function workSites(land: Land): WorkSites {
  let sites = known.get(land);
  if (!sites) known.set(land, (sites = survey(land)));
  return sites;
}

function survey(land: Land): WorkSites {
  const { necks: n, dams: d, crossings: c, regions, source } = land.s;
  const dirAt = (list: Float32Array, i: number): Dir => [
    list[3 * i],
    list[3 * i + 1],
    list[3 * i + 2],
  ];
  const row = (list: Int16Array, count: number, i: number): number[] => {
    const wide = list.length / count;
    return [...list.subarray(i * wide, (i + 1) * wide)].filter((x) => x >= 0);
  };
  const coasts = (list: Int16Array, far: Float32Array, i: number): Neck['coasts'][0] => {
    const wide = list.length / n.count;
    return Array.from({ length: wide }, (_, k) => ({
      region: list[i * wide + k],
      km: far[i * wide + k] / 1000,
    }))
      .filter((x) => x.region >= 0 && x.km <= HARBORS)
      .sort((x, y) => x.km - y.km || x.region - y.region);
  };

  const necks = Array.from({ length: n.count }, (_, i): Neck => {
    const sides: Neck['coasts'] = [
      coasts(n.fromCoasts, n.fromDistance, i),
      coasts(n.toCoasts, n.toDistance, i),
    ];
    const shores: Neck['shores'] = [dirAt(n.from, i), dirAt(n.to, i)];
    const through = row(n.regions, n.count, i);
    const wide = sides.map((side) => {
      const out = new Set(side.map((x) => x.region));
      for (const { region } of side)
        for (const w of land.naturalWays[region]) if (w.bySea && w.cost < STRAIT) out.add(w.to);
      return out;
    });
    const mouth = (side: 0 | 1): Site | undefined => {
      const near = new Set([...through, ...sides[side].map((x) => x.region)]);
      let best: Site | undefined;
      let least = MOUTH;
      for (const region of near)
        for (const s of land.sitesOf(region, 'above')) {
          const km = s.coast ? apartKm(s.dir, shores[side], source.radius) : Infinity;
          if (km < least) [best, least] = [s, km];
        }
      return best;
    };
    return {
      id: i,
      regions: through,
      shores,
      length: n.length[i],
      top: n.top[i],
      // Nothing goes round in less than a kilometer: that is the mark of no way at all.
      detour: n.detour[i] > 1000 ? n.detour[i] / 1000 : -1,
      coasts: sides,
      waters: [
        new Set([...wide[0]].filter((x) => !wide[1].has(x))),
        new Set([...wide[1]].filter((x) => !wide[0].has(x))),
      ],
      mouths: [mouth(0), mouth(1)],
    };
  });

  const dams = Array.from({ length: d.count }, (_, i): DamSite => {
    const height = Math.min(DAM_MOST, Math.floor(d.height[i]));
    return {
      id: i,
      region: d.region[i],
      dir: dirAt(d.dir, i),
      river: d.river[i],
      height,
      water: d.water[i],
      above: row(d.above, d.count, i),
      below: row(d.below, d.count, i),
    };
  });

  const narrows: Narrows[] = [];
  for (let i = 0; i < c.count; i++) {
    const [a, b, km] = [c.a[i], c.b[i], c.distance[i] / 1000];
    const [la, lb] = [regions.landmass[a], regions.landmass[b]];
    if (km > CAUSEWAY_MOST || (la === lb && la >= 0)) continue;
    if (land.naturalWays[a].some((w) => w.to === b && !w.bySea)) continue;
    narrows.push({ a, b, km });
  }
  return { necks, dams, narrows };
}
