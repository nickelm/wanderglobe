/**
 * Uniforms that are the same for every object of a render call (2027-01-01).
 *
 * three r187 keeps a uniform in its per-object group unless it is told otherwise, and a table
 * (`uniformArray`) there is a buffer of its own that is written whole to the GPU for every
 * object drawn, in every pass, whether or not a value changed: the lanterns' and the flashes'
 * tables with every lit draw, the settlement kit's 6 KB of slots with every kit draw. In the
 * village benchmark that came to some fifteen buffer writes a draw. A table in three's shared
 * render group is written once a render call, as three does with its own camera and fog.
 *
 * The single values likewise (`sceneUniform`). An object's block held every `uniform()` its
 * material reads: the sun, the eye, the weather, the shadow map's frame and each layer's
 * tuning values, 100 to 130 of them in a block of about 1 KB. three compares every one with its
 * last value for every object drawn, and the eye and the clock change with every frame, so it
 * sent the whole block again for every object. In the render group they are compared and sent
 * once a render call for all the objects of a material, and an object's own block holds what is
 * the object's: its matrices and what it sets by `onObjectUpdate`.
 *
 * Only for a value that does not differ between two objects of one render call: one instance
 * in the scene, written between render calls and never inside one. A value set per mesh (by
 * `onObjectUpdate` or from `onBeforeRender`, say), or one that each tile, part or figure has its
 * own of, must stay in the per-object group: never call `onObjectUpdate` on a `sceneUniform`.
 * A value may differ between the shadow pass and the frame's own pass, as the camera's does:
 * three asks for the group's values again with each render call, and with each call of a kernel.
 */
import { renderGroup, uniform, uniformArray } from 'three/tsl';

/** `uniformArray` in the shared render group: written once a render call, not once a draw. */
export function sceneArray(
  values: Parameters<typeof uniformArray>[0],
  type?: Parameters<typeof uniformArray>[1],
): ReturnType<typeof uniformArray> {
  return uniformArray(values, type).setGroup(renderGroup) as ReturnType<typeof uniformArray>;
}

type AnyUniform = (
  value: unknown,
  type?: string,
) => { setGroup(group: typeof renderGroup): unknown };

/** `uniform` in the shared render group: compared and written once a render call, not once a draw. */
export const sceneUniform = ((value: unknown, type?: string) =>
  (uniform as unknown as AnyUniform)(value, type).setGroup(renderGroup)) as typeof uniform;
