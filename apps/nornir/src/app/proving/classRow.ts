/**
 * The panel's row _Class_ (WP-2.195): of which class and level the player fights, for a phone without
 * an address to type; `?class=`, `?level=` and, for a caster's
 * line, `?line=` say the same. It sets the health and how hard the
 * weapons strike, by the class's sheet; the classes' abilities come with their parts of P-066.
 */
import { CLASS_IDS, classNamed, CLASSES, LEVELS, LINES, trainable } from '../../game/classes';
import type { ClassId, LineId } from '../../game/classes';
import { PLAIN_CLASS } from './fight';
import type { Trained } from './fight';
import { panelButton } from './rows';

/** The levels the button goes through. */
const STEPS = [10, 20, 30, 40, 50] as const;

/** The class and level an address asks for; the plain ones for what it does not name or misspells. Where it asks for none, what the player was last. */
export function classOf(query: URLSearchParams, kept: Trained | null = null): Trained {
  if (kept && !['class', 'level', 'line'].some((k) => query.has(k)))
    return { ...kept, trains: kept.trains ?? firstLine(kept.class) };
  const id = classNamed(query.get('class') ?? '') ?? PLAIN_CLASS.class;
  const word = (query.get('line') ?? '').toLowerCase();
  const line = trainable(id).find((l) => l === word || LINES[l].name.toLowerCase() === word);
  return {
    class: id,
    level: levelOf(query.get('level')),
    trains: line ?? firstLine(id),
  };
}

/** The level a text names; the plain one for none, or for what is no level. */
export function levelOf(text: string | null): number {
  const level = Math.round(Number(text));
  return level >= 1 && level <= LEVELS.most ? level : PLAIN_CLASS.level;
}

export const nextClass = (id: ClassId): ClassId =>
  CLASS_IDS[(CLASS_IDS.indexOf(id) + 1) % CLASS_IDS.length];

/**
 * The line a caster begins with here: the last of its sheet, but for the Spiritmaster its strikes, for
 * its companion has nothing to train until it is there (part I).
 */
export const firstLine = (id: ClassId): LineId | undefined =>
  id === 'summoner'
    ? 'strikes'
    : id === 'priest' || id === 'shaman'
      ? 'healing'
      : trainable(id).at(-1);

export function nextLine({ class: id, trains }: Trained): LineId | undefined {
  const lines = trainable(id);
  return trains && lines[(lines.indexOf(trains) + 1) % lines.length];
}

export const nextLevel = (level: number): number => STEPS.find((s) => s > level) ?? STEPS[0];

export function classRow(host: { playerClass: Trained; train(of: Trained): void }): {
  el: HTMLElement;
  /** Shows what the player is now, after another has changed it. */
  show(): void;
} {
  const row = document.createElement('div');
  row.className = 'pg-wolves';
  const label = document.createElement('span');
  label.textContent = 'Class';
  const button = (title: string, change: (of: Trained) => Trained) =>
    panelButton('', title, () => {
      host.train(change(host.playerClass));
      show();
    });
  const one = button('The next class', (of) => {
    const id = nextClass(of.class);
    return { ...of, class: id, trains: firstLine(id) };
  });
  const line = button('Which line a caster’s points go to', (of) => ({
    ...of,
    trains: nextLine(of),
  }));
  const level = button('The next level', (of) => ({ ...of, level: nextLevel(of.level) }));
  const show = () => {
    const of = host.playerClass;
    const { name } = CLASSES[of.class];
    one.textContent = name.one[0].toUpperCase() + name.one.slice(1);
    level.textContent = `Level ${of.level}`;
    line.hidden = !of.trains;
    if (of.trains) line.textContent = LINES[of.trains].name;
  };
  show();
  row.append(label, one, level, line);
  return { el: row, show };
}
