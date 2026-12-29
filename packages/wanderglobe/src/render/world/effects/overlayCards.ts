/**
 * One draw of blended cards: soft things that would show the puffs' ordered dither (thin smoke,
 * flames). They are drawn in the post pipeline's overlay, over the scene and its volumetrics and
 * faded against the scene's depth; without a pipeline in the scene itself, tested against its depth.
 */
import { Group, Mesh } from 'three/webgpu';
import type { BufferGeometry, MeshBasicNodeMaterial, Node, Scene } from 'three/webgpu';
import { forgetMesh } from '../../common/dropMesh';

/** The part of `PostPipeline` that cards need. */
export interface CardOverlay {
  readonly overlay: Scene;
  readonly sceneDistance: Node<'float'>;
}

export class OverlayCards {
  readonly group = new Group();
  private over: { mesh: Mesh; of: CardOverlay } | null = null;
  private direct: Mesh | null = null;

  /**
   * @param home Where the cards are drawn without a pipeline.
   * @param order Among the overlay's draws: the rain and the snow are at 0.
   */
  constructor(
    private readonly geometry: BufferGeometry,
    private readonly material: (sceneDistance: Node<'float'> | null) => MeshBasicNodeMaterial,
    private readonly home: Group,
    private readonly order: number,
    name: string,
  ) {
    this.group.name = name;
    this.group.visible = false;
  }

  hide(): void {
    this.group.visible = false;
  }

  show(pipeline: CardOverlay | null): void {
    const { group } = this;
    if (pipeline && this.over?.of !== pipeline) {
      this.drop(this.over?.mesh ?? null);
      this.over = { mesh: this.meshOf(pipeline.sceneDistance), of: pipeline };
    }
    if (!pipeline) this.direct ??= this.meshOf(null);
    const parent = pipeline?.overlay ?? this.home;
    if (group.parent !== parent) parent.add(group);
    if (this.over) this.over.mesh.visible = pipeline !== null;
    if (this.direct) this.direct.visible = pipeline === null;
    group.visible = true;
  }

  private meshOf(sceneDistance: Node<'float'> | null): Mesh {
    const mesh = new Mesh(this.geometry, this.material(sceneDistance));
    mesh.name = this.group.name;
    mesh.frustumCulled = false;
    mesh.renderOrder = sceneDistance ? this.order : 10 + this.order;
    this.group.add(mesh);
    return mesh;
  }

  private drop(mesh: Mesh | null): void {
    if (!mesh) return;
    mesh.removeFromParent();
    forgetMesh(mesh);
    (mesh.material as MeshBasicNodeMaterial).dispose();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.drop(this.over?.mesh ?? null);
    this.drop(this.direct);
    this.over = this.direct = null;
    this.geometry.dispose();
  }
}
