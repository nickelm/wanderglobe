/**
 * An object's bindings looked at once, lightly (WP-2.310, D-1701).
 *
 * For every drawn object in every frame, three r187 goes through the object's bind groups and,
 * for each texture and sampler in them, asks whether it changed, looks the texture up in two of
 * its maps and collects a cache key, before it finds that nothing is to be done. The world
 * view's materials read a dozen textures and more (the shadows, the sky's tables, the climate,
 * the atlases), so in the village benchmark that was 3.5 ms of a frame of 310 draws on the
 * page's thread, more than the draw calls themselves.
 *
 * With this on a renderer, a bind group is first looked at without those lookups: its uniform
 * buffers are updated as three updates them, and a texture or a sampler is only compared with
 * what the binding last saw (the texture itself and its version). Where anything differs, or
 * the group holds what this does not know (a storage buffer, a storage texture that makes its
 * own mipmaps), three's own step runs for the group as before. So the result is three's; only
 * the groups in which nothing changed are done with sooner.
 *
 * It reaches into three's inner parts as uniformWrites.ts does, so it is tied to r187:
 * `Bindings._update(bindGroup, bindings)`, a binding's `textureNode`, `_texture` and `version`,
 * and `NodeManager.updateGroup`.
 */
import type { WebGPURenderer } from 'three/webgpu';

/* eslint-disable @typescript-eslint/no-explicit-any -- three's own inner parts, which it does not type */
type Inner = any;

const done = new WeakSet<object>();

/** What the light look found in a bind group. */
export const LOOKED = { unchanged: 0, changed: 1, unknown: 2 } as const;

/**
 * The light look at a bind group's bindings: its uniform buffers are updated; `changed` where a
 * texture or a sampler differs from what its binding last saw, `unknown` where the group holds
 * a kind of binding this does not know. In both three's own step must run for the group.
 */
export function lookAtBindings(
  list: readonly Inner[],
  updateGroup: (binding: Inner) => boolean,
  updateBinding: (binding: Inner) => void,
): number {
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.isSampler === true) {
      // A sampled texture is a sampler too. Compared only: three's own step must find the change.
      const texture = b.textureNode?.value;
      if (texture == null) return LOOKED.unknown;
      if (texture.isStorageTexture === true && texture.mipmapsAutoUpdate === true)
        return LOOKED.unknown;
      if (b._texture !== texture || b.version !== texture.version) return LOOKED.changed;
    } else if (b.isUniformBuffer === true && b.isStorageBuffer !== true) {
      if (updateGroup(b) === false) continue;
      if (b.update()) updateBinding(b);
      if (b.updateRanges.length > 0) b.clearUpdateRanges();
    } else {
      return LOOKED.unknown;
    }
  }
  return LOOKED.unchanged;
}

/**
 * Turns it on for a renderer that has been initialized; false where three has no such part.
 * The engine's `threeBindingChecks` (the app's `?bindings=three`) and the headless renderer's
 * `BINDING_CHECKS=three` leave three's step as it is.
 */
export function checkBindingsLightly(renderer: WebGPURenderer): boolean {
  const r = renderer as Inner;
  const bindings = r._bindings as Inner;
  const nodes = bindings?.nodes as Inner;
  const backend = bindings?.backend as Inner;
  if (
    typeof bindings?._update !== 'function' ||
    typeof nodes?.updateGroup !== 'function' ||
    typeof backend?.updateBinding !== 'function'
  )
    return false;
  if (done.has(bindings)) return true;
  done.add(bindings);
  const own = bindings._update.bind(bindings) as (group: Inner, all: Inner) => void;
  const updateGroup = (b: Inner): boolean => nodes.updateGroup(b);
  // Asked anew at each call: the one write for an object's uniforms wraps it (uniformWrites.ts).
  const updateBinding = (b: Inner): void => backend.updateBinding(b);
  // A group of a kind this does not know goes to three's step at once from then on.
  const unknown = new WeakSet<object>();
  bindings._update = (group: Inner, all: Inner) => {
    if (!unknown.has(group)) {
      const looked = lookAtBindings(group.bindings, updateGroup, updateBinding);
      if (looked === LOOKED.unchanged) return;
      if (looked === LOOKED.unknown) unknown.add(group);
    }
    own(group, all);
  };
  return true;
}
