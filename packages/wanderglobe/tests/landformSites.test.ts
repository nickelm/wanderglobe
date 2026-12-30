/**
 * The landform sites and the highest summit (`src/world/geology/landformSites.ts`, WP-2.85), and
 * their places (`src/app/places.ts`).
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import {
  tileForDirection,
  TILE_BORDER,
  TILE_SAMPLES,
  TILE_STRIDE,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { headingTo } from '../src/render/world/camera/observerStations';
import { placeRegistry, placesOf, resolveGoto, SIGHT_KINDS } from '../src/dev/places';
import { globalMapSampler } from '../src/world/edits/samplers';
import {
  findLandformSites,
  highestSummit,
  LANDFORM_KINDS,
  LANDFORM_SITES,
  landformsOnTiles,
  lineOfSight,
  SUMMIT_TILES,
  summitOnTiles,
  topOnTiles,
  topsOnParts,
} from '../src/world/geology/landformSites';
import type { LandformSite, PartTiles, SightTiles } from '../src/world/geology/landformSites';
import { TILE_PART } from '../src/world/gpu/tilePart';
import { RockKind } from '../src/world/geology/rocks';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';

const R = PLANET_RADIUS;
const arc = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) =>
  Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * R;
const turn = (a: number, b: number) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

/** Tiles of an analytic ground (m at a unit direction), as the synthesizer hands them on. */
function analyticTiles(height: (d: Readonly<Vec3d>) => number): SightTiles & { read: number } {
  const out = {
    read: 0,
    generate(keys: readonly TileKey[]) {
      out.read += keys.length;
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
  return out;
}

describe('the landform sites on the coarse world of seed 1983', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid: new CubeGrid(128) });
  const geology = w.world.info.geology!;
  const n = 128;
  const input = {
    radius: R,
    height: w.world.maps.height,
    n,
    lakeDepth: w.world.maps.lakeDepth,
    geology,
    roads: w.graph.roads,
  };
  const sites = findLandformSites(input);

  it('finds landforms of the kinds and rocks the layered rock cuts, deterministically', () => {
    expect(sites.length).toBeGreaterThan(0);
    expect(findLandformSites(input)).toEqual(sites);
    const covers: number[] = [
      RockKind.Sandstone,
      RockKind.Limestone,
      RockKind.Dolomite,
      RockKind.Conglomerate,
      RockKind.Basalt,
    ];
    for (const kind of LANDFORM_KINDS) {
      const of = sites.filter((s) => s.kind === kind);
      expect(of.length).toBeLessThanOrEqual(LANDFORM_SITES.perKind);
      for (let i = 0; i < of.length; i++)
        for (let j = i + 1; j < of.length; j++)
          expect(arc(of[i]!.at, of[j]!.at)).toBeGreaterThanOrEqual(LANDFORM_SITES.spacing);
    }
    // Kinds in order.
    const order = sites.map((s) => LANDFORM_KINDS.indexOf(s.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const s of sites) {
      if (s.kind === 'cuesta') {
        expect(s.dip).toBeGreaterThanOrEqual(LANDFORM_SITES.cuesta[0]);
        expect(s.dip).toBeLessThanOrEqual(LANDFORM_SITES.cuesta[1]);
      } else if (s.kind === 'hogback') expect(s.dip).toBeGreaterThan(LANDFORM_SITES.hogback);
      else expect(s.dip).toBeLessThan(LANDFORM_SITES.flat);
      if (s.kind !== 'hogback') expect(covers).toContain(s.cap);
      expect(s.capLower).toBeGreaterThanOrEqual(LANDFORM_SITES.minCap);
      expect(s.relief).toBeGreaterThanOrEqual(LANDFORM_SITES.minRelief);
      expect(s.top).toBeGreaterThanOrEqual(s.ground);
    }
  });

  it('sees each from a road, at a middling distance, over the ground', () => {
    const heightAt = globalMapSampler(input.height, n);
    const roads = w.graph.roads;
    for (const s of sites) {
      expect(s.eyes[0]!.eye).toEqual(s.eye);
      expect(s.distance).toBeGreaterThanOrEqual(LANDFORM_SITES.roadNear - 1e-6);
      expect(s.distance).toBeLessThanOrEqual(LANDFORM_SITES.roadFar + 1e-6);
      expect(
        lineOfSight(s.eye, s.eyeGround + LANDFORM_SITES.eye, s.at, s.aim, heightAt, R, 4),
      ).toBe(true);
      // On a road: within a sample step of one of its segments.
      let near = Infinity;
      for (let q = 0; q < roads.points.length / 3; q++)
        near = Math.min(
          near,
          arc(
            s.eye,
            new Vec3d(roads.points[3 * q]!, roads.points[3 * q + 1]!, roads.points[3 * q + 2]!),
          ),
        );
      // Road polylines run between the coarse cells' centers, about 6 km apart here.
      expect(near).toBeLessThan(5000);
    }
  });

  it('becomes places: in front of each, named by its rocks, reachable by ?goto=', () => {
    const places = placeRegistry({
      radius: R,
      alignments: null,
      graph: null,
      landforms: sites,
      summit: highestSummit(input.height, n, R),
    });
    expect(placesOf(places, 'summit').length).toBe(1);
    const landforms = places.filter((p) => SIGHT_KINDS.includes(p.kind) && p.kind !== 'summit');
    expect(landforms.length).toBe(sites.length);
    for (const p of landforms) {
      expect(p.description).toMatch(/^a (cuesta|hogback|mesa edge|butte) /);
      expect(turn(p.view.heading, headingTo(p.view.spot, p.position))).toBeLessThan(1 * DEG);
      expect(p.view.height).toBe(2);
      expect(Math.abs(p.view.pitch)).toBeLessThanOrEqual(15 * DEG + 1e-9);
    }
    const summit = placesOf(places, 'summit')[0]!;
    expect(summit.label).toBe('the highest summit');
    expect(resolveGoto('summit', places)).toBe(summit);
    expect(resolveGoto('highest summit', places)).toBe(summit);
    const first = landforms[0]!;
    expect(resolveGoto(`${first.kind}:0`, places)).toBe(first);
  });
});

describe('the highest summit', () => {
  // A grid of 32 per face with one mountain: a cone of 6 km at a cell's center.
  const n = 32;
  const height = new Float32Array(6 * n * n);
  const top = 2 * n * n + 9 * n + 20;
  const peak = cellCenterDirection(n, top);
  const cone = (d: Readonly<Vec3d>) => Math.max(10, 6000 - arc(d, peak) * 0.25);
  for (let c = 0; c < height.length; c++) height[c] = cone(cellCenterDirection(n, c));

  it('stands on the highest cell, seen from a few km out', () => {
    const s = highestSummit(height, n, R)!;
    expect(s.at.distanceTo(peak)).toBeLessThan(1e-12);
    expect(s.height).toBe(height[top]);
    expect(arc(s.eye, s.at)).toBeGreaterThanOrEqual(8000 - 1);
    expect(highestSummit(new Float32Array(6 * n * n), n, R)).toBeNull();
  });

  it('finds its top on the tiles and a viewpoint where it rises over the skyline', async () => {
    // On the tiles the top stands a little off the cell's center and higher, as the kernel's.
    const off = peak.clone().addScaled(new Vec3d(0, 1, 0).cross(peak).normalize(), 600 / R);
    off.normalize();
    const tiles = analyticTiles((d) => Math.max(10, 7500 - arc(d, off) * 0.25));
    const s = await summitOnTiles(tiles, highestSummit(height, n, R)!, R);
    // Whoever draws beside the search gets a turn in it, and it finds the same.
    let turns = 0;
    const breathing = { ...tiles, breathe: () => void turns++ };
    expect(await summitOnTiles(breathing, highestSummit(height, n, R)!, R)).toEqual(s);
    expect(turns).toBeGreaterThan(10);
    expect(s.tile!.height).toBeGreaterThan(7450);
    expect(arc(s.tile!.at, off)).toBeLessThan(SUMMIT_TILES.step);
    const eyeAlt = s.eyeGround + s.eyeHeight;
    expect(SUMMIT_TILES.below).toContain(Math.round(s.tile!.height - eyeAlt));
    expect(s.eyeHeight).toBeGreaterThanOrEqual(SUMMIT_TILES.least);
    const dist = arc(s.eye, s.tile!.at);
    expect(SUMMIT_TILES.distances.some((x) => Math.abs(x - dist) < 50)).toBe(true);
    // The walk's start is below the top, on the cone's flank.
    expect(arc(s.walk, s.tile!.at)).toBeCloseTo(SUMMIT_TILES.walk, -1);
    expect(tiles.read).toBeGreaterThan(0);
    const [place] = placeRegistry({ radius: R, alignments: null, graph: null, summit: s });
    expect(place!.description).toMatch(/^7,4\d\d m, the tallest mountain of the world/);
    expect(place!.view.pitch).toBeGreaterThan(0);
  });
});

describe('the tops of many peaks from parts of their tiles', () => {
  const hills = (d: Readonly<Vec3d>) =>
    2000 + 900 * Math.sin(d.x * 3100) * Math.sin(d.y * 2700 + 1) + 400 * Math.sin(d.z * 9000);
  /** The parts of the tiles `ground` gives, those past `most` left out. */
  const partsOf = (ground: SightTiles, most = Infinity): PartTiles & { asked: TileKey[] } => {
    const { deeper, texels, samples } = TILE_PART;
    const asked: TileKey[] = [];
    return {
      asked,
      async bareParts(parts, level) {
        asked.push(...parts);
        const of = (k: TileKey) => ({ ...k, level, x: k.x >> deeper, y: k.y >> deeper });
        const wholes = new Map(parts.map((k) => [tileKeyString(of(k)), of(k)]));
        const made = await ground.generate([...wholes.values()]);
        const byKey = new Map(made.map((t) => [tileKeyString(t.key), t.height]));
        return parts.slice(0, most).map((key) => {
          const h = byKey.get(tileKeyString(of(key)))!;
          const [i0, j0] = [(key.x % 16) * texels, (key.y % 16) * texels];
          const height = Float32Array.from(
            { length: samples * samples },
            (_, q) => h[tileSampleIndex(i0 + (q % samples), j0 + Math.floor(q / samples))]!,
          );
          return { key, height };
        });
      },
    };
  };
  // Inside a tile, over a tile's edge, at a face's edge and at a cube's corner.
  const spots = [
    new Vec3d(0.21, 0.32, 0.9),
    tileSampleDirection(tileForDirection(new Vec3d(0.21, 0.32, 0.9).normalize(), 6), 0, 60),
    new Vec3d(1, 0.1, 0.9999),
    new Vec3d(1, 1, 1.0001),
  ].map((d) => d.clone().normalize());

  it('are those of the whole tiles, to the bit, and read less than half the ground', async () => {
    const tiles = analyticTiles(hills);
    const parts = partsOf(analyticTiles(hills));
    const tops = await topsOnParts(parts, spots, R);
    for (const [i, at] of spots.entries()) {
      const top = await topOnTiles(tiles, at, R);
      expect(tops[i], `spot ${i}`).toEqual(top);
    }
    expect(parts.asked.length / 16 ** 2).toBeLessThan(0.5 * tiles.read);
  });

  it('leaves a peak whose ground is not all there to the whole tiles', async () => {
    const tops = await topsOnParts(partsOf(analyticTiles(hills), 40), spots.slice(0, 1), R);
    expect(tops).toEqual([null]);
  });
});

describe('the landforms on the tiles', () => {
  // A scarp: ground at 200 m that rises to 500 m over a few hundred meters, 2 km from a road.
  const site = new Vec3d(0.2, 0.3, 0.9).normalize();
  const { east, north } = (() => {
    const e = new Vec3d(0, 1, 0).cross(site).normalize();
    return { east: e, north: site.clone().cross(e) };
  })();
  const at = (x: number, y: number) =>
    site
      .clone()
      .addScaled(east, x / R)
      .addScaled(north, y / R)
      .normalize();
  const along = (d: Readonly<Vec3d>) => d.clone().sub(site).dot(north) * R;
  const scarp = (d: Readonly<Vec3d>) => 200 + 300 / (1 + Math.exp(-along(d) / 120));
  const base: LandformSite = {
    kind: 'cuesta',
    at: site,
    ground: 350,
    top: 500,
    aim: 425,
    cap: RockKind.Limestone,
    soft: RockKind.Shale,
    dip: 8 * DEG,
    setting: 5,
    capLower: 300,
    relief: 300,
    score: 300,
    eye: at(0, -2000),
    eyeGround: 200,
    distance: 2000,
    eyes: [],
  };

  it('keeps an eye that sees the scarp and drops one behind a ridge', async () => {
    const open = { eye: at(0, -2000), eyeGround: 200, distance: 2000 };
    const behind = { eye: at(300, -2500), eyeGround: 200, distance: 2518 };
    // A wall 150 m tall 400 m in front of `behind`'s eye, on its line only.
    const wall = (d: Readonly<Vec3d>) => {
      const p = d.clone().sub(at(300 * 0.84, -2500 * 0.84));
      return p.length() * R < 150 ? 150 : 0;
    };
    const tiles = analyticTiles((d) => scarp(d) + wall(d));
    const [seen] = await landformsOnTiles(tiles, [{ ...base, eyes: [behind, open] }], R);
    expect(seen!.eye).toEqual(open.eye);
    expect(seen!.top).toBeGreaterThan(450);
    expect(seen!.rise!).toBeGreaterThan(1.5 * DEG);
    // Only the blocked eye: the site is left out; flat ground: left out.
    expect(await landformsOnTiles(tiles, [{ ...base, eyes: [behind] }], R)).toEqual([]);
    expect(
      await landformsOnTiles(
        analyticTiles(() => 200),
        [{ ...base, eyes: [open] }],
        R,
      ),
    ).toEqual([]);
  });
});
