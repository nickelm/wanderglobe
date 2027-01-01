/**
 * The plain figures of the fight in the world's light (WP-3.22b): the vargar, the bjära, the stand-ins,
 * the dust and the tufts are made with three's own `MeshLambertNodeMaterial`, which knows the proving
 * ground's sun and nothing of the engine's sky. Here each of their meshes is given the engine's entity
 * material, which goes on reading the color, the glow and the opacity of the one it was made with, so a
 * figure flashes and fades as it always did.
 *
 * All flat meshes share one material: what differs between them is asked of the mesh before it is drawn.
 */
import { Color, Mesh, MeshLambertNodeMaterial } from 'three/webgpu';
import type { Material, Node, Object3D } from 'three/webgpu';
import {
  attribute,
  cameraWorldMatrix,
  float,
  normalize,
  normalWorld,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { entityMaterial } from '@nickelm/wanderglobe/render';
import type { PlanetLighting } from '@nickelm/wanderglobe/render';
import { bounced } from '../character/bounce';
import { strands } from '../proving/coat';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Gives every mesh under `root` the world's light. */
export type Relight = (root: Object3D) => void;

const made = (o: Object3D | null | undefined): MeshLambertNodeMaterial | undefined =>
  o?.userData.madeWith as MeshLambertNodeMaterial | undefined;

export function worldLit(lighting: PlanetLighting): Relight {
  const color = uniform(new Color()).onObjectUpdate((f, u) =>
    u.value.copy(made(f.object)?.color ?? u.value),
  ) as unknown as V3;
  const glow = uniform(new Color()).onObjectUpdate((f, u) =>
    u.value.copy(made(f.object)?.emissive ?? u.value),
  ) as unknown as V3;
  const opacity = uniform(1).onObjectUpdate((f) => made(f.object)?.opacity ?? 1) as unknown as F;
  /** One for the plain meshes of each side and kind of color. */
  const shared = new Map<string, Material>();

  const plain = (from: MeshLambertNodeMaterial): Material => {
    const { side, vertexColors, flatShading } = from;
    const furred = !!from.userData.strands;
    const key = `${side}${vertexColors}${flatShading}${furred}`;
    let m = shared.get(key);
    if (!m) {
      const tint = vertexColors ? (attribute('color', 'vec3') as unknown as V3) : vec3(1);
      const albedo = color.mul(furred ? tint.mul(strands()) : tint) as unknown as V3;
      const lit = entityMaterial(lighting, { albedo, opacity, side });
      const thrown = bounced(lighting, albedo, normalWorld as unknown as V3);
      lit.colorNode = (lit.colorNode as V3).add(thrown).add(glow);
      // Seen by the builder alone: the basic material has no such field of its own.
      (lit as unknown as { flatShading: boolean }).flatShading = flatShading;
      shared.set(key, (m = lit));
    }
    return m;
  };

  /** One with nodes of its own: the dust, which is seen through, and the tufts. */
  const own = (from: MeshLambertNodeMaterial): Material => {
    const { colorNode, emissiveNode, normalNode, opacityNode, positionNode } = from;
    const tint = from.vertexColors ? (attribute('color', 'vec3') as unknown as V3) : vec3(1);
    const lit = entityMaterial(lighting, {
      albedo: (colorNode as V3 | null) ?? (color.mul(tint) as unknown as V3),
      // Theirs are in the eye's frame.
      ...(normalNode
        ? { normal: normalize(cameraWorldMatrix.mul(vec4(normalNode as V3, 0)).xyz) as V3 }
        : {}),
      side: from.side,
    });
    if (emissiveNode) lit.colorNode = (lit.colorNode as V3).add(emissiveNode as V3);
    if (positionNode) lit.positionNode = positionNode;
    lit.transparent = from.transparent;
    lit.depthWrite = from.depthWrite;
    lit.opacityNode = (opacityNode as F | null) ?? float(1);
    return lit;
  };

  return (root) =>
    root.traverse((o) => {
      if (!(o instanceof Mesh) || !(o.material instanceof MeshLambertNodeMaterial)) return;
      const from = o.material;
      o.userData.madeWith = from;
      const nodes = from.colorNode ?? from.normalNode ?? from.positionNode ?? from.opacityNode;
      // An animal's strands are no nodes of its own: every coat has the same.
      o.material = nodes && !from.userData.strands ? own(from) : plain(from);
    });
}
