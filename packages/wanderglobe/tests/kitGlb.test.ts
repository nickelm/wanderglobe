/**
 * The readers of the kits' files: of a GLB, on a small file written here, slots, levels, colors and
 * texture coordinates come out as the kit's conventions say, and a file that breaks them is
 * refused with a reason. And what becomes of a plan without a GPU: its cells, their packed
 * vertices and their paving.
 */
import { describe, expect, it } from 'vitest';
import { kitUrl, loadKit } from '../src/render/common/kit/kitFiles';
import {
  KIT_NEUTRAL,
  KIT_SLOTS,
  meshBounds,
  parseKit,
  SLOT_INDEX,
} from '../src/render/common/kit/kitGlb';
import { inflate, parsePacked } from '../src/render/common/kit/kitPacked';
import { CellWriter, planBasis, UV_SPAN } from '../src/render/common/kit/cellMesh';
import { layStair, layStrip, PlanMesh } from '../src/render/common/kit/paving';
import {
  CELL,
  CellJob,
  GROWN_RANGES,
  Level,
  makeCell,
  sortCells,
} from '../src/render/world/city/kitCells';
import type { CellSource } from '../src/render/world/city/kitCells';
import { KitLibrary, slotColors } from '../src/render/world/city/kitProps';
import { kitBytes } from '../tools/kitDisk';
import { SettlementFrame } from '../src/world/settlements/frame';
import { SLOTS } from '../src/world/settlements/grown/composeTypes';

interface Piece {
  node: string;
  /** Primitives: a material and one triangle's corners. */
  parts: { material: string; corners: number[]; color?: number[] }[];
  scale?: number[];
  rotation?: number[];
}

/** A GLB with one triangle per primitive: positions, normals (+z), 16-bit colors, uvs. */
function glb(pieces: Piece[], extra: object = {}): ArrayBuffer {
  const bytes: number[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  const put = (list: number[], type: string, componentType: number, normalized = false) => {
    while (bytes.length % 4) bytes.push(0);
    const start = bytes.length;
    const array =
      componentType === 5126
        ? Float32Array.from(list)
        : componentType === 5123
          ? Uint16Array.from(list)
          : null;
    if (!array) throw new Error('component type');
    bytes.push(...new Uint8Array(array.buffer));
    views.push({ byteOffset: start, byteLength: array.byteLength });
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type]!;
    accessors.push({
      bufferView: views.length - 1,
      componentType,
      normalized,
      count: list.length / width,
      type,
    });
    return accessors.length - 1;
  };
  const names = [...new Set(pieces.flatMap((p) => p.parts.map((q) => q.material)))];
  const json = {
    asset: { version: '2.0' },
    nodes: pieces.map((p, i) => ({
      name: p.node,
      mesh: i,
      ...(p.scale ? { scale: p.scale } : {}),
      ...(p.rotation ? { rotation: p.rotation } : {}),
    })),
    materials: names.map((name) => ({ name })),
    meshes: pieces.map((p) => ({
      primitives: p.parts.map((q) => ({
        attributes: {
          POSITION: put(q.corners, 'VEC3', 5126),
          NORMAL: put([0, 0, 1, 0, 0, 1, 0, 0, 1], 'VEC3', 5126),
          COLOR_0: put(
            (q.color ?? [KIT_NEUTRAL, KIT_NEUTRAL, KIT_NEUTRAL])
              .concat([1])
              .map((v) => Math.round(v * 65535))
              .flatMap((_, i, a) => (i === 0 ? [...a, ...a, ...a] : [])),
            'VEC4',
            5123,
            true,
          ),
          TEXCOORD_0: put([0, 0, 1.5, 0, 1.5, 2.25], 'VEC2', 5126),
        },
        indices: put([0, 1, 2], 'SCALAR', 5123),
        material: names.indexOf(q.material),
      })),
    })),
    accessors,
    bufferViews: views,
    ...extra,
  };
  const text = [...new TextEncoder().encode(JSON.stringify(json))];
  while (text.length % 4) text.push(32);
  while (bytes.length % 4) bytes.push(0);
  const out = new DataView(new ArrayBuffer(28 + text.length + bytes.length));
  [0x46546c67, 2, out.byteLength, text.length, 0x4e4f534a].forEach((v, i) =>
    out.setUint32(i * 4, v, true),
  );
  text.forEach((v, i) => out.setUint8(20 + i, v));
  out.setUint32(20 + text.length, bytes.length, true);
  out.setUint32(24 + text.length, 0x004e4942, true);
  bytes.forEach((v, i) => out.setUint8(28 + text.length + i, v));
  return out.buffer as ArrayBuffer;
}

const LOW = [0, 0, 0, 1, 0, 0, 1, 1, 0];
const HIGH = [0, 1, 0.5, 1, 1, 0.5, 1, 2, 0.5];

describe('the kit reader', () => {
  it('merges a part’s slots and keeps its levels', () => {
    const kit = parseKit(
      glb([
        {
          node: 'wall-bay_lod0',
          parts: [
            { material: 'mn_board', corners: LOW },
            { material: 'mn_pane.001', corners: HIGH, color: [0.4, 0.2, 0.8] },
          ],
        },
        { node: 'wall-bay_lod1', parts: [{ material: 'mn_board', corners: LOW }] },
        { node: 'sheet label', parts: [{ material: 'mn_post', corners: LOW }] },
      ]),
    );
    expect([...kit.keys()]).toEqual(['wall-bay']);
    const p = kit.get('wall-bay')!;
    expect(p.lods.map((m) => (m ? m.index.length / 3 : null))).toEqual([2, 1, null]);
    const m = p.lods[0]!;
    expect([...m.slot]).toEqual([
      ...Array(3).fill(SLOT_INDEX.board),
      ...Array(3).fill(SLOT_INDEX.pane),
    ]);
    expect([...m.index]).toEqual([0, 1, 2, 3, 4, 5]);
    // The neutral color leaves a tint as it is.
    expect(m.color[0]).toBeCloseTo(1, 4);
    expect(m.color[9]).toBeCloseTo(0.5, 4);
    expect(m.color[11]).toBeCloseTo(1, 4);
    expect([...m.uv.slice(0, 6)]).toEqual([0, 0, 1.5, 0, 1.5, 2.25]);
    expect([...p.bounds]).toEqual([0, 0, 0, 1, 2, 0.5]);
  });

  it('refuses what breaks the conventions, and says why', () => {
    const one = (p: Partial<Piece>, extra = {}) =>
      glb([{ node: 'a_lod0', parts: [{ material: 'mn_post', corners: LOW }], ...p }], extra);
    expect(() => parseKit(one({ parts: [{ material: 'mn_glass', corners: LOW }] }))).toThrow(
      /no slot/,
    );
    expect(() => parseKit(one({ scale: [1, 1, 2] }))).toThrow(/turned or scaled/);
    expect(() => parseKit(one({ rotation: [0.7071, 0, 0, 0.7071] }))).toThrow(/turned or scaled/);
    expect(() => parseKit(one({ node: 'a' }))).toThrow(/no part/);
    expect(() => parseKit(one({}, { extensionsRequired: ['KHR_draco_mesh_compression'] }))).toThrow(
      /draco/,
    );
    expect(() => parseKit(one({}).slice(0, 200))).toThrow(/cut short/);
    expect(() => parseKit(new ArrayBuffer(64))).toThrow(/not a GLB/);
  });

  it('numbers the slots as the grammar does', () => {
    expect([...KIT_SLOTS]).toEqual([...SLOTS]);
  });

  it('measures no mesh as nothing', () => {
    expect([...meshBounds(null)]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('the kit files', () => {
  it('resolves to nothing for a kit there is none of', async () => {
    expect(kitUrl('no-such-kit')).toBeNull();
    expect(await loadKit('no-such-kit')).toBeNull();
  });

  it('reads a packed kit, and no other file for one', async () => {
    const file = Uint8Array.from(kitBytes('earthen-courts')!);
    const bytes = await inflate(file);
    // A host that has undone the gzip on the way gives the same.
    expect(await inflate(bytes)).toBe(bytes);
    const kit = parsePacked(bytes);
    expect(kit.size).toBeGreaterThan(10);
    for (const p of kit.values()) {
      const m = p.lods[0];
      expect(m, p.id).not.toBeNull();
      expect(m!.position.every(Number.isFinite), p.id).toBe(true);
      expect(Math.max(...m!.index), p.id).toBeLessThan(m!.slot.length);
      for (let i = 0; i < m!.normal.length; i += 3)
        expect(Math.hypot(m!.normal[i]!, m!.normal[i + 1]!, m!.normal[i + 2]!), p.id).toBeCloseTo(
          1,
          5,
        );
    }
    expect(() => parsePacked(bytes.subarray(0, bytes.length - 9))).toThrow(/cut short/);
    expect(() => parsePacked(file)).toThrow(/not a packed kit/);
  });
});

describe('the cells of a plan', () => {
  const frame = new SettlementFrame([0, 0, 1], 1e6);
  const house = (x: number, y: number) => ({
    x,
    y,
    angle: 0,
    halfLength: 4,
    halfWidth: 3,
    floorZ: 10,
    lowZ: 9,
    wing: null,
    seed: 5,
  });
  const plan = {
    streets: [{ points: [-90, 3, 90, 3] }],
    grown: {
      houses: [house(-5, 5), house(20, 20), house(200, -90)],
      props: [
        { part: 'barrel', x: 1, y: 1, z: 10 },
        { part: 'tree:oak', x: 2, y: 2, z: 10 },
      ],
      walls: [],
      stairs: [],
      streets: [{ surface: 'cobble', z: [10, 10], halfWidth: 2 }],
      walk: { areas: [] },
    },
  } as unknown as CellSource['plan'];

  it('sorts everything into one cell a level, plants by themselves', () => {
    for (const level of [Level.Near, Level.Mid, Level.Far]) {
      const cells = [...sortCells(plan, level).values()];
      expect(cells.flatMap((c) => c.houses).sort()).toEqual([0, 1, 2]);
      expect(cells.flatMap((c) => c.props)).toEqual([0]);
      for (const c of cells)
        for (const h of c.houses)
          expect(Math.floor(plan.grown.houses[h]!.x / CELL[level])).toBe(c.i);
    }
    expect([...sortCells(plan, Level.Plants).values()].flatMap((c) => c.props)).toEqual([1]);
    // The street crosses both of its cells.
    expect(sortCells(plan, Level.Paving).size).toBe(2);
    // A coarser cell is a whole number of finer ones, or giving way would leave holes.
    expect(CELL[Level.Mid] % CELL[Level.Near]).toBe(0);
    expect(CELL[Level.Far] % CELL[Level.Mid]).toBe(0);
  });

  it('builds a house in steps, a piece at a time', () => {
    const kit = new KitLibrary();
    const board = kit.mesh('wall-board-bay', 0)!;
    const count = board.slot.length;
    const piece = {
      ...board,
      tint: new Uint8Array(count * 3).fill(255),
      hash: new Uint8Array(count),
    };
    const src: CellSource = {
      plan,
      pack: null,
      stone: '#999999',
      frame,
      ground: () => 10,
      kit,
      ranges: { ...GROWN_RANGES },
      shape: () => ({
        shell: () => [piece, piece, piece],
        details: [],
        colors: {},
        lit: 0,
        soot: 0,
        moss: 0,
      }),
    };
    const content = [...sortCells(plan, Level.Near).values()].find((c) => c.houses[0] === 1)!;
    const job = new CellJob(src, makeCell(src, Level.Near, content), 0);
    const sizes: number[] = [];
    while (job.step()) sizes.push(job.writer.indices);
    expect(new Set(sizes).size).toBeGreaterThanOrEqual(4);
    const out = job.writer.finish();
    expect(Math.max(...out.index)).toBeLessThan(out.position.length / 3);
    expect(out.position.every(Number.isFinite)).toBe(true);
  });

  it('keeps the texture coordinates of a long street within what they are packed in', () => {
    // The street's far end, some 900 m along.
    const mesh = new PlanMesh({ x: 960, y: 0, half: 64, z: 10, frame });
    layStrip(mesh, { points: [0, 0, 1000, 0], halfWidth: 2, key: 0 }, () => 10, SLOT_INDEX.stone);
    const laid = mesh.finish();
    expect(laid.index.length).toBeGreaterThan(0);
    expect(Math.max(...laid.uv.map(Math.abs))).toBeLessThan(UV_SPAN);
    // Along one triangle v never jumps, or its texture would smear.
    for (let i = 0; i < laid.index.length; i += 3) {
      const v = [0, 1, 2].map((k) => laid.uv[laid.index[i + k]! * 2 + 1]!);
      expect(Math.max(...v) - Math.min(...v)).toBeLessThan(5);
    }
    const w = new CellWriter();
    w.add(laid, planBasis(frame, 960, 0, 10, 0, [0, 0, 1e6]), {
      colors: slotColors({}),
      lit: 0,
      seed: 1,
    });
    const packed = w.finish();
    for (let i = 0; i < 50; i++)
      expect((packed.kitUv[i]! / 32767) * UV_SPAN).toBeCloseTo(laid.uv[i]!, 2);
  });

  it('ends a riser where its worn tread begins, so that none shows from above', () => {
    const mesh = new PlanMesh({ x: 0, y: 0, half: 64, z: 0, frame });
    layStair(mesh, {
      street: 0,
      x0: 0,
      y0: 0,
      z0: 0,
      x1: 1.6,
      y1: 0,
      z1: 0.8,
      halfWidth: 1.5,
      risers: 4,
    });
    const { position: P, normal: N, index: I } = mesh.finish();
    // Where a triangle covers the point `z` high in the flight's middle, `x` along it.
    const covers = (i: number, x: number, z: number): boolean => {
      const c = [0, 1, 2].map((k) => I[i + k]! * 3);
      if (N[c[0]!]! > -0.99 || Math.abs(P[c[0]!]! - x) > 1e-3) return false;
      const e = c.map((a, k) => {
        const b = c[(k + 1) % 3]!;
        const [ay, az, by, bz] = [P[a + 1]!, P[a + 2]!, P[b + 1]!, P[b + 2]!];
        return (by - ay) * (1e-4 - az) - (bz - az) * (z - ay);
      });
      return e.every((q) => q >= 0) || e.every((q) => q <= 0);
    };
    const hit = (x: number, z: number): boolean => {
      for (let i = 0; i < I.length; i += 3) if (covers(i, x, z)) return true;
      return false;
    };
    for (let k = 0; k < 4; k++) {
      expect(hit(0.4 * k, 0.2 * (k + 1) - 0.02)).toBe(true);
      expect(hit(0.4 * k, 0.2 * (k + 1) - 0.006)).toBe(false);
    }
  });
});
