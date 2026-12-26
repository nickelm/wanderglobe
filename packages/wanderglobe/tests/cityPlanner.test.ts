/** The settlement planner's worker is ended when it rests, and the next asks the same of another. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Planner } from '../src/render/world/city/cityLayer';
import type { FromCityWorker, ToCityWorker } from '../src/workers/cityProtocol';
import type { PackedPlan } from '../src/world/settlements/pack';

class FakeWorker {
  onmessage: ((e: { data: FromCityWorker }) => void) | null = null;
  readonly got: ToCityWorker[] = [];
  ended = false;
  postMessage(m: ToCityWorker): void {
    this.got.push(m);
  }
  terminate(): void {
    this.ended = true;
  }
}

const plan = { key: 'a', grown: {} } as unknown as PackedPlan;
const init = { type: 'init' } as ToCityWorker;
const ask = { type: 'plan', id: 1 } as ToCityWorker;
const field: ToCityWorker = { type: 'field', id: 2, key: 'a', ci: 0, cj: 0 };

function planner(rest?: number) {
  const workers: FakeWorker[] = [];
  const p = new Planner(
    () => {},
    rest,
    () => {
      const w = new FakeWorker();
      workers.push(w);
      return w as unknown as Worker;
    },
  );
  p.send(init);
  return { p, workers };
}

describe('the settlement planner', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('ends a resting worker and gives the next its world and the plan a field needs', () => {
    const { p, workers } = planner(2);
    p.send(ask);
    vi.advanceTimersByTime(60_000);
    expect(workers[0]!.ended).toBe(false);
    workers[0]!.onmessage!({ data: { type: 'plan', id: 1, plan, ms: 1 } });
    p.send(field, plan);
    expect(workers[0]!.got.at(-1)).not.toHaveProperty('plan');
    workers[0]!.onmessage!({ data: { ...field, data: new Uint32Array(1) } as FromCityWorker });
    vi.advanceTimersByTime(1900);
    expect(workers[0]!.ended).toBe(false);
    vi.advanceTimersByTime(200);
    expect(workers[0]!.ended).toBe(true);
    p.send(field, plan);
    p.send(field, plan);
    expect(workers).toHaveLength(2);
    expect(workers[1]!.got.map((m) => m.type)).toEqual(['init', 'field', 'field']);
    expect(workers[1]!.got[1]).toHaveProperty('plan', { key: 'a' });
    expect(workers[1]!.got[2]).not.toHaveProperty('plan');
    p.dispose();
  });

  it('keeps its worker where the profile lets it', () => {
    const { p, workers } = planner();
    p.send(ask);
    workers[0]!.onmessage!({ data: { type: 'plan', id: 1, plan, ms: 1 } });
    vi.advanceTimersByTime(3_600_000);
    expect(workers[0]!.ended).toBe(false);
    p.dispose();
  });
});
