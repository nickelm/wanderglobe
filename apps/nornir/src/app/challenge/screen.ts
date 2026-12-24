/**
 * What the screen shows of a challenge (WP-2.125a), in the shell's present style: a line at the top
 * with the goal's name, an arrow turned toward it, its distance and height; the player's health;
 * and the cards. The compass ribbon and the bars' own style are WP-2.131's.
 */
import './challenge.css';
import type { CardText } from './words';

export interface GoalLine {
  name: string;
  way: string;
  /** The goal's direction on the screen, clockwise from straight ahead (rad). */
  turn: number;
  /** Nightfall's words in its last minutes. */
  night: string | null;
}

const div = (cls: string, ...children: HTMLElement[]) => {
  const el = document.createElement('div');
  el.className = cls;
  el.append(...children);
  return el;
};

export class ChallengeScreen {
  private readonly top = div('wg-panel wg-goal');
  private readonly goal = div('wg-goal-line');
  private readonly name = document.createElement('b');
  private readonly arrow = div('wg-goal-arrow');
  private readonly way = document.createElement('span');
  private readonly night = div('wg-goal-night');
  private readonly healthRow = div('wg-goal-health');
  private readonly healthText = document.createElement('span');
  private readonly bar = div('wg-goal-bar');
  private readonly card = div('wg-panel wg-card');
  private shown: CardText | null = null;

  constructor(
    private readonly proceed: (other: boolean) => void,
    parent: HTMLElement = document.body,
  ) {
    this.arrow.textContent = '↑';
    this.goal.append(this.name, this.arrow, this.way);
    this.healthRow.append(this.healthText, div('wg-goal-gauge', this.bar));
    this.top.append(this.goal, this.night, this.healthRow);
    this.top.hidden = this.card.hidden = true;
    this.card.setAttribute('role', 'dialog');
    parent.append(this.top, this.card);
  }

  /** The goal's line (null: none) and the health in points (null: not shown). */
  setLine(goal: GoalLine | null, health: { now: number; full: number } | null): void {
    this.top.hidden = !goal && !health;
    this.goal.hidden = !goal;
    this.night.hidden = !goal?.night;
    this.healthRow.hidden = !health;
    if (goal) {
      set(this.name, goal.name);
      set(this.way, goal.way);
      this.arrow.style.transform = `rotate(${goal.turn.toFixed(2)}rad)`;
      if (goal.night) set(this.night, goal.night);
    }
    if (health) {
      set(this.healthText, `Health ${Math.ceil(health.now)}`);
      this.bar.style.width = `${((100 * health.now) / health.full).toFixed(1)}%`;
    }
  }

  /** Shows a card (null: none). The way on takes the focus, so Enter answers. */
  setCard(text: CardText | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.card.hidden = !text;
    if (!text) return this.card.replaceChildren();
    const title = document.createElement('h1');
    title.textContent = text.title;
    const lines = text.lines.map((l) => {
      const p = document.createElement('p');
      p.textContent = l;
      return p;
    });
    const row = div('wg-row');
    const button = (label: string, other: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => this.proceed(other));
      row.append(b);
      return b;
    };
    const go = button(text.go, false);
    go.classList.add('wg-primary');
    if (text.other) button(text.other, true);
    this.card.replaceChildren(title, ...lines, row);
    go.focus({ preventScroll: true });
  }
}

/** Writes a text only where it changed: the line is set every frame. */
function set(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
