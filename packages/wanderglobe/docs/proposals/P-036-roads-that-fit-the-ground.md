# P-036: Roads that fit the ground

Status: parked (options 1, 2 and 4 taken up by P-042 on 2026-12-11, D-494; option 3 waits for phase 3, D-508)
Date: 2026-12-05
Origin: Niklas, signing off WP-2.35a (2026-12-05)
Phase: 3

## Question

Niklas flew seed 1983 after WP-2.35a and saw four things about the roads' structures:

1. "A massive bridge that did not appear to be necessary given the ground under." Roads build structures where a walker would simply climb.
2. "Can we be more tolerant to steep roads? After all, these are mostly walking roads."
3. "The raised road mounds (especially with the saw tooth's) are a little over the top; better to dig into ground maybe?"
4. "Many bridges that did not seem to reach all the way down to the ground."
5. "A few places where the tunnel is too close to the surface so it comes and goes."

He asked to postpone the larger of these, and asked: "Maybe we should hold off on some terraforming until history and culture has had its impact?"

## What the code has today

- **Grades.** Four route classes (D-066) with maximum grades of 8%, 12%, 14% and 20% (`src/world/networks/router.ts`). A route that cannot keep its grade fills a valley, takes a bridge or goes into a carved tunnel.
- **Fills and bridges** (D-102). A fill deeper than about 25 m becomes a bridge of stone arches. Causeways, stone-faced embankments, take the middle fills. Rope bridges carry local roads over gorges.
- **Corridors.** A road's corridor is an analytic edit (Rule 12) that raises or lowers the ground to the road's design profile, with banks on each side. Where a raised corridor or a walled cutting crosses coarse ground, its edge shows as a saw tooth (a known gap since WP-2.2e).
- **Tunnels** (WP-2.2e) follow their route's profile; their cover above the roof is not held to a minimum, so a shallow stretch can surface.
- **Piers.** The bridge kit sets piers from the bridge's deck down to a sampled ground height; where the drawn ground lies lower than the sample, the pier stops short.

## Options

1. **Steeper walking roads.** Raise the local roads' and tracks' maximum grades toward 25% to 30%, with switchbacks where steeper, so fewer valleys need a fill or a bridge. A generation change: `GENERATOR_VERSION` bump, the alignment's time and every road layout move.
2. **Cut before fill.** Prefer cuttings and side-hill benches to raised mounds: lower the design profile toward the ground, cap a fill's height for local roads, and blend a corridor's banks into the ground rather than walling them, which also removes most of the saw tooth.
3. **Structures from the builders.** After phase 3, a road's age, its builders' culture and their means decide its earthworks: an old empire's highway may cross a valley on arches; a village's track climbs the slope. The physical layer then keeps only the corridor's grading, and history adds the works.
4. **Small fixes now.** Piers down to the drawn ground (the bridge kit samples the height function at each pier's foot), and a minimum rock cover over a tunnel's roof (a tunnel that would surface becomes a cutting there).

## Recommendation

Park options 1 to 3 until phase 3, as Niklas suggests: roads are history's work, and the history simulation will decide which roads exist, who built them and how. Option 3 then frames options 1 and 2 as the culture's choices rather than fixed tuning. Option 4's two fixes are small and do not depend on history; they fit a short package after WP-2.35b, or a known gap until one is due.

## Decision

Niklas, 2026-12-05: postpone the larger issues so the build order can proceed; hold off on terraforming until history and culture have had their impact. Parked until phase 3; option 4 stays on the known gaps.

2026-12-11: P-042, terrain edits and stitching, takes up options 1 and 2 (steeper walking roads as footpaths with steps, cut before fill with banks that blend into the ground) and option 4's fixes (piers to the drawn ground, a minimum rock cover over a tunnel's roof) before phase 3 (D-494, D-497, WP-2.93, WP-2.98). Option 3, the builders' culture, stays with phase 3: every stage after route planning is a function of the routes, their classes and their ages, so the history can rerun it (D-508).
