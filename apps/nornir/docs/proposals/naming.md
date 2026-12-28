# P-053: The naming system

Status: in build order (P-053.1 to P-053.6 built with WP-3.5, 2026-12-28; P-053.7 open)
Date: 2026-12-23
Origin: Niklas, 2026-12-23; expands P-013 (D-062)
Phase: 3, first, before the historian's culture layer; read by phases 4 to 9

Niklas named the path `docs/proposals/naming.md`. The proposal changes the game, so it lives in Nornir's `docs/proposals/` (D-681) and keeps the file name he gave it, as P-048 and P-049 do. Decisions D-972 to D-992 record its parts: D-972 to D-978 are Niklas's brief, D-979 to D-992 the recommendations he accepted the same day. What was built and where it differs is in `docs/history/names.md`. Every number is a starting value for tuning.

## Question

How do places, people, factions, items and mobs get their names, so that a name tells the player something true about the world?

The principle (D-972): **every generated name has provenance: a language, an era, a meaning, and the entity it names. Names are never random syllables.**

York shows what a name can hold. The Romans wrote _Eboracum_, from a Brittonic word probably meaning a place of yew trees. The Angles heard their own word for a boar in it and said _Eoforwic_. The Danes made that _Jórvík_, and centuries of wear made it _York_. One syllable on a road sign records four peoples and the order in which they came. Nornir simulates the peoples and the order; the naming system makes them legible on the map.

The brief has six parts: language generation, mythic palettes, name types and patterns, filters and safeguards, an API with stored provenance, and verification. Sections 1 to 6 take them in that order.

## What the code has today

**Three generators, all of syllables.**

| Where                                    | Names                                                                                              | How                                                                                                                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/wanderglobe/src/world/names/`  | features, settlements, pass and coast roads, bridges, zones, wonders, landmarks inside settlements | `Toponymy`: onset + nucleus + coda from one of five flavors, then an English generic term ("the Varden Range")                                                                                                   |
| `packages/wanderglobe/src/core/names.ts` | nothing: no file imports it                                                                        | an older `NameGenerator` with one inventory                                                                                                                                                                      |
| `apps/nornir/src/game/items/names.ts`    | gear (P-051)                                                                                       | `itemName` sets a pattern per rarity; proper names come from a `NameSource`, today `phonemeNameSource`, which invents a tongue per culture id and says in its header that a culture's word lists will replace it |

None of them knows what a name means. "Kessar" has no gloss, no language and no reason.

**What the seeds show.** I built the coarse worlds of the three contract seeds and read their names:

- **One flavor covers most of a world.** A flavor belongs to a landmass, and the largest landmass holds about 99% of the land on seed 1983, 60% on seed 4 and 93% on seed 7. Nearly all of seed 1983's 14,811 settlements therefore speak flavor A.
- **Many names quote real languages.** On seed 1983, 5,147 settlements (35%) end in _-by_, _-stad_, _-dal_, _-ness_, _-berg_ or another real morpheme of this kind. The Scandinavian endings are the intended effect of the flavor, and they break the tone rule: names may rhyme with Earth, never quote it. The other flavors do the same (_-ograd_, _-abad_, _-kent_, _nui_).
- **Accidents get through.** Seed 1983 has a settlement called _Those_ and an ocean called _the Thin Ocean_, seed 4 a village called _Findby_, seed 7 one called _Lola_.

**Filters.** `Toponymy` has a set of 44 banned stems. `nameCheck.ts` in Nornir has two short encoded lists, ugly words and real names, and folds doubled letters. Neither catches near-misses by sound. The substring rule for short words is also blunt: a first draft of this proposal used _Garvass_ as its example, and `nameWillDo` rejects it.

**Constraints that hold.**

- The world's names sit inside `WorldGraph`, whose digests are frozen (D-601, D-680). The history layer owns names from phase 3 and may overwrite the defaults (D-046).
- `history` and `game` import only the engine's documented entries (Rule 6), and neither may use `Toponymy`.
- No language model (D-056): grammars, tables and seeds only.
- An unseen adventurer's name must be a pure function of their identity, so that the same search returns the same people (D-161, P-027).
- The map's label atlas holds printable ASCII and three symbols (`CHARSET`, `fontAtlas.ts`).

## Options

**A. Better syllables.** More flavors, assigned by culture rather than by landmass. Cheap, and it gives distinct sounds. Names still mean nothing, so the principle fails.

**B. Word lists.** Hand-written name lists per culture. The names read well from the first day, repeat from world to world, and give every world the same cultures.

**C. Naming languages.** Generate for each culture a small language that can do one thing: make names. It has sounds, a few hundred meaningful morphemes and a grammar of compounds; it has no verbs and no sentences. Languages descend from common ancestors by sound change, so relatedness comes for free. Martin O'Leary's _Generating naming languages_ (2016) shows how far a small version of the idea carries, and Dwarf Fortress pairs its generated names with an English translation the player can read.

## Recommendation

Option C, with two pieces borrowed from the others: hand-written palettes guide what each generated language sounds like, and a small set of hand-written echo morphemes helps an English-speaking player hear meaning on the home continent.

### 1. Language generation

**A language** is a record with six parts.

| Part            | Contents                                                                                                          | Example (home language, invented)                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Sound inventory | consonants and vowels with frequencies, length, permitted clusters                                                | _k g t v s r l m_; _a e i o u_, long _ō_                            |
| Syllable rules  | templates, what may start and end a syllable, how sounds adjust where morphemes meet                              | (C)(C)V(C)(C); a heavy cluster at a seam loses its middle consonant |
| Stress          | the position rule; stress decides which vowels weaken when the language changes                                   | first syllable of each morpheme                                     |
| Spelling        | a map from sounds to letters, one per culture that writes                                                         | long _ō_ is written _oo_                                            |
| Lexicon         | concept → root, with word class and register                                                                      | _kess_ stone, _moor_ marsh, _gar_ old, _ress_ ford                  |
| Grammar         | order of modifier and head, linking sounds, affixes for "place of", "people of", "child of", diminutives, plurals | modifier first, no linking sound                                    |

Spelling is separate from sound because two cultures can write one sound differently. It also means the display can change (D-985) without changing a language.

**The lexicon starts from concepts.** One table, shared by all languages and written by hand, lists about 250 concepts in fields: landscape (river, stone, marsh, ridge, ford, spring, pass), qualities (old, red, cold, high, black, narrow), society (king, hall, shrine, market, oath, exile), magic (fire, frost, deep, storm, and whatever aspects the world has), animals, plants, crafts, numbers, body parts and kin. Each concept carries an English gloss as noun and as modifier ("ash", "ashen") and the fact that licenses it, which Section 3 uses. A language coins a root per concept from its own sounds. Common concepts get short roots, as in real languages. A lexicon may merge concepts (one root for "hill" and "mountain") or leave one out: a desert people without a word for "fjord" borrows it, and the name shows the loan.

**Compounding.** A name is a small tree: a head, usually a landscape or society word, with modifiers. The tree gives the native form and the gloss from the same source, so the two cannot drift apart.

- _Kessmoor_ = _kess_ + _moor_ = stone + marsh: "Stonemarsh".
- _Garress_ = _gar_ + _ress_ = old + ford: "the Old Ford".

Languages differ in order and method, and that carries as much character as the sounds. A home language compounds with the modifier first. A Celtic-inspired one puts the head first, as Inverness (_mouth of the Ness_) does. A Finnish-inspired one strings suffixes and keeps its vowels in harmony. A Slavic-inspired one turns the modifier into an adjective.

**Capacity.** Thirty place heads and 120 modifiers give 3,600 two-part names per language, before affixes and three-part names. On seed 1983 a disc of 100 km radius holds about 500 settlements, so names can be unique within a region without strain.

**Families.** The historian owns the tree; the naming system supplies the operations.

- `found`: a proto-language from a palette and a seed.
- `split`: a daughter when a people divides. She inherits the lexicon and grammar and then goes her own way.
- `shift`: one sound law, applied to every word of the language at a date. A law is an ordered rewrite with a context ("_k_ becomes _ch_ before _e_ and _i_"). The catalog holds about 40 laws of kinds common in real languages: weakening between vowels, loss of unstressed vowels, palatalization, vowel raising, cluster loss.
- `borrow`: a root taken from a neighbor and fitted to the borrower's sounds.

Because a law applies to every word without exception, sister languages correspond regularly, and a careful player can discover the correspondence. Here is one ancestor and two daughters. A throwaway script applied the laws, so the forms are what the rules give.

| Gloss         | Ancestor (ruins) | Daughter A (home) | Daughter B (neighbor) |
| ------------- | ---------------- | ----------------- | --------------------- |
| stone + marsh | _Kestamora_      | _Kessmoor_        | _Cheshamur_           |
| old + ford    | _Garuresta_      | _Garress_         | _Garuresh_            |
| red + ridge   | _Roskutorvi_     | _Rostorv_         | _Roskutorv_           |
| cold + marsh  | _Keldimora_      | _Kelmoor_         | _Cheldimur_           |

Daughter A turned _st_ into _ss_, dropped short vowels at the end of each morpheme and eased heavy clusters. Daughter B turned _st_ into _sh_, _ō_ into _u_ and _k_ into _ch_ before _e_ and _i_, and dropped only the last vowel of a word. The player who has walked through _Kessmoor_ and finds _Kestamora_ carved over a gate knows, without a tooltip, that the ruin is old and that its builders were the villagers' ancestors.

**What happens to names in history** (D-989). A living name wears down with its language. A name on an abandoned place stops changing the day the last speaker leaves, which is how ruins come to carry archaic forms. When one people takes a place from another, the new speakers do one of four things, weighted by how the takeover happened:

- **adopt** the name and fit it to their sounds (peaceful mixing, trade);
- **translate** it (a long bilingual period);
- **reinterpret** it as the nearest words of their own, as the Angles did at York;
- **replace** it, often after a founder, a victory or a god (conquest).

Rivers and mountains keep old names longest, as they do on Earth: _Avon_ comes from the Brittonic word for river, so the River Avon is the River River. Pendle Hill says "hill" three times, because its speakers twice forgot what the older word meant. The historian should produce a few of these.

### 2. Mythic palettes

A **palette** is a data file that steers a proto-language and its culture's taste in names (D-974). It holds four things:

- **sound**: weights over inventories, syllable templates, stress and spelling;
- **grammar habits**: order, compounding or suffixing, favored affixes;
- **themes and motifs**: weights over the concept table (sea roads, winter, oaths, birch and iron), and which concepts make a boast, a blessing or an insult;
- **customs**: how people are named (Section 3), and how readily the culture names places after persons.

A palette never holds a god, hero, story or sacred term. Its file lists what it must not produce, and the filters read that list (Section 4).

**Rings of strangeness.** The home continent's core is Norse in spirit, its neighbors draw on related northern and old European traditions, and distant lands draw on broader inspirations. The seeds complicate one part of the brief: on seeds 1983 and 7, one landmass holds over 90% of the land, so a rule keyed to continents would make nearly the whole world Norse. I recommend measuring distance by **travel** from a home seat, over roads and sea lanes, and dividing the world by share of its people, so that every seed gets every ring (D-981).

| Ring        | People nearest first | Palettes                                                                 | Character of the sound and grammar                                                                                                                     |
| ----------- | -------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 Home      | 30%                  | Norse                                                                    | stress first, consonant-rich, modifier-first compounds; sea, winter, iron, oath, kin                                                                   |
| 1 Neighbors | 30%                  | Finnish, Celtic, Slavic, Baltic: two or three per world                  | vowel harmony and long sounds; head-first names and soft consonants; palatals and adjectives; short case-like endings; lake, birch, mist, honey, amber |
| 2 Far       | 25%                  | ancient Mediterranean, Anatolia, the steppe (D-991), chosen by landscape | rhythms and orders the home languages do not use                                                                                                       |
| 3 Farthest  | 15%                  | built from typology, with no single tradition behind them                | the longest reach from the home sound                                                                                                                  |

A sea crossing moves a people out by one ring. Palettes attach to founding peoples at the start of history, by the place where each begins. Peoples then migrate and take their languages along, so the gradient at the present day is blurred, with islands of strangeness close to home that have a story behind them.

**Strangeness is a number.** It rises with the ring and pulls five levers: the distance of the sound inventory from the home language, the share of echo morphemes (high at home, none at ring 2), grammar order, name length, and how often the game leads with a translation.

**Echo morphemes** (D-982). _Moor_ in _Kessmoor_ is close to English, and that closeness lets a player guess at wetlands. I recommend a short hand-written set for ring 0, about 30 landscape and settlement words that rhyme with Germanic ones without copying them, each reviewed by Niklas. Everything else is coined. The existing endings that are real morphemes (_-by_, _-stad_, _-ness_) leave Nornir with the syllable generator.

**Living traditions.** Finnish, Celtic, Slavic and Baltic cultures are alive, and so are many that rings 2 and 3 might draw on. For these the palette uses landscape and general themes only. Two rules make this checkable: every palette names its sources and exclusions in its file, and where a tradition is living, its sacred vocabulary goes on the exclusion list before the palette is used. For ring 3, I prefer typology to a tradition: "open syllables, vowel-heavy, reduplication" describes a sound and borrows from nobody in particular.

### 3. Name types and patterns

A **pattern** is a template over concepts and entities, with conditions on facts. "Quality + ford" requires a crossing in the graph. "Animal + ridge" requires a range where that animal lives. **Every gloss is true when the name is given.** It may stop being true later: a Stonemarsh that was drained in the third century is a small discovery, and the record can explain it.

**Places.**

| Type             | Typical patterns                                         | Gloss and example                                              |
| ---------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| Settlement       | terrain + head; founder + home; quality + society word   | native name first: _Garress_, "old ford"                       |
| River, lake      | old one- or two-part words; often from an earlier people | native + English term: "the Anru", from the ancestor's _river_ |
| Mountain, range  | shape, color, weather; a person or deed for a few        | _Rostorv_, "red ridge"                                         |
| Pass             | quality, danger, or what lies beyond                     | English for passes on main roads: "the Widow's Stair"          |
| Forest, wetland  | tree, animal, light, reputation                          | "the Ashen Wood" if it burned                                  |
| Ruin             | the archaic form, or what the living call it             | _Kestamora_; "the Drowned Hall" to the shepherds               |
| Zone, landmark   | English gloss first, native name behind it               | "the Ashen Ford"                                               |
| Building, bridge | patron, function or donor; inns by a sign                | "the Hall of Nine Oaths"; "the Lame Heron"                     |

A colliding village takes a qualifier, as villages do: Upper and Lower, Old and New, or a river's name.

**People.** A given name is one or two morphemes with a wish or a birth circumstance in it, worn down until the meaning is faint. The culture's custom decides the rest: patronymic, matronymic, either by the parent's standing, clan name, house name or home village. Dynasties take a founder's name or a seat, and rulers reuse the names of admired ancestors, so a line of kings reads as a line.

**Epithets are earned.** An epithet cites a chronicle event or a recorded trait. "Oathbreaker" requires a broken treaty in the record; "the Red" requires red hair, or a battle whose entry says why. An unearned epithet fails the build check. Epithets change: a queen may be "the Young" at twenty and "the Unburied" after her death.

**Factions, realms, religions, ships.** A realm is named from its people, its seat or its founder. A faction takes its form from the bloc that made it and the shard it serves (D-205): a covenant, a court, a league of holds. A religion takes the name of a practice or a vow, with the aspect it honors described rather than named after any real deity. Ships are named by owner and custom: a merchant republic names ships after debts paid, a northern jarl after beasts.

**Items.** The five rarities keep the structure `itemName` has, and proper names become references to recorded entities.

| Rarity    | Pattern                                    | Example                                         | Provenance                                   |
| --------- | ------------------------------------------ | ----------------------------------------------- | -------------------------------------------- |
| Common    | state + stuff + noun                       | "Worn Leather Gloves"                           | none beyond the pattern                      |
| Uncommon  | quality or trim + material + noun          | "Seasoned Oak Shield"                           | material and its region                      |
| Rare      | quality + noun + "of" + place of making    | "Keen Sword of Garress"                         | a settlement with a forge                    |
| Epic      | maker's or owner's name + noun             | "Hreska's Gleaming Helm"                        | a person in the record                       |
| Legendary | a name in the maker's language, and a deed | "_Askress_, the Blade That Held the Ashen Ford" | a maker, a chronicle event, a line of owners |

**Mobs.** Wildlife takes descriptive English names from biome, aspect and body: "frost-maned wolf", "reed-backed boar". The parts have conditions, so nothing frost-maned lives in a jungle unless an ice shard is near. A few mobs are named, and each named mob exists because of an event: the wolf that emptied a hamlet has the name the survivors gave it. The chronicle limits how many there are.

### 4. Filters and safeguards

**Filters run at four points**, because each catches what the others miss: when a **root** is coined, when a **word** is composed (bad strings appear across a seam between two innocent roots), when the **full text** is assembled ("Mount" plus a stem), and when a **sound law** runs.

The last case has a twist. A law can turn a harmless old name into an ugly one, and a law cannot be redrawn for one word without breaking the regularity. Real speakers have the same problem, and they solve it by avoiding the word: they swap in a synonym. The system does the same and records the replacement as taboo avoidance, so even the filter leaves provenance.

**Pronounceability and length.**

- A word has at most 12 letters and four syllables; a map label has at most 28 characters. The deed of a legendary item is longer and wraps.
- Clusters follow the language's own rules and a global cap of three consonants; a doubled letter counts once.
- A name may not contain three identical letters or a sequence English readers reliably misread; the list is part of the spelling map.
- Rings 2 and 3 may be strange and must still be sayable: the check applies to all.

**Uniqueness by scope.**

| Entity                                              | Unique within                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| Continents, oceans, realms, cities, legendary items | the world                                                                      |
| Zones, towns, ranges, rivers                        | the continent and its neighbors by sea                                         |
| Villages, hamlets                                   | 100 km; within one zone they also differ by two letters or more                |
| Rulers                                              | the realm, with ordinals or epithets                                           |
| Other people                                        | not enforced; real villages have two Karins, and the patronymic separates them |

**Offensive words** (D-976, D-988). The filter covers at least English, Danish, Norwegian, Swedish, Finnish, German, Dutch, French, Spanish, Italian, Portuguese, Polish, Czech, Turkish and romanized Russian. A name fails on a listed word as a substring (four letters or more), as a whole morpheme (three letters or fewer), or as a near-miss. Near-misses are caught in two ways: a sound fold that maps spellings with one pronunciation together (_c/k/q_, _ph/f_, _y/i_, doubled letters), and one edit of distance for listed words of five letters or more. False positives cost nothing, since the generator draws again. The lists live in the repository encoded, as `nameCheck.ts` stores its own.

**Real names.** Four more lists, matched whole after folding, with one edit allowed for the last two: real places, real given names and surnames, figures of myth and religion, and names of games, franchises, characters and brands. The myth list matters most for the palettes, because the closer a palette's sound comes to a tradition, the likelier it is to rebuild one of that tradition's names by accident. A common-word list keeps _Those_ and _Thin_ off the map.

**What the filter cannot promise.** No list of trademarks is complete, and a match against a list is no legal clearance. The filter reduces risk for generated names. The names Niklas publishes under (the game's own, a sample world's in marketing) deserve a search by a person.

### 5. API and data

**Where it lives** (D-979). A new layer, `apps/nornir/src/naming/`, headless and below `history`: it imports only `@nickelm/wanderglobe/core`, and `history`, `game` and the app import it. It belongs to Nornir because its palettes are this game's taste. A different game on the same world would want its own; the engine keeps its syllable names as neutral defaults for such a game (D-980).

**Two ways to ask.**

- `coin` registers a name. The historian, the director and the generators use it for everything that exists in the record. It checks uniqueness against the names already registered in scope.
- `derive` is a pure function of the entity's key and stores nothing. The population sampler uses it for adventurers nobody has met (D-161). It cannot check uniqueness, because the answer would then depend on who was searched first.

```ts
interface NameRequest {
  entity: EntityKey; // 'settlement/412', 'person/17/3', 'item/88'
  type: NameType; // settlement, river, ruin, ruler, faction, item, mob, …
  culture: CultureId; // who gives the name
  era: WorldYear; // when they give it
  scope?: ScopeId; // where it must be unique; from the type by default
  facts?: FactSet; // what is true of the entity: terrain, biome, events, maker
  meaning?: Meaning; // concepts or an event the name must express
}

interface Name {
  id: NameId;
  entity: EntityKey;
  text: string; // what the game shows by default: "the Ashen Ford"
  native: string; // "Askress"
  gloss: string; // "ash + ford"
  translation: string; // "the Ashen Ford"
  language: LanguageId;
  era: WorldYear;
  morphemes: readonly Morpheme[]; // concept, root, surface form, language of origin
  provenance: Provenance;
}

interface Provenance {
  namer: CultureId | EntityKey; // a people, or a person
  reason: FactRef | EventRef; // the crossing in the graph, the battle in the chronicle
  pattern: PatternId;
  from?: { name: NameId; how: 'worn' | 'adopted' | 'translated' | 'reinterpreted' | 'taboo' };
  attempt: number; // which draw passed the filters
}

interface NamingService {
  coin(request: NameRequest): Name;
  derive(request: NameRequest): Name;
  rename(entity: EntityKey, request: NameRequest): Name; // the old name stays in the history
  formAt(name: NameId, era: WorldYear): string; // "Kestamora" in year 300, "Kessmoor" now
  history(entity: EntityKey): readonly Name[];
}
```

**Determinism.** The _n_-th draw for an entity comes from `rng(worldSeed, "naming").fork(language).fork(entity).fork("try/" + n)`, and the first draw that passes wins. A `derive` result therefore never depends on the order of requests. A `coin` result depends on earlier names in its scope only; the historian's order is itself deterministic, so the same seed gives the same names. A new entity in one scope cannot change a name in another. A `NAMING_VERSION` joins the history cache's key, so a changed palette regenerates histories and never touches the physical world.

**Storage.** Languages, laws and the registry of coined names are part of the history record, cached with the world. The registry keeps one entry per name: entity, language, era, pattern, morpheme ids, attempt, provenance and text. At about 100 bytes each, 60,000 names (settlements, features, zones, rulers, works) take about 6 MB. Saves hold only names made in play: a hero who has been met, an item found, a hamlet refounded. A derived name moves into the save the first time the player sees it.

**The world's default names** (D-980). The historian coins a name for every named thing in the graph. The graph itself stays untouched, digests included, and the map, the HUD and the settlement planner read names through an overlay keyed by entity: a game's name where there is one, the engine's default otherwise. That overlay is an engine change and so a world-track package (P-053.7).

**Inspection.** Any name on screen can answer what it means, who gave it and when, and what it was called before. The panel is phase 6 work, or earlier; the data is complete from the first package.

### 6. Verification

**A name viewer.** A page, `names.html`, beside the gallery and the proving ground, and a headless twin in `apps/nornir/tools/naming/` that writes `tools/out/names-<seed>.md`. Both show, for a seed:

- the family tree with the date of each split and each sound law;
- a language's card: inventory, spelling, grammar, lexicon by field;
- 50 sample names per culture and type, each with gloss, morphemes and provenance;
- one gloss across all languages in a row, as in the table of Section 1;
- the filter's report: what each list rejected, per language.

Until the culture layer exists, both run on a **stand-in history**: a fixed tree of peoples, splits, takeovers and a few chronicle events laid over a real seed's graph. P-027's prototype uses stand-ins the same way.

**Automated checks**, in `npm test` for the seeds 1983, 4 and 7, with a longer soak in the tools.

| Check            | Passes when                                                                                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provenance       | every name has a language, era, meaning, entity and reason; its text recomputes from its morphemes and laws; no default name of the engine is left                                             |
| Truth            | every place name's gloss is licensed by a graph fact or an event at its era; every epithet cites an event or a trait                                                                           |
| Distinctness     | a letter-trigram classifier, trained on 500 names per language, assigns unseen names to the right family at least 85% of the time and to the right language at least 70%                       |
| Relatedness      | distance between two languages' trigram profiles rises with their distance in the tree (rank correlation of 0.6 or more), so sisters sound closer than strangers                               |
| Strangeness      | a language's distance from the home language rises with its ring                                                                                                                               |
| Filter coverage  | every listed word is rejected, and so is every variant a generator derives from it (case, doubling, fold, one edit); a soak of a million names has no hit under an independent, slower matcher |
| Filter pressure  | each language passes at least 70% of its draws; below that, its inventory collides with real words too often and the palette needs work                                                        |
| Determinism      | two runs agree byte for byte; `derive` agrees in shuffled order; an entity added in one scope changes no name in another                                                                       |
| Pronounceability | no name breaks the length, syllable and cluster rules                                                                                                                                          |

Automated checks cannot tell whether the names are good. Each package that changes how names sound hands over a page of samples, and Niklas reads them aloud.

## Work packages

They open phase 3, before the historian's culture layer and before every other phase-3 package (D-978). Each takes a `WP-3.<n>` id when the phase opens (D-157). Six run on the game track, in order; the seventh runs on the world track beside them.

1. **P-053.1 The language core.** The `naming` layer with its lint rules; the concept table; inventories, syllables, stress, spelling, lexicon, compounding and glosses for one language at a time; the two ways to ask, on an in-memory registry; `nameCheck.ts` moved in as the first filter. _Done when:_ on three seeds, a generated language names 1,000 test entities, each gloss recomputes from its morphemes, the determinism and pronounceability checks pass, and a headless report shows the lexicon and 50 names.
2. **P-053.2 Filters and lists.** The five kinds of list with sources and licenses, encoded; the sound fold and near-miss matcher; the four filter points; scopes of uniqueness. _Needs:_ 1, D-986, D-987, D-988. _Done when:_ filter coverage passes and the million-name soak has no hit.
3. **P-053.3 Families and palettes.** The palette format; the Norse palette, the four neighbors and three for the farther rings; `found`, `split`, `shift` and `borrow`; the law catalog; archaic forms; taboo avoidance. _Needs:_ 1, 2, D-981, D-982, D-990. _Done when:_ distinctness, relatedness, strangeness and filter pressure pass on ten seeds, and Niklas has read a page of samples per palette.
4. **P-053.4 Name types and patterns.** Patterns for places, people, factions, realms, religions, ships, buildings, items and mobs; conditions on facts; epithets from events; `itemName` on recorded makers, places and deeds, with `phonemeNameSource` retired. _Needs:_ 3. _Done when:_ the truth check passes on the stand-in history, and the gear tests pass on the new source.
5. **P-053.5 The service and the record.** The registry with provenance, renaming and `formAt`; storage and `NAMING_VERSION`; the four outcomes of a takeover; every named thing in the graph named from the stand-in history. _Needs:_ 4, D-989. _Done when:_ provenance passes with no default name left, and a record written, cleared and regenerated is identical.
6. **P-053.6 The name viewer.** `names.html` and its headless twin, as in Section 6; it works on a phone. _Needs:_ 5. _Done when:_ Niklas can open a seed, follow a word from the ancestor to its daughters and inspect any name.
7. **P-053.7 Names from the game on the map** (world track). A name overlay by entity in the map's labels, the HUD's facts, the places list and the settlement planner's landmark names. It adds an entry and leaves the graph and its digests alone. _Needs:_ D-980. _Done when:_ a test overlay renames a range, a town and its market on the map and in the world view, and without an overlay nothing changes.

The historian's culture layer then replaces the stand-in history with real peoples and calls the same service.

**Where this moves earlier decisions.** D-165 calls the population prototype the first package of phase 3. It now follows the naming packages. Its purpose is untouched: it still precedes all other adventurer work, and its heroes get their names from `derive` rather than from a stand-in. P-026's four packages, which edit mostly the engine, may run on the world track after P-053.7.

**The design document** (version 0.10). Section 5 gains a paragraph on languages and provenance, and Section 12's sentence on gear names points to it. P-013 is absorbed: its "naming and language specialist" becomes the director's use of this service.

## Open questions

Answered 2026-12-23: Niklas accepted every recommendation below.

1. **How much of the languages does the player see?** (D-983) (a) Nothing beyond the names. (b) A gloss on inspection. (c) A glossary that fills as the player travels: after the third _-moor_, the word "marsh" appears in it. (d) Languages as a skill with game effects, such as reading an inscription. Recommended: (b) from the start and (c) in phase 6, since (c) turns the naming system into discovery (Pillar 4). (d) needs a proposal of its own.
2. **How do translated and native names appear together?** (D-984) Recommended: one label at a time. Settlements, people, rivers and ruins show the native name; zones, landmarks, passes on main roads and legendary deeds show English; the other form appears on inspection. A first visit may show both, large and small: "The Ashen Ford", with _Askress_ beneath it. A map toggle is cheap once the data exists.
3. **What is home, and when is it chosen?** (D-981) The culture layer needs a home seat before the director exists, and each faction has its own start (Section 8 of the design). Recommended: a seeded rule at the opening of history picks the seat from the coldest temperate, well-peopled region of the largest landmass, and the director later prefers a start in ring 0. A player who picks a faction from ring 2 then starts among strange names, which I think is right.
4. **Echo morphemes or pure coinage?** (D-982) Recommended: about 30 echoes in ring 0, none beyond ring 1.
5. **Which inspirations for the far rings?** (D-991) The brief leaves them open. Recommended: ring 2 from cultures of the ancient Mediterranean, Anatolia and the steppe, ring 3 from typology alone. The choice sets the tone for about 40% of the world's people.
6. **Diacritics?** (D-985) Letters such as _ø_, _š_ and _ä_ would give each language a face of its own. The label atlas has none, and many players cannot type them in a search. Recommended: ASCII first, with the spelling map ready for a second, accented form.
7. **How strict is "no real person names"?** (D-986) Taken literally it rejects _Maren_, which P-027 uses as an example, and most short, pleasant names. Recommended: reject every given name and surname on the lists for major languages, and measure the cost in P-053.2; if a language loses more than half of its short names, limit the list to common names.
8. **How many languages does a world have?** (D-990) D-062 says a few flavors. Families need more. Recommended: three to five families and eight to fourteen living languages, plus the dead stages that ruins need.
9. **Do names keep changing during play?** (D-992) A new age (D-212) adds centuries, so languages should shift again. Within one game, recommended: no.
10. **Script.** (D-992) Do cultures have writing of their own on gates and gravestones? It would suit the ruins. It is a visual question, and I would park it.

## Decision

2026-12-23, Niklas, in the brief: the principle (D-972), generated languages with families (D-973), mythic palettes (D-974), name types and patterns (D-975), filters (D-976), a deterministic service with stored provenance (D-977), and the packages at the start of phase 3 before the culture layer (D-978).

The same day Niklas accepted the recommendations ("Accept your recommendations and merge to main"): D-979 to D-992.
