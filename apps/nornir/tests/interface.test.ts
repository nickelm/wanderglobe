/** The interface's foundation (P-084, WP-2.261): layouts, skins and keys apart, and text one can read. */
import { describe, expect, it } from 'vitest';
import {
  CONTEXT_ACTIONS,
  DEFAULT_BINDINGS,
  INTERFACE_ACTIONS,
  withInterface,
} from '../src/app/input/actions';
import { InputManager } from '../src/app/input/inputManager';
import {
  boxOf,
  DEFAULT_LAYOUT,
  fitOf,
  placedAt,
  readLayout,
  WINDOW_IDS,
  withShown,
  withWindow,
  zoomed,
  ZOOMS,
} from '../src/app/interface/layout';
import {
  contrastOf,
  outlined,
  READABLE,
  SKIN_IDS,
  SKINS,
  skinVars,
  TILES,
  worstOver,
} from '../src/app/interface/skin';
import { LAYOUT_LIMITS, LayoutStore, ScaleStore, SkinStore } from '../src/app/interface/stores';
import { BarsStore } from '../src/app/proving/barsStore';

/** The browser's storage, for a test. */
function storage() {
  const kept = new Map<string, string>();
  const keep = () => ({
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  return { kept, keep };
}

const SCREENS = [
  [1456, 819],
  [2560, 1440],
  [1280, 700],
  [900, 560],
  [640, 360],
] as const;

describe('a layout', () => {
  it('stands as in the design at its size', () => {
    const at = (id: 'group' | 'compass' | 'bank', width: number, height: number) =>
      boxOf(DEFAULT_LAYOUT.windows[id], { width, height }, { width: 1456, height: 819 }, 1);
    expect(at('group', 244, 156)).toEqual({ x: 22, y: 22 });
    expect(at('compass', 436, 56)).toEqual({ x: 510, y: 14 });
    expect(at('bank', 310, 92)).toEqual({ x: 1124, y: 621 });
  });

  it.each(SCREENS)('keeps every window on a screen of %i by %i, wherever it was put', (w, h) => {
    const screen = { width: w, height: h };
    const scale = fitOf(w, h);
    const own = { width: 300 * scale, height: 90 * scale };
    for (const id of WINDOW_IDS)
      for (const corner of [
        { x: -500, y: -500 },
        { x: 9000, y: 9000 },
        { x: w / 2, y: h / 3 },
      ]) {
        const p = placedAt(DEFAULT_LAYOUT.windows[id], corner, own, screen, scale);
        for (const [sw, sh] of SCREENS) {
          const box = boxOf(p, own, { width: sw, height: sh }, fitOf(sw, sh));
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + own.width).toBeLessThanOrEqual(sw + 1);
          expect(box.y + own.height).toBeLessThanOrEqual(sh + 1);
        }
      }
  });

  it('is where it was dropped, and keeps its distance to the nearest edge', () => {
    const own = { width: 200, height: 60 };
    const screen = { width: 1456, height: 819 };
    const p = placedAt(DEFAULT_LAYOUT.windows.group, { x: 1200, y: 700 }, own, screen, 1);
    expect(boxOf(p, own, screen, 1)).toEqual({ x: 1200, y: 700 });
    expect(boxOf(p, own, { width: 1920, height: 1080 }, 1)).toEqual({ x: 1664, y: 961 });
  });

  it('is read back as it was, and what cannot be is as in the first one', () => {
    expect(readLayout(JSON.parse(JSON.stringify(DEFAULT_LAYOUT)))).toEqual(DEFAULT_LAYOUT);
    for (const junk of [null, 3, 'x', [], { windows: 4 }, { windows: { group: { x: 1 } } }])
      expect(readLayout(junk)).toEqual(DEFAULT_LAYOUT);
    const { size, back } = readLayout({ windows: { group: { size: 99, back: -1 } } }).windows.group;
    expect([size, back]).toEqual([1.6, 0]);
  });

  it('has its round map closer and farther out, a step at a time and no more than it goes', () => {
    let l = DEFAULT_LAYOUT;
    const seen = [-1, -1, -1, 1].map((by) => (l = zoomed(l, by)).zoom);
    expect(seen).toEqual([-1, -2, -2, -1]);
    for (let i = 0; i < 9; i++) l = zoomed(l, 1);
    expect(l.zoom).toBe(ZOOMS.most);
    expect(readLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
    expect([99, 1.4, 'x'].map((zoom) => readLayout({ zoom }).zoom)).toEqual([ZOOMS.most, 1, 0]);
  });

  it('has its round map in the corner, the quests under it, and both as they were without it', () => {
    const on = withShown(DEFAULT_LAYOUT, 'map', true);
    expect(on.windows.map).toEqual({ ...DEFAULT_LAYOUT.windows.quests, back: 0.72 });
    expect(on.windows.quests.y.off).toBeGreaterThan(168 + on.windows.map.y.off);
    expect(withShown(on, 'map', false)).toEqual(DEFAULT_LAYOUT);
    // Quests that were moved stay where they are, and so they do for a map that was.
    const moved = withWindow(DEFAULT_LAYOUT, 'quests', { x: { from: 'start', off: 5 } });
    expect(withShown(moved, 'map', true).windows.quests).toEqual(moved.windows.quests);
    const away = withWindow(DEFAULT_LAYOUT, 'map', { x: { from: 'start', off: 5 } });
    expect(withShown(away, 'map', true).windows.quests).toEqual(away.windows.quests);
  });

  it('kept from before the map stood in the corner has it there now', () => {
    const before = withWindow(DEFAULT_LAYOUT, 'map', { y: { from: 'start', off: 152 } });
    const kept = (shown: boolean) => readLayout(withWindow(before, 'map', { shown }));
    expect(kept(false)).toEqual(DEFAULT_LAYOUT);
    expect(kept(true)).toEqual(withShown(DEFAULT_LAYOUT, 'map', true));
  });
});

describe('what a player keeps', () => {
  it('names layouts, changes between them, and has them again after a reload', () => {
    const { keep } = storage();
    const store = new LayoutStore(keep);
    expect(store.saveAs('Healer')).toBe(true);
    store.layout = withWindow(store.layout, 'group', { back: 0.1 });
    expect(store.saveAs('Melee')).toBe(true);
    store.layout = withWindow(store.layout, 'group', { back: 0.9 });
    const back = () => store.layout.windows.group.back;
    expect(store.next()).toBe('Default');
    expect(back()).toBe(DEFAULT_LAYOUT.windows.group.back);
    expect(store.next()).toBe('Healer');
    expect(back()).toBe(0.1);
    const again = new LayoutStore(keep);
    expect([again.name, again.names]).toEqual(['Healer', ['Default', 'Healer', 'Melee']]);
    expect(again.layout).toEqual(store.layout);
    again.reset();
    expect(again.layout).toEqual(DEFAULT_LAYOUT);
    again.drop();
    expect([again.name, again.names]).toEqual(['Default', ['Default', 'Melee']]);
    again.drop();
    expect(again.names).toContain('Default');
  });

  it('has the size of all of it again after a reload, and only a size that there is', () => {
    const { keep } = storage();
    const scales = new ScaleStore(keep);
    expect(scales.scale).toBe(1);
    scales.scale = 1.25;
    expect(new ScaleStore(keep).scale).toBe(1.25);
    scales.scale = 7;
    expect(new ScaleStore(keep).scale).toBe(1);
  });

  it('has room for so many, and none without a name', () => {
    const store = new LayoutStore(() => null);
    expect(store.saveAs('  ')).toBe(false);
    for (let i = 1; i < LAYOUT_LIMITS.layouts; i++) expect(store.saveAs(`L${i}`)).toBe(true);
    expect(store.saveAs('one more')).toBe(false);
    expect(store.saveAs('L1')).toBe(true);
  });

  it('keeps the skin, the layout and the slots apart: a change to one leaves the others', () => {
    const { kept, keep } = storage();
    const skins = new SkinStore(keep);
    const layouts = new LayoutStore(keep);
    const bars = new BarsStore(keep as never);
    const wrote = (act: () => void) => {
      const before = new Map(kept);
      act();
      return [...kept].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);
    };
    const skin = wrote(() => (skins.skin = 'night'));
    const layout = wrote(
      () => (layouts.layout = withWindow(layouts.layout, 'map', { shown: true })),
    );
    const slots = wrote(() => bars.toggle(1));
    expect([skin.length, layout.length, slots.length]).toEqual([1, 1, 1]);
    expect(new Set([...skin, ...layout, ...slots]).size).toBe(3);
    expect(new SkinStore(keep).skin).toBe('night');
  });
});

describe('a skin', () => {
  it.each(SKIN_IDS)('%s has a value for each variable', (id) => {
    for (const [name, value] of Object.entries(skinVars(SKINS[id])))
      expect(`${name}: ${value}`).not.toMatch(/undefined|NaN/);
  });

  it.each(SKIN_IDS)('%s reads at every opacity over snow, night and grass', (id) => {
    const s = SKINS[id];
    for (let a = 0; a <= 1.0001; a += 0.05) {
      if (outlined(s, a)) continue;
      expect(worstOver(s.ink, s.back, a)).toBeGreaterThanOrEqual(READABLE);
      expect(worstOver(s.soft, s.back, a)).toBeGreaterThanOrEqual(READABLE);
    }
    expect(outlined(s, 0)).toBe(true);
    // The outline is of the background's color, and so reads as the window itself would.
    for (const ink of [s.ink, s.soft])
      for (const on of [s.back, s.panel])
        expect(contrastOf(ink, on)).toBeGreaterThanOrEqual(READABLE);
    // What stands on the world is always outlined in the shade's color.
    // The blue among the messages' colors is the thin line's.
    for (const ink of [s.words, s.wordsTitle, s.cellInk, s.thinMana, ...Object.values(s.names)])
      expect(contrastOf(ink, s.shade)).toBeGreaterThanOrEqual(READABLE);
    expect(contrastOf(s.accentInk, s.accent)).toBeGreaterThanOrEqual(READABLE);
    if (s.icons.tile === 'filled')
      for (const t of TILES)
        expect(contrastOf(s.tileInk, s.tiles[t])).toBeGreaterThanOrEqual(READABLE);
  });

  it.each(SKIN_IDS)(
    '%s tells the full part of a bar from the empty one without its color',
    (id) => {
      const s = SKINS[id];
      for (const on of [s.health, s.endurance, s.mana, s.enemy, s.learned])
        expect(contrastOf(on, s.trough)).toBeGreaterThanOrEqual(2.4);
      expect(contrastOf(s.thinMana, s.shade)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(SKIN_IDS)('%s tells a cell’s words from each of its colors', (id) => {
    const s = SKINS[id];
    for (const on of [s.cell, s.health, s.hurt, s.low])
      expect(contrastOf(s.cellInk, on)).toBeGreaterThanOrEqual(READABLE);
  });
});

describe('the keys', () => {
  const bindings = withInterface(DEFAULT_BINDINGS);

  it('mean one thing each on the ground', () => {
    const seen = new Map<string, string>();
    for (const a of CONTEXT_ACTIONS.ground)
      for (const b of bindings[a]) {
        const key = 'key' in b ? `${b.with ?? ''}+${b.key}` : `mouse ${b.button}`;
        expect(seen.get(key) ?? a, key).toBe(a);
        seen.set(key, a);
      }
  });

  it('are none of the interface’s where it is off', () => {
    for (const a of INTERFACE_ACTIONS) expect(DEFAULT_BINDINGS[a]).toEqual([]);
  });

  it('and a click ask for the same actions', () => {
    const t = new EventTarget();
    const input = new InputManager({ window: t, element: t, document: t } as never);
    input.ask('place11');
    input.ask('friend3');
    const { pressed } = input.sample('ground');
    expect([...pressed].sort()).toEqual(['friend3', 'place11']);
    expect(input.sample('ground').pressed.size).toBe(0);
  });
});
