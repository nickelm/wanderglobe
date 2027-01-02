/** "Begin here": the realms on the start screen, each with the village a hero of it begins in (P-089). */
import { LEVELS } from '../../game/director';
import type { LevelMap } from '../../game/director';
import type { Homes } from '../../history';
import { levelsText } from './areaTitle';
import { levelColor } from './palette';
import './levels.css';

/** One realm to begin in. */
export interface Beginning {
  /** Index into the level map's ways. */
  way: number;
  realm: string;
  /** What the realm is like, for who does not know its name. */
  kind: string;
  village: string;
  levels: string;
}

const KIND: Readonly<Record<Homes['homes'][number]['base'], string>> = {
  english: 'English',
  celtic: 'Celtic',
  norse: 'Norse',
};

export const beginnings = (
  map: Pick<LevelMap, 'ways' | 'areas'>,
  { homes }: Pick<Homes, 'homes'>,
  villages: readonly string[],
): Beginning[] =>
  map.ways.map(({ home, start, areas }, way) => ({
    way,
    realm: homes[home]!.name,
    kind: KIND[homes[home]!.base],
    village: villages[start]!,
    levels: levelsText(map.areas[areas[0]!]!),
  }));

export class BeginHere {
  private readonly list = document.createElement('div');
  private readonly note = document.createElement('div');
  private readonly key = document.createElement('div');
  private readonly box = document.createElement('input');
  /** Hears what stands here: the realms, or the line in their place. */
  onChange: ((realms: readonly Beginning[], line: string) => void) | null = null;

  constructor(
    parent: HTMLElement,
    private readonly on: {
      begin(way: number): void;
      /** The realm is pointed at: a glance at its way. */
      look(way: number): void;
      levels(shown: boolean): void;
    },
    shown: boolean,
  ) {
    this.note.className = 'wg-note';
    this.list.className = 'wg-realms';
    this.box.type = 'checkbox';
    this.box.checked = shown;
    this.box.addEventListener('change', () => on.levels(this.box.checked));
    const label = document.createElement('label');
    label.append(this.box, ' Levels on the map');
    const ramp = document.createElement('span');
    ramp.className = 'wg-levels-ramp';
    const stops = Array.from({ length: 11 }, (_, k) => {
      const [r, g, b] = levelColor(1 + (k / 10) * (LEVELS.top - 1));
      return `rgb(${r} ${g} ${b})`;
    });
    ramp.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
    this.key.className = 'wg-row';
    this.key.append(label, '1', ramp, String(LEVELS.top));
    parent.append(this.note, this.list, this.key);
    this.say('The realms of a world stand here once it is ready.');
  }

  /** A line in place of the realms. */
  say(line: string): void {
    this.note.textContent = line;
    this.list.replaceChildren();
    this.key.hidden = true;
    this.onChange?.([], line);
  }

  show(realms: readonly Beginning[]): void {
    if (realms.length === 0) return this.say('No realm of this world has a village to begin in.');
    this.note.textContent = 'Choose a realm; the walk begins in one of its villages.';
    this.onChange?.(realms, '');
    this.key.hidden = false;
    this.list.replaceChildren(
      ...realms.map((r) => {
        const button = document.createElement('button');
        button.className = 'wg-realm';
        const name = document.createElement('b');
        name.textContent = r.realm;
        const line = document.createElement('span');
        line.className = 'wg-note';
        line.textContent = `${r.kind} · ${r.village} · ${r.levels}`;
        button.append(name, line);
        button.addEventListener('click', () => this.on.begin(r.way));
        button.addEventListener('pointerenter', () => this.on.look(r.way));
        button.addEventListener('focus', () => this.on.look(r.way));
        return button;
      }),
    );
  }
}
