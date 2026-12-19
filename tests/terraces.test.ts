/**
 * The terraces (WP-2.64b): the step function's continuity, balance and flat treads; one flight
 * across two neighboring cells; the plan on a synthetic hillside keeping out of a river's channel,
 * a tunnel's mouth and the built-up ground, deterministic and switched off by its flag.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import {
  TILE_STRIDE,
  tileSampleDirection,
  tileSampleIndex,
  TILE_BORDER,
  TILE_TEXELS,
  tileForDirection,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  riserRamp,
  riserShare,
  TERRACE,
  terraceHeight,
  TerrainEdits,
  TERRACE_LOD,
  terraceLod,
  type TerraceFlight,
} from '../src/world/edits';
import { localFrame } from '../src/world/edits/frame';
import { convexDistance, ringMiter } from '../src/world/edits/stack';
import { BoundaryStyle, FieldSystem, planTerraces, TERRACE_PLAN } from '../src/world/farmland';
import type { WorldGraph } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import { editsExcerpt } from '../src/world/networks/seamBake';
import type { RiverSegments } from '../src/world/riverIndex';

const R = 500_000;

describe('the step function', () => {
  const z0 = 0.7;
  const step = 2.5;
  const riser = 0.3;
  it('is continuous, never falls and keeps its treads level', () => {
    let last = terraceHeight(100, 0, 0, z0, step, riser, TERRACE.keep);
    for (let e = 100.001; e < 130; e += 0.001) {
      const t = terraceHeight(e, 0, 0, z0, step, riser, TERRACE.keep);
      expect(t - last).toBeGreaterThanOrEqual(-1e-9);
      // At most the riser's peak gain, 1.5 / riser, times the step in e.
      expect(t - last).toBeLessThan((1.5 / riser) * 0.001 + 1e-9);
      last = t;
    }
    // A tread: the ground over the first 1 − riser of a step holds one height.
    const a = terraceHeight(z0 + 10 * step + 0.05, 0, 0, z0, step, riser, 0);
    const b = terraceHeight(z0 + 10 * step + (1 - riser) * step - 0.05, 0, 0, z0, step, riser, 0);
    expect(a).toBe(b);
  });
  it('balances its cut and fill over a step', () => {
    let sum = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const e = 200 + ((i + 0.5) / n) * step;
      sum += terraceHeight(e, 0, 0, z0, step, riser, 0) - e;
    }
    expect(Math.abs(sum / n)).toBeLessThan(1e-3);
  });
  it('steps the data alone and keeps a share of the high band on the treads', () => {
    const hi = 0.8;
    const det = 1.9;
    const e = 200.3;
    const flat = terraceHeight(e - det, 0, 0, z0, step, riser, 0);
    expect(terraceHeight(e, det, hi, z0, step, riser, TERRACE.keep)).toBeCloseTo(
      flat + TERRACE.keep * hi,
      9,
    );
  });
  it('climbs a riser at an even gradient, eased at its toe and crest', () => {
    const b = TERRACE.ease;
    expect(riserRamp(0)).toBe(0);
    expect(riserRamp(1)).toBe(1);
    expect(riserRamp(0.5)).toBeCloseTo(0.5, 12);
    for (const t of [b, 1 - b]) expect(riserRamp(t - 1e-9)).toBeCloseTo(riserRamp(t + 1e-9), 6);
    // The middle's gradient is even, the peak's, 1 / (1 − ease) of the mean.
    const g = (t: number) => (riserRamp(t + 1e-6) - riserRamp(t - 1e-6)) / 2e-6;
    for (const t of [b + 0.01, 0.3, 0.5, 0.7, 1 - b - 0.01])
      expect(g(t)).toBeCloseTo(1 / (1 - b), 4);
    expect(g(0.01)).toBeLessThan(g(0.5));
  });
  it('makes grassy risers about 1 : 1, stone faces steeper, none shorter than the mesh holds', () => {
    expect(riserShare(0.2, false)).toBeCloseTo(0.2 / (1 - TERRACE.ease), 9);
    expect(riserShare(0.2, true)).toBeLessThan(riserShare(0.2, false) / 3);
    expect(riserShare(0.9, false)).toBe(TERRACE.maxRiser);
    // On ground steeper than its mean, the least run is taken where it is steepest.
    expect(riserShare(0.1, true, 3, 0.2)).toBeCloseTo((TERRACE.minRun * 0.2) / 3, 12);
    // A run of at least minRun m: a stone face of 3 m on a 20% slope, a step of 15 m.
    // A grassy rise of 3 m on a 10% slope: a step of 30 m, at least 9 m of it the riser.
    expect(riserShare(0.2, true, 3) * (3 / 0.2)).toBeCloseTo(TERRACE.minRun, 9);
    expect(riserShare(0.1, false, 3)).toBeCloseTo(0.3, 9);
  });
});

describe('the edge-line distance', () => {
  // A counterclockwise hexagon of circumradius 100.
  const ring: number[] = [];
  for (let k = 0; k < 6; k++)
    ring.push(100 * Math.cos((k * Math.PI) / 3), 100 * Math.sin((k * Math.PI) / 3));
  const m = ringMiter(ring);
  it('is the exact distance inside and the miter outside a corner', () => {
    expect(convexDistance(ring, 0, 6, 0, 0, 1e9)).toBeCloseTo(-50 * Math.sqrt(3), 9);
    // Beyond an edge's middle, the distance to that edge (the apothem 50√3 from the center).
    const mid = { x: 75, y: 25 * Math.sqrt(3) };
    const out = 1 + 10 / (50 * Math.sqrt(3));
    expect(convexDistance(ring, 0, 6, mid.x * out, mid.y * out, 1e9)).toBeCloseTo(10, 9);
    // Along the corner's bisector at t past the corner: t sin 60°.
    expect(convexDistance(ring, 0, 6, 110, 0, 1e9)).toBeCloseTo(10 * Math.sin(Math.PI / 3), 9);
    expect(m).toBeCloseTo(1 / Math.sin(Math.PI / 3), 9);
  });
  it('stops at the first edge past outer, where the falloff is nothing', () => {
    const d = convexDistance(ring, 0, 6, 300, 0, 8);
    expect(d).toBeGreaterThanOrEqual(8);
  });
});

describe('the operator', () => {
  const c = latLonToDirection(10 * DEG, 20 * DEG);
  const { east, north } = localFrame(c);
  const at = (n: number, e: number) =>
    c
      .clone()
      .addScaled(north, n / R)
      .addScaled(east, e / R)
      .normalize();
  const ground = (d: Readonly<Vec3d>) => 600 + 0.2 * d.clone().sub(c).dot(north) * R;
  const flight = (ring: number[]): TerraceFlight => ({
    center: c,
    ring: Float64Array.from(ring),
    z0: 0.4,
    step: 2,
    riser: 0.3,
    stone: false,
    settlement: 0,
    slope: 0.2,
  });
  // Two cells sharing the edge north = 0..., one flight across it.
  const left = flight([-200, -200, 200, -200, 200, 0, -200, 0]);
  const right = flight([-200, 0, 200, 0, 200, 200, -200, 200]);
  const edits = new TerrainEdits({ radius: R, terraces: [left, right] });
  it('refines the tiles under a flight and no other', () => {
    const under = tileForDirection(c, 12);
    expect(edits.terraceError(under)).toBe(2 * TERRACE_LOD.gain);
    expect(edits.terraceError(tileForDirection(c, 8))).toBe(2 * TERRACE_LOD.gain);
    expect(edits.terraceError(tileForDirection(c, 5))).toBe(0);
    const far = c
      .clone()
      .addScaled(north, 3000 / R)
      .normalize();
    expect(edits.terraceError(tileForDirection(far, 12))).toBe(0);
    expect(new TerrainEdits({ radius: R }).terraceError(under)).toBe(0);
  });
  it('steps the ground across the shared edge as one flight', () => {
    for (let n = -150; n <= 150; n += 1.7)
      for (const e of [-100, -3, 0, 2.5, 100]) {
        const d = at(n, e);
        const h = ground(d);
        expect(edits.apply(d, h)).toBeCloseTo(terraceHeight(h, 0, 0, 0.4, 2, 0.3, TERRACE.keep), 6);
      }
  });
  it('draws the steps as a mesh can hold them, and none where it cannot', () => {
    expect(terraceLod(20, 0.3, 0)).toEqual([0.3, 1]);
    expect(terraceLod(20, 0.3, 3)).toEqual([0.75, 1]);
    expect(terraceLod(20, 0.3, 5)).toEqual([1, 1]);
    const [r6, f6] = terraceLod(20, 0.3, 6);
    expect(r6).toBe(1);
    expect(f6).toBeCloseTo(20 / 6 - TERRACE_LOD.fadeSpacings, 12);
    expect(terraceLod(20, 0.3, 7)[1]).toBe(0);
    // These flights' steps run 2 / 0.2 = 10 m: whole at 2.5 m between vertices, faded at 2.8 m,
    // gone at 3.4 m; the selection refines a tile under them until its mesh holds them whole.
    const t = tileForDirection(c, 12);
    expect(edits.drawnLists(t, 2.5)?.pieces.length).toBe(edits.tileLists(t)!.pieces.length);
    expect(edits.drawnLists(t, 3.4)).toBeNull();
    expect(edits.terraceError(t, 2.8)).toBe(2 * TERRACE_LOD.gain);
    expect(edits.terraceError(t, 2.5)).toBe(0);
    const d = at(30, 10);
    expect(edits.drawnForTile(t, 0)!(d, ground(d))).toBe(edits.forTile(t)!(d, ground(d)));
    const h = ground(d);
    expect(edits.drawnForTile(t, 2.8)!(d, h) - h).toBeCloseTo(
      (terraceHeight(h, 0, 0, 0.4, 2, 1, TERRACE.keep) - h) * (10 / 2.8 - TERRACE_LOD.fadeSpacings),
      9,
    );
  });
  it('leaves the tunnel seams traced without the flights', () => {
    const got = editsExcerpt(edits, [], [], [tileForDirection(c, 6)]);
    expect(got).toEqual({ corridors: [], mouths: [], bores: [], walls: [] });
  });
  it('fades out across the outer edge and leaves the ground beyond it', () => {
    for (let n = -150; n <= 150; n += 7) {
      const d = at(n, 200 + TERRACE.fade / 2 + 0.01);
      expect(edits.apply(d, ground(d))).toBe(ground(d));
    }
  });
});

describe('the plan', () => {
  const home = latLonToDirection(12 * DEG, 30 * DEG);
  const { east, north } = localFrame(home);
  const at = (n: number, e: number) =>
    home
      .clone()
      .addScaled(north, n / R)
      .addScaled(east, e / R)
      .normalize();
  // A hillside rising 18% to the north.
  const ground = (d: Readonly<Vec3d>) => 600 + 0.18 * d.clone().sub(home).dot(north) * R;
  /** Woods east of the village (cover bytes: forest density in the upper seven bits). */
  let wooded = false;
  const synthesize = async (keys: readonly TileKey[]) =>
    keys.map((k) => {
      const cover = new Uint8Array(TILE_STRIDE * TILE_STRIDE);
      const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
      const d = new Vec3d();
      for (let y = -TILE_BORDER; y < TILE_TEXELS + TILE_BORDER; y++)
        for (let x = -TILE_BORDER; x < TILE_TEXELS + TILE_BORDER; x++) {
          const i = tileSampleIndex(x, y);
          if (i < 0 || i >= height.length) continue;
          height[i] = ground(tileSampleDirection(k, x, y, d));
          if (wooded && d.clone().sub(home).dot(east) > 0) cover[i] = 127 << 1;
        }
      return { height, cover };
    });
  // A river 450 m east, running north, 30 m wide.
  const a = at(-2000, 450);
  const b = at(2000, 450);
  const rivers: RiverSegments = {
    count: 1,
    data: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z, 30, 30, 0, 0, 0, 0]),
  };
  const mouth = at(0, -600);
  const population = 400;
  const graph = {
    settlements: {
      cells: Int32Array.from([0]),
      points: Float64Array.from([home.x, home.y, home.z]),
      population: Float32Array.from([population]),
    },
  } as unknown as WorldGraph;
  const fields = {
    system: Uint8Array.from([FieldSystem.Terraces]),
    boundary: Uint8Array.from([BoundaryStyle.Open]),
    style: Uint8Array.from([0]),
  };
  const plan = () =>
    planTerraces({
      graph,
      fields,
      radius: R,
      seed: 7,
      fieldSeed: 12345,
      synthesize,
      rivers,
      avoid: [{ dir: mouth, radius: 200 }],
    });
  it('terraces the hillside within its bounds, deterministically', async () => {
    const p = await plan();
    expect(p.flights.length).toBeGreaterThan(3);
    expect(p.flights.length).toBeLessThanOrEqual(TERRACE_PLAN.flights);
    for (const f of p.flights) {
      expect(f.slope).toBeGreaterThan(0.17);
      expect(f.slope).toBeLessThan(0.19);
      expect(f.step).toBeGreaterThanOrEqual(TERRACE_PLAN.rise[0]);
      expect(f.step).toBeLessThanOrEqual(TERRACE_PLAN.rise[1]);
      expect(f.stone).toBe(false);
    }
    const q = await plan();
    expect(q.flights).toEqual(p.flights);
  });
  it('keeps out of the river, the mouth and the built-up ground', async () => {
    const p = await plan();
    const edits = new TerrainEdits({ radius: R, terraces: p.flights });
    let touched = 0;
    for (let n = -1500; n <= 1500; n += 10)
      for (let e = -1500; e <= 1500; e += 10) {
        const d = at(n, e);
        const h = ground(d);
        const moved = edits.apply(d, h) !== h;
        if (moved) touched++;
        // The river's channel and its clearance.
        if (Math.abs(e - 450) < 15 + TERRACE_PLAN.riverClear)
          expect(moved, `river ${n},${e}`).toBe(false);
        // The mouth.
        if (Math.hypot(n, e + 600) < 200) expect(moved, `mouth ${n},${e}`).toBe(false);
        // The village's built-up ground and its clearing.
        if (Math.hypot(n, e) < builtUpRadius(population) + TERRACE_PLAN.townClear)
          expect(moved, `village ${n},${e}`).toBe(false);
      }
    expect(touched).toBeGreaterThan(1000);
  });
  it('leaves the woods unstepped', async () => {
    wooded = true;
    try {
      const p = await plan();
      expect(p.flights.length).toBeGreaterThan(0);
      expect(p.stats.rejected.forest).toBeGreaterThan(0);
      for (const f of p.flights) {
        // No flight's center lies in the woods (the cells east of the village).
        const c = f.center.clone().sub(home).dot(east) * R;
        expect(c).toBeLessThan(0);
      }
    } finally {
      wooded = false;
    }
  });
  it('plans convex flights', async () => {
    for (const f of (await plan()).flights) {
      const r = f.ring;
      const n = r.length / 2;
      let pos = 0;
      let neg = 0;
      for (let i = 0; i < n; i++) {
        const [a, b, c] = [i, (i + 1) % n, (i + 2) % n];
        const cross =
          (r[2 * b]! - r[2 * a]!) * (r[2 * c + 1]! - r[2 * b + 1]!) -
          (r[2 * b + 1]! - r[2 * a + 1]!) * (r[2 * c]! - r[2 * b]!);
        if (cross > 1e-6) pos++;
        else if (cross < -1e-6) neg++;
      }
      expect(Math.min(pos, neg)).toBe(0);
    }
  });
  it('plans none when switched off', async () => {
    TERRACE_PLAN.enabled = false;
    try {
      expect((await plan()).flights).toEqual([]);
    } finally {
      TERRACE_PLAN.enabled = true;
    }
  });
});
