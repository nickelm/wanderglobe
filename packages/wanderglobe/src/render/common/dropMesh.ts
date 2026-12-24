/**
 * Lets a mesh go for good. three's renderer (r187) keeps a record of every mesh it has drawn, with
 * its geometry's arrays and its bindings, until the mesh or its material sends `dispose`; the
 * layers' materials live as long as the view, so a mesh that only leaves the scene and disposes of
 * its geometry stays in memory. The grass carpet makes a new mesh every 4 m of a walk.
 */
import type { BufferGeometry, EventDispatcher, Object3D } from 'three/webgpu';

/** Takes `mesh` out of the scene and frees its geometry and what the renderer keeps for it. */
export function dropMesh(mesh: Object3D & { geometry: BufferGeometry }): void {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  forgetMesh(mesh);
}

/** Frees what the renderer keeps for a mesh whose geometry another one still draws. */
export function forgetMesh(mesh: Object3D): void {
  (mesh as unknown as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
}
