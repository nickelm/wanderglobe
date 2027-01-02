/** The quests and the messages (P-084): words over the world, without a frame of their own. */
import { button, el, flagOf, Slot, textOf } from './dom';
import { openIn, tabsIn } from './talk';
import type { Said, Talk, TalkTab, TalkWindow } from './talk';
import type { GameView, QuestView } from './view';

export class Quests {
  readonly el = el('ni-shade ni-quests');
  private quests: readonly QuestView[] = [];
  private sample = false;
  private readonly now = new Slot<string>(() => {
    const { quests, sample } = this;
    this.el.hidden = quests.length === 0;
    this.el.replaceChildren(
      ...(sample ? [el('ni-sample', 'div', 'Sample')] : []),
      ...quests.map((q) =>
        el('ni-quest', 'div', el('ni-quest-name', 'div', q.name), el('', 'div', q.line)),
      ),
    );
  });

  show({ quests, sample }: Pick<GameView, 'quests' | 'sample'>): void {
    this.quests = quests;
    this.sample = sample;
    this.now.set(JSON.stringify([quests, sample]));
  }
}

/** How many messages stand at once, and how long one does (s); and how many one can read back. */
export const MESSAGES = { most: 5, lasts: 12, fades: 2, back: 100 };

/** The messages that a tab shows now, the newest last; all of them while one reads back. */
export const linesOf = (
  all: readonly Said[],
  tab: TalkTab | null,
  time: number,
  reading = false,
): readonly Said[] => {
  const own = all.filter((m) => tab?.kinds.includes(m.kind) === true);
  return reading
    ? own.slice(-MESSAGES.back)
    : own.filter((m) => time - m.at < MESSAGES.lasts).slice(-MESSAGES.most);
};

interface Line {
  readonly el: HTMLElement;
  readonly text: Slot<string>;
  readonly dye: Slot<string>;
  readonly strong: Slot<boolean>;
  readonly seen: Slot<number>;
}

/**
 * A window of messages: its tabs over the lines of the one that is open. A tab with something new that
 * the open one does not show has a dot. A press on the open tab holds the lines, so that one can read
 * back with the wheel; another press lets them fade again.
 */
export class Messages {
  readonly el = el('ni-shade ni-messages');
  private readonly strip = el('ni-talk-tabs');
  private readonly box = el('ni-lines');
  private readonly lines: Line[] = [];
  private tabs: { at: TalkTab; button: HTMLButtonElement; news: Slot<boolean> }[] = [];
  /** When each tab was open last, by its place among this window's (s). */
  private seen: number[] = [];
  private reading = false;
  private newest: Said | undefined;
  private listed: Talk | null = null;
  private readonly held = flagOf(this.el, 'ni-reading');

  constructor(
    private readonly window: TalkWindow,
    private readonly open: (window: TalkWindow, at: number) => void,
  ) {
    this.el.append(this.strip, this.box);
  }

  private lay(talk: Talk): void {
    this.listed = talk;
    const all = tabsIn(talk, this.window);
    const now = openIn(talk, this.window);
    this.tabs = all.map((at, i) => {
      const b = button(
        'ni-talk-tab',
        at === now ? 'Press again to read back' : '',
        () => this.press(i),
        at.name,
      );
      b.setAttribute('aria-pressed', String(at === now));
      return { at, button: b, news: flagOf(b, 'ni-news') };
    });
    this.strip.replaceChildren(...this.tabs.map((t) => t.button));
  }

  private press(i: number): void {
    const now = this.tabs.findIndex((t) => t.button.getAttribute('aria-pressed') === 'true');
    this.reading = i === now && !this.reading;
    this.newest = undefined;
    if (i !== now) this.open(this.window, i);
  }

  private line(i: number): Line {
    let line = this.lines[i];
    if (!line) {
      const e = el('ni-message');
      this.box.append(e);
      line = {
        el: e,
        text: textOf(e),
        dye: new Slot((dye) => (e.dataset.dye = dye)),
        strong: flagOf(e, 'ni-strong'),
        seen: new Slot((k) => (e.style.opacity = String(k / 10))),
      };
      this.lines.push(line);
    }
    return line;
  }

  show(all: readonly Said[], time: number, talk: Talk): void {
    if (talk !== this.listed) this.lay(talk);
    const open = openIn(talk, this.window);
    this.tabs.forEach(({ at, news }, i) => {
      if (at === open) this.seen[i] = time;
      const since = this.seen[i] ?? -Infinity;
      news.set(
        at !== open &&
          all.some(
            (m) => m.at > since && at.kinds.includes(m.kind) && !open?.kinds.includes(m.kind),
          ),
      );
    });
    const { reading, box } = this;
    this.held.set(reading);
    const now = linesOf(all, open, time, reading);
    // Who has scrolled up reads on there, whatever is said meanwhile.
    const down = reading && now.at(-1) !== this.newest && this.atEnd;
    const count = Math.max(now.length, MESSAGES.most);
    // The newest is the lowest.
    const first = count - now.length;
    for (let i = 0; i < count; i++) {
      const line = this.line(i);
      const m = now[i - first];
      const left = m ? (MESSAGES.lasts - time + m.at) / MESSAGES.fades : 0;
      line.text.set(m?.text ?? '');
      line.dye.set(m ? talk.colors[m.kind] : '');
      line.strong.set(m?.strong === true);
      line.seen.set(m && reading ? 10 : Math.ceil(10 * Math.max(0, Math.min(1, left))));
    }
    while (this.lines.length > count) this.lines.pop()!.el.remove();
    if (down) box.scrollTop = box.scrollHeight;
    this.newest = now.at(-1);
  }

  private get atEnd(): boolean {
    const { scrollTop, scrollHeight, clientHeight } = this.box;
    return this.newest === undefined || scrollHeight - scrollTop - clientHeight < 30;
  }
}
