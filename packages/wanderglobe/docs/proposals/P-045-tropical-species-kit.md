# P-045: A palm and rainforest species kit

Status: parked
Date: 2026-12-13
Origin: the WP-2.108 session (Niklas, 2026-12-13)
Phase: 2, later

## Question

The tropical biomes — tropical rainforest, cloud forest, monsoon forest, mangrove — draw the temperate kit's trees. Should the model kit grow tropical species, palms first, keyed to the hot wet biomes the way the conifer/broadleaf split is keyed to climate today?

## What the code has today

The climate already computes a tropical share (`tropicalShare` of the mean temperature), the canopy's stands carry it (`STAND_HEIGHTS.tropical`, 28 m, in `src/world/canopy.ts`), and the canopy shell shades it — but the placed models are the temperate kit (`src/data/models/tree-*`), so a tropical stand draws the same conifer and broadleaf meshes at tropical heights. The rainforest's density is its biome's base (0.95), so the tropics read as dense temperate woods.

## Options

(a) A palm kit first: blocky trunk-and-frond crowns mixed into the tropical stands' kinds. (b) A full tropical kit: buttressed trunks, aerial roots, mangrove stilt roots for the shore, tree ferns in the cloud forest's shade. (c) Stay with the temperate silhouettes and let the paint and the ground cover carry the tropics.

## Recommendation

(a) then (b) as one package in the later polish block: the tropics sit far from the start village and the benchmark paths, and the kit wants the class budgets of `src/render/common/models/spec.ts` studied against frond cards before it is placed. Worth pairing with the close-range look proposal where it lands.

## Decision

Parked 2026-12-13 (Niklas): not now; revisit when the tropics come into view.
