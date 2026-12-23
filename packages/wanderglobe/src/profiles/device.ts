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
    memory: {
      // Multisampled frame targets take about 56 bytes a pixel: a 402 x 874 screen at 3 asks for
      // 177 MB, at 1.5 for 44 MB.
      pixelRatioMax: 1.5,
      terrainSlots: 384,
      terrainPages: 192,
      terrainSamples: 16,
      objectShadowTexels: 1024,
      mapDataMiB: 32,
      mapMeshMiB: 48,
      mapTownTexels: 1024,
    },
  },
});
