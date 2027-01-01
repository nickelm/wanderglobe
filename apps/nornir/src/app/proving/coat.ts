/**
 * An animal's coat (WP-3.22c), painted in code: the pack's animals have one flat color to a part. Each
 * corner gets a broad shade when the model loads, a darker back over a paler belly with soft blotches, and
 * its place at rest, by which the material draws strands that lie along the body and down the legs. The
 * strands fade out within a few meters, where they would be finer than a pixel. Eyes, horns and hooves
 * have none.
 */
import { BufferAttribute, Material, Mesh, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node, Object3D } from 'three/webgpu';
import { attribute, clamp, float, mix, mx_noise_float, positionView, vec3 } from 'three/tsl';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** The materials of the pack's files that are fur or hair. */
const FUR = new Set([
  ...['Main', 'Main_Light', 'Main_Dark', 'Hair', 'Grey'],
  // The stag's: its coat, its pale parts and its brow.
  ...['Material', 'Material.003', 'Material.010'],
]);

export const COAT = {
  /** How much darker the back is and paler the belly, and how deep the blotches go. */
  back: 0.3,
  belly: 0.35,
  blotch: 0.14,
  /** How deep the tufts go, a brush's width each, that are seen from afar. */
  tuft: 0.42,
  /** How deep the strands go, and from where to where they fade out (m). */
  strand: 0.34,
  near: 5,
  far: 16,
} as const;

/** A smooth value in -1..1 for a place (m), without a random number: three waves that never meet. */
const blotch = ({ x, y, z }: Vector3): number =>
  (Math.sin(x * 9 + 4 * y) + Math.sin(y * 11 - 5 * z + 1) + Math.sin(z * 7 + 3 * x + 2)) / 3;

/** Writes `color`, the broad shade, and `coat`, the place at rest (m) and whether it is fur. */
export function giveCoat(root: Object3D, scale: number): void {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry as BufferGeometry;
    const fur = o.material instanceof Material && FUR.has(o.material.name);
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    const color = new Float32Array(p.count * 3).fill(1);
    const coat = new Float32Array(p.count * 4);
    const at = new Vector3();
    const up = new Vector3();
    for (let i = 0; i < p.count && fur; i++) {
      at.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).multiplyScalar(scale);
      up.fromBufferAttribute(n, i).transformDirection(o.matrixWorld);
      const shade = up.y > 0 ? -COAT.back * up.y : -COAT.belly * up.y;
      color.fill(1 + shade + COAT.blotch * blotch(at), i * 3, i * 3 + 3);
      coat.set([at.x, at.y, at.z, 1], i * 4);
    }
    g.setAttribute('color', new BufferAttribute(color, 3));
    g.setAttribute('coat', new BufferAttribute(coat, 4));
  });
}

/** What the tufts and strands do to the color at a point: near 1, and 1 where there is no fur. */
export function strands(): V3 {
  const coat = attribute('coat', 'vec4');
  const at = coat.xyz as V3;
  const noise = (x: number, y: number, z: number): F => mx_noise_float(at.mul(vec3(x, y, z))) as F;
  // Long along the body (its nose is +z), and lower down, on the legs, long downward.
  const leg = clamp(float(0.75).sub(at.y).mul(3), 0, 1).mul(0.75) as F;
  const lie = (wide: number, long: number): F =>
    mix(noise(wide, wide, long), noise(wide, long, wide), leg) as F;
  const away = positionView.length() as F;
  const seen = clamp(
    float(COAT.far)
      .sub(away)
      .div(COAT.far - COAT.near),
    0,
    1,
  ) as F;
  const fine = lie(95, 16).add(lie(210, 30).mul(0.6)).mul(seen).mul(COAT.strand);
  const depth = lie(26, 6).mul(COAT.tuft).add(fine);
  return vec3(depth.mul(coat.w).add(1).max(0.3)) as V3;
}
