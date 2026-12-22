/**
 * Nornir's character controller under the engine's walker (WP-2.115): with the reference body's
 * values and its own rules of WP-2.122 switched off, it replays the engine's recorded walks on
 * seed 1983's `walk` and `tunnel` bench paths to the positions the ground controller reached
 * before the cut, within a millimeter. So what those rules add is all that differs.
 */
import { describe, expect, it } from 'vitest';
import { REFERENCE_TUNING, Walker } from '@nickelm/wanderglobe/reference';
import {
  groundWalker,
  readReplay,
  readTape,
  replayDifference,
  runReplay,
} from '@nickelm/wanderglobe/testing/walkReplay';
import { CHARACTER_TUNING, CharacterController } from '../src/game/character/controller';
import type { CharacterTuning } from '../src/game/character/controller';

const { wadeDepth, ...reference } = REFERENCE_TUNING;
const AS_REFERENCE: CharacterTuning = {
  ...CHARACTER_TUNING,
  ...reference,
  uphillMin: 1,
  maxStand: Infinity,
  swimDepth: Infinity,
  deflect: false,
};

describe("Nornir's controller replays the engine's recorded walks", () => {
  for (const name of ['walk', 'tunnel']) {
    it(`walks the ${name} path to the recorded positions`, () => {
      const tape = readTape(name);
      const replay = readReplay(name);
      const walker = new Walker(tape.radius, (g) => {
        const c = new CharacterController(tape.radius, g);
        c.tuning = AS_REFERENCE;
        c.gate = (to, floor) => !(g.water?.(to) === true && floor < wadeDepth);
        return c;
      });
      groundWalker(walker, tape);
      const d = replayDifference(runReplay(walker, tape, replay), replay.positions);
      expect(d.count).toBe(replay.positions.length);
      expect(d.horizontal).toBeLessThan(1e-3);
      expect(d.vertical).toBeLessThan(1e-3);
    });
  }
});
