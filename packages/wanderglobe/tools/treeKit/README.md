# The tree kit

A script that grows trees in headless Blender: a habit in, `assets/kits/trees.glb` out (P-078, D-1450). So far it grows one tree, the grown oak (WP-2.248a), and nothing in the world draws it. Every shape is our own, grown here from a few numbers and a seed. Nothing is downloaded and nothing imitates another work.

The look in one line: a short thick trunk that grips the ground, a few heavy crooked limbs, and soft cushions of leaves on them with sky between.

## Running it

Blender 5.3.1 is used as a Python module (`pip install bpy`), as for the settlement kit; a Blender binary works too. From the engine's folder:

| What                             | Command                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Every tree into the repository   | `python tools/treeKit/build.py`                                                                                        |
| One tree elsewhere               | `python tools/treeKit/build.py --only oak-grown --out /tmp/t.glb`                                                      |
| The oak beside today's           | `npx vitest run --config vitest.tools.config.ts tools/grownOak.preview.ts` (`SHOTS=all`, `KIT=/tmp/t.glb`, its header) |
| The tests, with the script again | `TREE_KIT_PYTHON=<python with bpy> npx vitest run tests/treeKit.test.ts`                                               |

A build takes about 20 seconds a tree. It prints each form's triangles and a `!` line for each broken rule (`grow/check.py`), and the file's hash, which `tests/treeKit.test.ts` holds. Two builds on one machine give the same bytes: random numbers come from `rng(key, …)`, seeded by the tree's name, and `grow/export.py` writes the GLB, not Blender's exporter. Another version of Blender may thin the wood otherwise, and then the hash changes.

## How a tree grows

1. **The skeleton** (`skeleton.py`). A bole, a leader that carries it on, and tiers of limbs with elbows. Each limb gets a leaf mass at its tip and more beside it. The masses push each other apart until they only lean on one another, and then a branch grows from the limb to each. So no branch ends in the air and no mass floats.
2. **The wood** (`wood.py`). Blender joins bole, leader and limbs into one smooth body, so that a limb grows out of the trunk, and thins the body to the form's budget. The bole, which a walker sees close, keeps more. Normals come from the body before it is thinned. The thin branches are tubes of three sides, near form only.
3. **The crown** (`crown.py`). Square cards of painted leaves lie on each mass, a few stand out of it, and small ones wrap the branches' ends. The middle form's cards are the near form's, gathered by neighbors into fewer and larger ones, so the outline stays.
4. **Light in the crown.** A card's normals point out of its mass and out of the crown, not out of the card. Each vertex knows how much sky it sees through the masses and past the wood.
5. **The file** (`export.py`). It lists what a vertex holds. Units are meters, y is up, the foot stands at 0 and the bole reaches 0.9 m under it. `asset.extras.trees` holds the height, the spread, the trunk's radius at breast height and the masses, for collision and shade.

The engine's half is `src/render/common/models/treeKit.ts` (the reader), `src/workers/leafKit.ts` (the leaves, painted at load) and `src/render/world/forest/grownTree.ts` (the material).

## Forms and budgets

| Form            | Drawn       | Triangles, at most | Wood           | Cards                                  |
| --------------- | ----------- | ------------------ | -------------- | -------------------------------------- |
| near, `_lod0`   | to 40 m     | 1,500              | body, branches | about 1.9 m wide                       |
| middle, `_lod1` | 40 to 200 m | 420                | body           | one for 2.5 of the near, to 3.5 m wide |

## Another kind, another age

A habit in `habits.py` is data: the bole's profile, the leader, the tiers of limbs (how many, where they leave, how far and how high they reach, how they arch), the roots, the elbows, the masses' flatness, the budgets. A young, a broad or an old oak is another entry. A birch needs a slender bole, limbs that rise and a hanging rule for its twigs. Fir and pine need a grower of whorls in `skeleton.py` beside the tiers, flat fans of cards instead of cushions, and a needle tile in the leaf atlas (`leafKit.ts`).
