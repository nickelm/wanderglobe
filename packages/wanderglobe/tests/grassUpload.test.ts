/**
 * The grass carpet's flicker (WP-2.79, D-365): the field goes to the GPU on the frame it shifts,
 * so the meshes placed at its new anchor never draw the old patch's nodes. Simulates the layer's
 * schedule on a walk: a shift every FIELD_STEP (4 m), its new nodes and a look at the whole
 * patch again every 6 s (a cause, as often as the layer once began one by the clock) computed a
 * slice a frame, and counts the frames whose drawn patch is not the one on the GPU.
 */
import { describe, expect, it } from 'vitest';
import { uploadDue } from '../src/render/world/ground/grassLayer';

interface Rule {
  (s: { dirty: boolean; shifted: boolean; done: boolean; sinceUpload: number }): boolean;
}

/** The rule before WP-2.79: a shift waited like any other change. */
const before: Rule = (s) => s.dirty && (s.done || s.sinceUpload >= 4);

/** Frames out of sync over `seconds` of walking at `speed` m/s, 30 frames a second. */
function outOfSync(rule: Rule, speed: number, seconds: number, perFrame: number): number {
  const step = 1 / 30;
  const fieldStep = 4;
  const nodes = 125 * 125;
  let walked = 0;
  let anchor = 0;
  let drawn = 0;
  let onGpu = 0;
  let queue = 0;
  let dirty = false;
  let sinceUpload = 100;
  let refreshIn = 6;
  let out = 0;
  for (let t = 0; t < seconds; t += step) {
    walked += speed * step;
    const shifted = walked - anchor > fieldStep;
    if (shifted) {
      anchor = walked;
      drawn++;
      queue += 125 * 4;
      dirty = true;
    }
    refreshIn -= step;
    if (refreshIn <= 0) {
      refreshIn = 6;
      queue = nodes;
    }
    if (queue > 0) dirty = true;
    queue = Math.max(0, queue - perFrame);
    sinceUpload++;
    if (rule({ dirty, shifted, done: queue === 0, sinceUpload })) {
      onGpu = drawn;
      dirty = false;
      sinceUpload = 0;
    }
    if (onGpu !== drawn) out++;
  }
  return out;
}

describe('the grass carpet’s uploads', () => {
  it('uploads on the frame the field shifts', () => {
    expect(uploadDue({ dirty: true, shifted: true, done: false, sinceUpload: 0 })).toBe(true);
    expect(uploadDue({ dirty: true, shifted: false, done: false, sinceUpload: 1 })).toBe(false);
    expect(uploadDue({ dirty: true, shifted: false, done: true, sinceUpload: 1 })).toBe(true);
    expect(uploadDue({ dirty: false, shifted: false, done: true, sinceUpload: 9 })).toBe(false);
  });

  it('never draws a patch the GPU does not hold while walking', () => {
    // At a walk and a run, with a look at the whole patch taking from 20 to 60 frames.
    for (const speed of [1.5, 5.5])
      for (const perFrame of [800, 400, 250]) {
        expect(outOfSync(uploadDue, speed, 60, perFrame), `${speed} m/s, ${perFrame}`).toBe(0);
        // The rule before: frames out of sync every few seconds, the flicker.
        expect(outOfSync(before, speed, 60, perFrame)).toBeGreaterThan(0);
      }
  });
});
