# P-041: Dense crowns, fewer trunks

Status: done (WP-2.107, signed off 2026-12-13)
Date: 2026-12-07 (measured and proposed 2026-12-12)
Origin: Niklas, signing off WP-2.54a (2026-12-07): "I think the forests as a rule are too dense. It is hard to walk through them if collision had been on. Study for the future: how to maintain dense foliage while thinning out trunks somewhat."
Phase: 2 (before WP-2.33's collision classes)

## Question

How does a forest keep a closed, dense canopy, seen from the walker and from afar, while leaving room to walk between the trunks once the trees block the walker (WP-2.33, collision classes)? Niklas, 2026-12-12: the forest floors must be navigable; thinning the trunks alone may not be enough — thin the number of trees too, perhaps by a fifth, while keeping good foliage and perhaps improving performance.

## What the code has today

Measured 2026-12-12, `src/render/world/forest/forestLayer.ts`:

- **Closed forest** (density over the canopy threshold, 0.42) places a tree on every site of a jittered lattice of `CROWN_SPACING` = 8 m, the jitter 15–85% of the cell — adjacent trunks can stand 2.4 m apart, and about 15,600 trees fill a square kilometer at full density. Crowns 8–11 m wide, so they touch.
- **Crowns and whole trees.** A tree whose neighborhood within `INTERIOR_REACH` = 11 m is all closed forest draws only its crown: the deep forest's floor carries no trunks at all, the shell its understory. Whole trees — the trunks a walker meets — stand in the edge belts, along road lanes and by clearings and towns, and everywhere on open land.
- **Open land and the fringe** (density 0.03 to 0.42): an 18 m lattice jittered over its whole cell (adjacent trees can touch), thinned by density and gathered in groves; a grove keeps up to four more trees 4–9 m round its host.
- **Road rows** line the roads at 11 m.
- Nothing blocks the walker yet — no code in the game or the app reads the trees but the debug counters; WP-2.33 brings the collision classes. The walk path on seed 1983 starts in cold-country forest at about 57–60° S: 14,312 trees near its start (WP-2.80's check), and the walk's GPU time rose from 19.1 to about 30.6 ms when the forest arrived.

## Options

1. **Wider spacing, bounded jitter (recommended).** The crown lattice from 8 m to 10–12 m, the jitter bounded to the middle half of the cell (25–75%): 36–56% fewer trees — well past a fifth — and adjacent trunks never closer than half the lattice, 5–6 m: lanes everywhere, guaranteed. Crowns 8–11 m wide still close at 10–11 m; at 12 m the hilltop vista decides, or the kept crowns read a little wider (old trees with broad crowns). The open lattice takes the same bound (10–90%: no nearer than 3.6 m).
2. **A thinning share.** Drop each site with a fixed chance — a fifth, say. The count falls by the share, but the closest pairs stand where they stood (the 2.4 m worst case is untouched) and the holes clump; no lane is guaranteed. The open land already thins by density, where a share works.
3. **Crowns without trunks of their own.** Some crowns hang from a neighbor's limbs or join a shared mass, as a canopy does in nature. The deep forest already draws crowns only; this would carry it into the edge belts, changing the edge's look more than its walk.
4. **Clearings and paths.** Glades (D-296, D-298), groves and game trails (WP-2.6) already open the country; lanes alone leave the field dense between them.

## Recommendation

Option 1. WP-2.107 measures the spacing on the forest views (`VIEWS=forestviews`) and the walk path — the least gap between neighboring whole trees, the counts of whole and crown-only trees — compares 10, 11 and 12 m, and documents the collision floor for WP-2.33: which trees block (the whole trees; a crown-only tree never), the minimum gap, the radii. The close-range look proposal in flight on `claude/wanderglobe-visual-style-wp7f6c` owns the near trees' look (flared trunks, clustered crowns); this one owns their placing, and the two meet on the tree count budgets.

## Decision

Resolved at WP-2.107's handover, 2026-12-12: **option 1 at 11 m** (D-556). The crown lattice widened from 8 m to 11 m with the jitter bounded to the middle half of the cell, and made **global** over the cube face — the study found the per-part lattice halved the guarantee at every part and tile seam (pairs of 1.9–2.1 m). The open lattice keeps its 18 m but its jitter is bounded to 10–90% (adjacent open trees could touch — the 0.4 m pairs at the forest's edge), and an open tree keeps 3 m (`CROWN_CLEARANCE`) from any place the crown lattice may put one near the forest, closing the cross-lattice "holes" the lattices' independence otherwise leaves. Measured on seed 1983 (`tools/forestFloors.preview.ts`): the trees a walker must pass fall 47% in closed forest (the floor view's window 19,634 → 10,311 per km²; the walk path's forest stretch 4,838 → 2,548) and the least gap between neighboring trunks rises from 0.4–1.8 m to 4.2–5.2 m, median 7.2–8.0 m. The renders decide the look: at 12 m the floor view showed the overhead canopy at its limit, at 10 m the walking gain is least. The collision floor WP-2.33 builds on is D-557: within the mesh band every tree draws whole (D-283), so every tall tree blocks; the lattices' floors are above; groves, road rows, the river gallery and hedges are deliberate clusters and lines to walk around or along; impostors and the shell draw pictures and lifted ground, nothing to collide with.
