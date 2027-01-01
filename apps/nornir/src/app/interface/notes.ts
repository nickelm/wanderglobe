/** The quests and the messages (P-084): words over the world, without a frame of their own. */
import { el, Slot, textOf } from './dom';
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

/** How many messages stand at once, and how long one does (s). */
export const MESSAGES = { most: 5, lasts: 12, fades: 2 };
/** How many of them may tell of damage: a fight leaves room for the rest. */
export const TAKEN = 3;

export class Messages {
  readonly el = el('ni-shade ni-messages');
  private readonly lines = Array.from({ length: MESSAGES.most }, () => {
    const line = el('ni-message');
    this.el.append(line);
    return {
      text: textOf(line),
      taken: new Slot<string>((kind) => (line.dataset.taken = kind)),
      seen: new Slot<number>((k) => (line.style.opacity = String(k / 10))),
    };
  });

  show(all: GameView['messages']): void {
    const now = all.filter((m) => m.age < MESSAGES.lasts).slice(-MESSAGES.most);
    // The newest is the lowest.
    const first = MESSAGES.most - now.length;
    this.lines.forEach((line, i) => {
      const m = now[i - first];
      line.text.set(m?.text ?? '');
      line.taken.set(m?.taken ?? '');
      line.seen.set(m ? Math.ceil(10 * Math.min(1, (MESSAGES.lasts - m.age) / MESSAGES.fades)) : 0);
    });
  }
}
