/**
 * The proving ground's wolf as it is committed (`assets/models/wolf.<digest>.glbz`): that it is
 * what `tools/models/wolf.ts` makes of the pack's model, that the page's loader reads it, and that
 * it moves as the source does.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { AnimationMixer, Vector3 } from 'three/webgpu';
import type { Bone, Object3D, SkinnedMesh } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GltfWolf,
  LENGTH,
  loadWolfModel,
  WOLF_CLIPS,
  WOLF_MODEL_PATH,
} from '../src/app/proving/gltfWolf';
import type { WolfCue, WolfPose } from '../src/app/proving/wolfView';
import { digestOf } from '../tools/characters/files';
import {
  packWolf,
  readGlb,
  WOLF_ASSETS,
  WOLF_KEPT,
  WOLF_SOURCE,
  WOLF_SOURCE_SHA256,
} from '../tools/models/wolf';

const source = Uint8Array.from(readFileSync(WOLF_SOURCE));
const packed = Uint8Array.from(readFileSync(join(WOLF_ASSETS, basename(WOLF_MODEL_PATH))));
const glb = Uint8Array.from(gunzipSync(packed));

/** The page's fetch, answered with `file`. */
const serve = (file: Uint8Array) =>
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(Uint8Array.from(file))));
afterEach(() => vi.unstubAllGlobals());

describe('the wolf model: the file', () => {
  it('is the only one in its folder, named by its content', () => {
    expect(readdirSync(WOLF_ASSETS)).toEqual([basename(WOLF_MODEL_PATH)]);
    expect(WOLF_MODEL_PATH).toBe(`models/wolf.${digestOf(glb)}.glbz`);
  });

  it('is told by its name, with its source, where the assets are listed', () => {
    for (const list of ['THIRD_PARTY.md', 'apps/nornir/assets/PROVENANCE.md']) {
      const text = readFileSync(join(import.meta.dirname, '../../..', list), 'utf8');
      expect(text, list).toContain(WOLF_MODEL_PATH);
      expect(text, list).toContain('tools/models/source/wolf.glb');
    }
    expect(readFileSync(join(WOLF_ASSETS, '../PROVENANCE.md'), 'utf8')).toContain(
      WOLF_SOURCE_SHA256,
    );
  });

  it('is packed the same on every system, and small', () => {
    expect([packed[0], packed[1], packed[9]]).toEqual([0x1f, 0x8b, 255]);
    expect(packed.length).toBeLessThanOrEqual(160_000);
    expect(glb.length).toBeLessThanOrEqual(450_000);
  });

  it('is what the tool makes of the source', () => {
    expect(createHash('sha256').update(source).digest('hex')).toBe(WOLF_SOURCE_SHA256);
    const again = packWolf(source);
    expect(again.length).toBe(glb.length);
    expect(Buffer.compare(again, glb)).toBe(0);
  });
});

describe('the wolf model: what it holds', () => {
  const from = readGlb(source).json;
  const { json } = readGlb(glb);

  it('is plain glTF with the mesh, the skin and the materials of the source', () => {
    const loose = json as unknown as Record<string, unknown>;
    expect(loose.extensionsUsed).toBeUndefined();
    expect(loose.extensionsRequired).toBeUndefined();
    expect(json.meshes).toHaveLength(1);
    expect(json.meshes[0].primitives).toHaveLength(4);
    const indices = json.meshes[0].primitives.map((p) => json.accessors[p.indices].count);
    expect(indices.reduce((a, b) => a + b, 0) / 3).toBe(1962);
    expect(json.skins[0].joints).toEqual(from.skins[0].joints);
    expect(json.skins[0].joints).toHaveLength(51);
    expect(json.nodes).toEqual(from.nodes);
    expect(json.materials).toEqual(from.materials);
    expect((json.materials as { name: string }[]).map((m) => m.name)).toEqual([
      'Main',
      'Nose',
      'Main_Light',
      'Eyes_Black',
    ]);
  });

  it('holds the clips the game plays, their rotations as 16 bits and no scale', () => {
    expect(json.animations.map((a) => a.name)).toEqual([...WOLF_CLIPS]);
    expect(WOLF_KEPT).toEqual([...WOLF_CLIPS]);
    for (const a of json.animations)
      for (const c of a.channels) {
        expect(c.target.path).not.toBe('scale');
        const out = json.accessors[a.samplers[c.sampler].output];
        if (c.target.path === 'rotation')
          expect([out.componentType, out.normalized]).toEqual([5122, true]);
      }
  });
});

describe('the wolf model: the loader', () => {
  /** Seconds, as the pack made them. */
  const DURATIONS: Record<(typeof WOLF_CLIPS)[number], number> = {
    Attack: 1.3333,
    Death: 1.0667,
    Eating: 2.5333,
    Gallop: 0.5667,
    Idle: 3.3333,
    Idle_2: 3.3333,
    Idle_2_HeadLow: 4,
    Idle_HitReact1: 0.6667,
    Idle_HitReact2: 0.6667,
    Walk: 1.0667,
  };

  it('reads the packed file as it read the source', async () => {
    serve(source);
    const before = await loadWolfModel('wolf');
    serve(packed);
    const model = await loadWolfModel('wolf');
    expect(model.bytes).toBe(packed.length);
    expect(model.triangles).toBe(4 * 1962);
    expect(before.triangles).toBe(4 * 1962);
    expect(Math.abs(model.scale - before.scale)).toBeLessThan(1e-9);
    expect(model.scale).toBeCloseTo(0.36023, 5);
    expect(model.clips.map((c) => c.name)).toEqual([...WOLF_CLIPS]);
    for (const clip of model.clips) {
      const was = before.clips.find((c) => c.name === clip.name)!;
      expect(clip.duration, clip.name).toBe(was.duration);
      expect(clip.duration, clip.name).toBeCloseTo(DURATIONS[clip.name as keyof typeof DURATIONS]);
    }
  });

  it('plays on a figure as the source does, through the fades between clips', async () => {
    serve(source);
    const was = new GltfWolf(await loadWolfModel('wolf'));
    serve(packed);
    const wolf = new GltfWolf(await loadWolfModel('wolf'));
    const bones = (w: GltfWolf): Bone[] => {
      let all: Bone[] = [];
      w.root.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) all = (o as SkinnedMesh).skeleton.bones;
      });
      return all.filter((b) => !b.name.startsWith('PoleTarget'));
    };
    const [bonesWas, bonesNow] = [bones(was), bones(wolf)];
    expect(bonesNow).toHaveLength(47);
    expect(bonesNow.map((b) => b.name)).toEqual(bonesWas.map((b) => b.name));

    const [a, b] = [new Vector3(), new Vector3()];
    let worst = 0;
    let where = '';
    let clock = 0;
    const run = (p: WolfPose, seconds: number) => {
      for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
        clock += 1 / 60;
        for (const w of [was, wolf]) {
          w.update(p, 1 / 60);
          w.root.updateMatrixWorld(true);
        }
        bonesNow.forEach((bone, i) => {
          const away = a
            .setFromMatrixPosition(bone.matrixWorld)
            .distanceTo(b.setFromMatrixPosition(bonesWas[i].matrixWorld));
          if (away > worst) {
            worst = away;
            where = `${bone.name} at ${clock.toFixed(3)} s`;
          }
        });
      }
    };
    const cue = (c: WolfCue) => [was, wolf].forEach((w) => w.cue(c));
    const pose: WolfPose = { state: 'rest', activity: 'sit', speed: 0, walked: 0, slowed: false };
    // Every base clip, each begun while the last still fades.
    run(pose, 0.4);
    run({ ...pose, activity: 'sniff' }, 0.1);
    run({ ...pose, activity: 'roam' }, 0.4);
    run({ ...pose, activity: 'roam', speed: 1.2 }, 0.4);
    run({ ...pose, state: 'chase', speed: 6 }, 0.4);
    // A bite begun out of the gallop, a hit in it, and two hits standing.
    cue({ type: 'windup', duration: 0.6 });
    run({ ...pose, state: 'held' }, 0.3);
    cue({ type: 'hit' });
    run({ ...pose, state: 'held' }, 0.9);
    cue({ type: 'hit' });
    run({ ...pose, state: 'held' }, 0.3);
    cue({ type: 'windup', duration: 0.4 });
    run({ ...pose, state: 'flee' }, 0.2);
    run({ ...pose, state: 'flee', speed: 5 }, 0.8);
    run({ ...pose, state: 'held' }, 0.5);
    cue({ type: 'hit' });
    run({ ...pose, state: 'held' }, 0.4);
    cue({ type: 'death' });
    expect(wolf.done).toBe(false);
    run({ ...pose, state: 'dead' }, 2);
    // Meters: the figures are scaled to the wolf's length.
    expect(worst, where).toBeLessThan(0.2e-3);
    console.log(
      `the wolf: at most ${(worst * 1e3).toFixed(4)} mm from the source's figure (${where})`,
    );
    run({ ...pose, state: 'dead' }, 1.5);
    expect(wolf.done).toBe(true);
    was.dispose();
    wolf.dispose();
  });

  it('refuses a file that is not there', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    await expect(loadWolfModel('wolf')).rejects.toThrow('404');
  });
});

describe('the wolf model: its motion', () => {
  const buffer = (file: Uint8Array) =>
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

  /** The bones that move a vertex, and those above them, by name. */
  function weighted(scene: Object3D): Map<string, Bone> {
    const out = new Map<string, Bone>();
    scene.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const index = mesh.geometry.getAttribute('skinIndex');
      const weight = mesh.geometry.getAttribute('skinWeight');
      for (let i = 0; i < index.count; i++)
        for (let k = 0; k < 4; k++)
          if (weight.getComponent(i, k) > 0) {
            let bone: Object3D | null = mesh.skeleton.bones[index.getComponent(i, k)];
            for (; bone && (bone as Bone).isBone && !out.has(bone.name); bone = bone.parent)
              out.set(bone.name, bone as Bone);
          }
    });
    return out;
  }

  it('is the source’s within a fifth of a millimeter, clip by clip', async () => {
    const a = await new GLTFLoader().parseAsync(buffer(source), '');
    const b = await new GLTFLoader().parseAsync(buffer(glb), '');
    const bonesA = weighted(a.scene);
    const bonesB = weighted(b.scene);
    expect(bonesA.size).toBe(47);
    expect([...bonesB.keys()].sort()).toEqual([...bonesA.keys()].sort());
    serve(packed);
    const { scale } = await loadWolfModel('wolf');

    // A bone's origin and a point along it: where it is, and how it is turned.
    const along = new Vector3(0, 0.3, 0);
    const [pa, pb, qa, qb] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    let worst = 0;
    let where = '';
    for (const name of WOLF_CLIPS) {
      const clipA = a.animations.find((c) => c.name === name)!;
      const clipB = b.animations.find((c) => c.name === name)!;
      const mixA = new AnimationMixer(a.scene);
      const mixB = new AnimationMixer(b.scene);
      mixA.clipAction(clipA).play();
      mixB.clipAction(clipB).play();
      for (let t = 0; t < clipA.duration; t += 1 / 60) {
        mixA.setTime(t);
        mixB.setTime(t);
        a.scene.updateMatrixWorld(true);
        b.scene.updateMatrixWorld(true);
        for (const [bone, boneA] of bonesA) {
          const boneB = bonesB.get(bone)!;
          pa.setFromMatrixPosition(boneA.matrixWorld);
          pb.setFromMatrixPosition(boneB.matrixWorld);
          qa.copy(along).applyMatrix4(boneA.matrixWorld);
          qb.copy(along).applyMatrix4(boneB.matrixWorld);
          const away = Math.max(pa.distanceTo(pb), qa.distanceTo(qb)) * scale;
          if (away > worst) {
            worst = away;
            where = `${name} ${bone} at ${t.toFixed(3)} s`;
          }
        }
      }
      mixA.stopAllAction();
      mixB.stopAllAction();
      mixA.uncacheRoot(a.scene);
      mixB.uncacheRoot(b.scene);
    }
    expect(LENGTH).toBe(1.9);
    expect(worst, where).toBeLessThan(0.2e-3);
    console.log(`the wolf: at most ${(worst * 1e3).toFixed(4)} mm from the source (${where})`);
  });
});
