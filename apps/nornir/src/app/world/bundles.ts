/** The bundles that lie where foes fell (WP-3.39), until somebody takes up what is in them. */
import {
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  OctahedronGeometry,
  Quaternion,
  Vector2,
  Vector3,
} from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { Relight } from './worldLit';

/** A tied sack's outline, from its bottom up (m): as high as the grass, or nobody finds it. */
const SACK = [
  [0, 0],
  [0.3, 0.03],
  [0.4, 0.2],
  [0.33, 0.4],
  [0.11, 0.55],
  [0.19, 0.7],
  [0, 0.67],
] as const;
/** The glint over it: how high (m), how large, and its turns and its breath (rad/s). */
const GLINT = { high: 1.15, size: 0.09, turn: 1.1, breath: 2.4 } as const;
const SIDES = 9;
const UP = new Vector3(0, 1, 0);

/** The sack, turned on its outline and then creased from the cord down, or it looks like a jar. */
function sewn(): LatheGeometry {
  const sack = new LatheGeometry(
    SACK.map(([r, h]) => new Vector2(r, h)),
    SIDES,
  );
  const p = sack.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const side = Math.round((Math.atan2(x, z) / (2 * Math.PI)) * SIDES);
    const crease = 1 + (side % 2 ? 0.13 : -0.1) * (0.4 + y / 0.7);
    p.setXYZ(i, x * crease * 1.08, y, z * crease * 0.86);
  }
  return sack;
}

export class Bundles {
  readonly group = new Group();
  private readonly sack = sewn();
  private readonly cord = new CylinderGeometry(0.13, 0.13, 0.05, 9);
  private readonly hide = new MeshLambertNodeMaterial({ color: '#6b4e30', flatShading: true });
  private readonly rope = new MeshLambertNodeMaterial({ color: '#c9b68c', flatShading: true });
  private readonly star = new OctahedronGeometry(GLINT.size).scale(1, 2, 1);
  private readonly shine = new MeshBasicNodeMaterial({ color: '#ffe7a3' });
  private readonly there = new Map<string, { on: Vec3d; root: Group; glint: Mesh }>();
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
      cord.position.y = 0.55;
      root.add(new Mesh(this.sack, this.hide), cord);
      this.relight(root);
      // It shines by itself, by day and by night: after the light, which would take it for cloth.
      const glint = new Mesh(this.star, this.shine);
      glint.position.y = GLINT.high;
      root.add(glint);
      this.group.add(root);
      this.there.set(id, { on: what.on.clone(), root, glint });
    }
  }

  /** Stands them where they lie, seen from `eye`, at `time` (s). */
  place(eye: Readonly<Vec3d>, time: number): void {
    for (const { on, root, glint } of this.there.values()) {
      const r = on.length();
      this.up.set(on.x / r, on.y / r, on.z / r);
      root.quaternion.copy(this.turn.setFromUnitVectors(UP, this.up));
      root.position.set(on.x - eye.x, on.y - eye.y, on.z - eye.z);
      glint.rotation.y = time * GLINT.turn;
      glint.scale.setScalar(1 + 0.25 * Math.sin(time * GLINT.breath));
    }
  }
}
