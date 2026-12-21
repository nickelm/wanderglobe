/**
 * `@nickelm/wanderglobe/reference`: the reference body and mannequin (D-683): the reference controller,
 * the engine's own rules on a `KinematicBody` (`@nickelm/wanderglobe/body`) with the ground controller's
 * values and behavior from before WP-2.115, and the blocky walker that wears it, for the
 * engine's tools, tests and explorer. A game's own controller replaces the reference one under
 * the walker (Nornir's `CharacterController`).
 */
export * from './controller';
export * from './walker';
