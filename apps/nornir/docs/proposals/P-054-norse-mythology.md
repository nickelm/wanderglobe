# P-054: Norse mythology: peoples, monsters and the story

Status: in build order: WP-2.161 (accepted by Niklas on 2026-12-23)
Date: 2026-12-23
Origin: Niklas, 2026-12-23: "We are going for Norse mythology. Hill people should be dvärg and dvärgar, elves are alv and Alves (plural), troll is correct (no orc in Norse, just trolls), and vätte/vättar (gnomes). Monsters should be Norse too."
Phase: 2 (names), 3 (the sundering, religions), 5 (monsters), 9 (the ending)

## Question

The direction was decided first; this file asked how far it goes. Worlds stay generated, so what is Norse in every world, and what does each world invent? Which monsters stand where? What becomes of the sundered god? The answers change `design.md`, so that document waited for them.

## What the code has today

Five playable peoples, named on 2026-12-23 (D-916): människor (first called humans), dvärgar, alver, vättar and trolls. One monster, the wolf, called varg since the same day. No religion, no god, no bestiary. P-014 decides that monsters come in families for each biome and aspect; it names none.

## Recommendation

### 1. A fixed stock of kinds, generated individuals

The kinds of beings, and what everyone knows about them, are Norse and the same in every world. Persons, places, clans, cults, history and the god's own name are generated, as now. A player who has learned that a draug can be laid to rest by a proper burial can use that in the next world; which draug, whose farm and why it walks is new each time. This keeps the pillar "everything is generated, nothing feels random" and gives players knowledge that lasts.

Names are Swedish, with å, ä and ö. Each name is stored with its gender and four forms (singular, plural, both definite), because generated sentences need them: _draug, draugar, draugen, draugarna_.

The named gods (Odin, Thor, Freya) do not appear. Named figures from the Eddas would make every world the same one and would tie the game to a story it does not tell. Their places can be filled by generated gods with a similar office: a one-eyed wanderer is a rhyme, Odin is a quotation.

### 2. Three lines between peoples

- **Dvärgar and vättar** overlap in Swedish: both live under the ground. Dvärgar are the smiths and makers inside the mountain, as in the Eddas. Vättar are the small households under farm and field, as in folklore.
- **Alver** are the Eddas' alver, close to the gods. The mist fairies of later folklore are _älvor_, another being. Dark elves are left out; only Snorri has them, and they may be dvärgar under another name.
- **Trolls** are a people, so no monster is called a troll. What another game would call a hostile troll is here a giant: _jätte_ in general, _turs_ for the hostile kin, _rese_ for the mountain's. Giants are larger and rarer than trolls. A troll may still be a foe, as a människa may: one of a people who robs on the roads is a _rövare_, a role and no kind of monster (Niklas, 2026-12-24: "there should also be hostile trolls (and humans too, of course)"; D-1013). So may a dvärg, an alv or a vätte: every people has its wild and evil members and tribes, and no people is hostile by birth (D-1013, D-1015).

### 3. The monsters

| Name, plural               | What it is                                                                      | Where                        | Role             | Basis                                     |
| -------------------------- | ------------------------------------------------------------------------------- | ---------------------------- | ---------------- | ----------------------------------------- |
| varg, vargar               | Wolf; built                                                                     | Open country, forest         | ordinary         | animal                                    |
| bjära, bjäror              | A hare or ball of yarn made by magic to steal milk; falls into yarn             | Farmland round villages      | ordinary, first  | folklore                                  |
| bärsärk, bärsärkar         | Raging human fighter that bites its shield                                      | Roads, camps, border forts   | ordinary, elite  | sagas                                     |
| jättevarg, jättevargar     | Monster wolf of the great wolf's kin                                            | Dark forest, tundra          | elite            | Eddas; the word is ours                   |
| lyktgubbe, lyktgubbar      | A light over wet ground that leads walkers astray                               | Bog, fen, at night           | ambient, swarm   | folklore                                  |
| bäckahäst, bäckahästar     | A fine horse whose back grows longer as riders climb up; steel stops it         | Brook, ford, lake shore      | ordinary, elite  | folklore                                  |
| draug, draugar             | The dead who will not lie still; sword, law or burial ends it                   | Abandoned farm, ruin, winter | ordinary, elite  | sagas                                     |
| högbo, högbor              | Dead lord in the burial mound, who can be spoken with                           | Burial mound, cairn          | dungeon boss     | sagas; plural by rule                     |
| djävulshund, djävulshundar | Chained hound whose howl runs through the tunnels                               | Cave mouth, tunnel gate      | gate boss        | Eddas (one hound); the word is Niklas's   |
| bergrese, bergresar        | Mountain giant: foe, mason or guardian                                          | Mountains, passes            | elite, neutral   | Eddas, sagas                              |
| rimturs, rimtursar         | Frost giant with clan and hall                                                  | Glacier, tundra, winter pass | elite, zone boss | Eddas                                     |
| eldturs, eldtursar         | Fire giant of the hot south                                                     | Volcano, lava, burnt land    | elite, zone boss | Eddas; the desert is our extension        |
| jätteörn, jätteörnar       | Giant eagle whose wings make the wind; in the Eddas a giant in an eagle's shape | Highest peaks, sea cliffs    | world boss       | Eddas (single ones); the word is Niklas's |
| lindorm, lindormar         | Wingless serpent on a hoard; talks, warns and lies                              | Heath, old forest, cave      | zone boss        | Eddas, folklore                           |
| drake, drakar              | Winged dragon of far lands                                                      | Desert mountain, canyon      | boss, rare       | sagas                                     |
| havsorm, havsormar         | Sea serpent                                                                     | Open sea, fjord mouths       | world boss       | Eddas (one), sailors' lore                |

Beings that are met more than fought: **skogsrå** (ruler of a forest and its game), **näck** (musician of running water, who teaches a tune), **gruvrå** (lady of a mine, who wants quiet and good manners), **lyngbak** (a whale taken for an island) and **landvätte** (guardian of a region, hostile only where a shard has corrupted it). Courtesy, a gift or a contest settles these as well as a fight. _Landvätte_ holds the same word as the playable vättar; the world's lore should make them kin, the wardens among the vättar.

**Elementals.** A medieval genealogy, _Hversu Noregr byggðist_, makes fire, wind and sea three brothers, sons of the giant Fornjot, and frost and snow the wind's descendants. That matches fire, storm, the deep and ice. A shard's spawn can be the lesser kin of one branch, with eldturs, jätteörn, havsorm and rimturs as the great ones. The texts know a family; the swarm is our extension.

**Hot lands.** Norse sources have almost nothing for desert and nothing for jungle. Fire giants and dragons can stand in the desert with some right; the jungle gets lindormar, landvättar and ordinary animals. The sagas' monstrous foreigners stay out.

### 4. The sundered god

No Norse myth of a god broken into shards was found, so the premise stays Nornir's own. Four myths fit around it:

- **Ymir.** The world is made from the first being's body. The sundering can be told in that manner: the land is what it is where the shards fell.
- **Gleipnir.** Two fetters fail to hold the wolf Fenrir. The third, made by dvärgar from impossible things (a cat's step, a mountain's roots, a bird's spittle), holds, and Tyr pays for it with a hand. This is a shape for the last quest: win the shards, find what cannot exist, have the fetter forged, and pay a price for the binding.
- **Loki bound.** His struggles are the earthquakes. Tremors, hot springs and storms can show the player where the chained god lies.
- **Ragnarök.** Omens come in order, fire follows, and a green earth rises from the sea. That is D-212's new age. The myth also says that no binding lasts, which gives the next age its reason.

The god stays unnamed as a Norse figure and gets a generated name in each world.

### 5. Beside the naming system (P-053)

P-053 was accepted on the same day and governs generated names. Three of its decisions touch this proposal:

- **D-974** draws on Norse sound and theme, "never gods, heroes or stories". Section 1 keeps to that for gods and heroes. The kinds of beings, and the motifs that come with them, are drawn from the sources directly, so they are an exception to it, everywhere in the world (Niklas, 2026-12-23).
- **D-985** spells generated names in ASCII at first, because the map's labels hold no other letters. The names of peoples and monsters appear in the game's own interface, which shows å, ä and ö. A place named after one of them would be spelled without the marks until the atlas grows.
- **D-981** makes the core of the home continent Norse and lets the sound grow stranger with travel. The stock here is the same in every region. A far culture may have a word of its own for the draug; the being stays the same.

### 6. What stays out

- **Signs.** Extremist groups use several runes and symbols. No emblem, banner or item shows the swastika, the black sun, the Tyr, Odal, Sig or Algiz runes, or the wolf's hook; the emblem generator blocks them in every turn and mirror. Writing in the world uses an invented script that resembles runes. The valknut, ring cross and Thor's hammer need care.
- **The Sámi.** Their religion, dress, drums and beings are a living people's, and no monster or villain draws on them.
- **Cruel motifs.** Changelings and the ghosts of killed infants.
- **Others' inventions.** No being from a modern author or game. John Bauer's trolls are a mood, not a model.

### 7. What to build first

Four monsters reuse what is there: the **bärsärk** and the **draug** are characters on the present rig with the present gear, the **jättevarg** is the wolf made larger with its own coat, and the **bjära** is a small model of our own. Together with the wolf they carry a first zone from village to ruin. They are WP-2.161 on the game track, after the slice's open packages.

## Changes to `design.md`

Made on 2026-12-23, with Niklas's answers: a sentence in Section 1 on where the kinds of beings come from, a paragraph in Section 6 on the story's shape, and a sentence in Section 7 on the monsters' stock. `CLAUDE.md`'s tone rule names the exception.

## How far this is checked

Two researchers listed 14 to 20 beings each; a third tried to refute every entry. All of it rests on search extracts from dictionaries (SAOL, SO, SAOB), Nationalencyklopedin, the Institute for Language and Folklore (Isof) and Wikipedia. The pages themselves could not be opened from the session, and no saga or Edda was read in full. Chapter numbers are therefore left out. The Swedish forms marked as ours are coined from Old Norse phrases. Niklas's ear is the better judge of all of them.

Main sources: _Völuspá_, _Vafþrúðnismál_ and _Fáfnismál_; Snorri's _Gylfaginning_ and _Skáldskaparmál_; _Grettis saga_, _Eyrbyggja saga_, _Hervarar saga_, _Yngvars saga víðförla_, _Örvar-Odds saga_ and _Hversu Noregr byggðist_; Olaus Magnus, 1555; Isof's Väsengalleriet.

## Decision

2026-12-23, Niklas, on five questions: "1. Yes. We can borrow from other mythologies; make them pure and not the only Tolkien bestiary. 2. Yes. 3. Yes. 4. Okay. 5. Yes exception."

1. The kinds of beings are the same in every world, and persons, places and gods are generated. Other mythologies may fill the lands the Norse sources leave empty; each being stays true to its own source, none is blended with another, and the stock of ordinary fantasy (orcs, goblins and the rest of Tolkien's heirs) stays out. Which ones is `P-055-far-lands-bestiary.md`'s question.
2. Each world has a sundered god of its own. The last quest binds it with an impossible fetter, at a price.
3. The monsters' list holds; the bärsärk, draug, jättevarg and bjära come first.
4. Humans are called människa, människor.
5. The kinds of beings are an exception to D-974, everywhere in the world.

Recorded in D-916 and D-974.

Later the same day, Niklas on the coined words: "Jätteörn, djävulshund (eller möjligen helveteshund), otherwise good." The first list had _örnjätte_ and _helhund_. The other Swedish forms stand.
