/**
 * Caves there may be, from the rock column, the climate and the relief of the coarse ground.
 *
 * A stopgap: the engine is to record its own potential caves in the world graph (D-322, WP-2.72 and
 * WP-2.73). When it does, `potentialCaves` reads those instead, and nothing else has to change:
 * the snapshot's `caves` and the places that open into one keep their form.
 */
import { Noise3, rng } from '@nickelm/wanderglobe/core';
import { clamp01, ramp } from '../maths';
import type { CaveKind } from './format';
import type { CoarseGround } from './ground';
import type { RockName } from './tables';

export const CAVE_TUNING = {
  /** Least distance between two caves worth a name (m). */
  apart: 33e3,
  /** Least promise, 0..1, of a cell with a cave. */
  least: 0.22,
  /** How far down the column water or lava still makes caves that open to the day (m). */
  depth: 160,
} as const;

export interface PotentialCave {
  cell: number;
  kind: CaveKind;
  rock: RockName;
  length: number;
  levels: number;
  overhead: number;
  water: number;
}

/** Rock that rain and ground water dissolve, and how readily. */
const SOLUBLE: Partial<Record<RockName, number>> = {
  limestone: 1,
  marble: 0.85,
  dolomite: 0.7,
  evaporite: 0.45,
};
/** Rock that stands in a cliff while the sea eats its joints. */
const CLIFF: Partial<Record<RockName, number>> = {
  basalt: 1,
  limestone: 0.9,
  sandstone: 0.8,
  dolomite: 0.8,
  granite: 0.6,
  conglomerate: 0.6,
  quartzite: 0.5,
  slate: 0.5,
  gneiss: 0.5,
  schist: 0.4,
};

/** The promise of each kind of cave in one cell, 0..1, and what it would be like. */
function promises(ground: CoarseGround, c: number): PotentialCave[] {
  const { m } = ground;
  const out: PotentialCave[] = [];
  const near = ground.rise(c, 1);
  const layers = ground.layers(c, CAVE_TUNING.depth);
  const wet = ramp(m.precipitation[c], 350, 1100) * ramp(m.temperature[c], -6, 6);

  // Karst: soluble rock not far down, rain to feed it, and a drop for the water to run out by.
  let soluble = 0;
  let rock: RockName = 'limestone';
  let thickest = 0;
  let above = ground.cover(c);
  for (const { rock: r, thickness } of layers) {
    const s = SOLUBLE[r] ?? 0;
    if (s > 0) {
      soluble += s * thickness;
      if (thickness > thickest) [rock, thickest] = [r, thickness];
    } else if (soluble === 0) above += thickness;
  }
  const drop = ramp(near, 36, 360);
  const karst = ramp(soluble, 15, 90) * (0.15 + 0.85 * wet) * (0.2 + 0.8 * drop);
  if (karst > 0 && above < 40)
    out.push({
      cell: c,
      kind: 'karst cave',
      rock,
      length: 600 + 5400 * karst,
      levels: 1 + Math.round(3 * drop),
      overhead: 12 + near / 2,
      water: clamp01(0.25 + 0.75 * wet),
    });

  // Lava tubes: flows of basalt at the surface where a volcano is young, and a slope for them to run down.
  const g = ground.world.world.info;
  const province = PROVINCE_FIRE.has(m.province[c]);
  if (province && layers[0]?.rock === 'basalt' && g)
    out.push({
      cell: c,
      kind: 'lava tube',
      rock: 'basalt',
      length: 500 + 3500 * ramp(near, 30, 360),
      levels: 1,
      overhead: 8,
      water: 0.1,
    });

  // Sea caves: a cliff of jointed rock on the open sea, bare for the most part.
  const hard = CLIFF[layers[0]?.rock ?? 'none'] ?? 0;
  const cliff = ground.finished(c);
  if (hard > 0 && cliff > 45 && ground.cover(c) < cliff / 4 && ground.seaBeside(c).length > 0)
    out.push({
      cell: c,
      kind: 'sea cave',
      rock: layers[0].rock,
      length: 60 + 240 * hard,
      levels: 1,
      overhead: cliff / 2,
      water: 0.5,
    });
  return out;
}

/** `Province.VolcanicArc` and `Hotspot`, by the engine's codes (`PROVINCES`). */
const PROVINCE_FIRE = new Set([7, 8]);

const worth = (x: PotentialCave): number =>
  x.kind === 'karst cave'
    ? x.length / 6000
    : x.kind === 'lava tube'
      ? 0.15 + x.length / 5000
      : (0.55 * x.length) / 300 + 0.25 * ramp(x.overhead, 20, 120);

/** The caves of a world, some way apart, the most promising first; then in the order of their cells. */
export function potentialCaves(ground: CoarseGround): PotentialCave[] {
  const noise = new Noise3(rng(ground.world.seed, 'history-snapshot').fork('caves'));
  const found: { cave: PotentialCave; v: number }[] = [];
  for (const c of ground.landCells) {
    if (ground.biome(c) === 'ice sheet' || ground.m.lakeDepth[c] > 0) continue;
    // Two cells of the same rock and rain are not alike: joints and faults run where they run.
    const [x, y, z] = ground.dir(c);
    const luck = 0.45 + 1.1 * ramp(noise.fbm(x * 55, y * 55, z * 55, 2), -0.35, 0.35);
    for (const cave of promises(ground, c)) {
      const v = worth(cave) * luck;
      if (v >= CAVE_TUNING.least) found.push({ cave: { ...cave, length: cave.length * luck }, v });
    }
  }
  found.sort((a, b) => b.v - a.v || a.cave.cell - b.cave.cell);
  const kept: PotentialCave[] = [];
  for (const { cave } of found)
    if (kept.every((k) => ground.between(k.cell, cave.cell) >= CAVE_TUNING.apart)) kept.push(cave);
  return kept.sort((a, b) => a.cell - b.cell);
}
