/**
 * The walker's recorded input replay (WP-2.115, `tests/helpers/walkReplay.ts`): the reference
 * walker replays the inputs recorded on seed 1983's `walk` and `tunnel` bench paths, on the
 * recorded drawn ground along them, and reaches the recorded positions within a millimeter. The
 * recording was made on the ground controller before the cut into `KinematicBody`; re-record
 * (`tools/walkReplay.preview.ts`, `RECORD=1`) only for a change that means to move the walker.
 */
import { describe, expect, it } from 'vitest';
import { Walker } from '../src/reference/walker';
import {
  groundWalker,
  readReplay,
  readTape,
  replayDifference,
  runReplay,
} from './helpers/walkReplay';

describe('the reference walker replays its recorded walks', () => {
  for (const name of ['walk', 'tunnel']) {
    it(`walks the ${name} path to the recorded positions`, () => {
      const tape = readTape(name);
      const replay = readReplay(name);
      const walker = new Walker(tape.radius);
      const ground = groundWalker(walker, tape);
      const d = replayDifference(runReplay(walker, tape, replay), replay.positions);
      expect(d.count).toBe(replay.positions.length);
      expect(d.horizontal).toBeLessThan(1e-3);
      expect(d.vertical).toBeLessThan(1e-3);
      expect(ground.off.count).toBe(0);
    });
  }
});
