/**
 * The roofs as slabs (D-1428): a body, an arrow and a camera meet what is drawn. Each pack's
 * houses are meshed and seen from straight above, and the slabs' tops are held against that.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit } from '../src/render/common/kit/kitGlb';
import { SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { meshHouse } from '../src/world/settlements/grown/composeMesh';
import type { HouseBuild } from '../src/world/settlements/grown/composeTypes';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import { houseRoofs, type RoofSlab } from '../src/world/settlements/grown/roofs';
import type { HouseState, HouseType } from '../src/world/settlements/grown/types';
import { sampleHouse } from '../tools/grownHouseSamples';

/** The raster seen from above (m). */
const G = 0.2;
type Tops = Map<string, number>;
const raise = (m: Tops, i: number, j: number, y: number) => {
  const k = `${i},${j}`;
  if (y > (m.get(k) ?? -Infinity)) m.set(k, y);
};

function drawnTops(p: Float32Array, index: Uint32Array): Tops {
  const out: Tops = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3];
    const [ax, ay, az] = [p[a]!, p[a + 1]!, p[a + 2]!];
    const [bx, by, bz] = [p[b]! - ax, p[b + 1]! - ay, p[b + 2]! - az];
    const [cx, cy, cz] = [p[c]! - ax, p[c + 1]! - ay, p[c + 2]! - az];
    const det = bx * cz - cx * bz;
    if (Math.abs(det) < 1e-9) continue;
    const [x0, x1] = [ax + Math.min(0, bx, cx), ax + Math.max(0, bx, cx)];
    const [z0, z1] = [az + Math.min(0, bz, cz), az + Math.max(0, bz, cz)];
    for (let i = Math.ceil(x0 / G); i * G <= x1; i++)
      for (let j = Math.ceil(z0 / G); j * G <= z1; j++) {
        const [dx, dz] = [i * G - ax, j * G - az];
        const u = (dx * cz - cx * dz) / det;
        const v = (bx * dz - dx * bz) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) raise(out, i, j, ay + u * by + v * cy);
      }
  }
  return out;
}

function slabTops(slabs: readonly RoofSlab[]): Tops {
  const out: Tops = new Map();
  for (const { at, down, half, fall } of slabs) {
    const hx = Math.abs(down[0]) * half[0] + Math.abs(down[1]) * half[1];
    const hz = Math.abs(down[1]) * half[0] + Math.abs(down[0]) * half[1];
    for (let i = Math.ceil((at[0] - hx) / G); i * G <= at[0] + hx; i++)
      for (let j = Math.ceil((at[2] - hz) / G); j * G <= at[2] + hz; j++) {
        const [dx, dz] = [i * G - at[0], j * G - at[2]];
        const u = dx * down[0] + dz * down[1];
        const v = dz * down[0] - dx * down[1];
        if (Math.abs(u) <= half[0] && Math.abs(v) <= half[1]) raise(out, i, j, at[1] - u * fall);
      }
  }
  return out;
}

const ROOFING = /eave|field|ridge$|lean-to-bay|porch-|dormer|hip-cone|chimney|smoke-hood/;

/** The slots of a covering. */
const COVERING = new Set([SLOT_INDEX.shingle, SLOT_INDEX.turf, SLOT_INDEX.thatch]);

describe('the roofs of grown houses as slabs', () => {
  for (const id of [
    'norse-longhouses',
    'medieval-north',
    'celtic-greens',
    'raised-timber',
  ] as const) {
    const pack = PACKS[id]!;
    const kit = kitOf(pack)!;
    const bytes = readFileSync(fileURLToPath(kitUrl(pack.kit!)!));
    const glb = parseKit(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    const build = (type: HouseType, n: number, state: HouseState = 'sound'): HouseBuild =>
      composeHouse(
        sampleHouse(pack, type, n, { slope: 0, state, party: [n % 3 === 1, false] }),
        pack,
        kit,
        RockKind.Granite,
      );
    const types = Object.keys(pack.houses) as HouseType[];

    it(`${id}: lie on the drawn covering, and leave little of it bare`, () => {
      for (const type of types) {
        const off: number[] = [];
        let bare = 0;
        let beside = 0;
        for (let n = 0; n < 3; n++) {
          const b = build(type, n);
          const whole = !!b.slabs;
          const m = meshHouse(
            {
              ...b,
              parts: whole ? b.parts : b.parts.filter((p) => ROOFING.test(p.part)),
              faces: [],
              boxes: [],
              interior: null,
            },
            (p, lod) => glb.get(p)?.lods[lod] ?? null,
            0,
            { kit },
          );
          // A house held whole is one part: its covering is known by what it is made of.
          const index = whole
            ? m.index.filter((_, i) => COVERING.has(m.slot[m.index[i - (i % 3)]!]!))
            : m.index;
          const drawn = drawnTops(m.position, index);
          const tops = slabTops(houseRoofs(b));
          for (const [k, y] of drawn) {
            const t = tops.get(k);
            if (t === undefined) bare++;
            else off.push(t - y);
          }
          for (const k of tops.keys()) if (!drawn.has(k)) beside++;
        }
        off.sort((a, b) => a - b);
        const at = (q: number) => off[Math.floor(q * (off.length - 1))]!;
        const what = `${id}/${type}`;
        expect(Math.abs(at(0.5)), what).toBeLessThan(0.06);
        expect(at(0.1), what).toBeGreaterThan(-0.15);
        expect(at(0.9), what).toBeLessThan(0.15);
        // Nobody stands in the air over an eave.
        expect(beside / off.length, what).toBeLessThan(0.05);
        expect(bare / off.length, what).toBeLessThan(0.05);
      }
    });

    it(`${id}: few of them, every number finite, the same twice, none where no roof is left`, () => {
      for (const type of types) {
        const slabs = houseRoofs(build(type, 5));
        expect(slabs.length, type).toBeGreaterThan(0);
        expect(slabs.length, type).toBeLessThan(400);
        for (const s of slabs) {
          for (const v of [...s.at, ...s.down, ...s.half, s.fall, s.thick])
            expect(Number.isFinite(v), type).toBe(true);
          expect(Math.hypot(...s.down)).toBeCloseTo(1, 6);
          expect(Math.min(...s.half)).toBeGreaterThan(0);
          expect(s.fall).toBeGreaterThanOrEqual(0);
        }
        expect(houseRoofs(build(type, 5))).toEqual(slabs);
        const ruin = build(type, 5, 'ruined');
        if (ruin.roof === null)
          expect(
            houseRoofs(ruin).filter((s) => s.what === 'roof'),
            type,
          ).toEqual([]);
      }
    });
  }
});
