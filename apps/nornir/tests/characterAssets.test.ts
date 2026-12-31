/**
 * The committed character assets against their manifest (P-051, section 7): files, skins, budgets,
 * what an item or an appearance may ask for, and where everything came from. The packs are not
 * needed. `tools/characters/README.md` says what each check wants.
 */
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Accessor } from '@gltf-transform/core';
import { rng } from '@nickelm/wanderglobe/core';
import sharp from 'sharp';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildClip, ClipSet, createRig } from '../src/game/animation';
import {
  appearanceChoices,
  defaultAppearance,
  lookParts,
  NONE,
} from '../src/game/character/appearance';
import type { BoneProportions } from '../src/game/character/appearance';
import {
  assembleItem,
  lipColor,
  RIG_ROLES,
  rigProportions,
  socketFor,
} from '../src/game/character/assembly';
import { CUT, type CharacterManifest } from '../src/game/character/manifest';
import { BODY_FRAMES, PEOPLES } from '../src/game/character/peoples';
import type { BodyFrame } from '../src/game/character/peoples';
import {
  ARMOR_WEIGHTS,
  BODY_REGIONS,
  canMake,
  deriveStyle,
  generateItem,
  generateOutfit,
  ITEM_TYPES,
  itemProblems,
  itemType,
  partCatalog,
  partFitsPeople,
  partGoesOn,
  phonemeNameSource,
  slotFitsPeople,
  SLOTS,
  socketedItems,
  WEAPON_CLASSES,
} from '../src/game/items';
import { SHAPES } from '../src/game/character/shapes';
import type { Part, Slot } from '../src/game/items';
import { clipRecords } from '../src/app/character/clipFile';
import { readAllClips } from '../tools/characters/clipsRead';
import { assetFile, readPacked } from '../tools/characters/files';
import packs from '../tools/characters/packs.json';
import { packProblems } from '../tools/characters/rig';
import { HAIR } from '../tools/characters/skinBuild';
import { meshesOf, readSkinnedGlb } from '../tools/characters/skinGlb';
import { triangleCount, vertexCount } from '../tools/characters/skinMesh';
import type { MeshData } from '../tools/characters/skinMesh';
import { SIZE } from '../tools/characters/texturesAtlas';
import { cellInner, HEAD_CELLS, HEAD_SET } from '../tools/characters/texturesHead';
import type { HeadSheet } from '../tools/characters/texturesHead';

const ROOT = join(import.meta.dirname, '../../..');
const ASSETS = join(import.meta.dirname, '../assets');
const FOLDER = join(ASSETS, 'characters');
const manifest = JSON.parse(
  readFileSync(join(FOLDER, 'manifest.json'), 'utf8'),
) as CharacterManifest;
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** The most a file may weigh (KB): what a character waits for, piece by piece. */
const MOST: readonly (readonly [RegExp, number])[] = [
  [/^skins\/body\./, 140],
  [/^skins\/troll\.masculine/, 230],
  // A shape: the body made to be shared, and what is the bear's.
  [/^skins\/beast\.masculine/, 80],
  [/^skins\/bear\.masculine/, 160],
  // The wolf's, the boar's and the stag's, each with a body of its own.
  [/^skins\/(wolf|boar|stag)\.masculine/, 235],
  [/^skins\//, 80],
  [/^rigid\//, 70],
  [/^clips\/base/, 150],
  // A foe's own, which come with the first of its kind.
  [/^clips\/(troll\.)?frenzy/, 20],
  [/^clips\/draug/, 40],
  [/^clips\//, 80],
  [/^textures\//, 300],
  [/^manifest/, 200],
];
/** The most triangles of a mesh at its levels, by kind. */
const TRIANGLES: Record<string, readonly number[]> = {
  body: [7500, 2600, 900],
  eyes: [800, 260, 80],
  brows: [400, 160, 80],
  hair: [3500, 1300, 500],
  facialHair: [1500, 600, 300],
  gear: [4600, 1600, 520],
  extra: [1500, 600, 200],
};
/** A people's own body, hair and growth stand in for a whole figure's: they have more. */
const OWN_TRIANGLES: Record<string, readonly number[]> = {
  'troll.body': [7500, 2600, 900],
  'troll.hair': [5500, 1000, 200],
  'troll.garden': [2300, 900, 300],
  'firbolg.head': [4100, 1450, 500],
  'firbolg.eyes': [360, 120, 40],
  'beast.body': [4000, 1750, 620],
  'bear.head': [3900, 1250, 400],
  // Flat cards cut by the mask: what the body and the ruff have less is the coat's from afar.
  'bear.coat': [6200, 2150, 430],
  'bear.ruff': [1600, 520, 110],
  'wolf.body': [4000, 1750, 620],
  'wolf.head': [3900, 1250, 400],
  'wolf.coat': [6200, 2150, 430],
  'wolf.ruff': [1600, 520, 110],
  'boar.body': [4000, 1750, 620],
  'boar.head': [3900, 1250, 400],
  'boar.coat': [6200, 2150, 430],
  // Its crest stands in five rows, and is a ribbon from afar.
  'boar.ruff': [2600, 850, 180],
  'stag.body': [4000, 1750, 620],
  'stag.head': [3900, 1250, 400],
  'stag.coat': [6200, 2150, 430],
  // Its antlers are in it, eleven points of them.
  'stag.ruff': [2600, 900, 180],
};
/** The texture sets of the shapes: one made to be shared, and one of its own for the wolf, the boar and the stag. */
const BEAST_SETS = new Set(['beast', 'wolf', 'boar', 'stag']);
/** The frames of the peoples that a part is for. */
const framesFor = (peoples: readonly string[] | null | undefined): BodyFrame[] =>
  BODY_FRAMES.filter((f) =>
    PEOPLES.some((p) => (!peoples || peoples.includes(p.id)) && p.frames.includes(f)),
  );

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true })
    .map(String)
    .filter((f) => statSync(join(folder, f)).isFile())
    .map((f) => f.replaceAll('\\', '/'))
    .sort();

interface Skins {
  meshes: Map<string, MeshData>;
  joints: string[][];
}
const skins = {} as Record<BodyFrame, Skins>;
beforeAll(async () => {
  for (const frame of BODY_FRAMES) {
    const own: Skins = { meshes: new Map(), joints: [] };
    for (const file of new Set(
      manifest.skinned.filter((m) => m.frame === frame).map((m) => m.file),
    )) {
      const doc = await readSkinnedGlb(assetFile(manifest, file));
      for (const [id, mesh] of meshesOf(doc)) own.meshes.set(id, mesh);
      for (const s of doc.getRoot().listSkins())
        own.joints.push(s.listJoints().map((j) => j.getName()));
    }
    skins[frame] = own;
  }
}, 60_000);

const catalog = partCatalog(manifest.parts);
const names = phonemeNameSource(7, 'assets');

/** What TypeScript says of the manifest written out as a value of its type: fields and all. */
function typeProblems(json: string): string[] {
  const folder = join(import.meta.dirname, '../src/game/character');
  const file = join(folder, 'manifest.check.ts').replaceAll('\\', '/');
  const text = `import type { CharacterManifest } from './manifest';\nexport const m: CharacterManifest = ${json};`;
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['wanderglobe:source'],
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists } = host;
  host.fileExists = (name) => name === file || fileExists(name);
  host.getSourceFile = (name, ...more) =>
    name === file ? ts.createSourceFile(name, text, more[0]) : getSourceFile(name, ...more);
  const program = ts.createProgram([file], options, host);
  const own = program.getSourceFile(file)!;
  return [...program.getSyntacticDiagnostics(own), ...program.getSemanticDiagnostics(own)].map(
    (d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  );
}

describe('the files', () => {
  it('have a manifest of the type it is read as', () => {
    const text = readFileSync(join(FOLDER, 'manifest.json'), 'utf8');
    expect(typeProblems(text)).toEqual([]);
    expect(typeProblems(text.replace('"kind": "gear"', '"kind": "gears"'))).toHaveLength(1);
    expect(typeProblems(text.replace('"doubleSided"', '"twoSided"'))).toHaveLength(1);
  });

  it('are those the manifest names, and no others', () => {
    const named = [
      'manifest.json',
      ...Object.values(manifest.files),
      ...manifest.textures.flatMap((t) => [t.mask, t.surface]),
    ];
    expect(filesIn(FOLDER)).toEqual([...named].sort());
  });

  it('are small enough each to wait for', () => {
    for (const f of filesIn(FOLDER)) {
      const most = MOST.find(([kind]) => kind.test(f))![1];
      expect(statSync(join(FOLDER, f)).size, f).toBeLessThan(most * 1024);
    }
  });

  it('are named by what is in them, so that a browser never keeps an old one', () => {
    for (const f of filesIn(FOLDER)) {
      if (f === 'manifest.json') continue;
      // Of the bytes before they are packed: another gzip packs the same bytes otherwise.
      const digest = createHash('sha256')
        .update(readPacked(join(FOLDER, f)))
        .digest('hex');
      const own = /\.([0-9a-f]{8,})\./.exec(f)?.[1];
      expect(own, f).toBeDefined();
      expect(digest.startsWith(own!), f).toBe(true);
    }
  });

  it('say which file holds what', () => {
    const used = new Set(
      [...manifest.skinned, ...manifest.rigid, ...clipRecords(manifest)].map((m) => m.file),
    );
    expect([...used].sort()).toEqual(Object.keys(manifest.files).sort());
  });

  it('have every id once', () => {
    for (const list of [manifest.textures, manifest.skinned, manifest.rigid, manifest.parts]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(new Set(clipRecords(manifest).map((c) => c.name)).size).toBe(
      clipRecords(manifest).length,
    );
  });

  it('hold textures of one size', async () => {
    const sizes = new Set<string>();
    for (const t of manifest.textures)
      for (const file of [t.mask, t.surface]) {
        const { width, height, format } = await sharp(join(FOLDER, file)).metadata();
        sizes.add(`${width} x ${height} ${format}`);
      }
    expect([...sizes]).toEqual(['1024 x 1024 webp']);
  });

  it("cut only a beast's hair out of its cards, and never to an alpha that spoils its colors", async () => {
    for (const t of manifest.textures) {
      const image = sharp(join(FOLDER, t.mask));
      const { hasAlpha } = await image.metadata();
      expect(hasAlpha, t.id).toBe(BEAST_SETS.has(t.id));
      if (!hasAlpha) continue;
      const alpha = await image.extractChannel(3).raw().toBuffer();
      const count = (test: (v: number) => boolean) => alpha.filter(test).length / alpha.length;
      // A canvas gives colors back divided by the alpha: none is lower than `CUT` (`manifest.ts`).
      expect(Math.min(...new Set(alpha))).toBeGreaterThanOrEqual(Math.floor(255 * CUT) - 2);
      expect(count((v) => v < 100)).toBeGreaterThan(0.01);
      expect(count((v) => v === 255)).toBeGreaterThan(0.8);
    }
  });

  it('hold the rigid meshes and their far levels', async () => {
    const docs = await Promise.all(
      [...new Set(manifest.rigid.map((m) => m.file))].map((f) =>
        readSkinnedGlb(assetFile(manifest, f)),
      ),
    );
    const triangles = new Map(
      docs
        .flatMap((doc) => doc.getRoot().listNodes())
        .filter((n) => n.getMesh())
        .map((n) => [
          n.getName(),
          n
            .getMesh()!
            .listPrimitives()
            .reduce((sum, p) => sum + p.getIndices()!.getCount() / 3, 0),
        ]),
    );
    const named = manifest.rigid.flatMap((m) =>
      m.triangles.map((n, i) => [i ? `${m.id}.lod${i}` : m.id, n] as const),
    );
    expect([...triangles].sort()).toEqual([...named].sort());
  });
});

describe.each(BODY_FRAMES)('the skins of the %s frame', (frame) => {
  const records = manifest.skinned.filter((m) => m.frame === frame);

  it('hang on the 65 bones of the rig, in its order', () => {
    const bones = [...manifest.rigs[frame].names];
    expect(bones).toHaveLength(65);
    expect(skins[frame].joints.length).toBeGreaterThan(0);
    for (const joints of skins[frame].joints) expect(joints).toEqual(bones);
  });

  it('are the meshes of the records, level by level', () => {
    const named = records.flatMap((m) =>
      m.triangles.map((n, i) => [i ? `${m.id}.lod${i}` : m.id, n] as const),
    );
    const there = [...skins[frame].meshes].map(([id, m]) => [id, triangleCount(m)] as const);
    expect([...there].sort()).toEqual([...named].sort());
  });

  it('weigh every vertex to 1 and lie where a body is', () => {
    for (const [id, m] of skins[frame].meshes) {
      let worst = 0;
      let far = 0;
      for (let i = 0; i < vertexCount(m); i++) {
        const w = m.weights.subarray(i * 4, i * 4 + 4);
        worst = Math.max(worst, Math.abs(w[0] + w[1] + w[2] + w[3] - 1));
      }
      for (let i = 0; i < m.position.length; i++) far = Math.max(far, Math.abs(m.position[i]));
      expect(worst, id).toBeLessThan(0.02);
      expect(Math.max(...m.joints), id).toBeLessThan(65);
      expect(far, id).toBeLessThan(2.3);
      expect(m.normal.every(Number.isFinite), id).toBe(true);
    }
  });

  it('have the build where the record says so', () => {
    for (const r of records) {
      const m = skins[frame].meshes.get(r.id)!;
      expect(m.buildPosition !== undefined, r.id).toBe(r.build);
    }
  });

  it('have names that three keeps apart, and regions that WebGPU can read', async () => {
    const doc = await readSkinnedGlb(assetFile(manifest, `body.${frame}`));
    const nodes = doc.getRoot().listNodes();
    // `GLTFLoader` takes these out of a name.
    const short = nodes.map((n) => n.getName().replace(/[\s[\].:/]/g, ''));
    expect(new Set(short).size).toBe(nodes.length);
    const region = nodes
      .find((n) => n.getName() === `body.${frame}`)!
      .getMesh()!
      .listPrimitives()[0]
      .getAttribute('_REGION')!;
    expect(region.getComponentType()).toBe(Accessor.ComponentType.FLOAT);
  });

  it('have all regions of the body, and no more', () => {
    for (const level of ['', '.lod1', '.lod2']) {
      const { region } = skins[frame].meshes.get(`body.${frame}${level}`)!;
      const own = new Set(region);
      for (const r of BODY_REGIONS) expect(own.has(BODY_REGIONS.indexOf(r)), r + level).toBe(true);
      expect(own.size).toBe(BODY_REGIONS.length);
    }
  });

  it('keep to the triangle budgets', () => {
    for (const r of records) {
      const most = OWN_TRIANGLES[r.part] ?? TRIANGLES[r.kind];
      expect(r.triangles).toHaveLength(3);
      r.triangles.forEach((n, i) => expect(n, `${r.id} level ${i}`).toBeLessThanOrEqual(most[i]));
    }
  });
});

describe('the head', () => {
  /** The packs' image a mesh of the head set was painted on. */
  const sheetOf = (m: (typeof manifest.skinned)[number]): HeadSheet =>
    m.kind === 'brows'
      ? m.frame === 'masculine'
        ? 'hair.1'
        : 'hair.2'
      : (HAIR.find((h) => h.id === m.part)?.sheet ?? 'eyes');

  it('lies on one texture set: the eyes, brows, hair and beard of the packs', () => {
    expect(manifest.textures.map((t) => t.id).sort()).toEqual([
      'beast',
      'boar',
      'body.feminine',
      'body.masculine',
      'firbolg',
      HEAD_SET,
      'nornir',
      'peasant',
      'props',
      'ranger',
      'stag',
      'troll',
      'wolf',
    ]);
    // The troll's and the firbolg's eyes are the pack's; what is modeled in code is painted with its body.
    const ofHead = manifest.skinned.filter((m) => m.kind !== 'body' && m.source.pack === 'bodies');
    expect(ofHead.map((m) => m.part).sort()).toEqual(
      [
        ...BODY_FRAMES.flatMap(() => ['eyes', 'brows', ...HAIR.map((h) => h.id)]),
        ...BODY_FRAMES.map(() => 'firbolg.eyes'),
        'troll.eyes',
      ].sort(),
    );
    for (const m of manifest.skinned) expect(m.texture === HEAD_SET, m.id).toBe(ofHead.includes(m));
  });

  it('has every corner in a cell of its own image, at all three levels', () => {
    // The files round a place on the texture, by far less than this; a gutter is eight texels.
    const SLACK = 0.5;
    for (const m of manifest.skinned.filter((x) => x.texture === HEAD_SET)) {
      const cells = HEAD_CELLS.filter((c) => c.sheet === sheetOf(m)).map(cellInner);
      for (const level of ['', '.lod1', '.lod2']) {
        const { uv } = skins[m.frame].meshes.get(m.id + level)!;
        let out = 0;
        for (let i = 0; i < uv.length; i += 2) {
          const [x, y] = [uv[i] * SIZE, uv[i + 1] * SIZE];
          const held = cells.some(
            (c) =>
              x >= c.x - SLACK &&
              x <= c.x + c.width + SLACK &&
              y >= c.y - SLACK &&
              y <= c.y + c.height + SLACK,
          );
          if (!held) out++;
        }
        expect(out, m.id + level).toBe(0);
      }
    }
  });

  it('has cells that keep apart, each as fine along u as along v', () => {
    for (const [i, a] of HEAD_CELLS.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= SIZE && a.y + a.height <= SIZE, `${i}`).toBe(
        true,
      );
      const inner = cellInner(a);
      const fine = [inner.width / (a.u[1] - a.u[0]), inner.height / (a.v[1] - a.v[0])];
      expect(Math.abs(fine[0] / fine[1] - 1), `${i}`).toBeLessThan(0.02);
      for (const b of HEAD_CELLS.slice(i + 1))
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
          `${i} and ${HEAD_CELLS.indexOf(b)}`,
        ).toBe(true);
    }
  });
});

describe('the shapes', () => {
  it('have their meshes on their own frame, on the one set of theirs, and in files of their own', () => {
    for (const s of SHAPES) {
      const meshes = manifest.skinned.filter((m) => s.parts.some((p) => p.id === m.part));
      expect(meshes.map((m) => m.part).sort()).toEqual(s.parts.map((p) => p.id).sort());
      for (const m of meshes) {
        expect(m.frame, m.id).toBe(s.frame);
        expect(BEAST_SETS.has(m.texture), m.id).toBe(true);
      }
      expect(new Set(meshes.map((m) => m.texture)).size, s.id).toBe(1);
      const files = new Set(meshes.map((m) => m.file));
      const others = manifest.skinned.filter((m) => !meshes.includes(m) && files.has(m.file));
      const theirs = new Set(SHAPES.flatMap((x) => x.parts.map((p) => p.id)));
      for (const m of others) expect(theirs.has(m.part), m.id).toBe(true);
      // As much as a troll, who comes with no clothes of a person's either.
      const sum = [0, 1, 2].map((l) => meshes.reduce((n, m) => n + m.triangles[l], 0));
      expect(sum[0]).toBeLessThanOrEqual(19_000);
      expect(sum[1]).toBeLessThanOrEqual(6000);
      expect(sum[2]).toBeLessThanOrEqual(1600);
      const bytes = [...files].reduce((n, f) => n + statSync(assetFile(manifest, f)).size, 0);
      expect(bytes / 1024).toBeLessThan(235);
    }
  });

  it('are no garments and no people: nothing offers them', () => {
    const own = new Set(SHAPES.flatMap((s) => s.parts.map((p) => p.id)));
    expect(manifest.parts.filter((p) => own.has(p.id))).toEqual([]);
    for (const p of PEOPLES) for (const e of p.extras) expect(own.has(e.id), e.id).toBe(false);
  });
});

describe('the parts', () => {
  it('have a mesh each, in the frames of those it is for where it is skinned', () => {
    for (const p of manifest.parts) {
      const frames = manifest.skinned.filter((m) => m.part === p.id).map((m) => m.frame);
      const rigid = manifest.rigid.some((m) => m.part === p.id);
      if (!rigid) expect(frames.sort(), p.id).toEqual(framesFor(p.peoples).sort());
    }
    const known = new Set(manifest.parts.map((p) => p.id));
    for (const m of [...manifest.rigid, ...manifest.skinned.filter((s) => s.kind === 'gear')])
      expect(known.has(m.part), m.id).toBe(true);
  });

  it('use texture sets there are', () => {
    const sets = new Set(manifest.textures.map((t) => t.id));
    for (const m of [...manifest.skinned, ...manifest.rigid])
      expect(sets.has(m.texture), m.id).toBe(true);
  });

  it('name slots and types of the catalog, and dyes that every type has', () => {
    for (const p of manifest.parts)
      for (const id of p.types) {
        const type = itemType(id);
        expect(
          type?.parts.some((s) => s.id === p.slot),
          `${p.id} as ${p.slot} of ${id}`,
        ).toBe(true);
        if (p.weight) expect(type!.armorWeight, p.id).toBe(p.weight);
        for (const c of p.channels) expect(type!.channels[c], `${c} of ${p.id}`).toBeDefined();
      }
  });

  it('serve every item type', () => {
    expect(ITEM_TYPES.filter((t) => !canMake(catalog, t)).map((t) => t.id)).toEqual([]);
  });
});

describe('what a character may ask for', () => {
  const look = (part: string, frame: BodyFrame) =>
    manifest.skinned.some((m) => m.part === part && m.frame === frame);

  it('gives every people a body, its hair and its beards', () => {
    for (const p of PEOPLES) {
      const choices = appearanceChoices(p);
      const all = { ...defaultAppearance(p), extras: p.extras.map((e) => e.id) };
      const own = lookParts(all, p).map((l) => l.part);
      for (const { frame } of choices.bodies)
        for (const id of [...own, ...choices.hair, ...choices.facialHair])
          if (id !== NONE) expect(look(id, frame), `${id} for ${p.id}, ${frame}`).toBe(true);
    }
  });

  it('has only what was made for it on the troll, and none of that on anyone else', () => {
    // The troll's body has other shoulders, arms and hips than a garment was fitted to.
    const troll = PEOPLES.find((p) => p.id === 'troll')!;
    const worn = manifest.parts.filter((p) => manifest.skinned.some((m) => m.part === p.id));
    const own = worn.filter((p) => p.id.startsWith('troll.'));
    expect(own.length).toBeGreaterThan(10);
    for (const p of own) expect(p.peoples, p.id).toEqual(['troll']);
    expect(worn.filter((p) => partFitsPeople(p, troll))).toEqual(own);
    for (const p of PEOPLES.filter((x) => x !== troll))
      expect(own.filter((o) => partFitsPeople(o, p))).toEqual([]);
    // Each can be worn: no slot of it is barred.
    for (const p of own)
      for (const t of p.types) expect(slotFitsPeople(itemType(t)!.slot, troll), p.id).toBe(true);
    // What a hat covers is an own part of the hair: brows, ears and tail keep theirs.
    for (const id of ['troll.pot', 'troll.cap'])
      expect(own.find((p) => p.id === id)!.covers, id).toEqual(['hair']);
    const replaced = Object.fromEntries(troll.extras.map((e) => [e.id, e.replaces]));
    expect([replaced['troll.hair'], replaced['troll.tufts']]).toEqual([['hair'], []]);
    // One for every slot it has and each weight.
    for (const type of ITEM_TYPES.filter((t) => t.armorWeight && slotFitsPeople(t.slot, troll)))
      expect(catalog.fitting(type, 'base', troll), type.id).toHaveLength(1);
  });

  it.each(PEOPLES.map((p) => p.id))('dresses the %s in every slot they may fill', (id) => {
    const people = PEOPLES.find((p) => p.id === id)!;
    const filled = new Set<Slot>();
    for (const weight of ARMOR_WEIGHTS)
      for (const weapon of WEAPON_CLASSES)
        for (let i = 0; i < 6; i++) {
          const key = `${id}/${weight}/${weapon}/${i}`;
          const { equipment, missing } = generateOutfit(
            { stream: rng(7, key), level: 20, style: deriveStyle(7, id), people, weight, weapon },
            catalog,
            names,
          );
          expect(
            missing.filter((s) => slotFitsPeople(s, people)),
            key,
          ).toEqual([]);
          for (const [slot, item] of Object.entries(equipment.items)) {
            filled.add(slot as Slot);
            expect(itemProblems(item, catalog, people), `${key}: ${slot}`).toEqual([]);
          }
        }
    expect([...filled].sort()).toEqual(SLOTS.filter((s) => slotFitsPeople(s, people)).sort());
  });

  it('puts together every item of parts that go together, in the budget', () => {
    for (const type of ITEM_TYPES.filter((t) => t.weaponClass || t.offHandClass)) {
      let ways: Part[][] = [[]];
      for (const slot of type.parts)
        ways = ways.flatMap((way) => {
          const have = way.map((p) => p.id);
          const fit = catalog.fitting(type, slot.id).filter((p) => partGoesOn(p, have));
          return [...(slot.required ? [] : [way]), ...fit.map((p) => [...way, p])];
        });
      expect(ways.length, type.id).toBeGreaterThan(1);
      const most = [0, 0];
      for (const way of ways) {
        const placed = assembleItem(way, manifest.rigid);
        if (placed.length !== way.length)
          throw new Error(`${way.map((p) => p.id).join(' + ')} is not drawn whole`);
        for (const l of [0, 1])
          most[l] = Math.max(
            most[l],
            placed.reduce((s, m) => s + m.mesh.triangles[l], 0),
          );
      }
      expect(most[0], type.id).toBeLessThan(900);
      expect(most[1], type.id).toBeLessThan(250);
    }
  });

  it('gives every weapon and pack its places, in the hand and hung up', () => {
    for (const type of ITEM_TYPES.filter(
      (t) => t.weaponClass || t.offHandClass || t.slot === 'back',
    ))
      for (let i = 0; i < 12; i++) {
        const stream = rng(7, `held/${type.id}/${i}`);
        const item = generateItem(
          { stream, level: 25, style: deriveStyle(7, 'held'), type: type.id },
          catalog,
          names,
        )!;
        expect(itemProblems(item, catalog)).toEqual([]);
        for (const drawn of [true, false])
          for (const { socket } of socketedItems({ v: 1, items: { [type.slot]: item }, drawn }))
            for (const frame of BODY_FRAMES) {
              const at = socketFor(manifest.sockets[frame], socket, type.id);
              expect(at, `${type.id} on ${socket}`).not.toBeNull();
              expect(manifest.rigs[frame].names.includes(at!.bone)).toBe(true);
            }
      }
  });

  it('fills every clip role that must be filled', async () => {
    const file = await readAllClips(manifest);
    const records = clipRecords(manifest);
    expect([...file.clips.keys()].sort()).toEqual(records.map((c) => c.name).sort());
    for (const frame of BODY_FRAMES) {
      const rig = createRig(manifest.rigs[frame]);
      const clips = new Map(
        [...file.clips].map(([n, c]) => [n, buildClip(rig, c, { from: file.rig })] as const),
      );
      for (const { table } of [{ table: {} }, ...Object.values(manifest.peopleClips)]) {
        const { report } = new ClipSet(rig, clips, { ...manifest.clipTable, ...table });
        expect(report.missing).toEqual([]);
        expect(report.unknown).toEqual([]);
      }
    }
  });

  it('never makes an item that no part serves', () => {
    // Without the plate, say: a pack taken out must not leave items that cannot be drawn. The
    // troll's own would serve for both mail and plate.
    const less = partCatalog(
      manifest.parts.filter((p) => p.weight !== 'plate' && p.slot !== 'limbs' && !p.peoples),
    );
    const gone = new Set(ITEM_TYPES.filter((t) => !canMake(less, t)).map((t) => t.id));
    expect([...gone].sort()).toEqual([
      'bow',
      'cuirass',
      'gauntlets',
      'helm',
      'legPlates',
      'pauldrons',
      'sabatons',
    ]);
    for (let i = 0; i < 400; i++) {
      const request = { stream: rng(7, `less/${i}`), level: 20, style: deriveStyle(7, 'less') };
      const item = generateItem(request, less, names)!;
      expect(gone.has(item.type)).toBe(false);
      const { equipment, missing } = generateOutfit({ ...request, weight: 'plate' }, less, names);
      for (const worn of Object.values(equipment.items)) expect(gone.has(worn.type)).toBe(false);
      // The nearest weight stands in.
      expect(missing).toEqual([]);
      expect(itemType(equipment.items.chest!.type)!.armorWeight).toBe('mail');
    }
    const archer = { stream: rng(7, 'archer'), level: 20, style: deriveStyle(7, 'less') };
    expect(generateOutfit({ ...archer, weapon: 'bow' }, less, names).missing).toEqual(['mainHand']);
    for (const type of gone)
      expect(
        generateItem(
          { stream: rng(7, 'gone'), level: 20, style: deriveStyle(7, 'less'), type },
          less,
          names,
        ),
      ).toBeNull();
  });

  it('hangs a type in a place of its own where there is one', () => {
    for (const frame of BODY_FRAMES) {
      const sockets = manifest.sockets[frame];
      expect(socketFor(sockets, 'back', 'shield')).toBe(sockets['back.shield']);
      expect(socketFor(sockets, 'back', 'greatsword')).toBe(sockets.back);
      expect(sockets['back.shield']).not.toEqual(sockets.back);
      expect(socketFor(sockets, 'nowhere', 'shield')).toBeNull();
    }
  });

  it('gives the proportions of a body to the bones of the same name, left and right', () => {
    const bones = Object.fromEntries(
      Object.keys(RIG_ROLES).map((role, i) => [role, { length: i, girth: i }]),
    ) as unknown as BoneProportions;
    const out = rigProportions(bones);
    expect(Object.keys(out)).toHaveLength(20);
    for (const [bone, p] of Object.entries(out))
      expect(p, bone).toBe(bones[bone.replace(/[LR123]$/, '') as keyof BoneProportions]);
  });

  it('colors lips after the skin', () => {
    const { colors } = manifest.textures.find((t) => t.id === 'body.feminine')!;
    expect(lipColor(colors.primary!, colors)).toBe(colors.accent);
    expect(lipColor('#3a2418', colors)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('where it came from', () => {
  it('is checked before the packs are read', () => {
    const folder = mkdtempSync(join(tmpdir(), 'nornir-packs-'));
    try {
      mkdirSync(join(folder, 'props'));
      writeFileSync(join(folder, 'props/License.txt'), 'another edition');
      const said = packProblems(folder);
      expect(said).toHaveLength(5);
      expect(said[0]).toMatch(/^no folder ual1: unpack "Universal Animation Library"/);
      expect(said[4]).toMatch(/^props is not the "Fantasy Props MegaKit"/);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  const used = new Set(
    [...manifest.textures, ...manifest.skinned, ...manifest.rigid, ...clipRecords(manifest)].map(
      (x) => x.source.pack,
    ),
  );

  it('is a pack of the list or our own work', () => {
    const known = [...Object.keys(packs.packs), 'nornir'];
    expect([...used].filter((id) => !known.includes(id))).toEqual([]);
    for (const x of [...manifest.skinned, ...manifest.rigid])
      if (x.source.pack === 'nornir')
        expect(statSync(join(ROOT, x.source.file)).isFile(), x.id).toBe(true);
  });

  it('is told in THIRD_PARTY.md and in PROVENANCE.md alike', () => {
    for (const text of [read('THIRD_PARTY.md'), read('apps/nornir/assets/PROVENANCE.md')])
      for (const [id, p] of Object.entries(packs.packs))
        for (const fact of [
          `\`${id}\``,
          p.title,
          p.edition,
          p.page,
          p.sha256,
          packs.licenseRead,
          'CC0 1.0',
        ])
          expect(text, `${id}: ${fact}`).toContain(fact);
    const list = read('THIRD_PARTY.md');
    for (const font of readdirSync(join(ROOT, 'packages/wanderglobe/assets/fonts')))
      expect(list).toContain(font);
    for (const f of filesIn(ASSETS).filter((f) => /^(models|fonts)\//.test(f)))
      expect(list).toContain(f.replace(/^fonts\//, ''));
  });
});
