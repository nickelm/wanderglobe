/** A figure's bones and sockets drawn over it (P-051): what a doubt about a pose is settled by. */
import { BufferAttribute, BufferGeometry, LineBasicNodeMaterial, LineSegments } from 'three/webgpu';
import type { SocketFrame } from '../../../game/character/manifest';
import type { CharacterFigure } from '../figure';
import { socketMatrix } from '../plan';

/** The length of a socket's axes (m at a man's size). */
const AXIS = 0.075;
const BONE = [1, 0.82, 0.42] as const;

let material: LineBasicNodeMaterial | null = null;

export class Rigging {
  private readonly lines: LineSegments;
  private readonly positions: BufferAttribute;
  private readonly sockets: { bone: number; matrix: number[] }[];
  /** Pairs of a bone and its parent, by index. */
  private readonly pairs: number[] = [];

  constructor(
    private readonly figure: CharacterFigure,
    sockets: Readonly<Record<string, SocketFrame>>,
  ) {
    const { rig } = figure.animator;
    for (let b = 0; b < rig.count; b++) {
      const up = rig.parent[b];
      if (up >= 0 && up !== rig.role.root) this.pairs.push(b, up);
    }
    this.sockets = Object.values(sockets).map((s) => ({
      bone: rig.index(s.bone),
      matrix: socketMatrix(s),
    }));
    const count = this.pairs.length + this.sockets.length * 6;
    this.positions = new BufferAttribute(new Float32Array(count * 3), 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < this.pairs.length; i++) colors.set(BONE, i * 3);
    for (let i = this.pairs.length; i < count; i++) {
      const axis = Math.floor((i - this.pairs.length) / 2) % 3;
      colors.set(
        [0, 1, 2].map((c) => (c === axis ? 1 : 0.12)),
        i * 3,
      );
    }
    const g = new BufferGeometry();
    g.setAttribute('position', this.positions);
    g.setAttribute('color', new BufferAttribute(colors, 3));
    material ??= new LineBasicNodeMaterial({
      vertexColors: true,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      fog: false,
    });
    this.lines = new LineSegments(g, material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    figure.object.add(this.lines);
  }

  /** To the pose of now, with the bones, the sockets or both. */
  update(bones: boolean, sockets: boolean): void {
    this.lines.visible = bones || sockets;
    if (!this.lines.visible) return;
    const { model, matrices, proportions } = this.figure.animator;
    const p = this.positions.array as Float32Array;
    const { pairs } = this;
    for (let i = 0; i < pairs.length; i++)
      for (let k = 0; k < 3; k++) p[i * 3 + k] = bones ? model.t[pairs[i] * 3 + k] : 0;
    let o = pairs.length * 3;
    for (const s of this.sockets) {
      const b = s.bone * 16;
      const m = s.matrix;
      for (let axis = 0; axis < 3; axis++)
        for (const end of [0, 1])
          for (let r = 0; r < 3; r++) {
            const at =
              matrices[b + r] * m[12] +
              matrices[b + 4 + r] * m[13] +
              matrices[b + 8 + r] * m[14] +
              matrices[b + 12 + r];
            const along =
              matrices[b + r] * m[axis * 4] +
              matrices[b + 4 + r] * m[axis * 4 + 1] +
              matrices[b + 8 + r] * m[axis * 4 + 2];
            p[o++] = sockets ? at + (end * AXIS * along) / Math.max(0.5, proportions.scale) : 0;
          }
    }
    this.positions.needsUpdate = true;
  }

  dispose(): void {
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
  }
}
