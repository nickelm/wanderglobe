/**
 * The domain modules a profile switches (P-049, Section 9; D-794): each adds to the shared core,
 * which always runs (the world record, the one height function with its edit stack and the
 * layered ground's queries, the terrain's tiles, the sky, the weather, the map). A module that
 * is off costs nothing.
 */

/** The domain modules by id. */
export const MODULE_IDS = ['ground', 'air', 'sea'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** What the registry says of a module. */
export interface ModuleInfo {
  readonly id: ModuleId;
  /** Whether the engine has the module's code (WP-2.138: the ground's; air and sea later). */
  readonly built: boolean;
  /** What the module holds. */
  readonly holds: string;
}

/** The module registry. */
export const ENGINE_MODULES: Readonly<Record<ModuleId, ModuleInfo>> = Object.freeze({
  ground: Object.freeze({
    id: 'ground',
    built: true,
    holds:
      "the ground detail's layers (grass, cover, the mesh trees, field boundaries, terrace faces, " +
      "footpaths, the tunnels' interiors drawn and lit, the settlements' kit), the reference walker",
  }),
  air: Object.freeze({
    id: 'air',
    built: false,
    holds:
      'clouds as a medium to fly through, the wind at altitude, prefetch along the velocity (P-049; not built)',
  }),
  sea: Object.freeze({
    id: 'sea',
    built: false,
    holds: 'the sea state, the water surface for floating bodies, the sea floor (P-049; not built)',
  }),
});

/** True when `id` names a module. */
export function isModuleId(id: string): id is ModuleId {
  return (MODULE_IDS as readonly string[]).includes(id);
}
