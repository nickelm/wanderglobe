# Ten worlds

Package WP-3.2, 2026-12-26, history version 7. The historian is now judged on many worlds by named criteria, where before nearly every test ran on seed 1983.

## Results

| Criterion                                            | Worlds 1–10, before | Worlds 1–10, after | Ten unseen worlds, after |
| ---------------------------------------------------- | ------------------- | ------------------ | ------------------------ |
| No broken invariant                                  | 10                  | 10                 | 10                       |
| Three to five factions                               | 10                  | 10                 | 10                       |
| Each faction at least 15% of the people              | 10                  | 10                 | 10                       |
| A schism or a collapse                               | 10                  | 10                 | 10                       |
| Each leading culture drifted toward its patron shard | **6**               | 10                 | 10                       |
| Dynasties with named rulers                          | 10                  | 10                 | 10                       |
| All five peoples alive                               | 10                  | 10                 | 10                       |

The unseen worlds are two sets of five. The first (1066, 2718, 4096, 31415, 90210) was named before the work began and run once, after the tuning. The second (777, 2027, 5150, 8080, 12345) was chosen afterwards, as a check on the first. The 30 histories of seed 1983 pass too, without a flag.

## Why cultures had not drifted

The largest cause was distance. A shard's corruption fades over 85 km, but a faction may look to one 500 km away; that shard had done nothing to its people, and chance decided which way their culture went. People now grow like the shard they pray to or keep watch over, wherever they live, and whoever shuns a shard stays as they were. The choice of patron counts the mark that a shard has left on a people (D-1163).

This repair weakens its own test. If patrons are chosen by their mark, the marked culture will nearly always have drifted. An independent measure is each faction's largest culture, which no rule chooses by its drift. On 15 worlds, 57 of 61 had moved toward their patron, by a median of 0.23 on a scale where 1 is a whole step along a trait; toward the other shards the median was 0.02. The effect is there without the help of the choice.

## Also repaired

- **A quiet stretch of 190 years** was a fault in how events are weighed (D-1165). A plague that killed 8% of everyone in 696 had counted as minor, because the dead were compared with today's population.
- **The rainy fog desert.** A district's page now names the landscapes it is made of and says which of them the rain falls on.
- **Halls on other worlds** showed three faults that seed 1983 never did, such as a floor relit beneath one full of rock.
- **The empires of each world** have a page, written by the soak: when each was born and proclaimed, its greatest extent, its rulers, and how it ended.

## Limits

- World 31415 has 170 quiet years from the year 500. It has few people and no great disaster then, so it was left as it is.
- The smallest faction often stands just above 15%, because realms are moved over until it does.
- The simulation takes about 7.5% more processor time than before.
- An ocean that runs round the globe has no valid extent in the engine (world 22). The snapshot guards itself; the engine needs a fix on the world track.

To run it: `WORLDS=1,2,3 npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/soak.preview.ts`, with `PART=1/2` to share the worlds between two processes.
