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
import type { DeformOperator, DeformPin } from './deform';
import type { MouthEdit } from './mouth';
import type { BermShape } from './operators';
import type { RetainingWall } from './retaining';
import type { EditOperator } from './stack';
import type { TerraceFlight } from './terrace';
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
  /**
   * Layer 0 (P-043): deformation records and their pins. No world makes them yet (WP-2.103's
   * organic roads and WP-2.104's set pieces will); the tools pass the stress set.
   */
  deform?: readonly DeformOperator[];
  pins?: readonly DeformPin[];
  /** The roads' berms (WP-2.103), from `corridorBerms`. */
  berms?: readonly BermShape[];
  /** The terraces' flights (WP-2.64b), from farmland/terraces.ts's `planTerraces`. */
  terraces?: readonly TerraceFlight[];
  /**
   * The retaining walls over the mouths (WP-2.134): found from the corridors and bores when
   * absent (`RETAIN.enabled`); an excerpt passes its own.
   */
  walls?: readonly RetainingWall[];
  /** Further operators of the stack: the walls of built dams (`water/damWalls.ts`). */
  operators?: readonly EditOperator[];
}): TerrainEdits {
  return new TerrainEdits({
    radius: o.radius,
    pads: [],
    corridors: o.corridors ?? [],
    mouths: o.mouths ?? [],
    bores: o.bores ?? [],
    channels: o.channels ?? null,
    interiors: o.interiors,
    berms: o.berms ?? [],
    terraces: o.terraces ?? [],
    ...(o.walls ? { walls: o.walls } : {}),
    ...(o.operators ? { operators: o.operators } : {}),
    ...(o.deform?.length ? { deform: o.deform, pins: o.pins ?? [] } : {}),
  });
}
