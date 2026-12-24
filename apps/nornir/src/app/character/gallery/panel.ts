/**
 * The gallery's controls (P-051): what is on show, who shows it, and how time runs. Native lists
 * and buttons, so that they work under a finger and with the keyboard alike.
 */
import type { GalleryAddress } from './address';
import { SPEEDS } from './address';
import { FRAME_CHOICES, outfitChoices, shapeChoices, weaponChoices, words } from './cast';
import { PEOPLES } from '../../../game/character/peoples';
import type { ViewGroup } from './views';
import { GROUNDS } from './yard';

export interface PanelActions {
  /** Something in the address changes; the page shows it. */
  set(change: Partial<GalleryAddress>): void;
  next(by: 1 | -1): void;
  step(): void;
  again(): void;
  copy(): Promise<boolean>;
  bench(): void;
}

type Choice = readonly [value: string, name: string];
/** The word a list gives for "as the view has it". */
const OWN: Choice = ['', "The view's own"];
const BUILDS: readonly Choice[] = [
  ['-1', 'Slight'],
  ['0', 'Regular'],
  ['1', 'Heavy'],
  ['-1,0,1', 'All three'],
];

export class GalleryPanel {
  readonly element = document.createElement('div');
  private readonly refresh: ((a: GalleryAddress) => void)[] = [];

  constructor(
    groups: readonly ViewGroup[],
    titles: (id: string) => string,
    private readonly act: PanelActions,
  ) {
    const { element } = this;
    element.className = 'cg-panel';
    const more = document.createElement('div');
    more.className = 'cg-more';
    more.hidden = matchMedia('(max-width: 640px)').matches;
    const fold = this.button(more.hidden ? '+' : '−', 'Show or hide the controls', () => {
      more.hidden = !more.hidden;
      fold.textContent = more.hidden ? '+' : '−';
      fold.setAttribute('aria-expanded', String(!more.hidden));
    });
    fold.className = 'cg-step';
    fold.setAttribute('aria-expanded', String(!more.hidden));
    const title = document.createElement('div');
    title.className = 'cg-title';
    title.append('Characters', fold);

    // The groups, and the views of the one that is on.
    const group = this.select('Group', (v) => {
      this.act.set({ view: groups.find((g) => g.id === v)!.views[0], t: 0 });
    });
    group.append(...groups.map((g) => option(g.id, `${g.title} (${g.views.length})`)));
    const view = this.select('View', (v) => this.act.set({ view: v, t: 0 }));
    let listed = '';
    this.refresh.push((a) => {
      // A view can stand in one group only; one of an address alone is in none.
      const g = groups.find((x) => x.views.includes(a.view)) ?? groups[0];
      if (listed !== g.id) {
        listed = g.id;
        view.replaceChildren(...g.views.map((id) => option(id, titles(id))));
      }
      group.value = g.id;
      view.value = a.view;
    });
    const back = this.button('‹', 'The view before', () => act.next(-1), 'cg-step');
    const on = this.button('›', 'The next view', () => act.next(1), 'cg-step');

    const pause = this.button('Pause', 'Stop or go on (Space)', () => act.set({}));
    pause.onclick = () => act.set({ pause: pause.getAttribute('aria-pressed') !== 'true' });
    this.refresh.push((a) => {
      pause.textContent = a.pause ? 'Go on' : 'Pause';
      pause.setAttribute('aria-pressed', String(a.pause));
    });
    const step = this.button('Step', 'One sixtieth of a second on (.)', () => act.step());
    const again = this.button('Start', 'From the start (Home)', () => act.again());

    element.append(title, row(back, view, on), row(pause, step, again), more);
    const pick = (
      name: string,
      choices: readonly Choice[],
      get: (a: GalleryAddress) => string | null,
      set: (v: string | null) => Partial<GalleryAddress>,
    ) => {
      const s = this.select(name, (v) => this.act.set({ ...set(v || null), t: 0 }));
      s.append(...[OWN, ...choices].map(([v, n]) => option(v, n)));
      this.refresh.push((a) => {
        const v = get(a) ?? '';
        s.value = v;
        // A list of the address's own, as `people=dvarg,troll`.
        if (s.value !== v) {
          s.append(option(v, v));
          s.value = v;
        }
      });
      more.append(row(label(name), s));
    };
    more.append(row(label('Group'), group));
    const speed = this.select('Speed', (v) => this.act.set({ speed: Number(v) }));
    speed.append(...SPEEDS.map((s) => option(String(s), s === 1 ? 'As it is' : `× ${s}`)));
    this.refresh.push((a) => void (speed.value = String(a.speed)));
    more.append(row(label('Speed'), speed));
    pick(
      'People',
      PEOPLES.map((p) => [p.id, p.name] as const),
      (a) => a.people,
      (people) => ({ people }),
    );
    pick(
      'Frame',
      FRAME_CHOICES.map((f) => [f, words(f)] as const),
      (a) => a.frame,
      (v) => ({ frame: FRAME_CHOICES.find((f) => f === v) ?? null }),
    );
    pick(
      'Shape',
      shapeChoices().map((c) => [c.id, c.name] as const),
      (a) => a.shape,
      (shape) => ({ shape }),
    );
    pick(
      'Build',
      BUILDS,
      (a) => a.builds?.join(',') ?? null,
      (v) => ({ builds: v ? v.split(',').map(Number) : null }),
    );
    pick(
      'Outfit',
      outfitChoices().map((c) => [c.id, c.name] as const),
      (a) => a.outfit,
      (outfit) => ({ outfit }),
    );
    pick(
      'Weapon',
      weaponChoices().map((c) => [c.id, c.name] as const),
      (a) => a.weapon,
      (weapon) => ({ weapon }),
    );
    pick(
      'Ground',
      GROUNDS.map((g) => [g.id, g.name] as const),
      (a) => a.ground,
      (ground) => ({ ground }),
    );
    const level = this.select('Detail', (v) => this.act.set({ level: v ? Number(v) : null }));
    level.append(
      option('', 'By distance'),
      ...['Near', 'Middle', 'Far'].map((n, i) => option(String(i), n)),
    );
    this.refresh.push((a) => void (level.value = a.level === null ? '' : String(a.level)));
    more.append(row(label('Detail'), level));

    const toggle = (name: string, hint: string, key: 'bones' | 'sockets' | 'cycle') => {
      const b = this.button(name, hint, () =>
        this.act.set({ [key]: b.getAttribute('aria-pressed') !== 'true' }),
      );
      this.refresh.push((a) => b.setAttribute('aria-pressed', String(a[key])));
      return b;
    };
    const copy = this.button('Copy link', 'Copy a link to this moment', () => {
      void act.copy().then((ok) => {
        copy.textContent = ok ? 'Copied' : 'Not allowed';
        setTimeout(() => (copy.textContent = 'Copy link'), 1500);
      });
    });
    more.append(
      row(
        toggle('Bones', 'Show the bones', 'bones'),
        toggle('Sockets', 'Show the sockets', 'sockets'),
      ),
      row(toggle('Cycle', 'Go on to the next view by itself', 'cycle'), copy),
      row(
        this.button('Crowd of 31: measure', 'Measure frame times with a crowd', () => act.bench()),
      ),
    );
  }

  show(a: GalleryAddress): void {
    for (const f of this.refresh) f(a);
  }

  private button(text: string, hint: string, click: () => void, kind = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = hint;
    b.setAttribute('aria-label', text.length > 1 ? text : hint);
    b.className = kind;
    b.onclick = click;
    return b;
  }

  private select(name: string, change: (v: string) => void): HTMLSelectElement {
    const s = document.createElement('select');
    s.setAttribute('aria-label', name);
    s.onchange = () => change(s.value);
    return s;
  }
}

function option(value: string, name: string): HTMLOptionElement {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = name;
  return o;
}
function label(text: string): HTMLElement {
  const s = document.createElement('span');
  s.textContent = text;
  return s;
}
function row(...of: HTMLElement[]): HTMLElement {
  const d = document.createElement('div');
  d.className = 'cg-row';
  d.append(...of);
  return d;
}
