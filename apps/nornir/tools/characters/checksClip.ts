/**
 * What comes through what (P-051): how much skin shows through cloth and how much of an inner
 * garment through an outer one, on the merged mesh the game draws, over the poses of the clips.
 *
 * A point of an inner sheet counts where an outer one lies over it on someone who stands, where
 * nothing lies over it in the pose, and where that same outer sheet lies beneath it instead: how
 * far beneath is the depth. A sleeve that merely slides back shows skin but does not count. The
 * material draws an outer piece nearer to the eye (`SURFACE_TUNING.layer`), so what lies less
 * deep than that is hidden on the screen: `seen` is the area left after it.
 */
import { SURFACE_TUNING } from '../../src/app/character/material';
import type { MeshLibrary } from '../../src/app/character/library';
import { buildLevel, shownTriangles } from '../../src/app/character/merge';
import { HANGS, HELD_ENTRIES, RANK, SWING_ENTRY } from '../../src/app/character/plan';
import type { CharacterPlan } from '../../src/app/character/plan';
import type { CharacterFrame } from '../../src/app/character/assets';
import { bodyProportions, carriageOf } from '../../src/app/character/carriage';
import {
  createModelPose,
  createPose,
  forwardKinematics,
  modelMatrices,
  sampleClip,
  skinningPalette,
} from '../../src/game/animation';
import type { AnimClip, Rig } from '../../src/game/animation';
import type { Appearance } from '../../src/game/character/appearance';
import type { People } from '../../src/game/character/peoples';
import { BODY_REGIONS } from '../../src/game/items';
import type { BodyRegion } from '../../src/game/items';
import { CloakSwing } from '../../src/app/character/cloak';
import { PosedTree } from './checksTree';

export const CLIP_CHECK = {
  /** Skirts and cloaks hang free below this height of the bind pose (m). */
  free: 1.02,
  /** Cloth this near over a point covers it (m); what hangs free stands further off. */
  over: 0.07,
  overHanging: 0.3,
  /** Cloth this far beneath a point has let it through; more is another limb. */
  under: 0.06,
  underHanging: 0.2,
  /** Seen from aside a step toward the eye covers less than its length. */
  oblique: 0.7,
  /** A triangle larger than this is looked at in four places, one under `fine` stands for more (m²). */
  coarse: 6e-4,
  fine: 5e-5,
  /** What has something else this near before it lies in a fold and is not seen (m). */
  fold: 0.25,
  /** Less than this is a rounding, not a hole (m). */
  least: 0.0005,
} as const;

/** One pose: a clip at a time, as the matrices of the skin. */
export interface CheckPose {
  clip: string;
  time: number;
  palette: Float32Array;
}

/** The poses of clips on one body. `times` of each are spread evenly over its length. */
export function posesOn(
  { rig, measures }: CharacterFrame,
  clips: readonly { clip: AnimClip; times: readonly number[] }[],
  a: Appearance,
  people: People,
  /** Whether a robe hangs under the cloak. */
  robed = false,
): CheckPose[] {
  const body = bodyProportions(rig, a, people, measures);
  const carriage = carriageOf(rig, people);
  const pose = createPose(rig);
  const model = createModelPose(rig);
  const matrices = new Float32Array(rig.count * 16);
  const cloak = new CloakSwing();
  return clips.flatMap(({ clip, times }) =>
    times.map((time) => {
      sampleClip(clip, rig, time, pose);
      carriage?.lay(pose, 1, 1);
      forwardKinematics(rig, pose, body, model);
      modelMatrices(model, body, matrices);
      const palette = new Float32Array((rig.count + HELD_ENTRIES) * 16);
      skinningPalette(rig, matrices, palette.subarray(0, rig.count * 16));
      cloak.settle(robed);
      cloak.update({ rig, matrices }, 0, 0, 0, palette, rig.count + SWING_ENTRY);
      return { clip: clip.name, time, palette };
    }),
  );
}

/** What of one piece came through another, over all poses. */
export interface Through {
  /** The part inside: a garment's id, or `skin`. */
  inner: string;
  outer: string;
  region: BodyRegion;
  /** The most in one pose (m²): all of it, and what the material leaves visible. */
  area: number;
  seen: number;
  /** The deepest point (m). */
  depth: number;
  /** The visible area as a mean over the poses (m²). */
  mean: number;
  /** The worst pose. */
  clip: string;
  time: number;
}

/** Where a bone's skin lies. */
function regionOf(bone: string): BodyRegion {
  const b = bone.toLowerCase();
  if (b.startsWith('thigh')) return 'thighs';
  if (b.startsWith('calf')) return 'shins';
  if (/^(foot|ball)/.test(b)) return 'feet';
  if (b.startsWith('pelvis') || b === 'root') return 'hips';
  if (b.startsWith('clavicle')) return 'shoulders';
  if (b.startsWith('upperarm')) return 'upperArms';
  if (b.startsWith('lowerarm')) return 'forearms';
  if (b.startsWith('spine')) return 'torso';
  if (b.startsWith('neck')) return 'neck';
  return b.startsWith('head') ? 'face' : 'hands';
}

export interface ClipCheck {
  found: Through[];
  /** The points looked at in each pose. */
  points: number;
  /** The visible area of each pose, in the order of the poses (m²). */
  byPose: Float32Array;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Checks one dressed character in every pose. `stand` is the pose its cloth lies right in. */
export function checkClipping(
  plan: CharacterPlan,
  library: MeshLibrary,
  rig: Rig,
  stand: CheckPose,
  poses: readonly CheckPose[],
  /** The body's size against the base body's. */
  size = 1,
  level = 0,
): ClipCheck {
  // What is held or hung is no cloth: the sheet `hung` of `gear.preview.ts` shows it.
  const pieces = plan.mesh.pieces.filter((p) => !p.rigid && p.mesh.split('.')[0] !== 'eyes');
  const mesh = { ...plan.mesh, pieces };
  const built = buildLevel(mesh, library, level);
  const count = built.index.length / 3;
  const hairy = plan.mesh.pieces.flatMap((p, i) =>
    p.rigid || p.mesh.split('.')[0] === 'eyes' ? [] : [plan.dyes[i].kind === 'hair'],
  );
  const names = pieces.map((p) => p.mesh.replace(/\.(masculine|feminine)$/, ''));
  const own = names.map((n) => (/^(body|troll\.body)$/.test(n) ? 'skin' : n));
  const row = new Uint8Array(count);
  const rank = new Uint8Array(count);
  const hangs = new Uint8Array(count);
  const region = new Uint8Array(count).fill(255);
  let at = 0;
  pieces.forEach((piece, r) => {
    const m = library.get(piece.mesh, level)!;
    for (const t of shownTriangles(piece, m)) {
      row[at] = r;
      hangs[at] = piece.rank >= HANGS ? 1 : 0;
      rank[at] = piece.rank - (hangs[at] ? HANGS : 0);
      if (m.region) region[at] = m.region[t];
      at++;
    }
  });
  const n = built.position.length / 3;
  const place = new Float32Array(n * 3);
  const { joints, weights, index } = built;
  const strongest = new Uint8Array(n);
  for (let v = 0; v < n; v++) {
    let best = v * 4;
    for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    strongest[v] = joints[best];
  }
  const skin = (m: Float32Array) => {
    const p = built.position;
    for (let v = 0; v < n; v++) {
      const [x, y, z] = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
      let [a, b, c] = [0, 0, 0];
      for (let k = v * 4; k < v * 4 + 4; k++) {
        const w = weights[k];
        if (w === 0) continue;
        const o = joints[k] * 16;
        a += w * (m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12]);
        b += w * (m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13]);
        c += w * (m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]);
      }
      place[v * 3] = a / 255;
      place[v * 3 + 1] = b / 255;
      place[v * 3 + 2] = c / 255;
    }
  };
  skin(stand.palette);
  const tree = new PosedTree(place, index, rank);

  // ---- The points, and what lies over each on someone who stands ----
  const C = CLIP_CHECK;
  const T = SURFACE_TUNING;
  const heightOf = (t: number) =>
    [0, 1, 2].reduce((s, k) => s + built.position[index[t * 3 + k] * 3 + 1] / 3, 0);
  const freely = Uint8Array.from({ length: count }, (_, t) =>
    hangs[t] && heightOf(t) < C.free ? 1 : 0,
  );
  const skirtOf = (t: number) => {
    if (!hangs[t]) return 0;
    const most = rank[t] >= RANK.cloak ? T.cloak : T.skirt;
    return most * (1 - smooth(T.skirtEnds[0], T.skirtEnds[1], heightOf(t)));
  };
  const capeOf = (t: number) => {
    if (rank[t] < RANK.shoulders || rank[t] > RANK.back) return 0;
    let out = 0;
    let behind = 0;
    for (let k = 0; k < 3; k++) {
      out += Math.abs(built.position[index[t * 3 + k] * 3]) / 3;
      behind -= built.position[index[t * 3 + k] * 3 + 2] / 3;
    }
    return T.cape * Math.max(smooth(...T.capeEnds, out), smooth(...T.capeBack, behind));
  };
  // Past the rig's own bones lie the entries a cloak swings on.
  const boneOf = (t: number) => (rig.names[strongest[index[t * 3]]] ?? 'thigh').toLowerCase();
  const from: number[] = [];
  const shares: number[] = [];
  const cover: number[] = [];
  const loose: number[] = [];
  const hidden: number[] = [];
  const area: number[] = [];
  const u = [0, 0, 0];
  const v = [0, 0, 0];
  const normal = [0, 0, 0];
  const point = [0, 0, 0];
  /** The point's place and its triangle's unit normal; returns twice its area. */
  const stay = (t: number, a: number, b: number, c: number): number => {
    const [i, j, k] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3];
    for (let d = 0; d < 3; d++) {
      u[d] = place[j + d] - place[i + d];
      v[d] = place[k + d] - place[i + d];
      point[d] = a * place[i + d] + b * place[j + d] + c * place[k + d];
    }
    normal[0] = u[1] * v[2] - u[2] * v[1];
    normal[1] = u[2] * v[0] - u[0] * v[2];
    normal[2] = u[0] * v[1] - u[1] * v[0];
    const l = Math.sqrt(normal[0] ** 2 + normal[1] ** 2 + normal[2] ** 2) || 1e-12;
    for (let d = 0; d < 3; d++) normal[d] /= l;
    return l;
  };
  const cast = (reach: number, way: 1 | -1, lo: number, hi: number, side: -1 | 0 | 1) =>
    tree.ray(
      point[0],
      point[1],
      point[2],
      way * normal[0],
      way * normal[1],
      way * normal[2],
      reach,
      lo,
      hi,
      side,
    );
  // How much area the small triangles passed over have left for the next.
  let left = 0;
  for (let t = 0; t < count; t++) {
    let extent = stay(t, 1 / 3, 1 / 3, 1 / 3) / 2;
    if (extent < C.fine) {
      left += extent;
      if (left < C.fine) continue;
      extent = left;
      left = 0;
    }
    const places = extent > C.coarse ? CORNERS : MIDDLE;
    for (const [a, b, c] of places) {
      stay(t, a, b, c);
      if (!cast(size * C.over, 1, rank[t] + 1, 99, 0)) {
        if (!cast(size * C.overHanging, 1, rank[t] + 1, 99, 0) || !freely[tree.triangle]) continue;
      }
      const o = tree.triangle;
      // Hair falls over clothes; only what is worn on the head should hold it.
      const [mine, its] = [t, o].map(boneOf);
      if (hairy[row[t]] && !/^(head|neck)/.test(its)) continue;
      // Hair hides nothing, and a hand on a hip covers nothing there.
      if (hairy[row[o]]) continue;
      if (ARM.test(mine) !== ARM.test(its)) continue;
      from.push(t);
      shares.push(a, b, c);
      cover.push(row[o]);
      loose.push(freely[o]);
      const cape = Math.max(0, capeOf(o) - capeOf(t));
      hidden.push((rank[o] - rank[t]) * T.layer + Math.max(0, skirtOf(o) - skirtOf(t)) + cape);
      area.push(extent / places.length);
    }
  }

  // ---- The poses ----
  const pairs = new Map<number, Through & { now: number; nowSeen: number; sum: number }>();
  const byPose = new Float32Array(poses.length);
  poses.forEach((pose, q) => {
    skin(pose.palette);
    tree.refit(place);
    for (const p of pairs.values()) p.now = p.nowSeen = 0;
    for (let i = 0; i < from.length; i++) {
      const t = from[i];
      stay(t, shares[i * 3], shares[i * 3 + 1], shares[i * 3 + 2]);
      const over = pieces[cover[i]].rank % HANGS;
      // Beneath first: most points have nothing there, and that is soon known.
      if (!cast(size * (loose[i] ? C.underHanging : C.under), -1, over, over, -1)) continue;
      if (row[tree.triangle] !== cover[i]) continue;
      const depth = tree.distance * Math.abs(tree.facing);
      if (depth < C.least) continue;
      if (cast(size * (loose[i] ? C.overHanging : C.over), 1, rank[t] + 1, 99, 0)) continue;
      const open = !cast(size * C.fold, 1, 0, 99, -1);
      const where = region[t] !== 255 ? region[t] : BODY_REGIONS.indexOf(regionOf(boneOf(t)));
      const key = (row[t] * 64 + cover[i]) * 16 + where;
      let p = pairs.get(key);
      if (!p)
        pairs.set(
          key,
          (p = {
            inner: own[row[t]],
            outer: own[cover[i]],
            region: BODY_REGIONS[where],
            area: 0,
            seen: 0,
            depth: 0,
            mean: 0,
            clip: pose.clip,
            time: pose.time,
            now: 0,
            nowSeen: 0,
            sum: 0,
          }),
        );
      p.now += area[i];
      if (depth > p.depth) p.depth = depth;
      if (open && depth > hidden[i] * C.oblique) p.nowSeen += area[i];
    }
    for (const p of pairs.values()) {
      p.sum += p.nowSeen;
      byPose[q] += p.nowSeen;
      if (p.nowSeen > p.seen || (p.seen === 0 && p.now > p.area)) {
        p.clip = pose.clip;
        p.time = pose.time;
      }
      p.seen = Math.max(p.seen, p.nowSeen);
      p.area = Math.max(p.area, p.now);
    }
  });
  const found = [...pairs.values()].map(({ now: _, nowSeen: _s, sum, ...p }) => ({
    ...p,
    mean: sum / poses.length,
  }));
  return { found: found.sort((a, b) => b.seen - a.seen), points: from.length, byPose };
}

/** A forearm, a hand or a finger. */
const ARM = /^(lowerarm|hand|thumb|index|middle|ring|pinky)/;

const MIDDLE = [[1 / 3, 1 / 3, 1 / 3]] as const;
const CORNERS = [
  [1 / 3, 1 / 3, 1 / 3],
  [2 / 3, 1 / 6, 1 / 6],
  [1 / 6, 2 / 3, 1 / 6],
  [1 / 6, 1 / 6, 2 / 3],
] as const;
