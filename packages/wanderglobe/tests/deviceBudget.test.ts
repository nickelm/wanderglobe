/**
 * The device profile's terrain pool against the CDLOD cut's working set (WP-2.153): the cut of
 * `lodCut.ts` over a rough synthetic ground, its tiles in a `TileCache` with the pool's slots,
 * as `TerrainRenderer.updateCut` runs them, at a phone's and a tablet's size. Standing, turning
 * about and walking, the pool holds the cut: every wanted tile is built, and none is built twice
 * while the view stands. A pool too small for the cut draws coarser leaves, without a gap.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { DEVICE_PROFILE } from '../src/profiles';
import { LodCut } from '../src/render/common/terrain/lodCut';
import { DEFAULT_LOD } from '../src/render/common/terrain/quadtree';
import type { LodView } from '../src/render/common/terrain/quadtree';
import { fitSelection } from '../src/render/common/terrain/terrainBudget';
import { TileCache } from '../src/render/common/terrain/tileCache';

const R = 500_000;
/** Tiles built in a frame, and the slots the renderer keeps free (two batches). */
const BATCH = 8;
const DT = 1 / 30;
const SCREENS = {
  phone: { width: 402, height: 874 },
  tablet: { width: 1280, height: 800 },
};

/**
 * A node's error from its data (m), before `dataErrorScale`: a tenth of the vertex spacing at
 * rough ground everywhere, the roughest quarter of the nodes three times that.
 */
function nodeError(t: TileKey): number {
  const spacing = ((Math.PI / 2) * R) / (64 * 2 ** t.level);
  const h = (Math.imul(t.x * 73_856_093, 1) ^ Math.imul(t.y * 19_349_663, 1) ^ t.level) >>> 0;
  return spacing * (h % 4 === 0 ? 3 : 1);
}

class Pool {
  readonly cut = new LodCut();
  readonly slots: TileCache<number>;
  free: number;
  built = 0;
  /** The factor on the selection's error. */
  fit = 1;
  most = 0;

  constructor(readonly capacity: number) {
    this.free = capacity;
    this.slots = new TileCache<number>(capacity - 2 * BATCH, () => this.free++);
  }

  frame(view: LodView): { missing: number } {
    this.slots.beginFrame();
    const r = this.cut.update(
      view,
      { ...DEFAULT_LOD, sseThreshold: DEFAULT_LOD.sseThreshold * this.fit },
      (t) => this.slots.has(t),
      DT,
      () => [0, 1200],
      nodeError,
    );
    let builds = 0;
    const sorted = [...r.wanted].sort((a, b) => b.priority - a.priority);
    for (const w of sorted) {
      if (this.slots.has(w.tile) || builds >= BATCH || this.free === 0) continue;
      this.slots.set(w.tile, 0, 1);
      this.free--;
      this.built++;
      builds++;
    }
    for (const k of [...r.keep, ...r.held]) this.slots.get(k);
    const needed = r.keep.length + r.held.length + r.wanted.length;
    this.fit = fitSelection(this.fit, needed, this.capacity - 2 * BATCH);
    this.slots.evict();
    this.most = Math.max(this.most, r.keep.length);
    return {
      missing: r.wanted.filter((w) => !this.slots.has(w.tile)).length,
    };
  }
}

/** A walker's view: 2 m over ground at 300 m, `along` meters down the heading, turned by `turn`. */
function viewAt(screen: { width: number; height: number }, along: number, turn: number): LodView {
  const d = cubeFaceUvToDirection(4, 0.41, 0.57);
  const east = new Vec3d(0, 1, 0).cross(d).normalize();
  const north = d.clone().cross(east).normalize();
  const up = d
    .clone()
    .addScaled(north, along / R)
    .normalize();
  const forward = north
    .clone()
    .scale(Math.cos(turn))
    .addScaled(east, Math.sin(turn))
    .addScaled(up, -0.12)
    .normalize();
  return {
    eye: up.clone().scale(R + 302),
    forward,
    up,
    fovY: Math.PI / 4,
    aspect: screen.width / screen.height,
    viewportHeight: screen.height,
    radius: R,
    exaggeration: 1,
    maxHeight: 1500,
  };
}

const { terrainSlots } = DEVICE_PROFILE.budgets.memory;

describe.each(Object.entries(SCREENS))("the device's terrain pool on a %s", (_, screen) => {
  it('holds a standing view, a turn and a walk, and builds nothing twice', () => {
    const pool = new Pool(terrainSlots);
    const both = (along: number, turn: number) => pool.frame(viewAt(screen, along, turn));
    let missing = 0;
    for (let f = 0; f < 600; f++) missing = both(0, 0).missing;
    expect(missing).toBe(0);
    const fit = pool.fit;
    const standing = pool.built;
    for (let f = 0; f < 60; f++) both(0, 0);
    expect(pool.built).toBe(standing);
    // Once round in six seconds: what a turn asks for beside the standing view.
    for (let f = 0; f <= 180; f++) both(0, (2 * Math.PI * f) / 180);
    const turned = pool.built - standing;
    expect(turned).toBeLessThan(terrainSlots / 4);
    // 150 m at a run, then still: nothing is left unbuilt.
    const steps = Math.round(150 / (5.5 * DT));
    for (let f = 1; f <= steps; f++) both(5.5 * DT * f, 0);
    const walked = pool.built - standing - turned;
    for (let f = 0; f < 120; f++) missing = both(150, 0).missing;
    expect(missing).toBe(0);
    // Far from a tile set a frame, which a pool in want builds.
    expect(walked).toBeLessThan(steps);
    // The selection gives way by little: a pixel and a half for each allowed at full quality.
    expect(fit).toBeLessThan(1.5);
    console.log(
      `${screen.width} × ${screen.height}: a cut of at most ${pool.most} nodes in ${terrainSlots} slots, ` +
        `the error allowed ×${fit.toFixed(2)}; built ${standing} standing, ${turned} turning, ${walked} over 150 m`,
    );
  });

  it('draws coarser from a pool too small, without a gap and without building on and on', () => {
    const pool = new Pool(96);
    const v = viewAt(screen, 0, 0);
    for (let f = 0; f < 600; f++) pool.frame(v);
    const leaves = pool.cut.leaves();
    // The leaves cover the sphere: each face's area is the sum of its leaves'.
    const area = leaves.reduce((s, l) => s + 4 ** -l.tile.level, 0);
    expect(area).toBeCloseTo(6, 9);
    // Eight a frame before the waiting tiles were kept.
    const built = pool.built;
    for (let f = 0; f < 60; f++) pool.frame(v);
    expect(pool.built).toBe(built);
  });
});
