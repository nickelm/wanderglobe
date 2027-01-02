/**
 * The proving ground's wolf as it is committed (`assets/models/wolf.<digest>.glbz`): that it is
 * what `tools/models/wolf.ts` makes of the pack's model, that the page's loader reads it, and that
 * it moves as the source does.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { AnimationMixer, Matrix4, Vector3 } from 'three/webgpu';
import type { Bone, Object3D, SkinnedMesh } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import { Player } from '../src/app/proving/bakedClips';
import {
  GltfWolf,
  LENGTH,
  loadWolfModel,
  WOLF_CLIPS,
  WOLF_MODEL_PATH,
} from '../src/app/proving/gltfWolf';
import type { WolfPose } from '../src/app/proving/wolfView';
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

  it('poses a figure as the source’s bones do, in every clip', async () => {
    serve(packed);
    const model = await loadWolfModel('wolf');
    const gltf = await new GLTFLoader().parseAsync(
      source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer,
      '',
    );
    const mixer = new AnimationMixer(gltf.scene);
    let skin!: SkinnedMesh;
    gltf.scene.traverse((o) => ((o as SkinnedMesh).isSkinnedMesh ? (skin = o as SkinnedMesh) : 0));
    const { bones, boneInverses } = skin.skeleton;
    const points = skin.geometry.getAttribute('position');
    const joints = skin.geometry.getAttribute('skinIndex');
    const weights = skin.geometry.getAttribute('skinWeight');
    const palette = new Float32Array(model.poses.size);
    const [v, by, m] = [new Vector3(), new Vector3(), new Matrix4()];
    const moved = (i: number, of: (bone: number) => Matrix4, to: Vector3) => {
      to.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = weights.getComponent(i, k);
        v.fromBufferAttribute(points, i);
        if (w) to.addScaledVector(v.applyMatrix4(of(joints.getComponent(i, k))), w);
      }
      return to;
    };
    let worst = 0;
    let where = '';
    for (const name of WOLF_CLIPS) {
      const clip = gltf.animations.find((c) => c.name === name)!;
      const action = mixer.clipAction(clip).reset().play();
      const player = new Player();
      const played = player.play(model.poses.get(name));
      for (let t = 0.007; t < clip.duration - 0.01; t += 0.041) {
        mixer.setTime(t);
        gltf.scene.updateMatrixWorld(true);
        played.at = t;
        player.pose(palette);
        for (let i = 0; i < points.count; i += 7) {
          const a = moved(i, (b) => m.multiplyMatrices(bones[b].matrixWorld, boneInverses[b]), by);
          const b = moved(i, (k) => m.fromArray(palette, 16 * k), new Vector3());
          const off = a.distanceTo(b) * model.scale;
          if (off > worst) [worst, where] = [off, `${name} at ${t.toFixed(2)} s`];
        }
      }
      action.stop();
    }
    console.log(`the wolf: at most ${(worst * 1e3).toFixed(1)} mm off the source (${where})`);
    expect(worst, where).toBeLessThan(0.01);
  });

  it('fades from clip to clip, dies, and is gone', async () => {
    serve(packed);
    const wolf = new GltfWolf(await loadWolfModel('wolf'));
    const mesh = wolf.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    const { palette } = mesh.skeleton as EntitySkeleton;
    const pose: WolfPose = { state: 'rest', activity: 'sit', speed: 0, walked: 0, slowed: false };
    let was = new Float32Array(palette.length);
    let leap = 0;
    const run = (p: WolfPose, seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        wolf.update(p, 1 / 60);
        const first = was.every((x) => x === 0);
        // No corner lies farther than 5 units from the middle: how far a bone's own numbers leap.
        for (let i = 0; i < palette.length && !first; i++)
          leap = Math.max(leap, Math.abs(palette[i]! - was[i]!));
        was = palette.slice();
      }
    };
    run(pose, 0.4);
    run({ ...pose, activity: 'sniff' }, 0.1);
    run({ ...pose, activity: 'roam', speed: 1.2 }, 0.4);
    run({ ...pose, state: 'chase', speed: 6 }, 0.6);
    wolf.cue({ type: 'windup', duration: 0.6 });
    run({ ...pose, state: 'held' }, 0.9);
    wolf.cue({ type: 'hit' });
    run({ ...pose, state: 'held' }, 1.2);
    console.log(`the wolf: a bone's number moves at most ${leap.toFixed(2)} in a frame`);
    expect(leap).toBeLessThan(0.9);
    wolf.cue({ type: 'death' });
    for (let t = 0; t < 2; t += 1 / 60) wolf.update({ ...pose, state: 'dead' }, 1 / 60);
    expect(wolf.done).toBe(false);
    for (let t = 0; t < 1.5; t += 1 / 60) wolf.update({ ...pose, state: 'dead' }, 1 / 60);
    expect(wolf.done).toBe(true);
    wolf.dispose();
  });

  it('is one draw, and far off a quarter of the triangles and no shadow', async () => {
    serve(packed);
    const wolf = new GltfWolf(await loadWolfModel('wolf'));
    const meshes: SkinnedMesh[] = [];
    wolf.root.traverse((o) => ((o as SkinnedMesh).isMesh ? meshes.push(o as SkinnedMesh) : 0));
    expect(meshes).toHaveLength(1);
    const pose: WolfPose = { state: 'rest', activity: 'sit', speed: 0, walked: 0, slowed: false };
    const at = (away: number) => {
      wolf.update({ ...pose, away }, 1 / 60);
      return [wolf.triangles, meshes[0]!.castShadow];
    };
    expect(at(5)).toEqual([4 * 1962, true]);
    expect(at(34)).toEqual([4 * 1962, true]);
    expect(at(36)).toEqual([1962, true]);
    // Back and forth at the edge it does not change each time.
    expect(at(33)).toEqual([1962, true]);
    expect(at(29)).toEqual([4 * 1962, true]);
    expect(at(90)).toEqual([1962, false]);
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
