/** Reads the clips' files back as the pose core takes them: the rig they were made on, their keys. */
import { createRig } from '../../src/game/animation';
import type { ClipSource, KeyTrack, Rig } from '../../src/game/animation';
import { clipRecords } from '../../src/app/character/clipFile';
import type { CharacterManifest, ClipRecord } from '../../src/game/character/manifest';
import { assetFile, readPacked } from './files';
import { gltfReader } from './rig';

export interface ClipFile {
  rig: Rig;
  /** By name, each a loop unless `records` say otherwise. */
  clips: Map<string, ClipSource>;
}

/** All clips of the committed files, single peoples' too, in the manifest's order. */
export async function readAllClips(m: CharacterManifest): Promise<ClipFile> {
  const records = clipRecords(m);
  const files = [...new Set(records.map((c) => c.file))];
  return readClipFiles(
    files.map((f) => assetFile(m, f)),
    records,
  );
}

/** The clips of several files as one, in the records' order. */
export async function readClipFiles(
  paths: readonly string[],
  records: readonly Omit<ClipRecord, 'file'>[],
): Promise<ClipFile> {
  const files = await Promise.all(paths.map((p) => readClipFile(p, records)));
  const all = new Map(files.flatMap((f) => [...f.clips]));
  const clips = new Map(
    records.flatMap(({ name }) => (all.has(name) ? [[name, all.get(name)!] as const] : [])),
  );
  return { rig: files[0].rig, clips };
}

async function readClipFile(
  path: string,
  records: readonly Omit<ClipRecord, 'file'>[],
): Promise<ClipFile> {
  const root = (await (await gltfReader()).readBinary(readPacked(path))).getRoot();
  const nodes = root.listNodes();
  const rig = createRig({
    names: nodes.map((n) => n.getName()),
    parent: nodes.map((n) => nodes.findIndex((p) => p.listChildren().includes(n))),
    restT: nodes.flatMap((n) => n.getTranslation()),
    restR: nodes.flatMap((n) => n.getRotation()),
  });
  const facts = new Map(records.map((r) => [r.name, r]));
  const clips = new Map<string, ClipSource>();
  for (const a of root.listAnimations()) {
    const name = a.getName();
    const fact = facts.get(name);
    if (!fact) throw new Error(`${path}: no record of "${name}"`);
    const tracks = a.listChannels().map((c): KeyTrack => {
      const s = c.getSampler()!;
      const out = s.getOutput()!;
      const size = out.getElementSize();
      const values = new Float32Array(out.getCount() * size);
      const v = new Array<number>(size).fill(0);
      for (let i = 0; i < out.getCount(); i++) values.set(out.getElement(i, v), i * size);
      return {
        bone: c.getTargetNode()!.getName(),
        path: c.getTargetPath() as 'rotation' | 'translation',
        times: s.getInput()!.getArray()!,
        values,
      };
    });
    clips.set(name, {
      name,
      loop: fact.loop,
      speed: fact.speed,
      haft: fact.haft,
      mouth: fact.mouth,
      tracks,
    });
  }
  return { rig, clips };
}
