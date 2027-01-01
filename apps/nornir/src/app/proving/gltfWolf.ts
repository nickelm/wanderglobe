/**
 * Quaternius's animated wolf (WP-2.127, D-709): the CC0 low-poly wolf of the _Ultimate Animated
 * Animals_ pack (`apps/nornir/assets/models/wolf.<digest>.glbz`, listed in `assets/PROVENANCE.md`,
 * D-698), loaded at run time with three's `GLTFLoader` and driven by an `AnimationMixer` from the
 * wolves' rules, through the same `WolfView` as the blocky stand-in.
 *
 * - **The file.** One skinned mesh of 1,962 triangles on 51 joints, four flat materials (`Main`,
 *   `Nose`, `Main_Light`, `Eyes_Black`), no textures; facing +z, 5.48 m from nose to tail in its
 *   own units. It is scaled to `LENGTH` (1.9 m, a grey wolf's nose to tail's tip, about 0.7 m at
 *   the shoulder beside the 1.8 m figure) and turned so its +z is the page's forward (+x).
 *   `tools/models/wolf.ts` packs it from the pack's model: the ten clips below, without the
 *   channels that only repeat the rest pose, gzipped; the loader puts a key at rest in their
 *   place (`holdRest`).
 * - **The shape and the coat** (WP-3.22c). The file is faceted; on loading, `softened.ts` rounds it
 *   (four triangles for one, 7,848, with normals of its own) and `coat.ts` paints its fur.
 * - **The light.** Its materials become Lambert ones of the same colors, lit by the page's sun and
 *   sky (D-826), one set per wolf so a hit's flash and the fade are its own.
 * - **The clips.** Each frame a base clip from the state and the speed, cross-faded: _Walk_ under
 *   `GALLOP_FROM` m/s and _Gallop_ above, each played faster or slower with the speed; standing,
 *   _Idle_2_HeadLow_ for a sitter, _Eating_ for a sniffer (its nose at the ground), _Idle_2_ for a
 *   roamer, _Idle_ for a wolf howling or at bay. Over it, once: _Attack_ for a bite, timed so its
 *   snap lands when the rules' wind-up ends (`ATTACK_SNAP`); _Idle_HitReact1_ and _2_, in turn,
 *   for a hit taken standing; _Death_, held on its last frame, then the fade.
 * - **Another look** (`look`, WP-2.161: the jättevarg). The same file and clips, the figure
 *   scaled by the look's size and its two fur materials (`Main`, `Main_Light`) in the look's
 *   coat; a larger wolf's strides are longer, so its clips keep their pace at speeds higher by
 *   its size, and it breaks into the gallop later (by the root of its size, as longer legs do).
 */
import {
  AnimationMixer,
  Box3,
  Color,
  DoubleSide,
  Group,
  LoopOnce,
  Mesh,
  MeshLambertNodeMaterial,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three/webgpu';
import { materialColor } from 'three/tsl';
import type { AnimationAction, AnimationClip, Material, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { unpacked } from '../character/packed';
import { giveCoat, strands } from './coat';
import { soften } from './softened';
import { FADE, LIE, TOPPLE } from './wolfView';
import type { WolfCue, WolfLook, WolfPose, WolfView } from './wolfView';

/**
 * The file under the site's base (Vite's `publicDir` is `apps/nornir/assets`): a gzipped GLB with
 * a share of its content's digest in its name, as `tools/models/wolf.preview.ts` writes it.
 */
export const WOLF_MODEL_PATH = 'models/wolf.0ec785de64.glbz';
/** The wolf's length from nose to tail's tip (m). */
export const LENGTH = 1.9;
/** The clips the loader expects; a file missing one is refused. */
export const WOLF_CLIPS = [
  'Attack',
  'Death',
  'Eating',
  'Gallop',
  'Idle',
  'Idle_2',
  'Idle_2_HeadLow',
  'Idle_HitReact1',
  'Idle_HitReact2',
  'Walk',
] as const;
type ClipName = (typeof WOLF_CLIPS)[number];

/** The speeds (m/s) at which _Walk_ and _Gallop_ play at their own pace, at `LENGTH`. */
const WALK_SPEED = 1.5;
const GALLOP_SPEED = 7;
const GALLOP_FROM = 3.8;
/** Seconds into _Attack_ at which its jaws close. */
const ATTACK_SNAP = 0.55;

/** The loaded wolf: its scene to clone, its clips, and the scale that gives it `LENGTH`. */
export interface WolfModel {
  scene: Object3D;
  clips: AnimationClip[];
  scale: number;
  triangles: number;
  /** Seconds into its attack at which it strikes. */
  snap: number;
  /** The file's size as fetched (bytes) and the time it took to fetch, unpack and parse (ms). */
  bytes: number;
  loadMs: number;
}

/** What another animal of the pack has of its own. */
export interface AnimalFile {
  /** Nose to tail (m), at the size its look gives it. */
  length: number;
  /** Seconds into its attack at which it strikes. */
  snap: number;
}

/** What the pack calls a hoofed animal's clips, where the wolf's are called otherwise. */
const HOOFED: Readonly<Record<string, ClipName>> = {
  Attack_Headbutt: 'Attack',
  Idle_Headlow: 'Idle_2_HeadLow',
};

/** Fetches and parses the wolf, or another animal of its pack; throws if a clip is missing. */
export async function loadWolfModel(
  url: string,
  { length, snap }: AnimalFile = { length: LENGTH, snap: ATTACK_SNAP },
): Promise<WolfModel> {
  const t0 = performance.now();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The wolf model did not load: ${res.status} ${url}`);
  const packed = await res.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(await unpacked(packed), '');
  for (const c of gltf.animations) c.name = HOOFED[c.name] ?? c.name;
  const names = new Set(gltf.animations.map((c) => c.name));
  const missing = WOLF_CLIPS.filter((c) => !names.has(c));
  if (missing.length) throw new Error(`The wolf model lacks the clips ${missing.join(', ')}`);
  const scene = gltf.scene;
  holdRest(scene, gltf.animations);
  scene.updateMatrixWorld(true);
  const size = new Box3().setFromObject(scene).getSize(new Vector3());
  const scale = length / Math.max(size.z, 1e-3);
  soften(scene);
  giveCoat(scene, scale);
  let triangles = 0;
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      const g = o.geometry;
      triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
  });
  return {
    scene,
    clips: gltf.animations,
    scale,
    snap,
    triangles,
    bytes: packed.byteLength,
    loadMs: performance.now() - t0,
  };
}

/**
 * Gives each clip a track for every bone that another clip moves: one key at the rest pose, where
 * the packed file left the channel out. The mixer weighs a bone's value by the clips that have a
 * track for it, so while the fades of three clips overlap a bone without one would lag behind the
 * rest of the figure (up to 8 cm, measured); with these it blends as it did with the pack's file.
 */
function holdRest(scene: Object3D, clips: readonly AnimationClip[]): void {
  const moved = new Set(clips.flatMap((c) => c.tracks.map((t) => t.name)));
  for (const clip of clips) {
    const has = new Set(clip.tracks.map((t) => t.name));
    for (const name of moved) {
      if (has.has(name)) continue;
      const dot = name.lastIndexOf('.');
      const bone = scene.getObjectByName(name.slice(0, dot));
      const what = name.slice(dot + 1);
      if (!bone || (what !== 'quaternion' && what !== 'position'))
        throw new Error(`The wolf model has a track ${name} that no rest pose answers`);
      // At the clip's start, so the clip is as long as it was.
      clip.tracks.push(
        what === 'quaternion'
          ? new QuaternionKeyframeTrack(name, [0], bone.quaternion.toArray())
          : new VectorKeyframeTrack(name, [0], bone.position.toArray()),
      );
    }
  }
}

export class GltfWolf implements WolfView {
  readonly root = new Group();
  readonly triangles: number;
  private readonly topple = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<ClipName, AnimationAction>();
  private readonly materials: MeshLambertNodeMaterial[] = [];
  private readonly figure: Object3D;
  /** The scale that gives the figure a varg's length, and its size against a varg's. */
  private readonly unit: number;
  private readonly snap: number;
  private size = 1;
  private base: AnimationAction | null = null;
  private baseName: ClipName | null = null;
  private once: AnimationAction | null = null;
  private onceEnds = 0;
  private hits = 0;
  private clock = 0;
  private flash = 0;
  private diedAt: number | null = null;
  private faded = false;
  private lastSpeed = 0;

  constructor(model: WolfModel) {
    const figure = cloneSkinned(model.scene);
    this.figure = figure;
    this.unit = model.scale;
    this.snap = model.snap;
    figure.scale.setScalar(model.scale);
    // Its +z is the page's forward, +x.
    figure.rotation.y = Math.PI / 2;
    figure.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const lit = (m: Material) => {
        const color = (m as unknown as { color?: Color }).color ?? new Color(0x777777);
        const n = new MeshLambertNodeMaterial({
          color: color.clone(),
          vertexColors: true,
          side: DoubleSide,
        });
        n.colorNode = materialColor.mul(strands());
        n.userData.strands = true;
        // The file's name for it: a look's coat goes by it.
        n.name = m.name;
        this.materials.push(n);
        return n;
      };
      o.material = Array.isArray(o.material) ? o.material.map(lit) : lit(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
      // A skinned mesh's bounds are its bind pose's: never cull it on them.
      o.frustumCulled = false;
    });
    this.topple.add(figure);
    this.root.add(this.topple);
    this.mixer = new AnimationMixer(figure);
    for (const clip of model.clips)
      if ((WOLF_CLIPS as readonly string[]).includes(clip.name))
        this.actions.set(clip.name as ClipName, this.mixer.clipAction(clip));
    this.triangles = model.triangles;
  }

  get done(): boolean {
    return this.faded;
  }

  look(l: WolfLook): void {
    this.size = l.size;
    this.figure.scale.setScalar(this.unit * l.size);
    if (!l.coat) return;
    for (const m of this.materials) {
      if (m.name === 'Main') m.color.setHex(l.coat.main);
      else if (m.name === 'Main_Light') m.color.setHex(l.coat.light);
    }
  }

  cue(c: WolfCue): void {
    switch (c.type) {
      case 'windup': {
        // The bite: _Attack_ timed so its snap lands at the wind-up's end.
        this.playOnce('Attack', this.snap / Math.max(0.1, c.duration));
        break;
      }
      case 'hit':
        this.flash = 1;
        if (this.lastSpeed < 1.5 && !this.once)
          this.playOnce(this.hits++ % 2 === 0 ? 'Idle_HitReact1' : 'Idle_HitReact2', 1);
        break;
      case 'death':
        if (this.diedAt !== null) break;
        this.diedAt = this.clock;
        this.mixer.stopAllAction();
        this.base = this.once = null;
        {
          const a = this.actions.get('Death')!;
          a.reset();
          a.setLoop(LoopOnce, 1);
          a.clampWhenFinished = true;
          a.play();
        }
        break;
      case 'bite':
      case 'howl':
      case 'flee':
        break;
    }
  }

  update(pose: WolfPose, dt: number): void {
    this.clock += dt;
    this.lastSpeed = pose.speed;
    if (this.diedAt === null) {
      const { name, scale } = this.baseFor(pose);
      if (name !== this.baseName) {
        const next = this.actions.get(name)!;
        next.reset();
        if (this.once) next.setEffectiveWeight(0);
        else next.fadeIn(0.25);
        next.play();
        this.base?.fadeOut(0.25);
        this.base = next;
        this.baseName = name;
      }
      this.base!.timeScale = scale;
      if (this.once && this.clock >= this.onceEnds) {
        this.once.fadeOut(0.15);
        this.once = null;
        // A faded-out action is disabled: start the base afresh.
        this.base!.reset();
        this.base!.fadeIn(0.15);
        this.base!.play();
      }
    }
    this.mixer.update(dt);

    this.flash = Math.max(0, this.flash - dt / 0.18);
    for (const m of this.materials) m.emissive.setScalar(0.5 * this.flash);
    if (this.diedAt !== null) {
      const t = this.clock - this.diedAt;
      const fade = Math.max(0, (t - TOPPLE - LIE) / FADE);
      if (fade > 0)
        for (const m of this.materials) {
          if (!m.transparent) {
            m.transparent = true;
            m.depthWrite = false;
            m.needsUpdate = true;
          }
          m.opacity = Math.max(0, 1 - fade);
        }
      if (fade >= 1) {
        this.faded = true;
        this.root.visible = false;
      }
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }

  /** The base clip for the pose, and how fast it plays. */
  private baseFor(pose: WolfPose): { name: ClipName; scale: number } {
    const gait = gaitFor(pose.speed, this.size);
    if (gait) return gait;
    if (pose.state === 'rest') {
      if (pose.activity === 'sit') return { name: 'Idle_2_HeadLow', scale: 1 };
      if (pose.activity === 'sniff') return { name: 'Eating', scale: 1 };
      return { name: 'Idle_2', scale: 1 };
    }
    if (pose.state === 'flee') return { name: 'Idle_2_HeadLow', scale: 1 };
    return { name: 'Idle', scale: 1 };
  }

  /** Plays `name` once over the base, which fades back when it ends. */
  private playOnce(name: ClipName, timeScale: number): void {
    const a = this.actions.get(name)!;
    if (this.once && this.once !== a) this.once.fadeOut(0.08);
    a.reset();
    a.setLoop(LoopOnce, 1);
    a.clampWhenFinished = false;
    a.timeScale = timeScale;
    a.fadeIn(0.08);
    a.play();
    this.base?.fadeOut(0.08);
    this.once = a;
    this.onceEnds = this.clock + a.getClip().duration / Math.max(0.05, timeScale) - 0.12;
  }
}

/**
 * The moving clip for a wolf `size` times a varg at `speed` m/s, and how fast it plays; null
 * when it stands. A larger wolf covers more ground a stride, so its clips keep their pace at
 * speeds higher by its size, and it gallops from a speed higher by the root of its size.
 */
export function gaitFor(
  speed: number,
  size: number,
): { name: 'Walk' | 'Gallop'; scale: number } | null {
  if (speed > GALLOP_FROM * Math.sqrt(size))
    return { name: 'Gallop', scale: clamp(speed / (GALLOP_SPEED * size), 0.7, 1.6) };
  if (speed > 0.25) return { name: 'Walk', scale: clamp(speed / (WALK_SPEED * size), 0.5, 2.2) };
  return null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
