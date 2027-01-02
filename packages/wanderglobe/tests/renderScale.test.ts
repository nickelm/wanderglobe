import { describe, expect, it } from 'vitest';
import { RenderScaleController } from '../src/render/common/renderScale';

/** Runs frames whose time is `cost(scale)` ms; returns the scale after `seconds`. */
function run(c: RenderScaleController, cost: (scale: number) => number, seconds: number): number {
  let now = 0;
  while (now < seconds * 1000) {
    const ms = cost(c.scale);
    now += ms;
    c.record(ms, now);
  }
  return c.scale;
}

describe('RenderScaleController', () => {
  it('lowers the scale until a pixel-bound frame meets the target', () => {
    const c = new RenderScaleController(1000 / 30);
    // 120 ms at full scale, shading cost ∝ pixels (scale²).
    const scale = run(c, (s) => 120 * s * s + 2, 20);
    const frame = 120 * scale * scale + 2;
    expect(frame).toBeLessThan((1000 / 30) * 1.1);
    expect(scale).toBeGreaterThan(0.4);
  });

  it('stays at full scale when frames are fast, and climbs back after a slow spell', () => {
    const c = new RenderScaleController(1000 / 30);
    expect(run(c, () => 16.7, 5)).toBe(1);
    // The spell is in the pixels. This test had 80 ms whatever the scale, and so pinned the
    // ratchet: a step down that shortens nothing was kept. Such a spell now leaves the scale
    // where it is (the trials below).
    run(c, (s) => 80 * s * s, 5);
    expect(c.scale).toBeLessThan(1);
    expect(run(c, () => 16.7, 30)).toBe(1);
    const d = new RenderScaleController(1000 / 30);
    expect(run(d, () => 80, 5)).toBe(1);
  });

  it('settles instead of oscillating near the target', () => {
    const c = new RenderScaleController(1000 / 30);
    run(c, (s) => 60 * s * s, 20);
    const changes: number[] = [];
    let now = 0;
    for (let i = 0; i < 2000; i++) {
      const ms = 60 * c.scale * c.scale;
      now += ms;
      const s = c.record(ms, now);
      if (s !== null) changes.push(s);
    }
    expect(changes.length).toBeLessThanOrEqual(4);
  });

  it('keeps its scale through the one long frame after a hidden tab', () => {
    const c = new RenderScaleController(1000 / 30);
    expect(run(c, () => 16.7, 5)).toBe(1);
    // A minute away: the next frame's time is the minute.
    let now = 5000 + 60_000;
    expect(c.record(60_000, now)).toBeNull();
    for (let i = 0; i < 300; i++) {
      now += 16.7;
      expect(c.record(16.7, now)).toBeNull();
    }
    expect(c.scale).toBe(1);
    // The same in the middle of a struggle: the scale it had found stays.
    const d = new RenderScaleController(1000 / 30);
    const found = run(d, (s) => 120 * s * s + 2, 20);
    now = 20_000 + 60_000;
    d.record(60_000, now);
    for (let i = 0; i < 120; i++) {
      const ms = 120 * d.scale * d.scale + 2;
      now += ms;
      d.record(ms, now);
    }
    expect(Math.abs(d.scale - found)).toBeLessThanOrEqual(0.051);
  });

  describe('probes', () => {
    const TARGET = 1000 / 30;
    /**
     * A machine on a display: frames cost `cost(scale, now, i)` ms and are shown for whole
     * refresh periods (`refresh` Hz; 0 = as they come). Returns the times and scales of the
     * controller's changes and the share of frames slower than 1.15 targets.
     */
    function watch(
      c: RenderScaleController,
      cost: (scale: number, now: number, i: number) => number,
      seconds: number,
      refresh = 0,
    ): { changes: { at: number; scale: number }[]; slow: number; mean: number } {
      const period = refresh > 0 ? 1000 / refresh : 0;
      const changes: { at: number; scale: number }[] = [];
      let now = 0;
      let frames = 0;
      let slow = 0;
      while (now < seconds * 1000) {
        const work = cost(c.scale, now, frames);
        const ms = period > 0 ? Math.max(1, Math.ceil(work / period - 1e-9)) * period : work;
        now += ms;
        frames++;
        if (ms > TARGET * 1.15) slow++;
        const scale = c.record(ms, now);
        if (scale !== null) {
          // As the app does with a new scale (main.ts, applyRenderScale).
          c.set(scale, now);
          changes.push({ at: now, scale });
        }
      }
      return { changes, slow: slow / frames, mean: now / frames };
    }
    /** Noise in −1..1, the same on every run. */
    const noise = (i: number) => {
      const x = Math.sin(i * 12.9898) * 43758.5453;
      return (x - Math.floor(x)) * 2 - 1;
    };
    /** Holds the target at a scale of 0.6 and not at 0.65 (39 ms there). */
    const holdsAt06 = (s: number) => 90.6 * s * s + 0.7;

    it('climbs back after a slow spell where the display hides the headroom', () => {
      // 20 ms at full scale is shown as 33 ms at 60 Hz and under a 30 FPS cap: never under
      // 70% of the target. Tiles build from 20 s to 26 s at four times the cost.
      const spell = (s: number, now: number) =>
        (18 * s * s + 2) * (now >= 20_000 && now < 26_000 ? 4 : 1);
      for (const refresh of [60, 30]) {
        const c = new RenderScaleController(TARGET);
        const { changes } = watch(c, spell, 240, refresh);
        expect(Math.min(...changes.map((x) => x.scale)), `${refresh} Hz`).toBeLessThan(0.75);
        expect(c.scale, `${refresh} Hz`).toBe(1);
        // Back at full scale within half a minute of the spell's end: its steps down did not
        // count against the scales they left. Under the 30 FPS cap a probe falls into the
        // spell and fails: the scale it tried waits its minute and must then hold for another.
        expect(changes[changes.length - 1]!.at, `${refresh} Hz`).toBeLessThan(
          refresh === 60 ? 56_000 : 26_000 + 150_000,
        );
      }
    });

    it('keeps its scale through single long frames, however the display paces them', () => {
      // A machine with time to spare whose display holds every frame on the target: Target
      // FPS 60 at 60 Hz, and a page capped at 30 frames per second. One frame of 2 to 4 targets
      // (a tile build, a shader compile, a collected heap) every 20 to 90 s. Each one used to
      // cost a step that came back only a minute later, down to the floor within minutes.
      const cases = [
        { fps: 60, refresh: 60, full: 6 },
        { fps: 60, refresh: 60, full: 14 },
        { fps: 30, refresh: 30, full: 12 },
        { fps: 30, refresh: 30, full: 25 },
        { fps: 30, refresh: 60, full: 28 },
      ];
      for (const { fps, refresh, full } of cases) {
        const target = 1000 / fps;
        for (const targets of [2, 2.5, 3, 3.5, 4, 12]) {
          for (const every of [20, 45, 90]) {
            const c = new RenderScaleController(target);
            let last = 0;
            const cost = (s: number, now: number) => {
              if (now - last < every * 1000) return (full - 2) * s * s + 2;
              last = now;
              return targets * target - 1;
            };
            const { changes } = watch(c, cost, 1800, refresh);
            const label = `${fps} FPS at ${refresh} Hz, ${full} ms, ${targets} targets / ${every} s`;
            expect(changes, label).toEqual([]);
            expect(c.scale, label).toBe(1);
          }
        }
      }
    });

    it('keeps its scale through two long frames in a row, and gives way to a burst', () => {
      const target = 1000 / 60;
      const burst = (n: number) => {
        const c = new RenderScaleController(target);
        // Every 30 s, n frames of 40 ms in a row on a 60 Hz display (shown as 50 ms).
        let since = 0;
        let left = 0;
        const cost = (_s: number, now: number) => {
          if (now - since >= 30_000) {
            since = now;
            left = n;
          }
          return left-- > 0 ? 40 : 6;
        };
        return watch(c, cost, 600, 60).changes;
      };
      expect(burst(2)).toEqual([]);
      // Six in a row are a tenth of a second of real load: the scale answers, and comes back.
      const six = burst(6);
      expect(six.length).toBeGreaterThan(0);
      expect(Math.min(...six.map((x) => x.scale))).toBeGreaterThanOrEqual(0.6);
    });

    it('climbs back through long frames that fall into its probes', () => {
      // After loading, the scale is low and climbs a step every two seconds while tiles still
      // stream in, on a page capped at 30 frames per second: here two frames of two targets
      // fall into every probe. Judged by the mean, such a probe failed, and the scale waited
      // a minute, then two, a step at a time, while the governor took the low scale for a
      // struggling machine.
      const streaming = (regular: (s: number) => number) => {
        let scale = Number.NaN;
        let changed = 0;
        return (s: number, _now: number, i: number) => {
          if (s !== scale) {
            scale = s;
            changed = i;
          }
          // The 13th and the 21st frame after a change: the 3rd and 11th a probe counts.
          const k = i - changed;
          return k === 12 || k === 20 ? 60 : regular(s);
        };
      };
      const c = new RenderScaleController(TARGET);
      c.set(0.5, 0);
      const { changes } = watch(
        c,
        streaming((s) => 10 * s * s + 2),
        40,
        30,
      );
      expect(c.scale).toBe(1);
      expect(changes.length).toBe(10);
      expect(changes.every((x, i) => x.scale > (changes[i - 1]?.scale ?? 0.5))).toBe(true);
      // A scale that the machine cannot hold still fails its probe, long frames or not.
      const d = new RenderScaleController(TARGET);
      const held = watch(d, streaming(holdsAt06), 300, 30);
      expect(d.scale).toBe(0.6);
      expect(held.changes.filter((x) => x.scale === 0.65).length).toBeGreaterThan(0);
      expect(held.changes.every((x) => x.scale >= 0.6 || x.at < 10_000)).toBe(true);
      expect(Math.max(...held.changes.filter((x) => x.at > 10_000).map((x) => x.scale))).toBe(0.65);
    });

    it('answers long frames that keep coming, though never three of twelve are slow', () => {
      // A load that comes as one long frame in six or in twelve (a job spread over frames, a
      // pass that runs every few frames) never has three slow frames among twelve, and yet the
      // frames are a fifth to a third too long on average: 21 to 25 frames per second for good
      // when only the count of slow frames let the scale step down.
      const cases = [
        { every: 6, long: 100, short: 28 },
        { every: 6, long: 130, short: 30 },
        { every: 12, long: 133, short: 32 },
      ];
      for (const { every, long, short } of cases) {
        // Where among the frames the long one falls decides whether a probe happens to pass
        // between two of them: every phase must come to rest.
        for (let phase = 0; phase < every; phase++) {
          for (const refresh of [0, 144]) {
            const c = new RenderScaleController(TARGET);
            // All of it in the pixels: every frame gets shorter with the scale.
            const cost = (s: number, _now: number, i: number) =>
              (((i + phase) % every === 0 ? long : short) - 2) * s * s + 2;
            const label = `${long} ms every ${every}th frame (phase ${phase}), else ${short} ms, ${refresh} Hz`;
            const start = watch(c, cost, 30, refresh);
            expect(c.scale, label).toBeLessThan(1);
            expect(start.changes[0]!.at, label).toBeLessThan(8000);
            // From then on the frames hold the target on average, within the tenth over it
            // that the controller lets pass everywhere, and the scale rests.
            const rest = watch(c, cost, 600, refresh);
            expect(rest.mean, label).toBeLessThanOrEqual(TARGET * 1.1);
            expect(rest.changes.length, label).toBeLessThanOrEqual(12);
            expect(c.scale, label).toBeGreaterThanOrEqual(0.7);
          }
        }
      }
    });

    it('takes such a step back where the long frames are not in the pixels', () => {
      // A page capped at 30 frames per second with time to spare, and a long frame every
      // twelfth whatever the scale (a heap collected over and over, tiles building): fewer
      // pixels shorten nothing. The step is taken back and tried again ever more rarely, so
      // the scale does not sink to its floor as it did when the smoothed frame time alone
      // decided. Also where the long frames come 14 to 26 frames apart, by chance: a window
      // with many of them sets the trial off, the next has fewer, and that is no gain.
      const spacing = [() => 12, (n: number) => 20 + Math.round(6 * noise(n))];
      for (const [k, gap] of spacing.entries()) {
        const c = new RenderScaleController(TARGET);
        let next = gap(0);
        let count = 0;
        const cost = (s: number, _now: number, i: number) => {
          if (i < next) return 10 * s * s + 2;
          next = i + gap(++count);
          return 133;
        };
        const { changes } = watch(c, cost, 1800, 30);
        const label = `spacing ${k}`;
        expect(changes.length, label).toBeGreaterThan(0);
        expect(c.scale, label).toBe(1);
        // The bound was 0.85, when this trial was one small step. A step that must show its
        // gain takes half the pixels away, to 70%, for the half second until it is judged.
        expect(Math.min(...changes.map((x) => x.scale)), label).toBeGreaterThanOrEqual(0.7);
        // After a few seconds, then 1, 2, 4 and 8 minutes later, then every ten: down and back.
        expect(changes.length, label).toBeLessThanOrEqual(12);
        expect(changes.filter((x) => x.at < 60_000).length, label).toBeLessThanOrEqual(2);
        for (let i = 0; i + 1 < changes.length; i += 2) {
          expect(changes[i]!.scale, label).toBeLessThan(1);
          expect(changes[i + 1]!.scale, label).toBe(1);
          expect(changes[i + 1]!.at - changes[i]!.at, label).toBeLessThan(6000);
        }
      }
    });

    it('tries a scale it cannot hold ever more rarely: the worst case of a steady machine', () => {
      for (const refresh of [0, 60, 30]) {
        const c = new RenderScaleController(TARGET);
        const { changes, slow } = watch(c, holdsAt06, 3600, refresh);
        expect(c.scale, `${refresh} Hz`).toBe(0.6);
        // Every probe to 0.65 fails and is taken back within a second and a half.
        const probes = changes.filter((x) => x.scale === 0.65);
        for (const probe of probes) {
          const back = changes.find((x) => x.at > probe.at)!;
          expect(back.scale).toBe(0.6);
          expect(back.at - probe.at).toBeLessThan(1500);
        }
        // After 2 s, then 1, 2, 4 and 8 minutes later, then every ten minutes.
        expect(probes.length, `${refresh} Hz`).toBeLessThanOrEqual(10);
        expect(probes.filter((x) => x.at < 60_000).length, `${refresh} Hz`).toBe(1);
        expect(probes.filter((x) => x.at < 600_000).length, `${refresh} Hz`).toBeLessThanOrEqual(4);
        const late = probes.filter((x) => x.at > 900_000).map((x) => x.at);
        for (let i = 1; i < late.length; i++) {
          expect(late[i]! - late[i - 1]!).toBeGreaterThanOrEqual(599_000);
        }
        // Under half a percent of all frames are slow, and nothing else ever changes.
        expect(slow, `${refresh} Hz`).toBeLessThan(0.005);
        expect(changes.every((x) => x.scale === 0.6 || x.scale === 0.65)).toBe(true);
      }
    });

    it('does not chase a load that wanders or frames that are noisy', () => {
      const loads: ((s: number, now: number, i: number) => number)[] = [
        // The view's cost goes up and down by 6% every 5 s, with 4% of noise.
        (s, now, i) =>
          (84 * s * s + 0.8) * (1 + 0.06 * Math.sin((now / 5000) * 2 * Math.PI) + 0.04 * noise(i)),
        // By 10% every 8 s and every 40 s.
        (s, now) => (84 * s * s + 0.8) * (1 + 0.1 * Math.sin((now / 8000) * 2 * Math.PI)),
        (s, now) => (84 * s * s + 0.8) * (1 + 0.1 * Math.sin((now / 40_000) * 2 * Math.PI)),
        // Steady, with 15% of noise.
        (s, _now, i) => holdsAt06(s) * (1 + 0.15 * noise(i)),
      ];
      for (const [k, load] of loads.entries()) {
        for (const refresh of [0, 60, 144, 30]) {
          const c = new RenderScaleController(TARGET);
          const { changes, slow } = watch(c, load, 1800, refresh);
          const label = `load ${k} at ${refresh} Hz`;
          // The scale changed every 2.5 s here before a small step down counted as a failure.
          expect(changes.length, label).toBeLessThanOrEqual(20);
          expect(changes.filter((x) => x.at > 600_000).length, label).toBeLessThanOrEqual(6);
          expect(slow, label).toBeLessThan(0.005);
          expect(c.scale, label).toBeGreaterThanOrEqual(0.5);
        }
      }
    });

    it('follows a load that comes and goes by a quarter no more often than without probes', () => {
      // ±25% over a minute: under 70% of the target in the trough, over 110% at the crest. The
      // scale goes up a step or two and down again each minute; probes must not add to that.
      const wave = (s: number, now: number) =>
        (84 * s * s + 0.8) * (1 + 0.25 * Math.sin((now / 60_000) * 2 * Math.PI));
      const c = new RenderScaleController(TARGET);
      const { changes, slow } = watch(c, wave, 1800);
      expect(changes.length).toBeLessThanOrEqual(30 * 4 + 6);
      expect(slow).toBeLessThan(0.002);
    });

    it('forgets a failed scale once the load has gone, and starts anew on reset', () => {
      // Too much for 0.65 during the first five minutes, then light enough for full scale, on
      // a display that hides the difference.
      const c = new RenderScaleController(TARGET);
      const eases = (s: number, now: number) => (now < 300_000 ? holdsAt06(s) : 20 * s * s + 2);
      const { changes } = watch(c, eases, 900, 60);
      expect(c.scale).toBe(1);
      expect(changes.every((x, i) => i === 0 || x.at - changes[i - 1]!.at >= 400)).toBe(true);
      // The app resets the controller when the load changes: no waiting then.
      const d = new RenderScaleController(TARGET);
      watch(d, holdsAt06, 200, 60);
      expect(d.scale).toBe(0.6);
      d.reset(0);
      const after = watch(d, (s) => 20 * s * s + 2, 40, 60);
      expect(d.scale).toBe(1);
      expect(after.changes.length).toBeLessThanOrEqual(8);
    });
  });

  describe('trials', () => {
    const TARGET = 1000 / 30;
    /** Noise in −1..1, the same on every run. */
    const noise = (i: number) => {
      const x = Math.sin(i * 12.9898) * 43758.5453;
      return (x - Math.floor(x)) * 2 - 1;
    };
    /**
     * A machine on a display, from `from` seconds on: frames cost `cost(scale, now, i)` ms and
     * are shown for whole refresh periods (`refresh` Hz; 0 = as they come). Returns the scale's
     * course: its changes, the share of the time at full scale, its mean over time and its
     * lowest value; and the frames: the share slower than 1.15 targets and their mean (ms).
     */
    function play(
      c: RenderScaleController,
      cost: (scale: number, now: number, i: number) => number,
      seconds: number,
      refresh = 0,
      from = 0,
    ) {
      const period = refresh > 0 ? 1000 / refresh : 0;
      const changes: { at: number; scale: number }[] = [];
      const start = from * 1000;
      let now = start;
      let frames = 0;
      let slow = 0;
      let full = 0;
      let sum = 0;
      let lowest = c.scale;
      while (now < start + seconds * 1000) {
        const work = cost(c.scale, now, frames);
        const ms = period > 0 ? Math.max(1, Math.ceil(work / period - 1e-9)) * period : work;
        now += ms;
        frames++;
        if (ms > TARGET * 1.15) slow++;
        if (c.scale === c.maxScale) full += ms;
        sum += ms * c.scale;
        const scale = c.record(ms, now);
        if (scale !== null) {
          // As the app does with a new scale (main.ts, applyRenderScale).
          c.set(scale, now);
          changes.push({ at: now, scale });
          lowest = Math.min(lowest, scale);
        }
      }
      const span = now - start;
      return {
        changes,
        full: full / span,
        scale: sum / span,
        lowest,
        slow: slow / frames,
        frame: span / frames,
      };
    }

    it('stays at full scale where the page thread sets the frame time', () => {
      // The machine this rule was made for: the page thread takes 24 to 36 ms a frame, more
      // than the GPU at full scale, so the frames come at 33 and 42 ms on a 120 Hz display and
      // at 50 ms where the page is slower. Fewer pixels shorten nothing (part 0), or the little
      // that a coarser terrain saves the page thread (parts 0.15 and 0.3 of its time at scale
      // 0). The scale sank to its floor here, a step every half second.
      const pages = [
        (now: number, i: number) => 30 + 4 * Math.sin((now / 7000) * 2 * Math.PI) + 4 * noise(i),
        (now: number, i: number) => 36 + 5 * Math.sin((now / 11_000) * 2 * Math.PI) + 5 * noise(i),
        (_now: number, i: number) => 47 + 6 * noise(i),
      ];
      for (const [k, page] of pages.entries()) {
        for (const part of [0, 0.15, 0.3]) {
          for (const refresh of [120, 60, 144, 0]) {
            const c = new RenderScaleController(TARGET);
            const cost = (s: number, now: number, i: number) =>
              Math.max(page(now, i) * (1 - part * (1 - s)) + 2, 24 * s * s);
            const { changes, full, scale, lowest } = play(c, cost, 1800, refresh);
            const label = `page ${k}, part ${part}, ${refresh} Hz`;
            // Judged by the share of the half hour at full scale, not by the scale at its
            // end: that moment may fall into a trial, and says nothing of the time before it.
            if (refresh === 60) {
              // Here a frame is shown for 33 or for 50 ms as the page's time crosses a period:
              // a third shorter or longer by chance, which is more than a trial asks for, and
              // where fewer pixels relieve the page thread (part 0.3) a lower scale does show
              // more frames for 33 ms. A step that passes is taken back within seconds or
              // climbed back from.
              expect(full, label).toBeGreaterThan(0.9);
              expect(scale, label).toBeGreaterThan(0.98);
              expect(lowest, label).toBeGreaterThanOrEqual(0.45);
              continue;
            }
            // A trial of about a second after a few seconds, then 1, 3, 7 and 15 minutes later
            // and then every ten: down and back each time. A few more where the frames change
            // their length between two trials and are tried as another load.
            expect(full, label).toBeGreaterThan(0.98);
            expect(scale, label).toBeGreaterThan(0.99);
            expect(lowest, label).toBeGreaterThanOrEqual(0.5);
            expect(changes.length, label).toBeLessThanOrEqual(20);
          }
        }
      }
    });

    it('comes down at once where the pixels set the frame time, and holds the target', () => {
      // 60 to 250 ms at full scale, all but a millisecond of it in the pixels, with 4% of
      // noise: every step gains what the pixels give, and none waits for more than its own
      // judgment.
      for (const full of [60, 100, 150, 250]) {
        // The highest scale that holds the target.
        let fits = 1;
        while ((full - 1) * fits * fits + 1 > TARGET) fits = Math.round(fits * 100 - 5) / 100;
        for (const refresh of [60, 120, 144, 0]) {
          const c = new RenderScaleController(TARGET);
          const cost = (s: number, _now: number, i: number) =>
            ((full - 1) * s * s + 1) * (1 + 0.04 * noise(i));
          const label = `${full} ms at ${refresh} Hz`;
          const start = play(c, cost, 8, refresh);
          // The first step comes with the third slow frame after the ten that settle where
          // every frame is over two targets, each shown for up to a refresh period longer
          // than it took. Under a lighter load it waits for sixteen frames to be judged
          // against: it came after three before, and three frames of a light load are no
          // measure of it (a step was kept or taken back by what a single frame did).
          const first = full > 2 * TARGET * 1.1 ? 14 : 27;
          expect(start.changes[0]!.at, label).toBeLessThan(first * (full * 1.04 + 17));
          expect(c.scale, label).toBeLessThanOrEqual(fits + 0.051);
          expect(c.scale, label).toBeGreaterThanOrEqual(fits - 0.101);
          // From then on the frames hold the target, and the scale stays where it fits.
          const rest = play(c, cost, 600, refresh, 8);
          expect(rest.frame, label).toBeLessThanOrEqual(TARGET * 1.1);
          expect(rest.slow, label).toBeLessThan(0.02);
          expect(rest.lowest, label).toBeGreaterThanOrEqual(fits - 0.101);
          expect(rest.changes.length, label).toBeLessThanOrEqual(16);
        }
      }
    });

    it('stops where the pixels stop setting the frame time', () => {
      // A mixed machine: the GPU takes 80 ms at full scale, the page thread 38 ms whatever the
      // scale. Down to 65% every step gains; from there on none does, and the frames stay at
      // 42 ms. The scale rests there, where it sank on to its floor.
      for (const refresh of [120, 60, 0]) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, _now: number, i: number) =>
          Math.max(38 + 2 * noise(i), 80 * s * s);
        const label = `${refresh} Hz`;
        const start = play(c, cost, 10, refresh);
        expect(start.changes[0]!.at, label).toBeLessThan(2000);
        expect(c.scale, label).toBeLessThanOrEqual(0.8);
        const rest = play(c, cost, 1800, refresh, 10);
        expect(rest.scale, label).toBeGreaterThan(0.65);
        expect(rest.scale, label).toBeLessThan(0.8);
        expect(rest.lowest, label).toBeGreaterThanOrEqual(0.5);
        expect(c.scale, label).toBeGreaterThanOrEqual(0.65);
        expect(c.scale, label).toBeLessThanOrEqual(0.8);
        // The frames are as long as the page thread makes them (50 ms on a 60 Hz display),
        // but for the probes upward that fail, ever more rarely.
        expect(rest.frame, label).toBeLessThan(refresh === 60 ? 51 : 42);
      }
    });

    it('follows a load in the pixels that comes and goes, and is back at full scale after', () => {
      // The page thread takes 38 ms: the frames are over the target, and the first trial, after
      // a second, gains nothing. From 100 s to 115 s the view is heavy on the GPU (70 ms at
      // full scale), as over water: that is another load, tried at once though the first trial
      // still waits, and this time the step gains. After it the lower scale gains nothing any
      // more, and no frame is on target to let the scale probe upward as it does elsewhere:
      // it climbs all the same, a step every two seconds, since no step costs a frame.
      for (const refresh of [120, 60, 0]) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, now: number, i: number) =>
          Math.max(38 + 2 * noise(i), now >= 100_000 && now < 115_000 ? 70 * s * s : 20 * s * s);
        const label = `${refresh} Hz`;
        const before = play(c, cost, 100, refresh);
        expect(before.full, label).toBeGreaterThan(0.97);
        expect(c.scale, label).toBe(1);
        const during = play(c, cost, 15, refresh, 100);
        // Once sixteen frames are the heavy view's: two to three seconds.
        expect(during.changes[0]!.at, label).toBeLessThan(104_000);
        // Down to 70%, where the page thread is the longer again, and not to the floor. (The
        // mean and the lowest of the spell, not the scale at its last moment, which may be a
        // trial's: a step below 70% is tried once, and taken back.)
        expect(during.scale, label).toBeLessThanOrEqual(0.9);
        expect(during.scale, label).toBeGreaterThanOrEqual(0.65);
        expect(during.lowest, label).toBeGreaterThanOrEqual(0.45);
        // The long frames of the heavy view last those seconds, not its fifteen.
        expect(during.frame, label).toBeLessThan(before.frame * 1.15);
        const after = play(c, cost, 600, refresh, 115);
        expect(c.scale, label).toBe(1);
        // Back at full scale within five minutes: a step up every two seconds, but for a
        // scale that a probe into the heavy view found too much twice, which waits its minute
        // and must then hold for another.
        const back = after.changes.find((x) => x.scale === 1)!;
        expect(back.at, label).toBeLessThan(115_000 + 300_000);
        expect(after.lowest, label).toBeGreaterThanOrEqual(0.5);
        expect(after.full, label).toBeGreaterThan(0.5);
      }
    });

    it('stays at full scale through a recorded run of a machine bound by its page thread', () => {
      // 480 frames in a row (16.6 s) of a benchmark flight through a village with the scale held
      // at 100%: Chrome on a 120 Hz display, 2878 × 1546 pixels, the page thread at 26 ms a
      // frame and the GPU at 24. Each digit is a frame's time in refresh periods of 8.33 ms.
      // They come round again for half an hour; the scale changes nothing about them.
      const recorded =
        '43544454454444454444345443544454354443544545345343544444345344444444344444545784' +
        '43535444445535444453445344544443444443444444435444444354345444534444345344444453' +
        '44444453444444544454435444444453445544444353445553533353435444535454444434534445' +
        '74344444544443434343546343646445455344544454445444545354445444555545444543444335' +
        '43574555645565565544543444455344453534444436564443444344534445435534433543444355' +
        '43344345584664344343534444435445343784443435444545464446434454544444354444445434';
      const periods = [...recorded].map(Number);
      expect(periods.length).toBe(480);
      const c = new RenderScaleController(TARGET);
      const cost = (_s: number, _now: number, i: number) =>
        (periods[i % periods.length]! * 1000) / 120;
      const { changes, full, scale, lowest } = play(c, cost, 1800);
      // It was at its floor of 35% within ten seconds, and stayed.
      expect(full).toBeGreaterThan(0.98);
      expect(scale).toBeGreaterThan(0.99);
      expect(lowest).toBeGreaterThanOrEqual(0.5);
      expect(changes.length).toBeLessThanOrEqual(16);
      expect(c.scale).toBe(1);

      // As the app runs it: the quality governor's steps and the end of its warm-up call
      // `reset` at any moment, also between a step down and its judgment. The step is then
      // taken back (it stood before, unjudged, and every reset could leave one behind). What
      // the trials have learned goes with a reset, the wait after a step that gained nothing
      // too: each reset costs one trial, a second at 70%.
      for (const every of [20, 45, 120]) {
        const d = new RenderScaleController(TARGET);
        let now = 0;
        let fullMs = 0;
        let next = every * 1000;
        for (let i = 0; now < 900_000; i++) {
          const ms = cost(d.scale, now, i);
          now += ms;
          if (d.scale === 1) fullMs += ms;
          const to = d.record(ms, now);
          if (to !== null) d.set(to, now);
          if (now >= next) {
            next += every * 1000;
            d.reset(now);
          }
        }
        expect(fullMs / now, `reset every ${every} s`).toBeGreaterThan(0.92);
        expect(d.scale, `reset every ${every} s`).toBe(1);
      }
    });

    it('takes a step back that `reset` finds unjudged, and hands the scale out', () => {
      // The page thread takes 45 ms: the first step down is a trial that would fail.
      const c = new RenderScaleController(TARGET);
      let now = 0;
      let to: number | null = null;
      while (to === null) {
        now += 45;
        to = c.record(45, now);
      }
      expect(to).toBe(0.7);
      c.set(to, now);
      c.reset(now);
      // The scale is the one before the step, and the next frame tells the app so.
      expect(c.scale).toBe(1);
      expect(c.record(45, now + 45)).toBe(1);
      expect(c.record(45, now + 90)).toBeNull();
    });

    it('shows its gain where the display shows less of it', () => {
      // A frame of 60 to 65 ms is on a 60 Hz display for 66.7 ms, and with half its pixels,
      // if a sixth of its time is not in them, for 50: a quarter shorter, where the rule asked
      // for 25.5% and kept these machines at 15 frames a second. Where the browser caps the
      // page at 30 frames a second the first deep step shows nothing at all (two periods stay
      // two), and the trial goes one step deeper before it gives up.
      const machines: [number, number, number, number][] = [
        [60, 58, 6, 0],
        [60, 45, 15, 0.03],
        [60, 50, 10, 0],
        [120, 45, 20, 0],
        [30, 50, 10, 0.03],
        [30, 60, 5, 0.03],
      ];
      for (const [refresh, pixels, rest, vary] of machines) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, _now: number, i: number) =>
          (pixels * s * s + rest) * (1 + vary * noise(i));
        const label = `${pixels} s² + ${rest} ms at ${refresh} Hz`;
        play(c, cost, 30, refresh);
        const held = play(c, cost, 600, refresh, 30);
        expect(held.frame, label).toBeLessThanOrEqual(TARGET * 1.1);
        expect(held.slow, label).toBeLessThan(0.05);
        expect(held.changes.length, label).toBeLessThanOrEqual(16);
      }
    });

    it('comes down under a light load in the pixels, whatever its first frames were', () => {
      // 34 to 40 ms at full scale with 5 to 10% of noise: on a display the frames come at 33
      // and 50 ms by chance. A step judged against three such frames was kept or refused by
      // what they happened to be, and a refused one left a minute of slow frames.
      for (const [refresh, full, vary] of [
        [60, 35, 0.05],
        [60, 35, 0.1],
        [60, 37, 0.05],
        [120, 39, 0.05],
        [144, 41, 0.05],
      ] as const) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, _now: number, i: number) =>
          ((full - 1) * s * s + 1) * (1 + vary * noise(i));
        const label = `${full} ms ± ${vary} at ${refresh} Hz`;
        play(c, cost, 30, refresh);
        const held = play(c, cost, 600, refresh, 30);
        expect(held.frame, label).toBeLessThanOrEqual(TARGET * 1.1);
        expect(held.slow, label).toBeLessThan(0.05);
        expect(held.lowest, label).toBeGreaterThanOrEqual(0.7);
      }
    });

    it('tries the load that follows a spell on the page thread', () => {
      // Half a minute of loading, 80 ms a frame on the page thread: a step down gains
      // nothing and the next waits a minute, and another. Then the view costs 63 ms, all but
      // 3 of them in the pixels. Its frames are shorter than those the step was refused
      // under: another load, tried at once. (Only a heavier one was, and this one waited.)
      for (const refresh of [60, 0]) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, now: number, i: number) =>
          (now < 30_000 ? 80 : 60 * s * s + 3) * (1 + 0.03 * noise(i));
        const label = `${refresh} Hz`;
        const loading = play(c, cost, 30, refresh);
        expect(loading.full, label).toBeGreaterThan(0.9);
        play(c, cost, 10, refresh, 30);
        const held = play(c, cost, 300, refresh, 40);
        expect(held.frame, label).toBeLessThanOrEqual(TARGET * 1.1);
        expect(held.scale, label).toBeLessThanOrEqual(0.75);
      }
    });

    it('rests at its floor where the target is out of reach', () => {
      // 28 ms outside the pixels and 200 ms in them at full scale, on a 144 Hz display: 52 ms
      // at the floor. The scale went up and down there, several resizes a minute, each probe
      // upward taken for a step that no step down could answer.
      const c = new RenderScaleController(TARGET);
      const cost = (s: number, _now: number, i: number) =>
        (200 * s * s + 28) * (1 + 0.04 * noise(i));
      play(c, cost, 600, 144);
      const rest = play(c, cost, 3000, 144, 600);
      // A probe upward after 1, 3, 7 and 15 minutes and then every ten, twice each.
      expect(rest.changes.length).toBeLessThanOrEqual(24);
      expect(rest.scale).toBeLessThan(0.37);
      expect(rest.lowest).toBe(0.35);
    });

    it('comes down where the page thread and the pixels add up', () => {
      // 20 ms on the page thread and then 20 to 34 ms in the pixels, one after the other: at
      // the target the pixels are less than half of the frame, and the rule asked for a half
      // of what they alone would give. These machines stopped above the target.
      for (const pixels of [20, 34]) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, _now: number, i: number) =>
          (20 + pixels * s * s) * (1 + 0.03 * noise(i));
        const label = `20 + ${pixels} s² ms`;
        play(c, cost, 90, 120);
        const held = play(c, cost, 600, 120, 90);
        expect(held.frame, label).toBeLessThanOrEqual(TARGET * 1.1);
        expect(held.slow, label).toBeLessThan(0.1);
      }
    });

    it('keeps its scale through long frames that the page thread makes every few', () => {
      // 28 ms a frame, and every sixth or twelfth takes 60 to 150 ms more on the page thread
      // (tiles building): fewer pixels shorten none of them. The scale came down for them
      // and went back up, over and over.
      for (const [every, extra] of [
        [6, 60],
        [12, 150],
      ] as const) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, _now: number, i: number) =>
          25 * s * s + 3 + (i % every === 0 ? extra : 0);
        const label = `${extra} ms every ${every}`;
        const { scale, lowest, changes } = play(c, cost, 900, 60);
        expect(scale, label).toBeGreaterThan(0.97);
        expect(lowest, label).toBeGreaterThanOrEqual(0.85);
        expect(changes.length, label).toBeLessThanOrEqual(12);
      }
    });

    it('stays up where a browser caps a page-bound machine at 30 frames a second', () => {
      // The page thread takes 31 to 35 ms and every frame is shown for 33 or 67 ms: twice as
      // long by chance, which any rule of gain takes for proof now and then. The trial is
      // then seen to fail on its way back, or the step is climbed back from.
      const c = new RenderScaleController(TARGET);
      const cost = (_s: number, _now: number, i: number) => 33 + 2 * noise(i);
      const { full, scale } = play(c, cost, 3600, 30);
      expect(full).toBeGreaterThan(0.9);
      expect(scale).toBeGreaterThan(0.97);
    });

    it('climbs back where the frames stay a little over the target', () => {
      // The page thread takes 30 ms: 34.7 ms on a 144 Hz display, 4% over the target and
      // within the tenth that steps nothing down. A spell in the pixels (70 ms at full scale,
      // from 20 s to 35 s) brings the scale down, with proof. After it no step down was due
      // that could lose the proof, and no frame was on target to probe from: the scale stayed.
      for (const refresh of [144, 120]) {
        const c = new RenderScaleController(TARGET);
        const cost = (s: number, now: number, i: number) =>
          Math.max(30 + noise(i), (now >= 20_000 && now < 35_000 ? 70 : 20) * s * s);
        const label = `${refresh} Hz`;
        play(c, cost, 35, refresh);
        expect(c.scale, label).toBeLessThan(0.9);
        const after = play(c, cost, 600, refresh, 35);
        const back = after.changes.find((x) => x.scale === 1);
        expect(back, label).toBeDefined();
        expect(back!.at, label).toBeLessThan(35_000 + 240_000);
        expect(after.full, label).toBeGreaterThan(0.6);
        expect(c.scale, label).toBe(1);
      }
    });
  });

  it('never leaves its range', () => {
    // A second a frame at full scale, all of it in the pixels. This test had a second whatever
    // the scale, and so pinned the ratchet: the scale went to its floor for nothing. Such a
    // machine now stays at the top of its range.
    const c = new RenderScaleController(1000 / 30, 0.35, 1);
    expect(run(c, (s) => 1000 * s * s, 30)).toBe(0.35);
    const d = new RenderScaleController(1000 / 30, 0.35, 1);
    // (Its trial lasts the 26 frames from the 13th on.)
    expect(run(d, () => 1000, 80)).toBe(1);
    const e = new RenderScaleController(1000 / 30, 0.5, 0.8);
    expect(run(e, () => 5, 30)).toBe(0.8);
    expect(run(e, (s) => 1000 * s * s, 30)).toBe(0.5);
  });
});
