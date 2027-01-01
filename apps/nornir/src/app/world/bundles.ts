/** The bundles that lie where foes fell (WP-3.39), until somebody takes up what is in them. */
import {
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertNodeMaterial,
  Quaternion,
  Vector2,
  Vector3,
} from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { Relight } from './worldLit';

/** A tied sack's outline, from its bottom up (m). */
const SACK = [
  [0, 0],
  [0.2, 0.02],
  [0.26, 0.12],
  [0.22, 0.24],
  [0.07, 0.33],
  [0.12, 0.42],
  [0, 0.4],
] as const;
const UP = new Vector3(0, 1, 0);

export class Bundles {
  readonly group = new Group();
  private readonly sack = new LatheGeometry(
    SACK.map(([r, h]) => new Vector2(r, h)),
    9,
  );
  private readonly cord = new CylinderGeometry(0.085, 0.085, 0.035, 9);
  private readonly hide = new MeshLambertNodeMaterial({ color: '#7d5f3d', flatShading: true });
  private readonly rope = new MeshLambertNodeMaterial({ color: '#c9b68c', flatShading: true });
  private readonly there = new Map<string, { on: Vec3d; root: Group }>();
  private readonly up = new Vector3();
  private readonly turn = new Quaternion();

  constructor(private readonly relight: Relight) {}

  /** Draws one for each of these, standing at its place (planet-centered, m). */
  show(all: readonly { id: string; what: { on: Readonly<Vec3d> } }[]): void {
    for (const [id, { root }] of this.there)
      if (!all.some((l) => l.id === id)) {
        root.removeFromParent();
        this.there.delete(id);
      }
    for (const { id, what } of all) {
      if (this.there.has(id)) continue;
      const root = new Group();
      const cord = new Mesh(this.cord, this.rope);
      cord.position.y = 0.33;
      root.add(new Mesh(this.sack, this.hide), cord);
      this.relight(root);
      this.group.add(root);
      this.there.set(id, { on: what.on.clone(), root });
    }
  }

  place(eye: Readonly<Vec3d>): void {
    for (const { on, root } of this.there.values()) {
      const r = on.length();
      this.up.set(on.x / r, on.y / r, on.z / r);
      root.quaternion.copy(this.turn.setFromUnitVectors(UP, this.up));
      root.position.set(on.x - eye.x, on.y - eye.y, on.z - eye.z);
    }
  }
}
