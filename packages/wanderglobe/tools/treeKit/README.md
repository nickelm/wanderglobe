# The tree kit

A script that grows trees in headless Blender: a habit in, `assets/kits/trees.glb` out (P-078, D-1450). It grows six kinds in four shapes each (WP-2.248): oak, broadleaf (a linden's look), birch, poplar, fir and pine, each young, grown, broad and old. A tree's name is `<kind>-<shape>`. Two dead ones, `oak-dead` and `fir-dead`, are wood alone. Every shape is our own, grown here from a few numbers and a seed. Nothing is downloaded and nothing imitates another work.

The look in one line: a trunk that grips the ground, limbs that grow out of it in one smooth body, and soft cushions of leaves on them with sky between.

## Running it

Blender 5.3.1 is used as a Python module (`pip install bpy`), as for the settlement kit; a Blender binary works too. From the engine's folder:

| What                             | Command                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Every tree into the repository   | `python tools/treeKit/build.py --jobs 4`                                                                                          |
| One tree, or a kind, elsewhere   | `python tools/treeKit/build.py --only oak-grown --out /tmp/t.glb`                                                                 |
| Pictures in the engine's light   | `npx vitest run --config vitest.tools.config.ts tools/grownTrees.preview.ts` (`TREES=birch`, `SHOTS=row,stand,below`, its header) |
| The tests, with the script again | `TREE_KIT_PYTHON=<python with bpy> npx vitest run tests/treeKit.test.ts`                                                          |

A build takes 5 to 15 seconds a tree, and about a minute for all of them with four at a time. It prints each form's triangles and a `!` line for each broken rule (`grow/check.py`), and the file's hash, which `tests/treeKit.test.ts` holds. Two builds on one machine give the same bytes: random numbers come from `rng(key, …)`, seeded by the tree's name, and `grow/export.py` writes the GLB, not Blender's exporter. Another version of Blender may thin the wood otherwise, and then the hash changes.

## How a tree grows

1. **The skeleton** (`skeleton.py`). A bole, a leader that carries it on, more stems where a tree forks, and tiers of limbs. Each limb gets a leaf mass at its tip and more beside it. The masses push each other apart until they only lean on one another, and then a branch grows from the limb to each. So no branch ends in the air and no mass floats. Dead limbs (`snags`) stay bare. A wind can lean the whole crown. A conifer that stands in storeys (`whorls`) has flat boughs from the bole instead of limbs and masses.
2. **The wood** (`wood.py`). Blender joins bole, leader and limbs into one smooth body, so that a limb grows out of the trunk, and thins the body to the form's budget. The bole, which a walker sees close, keeps more. Its bark runs up into the fork, and the paint fades where two barks meet. Normals come from the body before it is thinned. The light is a mean over the bark round a corner, so that few corners show no patches. The thin branches are tubes of three sides that end in a point, near form only, each with its foot set into the thinned body.
3. **The crown** (`crown.py`). Square cards of painted leaves lie on each mass, a few stand out of it, and small ones wrap the branches' ends. A birch's cards hang. A fir's lie flat along each bough, one to three of them, with a curtain under some. The hue drifts slowly through the crown, so that no spray stands off its neighbors. The middle form's cards are the near form's, gathered by neighbors into fewer and larger ones, so the outline stays.
4. **Light in the crown.** A card's normals point out of its mass and out of the crown, not out of the card. Each vertex knows how much sky it sees through the masses and past the wood.
5. **The file** (`export.py`). It lists what a vertex holds. Units are meters, y is up, the foot stands at 0 and the bole reaches 0.9 m under it. `asset.extras.trees` holds the kind, the bark, the leaf, the height, the spread, the trunk's radius at breast height, the height of the lowest leaves, the triangles of wood in each form and the masses, for collision and shade.

The engine's half is `src/render/common/models/treeKit.ts` (the reader), `src/workers/leafKit.ts` (the leaves, painted at load) and `src/render/world/forest/grownTree.ts` (the material).

## Forms and budgets

| Form            | Drawn       | Triangles, at most | Wood           | Cards                                |
| --------------- | ----------- | ------------------ | -------------- | ------------------------------------ |
| near, `_lod0`   | to 40 m     | 1,500              | body, branches | about 1.9 m wide, a bough's to 3 m   |
| middle, `_lod1` | 40 to 200 m | 420                | body           | one for 2 or 3 of the near, to 3.5 m |

## The leaves

All kinds share one atlas of nine tiles, painted at load (`leafKit.ts`): two each for oak, broadleaf and birch, one of a fir's bough, one of pine tufts, and one of bare twigs. In winter the engine shows the twigs' tile on every card of a leafy kind, so no bare model is needed. `crown.py` `TILES` and `leafKit.ts` `LEAF_SHEET` name the same places. The colors, the bark and the fall of each kind are in `grownTree.ts` (`GROWN_KINDS`), not in the file.

## The undergrowth

The forest floor's saplings and bushes (WP-2.159) come from the same script into the same file: `grow/under.py`, which needs no Blender, only numpy. They are no small trees: a stem of 2 cm, a few branches, and **sprays**, cards with one painted twig each, whose leaves are seen singly. `asset.extras.trees` marks them with `plant`.

| Kind            | Shapes                | Near, to 22 m | Far | Height       |
| --------------- | --------------------- | ------------- | --- | ------------ |
| `sapling-fir`   | slim, broad           | 160           | 57  | 1.6 to 1.8 m |
| `sapling-broad` | tall, bowed           | 224           | 57  | 1.6 to 1.8 m |
| `sapling-birch` | tall, bowed           | 196           | 57  | 1.7 to 1.9 m |
| `bush`          | leafy, hazel, arching | 231           | 60  | 1.0 to 1.3 m |

Triangles may be 250 near and 60 far. Three things differ from the trees:

- **One list of triangles a kind.** All shapes of a kind have the same triangles in the same order; the engine draws them in one call and picks a shape for each plant (`undergrowth.ts`). So give every shape of a kind as many stems, branches and sprays as its others. The build prints a `!` line if they differ.
- **A spray hangs at its foot.** `_OFFSET` runs from there over `reach` (0.8 m), and the engine turns the card round that point, so it stays on its branch.
- **Their leaves have an atlas of their own** (`src/workers/sprayKit.ts`, 3 × 3 tiles of 256 texels), painted by the trees' painter in the trees' leaf shapes: two sprays of a broad leaf, one of birch, one of hazel, two boughs of a young fir, two for the far form, and a bare twig for winter. `under.py` `TILES` and `SPRAY_SHEET` name the same places.

## Ferns and the open land's bushes

They came with WP-2.160a, into the same file. Both have a third form, `_lod2`, since open land shows them farther than the forest floor does and stood there with some 36 triangles each.

| Kind        | Shapes                 | Near, to 22 m | Far | From 60 m | Height       |
| ----------- | ---------------------- | ------------- | --- | --------- | ------------ |
| `fern`      | shuttle, loose, tall   | 184           | 60  | 24        | 0.4 to 0.8 m |
| `shrub`     | round, spreading, tall | 244           | 51  | 28        | 1.1 to 1.5 m |
| `shrub-dry` | round, spreading       | 245           | 51  | 28        | 1.1 to 1.2 m |

- **A fern** (`grow/ferns.py`) is a ring of fronds from one root. A frond is a strip along its midrib, which leaves the root at `rise` and bends over by `bend`, the later the larger `late` is. `_OFFSET` runs from the midrib to the strip's edge, and the fourth number of `_CARD` is ±0.2, which tells the engine's reader that it is a strip: the engine turns it round its midrib. The far forms take some of the near one's fronds, wider.
- **A bush of open land** (`mound` in `grow/under.py`) is a few lumps that grow into one another, with sprays spread evenly over them, and a few round ones inside so that one does not look through. Its far forms lay fewer, larger rounds of leaves over the same lumps.
- **Their atlas** is `src/workers/openKit.ts` (3 × 3 tiles): three fronds, a twig and a cushion of small leaves, two twigs and a cushion of dry country's, and the bare twig. A frond's tile is laid on a strip some four times as long as wide, so its leaflets are painted that much thicker.

`npx vitest run --config vitest.tools.config.ts tools/undergrowth.preview.ts` draws them all on a stage by the floor's own layer, beside the specs they replace; with `LAND=open`, by the open land's.

## Another kind, another age

A shape is a habit (`habits.py` says what each number means) in `kinds.py`: the bole's profile, the leader, the tiers of limbs (how many, where they leave, how far and how high they reach, how they arch), the roots, the crookedness, the masses' flatness, the budgets. The poplar was nothing but four habits with the broadleaf's leaves. Add the kind to `KINDS` and to `GROWN_KINDS`, build, look, and put the printed hash into the test.
