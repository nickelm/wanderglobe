/** The crowd bench on the page (P-051): how far it is, what it found, and the numbers to keep. */
import { reportLines } from './crowd';
import type { BenchReport } from './crowd';

export interface BenchActions {
  again(): void;
  leave(): void;
}

const WORDS = { pass: 'Pass', fail: 'Too slow', unclear: 'No verdict' } as const;

export class BenchPanel {
  readonly element = document.createElement('div');
  private readonly line = document.createElement('p');
  private readonly bar = document.createElement('i');
  private readonly result = document.createElement('div');
  private report: BenchReport | null = null;

  constructor(figures: number, act: BenchActions) {
    const { element, line, bar, result } = this;
    element.className = 'cg-bench';
    const h = document.createElement('h1');
    h.textContent = `A crowd of ${figures}`;
    const holder = document.createElement('div');
    holder.className = 'cg-bar';
    holder.append(bar);
    const buttons = document.createElement('div');
    buttons.className = 'cg-row';
    const button = (text: string, click: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.onclick = click;
      buttons.append(b);
    };
    button('Save as JSON', () => void this.save());
    button('Run again', () => act.again());
    button('Back to the gallery', () => act.leave());
    result.hidden = true;
    element.append(h, line, holder, result, buttons);
    this.buttons = buttons;
    this.progress('Loading the characters', 0);
  }
  private readonly buttons: HTMLElement;

  progress(words: string, share: number): void {
    this.line.textContent = `${words}${share > 0 ? ` ${Math.round(share * 100)}%` : ''}. Keep the page in front and leave it alone.`;
    this.bar.style.width = `${share * 100}%`;
    (this.buttons.firstChild as HTMLElement).hidden = true;
  }

  show(r: BenchReport): void {
    this.report = r;
    this.line.hidden = true;
    this.bar.parentElement!.hidden = true;
    const verdict = document.createElement('p');
    verdict.className = 'cg-verdict';
    verdict.dataset.outcome = r.verdict.outcome;
    const b = document.createElement('b');
    b.textContent = `${WORDS[r.verdict.outcome]}. `;
    verdict.append(b, r.verdict.words);
    const pre = document.createElement('pre');
    pre.textContent = reportLines(r).join('\n');
    this.result.replaceChildren(verdict, pre);
    this.result.hidden = false;
    (this.buttons.firstChild as HTMLElement).hidden = false;
  }

  fail(words: string): void {
    this.line.textContent = `The bench stopped: ${words}`;
  }

  /** Through the share sheet on a phone, where a download goes nowhere to be found. */
  private async save(): Promise<void> {
    if (!this.report) return;
    const text = JSON.stringify(this.report, null, 2);
    const name = `nornir-crowd-${this.report.options.figures}-${this.report.when.slice(0, 16).replace(/[:T]/g, '-')}.json`;
    const file = new File([text], name, { type: 'application/json' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (e) {
        // Closed without a choice; anything else falls back to the download.
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
