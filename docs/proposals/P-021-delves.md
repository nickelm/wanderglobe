# P-021: Delves: long tunnels as dungeons

Status: prioritized
Date: 2026-11-30
Origin: Niklas, reviewing WP-2.2e (2026-11-30): "there should be an option for a long tunnel to be turned into a giant dungeon; like the Mines of Moria"
Phase: 4 (the director and its set pieces), 5–6 (encounters and quests)

## Question

Should a long road tunnel be able to become a delve: a great underground place the road passes through, with halls, side passages, stairs, chasms and deeper levels, inhabited or abandoned, and a level band of its own? What turns a tunnel into one, and who builds it?

## What the code has today

- The road network tunnels where a road would cut deeper than 30 m or climb steeper than 25% (D-102). Over a world that gives 83–221 tunnels, 45–141 km in all, the longest 7–16 km (WP-2.2c).
- WP-2.2e draws each tunnel as a carved, torch-lit bore along the road's design line, with portals at both mouths; tunnels may climb at 25% (D-104). The bore is a render-side mesh; the world knows a tunnel only as a run of alignment points with their design elevation.
- Characters walk on the terrain's surface; a floor inside a tunnel for the one height function is open (D-103).
- The director (phase 4), its zones and level bands, the set dresser (P-011) and the encounter designer (P-014) do not exist yet. The history simulation (phase 3) will know peoples, including those who dig.

## Options

1. **The world picks candidates, the director makes delves.** The physical layer marks long tunnels (over a few kilometers, under a high massif) as delve candidates in the world graph, with their length, depth below the surface and the rock they cut (Rule 9: planning reads the graph). The director, when it lays out zones, may turn a candidate into a delve: a dungeon generated around the road's bore, its halls and levels a deterministic stage from the seed (D-045: bounded in extent, through the edit system and its own geometry), its story from the history (who dug it, who lives there now).
2. **History makes delves.** The history simulation (phase 3) founds underground holds of digging peoples where the rock suits, and the road network routes through the ones that exist; delves come first and roads use them.
3. **Delves only as authored set pieces.** No link to the road network; the director places dungeons where a zone needs one.

## Recommendation

Option 1, with the history (option 2) supplying the reason: the road's tunnel is the thread the player follows, the delve is what the director and the history hang on it, and a long tunnel under a massif is exactly where a hold of a digging people would be. Three steps, in the phases that need them: the graph's delve candidates with the history (phase 3); the director's choice and the dungeon's layout (phase 4); its encounters and quests (phases 5–6). D-103's floor query is a prerequisite: a delve needs characters underground. Delve geometry (halls, galleries, chasms, stairs) extends WP-2.2e's bore kit rather than replacing it.

## Decision

Niklas (2026-11-30): yes, for later. Dungeons can form in long tunnels; the history simulation and the director take it up in their phases, using the road network's tunnels and the tunnel kit.
