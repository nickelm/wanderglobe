import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { lineOfSight } from '../src/world/edits/lineOfSight';
import { buildWorld } from '../src/world/worldBuild';
import { globalMapSampler, HeightService, offsetPoint, terrainEditsFor } from '../src/world/edits';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';

describe('the height service', () => {
  const R = DEFAULT_PLANET_PARAMS.radius;
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  // The coarse world's heights stand in for the global grid.
  const height = w.world.maps.height;
  const n = w.world.info.resolution;
  const edits = terrainEditsFor({ radius: R });
  const sample = globalMapSampler(height, n);
  // The one height function as a caller would assemble it from the same edits.
  const main = (d: Readonly<Vec3d>) => edits.apply(d, sample(d));
  const service = new HeightService(R, height, n, edits);

  it('agrees with the edits applied to the sampled grid bit for bit', () => {
    const r = rng(1, 'test/height-service');
    const points: Vec3d[] = [];
    for (let i = 0; i < 2000; i++) {
      points.push(new Vec3d(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).normalize());
    }
    for (const d of points) expect(service.height(d)).toBe(main(d));
  });

  it('serves line of sight', () => {
    // A settlement stands on land.
    const s = w.graph.settlements;
    const p = new Vec3d(s.points[0]!, s.points[1]!, s.points[2]!);
    expect(service.height(p)).toBeGreaterThan(0);
    const up = (d: Vec3d, h: number) => d.clone().scale(R + h);
    // Straight up from the ground: nothing in the way.
    expect(lineOfSight(up(p, service.height(p) + 10), up(p, 10_000), R, service)).toBe(true);
    // Far along the surface at 10 m: the planet's curve hides it.
    const far = offsetPoint(p, 0, 200_000, 0, R);
    expect(
      lineOfSight(up(p, service.height(p) + 10), up(far, service.height(far) + 10), R, service),
    ).toBe(false);
  });
});
