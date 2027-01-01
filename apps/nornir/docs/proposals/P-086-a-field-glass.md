# P-086: A field glass

Status: prioritized
Date: 2026-12-31
Origin: Niklas, by way of the world track: a field glass, "perhaps" with tagging of enemies
Phase: 2
Side: Nornir, with the magnification agreed with the world track

## Question

The world is made to be seen from afar, and names are shown only near. How does a player study a ruin, a town or a camp from a hill, and should the group know what one of them has seen?

## What the code has today

- The view is 50° high. On a screen of 1,080 lines a person at 1 km is 2 lines tall.
- Names and health bars reach 60 m, for 30 at the most (P-084).
- The engine draws settlements and bridges to 12 km, with less detail far off. It chooses the detail by how large a thing is on the screen, or by its distance; what goes by distance stays coarse under a glass.
- Dark Age of Camelot has nothing like it, so this rule is our own.

## Options

1. **What it is.** (a) An item one carries, raised while standing still. (b) A zoom of the camera at any time.
2. **How strong.** 4, 8 or 12 times. A person at 1 km is then 8, 17 or 25 lines tall.
3. **Tags.** (a) None. (b) What one points at for a second is tagged for the group. (c) Everything in view.

## Recommendation

- **An item (a), 8 times** (D-1519). It is a brass tube, bought from a peddler or found early. A step, a blow or a spell lowers it. It needs one new key, and one of the quickbar's slots can hold it. The view narrows to 7°, and the mouse slows by as much.
- **Tags one by one (b)** (D-1520). The tag shows a kind and a level, as a target does, at any distance and through no hill. It lasts while someone of the group sees the enemy, and 30 seconds more. A group has 8 at the most.
- **Nobody hidden can be tagged**, and in fights between groups a tag gives no more than a name. An assassin's craft must keep its worth.
- A place seen in the glass gets its name on the compass, and its mark on the map. That serves discovery: one climbs a hill for a reason.

## What the world track needs to know

Eight times the magnification, for one still eye. Whatever chooses its detail by distance should be asked as from an eighth of it, inside the glass's narrow view only.

## Packages

1. The glass itself and the names of places.
2. Tags, with the group and the interface (after WP-2.263).

## Decision

Accepted as recommended (Niklas, 2026-12-31; D-1519, D-1520). It has a place in the build order after the interface.
