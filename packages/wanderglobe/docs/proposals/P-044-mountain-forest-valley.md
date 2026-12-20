# P-044: The mountain-forest valley — the valley rule reads the floor

Status: done (WP-2.108)
Date: 2026-12-12
Origin: Niklas's WP-2.60 review, 2026-12-12
Phase: 2

## Question

The mountain ranges read bare where real inner ranges carry woods. The treeline itself is climate-driven and right; the gap is in the valley rule (D-302) and the flank shift (D-371): the rule asks its warmth question of the cell's representative ground, so a cell of steep walls round a narrow floor stays bare though its floor lies well under the line, and the line does not creep up the sheltered side of a range. What should the gate read, and what else moves the line?

## What the code has today

`forestMaps` (`src/world/forest.ts`) fires the valley rule on an alpine, tundra or moorland cell whose treeline stands at mountain height and whose own warmest month clears 10 °C — D-302's line-height gate, chosen after the literal straddle test fired 3,670 peak cells whose fine ground never dropped under their own line. The flank shift (`src/world/snowLine.ts`, D-371) follows the sun's exposure and a noise, on mountain flanks only. Seed 1983: 3,165 cells fire; the Stinta Range's 580 line-straddling cells (mean ground over the line, floor a median 2,045 m under it) are bare but 24 of its 638 alpine and tundra cells.

## Options

(a) The gate reads the valley floor — warmth and the taiga/temperate split at `earthElevation(min(floor, height), floor, reliefScale)` — so a straddling cell fires on its floor's summer; the moor's guard stays at the representative ground. (b) A finer valley extraction from the finish stage or the tiles, the gate reading a per-point floor. (c) Leave the rule; accept bare high valleys.

## Recommendation

(a), with two companions from the same review: the flank shift takes the prevailing wind's shelter (the line up to 240 m higher on the lee flank, as much lower on the windward one), and the forest thins over some 250 m below the line on a flank — subalpine parkland — instead of holding its base to the 90 m band and stopping dead. A species kit for the tropics is a separate idea (P-045, parked).

## Decision

Niklas, 2026-12-13: built as WP-2.108 (D-559) on `wp-2.108-mountain-forest-valley`, in review. The subalpine thinning folds into the package; the palm and rainforest species kit parks as P-045; the road tree rows go entirely in a follow-up, WP-2.109, which also generalizes the riparian `fertile` belt into a grove-likelihood gradient in every marginal biome (amending D-303). Signed off 2026-12-14 ("Excellent. All looks good."), with the review's floor fix: the ground's litter follows the trees past the shell's steep opening (D-343 amended).
