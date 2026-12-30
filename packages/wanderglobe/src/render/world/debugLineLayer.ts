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
import { dropMesh, forgetMesh } from '../common/dropMesh';

/** Segments to draw: xyz per vertex relative to `anchor` (m), two per segment, rgb per vertex. */
export interface DebugLineSet {
  anchor: Vec3d;
  positions: Float32Array;
  colors: Float32Array;
  /**
   * Also draw the lines faintly through what stands in front of them (WP-2.96a: a seam behind a
   * portal's headwall).
   */
  xray?: boolean;
}

export class DebugLineLayer {
  readonly group = new Group();
  private lines: LineSegments | null = null;
  private ghost: LineSegments | null = null;
  private anchor = new Vec3d();
  private readonly material = new LineBasicNodeMaterial({
    name: 'debug lines',
    vertexColors: true,
  });
  private readonly ghostMaterial = new LineBasicNodeMaterial({
    name: 'debug lines, hidden',
    vertexColors: true,
    depthTest: false,
    transparent: true,
    opacity: 0.35,
  });

  constructor() {
    this.group.name = 'debug-lines';
    this.group.frustumCulled = false;
  }

  /** Replaces what is drawn (null clears it). */
  set(set: DebugLineSet | null): void {
    if (this.lines) {
      dropMesh(this.lines);
      this.lines = null;
    }
    if (this.ghost) {
      this.group.remove(this.ghost);
      forgetMesh(this.ghost);
      this.ghost = null;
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
    if (set.xray) {
      this.ghost = new LineSegments(g, this.ghostMaterial);
      this.ghost.frustumCulled = false;
      this.ghost.renderOrder = 11;
      this.group.add(this.ghost);
    }
  }

  /** Whether anything is drawn. */
  get active(): boolean {
    return this.lines !== null;
  }

  /** Places the lines relative to the eye (call each frame). */
  update(eye: Readonly<Vec3d>): void {
    if (this.lines) placeCameraRelative(this.lines, this.anchor, eye);
    if (this.ghost) placeCameraRelative(this.ghost, this.anchor, eye);
  }

  dispose(): void {
    this.set(null);
    this.material.dispose();
    this.ghostMaterial.dispose();
  }
}
