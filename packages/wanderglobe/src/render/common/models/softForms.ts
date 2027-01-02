/**
 * Soft forms (WP-2.55b, P-037, D-379 to D-381): the objects' smooth normals with creases and
 * their color per part with gentle gradients, in place of flat facets and a color per face. The
 * builder (`builder.ts`) gives every model both: `normal`, `color` and `ao` as before, `soft`
 * (the smooth normal and the occlusion averaged with it) and `tint` (the soft color); the city's
 * houses and walls, the bridges and the cover carry theirs in their own attributes. The shaders
 * pick by `SOFT_FORMS`, a uniform, 1 on (the default) and 0 the look before exactly: flat facets
 * and per-face colors (the ink hull is gone either way, D-287).
 *
 * Switches: `?softForms=off` in the app, `SOFT_FORMS=off` and `TREATMENTS=soft0,soft1` in the
 * render preview, `OFF=softForms` in the benchmarks.
 */
import type { Node } from 'three/webgpu';
import { select } from 'three/tsl';
import { sceneUniform } from '../sceneUniforms';

/** 1: soft forms (the default); 0: flat facets and per-face colors, as before WP-2.55b. */
export const SOFT_FORMS = sceneUniform(1);

/** Turns the soft forms on or off. */
export function setSoftForms(on: boolean): void {
  SOFT_FORMS.value = on ? 1 : 0;
}

/**
 * Parses a switch's value (`?softForms=`, `SOFT_FORMS=`): `on`, `1` or empty on, `off` or `0`
 * off. Throws on anything else.
 */
export function parseSoftForms(value: string | null | undefined): boolean {
  const v = (value ?? '').trim();
  if (v === '' || v === 'on' || v === '1') return true;
  if (v === 'off' || v === '0') return false;
  throw new Error(`softForms: "${v}" is none of on, off`);
}

/** `soft` where the soft forms are on, else `flat`: exact either way (a select, not a mix). */
export function soften<T extends Node>(flat: T, soft: T): T {
  return select(SOFT_FORMS.greaterThan(0.5), soft, flat) as unknown as T;
}
