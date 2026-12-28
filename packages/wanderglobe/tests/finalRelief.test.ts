/**
 * The named relief on the final world (`src/world/geography/finalRelief.ts`, WP-2.87): seed
 * 1983's coarse graph over a stand-in final grid (its heights at twice the resolution, the land
 * steeper, and a 9 km cone on one of its ranges), and the peaks' tops on analytic tiles.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { TILE_BORDER, TILE_SAMPLES, TILE_STRIDE, tileSampleDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { placeRegistry, placesOf, resolveGoto } from '../src/dev/places';
import {
  applyFinalRelief,
  FINAL_RELIEF_KINDS,
  highestPeak,
  namedSummit,
  peaksOnTiles,
} from '../src/world/geography/finalRelief';
import type { SightTiles } from '../src/world/geology/landformSites';
import { FeatureKind } from '../src/world/graph/graph';
import type { FeatureList, WorldGraph } from '../src/world/graph/graph';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';

const R = PLANET_RADIUS;
const arc = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) =>
  Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * R;
const anchorOf = (f: FeatureList, i: number) =>
  new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
const isRelief = (k: number) => FINAL_RELIEF_KINDS.includes(k as FeatureKind);

/** Tiles of an analytic ground (m at a unit direction), as the synthesizer hands them on. */
function analyticTiles(height: (d: Readonly<Vec3d>) => number): SightTiles {
  return {
    generate(keys: readonly TileKey[]) {
      const d = new Vec3d();
      return Promise.resolve(
        keys.map((key) => {
          const h = new Float32Array(TILE_STRIDE * TILE_STRIDE);
          for (let sy = -TILE_BORDER; sy < TILE_SAMPLES + TILE_BORDER; sy++)
            for (let sx = -TILE_BORDER; sx < TILE_SAMPLES + TILE_BORDER; sx++)
              h[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER] = height(
                tileSampleDirection(key, sx, sy, d),
              );
          return { key, height: h };
        }),
      );
    },
  };
}

describe('the named relief on the final world', () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983 };
  const coarse = new CubeGrid(128);
  const w = buildWorld(params, { grid: coarse });
  const pristine = structuredClone(w.graph);
  const f0 = w.graph.features;
  // The cone stands on the lowest named peak that lies in a range.
  let base = -1;
  for (let i = 0; i < f0.count; i++)
    if (
      f0.kind[i] === FeatureKind.Peak &&
      f0.parent[i]! >= 0 &&
      (base < 0 || f0.height[i]! < f0.height[base]!)
    )
      base = i;
  const cone = anchorOf(f0, base);
  // The stand-in final grid: twice the coarse resolution, land relief times six, the cone.
  const n = 256;
  const height = new Float32Array(6 * n * n);
  const d = new Vec3d();
  for (let c = 0; c < height.length; c++) {
    cellCenterDirection(n, c, d);
    const h = w.world.maps.height[coarse.cellOfDirection(d)]!;
    height[c] = Math.max(h > 0 ? h * 6 : h, 9000 - arc(d, cone) * 0.5);
  }
  let topCell = 0;
  for (let c = 1; c < height.length; c++) if (height[c]! > height[topCell]!) topCell = c;
  const input = {
    n,
    height,
    reliefScale: params.reliefScale,
    radius: params.radius,
    seed: params.seed,
    grid: coarse,
  };
  const relief = applyFinalRelief({ ...input, graph: w.graph });
  const g = w.graph;
  const f = g.features;

  it('names the highest summit, on its highest global cell, in a range', () => {
    const hp = highestPeak(f);
    expect(hp).toBeGreaterThanOrEqual(0);
    expect(f.height[hp]).toBe(height[topCell]);
    expect(anchorOf(f, hp).distanceTo(cellCenterDirection(n, topCell))).toBeLessThan(1e-12);
    expect(f.names[hp]).toMatch(/^Mount [A-Z]/);
    const range = f.parent[hp]!;
    expect(range).toBeGreaterThanOrEqual(0);
    expect(f.kind[range]).toBe(FeatureKind.Range);
    expect(f.height[range]).toBeGreaterThanOrEqual(f.height[hp]!);
    expect(relief.peaks.some((p) => p.feature === hp && p.cell === topCell)).toBe(true);
    // Its heights are the final grid's, not the coarse pass's.
    expect(f.height[hp]).toBeGreaterThan(8000);
    expect(f0.height[base]).toBeLessThan(2000);
  });

  it('keeps the names its peoples gave a height, and calls the others after the country', () => {
    const graph = structuredClone(pristine);
    const p = pristine.features;
    const featureNames = Array.from({ length: p.count }, (_, i) =>
      isRelief(p.kind[i]!) ? `Known ${i}` : undefined,
    );
    const given = {
      featureNames,
      settlements: {
        points: Float64Array.of(0, 1, 0),
        population: Float32Array.of(100),
        culture: Int16Array.of(0),
      },
      cultures: [{ country: ['Fold', 'Reach', 'Verge'] }],
    };
    applyFinalRelief({ ...input, graph, given });
    const names = graph.features.names;
    const known = names.flatMap((name, i) => (name.startsWith('Known ') ? [i] : []));
    expect(known.length).toBeGreaterThan(featureNames.filter(Boolean).length / 3);
    for (const i of known) {
      const was = Number(names[i]!.slice(6));
      expect(graph.features.kind[i]).toBe(p.kind[was]);
      expect(arc(anchorOf(graph.features, i), anchorOf(p, was))).toBeLessThan(40_001);
    }
    expect(names.filter((x) => /Fold|Reach|Verge/.test(x)).length).toBe(3);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps every other feature, its name and every reference to it', () => {
    const p = pristine.features;
    const kept: number[] = [];
    for (let i = 0; i < p.count; i++) if (!isRelief(p.kind[i]!)) kept.push(i);
    kept.forEach((i, to) => {
      expect(f.kind[to]).toBe(p.kind[i]);
      expect(f.names[to]).toBe(p.names[i]);
      expect(anchorOf(f, to).equals(anchorOf(p, i))).toBe(true);
      const parent = p.parent[i]!;
      expect(parent >= 0 ? f.names[f.parent[to]!] : f.parent[to]).toBe(
        parent >= 0 ? p.names[parent] : -1,
      );
    });
    for (let i = kept.length; i < f.count; i++) expect(isRelief(f.kind[i]!)).toBe(true);
    const name = (list: FeatureList, id: number) => (id >= 0 ? list.names[id] : null);
    expect(g.wonders.map((id) => name(f, id))).toEqual(pristine.wonders.map((id) => name(p, id)));
    expect(g.nodes.map((x) => name(f, x.feature))).toEqual(
      pristine.nodes.map((x) => name(p, x.feature)),
    );
    expect((g.saltFlats ?? []).map((s) => name(f, s.feature))).toEqual(
      (pristine.saltFlats ?? []).map((s) => name(p, s.feature)),
    );
    for (const layer of ['land', 'water', 'cover'] as const)
      for (let c = 0; c < coarse.cellCount; c++)
        expect(name(f, f.layers[layer][c]!)).toBe(name(p, p.layers[layer][c]!));
    for (let c = 0; c < coarse.cellCount; c++) {
      const id = f.layers.relief[c]!;
      if (id >= 0) expect(isRelief(f.kind[id]!)).toBe(true);
    }
    // Settlements and routes are not features: untouched.
    expect(g.settlements.names).toEqual(pristine.settlements.names);
  });

  it('names the relief uniquely and the same every time', () => {
    const names = [...f.names, ...g.settlements.names].filter((x) => x);
    expect(new Set(names).size).toBe(names.length);
    const again = structuredClone(pristine) as WorldGraph;
    applyFinalRelief({ ...input, graph: again });
    expect(again.features.names).toEqual(f.names);
    expect(Array.from(again.features.height)).toEqual(Array.from(f.height));
  });

  it('moves the peaks to their tops on the tiles, and the places list names the summit', async () => {
    const hp = highestPeak(f);
    const at = anchorOf(f, hp);
    // On the tiles the top stands 700 m off the cell's center and 1.5 km higher.
    const off = at
      .clone()
      .addScaled(new Vec3d(0, 1, 0).cross(at).normalize(), 700 / R)
      .normalize();
    const tiles = analyticTiles((q) => Math.max(10, 10_500 - arc(q, off) * 0.5));
    const lift = await peaksOnTiles(g, tiles, R);
    expect(f.height[hp]).toBeGreaterThan(10_450);
    expect(arc(anchorOf(f, hp), off)).toBeLessThan(15);
    expect(lift.get(hp)).toBeGreaterThan(1400);
    expect(f.height[f.parent[hp]!]).toBe(f.height[hp]);
    const summit = namedSummit(g, height, n, R)!;
    expect(summit.name).toBe(f.names[hp]);
    expect(summit.tile!.height).toBe(f.height[hp]);
    const places = placeRegistry({ radius: R, alignments: null, graph: null, summit });
    const [place] = placesOf(places, 'summit');
    expect(place!.name).toBe(f.names[hp]);
    expect(place!.label).toBe(f.names[hp]);
    expect(place!.description).toMatch(/^10,\d{3} m, the tallest mountain of the world/);
    expect(resolveGoto('summit', places)).toBe(place);
    expect(resolveGoto(f.names[hp]!, places)).toBe(place);
  });

  it('reads the tops from the ground every GPU makes alike, where the tiles have it', async () => {
    const graph = structuredClone(g);
    const hp = highestPeak(graph.features);
    const { generate } = analyticTiles(() => 9000);
    await peaksOnTiles(graph, { bare: generate, generate: analyticTiles(() => 1).generate }, R);
    expect(graph.features.height[hp]).toBe(9000);
  });
});
