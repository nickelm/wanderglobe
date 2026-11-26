/**
 * The history simulation (phase 3, docs/build-order.md): peoples, cultures, factions, religions,
 * wars and ruins over simulated millennia, written to a readable history record, with the
 * naming system (D-046, D-062). The sundering of the god is its first event.
 *
 * Layering (eslint.config.js): a deterministic stage under the same rule as the physical
 * pipeline, with randomness only from rng(worldSeed, "stream-name"). It reads the world
 * through the world graph (src/world/graph/) and the one height function (src/world/edits/),
 * never heightmaps or tiles; it imports nothing of the renderer, the app pages, the workers or
 * the game. Core and world never import it.
 *
 * Empty until phase 3.
 */
export {};
