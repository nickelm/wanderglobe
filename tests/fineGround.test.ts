/**
 * The ground the profile reads (WP-2.93a): the drawn ground before the edits at the plan's
 * points, the same function the renderer's surface sampler draws at the finest level.
 */
import { describe, expect, it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import { rng } from '../src/core/rng';
import {
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  RENDER_DETAIL,
  renderDetailOctaves,
  surfaceSampler,
} from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { MAX_BAKED_LEVEL, NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { buildAlignments } from '../src/world/networks/build';
import {
  drawnGroundSampler,
  drawnRouterGround,
  drawnTileOf,
  NO_LAKE_BELOW,
  planGroundTiles,
  PROFILE_GROUND_LEVEL,
  profileTile,
  regroundPlan,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import { ALIGN_LEVEL, groundCover } from '../src/world/networks/tileHeights';
import { alignLink, crossingDeck, NETWORK, planLink } from '../src/world/networks/link';
import { CROSSING_TUNING } from '../src/world/networks/riverCrossings';
import { channelDepth } from '../src/world/riverIndex';
import type { LinkPlan, LinkTask } from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { drawnDetailOctaves } from '../src/world/tileSurface';

const R = PLANET_RADIUS;
const center = latLonToDirection(10 * DEG, 20 * DEG);
const frame = gnomonic(center, R);

/** Synthetic data tile heights from an analytic field (rolling hills 300 ± 200 m). */
function fakeData(k: TileKey): TileData {
  const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++)
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER] =
        300 + 200 * Math.sin(d.x * 400) * Math.cos(d.z * 300);
    }
  const n = TILE_STRIDE * TILE_STRIDE;
  return {
    key: k,
    height,
    material: new Uint32Array(n).fill(8),
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: 0,
    maxHeight: 500,
  };
}

describe('the drawn ground the profile reads', () => {
  it('reads the finest baked data tiles and the render detail’s default octaves', () => {
    expect(PROFILE_GROUND_LEVEL).toBe(MAX_BAKED_LEVEL);
    expect(RENDER_DETAIL.finestLevel).toBe(9);
    expect(drawnDetailOctaves(R)).toEqual(renderDetailOctaves(12, R));
  });

  it('is the renderer’s surface at the finest level, before the edits, within a millimeter', () => {
    const noise = renderDetailNoise(1983);
    const opts = { radius: R, reliefScale: 0.157, mode: 'height', detail: noise } as MeshOptions;
    const data = new Map<string, TileData>();
    const dataOf = (k: TileKey) => {
      const s = tileKeyString(k);
      if (!data.has(s)) data.set(s, fakeData(k));
      return data.get(s)!;
    };
    const r = rng(7, 'test-points');
    const uv = { face: 0 as const, u: 0, v: 0 };
    let worst = 0;
    let spread = 0;
    for (let q = 0; q < 200; q++) {
      const d = frame.toSphere((r.nextFloat() - 0.5) * 40_000, (r.nextFloat() - 0.5) * 40_000);
      const k6 = tileForDirection(d, PROFILE_GROUND_LEVEL);
      const src = dataOf(k6);
      const heights = new Map([[tileKeyString(k6), src.height]]);
      const mine = drawnGroundSampler(heights, R, noise).height(d);
      // The twin's base (tools/editsTwin.ts): level 12's surface sampler over its data tile.
      const t12 = tileForDirection(d, 12);
      directionToCubeFace(d, uv);
      const n = TILE_TEXELS * (1 << 12);
      const theirs = surfaceSampler(
        t12,
        12,
        src,
        opts,
      )(uv.u * n - t12.x * TILE_TEXELS, uv.v * n - t12.y * TILE_TEXELS, d);
      worst = Math.max(worst, Math.abs(mine - theirs));
      spread = Math.max(spread, Math.abs(mine - 300));
    }
    expect(worst).toBeLessThan(1e-3);
    expect(spread).toBeGreaterThan(10);
  });

  it('counts lookups outside its tiles', () => {
    const g = drawnGroundSampler(new Map(), R, renderDetailNoise(1));
    expect(g.height(center)).toBe(0);
    expect(g.missing()).toBe(1);
  });
});

/** A ridge across the link, as tests/networkLink.test.ts has it. */
const ridge = (d: Readonly<Vec3d>) => {
  const [x, y] = frame.toPlane(d);
  return 100 + 600 * Math.exp(-((x / 2000) ** 2)) + 20 * Math.sin(y / 700);
};

function task(xs: number[], id = 0): LinkTask {
  const anchors = new Float64Array(xs.length * 3);
  xs.forEach((x, i) => {
    const d = frame.toSphere(x, 0.37 * x);
    anchors.set([d.x, d.y, d.z], i * 3);
  });
  return {
    id,
    network: NETWORK.Road,
    line: id,
    anchors,
    cls: 'local',
    fallback: ['mountainRoad'],
  };
}

describe('the plan read again', () => {
  const plan = planLink(task([-9000, 0, 9000]), ridge, R);

  it('lists a data tile under every point', () => {
    const keys = new Set(planGroundTiles(plan.points).map(tileKeyString));
    const d = new Vec3d();
    for (let i = 0; i < plan.points.length; i += 3) {
      d.set(plan.points[i]!, plan.points[i + 1]!, plan.points[i + 2]!);
      expect(keys.has(tileKeyString(tileForDirection(d, PROFILE_GROUND_LEVEL)))).toBe(true);
    }
  });

  it('replaces the ground and nothing of the router’s', () => {
    const lower = regroundPlan(plan, (d) => ridge(d) - 5);
    expect(lower.points).toBe(plan.points);
    expect(lower.s).toBe(plan.s);
    expect(lower.cls).toBe(plan.cls);
    for (let i = 0; i < plan.s.length; i++)
      expect(lower.ground[i]).toBeCloseTo(plan.ground[i]! - 5, 6);
    // The same ground gives the same plan's profile.
    const same = regroundPlan(plan, ridge);
    expect(Array.from(same.ground)).toEqual(Array.from(plan.ground));
  });

  it('sets a crossing’s deck again over the new banks', () => {
    const fake: LinkPlan = {
      ...plan,
      crossings: [
        { lo: 10, hi: 14, deck: 0, water: null, clearance: 5, record: new Array(10).fill(0) },
      ],
    };
    const flat = regroundPlan(fake, () => 50);
    // No river surface: the lowest ground stands in, plus the clearance; the banks + 1 is less.
    expect(flat.crossings[0]!.deck).toBe(55);
    expect(flat.crossings[0]!.record[7]).toBe(55);
    expect(flat.crossings[0]!.record[9]).toBe(5);
    const high = regroundPlan(
      { ...fake, crossings: [{ ...fake.crossings[0]!, water: 40 }] },
      () => 50,
    );
    expect(high.crossings[0]!.deck).toBe(51);
    expect(high.crossings[0]!.record[9]).toBe(11);
  });

  it('holds a river’s water to the drawn bed under the span (WP-2.111, D-666)', () => {
    // A 10 m river (record field 5) whose index surface stands 156 m over the drawn valley,
    // as at seed 1983's arches-a (D-660): the water is the bed plus the channel's depth plus
    // the slack, and the deck the class's clearance over that, not over the index's surface.
    const record = new Array(10).fill(0);
    record[5] = 10;
    const crossing = { lo: 10, hi: 14, deck: 0, water: 578, clearance: 5, record };
    const valley = regroundPlan({ ...plan, crossings: [crossing] }, () => 422);
    const water = 422 + channelDepth(10) + CROSSING_TUNING.waterSlack;
    expect(valley.crossings[0]!.deck).toBeCloseTo(water + 5, 9);
    expect(valley.crossings[0]!.record[7]).toBeCloseTo(water + 5, 9);
    expect(valley.crossings[0]!.record[9]).toBeCloseTo(5, 9);
    // The index's surface is kept for the record, and where it lies within the drawn channel
    // it stands unchanged.
    expect(valley.crossings[0]!.water).toBe(578);
    const drawn = regroundPlan({ ...plan, crossings: [{ ...crossing, water: 422.5 }] }, () => 422);
    expect(drawn.crossings[0]!.deck).toBe(427.5);
    // With no width (the router's plan), the index's surface is read as before.
    expect(crossingDeck([422, 422], 0, 1, 578, 5).deck).toBe(583);
  });

  it('keeps a crossing over a drawn lake above the lake (WP-2.111, D-666)', () => {
    // Seed 27's arches-a: the river runs into a lake drawn at 1012 m over an 871 m bed. The
    // held water would sit on the bed; the lake's level, where it stands over the span, wins.
    const record = new Array(10).fill(0);
    record[5] = 10;
    const crossing = { lo: 10, hi: 14, deck: 0, water: 1012, clearance: 5, record };
    const lake = () => 1012;
    const over = regroundPlan({ ...plan, crossings: [crossing] }, () => 871, lake);
    expect(over.crossings[0]!.lake).toBe(1012);
    expect(over.crossings[0]!.deck).toBe(1017);
    // A lake level under the drawn ground there is not over the span.
    const under = regroundPlan({ ...plan, crossings: [crossing] }, () => 1100, lake);
    expect(under.crossings[0]!.lake).toBeNull();
    expect(crossingDeck([871, 871], 0, 1, 1012, 5, { width: 10, lake: null }).deck).toBe(
      871 + channelDepth(10) + CROSSING_TUNING.waterSlack + 5,
    );
  });

  it('reads the synthesizer’s lakes, and none on a dry tile', () => {
    expect(NO_LAKE).toBeLessThan(NO_LAKE_BELOW);
    const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
    const dry = drawnTileOf({ height, lake: new Float32Array(height.length).fill(NO_LAKE) });
    expect(dry.lake).toBeUndefined();
    const wet = new Float32Array(height.length).fill(NO_LAKE);
    wet[TILE_STRIDE * 40 + 40] = 300;
    expect(drawnTileOf({ height, lake: wet }).lake).toBe(wet);
  });
});

describe('the stage in two steps', () => {
  it('plans, synthesizes the data tiles under each plan and designs in task order', async () => {
    const tasks = [0, 1, 2].map((id) => task([-9000 + id * 3000, -1000 + id * 3000], id));
    let ground = 0;
    const al = await buildAlignments({
      tasks,
      radius: R,
      workers: 2,
      synthesize: (ks) => Promise.resolve(ks.map(() => ({ height: new Float32Array(1) }))),
      plan: async (tk) => {
        await new Promise((r) => setTimeout(r, (3 - tk.id) * 5));
        return planLink(tk, ridge, R);
      },
      synthesizeGround: (ks) => {
        ground += ks.length;
        expect(ks.every((k) => k.level === PROFILE_GROUND_LEVEL)).toBe(true);
        return Promise.resolve(ks.map(() => ({ height: new Float32Array(1) })));
      },
      profile: (plan, tiles) => {
        const have = new Set(tiles.map(([s]) => s));
        for (const k of planGroundTiles(plan.points)) expect(have.has(tileKeyString(k))).toBe(true);
        return Promise.resolve(alignLink(tasks[plan.id]!, ridge, R));
      },
    });
    expect(Array.from(al.line)).toEqual([0, 1, 2]);
    expect(al.groundTiles).toBe(ground);
    expect(ground).toBeGreaterThan(0);
  });
});

describe('the router on the drawn ground (WP-2.112)', () => {
  it('reads the drawn ground with or without the detail, and the same tiles’ cover', () => {
    const noise = renderDetailNoise(1983);
    const d = latLonToDirection(10.01 * DEG, 20.02 * DEG);
    const k = tileForDirection(d, PROFILE_GROUND_LEVEL);
    const t = fakeData(k);
    t.material[0] = 0; // one sample of open water in the border, the rest forest-free land
    const drawn = new Map([[tileKeyString(k), drawnTileOf(t)]]);
    expect(drawn.get(tileKeyString(k))!.cover).toEqual(groundCover(t.material));
    expect(profileTile(drawn.get(tileKeyString(k))!).cover).toBeUndefined();
    const heights = new Map([[tileKeyString(k), t.height]]);
    const withDetail = drawnRouterGround(drawn, R, noise, true);
    const without = drawnRouterGround(drawn, R, noise, false);
    expect(withDetail.height(d)).toBe(drawnGroundSampler(heights, R, noise).height(d));
    expect(without.height(d)).toBe(drawnGroundSampler(heights, R, noise, []).height(d));
    expect(withDetail.height(d)).not.toBe(without.height(d));
    expect(withDetail.cover(d)).toBe(groundCover(new Uint32Array([8]))[0]);
    expect(withDetail.missing()).toBe(0);
    withDetail.height(latLonToDirection(-40 * DEG, 100 * DEG));
    expect(withDetail.missing()).toBe(1);
  });

  it('routes a road over the data tiles under its bands and a path over level 5', async () => {
    const road = task([-9000, -3000], 0);
    const path: LinkTask = {
      ...task([-6000, 0], 1),
      network: NETWORK.Path,
      cls: 'footpath',
      fallback: [],
    };
    const levels = new Map<number, number[]>();
    await buildAlignments({
      tasks: [road, path],
      radius: R,
      workers: 1,
      synthesize: (ks) => Promise.resolve(ks.map(() => ({ height: new Float32Array(1) }))),
      plan: (tk, tiles) => {
        levels.set(tk.id, [...new Set(tiles.map(([s]) => Number(s.split('/')[1])))]);
        return Promise.resolve(planLink(tk, ridge, R));
      },
      synthesizeGround: (ks) =>
        Promise.resolve(ks.map(() => ({ height: new Float32Array(1), cover: new Uint8Array(1) }))),
      profile: (_plan, tiles) => {
        expect(tiles.every(([, t]) => t.cover === undefined)).toBe(true);
        return Promise.resolve(alignLink(road, ridge, R));
      },
    });
    expect(levels.get(0)).toEqual([PROFILE_GROUND_LEVEL]);
    expect(levels.get(1)).toEqual([ALIGN_LEVEL]);
  });
});
