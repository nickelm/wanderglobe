# P-102: The unexplored map, and experience for finding land

Status: open
Date: 2027-01-02
Origin: Niklas, 2027-01-02: "I think WoW uses a fog of war per zone map? We should do that if it is not too expensive for the size of our world. Exploring to find a new region should also give XP (good for explorers). Maybe even more if you are the first char for that world to find a region."
Phase: 3

## Question

What does the map hide until the hero has been there, what does a hero learn from finding land, and can a world this large afford it?

## What the code has today

- **Areas.** The director cuts the land of a world into some 8,000 named areas, 3 km wide at level 1 and 17 km at level 50, each with a band of levels (P-089). The name shows as one walks in.
- **The map** lays the areas' colors over the globe as a picture of 6.3 million cells, each about 1.5 km wide. All areas show.
- **Places** found for the first time already teach 100 points, as much as a fight with a foe of one's own color (WP-3.38). Areas teach nothing.

## What it costs

| Part                   | Cost                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Keeping what is known  | One point on the globe for each area found, 12 bytes: under 100 kB for a hero who has seen all 8,000                 |
| Covering the map       | 30 to 40 ms for the whole globe (measured in Node with made-up areas), only when the map opens after a new find      |
| Drawing it             | Nothing new: it takes the place of the levels' layer, which the map draws today                                      |
| Names, roads and towns | Small, but the engine draws them over that layer, so it needs a way to leave out those of unknown land (world track) |

The size of the world is no obstacle, since areas are few. A finer fog, which clears in a circle round the hero as in a strategy game, would need a mask of its own at 100 m or so, some 200 times as many cells per land area; it would have to be kept in tiles.

The world track's first look (2027-01-02, nothing tried) finds its part small: one mask on the same cells as the levels' layer, which roads, rivers, city signs and lights fade by and which the names ask before they take their room. The round map gets it the same way; the parchment map, which draws names and roads of its own, needs it too. A name that spans known and unknown land, such as a range or a sea, shows once the hero knows the cell at its middle.

## Options

- **A. By area.** Walking into an area uncovers all of it, as WoW does by part of a zone.
- **B. By sight.** A circle round the hero clears. It shows one's exact trail, costs more, and leaves ragged scraps on a map of 17 km areas.
- **C. By area, and by word.** As A, and later also by what one buys, hears or is told: maps, rumors, quests.

## Recommendation

**Option A now, in a form that C can add to.**

1. **Unknown land is bare parchment.** It keeps its coast, the names of the realms and their capitals. Everything else, the level colors included, waits for the hero.
2. **A new hero knows** the area of the home village and those beside it.
3. **Each hero has its own map.** What one hero has seen, the next has to find.
4. **Finding an area teaches** half of what a foe of its level would: 50 points for one's own color, 65 for orange and above, nothing for gray. So a walk through dangerous land pays, but not enough to skip the fights: level 1 to 2 takes 800 points.
5. **The first hero of a world to find it learns double,** and the world keeps the name: the map can say "First found by Ingrid".
6. **What is known is kept as points, not as numbers of areas,** so a change to how the director cuts the land costs no hero its map.

## Packages

- **WP-2.313 a.** The hero's record and the world's (who was first), the points, the line on the screen. Game track, with the session that owns what a hero learns.
- **WP-2.313 b.** The covered map. Game track, after the world track's small addition: names, roads and towns left out where the game says so.

_Done when_ a new hero's map shows its home and the coast; walking into an area uncovers it, teaches once and never again after a reload; a second hero of the same world learns half as much there; and the map opens no more than 50 ms later than today.

## Questions for Niklas

1. **By area (A), with maps and rumors later?** I recommend it.
2. **A map for each hero, rather than one for the world?** I recommend it: otherwise only the first hero explores.
3. **Half a fight's worth for an area, double for the first hero of the world?** I recommend it. The original has no such reward, so the numbers are ours to tune.

## Decision
