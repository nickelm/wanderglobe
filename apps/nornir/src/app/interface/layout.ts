/**
 * Layouts (P-084, D-1508): where each window of the interface stands, how large it is, how dense its
 * background, and whether it shows. Plain data, read back from the browser with care; no function here
 * changes what it is given, and nothing here knows of skins or of what the slots hold.
 *
 * A window hangs from the nearest edge of the screen, or from its middle, a distance away. So windows
 * keep their distances to each other as the browser is resized, and `boxOf` holds each on the screen.
 */
import { DEFAULT_TALK, readTalk, tabsIn } from './talk';
import type { Talk } from './talk';

export const WINDOW_IDS = [
  'group',
  'compass',
  'map',
  'quests',
  'messages',
  'messages2',
  'targets',
  'bars',
  'bank',
  'sky',
] as const;
export type WindowId = (typeof WINDOW_IDS)[number];

export const WINDOW_NAMES: Readonly<Record<WindowId, string>> = {
  group: 'Group',
  compass: 'Compass',
  map: 'Map',
  quests: 'Quests',
  messages: 'Messages',
  messages2: 'Second messages',
  targets: 'Friendly target, you, enemy target',
  bars: 'Quickbars',
  bank: 'Main window tabs',
  sky: 'Hour and weather',
};

export type Edge = 'start' | 'middle' | 'end';
const EDGES: readonly Edge[] = ['start', 'middle', 'end'];

/** Where a window hangs along one axis: `start` is left or top; from `middle`, `off` is its center's. */
export interface Hang {
  readonly from: Edge;
  /** px, before the interface is drawn larger or smaller. */
  readonly off: number;
}

export interface Place {
  readonly x: Hang;
  readonly y: Hang;
  /** 1 for the design's size. */
  readonly size: number;
  /** The background's opacity, 0 to 1. */
  readonly back: number;
  readonly shown: boolean;
}

export interface Layout {
  readonly windows: Readonly<Record<WindowId, Place>>;
  /** Whose names stand over their heads; `own` is the player's. */
  readonly names: { readonly enemies: boolean; readonly friends: boolean; readonly own: boolean };
  /** Whether the second and the third bar show; their keys work all the same. */
  readonly bars: { readonly ctrl: boolean; readonly alt: boolean };
  /** How far out the round map is, in doublings: 0 as designed, below it closer. */
  readonly zoom: number;
  /** Which tab shows which messages, and in what color. */
  readonly talk: Talk;
}

export const SIZES = { least: 0.7, most: 1.6 };
/** How close and how far the round map goes (`Layout.zoom`). */
export const ZOOMS = { least: -3, most: 3 };
/** The screen that the design is drawn for; on a smaller one all is drawn smaller, down to `least`. */
export const SCREEN = { width: 1280, height: 700, least: 0.7 };

const at = (
  x: readonly [Edge, number],
  y: readonly [Edge, number],
  back: number,
  shown = true,
): Place => ({
  x: { from: x[0], off: x[1] },
  y: { from: y[0], off: y[1] },
  size: 1,
  back,
  shown,
});

/** How far down the quests stand with the round map over them (px). */
const UNDER_MAP = 206;

export const DEFAULT_LAYOUT: Layout = {
  windows: {
    group: at(['start', 22], ['start', 22], 0.72),
    compass: at(['middle', 0], ['start', 14], 0.72),
    map: at(['end', 22], ['start', 22], 0.72, false),
    quests: at(['end', 22], ['start', 22], 0.5),
    messages: at(['start', 24], ['end', 122], 0),
    messages2: at(['end', 22], ['end', 268], 0, false),
    targets: at(['middle', 0], ['end', 99], 0.76),
    bars: at(['middle', 0], ['end', 17], 0.9),
    bank: at(['end', 22], ['end', 106], 0.72),
    sky: at(['end', 22], ['end', 206], 0.72, false),
  },
  names: { enemies: true, friends: true, own: true },
  bars: { ctrl: true, alt: true },
  zoom: 0,
  talk: DEFAULT_TALK,
};

/** The sizes of the whole interface that a player may choose, over what the screen gives it. */
export const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;

/** How much larger or smaller than designed all is drawn on this screen. */
export const fitOf = (width: number, height: number): number =>
  Math.max(SCREEN.least, Math.min(1, width / SCREEN.width, height / SCREEN.height));

interface Size {
  readonly width: number;
  readonly height: number;
}
const clamp = (v: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, v));

function along({ from, off }: Hang, own: number, screen: number, scale: number): number {
  const d = off * scale;
  const want = from === 'start' ? d : from === 'end' ? screen - own - d : (screen - own) / 2 + d;
  // What is larger than the screen begins at its beginning.
  return clamp(want, 0, Math.max(0, screen - own));
}

/** Where a window's upper left corner is on the screen (px); `own` its size as drawn. */
export const boxOf = (
  p: Place,
  own: Size,
  screen: Size,
  scale: number,
): { x: number; y: number } => ({
  x: Math.round(along(p.x, own.width, screen.width, scale)),
  y: Math.round(along(p.y, own.height, screen.height, scale)),
});

/** So near the middle (px) that a window dropped there hangs from it. */
const NEAR = 8;
function hang(corner: number, own: number, screen: number, scale: number): Hang {
  const spot = clamp(corner, 0, Math.max(0, screen - own));
  const middle = spot + own / 2;
  const from: Edge = middle < screen / 3 ? 'start' : middle > (2 * screen) / 3 ? 'end' : 'middle';
  if (from === 'start') return { from, off: spot / scale };
  if (from === 'end') return { from, off: (screen - own - spot) / scale };
  const off = middle - screen / 2;
  return { from, off: Math.abs(off) < NEAR ? 0 : off / scale };
}

/** The same window with its upper left corner here. */
export const placedAt = (
  p: Place,
  corner: { x: number; y: number },
  own: Size,
  screen: Size,
  scale: number,
): Place => ({
  ...p,
  x: hang(corner.x, own.width, screen.width, scale),
  y: hang(corner.y, own.height, screen.height, scale),
});

/** The layout with its round map a step closer (-1) or farther out (1), as far as it goes. */
export const zoomed = (l: Layout, by: number): Layout => ({
  ...l,
  zoom: clamp(l.zoom + by, ZOOMS.least, ZOOMS.most),
});

/** The layout with something of a window changed. */
export const withWindow = (l: Layout, id: WindowId, change: Partial<Place>): Layout => ({
  ...l,
  windows: { ...l.windows, [id]: { ...l.windows[id], ...change } },
});

const hangs = (p: Place, x: Hang, y: Hang): boolean =>
  p.x.from === x.from && p.x.off === x.off && p.y.from === y.from && p.y.off === y.off;

/**
 * The layout with a window shown or hidden. The round map and the quests share the upper right corner:
 * quests that nobody has moved go down for the map, and up again without it.
 */
export function withShown(l: Layout, id: WindowId, shown: boolean): Layout {
  const to = withWindow(l, id, { shown });
  const { map, quests } = DEFAULT_LAYOUT.windows;
  if (id !== 'map' || !hangs(l.windows.map, map.x, map.y)) return to;
  const under: Hang = { from: 'start', off: UNDER_MAP };
  const [was, now] = shown ? [quests.y, under] : [under, quests.y];
  return hangs(l.windows.quests, quests.x, was) ? withWindow(to, 'quests', { y: now }) : to;
}

/** The layout with other tabs: the second window shows while a tab stands in it. */
export function withTalk(l: Layout, talk: Talk): Layout {
  const had = tabsIn(l.talk, 'messages2').length;
  const has = tabsIn(talk, 'messages2').length;
  const to = { ...l, talk };
  return !had === !has ? to : withWindow(to, 'messages2', { shown: has > 0 });
}

const record = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
const number = (x: unknown, least: number, most: number, or: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? clamp(x, least, most) : or;
const yes = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);

/** Reads a layout from JSON; whatever is missing or cannot be is as in the default one. */
export function readLayout(raw: unknown): Layout {
  const { windows, names, bars, zoom, talk } = record(raw);
  const d = DEFAULT_LAYOUT;
  const hangOf = (x: unknown, or: Hang): Hang => {
    const { from, off } = record(x);
    return EDGES.includes(from as Edge) && typeof off === 'number' && Number.isFinite(off)
      ? { from: from as Edge, off: clamp(off, -10_000, 10_000) }
      : or;
  };
  const place = (id: WindowId): Place => {
    const p = record(record(windows)[id]);
    const or = d.windows[id];
    return {
      x: hangOf(p.x, or.x),
      y: hangOf(p.y, or.y),
      size: number(p.size, SIZES.least, SIZES.most, or.size),
      back: number(p.back, 0, 1, or.back),
      shown: yes(p.shown, or.shown),
    };
  };
  const n = record(names);
  const b = record(bars);
  const l: Layout = {
    windows: Object.fromEntries(WINDOW_IDS.map((id) => [id, place(id)])) as Layout['windows'],
    names: { enemies: yes(n.enemies, true), friends: yes(n.friends, true), own: yes(n.own, true) },
    bars: { ctrl: yes(b.ctrl, true), alt: yes(b.alt, true) },
    zoom: Math.round(number(zoom, ZOOMS.least, ZOOMS.most, d.zoom)),
    talk: readTalk(talk),
  };
  // Where the map stood at first, under the quests: whoever left it there has it in the corner now.
  const { x, y } = d.windows.map;
  if (!hangs(l.windows.map, x, { from: 'start', off: 152 })) return l;
  return withShown(withWindow(l, 'map', { x, y }), 'map', l.windows.map.shown);
}
