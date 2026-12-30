/** Puts the firbolg's heads together (WP-2.243): a head, eyes and brows for each frame, one image. */
import { join } from 'node:path';
import type { Rig } from '../../../src/game/animation';
import { FACE_LANDMARKS } from '../../../src/game/character/face';
import type { TextureSet } from '../../../src/game/character/manifest';
import { BODY_FRAMES } from '../../../src/game/character/peoples';
import type { BodyFrame } from '../../../src/game/character/peoples';
import type { SkinnedRecord } from '../files';
import { TriangleTree } from '../fitGeometry';
import { cutAlong, plane } from '../regionsCut';
import { cutRegions } from '../regions';
import { HEAD_SHAPE, regionLines } from '../regionsLines';
import type { HeadShape, RegionLines } from '../regions';
import { levelsOf } from '../simplify';
import type { NamedMesh } from '../skinGlb';
import { triangleCount } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { SIZE } from '../texturesAtlas';
import { writeWebp } from '../texturesBake';
import { HEAD_SET } from '../texturesHead';
import { layOut } from '../troll/atlas';
import { bakeSheet, blank, bleed } from '../troll/bake';
import type { Images } from '../troll/bake';
import { skinOf, without } from '../troll/make';
import { clamp01, mix, smooth } from '../troll/sdf';
import { browForms, EYE_RADIUS, firbolgForms, firbolgMarks } from './head';
import { browPaint, skinPaint } from './paint';

const FOLDER = 'apps/nornir/tools/characters/firbolg';

export const FIRBOLG_TEXTURE: TextureSet = {
  id: 'firbolg',
  mask: 'textures/firbolg.mask.webp',
  surface: 'textures/firbolg.surface.webp',
  colors: { primary: '#c99a78', accent: '#b86a55' },
  source: { pack: 'nornir', file: `${FOLDER}/paint.ts` },
};

/** Triangles at the three levels: the common head has 1,100 to 1,250. */
const TRIANGLES = { head: [3600, 1150, 340], brows: [240, 96, 44], eyes: [360, 120, 40] } as const;

/** How the throat goes into the common neck, by the height over the line under the chin (m). */
const THROAT = {
  over: 0.02,
  rim: 0.004,
  seam: -0.004,
  deep: -0.012,
  under: -0.021,
  proud: 0.0014,
  clear: 0.0034,
  sunk: 0.007,
};

type Bodies = Record<BodyFrame, { rig: Rig; body: MeshData; eyes: MeshData }>;

/**
 * Lays the throat on the common neck, a hair proud of it at the line and sunk under it below, with
 * its normals and its bones, so that no seam shows and none opens as the head turns.
 */
function throat(raw: MeshData, frame: BodyFrame, { rig, body }: Bodies[BodyFrame]): MeshData {
  const line = regionLines(rig, frame).chin;
  const over = plane(line.point, line.up);
  const skin = new TriangleTree(body.position, body.index);
  // Edges along the seam and under it make the line where the two skins cross a straight one.
  let m = raw;
  for (const h of [THROAT.rim, THROAT.seam, THROAT.deep])
    m = cutAlong(m, (x, y, z) => over(x, y, z) - h);
  const out = {
    ...m,
    position: m.position.slice(),
    normal: m.normal.slice(),
    joints: m.joints.slice(),
    weights: m.weights.slice(),
  };
  for (let i = 0; i < m.position.length / 3; i++) {
    const p = [0, 1, 2].map((k) => m.position[i * 3 + k]);
    const h = over(p[0], p[1], p[2]);
    // The chin itself hangs over the line and is no part of the neck.
    const near = skin.nearest(p[0], p[1], p[2]);
    const w = smooth(THROAT.over, 0, h) * smooth(0.034, 0.02, near.distance);
    if (w <= 0) continue;
    const at = [0, 1, 2].map((c) => body.index[near.triangle * 3 + c]);
    const n = [0, 1, 2].map((k) =>
      at.reduce((s, v, c) => s + near.weights[c] * body.normal[v * 3 + k], 0),
    );
    const lift =
      h > THROAT.seam
        ? mix(THROAT.proud, THROAT.clear, clamp01((h - THROAT.seam) / (THROAT.rim - THROAT.seam)))
        : mix(THROAT.proud, -THROAT.sunk, clamp01((h - THROAT.seam) / (THROAT.deep - THROAT.seam)));
    // Over the seam nothing of the common neck's rim may come through.
    const off = [0, 1, 2].reduce((s, k) => s + (p[k] - near.point[k]) * n[k], 0);
    const short = h > THROAT.seam ? Math.max(0, lift - mix(off, lift, w)) : 0;
    for (let k = 0; k < 3; k++) {
      out.position[i * 3 + k] = mix(p[k], near.point[k] + lift * n[k], w) + short * n[k];
      out.normal[i * 3 + k] = mix(m.normal[i * 3 + k], n[k], w);
    }
    const l = Math.hypot(...out.normal.subarray(i * 3, i * 3 + 3)) || 1;
    for (let k = 0; k < 3; k++) out.normal[i * 3 + k] /= l;
    // It hangs on the bones the neck hangs on there, or the two part where the bones are stretched.
    const bones = new Map<number, number>();
    const hang = (of: MeshData, v: number, share: number) => {
      for (let j = v * 4; j < v * 4 + 4; j++)
        bones.set(of.joints[j], (bones.get(of.joints[j]) ?? 0) + share * of.weights[j]);
    };
    hang(m, i, 1 - w);
    at.forEach((v, c) => hang(body, v, w * near.weights[c]));
    const four = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = four.reduce((s, [, x]) => s + x, 0);
    for (let j = 0; j < 4; j++) {
      out.joints[i * 4 + j] = four[j]?.[0] ?? 0;
      out.weights[i * 4 + j] = (four[j]?.[1] ?? 0) / sum;
    }
  }
  return without(out, (x, y, z) => over(x, y, z) < THROAT.under);
}

/** The ears lie beyond this distance from the middle (m), and the mesh is cut along it. */
const EAR_OUT = 0.096;

/** The regions of the common head, but for the ears, which stand out of a wider one, and the hairline. */
function shapeOf(frame: BodyFrame, rig: Rig): HeadShape {
  const [, y, z] = FACE_LANDMARKS[frame].skull;
  const o = rig.index('Head') * 3;
  const [up, front] = [y - rig.restModelT[o + 1], z - rig.restModelT[o + 2]];
  return {
    ...HEAD_SHAPE[frame],
    // Farther back than the common one, or its edge is seen in a wide hood.
    hairline: HEAD_SHAPE[frame].hairline.map(([h, d]) => [h, d - 0.04] as const),
    ear: {
      out: EAR_OUT,
      low: up - 0.105,
      high: up + 0.005,
      back: front - 0.05,
      front: front + 0.03,
    },
  };
}

/** The lines of the body, with the neck's reaching out to the ears: farther they are a shoulder's. */
const wideLines = (l: RegionLines): RegionLines => ({ ...l, neck: { ...l.neck, half: 0.15 } });

/** The pack's eyes, brought to the head's sockets. */
function eyesOf(eyes: MeshData, frame: BodyFrame): MeshData {
  const from = FACE_LANDMARKS[frame];
  const to = firbolgMarks(frame);
  const k = EYE_RADIUS / from.eyeRadius;
  const position = eyes.position.slice();
  for (let i = 0; i < position.length; i += 3) {
    const side = position[i] > 0 ? 1 : -1;
    for (let c = 0; c < 3; c++) {
      const sign = c === 0 ? side : 1;
      position[i + c] = sign * to.eye[c] + k * (position[i + c] - sign * from.eye[c]);
    }
  }
  return { ...eyes, position };
}

export interface Firbolg {
  images: Images;
  meshes: NamedMesh[];
  records: SkinnedRecord[];
}

/** `bodies` are the common ones with their eyes, `source` where those eyes come from. */
export async function makeFirbolg(
  bodies: Bodies,
  source: (frame: BodyFrame) => SkinnedRecord['source'],
  log: (line: string) => void = () => undefined,
): Promise<Firbolg> {
  const raw: { frame: BodyFrame; head: MeshData; brows: MeshData }[] = [];
  for (const frame of BODY_FRAMES) {
    const [, y, z] = FACE_LANDMARKS[frame].skull;
    const stand = { rig: bodies[frame].rig } as Parameters<typeof skinOf>[1];
    const box = (low: number) =>
      [
        [-0.17, y - low, z - 0.13],
        [0.17, y + 0.11, z + 0.19],
      ] as const;
    const m = firbolgMarks(frame);
    const care = (p: readonly number[]) =>
      Math.hypot(p[0] * 0.8, (p[1] - m.mouth[1]) * 1.6, p[2] - m.mouth[2]) < 0.045
        ? 4
        : p[2] > m.eye[2] - 0.02 && p[1] < m.brow[1] + 0.01
          ? 2.4
          : Math.abs(p[0]) > 0.09
            ? 1.6
            : 0.9;
    const head = await skinOf(firbolgForms(frame), stand, box(0.23), 0.0018, 3600, care);
    const brows = await skinOf(browForms(frame), stand, box(0.05), 0.0016, TRIANGLES.brows[0]);
    raw.push({ frame, head: throat(head, frame, bodies[frame]), brows });
  }
  const {
    meshes: laid,
    perMeter,
    charts,
  } = layOut(
    raw.flatMap(({ frame, head, brows }) => {
      const { skull } = FACE_LANDMARKS[frame];
      return [
        // The face finer than the scalp.
        {
          mesh: head,
          size: (_x: number, _y: number, z: number) => (z > skull[2] + 0.03 ? 1 : 0.6),
        },
        { mesh: brows, size: () => 0.8 },
      ];
    }),
    SIZE,
    SIZE,
  );
  log(`firbolg: ${charts} charts, ${perMeter.toFixed(0)} texels a meter`);
  const images = blank(SIZE);
  const meshes: NamedMesh[] = [];
  const records: SkinnedRecord[] = [];
  for (const [i, { frame }] of raw.entries()) {
    const { rig, eyes } = bodies[frame];
    const line = regionLines(rig, frame).chin;
    const [head, brows] = [laid[i * 2], laid[i * 2 + 1]];
    bakeSheet(images, head, firbolgForms(frame), skinPaint(frame, plane(line.point, line.up)));
    bakeSheet(images, brows, browForms(frame), browPaint);
    const own = { pack: 'nornir', file: `${FOLDER}/head.ts` };
    for (const [part, mesh, texture, from] of [
      [
        'head',
        cutRegions(
          cutAlong(head, (x) => Math.abs(x) - EAR_OUT, 0.001),
          rig,
          wideLines(regionLines(rig, frame)),
          shapeOf(frame, rig),
        ),
        'firbolg',
        own,
      ],
      ['eyes', eyesOf(eyes, frame), HEAD_SET, source(frame)],
      ['brows', brows, 'firbolg', own],
    ] as const) {
      const levels = (
        await levelsOf(
          mesh,
          TRIANGLES[part].map((n, k) => ({ triangles: n, rough: k === 2 })),
        )
      ).map((l) =>
        // Thinning moves the surface by more than the throat is off the neck.
        part === 'head' ? throat(l.mesh, frame, bodies[frame]) : l.mesh,
      );
      const id = `firbolg.${part}.${frame}`;
      meshes.push({ id, levels });
      records.push({
        id,
        frame,
        kind: 'extra',
        part: `firbolg.${part}`,
        texture,
        build: false,
        triangles: levels.map(triangleCount),
        doubleSided: false,
        source: from,
      });
    }
  }
  bleed(images);
  return { images, meshes, records };
}

export async function writeFirbolgImages(images: Images, folder: string): Promise<number> {
  return (
    (await writeWebp(images.mask, join(folder, FIRBOLG_TEXTURE.mask), 'painted')) +
    (await writeWebp(images.surface, join(folder, FIRBOLG_TEXTURE.surface), 'relief'))
  );
}
