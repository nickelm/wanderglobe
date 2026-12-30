/**
 * The forest floors of seven woods of seeds 1983 and 7 (WP-2.231a), on the GPU synthesizer's ground:
 * each has its pieces, none like the next, and a body crosses it among the trunks and all that lies
 * there and leaves every piece it is put beside. The records are the rules' own, run headless.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { latLonToDirection } from '../../src/core/coords';
import { tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { DEG } from '../../src/core/units';
import type { Vec3d } from '../../src/core/vec3d';
import { coverGround, placementGround } from '../../src/render/common/terrain/placementGround';
import { floorSeed } from '../../src/world/forestFloor';
import type { FloorKind } from '../../src/world/forestFloor';
import { ObstacleField, plantedFloor, plantedTrees } from '../../src/world/obstacles';
import type { CoverGround } from '../../src/world/placement/ground';
import { floorPlanter } from '../../src/world/placement/floor';
import type { FloorPiece } from '../../src/world/placement/floor';
import { TrunkSites } from '../../src/world/placement/trunkSites';
import { forestWorld } from '../../tools/forestWorld';
import type { ForestWorld } from '../../tools/forestWorld';
import { crosses, floorBody, leaves, offsetFrom } from '../floorWalk';
import { testGpu } from './device';

const gpu = await testGpu();

const WOODS: Record<string, Record<string, [lat: number, lon: number]>> = {
  '1983': {
    'wet mixed': [47.9827, 110.4723],
    broadleaf: [-30.7601, 160.5762],
    'rain forest': [-1.2829, -39.8145],
    'dry conifer': [50.8781, 115.4249],
  },
  '7': {
    slope: [42.2084, 162.8613],
    'cold conifer': [-54.6296, 127.3303],
    'cloud forest': [8.0015, 168.1348],
  },
};
/** How far from the wood's middle a body walks (m). */
const REACH = 110;

describe.skipIf(!gpu)('the forest floors on the ground (GPU)', () => {
  describe.each(Object.entries(WOODS))('seed %s', (seed, woods) => {
    let w: ForestWorld;
    const shares = new Map<string, Map<string, number>>();
    beforeAll(async () => {
      w = await forestWorld(gpu!, seed);
    }, 1_800_000);
    afterAll(() => w.dispose());

    it.each(Object.entries(woods))(
      'lets a body through the %s wood',
      async (name, [lat, lon]) => {
        const { R } = w;
        const middle = latLonToDirection(lat * DEG, lon * DEG);
        const spots: Vec3d[] = [];
        for (const e of [-600, 0, 600])
          for (const n of [-600, 0, 600]) spots.push(offsetFrom(middle, e, n, R));
        await w.load(spots);
        const grounds = new Map<string, CoverGround>();
        const ground = (t: TileKey): CoverGround => {
          const key = tileKeyString(t);
          let g = grounds.get(key);
          if (!g) grounds.set(key, (g = coverGround(t, w.data(t)!, w.opts)));
          return g;
        };
        const height = (d: Readonly<Vec3d>) => ground(tileForDirection(d, 9)).facet(d);
        const has = (t: TileKey) => w.data(t) !== undefined;
        const seedOf = floorSeed(w.params.seed);
        const trunks = new TrunkSites(w.params.seed, R);
        const ctx = { ...w.ctx, trunks };
        const field = new ObstacleField({
          radius: R,
          sources: [
            plantedTrees(
              (t) => (has(t) ? placementGround(t, w.data(t)!, w.opts) : null),
              w.params.seed,
              w.ctx,
            ),
            plantedFloor((t) => (has(t) ? ground(t) : null), seedOf, ctx),
          ],
          reach: REACH + 40,
        });
        field.follow({ spot: middle });
        field.settle();

        const pieces: FloorPiece[] = [];
        const counts = new Map<string, number>();
        const c = tileForDirection(middle, 12);
        for (let y = c.y - 1; y <= c.y + 1; y++)
          for (let x = c.x - 1; x <= c.x + 1; x++) {
            const t: TileKey = { face: c.face, level: 9, x: x >> 3, y: y >> 3 };
            const it = floorPlanter(
              ground(t),
              { i: x & 7, j: y & 7 },
              seedOf,
              { ...ctx, note: (p) => pieces.push(p) },
              (i) => counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1),
            );
            while (!it.next().done);
          }
        const total = [...counts.values()].reduce((a, b) => a + b, 0);
        shares.set(name, new Map([...counts].map(([k, v]) => [k, v / total])));
        expect(pieces.length, 'pieces in 32 ha').toBeGreaterThan(4);

        const body = floorBody(R, { height }, field);
        const ways: number[] = [];
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const from = offsetFrom(middle, REACH * Math.sin(a), REACH * Math.cos(a), R);
          const to = offsetFrom(middle, -REACH * Math.sin(a), -REACH * Math.cos(a), R);
          if (height(from) < 0.5 || height(to) < 0.5) continue;
          const way = crosses(body, R, from, to);
          expect(way, `${name}: way ${k}`).not.toBeNull();
          ways.push(way!);
        }
        ways.sort((a, b) => a - b);
        const near = pieces.filter((p) => p.at.distanceTo(middle) * R < REACH);
        for (const p of near)
          for (let q = 0; q < 8; q++) {
            const from = offsetFrom(p.at, 4 * Math.sin(q), 4 * Math.cos(q), R);
            expect(leaves(body, R, from), `${name}: ${p.kind} from ${q}`).toBe(true);
          }
        console.log(
          `${seed} ${name}: ${pieces.length} pieces, ${total} things in 9 chunks; ${ways.length} ways, ` +
            `median ${ways[ways.length >> 1]?.toFixed(2)}, longest ${ways.at(-1)?.toFixed(2)} of the straight line; ` +
            `${near.length} pieces left on foot`,
        );
      },
      900_000,
    );

    it('gives each wood a floor of its own', () => {
      const names = [...shares.keys()];
      expect(names.length).toBe(Object.keys(woods).length);
      for (let a = 0; a < names.length; a++)
        for (let b = a + 1; b < names.length; b++) {
          const [p, q] = [shares.get(names[a]!)!, shares.get(names[b]!)!];
          const kinds = new Set([...p.keys(), ...q.keys()]) as Set<FloorKind>;
          let apart = 0;
          for (const k of kinds) apart += Math.abs((p.get(k) ?? 0) - (q.get(k) ?? 0)) / 2;
          console.log(`  ${names[a]} against ${names[b]}: ${(100 * apart).toFixed(0)}% apart`);
          expect(apart, `${names[a]} against ${names[b]}`).toBeGreaterThan(0.08);
        }
    });
  });
});
