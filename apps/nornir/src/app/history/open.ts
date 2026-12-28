/** What the pages of the history share: its colors and the run that makes its record. */
import type { HistoryRecord } from '../../history/record/types';
import { decodeSnapshot } from '../../history/snapshot/format';
import type { HistorySnapshot } from '../../history/snapshot/format';
import type { HistoryAnswer, HistoryAsk } from '../../workers/history.worker';
import { h } from './dom';
import { css } from './palette';
import type { Theme } from './palette';

/** The theme's colors as the page's custom properties. */
export function applyTheme(t: Theme): void {
  const style = document.documentElement.style;
  for (const [name, color] of Object.entries(t))
    if (Array.isArray(color)) style.setProperty(`--${name}`, css(color as Theme['ink']));
}

/** The record from the worker, with a word on how far it has come. */
function simulate(
  snapshot: Readonly<HistorySnapshot>,
  seed: string | undefined,
  progress: (fraction: number, year: number) => void,
): Promise<HistoryRecord> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/history.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e: MessageEvent<HistoryAnswer>) => {
      const a = e.data;
      if (a.kind === 'progress') return progress(a.fraction, a.year);
      worker.terminate();
      if (a.kind === 'error') reject(new Error(a.message));
      else resolve(a.record);
    };
    worker.onerror = (e) => reject(new Error(e.message || 'The history worker did not start.'));
    worker.postMessage({ snapshot, seed } satisfies HistoryAsk);
  });
}

/** Simulates the history of a seed over the world the site carries, telling in `root` how far it is. */
export async function openHistory(
  root: HTMLElement,
  seed: string | undefined,
  title: string,
): Promise<{ snapshot: HistorySnapshot; record: HistoryRecord }> {
  const bar = h('progress', { max: 1, value: 0, 'aria-label': 'Simulating' });
  const line = h('p', {}, 'Reading the world …');
  root.append(h('div', { class: 'loading', role: 'status' }, h('h1', {}, title), bar, line));
  const response = await fetch(`${import.meta.env.BASE_URL}history/snapshot-1983.json`);
  if (!response.ok) throw new Error(`The world's snapshot did not load (${response.status}).`);
  const snapshot = decodeSnapshot(await response.text());
  line.textContent = 'The years go by …';
  const record = await simulate(snapshot, seed, (fraction, year) => {
    bar.value = fraction;
    line.textContent = `The year ${year}`;
  });
  root.replaceChildren();
  return { snapshot, record };
}
