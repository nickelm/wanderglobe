/** Puts the troll's meshes together (P-051). */
import { MeshoptSimplifier } from 'meshoptimizer';
import type { MeshData } from '../skinMesh';
import { withIndex } from '../skinMesh';
import { SIZE } from '../texturesAtlas';
import { layOut } from './atlas';
import { bakeSheet, blank, bleed } from './bake';
import type { Images } from './bake';
import { trollForms, trollMarks } from './body';
import { trollGarden } from './garden';
import { trollBeard, trollHair, trollTufts } from './hair';
import { kiltForms, kiltPaint, kiltSide } from './kilt';
import { paintStrips } from './strips';
import { vestCut, vestForms, vestPaint } from './vest';
import { trollTusks } from './tusks';
import { FACE_LANDMARKS } from '../../../src/game/character/face';
import { levelsOf } from '../simplify';
import { hide } from './paint';
import { carried, figure, gradient, near, settle, surfaceOf } from './sdf';
import type { V3 } from '../vec';
import type { Form } from './sdf';
import type { Stand } from './stand';

/** How soft the bones' shares meet at a joint (m). */
const BLEND = 0.022;

/** The surface of forms at a number of triangles, with weights and without uvs. */
export async function skinOf(
  forms: readonly Form[],
  s: Stand,
  box: readonly [readonly [number, number, number], readonly [number, number, number]],
  cell: number,
  triangles: number,
  care: (p: readonly number[]) => number = () => 1,
  bones: readonly Form[] = forms,
): Promise<MeshData> {
  await MeshoptSimplifier.ready;
  const raw = surfaceOf(forms, box[0], box[1], cell);
  const n = raw.position.length / 3;
  const position = new Float32Array(raw.position.length);
  const normal = new Float32Array(raw.position.length);
  const weight = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = raw.position.slice(i * 3, i * 3 + 3) as unknown as V3;
    const field = figure(near(forms, o, 0.02));
    const p = settle(field, o, 2);
    position.set(p, i * 3);
    const g = gradient(field, p[0], p[1], p[2], 2e-3);
    const c = care(p);
    normal.set(g, i * 3);
    weight[i] = c;
  }
  // The care of a place scales its normals' say in what may go.
  const attributes = normal.map((v, i) => v * weight[(i / 3) | 0]);
  const [index] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(raw.index),
    position,
    3,
    attributes,
    3,
    [0.06, 0.06, 0.06],
    null,
    triangles * 3,
    1,
    ['ErrorAbsolute'],
  );
  const joints = new Uint8Array(n * 4);
  const weights = new Float32Array(n * 4);
  const m = withIndex(
    { position, normal, uv: new Float32Array(n * 2), joints, weights, index: raw.index as never },
    Uint32Array.from(index),
  );
  for (let i = 0; i < m.position.length / 3; i++) {
    const p = [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]] as const;
    const c = carried(bones, p, BLEND, (b) => s.rig.index(b));
    m.joints.set(c.joints, i * 4);
    m.weights.set(c.weights, i * 4);
  }
  return m;
}

export async function trollBody(s: Stand): Promise<MeshData> {
  const head = s.joint('Head');
  return skinOf(
    trollForms(s),
    s,
    [
      [-2.2, -0.03, -1.3],
      [2.2, 2.85, 1.0],
    ],
    0.01,
    7000,
    (p) => (Math.hypot(p[0], p[1] - head[1], p[2] - head[2] - 0.4) < 0.6 ? 2.2 : 1),
  );
}

/** Rows of the image the charts take; the strips of hair and leaves lie below. */
export const CHART_ROWS = 880;

/** How much finer than the body's the paint of a head is, and a kilt's. */
const FINER = { head: 1.9, kilt: 0.8, vest: 0.8, lining: 0.2 };

/** Triangles of what is cut from one shape, at the three levels. */
const TRIANGLES = {
  body: [7000, 2400, 850],
  kilt: [900, 320, 110],
  vest: [1500, 520, 170],
} as const;

/** A part of the troll at its levels, in the stand. */
export interface TrollPart {
  part: string;
  levels: MeshData[];
  doubleSided: boolean;
}

/**
 * The troll's meshes in its stand on the masculine rig, and their image. `eyes` are the pack's,
 * in the bind pose of that frame.
 */
export async function trollSet(
  s: Stand,
  eyes: MeshData,
  log: (line: string) => void = () => undefined,
): Promise<{ parts: TrollPart[]; images: Images }> {
  const m = trollMarks(s);
  const kilt = kiltForms(s);
  const [, py] = m.hip;
  const within = kiltSide(s);
  const flesh = figure(trollForms(s));
  const bare = [
    await trollBody(s),
    without(
      await skinOf(
        kilt,
        s,
        [
          [-0.8, py - 0.7, -0.8],
          [0.8, py + 0.3, 0.8],
        ],
        0.012,
        TRIANGLES.kilt[0],
      ),
      (x, y, z) => flesh(x, y, z) < -0.03,
    ),
  ];
  const vest = vestForms(s);
  bare.push(
    without(
      await skinOf(
        vest,
        s,
        [
          [-1, py, -1],
          [1, py + 1.6, 1],
        ],
        0.012,
        TRIANGLES.vest[0] * 1.5,
        undefined,
        vestCut(s).under,
      ),
      (x, y, z) => flesh(x, y, z) < -0.012,
    ),
  );
  const { meshes, perMeter, charts } = layOut(
    [
      {
        mesh: bare[0],
        size: (x, y, z) =>
          Math.hypot(x * 0.8, y - m.head[1], z - m.head[2] - 0.1) < 0.4 ? FINER.head : 1,
      },
      { mesh: bare[1], size: (x, y, z) => (within(x, y, z) < -0.05 ? FINER.lining : FINER.kilt) },
      { mesh: bare[2], size: () => FINER.vest },
    ],
    SIZE,
    CHART_ROWS,
  );
  log(`${charts} charts, ${perMeter.toFixed(0)} texels a meter`);
  const images = blank(SIZE);
  bakeSheet(images, meshes[0], trollForms(s), hide(s));
  bakeSheet(images, meshes[1], kilt, kiltPaint(s));
  bakeSheet(images, meshes[2], vest, vestPaint(s));
  paintStrips(images);
  bleed(images);
  const cut = async (mesh: MeshData, triangles: readonly number[]) =>
    (
      await levelsOf(
        mesh,
        triangles.map((n, i) => ({ triangles: n, rough: i === 2 })),
      )
    ).map((l) => l.mesh);
  const grown = (f: (s: Stand, level: number) => MeshData) => [0, 1, 2].map((l) => f(s, l));
  return {
    images,
    parts: [
      { part: 'troll.body', levels: await cut(meshes[0], TRIANGLES.body), doubleSided: false },
      { part: 'troll.vest', levels: await cut(meshes[2], TRIANGLES.vest), doubleSided: false },
      { part: 'troll.kilt', levels: await cut(meshes[1], TRIANGLES.kilt), doubleSided: false },
      {
        part: 'troll.eyes',
        levels: await cut(trollEyes(s, eyes), [360, 120, 40]),
        doubleSided: false,
      },
      { part: 'troll.hair', levels: grown(trollHair), doubleSided: false },
      { part: 'troll.tufts', levels: grown(trollTufts), doubleSided: false },
      { part: 'troll.beard', levels: grown(trollBeard), doubleSided: false },
      { part: 'troll.garden', levels: grown(trollGarden), doubleSided: false },
      { part: 'troll.tusks', levels: grown(trollTusks), doubleSided: false },
    ],
  };
}

/** A mesh without the triangles whose corners are all where `hidden` says. */
export function without(
  m: MeshData,
  hidden: (x: number, y: number, z: number) => boolean,
): MeshData {
  const gone = Array.from({ length: m.position.length / 3 }, (_, i) =>
    hidden(m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]),
  );
  return withIndex(
    m,
    m.index.filter((_, i) => {
      const t = i - (i % 3);
      return !(gone[m.index[t]] && gone[m.index[t + 1]] && gone[m.index[t + 2]]);
    }),
  );
}

/** The pack's eyes, brought to the troll's sockets. */
function trollEyes(s: Stand, eyes: MeshData): MeshData {
  const m = trollMarks(s);
  const { eye, eyeRadius } = FACE_LANDMARKS.masculine;
  const k = m.eyeRadius / eyeRadius;
  const position = eyes.position.slice();
  const n = position.length / 3;
  for (let i = 0; i < n; i++) {
    const side = position[i * 3] > 0 ? 1 : -1;
    for (let c = 0; c < 3; c++) {
      const sign = c === 0 ? side : 1;
      position[i * 3 + c] = sign * m.eye[c] + k * (position[i * 3 + c] - sign * eye[c]);
    }
  }
  const joints = new Uint8Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    joints[i * 4] = s.rig.index('Head');
    weights[i * 4] = 1;
  }
  return { position, normal: eyes.normal.slice(), uv: eyes.uv, joints, weights, index: eyes.index };
}
