/**
 * The game (phases 4 to 9, docs/build-order.md): the director, which arranges the generated
 * world into zones, level bands and a main quest line; characters, combat, quests, gear and
 * travel.
 *
 * Layering (eslint.config.js, D-083): headless. It reads the world through the engine's
 * contract (the world graph and the one height function), its edit API, its core and its
 * kinematic body (`@nickelm/wanderglobe/contract`, `/edits`, `/core`, `/body`), and the history
 * simulation's exports; it never imports the renderer, the app pages or the graphics packages.
 * The app reads the game's state and drives the view, so the rules run in Node tests, in
 * workers and in simulated playthroughs. The director (src/game/director/, when it arrives) is
 * a deterministic stage of the world: rng(worldSeed, "stream-name"), no Math.random. The rest
 * of the game (combat rolls, loot) may use Math.random. Core, world and history never import it.
 *
 * So far: director/, the level map (WP-3.20, P-089): each realm's start, its way from level 1 to 50 and
 * the named areas with their bands; character/controller.ts, the character controller (P-019, WP-2.21; cut from the
 * ground controller onto the engine's `KinematicBody` in WP-2.115); proving/, the proving ground,
 * a test level whose ground answers the body's `BodyGround` (WP-2.143, D-813), and its
 * training dummies; rules/, the attributes and Dark Age of Camelot's formulas for a swing and a blow
 * (WP-2.172), pure functions over one table; classes/, the classes as data and what class, level
 * and people make of a fighter (WP-2.195, P-066); combat/, the minimal combat rules (WP-2.126, D-707, D-710, D-716): targeting,
 * auto-attack, the global cooldown, vigor, three abilities, regeneration and death, their numbers
 * in one table (combat/numbers.ts), rolls from rng(seed, "nornir-combat").fork(attempt), and
 * events the page reads; wolves/, the wolves' pack rules (WP-2.127, D-708): rest, aggro, the
 * howl and assist, chase, bite, held below a refuge, flee, leash and reset, each wolf a fighter
 * of the combat on its own character controller, decisions from rng(seed, "nornir-wolves");
 * foes/, the first foes of P-054 (WP-2.161): the kinds as data with their Swedish names in four
 * forms, their numbers in one table, and the rules of the foes on two legs over the same combat
 * (rest, alert, chase, held, flee, return, dead), the rövare of all six peoples on the base machine
 * and a kind's own rules as an overlay (the bärsärk's roar, rage and spent, the ulvhedin's, the
 * galtbärsärk's with its charge and the huskarl's that turns into a stag; the draug dormant in its ruin,
 * rising, and walking by night; the bjära that roams, flees, watches and bites when cornered), decisions from rng(seed, "nornir-foes");
 * group/, the friends round a leader (WP-2.220, P-070): who is in the group, its main assist, and what
 * each does, by a plan of rules as data that does not know who runs it;
 * save/, the save's versioned game field and the rules of saving (WP-2.130, D-712): no save in a
 * fight, one slot per attempt overwritten at the fall, the autosave every 60 s and at success and
 * failure, and the quiet after a load; challenge/, the attempt (WP-2.125a, D-694 to D-696): the
 * choice of a village and a peak from rng(seed, "nornir-challenge"), the clock to nightfall, the
 * attempt's state machine and its part of the save.
 */
export {};
