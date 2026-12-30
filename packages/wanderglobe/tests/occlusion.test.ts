import { describe, expect, it } from 'vitest';
import { DEVICE_PROFILE } from '../src/profiles/device';
import { GROUND_PROFILE } from '../src/profiles/ground';
import { OCCLUSION, tapHides } from '../src/render/world/post/occlusion';

describe('the occlusion near the eye (WP-2.258)', () => {
  const up = [0, 1, 0];

  it('counts what stands over a surface and near it', () => {
    const { radius } = OCCLUSION;
    expect(tapHides([0, 0.5, 0], up)).toBeGreaterThan(0.5);
    // The nearer the more; past the radius nothing.
    expect(tapHides([0.2, 0.2, 0], up)).toBeGreaterThan(tapHides([1, 1, 0], up));
    expect(tapHides([radius, radius, 0], up)).toBe(0);
    // The surface itself, its small facets and what lies under it.
    expect(tapHides([1, 0, 0], up)).toBe(0);
    expect(tapHides([1, 0.1, 0], up)).toBe(0);
    expect(tapHides([1, -1, 0], up)).toBe(0);
  });

  it('is left out on a phone', () => {
    expect(GROUND_PROFILE.budgets.occlusionRange).toBe(150);
    expect(DEVICE_PROFILE.budgets.occlusionRange).toBe(0);
  });
});
