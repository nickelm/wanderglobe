/**
 * The character creator (P-051): the character in a live preview beside its controls. It covers
 * the page while it is open and hands back the character, or null when the player goes back.
 *
 * `openCreator` opens it over the shell; `?creator` opens it alone (`creatorPage`), and
 * `?creator=<seed>` with the same random draws at every visit. The rules of a change are
 * `creatorState.ts`, the picture `creatorStage.ts`.
 */
import '../app.css';
import './creator.css';
import { DEFAULT_NAME, FACE_SLIDERS, NAME_LENGTH } from '../../game/character/appearance';
import { FACE_SHAPES } from '../../game/character/face';
import { peopleById, SLIDERS } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import {
  BASE_IDS,
  BASES,
  callingsOf,
  CLASS_PEOPLES,
  CLASSES,
  classesOf,
  LEVELS,
  mayBe,
} from '../../game/classes';
import type { ClassId } from '../../game/classes';
import { ATTRIBUTE_IDS, attributesOf, pointsLeft, priceAfter } from '../../game/rules';
import type { Given } from '../../game/rules';
import { DYE_MATERIALS, NOTHING, startingMaterials } from '../../game/items';
import type { StartingDye } from '../../game/items';
import type { SaveStore } from '../saves';
import { loadCharacterAssets } from './assets';
import type { CharacterAssets } from './assets';
import { button, check, choice, element, slider, tabs } from './creatorControls';
import type { Control } from './creatorControls';
import { CreatorStage } from './creatorStage';
import { CreatorState } from './creatorState';
import {
  ATTRIBUTE_WORDS,
  colorWord,
  FACE_WORDS,
  FRAME_WORDS,
  partWord,
  PEOPLE_WORDS,
  placeWord,
  ROLE_WORDS,
  SLIDER_WORDS,
} from './creatorWords';
import {
  currentCharacter,
  recallCharacter,
  rememberCharacter,
  setCurrentCharacter,
} from './current';
import { RETRY } from './fetches';
import { fetchAhead } from './figure';
import { FirstFrame } from './firstFrame';

/** The status until the GPU has finished the first frame with the figure (`CreatorStage.seen`). */
const DRAWING = 'The character is being drawn …';

export interface CreatorOptions {
  /** Whom to start from. */
  character: PlayerCharacter;
  /** What the button that takes the character says. */
  accept: string;
  /** Its class, which says of which peoples it may be; without it the creator asks for neither. */
  class?: ClassId;
  /**
   * Its level: before `LEVELS.classAt` the page asks for a base, at it for one of its classes, and after
   * it for no class any more.
   */
  level?: number;
  /** A new character: it gets its class's arms. */
  fresh?: boolean;
  /** Its points so far, where it may still give them out. */
  given?: Given;
  /** Told the class and the points once the character is taken. */
  chose?(id: ClassId, given: Given | null): void;
  /** Of the random draws; another one at every opening by default. */
  seed?: string;
  /** The page's GPU device, if it has one. */
  device?: GPUDevice;
}

const PAGES = [
  { id: 'class', name: 'Class' },
  { id: 'people', name: 'People' },
  { id: 'points', name: 'Points' },
  { id: 'body', name: 'Body' },
  { id: 'face', name: 'Face' },
  { id: 'hair', name: 'Hair' },
  { id: 'clothes', name: 'Clothes' },
] as const;
type PageId = (typeof PAGES)[number]['id'];

/** The dyes' names in the clothes page. */
const DYE_WORDS: Readonly<Record<StartingDye, string>> = {
  main: 'Main cloth',
  second: 'Second cloth',
  leather: 'Leather',
};

class Creator {
  readonly el = element('div', 'nc-creator');
  stage: CreatorStage | null = null;
  state!: CreatorState;
  private assets: CharacterAssets | null = null;
  private readonly pages: Record<PageId, HTMLElement>;
  private readonly bar: ReturnType<typeof tabs>;
  private controls: Partial<Record<PageId, Control[]>> = {};
  /** What the pages were built for: another people or other lists need other controls. */
  private builtFor = '';
  /** And which peoples and classes stood open. */
  private peoplesFor = '';
  private classesFor = '';
  private page: PageId = 'people';
  private readonly canvas = element('canvas');
  private readonly status = element('div', 'nc-status');
  private readonly name = element('input');
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly accept: HTMLButtonElement;
  private readonly weapon: Control;
  private weaponOut = false;
  private chose: CreatorOptions['chose'];
  private level = 1;
  private finish: ((c: PlayerCharacter | null) => void) | null = null;
  private quieted: HTMLElement[] = [];
  /** What had the focus before it opened. */
  private before: Element | null = null;
  private loading: Promise<void> | null = null;
  private first: FirstFrame | null = null;
  /** The next try after files that did not come. */
  private again: ReturnType<typeof setTimeout> | undefined;
  /** Whether the preview shares the GPU with a game, which wants its memory back. */
  private overGame = false;

  constructor() {
    const { el, canvas } = this;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'nc-title');

    const view = element('div', 'nc-view');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      'The character. Arrow keys turn it, plus and minus bring it nearer or further.',
    );
    canvas.addEventListener('keydown', (e) => {
      const s = this.stage;
      const act = {
        ArrowLeft: () => s?.turnBy(-0.2),
        ArrowRight: () => s?.turnBy(0.2),
        ArrowUp: () => s?.zoomBy(1),
        ArrowDown: () => s?.zoomBy(-1),
        '+': () => s?.zoomBy(1),
        '-': () => s?.zoomBy(-1),
        Home: () => s?.resetView(),
      }[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    });
    this.status.setAttribute('role', 'status');
    this.weapon = check(
      'Weapon in hand',
      () => this.weaponOut,
      (on) => {
        this.weaponOut = on;
        this.stage?.setWeaponOut(on);
      },
    );
    const tools = element('div', 'nc-tools');
    const turn = element('div', 'wg-panel nc-turn');
    turn.append(
      button('⟲', () => this.stage?.turnBy(-0.5), 'Turn left'),
      button('⟳', () => this.stage?.turnBy(0.5), 'Turn right'),
      button('+', () => this.stage?.zoomBy(2), 'Nearer'),
      button('−', () => this.stage?.zoomBy(-2), 'Further'),
    );
    this.weapon.el.classList.add('wg-panel', 'nc-weapon');
    tools.append(turn, this.weapon.el);
    view.append(canvas, this.status, tools);

    const panel = element('div', 'wg-panel nc-panel');
    const head = element('header');
    const title = element('h1', '', 'Your character');
    title.id = 'nc-title';
    const named = element('label', 'nc-name', 'Name ');
    Object.assign(this.name, { type: 'text', maxLength: NAME_LENGTH, spellcheck: false });
    this.name.autocomplete = 'off';
    this.name.addEventListener('input', () => this.state.edit({ name: this.name.value }, 'name'));
    this.name.addEventListener('change', () => {
      this.state.endGesture();
      this.changed();
    });
    this.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.take();
    });
    named.append(this.name);
    head.append(title, named);

    const page = () => element('div', 'nc-page');
    this.pages = {
      class: page(),
      people: page(),
      points: page(),
      body: page(),
      face: page(),
      hair: page(),
      clothes: page(),
    };
    this.bar = tabs(
      'What to change',
      PAGES.map((p) => ({ ...p, page: this.pages[p.id] })),
      (id) => {
        this.page = id as PageId;
        this.focus();
      },
    );
    const body = element('div', 'nc-pages');
    body.append(...PAGES.map((p) => this.pages[p.id]));

    this.undo = button('Undo', () => this.act(() => this.state.undo()), 'Undo (Ctrl Z)');
    this.redo = button('Redo', () => this.act(() => this.state.redo()), 'Redo (Ctrl Y)');
    this.accept = button('', () => this.take(), '', 'wg-primary');
    const foot = element('footer');
    const tries = element('div', 'wg-row');
    tries.append(
      button(
        'Random',
        () => this.act(() => this.state.randomize()),
        'Somebody else of this people (R)',
      ),
      this.undo,
      this.redo,
      button('Reset', () => this.act(() => this.state.reset()), 'As it was at the start'),
    );
    const ends = element('div', 'wg-row nc-ends');
    ends.append(
      button('Back', () => this.close(null), 'Back without a change (Esc)'),
      this.accept,
    );
    foot.append(tries, ends);
    panel.append(head, this.bar.bar, body, foot);
    el.append(view, panel);

    // The game's own keys rest while it is open.
    for (const type of ['keydown', 'keyup'] as const)
      el.addEventListener(type, (e) => e.stopPropagation());
    el.addEventListener('keydown', (e) => this.keys(e));
  }

  open(o: CreatorOptions): Promise<PlayerCharacter | null> {
    this.close(null);
    const seed = o.seed ?? Date.now().toString(36);
    this.state = new CreatorState(
      o.character,
      seed,
      this.assets?.available,
      this.assets?.catalog,
      o.class,
      o.fresh,
      { level: o.level ?? 1, given: o.given },
    );
    this.accept.textContent = o.accept;
    this.chose = o.chose;
    this.level = o.level ?? 1;
    const asks = this.state.class !== null && this.level <= LEVELS.classAt;
    this.bar.offer('class', asks);
    this.bar.offer('points', this.state.given !== null);
    this.builtFor = '';
    this.controls = {};
    this.peoplesFor = this.classesFor = '';
    this.weaponOut = false;
    this.stage?.setWeaponOut(false);
    for (const c of document.body.children)
      if (c instanceof HTMLElement && c !== this.el && !c.inert) {
        c.inert = true;
        this.quieted.push(c);
      }
    this.before = document.activeElement;
    window.addEventListener('keydown', this.stray, true);
    document.body.append(this.el);
    this.changed();
    this.bar.select(asks ? 'class' : 'people');
    this.stage?.resetView();
    this.stage?.start();
    this.accept.focus();
    this.overGame = o.device !== undefined;
    const closed = new Promise<PlayerCharacter | null>((resolve) => (this.finish = resolve));
    this.fetch(o.device);
    return closed;
  }

  private fetch(device?: GPUDevice): void {
    clearTimeout(this.again);
    // One that still runs from the last opening goes on for this one.
    this.loading ??= this.load(device).finally(() => {
      this.loading = null;
      if (!this.finish) this.release();
    });
  }

  private close(c: PlayerCharacter | null): void {
    const { finish } = this;
    if (!finish) return;
    this.finish = null;
    clearTimeout(this.again);
    this.first?.stop();
    this.stage?.stop();
    this.el.remove();
    window.removeEventListener('keydown', this.stray, true);
    for (const e of this.quieted) e.inert = false;
    this.quieted = [];
    if (this.before instanceof HTMLElement) this.before.focus();
    this.before = null;
    if (!this.loading) this.release();
    finish(c);
  }

  private release(): void {
    if (!this.overGame) return;
    this.stage?.dispose();
    this.stage = null;
  }

  /** Keys while no control has the focus, after a click beside them: they are not the page's. */
  private readonly stray = (e: KeyboardEvent): void => {
    if (e.target instanceof Node && this.el.contains(e.target)) return;
    e.stopImmediatePropagation();
    this.keys(e);
  };

  private take(): void {
    if (this.state.class) this.chose?.(this.state.class, this.state.given);
    this.close(this.state.character);
  }

  /** The preview and the asset table; without them the controls work all the same. */
  private async load(device?: GPUDevice): Promise<void> {
    if (this.stage?.ready) {
      if (this.status.textContent !== DRAWING) this.say('');
      return;
    }
    this.say('The character is being fetched …');
    this.first?.stop();
    const first = (this.first = new FirstFrame((text) => this.say(text)));
    try {
      const fetched = loadCharacterAssets();
      fetched.catch(() => {});
      // Kept even if the files fail: a canvas takes one renderer.
      const stage = (this.stage ??= await CreatorStage.create(this.canvas, device));
      first.next();
      stage.onProblem = (text) => this.say(text);
      stage.onWaiting = (waits) => this.say(waits ? 'Something did not load; it follows.' : '');
      const assets = (this.assets = await fetched);
      this.state.setAssets(assets.available, assets.catalog);
      this.focus();
      if (this.finish) stage.start();
      this.changed();
      await stage.setAssets(assets, this.state.character);
      stage.show(this.state.character);
      first.next();
      this.say(DRAWING);
      // Not awaited: a creator closed meanwhile draws no more.
      void stage.seen().then(() => {
        first.next();
        if ([DRAWING, first.said].includes(this.status.textContent ?? '')) this.say('');
      });
    } catch (e) {
      first.stop();
      console.error('The character creator has no preview', e);
      if (!this.stage)
        return this.say('No preview: ' + (e instanceof Error ? e.message : String(e)));
      this.say('No preview: the character did not load. It is tried again in a moment.');
      if (this.finish) this.again = setTimeout(() => this.fetch(device), RETRY.first * 1000);
    }
  }

  private focus(): void {
    this.stage?.setFocus(this.page === 'face' || this.page === 'hair' ? 'face' : 'body');
  }

  private say(text: string): void {
    this.status.textContent = text;
    this.status.hidden = text === '';
  }

  private keys(e: KeyboardEvent): void {
    const typing = e.target === this.name;
    const command = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') this.close(null);
    else if (command && !typing && e.code === 'KeyZ')
      this.act(() => (e.shiftKey ? this.state.redo() : this.state.undo()));
    else if (command && !typing && e.code === 'KeyY') this.act(() => this.state.redo());
    else if (!command && !e.altKey && !typing && e.code === 'KeyR')
      this.act(() => this.state.randomize());
    else if (e.key === 'Tab') return this.keepFocus(e);
    else return;
    e.preventDefault();
  }

  /** Tab goes round inside: the page behind is not to be reached. */
  private keepFocus(e: KeyboardEvent): void {
    const all = [
      ...this.el.querySelectorAll<HTMLElement>('canvas, button:not(:disabled), input'),
    ].filter((x) => x.tabIndex >= 0 && x.offsetParent !== null);
    const [first, last] = [all[0], all[all.length - 1]];
    if (e.shiftKey ? document.activeElement !== first : document.activeElement !== last) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }

  private act(f: () => void): void {
    f();
    this.changed();
  }

  /** Fetches what a change would show, while it is only pointed at. */
  private near(f: () => void): void {
    if (!this.assets) return;
    const { appearance, equipment } = this.state.tried(f);
    fetchAhead(this.assets, appearance, equipment);
  }

  // ---- The pages

  /** After a change: the preview, the controls' values, and other controls for another people. */
  private changed(): void {
    const { state } = this;
    this.stage?.show(state.character);
    this.undo.disabled = !state.canUndo;
    this.redo.disabled = !state.canRedo;
    this.weapon.el.hidden = !state.equipment.items.mainHand;
    if (document.activeElement !== this.name)
      this.name.value = state.appearance.name === DEFAULT_NAME ? '' : state.appearance.name;
    this.name.placeholder = DEFAULT_NAME;
    const lists = `${state.people.id} ${this.assets ? 1 : 0} ${state.start ? 1 : 0}`;
    if (lists !== this.builtFor) {
      this.builtFor = lists;
      this.build();
    }
    this.reopen();
    for (const page of Object.values(this.controls)) for (const c of page) c.sync();
  }

  /**
   * The class and the people open and close each other's choices. Either page is made anew only when its own
   * list changes, for one's choice on it may hold the focus.
   */
  private reopen(): void {
    const { state } = this;
    const remake = (id: 'class' | 'people', controls: Control[]) => {
      this.controls[id] = controls;
      this.pages[id].replaceChildren(...controls.map((c) => c.el));
    };
    const base = state.class && CLASSES[state.class].base;
    const peoples = `${base} ${state.peoples.map((p) => p.id).join()}`;
    if (peoples !== this.peoplesFor) remake('people', this.peoplePage());
    this.peoplesFor = peoples;
    const classes = this.level < LEVELS.classAt ? 'base' : state.people.id;
    if (classes !== this.classesFor) remake('class', this.classPage());
    this.classesFor = classes;
  }

  private build(): void {
    const made: Record<PageId, Control[]> = {
      class: this.controls.class ?? [],
      people: this.controls.people ?? [],
      points: this.controls.points ?? this.pointsPage(),
      body: this.bodyPage(),
      face: this.facePage(),
      hair: this.hairPage(),
      clothes: this.clothesPage(),
    };
    for (const { id } of PAGES)
      if (made[id] !== this.controls[id])
        this.pages[id].replaceChildren(...made[id].map((c) => c.el));
    this.controls = made;
  }

  private classPage(): Control[] {
    const { base } = CLASSES[this.state.class ?? 'tank'];
    const first = this.level < LEVELS.classAt;
    return [
      choice({
        label: first ? `Base class (at level ${LEVELS.classAt} you choose its class)` : 'Class',
        kind: 'list',
        // A base stands as the first of its classes until one is chosen.
        options: first
          ? BASE_IDS.map((id) => ({
              value: classesOf(id)[0]!,
              label: big(BASES[id].name.one),
              note: `Becomes a ${classesOf(id)
                .map((c) => big(CLASSES[c].name.one))
                .join(' or a ')}.`,
            }))
          : classesOf(base).map((id) => ({
              value: id,
              label: big(CLASSES[id].name.one),
              aside: ROLE_WORDS[CLASSES[id].role],
              off: !mayBe(this.state.appearance.people, id),
              note: mayBe(this.state.appearance.people, id)
                ? `${CLASSES[id].thing}.`
                : `Only for ${CLASS_PEOPLES[id].map((p) => peopleById(p)!.name).join(', ')}.`,
            })),
        get: () => this.state.class ?? '',
        set: (id) => this.act(() => this.state.setClass(id as ClassId)),
      }),
    ];
  }

  private peoplePage(): Control[] {
    return [
      choice({
        label: 'People',
        kind: 'list',
        options: this.state.peoples.map((p) => ({
          value: p.id,
          label: p.name,
          aside: `${p.height.min.toFixed(2)} to ${meters(p.height.max)}`,
          note: [PEOPLE_WORDS[p.id], this.becomes(p.id)].filter(Boolean).join(' '),
        })),
        get: () => this.state.appearance.people,
        set: (id) => this.act(() => this.state.setPeople(id)),
        near: (id) => this.near(() => this.state.setPeople(id)),
      }),
    ];
  }

  /** What a people may become of the chosen base. */
  private becomes(people: string): string {
    const { class: id } = this.state;
    if (!id || this.level > LEVELS.classAt) return '';
    const may = callingsOf(people, CLASSES[id].base).map((c) => big(CLASSES[c].name.one));
    return may.length ? `May become a ${may.join(' or a ')}.` : '';
  }

  private pointsPage(): Control[] {
    const { state } = this;
    const given = () => state.given ?? {};
    const left = element('p', 'nc-left');
    left.setAttribute('role', 'status');
    const table = element('div', 'nc-points');
    const rows = ATTRIBUTE_IDS.map((id) => {
      const name = element('span', 'nc-attribute', big(id));
      name.append(element('span', 'nc-note', ATTRIBUTE_WORDS[id]));
      const has = element('output', 'nc-has');
      const less = button('−', () => this.act(() => state.give(id, -1)), `Less ${id}`);
      const more = button('+', () => this.act(() => state.give(id, 1)));
      table.append(name, less, has, more);
      return () => {
        const n = given()[id] ?? 0;
        const price = priceAfter(n);
        const start = attributesOf(state.appearance.people)[id];
        has.textContent = String(start + n);
        has.classList.toggle('nc-given', n > 0);
        has.title = `${state.people.name}: ${start}${n ? `, your points: ${n}` : ''}`;
        // Not `disabled`, which would throw the focus off the button that has just been pressed.
        less.setAttribute('aria-disabled', String(n === 0));
        more.setAttribute('aria-disabled', String(price > pointsLeft(given())));
        more.title = `More ${id}, for ${price} ${price === 1 ? 'point' : 'points'}`;
        more.setAttribute('aria-label', more.title);
      };
    });
    const row = element('div', 'wg-row');
    row.append(
      button(
        'Suggested',
        () => this.act(() => state.setGiven('suggested')),
        'As your class uses them',
      ),
      button('Take all back', () => this.act(() => state.setGiven('none'))),
    );
    const prices = element(
      'p',
      'nc-note',
      'The first 10 on an attribute cost 1 each, the next 5 cost 2, every one after that 3.',
    );
    return [
      {
        el: left,
        sync: () => {
          const n = pointsLeft(given());
          left.textContent = `${n} ${n === 1 ? 'point' : 'points'} left`;
        },
      },
      { el: table, sync: () => rows.forEach((f) => f()) },
      { el: prices, sync: () => {} },
      { el: row, sync: () => {} },
    ];
  }

  private bodyPage(): Control[] {
    const { state } = this;
    const { people, choices } = state;
    const out: Control[] = [];
    if (choices.bodies.length > 1)
      out.push(
        choice({
          label: 'Body',
          kind: 'words',
          options: choices.bodies.map((b) => ({ value: b.frame, label: FRAME_WORDS[b.frame] })),
          get: () => state.appearance.body.frame,
          set: (f) => this.act(() => state.setFrame(f as BodyFrame)),
          near: (f) => this.near(() => state.setFrame(f as BodyFrame)),
        }),
      );
    out.push(
      slider({
        label: 'Height',
        ...people.height,
        step: 0.01,
        get: () => state.appearance.height,
        set: (height) => this.act(() => state.edit({ height }, 'height')),
        done: () => state.endGesture(),
        say: meters,
      }),
    );
    for (const s of SLIDERS)
      out.push(
        slider({
          label: SLIDER_WORDS[s][0],
          ...people.limits[s],
          step: 0.02,
          get: () => state.appearance.proportions[s],
          set: (v) => this.act(() => state.edit({ proportions: { [s]: v } }, s)),
          done: () => state.endGesture(),
          say: (v) => placeWord(v, SLIDER_WORDS[s]),
        }),
      );
    out.push(...this.skin());
    return out;
  }

  private skin(): Control[] {
    const { state } = this;
    const bark = state.people.surface.kind === 'bark';
    const label = bark ? 'Bark' : 'Skin';
    const tone = (key: 'light' | 'warm', words: readonly [string, string, string]) =>
      slider({
        label: words[0],
        min: -1,
        max: 1,
        step: 0.02,
        get: () => state.appearance.skin[key],
        set: (v) => this.act(() => state.edit({ skin: { [key]: v } }, `skin ${key}`)),
        done: () => state.endGesture(),
        say: (v) => placeWord(v, words),
      });
    return [
      choice({
        label,
        kind: 'swatches',
        options: state.people.skin.map((color, i) => ({
          value: String(i),
          color,
          label: `${i + 1} of ${state.people.skin.length}, ${colorWord(color)}`,
        })),
        get: () => String(state.appearance.skin.index),
        set: (i) => this.act(() => state.edit({ skin: { index: Number(i) } })),
      }),
      tone('light', [`${label} lightness`, 'dark', 'light']),
      tone('warm', [`${label} warmth`, 'cool', 'warm']),
    ];
  }

  private facePage(): Control[] {
    const { state } = this;
    const { choices, people } = state;
    const out: Control[] = [
      choice({
        label: 'Face',
        kind: 'words',
        options: choices.faces.map((id) => ({
          value: id,
          label: FACE_SHAPES.find((f) => f.id === id)?.name ?? partWord(id),
        })),
        get: () => state.appearance.face,
        set: (face) => this.act(() => state.edit({ face })),
      }),
    ];
    for (const s of FACE_SLIDERS)
      out.push(
        slider({
          label: FACE_WORDS[s][0],
          min: -1,
          max: 1,
          step: 0.02,
          get: () => state.appearance.features[s],
          set: (v) => this.act(() => state.edit({ features: { [s]: v } }, s)),
          done: () => state.endGesture(),
          say: (v) => placeWord(v, FACE_WORDS[s]),
        }),
      );
    out.push(
      this.colors(
        'Eye color',
        people.eyeColors,
        () => state.appearance.eyes,
        (eyes) => state.edit({ eyes }),
      ),
    );
    return out;
  }

  private hairPage(): Control[] {
    const { state } = this;
    const { choices, people } = state;
    const out: Control[] = [];
    const parts = (label: string, ids: readonly string[], key: 'hair' | 'facialHair') => {
      // Only `none` is no choice.
      if (ids.length < 2) return;
      const pick = (id: string) =>
        state.edit(key === 'hair' ? { hair: { style: id } } : { facialHair: id });
      out.push(
        choice({
          label,
          kind: 'words',
          options: ids.map((id) => ({ value: id, label: partWord(id) })),
          get: () => (key === 'hair' ? state.appearance.hair.style : state.appearance.facialHair),
          set: (id) => this.act(() => pick(id)),
          near: (id) => this.near(() => pick(id)),
        }),
      );
    };
    parts('Hair', choices.hair, 'hair');
    parts('Beard', choices.facialHair, 'facialHair');
    const extras = people.extras.filter((e) => e.optional);
    if (extras.length > 0) {
      const el = element('fieldset', 'nc-choice');
      el.append(element('legend', '', 'Also'));
      const has = extras.map((e) =>
        check(
          e.name,
          () => state.appearance.extras.includes(e.id),
          (on) =>
            this.act(() => {
              const others = state.appearance.extras.filter((id) => id !== e.id);
              state.edit({ extras: on ? [...others, e.id] : others });
            }),
        ),
      );
      el.append(...has.map((c) => c.el));
      out.push({ el, sync: () => has.forEach((c) => c.sync()) });
    }
    out.push(
      this.colors(
        'Hair color',
        people.hairColors,
        () => state.appearance.hair.color,
        (color) => state.edit({ hair: { color } }),
      ),
    );
    return out;
  }

  private colors(
    label: string,
    palette: readonly string[],
    get: () => string,
    set: (color: string) => void,
  ): Control {
    return choice({
      label,
      kind: 'swatches',
      options: palette.map((color) => ({ value: color, color, label: colorWord(color) })),
      get,
      set: (c) => this.act(() => set(c)),
    });
  }

  private clothesPage(): Control[] {
    const { state } = this;
    const none = { value: NOTHING, label: 'Underclothes' };
    const OWN = 'own';
    const options = [...state.sets.map((s) => ({ value: s.id, label: s.name })), none];
    const out: Control[] = [
      choice({
        label: 'Clothes',
        kind: 'words',
        // Gear found on the way stays until something else is picked.
        options: state.start ? options : [{ value: OWN, label: 'What it wears now' }, ...options],
        get: () => state.start?.set ?? OWN,
        set: (set) => {
          if (set !== OWN) this.act(() => state.setStart({ set }));
        },
        near: (set) => {
          if (set !== OWN) this.near(() => state.setStart({ set }));
        },
      }),
    ];
    if (!state.start) return out;
    const start = () => state.start!;
    for (const d of ['main', 'second', 'leather'] as const) {
      const c = choice({
        label: DYE_WORDS[d],
        kind: 'swatches',
        options: startingMaterials(d).map((id) => ({
          value: id,
          color: DYE_MATERIALS[id].color,
          label: DYE_MATERIALS[id].label,
        })),
        get: () => start().dyes[d],
        set: (id) => this.act(() => state.setStart({ dyes: { [d]: id } })),
      });
      out.push({
        el: c.el,
        sync: () => {
          c.sync();
          c.el.hidden = !state.dyesUsed.includes(d);
        },
      });
    }
    out.push(
      choice({
        label: 'Carries',
        kind: 'words',
        options: [
          ...state.arms.map((a) => ({ value: a.id, label: a.name })),
          { value: NOTHING, label: 'Nothing' },
        ],
        get: () => start().arms,
        set: (arms) => this.act(() => state.setStart({ arms })),
        near: (arms) => this.near(() => state.setStart({ arms })),
      }),
    );
    return out;
  }
}

const big = (word: string): string => word[0].toUpperCase() + word.slice(1);
const meters = (h: number): string => `${h.toFixed(2)} m`;

let creator: Creator | null = null;

/** Opens the creator; resolves with the character taken, or null for none. */
export function openCreator(options: CreatorOptions): Promise<PlayerCharacter | null> {
  creator ??= new Creator();
  return creator.open(options);
}

/**
 * Lets the player change the current character: opens the creator on it, and once it is taken
 * makes it the current one and keeps it. Null when the player went back.
 */
export async function changeCharacter(
  store: SaveStore,
  options: Omit<CreatorOptions, 'character'>,
): Promise<PlayerCharacter | null> {
  const c = await openCreator({ ...options, character: currentCharacter() });
  if (!c) return null;
  setCurrentCharacter(c);
  await rememberCharacter(store, c).catch((e: unknown) =>
    console.warn('The character could not be kept', e),
  );
  return c;
}

/** The creator alone in the page (`?creator`): it keeps the character and opens again. */
export async function creatorPage(store: SaveStore, seed: string): Promise<void> {
  await recallCharacter(store);
  creator = new Creator();
  Object.assign(window, { creator });
  for (;;) await changeCharacter(store, { accept: 'Keep', ...(seed ? { seed } : {}) });
}
