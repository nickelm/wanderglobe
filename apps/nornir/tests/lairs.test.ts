/** Who lives at the boulders, the fallen giants and the ruins (WP-3.43). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  directionToCubeFace,
  tileForDirection,
  tileKeyString,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import type { TileKey, WorldSeed } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { describe, expect, it } from 'vitest';
import { FLOOR, Standing } from '../src/app/world/standing';
import { LAIRS, lairOf } from '../src/game/director';
import type { Haunt, Landmark } from '../src/game/director';
import { foeKind, foeVariant, isFoeKind } from '../src/game/foes';

const R = 500_000;
const seed = 1983 as unknown as WorldSeed;
const at = new Vec3d(0.3, 0.6, 0.5).normalize();
const land = (level: number, outside = 1e6) => ({ outside: () => outside, levelAt: () => level });
const marks = (kind: Landmark['kind'], n = 400, more: Partial<Landmark> = {}): Landmark[] =>
  Array.from({ length: n }, (_, i) => ({ key: `k${i}`, kind, at, radius: 3, ...more }));
const lived = (all: Landmark[], level: number, outside?: number): Haunt[][] =>
  all.map((m) => lairOf(m, seed, land(level, outside), R)).filter((l) => l.length > 0);
const away = (h: Haunt): number => new Vec3d(...h.dir).distanceTo(at) * R;

describe('the lairs at what stands in the land', () => {
  it('has somebody at some of each kind, by the share it is given', () => {
    for (const kind of ['boulder', 'giant', 'ruin', 'grave'] as const) {
      const share = lived(marks(kind), 8).length / 400;
      expect(share, kind).toBeGreaterThan(LAIRS[kind].share - 0.08);
      expect(share, kind).toBeLessThan(LAIRS[kind].share + 0.08);
    }
  });

  it('is the same at every visit, and no two have one id', () => {
    const one = lived(marks('giant'), 6);
    expect(lived(marks('giant'), 6)).toEqual(one);
    const ids = one.flat().map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts them close beside it, each a fight of its own', () => {
    for (const h of lived(marks('giant'), 6).flat()) {
      expect(h.count).toBe(1);
      expect(away(h)).toBeGreaterThan(3);
      expect(away(h)).toBeLessThan(9);
    }
  });

  it('has them move a little round it, and some walk a way that never goes through it', () => {
    for (const kind of ['boulder', 'giant', 'ruin'] as const) {
      const all = lived(marks(kind), 8).flat();
      for (const h of all) expect(h.range).toBe(LAIRS.moves[kind].range);
      const walk = all.filter((h) => h.way);
      const share = walk.length / all.length;
      expect(Math.abs(share - LAIRS.moves[kind].walks), kind).toBeLessThan(0.1);
      for (const h of walk) {
        expect(h.way!.length).toBeGreaterThan(5);
        for (const p of h.way!) expect(away({ ...h, dir: p })).toBeGreaterThan(3 + 2.4);
      }
    }
  });

  it('leaves the young hero and the villages alone', () => {
    for (const kind of ['boulder', 'giant', 'grave'] as const)
      expect(lived(marks(kind), LAIRS[kind].from - 1), kind).toEqual([]);
    expect(lived(marks('boulder'), 8, 50)).toEqual([]);
  });

  it('has a wild troll at a boulder and many vättar, soon back, under a giant', () => {
    for (const [h, ...others] of lived(marks('boulder'), 8)) {
      expect(h).toMatchObject({ kind: 'vildtroll', people: 'troll', hard: true });
      expect(others).toEqual([]);
    }
    for (const camp of lived(marks('giant'), 8)) {
      expect(camp.length).toBeGreaterThanOrEqual(4);
      for (const h of camp) {
        expect(h.kind).toBe('vildvatte');
        expect(h.again).toBeLessThanOrEqual(120);
      }
    }
  });

  it('has in a ruin the ghosts of those whose people built it', () => {
    const of = (base: Landmark['base']) =>
      new Set(lived(marks('ruin', 400, { base }), 2).flatMap((l) => l.map((h) => h.people)));
    expect([...of('norse')].sort()).toEqual(['alv', 'dvarg', 'human', 'troll', 'vatte']);
    expect(of('celtic').has('firbolg')).toBe(true);
    expect(of(null)).toEqual(new Set(['human']));
    expect(foeKind('gast')).toMatchObject({ ghost: true, nightly: true });
  });

  it('names only kinds there are numbers for', () => {
    for (const kind of ['boulder', 'giant', 'ruin', 'grave'] as const)
      for (const base of ['norse', 'celtic', 'english', null] as const)
        for (const h of lived(marks(kind, 60, { base }), 8).flat()) {
          if (!isFoeKind(h.kind)) throw new Error(h.kind);
          const { peoples } = foeKind(h.kind);
          expect(() =>
            foeVariant(foeKind(h.kind as 'gast').id, h.people, peoples![0]),
          ).not.toThrow();
        }
  });
});

describe('what the engine has placed', () => {
  const chunkOf = (d: Vec3d): string => {
    const tile = tileForDirection(d, FLOOR.level);
    const { u, v } = directionToCubeFace(d);
    const inTile = (x: number, t: number) => Math.floor((x * 2 ** FLOOR.level - t) * FLOOR.split);
    return `${tileKeyString(tile)}/${inTile(u, tile.x)}/${inTile(v, tile.y)}`;
  };
  const spot = offsetPoint(at, 1, 140, 0, R);
  const origin = spot.clone().scale(R);
  const item = (x: number): number[] => {
    const a = new Array<number>(FLOOR.floats).fill(0);
    a.splice(0, 3, x, 0, 0);
    a.splice(FLOOR.up, 3, spot.x, spot.y, spot.z);
    a[FLOOR.scale] = 1.2;
    return a;
  };
  const standing = (boulders: number[][], giants: number[][] = []) => {
    const chunk = {
      origin,
      lists: {
        get: (k: string) =>
          k === 'floor-erratic'
            ? new Float32Array(boulders.flat())
            : k === 'floor-giant-fir'
              ? new Float32Array(giants.flat())
              : undefined,
      },
    };
    const placed = (t: TileKey, i: number, j: number) =>
      `${tileKeyString(t)}/${i}/${j}` === chunkOf(spot) ? chunk : null;
    return new Standing({ placed }, { answer: () => null }, R);
  };

  it('finds a boulder where it stands, once, and none too far off', () => {
    const s = standing([item(0)]);
    const [one, ...more] = [...s.near(at, 320)];
    expect(more).toEqual([]);
    expect(one!.kind).toBe('boulder');
    expect(one!.at.distanceTo(spot) * R).toBeLessThan(0.1);
    expect([...s.near(at, 100)]).toEqual([]);
  });

  it('keeps a thing’s key when another before it is cleared away', () => {
    const keys = (s: Standing) => [...s.near(at, 320)].map((m) => m.key);
    expect(keys(standing([item(5), item(30)])).at(-1)).toBe(keys(standing([item(30)]))[0]);
  });

  it('has the lair of a fallen giant at its roots', () => {
    const [giant] = [...standing([], [item(0)]).near(at, 320)];
    expect(giant!.kind).toBe('giant');
    expect(giant!.at.distanceTo(spot) * R).toBeCloseTo(9.3 * 1.2, 0);
  });

  it('reads the chunks as the engine has them today', () => {
    const src = (f: string) =>
      readFileSync(
        fileURLToPath(new URL(`../../../packages/wanderglobe/src/${f}`, import.meta.url)),
        'utf8',
      );
    const cover = src('world/placement/cover.ts');
    expect(cover).toContain(`COVER_TILE_LEVEL = ${FLOOR.level};`);
    expect(cover).toContain(`COVER_SPLIT = ${FLOOR.split};`);
    expect(src('render/world/ground/groundCoverLayer.ts')).toContain(
      `COVER_FLOATS = ${FLOOR.floats};`,
    );
  });

  it('has the remains that are laid, each as what it is', () => {
    const site = { dir: [spot.x, spot.y, spot.z] as const, radius: 12 };
    const s = new Standing(
      { placed: () => null },
      { answer: (k) => (k === 'laid' ? site : k === 'grave' ? site : 'too steep') },
      R,
    );
    const remain = (key: string, kind: string) =>
      ({ key, kind, base: 'norse', seat: spot }) as never;
    s.set(
      {
        remains: () => [
          remain('laid', 'farm'),
          remain('no', 'farm'),
          remain('grave', 'stone ship'),
          remain('laid', 'well'),
        ],
      },
      [],
    );
    expect([...s.near(at, 320)].map((m) => [m.key, m.kind, m.radius])).toEqual([
      ['laid', 'ruin', 12],
      ['grave', 'grave', 12],
    ]);
  });
});
