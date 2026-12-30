# The character import

Everything under `apps/nornir/assets/characters/` is made here (P-051, `apps/nornir/docs/proposals/P-051-character-and-animation.md`, section 7): from five CC0 packs, from specs of our own, and from models anyone adds. `src/game/character/manifest.ts` says what comes out. Where the packs come from is in `THIRD_PARTY.md` at the root.

## Run it

Unpack the five zips, each into a folder named by its id in `packs.json` (`ual1`, `ual2`, `bodies`, `outfits`, `props`), outside the repository. The tools say so when one is missing or another edition; to move to a new edition, put its `sha256` and `contents` into `packs.json` and look at everything again. Then, from the root:

```
PACKS=<that folder> npx vitest run --config apps/nornir/vitest.tools.config.ts \
  tools/characters/import.preview.ts
```

It takes five to eight minutes and gives the same bytes every time. `FROM=skinned` starts at a step and keeps what is before it: `textures`, `rigCheck`, `clips`, `skinned`, `rigid`, `manifest`. After it:

```
npx vitest run apps/nornir/tests/characterAssets.test.ts
npx vitest run --config apps/nornir/vitest.tools.config.ts tools/characters/look.preview.ts
```

The second draws contact sheets from the committed files to `tools/out/characters/` (`SHEETS=outfits,poses` for some). Look at them: most mistakes in a garment pass every check. Look at it bent as well (sprint, crouch, sit, arms raised): in a sheet's cell `clip` and `at` pose the figure, `bone` and `size` bring the camera close, and `holes` paints back faces green, which is a hole wherever a mesh is not double-sided.

Three more tools help with a doubt: `skinCheck.preview.ts` counts where skin comes through the packs' clothes in hard poses, `clipsLook.preview.ts` draws the libraries' clips and `authoredLook.preview.ts` our own.

The drawn character (`src/app/character/`) has its own three: `figure.preview.ts` draws a cast through the engine's world view and a plain scene (`VIEWS=`, into `tools/out/figures/`), `figureBench.preview.ts` times 31 of them, and `motion.preview.ts` films the player's movements on the proving ground (`MOVES=`, `PEOPLE=`, `WEAPON=`, `EYE=`, into `tools/out/motion/`). `MOVES=set,shots,life,rests,bench,emotes,dies,round` are the weapons' sets, the bow's shots, the acts, the emotes, the death and circling a foe, `MOVES=blows` four plain blows, nine pictures each; `OFF=shield|focus|oneHanded` (the last is a weapon in each hand), `WEIGHT=`, `FRAME=` and `KEY=` choose the rest of the outfit. `MOVES=set` and `dies` of the troll and the dvärgar show first where a weapon goes through a body or the ground. `VIEWS=shade` and `skins.noon` to `skins.night` are the ones to look at after a change to the material, `VIEWS=heads,heads.back,heads.far,eyes` with `W=3200 H=1600` after one to the textures of hair, brows and eyes (`SIZE=touch` for a touch screen's, `OUT=` another folder to compare with).

The first foes (WP-2.161) have `foes.preview.ts`: the proving ground's own hosts of the foes and the wolves over their rules, beside the default människa, into `tools/out/foes/` (`SHOTS=kinds,peoples,many,bands,dozen,rageddozen,spots,rage,shape,shapefall,hamnfight,charge,stagfight,brandish,blows,beside,draug,night,fall,troll,bjara`; `OUT` another folder; `W`, `H` a tile's size; `SIZE=full`; `WOLF=blocky`). `kinds` is a picture a kind, at rest and roused; `peoples` the rövare of the peoples in a row (`W=1500 H=560`), each people in its own colors; `many` eight draws each of the vättar who rob, the draugar by day, the bärsärkar, the ulvhednar, the galtbärsärkar, the huskarlar and the människor who rob, 10 m from the eye, and of the trolls, 20 m off (`W=1800 H=560`), the one to look at after a change to a kind's looks (`src/game/foes/looks.ts`): every vätte must read as an old one at first sight, and a draug by day as no rövare; and `bands` the dvärgar, the alver and the vättar who rob, at rest, at the människa, and once one is badly hurt; `dozen` and `spots` the mixed dozen drawn up and at its places; the others are strips of the bärsärk's roar and rage (`barsark-rage-near` looks at its hands and its hide), a whole fight in which it goes into its bear and out of it, 5 m and 30 m from the eye (`shape`), its fall as the bear (`shapefall`), the howl or the roar step by step (`brandish`), three blows of a rage a twentieth of a second at a time (`blows`), a fight of each of `PEOPLE` (`hamnfight`), a bärsärk, an ulvhedin, a galtbärsärk and a huskarl side by side from 4 m and 30 m, calm and in their shapes (`beside`), the dozen on the människa with both bärsärkar in their shape (`rageddozen`), the draug's rise and dissolve, a rövare's fall, the troll's blow, the bjära's hare, ball and unraveling, and the ruin under the page's Night. `KIND=ulvhedin` has the ulvhedin and its wolf in the strips of a rage, `KIND=galtbarsark` the galtbärsärk and its boar, so near that it does not charge, and `KIND=huskarl` the huskarl and its stag. `charge` films that: the roar, the change, the rush from `FAR` m (15) and the first blow of a galtbärsärk of each of `PEOPLE`, a tile every `STEP` s (0.05), from beside its way, as the player's camera sees it (`-chase`) and from close beside it (`-near`). `stagfight` films a huskarl of each of `PEOPLE`, badly hurt, who turns into the stag as it fights on. The console says what every tile shows: the foe's state and mood, its figure's states, and how high its hips and feet are.

Two tools look at the clothes. `gear.preview.ts` draws sixty generated outfits as sheets into `tools/out/gear/` (`SHEETS=culture.0,culture.1,culture.2,faction,trolls,rarity,wear,far,hung`): what a culture and a faction look like as a set, what each rarity adds, wear and trims near and far, and everything that hangs, from behind. `names.txt` beside them lists what the pieces are called. `checks.preview.ts` measures and writes `tools/out/characters/checks.md`: the skeleton of every file and clip, how far feet slide on flat ground, on slopes and in blows, how deep what is held goes into who holds it, how much shows through what lies over it, the clips each state lacks, triangles, sizes and time (`CHECKS=skeletons,feet,held,outfits,pairs,states,costs` for some, `ONLY=troll` the outfits whose names have it, `TAG=before` into a folder of its own to compare with). After a change to a garment, its weights or a rank, run `CHECKS=outfits` (three minutes) before and after. What is held is measured as `figure.ts` draws it, turned out of the legs and the hips by `src/app/character/abody.ts` by 15 degrees at most: after a change to a blow, a spell or a stance run `CHECKS=held` (half a minute for all peoples) and look at the time spent over 25 mm, since a clip that swings a staff right through a thigh still crosses it for a few frames; `CLEAR=0` measures the clips as they are, and `checks-held.png` draws the worst. `tests/characterChecks.test.ts` holds short versions with bounds.

The page `gallery.html` shows every clip, change of state, weapon class and outfit on all six peoples, on uneven ground, and measures a crowd (`?bench=31`). `node apps/nornir/tools/characters/gallery.shots.mjs [clips|fights|armor|items|peoples|body|actions]`, after `npm run build`, lays all of it out on contact sheets in `tools/out/gallery/`, with an `index.html`, and fails on an error, a missing clip or an empty picture; `BENCH=31` runs the bench. Both read what there is from the manifest and the role table, so a new clip, state or item type needs no entry there; a new state needs a cue in `src/app/character/gallery/program.ts`, and a test says so.

## The files, and how they load

A page fetches what its characters wear, hold and do, and no more. `files.ts` says which file holds what:

| Folder      | A file for each                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `skins/`    | body with its eyes and brows, people's own body, head of hair, beard and garment, for each frame                                                                                                                                                                                                                                                                           |
| `rigid/`    | family: the first word of a part's id (`sword`, `shield`, `buckle`)                                                                                                                                                                                                                                                                                                        |
| `clips/`    | `base` (all that anybody on foot needs, bare fists included), weapon class, `cast`, `life` (sitting, gathering, talking), `emotes`, and `spare`, which only the gallery shows; `troll.` and one of these is the troll's own; `dual` (a weapon in each hand, its spells included), `frenzy` (the bärsärk's roar, the ulvhedin's howl) and `draug` come only with such a foe |
| `textures/` | image of a texture set                                                                                                                                                                                                                                                                                                                                                     |

- **Names.** Each file has a digest of its content in its name and never changes under it. `manifest.json` lists the names and is asked for anew at every start, so a page never mixes two editions. A page left open over a deploy may miss files it has not fetched yet; they count as missing until it is loaded again.
- **Packing.** A `.glbz` is a gzipped GLB: GitHub Pages packs JSON and scripts on the way, but no GLB. `readPacked` in `files.ts` opens one, `zcat` as well.
- **Order.** `src/app/character/figure.ts` fetches the body, what is worn and `clips/base` first and shows the character with them, then the clips of its weapon. When the page is idle, `player.ts` fetches spells and `life`, but not on a touch screen or a link with Save-Data. The emotes come when the menu opens. The creator fetches a choice while it is pointed at.
- **Stand-ins.** A clip that is not there is stood in for by the role table's fallbacks (`src/game/animation/roles.ts`); all of them end in `clips/base`, so a new role needs one that does.
- **Missing files.** A piece whose mesh or texture does not come is left out before the plan is made, so what it would hide stays. It is asked for again after 20 s, then after twice as long each time up to five minutes, and put on when it comes (`fetches.ts`). A connection that breaks is tried once more after a moment, before anybody is told, and a file that was no good (a server's own page, a picture cut off) is asked for past the browser's cache. Without the body, or a people's own one, the old look stays, and before there is one the plain figure; the page tries again by itself.
- **A worker that dies** is replaced by another with the same manifest, which gets the open questions once more (`workerLink.ts`).
- **The head's set.** The pack `bodies` paints eyes, brows and hair on three images of their own (`T_Eye_Brown`, `T_Hair_1`, `T_Hair_2`). They lie on one set, `head`, so that a character holds one layer for them and not three: `texturesHead.ts` has the cells, the second hair sheet whole at two thirds of its size, the islands of the first at their own, and the middle of the eye's image at twice its 256 px. The import moves the meshes' UVs into the cells and says so when an island lies in none. A new head of hair from one of the sheets needs its islands in a cell; one with an image of its own needs a cell in what is free, at the bottom between the beard and the eye. The eye wants its two texels for one: at its own size the iris gets a ragged rim.
- **Memory.** The worker keeps the packed files and up to 16 MB of decoded meshes (8 on a touch screen). The texture arrays on the GPU grow with the sets in use, 11.2 MB each or 2.8 on a touch screen (`textures.ts`): a desktop takes mask and surface at 1024 px, a touch screen both at 512. `?surface=512` in a page's URL takes the surfaces at half size, 7 MB a set, to compare; `SURFACE=512` does the same in the figure tool.

## Add a rigid part

A blade, a shield's face, a buckle: `specs/README.md`. No packs are needed to try one, only to write the files.

## Add a garment of our own

Garments lie in `garments/*.json`. A garment is a list of pieces; `garmentSpec.ts` explains every field.

- `wrap`: rings laid round a limb (`trunk`, `cape`, `head`, `arm`, `thumb`, `leg`, `foot`). `profile` is a list of `[place, distance]`. A place counts the limb's joints (`KNOTS` in `garmentSurface.ts`): on the trunk 2 is the knee, 4 the waist, 6 the shoulders. The distance in meters is from the body and from what `over` lists. One spec fits both frames and both builds. A `cape` goes over trunk and upper arms while the arms hang (`garmentHang.ts`), so that it falls right on someone standing.
- `skin`: the body's own surface moved outward, by region. For gloves and hose.
- `shoe`: a sole and an upper for each foot (`garmentShoe.ts`).
- `studs`: rivets.

What a garment covers whole is left out of the body and of the garments beneath it: that is measured, and `hides` adds a region of which a little could be seen. Never give `hides` to a cape: it lifts with the arms, and there is a hole under it.

Edges are `roll`, `plate`, `hem` or `cap`. `around` opens a wrap, `lames` cuts it into overlapping plates, `folds` and `hang` make a skirt, `bands` add trims. `weights` says what bends it: the skin's own, a whole ring or plate at once, named bones, or a skirt that follows the thighs (`within` says how soon; a small one keeps thigh plates inside; `split` is how far from the middle a leg has its side to itself, narrow for the parted halves of mail and plate, wide for a skirt in one piece, which a leg then lifts and pushes as a whole, and with two numbers wide at the thighs and narrow at the calves; `knee` is where the calves take over, for one that ends below the knee). A cloak needs no more than the skin's own weights: below the waist `src/app/character/cloak.ts` swings it.

1. Copy the garment closest to it and give it a new `id`. `types` and `slot` are those of the item catalog; the item generator picks it up by them.
2. Once: `PLAIN=1 PACKS=… … tools/characters/skinned.preview.ts` leaves the bodies and packs' clothes for step 3.
3. `ONLY=nornir.robe … tools/characters/garments.preview.ts` makes it in half a minute; `DRAFT=1 SHEETS=garments … tools/characters/look.preview.ts` draws it.
4. Run the import from `FROM=skinned`.

Put `this` into `over` for a trim that lies on the garment's earlier pieces. List what will really be worn under it, and no more: each entry pushes it further out.

## Change the troll

The troll is modeled in code, in `troll/`: a new people with a body of its own can be made the same way. `body.ts` puts the body together from rounded forms (`sdf.ts`), each hung on a bone; the surface is taken from their sum, thinned to three levels, weighted by the nearest forms, laid out on the texture (`atlas.ts`), painted (`paint.ts`, `bake.ts`) and brought into the bind pose (`stand.ts`). `hair.ts` and `garden.ts` grow strands, ferns and mushrooms on it, `kilt.ts` and `vest.ts` dress it (the hide of the kilt hangs partly on thighs and calves: `carry` says how much, and `CHECKS=outfits ONLY=troll` whether a thigh comes through), `tusks.ts` and `../beard.ts` make what a face may have. `troll/parts.ts` names the parts.

1. `troll.preview.ts` makes it alone in under a minute, from the committed bodies, and writes drafts to `tools/out/characters/`.
2. `DRAFT=1 SHEETS=troll,heads,peoples … tools/characters/look.preview.ts` draws them: four sides, walking, sitting, striking, dressed, and beside the other peoples.
3. When a landmark of its face moved, bring `FACE_LANDMARKS.troll` (`src/game/character/face.ts`) after it: `tests/face.test.ts` measures them.
4. Run the import from `FROM=skinned`.

No garment made for the other bodies fits it. Its record in `src/game/character/peoples.ts` says so once for all: with `forbidden.others` a people wears only what names it in `peoples`, and `forbidden.slots` are the slots it has nothing for. What is held or hung on the back is not asked.

## Change the firbolg

The firbolg has a head of its own on the common body, modeled in code as the troll's is, in `firbolg/`: `head.ts` has the forms of the woman's and the man's (`SHAPES`), `paint.ts` their colors, `make.ts` the surface, the atlas and the three levels. Its throat lies on the common neck, which takes over 4 mm under the common head's rim. A people that needs only a new face can be made the same way: every garment fits it.

1. `firbolg.preview.ts` makes both heads alone in under a minute, from the committed bodies, and writes drafts to `tools/out/characters/`.
2. `DRAFT=1 VIEWS=firbolg.dressed,firbolg.faces.215 … tools/characters/figure.preview.ts` draws them; `plain` is without hair, `hats` under hoods and helmets, `close` near, each with the degrees it is turned.
3. When a landmark moved, bring `FACE_LANDMARKS['firbolg.masculine']` and `['firbolg.feminine']` after `firbolgMarks`. Hair, beards, hats and helmets come to its larger skull by one stroke, `HEAD_FITS`, both in `src/game/character/face.ts`.
4. Run the import from `FROM=skinned`.

## Add a shape

A shape (P-056, _björnhamn_, _varghamn_, _galthamn_, _hjorthamn_) is a beast on two legs that stands in for a person and all it wears, and leaves it its weapons. Its record is in `src/game/character/shapes.ts`: names, proportions, carriage, coats, what is still seen of the gear. It is no people: the creator does not offer it and no save holds it. `CharacterFigure.setShape({ id: 'bear', fur: 'black' })` goes into it and `setShape(null)` out of it, in the middle of a step or a blow, which goes on in the other body; `fetchAhead(…, { id: 'bear' })` has its files there before a fight, and nobody else fetches them.

It has no size of its own (D-1029): the beast stands as tall as whoever takes it, with that one's sliders, from a vätte's 0.95 m to a troll's 3.2 m, on one body file. The record's lengths are those of a beast of `made` m, the height it was modeled at; `inShape(shape, fur, bearer)`, `capsuleInShape` and `eyesInShape` bring them to the bearer's. Its pace is its bearer's too. What it holds stays as large as it was in the bearer's hands, but no larger than `held.size` allows the paws: at 1.15 a troll's stays as it was, a människa's and an alv's lose a tenth, a vätte's a sixth and a dvärg's a quarter, or a blade swings through the belly. The wolf's 1.05 keeps the staff's butt out of its thigh.

How long a shape lasts and how long until one may be taken again is a rule of the fight: `SHAPE_RULE` in `src/game/combat/shapeClock.ts` for the bärsärk's three (30 s, 300 s) and `STAG_RULE` for the huskarl's stag (30 s, 1800 s, D-1205). Every hit of whoever is in one of the three is critical (`IN_SHAPE`: a tenth to the whole of the blow on top), and what each is good at is its row of `SHAPE_GIFTS` beside it: the bear's weapon strikes 1.5 times as hard, and the wolf has a third of haste, so that its auto-attack comes 1.5 times as often; the boar has one charge each time it is taken (D-1070), and the stag has a fifth more health and nothing else. A charge is drawn by `ActorDrive.charging`: the record's `rush` is what it adds to the carriage, `ANIMATOR_TUNING.charge` the lean and the stride, whose feet are not held to the ground; `app/proving/chargeDust.ts` raises the dust along its way. A `ShapeClock` keeps both for one fighter, foe or player.

A foe goes into one by its kind's looks (`shape` of `KIND_LOOKS`, `src/game/foes/looks.ts`): its coat is drawn from its own seed, and the hide on its back is dyed after it; with `kilt`, as the ulvhedin's, a troll's own kilt too (`foeKilt`). The rules say when (`Foes.setShape`, the `shape` event; the bärsärk's, the ulvhedin's and the galtbärsärk's `rage.turn` s into the roar, the huskarl's `huskarl.turn` s after it bellows), and the capsule that the blows, the picking and the ring go by is the shape's while it lasts. The page builds the beast as a second figure when the foe is placed (`app/proving/shapeTwin.ts`), and the two change over in a swirl of dust and fur (`shapeSwirl.ts`). The weapons stand out of the dust, so they are never thinned: they are the person's until the middle of the change and the beast's from there (`CharacterFigure.heldDissolve`). `proving.html?shape=bear.black` draws the player's character in one, to look at.

The beasts are modeled in code, in `beasts/`, with the troll's tools (`troll/sdf.ts`, `atlas.ts`, `bake.ts`, `hair.ts`, `stand.ts`):

| File          | What it has                                                                                                                                         | Whose      |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `body.ts`     | The body from the neck down in the measures of a `Build`, the bear's without one, its paws, and where claws grow                                    | all        |
| `coat.ts`     | Sowing tufts evenly over a mesh by a rule (`Tuft`), and fur combed along the way it lies, as paint, with the same tufts painted under the real ones | all        |
| `locks.ts`    | What a tuft looks like: locks of uneven length, dark at the root, cut out of a flat card by the mask's alpha; and the cards laid over the body      | all        |
| `features.ts` | Teeth and eyes                                                                                                                                      | all        |
| `hide.ts`     | The paint of the body with a coat's pattern (`markings`); the head's own goes over it (`HeadPaint`)                                                 | all        |
| `make.ts`     | The surface, cut into body and head at a leaning plane under the ruff; charts, strips, claws, three levels                                          | all        |
| `bear.ts`     | The bear's head: skull, snout, mouth, ears, and the places of eyes and nose                                                                         | the bear   |
| `bearCoat.ts` | Where its tufts grow and how long, ruff, tail, teeth, eyes, and the paint of its face                                                               | the bear   |
| `wolf.ts`     | The wolf's build, haunches and tail, and its head                                                                                                   | the wolf   |
| `wolfCoat.ts` | As `bearCoat.ts`, with the pattern of a gray wolf: a dark saddle with guard hairs, pale sides of the muzzle, throat and belly                       | the wolf   |
| `boar.ts`     | The boar's build, hams, hooves and tail, its head with the disc of the snout and the lips round the tusks, and the line its crest stands on         | the boar   |
| `boarCoat.ts` | As `bearCoat.ts`, with dark legs and forearms, the crest of bristles in five rows (from afar one ribbon drawn from both sides), and tusks           | the boar   |
| `stag.ts`     | The stag's build, haunches, hocks, cloven hooves and tail, its head and ears, and the lines of its antlers                                          | the stag   |
| `stagCoat.ts` | As `bearCoat.ts`, with dark legs, a mane from throat to breast, a pale patch round the tail, and the antlers, grooved and with bone at the tips     | the stag   |
| `parts.ts`    | How each shape is made (`BEASTS`), its parts, their files and their texture set for the import                                                      | the import |

1. Add its record to `SHAPES`: the proportions first, since the meshes are made in them. Four coats, each four colors: `coat`, `pale` (snout, ears), `bare` (nose, lips, pads) and `horn` (claws, and teeth, which are painted lighter, or as the head's `teeth` says). `cry` is what it adds to its carriage while it roars: the wolf puts its muzzle up, 63° at the most of it, and howls; the boar keeps its tusks to the front, 10° up where the bear has 24°; the stag bells, 26° up, with its neck to the front and its arms a little farther out, so that its antlers stay off its back and its weapons.
2. Write its head (`BeastHead`) beside `bear.ts`, `wolf.ts`, `boar.ts` and `stag.ts`, and an entry in `BEASTS` (`parts.ts`), which `makeBeasts` goes through. Two choices are made there. **A body** close to the bear's takes the common mesh, `beast.body`; one unlike it has its own `Build` and mesh, since the skin is cut in the proportions of its record. The wolf has `wolf.body`: on the bear's it was a lean slab, with no waist and no deep chest, and could be taken for a thin bear at 30 m. The boar has `boar.body`: on the bear's it had the bear's outline from the front and from behind. The stag has `stag.body`, narrow in the waist and long in the shin. Each costs whoever meets it beside the bear about 70 KB. A snout that ends farther than 0.45 m before the head's joint needs `reach` in its `BeastHead`, or the mesh is cut off there, open. **An image:** a head on the common body goes into a cell of the set `beast` (`cell`: 512 × 224 from 448 down, three free). A coat with a pattern of its own, or tufts in several tints (`strips`), needs a set, as `wolf`, `boar` and `stag` are: 320 KB, and 11.2 MB of layer on a desktop's GPU, 2.8 on a touch screen's, from the first such one until the page closes (the arrays grow and never shrink; another set may take a layer that nobody holds). Nobody loads the set of a beast that is not met.
3. `SHAPES=wolf … beasts.preview.ts` makes it alone in a minute or two (`PAINT=0` in ten seconds, the shape alone) and writes drafts to `tools/out/characters/`; `DRAFT=1 SHEETS=bear,bear.shape,bear.near,bear.head … tools/characters/look.preview.ts` draws them, and `DRAFT=1` before `figure.preview.ts` and `foes.preview.ts` puts the drafts in the place of the committed files, as the game shades them.
4. `PACKS=… FROM=skinned … tools/characters/import.preview.ts` writes the committed files, once a whole import has run in this folder. The other beasts' files keep their digests; if one moves, a common module has changed it.
5. `VIEWS=bear,bear.head,bear.paws,bear.furs,bear.far,bear.acts,bear.fight,bear.levels … tools/characters/figure.preview.ts` draws it as the game does, beside a människa and a troll, and `bear.sizes,bear.blades,bear.huge,bear.huge.far,bear.small` a bärsärk of each people beside itself as the bear; `bear.wild.vatte`, `.human` and `.troll` its walk, its blows and its roar with a weapon in each hand; `bear.grips.vatte`, `.human` and `.troll` its paws round a long haft, a staff, a bow and a shield; `bear.near.vatte`, `.human` and `.troll` it from four sides a few steps off, and `bear.furs.far` (`W=2400 H=400`) each coat from before, the side and behind at 30 m, where a thin pale tip shows as a light in the air; the same with `wolf.`, `boar.` and `stag.`, and `shapes,shapes.far` all of them beside a människa from four sides and at 30 m; in the browser `gallery.html?shape=bear.black`, or `shape=none,bear` along a row.
6. `CHECKS=held,feet PEOPLE=bear.vatte,bear.dvarg,bear.human,bear.alv,bear.troll … tools/characters/checks.preview.ts`: what it holds against its belly, and its feet, at the size of each people, the smallest vätte and the largest troll among them (`checksBodies.ts`). It plays everyone's clips on the masculine rig, and with a long haft or a bow the troll's, which go round a belly; the record's `clips` says so for each class of weapon. With a person's own a two-handed weapon went 0.22 m into the bear, and a staff 0.16 into the largest wolf's thigh. `checksGrip.ts` asks whether its fingers go over what they hold: they have to be as thick as the haft wants (`fingers` and `web` of its `Build`), not as an animal's are. What stands out of a head is asked about by `tusksHit` and `antlersHit` (`checksHeld.ts`, in `characterBodies.test.ts`): a mesh of its ruff on the patch `TOOTH_PATCH` counts. A raised arm goes inward as the record's `upperArm` turns outward (its third number, up), so the stag has none there.

Its budget is a troll's: 19,000, 6,000 and 1,600 triangles for all of it, 235 KB of meshes. **Fur.** A tuft is two triangles a step, however many locks the alpha cuts out of it (`TUFTS`): put hair into the strip and not into the mesh. Each lies over the next one's root, and every level has fewer and wider ones. The mask's alpha runs from `CUT` (nothing there) to 1, never lower, because a canvas gives the colors back divided by it; `cutOut` in `src/app/character/material.ts` makes the pixel's coverage of it, sharp near by and a share from afar, so that nothing glitters at 30 m. Paint shades by the tone and not by the pale color, or a black coat gets spots. **Teeth** go through `rooted`, which sets each into the flesh from between the lips and stops the build where it finds none. **From afar** a triangle spans what was several charts, so `spill` lets the paint run on past them (the wolf's 64 texels, the bear's 4), or black slits show; the tufts with pale ends (`GRIZZLED` and `CREST` of the boar) give way to plain and dark ones at the coarser levels, because a thin pale end is a speck there; and a far tuft is laid on the skin of its own level (`seen` of `layCards`), on a corner of it where the triangle goes over a joint, or it hangs in the air as soon as the body bends. A chart is laid out from in front: what stands before something else (the snout before the throat) has to be a sheet of its own.

## Add a garment for the troll

The troll's gear is cut in code over the forms its body is made of, in `troll/wardrobe.ts`, on the texture set `nornir` like everybody's, so that it takes an item's dyes and costs no new texture. Only the kilt, which it never takes off, and the vest are painted on the troll's own sheet. `troll/wear.ts` has what pieces are put together from:

- `round`: a tube, or with `span` a part of one, round a limb, in courses of rows. A row is `at` a place along the limb's line (a distance or a function of the angle, in meters), `off` the skin by so much, with a light from 0 to 1. A row with `last` is left out of the levels past that one. `folds` lets it fall in folds.
- `strap`, `rope` and `rivet` along points that `on` finds on the skin and `raised` lifts from it.
- `shell`: for what no line goes through, as a foot with its heel or both shoulders: everything within `thick` of the limb's forms where `inside` is positive.
- `hatOn` (`wardrobe.ts`): a round shape over the skull, on the head's bone, for what does not follow the skin.

A limb is the forms of the body with the names given (`limbOf`), and a garment takes its weights from the skin beneath it. Lengths are those of the troll as it stands, arms out to the sides.

1. Add an entry to `TROLL_WEAR`: the part with its id (`troll.…`), item types and slot, and `make`, which gives the three levels. The channels are read from the dyes of its stuffs. What a dye means goes by the item's weight, `primary` being cloth, leather or metal: one part may serve cloth and leather, or mail and plate, never a type of each.
2. `ONLY=troll.smock … tools/characters/troll.preview.ts` makes that one alone in a few seconds, as a draft; `DRAFT=1 SHEETS=trollwear,trolloutfits … tools/characters/look.preview.ts` draws it by itself, standing and moving, and whole outfits.
3. Run the import from `FROM=skinned`. Generated gear and the item catalog have it with that; a starting set names its pieces in `src/game/items/starting.ts`.
4. `CHECKS=outfits,pairs ONLY=troll … tools/characters/checks.preview.ts`: whole outfits, and each of its garments with each it touches. Keep a chest piece 0.03 m or more off the belly, which bends the most, and end what lies on the shin above the cuff of a shoe.

Its budget is that of all gear: 4,600, 1,600 and 520 triangles. The garden on its shoulders grows through whatever lies there, so arm pieces begin below it. A hat covers `hair`: that leaves the mane out (`troll.hair`) and keeps what hangs from under it (`troll.tufts`: the mane's lower edge, brows, ears and tail).

## Add a mesh from Blender

Any glTF or GLB on the universal skeleton can go into `models/`, with an entry in `models/models.json`:

```json
{
  "file": "greathelm.masculine.glb",
  "frame": "masculine",
  "kind": "gear",
  "part": "mine.greathelm",
  "types": ["helm"],
  "slot": "base",
  "texture": "nornir",
  "triangles": [1200, 450, 150]
}
```

- Gear needs one entry for each frame.
- **Rigged** to the skeleton's 65 bones, by name: any rest pose will do, it is brought into ours. Vertices without weights take those of the nearest vertex that has some.
- **Not rigged**: it must stand in our bind pose (arms level, +y up, +z forward, meters), modeled over `tools/out/characters/plain-<frame>.glb`. It takes its weights from the nearest point of the body.
- Its uvs lie on a texture set there is. On `nornir`, put each face on the strip of its stuff (`specTexture.ts`).
- `"fit": true` pushes it out where the body comes through and gives it the heavy build.
- If it is not your own work, name its `pack` and enter the pack in `packs.json`, `THIRD_PARTY.md` and `PROVENANCE.md` first. Only CC0 (D-698).

`tests/characterModels.test.ts` runs both ways through a small mesh.

**Without a desktop.** Blender comes as a Python module and runs in a cloud session (tried 2026-12-23: a mesh weighted to a rig, animated and written as a GLB). In a folder outside the repository, with a Python of the version the wheel names (3.13 for 5.3.1):

```
python3 -m venv venv
venv/bin/pip install --extra-index-url https://download.blender.org/pypi/ "bpy==5.3.1"
venv/bin/python make.py
```

`make.py` begins with `import bpy`. It takes 1 GB of disk. The script that makes a model is what goes into the repository, beside the model.

## A people's own clips

A person's blows do not fit a body with a belly in the way of the hands. The troll therefore has clips of its own, made in `authoredTroll.ts` on the clips' skeleton with the troll's proportions and carriage: every stance, blow, block and spell with a weapon. They are listed under `peopleClips` in the manifest with a table that goes before everyone's, and lie in files of their own (`clips/troll.staff`), which only a troll loads. The moments of a blow are the same in all classes, so one change makes it heavier in all of them. A foot that steps in a blow has to be lifted by 0.12 m or more on its way, or the solver holds it down and drags it; `CHECKS=feet` lists how far each goes. A person's foot needs 0.05 to 0.075 m, a tenth of a second before it comes down (`strides` in `authored.ts`). An arm that reaches over the shoulder goes out to the side: past straight up the upper arm turns over in one frame, and so does the forearm's skin where the wrist turns more than half a round (`Recipe.round` says where; put that where the hand is empty). After a change run `CHECKS=held PEOPLE=troll` and look at the film (`motion.preview.ts`, `PEOPLE=troll`).

## A weapon in each hand

`authoredDual.ts` makes the set for a person, `authoredTrollDual.ts` the same acts for the troll. Whoever has a weapon in the off hand plays it (`setOf` in `src/game/animation/roles.ts`), whatever the two are: `ready.dual`, three blows, `block.dual` with the hafts crossed, `draw.dual` and its reverse, and `cast.dual`. Without the files the roles fall back on the one-handed ones.

- **One fighter, not two arms.** The trunk turns for the hand that strikes, and that turn carries the other weapon back over its shoulder, from where the next blow comes. Blow 1 is the right hand's, 2 the left's, 3 both; after 1 always comes 2, after 2 either of the others.
- **Which hand.** A clip's marks say it: `strikes` is `right`, `left` or `both`, and `second` is when the left hand lands, draws or puts away by itself. The figure's `impact` event carries the hand.
- **Clear of each other.** In the guard and the roar the left weapon crosses outside the right one, 0.2 m further out on a person. `CHECKS=held HELD=axes,swords` measures both weapons in the body, the arm that does not hold them included, and against each other: how long they are in each other and how often one passes through the other. It breaks each of the three blows out of the raised weapons too, and measures a beast's head apart (`head`), since its snout is longer than the clips know: nothing goes into it from the roar on, but the breath before the roar does by 0.13 m on a bear of 1.75 m (nobody sees that: the bear comes later), a sword in the guard by 0.06, and a single sword's second cut by 0.07. `armsInHead` measures the arms in the head. On 2026-12-24 the longest graze was three frames, in the roar of an alv woman, and none went through the other, on every people and frame. The hand that rests is held out before the shoulder, not folded over it: the butt of its weapon would go into an arm as thick as the bear's.

## A foe's own clips

`authoredFoes.ts` makes what only some foes do. Nobody downloads it who meets none of them: no fight, people or idle page asks for these roles, only the foe's figure.

- **The roar** (`clips/frenzy`, `clips/troll.frenzy`). One role anybody may play, `frenzy.roar`: the two weapons are drawn in before the breast, flung wide with the head thrown back, and thrust to the sky, where they stay until the 1.6 s the rules give it are over (D-1034). The same clip serves every pair of hands: one weapon goes up with the empty fist beside it, a shield on its arm, a long haft in the right hand alone. Its times (`ROAR` in `authoredFoes.ts`) hang on the change of shape: the weapons go over to the beast in the moment both bodies are bent for the thrust (0.83 s), and are up from 1.07 s, before the dust thins (`SWIRL` in `shapeSwirl.ts`). Move one and look at all of them: `foes.preview.ts` with `SHOTS=brandish` (`PEOPLE=`, `AT=` seconds into the roar, `WIDE=` tiles a row).
- **The roar is for the eye alone.** No blow is late for it. One that has not landed goes first; one that comes due takes over at once, in a blend that is over before it lands; and the roar comes back after either, from the thrust if need be, as long as 1.6 s have not passed since it was told. `characterActions.test.ts` takes the shape at every moment between two auto-attacks and finds each blow in the frame it had, `provingFoes.test.ts` does the same over a whole fight.
- **The draug** (`clips/draug`, `peopleClips.draug` in the manifest). It is no people but a person who moves otherwise: `FigureOptions.moves: 'draug'` puts its table before everyone's. The library's zombie stands and walks; the long stride, the turns, the stance with a two-handed weapon, lying and rising are made from that.

The films are `MOVES=frenzy,frenzyRuns OFF=oneHanded` and `MOVES=foeStands,foeRises,foeWalks,foeChases OF=draug WEAPON=twoHanded`.

Everyone stands at ease on `Idle_Calm`, and now and then on `Idle_Calm_Shift`, with the weight on the other leg; both are ours, with the feet in the same places, so that one goes over into the other. The library's `Idle_Loop` is a guard with fists: it is the role `locomotion.alert`, for a fight whose weapon has no stance yet.

## Traces of the styles

A style is told by what it leaves in the air (WP-2.166); a plain blow leaves nothing. The looks are a table, `src/game/combat/traces.ts`: for each ability the colors of its core, body and rim, how wide and how long-lived the band behind the weapon is, and what bursts at the hit, stays at the struck one's legs or rises round the body; `shapeMark` is the mark of a shape, left by every hit that lands in it: the bear's three claws, the wolf's two thin streaks of pale silver, the boar's two ivory tusks, which go by no weapon's path but stand on the struck one, curved up from below (`src/app/fx/shapeTraces.ts`). A charge has a short streak behind it, `CHARGE_TRACE`. Every hit of every shape is a critical one, which its number says, larger and in gold; a critical hit outside a shape would leave `CRITICAL_TRACE` in `CRITICAL_COLORS`, and nothing has one yet. Where both hands strike each has its own, the second as it comes down. A new style needs an entry there and nothing else; `tests/styleTraces.test.ts` fails while one is missing.

What draws them is `src/app/fx/`, which knows nothing of the proving ground: `StyleTraces` is told the rules' events (`frame`) before the figures are posed, watches each figure through `CharacterFigure.watcher`, and lays all bands into one mesh and all motes into another (`place`, with the camera's eye). `strokeOf` (`src/game/animation/stroke.ts`) finds in a clip where the forward part of its blow begins. In that part the figure is posed 360 times a second whatever the page's frames, since a troll's sword goes 100 m/s and a chord between two frames cuts the arc by a decimeter; outside it the figure is posed once a frame. `src/app/proving/fightTraces.ts` is the page's own host of it, and the example for the world view's.

`traces.preview.ts` draws every style as five stills a set of arms, into `tools/out/traces/` (`STYLES=`, with `critical` for a plain blow as the bear `swift` for one as the wolf `tusk` for one as the boar and `tine` for one as the stag, `criticalStrike`, `swiftStrike`, `tuskStrike` and `tineStrike` for a _Strike_ of each; `RULE=swing` where the styles go with the swing (WP-2.173); `PEOPLE=`, `ARMS=`, `LIGHT=day,night`, `CAM=chase` from behind as in play, `FPS=15`; `COST=1` the time a frame instead). Look at both lights and both cameras after a change to a color or a width. `foes.preview.ts` with `SHOTS=hamnfight` (`PEOPLE=vatte,human,troll`) films a bärsärk's whole fight, calm, roar, change, claws and spent, over the rules themselves; with `KIND=ulvhedin` or `galtbarsark` one that goes into the wolf or the boar. `SHOTS=stagfight` films a huskarl who turns into the stag as it fights on. `SHOTS=fight` films a whole fight of the player, who holds `ARMS` and stands, with one of any `KIND` on two legs and of any `PEOPLE` it has, a tile every `STEP` s: a draug is struck awake, and a bjära has no such fight. `STRIKE=0` leaves the plain blows alone, `STYLES=swing` has the styles go with the swing and `STYLE=hamstring` is that one in place of _Strike_.

## A blow's wind-up

The rules say how long a blow is seen before it lands, and the clip has a wind-up of its own, 0.43 to 0.85 s. `CharacterAnimator` fits one to the other. A wind-up shorter than the clip's plays it faster, at most three times. One that is longer is gathered: the weapon goes back as fast as recorded and slower and slower toward the point where the stroke begins, and from there the blow is struck at the clip's own speed, so that a draug's warning of 1 s is a held guard and no blow under water (WP-2.172). `gatheredAt` finds that point in the clip, 0.04 s before `strokeOf`'s start. No new clip needs anything for it but its `impact` marker. `tests/swiftBlows.test.ts` holds both ways for every people.

## What the checks require

`tests/characterAssets.test.ts` reads the committed files:

- The files are exactly those of the manifest; textures are 1024 × 1024.
- Every skin has the rig's 65 bones in order, weights that sum to 1, three levels within the budget of its kind (gear 4,600, 1,600 and 520 triangles; the troll's body and hair and a shape's have their own; a weapon put together under 900 and 250).
- Bodies have every region, and `build` exists where the record says so.
- Every item type can be made. Every people gets a body in each frame it has, its hair and every slot it may fill; every weapon class can be held and hung up; every clip role is filled.
- `THIRD_PARTY.md` and `PROVENANCE.md` name every pack alike.
- **Size.** What counts is what a player waits for, not the folder's sum. Each file has a limit by its kind (a garment 80 KB, an image of a texture set 300 KB, `clips/base` 150 KB). `tests/characterLoading.test.ts` holds the rest: the default character's first download under 1.65 MB in fewer than 26 requests, 1.8 MB with everything a fight on the proving ground needs, the textures on the GPU under 56 MB for one character and 90 for 31 (14 and 23 on a touch screen). A texture set is most of a new look's download: put a garment on one there is where you can.
