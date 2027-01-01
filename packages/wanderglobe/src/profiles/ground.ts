/**
 * The ground profile (WP-2.138, D-794): today's engine, its budgets and ranges gathered here from
 * the modules that held them (`DEFAULT_LOD`, `DEFAULT_TILE_MEMORY_MIB`, the render detail's
 * finest level, the build budget, the prefetch, the governor's order, every layer's range). The
 * renderer reads these values and no copy of its own; under this profile the world view draws
 * byte for byte what it drew before the profiles.
 */
import { publishProfile } from './profile';
import type { EngineProfile } from './profile';

export const GROUND_PROFILE: EngineProfile = publishProfile({
  id: 'ground',
  modules: ['ground'],
  budgets: {
    // The observer's lowest eye over the ground (m).
    eyeHeightFloor: 2,
    lod: {
      sseThreshold: 2,
      // 3 m between vertices at R = 500 km (WP-2.14c; 9 before, which `?cdlod=0`'s meshes keep).
      maxLevel: 12,
      reliefPerSpacing: 0.05,
      // The data's error is the worst gap in the node against samples four times finer: about
      // ten times the fixed share at the median node on seed 1983 (WP-2.13a), so a twentieth of
      // it refines the roughest quarter of nodes and leaves the rest at the fixed error (D-144).
      dataErrorScale: 0.05,
      morphRange: 2,
    },
    // 9 by default, 48 m; 12 takes the octaves down to the finest level's 6 m (D-175).
    renderDetailLevel: 9,
    tileMemoryMiB: 600,
    memory: {
      // The screen's own.
      pixelRatioMax: Infinity,
      // 138 MiB (WP-2.40b), or what one binding holds.
      terrainSlots: 744,
      terrainYields: false,
      // A drawn view reads a few dozen; the rest keeps ground lately drawn for the camera's return.
      terrainPages: 512,
      // The tiles under the finest leaves stay; a tile with edits is read once (WP-2.14b).
      terrainSamples: 24,
      objectShadowTexels: 2048,
      earthTexels: 512,
      mapDataMiB: 80,
      mapMeshMiB: 120,
      mapTownTexels: 2048,
      buildWorkers: 8,
      mapCitiesAhead: true,
      plannerRest: Infinity,
      trailWorkers: 1,
      pipelinesBeside: true,
      grownTrees: true,
    },
    // One main-thread budget for every layer's builds (D-094).
    buildBudgetMs: 8,
    terrainShare: 1,
    // At most 1 ms a frame on the G14 (D-1467).
    occlusionRange: 150,
    prefetch: { bubble: 20_000, bubbleLevel: 6, aheadSeconds: 3 },
    governor: ['volumetrics', 'particles'],
  },
  layers: {
    // Clumps to 20 m over shells to 60 m (the `mix` treatment, D-332), under an eye 60 m up.
    grass: { enabled: true, range: [0, 60], ceiling: 60, share: null },
    // The heads; the meadows' color takes over from 14 to 44 m and ends at 3 km (WP-2.160b).
    flowers: { enabled: true, range: [0, 58], share: null },
    // The farthest kind, the large boulders; each kind's own range is its share of it.
    cover: { enabled: true, range: [0, 800], share: 1 },
    // The farthest kind, the great boulders; `simple` is where the ferns give way to their simpler
    // model (WP-2.231a).
    forestFloor: { enabled: true, range: [0, 320], share: 1, bands: { simple: 22 } },
    buildings: { enabled: true, range: [0, 12_000], ceiling: 15_000, share: 1 },
    trees: { enabled: true, range: [0, 200], ceiling: 4000, share: 1 },
    // From where the mesh trees end; the crests' trees beyond, to `crests` (D-279).
    impostors: {
      enabled: true,
      range: [200, 2600],
      ceiling: 4000,
      share: null,
      bands: { crests: 5000 },
    },
    // Absent within 2 km, flattening over the last 3 km of its range.
    canopy: { enabled: true, range: [2000, 12_000], share: null },
    fieldBoundaries: {
      enabled: true,
      range: [0, 1500],
      ceiling: 2500,
      share: 1,
      bands: { near: 450 },
    },
    // Off by default (D-772); built in the field boundaries' lease.
    terraceFaces: { enabled: false, range: [0, 1100], ceiling: 2500, share: null },
    footpaths: { enabled: true, range: [0, Infinity], share: null },
    tunnelInteriors: { enabled: true, range: [0, 2500], ceiling: 6000, share: null },
    settlementDetail: {
      enabled: true,
      range: [0, 12_000],
      ceiling: 15_000,
      share: 1,
      bands: { kit: 600, boxes: 2000 },
    },
    // The roads' paint everywhere; their profile (ruts, verges, setts) fades out over 1.5 to 2 km.
    roads: {
      enabled: true,
      range: [0, Infinity],
      share: null,
      bands: { profileFrom: 1500, profileTo: 2000 },
    },
    bridges: { enabled: true, range: [0, 12_000], ceiling: 15_000, share: null },
    // The stones; the earthworks are laid from 11 km on (`SiteLayer.range`).
    sites: { enabled: true, range: [0, 2500], ceiling: 4000, share: null },
    // The painted ground fades out between 150 and 400 m.
    fineBands: { enabled: true, range: [150, 400], share: null },
    // In the terrain's meshes from level 10 down, which draw to about 600 m (the budgets' lod).
    fineRelief: { enabled: true, range: [0, 600], share: null },
  },
  defaults: { camera: 'chase', eyeHeight: 1.7 },
});
