/**
 * Whether the character files fit together (P-051): every skeleton in them against both rigs,
 * the weights, and the sizes. It reads the files themselves, not what the game makes of them.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { CharacterManifest } from '../../src/game/character/manifest';
import type { BodyFrame } from '../../src/game/character/peoples';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { Glb } from '../../src/app/character/glb';
import { CHARACTER_FILES } from './checksLoad';
import { readPacked } from './files';

export interface FileProblem {
  file: string;
  what: string;
}

/** A bone may stand this far from the rig's (m, and as the sine of half a turn). */
const PLACE = 1e-4;
const TURN = 1e-3;

export async function readManifest(): Promise<CharacterManifest> {
  return JSON.parse(await readFile(join(CHARACTER_FILES, 'manifest.json'), 'utf8')) as never;
}

const open = async (file: string): Promise<Glb> =>
  Glb.open(readPacked(join(CHARACTER_FILES, file)).buffer as ArrayBuffer);

/** The node order, parents and bind pose of a file's skeleton against the manifest's rig. */
export function compareRig(
  nodes: Glb['json']['nodes'],
  rig: CharacterManifest['rigs'][BodyFrame],
  own: readonly string[] = nodes.map((n) => n.name),
): string[] {
  const out: string[] = [];
  const byName = new Map(nodes.map((n, i) => [n.name, i]));
  if (own.join() !== rig.names.join()) {
    const at = rig.names.findIndex((n, i) => own[i] !== n);
    out.push(`bone ${at} is ${own[at] ?? 'missing'}, the rig has ${rig.names[at] ?? 'none'}`);
    return out;
  }
  const parent = new Map<string, string>();
  for (const n of nodes) for (const c of n.children ?? []) parent.set(nodes[c].name, n.name);
  rig.names.forEach((name, i) => {
    const n = nodes[byName.get(name)!];
    const up = rig.parent[i] < 0 ? undefined : rig.names[rig.parent[i]];
    const has = parent.get(name);
    // The root may hang under a node that is no bone.
    if (up ? has !== up : has !== undefined && rig.names.includes(has))
      out.push(`${name} hangs under ${has ?? 'nothing'}, not ${up ?? 'nothing'}`);
    const t = n.translation ?? [0, 0, 0];
    const far = Math.hypot(...[0, 1, 2].map((k) => t[k] - rig.restT[i * 3 + k]));
    if (far > PLACE) out.push(`${name} rests ${(far * 1000).toFixed(1)} mm off`);
    const r = n.rotation ?? [0, 0, 0, 1];
    const own = [0, 1, 2, 3].map((k) => rig.restR[i * 4 + k]);
    const dot = r.reduce((s, v, k) => s + v * own[k], 0) / (Math.hypot(...r) * Math.hypot(...own));
    if (1 - Math.abs(dot) > TURN * TURN) out.push(`${name} rests turned`);
  });
  return out;
}

/** The weights of a mesh: whole, at most four, on bones there are. */
export function weightProblems(
  joints: ArrayLike<number>,
  weights: ArrayLike<number>,
  bones: number,
): string[] {
  let [worst, unknown, negative] = [0, 0, 0];
  for (let i = 0; i < weights.length; i += 4) {
    let sum = 0;
    for (let k = i; k < i + 4; k++) {
      sum += weights[k];
      if (weights[k] < 0) negative++;
      if (weights[k] > 0 && joints[k] >= bones) unknown++;
    }
    worst = Math.max(worst, Math.abs(sum - 1));
  }
  const out: string[] = [];
  // Bytes: each of four may be half a step off.
  if (worst > 2.01 / 255) out.push(`weights sum to ${(1 + worst).toFixed(3)}`);
  if (unknown) out.push(`${unknown} weights on bones the rig lacks`);
  if (negative) out.push(`${negative} weights below zero`);
  return out;
}

export interface SkeletonCheck {
  problems: FileProblem[];
  /** What was looked at, in words. */
  read: string[];
}

/** (a) Every GLB and clip against both rigs. */
export async function checkSkeletons(): Promise<SkeletonCheck> {
  const m = await readManifest();
  const problems: FileProblem[] = [];
  const read: string[] = [];
  const add = (file: string, list: readonly string[]) =>
    problems.push(...list.map((what) => ({ file, what })));
  const [a, b] = BODY_FRAMES.map((f) => m.rigs[f]);
  if (
    a.names.join() !== b.names.join() ||
    Array.from(a.parent).join() !== Array.from(b.parent).join()
  )
    add('manifest.json', ['the two rigs differ in their bones']);
  const skinned = new Map(m.skinned.map((s) => [s.file, s.frame]));
  let meshes = 0;
  for (const [id, frame] of skinned) {
    const file = m.files[id];
    const glb = await open(file);
    const json = glb.json as typeof glb.json & { skins?: { joints: number[] }[] };
    const rig = m.rigs[frame];
    const skins = json.skins ?? [];
    if (skins.length === 0) add(file, ['no skin']);
    skins.forEach((s, i) =>
      add(
        `${file} skin ${i}`,
        compareRig(
          json.nodes,
          rig,
          s.joints.map((j) => json.nodes[j].name),
        ),
      ),
    );
    for (const n of json.nodes) {
      if (n.mesh === undefined) continue;
      const at = json.meshes![n.mesh].primitives[0].attributes;
      meshes++;
      if (at.JOINTS_0 === undefined || at.WEIGHTS_0 === undefined) {
        add(`${file} ${n.name}`, ['no weights']);
        continue;
      }
      if (at.JOINTS_1 !== undefined) add(`${file} ${n.name}`, ['more than four weights a vertex']);
      add(
        `${file} ${n.name}`,
        weightProblems(
          glb.read(at.JOINTS_0).map(Math.round),
          glb.read(at.WEIGHTS_0),
          rig.names.length,
        ),
      );
    }
    const missing = m.skinned
      .filter((s) => s.file === id && !json.nodes.some((n) => n.name === s.id))
      .map((s) => `the manifest's ${s.id} is not in it`);
    add(file, missing);
  }
  read.push(`${skinned.size} files of skinned meshes: ${meshes} meshes`);
  const files = new Set(m.clips.map((c) => c.file));
  let count = 0;
  for (const id of files) {
    const file = m.files[id];
    const { nodes, animations = [] } = (await open(file)).json;
    count += animations.length;
    if (nodes.map((n) => n.name).join() !== a.names.join())
      add(file, ['its bones are not the rig’s']);
    for (const c of animations) {
      const bad = c.channels.filter((ch) => !a.names.includes(nodes[ch.target.node]?.name));
      if (bad.length) add(`${file} ${c.name}`, [`${bad.length} tracks on unknown bones`]);
      const moved = c.channels
        .filter((ch) => ch.target.path === 'translation')
        .map((ch) => nodes[ch.target.node].name)
        .filter((n) => !/^(root|pelvis)$/i.test(n));
      if (moved.length) add(`${file} ${c.name}`, [`moves the joints ${moved.join(', ')}`]);
      if (c.channels.some((ch) => ch.target.path === 'scale'))
        add(`${file} ${c.name}`, ['scales bones']);
    }
  }
  read.push(`${files.size} files of clips: ${count} clips`);
  return { problems, read };
}

/** (e) The sizes of all files under the game's assets (bytes). */
export async function assetSizes(): Promise<{
  all: number;
  characters: number;
  files: [string, number][];
}> {
  const root = join(CHARACTER_FILES, '..');
  const names = await readdir(root, { recursive: true, withFileTypes: true });
  const files: [string, number][] = [];
  for (const n of names) {
    if (!n.isFile()) continue;
    const path = join(n.parentPath, n.name);
    files.push([relative(root, path), (await stat(path)).size]);
  }
  files.sort((x, y) => y[1] - x[1]);
  const sum = (l: [string, number][]) => l.reduce((s, f) => s + f[1], 0);
  return {
    all: sum(files),
    characters: sum(files.filter(([f]) => f.startsWith('characters'))),
    files,
  };
}
