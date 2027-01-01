import { describe, expect, it } from 'vitest';
import { MAP_PACE, MapPace } from '../src/app/mapPace';

describe("the map's pace in the console", () => {
  const run = () => {
    const lines: string[] = [];
    let now = 0;
    const pace = new MapPace({
      done: () => Promise.resolve(),
      beside: () => '35% of the pixels',
      say: (l) => lines.push(l),
      now: () => now,
    });
    const play = (ms: number, seconds: number) => {
      for (let t = 0; t < seconds * 1000; t += ms) {
        now += ms;
        pace.frame(ms, 3);
      }
    };
    return { lines, play, pace };
  };

  it('tells of a slow map, of its recovery, and then no more', () => {
    const { lines, play } = run();
    play(100, 16);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[map\] 10 frames a second: a frame 100 ms/);
    expect(lines[0]).toContain('35% of the pixels');
    play(16, 31);
    expect(lines).toHaveLength(2);
    play(16, 130);
    expect(lines).toHaveLength(2);
  });

  it('tells more and more seldom, and nothing by a hidden page', () => {
    const { lines, play, pace } = run();
    pace.frame(60_000, 3);
    expect(lines).toHaveLength(0);
    play(100, 110);
    expect(lines).toHaveLength(3);
    play(100, 3600);
    expect(lines).toHaveLength(MAP_PACE.lines);
  });
});
