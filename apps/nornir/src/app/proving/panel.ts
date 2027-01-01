/**
 * The proving ground's state panel (WP-2.143): what the controller and its body report, a few
 * times a second, in the shell's panel style (dark translucent, white monospaced text, amber for
 * what needs the eye). Speed, the ground's slope over the footprint, whether the body is on foot,
 * sliding, in the air or swimming and what refused or turned it, the water's depth, the last
 * landing, the player's swing to a hundredth (the fight's frame has what makes it), and the frame's
 * cost.
 */
import type { CharacterController } from '../../game/character/controller';
import { panelButton } from './rows';

export interface FrameStats {
  fps: number;
  triangles: number;
  pixelRatio: number;
  /** The wolves' line (WP-2.127): how many, what they do, and their rules' time a frame. */
  wolves?: string;
  /** The other foes' two lines (WP-2.161): how many and what they do; the time they take. */
  foes?: { doing: string; time: string };
  /** The player's swing (WP-2.172): the time from one to the next (s) and the damage a second. */
  swing: { every: number; perSecond: number };
}

export class ProvingPanel {
  readonly el: HTMLDivElement;
  private readonly body: HTMLPreElement;
  private readonly note: HTMLDivElement;
  private readonly toggle: HTMLButtonElement;
  private last = 0;

  /** `base` is the patch's ground above sea level (m): the feet are shown over it. */
  constructor(
    parent: HTMLElement,
    help: string,
    private readonly base: number,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'pg-panel';
    const title = document.createElement('div');
    title.className = 'pg-title';
    title.textContent = 'Proving ground';
    this.toggle = panelButton('–', 'Show or hide the readout', () => {
      this.open = Boolean(this.body.hidden);
    });
    title.appendChild(this.toggle);
    this.body = document.createElement('pre');
    const note = document.createElement('div');
    this.note = note;
    note.className = 'pg-help';
    note.textContent = help;
    this.el.append(title, this.body, note);
    parent.appendChild(this.el);
  }

  /** Puts `row` under the title, shown whether the readout is open or folded (the wolves' buttons). */
  addRow(row: HTMLElement): void {
    this.el.insertBefore(row, this.body);
  }

  /** The help line (the free camera's keys while it flies). */
  set help(text: string) {
    if (this.note.textContent !== text) this.note.textContent = text;
  }

  /** Whether the readout and the help show (the title always does). */
  set open(on: boolean) {
    this.body.hidden = !on;
    this.note.hidden = !on;
    this.toggle.textContent = on ? '–' : '+';
  }

  /** Folds all of it but the title, and lets the title's button open it. */
  tuck(): void {
    this.el.classList.add('pg-panel-under', 'pg-panel-tucked');
    this.toggle.textContent = '+';
    this.toggle.title = 'The proving ground: foes, group, class, gear, saves, readout';
    this.toggle.addEventListener('click', () => {
      const tucked = this.el.classList.toggle('pg-panel-tucked');
      this.open = !tucked;
    });
  }

  /** Writes the readout, at most every 150 ms. */
  update(now: number, c: CharacterController, stats: FrameStats): void {
    if (now - this.last < 150 || this.body.hidden) return;
    this.last = now;
    const s = c.body.slopeAt(c.spot, c.height);
    const slope = s ? `${((Math.atan(s.slope) * 180) / Math.PI).toFixed(1)}°` : '–';
    const r = c.last;
    const doing = {
      grounded: 'on foot',
      sliding: 'sliding',
      airborne: 'in the air',
      swimming: 'swimming',
    };
    const state = r.blocked
      ? `${doing[c.state]}, refused: ${c.stepRefused ? 'step' : r.blocked}`
      : r.contact
        ? `${doing[c.state]}, along a ${r.contact.what}`
        : doing[c.state];
    const water = r.water !== null ? `${c.waterDepth.toFixed(2)} m deep` : 'dry';
    const f = c.lastFall;
    const fall = f ? `${f.speed.toFixed(1)} m/s, counts as ${f.into.toFixed(1)}` : '–';
    const lines = [
      `speed   ${c.speed.toFixed(2)} m/s ${c.input.run ? 'run' : 'walk'}`,
      `slope   ${slope}`,
      `body    ${state}`,
      `water   ${water}`,
      `landing ${fall}`,
      `feet    ${(c.height - this.base).toFixed(2)} m`,
      `swing   ${stats.swing.every.toFixed(2)} s, ${stats.swing.perSecond.toFixed(1)} a second`,
      `frame   ${stats.fps.toFixed(0)} fps, ${(stats.triangles / 1000).toFixed(1)}k tris, ×${stats.pixelRatio.toFixed(2)}`,
    ];
    if (stats.wolves) lines.push(`vargar  ${stats.wolves}`);
    if (stats.foes) lines.push(`foes    ${stats.foes.doing}`, `        ${stats.foes.time}`);
    this.body.textContent = lines.join('\n');
  }
}
