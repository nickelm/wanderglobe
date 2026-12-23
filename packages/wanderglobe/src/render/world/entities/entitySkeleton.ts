/**
 * A skeleton whose bone matrices its owner writes (WP-2.120, P-051): one flat palette of
 * column-major 4 × 4 matrices, no `Bone` objects and no scene graph to walk. A game's pose core
 * works on flat arrays, writes the palette and calls `commit`; every mesh bound to the skeleton
 * then draws in that pose, in the frame and in the objects' shadow pass alike, since three's own
 * skinning reads it in both.
 *
 * **The palette** holds, per bone, the bone's transform in the model's frame times the inverse
 * of its bind transform: what takes a vertex from the bind pose to the pose. The model's frame is
 * the bound mesh's own (`bind`), so the mesh is placed by its parents as a rigid one is.
 *
 * **One upload a pose.** Up to 1,024 bones three hands a skeleton's matrices to each draw as a
 * uniform buffer of that draw's own: a body and its held items, in the frame and in the shadow
 * pass, would write the palette four times. Over that count it reads them from a texture, which
 * all the draws share and which is written once per `commit`, however many draw. So the skeleton
 * reports more bones than a uniform buffer holds (`REPORTED_BONES`; the entries are holes, the
 * texture holds the real ones alone). The count is also part of three's shader key, so rigs of
 * any size share their shaders.
 */
import {
  DataTexture,
  DetachedBindMode,
  FloatType,
  Matrix4,
  RGBAFormat,
  Skeleton,
} from 'three/webgpu';
import type { SkinnedMesh } from 'three/webgpu';

/** Matrices a row of the palette's texture: four texels each. */
const ROW = 16;
/** One matrix more than WebGPU's default uniform buffer binding of 64 KiB holds. */
export const REPORTED_BONES = 65536 / 64 + 1;

const IDENTITY = new Matrix4();

export class EntitySkeleton extends Skeleton {
  /**
   * The bones' matrices, 16 numbers a bone (column-major): model space, already multiplied by
   * the inverse bind. The identity, the bind pose, until it is written; call `commit` after.
   */
  readonly palette: Float32Array;

  constructor(readonly boneCount: number) {
    super();
    if (!(boneCount >= 1 && boneCount < REPORTED_BONES))
      throw new RangeError(`EntitySkeleton: ${boneCount} bones, 1 to ${REPORTED_BONES - 1} fit`);
    const rows = Math.ceil(boneCount / ROW);
    const data = new Float32Array(rows * ROW * 16);
    this.palette = data.subarray(0, boneCount * 16);
    this.boneMatrices = data;
    this.boneTexture = new DataTexture(data, ROW * 4, rows, RGBAFormat, FloatType);
    this.boneTexture.name = 'EntityPalette';
    this.bones.length = REPORTED_BONES;
    this.pose();
  }

  /** The palette was written: it is uploaded once, at the next draw of a mesh bound to it. */
  commit(): void {
    this.boneTexture!.needsUpdate = true;
  }

  /**
   * Binds a mesh whose vertices are in the model's frame, as the palette is. Its culling is the
   * `EntityLayer`'s: three's own would read the bones this skeleton does not have, as its ray
   * test would, so both are switched off.
   */
  bindTo(mesh: SkinnedMesh): void {
    mesh.bindMode = DetachedBindMode;
    mesh.bind(this, IDENTITY);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
  }

  /** Back to the bind pose. */
  override pose(): void {
    for (let b = 0; b < this.boneCount; b++) IDENTITY.toArray(this.palette, b * 16);
    this.commit();
  }

  /** Three calls this once a frame: the palette is its owner's, so nothing is computed. */
  override update(): void {}

  /** The palette holds the inverse bind already. */
  override calculateInverses(): void {}

  /** The texture is made with the skeleton. */
  override computeBoneTexture(): this {
    return this;
  }

  /** A skeleton of its own in the same pose. */
  override clone(): this {
    const s = new EntitySkeleton(this.boneCount);
    s.palette.set(this.palette);
    return s as this;
  }

  override dispose(): void {
    this.boneTexture!.dispose();
  }
}
