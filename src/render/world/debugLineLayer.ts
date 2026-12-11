/**
 * Debug line work in the world view (WP-2.91: the edits' debug view, `?debug=edits` in the app,
 * `DEBUG=edits` in the render preview): colored line segments relative to an anchor, drawn as
 * they are, unlit, over the scene's own depth. The data comes from the world side
 * (`EditsDebug.lines`); this layer only places it camera-relative each frame (Rule 4).
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicNodeMaterial,
  LineSegments,
} from 'three/webgpu';
import { Vec3d } from '../../core/vec3d';
import { placeCameraRelative } from '../common/cameraRelative';

/** Segments to draw: xyz per vertex relative to `anchor` (m), two per segment, rgb per vertex. */
export interface DebugLineSet {
  anchor: Vec3d;
  positions: Float32Array;
  colors: Float32Array;
}

export class DebugLineLayer {
  readonly group = new Group();
  private lines: LineSegments | null = null;
  private anchor = new Vec3d();
  private readonly material = new LineBasicNodeMaterial({ vertexColors: true });

  constructor() {
    this.group.name = 'debug-lines';
    this.group.frustumCulled = false;
  }

  /** Replaces what is drawn (null clears it). */
  set(set: DebugLineSet | null): void {
    if (this.lines) {
      this.group.remove(this.lines);
      this.lines.geometry.dispose();
      this.lines = null;
    }
    if (!set || set.positions.length === 0) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(set.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(set.colors, 3));
    this.lines = new LineSegments(g, this.material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.anchor.copy(set.anchor);
    this.group.add(this.lines);
  }

  /** Whether anything is drawn. */
  get active(): boolean {
    return this.lines !== null;
  }

  /** Places the lines relative to the eye (call each frame). */
  update(eye: Readonly<Vec3d>): void {
    if (this.lines) placeCameraRelative(this.lines, this.anchor, eye);
  }

  dispose(): void {
    this.set(null);
    this.material.dispose();
  }
}
