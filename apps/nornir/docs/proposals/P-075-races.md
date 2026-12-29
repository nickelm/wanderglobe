# P-075: The races of the three realms

Status: in build order (WP-3.11)
Date: 2026-12-29
Origin: Niklas, 2026-12-29, on WP-3.10
Phase: 3

## Question

Which races live in each realm, and does a race belong to its realm for good? Niklas, 2026-12-29:

> Celtic get Firbolgs, Lurikeen, Elves, and humans. Albs will have saracens, britons, Highlanders, and avalonians. Maybe we just let races spread freely through the factions. Midgard small people are kobolds (dark lurikeen/gnome).

## What the code has today

WP-3.10 gave each realm up to five kinds of people, one for each way of life, chosen from folklore. A kind belonged to one realm, and a conquered people could turn into another kind over the generations.

## The races

| Way of life           | Norse     | Celtic   | English                           |
| --------------------- | --------- | -------- | --------------------------------- |
| Farms                 | människor | humans   | **landfolk**, for the Britons     |
| High and stony land   | trolls    | firbolgs | **fellfolk**, for the Highlanders |
| Woods                 | none      | elves    | **wealdings**, for the Avalonians |
| Banks and mounds      | kobolds   | lurikeen | none                              |
| Halls in the mountain | dvärgar   | none     | none                              |
| Dry country           | none      | none     | **sandfarers**, for the Saracens  |

Alver leave the north, so that elves are at home in one place, and kobolds take the place of vättar.

### Names for the English four

The four original names together point at one game, and D-1378 asks for names of our own. _Saracen_ is also a medieval European word for Arabs and Muslims, and the rules exclude real peoples. The names in the code stand until Niklas chooses:

| Role       | In the code | Why                                                                  | Alternatives        |
| ---------- | ----------- | -------------------------------------------------------------------- | ------------------- |
| Briton     | landfolk    | The people of the plowed land; WP-3.10 had the name already          | shiremen, plowfolk  |
| Highlander | fellfolk    | A fell is a high moor in northern English                            | craigfolk, tarnfolk |
| Avalonian  | wealdings   | The weald is the old wood; a slender, learned people among the trees | holtfolk, islefolk  |
| Saracen    | sandfarers  | They crossed dry land by the stars, and trade is in their blood      | dunefolk, sunwards  |

## Options for how races and realms belong together

- **A. A race belongs to its realm.** The three realms are easy to tell apart, and nobody ever meets a kobold among elves.
- **B. Races are mixed from the start.** Every realm has every race, and the realms differ in name and speech only.
- **C. A race begins at home and history spreads it.** A realm is an allegiance. Who lives in it has a reason that a player can find in the chronicle.

## Recommendation

**Option C**, by four rules:

1. A race begins in the cradle of its own realm at year 0.
2. People settle in other realms' countries more gladly than in WP-3.10. In the later ages, folk who dig also take ship to a realm that has few or none of their race.
3. A clan that has lived for 240 years in another realm's country, and not under its own old rulers, takes up the speech of its neighbors and belongs to that realm. It is of its old race still.
4. No rule and no conquest turns one race into another.

A character may then be of any race with a real population in its realm. That choice belongs to the package on levels 1 to 50, and so does the character creator, which still has the peoples of D-916.

_Done when:_ on worlds 1 to 20, everything WP-3.10 asked still holds; at least half of each realm's people are of its native races; and each realm has a guest race with at least 1% of its people.

## Decision

Niklas, 2026-12-29, asked whether to rebuild with these races and option C, without alver, with kobolds for vättar, and with new names proposed for the four English races: "please go ahead." The four names wait for him.
