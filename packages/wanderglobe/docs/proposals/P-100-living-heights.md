# P-100: Living heights: mountains worth walking

Status: in build order (accepted 2027-01-02, D-1645 to D-1647; WP-2.300 to WP-2.303)
Date: 2027-01-01
Origin: Niklas, after a walk on the G14, 2027-01-01: "After all the visual detail in the forests we now have, the mountains read as lifeless and boring"; then: "Could also be alpine; I know mountains are fairly bare. But we can do better."
Phase: 2, closing, on the world track

## Question

What gives a mountain's flanks and heights as much to look at as the forest floor now has, without turning bare rock into a garden?

## What the code has today

High country is a large part of every world. Counted over the land of three seeds:

| Share of the land   | Seed 1983 |   4 |  12 |
| ------------------- | --------: | --: | --: |
| Above the treeline  |       34% | 27% | 40% |
| Higher than 2,000 m |        7% |  9% | 14% |
| Tundra              |       11% |  9% | 13% |
| Alpine              |        2% |  6% |  4% |
| Ice sheet           |        8% |  5% | 15% |

P-052 gives the heights their big forms: domes, walls, karst. This proposal is about what lies on them. Frames of five places in seed 1983 show four causes of the emptiness.

1. **One carpet.** The alpine meadow frame holds a single kind of grass to the skyline and one stone. The mix for alpine ground (`groundCover.ts`) has seven kinds, but each slot draws from it by chance, so every square meter has the same recipe. A real slope sorts itself: cushions where the wind scours, heather on the lee, moss and cotton grass where meltwater seeps.
2. **Nothing on steep ground.** The cover stops between 30° and 36°, where the faces begin. The flank by the Fog Desert is a smooth ramp from edge to edge, with little on it but the streaks of its fine relief.
3. **Few kinds belong to the heights.** Lichen boulders do. The tufts, bushes and tussocks are the lowland's.
4. **The forest's pieces stop at the forest.** Stumps, logs, roots and giants (WP-2.159) ask for a canopy, so the thin woods near the treeline get ferns and firs only.

One place shows that the means exist. Niklas called the highland at 27.70° N, 54.55° W "awesome": yellow grass, gray slabs at the surface, rocks of several sizes, dark bushes in the joints, all in one view. Snow in the gullies and lichen on the rocks are already drawn elsewhere.

## Options

**A. More of the same.** Raise the density of stones and bushes on high ground. It is a day's work and leaves the recipe as even as before.

**B. Ground sorted by wind, water and snow.** Three readings per place decide what grows: exposure (is this a ridge or a hollow), wetness (does water run here) and how long the snow lies. Each patch then has its own plants and stones, 5 to 40 m across, with soft borders. The bake has most of this already: the gully hollows, the drainage and the snow line.

**C. Stone as the heights' forest.** Boulder fields, scree fans sorted from coarse to fine, ledges with plants on them, slabs, perched blocks. A few large pieces from a kit, grown by script as the trees were, in place of many small ones.

**D. Water and late snow.** Tongues of snow in the hollows into the summer, the rills that run from them, and small tarns. They move and shine, and they lead the eye up the slope.

**E. The torn edge of the forest.** Trees that lean and creep near the treeline, dead silver trunks, fallen giants on the flank, the open lane of an old avalanche with young growth in it.

## Recommendation

Build B first, then C, E and D, each in a package of its own. B costs least to draw, because it changes which plants stand where and adds few. It also tells the other three where their pieces belong.

| Package  | Contents                                                                                                                                                                                                | Done when                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| WP-2.300 | **Sorted ground.** The three readings; patches; five or six high plants: cushions, heather, dwarf willow, moss by the rills, cotton grass, alpine flowers in drifts; tufts on the ledges of steep faces | Six high places show at least three kinds of ground in one view, and a face of 45° has something growing on it |
| WP-2.301 | **Stone.** A rock kit by script (blocks, slabs, perched stones, ledges), boulder fields and scree fans under their walls; collision as for the forest's boulders                                        | No stone floats on a slope; a body climbs a boulder field without a snag                                       |
| WP-2.302 | **The forest's torn edge.** Creeping and leaning trees, silver snags, fallen trunks above the closed forest, avalanche lanes                                                                            | The edge reads as a zone some 200 m deep, from the ground and from 3 km                                        |
| WP-2.303 | **Snow and meltwater.** Snow tongues by season, rills below them, tarns in the hollows                                                                                                                  | A high valley in early summer has all three, and none of the water crosses a road unseen                       |

Every package is a layer that can be switched off (D-814) and may cost at most 0.5 ms a frame on the G14. None changes the large relief, so roads and villages stay where they are; the tarns are the exception, and they wait for the last package for that reason.

Bare stays bare where it should. The highest ridges, the ice and the deserts' faces keep their emptiness, since the contrast is what makes the green hollows below them worth finding.

The open questions, with what I recommend:

- **(a) Order.** The mountains after the river banks (WP-2.231b), ahead of the night light and the rolling fields? _Yes: high country is a third of the land, and it is the weakest part of it today._
- **(b) Paint-overs first.** Should Gemini's pictures of five of these places guide the plants' choice? _Yes, if they come before WP-2.300 starts; the package does not wait for them._
- **(c) Larger than life.** Flower drifts and cushions brighter and broader than in nature, by D-959? _Yes, in the hollows and on the lee; the ridges stay sober._

## Decision

Accepted 2027-01-02 (Niklas: "Sounds like a good plan. I'm holding off on the Gemini work so far"). Questions (a) to (c) hold as D-1645 to D-1647. The packages are WP-2.300 to WP-2.303, after WP-2.231b.
