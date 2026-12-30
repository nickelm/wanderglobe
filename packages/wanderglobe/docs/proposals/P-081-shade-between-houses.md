# P-081: Shade between houses

Status: in build order (WP-2.258)
Date: 2026-12-30
Origin: Niklas, 2026-12-30: "Maybe ambient occlusion is needed for all cities so houses look less brightly lit uniformly."
Phase: 2
Side: Wanderglobe

## Question

Why do the walls of a town look evenly lit, and what darkens the places the sky does not reach?

## What the code has today

- **Each house shades itself.** Occlusion is baked into a model's corners when it is built, and a house knows nothing of its neighbors. The style guide says: "There is no screen-space AO."
- **Every wall gets the light of open country.** A wall turned from the sun gets at least 20% of the sun's light (`fill`) and three quarters of what a sunlit field would throw back (`bounce`, `kitMaterial.ts`). Both were set for a house that stands alone. In a lane two meters wide the wall gets the same.
- **The ground does not darken** where a wall meets it, so a house seems set on the ground instead of in it. The same holds for ruins, bridges and trees near the eye.

## Options

1. **Screen-space occlusion.** Each frame looks at the depth of nearby pixels and darkens corners. It is what most games do, it covers houses, ruins, trees and ground at once, and three.js ships a version for WebGPU (`GTAONode`). It costs graphics time on every frame, it can shimmer, and it sees corners of a meter or two but not that a whole lane is narrow.
2. **Shade planned with the town.** When a town is planned, a worker computes for each wall and each patch of ground how much of the sky it sees past the neighbors. Fill and bounce are scaled by it. It costs nothing per frame and never shimmers, and it gets narrow lanes right. It covers settlements only and leaves out the small corners.
3. **Lower fill and bounce everywhere.** One line of code. Houses standing alone would then go too dark on their far side.

## Recommendation

Option 1 first, at half resolution, for what is within about 150 m, and measured on the G14. By the rule "practical first" it is the standard fix and it helps every object at once. If lanes still look too bright, option 2 follows as a package of its own; the two add up, since one finds corners and the other lanes.

**WP-2.258 Occlusion near the eye.** _Done when:_ in the lanes of Puradach and at the foot of a ruin's wall the corners are visibly darker, nothing shimmers while the camera walks or turns, and the G14 spends at most 1 ms a frame on it at full screen, with a switch to leave it out.

## Decision

Accepted 2026-12-30 (D-1467): "I approve your three recommendations." WP-2.258 runs on the world track.
