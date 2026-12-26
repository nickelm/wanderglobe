/**
 * Lines walked after the world was shown (WP-2.124a), drawn: a view that takes a line late
 * (`WorldScene.addWalks`) comes out as one whose world had it from the start, and keeps its tiles.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { tileKeyString } from '../../src/core/tiles';
import { DEG } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { InfraScene } from '../../src/render/world/infra/infraScene';
import { farmlandOf } from '../../src/render/world/terrain/furlongTable';
import { WorldScene } from '../../src/render/world/worldScene';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { packAlignments } from '../../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../../src/world/networks/link';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { RiverIndex } from '../../src/world/riverIndex';
import { SettlementFrame } from '../../src/world/settlements/frame';
import { buildWorld } from '../../src/world/worldBuild';
import { linkOf } from '../madeWorld';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('a line walked after the world was shown, on Dawn', () => {
  it('is drawn as if it had been there from the start', async () => {
    const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983, erosionStrength: 0.2 };
    const { world, graph } = buildWorld(params, { grid: new CubeGrid(64) });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const R = params.radius;
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const scene = new WorldScene(head.renderer, {
      radius: R,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.globe.setWorld(world);
    scene.climate.setWorld(world);
    scene.builds.budgetMs = 10_000;
    scene.postEnabled = false;
    scene.volumetrics.cloudsEnabled = false;
    const rivers = new RiverIndex(g.finish.rivers);
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: g.finish.biome,
      lakeDepth: g.finish.drainage.lakeDepth,
      height: g.height,
      forest: g.finish.forest,
      treeline: g.finish.treeline,
      index: rivers,
    });
    // In the densest wood of the main continent, where the walk clears trees and lowers the canopy.
    const { forest } = g.finish;
    const side = Math.sqrt(forest.length / 6);
    const land = new Vec3d(...world.info.mainContinent).normalize();
    const main = land.clone();
    let most = -1;
    for (let c = 0; c < forest.length; c++) {
      if (forest[c]! <= most || g.height[c]! < 50) continue;
      const k = c % (side * side);
      const face = Math.floor(c / (side * side)) as CubeFace;
      const d = cubeFaceUvToDirection(
        face,
        ((k % side) + 0.5) / side,
        (Math.floor(k / side) + 0.5) / side,
      );
      if (d.dot(land) < 0.9) continue;
      most = forest[c]!;
      main.copy(d);
    }
    expect(most).toBeGreaterThan(100);
    const plane = new SettlementFrame([main.x, main.y, main.z], R);
    const at = (x: number, y: number) => new Vec3d(...plane.toSphere(x, y));
    const line = (y: number) => Array.from({ length: 41 }, (_, i) => at(-400 + 20 * i, y));
    // A footpath of the record far to the north; the walk crosses the view, 30 m north of the eye, which looks down on the wood.
    const path = linkOf(line(3000), undefined, {
      network: NETWORK.Path,
      cls: new Uint8Array(41).fill(CLASS_KEYS.indexOf('footpath')),
    });
    const walk = {
      points: Float64Array.from(line(30).flatMap((d) => [d.x, d.y, d.z])),
      soft: new Uint8Array(41).fill(1),
    };
    const show = (withWalk: boolean) => {
      const infra = new InfraScene(graph, R, packAlignments([path], R, { ms: 0, tiles: 0 }));
      if (withWalk) infra.addWalks([walk]);
      const farmland = farmlandOf(
        graph,
        world.maps,
        world.info.resolution,
        R,
        params.seed,
        infra,
        rivers.segments,
      );
      scene.terrain.setWorld({
        synth,
        seed: params.seed,
        radius: R,
        reliefScale: params.reliefScale,
        rivers,
        infra,
        farmland,
      });
      scene.setInfrastructure(infra);
    };
    scene.sun.copy(at(0, 400_000)).normalize();
    scene.terrainReady = true;
    scene.cameraMode = 'observer';
    const settled = async (frames = 45) => {
      for (let f = 0; f < frames; f++) {
        scene.observer.place(main, 0, -50 * DEG, 45);
        scene.render(0);
        await gpu!.finish();
        await new Promise((r) => setTimeout(r, 2));
      }
      return head.readRgb();
    };
    /** The share of pixels that differ by more than 4 of 255 in a channel. */
    const differs = (a: Uint8Array, b: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 3)
        if ([0, 1, 2].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 4)) n++;
      return n / (a.length / 3);
    };

    show(false);
    const without = await settled(60);
    expect(scene.forest.stats.instances).toBeGreaterThan(100);
    const leaves = scene.terrain.drawnLeaves().length;
    // The next frame draws it on the tiles that stand.
    expect(scene.addWalks([walk])).toBe(false);
    const { stale } = scene.terrain as unknown as { stale: Set<string> };
    const drawn = () =>
      scene.terrain.drawnLeaves().filter(({ tile }) => stale.has(tileKeyString(tile))).length;
    expect(drawn()).toBeGreaterThan(0);
    scene.render(0);
    expect(scene.terrain.drawnLeaves().length).toBe(leaves);
    const late = await settled();
    // The tiles whose canopy the walk lowers were built again.
    expect(drawn()).toBe(0);
    show(true);
    const early = await settled();

    expect(gpu!.errors).toEqual([]);
    expect(differs(without, early)).toBeGreaterThan(0.001);
    expect(differs(late, early)).toBe(0);

    scene.dispose();
    synth.dispose();
    g.grid.dispose();
    head.dispose();
  }, 600_000);
});
