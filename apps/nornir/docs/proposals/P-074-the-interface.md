# P-074: The game's interface: bars and binds

Status: in build order
Date: 2026-12-30
Origin: Niklas, 2026-12-29 (below); builds on P-019 (controls), P-070 (the group's window) and P-072 (scripts)
Phase: 2 on the proving ground; the same parts serve the world later

**Since 2026-12-31**, sections 3, 5 and 6, and the last two packages, are replaced by Niklas's own design (P-084, D-1507). The bars and binds as data stay.

## Question

> We will need a game UI proposal at some point. Should be able to control your own quickbars as well as lock them. Could have more than one quickbar; access buttons with Ctrl-(num) and Alt-(num) for #2 and #3. Later will also need quickbinds (programmable); could hit Shift-E for greater spec heal, for example, and Shift-W for spreadheal (my own healer binds).

How does a player arrange what they can do, reach it in time, and do so on a phone too?

## What the code has today

- **Places are fixed.** Nineteen abilities have a key each: 1 to 0, minus and equals, and F, G, B, N, J, K and U. The class decides what stands where (`placed`, `placedSecond`), and the player cannot move anything.
- **Letters are used up.** A Healer or a Shaman needs three rows, which overlap the figure on a phone.
- **No key goes with another.** The input layer drops every key pressed with Ctrl or Alt, and Shift switches between run and walk as it goes down, so Shift-E would change the pace and turn the character.
- **Targets.** A foe and a friend are chosen apart, so a heal does not lose the foe. A click on a frame chooses the friend.

## Recommendation

### 1. Three bars

- **Ten places each**, on the keys 1 to 0: alone for the first bar, with Ctrl for the second, with Alt for the third. The second and third can be hidden, and their keys still work.
- **What a place holds.** An ability, a style, a spell, an order to the group (P-070), a script's plan and, once there are bags, an item.
- **Filling them.** A book lists all the character has, by line. One drags from it to a place, from place to place, and off the bar to clear one. On a phone, a tap picks up and a tap puts down.
- **The lock.** A small padlock at the bar's end. Locked, nothing can be dragged; it is locked from the start, and opening the book unlocks it until the book closes.
- **A new character** gets its class's bars as they stand today, spread over the three. A new ability goes to the first free place, and the player is told where.
- **The letters** F, G, B, N, J, K and U become free for binds.

### 2. Binds

A bind is a key, with or without Shift, Ctrl or Alt, and what it does. Two kinds, in this order:

1. **A key for one thing**, on a bar or not. One points at the thing in the book or on a bar and presses the key. This gives Shift-E for the great heal.
2. **A key for one thing on somebody**, chosen from a short list: the chosen friend, oneself, the tank, whoever is hurt worst, the frame under the mouse, the main assist's target.

An example, a Healer's binds:

| Key     | Does         | On                    |
| ------- | ------------ | --------------------- |
| Shift-E | Great heal   | The frame under mouse |
| Shift-W | Group heal   | The group             |
| Shift-Q | Instant heal | Whoever is hurt worst |
| F       | Break free   | Oneself               |

**One press, one act.** A bind never does two things in a row and never decides whether to act; that is for companions' scripts. Fights stay the player's own, and in fights between players, if there is a server, nobody gains by a longer macro. Choosing "whoever is hurt worst" is the one help on this list that decides something; see question 2.

**Rules for keys.**

- A key with Shift, Ctrl or Alt that is bound never also moves, turns or switches the pace. Shift alone switches the pace as it is let go, and only if nothing was pressed with it.
- Whoever runs with W held and presses Shift keeps running: the bind counts only when its own key goes down after.
- A bind that takes a key already in use says what it takes it from, and asks.
- Some keys the browser keeps for itself, such as Ctrl-W, Ctrl-T and Ctrl-N. The dialog refuses them outside fullscreen. Which of Ctrl and Alt with a number reach the page differs by browser and system; the package measures that first, and a bar's keys can be changed if one does not.

### 3. The rest of the screen

- **Frames.** One's own at the lower left of the middle, the target's opposite, the group's in a column at the left edge. Bars at the bottom, in the middle.
- **Moving them.** The same lock frees frames and bars to be dragged. A button puts all of it back.
- **Few words.** Numbers and signs, as now. A name shows when one points at a place.

### 4. On a phone

- **One bar at a time**, two rows of five by the right thumb. A swipe sideways changes the bar.
- **The group's frames** are where a heal goes: a tap chooses the friend.
- No binds, and no overlapping rows.

### 5. Where it is kept

With the character, in its save: bars, binds and places on the screen. It can be copied out and pasted in as text, as scripts can, so that players can share a layout.

### 6. The main window (proposed 2026-12-30, D-1483; replaced by P-084)

> I liked GhostUI for DAoC; maybe there are pictures to see? And DAoC UI had a tabbed main window where almost every item and ability could be turned into a button to place on a quickbar.

**The original** has one window in the upper right corner with a row of six tabs, which its bottom bar names Attributes, Inventory, Skills, Spells, Styles and Group ([picture](https://www.darkageofcamelot.com/wp-content/uploads/2011/07/uinterace.jpg)). Its guides say that abilities, styles, spells, pet commands and usable items (scrolls, potions) go to a numbered place by dragging, and that any typed command becomes a button by `/macro` ([interface](https://www.darkageofcamelot.com/index.php/using-and-understanding-interface/), [controls](https://www.darkageofcamelot.com/?p=2731)).

**Ours.** The book of WP-2.244 grows into that window, with one rule: **whatever has a sign in the window can go to a place on a bar, or have a key of its own.**

| Tab        | Shows                                                   | Can go to a bar                         |
| ---------- | ------------------------------------------------------- | --------------------------------------- |
| Attributes | The attributes, health, armor, damage and resistances   | Sit, face, follow, stick, assist        |
| Inventory  | What is worn and in hand; the bags, once there are bags | A weapon to draw, a potion, a scroll    |
| Skills     | Each line with its points; abilities                    | Abilities; guard, protect and intercept |
| Spells     | The spells by line                                      | Every spell                             |
| Styles     | The styles by line, each with what it follows           | Every style, and the four style places  |
| Group      | Who is in it, their roles, the main assist, the plans   | A member, an order, a plan              |

- A member on a bar chooses that friend. An order or a plan on a bar gives it to the group.
- A tab with nothing in it, such as a Warrior's Spells, is left out.
- _Your keys_ gets a small tab of its own at the end.
- On a phone the window fills the screen, and a tap picks up as now.
- Signs, names and look are our own; only the arrangement is the original's.

## Packages

| Package | Scope                                                                            | Size   |
| ------- | -------------------------------------------------------------------------------- | ------ |
| 1       | Bars as data: three of them, filled, locked and saved; the book; the phone's bar | Large  |
| 2       | Keys with Shift, Ctrl and Alt in the input layer; the dialog for binds; targets  | Medium |
| 3       | Frames that move, the whole layout as text                                       | Small  |
| 4       | The main window with its tabs (section 6); proposed to come before the third     | Medium |

The first depends on nothing. The second brings the keybinding dialog of P-019 with it. Each is one review.

## Questions for Niklas (D-1448)

1. **Ten places or twelve?** Recommended: ten, 1 to 0. Minus and equals are hard to reach with Ctrl.
2. **May a bind choose whoever is hurt worst?** Recommended: yes in this game. It could be switched off for fights between players.
3. **Several acts on one key?** Recommended: no, as above. The scripts of companions can do as much as one wants.
4. **Shift with a number?** Recommended: left free for binds.

## Decision

Accepted 2026-12-30 (D-1448; Niklas: "Yes to both. Proceed. Merge to main. The bolgs look great. I will turn to game UI later for details."). All four as recommended. The bars come first (WP-2.244).

As built (WP-2.244): bars are kept in the browser, one set a class, until a character has a class of its own; then they move into its save. Binds (WP-2.259) likewise. The letters F, G, B, N, J, K and U, minus and equals keep their old places on the second bar until a bind takes them.
