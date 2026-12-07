# P-041: Dense crowns, fewer trunks

Status: open
Date: 2026-12-07
Origin: Niklas, signing off WP-2.54a (2026-12-07): "I think the forests as a rule are too dense. It is hard to walk through them if collision had been on. Study for the future: how to maintain dense foliage while thinning out trunks somewhat."
Phase: 2 (before WP-2.33's collision classes)

## Question

How does a forest keep a closed, dense canopy, seen from the walker and from afar, while leaving room to walk between the trunks once the trees block the walker (WP-2.33, collision classes)?

## What the code has today

The near mesh trees, their impostors and the canopy shell (WP-2.50) read one forest density; each tree carries one crown on one trunk. Walking is not blocked by trunks yet. How far apart the trunks stand is not measured; this proposal starts by measuring it on the forest views (`VIEWS=forestviews`) and the walk path.

## Options

To be worked out. Directions to study:

- **Wider crowns on fewer trunks.** Thin the trunks by a share and grow each remaining crown so the canopy's cover stays the same; old trees with broad crowns read well in a cozy forest.
- **Crowns without trunks of their own.** Some crowns hang from a neighbor's limbs or join a shared mass, as a canopy does in nature, so the canopy count and the trunk count part.
- **Clearings and paths.** Keep the density but open walkable lanes, glades and game trails (WP-2.6), so the walker finds a way through.
- **Understory in place of trunks.** Replace some trunks near the walker with bushes and young trees that do not block (WP-2.54b), so the forest stays full at eye height.

## Recommendation

None yet. Measure the trunk spacing first, then compare two or three options on the forest views and the walk path before WP-2.33 adds collision.

## Decision

Open (D-348).
