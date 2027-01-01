# P-090: Guardians of the villages

Status: in build order (accepted 2026-12-31 and 2027-01-01)
Date: 2026-12-31
Origin: Niklas, 2026-12-31, on the pictures of the Celtic village: "I also love how WoW villages have these ancient guardians (Night Elves); the huge tree like guardians that protect the village from incursions."
Phase: 2 for the guardian at rest, 5 for the one that walks

Code paths are under `packages/wanderglobe/src/`. The Celtic guardian at rest is built (WP-2.272), and so are the Norse and the English one (WP-2.273, WP-2.274); all three are signed off, 2027-01-01. Sketches of the Norse and the English one, at rest and awake, went to Niklas on 2026-12-31.

## Question

Should villages have a guardian, what is it in each realm, and what does it do when something comes?

## What the code has today

- **The Celtic village** (P-087, WP-2.266) has a turf bank, timber gates, slender towers and pale lamps. Nobody defends it.
- **The settlement's plain exports** give the game districts, landmarks and places. A guardian's post would be one more place.
- **The game** has foes with rules of their own on the proving ground (`apps/nornir/src/game/foes/`). It has no guard and no tree that walks.
- **Decisions that bear on it.** Hostile adventurers never enter a realm's heartland (D-216). Border keeps with guards of their own (D-214) wait for the frontier zones (D-1382). Beings come from the sources of their land and are never blended (D-916, P-054, P-055). Gods, heroes and stories stay out (D-974).

An incursion into a village is therefore the work of monsters: vargar in a hard winter, a draug that walks at night, or whatever follows a fleeing player home.

## Where walking trees come from

The idea is older than any game. A medieval Welsh poem in the Book of Taliesin, _Cad Goddeu_ ("The Battle of the Trees"), tells of trees roused to fight as an army, the alder in the front line and the willow late. Sweden has the _vårdträd_, a farm's old warden tree: it keeps bad luck away, the vättar live at its roots, and whoever breaks a branch is punished. It does not walk.

We take the kind of being and leave the poem's persons and plot. Old Irish texts also know sacred trees where kings were made. We leave those out, as P-087 left out the rites.

This rests on search extracts; no source was read in full. Someone who reads Middle Welsh should check any name taken from it.

## Options

- **(a) A tree that only stands.** A landmark with a story. It costs one kit part, and it protects nobody.
- **(b) A tree that wakes.** At rest it passes for an old tree at the gate. When a monster comes near, it opens, walks and fights, then goes back and closes.
- **(c) A tree that always walks its rounds.** One sees it at once. It must be animated in every village in view, and nothing is left to discover.

## Recommendation

**(b).** A player who has rested under a tree for three evenings and then sees it stand up will remember that village.

### The look

Ours, and no other game's: no face, no beard of leaves, no body of a man.

- **Three roots carry it.** At rest they close into one bole. Awake they part, and it walks as no person does.
- **A hollow in the trunk holds a pale light**, the light of the village's lamps. It is dim at rest and bright when the guardian wakes, so a player can read its state from the next hill.
- **Two boughs are its arms**, one longer than the other. At rest they reach up into the crown.
- **About 10 m tall**, over the roofs and under the slender towers.

### What it does

The figures are first guesses.

1. **It wakes** when a monster comes within 40 m of the settlement's edge, or attacks anyone inside.
2. **It fights slowly and hard.** A sweep throws a foe back; a root holds one in place. Its level lies well over the zone's.
3. **It stays home.** It goes no farther than 60 m from the settlement's edge.
4. **It gives shelter.** A player in trouble can run for the gate. What the guardian kills gives no experience and no loot, so that nobody lets it do their hunting.
5. **It goes back** to its post and closes. Its roots may set a little differently each time, which an attentive player notices.

One stands at a village, by the way in that most people use. A town has one at each of its main gates, up to four. A hamlet has none.

### The other realms

Each realm could have a guardian of its own. The stock of P-054 and P-055 already holds most of them:

| Realm or land | Guardian                                                                           | Source                                       |
| ------------- | ---------------------------------------------------------------------------------- | -------------------------------------------- |
| Celtic        | The tree that wakes                                                                | Welsh                                        |
| Norse         | A bergrese who built the wall and stayed; P-054 lists it as foe, mason or guardian | Eddas, sagas                                 |
| English       | A great black hound by the church, the _church grim_                               | English folklore; new to our stock           |
| Desert        | A scorpion-man at the gate, who asks before anyone passes                          | Mesopotamian, P-055: "a guard: stop, answer" |

The two sketched so far rest in plain sight too, as things that belong at a village's edge:

- **The bergrese** sits bowed with its arms on its knees and is a heap of boulders with turf and two small pines on its back; its mason's maul lies before it. Awake it stands about 9 m tall, with a beard of moss and pale eyes, and fights with the maul: a squared block of stone on a pole.
- **The hound** lies on a rough slab of rock and is a worn carving with moss on it. Awake it is black and shaggy, about 5 m tall, with amber eyes. Its ears stand up (D-1535; at first they hung), on a broad head with a short snout and a thick neck: a slender black hound on a plinth would be Egypt's.

The Norse farm also keeps its vårdträd, as a tree that stands. A walking one there would blend two sources.

### Later

- **A guardian can fall.** A great attack as a world event leaves a stump, and a shoot grows from it over the following years.
- **One may have turned.** In a land that a shard has scarred, a guardian that no longer knows its village could be the zone's boss.

### In what order

1. **At rest (engine, one package).** The tree as a kit part beside the gate, its hollow lit after dark, and its post among the settlement's plain exports. The settlement layer can leave the part out when the game draws the living one in its place.
2. **Awake (game, phase 5).** Its own skeleton, a walk on three roots, the rules above on the proving ground first, then in the villages.

The first is useful alone: until the second comes, a player sees a strange old tree with a light in it at every Celtic gate.

## Questions for Niklas

1. Is the look right: three roots, no face, a light in the hollow?
2. Should it rest as a tree until something comes, rather than walk rounds?
3. Should each realm have a guardian of its own, as in the table?
4. Is it right that the guardian's kills give the player nothing?

## Decision

Accepted. On 2026-12-31 (D-1528) Niklas wrote: "I like the look." and "The other realms also need a guardian." Questions 1 and 3 are yes. On 2027-01-01 (D-1529), signing off WP-2.272, he agreed with the recommendations: questions 2 and 4 are yes too. The Norse and the English guardian at rest are built next after their sketches (WP-2.273, WP-2.274), and he judges their looks from pictures in the world. He approved both the same day.

Later they also walk rounds and defend their town, at a level of 70 to 80, and ordinary guards stand beside them (D-1531). Both wait for the monsters' spawning, patrols and camps.
