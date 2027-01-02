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
 *   (four triangles for one, 7,848, with normals of its own) and `coat.ts` paints its fur. Its parts
 *   are laid into one mesh (`animalBody.ts`), so that an animal is one draw.
 * - **The light.** One Lambert material, its parts' colors in the mesh, lit by the page's sun and
 *   sky (D-826), one per wolf so a hit's flash and the fade are its own.
 * - **The poses** are worked out once to a clip (`bakedClips.ts`) and written to the engine's
 *   `EntitySkeleton`: a figure has no bones and no mixer.
 * - **Far off** (`AFAR`, WP-3.42) it is drawn with the file's own triangles, a quarter as many, poses
 *   itself less often, and casts no shadow. Out of sight it is not drawn, and hardly poses itself.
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
  Box3,
  DoubleSide,
  Group,
  MeshLambertNodeMaterial,
  QuaternionKeyframeTrack,
  SkinnedMesh,
  Sphere,
  Vector3,
  VectorKeyframeTrack,
} from 'three/webgpu';
import { materialColor } from 'three/tsl';
import type { AnimationClip, BufferGeometry, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { castShadows, EntitySkeleton } from '@nickelm/wanderglobe/render';
import { unpacked } from '../character/packed';
import { AnimalBody, bonesOf } from './animalBody';
import { BakedClips, Player } from './bakedClips';
import type { Played } from './bakedClips';
import { strands } from './coat';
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

/** What an animal is spared with its distance from the eye (m), and out of sight. */
export const AFAR = {
  /** Beyond this the coarse body, and a little nearer the round one again. */
  coarse: 35,
  back: 30,
  /** Its shadow, a few pixels long there. */
  shadow: 60,
  /** It poses itself at every frame to here, at every second to there, at every fourth beyond. */
  every: 25,
  second: 70,
  /** And this often (s) while nobody sees it. */
  unseen: 0.25,
} as const;

/** The loaded wolf: its body, its clips, and the scale that gives it `LENGTH`. */
export interface WolfModel {
  body: AnimalBody;
  clips: AnimationClip[];
  poses: BakedClips;
  bones: number;
  scale: number;
  /** What it fills at rest, in the file's units. */
  box: Box3;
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
  const box = new Box3().setFromObject(scene);
  const size = box.getSize(new Vector3());
  const scale = length / Math.max(size.z, 1e-3);
  const rig = bonesOf(scene);
  const body = await AnimalBody.of(scene, scale);
  return {
    body,
    clips: gltf.animations,
    poses: new BakedClips(scene, rig, gltf.animations),
    bones: rig.bones.length,
    scale,
    box,
    snap,
    triangles: body.triangles.near,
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

let born = 0;

export class GltfWolf implements WolfView {
  readonly root = new Group();
  private readonly mesh: SkinnedMesh;
  private readonly skeleton: EntitySkeleton;
  private readonly player = new Player();
  private readonly material: MeshLambertNodeMaterial;
  private readonly figure = new Group();
  private bodies: { near: BufferGeometry; far: BufferGeometry };
  private size = 1;
  private base: Played | null = null;
  private baseName: ClipName | null = null;
  /** Until when a clip that plays once has the figure. */
  private onceEnds: number | null = null;
  private hits = 0;
  private clock = 0;
  /** Counts from another number in each, so that those far off do not all pose in one frame. */
  private frames = born++;
  private posed = false;
  /** What it has yet to catch up with, and when it was last drawn: since ever, until the first time. */
  private behind = 0;
  private drawnAt = Infinity;
  private flash = 0;
  private diedAt: number | null = null;
  private faded = false;
  private lastSpeed = 0;

  constructor(private readonly model: WolfModel) {
    const { figure, root } = this;
    figure.scale.setScalar(model.scale);
    // Its +z is the page's forward, +x.
    figure.rotation.y = Math.PI / 2;
    const m = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide });
    m.colorNode = materialColor.mul(strands());
    m.userData.strands = true;
    this.material = m;
    this.bodies = model.body.in();
    this.skeleton = new EntitySkeleton(model.bones);
    const mesh = new SkinnedMesh(this.bodies.near, m);
    this.mesh = mesh;
    this.skeleton.bindTo(mesh);
    // Its bones are not where three would look for them, so it is told how far they reach.
    const { box } = model;
    mesh.boundingBox = box.clone();
    const reach = box.getSize(new Vector3()).length() * 0.8;
    mesh.boundingSphere = new Sphere(box.getCenter(new Vector3()), reach);
    mesh.frustumCulled = true;
    // In the world's own shadow pass too, which draws only what is marked for it.
    castShadows(mesh, 'entities');
    mesh.receiveShadow = true;
    mesh.onBeforeRender = () => void (this.drawnAt = this.clock);
    figure.add(mesh);
    root.add(figure);
  }

  get triangles(): number {
    const { near, far } = this.model.body.triangles;
    return this.mesh.geometry === this.bodies.near ? near : far;
  }

  get done(): boolean {
    return this.faded;
  }

  look(l: WolfLook): void {
    this.size = l.size;
    this.figure.scale.setScalar(this.model.scale * l.size);
    this.bodies = this.model.body.in(l.coat);
    this.mesh.geometry = this.bodies.near;
  }

  cue(c: WolfCue): void {
    switch (c.type) {
      case 'windup': {
        // The bite: _Attack_ timed so its snap lands at the wind-up's end.
        this.playOnce('Attack', this.model.snap / Math.max(0.1, c.duration));
        break;
      }
      case 'hit':
        this.flash = 1;
        if (this.lastSpeed < 1.5 && this.onceEnds === null)
          this.playOnce(this.hits++ % 2 === 0 ? 'Idle_HitReact1' : 'Idle_HitReact2', 1);
        break;
      case 'death':
        if (this.diedAt !== null) break;
        this.diedAt = this.clock;
        this.player.play(this.model.poses.get('Death'), { round: false, fade: 0 });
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
      const over = this.onceEnds !== null && this.clock >= this.onceEnds;
      if (over) this.onceEnds = null;
      if (this.onceEnds === null) {
        if (over || name !== this.baseName)
          this.base = this.player.play(this.model.poses.get(name), { fade: over ? 0.15 : 0.25 });
        this.baseName = name;
        this.base!.pace = scale;
      }
    }
    this.seenFrom(pose.away ?? 0, dt);

    this.flash = Math.max(0, this.flash - dt / 0.18);
    const m = this.material;
    m.emissive.setScalar(0.5 * this.flash);
    if (this.diedAt !== null) {
      const t = this.clock - this.diedAt;
      const fade = Math.max(0, (t - TOPPLE - LIE) / FADE);
      if (fade > 0) {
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

  /** Poses it as finely, and as often, as it can be seen from so far away (m). */
  private seenFrom(away: number, dt: number): void {
    const { mesh, bodies, player, skeleton } = this;
    const coarse = mesh.geometry === bodies.far;
    if (away > (coarse ? AFAR.back : AFAR.coarse) !== coarse)
      mesh.geometry = coarse ? bodies.near : bodies.far;
    mesh.castShadow = away < AFAR.shadow;
    this.behind += dt;
    this.frames++;
    const unseen = this.clock - this.drawnAt > 2 * AFAR.unseen;
    const nth = away < AFAR.every ? 1 : away < AFAR.second ? 2 : 4;
    const waits = unseen ? this.behind < AFAR.unseen : this.frames % nth !== 0;
    if (waits && this.posed) return;
    this.posed = true;
    player.step(this.behind);
    this.behind = 0;
    player.pose(skeleton.palette, nth > 1);
    skeleton.commit();
  }

  dispose(): void {
    this.material.dispose();
    this.skeleton.dispose();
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

  /** Plays `name` once, and then the base again. */
  private playOnce(name: ClipName, pace: number): void {
    const clip = this.model.poses.get(name);
    this.player.play(clip, { pace, round: false, fade: 0.08 });
    this.onceEnds = this.clock + clip.duration / Math.max(0.05, pace) - 0.12;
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
