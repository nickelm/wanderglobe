/** The amber ring at the foot of the player's target. */
import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';

const FLAT = new Vector3(0, 0, 1);

const AMBER = 0xffb347;

export class TargetRing {
  private readonly ring = new Mesh(
    new RingGeometry(0.55, 0.68, 32),
    new MeshBasicNodeMaterial({
      color: new Color(AMBER),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    }),
  );

  private readonly normal = new Vector3();
  private readonly turn = new Quaternion();

  constructor() {
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.05;
    this.ring.renderOrder = 3;
  }

  /** Hangs it from a figure's root, at its feet and turned as it is; null takes it away. */
  show(root: Object3D | null | undefined): void {
    if (!root) this.ring.removeFromParent();
    else if (this.ring.parent !== root) root.add(this.ring);
  }

  /** Lays it on ground with this normal, once its root has been turned. */
  lie({ x, y, z }: Readonly<Vec3d>): void {
    const { parent } = this.ring;
    if (!parent) return;
    this.normal.set(x, y, z).applyQuaternion(this.turn.copy(parent.quaternion).invert());
    this.ring.quaternion.setFromUnitVectors(FLAT, this.normal);
  }
}
