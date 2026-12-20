/**
 * The game (phases 4 to 9, docs/build-order.md): the director, which arranges the generated
 * world into zones, level bands and a main quest line; characters, combat, quests, gear and
 * travel.
 *
 * Layering (eslint.config.js, D-083): headless. It reads the world through the world graph
 * (src/world/graph/) and the one height function (src/world/edits/), and the history
 * simulation's exports; it never imports the renderer, the app pages or the graphics packages.
 * The app reads the game's state and drives the view, so the rules run in Node tests, in
 * workers and in simulated playthroughs. The director (src/game/director/, when it arrives) is
 * a deterministic stage of the world: rng(worldSeed, "stream-name"), no Math.random. The rest
 * of the game (combat rolls, loot) may use Math.random. Core, world and history never import it.
 *
 * So far: character/controller.ts, the ground controller (P-019, WP-2.21).
 */
export {};
