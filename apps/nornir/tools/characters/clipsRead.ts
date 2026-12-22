/** Reads `clips.glb` back as the pose core takes it: the rig its clips were made on, and their keys. */
import { createRig } from '../../src/game/animation';
import type { ClipSource, KeyTrack, Rig } from '../../src/game/animation';
import type { ClipRecord } from '../../src/game/character/manifest';
import { readGltf } from './rig';

export interface ClipFile {
  rig: Rig;
  /** By name, each a loop unless `records` say otherwise. */
  clips: Map<string, ClipSource>;
}

export async function readClipFile(
  path: string,
  records: readonly ClipRecord[],
): Promise<ClipFile> {
  const root = (await readGltf(path)).getRoot();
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
    if (!fact) throw new Error(`clips.glb: no record of "${name}"`);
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
    clips.set(name, { name, loop: fact.loop, speed: fact.speed, haft: fact.haft, tracks });
  }
  return { rig, clips };
}
