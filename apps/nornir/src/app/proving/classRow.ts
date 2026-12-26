/**
 * The panel's row _Class_ (WP-2.195): of which class and level the player fights, for a phone without
 * an address to type; `?class=` and `?level=` say the same. It sets the health and how hard the
 * weapons strike, by the class's sheet; the classes' abilities come with their parts of P-066.
 */
import { CLASS_IDS, CLASSES, LEVELS } from '../../game/classes';
import type { Build, ClassId } from '../../game/classes';
import { PLAIN_CLASS } from './fight';
import { panelButton } from './rows';

type Trained = Pick<Build, 'class' | 'level'>;

/** The levels the button goes through. */
const STEPS = [20, 40, 60, 80, 100] as const;

/** The class and level an address asks for; the plain ones for what it does not name or misspells. */
export function classOf(query: URLSearchParams): Trained {
  const id = query.get('class') as ClassId;
  return {
    class: CLASS_IDS.includes(id) ? id : PLAIN_CLASS.class,
    level: levelOf(query.get('level')),
  };
}

/** The level a text names; the plain one for none, or for what is no level. */
export function levelOf(text: string | null): number {
  const level = Math.round(Number(text));
  return level >= 1 && level <= LEVELS.most ? level : PLAIN_CLASS.level;
}

export const nextClass = (id: ClassId): ClassId =>
  CLASS_IDS[(CLASS_IDS.indexOf(id) + 1) % CLASS_IDS.length];

export const nextLevel = (level: number): number => STEPS.find((s) => s > level) ?? STEPS[0];

export function classRow(host: { playerClass: Trained; train(of: Trained): void }): HTMLElement {
  const row = document.createElement('div');
  row.className = 'pg-wolves';
  const label = document.createElement('span');
  label.textContent = 'Class';
  const button = (title: string, change: (of: Trained) => Trained) =>
    panelButton('', title, () => {
      host.train(change(host.playerClass));
      show();
    });
  const one = button('The next class', (of) => ({ ...of, class: nextClass(of.class) }));
  const level = button('The next level', (of) => ({ ...of, level: nextLevel(of.level) }));
  const show = () => {
    const of = host.playerClass;
    const { name } = CLASSES[of.class];
    one.textContent = name.one[0].toUpperCase() + name.one.slice(1);
    level.textContent = `Level ${of.level}`;
  };
  show();
  row.append(label, one, level);
  return row;
}
