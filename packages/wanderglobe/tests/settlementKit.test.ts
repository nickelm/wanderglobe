/**
 * The committed kit (P-065, stage 1): the manifest and the GLB are one build, every part the
 * grammar and the style pack name is there at the size they expect, and the parts keep the
 * conventions a house depends on (`tools/settlementKit/README.md`).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import manifestJson from '../src/data/settlements/medieval-north.kit.json';
import { kitBytes, readKit, readKitFile } from '../tools/kitDisk';
import { EXPECTED } from '../src/world/settlements/grown/grammarParts';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { RockKind } from '../src/world/geology/rocks';
import { growSettlement } from '../src/world/settlements/grown';
import { buildHouse, packFiles, PACKS } from '../src/world/settlements/grown/packs';
import { hillside, place, plain, valley } from './grownSites';

const manifest = manifestJson as unknown as KitManifest;
const kit = readKit('medieval-north')!.kit;

/** Every string of a pack's data that has the form of a part's id. */
function named(value: unknown, out: Set<string>): Set<string> {
  if (typeof value === 'string') out.add(value);
  else if (Array.isArray(value)) for (const v of value) named(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) named(v, out);
  return out;
}

describe('the medieval-north kit', () => {
  it('is one build: the manifest names the files by their hashes, and who holds which part', () => {
    const files = Object.entries(manifest.files);
    for (const [name, sha] of files) {
      expect(createHash('sha256').update(kitBytes(name)!).digest('hex'), name).toBe(sha);
      const held = Object.entries(manifest.parts).filter(
        ([, p]) => (p.file ?? 'medieval-north') === name,
      );
      expect([...readKitFile(name)!.keys()].sort(), name).toEqual(held.map(([id]) => id).sort());
    }
    expect([...kit.keys()].sort()).toEqual(Object.keys(manifest.parts).sort());
  });

  it('comes to a village in under a megabyte and a half, and each pack names files there are', () => {
    for (const id of ['medieval-north', 'norse-longhouses', 'celtic-greens']) {
      const files = packFiles(PACKS[id]!);
      expect(files).toHaveLength(2);
      for (const f of files) expect(manifest.files[f], f).toBeDefined();
      expect(
        files.reduce((n, f) => n + kitBytes(f)!.length, 0),
        id,
      ).toBeLessThan(1_500_000);
    }
  });

  it('keeps what one people alone builds with out of the other peoples’ plans', () => {
    // A village, a town with walls and a temple, and a place by the water, of each people.
    const sites = [
      place('valley', 320, valley()),
      place('town', 3200, plain()),
      place('slope', 1400, hillside()),
    ];
    for (const id of ['medieval-north', 'norse-longhouses', 'celtic-greens'] as const) {
      const pack = PACKS[id]!;
      const files = new Set(packFiles(pack));
      const foreign = new Set<string>();
      const meet = (part: string) => {
        const file = manifest.parts[part]?.file ?? 'medieval-north';
        if (!files.has(file)) foreign.add(part);
      };
      for (const treeless of [undefined, { share: 1, warm: false }])
        for (const { input, patch } of sites) {
          const plan = growSettlement({ ...input, people: id, treeless }, patch, 5, pack);
          for (const q of plan.grown.props) meet(q.part);
          for (const h of plan.grown.houses)
            for (const p of buildHouse(h, pack, RockKind.Granite).parts) meet(p.part);
        }
      expect([...foreign], id).toEqual([]);
      // Nor does the pack's own data name any.
      for (const s of named(pack, new Set())) meet(s);
      expect([...foreign], id).toEqual([]);
    }
  });

  it('holds all the parts the grammar lays, in the class and at the size it lays them', () => {
    for (const [id, e] of Object.entries(EXPECTED)) {
      const p = manifest.parts[id];
      expect(p, id).toBeDefined();
      expect(p!.class, id).toBe(e.cls);
      // A bay's joints must be flush; depth and trim may differ.
      if (/-(bay|field|eave|ridge)$/.test(id)) expect(p!.size[0], id).toBeCloseTo(e.size[0], 3);
      if (e.opening) expect(p!.opening, id).toEqual(e.opening);
    }
  });

  it('holds the doors, windows and roof strips the pack asks for', () => {
    const pack = PACKS['medieval-north']!;
    for (const r of Object.values(pack.houses)) {
      expect(manifest.parts[r.door], r.door).toBeDefined();
      expect(manifest.parts[r.window], r.window).toBeDefined();
    }
    const strips = [...named(pack, new Set())].filter((s) =>
      /^(thatch|shingle|turf)-(eave|field|ridge|verge)$/.test(s),
    );
    expect(strips.length).toBeGreaterThanOrEqual(12);
    for (const s of strips) expect(manifest.parts[s], s).toBeDefined();
  });

  it('gets lighter from level to level, and counts its triangles truly', () => {
    for (const [id, p] of Object.entries(manifest.parts)) {
      const [a, b, c] = p.triangles;
      expect(b, id).toBeLessThan(a);
      expect(c, id).toBeLessThanOrEqual(b);
      const lods = kit.get(id)!.lods;
      lods.forEach((m, k) => expect((m?.index.length ?? 0) / 3, `${id} ${k}`).toBe(p.triangles[k]));
    }
  });

  it('keeps the middle of a wall flat, so that a door or a window covers what stands out', () => {
    // A door's leaf stands 7.8 cm out; a stone that stands further pokes through it.
    for (const id of ['wall-stone-bay', 'wall-board-bay', 'wall-plaster-bay', 'wall-log-bay']) {
      const m = kit.get(id)!.lods[0]!;
      for (let i = 0; i < m.position.length; i += 3) {
        const [x, y, z] = [m.position[i]!, m.position[i + 1]!, m.position[i + 2]!];
        if (Math.abs(x) < 0.55 && y > 0.3 && y < 2.1)
          expect(z, `${id} at ${x}, ${y}`).toBeLessThan(0.078);
      }
    }
  });
});
