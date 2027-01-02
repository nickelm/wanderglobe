# P-094: Worlds and heroes, the first screens

Status: in build order
Date: 2027-01-01
Origin: Niklas's walk on the G14, 2027-01-01; D-047 (profiles hold worlds, worlds hold characters)
Phase: 3, before experience (WP-3.23)

## Question

What does a player see before the walk? Niklas: the challenge and the review places leave the main screen. First come the worlds: a seed or a saved world, with a small globe and pictures of its characters, made and deleted there. Then the world's heroes, some eight at most, made, changed and deleted.

## What the code has today

One panel over the world map (`app/startScreen.ts`) holds eleven things: the seed, a box for the history, the realms to begin in, the character, the hour, the weather, the challenge, a spot on the map, the places, the saves and the keys.

- **One character for the page** (`character/current.ts`, D-919), not one for each world. A save carries a copy.
- **The class** is kept in the browser, apart from the character (D-1567).
- **Saves are a flat list**, each a moment of a walk. A world is a seed inside a save. Generated worlds are cached by seed, and the cache may be cleared at any time.
- **The creator** (`C`) changes everything about a character at any moment, its people too.

## Options

**How a hero is kept.**

1. _A hero is a save._ One record for each hero, written over as one plays. Every save of today becomes a hero.
2. _A hero holds several saves._ One may go back to an earlier one, as in most role-playing games for one player.

The original has the first: one leaves and comes back where one was. D-712 has it too, for the challenge, so that a reload undoes nothing.

**What is behind the screens.**

1. _The world map_, as now, for both.
2. _A small globe for each world_, and behind the heroes the chosen one at the place where it was left.
3. _Plain pictures_, taken when one leaves.

Drawing several worlds at once is not planned: each would need its own maps in the graphics card's memory.

## Recommendation

Three steps, each one screen: **worlds, heroes, walk**.

**1. Worlds.** One card for each: a picture of its globe, its name, its seed, the year, and the faces of its heroes. The last one played comes first. _New world_ asks for a seed or draws one. _Delete_ asks for the world's name where it has heroes. The picture is taken once, when the world is made.

**2. Heroes.** The chosen world's, eight at most, in a row with the chosen one large: name, people, class, level, the place where it stands and when it was last played. _Play_ is the one large button. _New hero_ goes realm, people, class, looks, name, and begins in a village of that realm (D-1555).

- **People, realm and class are fixed** once the hero is made; looks may change at a barber's later, as D-919 says.
- **One realm for each world?** In the original, a server held a player to one realm. Recommended: no such rule, since nobody else is harmed by it.
- **Heroes share one timeline** (D-164). The world's clock is the world's, not the hero's: who was left in spring is found again in the summer that another has played to.

**3. Walk.** As now. Escape with nothing chosen opens a small menu: go on, settings, leave to the heroes. Leaving saves. So do sleep at an inn, every minute out of a fight, and closing the page.

**What goes elsewhere.**

| Today                     | Then                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| Challenge, places, a spot | The places stay under their key in the walk; all three stay on the screen of today, `?dev` |
| Hour and weather          | The world's own; the explorer's keys keep them under `?dev`                                |
| The history's box         | Always on; `?history=0` without it                                                         |
| Saves                     | Each becomes a hero of its seed's world, with its character, class and place               |
| The list of keys          | The settings                                                                               |

**Packages.** (a) The records: a world and its heroes, with today's saves brought along and never deleted. (b) The two screens in the skins of P-084. (c) The pictures, and the hero standing at its place behind the list.

## Questions for Niklas

1. One save for each hero, as in the original? _Recommended: yes._
2. May heroes of different realms live in one world? _Recommended: yes._
3. One clock for all heroes of a world? _Recommended: yes (D-164)._
4. People and class fixed once made? _Recommended: yes; points may be spent anew._
5. Eight heroes in a world? _Recommended: yes._

## Decision

Accepted on 2027-01-01, with two changes to the recommendation (D-1636): there is no limit on the number of heroes in a world, and a hero may change its people later, while its class stays. The screen of heroes may have a tab for each world. WP-2.292 builds it.

As built in WP-2.292a (2027-01-02, D-1672): worlds and heroes share one screen, the worlds as the tabs at its left. The cards have the sign of the class until there are portraits (WP-2.292c), and no year. The walks saved under the old panel stay there, under `?dev`. Since WP-2.292c the large card shows the hero (D-1707), and a world has a name made from its seed (D-1706).
