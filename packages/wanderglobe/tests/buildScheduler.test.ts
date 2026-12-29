import { describe, expect, it } from 'vitest';
import { BuildScheduler } from '../src/render/common/buildScheduler';

/** A scheduler on a fake clock, and a helper that builds items of given costs. */
function setup(budget: number) {
  let t = 0;
  const s = new BuildScheduler(budget, () => t);
  /** Runs a layer's frame: items of `cost` ms each while admitted, at most `max`; returns how many ran. */
  const run = (layer: string, cost: number, max = 100): number => {
    const lease = s.open(layer);
    let n = 0;
    while (n < max && lease.next()) {
      t += cost;
      n++;
    }
    lease.close();
    return n;
  };
  return { s, run, advance: (ms: number) => (t += ms) };
}

describe('BuildScheduler', () => {
  it('shares one budget between layers instead of one each', () => {
    const { s, run } = setup(8);
    s.beginFrame();
    expect(run('terrain', 2)).toBe(4);
    // The budget is spent: the next layer gets only the frame's one guaranteed item.
    expect(run('trees', 1)).toBe(1);
    expect(run('cover', 1)).toBe(0);
    expect(s.spentMs).toBe(9);
  });

  it('does not start an item its layer expects to overrun the budget', () => {
    const { s, run } = setup(8);
    s.beginFrame();
    // The first item has no estimate yet; after it, 3 ms items fit twice (3, 6) but not a third.
    expect(run('trees', 3)).toBe(2);
    expect(s.spentMs).toBe(6);
  });

  it('lets a layer whose items exceed the budget progress one item per frame', () => {
    const { s, run } = setup(8);
    for (let f = 0; f < 5; f++) {
      s.beginFrame();
      expect(run('terrain', 12)).toBe(1);
    }
  });

  it('lets items that go first use the whole budget, whatever they cost and whoever waits', () => {
    const { s, advance } = setup(48);
    const tiles = (first: boolean, cost = 20) => {
      s.first = new Set(first ? ['terrain'] : []);
      const lease = s.open('terrain');
      let n = 0;
      while (n < 100 && lease.next()) {
        advance(cost);
        n++;
      }
      lease.close();
      return n;
    };
    const wait = (layer: string) => {
      const lease = s.open(layer);
      if (lease.next()) advance(30);
      lease.close();
    };
    for (let f = 0; f < 3; f++) {
      s.beginFrame();
      tiles(true);
      wait('trees');
      wait('cover');
    }
    s.beginFrame();
    expect(tiles(true)).toBe(3);
    s.beginFrame();
    expect(tiles(false)).toBeLessThan(3);
  });

  it('allows one guaranteed item per frame across all layers, not one per layer', () => {
    const { s, run } = setup(8);
    s.beginFrame();
    run('terrain', 12);
    s.beginFrame();
    // Both learn their costs (12 and 10 ms): neither fits, and only one may run each frame.
    expect(run('terrain', 12) + run('trees', 10)).toBe(1);
    s.beginFrame();
    expect(run('terrain', 12) + run('trees', 10)).toBe(1);
  });

  it('hands the guarantee round the contenders in turn, so none starves', () => {
    const { s, run } = setup(8);
    const counts = { terrain: 0, trees: 0, cover: 0 };
    for (let f = 0; f < 30; f++) {
      s.beginFrame();
      counts.terrain += run('terrain', 12);
      counts.trees += run('trees', 9);
      counts.cover += run('cover', 10);
    }
    // Every layer builds, about one frame in three each.
    expect(counts.terrain).toBeGreaterThanOrEqual(9);
    expect(counts.trees).toBeGreaterThanOrEqual(9);
    expect(counts.cover).toBeGreaterThanOrEqual(9);
    // One item per frame, and one more in the first, whose costs are not yet known.
    expect(counts.terrain + counts.trees + counts.cover).toBe(31);
  });

  it('holds back a share for contenders updated later in the frame', () => {
    const { s, run } = setup(8);
    // Frame 1: the terrain spends the budget in small items; the trees are turned away.
    s.beginFrame();
    run('terrain', 1);
    expect(run('trees', 1)).toBe(1); // the guarantee
    // Frame 2: both contend, so the terrain leaves the trees their half.
    s.beginFrame();
    expect(run('terrain', 1)).toBe(4);
    expect(run('trees', 1)).toBe(4);
    expect(s.spentMs).toBe(8);
  });

  it("holds back each contender's share by its weight (the profile's shares, WP-2.138)", () => {
    const { s, run } = setup(8);
    s.weights.set('trees', 3);
    s.beginFrame();
    run('terrain', 1);
    expect(run('trees', 1)).toBe(1);
    // Frame 2: the trees weigh 3 against the terrain's 1, so the terrain leaves them 6 ms.
    s.beginFrame();
    expect(run('terrain', 1)).toBe(2);
    expect(run('trees', 1)).toBe(6);
    // A weight of 0 holds nothing back for the layer.
    s.weights.set('trees', 0);
    s.beginFrame();
    expect(run('terrain', 1)).toBe(8);
  });

  it('gives the whole budget to the one layer with work', () => {
    const { s, run } = setup(8);
    for (let f = 0; f < 3; f++) {
      s.beginFrame();
      run('terrain', 1, 0);
      expect(run('trees', 1)).toBe(8);
    }
  });

  it('passes the turn on when its holder ran without needing it', () => {
    const { s, run } = setup(8);
    s.beginFrame();
    run('terrain', 12);
    run('trees', 12); // turned away: both contend next frame
    s.beginFrame();
    expect(s.turnLayer).toBe('terrain');
    // The terrain has nothing to build this frame; the trees may take the guarantee.
    run('terrain', 12, 0);
    expect(run('trees', 12)).toBe(1);
  });

  it('records spending, items, refusals and estimates per layer', () => {
    const { s, run } = setup(8);
    s.beginFrame();
    run('terrain', 3);
    run('trees', 2);
    const st = Object.fromEntries(s.stats().map((x) => [x.layer, x.stats]));
    expect(st.terrain!.spent).toBe(6);
    expect(st.terrain!.items).toBe(2);
    expect(st.terrain!.denied).toBe(true);
    expect(st.terrain!.estimate).toBeCloseTo(3);
    expect(st.trees!.items).toBe(1); // 6 + 2 fits exactly
    expect(st.trees!.denied).toBe(true);
  });

  it('reports the time left, counting the item in progress', () => {
    const { s, advance } = setup(8);
    s.beginFrame();
    const lease = s.open('trees');
    expect(lease.remaining()).toBe(8);
    expect(lease.next()).toBe(true);
    advance(5);
    expect(lease.remaining()).toBe(3);
    expect(lease.over()).toBe(false);
    advance(4);
    expect(lease.over()).toBe(true);
    lease.close();
    expect(s.spentMs).toBe(9);
    expect(lease.next()).toBe(false);
  });
});
