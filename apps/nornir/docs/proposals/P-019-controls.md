# P-019: Controls in the style of the reference games

Status: prioritized
Date: 2026-11-28
Origin: Niklas (2026-11-28), answering D-050
Phase: 2 (the character, its camera and controls)

## Question

Wanderglobe adopts the control scheme of World of Warcraft as its baseline. Players of the genre know it by reflex, and it supports both precise facing in tab-target, stick-and-face combat and relaxed long-distance travel. Mouse and keyboard is the primary input; gamepad support follows common third-person conventions. The proposal covers bindings, camera, pointer capture, movement speeds, flying, a free camera for testing and a keybinding dialog, and answers D-050 (mouse-capture look or click-drag look).

## What the code has today

- **Keys.** `src/app/main.ts` keeps a set of held `KeyboardEvent.code`s and maps W, S, A, D and Shift onto the walker's input (`applyWalkKeys`): W and S move, A and D step sideways, Shift held runs. V toggles between the walker and the free camera, M opens the map, Ctrl S saves, `[` `]` and `,` `.` step time and the clock rate (WP-1.12). Nothing turns the walker from the keyboard. Window blur clears the held set.
- **Mouse.** One pointer lock, grabbed by a left press on the view and released by Escape (`src/app/mouseCapture.ts`), with retries for Chromium's refusal of fast repeated requests. While captured, horizontal motion turns the walker and vertical motion pitches the chase camera; the wheel zooms. There is no click-drag look, no orbit without turning and no click to select.
- **Walker.** `src/app/walker.ts`: walk 1.6 m/s, run 5.5 m/s, speed eased at 10/s, a slope limit of 50° and a wading depth of 0.6 m, on the one height function. No jump, no swimming, no mount, no backpedal speed.
- **Chase camera.** `src/render/world/camera/chaseCamera.ts`: springs on rotation and distance, free look that springs back or stays (`stickyLook`), zoom by a factor on the rig, and an eye kept 1.5 m above the ground and lifted over rising terrain sampled along the line to the target. It lifts rather than pulls in, and it knows nothing of buildings or trees. Its comment already names riders and flying mounts as targets.
- **Free camera.** The observer camera (`observerCamera.ts`) on V: W A S D move, R F climb and descend, Q E turn, drag to look, Shift faster; speed grows with height (at least 80 m/s, twice the height above ground).
- **Touch.** `src/app/touchControls.ts` gives the observer camera a move stick, a height slider and a fast toggle on touch screens. The walker has no touch controls.
- **Layers.** D-083: the game is headless; the app reads its state and drives the view. The walker lives in the app today; a character controller with jump, swim and mount belongs to `src/game/`, reading the ground through `src/world/edits/` only (Rule 6, Rule 12).

## Options

1. **The reference scheme as below**, with A and D sidestepping and Q, E and the arrows turning.
2. **The reference game's own default**, where A and D turn unless the right button is held. Offered as a setting under option 1.
3. **Keep mouse capture** as the main look: the code of today, which suits a free camera better than a character with a cursor for targets and panels.

## The scheme

### Default keyboard bindings

| Action                               | Primary                | Secondary    |
| ------------------------------------ | ---------------------- | ------------ |
| Move forward / backward              | W / S                  | Up / Down    |
| Sidestep left / right                | A / D                  |              |
| Turn left / right                    | Q / E                  | Left / Right |
| Jump; ascend when flying or swimming | Space                  |              |
| Descend when flying or swimming      | X                      |              |
| Toggle run / walk                    | Shift                  |              |
| Autorun                              | Num Lock               | Mouse 4      |
| Zoom camera                          | Mouse wheel            |              |
| Free camera (debug)                  | F9                     |              |
| Reserved for combat and UI           | Tab, 1–0, Esc, M, C, B |              |

A and D always sidestep, as in most modern third-person games; Q, E and the arrow keys turn the character for keyboard-only play. A setting restores the reference game's default, where A and D turn unless the right mouse button is held. Shift toggles rather than holds, run is the default state after loading, and running has no endurance cost for now.

### Mouse and camera

**Left drag orbits the camera** around the character without turning it. When the character moves, the camera eases back behind it after a short delay. A setting selects the follow mode: always, only when moving, or never.

**Right drag is mouselook.** The character's heading snaps to the camera's heading and follows it continuously; vertical mouse motion pitches the camera only. Holding both buttons moves the character forward.

**Clicks remain clicks.** A press that moves less than a few pixels before release counts as a click: left selects a target, right interacts (talk, loot, attack). Anything beyond the threshold becomes a drag.

**The camera respects terrain.** It pulls in when a hill, cliff or large prop blocks the line to the character and eases back out afterward. Gorges and dense forest make this essential. Zoom ranges from about 2 m to 25 m with smoothing. Orbit and mouselook apply raw mouse deltas directly, because smoothing them adds perceptible lag. Settings cover sensitivity, inverted pitch and maximum zoom.

### Pointer capture

Both drags use the browser's Pointer Lock API, so the cursor disappears and the mouse never reaches the screen edge.

- Lock on a left or right press over the canvas, and release when no button remains held. The cursor reappears where the press began, as in the reference game.
- Request `unadjustedMovement: true` for raw input without the OS's acceleration where the browser supports it, and fall back otherwise. (Since WP-2.299 a drag takes the lock only at the screen's edge, and not raw, D-1634.)
- Clamp outlier `movementX` and `movementY` values, since some browsers report a large spike on the first event after locking.
- Suppress the context menu, and call `preventDefault` on mouse buttons 4 and 5 so they do not trigger the browser's back and forward.
- On window blur or a lost lock, release every held key and button. This prevents the stuck-key bug common in browser games.
- The browser always lets Esc exit pointer lock, and Chrome delays re-locking briefly after a user-initiated exit. Releasing the lock on every release of the buttons keeps these constraints out of the way during normal play.

### Movement and speed

The reference game runs at about 6.4 m/s, with ground mounts 60–100% faster and flying mounts up to about four times running speed. Those speeds suit continents a few dozen kilometers across. Wanderglobe's world is far larger: at that running speed, a 50 km zone takes over two hours to cross.

Proposed starting values, all data-driven tuning constants:

| Mode          | Speed      |
| ------------- | ---------- |
| Walk          | 2.5 m/s    |
| Run (default) | 9 m/s      |
| Backpedal     | 55% of run |
| Ground mount  | 18–25 m/s  |
| Flying mount  | 40–60 m/s  |
| Swim          | 4 m/s      |

A debug multiplier scales all speeds for testing. Speeds stay defined relative to world size: target crossing times for a zone and a continent per travel mode set the speed constants, together with the world's actual dimensions.

Jumping on Space reaches about 1.5 m, keeps horizontal momentum and allows limited air control. The character controller uses a kinematic capsule on the terrain heightfield with a slope limit and a step height, so the player walks over hillocks and small rocks without snagging.

### Flying

Flying in the reference game works because it feels effortless once airborne, while takeoff and landing take a moment of intent. During development, flying is available everywhere from the start, both on a flying mount (toggled with a debug key) and through the free camera; when the player unlocks flying belongs to a later game-design proposal. The proposed model:

- **Takeoff.** On a flying mount, holding Space for about 0.3 s lifts the mount off. The first few meters climb slowly before full control engages.
- **In the air.** Forward movement follows the camera direction, pitch included, so the player steers by looking. Space climbs, X descends, sidestepping works, and speed ramps up over about one second. Turning stays crisp, without inertia.
- **Ground cushion.** Within about 3 m of the ground, the model damps downward pitch, so the player skims the landscape instead of crashing. Landing takes a deliberate descent with X or a slow approach. On contact, the mount changes to ground movement without a bounce.
- **Collision.** The mount slides along slopes and cliff faces. Clouds stay passable.

Swimming reuses this model at swim speed, without the takeoff and the cushion.

### Free camera

The free camera serves testing and screenshots, so it ships in debug builds or behind a flag.

- F9 detaches the camera; the character stays where it is.
- W A S D move along the camera direction, and Space and X move up and down. Mouselook stays active without a held button while the free camera runs.
- The mouse wheel scales speed exponentially from 1 m/s to about 5 km/s, and Shift multiplies it by ten. A small overlay shows speed, altitude and coordinates.
- A toggle turns terrain collision on and off.
- T teleports the character to the camera; F9 again returns the camera to the character.
- A key copies the seed, position and camera orientation to the clipboard for bug reports. Number keys store and recall bookmarked viewpoints.

### Gamepad

The Gamepad API's standard mapping, with the conventions of the reference game's gamepad mode and of most console third-person games.

- The left stick moves relative to the camera, and the right stick orbits the camera. Clicking the right stick resets the camera behind the character.
- South (A) jumps and ascends; east (B) descends and cancels; clicking the left stick toggles run and walk.
- In the air, the left stick moves along the camera direction.
- Face buttons, bumpers and triggers map to the action bar through modifier layers; the combat proposal defines them.
- Settings cover dead zones, sensitivity and inverted pitch.

### Keybinding dialog

- All input goes through named actions (move forward, sidestep left, jump, mouselook and so on). Contexts for ground, air, swimming, free camera and UI resolve which actions are live.
- Bindings use `KeyboardEvent.code`, the physical key position, so W A S D sit in the same place on Danish, German or French layouts. Labels come from `navigator.keyboard.getLayoutMap()` where available.
- Two bindings per action, modifier combinations, and mouse buttons and the wheel as bindings.
- Conflicts are detected, with an offer to swap or unbind; reset per section and for everything.
- A warning against browser-reserved shortcuts such as Ctrl W, Ctrl T and F11.
- Bindings and settings are stored in `localStorage`, with JSON export and import.

### Keyboard lock in fullscreen

In fullscreen, the Keyboard Lock API lets the game receive keys the browser normally intercepts, such as Esc, Ctrl W and Ctrl T. The player then leaves fullscreen by holding Esc, and the browser shows that instruction itself. The API works only in Chromium-based browsers (Chrome, Edge) and only in fullscreen. Wanderglobe uses it where available, offers a fullscreen button in the settings, and falls back to normal behavior elsewhere, with Esc for the game menu only when the browser passes it through.

### Work packages

1. **Input layer.** Action map, contexts, keyboard and mouse handling, pointer lock, blur handling. Input is sampled each frame into an intent structure that a fixed-timestep controller consumes.
2. **Ground controller and camera.** Kinematic capsule, orbit, mouselook, zoom, terrain collision, follow modes.
3. **Free camera.** Early, since it speeds up the testing of everything else.
4. **Flying mount.** Takeoff, camera-directed movement in the air, ground cushion and landing, available from the start for testing.
5. **Movement tuning.** Speed constants and the debug multiplier.
6. **Keybinding dialog, settings and keyboard lock.**
7. **Swimming.**
8. **Gamepad.**

### Acceptance criteria

- Dragging through several full turns with either button never reaches the screen edge or shows the cursor.
- Switching windows mid-movement leaves no stuck keys.
- The camera never ends up inside terrain, including in narrow gorges.
- A player who knows the reference game moves, turns, sidesteps, jumps and orbits without instructions.
- Input handling has no measurable effect on frame rate.

## Recommendation

Option 1, with these refinements from reading it against the code.

1. **Lock on the drag, not on the press.** Locking at every press asks for a lock on every click and every short drag; Chromium refuses requests that come too fast (`mouseCapture.ts` already retries for this), and a click that only selects a target should never hide the cursor. Request the lock once the press passes the click threshold instead. The press's user activation lasts long enough (about five seconds in Chromium) for a request from the following `pointermove`. The cursor then reappears a few pixels from where the press began, which nobody will notice.
2. **The camera pulls in; today it lifts.** The chase camera lifts its eye over terrain on the line to the target. Pulling in along that line, as the scheme asks, replaces the lift and keeps the framing in a gorge. Terrain is the easy part, through the one height function. Buildings, large rocks and trees are not in it, so "large prop" collision needs a collider query over the city layer and the props near the character; until one exists, the camera pulls in for terrain only. The capsule's collision with buildings has the same gap.
3. **Speeds against the world.** At 9 m/s a 36 km zone (the zones' seed spacing) takes about 67 minutes to cross, the 7 km to the next village of P-016 about 13 minutes, and the planet's longest surface distance of 1,570 km about 48 hours. At 22 m/s a ground mount needs about 20 hours for the last, a flying mount at 50 m/s about 9 hours. The crossing-time targets the scheme refers to do not exist yet: P-001's option 3 ("make the walk and ride speeds … set the pace") is the place for them, and they belong beside this proposal's tuning package. The walker's gait must follow the new speeds; at 9 m/s today's stride cycle will read as sliding.
4. **Backpedal.** The reference game backpedals at about 64% of run (4.5 of 7 yards per second); 55% is a fine start and a tuning value either way.
5. **Where the code goes.** The input layer, the action map and the bindings live in `src/app/input/`; the intent structure is the boundary; the character controller (capsule, jump, swim, mount, air) lives in `src/game/character/`, headless, and reads the ground through `src/world/edits/` (D-083, Rule 6). The chase camera stays in the renderer. A fixed-timestep controller needs the view to interpolate between steps, or motion stutters at frame rates that do not divide the step.
6. **The free camera exists.** Work package 3 reworks the observer camera (V today, R F to climb) onto F9, Space and X and the wheel's exponential speed, rather than building a new one; V and its help line go or move to a debug binding. T, the number keys and the clipboard key are live only in the free camera's context, so they do not collide with the action bar's 1–0.
7. **Mouse buttons 4 and 5.** Chromium navigates back on the release of button 4; `preventDefault` on `pointerup` and `auxclick` stops it there. Firefox may navigate anyway; a `beforeunload` guard while a world is open covers the rest.
8. **Keyboard lock.** It cannot take Ctrl Alt Del, and on some platforms Alt Tab stays with the system; the settings should say "browser shortcuts", not promise all keys.
9. **Touch.** The scheme leaves touch out. The observer camera has touch controls today and the walker none; a later package can give the character a move stick and drag-to-orbit on the same actions.
10. **Order.** Packages 1, 2 and 3 first, then 5 (tuning with the ground controller in hand), then 4, 6, 7 and 8. Each package must stay reviewable in one sitting; package 2 is the largest and may split into the controller and the camera.

## Decision

2026-11-28, Niklas:

- A and D sidestep by default; Q, E and the arrow keys turn.
- Speeds derive from target crossing times relative to world size.
- Flying, by mount and by free camera, is available everywhere during development; unlock rules wait for game design.
- Wanderglobe uses the Keyboard Lock API in fullscreen where available.

Decision log D-050 (answered) and D-090. The work packages were numbered at phase 1's exit (WP-1.10, 2026-11-28): packages 1 to 8 are WP-2.20 to WP-2.27, in `docs/build-order.md`.

Open:

- Should a gamepad player automatically face the current target during combat? (With P-004, combat rules.)
- When does flying unlock in the finished game? The reference game restricts flying in new zones because it trivializes exploration. (With P-008, sea and air crossings.)
