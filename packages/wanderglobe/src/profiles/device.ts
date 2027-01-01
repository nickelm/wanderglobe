/**
 * The device profile (WP-2.153, D-958): the ground profile on a phone or a tablet, whose browser
 * ends a page that asks for much memory. It draws the same world with smaller pools and targets;
 * the ranges of the ground's layers stay the ground profile's.
 */
import { GROUND_PROFILE } from './ground';
import { defineProfile } from './profile';

export const DEVICE_PROFILE = defineProfile(GROUND_PROFILE, 'device', {
  budgets: {
    tileMemoryMiB: 240,
    // The passes read the depth a dozen times a pixel.
    occlusionRange: 0,
    memory: {
      // Multisampled frame targets take about 56 bytes a pixel: a 402 x 874 screen at 3 asks for
      // 177 MB, at 1.5 for 44 MB.
      pixelRatioMax: 1.5,
      // A walker's cut has about 40 tiles a level whatever the error allowed, 420 to 520 in all
      // (tests/deviceBudget.test.ts): fewer slots than that leave it unfinished.
      terrainSlots: 560,
      terrainYields: true,
      terrainPages: 192,
      terrainSamples: 16,
      objectShadowTexels: 1024,
      earthTexels: 256,
      mapDataMiB: 32,
      mapMeshMiB: 48,
      mapTownTexels: 1024,
      // The one GPU's tile synthesis sets the roads' pace, not the workers (D-085).
      buildWorkers: 2,
      // Five cities at once took the page past its limit as a world opened (2026-12-26).
      mapCitiesAhead: false,
      plannerRest: 2,
      // The walk keeps the phone's cores and memory (P-058).
      trailWorkers: 0,
      // The browser ends a page that compiles many pipelines at once.
      pipelinesBeside: false,
      grownTrees: false,
    },
  },
  layers: {
    // A phone's pixels go to the ground itself.
    flowers: { enabled: false },
    // Three quarters of the range, simpler ferns sooner, half the building (WP-2.231a).
    forestFloor: { range: [0, 240], share: 0.5, bands: { simple: 12 } },
  },
});
