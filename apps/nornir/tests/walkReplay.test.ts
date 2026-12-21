/**
 * Nornir's character controller under the engine's walker (WP-2.115): until WP-2.122 changes
 * its rules, it replays the engine's recorded walks on seed 1983's `walk` and `tunnel` bench
 * paths to the positions the ground controller reached before the cut, within a millimeter.
 */
import { describe, expect, it } from 'vitest';
import { Walker } from '@nickelm/wanderglobe/reference';
import {
  groundWalker,
  readReplay,
  readTape,
  replayDifference,
  runReplay,
} from '@nickelm/wanderglobe/testing/walkReplay';
import { CharacterController } from '../src/game/character/controller';

describe("Nornir's controller replays the engine's recorded walks", () => {
  for (const name of ['walk', 'tunnel']) {
    it(`walks the ${name} path to the recorded positions`, () => {
      const tape = readTape(name);
      const replay = readReplay(name);
      const walker = new Walker(tape.radius, (g) => new CharacterController(tape.radius, g));
      groundWalker(walker, tape);
      const d = replayDifference(runReplay(walker, tape, replay), replay.positions);
      expect(d.count).toBe(replay.positions.length);
      expect(d.horizontal).toBeLessThan(1e-3);
      expect(d.vertical).toBeLessThan(1e-3);
    });
  }
});
