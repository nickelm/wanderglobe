/**
 * The one file of clips (P-051): the library's clips Nornir uses, cut, joined and closed, and
 * those made in code, with their keys thinned and written as GLBs without a mesh. The
 * file's nodes are the animation library's own skeleton in its rest pose, which `buildClip`
 * needs (`from`) to lay the clips on another rig.
 */
import { MeshoptEncoder } from 'meshoptimizer';
import { CLIP_FPS } from '../../src/game/animation';
import type { GroundVelocity, Rig } from '../../src/game/animation';
import type { ClipRecord } from '../../src/game/character/manifest';
import { authorClips } from './authored';
import { mix } from './authoredPose';
import type { Q } from './authoredPose';
import { Body, emptyClip } from './clipsLib';
import type { DenseClip, Library } from './clipsLib';
import { glb } from './glbFile';

/** How far a joint's rotation and a translation may stray when keys are left out. */
export const KEY_ERROR = { degrees: 0.1, meters: 0.0005 } as const;
/** The same for a finger (degrees): it carries nothing but its own tip. */
const FINGER_ERROR = 0.5;
/** A finger that moves no more than this through a whole clip is held still (degrees). */
const FINGER_STILL = 2.5;
const isFinger = (name: string): boolean => /^(thumb|index|middle|ring|pinky)_/.test(name);

/** Library clips that go in as they are, by what they are for. */
const TAKEN = [
  // Standing and going.
  'Idle_Loop',
  'Walk_Loop',
  'Jog_Fwd_Loop',
  'Sprint_Loop',
  'Crouch_Idle_Loop',
  'Crouch_Fwd_Loop',
  'Swim_Idle_Loop',
  'Swim_Fwd_Loop',
  'Jump_Loop',
  'Jump_Land',
  'Slide_Loop',
  'Roll',
  // Fighting.
  'Sword_Idle',
  'Punch_Jab',
  'Punch_Cross',
  'Spell_Simple_Enter',
  'Spell_Simple_Idle_Loop',
  // Living.
  'Sitting_Enter',
  'Sitting_Idle_Loop',
  'Sitting_Talking_Loop',
  'Sitting_Exit',
  'Idle_Talking_Loop',
  'Idle_FoldArms_Loop',
  'Fixing_Kneeling',
  'Farm_PlantSeed',
  'Chest_Open',
  'Interact',
  'Dance_Loop',
] as const;

/** Clips that loop and whose names do not say so. */
const LOOPS = new Set<string>();

/** Every clip, on the library's rig, in the file's order. */
export function collectClips(lib: Library): DenseClip[] {
  const { rig } = lib;
  const get = (name: string): DenseClip => {
    const c = lib.clips.get(name);
    if (!c) throw new Error(`No clip "${name}" in the libraries`);
    return { ...c, loop: c.loop || LOOPS.has(name) };
  };
  for (const [name, c] of lib.clips) {
    const way = lib.travel.get(name);
    if (!c.loop || !way) continue;
    const mean = way[way.length - 1] / ((c.frames - 1) / CLIP_FPS);
    c.speed = { x: 0, z: mean > 0.05 ? groundSpeed(rig, c, mean) : 0 };
  }
  const out: DenseClip[] = TAKEN.map(get);
  // The library's leap crouches first; the pose core starts it already off the ground.
  out.push({ ...cut(rig, get('Jump_Start'), 1, get('Jump_Start').frames - 1), name: 'Jump_Start' });
  const named = (c: DenseClip, name: string): DenseClip => ({ ...c, name });
  out.push(
    { ...named(get('Idle_No_Loop'), 'No'), loop: false },
    named(join(rig, get('Spell_Simple_Shoot'), get('Spell_Simple_Exit')), 'Spell_Release'),
  );
  // A flinch is added as its difference from its first frame, so it starts from standing still.
  for (const n of ['Hit_Chest', 'Hit_Head']) {
    const hit = get(n);
    out.push(named(leadIn(rig, hit, hit.frames - 1, hit, 3), n));
  }
  out.push(...deathAndRising(rig, get('Death01'), get('LayToIdle')));
  out.push(...authorClips(lib).clips);
  closeLoops(rig, out);
  const seen = new Set<string>();
  for (const c of out) {
    if (seen.has(c.name)) throw new Error(`Two clips named "${c.name}"`);
    seen.add(c.name);
  }
  return out;
}

/**
 * How fast the ground goes by under a gait (m/s): the root-motion file's mean speed, or what its
 * standing feet go back at where they differ (the sprint's do by 8 %), so that they do not slide.
 */
export function groundSpeed(rig: Rig, clip: DenseClip, mean: number): number {
  const body = new Body(rig);
  const rest = new Body(rig).solve();
  const found: number[] = [];
  for (const s of ['l', 'r'])
    for (const n of [`foot_${s}`, `ball_${s}`])
      for (let f = 1; f < clip.frames; f++) {
        const a = body.load(clip, f - 1).at(n);
        const b = body.load(clip, f).at(n);
        const v = (a[2] - b[2]) * CLIP_FPS;
        const lift = Math.max(a[1], b[1]) - rest.at(n)[1];
        if (lift < 0.004 && lift > -0.05 && Math.abs(v - mean) < 0.2 * mean) found.push(v);
      }
  if (found.length < 4) return mean;
  return found.sort((p, q) => p - q)[found.length >> 1];
}

/** Part of a clip, both ends kept. */
export function cut(rig: Rig, clip: DenseClip, from: number, to: number): DenseClip {
  const out = emptyClip(rig, clip.name, to - from + 1, false, clip.source);
  const n = rig.count * 4;
  out.r.set(clip.r.subarray(from * n, (to + 1) * n));
  out.root.set(clip.root.subarray(from * 3, (to + 1) * 3));
  out.pelvis.set(clip.pelvis.subarray(from * 3, (to + 1) * 3));
  return out;
}

const quatAt = (a: Float64Array, o: number): Q => [a[o], a[o + 1], a[o + 2], a[o + 3]];

/** Two clips, one after the other: what the second starts off by wears off in its first frames. */
export function join(rig: Rig, a: DenseClip, b: DenseClip, over = 6): DenseClip {
  const last = a.frames - 1;
  const out = emptyClip(rig, a.name, a.frames + b.frames - 1, false, a.source);
  const n = rig.count * 4;
  out.r.set(a.r);
  out.root.set(a.root);
  out.pelvis.set(a.pelvis);
  for (let f = 1; f < b.frames; f++) {
    const w = Math.max(0, 1 - f / over) ** 2;
    const o = (last + f) * n;
    for (let i = 0; i < n; i += 4) {
      // The joint's way through b, seen from where a left it.
      const here = quatAt(b.r, f * n + i);
      const q = w > 0 ? mix(here, quatAt(a.r, last * n + i), w) : here;
      out.r.set(q, o + i);
    }
    for (const k of ['root', 'pelvis'] as const)
      for (let c = 0; c < 3; c++)
        out[k][(last + f) * 3 + c] = b[k][f * 3 + c] + (a[k][last * 3 + c] - b[k][c]) * w;
  }
  return out;
}

/** A clip reached from a frame of another in a few frames, which come before it. */
export function leadIn(
  rig: Rig,
  from: DenseClip,
  frame: number,
  clip: DenseClip,
  frames: number,
): DenseClip {
  const out = emptyClip(rig, clip.name, clip.frames + frames, false, clip.source);
  const n = rig.count * 4;
  out.r.set(clip.r, frames * n);
  out.root.set(clip.root, frames * 3);
  out.pelvis.set(clip.pelvis, frames * 3);
  for (let f = 0; f < frames; f++) {
    const u = f / frames;
    const w = u * u * (3 - 2 * u);
    for (let i = 0; i < n; i += 4)
      out.r.set(mix(quatAt(from.r, frame * n + i), quatAt(clip.r, i), w), f * n + i);
    for (const k of ['root', 'pelvis'] as const)
      for (let c = 0; c < 3; c++)
        out[k][f * 3 + c] = from[k][frame * 3 + c] * (1 - w) + clip[k][c] * w;
  }
  return out;
}

/** The death ends where the rising begins: the body falls that much less far back. */
function deathAndRising(rig: Rig, death: DenseClip, rising: DenseClip): DenseClip[] {
  const out = { ...death, pelvis: death.pelvis.slice() };
  const last = death.frames - 1;
  const d = [0, 1, 2].map((k) => rising.pelvis[k] - death.pelvis[last * 3 + k]);
  // The root's axes lie on their back: its x is the model's, its y is backward, its z is up.
  const [from, to] = [Math.round(last * 0.22), Math.round(last * 0.45)];
  for (let f = 0; f <= last; f++) {
    const u = Math.min(1, Math.max(0, (f - from) / (to - from)));
    const w = u * u * (3 - 2 * u);
    for (const k of [0, 1]) out.pelvis[f * 3 + k] += d[k] * w;
  }
  const up = { ...leadIn(rig, out, last, rising, 6), name: 'LayToIdle' };
  for (const c of [out, up])
    for (let f = 0; f < c.frames; f++) {
      // The library's back lies in the ground: the hips' middle never comes lower than their flesh.
      const h = c.pelvis[f * 3 + 2];
      c.pelvis[f * 3 + 2] = (h + LYING + Math.hypot(h - LYING, 0.03)) / 2;
    }
  return [out, up];
}

/** The height of the hips of one who lies on the back (m). */
const LYING = 0.1;

/** Closes the loops among the clips; those that go nowhere are said to. */
export function closeLoops(rig: Rig, clips: readonly DenseClip[]): void {
  for (const c of clips)
    if (c.loop) {
      closeLoop(rig, c);
      c.speed ??= { x: 0, z: 0 };
    }
}

/** Spreads what a loop's end misses its start by over the whole clip. */
export function closeLoop(rig: Rig, clip: DenseClip): void {
  const n = rig.count * 4;
  const last = clip.frames - 1;
  for (let i = 0; i < n; i += 4) {
    const a = quatAt(clip.r, i);
    const b = quatAt(clip.r, last * n + i);
    const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    for (let f = 0; f <= last; f++) {
      const u = f / last - 0.5;
      const o = f * n + i;
      const q = [...quatAt(clip.r, o)];
      let l = 0;
      for (let k = 0; k < 4; k++) {
        q[k] += (a[k] * s - b[k]) * u;
        l += q[k] * q[k];
      }
      l = Math.sqrt(l);
      for (let k = 0; k < 4; k++) clip.r[o + k] = q[k] / l;
    }
  }
  for (const t of [clip.root, clip.pelvis])
    for (let k = 0; k < 3; k++) {
      const d = t[k] - t[last * 3 + k];
      for (let f = 0; f <= last; f++) t[f * 3 + k] += d * (f / last - 0.5);
    }
}

interface Channel {
  bone: number;
  size: 3 | 4;
  /** How far a key may stray (rad or m). */
  error: number;
  /** Value `k` at frame `f`. */
  data: Float64Array;
}

/** The channels of a clip that say more than the rest pose does. */
function channelsOf(rig: Rig, clip: DenseClip): Channel[] {
  const out: Channel[] = [];
  const n = rig.count;
  for (let i = 0; i < n; i++) {
    const data = new Float64Array(clip.frames * 4);
    for (let f = 0; f < clip.frames; f++) {
      data.set(clip.r.subarray((f * n + i) * 4, (f * n + i) * 4 + 4), f * 4);
      if (f === 0) continue;
      let d = 0;
      for (let k = 0; k < 4; k++) d += data[f * 4 + k] * data[f * 4 - 4 + k];
      if (d < 0) for (let k = 0; k < 4; k++) data[f * 4 + k] *= -1;
    }
    const error = (isFinger(rig.names[i]) ? FINGER_ERROR : KEY_ERROR.degrees) * DEG;
    out.push({ bone: i, size: 4, error, data });
  }
  const { root, pelvis } = rig.role;
  const error = KEY_ERROR.meters;
  out.push(
    { bone: root, size: 3, error, data: clip.root },
    { bone: pelvis, size: 3, error, data: clip.pelvis },
  );
  return out.filter((c) => {
    const rest = (c.size === 4 ? rig.restR : rig.restT).subarray(
      c.bone * c.size,
      (c.bone + 1) * c.size,
    );
    for (let f = 0; f < clip.frames; f++)
      if (stray(c, f, Array.from(rest)) > c.error / 2) return true;
    return false;
  });
}

const DEG = Math.PI / 180;

/** How far a channel's frame is from a value (rad or m). */
function stray(c: Channel, f: number, v: readonly number[]): number {
  if (c.size === 3)
    return Math.hypot(c.data[f * 3] - v[0], c.data[f * 3 + 1] - v[1], c.data[f * 3 + 2] - v[2]);
  let d = 0;
  let l = 0;
  for (let k = 0; k < 4; k++) {
    d += c.data[f * 4 + k] * v[k];
    l += v[k] * v[k];
  }
  return 2 * Math.acos(Math.min(1, Math.abs(d) / Math.sqrt(l)));
}

/** The fewest frames, one row for all channels, between which the rest lie within the error. */
function keyFrames(channels: readonly Channel[], frames: number): number[] {
  const fits = (a: number, b: number): boolean => {
    for (const c of channels) {
      for (let f = a + 1; f < b; f++) {
        const u = (f - a) / (b - a);
        const v: number[] = [];
        for (let k = 0; k < c.size; k++)
          v.push(c.data[a * c.size + k] * (1 - u) + c.data[b * c.size + k] * u);
        if (stray(c, f, v) > c.error * 0.85) return false;
      }
    }
    return true;
  };
  const keys = [0];
  while (keys[keys.length - 1] < frames - 1) {
    const a = keys[keys.length - 1];
    let b = a + 1;
    while (b + 1 < frames && b - a < 12 && fits(a, b + 1)) b++;
    keys.push(b);
  }
  return keys;
}

/** A quaternion's parts are kept to this step of a 16-bit number: a hundredth of a degree. */
const STEP_R = 4;
/** Translations are kept to this step (m). */
const STEP_T = 1 / 16384;

export interface BuiltClips {
  glb: Uint8Array;
  records: Omit<ClipRecord, 'file'>[];
  /** Keys kept and frames there were, by clip. */
  keys: Map<string, readonly [number, number]>;
}

const speedOf = (v: GroundVelocity): GroundVelocity => ({
  x: Math.round(v.x * 1000) / 1000 + 0,
  z: Math.round(v.z * 1000) / 1000 + 0,
});

/** Writes the clips as a GLB with nothing but the skeleton: the same clips, the same bytes. */
export async function writeClips(rig: Rig, clips: readonly DenseClip[]): Promise<BuiltClips> {
  await MeshoptEncoder.ready;
  const parts: Uint8Array[] = [];
  let length = 0;
  let plain = 0;
  const views: object[] = [];
  const accessors: object[] = [];
  const append = (bytes: Uint8Array): number => {
    const at = length;
    const whole = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    whole.set(bytes);
    parts.push(whole);
    length += whole.length;
    return at;
  };
  const view = (bytes: Uint8Array, stride: number): number => {
    const count = bytes.length / stride;
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, 'ATTRIBUTES');
    const byteOffset = append(packed);
    views.push({
      buffer: 1,
      byteOffset: plain,
      byteLength: bytes.length,
      extensions: {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset,
          byteLength: packed.length,
          byteStride: stride,
          count,
          mode: 'ATTRIBUTES',
        },
      },
    });
    plain += bytes.length;
    return views.length - 1;
  };
  const times = new Map<string, number>();
  const timesOf = (frames: readonly number[]): number => {
    const key = frames.join();
    const known = times.get(key);
    if (known !== undefined) return known;
    const values = Float32Array.from(frames, (f) => f / CLIP_FPS);
    accessors.push({
      bufferView: view(new Uint8Array(values.buffer), 4),
      componentType: 5126,
      count: frames.length,
      type: 'SCALAR',
      min: [values[0]],
      max: [values[values.length - 1]],
    });
    times.set(key, accessors.length - 1);
    return accessors.length - 1;
  };
  // One view for all values of a kind: with one to a clip their list alone took 50 kB.
  const moving = {
    4: { values: [] as number[], of: [] as Record<string, unknown>[] },
    3: { values: [] as number[], of: [] as Record<string, unknown>[] },
  };
  /** Poses held through a clip: one key each, shared by all clips that hold the same. */
  const held: { bone: number; size: 3 | 4; values: number[] }[] = [];
  const still = new Map<string, number>();
  const animations: object[] = [];
  const keys: BuiltClips['keys'] = new Map();
  for (const clip of clips) {
    const channels = channelsOf(rig, clip);
    const row = keyFrames(channels, clip.frames);
    keys.set(clip.name, [row.length, clip.frames]);
    const spread = channels.map((c) => {
      const first = Array.from(c.data.subarray(0, c.size));
      const most = c.size === 4 && isFinger(rig.names[c.bone]) ? FINGER_STILL * DEG : c.error / 2;
      let still = true;
      for (let f = 1; f < clip.frames && still; f++) still = stray(c, f, first) <= most;
      return still ? [0] : row;
    });
    // The clip's length is its last key's time, so one channel always runs to the end.
    if (spread.every((s) => s.length === 1)) spread[0] = [0, clip.frames - 1];
    const samplers: object[] = [];
    const targets: object[] = [];
    // Bones held at the same turn share a sampler: a third of the file was their lists.
    const known = new Map<string, number>();
    const drive = (bone: number, size: 3 | 4, input: number, output: number) => {
      const key = `${input}/${output}`;
      const sampler = known.get(key) ?? samplers.length;
      if (sampler === samplers.length) samplers.push({ input, output });
      known.set(key, sampler);
      targets.push({
        sampler,
        target: { node: bone, path: size === 4 ? 'rotation' : 'translation' },
      });
    };
    for (const size of [4, 3] as const) {
      const kind =
        size === 4
          ? { componentType: 5122, normalized: true, type: 'VEC4' }
          : { componentType: 5126, type: 'VEC3' };
      const rows: { bone: number; count: number; values: number[] }[] = [];
      channels.forEach((c, i) => {
        if (c.size !== size) return;
        // A finger held still takes the nearest of steps of half a degree, which many clips share.
        const coarse = spread[i].length === 1 && isFinger(rig.names[c.bone]) ? 32 : 1;
        const values = spread[i].flatMap((f) => {
          const v = Array.from(c.data.subarray(f * size, f * size + size));
          return size === 4
            ? v.map((x) => whole(x, STEP_R * coarse))
            : v.map((x) => Math.round(x / STEP_T) * STEP_T);
        });
        if (spread[i].length > 1) rows.push({ bone: c.bone, count: spread[i].length, values });
        else held.push({ bone: c.bone, size, values });
      });
      if (rows.length === 0) continue;
      const { values: all, of } = moving[size];
      for (const { bone, count, values } of rows) {
        const input = timesOf(count === row.length ? row : [0, clip.frames - 1]);
        const at = all.length * (size === 4 ? 2 : 4);
        const accessor: Record<string, unknown> = {
          ...(at > 0 ? { byteOffset: at } : {}),
          count,
          ...kind,
        };
        accessors.push(accessor);
        of.push(accessor);
        for (const v of values) all.push(v);
        drive(bone, size, input, accessors.length - 1);
      }
    }
    for (const { bone, size, values } of held.splice(0)) {
      // What has no track keeps the rest pose.
      const rest = size === 4 ? rig.restR : rig.restT;
      const unit = size === 4 ? 32767 : 1;
      const near = size === 4 ? 4 * STEP_R : STEP_T;
      const turned = size === 4 && values[3] * rest[bone * 4 + 3] < 0 ? -1 : 1;
      if (values.every((v, k) => Math.abs(v * turned - rest[bone * size + k] * unit) <= near))
        continue;
      const key = values.join();
      let known = still.get(key);
      if (known === undefined) {
        // Filled in at the end, when all of them are known.
        known = accessors.length;
        accessors.push({ values, size });
        still.set(key, known);
      }
      drive(bone, size, timesOf([0]), known);
    }
    animations.push({ name: clip.name, channels: targets, samplers });
  }
  for (const size of [4, 3] as const) {
    const { values, of } = moving[size];
    if (of.length === 0) continue;
    const packed = size === 4 ? Int16Array.from(values) : Float32Array.from(values);
    const bufferView = view(new Uint8Array(packed.buffer), size === 4 ? 8 : 12);
    for (const a of of) a.bufferView = bufferView;
  }
  for (const size of [4, 3] as const) {
    const mine = [...still.values()].filter(
      (i) => (accessors[i] as { size?: number }).size === size,
    );
    if (mine.length === 0) continue;
    const all = mine.flatMap((i) => (accessors[i] as { values: number[] }).values);
    const values = size === 4 ? Int16Array.from(all) : Float32Array.from(all);
    const bufferView = view(new Uint8Array(values.buffer), size === 4 ? 8 : 12);
    mine.forEach((i, k) => {
      const byteOffset = k * (size === 4 ? 8 : 12);
      accessors[i] =
        size === 4
          ? {
              bufferView,
              byteOffset,
              count: 1,
              componentType: 5122,
              normalized: true,
              type: 'VEC4',
            }
          : { bufferView, byteOffset, count: 1, componentType: 5126, type: 'VEC3' };
    });
  }
  const nodes = rig.names.map((name, i) => {
    const children = rig.names.flatMap((_, k) => (rig.parent[k] === i ? [k] : []));
    return {
      name,
      translation: Array.from(rig.restT.subarray(i * 3, i * 3 + 3), round6),
      rotation: Array.from(rig.restR.subarray(i * 4, i * 4 + 4), round6),
      ...(children.length ? { children } : {}),
    };
  });
  const json = {
    asset: { version: '2.0', generator: 'nornir tools/characters/clips.ts' },
    extensionsUsed: ['EXT_meshopt_compression'],
    extensionsRequired: ['EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: rig.names.flatMap((_, i) => (rig.parent[i] < 0 ? [i] : [])) }],
    nodes,
    animations,
    accessors,
    bufferViews: views,
    // The second buffer is where the views lie once unpacked; it holds nothing in the file.
    buffers: [
      { byteLength: length },
      { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } },
    ],
  };
  return {
    glb: glb(json, parts, length),
    records: clips.map(({ name, loop, speed, haft, mouth, source }) => ({
      name,
      loop,
      ...(speed ? { speed: speedOf(speed) } : {}),
      ...(haft ? { haft } : {}),
      ...(mouth ? { mouth } : {}),
      source,
    })),
    keys,
  };
}

const whole = (v: number, step: number): number =>
  Math.max(-32767, Math.min(32767, Math.round((v * 32767) / step) * step)) + 0;

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
