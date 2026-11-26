/**
 * The game (phases 4 to 9, docs/build-order.md): the director, which arranges the generated
 * world into zones, level bands and a main quest line; characters, combat, quests, gear and
 * travel.
 *
 * Layering (eslint.config.js): it reads the world through the world graph (src/world/graph/)
 * and the one height function (src/world/edits/), and the history simulation's exports. The
 * director is a deterministic stage (rng(worldSeed, "stream-name"), no Math.random). The game
 * drives the renderer; the renderer never imports the game, and nothing here imports the app
 * pages. Core, world and history never import it.
 *
 * Empty until phase 4.
 */
export {};
