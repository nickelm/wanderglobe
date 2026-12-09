import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { lithologyByteAt } from '../src/world/geology/lithologyByte';
import { RockFunction } from '../src/world/geology/rockAt';
import { BASEMENT } from '../src/world/geology/record';
import { buildRockMap, ROCK_BAND_CELLS, surfaceRockAt } from '../src/world/geology/rockMap';
import { LEGACY_ROCK, ROCK_KIND_COUNT } from '../src/world/geology/rocks';
import { rockOf } from '../src/world/lithology';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';

const world = generateWorld({ ...DEFAULT_PLANET_PARAMS, seed: '4' }, { resolution: 64 });
const rocks = new RockFunction(world.info.geology!);
const N = 48;
const map = buildRockMap(rocks, N);

describe('the rock map (WP-2.70)', () => {
  it('is deterministic', () => {
    const again = buildRockMap(new RockFunction(world.info.geology!), N);
    expect(again.cells).toEqual(map.cells);
    expect(again.units).toEqual(map.units);
  });

  it('gives the rock the lithology byte maps, at any height', () => {
    const r = rng('rock-map-test', 'heights');
    const d = new Vec3d();
    const nn = N * N;
    let same = 0;
    let total = 0;
    const kinds = new Set<number>();
    for (let c = 0; c < 6 * nn; c += 3) {
      const face = Math.floor(c / nn) as CubeFace;
      const j = Math.floor((c - face * nn) / N);
      const i = c - face * nn - j * N;
      cubeFaceUvToDirection(face, (i + 0.5) / N, (j + 0.5) / N, d);
      const h = r.range(-500, 4000);
      const rock = surfaceRockAt(map, c, h).rock;
      kinds.add(rock);
      expect(rock).toBeLessThan(ROCK_KIND_COUNT);
      total++;
      if (LEGACY_ROCK[rock] === rockOf(lithologyByteAt(rocks, d, h))) same++;
    }
    // float32 bed planes against the CPU's float64 shift a contact by millimeters at most.
    expect(same / total).toBeGreaterThan(0.999);
    expect(kinds.size).toBeGreaterThan(6);
  });

  it('cuts deeper into the column as the surface falls', () => {
    // Somewhere on land, a lower surface exposes another rock.
    let changed = 0;
    for (let c = 0; c < 6 * N * N; c += 7) {
      if (surfaceRockAt(map, c, 3000).rock !== surfaceRockAt(map, c, 200).rock) changed++;
    }
    expect(changed).toBeGreaterThan(100);
  });

  it('band-limits the units the erosion sees, keeping wide contacts', () => {
    // With a bed step g, no unit thinner than ROCK_BAND_CELLS · g shows (but the column's last);
    // with a small step, the rock is the unbanded one wherever the unit is thick.
    let limited = 0;
    let kept = 0;
    let thick = 0;
    for (let c = 0; c < 6 * N * N; c += 5) {
      for (const h of [200, 1200, 2500]) {
        const plain = surfaceRockAt(map, c, h);
        const g = 40;
        const band = surfaceRockAt(map, c, h, undefined, g);
        if (band.unit >= 0) {
          const t = map.units[4 * band.unit + 1]!;
          const col = map.cells[4 * c]! & 0xffff;
          const last = band.unit === map.columns[2 * col]! + map.columns[2 * col + 1]! - 1;
          expect(t >= ROCK_BAND_CELLS * g || t >= BASEMENT || last).toBe(true);
          if (band.unit !== plain.unit) limited++;
        }
        if (plain.unit >= 0 && map.units[4 * plain.unit + 1]! >= ROCK_BAND_CELLS * g) {
          thick++;
          if (band.unit === plain.unit) kept++;
        }
      }
    }
    expect(limited).toBeGreaterThan(0);
    expect(kept).toBe(thick);
  });
});
