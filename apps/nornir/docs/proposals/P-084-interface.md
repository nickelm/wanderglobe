# P-084: The game's interface, after Niklas's design

Status: done (WP-2.261 to WP-2.265); in the world with WP-2.275, signed off 2027-01-01
Date: 2026-12-31
Origin: Niklas, 2026-12-31: a brief and a design of four pages (the main view, the same unlocked, the main window, quickbinds and skins)
Phase: 2 on the proving ground; the same parts serve the world

It replaces sections 3, 5 and 6 of P-074 and the "manuscript style" that D-713 waited for. The bars of P-074 (WP-2.244) stay as the data beneath it; its binds (WP-2.259) gave way to keys that press slots (D-1523).

## Question

How does the game look and work on the screen, so that a healer or a fighter reads everything at a glance, arranges it freely, and never loses a target?

## What the code has today

An audit of 2026-12-30.

| Part                | Where                                                | State                                                                                                                                             |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fight interface     | `src/app/proving/fightHud.ts`, `proving.css`         | Interim (D-713), in the debug panels' black and monospace. Reads the combat rules directly, draws them and holds state, all in one class.         |
| Own state           | the same                                             | Health, vigor, mana, swing and signs in a frame at the top. The design has them at the bottom.                                                    |
| Targets             | `Fighter.target`; `Deeds.chosen` (`deedView.ts`)     | Already two: an enemy in the rules, a friend in the interface. Only the enemy has a frame. A second click on a friend lets it go.                 |
| Group               | `groupFrames.ts`                                     | A column at the right, up to eight.                                                                                                               |
| Bars                | `src/game/bars/`, `barsView.ts`, `barsStore.ts`      | Three of ten, filled from a book, locked. Names in place of icons. Which bars are hidden is stored with the slots.                                |
| Quickbinds          | `src/game/bars/binds.ts`                             | A key for a thing, on a chosen person. A taken key is asked about, not swapped. Mouse buttons cannot be bound.                                    |
| Input               | `src/app/input/`                                     | Named actions and contexts (P-019). Clicks on the interface bypass them. Shift switches the pace as it is let go, if nothing was pressed with it. |
| Compass, map        | `src/app/hud.ts` (the world), none on proving ground | A tape on a canvas with coordinates, made for reports; a square map in the view's corner.                                                         |
| Names above heads   | none                                                 | Only the signs of whoever is held.                                                                                                                |
| Skins, layouts      | none                                                 | Colors, sizes and places are fixed in the style sheet.                                                                                            |
| Quests, zones, bags | none                                                 | No data on the proving ground. Quests are samples until there are some.                                                                           |
| Phone               | `touch.ts`, `proving.css`                            | A layout of its own for the thumbs. The design does not cover it.                                                                                 |

## Recommendation

### 1. How it is built

- **DOM over the canvas**, in `apps/nornir/src/app/interface/`. No framework.
- **One read-only state.** `GameView` (`view.ts`) is all that the interface knows of the game: oneself, two targets, the group, whoever has a name above the head, the compass, the quests, the messages. An adapter fills it each frame, today from the proving ground (`proving/gameInterface.ts`), later from the world. No part of the interface imports the combat rules.
- **One way back.** A click asks the input layer for a named action (`InputManager.ask`), the same that a key gives. What a key can do, a click does, and the reverse.
- **Writes only on change.** Each part keeps what it last wrote. Sizes come from a `ResizeObserver`, so no frame reads the page's layout.

### 2. The stores, apart

| Store  | Holds                                                                                              | Where                               |
| ------ | -------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Skin   | Colors, borders, corners, fonts, how icons are drawn                                               | One JSON file each, `skins/`        |
| Layout | Where each window is, its size, its background, whether it shows; which names show; by name        | The browser, `stores.ts`            |
| Slots  | What stands in each slot and whom it is for, by class                                              | The browser, `barsStore.ts` (P-074) |
| Keys   | What presses each slot and all else, one set for the player; only what differs from the first keys | The browser, `stores.ts`            |

No store reads another. Later they move into the character's save (P-074).

- **Windows** hang from the nearest edge or the middle of the screen, a distance away. So they keep their place against each other when the browser is resized, and never leave the screen.
- **A small screen** draws all of it smaller, down to 70%, before windows would overlap.
- **Named layouts.** _Default_ is always there; a player saves others, such as _Healer_, and a key goes to the next.

### 3. Text one can read

Dark ink on vellum reads well while the vellum is dense. Thin it out over a night, and it does not. So the ink gets an outline of the vellum's color as soon as the background alone no longer gives a contrast of 4.5 to 1 over the worst ground: snow, night or bright grass. A test holds every skin to that at every opacity, and `ONLY=read` of the tool measures it on the screen (section 9).

**State never by color alone.** An enemy has a diamond and squared bars, a friend a dot and rounded ones. Low health has a mark besides its color. A chosen cell has a thicker border. A goal on the compass and the map is a hollow diamond. The full part of a bar differs from the empty one in brightness, not only in color (D-1565).

### 4. The main view

As the design has it: the group at the upper left, the compass ribbon with the zone's name in the middle, quests at the right, messages at the lower left, the two targets on either side of oneself above the first bar, the second and third bars beside it, and the bank of tabs at the lower right (seven, and an eighth since WP-2.291b) with _Names_, _Map_ and _Locked_ above it.

Added to the design, since the brief or the fights ask for it: a diamond before an enemy's name and a dot before a friend's; what lies on oneself and on the targets, with how far each target is; what is being cast, over one's own frame, and the time to the next blow under it; a star for the main assist.

**Keys.** Alt with N and with F switch the names over enemies and friends, Alt with Y one's own (D-1604), Alt with H the hour and the weather, Alt with M the round map (and with = and − closer and farther out), Alt with K the lock, Alt with L goes to the next layout. A name is shown up to 60 m away, for thirty at the most, and one's target always.

### 5. Quickbars and actions (stage 3)

- **A slot tells its state twice**, by a word and by its border: `far`, `turn`, `hidden`; `mana`, `winded`; `now` for a style whose moment it is; `on` or `next` for what is held. What waits is covered from its foot up, with the seconds.
- **Whom a thing is for** stands in its look: a red diamond for an enemy, a green dot for a friend. A friendly thing goes to the friendly target, else to oneself (D-1511). Under _Quickbinds_ a slot may name another: the tank, whoever is hurt worst, whoever's cell the mouse is over, the main assist's target.
- **_Face_, _Stick_ and _Follow_**, and _Stick or face_ in slot 1 (D-1512, D-1525, D-1526).
- **Quickbinds**, Alt with B, as the design's page has them: a key, an arrow, the thing and its slot. A press on a slot asks for its key too. Taken keys swap and the list says what each has now.
- **The browser's keys.** Alt with Enter goes to full screen, where Chromium leaves Ctrl with a number to the page. Elsewhere Shift can stand for Ctrl on the second bar; the page offers it if it is left with Ctrl held, since no page can ask beforehand whether a browser changes tabs so.

### 6. Icons

Our own strokes in a square of 24, in one data file (`icons.json`). An entry may name an image in place of strokes, so painted icons need no code.

### 7. Fonts

The design is set in Alegreya Sans and Alegreya, by Juan Pablo del Peral, under the SIL Open Font License. See D-1509.

### 8. The main window (stage 4)

- **Seven pages of one form, and since WP-2.291b an eighth** (`interface/mainWindow.ts`): sections of cards at the left, all about the chosen card at the right, the three bars at the foot. P, I, K, L, B, N and G open them; the same key, Escape or the cross shuts the window. It scales to the screen, and nothing else of the interface is drawn meanwhile.
- **What the pages say** comes from the rules' own data (`proving/mainPages.ts`): the class's sheet, lines, styles and spells at every level, the gear, the group and its script. Samples are the bag's fifteen things alone, and the bag says so.
- **Filling the bars.** Whatever can stand in a slot is a button: drag it to a slot, click it and then a slot, or click it and press the slot's key. Slots change places by the same means; a slot dropped beside the bars is cleared; Escape lets go. What is not learned yet is pale, with a dashed tile, and is no button.
- **The lock.** Bars change in this window and nowhere else, and it does not open in a fight (D-1541).
- **Items** are buttons too: a slot puts its item on, or takes it in hand (D-1542).

### 9. Skins, size and quality (stage 5)

- **The skins' panel** (`interface/look.ts`; Alt with I, or _Skin_ beside _Quickbinds_): four cards, _Vellum_, _Night_, _Fjord_ and _Contrast_, each with its colors, and a picture of a window over grass, snow and night. A press puts the skin on at once, in a fight too (D-1563). _Fjord_ was one file and no other change.
- **The size** of the whole interface, from 80 to 150% in six steps, is kept apart from skins and layouts (D-1564). It goes over the windows, the panels, the names above heads and the numbers of the fight. No window is drawn larger than the screen; where windows come to lie over each other, the panel says so and offers to unlock them.
- **Read off the screen.** The tool takes each view with its letters and without them, and compares the ink with what is drawn beneath and beside its strokes: 101 texts, four skins, three grounds, five opacities. The least of all is 4.9 to 1. The first run found the keys and words on _Contrast_'s slots at 1.2 to 1; that is mended.
- **Cheaper to draw.** Bars are filled by a background's width and need no clip, and diamonds are cut corners in place of turned squares; see _What it costs_.

### 10. In the world (WP-2.275)

- **The same interface over the walk.** The compass, messages, quests, oneself and the main window are those of the proving ground. Since WP-3.22b it has targets, names, bars and numbers over the ground too; the group is still missing (D-1566).
- **The zone's name** is that of the level map's zone; the smallest named thing that holds the spot, out of the world graph, stands under it with the zone's levels (D-1568, D-1587). Settlements within 8 km stand on the ribbon as small houses; the one ahead is named with its distance.
- **The round map** stands in the upper right corner, the quests under it, and its arrowhead points where the character faces (D-1604). It is the world's own map seen straight down, 24 km across, and from 6 to 192 km by the wheel, its buttons or its keys (D-1601), drawn anew after a tenth of what it shows. It is off by default, and costs nothing then.
- **The game waits** while the main window is open, here and on the proving ground (D-1602).
- **Damage one takes** is told in the messages, three lines at the most, besides the number over one's head (D-1603).
- **The class** is the one last played (D-1567). The challenge is a quest with its goal on the ribbon.

### 11. Lines that open, and numbers that add up (WP-2.291a)

- **By line.** Styles and Magic have a section for each line of the class, with how many of its styles or spells one has; its heading opens and closes it. The weapon line in hand stands open at the top; the others are closed, and their styles say that they do not go with what one holds. Parry has no styles and tells one's chance. What comes with the level alone, without a line, stands under _By level_ (D-1605).
- **Where a number comes from.** The details at the right take a number apart: an attribute into people, level, gear, each spell by its name, curse and disease; health and mana; the time of a swing and the blow; evade, parry and block with their limit; armor. An attribute also says what its points do now and what ten more would (D-1606).
- **On you now**, on the Character page: each strengthening with what it adds as things are, how long it lasts or who holds it, and whether a greater one counts in its place; then the ills.
- **The rules give the figures** (`game/combat/account.ts`, `explainDefense`, `Combat.explain`); the page (`proving/mainAccounts.ts`) has the words only. `tests/accounts.test.ts` holds the parts to the whole.

### 12. Messages in tabs, the keys, and landmarks (WP-2.291b)

- **Every message has a kind** (`interface/talk.ts`): the game, places, lessons, who falls, one's own blows, those on oneself, what holds whom, the group's fight. A tab shows the kinds that the player gives it, and a kind has one color of six, which are the skin's. At first a fight is told in _Combat_ and _Group_, and _Main_ stays readable. Sixty messages of each kind are kept, so none pushes out another kind (D-1637).
- **The panel** (`interface/talkPanel.ts`; _Messages_ on the Game tab or beside _Skin_ while the windows are unlocked): tabs with names and windows, and a table of kinds by tabs. It is a part of the layout, and so goes with _Healer_ and _Melee_.
- **The Game tab** (F1): what there is to set, and every key as it is now (`interface/keyList.ts`; D-1638).
- **Landmarks** (`world/landmarks.ts`; D-1639): pins on the ribbon for a town's middle, its inn, guild hall and temple, and two broken walls for a ruin, with a word under each that has room. Which words have room goes by the bearings alone, so none comes and goes as one turns.
- **A hollow diamond** before the name of an animal that does not attack unasked (D-1640).

### 13. After the first hero's play (WP-2.307)

- **The attack** is one's own to begin and end: F6, its button, or a style (D-1665). Crossed swords in one's frame say that it is on.
- **Targets.** A click on the ground lets the target go; a click on oneself makes one one's own friendly target. The mark is a ring on the ground and an arrow over the head (D-1667).
- **Hits** tell their parts in brackets (D-1668).
- **Experience** is the lowest bar of one's own frame (D-1669).

### 14. The hour and the weather (WP-2.291c)

A window of two lines over the switches, off at first: the sky's sign, the hour and the date; the temperature, what is in the air, and the wind with an arrow the way it goes, north up (D-1641). Alt with H shows it, or _Hour and weather_ on the Game tab, which says whether it is on (D-1642). The date has its month first, `Aug 16` (D-1643). `GameView.sky` has the facts; `app/world/sky.ts` takes them from the engine, five times a second, and adds only the names.

## Stages

| Stage | Package  | Scope                                                                                                                                                               |
| ----- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | WP-2.261 | Foundation: the state, the way back, skins, layouts, icons, the windows and how they move                                                                           |
| 2     | WP-2.262 | The main view on the proving ground; the bars there are those of WP-2.244 in the new look. **Stop for Niklas's review.**                                            |
| 3     | WP-2.263 | Quickbars and actions: range, missing resource and the next style of a chain; Face, Stick, Follow; keys that swap; mouse buttons; Ctrl with a number in the browser |
| 4     | WP-2.264 | The main window with seven tabs, dragging anything to a slot                                                                                                        |
| 5     | WP-2.265 | Quality: the skins' screen with the design's fourth skin, _Fjord_; the scale setting; every measurement and screenshot of the brief                                 |

## What it costs

`tools/interface/shots.mjs` measures all that the browser's main thread does for the interface in a frame, with eight in the group and thirty names that move: 1.0 to 1.4 ms over four runs, of which 0.25 is script, 0.13 style and 0.05 layout, with a layout in one frame of five. So it misses the 1 ms of D-1514 there: a server of 2.1 GHz without a graphics card, whose browser paints in software. The G14 is not measured.

Only what moves (names, compass, cast, the next blow) is drawn on every frame; the rest 15 times a second, and at once after a key. Three things were costly and are gone: a layer for each name (2.5 ms a frame), a clip on each name's bar, and a hidden sweep in each slot.

With stage 3 the same tool measured 0.98 and 0.94 ms on the same kind of server, after two runs; with stage 4, 0.82 and 0.68 ms, the main window shut. The window's own cost is not measured: it is for use out of combat.

With stage 5, on a slower server, the signed-off stage 4 measured 1.04 to 1.15 ms in six runs, and stage 5 0.83 to 0.95 ms in seven, 0.87 on average: within the budget without a graphics card. Half of what is left is the browser's sorting of pieces that move on their own, which are now the thirty names and little else. A layout happens in one frame of five.

WP-2.275 on the proving ground, against stage 5 in turns on one server: 1.07 to 1.10 ms and 1.12 to 1.27 ms, so nothing dearer; the server was slower than at stage 5, and both miss 1 ms on it. In the world there are no names or group to draw. There the place is looked up every 0.4 s, 0.4 ms each time among 16,171 settlements; the round map draws the world map two or three times after each 2.5 km, only while it is shown. The round map's drawing is not measured on a real graphics card.

With WP-3.22b and the signs of strength beside the names: 0.99 and 1.06 ms in two runs, no dearer than WP-2.275 and at the edge of the budget on a server without a graphics card. Every word keeps a contrast of 4.5 in all four skins over grass, snow and night at every background; a fallen member's name and one key had missed it over snow without a background, and no longer do.

WP-2.291b on the workbench, with five landmarks and eleven messages more than before: 1.13 to 1.30 ms in four runs, against 1.10 to 1.17 ms for the version before it, in turns on one server. So it is dearer by up to 0.1 ms, and both miss 1 ms there.

WP-2.291c, its window hidden as at first: 1.13 to 1.49 ms in four runs, against 1.34 to 1.42 ms for the version before it, in turns on one server. So no dearer, and both miss 1 ms there.

## Questions for Niklas (answered)

1. **Fonts under the OFL** (D-1509). D-698 allows CC0 assets alone. Recommended: allow fonts under the OFL as well; the engine ships three already.
2. **The tabs' letters** (D-1510). P copied the place, and K, B, N and G were slots of the second bar. Recommended: the tabs have them; copying is Alt with P.
3. **Where else** (D-1513). Recommended: the world gets the interface once stage 4 stands, and the phone a design of its own.
4. **Stage 3's choices** (D-1523 to D-1526): one set of keys for all classes, where a new character's things stand, for whom slot 1 is _Face_, and how _Stick_ and _Follow_ end. Recommended: as built.
5. **Stage 4's choices** (D-1541 to D-1545): when the window opens, what an item's slot does, the sample bag, how points are shown, and the end of the book. Recommended: as built.

## Decision

Niklas's brief of 2026-12-31 accepts the design and its stages (D-1507). On the same day he accepted every recommendation, stage by stage, and the look ("Yes, I really like it"), and set the phone aside (D-1521).
