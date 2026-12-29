# Schools, sanctuaries and starts

Package WP-3.4 (P-030.2 and P-031.1), 2026-12-27, history version 8. The history now says where each shard's magic is strong, where two meet, which place every faction holds sacred, and where a new adventurer could begin.

![The magic of seed 1983 in the year 3000](images/magic-3000.webp)

## Schools

A school is at full strength at its shard and at 0.8 at the far edge of its part of the continent. Beyond that it fades over about 200 km. Where several shards share a continent, each district belongs to the one nearest overland (D-1300). P-030 as first written gave every school its whole continent, and then 76% to 99% of all people would live under two or more schools at full strength.

A **hybrid** grows where two schools both exceed 0.5: steam from fire and the deep, a blizzard from ice and storm. Its word comes from the properties of its parents, and the 21 possible pairs have 21 different words (D-1301).

Schools are facts about the land. They shape peoples, faiths and creatures, and they do not change what a class can cast (D-1330).

## Sanctuaries and starts

A faction's sanctuary is its capital and the ground close round it, 0.9 to 1.3 km in radius. Its starts are up to three villages of 80 to 300 people (1,500 until WP-3.11, D-1457), at least 40 km apart. Each is scored for climate, gentle ground, water, room for the first levels and a landmark on the horizon. A nearby enemy or a shard's corruption lowers the whole score (D-1302).

## Results

| Measure                                     | Fifteen worlds |
| ------------------------------------------- | -------------- |
| Broken invariants                           | none           |
| People under one strong school              | 60% to 81%     |
| People under two                            | 10% to 34%     |
| People under more                           | at most 7%     |
| Kinds of hybrid in a world                  | 4 to 11        |
| Factions without a sanctuary or a start     | none           |
| Score of a faction's best start (at most 1) | 0.62 to 0.99   |

The worlds are 1 to 10, 777, 2027, 5150, 8080 and 12345; seed 1983 passes as well. The criteria from the ten worlds' report still hold on all of them.

That a school stays above 0.8 at home is true by construction, so the check on it guards only against a later mistake. The crowding, the hybrids and the starts could have failed; faults planted in the tests show that the checks catch them.

## Limits

- The history knows districts of about 500 km², so slopes and the view from a village are estimates. Nobody has stood in one yet; the director has to confirm them on the ground.
- In five of the fifteen worlds a faction's strongest school belongs to another shard than its patron, because its people live nearer to that one.
- Hybrids had plain words only; since WP-3.5 each also has a name in the tongue of the people most of those who live there belong to (`names.md`).

## Built and withdrawn

Spell resonance (P-030.1) was built, checked and taken out again on the same day, when the classes settled on the lines of Dark Age of Camelot (D-1330). It worked, but the spells in daily use stayed within about 8% of their normal strength. The code is in git's history at merge 8b5da524.

To look: `npm run dev`, then `/history.html?layer=schools`. A click on a shard, a faction or a district tells its magic.
