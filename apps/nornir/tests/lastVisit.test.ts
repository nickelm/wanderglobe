/**
 * The last step reached, kept across a reset (WP-2.153): `lastVisit.ts` on a storage and a page
 * in memory. A visit is ended by dropping its log without the page's `pagehide`, as a browser
 * that ends the page does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILD_STEPS } from '@nickelm/wanderglobe/world';
import {
  followGraphics,
  VISIT_BEAT_MS,
  VISIT_KEY,
  VisitLog,
  visitSentence,
} from '../src/app/lastVisit';
import type { VisitStorage } from '../src/app/lastVisit';

function memoryStorage(): VisitStorage & { size: number } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    get size() {
      return m.size;
    },
  };
}

/** A window and a document that hand out their events. */
function page() {
  const listeners: Record<string, (() => void)[]> = {};
  const target = {
    hidden: false,
    addEventListener: (type: string, l: () => void) => void (listeners[type] ??= []).push(l),
  };
  return { target, fire: (type: string) => listeners[type]?.forEach((l) => l()) };
}

const T0 = 1_700_000_000_000;

describe('the last step reached (WP-2.153)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each(['starting', ...BUILD_STEPS, 'map', 'walk', 'fly'] as const)(
    'a visit that ends in "%s" is told on the next, once with its seed and its step',
    (step) => {
      const storage = memoryStorage();
      const first = new VisitLog(storage, () => T0);
      expect(first.last).toBeNull();
      first.reach('starting', '1983');
      first.reach(step, '1983', '1983-abc');
      const next = new VisitLog(storage, () => T0 + 60_000);
      expect(next.last).toMatchObject({ step, seed: '1983', key: '1983-abc', at: T0 });
      const text = visitSentence(next.last!, T0 + 60_000);
      expect(text).toMatch(/^The last visit ended without closing 1 minute ago, while .*1983\)\.$/);
      expect(text.match(/\. /)).toBeNull();
    },
  );

  it('says a different thing for every step', () => {
    const storage = memoryStorage();
    const log = new VisitLog(storage, () => T0);
    const steps = ['starting', ...BUILD_STEPS, 'map', 'walk', 'fly'] as const;
    const said = steps.map((s) => {
      log.reach(s, '7');
      return visitSentence(new VisitLog(storage).last!, T0);
    });
    expect(new Set(said).size).toBe(steps.length);
  });

  it('names the part of a step, and the frames of a mode that ended early', () => {
    const storage = memoryStorage();
    const log = new VisitLog(storage, () => T0);
    const said = () => visitSentence(new VisitLog(storage).last!, T0);
    log.reach('scenes', '7');
    log.part('terrain');
    expect(said()).toContain('building the scenes (terrain) (world 7)');
    log.reach('roads');
    expect(said()).toContain('laying the roads (world 7)');
    log.progress(0.123);
    expect(said()).toContain('laying the roads (10% done) (world 7)');
    log.progress(0.15);
    expect(said()).toContain('(15% done)');
    log.reach('map');
    expect(said()).toContain('while the map was open, before its first frame (world 7)');
    log.frame();
    expect(said()).toContain('after 1 frame in 0 s (');
    log.frame();
    expect(said()).toContain('after 2 frames in 0 s (');
    for (let i = 0; i < 100; i++) log.frame();
    log.beat();
    expect(said()).toContain('while the map was open (world 7)');
  });

  it('tells the frames the graphics finished, and the pipeline asked for last', async () => {
    const storage = memoryStorage();
    let now = T0;
    const log = new VisitLog(storage, () => now);
    const done: (() => void)[] = [];
    const device = {
      createRenderPipeline: () => ({}),
      createRenderPipelineAsync: () => Promise.resolve({}),
      queue: { onSubmittedWorkDone: () => new Promise<void>((r) => done.push(r)) },
    } as unknown as GPUDevice;
    const drawn = followGraphics(device, log);
    log.reach('walk', '1983');
    device.createRenderPipeline({ label: 'renderPipeline_sky_3' } as GPURenderPipelineDescriptor);
    device.createRenderPipeline({
      label: 'renderPipeline_ground depth_12',
    } as GPURenderPipelineDescriptor);
    for (let i = 0; i < 3; i++) {
      now += 2000;
      log.frame();
      drawn();
    }
    done[0]!();
    await Promise.resolve();
    expect(visitSentence(new VisitLog(storage).last!, now)).toContain(
      'walking, after 3 frames in 6 s, 1 of them finished, 2 pipelines, the last "ground depth" (',
    );
    // Another step's frames are not this one's.
    log.reach('map');
    done[1]!();
    await Promise.resolve();
    expect(new VisitLog(storage).last!.finished).toBeUndefined();
  });

  it('puts the reasons a pipeline failed in the place of the errors that followed', () => {
    const storage = memoryStorage();
    const log = new VisitLog(storage);
    log.reach('walk', '1983');
    log.fail('setPipeline: invalid RenderPipeline');
    for (const r of ['ground: too many variables', 'ground: too many variables', 'b', 'c', 'd'])
      log.fail(r, true);
    log.fail('setPipeline: invalid RenderPipeline');
    expect(new VisitLog(storage).last!.error).toBe('ground: too many variables | b | c');
  });

  it('keeps the first error of a visit through its steps', () => {
    const storage = memoryStorage();
    const log = new VisitLog(storage, () => T0);
    log.reach('scenes', '7');
    log.fail('Out of memory');
    log.fail('and then another');
    log.reach('map');
    expect(new VisitLog(storage).last!.error).toBe('Out of memory');
  });

  it('keeps nothing after an ordinary end, a stopped build or an end in the background', () => {
    const storage = memoryStorage();
    const { target, fire } = page();
    const log = new VisitLog(storage);
    log.follow(target, target);
    log.reach('walk', '1983');
    fire('pagehide');
    expect(storage.size).toBe(0);
    vi.advanceTimersByTime(3 * VISIT_BEAT_MS);
    expect(storage.size).toBe(0);
    // Kept in the back-forward cache and back again.
    fire('pageshow');
    expect(new VisitLog(storage).last?.step).toBe('walk');
    // The browser may end a page in the background; that is no reset.
    target.hidden = true;
    fire('visibilitychange');
    expect(new VisitLog(storage).last).toBeNull();
    target.hidden = false;
    fire('visibilitychange');
    expect(new VisitLog(storage).last?.step).toBe('walk');
    log.end();
    expect(new VisitLog(storage).last).toBeNull();
  });

  it('writes the memory down on a beat, and a lost device', () => {
    const storage = memoryStorage();
    const { target } = page();
    const log = new VisitLog(storage, () => T0);
    log.follow(target, target);
    let bytes = 100 * 2 ** 20;
    log.memory = () => ({ bytes, peak: 700 * 2 ** 20 });
    log.reach('scenes', '1983');
    bytes = 640 * 2 ** 20;
    vi.advanceTimersByTime(VISIT_BEAT_MS);
    const last = new VisitLog(storage).last!;
    expect(last).toMatchObject({ gpuMiB: 640, gpuPeakMiB: 700, lost: false });
    expect(visitSentence(last, T0)).toBe(
      'The last visit ended without closing just now, while it was building the scenes (world 1983), with 640 MiB of graphics memory in use (at most 700).',
    );
    log.lose();
    expect(visitSentence(new VisitLog(storage).last!, T0)).toMatch(
      /^The last visit lost the graphics device/,
    );
  });

  it('goes on without a storage, with a full one and with a record it cannot read', () => {
    const none = new VisitLog(null);
    none.reach('map', '1');
    none.end();
    expect(none.last).toBeNull();
    const full = memoryStorage();
    full.setItem = () => {
      throw new Error('quota');
    };
    expect(() => new VisitLog(full).reach('map', '1')).not.toThrow();
    for (const junk of ['{', '7', '{"seed":1}', '{"seed":"1","step":"moon"}']) {
      const s = memoryStorage();
      s.setItem(VISIT_KEY, junk);
      expect(new VisitLog(s).last).toBeNull();
    }
  });
});
