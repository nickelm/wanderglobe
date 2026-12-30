/**
 * Faces (P-051): the displacement field over the committed heads. No face may fold the mesh,
 * squash an eye, tear the hair from the skin or move anything under the neck.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '@nickelm/wanderglobe/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { FACE_SLIDERS, faceOf, randomAppearance } from '../src/game/character/appearance';
import {
  deformFace,
  FACE_FEATURES,
  FACE_LANDMARKS,
  FACE_SHAPES,
  faceField,
  fitToHead,
} from '../src/game/character/face';
import type { Face, HeadId, HeadMarks } from '../src/game/character/face';
import type { CharacterManifest } from '../src/game/character/manifest';
import { BODY_FRAMES, PEOPLES } from '../src/game/character/peoples';
import type { BodyFrame } from '../src/game/character/peoples';
import { BODY_REGIONS } from '../src/game/items';
import { readFrame } from '../tools/characters/skinGlb';
import type { MeshData } from '../tools/characters/skinMesh';

const FOLDER = join(import.meta.dirname, '../assets/characters');
const meshes = {} as Record<BodyFrame, Map<string, MeshData>>;
beforeAll(async () => {
  const manifest = JSON.parse(
    readFileSync(join(FOLDER, 'manifest.json'), 'utf8'),
  ) as CharacterManifest;
  for (const frame of BODY_FRAMES) meshes[frame] = await readFrame(manifest, frame);
}, 60_000);

type Head = BodyFrame | HeadMarks;
const HEADS: readonly Head[] = [...BODY_FRAMES, 'troll', 'firbolg.masculine', 'firbolg.feminine'];
/** The frame a head is on, and whose it is where it is no frame's own. */
const frameOf = (head: Head): BodyFrame => (head.endsWith('feminine') ? 'feminine' : 'masculine');
const headId = (head: Head): HeadId | undefined =>
  head === 'troll' ? 'troll' : head.startsWith('firbolg') ? 'firbolg' : undefined;

/** A part of a head: the troll's are its own, on the one frame it has. */
const part = (head: Head, kind: string): MeshData | undefined => {
  const [frame, id] = [frameOf(head), headId(head)];
  const own = id === 'firbolg' && kind === 'body' ? 'head' : kind;
  return meshes[frame].get(id ? `${id}.${own}.${frame}` : `${kind}.${frame}`);
};

/** The shapes as they are, and people of that head with their sliders drawn, some at their ends. */
function faces(head: Head): [string, Face][] {
  const id = headId(head);
  const own = id ? { head: id } : {};
  const drawn = PEOPLES.filter((p) => p.head === id).flatMap((p) => {
    const r = rng(1983, `faces/${p.id}`);
    return Array.from({ length: 24 }, (_, i): [string, Face] => {
      const a = randomAppearance(r, p);
      if (i % 2) for (const s of FACE_SLIDERS) a.features[s] = r.chance(0.5) ? 1 : -1;
      return [`${p.id}/${a.face}/${i}`, faceOf(a, p)];
    });
  });
  return [...FACE_SHAPES.map((s): [string, Face] => [s.id, { ...s.face, ...own }]), ...drawn];
}

/** The part of a mesh on the head: triangles whose corners all lie over the neck. */
function headTriangles(m: MeshData, floor: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < m.index.length; t += 3)
    if ([0, 1, 2].every((k) => m.position[m.index[t + k] * 3 + 1] > floor)) out.push(t);
  return out;
}

const cross = (p: Float32Array, index: ArrayLike<number>, t: number): number[] => {
  const [a, b, c] = [0, 1, 2].map((k) => index[t + k] * 3);
  const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]);
  const v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

describe('the shapes', () => {
  it('are at least six, named apart, within the range, and clearly different', () => {
    expect(FACE_SHAPES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(FACE_SHAPES.map((s) => s.id)).size).toBe(FACE_SHAPES.length);
    for (const { face } of FACE_SHAPES)
      for (const [k, v] of Object.entries(face)) {
        expect(FACE_FEATURES).toContain(k);
        expect(Math.abs(Number(v))).toBeLessThanOrEqual(1);
      }
    for (const [i, a] of FACE_SHAPES.entries())
      for (const b of FACE_SHAPES.slice(i + 1)) {
        const apart = FACE_FEATURES.reduce(
          (sum, k) => sum + ((a.face[k] ?? 0) - (b.face[k] ?? 0)) ** 2,
          0,
        );
        expect(Math.sqrt(apart), `${a.id} and ${b.id}`).toBeGreaterThan(1.2);
      }
  });
});

/** The longest side (m) of the triangle that starts at `t`. */
const longest = (m: MeshData, t: number) => {
  const at = (v: number, k: number) => m.position[m.index[t + (v % 3)] * 3 + k];
  return Math.max(
    ...[0, 1, 2].map((v) => Math.hypot(...[0, 1, 2].map((k) => at(v + 1, k) - at(v, k)))),
  );
};

describe.each(HEADS)('on the %s head', (head) => {
  const frame = frameOf(head);
  const marks = FACE_LANDMARKS[head];
  const { size = 1 } = marks;

  it('has its landmarks on the mesh', () => {
    const { position } = part(head, 'body')!;
    const near = (p: readonly number[]) => {
      let d = Infinity;
      for (let i = 0; i < position.length; i += 3)
        d = Math.min(d, Math.hypot(...[0, 1, 2].map((k) => position[i + k] - p[k])));
      return d;
    };
    for (const k of ['noseTip', 'nasion', 'noseWing', 'mouth', 'mouthCorner', 'chin'] as const)
      expect(near(marks[k]), k).toBeLessThan(0.009 * size);
    for (const k of ['jawCorner', 'cheekbone', 'cheek', 'ear', 'earTip', 'forehead'] as const)
      expect(near(marks[k]), k).toBeLessThan(0.016 * size);
    // The eye's middle and radius, off the left eye.
    const eyes = part(head, 'eyes')!.position;
    const low = [9, 9, 9];
    const high = [-9, -9, -9];
    for (let i = 0; i < eyes.length; i += 3)
      if (eyes[i] > 0)
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k], eyes[i + k]);
          high[k] = Math.max(high[k], eyes[i + k]);
        }
    for (let k = 0; k < 3; k++) {
      expect((low[k] + high[k]) / 2).toBeCloseTo(marks.eye[k], 2.9);
      expect((high[k] - low[k]) / 2).toBeCloseTo(marks.eyeRadius, 2.7);
    }
  });

  it('folds under no face: the space keeps its sense, and so does every triangle', () => {
    const d = new Float64Array(12);
    const floor = marks.chin[1] - 0.06 * size;
    for (const [name, face] of faces(head)) {
      const field = faceField(marks, face);
      let least = Infinity;
      for (const id of ['body', 'eyes', 'brows']) {
        const m = part(head, id);
        if (!m) continue;
        for (let i = 0; i < m.position.length; i += 3) {
          if (m.position[i + 1] < floor) continue;
          field.at(m.position[i], m.position[i + 1], m.position[i + 2], d);
          const [a, b, c, e, f, g, h, k, l] = [
            1 + d[3],
            d[4],
            d[5],
            d[6],
            1 + d[7],
            d[8],
            d[9],
            d[10],
            1 + d[11],
          ];
          least = Math.min(least, a * (f * l - g * k) - b * (e * l - g * h) + c * (e * k - f * h));
        }
      }
      expect(least, name).toBeGreaterThan(0.12);
      const m = part(head, 'body')!;
      const p = m.position.slice();
      const n = m.normal.slice();
      deformFace(p, n, frame, face);
      let turned = 0;
      for (const t of headTriangles(m, floor)) {
        // Against its corners' normals: a triangle that turned over looks the other way.
        const before = cross(m.position, m.index, t);
        // Nobody sees a sliver less than a millimeter across.
        if (Math.hypot(...before) / longest(m, t) < 1e-3) continue;
        const after = cross(p, m.index, t);
        const facing = (c: number[], q: Float32Array) =>
          [0, 1, 2].reduce(
            (s, v) => s + [0, 1, 2].reduce((w, k) => w + c[k] * q[m.index[t + v] * 3 + k], 0),
            0,
          ) / Math.hypot(...c);
        if (facing(before, m.normal) > 0.6 && facing(after, n) < 0) turned++;
      }
      // The closed lips have a triangle in their crease that a broad smile may turn, unseen.
      expect(turned, name).toBeLessThanOrEqual(1);
    }
  });

  it('keeps the eyes round', () => {
    const m = part(head, 'eyes')!;
    for (const [name, face] of faces(head)) {
      const p = m.position.slice();
      deformFace(p, null, frame, face);
      for (const side of [1, -1]) {
        const c = [0, 0, 0];
        let n = 0;
        const own: number[] = [];
        for (let i = 0; i < p.length; i += 3) if (m.position[i] * side > 0) own.push(i);
        const d = new Float64Array(12);
        faceField(marks, face).at(marks.eye[0] * side, marks.eye[1], marks.eye[2], d);
        for (let k = 0; k < 3; k++) c[k] = marks.eye[k] * (k ? 1 : side) + d[k];
        let most = 0;
        for (const i of own) {
          const r0 = Math.hypot(
            m.position[i] - marks.eye[0] * side,
            m.position[i + 1] - marks.eye[1],
            m.position[i + 2] - marks.eye[2],
          );
          const r = Math.hypot(p[i] - c[0], p[i + 1] - c[1], p[i + 2] - c[2]);
          most = Math.max(most, Math.abs(r / r0 / (1 + 0.26 * (face.eyeSize ?? 0)) - 1));
          n++;
        }
        expect(n).toBeGreaterThan(20);
        expect(most, name).toBeLessThan(1e-3);
      }
    }
  });

  it('is the same on both sides, moves nothing under the neck, and leaves no NaN', () => {
    const out = new Float64Array(12);
    const other = new Float64Array(12);
    for (const [name, face] of faces(head)) {
      const field = faceField(marks, face);
      field.at(0.04, marks.mouth[1], marks.mouth[2] - 0.02, out);
      field.at(-0.04, marks.mouth[1], marks.mouth[2] - 0.02, other);
      expect(out[0] + other[0], name).toBeCloseTo(0, 12);
      expect(out[1] - other[1], name).toBeCloseTo(0, 12);
      const m = part(head, 'body')!;
      const p = m.position.slice();
      const n = m.normal.slice();
      deformFace(p, n, frame, face);
      let low = 0;
      let bad = 0;
      for (let i = 0; i < p.length; i++) {
        if (!Number.isFinite(p[i]) || !Number.isFinite(n[i])) bad++;
        const y = m.position[i - (i % 3) + 1];
        if (y < marks.chin[1] - 0.075 * size) low = Math.max(low, Math.abs(p[i] - m.position[i]));
      }
      expect(bad, name).toBe(0);
      expect(low, name).toBeLessThan(1e-6);
    }
  });

  it('turns the normals with the surface', () => {
    // On a grid over the cheek, against the normal of the moved patch.
    const face = faces(head).find(([id]) => id === 'broad')![1];
    const h = 1e-4;
    for (let i = 0; i < 40; i++) {
      const at = [0.02 + 0.001 * i, marks.cheek[1] - 0.02 + 0.001 * i, marks.cheek[2]];
      const p = Float32Array.from([...at, at[0] + h, at[1], at[2], at[0], at[1] + h, at[2]]);
      const n = Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]);
      const wide = Float64Array.from(p);
      const field = faceField(marks, face);
      const d = new Float64Array(12);
      for (let k = 0; k < 9; k += 3) {
        field.at(p[k], p[k + 1], p[k + 2], d);
        for (let j = 0; j < 3; j++) wide[k + j] += d[j];
      }
      deformFace(p, n, frame, face);
      const c = cross(wide as unknown as Float32Array, [0, 1, 2], 0);
      const l = Math.hypot(...c);
      expect((c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) / l).toBeGreaterThan(0.99);
    }
  });

  it('does nothing for a face without features', () => {
    const p = Float32Array.from([...marks.noseTip]);
    deformFace(p, null, frame, {});
    expect(p).toEqual(Float32Array.from([...marks.noseTip]));
  });
});

describe.each(BODY_FRAMES)('hair on the firbolg’s head, %s', (frame) => {
  it.each(['parted', 'buzzed', 'long', 'buns'])('covers the scalp at the back: %s', (style) => {
    const head = part(`firbolg.${frame}`, 'body')!;
    const hair = meshes[frame].get(`${style}.${frame}`)!;
    const p = hair.position.slice();
    fitToHead(p, null, frame, 'firbolg');
    const { skull } = FACE_LANDMARKS[`firbolg.${frame}`];
    const corner = (i: number) => [0, 1, 2].map((k) => p[hair.index[i] * 3 + k] - skull[k]);
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const by = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const tris = Array.from({ length: hair.index.length / 3 }, (_, t) => {
      const [a, b, c] = [corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2)];
      return { a, b, c, n: [by(a, b), by(b, c), by(c, a)], volume: dot(a, by(b, c)) };
    });
    let seen = 0;
    let bare = 0;
    for (let i = 0; i < head.position.length; i += 3) {
      const v = [0, 1, 2].map((k) => head.position[i + k] - skull[k]);
      // The back of the skull, over the ears and off the crown's parting.
      if (v[2] > -0.05 || v[1] < -0.01 || v[1] > 0.05) continue;
      seen++;
      // Out from the skull's middle, the hair is met after the skin.
      let out = 0;
      for (const { n, volume } of tris) {
        const w = n.map((m) => dot(m, v));
        if (!w.every((x) => x >= 0) && !w.every((x) => x <= 0)) continue;
        out = Math.max(out, volume / (w[0] + w[1] + w[2]));
      }
      if (out < 1) bare++;
    }
    expect(seen).toBeGreaterThan(40);
    expect(bare / seen).toBeLessThan(0.05);
  });
});

describe.each(BODY_FRAMES)('the firbolg’s ears, %s', (frame) => {
  it('come off whole under a hood, and nothing else with them', () => {
    const { position, region, index } = part(`firbolg.${frame}`, 'body')!;
    const ears = BODY_REGIONS.indexOf('ears');
    const { ear } = FACE_LANDMARKS[`firbolg.${frame}`];
    let hidden = 0;
    for (let t = 0; t < index.length; t += 3) {
      const corners = [0, 1, 2].map((k) => index[t + k] * 3);
      const middle = [0, 1, 2].map((k) => corners.reduce((s, i) => s + position[i + k] / 3, 0));
      const out = Math.min(...corners.map((i) => Math.abs(position[i])));
      const near = Math.hypot(middle[1] - ear[1], middle[2] - ear[2]);
      if (region![index[t]] === ears) {
        hidden++;
        expect(near).toBeLessThan(0.08);
      } else if (near < 0.08) expect(out).toBeLessThan(0.099);
    }
    expect(hidden).toBeGreaterThan(100);
  });
});
