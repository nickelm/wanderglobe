/**
 * How many layers of a crown a pixel is drawn, counted on the CPU: the trees' triangles through the
 * camera in the order they are drawn, one sample a pixel, with the cards turned and cut as
 * `grownTree.ts` does. A GPU's own counters are not at hand here, and blending cannot count what a
 * cut leaf costs: its fragment runs, and then writes no depth. The ground hides nothing and the wind
 * is still; MSAA, which runs the edges' fragments more than once, is left out.
 */
import { Vector3 } from 'three/webgpu';
import type { Matrix4, Mesh, PerspectiveCamera } from 'three/webgpu';
import { CARD_REACH } from '../src/render/common/models/treeKit';
import { CARD_EASE } from '../src/render/world/forest/grownTree';
import type { LeafAtlas } from '../src/workers/leafKit';
import { LEAF_CUT } from '../src/workers/leafKit';

/** Averages over the pixels that show the trees in the end. */
export interface Layers {
  /** Pixels that show the trees. */
  covered: number;
  /** Fragments made, whatever hides them. */
  drawn: number;
  /** Fragments whose shader runs: not behind what is already drawn, cut leaves among them. */
  run: number;
  /** Fragments that are lit: those runs that are not cut. */
  lit: number;
}

const V = () => new Vector3();

export function crownLayers(
  camera: PerspectiveCamera,
  meshes: readonly Mesh[],
  atlas: LeafAtlas | null,
  width: number,
  height: number,
  farFirst = false,
): Layers {
  camera.updateMatrixWorld();
  const depth = new Float64Array(width * height).fill(Infinity);
  const seen = new Uint8Array(width * height);
  let [drawn, run, lit] = [0, 0, 0];
  const project: Matrix4 = camera.projectionMatrix;
  const k = [project.elements[0]!, project.elements[5]!];
  for (const mesh of farFirst ? [...meshes].reverse() : meshes) {
    const g = mesh.geometry;
    const attr = (name: string) => g.getAttribute(name);
    const [pos, base, iUp, params] = ['position', 'iBase', 'iUp', 'iParams'].map(attr);
    const cards = g.hasAttribute('card');
    const n = pos!.count;
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
    const count = (g as unknown as { instanceCount: number }).instanceCount;
    const sx = new Float64Array(n);
    const sy = new Float64Array(n);
    const sz = new Float64Array(n);
    const face = new Float64Array(n).fill(1);
    for (let k0 = 0; k0 < count; k0++) {
      const t = farFirst ? count - 1 - k0 : k0;
      const up = V().fromBufferAttribute(iUp!, t).normalize();
      const t0 = up
        .clone()
        .cross(new Vector3(0.0001, 1, 0.0002))
        .normalize();
      const t1 = V().crossVectors(up, t0);
      const [scale, angle] = [params!.getY(t), params!.getZ(t)];
      const ax = t0.clone().multiplyScalar(Math.cos(angle)).addScaledVector(t1, Math.sin(angle));
      const az = t1.clone().multiplyScalar(Math.cos(angle)).addScaledVector(t0, -Math.sin(angle));
      const foot = V().fromBufferAttribute(base!, t).add(mesh.position);
      const world = (v: Vector3) =>
        foot
          .clone()
          .addScaledVector(ax, v.x * scale)
          .addScaledVector(up, v.y * scale)
          .addScaledVector(az, v.z * scale);
      for (let i = 0; i < n; i++) {
        const p = V().fromBufferAttribute(pos!, i);
        if (cards && attr('offset').getW(i) > 0.5) {
          const arm = V()
            .fromBufferAttribute(attr('offset') as never, i)
            .multiplyScalar(CARD_REACH);
          const mid = p.clone().sub(arm);
          const normal = V()
            .fromBufferAttribute(attr('card') as never, i)
            .normalize();
          const rel = world(mid).negate();
          const view = new Vector3(rel.dot(ax), rel.dot(up), rel.dot(az)).normalize();
          const c = normal.dot(view);
          const a = Math.min(1, Math.abs(c));
          const eased = a ** CARD_EASE.ease;
          const turn = Math.acos(a) - Math.acos(eased);
          const w = view.multiplyScalar(c < 0 ? -1 : 1).addScaledVector(normal, -a);
          w.divideScalar(Math.max(w.length(), 1e-4));
          const along = arm.dot(w);
          arm.addScaledVector(w, (Math.cos(turn) - 1) * along);
          arm.addScaledVector(normal, -Math.sin(turn) * along);
          p.copy(mid).add(arm);
          face[i] = eased;
        }
        const q = world(p).applyMatrix4(camera.matrixWorldInverse);
        sz[i] = -q.z;
        sx[i] = (0.5 + (0.5 * k[0]! * q.x) / -q.z) * width;
        sy[i] = (0.5 - (0.5 * k[1]! * q.y) / -q.z) * height;
      }
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
        if (sz[a]! < camera.near || sz[b]! < camera.near || sz[c]! < camera.near) continue;
        const area = (sx[b]! - sx[a]!) * (sy[c]! - sy[a]!) - (sx[c]! - sx[a]!) * (sy[b]! - sy[a]!);
        if (Math.abs(area) < 1e-9) continue;
        const leaf = cards && attr('offset').getW(a) > 0.5;
        const [x0, x1] = span(sx[a]!, sx[b]!, sx[c]!, width);
        const [y0, y1] = span(sy[a]!, sy[b]!, sy[c]!, height);
        const uv = leaf ? attr('leafUv') : null;
        let level = 0;
        if (uv && atlas) {
          const texels =
            Math.abs(
              (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) -
                (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a)),
            ) *
            atlas.size ** 2;
          level = Math.round(0.5 * Math.log2(Math.max(1, texels / Math.abs(area))));
          level = Math.min(atlas.mips.length - 1, level);
        }
        const fade = Math.min(
          1,
          Math.max(0, (face[a]! - CARD_EASE.fade[0]) / (CARD_EASE.fade[1] - CARD_EASE.fade[0])),
        );
        const gone = leaf ? (1 - fade * fade * (3 - 2 * fade)) * 0.55 : 0;
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const [px, py] = [x + 0.5, y + 0.5];
            const wb =
              ((px - sx[a]!) * (sy[c]! - sy[a]!) - (sx[c]! - sx[a]!) * (py - sy[a]!)) / area;
            const wc =
              ((sx[b]! - sx[a]!) * (py - sy[a]!) - (px - sx[a]!) * (sy[b]! - sy[a]!)) / area;
            const wa = 1 - wb - wc;
            if (wa < 0 || wb < 0 || wc < 0) continue;
            drawn++;
            const inv = wa / sz[a]! + wb / sz[b]! + wc / sz[c]!;
            const z = 1 / inv;
            const at = y * width + x;
            if (z >= depth[at]!) continue;
            run++;
            if (uv && atlas) {
              const on = (get: 'getX' | 'getY') =>
                ((uv[get](a) * wa) / sz[a]! +
                  (uv[get](b) * wb) / sz[b]! +
                  (uv[get](c) * wc) / sz[c]!) *
                z;
              const size = atlas.size >> level;
              const tx = Math.min(size - 1, Math.max(0, Math.floor(on('getX') * size)));
              const ty = Math.min(size - 1, Math.max(0, Math.floor(on('getY') * size)));
              if (atlas.mips[level]![(ty * size + tx) * 4 + 3]! / 255 - gone < LEAF_CUT) continue;
            }
            lit++;
            depth[at] = z;
            seen[at] = 1;
          }
      }
    }
  }
  const covered = seen.reduce((s, v) => s + v, 0);
  const per = Math.max(1, covered);
  return { covered, drawn: drawn / per, run: run / per, lit: lit / per };
}

function span(a: number, b: number, c: number, size: number): [number, number] {
  return [
    Math.max(0, Math.floor(Math.min(a, b, c))),
    Math.min(size - 1, Math.ceil(Math.max(a, b, c))),
  ];
}
