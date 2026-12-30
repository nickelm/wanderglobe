/**
 * A world's sightseeing places and stations as the explorer lists them (WP-2.136), from a world
 * opened: the observer's stations (the wonders' and the roads'), the highest summit and the
 * layered rock's landforms near the roads, and the places list over them; then the summit's top
 * and viewpoint and the landforms' viewpoints checked on a few tiles (the global grid misses the
 * kernel's ridges, a road's sidehill and the forest), for the list again. The shell's of WP-2.116,
 * moved as it was.
 */
import { globalMapSampler } from '../world/edits';
import { archSites } from '../world/networks/alignments';
import { nameArches } from '../world/names';
import { namedSummit } from '../world/geography/finalRelief';
import { findLandformSites, landformsOnTiles, summitOnTiles } from '../world/geology/landformSites';
import type { SightTiles } from '../world/geology/landformSites';
import type { TileData } from '../world/gpu/tileSynth';
import type { OpenedWorld } from '../world/open/openWorld';
import { roadStations, wonderStations } from '../render/world/camera/observerStations';
import type { ObserverStation } from '../render/world/camera/observerStations';
import { placeRegistry } from './places';
import type { Place, PlaceWorld } from './places';

/** The streams built between two breaths of the main thread (ms). */
const STREAMS_MS = 5;
/** The search goes on for so long between two breaths (ms), and takes so many tiles at once. */
const SEARCH_MS = 8;
const TILES_AT_ONCE = 8;

/** A world's places now, and once checked on the tiles. */
export interface WorldPlaces {
  /** The observer's stations: the wonders' and the roads'. */
  stations: ObserverStation[];
  /** The places from the global grid. */
  places: Place[];
  /**
   * The places again with the summit and the landforms checked on the tiles, and a line for the
   * console. Nothing is checked before the first call, which a host makes when the places are looked
   * at; an earlier visit's result, stored with the world, is taken up. Every call gives the same.
   */
  onTiles(): Promise<{ places: Place[]; line: string }>;
  /**
   * The places once every footpath and track is laid (WP-2.174b), the fords and footbridges among them
   * (`PATH_KINDS`), numbered as in a world opened with its paths; null where they are listed already.
   */
  onPaths: Promise<Place[]> | null;
}

const rest = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * `turn` is awaited before each lot of tiles: a view says there when the ground it stands on is in.
 * `history` is the key of the history that settled the world, where one did.
 */
export function worldPlaces(
  w: OpenedWorld,
  turn?: () => Promise<void>,
  history?: string,
): WorldPlaces {
  const { params, global, alignments } = w;
  const gw = w.graphWorld;
  const stations = wonderStations(
    gw.graph.features,
    gw.graph.wonders,
    params.radius,
    globalMapSampler(global.height, global.n),
    new Map(w.wonders.map((s) => [s.feature, s.dir])),
  );
  if (alignments) stations.push(...roadStations(alignments, params.radius));
  // The highest summit (WP-2.85), the highest named peak on the final world (WP-2.87), and
  // the layered rock's landforms near the roads, from the geology record and the global grid;
  // the summit's viewpoint and the landforms' from a few tiles once they are read.
  const sights0 = performance.now();
  const summit = namedSummit(gw.graph, global.height, global.n, params.radius);
  const landforms = global.geology
    ? findLandformSites({
        radius: params.radius,
        height: global.height,
        n: global.n,
        lakeDepth: global.finish.drainage.lakeDepth,
        basinCell: global.finish.drainage.basinCell,
        forest: global.finish.forest,
        geology: global.geology,
        roads: gw.graph.roads,
      })
    : [];
  console.info(
    `Places: the highest summit and ${landforms.length} landforms in ${(performance.now() - sights0).toFixed(0)} ms`,
  );
  const placeWorld = {
    radius: params.radius,
    seed: params.seed,
    history,
    alignments,
    bridges: alignments
      ? {
          road: gw.graph.bridges,
          arches: nameArches(archSites(alignments), gw.graph, params.seed),
        }
      : null,
    graph: gw.graph,
    heightAt: globalMapSampler(global.height, global.n),
    wonderSites: new Map(w.wonders.map((s) => [s.feature, s.dir])),
    summit,
    landforms,
  };
  // A few milliseconds of streams at a time, and the tiles only then, a few at once: a site's
  // together took a frame of hundreds.
  const synth: SightTiles = {
    generate: async (keys) => {
      const out: TileData[] = [];
      for (let at = 0; at < keys.length; at += TILES_AT_ONCE) {
        const some = keys.slice(at, at + TILES_AT_ONCE);
        await turn?.();
        for (const k of some)
          while (!w.synth.prepare(k, performance.now() + STREAMS_MS)) await rest();
        await turn?.();
        out.push(...(await w.synth.generate(some)));
      }
      since = performance.now();
      return out;
    },
    breathe: async () => {
      if (performance.now() - since < SEARCH_MS) return;
      await rest();
      since = performance.now();
    },
  };
  let since = 0;
  let checked: Partial<PlaceWorld> = {};
  let whole = alignments;
  /** The list as far as it is known now. */
  const listed = () => placeRegistry({ ...placeWorld, ...checked, alignments: whole });
  const check = async () => {
    // An earlier visit's, where the world is stored (WP-2.175).
    const kept = await w.sights?.load().catch(() => null);
    const t0 = performance.now();
    const s = kept ? kept.summit : summit && (await summitOnTiles(synth, summit, params.radius));
    const seen = kept ? kept.landforms : await landformsOnTiles(synth, landforms, params.radius);
    checked = { summit: s, landforms: seen };
    if (!kept)
      void w.sights
        ?.save({ summit: s, landforms: seen })
        .catch((err: unknown) => console.warn('Could not cache the places', err));
    const how = kept
      ? 'as an earlier visit checked them'
      : `checked on the tiles in ${(performance.now() - t0).toFixed(0)} ms`;
    return {
      places: listed(),
      line: `Places: the summit and ${seen.length} of ${landforms.length} landforms ${how}`,
    };
  };
  let checking: ReturnType<typeof check> | null = null;
  const onTiles = () => (checking ??= check());
  const later = w.paths && !w.paths.isWhole ? w.paths : null;
  const onPaths =
    later &&
    (async () => {
      whole = await later.whole;
      return listed();
    })();
  return { stations, places: placeRegistry(placeWorld), onTiles, onPaths };
}
