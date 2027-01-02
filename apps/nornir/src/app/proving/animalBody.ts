/**
 * An animal's body as one mesh (WP-3.42). The pack's files have a mesh for each color, and each of those
 * would be drawn for itself. Here they are laid together, every corner in its part's color, so that an
 * animal is one draw and one skeleton. Two are made on loading: the rounded body, and one of the file's own
 * triangles, a quarter as many, for an animal that is far off.
 */
import { BufferAttribute, BufferGeometry, Color, Material, SkinnedMesh } from 'three/webgpu';
import type { Bone, Matrix4, Object3D } from 'three/webgpu';
import { giveCoat } from './coat';
import { soften } from './softened';

/** What one skeleton moves: its bones, and what takes a corner into each bone's frame at rest. */
export interface AnimalBones {
  bones: readonly Bone[];
  inverses: readonly Matrix4[];
}

/** A coat's two colors (sRGB hex). */
export interface Coat {
  main: number;
  light: number;
}

const skinned = (root: Object3D): SkinnedMesh[] => {
  const out: SkinnedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof SkinnedMesh) out.push(o);
  });
  return out;
};

export function bonesOf(root: Object3D): AnimalBones {
  const [first, ...rest] = skinned(root);
  if (!first) throw new Error('The animal has no skin');
  const { bones, boneInverses } = first.skeleton;
  for (const m of rest)
    if (m.skeleton.bones.length !== bones.length || m.skeleton.bones.some((b, i) => b !== bones[i]))
      throw new Error('The parts of an animal hang on different bones');
  return { bones, inverses: boneInverses };
}

const PARTS: Readonly<Record<string, number>> = { Main: 1, Main_Light: 2 };

/** One body: the corners of all its parts, each part's number (`PARTS`) and its color. */
class Joined {
  readonly geometry = new BufferGeometry();
  private readonly part: Uint8Array;
  private readonly shade: Float32Array;
  private readonly own: Float32Array;
  private readonly dyed = new Map<string, BufferGeometry>();

  constructor(root: Object3D, scale: number, cuts: number) {
    const source = root.clone(true);
    // A clone hangs on the bones of the first, and only its corners are read.
    soften(source, { cuts });
    giveCoat(source, scale);
    const meshes = skinned(source);
    const count = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
    this.part = new Uint8Array(count);
    this.own = new Float32Array(count * 3);
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['color', 3],
      ['coat', 4],
      ['skinIndex', 4],
      ['skinWeight', 4],
    ] as const) {
      const all =
        name === 'skinIndex' ? new Uint16Array(count * size) : new Float32Array(count * size);
      let to = 0;
      for (const m of meshes) {
        const from = m.geometry.getAttribute(name);
        for (let i = 0; i < from.count; i++)
          for (let k = 0; k < size; k++) all[to++] = from.getComponent(i, k);
      }
      this.geometry.setAttribute(name, new BufferAttribute(all, size));
    }
    this.shade = this.geometry.getAttribute('color').array as Float32Array;
    let at = 0;
    for (const m of meshes) {
      const material = m.material as Material & { color?: Color };
      const color = material.color ?? new Color(0x777777);
      const n = m.geometry.getAttribute('position').count;
      for (let i = at; i < at + n; i++) color.toArray(this.own, 3 * i);
      this.part.fill(PARTS[material.name] ?? 0, at, at + n);
      at += n;
    }
  }

  /** The body in a coat, or in the file's own; the same one every time. */
  in(coat?: Coat): BufferGeometry {
    const key = coat ? `${coat.main}/${coat.light}` : '';
    let g = this.dyed.get(key);
    if (!g) {
      const { part, own, shade } = this;
      const color = new Float32Array(shade.length);
      const dye = coat && [null, new Color(coat.main), new Color(coat.light)];
      for (let i = 0; i < part.length; i++) {
        const c = dye?.[part[i]!]?.toArray() ?? own.subarray(3 * i, 3 * i + 3);
        for (let k = 0; k < 3; k++) color[3 * i + k] = c[k]! * shade[3 * i + k]!;
      }
      g = new BufferGeometry();
      for (const [name, a] of Object.entries(this.geometry.attributes)) g.setAttribute(name, a);
      g.setAttribute('color', new BufferAttribute(color, 3));
      this.dyed.set(key, g);
    }
    return g;
  }
}

export class AnimalBody {
  readonly triangles: { near: number; far: number };

  private constructor(
    private readonly near: Joined,
    private readonly far: Joined,
  ) {
    const of = (j: Joined) => j.geometry.getAttribute('position').count / 3;
    this.triangles = { near: of(this.near), far: of(this.far) };
  }

  /** Makes both, with a frame between, since each holds the page up for a moment. */
  static async of(root: Object3D, scale: number): Promise<AnimalBody> {
    const far = new Joined(root, scale, 0);
    await new Promise((done) => setTimeout(done, 0));
    return new AnimalBody(new Joined(root, scale, 1), far);
  }

  in(coat?: Coat): { near: BufferGeometry; far: BufferGeometry } {
    return { near: this.near.in(coat), far: this.far.in(coat) };
  }
}
