/**
 * A world opened (`openWorld`, `/world`) shown in the view and the map (WP-2.136): the roads'
 * scene and the banks' exposure, the terrain, the shadows' heights, the weather's ground, the
 * settlements, the tunnels and bridges, the map's terrain, valley floors and zones, and the
 * final relief on both globes; and the one height function over the edits. The shell's scene
 * wiring of WP-2.116, moved as it was and in its order; `Engine.openWorld` calls it.
 */
import type { WorldMapScene } from './map/mapScene';
import type { WorldScene } from './world/worldScene';
import { Vec3d } from '../core/vec3d';
import { builtUpRadius } from '../world/graph/urban';
import { InfraScene } from './world/infra/infraScene';
import { roomForPaths } from './world/infra/pathTables';
import { hamletRecords, recordsOf } from './world/city/cityLayer';
import { farmlandOf } from './world/terrain/furlongTable';
import { makeZoneShift } from './common/zoneLook';
import { globalMapSampler, HeightService } from '../world/edits';
import { roadExposure } from '../world/edits/exposure';
import { archSites } from '../world/networks/alignments';
import { seamHoles, tunnelRecords } from '../world/networks/tunnels';
import { fineReliefOf } from '../world/fineRelief';
import { nameArches } from '../world/names';
import { earthenSettlements } from '../world/settlements/fromGraph';
import { keptShore } from '../world/settlements/storedShore';
import { CITY_POPULATION } from '../world/settlements/tiers';
import { forestAt } from '../world/settlements/treeless';
import { meanGround } from '../world/weather/climate';
import { WaterIndex } from '../world/water/waterIndex';
import type { WeatherGrid } from '../world/weather/grid';
import type { World } from '../world/pipeline';
import type { OpenedWorld } from '../world/open/openWorld';

/** What showing a world made: the roads' scene and the one height function. */
export interface ShownWorld {
  infra: InfraScene;
  heights: HeightService;
}

/**
 * Shows `w` in `view` and `map`; the weather's grid takes the world's mean ground. `onPart` is told
 * each part as it starts, so a page that dies in one can say which (WP-2.153).
 */
export function showWorld(
  view: WorldScene,
  map: WorldMapScene,
  w: OpenedWorld,
  weatherGrid: WeatherGrid,
  onPart?: (part: string) => void,
): ShownWorld {
  const { params, global, seams, riverIndex, synth, edits } = w;
  // Where the host lays the paths and the tracks, the view and the map open with the roads and take
  // the rest from the layer in parts (`TrailFollower`), in a finished world too.
  const alignments = w.paths?.roads ?? w.alignments;
  const world = w.tectonic;
  const gw = w.graphWorld;
  onPart?.('roads');
  const infra = new InfraScene(
    gw.graph,
    params.radius,
    alignments,
    alignments ? seamHoles(tunnelRecords(alignments), params.radius, seams) : undefined,
    view.cities.earthen ? earthenSettlements(gw.graph, world.maps) : undefined,
  );
  // The banks' exposure from the corridors the edits carve (WP-2.95b, D-589 (c)).
  // The paths the view takes from now on have room behind the record's own (WP-2.174b).
  if (w.paths) infra.pathRoom = roomForPaths(w.paths.length * params.radius);
  if (alignments)
    infra.setExposure(roadExposure(alignments.design.length, edits.corridors, params.radius));
  // The one height function, its residual settled at load (`settle`).
  const heights = new HeightService(params.radius, global.height, global.n, edits);
  onPart?.('terrain');
  view.terrain.setWorld({
    synth,
    seed: params.seed,
    radius: params.radius,
    reliefScale: params.reliefScale,
    rivers: riverIndex,
    infra,
    edits,
    anchorGround: globalMapSampler(global.height, global.n),
    // The shapes of 6 to 50 m by kind of ground (WP-2.145), calm by the tunnels' mouths.
    fineRelief: fineReliefOf({
      seed: params.seed,
      radius: params.radius,
      geology: synth.geology,
      maps: world.maps,
      mapsN: world.info.resolution,
      settlements: gw.graph.settlements,
      tunnels: alignments ? tunnelRecords(alignments) : [],
    }),
    zoneShift: global.finish.zones ? makeZoneShift(global.finish.zones, global.n) : undefined,
    // The settlements' field systems and the open field's furlongs (WP-2.64a).
    farmland: farmlandOf(
      gw.graph,
      world.maps,
      world.info.resolution,
      params.radius,
      params.seed,
      infra,
      riverIndex.segments,
    ),
  });
  view.shadows.setHeights(global.height, global.n);
  view.weather.setGround(meanGround(weatherGrid, globalMapSampler(global.height, global.n)));
  onPart?.('settlements');
  view.setInfrastructure(infra);
  view.cities.setWorld({
    graph: gw.graph,
    radius: params.radius,
    seed: params.seed,
    height: global.height,
    lake: global.finish.drainage.lakeDepth,
    n: global.n,
    freeboard: async (i, keys) =>
      (w.shores && keptShore(w.shores, i, keys)) ?? synth.freeboard(keys, synth.highWater(i)),
    highWater: (i) => synth.highWater(i),
    biomeOf: (i) => world.maps.biome[gw.graph.settlements.cells[i]!] ?? 0,
    moistureOf: (i) => world.maps.moisture[gw.graph.settlements.cells[i]!] ?? 1,
    forestOf: (i) => forestAt(global, gw.graph, i),
    rivers: riverIndex.segments,
    ...(riverIndex instanceof WaterIndex
      ? { brooks: (c, reach) => riverIndex.source.brooks(c, reach, params.radius) }
      : {}),
    recordOf: recordsOf(infra.sites, hamletRecords(infra)),
    roads: infra.roadLines,
  });
  let urbanFlushed = 0;
  view.cities.onPlan = (i, plan) => {
    map.relief.urban.applyPlan(i, plan, params.radius);
    if (performance.now() - urbanFlushed > 3000) {
      urbanFlushed = performance.now();
      map.relief.urban.flush();
    } else setTimeout(() => map.relief.urban.flush(), 3100);
  };
  view.cities.prefetch(
    [...gw.graph.settlements.population.keys()].filter(
      (i) => gw.graph.settlements.population[i]! >= CITY_POPULATION,
    ),
  );
  onPart?.('bridges');
  view.tunnels.setAlignments(alignments, params.seed, seams);
  view.bridges.setAlignments(alignments, {
    road: gw.graph.bridges,
    arches: alignments ? nameArches(archSites(alignments), gw.graph, params.seed) : [],
  });
  const towns = gw.graph.settlements;
  view.sites.setTowns(
    Array.from(towns.population, (people, i) => ({
      dir: new Vec3d(towns.points[3 * i]!, towns.points[3 * i + 1]!, towns.points[3 * i + 2]!),
      radius: builtUpRadius(people),
    })),
  );
  view.terrainReady = true;
  onPart?.('map relief');
  view.climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  map.setValleyFloor(global.finish.display.valleyFloor ?? null);
  map.setZones(global.finish.zones?.records ?? null);
  map.setTerrainWorld({
    synth,
    seed: params.seed,
    radius: params.radius,
    reliefScale: params.reliefScale,
    biome: global.finish.biome,
    biomeResolution: global.n,
    height: global.height,
    rivers: riverIndex,
  });
  onPart?.('map lines');
  const d = global.finish.display;
  let maxHeight = -Infinity;
  for (const h of d.height) maxHeight = Math.max(maxHeight, h);
  const display: World = {
    maps: {
      ...world.maps,
      height: d.height,
      biome: d.biome,
      discharge: d.discharge,
      lakeDepth: d.lakeDepth,
    },
    info: { ...world.info, maxHeight },
  };
  view.globe.setWorld(display);
  map.setWorld(display);
  map.setGraph(gw.graph);
  // The roads' record: the paths' own lines on the map (WP-2.6 part E) come with the follower
  // (`TrailFollower`) unless they are in it.
  map.setAlignments(alignments);
  return { infra, heights };
}
