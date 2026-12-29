/** What the creator says of its first picture (`firstFrame.ts`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIRST_PATIENCE, FirstFrame } from '../src/app/character/firstFrame';

describe('the first picture of the creator', () => {
  let info: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let now = 0;
  const wait = (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    now = 0;
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is told in one line, with what it waited for', () => {
    const late = vi.fn();
    const first = new FirstFrame(late, () => now);
    wait(100);
    first.next();
    wait(1200);
    first.next();
    wait(3400);
    first.next();
    first.next();
    wait(2 * FIRST_PATIENCE);
    expect(late).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]![0]).toBe(
      'The character creator: first picture after 4.7 s (the preview’s set-up 0.1 s, the character’s files 1.2 s, the GPU 3.4 s)',
    );
  });

  it('is said to be late once, with what it waits for, and still told when it comes', () => {
    const late = vi.fn();
    const first = new FirstFrame(late, () => now);
    first.next();
    first.next();
    wait(FIRST_PATIENCE + 1);
    expect(late).toHaveBeenCalledTimes(1);
    expect(late.mock.calls[0]![0]).toContain('the graphics card is still busy');
    expect(first.said).toBe(late.mock.calls[0]![0]);
    expect(warn.mock.calls[0]![0]).toContain('it waits for the GPU');
    wait(5000);
    first.next();
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('is not waited for once the creator is closed', () => {
    const late = vi.fn();
    const first = new FirstFrame(late, () => now);
    first.stop();
    wait(2 * FIRST_PATIENCE);
    first.next();
    first.next();
    first.next();
    expect(late).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });
});
