/** Model specs and the procedural builder. */
import { describe, expect, it } from 'vitest';
import {
  buildModel,
  CREASE,
  creaseOf,
  GRADIENT,
  withinBudget,
} from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { parseSoftForms } from '../src/render/common/models/softForms';
import { EMISSIVE_COLORS, hexToLinear, SCHEMES } from '../src/render/common/models/palettes';
import { ModelSpecError, validateSpec } from '../src/render/common/models/spec';
import type { ModelSpec } from '../src/render/common/models/spec';

/** Signed volume of a triangle list (positive when faces point outward). */
function signedVolume(p: Float32Array): number {
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(i, i + 9) as unknown as number[];
    v +=
      (ax! * (by! * cz! - bz! * cy!) -
        ay! * (bx! * cz! - bz! * cx!) +
        az! * (bx! * cy! - by! * cx!)) /
      6;
  }
  return v;
}

const one = (part: object, extra: Partial<ModelSpec> = {}): ModelSpec =>
  validateSpec(
    {
      name: 'test',
      class: 'building',
      groups: { a: '#808080' },
      parts: [{ group: 'a', ...part }],
      ...extra,
    },
    'test',
  );

/** The settlement kit of WP-2.4d: fantasy buildings and landmarks from JSON specs. */
const SETTLEMENT_KIT = [
  'townhouse',
  'tower-house',
  'workshop',
  'kiln',
  'granary',
  'windmill',
  'well',
  'keep',
  'watchtower',
  'market-stalls',
  'crane',
  'monument',
];

/** The wall kit of WP-2.39: curtain bays, towers and gatehouses of a town's wall. */
const WALL_KIT = [
  'wall-curtain',
  'wall-curtain-lod',
  'wall-tower',
  'wall-tower-square',
  'wall-tower-lod',
  'wall-tower-square-lod',
  'wall-gatehouse',
  'wall-gatehouse-square',
];

describe('model library', () => {
  const ids = Object.keys(MODEL_SPECS);

  it('has the settlement kit, the bridge kit, the trees, the cover and the walker', () => {
    // The modern kinds went in WP-2.2d (bridges) and WP-2.4d (D-043).
    for (const gone of [
      'bridge-truss',
      'bridge-brace',
      'bridge-column',
      'block',
      'tower-block',
      'factory-hall',
      'stack',
      'fuel-tank',
      // Landform props, gone (D-318, D-407, D-411): such forms come from the height field.
      'prop-karst-tower',
      'prop-inselberg',
      'prop-pillar',
      'prop-pillar-lod',
    ])
      expect(ids).not.toContain(gone);
    for (const id of [
      'house',
      'house-large',
      ...SETTLEMENT_KIT,
      ...WALL_KIT,
      'bridge-arch',
      'bridge-pier',
      'bridge-deck-timber',
      'bridge-rope-gate',
      'tree-oak',
      'tree-fir',
      'cover-boulder',
      'figure-walker',
    ])
      expect(ids).toContain(id);
  });

  it('keeps every model within its class triangle budget', () => {
    for (const id of ids) {
      const m = buildModel(MODEL_SPECS[id]!);
      expect(withinBudget(m), `${id}: ${m.triangles} triangles for a ${m.class}`).toBe(true);
    }
  });

  it('keeps the wall kit to a few hundred triangles per hundred meters of wall', () => {
    const tris = (id: string) => buildModel(MODEL_SPECS[id]!).triangles;
    // A 7 m bay, less the three boxes' bottoms and the two ends the city layer leaves out
    // between bays.
    const bay = tris('wall-curtain') - 3 * 2 - 2 * 2;
    expect((bay * 100) / 7).toBeLessThan(450);
    expect(tris('wall-curtain-lod')).toBeLessThanOrEqual(12);
    // The far towers are at most half the near ones.
    expect(tris('wall-tower-lod')).toBeLessThanOrEqual(tris('wall-tower') / 2);
    expect(tris('wall-tower-square-lod')).toBeLessThanOrEqual(tris('wall-tower-square') / 2);
    for (const id of WALL_KIT) expect(tris(id), id).toBeLessThanOrEqual(200);
  });

  it('builds the same bytes from the same spec', () => {
    const a = buildModel(MODEL_SPECS['windmill']!);
    const b = buildModel(MODEL_SPECS['windmill']!);
    for (const k of ['position', 'normal', 'color', 'ao'] as const)
      expect(Buffer.from(a[k].buffer).equals(Buffer.from(b[k].buffer))).toBe(true);
  });

  it('colors patch-scheme faces from the scheme only, and bakes occlusion into 0..1', () => {
    const m = buildModel(MODEL_SPECS['cover-boulder-lichen']!);
    const allowed = [...SCHEMES['rock-lichen']!.colors].map(hexToLinear);
    const body = m.groupNames.indexOf('rock');
    for (let t = 0; t < m.triangles; t++) {
      if (m.group[t] !== body) continue;
      const c = [m.color[t * 9]!, m.color[t * 9 + 1]!, m.color[t * 9 + 2]!];
      expect(allowed.some((a) => a.every((x, i) => Math.abs(x - c[i]!) < 1e-6))).toBe(true);
    }
    const used = new Set<string>();
    for (let t = 0; t < m.triangles; t++)
      if (m.group[t] === body) used.add(m.color.subarray(t * 9, t * 9 + 3).join());
    expect(used.size).toBeGreaterThan(1);
    expect(Math.min(...m.ao)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...m.ao)).toBeLessThanOrEqual(1);
    expect(Math.min(...m.ao)).toBeLessThan(0.9);
  });

  it("places the buildings' emissives, every one a named emissive color", () => {
    const m = buildModel(MODEL_SPECS['house']!);
    expect(m.emissives.length).toBeGreaterThan(0);
    for (const e of m.emissives) expect(Object.keys(EMISSIVE_COLORS)).toContain(e.kind);
  });
});

describe('model builder primitives', () => {
  it('turns every face of closed primitives outward', () => {
    const cases: [object, number][] = [
      [{ type: 'box', center: [0, 1, 0], size: [2, 2, 2] }, 8],
      [{ type: 'box', center: [0, 1, 0], size: [2, 2, 2], bevel: 0.2, yaw: 30 }, 0],
      [{ type: 'frustum', center: [0, 0, 0], base: [2, 2], top: [0, 0], height: 3 }, 4],
      [{ type: 'cylinder', from: [0, 0, 0], to: [3, 1, 0], radius: 1, sides: 8 }, 0],
      [{ type: 'blob', center: [0, 0, 0], radius: [1, 2, 1], detail: 1 }, 0],
      [{ type: 'arch', center: [0, 0, 0], length: 10, width: 8, height: 4, sides: 6 }, 0],
      [{ type: 'house', center: [0, 0, 0], size: [10, 5, 8], roof: 3, roofGroup: 'a' }, 520],
      [
        {
          type: 'loft',
          sides: 6,
          stations: [
            { x: 2, w: 0, h: 0 },
            { x: 0, w: 1, h: 1 },
            { x: -3, w: 0.5, h: 0.5 },
          ],
        },
        0,
      ],
      [
        {
          type: 'wing',
          root: [0, 0, 0.5],
          rootChord: 3,
          tipChord: 1,
          span: 4,
          sweep: 30,
          mirror: true,
        },
        0,
      ],
    ];
    for (const [part, volume] of cases) {
      const m = buildModel(one(part), { noAo: true });
      const v = signedVolume(m.position);
      expect(v, JSON.stringify(part)).toBeGreaterThan(0);
      if (volume) expect(v).toBeCloseTo(volume, 3);
    }
  });

  it('keeps mirrored parts outward-facing', () => {
    const half = buildModel(one({ type: 'box', center: [0, 0, 3], size: [1, 1, 1] }), {
      noAo: true,
    });
    const both = buildModel(
      one({ type: 'box', center: [0, 0, 3], size: [1, 1, 1], mirror: true }),
      { noAo: true },
    );
    expect(both.triangles).toBe(2 * half.triangles);
    expect(signedVolume(both.position)).toBeCloseTo(2, 6);
  });

  it('jitters blobs into lumpy crowns that stay closed and repeatable ', () => {
    const part = { type: 'blob', center: [0, 5, 0], radius: [4, 3, 4], jitter: 0.25, seed: 3 };
    const m = buildModel(one(part), { noAo: true });
    // Closed: every edge is shared by exactly two faces, so jitter moved shared
    // vertices together.
    const edges = new Map<string, number>();
    const key = (i: number) =>
      Array.from(m.position.subarray(i, i + 3), (x) => x.toFixed(4)).join(',');
    for (let t = 0; t < m.triangles; t++) {
      const v = [0, 1, 2].map((k) => key(t * 9 + k * 3));
      for (let k = 0; k < 3; k++) {
        const e = [v[k]!, v[(k + 1) % 3]!].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    expect(signedVolume(m.position)).toBeGreaterThan(0);
    // Lumpy: radii differ from the smooth blob's, within the jitter.
    const smooth = buildModel(one({ ...part, jitter: 0 }), { noAo: true });
    expect(Array.from(m.position)).not.toEqual(Array.from(smooth.position));
    for (let i = 0; i < m.position.length; i += 3) {
      const r = (p: Float32Array) => Math.hypot(p[i]! / 4, (p[i + 1]! - 5) / 3, p[i + 2]! / 4);
      expect(r(m.position)).toBeGreaterThanOrEqual(0.75 - 1e-5);
      expect(r(m.position)).toBeLessThanOrEqual(1.25 + 1e-5);
    }
    // Another seed, another shape; the same seed, the same bytes.
    const other = buildModel(one({ ...part, seed: 4 }), { noAo: true });
    expect(Array.from(other.position)).not.toEqual(Array.from(m.position));
    expect(buildModel(one(part), { noAo: true }).position).toEqual(m.position);
    expect(() => one({ ...part, jitter: 0.8 })).toThrow(ModelSpecError);
  });

  it('builds the tree kit within the tree budget ', () => {
    const trees = Object.keys(MODEL_SPECS).filter((id) => id.startsWith('tree-'));
    expect(trees.length).toBeGreaterThanOrEqual(9);
    for (const id of trees) {
      const m = buildModel(MODEL_SPECS[id]!);
      expect(m.class).toBe('tree');
      expect(withinBudget(m), `${id}: ${m.triangles}`).toBe(true);
    }
  });

  it('builds near trees of 150 to 400 triangles and keeps the far models at their counts', () => {
    // WP-2.46 (P-034): painterly near trees; the shrub and the dead tree are smaller.
    for (const id of ['oak', 'broadleaf', 'birch', 'poplar', 'acacia', 'fir', 'pine', 'bare']) {
      const n = buildModel(MODEL_SPECS[`tree-${id}`]!).triangles;
      expect(n, id).toBeGreaterThanOrEqual(150);
      expect(n, id).toBeLessThanOrEqual(400);
    }
    const far = { oak: 28, broadleaf: 28, birch: 28, pine: 28, fir: 18 };
    for (const [id, n] of Object.entries(far))
      expect(buildModel(MODEL_SPECS[`tree-${id}-lod`]!).triangles, id).toBe(n);
  });
});

describe('painterly crowns', () => {
  const oak = buildModel(MODEL_SPECS['tree-oak']!);
  const fir = buildModel(MODEL_SPECS['tree-fir']!);
  const luma = (c: Float32Array, i: number) =>
    0.2126 * c[i]! + 0.7152 * c[i + 1]! + 0.0722 * c[i + 2]!;
  /** The crown's vertices (leaf groups), as indices into the vertex arrays. */
  const crownVertices = (m: ReturnType<typeof buildModel>) => {
    const out: number[] = [];
    for (let t = 0; t < m.triangles; t++)
      if (m.groupNames[m.group[t]!] === 'mid') for (let k = 0; k < 3; k++) out.push(t * 9 + k * 3);
    return out;
  };

  it("fills the conifers' side turned from the sun, the far models less, the broadleaves not", () => {
    // D-255: a backlit fir or pine reads dark green, not black.
    for (const id of ['tree-fir', 'tree-pine'])
      expect(MODEL_SPECS[id]!.crown!.fill).toBeGreaterThanOrEqual(0.5);
    for (const id of ['tree-fir-lod', 'tree-pine-lod']) {
      const fill = MODEL_SPECS[id]!.crown!.fill!;
      expect(fill).toBeGreaterThan(0);
      expect(fill).toBeLessThan(MODEL_SPECS[id.replace('-lod', '')]!.crown!.fill!);
    }
    for (const id of ['tree-oak', 'tree-broadleaf', 'tree-birch', 'tree-oak-lod'])
      expect(MODEL_SPECS[id]!.crown!.fill ?? 0).toBe(0);
    const bad = structuredClone(MODEL_SPECS['tree-fir']!) as ModelSpec;
    bad.crown!.fill = 1.5;
    expect(() => validateSpec(bad, 'bad')).toThrow(/crown\.fill/);
  });

  it('shades each crown smoothly: a vertex has one normal wherever its lump meets it', () => {
    for (const m of [oak, fir]) {
      const at = new Map<string, string>();
      let smooth = 0;
      for (const i of crownVertices(m)) {
        const key = Array.from(m.position.subarray(i, i + 3), (x) => x.toFixed(4)).join(',');
        const n = Array.from(m.normal.subarray(i, i + 3), (x) => x.toFixed(3)).join(',');
        if (at.has(key)) expect(at.get(key), m.id).toBe(n);
        at.set(key, n);
        // Smooth: a triangle's corners differ in normal.
        if (i % 9 === 0 && m.normal[i]! !== m.normal[i + 3]!) smooth++;
      }
      expect(smooth, m.id).toBeGreaterThan(crownVertices(m).length / 6);
    }
  });

  it('lights the crown as one mass: up on top, down underneath, light rim and dark core', () => {
    for (const m of [oak, fir]) {
      const verts = crownVertices(m);
      const ys = verts.map((i) => m.position[i + 1]!);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      const top = verts.filter((i) => m.position[i + 1]! > hi - 0.1 * (hi - lo));
      const bottom = verts.filter((i) => m.position[i + 1]! < lo + 0.1 * (hi - lo));
      const meanY = (list: number[]) =>
        list.reduce((s, i) => s + m.normal[i + 1]!, 0) / list.length;
      expect(meanY(top), m.id).toBeGreaterThan(0.6);
      expect(meanY(bottom), m.id).toBeLessThan(-0.3);
      // Value: the vertices farthest out from the crown's axis are lighter than the nearest.
      const cx = (m.bounds.min[0] + m.bounds.max[0]) / 2;
      const cz = (m.bounds.min[2] + m.bounds.max[2]) / 2;
      const out = (i: number) => Math.hypot(m.position[i]! - cx, m.position[i + 2]! - cz);
      const sorted = [...verts].sort((a, b) => out(a) - out(b));
      const q = Math.floor(sorted.length / 4);
      const mean = (list: number[]) => list.reduce((s, i) => s + luma(m.color, i), 0) / list.length;
      expect(mean(sorted.slice(-q)), m.id).toBeGreaterThan(mean(sorted.slice(0, q)) * 1.15);
    }
  });

  it('drops the triangles buried in another lump, and repeats itself', () => {
    const spec = MODEL_SPECS['tree-oak']!;
    const lumps = spec.parts.filter((p) => p.soft);
    let emitted = 0;
    for (const p of spec.parts)
      emitted += buildModel({ ...spec, parts: [p] }, { noAo: true }).triangles;
    expect(lumps.length).toBeGreaterThanOrEqual(3);
    expect(oak.triangles).toBeLessThan(emitted);
    const again = buildModel(spec);
    expect(again.position).toEqual(oak.position);
    expect(again.normal).toEqual(oak.normal);
    expect(again.color).toEqual(oak.color);
  });

  it('bends and flares a trunk, and rounds its normals', () => {
    const t = buildModel(
      one({
        type: 'trunk',
        from: [0, -1, 0],
        to: [0, 9, 0],
        radius: 1,
        radius2: 0.5,
        sides: 6,
        segments: 4,
        flare: 0.6,
        bend: 0.5,
      }),
      { noAo: true },
    );
    expect(t.triangles).toBe(48);
    // Wider at the foot than the radius, and off the straight line in the middle.
    let foot = 0;
    let mid = 0;
    for (let i = 0; i < t.position.length; i += 3) {
      const r = Math.hypot(t.position[i]!, t.position[i + 2]!);
      if (t.position[i + 1]! < -0.9) foot = Math.max(foot, r);
      if (Math.abs(t.position[i + 1]! - 4) < 2) mid = Math.max(mid, r);
      // Normals level and out from the axis (a vertical trunk).
      expect(Math.abs(t.normal[i + 1]!)).toBeLessThan(0.2);
    }
    expect(foot).toBeGreaterThan(1.4);
    expect(mid).toBeGreaterThan(0.8);
    expect(() =>
      one({ type: 'trunk', from: [0, 0, 0], to: [0, 1, 0], radius: 1, sides: 2 }),
    ).toThrow(ModelSpecError);
  });

  it('builds a skirt that closes and droops below its rim', () => {
    const k = buildModel(
      one({ type: 'skirt', center: [0, 10, 0], radius: 4, height: 5, sides: 8, droop: 0.2 }),
      { noAo: true },
    );
    expect(signedVolume(k.position)).toBeGreaterThan(0);
    let low = Infinity;
    for (let i = 1; i < k.position.length; i += 3) low = Math.min(low, k.position[i]!);
    expect(low).toBeLessThan(5 - 0.5);
    expect(() => one({ type: 'box', center: [0, 0, 0], size: [1, 1, 1], soft: true })).toThrow(
      ModelSpecError,
    );
  });
});

describe('model spec validation', () => {
  const base = { name: 'x', class: 'building', groups: { a: '#808080' } };
  const bad: [object, RegExp][] = [
    [{ ...base, parts: [] }, /parts: must be a non-empty list/],
    [
      {
        ...base,
        class: 'zeppelin',
        parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, 1, 1] }],
      },
      /class/,
    ],
    [
      { ...base, parts: [{ type: 'sphere', group: 'a' }] },
      /parts\[0\]\.type: unknown part type "sphere"/,
    ],
    [
      { ...base, parts: [{ type: 'box', group: 'b', center: [0, 0, 0], size: [1, 1, 1] }] },
      /parts\[0\]\.group/,
    ],
    [
      { ...base, parts: [{ type: 'box', group: 'a', center: [0, 0], size: [1, 1, 1] }] },
      /parts\[0\]\.center: missing or not a vec3/,
    ],
    [
      { ...base, parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, -1, 1] }] },
      /size: must be positive/,
    ],
    [
      {
        ...base,
        groups: { a: 'patch' },
        parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, 1, 1] }],
      },
      /needs a scheme/,
    ],
    [
      {
        ...base,
        scheme: 'polka',
        parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, 1, 1] }],
      },
      /unknown scheme "polka"/,
    ],
    [
      {
        ...base,
        groups: { a: 'plaid' },
        parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, 1, 1] }],
      },
      /unknown color "plaid"/,
    ],
    [
      {
        ...base,
        parts: [
          {
            type: 'loft',
            group: 'a',
            sides: 2,
            stations: [
              { x: 0, w: 1, h: 1 },
              { x: 1, w: 1, h: 1 },
            ],
          },
        ],
      },
      /sides: must be 3–16/,
    ],
    [
      {
        ...base,
        parts: [{ type: 'box', group: 'a', center: [0, 0, 0], size: [1, 1, 1] }],
        emissives: [{ kind: 'laser', at: [0, 0, 0] }],
      },
      /emissives\[0\]\.kind/,
    ],
  ];
  it('names the first problem with its path', () => {
    for (const [spec, msg] of bad) {
      expect(() => validateSpec(spec, 'bad')).toThrow(ModelSpecError);
      expect(() => validateSpec(spec, 'bad')).toThrow(msg);
    }
  });

  it('accepts model color names as groups without declaring them', () => {
    expect(() =>
      validateSpec({
        ...base,
        parts: [{ type: 'box', group: 'timber', center: [0, 0, 0], size: [1, 1, 1] }],
      }),
    ).not.toThrow();
  });
});

describe('the soft forms (WP-2.55b, D-379, D-380)', () => {
  const at = (a: Float32Array, i: number, w: number): number[] =>
    Array.from(a.subarray(i * w, i * w + 3));

  it('keeps a box corner sharp: its soft normals are its face normals', () => {
    const m = buildModel(one({ type: 'box', center: [0, 0, 0], size: [2, 2, 2] }), { noAo: true });
    for (let v = 0; v < m.ao.length; v++) {
      const s = at(m.soft, v, 4);
      const n = at(m.normal, v, 3);
      for (let k = 0; k < 3; k++) expect(s[k]!).toBeCloseTo(n[k]!, 5);
    }
  });

  it('shades a cylinder round and keeps its cap flat', () => {
    const m = buildModel(
      one({ type: 'cylinder', from: [0, 0, 0], to: [0, 2, 0], radius: 1, sides: 12 }),
      { noAo: true },
    );
    let side = 0;
    for (let v = 0; v < m.ao.length; v++) {
      const s = at(m.soft, v, 4);
      expect(Math.hypot(s[0]!, s[1]!, s[2]!)).toBeCloseTo(1, 4);
      const n = at(m.normal, v, 3);
      if (Math.abs(n[1]!) > 0.99) {
        // A cap: its own normal, up or down.
        expect(Math.abs(s[1]!)).toBeCloseTo(1, 5);
        continue;
      }
      // A side: the radial direction through the vertex.
      const p = at(m.position, v, 3);
      const r = Math.hypot(p[0]!, p[2]!);
      expect(s[0]!).toBeCloseTo(p[0]! / r, 3);
      expect(s[2]!).toBeCloseTo(p[2]! / r, 3);
      expect(s[1]!).toBeCloseTo(0, 4);
      side++;
    }
    expect(side).toBeGreaterThan(0);
  });

  it('grades a building part lighter toward its top by the gradient span', () => {
    const m = buildModel(one({ type: 'box', center: [0, 1, 0], size: [2, 2, 2] }), { noAo: true });
    for (let v = 0; v < m.ao.length; v++) {
      const y = m.position[v * 3 + 1]!;
      const g = m.tint[v * 3]! / m.color[v * 3]!;
      expect(g).toBeCloseTo(1 + GRADIENT.span * (y / 2 - 0.5), 5);
    }
  });

  it('leaves the tint of a part without height ungraded', () => {
    const m = buildModel(one({ type: 'box', center: [0, 0, 0], size: [2, 0.01, 2] }), {
      noAo: true,
    });
    for (let i = 0; i < m.color.length; i++) expect(m.tint[i]).toBeCloseTo(m.color[i]!, 6);
  });

  it('gives every library model unit soft normals, occlusion in 0..1 and finite tints', () => {
    for (const id of ['house', 'workshop', 'keep', 'bridge-arch', 'figure-walker', 'tree-oak']) {
      const m = buildModel(MODEL_SPECS[id]!);
      expect(m.soft.length).toBe(m.ao.length * 4);
      expect(m.tint.length).toBe(m.color.length);
      expect(m.paint.length).toBe(m.color.length);
      for (let v = 0; v < m.ao.length; v++) {
        const s = Array.from(m.soft.subarray(v * 4, v * 4 + 4));
        expect(Math.hypot(s[0]!, s[1]!, s[2]!)).toBeCloseTo(1, 3);
        expect(s[3]!).toBeGreaterThanOrEqual(0);
        expect(s[3]!).toBeLessThanOrEqual(1);
        for (let k = 0; k < 3; k++) expect(Number.isFinite(m.tint[v * 3 + k]!)).toBe(true);
      }
    }
  });

  it('gives the curved primitives the wider crease and the rest the flat one', () => {
    expect(creaseOf('box')).toBeCloseTo(CREASE.flat, 9);
    expect(creaseOf('cylinder')).toBeCloseTo(CREASE.curved, 9);
    expect(creaseOf('loft')).toBeCloseTo(CREASE.curved, 9);
  });
});

describe('the soft forms switch (WP-2.55b)', () => {
  it('parses on and off and refuses anything else', () => {
    for (const v of [undefined, null, '', 'on', '1', ' on ']) expect(parseSoftForms(v)).toBe(true);
    for (const v of ['off', '0']) expect(parseSoftForms(v)).toBe(false);
    expect(() => parseSoftForms('soft')).toThrow(/soft/);
  });
});

describe('the near cover kit (WP-2.31, P-022)', () => {
  /** The walker's step (D-119): a stump up to this tall is a step, a taller one blocks. */
  const STEP = 0.35;
  const built = (id: string) => {
    const spec = MODEL_SPECS[id];
    expect(spec, id).toBeDefined();
    return buildModel(spec!, { noAo: true });
  };
  const extent = (id: string, k: 0 | 1 | 2) => {
    const b = built(id).bounds;
    return b.max[k] - b.min[k];
  };
  const top = (id: string) => built(id).bounds.max[1];
  const across = (id: string) => Math.max(extent(id, 0), extent(id, 2));

  const ferns = ['cover-fern', 'cover-fern-tall'];
  const stumps = ['cover-stump-low', 'cover-stump'];
  const logs: [string, number][] = [
    ['cover-log-3', 3],
    ['cover-log-6', 6],
    ['cover-log-10', 10],
  ];
  const mushrooms = ['cover-mushrooms-brown', 'cover-mushrooms-tan', 'cover-mushrooms-red'];
  const stones = ['cover-stone-small', 'cover-stone', 'cover-stone-large'];
  /** Kinds with a simple far model (`<id>-lod`), as P-022's table asks. */
  const withFar = [...ferns, ...stumps, ...logs.map(([id]) => id)];

  it('is all of class cover and inside the cover budget, with triangles as P-022 asks', () => {
    const tris = (id: string) => {
      const m = built(id);
      expect(m.class, id).toBe('cover');
      expect(withinBudget(m), `${id}: ${m.triangles}`).toBe(true);
      return m.triangles;
    };
    for (const id of [...ferns, ...stumps]) {
      expect(tris(id), id).toBeGreaterThanOrEqual(30);
      expect(tris(id), id).toBeLessThanOrEqual(40);
    }
    for (const [id] of logs) {
      expect(tris(id), id).toBeGreaterThanOrEqual(24);
      expect(tris(id), id).toBeLessThanOrEqual(40);
    }
    for (const id of mushrooms) {
      expect(tris(id), id).toBeGreaterThanOrEqual(12);
      expect(tris(id), id).toBeLessThanOrEqual(30);
    }
    for (const id of stones) {
      expect(tris(id), id).toBeGreaterThanOrEqual(8);
      expect(tris(id), id).toBeLessThanOrEqual(14);
    }
    // Far models: about 10 for ferns, 12 for stumps, 10 for logs (the 10 m tree keeps
    // its root plate, 20), always well under the full model.
    for (const id of withFar) {
      const far = tris(`${id}-lod`);
      expect(far, id).toBeLessThanOrEqual(id === 'cover-log-10' ? 20 : 12);
      expect(far, id).toBeLessThanOrEqual(built(id).triangles / 2);
    }
  });

  it('stands its far models in the same place and size as the full ones', () => {
    /** Bounds of the corners above the ground: roots and stubs sink into it. */
    const visible = (id: string) => {
      const p = built(id).position;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        if (p[i + 1]! < 0) continue;
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k]!, p[i + k]!);
          max[k] = Math.max(max[k]!, p[i + k]!);
        }
      }
      return { min, max };
    };
    for (const id of withFar) {
      const near = visible(id);
      const far = visible(`${id}-lod`);
      // About the same top (a far log has no branch stubs) and footprint (a far fern's
      // three fronds cannot span a rosette of nine exactly).
      expect(Math.abs(far.max[1]! - near.max[1]!), `${id} top`).toBeLessThan(0.3 * near.max[1]!);
      for (const k of [0, 2] as const) {
        const size = near.max[k]! - near.min[k]!;
        const farSize = far.max[k]! - far.min[k]!;
        expect(Math.abs(farSize - size), `${id} extent ${k}`).toBeLessThan(0.35 * size);
        const shift = (far.max[k]! + far.min[k]! - near.max[k]! - near.min[k]!) / 2;
        expect(Math.abs(shift), `${id} center ${k}`).toBeLessThan(0.2 * size);
      }
    }
  });

  it('sizes ferns and mushrooms by their heights', () => {
    expect(top('cover-fern')).toBeGreaterThan(0.25);
    expect(top('cover-fern')).toBeLessThan(0.5);
    expect(across('cover-fern')).toBeGreaterThan(2 * top('cover-fern'));
    expect(top('cover-fern-tall')).toBeGreaterThan(0.7);
    expect(top('cover-fern-tall')).toBeLessThan(1.0);
    for (const id of mushrooms) {
      expect(top(id), id).toBeGreaterThanOrEqual(0.08);
      expect(top(id), id).toBeLessThanOrEqual(0.25);
      expect(across(id), id).toBeLessThanOrEqual(0.35);
    }
  });

  it('makes one stump a step and the other a block', () => {
    expect(top('cover-stump-low')).toBeLessThanOrEqual(STEP);
    expect(top('cover-stump-low-lod')).toBeLessThanOrEqual(STEP);
    expect(top('cover-stump')).toBeGreaterThan(STEP + 0.25);
    expect(top('cover-stump-lod')).toBeGreaterThan(STEP + 0.25);
  });

  it('gives the logs their lengths, lying on the ground', () => {
    for (const [id, length] of logs) {
      for (const k of [id, `${id}-lod`]) {
        expect(extent(k, 0), k).toBeGreaterThan(0.97 * length);
        expect(extent(k, 0), k).toBeLessThan(1.03 * length);
        // Thick enough to block, not standing up: the trunk is under 1 m, the root
        // plate of the 10 m tree under 2.
        expect(top(k), k).toBeGreaterThan(STEP);
        expect(top(k), k).toBeLessThan(length === 10 ? 2 : 1);
      }
    }
  });

  it('keeps stones between 5 and 30 cm, under the step', () => {
    for (const id of stones) {
      expect(across(id), id).toBeGreaterThanOrEqual(0.05);
      expect(across(id), id).toBeLessThanOrEqual(0.3);
      expect(top(id), id).toBeLessThan(STEP);
    }
    // Three sizes over the range: small, middle and large.
    expect(across('cover-stone-small')).toBeLessThan(0.1);
    expect(across('cover-stone-large')).toBeGreaterThan(0.24);
  });

  it('sinks every model a little into the ground and colors plants for the ground', () => {
    for (const id of [...ferns, ...stumps, ...logs.map(([i]) => i), ...mushrooms, ...stones]) {
      const b = built(id).bounds;
      expect(b.min[1], id).toBeLessThan(0);
      expect(b.min[1], id).toBeGreaterThan(-0.25);
    }
    // Ferns are all plant (the cover layer's tinted groups); the rest keep their colors.
    for (const id of ferns)
      for (const g of built(id).groupNames) expect(['dark', 'mid', 'light'], id).toContain(g);
    for (const id of [...stumps, ...mushrooms])
      for (const g of built(id).groupNames) expect(['dark', 'mid', 'light'], id).not.toContain(g);
  });
});

describe('the settlement kit (WP-2.4d)', () => {
  it('builds each piece as a building within 12–200 triangles, standing on the ground', () => {
    for (const id of SETTLEMENT_KIT) {
      const m = buildModel(MODEL_SPECS[id]!);
      expect(m.class, id).toBe('building');
      expect(m.triangles, id).toBeGreaterThanOrEqual(12);
      expect(m.triangles, id).toBeLessThanOrEqual(200);
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 1; i < m.position.length; i += 3) {
        lo = Math.min(lo, m.position[i]!);
        hi = Math.max(hi, m.position[i]!);
      }
      expect(lo, id).toBeGreaterThanOrEqual(-0.01);
      expect(lo, id).toBeLessThan(0.01);
      expect(hi, id).toBeGreaterThan(2.5);
    }
  });

  it('keeps the tall pieces tall and the low ones low', () => {
    const top = (id: string) => {
      const m = buildModel(MODEL_SPECS[id]!);
      let hi = 0;
      for (let i = 1; i < m.position.length; i += 3) hi = Math.max(hi, m.position[i]!);
      return hi;
    };
    expect(top('keep')).toBeGreaterThan(25);
    expect(top('watchtower')).toBeGreaterThan(18);
    expect(top('windmill')).toBeGreaterThan(16);
    expect(top('well')).toBeLessThan(4);
    expect(top('market-stalls')).toBeLessThan(4.5);
  });
});

describe("the forest floor's parts (WP-2.231a)", () => {
  const blob = { type: 'blob', center: [0, 0, 0], radius: [1, 1, 1], sides: 12, stacks: 8 };
  const radii = (m: { position: Float32Array }) => {
    const out: number[] = [];
    for (let i = 0; i < m.position.length; i += 3)
      out.push(Math.hypot(m.position[i]!, m.position[i + 1]!, m.position[i + 2]!));
    return out;
  };

  it('shapes a blob by broad waves: within their amount, closed, the same each time', () => {
    const round = buildModel(one(blob));
    const wavy = buildModel(one({ ...blob, waves: 0.25, seed: 3 }));
    const r = radii(wavy);
    expect(Math.min(...r)).toBeGreaterThanOrEqual(0.75 - 1e-6);
    expect(Math.max(...r)).toBeLessThanOrEqual(1.25 + 1e-6);
    expect(Math.max(...r) - Math.min(...r)).toBeGreaterThan(0.15);
    expect(wavy.position.length).toBe(round.position.length);
    expect(signedVolume(wavy.position)).toBeGreaterThan(2);
    // Every edge is shared by two faces: no gap opens where the waves lift a vertex.
    const at = (i: number) =>
      [0, 1, 2].map((k) => (Math.round(wavy.position[i * 3 + k]! * 1e5) + 0) / 1e5).join();
    const edges = new Map<string, number>();
    for (let f = 0; f < wavy.position.length / 9; f++)
      for (let k = 0; k < 3; k++) {
        const e = [at(f * 3 + k), at(f * 3 + ((k + 1) % 3))].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    expect(buildModel(one({ ...blob, waves: 0.25, seed: 3 })).position).toEqual(wavy.position);
    expect(buildModel(one({ ...blob, waves: 0.25, seed: 4 })).position).not.toEqual(wavy.position);
  });

  it('draws a frond out along its yaw, both faces of each leaflet', () => {
    const of = { type: 'frond', from: [0, 0, 0], length: 1, rise: 0.5, width: 0.2, segments: 6 };
    const m = buildModel(one({ ...of, yaw: 90 }));
    expect(m.position.length / 9).toBe(4 * 6);
    let far = 0;
    let top = 0;
    let side = 0;
    for (let i = 0; i < m.position.length; i += 3) {
      far = Math.min(far, m.position[i + 2]!);
      top = Math.max(top, m.position[i + 1]!);
      side = Math.max(side, Math.abs(m.position[i]!));
    }
    // Yaw 90° points along −z; it arches over a crest and is as wide as its leaflets reach.
    expect(far).toBeCloseTo(-1, 1);
    expect(top).toBeGreaterThan(0.35);
    expect(side).toBeGreaterThan(0.1);
    expect(side).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(signedVolume(m.position)).toBeCloseTo(0, 6);
    expect(() => one({ ...of, segments: 15 })).toThrow(ModelSpecError);
  });

  /** How many faces share each edge: 2 all over on a closed surface. */
  const shares = (m: ReturnType<typeof buildModel>): Set<number> => {
    const at = (i: number) =>
      [0, 1, 2].map((k) => (Math.round(m.position[i * 3 + k]! * 1e5) + 0) / 1e5).join();
    const edges = new Map<string, number>();
    for (let f = 0; f < m.triangles; f++)
      for (let k = 0; k < 3; k++) {
        const e = [at(f * 3 + k), at(f * 3 + ((k + 1) % 3))].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    return new Set(edges.values());
  };

  it('draws a limb along its points, closed, its ends blunt or torn', () => {
    const of = {
      type: 'limb',
      points: [
        [0, 1, 0, 0.5],
        [2, 1.2, 0.3, 0.45],
        [4, 1, 0, 0.4],
      ],
      sides: 12,
      segments: 8,
      ridges: 6,
      waves: 0.1,
      seed: 5,
    };
    const round = buildModel(one({ ...of, start: 'round', end: 'round' }));
    expect([...shares(round)]).toEqual([2]);
    // About the volume of its tube.
    expect(signedVolume(round.position)).toBeGreaterThan(2);
    expect(signedVolume(round.position)).toBeLessThan(3.4);
    // Blunt: no more than its radius past its last point.
    expect(round.bounds.max[0]).toBeLessThan(4.4);
    const torn = buildModel(one({ ...of, start: 'round', end: 'broken' }));
    expect([...shares(torn)]).toEqual([2]);
    expect(torn.groupNames).toContain('wood');
    expect(torn.bounds.max[0]).toBeGreaterThan(4.3);
    expect(buildModel(one({ ...of, end: 'broken' })).position).toEqual(
      buildModel(one({ ...of, end: 'broken' })).position,
    );
    expect(() => one({ ...of, end: 'sharp' })).toThrow(ModelSpecError);
    expect(() => one({ ...of, points: [[0, 0, 0]] })).toThrow(ModelSpecError);
    expect(() => one({ ...of, segments: 25 })).toThrow(ModelSpecError);
  });

  it('draws a plate as a ragged disc square to x, thin and closed', () => {
    const of = { type: 'plate', center: [0, 1, 0], radius: 2, thickness: 0.5, sides: 24, rings: 4 };
    const m = buildModel(one({ ...of, ragged: 0.2, waves: 0.4, seed: 7 }));
    expect([...shares(m)]).toEqual([2]);
    expect(m.triangles).toBe(4 * 24 * 4 - 2 * 24);
    expect(m.bounds.max[0]! - m.bounds.min[0]!).toBeLessThan(0.8);
    for (const k of [1, 2] as const) {
      expect(m.bounds.max[k]! - m.bounds.min[k]!).toBeGreaterThan(3);
      expect(m.bounds.max[k]! - m.bounds.min[k]!).toBeLessThan(5);
    }
    expect(signedVolume(m.position)).toBeGreaterThan(2);
    expect(() => one({ ...of, sides: 41 })).toThrow(ModelSpecError);
  });
});
