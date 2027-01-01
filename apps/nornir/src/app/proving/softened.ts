/**
 * Rounds a low-poly model when it loads (WP-3.22c; Niklas, 2027-01-01: "not 100% I like the flat-shaded,
 * faceted look of the animals"). The pack's animals come with a flat normal per face. Here every corner's
 * normal is the mean of the faces that meet there, by the angle each fills, as long as they bend less than
 * the crease: a flank turns round, a horn or a hoof keeps its edge. The parts of a model are weighed
 * together, so that no seam shows where one color meets another. Each triangle is then cut in four, its new
 * corners lifted onto the curve the normals describe (the edges of a PN triangle), so an outline bends too.
 */
import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';

/** The sharpest bend that is still drawn round (degrees). */
export const CREASE = 75;

interface Face {
  normal: Vector3;
  /** The angle it fills at each corner. */
  angle: [number, number, number];
}

const place = (p: Vector3): string =>
  `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`;

/** Rounds every mesh under `root`, `cuts` times cut in four. */
export function soften(root: Object3D, { crease = CREASE, cuts = 1 } = {}): void {
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o);
  });
  let parts = meshes.map((m) =>
    m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(),
  );
  for (let k = 0; k < cuts; k++) {
    normals(parts, crease);
    parts = parts.map(cut);
  }
  normals(parts, crease);
  meshes.forEach((m, i) => {
    m.geometry = parts[i]!;
  });
}

/** Writes `normal`, by the crease, and `round`, the mean at a place whatever the bend. */
function normals(parts: readonly BufferGeometry[], crease: number): void {
  const least = Math.cos((crease * Math.PI) / 180);
  const at = new Map<string, { face: Face; corner: number }[]>();
  const faces = parts.map((g) => {
    const p = g.getAttribute('position');
    const list: Face[] = [];
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((c) => new Vector3().fromBufferAttribute(p, i + c));
      const side = (a: number, b: number) => v[b]!.clone().sub(v[a]!).normalize();
      const face: Face = {
        normal: v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!)).normalize(),
        angle: [
          side(0, 1).angleTo(side(0, 2)),
          side(1, 2).angleTo(side(1, 0)),
          side(2, 0).angleTo(side(2, 1)),
        ],
      };
      list.push(face);
      v.forEach((q, corner) => {
        const key = place(q);
        const here = at.get(key);
        if (here) here.push({ face, corner });
        else at.set(key, [{ face, corner }]);
      });
    }
    return list;
  });
  const q = new Vector3();
  const sum = new Vector3();
  parts.forEach((g, part) => {
    const p = g.getAttribute('position');
    const normal = new Float32Array(p.count * 3);
    const round = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const own = faces[part]![Math.floor(i / 3)]!;
      const here = at.get(place(q.fromBufferAttribute(p, i)))!;
      for (const [to, limit] of [
        [normal, least],
        [round, -2],
      ] as const) {
        sum.set(0, 0, 0);
        for (const { face, corner } of here)
          if (face.normal.dot(own.normal) >= limit)
            sum.addScaledVector(face.normal, face.angle[corner]!);
        // A sheet seen from both sides has no mean: it keeps its face's.
        if (sum.lengthSq() < 1e-8) sum.copy(own.normal);
        sum.normalize().toArray(to, i * 3);
      }
    }
    g.setAttribute('normal', new BufferAttribute(normal, 3));
    g.setAttribute('round', new BufferAttribute(round, 3));
  });
}

/** Each triangle as four. */
function cut(g: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  const p = g.getAttribute('position');
  const n = g.getAttribute('round');
  const count = p.count * 4;
  // By corner of the four: its two ends, which are one where it is a corner of the whole.
  const ends = [
    [0, 0, 0, 1, 2, 0],
    [0, 1, 1, 1, 1, 2],
    [2, 0, 1, 2, 2, 2],
    [0, 1, 1, 2, 2, 0],
  ];
  const each = (write: (to: number, a: number, b: number) => void): void => {
    let to = 0;
    for (let i = 0; i < p.count; i += 3)
      for (const t of ends) for (let c = 0; c < 6; c += 2) write(to++, i + t[c]!, i + t[c + 1]!);
  };
  const position = new Float32Array(count * 3);
  const a = new Vector3();
  const b = new Vector3();
  const na = new Vector3();
  const nb = new Vector3();
  const side = new Vector3();
  each((to, i, j) => {
    a.fromBufferAttribute(p, i);
    if (i !== j) {
      b.fromBufferAttribute(p, j);
      na.fromBufferAttribute(n, i);
      nb.fromBufferAttribute(n, j);
      side.subVectors(b, a);
      const [ka, kb] = [side.dot(na), -side.dot(nb)];
      a.add(b)
        .multiplyScalar(0.5)
        .addScaledVector(na, -ka / 8)
        .addScaledVector(nb, -kb / 8);
    }
    a.toArray(position, to * 3);
  });
  out.setAttribute('position', new BufferAttribute(position, 3));
  const joints = g.getAttribute('skinIndex');
  const weights = g.getAttribute('skinWeight');
  if (joints && weights) {
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    each((to, i, j) => {
      const shares = new Map<number, number>();
      for (const v of [i, j])
        for (let c = 0; c < 4; c++) {
          const bone = joints.getComponent(v, c);
          shares.set(bone, (shares.get(bone) ?? 0) + weights.getComponent(v, c) / 2);
        }
      const most = [...shares].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 4);
      const all = most.reduce((s, [, w]) => s + w, 0) || 1;
      most.forEach(([bone, w], c) => {
        index[to * 4 + c] = bone;
        weight[to * 4 + c] = w / all;
      });
    });
    out.setAttribute('skinIndex', new BufferAttribute(index, 4));
    out.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  }
  return out;
}
