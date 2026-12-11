/**
 * The assembly of the one height function's edits: the aligned road corridors
 * and the tunnel mouths' terraform over the global height map, with the river
 * channels kept last. The renderer and any headless consumer build the same
 * `TerrainEdits` here.
 */
import type { ChannelSource } from './channels';
import type { BoreHoldEdit } from './boreHold';
import type { CorridorEdit } from './corridor';
import type { GroundInteriors } from './ground';
import type { MouthEdit } from './mouth';
import { TerrainEdits } from './terrainEdits';

/**
 * The world's terrain edits: the aligned `corridors` and the mouths' `mouths` over the
 * planet of `radius`, and the river channels of `channels` kept last, with the layered
 * ground's `interiors` and the bores' rock `bores` held over the tunnels. Pads (flat
 * graded ground) are left to a later caller; a world has none of its own.
 */
export function terrainEditsFor(o: {
  radius: number;
  channels?: ChannelSource | null;
  corridors?: readonly CorridorEdit[];
  /** The tunnel mouths' terraform (D-475), from `mouthTerraform`. */
  mouths?: readonly MouthEdit[];
  /** The bores' rock holds (WP-2.89), from `boreHolds`. */
  bores?: readonly BoreHoldEdit[];
  /** The tunnels' interiors and openings for the layered ground (`tunnelInteriors`). */
  interiors?: GroundInteriors;
}): TerrainEdits {
  return new TerrainEdits({
    radius: o.radius,
    pads: [],
    corridors: o.corridors ?? [],
    mouths: o.mouths ?? [],
    bores: o.bores ?? [],
    channels: o.channels ?? null,
    interiors: o.interiors,
  });
}
