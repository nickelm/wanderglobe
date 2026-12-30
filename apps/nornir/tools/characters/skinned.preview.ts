/**
 * Writes the skinned meshes of both body frames (P-051), a GLB for each file of `files.ts`, for
 * `manifestWrite.ts` to put into the assets, and the records the manifest takes,
 * `tools/out/characters/skinned.json`.
 *
 *   PACKS=<folder> npx vitest run --config apps/nornir/vitest.tools.config.ts \
 *     tools/characters/skinned.preview.ts
 *
 * PLAIN=1 also writes the finest meshes uncompressed and before simplification, for a close look.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { AssetSource } from '../../src/game/character/manifest';
import { BODY_REGIONS } from '../../src/game/items';
import type { BodyRegion } from '../../src/game/items';
import { emptyWork, OUT, skinFile, WORK, workFile } from './files';
import type { SkinnedRecord } from './files';
import { growRegion } from './fitOver';
import { makeBeard } from './beard';
import { makeGarments } from './garmentParts';
import { readGarments } from './garmentSpec';
import { ownMeshes, readOwnModels } from './ownModels';
import { coverage, coveredRegions, cutRegions } from './regions';
import { HEAD_SHAPE, regionLines } from './regionsLines';
import { canonicalRigs, packsFolder } from './rig';
import { levelsOf } from './simplify';
import type { Level } from './simplify';
import { buildFrame, GEAR, HAIR, partSource } from './skinBuild';
import type { SourceKey } from './skinBuild';
import { writeSkinnedGlb } from './skinGlb';
import type { NamedMesh } from './skinGlb';
import { triangleCount } from './skinMesh';
import type { MeshData } from './skinMesh';
import { HEAD_SET } from './texturesHead';
import { BEAST_FRAME, BEAST_TEXTURES, makeBeasts, writeBeastImages } from './beasts/parts';
import type { Beasts } from './beasts/parts';
import { FIRBOLG_TEXTURE, makeFirbolg, writeFirbolgImages } from './firbolg/make';
import type { Images } from './troll/bake';
import { makeTroll, TROLL_FRAME, TROLL_TEXTURE, TROLL_GEAR, writeTrollImages } from './troll/parts';

/** Triangles of each mesh at the three levels. */
const TRIANGLES: Record<string, readonly [number, number, number]> = {
  body: [7000, 2600, 800],
  eyes: [360, 120, 40],
  brows: [240, 80, 20],
  parted: [1000, 350, 110],
  long: [1800, 600, 150],
  buns: [2000, 650, 160],
  buzzed: [650, 200, 70],
  beard: [600, 220, 60],
  'peasant.tunic': [2600, 850, 340],
  'peasant.trousers': [900, 300, 90],
  'peasant.boots': [1500, 500, 150],
  'peasant.gloves': [1800, 550, 140],
  'ranger.jerkin': [2600, 900, 380],
  'ranger.breeches': [900, 300, 90],
  'ranger.kneepads': [500, 160, 40],
  'ranger.boots': [1900, 650, 180],
  'ranger.gloves': [1800, 700, 130],
  'ranger.bracers': [1200, 400, 100],
  'ranger.belt': [600, 180, 50],
  'ranger.pauldrons': [800, 220, 60],
  'ranger.hood': [1300, 420, 120],
};

/** How much further out the coarsest hair lies (m). */
const FAR_HAIR = 0.012;
/** How much further out the feminine frame's brows lie (m). */
const BROW_LIFT = 0.0012;

/** What a whole outfit draws, for the report. */
const DRESSED: readonly [string, readonly string[]][] = ['peasant', 'ranger'].map((set) => [
  set,
  [
    'eyes',
    'brows',
    'parted',
    ...GEAR.map((g) => g.id).filter((id) => id.startsWith(set) && id !== 'ranger.hood'),
  ],
]);

/** One frame's records and what each part covers. */
async function writeFrame(packs: string, frame: BodyFrame, rig: ReturnType<typeof createRig>) {
  const f = await buildFrame(packs, frame, rig);
  const body = cutRegions(f.body, rig, regionLines(rig, frame), HEAD_SHAPE[frame]);
  const covers = new Map<string, BodyRegion[]>();
  for (const [id, m] of f.gear) covers.set(id, coveredRegions(coverage(body, m)));
  const own = await ownMeshes(frame, { rig, body });
  for (const { model, mesh } of own) covers.set(model.part, coveredRegions(coverage(body, mesh)));
  const worn = new Map([...f.gear, ...own.map((o) => [o.model.part, o.mesh] as const)]);
  const garments = await makeGarments({ rig, body, worn });
  for (const g of garments) covers.set(g.spec.id, g.covers);

  const of = (key: SourceKey) => partSource(packs, frame, key);
  const all: {
    part: string;
    kind: SkinnedRecord['kind'];
    texture: string;
    source: AssetSource;
    m: MeshData;
    /** Triangles wanted at each level; without it the levels are there already. */
    triangles?: readonly number[];
    levels?: readonly MeshData[];
    doubleSided?: boolean;
  }[] = [
    { part: 'body', kind: 'body', texture: `body.${frame}`, source: of('body'), m: body },
    { part: 'eyes', kind: 'eyes', texture: HEAD_SET, source: of('body'), m: f.eyes },
    { part: 'brows', kind: 'brows', texture: HEAD_SET, source: of('body'), m: f.brows },
    ...HAIR.map((h) => ({
      part: h.id,
      kind: h.kind,
      texture: HEAD_SET,
      source: of(h),
      m: f.hair.get(h.id)!,
    })),
    ...GEAR.map((g) => ({
      part: g.id,
      kind: 'gear' as const,
      texture: g.texture,
      source: of(g),
      m: f.gear.get(g.id)!,
    })),
    ...own.map(({ model, mesh, source }) => ({
      part: model.part,
      kind: model.kind,
      texture: model.texture,
      source,
      m: mesh,
      triangles: model.triangles,
      doubleSided: model.doubleSided ?? false,
    })),
    ...garments.map((g) => ({
      part: g.spec.id,
      kind: 'gear' as const,
      texture: 'nornir',
      source: { pack: 'nornir', file: g.file },
      m: g.levels[0],
      levels: g.levels,
      doubleSided: g.spec.doubleSided ?? true,
    })),
  ];
  let bodies: Level[] = [];
  const meshes: NamedMesh[] = [];
  const records: SkinnedRecord[] = [];
  const lines = [frame, ...f.notes.map((n) => `  ${n}`)];
  for (const { part, kind, texture, source, m, triangles, levels: made, doubleSided } of all) {
    const specs = (triangles ?? TRIANGLES[part] ?? []).map((n, i) => ({
      triangles: n,
      rough: i === 2,
    }));
    const levels: Level[] = [];
    // The skin beside the glove's edge is the level's own, so each glove is made from its level.
    if (made) levels.push(...made.map((mesh) => ({ mesh, error: 0 })));
    else if (part === 'ranger.gloves')
      for (const [i, l] of bodies.entries())
        levels.push(...(await levelsOf(f.fingerless(l.mesh), [specs[i]])));
    else levels.push(...(await levelsOf(m, specs)));
    if (part === 'body') bodies = levels;
    // The feminine brows lie so close that the skin comes through them.
    if (part === 'brows' && frame === 'feminine')
      for (const l of levels)
        l.mesh = growRegion(
          l.mesh,
          () => true,
          () => BROW_LIFT,
        );
    // The last level of a head of hair is so coarse that the scalp comes through it.
    if (kind === 'hair')
      levels[2].mesh = growRegion(
        levels[2].mesh,
        () => true,
        () => FAR_HAIR,
      );
    const id = `${part}.${frame}`;
    meshes.push({ id, levels: levels.map((l) => l.mesh) });
    records.push({
      id,
      frame,
      kind,
      part,
      texture,
      build: m.buildPosition !== undefined,
      triangles: levels.map((l) => triangleCount(l.mesh)),
      doubleSided: doubleSided ?? (kind !== 'body' && kind !== 'eyes'),
      source,
    });
    lines.push(
      `  ${id}: ${triangleCount(m)} to ${levels.map((l) => `${triangleCount(l.mesh)} (${(l.error * 1000).toFixed(1)} mm)`).join(', ')}` +
        (covers.has(part) ? `; covers ${covers.get(part)!.join(', ') || 'nothing whole'}` : ''),
    );
  }
  // ---- What is modeled in code: the great beard, the troll and the beasts on their one frame ----
  const grown = makeBeard(rig, frame);
  meshes.push(grown.mesh);
  records.push(grown.record);
  let images: Images | null = null;
  let beasts: Beasts['images'] = [];
  if (frame === TROLL_FRAME) {
    const eyes = meshes.find((m) => m.id === `eyes.${frame}`)!.levels[0];
    const troll = await makeTroll(rig, eyes, of('body'), (line) => lines.push(`  ${line}`));
    meshes.push(...troll.meshes);
    records.push(...troll.records);
    images = troll.images;
  }
  if (frame === BEAST_FRAME) {
    const made = await makeBeasts(rig, { log: (line) => lines.push(`  ${line}`) });
    meshes.push(...made.meshes);
    records.push(...made.records);
    beasts = made.images;
  }
  for (const r of records.slice(all.length))
    lines.push(`  ${r.id}: ${r.triangles.join(', ')} triangles`);
  let bytes = 0;
  for (const file of new Set(records.map(skinFile))) {
    const own = new Set(records.filter((r) => skinFile(r) === file).map((r) => r.id));
    const glb = await writeSkinnedGlb(
      rig,
      meshes.filter((m) => own.has(m.id)),
    );
    writeFileSync(workFile(`skins/${file}.glb`), glb);
    bytes += glb.length;
  }
  if (process.env.PLAIN)
    writeFileSync(
      join(OUT, `plain-${frame}.glb`),
      await writeSkinnedGlb(
        rig,
        all.map((a) => ({ id: `${a.part}.${frame}`, levels: [a.m] })),
        false,
      ),
    );
  for (const [name, worn] of DRESSED) {
    const levels = [0, 1, 2].map((level) => {
      const hidden = new Set(worn.flatMap((id) => covers.get(id) ?? []));
      const skin = meshes[0].levels[level];
      let n = 0;
      for (let t = 0; t < triangleCount(skin); t++)
        if (!hidden.has(BODY_REGIONS[skin.region![skin.index[t * 3]]])) n++;
      for (const r of records) if (worn.includes(r.part)) n += r.triangles[level];
      return n;
    });
    lines.push(`  dressed as ${name}: ${levels.join(', ')} triangles`);
  }
  lines.push(`  ${(bytes / 1024).toFixed(0)} KB`);
  const bare = { rig, body: meshes[0].levels[0], eyes: meshes[1].levels[0] };
  return { records, covers, lines, images, beasts, bare, eyesSource: of('body') };
}

// Ten minutes and more with four beasts, on a machine that others use too.
it('writes the skinned meshes', async () => {
  const packs = packsFolder();
  const rigs = await canonicalRigs(packs);
  mkdirSync(OUT, { recursive: true });
  emptyWork('skins');
  const frames: Awaited<ReturnType<typeof writeFrame>>[] = [];
  for (const frame of BODY_FRAMES)
    frames.push(await writeFrame(packs, frame, createRig(rigs[frame])));
  // The firbolg's heads: one image for both frames, a file for each.
  const [masculine, feminine] = frames;
  const heads = await makeFirbolg(
    { masculine: masculine.bare, feminine: feminine.bare },
    (frame) => (frame === 'masculine' ? masculine : feminine).eyesSource,
    console.log,
  );
  await writeFirbolgImages(heads.images, WORK);
  for (const [i, frame] of BODY_FRAMES.entries()) {
    const own = heads.records.filter((r) => r.frame === frame);
    const glb = await writeSkinnedGlb(
      frames[i].bare.rig,
      heads.meshes.filter((m) => own.some((r) => r.id === m.id)),
    );
    writeFileSync(workFile(`skins/${skinFile(own[0])}.glb`), glb);
    frames[i].records.push(...own);
  }
  // An item is worn by both frames: only what it hides on both is hidden.
  const covers = (id: string) =>
    frames[0].covers.get(id)!.filter((r) => frames.every((f) => f.covers.get(id)!.includes(r)));
  const gear = [
    ...GEAR,
    ...readGarments().specs,
    ...readOwnModels().filter((m) => m.kind === 'gear' && m.frame === BODY_FRAMES[0]),
  ];
  const parts = gear.map((g) => {
    const id = 'part' in g ? g.part : g.id;
    const { types, slot, weight } = g;
    if (!types || !slot) throw new Error(`${id}: gear needs its item types and a part slot`);
    const peoples = 'peoples' in g ? g.peoples : undefined;
    return {
      id,
      slot,
      types,
      ...(weight && { weight }),
      covers: covers(id),
      ...(peoples && { peoples }),
    };
  });
  parts.push(...TROLL_GEAR.map((p) => ({ ...p, covers: [...p.covers] })));
  for (const { images, beasts } of frames) {
    if (images) await writeTrollImages(images, WORK);
    await writeBeastImages(beasts, WORK);
  }
  const skinned = frames.flatMap((f) => f.records);
  writeFileSync(
    join(OUT, 'skinned.json'),
    JSON.stringify(
      { skinned, parts, textures: [TROLL_TEXTURE, FIRBOLG_TEXTURE, ...BEAST_TEXTURES] },
      null,
      2,
    ) + '\n',
  );
  console.log(frames.flatMap((f) => f.lines).join('\n'));
}, 2_400_000);
