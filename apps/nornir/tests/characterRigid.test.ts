/** Our own rigid parts (P-051): the specs, the builder, the budgets and how the parts meet. */
import { describe, expect, it } from 'vitest';
import type { RigidMesh } from '../src/game/character/manifest';
import { DYE_CHANNELS, itemType, ITEM_TYPES } from '../src/game/items';
import type { Part } from '../src/game/items';
import { PROP_GRIPS } from '../tools/characters/grips';
import { assembleItem } from '../src/game/character/assembly';
import { boundsOf, triangleCount } from '../tools/characters/rigidMesh';
import type { RigidGeometry } from '../tools/characters/rigidMesh';
import { readSpecs, specProblems } from '../tools/characters/spec';
import type { PartSpec } from '../tools/characters/spec';
import { buildPart, channelsOf, jointsOf } from '../tools/characters/specBuild';
import { SHEET, STRIPS } from '../tools/characters/specTexture';

const library = readSpecs();
const built = library.parts.flatMap((spec) =>
  (spec.shapes ?? [spec.shape]).map((shape) => ({
    spec,
    shape,
    id: spec.shapes ? `${spec.id}@${shape}` : spec.id,
    levels: [buildPart(spec, library, 0, shape), buildPart(spec, library, 1, shape)] as const,
  })),
);
const parts: Part[] = library.parts.map((p) => {
  const own = channelsOf(p, library);
  return {
    id: p.id,
    slot: p.slot,
    types: p.types,
    covers: [],
    channels: DYE_CHANNELS.filter((c) => own.has(c)),
  };
});
const rigid: Omit<RigidMesh, 'file'>[] = built.map((b) => ({
  id: b.id,
  part: b.spec.id,
  texture: 'nornir',
  triangles: b.levels.map(triangleCount),
  ...boundsOf(b.levels[0]),
  joints: jointsOf(b.spec, library),
  ...(b.shape ? { shape: b.shape } : {}),
  source: { pack: 'nornir', file: library.files[b.spec.id] },
}));

const HELD = ITEM_TYPES.filter((t) => t.weaponClass || t.offHandClass === 'shield');
const CARRIED = ['tome', 'orb', 'quiver', 'pack'].map((id) => itemType(id)!);
const fitting = (type: string, slot: string) =>
  parts.filter((p) => p.slot === slot && p.types.includes(type));

/** Every way to fill a type's part slots, the optional ones filled too. */
function assemblies(type: (typeof ITEM_TYPES)[number]): Part[][] {
  let out: Part[][] = [[]];
  for (const slot of type.parts)
    out = out.flatMap((list) => fitting(type.id, slot.id).map((p) => [...list, p]));
  return out;
}

const digest = (g: RigidGeometry) => {
  let h = 2166136261;
  for (const a of [g.position, g.normal, g.uv, g.index])
    for (const b of new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
      h = Math.imul(h ^ b, 16777619);
  return h >>> 0;
};

describe('the parts of the catalog', () => {
  it('has two or more for every part slot of a weapon and a shield, one for what is carried', () => {
    for (const t of HELD)
      for (const s of t.parts)
        expect(fitting(t.id, s.id).length, `${t.id}.${s.id}`).toBeGreaterThanOrEqual(2);
    for (const t of CARRIED)
      for (const s of t.parts)
        expect(fitting(t.id, s.id).length, `${t.id}.${s.id}`).toBeGreaterThanOrEqual(1);
  });

  it('names slots and dye channels its item types have', () => {
    for (const p of parts)
      for (const id of p.types) {
        const t = itemType(id);
        expect(
          t?.parts.map((s) => s.id),
          `${p.id} in ${id}`,
        ).toContain(p.slot);
        for (const c of p.channels) expect(t!.channels[c], `${p.id} dyes ${id}.${c}`).toBeDefined();
      }
    for (const p of PROP_GRIPS.flatMap((g) => g.parts))
      for (const id of p.types)
        expect(
          itemType(id)?.parts.map((s) => s.id),
          `${p.id} in ${id}`,
        ).toContain(p.slot);
  });

  it('gives every rim a mesh for the shape of every face', () => {
    const shapes = built.filter((b) => b.spec.slot === 'face').map((b) => b.shape);
    for (const rim of library.parts.filter((p) => p.slot === 'rim'))
      expect(rim.shapes).toEqual(expect.arrayContaining(shapes));
  });
});

describe('the meshes', () => {
  it('are sound: finite, unit normals, no empty triangle, UVs on their strips', () => {
    for (const { id, levels } of built)
      for (const g of levels) {
        const n = g.position.length / 3;
        expect(g.position.every(Number.isFinite), id).toBe(true);
        for (let i = 0; i < n; i++) {
          const l = Math.hypot(...g.normal.subarray(i * 3, i * 3 + 3));
          if (Math.abs(l - 1) > 1e-3) throw new Error(`${id}: a normal ${l} long`);
          const [u, v] = g.uv.subarray(i * 2, i * 2 + 2);
          const row = v * SHEET;
          if (u < -1e-4 || u > 1.0001 || !STRIPS.some((s) => row > s.y && row < s.y + s.height))
            throw new Error(`${id}: the UV ${u}, ${v} is off the strips`);
        }
        for (const i of g.index) if (i >= n) throw new Error(`${id}: no vertex ${i}`);
      }
  });

  it('are closed: every edge is walked once each way', () => {
    for (const { id, levels } of built)
      for (const g of levels) {
        const key = (i: number) =>
          [0, 1, 2].map((k) => Math.round(g.position[i * 3 + k] * 1e6)).join();
        const edges = new Map<string, number>();
        for (let t = 0; t < g.index.length; t += 3)
          for (let k = 0; k < 3; k++) {
            const [a, b] = [key(g.index[t + k]), key(g.index[t + ((k + 1) % 3)])];
            const [e, way] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
            edges.set(e, (edges.get(e) ?? 0) + way);
          }
        const open = [...edges.values()].filter((x) => x !== 0).length;
        expect(open, `${id}: open edges`).toBe(0);
      }
  });

  it('come out the same every time', () => {
    for (const { spec, shape, levels } of built.slice(0, 20))
      for (const level of [0, 1] as const)
        expect(digest(buildPart(spec, library, level, shape))).toBe(digest(levels[level]));
  });
});

describe('assembled items', () => {
  it('keep to 900 triangles near and 250 far, whichever parts are drawn', () => {
    for (const t of [...HELD, ...CARRIED]) {
      const worst = [0, 0];
      for (const a of assemblies(t))
        for (const level of [0, 1])
          worst[level] = Math.max(
            worst[level],
            assembleItem(a, rigid).reduce((s, m) => s + m.mesh.triangles[level], 0),
          );
      expect(worst[0], `${t.id} near`).toBeLessThan(900);
      expect(worst[1], `${t.id} far`).toBeLessThan(250);
    }
  });

  it('place every part, and each touches the one it hangs on', () => {
    for (const t of [...HELD, ...CARRIED])
      for (const a of assemblies(t)) {
        const placed = assembleItem(a, rigid);
        const name = a.map((p) => p.id).join(' + ');
        expect(placed.length, name).toBe(a.length);
        for (const m of placed.slice(1)) {
          const near = placed.some(
            (o) =>
              o !== m &&
              [0, 1, 2].every(
                (k) =>
                  m.mesh.min[k] + m.offset[k] < o.mesh.max[k] + o.offset[k] + 0.002 &&
                  o.mesh.min[k] + o.offset[k] < m.mesh.max[k] + m.offset[k] + 0.002,
              ),
          );
          expect(near, `${m.part.id} in ${name}`).toBe(true);
        }
      }
  });

  it('have the sizes of gear for a person of 1.8 m', () => {
    const height = (type: string) => {
      const boxes = assemblies(itemType(type)!).map((a) => assembleItem(a, rigid));
      return boxes.map(
        (b) =>
          Math.max(...b.map((m) => m.mesh.max[1] + m.offset[1])) -
          Math.min(...b.map((m) => m.mesh.min[1] + m.offset[1])),
      );
    };
    for (const [type, from, to] of [
      ['dagger', 0.3, 0.55],
      ['sword', 0.8, 1.15],
      ['greatsword', 1.2, 1.7],
      ['axe', 0.5, 0.85],
      ['mace', 0.5, 0.85],
      ['greataxe', 1, 1.5],
      ['maul', 1, 1.5],
      ['staff', 1.5, 2.1],
      ['spear', 1.9, 2.5],
      ['bow', 1.2, 1.9],
      ['shield', 0.35, 1],
    ] as const)
      for (const h of height(type)) {
        expect(h, type).toBeGreaterThan(from);
        expect(h, type).toBeLessThan(to);
      }
  });
});

describe('a wrong spec', () => {
  it('is told what is wrong with it', () => {
    const bad = {
      id: 'x y',
      slot: 'blade',
      types: ['sword'],
      pieces: [{ type: 'cone', look: 'steel', dye: 'accent' }],
    } as unknown as PartSpec;
    const said = specProblems(bad, library).join('\n');
    expect(said).toContain('needs an id without spaces');
    expect(said).toContain('no steel in accent');
    expect(said).toContain('"cone" is unknown');
  });
});
