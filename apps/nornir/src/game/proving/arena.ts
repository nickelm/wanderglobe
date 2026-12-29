/**
 * The arena (WP-2.224): a round field of grass with a few hills and a wall round it, to try the classes
 * and the group's scripts in. Nothing stands in the way of a spell or a charge but the hills.
 */
import { parseLayout } from './layout';
import type { BoxPiece, BumpPiece, ProvingLayout } from './layout';

/** From the middle to the wall's own middle (m). */
const RADIUS = 120;
const WALL = { sides: 32, thick: 2, height: 4, higher: 0.6 };

/** The wall: a ring of blocks, every second one a little higher. */
const wall = Array.from({ length: WALL.sides }, (_, i): BoxPiece => {
  const a = (2 * Math.PI * i) / WALL.sides;
  return {
    kind: 'box',
    x: RADIUS * Math.sin(a),
    y: RADIUS * Math.cos(a),
    heading: a + Math.PI / 2,
    length: 2 * (RADIUS + WALL.thick / 2) * Math.tan(Math.PI / WALL.sides),
    width: WALL.thick,
    height: WALL.height + (i % 2) * WALL.higher,
  };
});

const hill = (x: number, y: number, height: number, radius: number): BumpPiece => ({
  kind: 'bump',
  x,
  y,
  height,
  radius,
});

export const ARENA_LAYOUT: ProvingLayout = parseLayout({
  name: 'Arena',
  origin: { lat: 0.5, lon: 0.25, elevation: 100 },
  half: 125,
  // The spots of the foes, made for the course, come nearer the middle.
  spread: 0.6,
  spawn: { x: 0, y: 0, heading: 0 },
  pieces: [
    ...wall,
    // None is steeper than 20°, so every body walks over them, and two are high enough to hide behind.
    hill(-62, 52, 6, 30),
    hill(70, 44, 4, 24),
    hill(-50, -64, 3, 20),
    hill(58, -58, 7, 34),
    { kind: 'dummy', label: 'Straw dummy', x: -5, y: -16, heading: 0, strikesBack: false },
    { kind: 'dummy', label: 'Timber dummy', x: 0, y: -18, heading: 0, strikesBack: false },
    { kind: 'dummy', label: 'Sparring dummy', x: 8, y: -20, heading: 0, strikesBack: true },
    { kind: 'den', label: 'Varg den', x: 18, y: 36, radius: 24 },
  ],
});
