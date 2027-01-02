/**
 * The light look at an object's bindings (WP-2.310): what it leaves to three's own step.
 */
import { describe, expect, it } from 'vitest';
import { LOOKED, lookAtBindings } from '../src/render/common/bindingChecks';

const texture = (version = 3, more: object = {}) => ({ version, ...more });
const sampled = (t: { version: number }, seen = t.version, was: object = t) => ({
  isSampler: true,
  isSampledTexture: true,
  textureNode: { value: t },
  _texture: was,
  version: seen,
});
const buffer = (changed: boolean, ranges = 0) => {
  const b = {
    isUniformBuffer: true,
    updates: 0,
    cleared: 0,
    updateRanges: Array.from({ length: ranges }),
    update() {
      b.updates++;
      return changed;
    },
    clearUpdateRanges() {
      b.cleared++;
      b.updateRanges.length = 0;
    },
  };
  return b;
};

describe('the light look at bindings (WP-2.310)', () => {
  const yes = () => true;

  it('is done with a group whose textures are as their bindings last saw them', () => {
    const t = texture();
    const written: object[] = [];
    const b = buffer(true, 2);
    const list = [b, sampled(t), { ...sampled(t), isSampledTexture: false }];
    expect(lookAtBindings(list, yes, (x) => written.push(x))).toBe(LOOKED.unchanged);
    // The uniform buffer went through three's own update, write and clearing.
    expect([b.updates, written.length, b.cleared]).toEqual([1, 1, 1]);
    const still = buffer(false);
    expect(lookAtBindings([still], yes, (x) => written.push(x))).toBe(LOOKED.unchanged);
    expect([still.updates, written.length]).toEqual([1, 1]);
  });

  it('leaves a shared group’s buffer alone once its turn is over', () => {
    const b = buffer(true);
    expect(
      lookAtBindings(
        [b],
        () => false,
        () => expect.unreachable(),
      ),
    ).toBe(LOOKED.unchanged);
    expect(b.updates).toBe(0);
  });

  it('hands a changed texture to three’s own step', () => {
    const t = texture(4);
    // A newer version, another texture, a binding reset by three.
    expect(lookAtBindings([sampled(t, 3)], yes, yes)).toBe(LOOKED.changed);
    expect(lookAtBindings([sampled(t, 4, texture(4))], yes, yes)).toBe(LOOKED.changed);
    expect(lookAtBindings([sampled(t, -1)], yes, yes)).toBe(LOOKED.changed);
  });

  it('hands what it does not know to three’s own step', () => {
    const t = texture();
    const storage = { isUniformBuffer: true, isStorageBuffer: true, isBuffer: true };
    expect(lookAtBindings([storage], yes, yes)).toBe(LOOKED.unknown);
    expect(lookAtBindings([{ isSomethingNew: true }], yes, yes)).toBe(LOOKED.unknown);
    const mips = texture(3, { isStorageTexture: true, mipmapsAutoUpdate: true });
    expect(lookAtBindings([sampled(mips)], yes, yes)).toBe(LOOKED.unknown);
    expect(lookAtBindings([{ ...sampled(t), textureNode: { value: null } }], yes, yes)).toBe(
      LOOKED.unknown,
    );
  });
});
