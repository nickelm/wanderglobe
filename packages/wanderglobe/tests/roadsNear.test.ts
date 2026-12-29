import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { RoadsNear } from '../src/render/world/city/roadsNear';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import {
  settlementInput,
  settlementReach,
  settlementWorld,
} from '../src/world/settlements/fromGraph';
import { buildWorld } from '../src/world/worldBuild';

describe('the roads near a settlement', () => {
  const R = DEFAULT_PLANET_PARAMS.radius;
  const { graph } = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  const world = settlementWorld(graph, R, { height: () => 40 }, () => 4);
  const near = new RoadsNear(world.roads);

  it('are all a settlement’s input reads', () => {
    const p = graph.settlements.points;
    const n = graph.settlements.cells.length;
    let fewer = 0;
    let arterials = 0;
    for (let i = 0; i < n; i += i < 60 ? 1 : 211) {
      const at = new Vec3d(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
      const roads = near.within(at, settlementReach(world, i) / R);
      const plain = ({ ground: _g, ...rest }: ReturnType<typeof settlementInput>) => rest;
      expect(plain(settlementInput({ ...world, roads }, i))).toEqual(
        plain(settlementInput(world, i)),
      );
      fewer = Math.max(fewer, roads.length);
      arterials += settlementInput(world, i).arterials.length;
    }
    expect(arterials).toBeGreaterThan(20);
    expect(fewer).toBeLessThan(world.roads.length / 4);
  });
});
