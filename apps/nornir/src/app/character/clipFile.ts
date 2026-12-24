/** The clips of a file laid on a rig (P-051): the slowest part of loading, so a worker's. */
import { buildClip, createRig } from '../../game/animation';
import type { AnimClip, ClipSource, KeyTrack, Rig } from '../../game/animation';
import type { CharacterManifest, ClipRecord } from '../../game/character/manifest';
import type { Glb } from './glb';

/** All clips there are, those of single peoples as well. */
export const clipRecords = (m: CharacterManifest): ClipRecord[] => [
  ...m.clips,
  ...Object.values(m.peopleClips).flatMap((p) => p.clips),
];

export interface ClipFile {
  /** The rig the clips were made on. */
  rig: Rig;
  sources: ClipSource[];
}

export function readClips(glb: Glb, records: readonly ClipRecord[]): ClipFile {
  const { nodes, animations = [] } = glb.json;
  const parent = nodes.map(() => -1);
  nodes.forEach((n, i) => n.children?.forEach((c) => (parent[c] = i)));
  const rig = createRig({
    names: nodes.map((n) => n.name),
    parent,
    restT: nodes.flatMap((n) => n.translation ?? [0, 0, 0]),
    restR: nodes.flatMap((n) => n.rotation ?? [0, 0, 0, 1]),
  });
  const facts = new Map(records.map((r) => [r.name, r]));
  const times = new Map<number, Float32Array>();
  const read = (i: number) => {
    let t = times.get(i);
    if (!t) times.set(i, (t = glb.read(i)));
    return t;
  };
  const sources = animations.flatMap((a): ClipSource[] => {
    const fact = facts.get(a.name);
    if (!fact) return [];
    const tracks = a.channels.map((c): KeyTrack => {
      const s = a.samplers[c.sampler];
      return {
        bone: nodes[c.target.node].name,
        path: c.target.path as 'rotation' | 'translation',
        times: read(s.input),
        values: glb.read(s.output),
      };
    });
    return [
      {
        name: a.name,
        loop: fact.loop,
        speed: fact.speed,
        haft: fact.haft,
        mouth: fact.mouth,
        tracks,
      },
    ];
  });
  return { rig, sources };
}

export const clipsOn = (rig: Rig, file: ClipFile): AnimClip[] =>
  file.sources.map((s) => buildClip(rig, s, { from: file.rig }));

export const clipBytes = (c: AnimClip): number =>
  c.rotations.byteLength + c.rootT.byteLength + c.pelvisT.byteLength + 2 * c.frames;
