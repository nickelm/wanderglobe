/**
 * Puts the manifest together (P-051, section 7) from what each step of the import left in
 * `tools/out/characters/`, and writes `assets/characters/manifest.json`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MANIFEST_VERSION } from '../../src/game/character/manifest';
import type {
  CharacterManifest,
  ClipRecord,
  RigidMesh,
  SkinnedMesh,
  SocketFrame,
  TextureSet,
} from '../../src/game/character/manifest';
import type { ClipTable } from '../../src/game/animation';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import { DYE_CHANNELS } from '../../src/game/items';
import type { DyeChannel, Part } from '../../src/game/items';
import { channelsOfGarment, readGarments } from './garmentSpec';
import { keptRigs } from './rig';
import { meshesOf, readSkinnedGlb } from './skinGlb';
import { triangleCount } from './skinMesh';
import type { MeshData } from './skinMesh';
import { SIZE } from './texturesAtlas';
import { readBytes } from './texturesBake';
import { writeJson } from './writeJson';

const ASSETS = join(import.meta.dirname, '../../assets/characters');
const OUT = join(import.meta.dirname, '../out/characters');

const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

/** The dye channels a mesh shows, by the area each has in its texture's mask: over 1 percent. */
function shownChannels(m: MeshData, mask: Uint8Array): Set<DyeChannel> {
  const area = [0, 0, 0, 0];
  for (let t = 0; t < triangleCount(m); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => m.index[t * 3 + k]);
    const e = [b, c].map((v) =>
      [0, 1, 2].map((k) => m.position[v * 3 + k] - m.position[a * 3 + k]),
    );
    const size = Math.hypot(
      e[0][1] * e[1][2] - e[0][2] * e[1][1],
      e[0][2] * e[1][0] - e[0][0] * e[1][2],
      e[0][0] * e[1][1] - e[0][1] * e[1][0],
    );
    const at = [0, 1].map((k) => (m.uv[a * 2 + k] + m.uv[b * 2 + k] + m.uv[c * 2 + k]) / 3);
    const [x, y] = at.map((v) => Math.min(SIZE - 1, Math.floor((v - Math.floor(v)) * SIZE)));
    const [g, h] = [1, 2].map((k) => mask[(y * SIZE + x) * 3 + k] / 255);
    [1 - Math.max(g, h), Math.max(g - h, 0), Math.max(h - g, 0), Math.min(g, h)].forEach(
      (w, k) => (area[k] += w * size),
    );
  }
  const whole = area.reduce((s, v) => s + v, 0);
  return new Set(DYE_CHANNELS.filter((_, k) => area[k] > 0.01 * whole));
}

export async function writeManifest(): Promise<CharacterManifest> {
  const skinned = read<{
    skinned: SkinnedMesh[];
    parts: Omit<Part, 'channels'>[];
    textures: TextureSet[];
  }>(join(OUT, 'skinned.json'));
  const rigid = read<{
    rigid: RigidMesh[];
    parts: Part[];
    sockets: Record<BodyFrame, Record<string, SocketFrame>>;
    textures: TextureSet[];
  }>(join(OUT, 'rigid.json'));
  const textures = [
    ...read<TextureSet[]>(join(OUT, 'textures.json')),
    ...skinned.textures,
    ...rigid.textures,
  ];
  const clips = read<{ clips: ClipRecord[]; clipTable: ClipTable }>(
    join(import.meta.dirname, 'clipsRecords.json'),
  );
  const files = {
    skinned: { masculine: 'masculine.glb', feminine: 'feminine.glb' },
    rigid: 'rigid.glb',
    clips: 'clips.glb',
  };

  const shown = new Map<string, Set<DyeChannel>>();
  const own = new Map(readGarments().specs.map((g) => [g.id, channelsOfGarment(g)]));
  for (const frame of BODY_FRAMES) {
    const meshes = meshesOf(await readSkinnedGlb(join(ASSETS, files.skinned[frame])));
    for (const r of skinned.skinned.filter((s) => s.frame === frame && s.kind === 'gear')) {
      const set = textures.find((t) => t.id === r.texture);
      if (!set) throw new Error(`manifest: ${r.id} wants the texture set ${r.texture}`);
      const found =
        own.get(r.part) ??
        shownChannels(meshes.get(r.id)!, await readBytes(join(ASSETS, set.mask)));
      const all = shown.get(r.part) ?? new Set<DyeChannel>();
      for (const c of found) all.add(c);
      shown.set(r.part, all);
    }
  }
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const manifest: CharacterManifest = {
    v: MANIFEST_VERSION,
    files,
    rigs: keptRigs(),
    sockets: rigid.sockets,
    textures: textures.sort(byId),
    skinned: skinned.skinned,
    rigid: rigid.rigid,
    clips: clips.clips,
    clipTable: clips.clipTable,
    parts: [
      ...skinned.parts.map(({ id, slot, types, covers, ...rest }) => ({
        id,
        slot,
        types,
        covers,
        channels: DYE_CHANNELS.filter((c) => shown.get(id)!.has(c)),
        ...rest,
      })),
      ...rigid.parts,
    ].sort(byId),
  };
  await writeJson(join(ASSETS, 'manifest.json'), manifest);
  return manifest;
}
