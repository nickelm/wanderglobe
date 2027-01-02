/**
 * The kit parts the building grammar asks for (P-065, stage 4), with the size, the slot and the
 * lie each has when a kit does not hold it: the grammar then lays out, and `composeMesh.ts`
 * draws, a plain box of that size. A pack without a kit is built of these boxes alone.
 */
import type { KitManifest, KitPartInfo, PartClass } from './kitManifest';
import type { Slot } from './stylePack';

/** How a part lies on its origin: on a wall's face, before it, on a roof, on the ground. */
type Lie = 'wall' | 'proud' | 'roof' | 'ridge' | 'gable' | 'corner' | 'foot' | 'shaft' | 'axle';

interface Expected {
  cls: PartClass;
  size: [number, number, number];
  slot: Slot;
  lie: Lie;
  opening?: [number, number];
}

const wall = (h: number, slot: Slot, w = 2.4, d = 0.22): Expected => ({
  cls: 'shell',
  size: [w, h, d],
  slot,
  lie: 'wall',
});
const proud = (
  cls: PartClass,
  size: [number, number, number],
  slot: Slot,
  opening?: [number, number],
): Expected => ({ cls, size, slot, lie: 'proud', ...(opening ? { opening } : {}) });
const strip = (slot: Slot, thick: number, lie: Lie = 'roof'): Expected => ({
  cls: 'shell',
  size: [2.4, thick, 1.2],
  slot,
  lie,
});

const verge = (slot: Slot, w: number, thick: number): Expected => ({
  ...strip(slot, thick),
  size: [w, thick, 1.2],
});

/** Every part the grammar may place, by id, but for those of massive walls. */
export const EXPECTED: Readonly<Record<string, Expected>> = {
  'plinth-bay': wall(0.6, 'stone', 2.4, 0.45),
  'plinth-corner': { cls: 'shell', size: [0.6, 0.6, 0.6], slot: 'stone', lie: 'corner' },
  'plinth-tall-bay': wall(2.4, 'stone', 2.4, 0.5),
  'undercroft-door-bay': wall(2.4, 'stone', 2.4, 0.6),
  'wall-board-bay': wall(2.5, 'board'),
  'wall-plaster-bay': wall(2.5, 'plaster'),
  'wall-wattle-bay': wall(2.5, 'plaster'),
  'wall-log-bay': wall(2.5, 'board', 2.4, 0.3),
  'ivy-wall': proud('detail', [2.2, 2.5, 0.2], 'leaf'),
  'wall-stone-bay': wall(2.5, 'stone', 2.4, 0.4),
  'wall-half-bay': wall(2.5, 'board', 1.2),
  'wall-upper-bay': wall(2.2, 'plaster'),
  'wall-open-bay': { ...wall(3.7, 'plaster'), opening: [1.9, 3.35] },
  'corner-post': { cls: 'shell', size: [0.32, 2.5, 0.32], slot: 'post', lie: 'corner' },
  'jetty-beam-bay': proud('shell', [2.4, 0.35, 0.55], 'post'),
  'bracket-carved': proud('shell', [0.2, 0.7, 0.5], 'post'),
  'gable-field': { cls: 'shell', size: [6, 3.6, 0.22], slot: 'board', lie: 'gable' },
  'gable-wave-board': verge('board', 0.2, 0.3),
  'bay-drum': proud('shell', [7.2, 3.7, 3.6], 'plaster'),
  'end-wattle': proud('shell', [7.2, 2.5, 3.6], 'plaster'),
  'end-stone': proud('shell', [7.2, 2.5, 3.6], 'stone'),
  'thatch-hip-cone': proud('shell', [8.8, 4.2, 4.4], 'thatch'),
  'thatch-eave': strip('thatch', 0.35),
  'thatch-field': strip('thatch', 0.35),
  'thatch-ridge': strip('ridge', 0.4, 'ridge'),
  'thatch-ridge-end': { ...strip('ridge', 0.4, 'ridge'), size: [0.66, 0.4, 0.9] },
  'thatch-verge': verge('thatch', 0.42, 0.35),
  'thatch-verge-foot': verge('thatch', 0.42, 0.35),
  'shingle-eave': strip('shingle', 0.12),
  'shingle-field': strip('shingle', 0.12),
  'shingle-ridge': strip('ridge', 0.2, 'ridge'),
  'shingle-verge': verge('board', 0.3, 0.3),
  'shingle-verge-foot': verge('board', 0.3, 0.3),
  'turf-eave': strip('turf', 0.3),
  'turf-field': strip('turf', 0.3),
  'turf-ridge': strip('turf', 0.3, 'ridge'),
  'turf-verge': verge('post', 0.36, 0.3),
  'turf-verge-foot': verge('post', 0.36, 0.3),
  'dormer-gabled': proud('shell', [1.6, 1.8, 1.9], 'board'),
  'dormer-eyebrow': proud('shell', [2.4, 0.9, 1.4], 'thatch'),
  'porch-small': proud('shell', [2, 2.6, 1.4], 'post'),
  'porch-wide': proud('shell', [4.8, 3.9, 2.2], 'post'),
  'lean-to-bay': proud('shell', [2.4, 2.2, 2.4], 'board'),
  'stoop-steps': proud('shell', [1.6, 0.4, 0.7], 'stone'),
  'stair-outside': proud('shell', [4, 3.3, 1.2], 'board'),
  'chimney-rubble': { cls: 'detail', size: [1.1, 4.2, 0.9], slot: 'stone', lie: 'shaft' },
  'chimney-twin': { cls: 'detail', size: [1.8, 5, 1.1], slot: 'stone', lie: 'shaft' },
  'forge-hood': proud('shell', [2.4, 3.6, 1.8], 'stone'),
  'door-basket': proud('detail', [1.66, 2.4, 0.35], 'paint', [1.1, 2.1]),
  'door-great': proud('detail', [2.5, 3.65, 0.5], 'paint', [1.9, 3.35]),
  'door-great-open': proud('detail', [2.5, 3.65, 0.5], 'paint', [1.9, 3.35]),
  'door-barn': proud('detail', [2.8, 2.6, 0.3], 'board', [2.4, 2.4]),
  'door-plain': proud('detail', [1.1, 2, 0.2], 'board', [0.9, 1.9]),
  'window-small': proud('detail', [0.9, 0.9, 0.25], 'pane'),
  'window-shuttered': proud('detail', [1.7, 1.1, 0.3], 'pane'),
  'window-row': proud('detail', [2.3, 1.2, 0.3], 'pane'),
  'shop-counter': proud('detail', [2.4, 2.5, 1], 'board'),
  'sign-bracket': proud('detail', [0.12, 0.9, 1], 'post'),
  'lantern-bracket': proud('detail', [0.4, 0.6, 0.5], 'iron'),
  'lamp-bracket': proud('detail', [0.4, 0.75, 0.55], 'iron'),
  'lamp-ridge': { cls: 'detail', size: [0.8, 1.3, 0.8], slot: 'post', lie: 'foot' },
  'ridge-lantern': { cls: 'detail', size: [0.8, 1.3, 0.8], slot: 'post', lie: 'foot' },
  'mill-wheel': { cls: 'detail', size: [4.2, 4.2, 1], slot: 'board', lie: 'axle' },
  'sack-hoist': proud('detail', [0.8, 1, 1.6], 'post'),
  'entry-gabled': proud('shell', [2.7, 3.9, 3.1], 'board'),
  'entry-carved': proud('shell', [4.3, 6.1, 4.3], 'board'),
  'smoke-hood': { cls: 'shell', size: [1.6, 1.6, 1.3], slot: 'board', lie: 'ridge' },
  'post-raking': proud('shell', [0.2, 1.6, 0.95], 'post'),
  'barge-board': { ...strip('post', 0.4), size: [0.075, 0.4, 1.2] },
  'barge-horn': { ...strip('post', 0.4), size: [0.075, 0.4, 1.1] },
  'dry-wall-bay': { cls: 'prop', size: [2.4, 0.9, 0.5], slot: 'stone', lie: 'foot' },
  'earth-wall-bay': { cls: 'prop', size: [2.4, 0.95, 0.5], slot: 'plaster', lie: 'foot' },
};

const round = (h: number): Expected => ({
  cls: 'shell',
  size: [0.35, h, 0.35],
  slot: 'plaster',
  lie: 'corner',
});
const prop = (size: [number, number, number], slot: Slot): Expected => ({
  cls: 'prop',
  size,
  slot,
  lie: 'foot',
});
const bay = (h: number, opening?: [number, number], d = 0.45): Expected => ({
  ...wall(h, 'plaster', 2.4, d),
  ...(opening ? { opening } : {}),
});

/** The parts only a pack with massive walls asks for (P-069), by id. */
export const EXPECTED_MASSIVE: Readonly<Record<string, Expected>> = {
  'wall-mud-bay': bay(3),
  'wall-mud-half': { ...bay(3), size: [1.2, 3, 0.45] },
  'wall-mud-upper-bay': bay(2.8),
  'wall-mud-window-bay': bay(3, [0.62, 0.78]),
  'wall-mud-upper-window-bay': bay(2.8, [0.72, 1.05]),
  'wall-mud-vent-bay': bay(3, [0.3, 0.42]),
  'arcade-mud-bay': bay(3, [1.7, 2.35], 2),
  'door-mud-bay': bay(3, [1, 2.05]),
  'door-mud-great-bay': bay(3, [1.4, 2.45]),
  'shop-front-bay': bay(3, [1.7, 1.45], 0.9),
  'corner-upper': round(2.8),
  'parapet-mud-bay': bay(0.8, undefined, 0.3),
  'parapet-corner': round(0.8),
  'parapet-horn': round(1.2),
  'beam-ends-bay': proud('shell', [2.4, 0.3, 0.42], 'post'),
  'spout-wood': proud('detail', [0.2, 0.18, 0.85], 'post'),
  'dome-mud': { cls: 'shell', size: [4, 1.75, 4], slot: 'plaster', lie: 'foot' },
  'roof-vent': { cls: 'detail', size: [0.6, 0.85, 0.6], slot: 'plaster', lie: 'foot' },
  'court-wall-bay': bay(2.1, undefined, 0.36),
  'court-wall-post': { cls: 'shell', size: [0.52, 2.3, 0.52], slot: 'plaster', lie: 'foot' },
  'gate-mud': { ...bay(2.9, [1.5, 2.3], 0.6), slot: 'plaster' },
  'gate-arch-mud': { ...bay(2.9, [1.5, 2.25], 0.6), slot: 'plaster' },
  'ladder-poles': proud('prop', [0.56, 4, 1.7], 'post'),
  'ladder-sill': proud('prop', [0.9, 0.12, 0.36], 'post'),
  'heap-mud': { cls: 'shell', size: [1.7, 0.5, 1.7], slot: 'plaster', lie: 'foot' },
  'buttress-mud': proud('shell', [0.8, 2.4, 0.6], 'plaster'),
  'shade-bay': proud('shell', [2.4, 2.4, 2.4], 'thatch'),
  'shade-post': proud('shell', [0.16, 2.4, 2.4], 'post'),
  'fuel-stack': prop([1.6, 0.8, 0.6], 'post'),
  'drying-line': prop([2.8, 1.75, 0.3], 'cloth'),
  'awning-cloth': proud('shell', [2.4, 0.6, 1.5], 'cloth'),
  'oven-mud': prop([1.2, 1.05, 1.2], 'plaster'),
  'jars-mud': prop([1.3, 0.85, 0.7], 'earth'),
  'bench-mud': proud('prop', [1.8, 0.46, 0.55], 'plaster'),
  // Out of doors: the town's wall, the yards' and the market's goods.
  'town-wall-bay': { cls: 'shell', size: [7.2, 8.1, 2.4], slot: 'plaster', lie: 'foot' },
  'town-wall-tower': { cls: 'shell', size: [7, 11.2, 7], slot: 'plaster', lie: 'foot' },
  'town-wall-ruin': { cls: 'shell', size: [3.6, 6.4, 3.4], slot: 'plaster', lie: 'foot' },
  'town-gate': { cls: 'shell', size: [10.1, 10.2, 6.4], slot: 'plaster', lie: 'foot' },
  'guild-mast': prop([1.7, 10, 0.4], 'leaf'),
  'guild-banner': proud('shell', [1.1, 3.9, 0.3], 'leaf'),
  'guild-portal': proud('shell', [3.4, 4.7, 0.55], 'plaster'),
  'lane-cloth': proud('prop', [4, 0.7, 2.4], 'cloth'),
  'wall-banner': proud('prop', [1, 3.2, 0.3], 'cloth'),
  'rug-parapet': proud('shell', [1.1, 1.5, 0.45], 'cloth'),
  'door-surround': proud('shell', [1.8, 2.75, 0.2], 'paint'),
  'wall-band': proud('shell', [2.4, 0.42, 0.08], 'paint'),
  'pots-dyed': prop([1.3, 0.95, 0.7], 'paint'),
  'yard-wall': { cls: 'shell', size: [2.4, 2.4, 0.5], slot: 'plaster', lie: 'foot' },
  'garden-gate': { cls: 'prop', size: [1.3, 1.85, 1], slot: 'board', lie: 'foot' },
  'market-stall': { cls: 'prop', size: [3, 2.75, 2.2], slot: 'cloth', lie: 'foot' },
  'well-roofed': { cls: 'prop', size: [2.7, 3.1, 2.2], slot: 'plaster', lie: 'foot' },
  'cistern-mud': { cls: 'prop', size: [4.4, 1.9, 4.4], slot: 'plaster', lie: 'foot' },
  'granary-mud': { cls: 'prop', size: [2.5, 3.7, 2.5], slot: 'plaster', lie: 'foot' },
  trough: { cls: 'prop', size: [2, 0.6, 0.7], slot: 'plaster', lie: 'foot' },
  'notice-board': { cls: 'prop', size: [1.6, 2.3, 0.6], slot: 'board', lie: 'foot' },
  'lantern-post': { cls: 'prop', size: [0.6, 2.7, 0.6], slot: 'post', lie: 'foot' },
};

/** A Celtic village's green, and the bank round a town of theirs (WP-2.266), by id. */
export const EXPECTED_GREENS: Readonly<Record<string, Expected>> = {
  'lamp-bough': { cls: 'prop', size: [0.6, 3, 1.2], slot: 'post', lie: 'foot' },
  'pavilion-long': { cls: 'prop', size: [12.4, 7.6, 7.4], slot: 'thatch', lie: 'foot' },
  'pavilion-round': { cls: 'prop', size: [6.8, 6.9, 6.8], slot: 'thatch', lie: 'foot' },
  'spire-tower': { cls: 'prop', size: [5, 21.5, 5], slot: 'plaster', lie: 'foot' },
  'post-carved': { cls: 'prop', size: [0.7, 3.6, 0.7], slot: 'post', lie: 'foot' },
  'stone-tall': { cls: 'prop', size: [1.2, 2.9, 0.8], slot: 'stone', lie: 'foot' },
  'stone-broad': { cls: 'prop', size: [1.6, 2.1, 0.8], slot: 'stone', lie: 'foot' },
  'stone-low': { cls: 'prop', size: [1.3, 1.2, 0.8], slot: 'stone', lie: 'foot' },
  'bank-bay': { cls: 'prop', size: [7.2, 3.5, 3.9], slot: 'turf', lie: 'foot' },
  'bank-tower': { cls: 'prop', size: [5.6, 13, 5.6], slot: 'plaster', lie: 'foot' },
  'bank-end': { cls: 'prop', size: [3.6, 3.4, 3.9], slot: 'turf', lie: 'foot' },
  'bank-gate': { cls: 'prop', size: [10.1, 10.6, 4.6], slot: 'plaster', lie: 'foot' },
  'guardian-mason': { cls: 'prop', size: [7.2, 7.8, 6.6], slot: 'stone', lie: 'foot' },
  'guardian-hound': { cls: 'prop', size: [5.0, 5.1, 7.8], slot: 'stone', lie: 'foot' },
  'guardian-tree': { cls: 'prop', size: [8.2, 11.9, 7.7], slot: 'post', lie: 'foot' },
};

const whole = (size: [number, number, number], slot: Slot): Expected => ({
  cls: 'prop',
  size,
  slot,
  lie: 'foot',
});

/** Temples, each a shell and its room, and what may stand in their middle (P-077), by id. */
export const EXPECTED_TEMPLES: Readonly<Record<string, Expected>> = {
  'temple-long': { ...whole([14, 11.8, 24.4], 'board'), opening: [2.5, 3.35] },
  'temple-long-room': whole([11.6, 9.4, 21.2], 'board'),
  'temple-crown': { ...whole([19, 13.6, 20.5], 'stone'), opening: [2.6, 3.3] },
  'temple-crown-room': whole([14.4, 10.4, 15.2], 'stone'),
  'temple-grove': { ...whole([19, 17.5, 20.5], 'stone'), opening: [2.6, 3.3] },
  'temple-grove-room': whole([15.4, 9.6, 15.9], 'stone'),
  'temple-court': { ...whole([13, 10, 21.4], 'plaster'), opening: [2.6, 3.2] },
  'temple-court-room': whole([11.6, 7.2, 11.9], 'plaster'),
  'temple-open': { ...whole([18, 15.2, 22], 'thatch'), opening: [3, 2.6] },
  'temple-open-room': whole([13, 1.4, 13], 'post'),
  'sign-hearth': whole([2.5, 2.4, 2.5], 'stone'),
  'sign-fire': whole([2.3, 1.8, 2.3], 'iron'),
  'sign-ice': whole([2.7, 2.7, 2.5], 'stone'),
  'sign-deep': whole([3.1, 0.9, 3.1], 'stone'),
  'sign-storm': whole([3.1, 3.5, 1.2], 'post'),
  'sign-stone': whole([2.3, 3, 2.1], 'stone'),
  'sign-bloom': whole([3.2, 4.7, 3.2], 'leaf'),
  'sign-sand': whole([2.9, 1, 2.9], 'stone'),
  'round-worship': whole([5.1, 0.6, 5.1], 'cloth'),
  'round-ward': whole([5.1, 2.4, 5.1], 'post'),
  'round-shun': whole([5, 1, 5], 'stone'),
};

const deck = (d: number, h: number, slot: Slot, w = 2.4): Expected => ({
  cls: 'shell',
  size: [w, h, d],
  slot,
  lie: 'foot',
});

/** The parts only houses on posts ask for (WP-2.212), by id. */
export const EXPECTED_RAISED: Readonly<Record<string, Expected>> = {
  'stilt-post': deck(0.32, 2.4, 'post', 0.32),
  'foot-stone': prop([0.62, 0.3, 0.62], 'stone'),
  'floor-bay': deck(2.4, 0.2, 'shingle'),
  'beam-bay': deck(0.2, 0.24, 'post'),
  'edge-bay': proud('shell', [2.4, 0.3, 0.3], 'board'),
  'veranda-post': deck(0.2, 2.1, 'post', 0.2),
  'veranda-post-cut': deck(0.24, 2.1, 'post', 0.24),
  'rail-bay': deck(0.12, 0.9, 'post'),
  'rail-slat-bay': deck(0.14, 0.95, 'board'),
  'pen-bay': deck(0.12, 1.3, 'shingle'),
  'stair-flight': proud('shell', [1.5, 1, 1], 'board'),
  'ladder-flight': proud('shell', [0.95, 1, 0.7], 'post'),
  'stair-hand': proud('shell', [0.12, 2, 1], 'post'),
  'eave-strut': proud('shell', [0.1, 0.9, 0.9], 'post'),
  'wall-mat-bay': wall(3, 'plaster'),
  'wall-split-bay': wall(3, 'shingle'),
  'wall-plank-bay': wall(3, 'board'),
  'wall-panel-bay': wall(3, 'plaster'),
  'gable-mat-bay': wall(2.4, 'plaster', 2.4, 0.12),
  'gable-slat-bay': wall(2.4, 'shingle', 2.4, 0.14),
  'palm-eave': strip('thatch', 0.58),
  'palm-field': strip('thatch', 0.29),
  'palm-ridge': { ...strip('ridge', 0.79, 'ridge'), size: [2.4, 0.79, 1.1] },
  'palm-ridge-end': { ...strip('ridge', 0.99, 'ridge'), size: [0.9, 0.99, 1.1] },
  'palm-verge': verge('thatch', 0.4, 0.6),
  'palm-verge-foot': verge('thatch', 0.4, 0.6),
  'ridge-sheaf': { cls: 'detail', size: [0.8, 1, 0.5], slot: 'thatch', lie: 'foot' },
  'hip-roll': verge('ridge', 0.6, 0.34),
  'door-mat': proud('detail', [1.3, 2.3, 0.22], 'pane', [1, 2.15]),
  'door-plank': proud('detail', [1.5, 2.45, 0.24], 'paint', [1.2, 2.25]),
  'door-cloth': proud('detail', [1.3, 2.3, 0.22], 'cloth', [1, 2.15]),
  'window-prop': proud('detail', [1.2, 1.2, 0.75], 'pane'),
  'window-slat': proud('detail', [1.1, 1.1, 0.16], 'pane'),
  'window-shutter': proud('detail', [2.1, 1.3, 0.2], 'pane'),
  'lantern-basket': proud('detail', [0.4, 0.7, 0.6], 'pane'),
  'basket-stack': prop([1.4, 0.9, 0.9], 'shingle'),
  'firewood-stack': prop([1.9, 1, 0.7], 'post'),
  'boat-trestle': prop([5.2, 1.05, 1.1], 'board'),
  'loom-frame': prop([1.5, 1.6, 1.5], 'post'),
  'jar-cluster': prop([1.3, 0.95, 0.9], 'earth'),
  'rice-mortar': prop([0.9, 1.5, 0.7], 'post'),
  'fish-rack': prop([2.6, 1.7, 0.8], 'post'),
  'net-line': prop([3, 1.9, 0.5], 'post'),
  'rice-rack': prop([2.6, 2.1, 0.9], 'post'),
  'hen-basket': prop([0.9, 0.7, 0.9], 'shingle'),
  'mat-rolls': prop([1.5, 0.6, 0.7], 'plaster'),
  'bench-low': prop([1.7, 0.45, 0.45], 'board'),
  'veranda-cloth': proud('prop', [2, 1.1, 0.2], 'cloth'),
  'water-bowl': prop([1.7, 1.15, 1.7], 'earth'),
  'lamp-stake': prop([0.4, 2, 0.4], 'post'),
  'work-bench': prop([2, 1.1, 0.8], 'board'),
  'pounding-shed': prop([6.4, 4.6, 5], 'thatch'),
  'market-stall': prop([3, 2.9, 2.4], 'thatch'),
  'well-roofed': prop([2.6, 3, 2.3], 'thatch'),
  'notice-board': prop([1.7, 2.3, 0.6], 'plaster'),
  'fence-slat': prop([2.4, 1.1, 0.2], 'shingle'),
  'palisade-bay': prop([2.4, 3.2, 0.5], 'post'),
  'palisade-gate': prop([4.9, 4.7, 2.3], 'post'),
  rowboat: prop([1.2, 0.75, 4.3], 'board'),
  'pier-bay': prop([2.4, 1, 2.4], 'shingle'),
  'landing-steps': prop([2.6, 1, 5.4], 'shingle'),
};

/** What the grammar knows of a part, whichever kind of pack asks for it. */
export const expectedOf = (id: string): Expected | undefined =>
  EXPECTED[id] ??
  EXPECTED_MASSIVE[id] ??
  EXPECTED_RAISED[id] ??
  EXPECTED_GREENS[id] ??
  EXPECTED_TEMPLES[id];

/**
 * Other names a kit may use for the same part, tried in order: the grammar and a kit are written
 * by different hands, and either may rename without breaking the other.
 */
const ALIASES: Readonly<Record<string, readonly string[]>> = {};

/** The id under which the kit holds a part, or null when it does not. */
export function kitId(kit: KitManifest | null, id: string): string | null {
  if (!kit) return null;
  if (kit.parts[id]) return id;
  for (const other of ALIASES[id] ?? []) if (kit.parts[other]) return other;
  return null;
}

/** A part as the grammar lays it out: from the kit, else the plain box that stands for it. */
export interface GrammarPart {
  id: string;
  /** False: no kit holds it, and it is drawn as a box. */
  real: boolean;
  info: KitPartInfo;
  /** The slot most of it is made of. */
  slot: Slot;
}

const FALLBACK: Expected = proud('detail', [0.6, 0.6, 0.6], 'board');

/** The plain box's reach in the part frame. */
function boxOf(e: Expected): { min: [number, number, number]; max: [number, number, number] } {
  const [w, h, d] = e.size;
  switch (e.lie) {
    case 'wall':
    case 'gable':
      return { min: [-w / 2, 0, -d], max: [w / 2, h, 0] };
    case 'roof':
      return { min: [-w / 2, 0, -d], max: [w / 2, h, 0] };
    case 'ridge':
      return { min: [-w / 2, -h / 2, -d / 2], max: [w / 2, h / 2, d / 2] };
    case 'corner': {
      // The footprint's corner is x = z = 0; the walls run to −x and −z.
      const p = w > 0.5 ? 0.13 : 0.05;
      return { min: [p - w, 0, p - d], max: [p, h, p] };
    }
    case 'foot':
      return { min: [-w / 2, 0, -d / 2], max: [w / 2, h, d / 2] };
    case 'axle':
      return { min: [-w / 2, -h / 2, -0.05], max: [w / 2, h / 2, d] };
    case 'shaft':
      return { min: [-w / 2, -1.5, -d / 2], max: [w / 2, h - 1.5, d / 2] };
    default:
      return { min: [-w / 2, 0, -0.05], max: [w / 2, h, d] };
  }
}

const boxes = new Map<string, GrammarPart>();

/** The part `id` of a kit, or the box that stands for it. */
export function partOf(kit: KitManifest | null, id: string): GrammarPart {
  const found = kitId(kit, id);
  const e = expectedOf(id) ?? FALLBACK;
  if (found) return { id: found, real: true, info: kit!.parts[found]!, slot: e.slot };
  let box = boxes.get(id);
  if (!box) {
    const { min, max } = boxOf(e);
    box = {
      id,
      real: false,
      slot: e.slot,
      info: {
        class: e.cls,
        size: e.size,
        min,
        max,
        triangles: [12, 12, 12],
        slots: [e.slot],
        anchors: {},
        ...(e.opening ? { opening: e.opening } : {}),
      },
    };
    boxes.set(id, box);
  }
  return box;
}
