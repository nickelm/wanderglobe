/**
 * The windows of the interface (P-084): each is put where the layout says, drawn in its size, with its
 * background as dense as the layout has it. Locked, they are only what is in them. Unlocked, each has a
 * cover with its name by which it is dragged, and a bar at the top changes backgrounds and sizes, puts
 * all back, and names, changes and forgets layouts.
 *
 * The page is never asked for a window's size while a frame is made: a `ResizeObserver` tells it.
 */
import { button, el, Slot, textOf } from './dom';
import { iconPicture } from './icons';
import { boxOf, fitOf, placedAt, SIZES, WINDOW_IDS, WINDOW_NAMES, withWindow } from './layout';
import type { Place, WindowId } from './layout';
import { outlined } from './skin';
import type { Skin } from './skin';
import { FIRST_LAYOUT, LAYOUT_LIMITS } from './stores';
import type { LayoutStore } from './stores';

interface Pane {
  readonly el: HTMLDivElement;
  readonly eye: HTMLButtonElement;
  readonly where: Slot<string>;
  readonly back: Slot<number>;
  readonly outline: Slot<boolean>;
  readonly hidden: Slot<boolean>;
  size: { width: number; height: number };
}

/** So far (px, as designed) may two windows reach into each other before it counts: their edges are empty. */
const EDGE = 24;

const percent = (v: number): string => `${Math.round(100 * v)}%`;

export class Windows {
  readonly el = el('ni-windows');
  readonly toolbar = el('ni-toolbar');
  private readonly panes = new Map<WindowId, Pane>();
  private readonly sizes: ResizeObserver;
  private fit = 1;
  /** The player's own size of all, over the screen's. */
  private own = 1;
  private skin: Skin | null = null;
  private isLocked = true;
  /** The window the bar's sliders are for; null for all. */
  private chosen: WindowId | null = null;
  private drag: { id: WindowId; dx: number; dy: number } | null = null;

  private readonly what = textOf(this.toolbar.appendChild(el('ni-toolbar-what')));
  private readonly back = this.slider('Background', 0, 1, (v) => this.each({ back: v }));
  private readonly size = this.slider('Size', SIZES.least, SIZES.most, (v) =>
    this.each({ size: v }),
  );
  private readonly names = el('ni-toolbar-layouts');
  private readonly name = el('ni-field', 'input');
  private listed = '';

  /**
   * `lock` asks for the action that locks and unlocks; `changed` is told of each change of the layout,
   * by the player or by another layout.
   */
  constructor(
    private readonly store: LayoutStore,
    private readonly lock: () => void,
    private readonly changed: () => void,
  ) {
    this.sizes = new ResizeObserver((all) => {
      for (const { target, borderBoxSize } of all) {
        const id = (target as HTMLElement).dataset.window as WindowId;
        const [{ inlineSize: width, blockSize: height }] = borderBoxSize;
        const pane = this.panes.get(id);
        if (!pane || width === 0) continue;
        pane.size = { width, height };
        this.put(id);
      }
    });
    this.name.type = 'text';
    this.name.maxLength = LAYOUT_LIMITS.name;
    this.name.placeholder = 'A name, such as Healer';
    this.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.save();
      if (e.key === 'Enter' || e.key === 'Escape') this.name.blur();
    });
    this.toolbar.append(
      button(
        'ni-button',
        'Every window back to its first place',
        () => {
          this.store.reset();
          this.refresh();
        },
        'Reset',
      ),
      button('ni-button ni-main', 'Lock the windows', () => this.lock(), 'Lock'),
      el('ni-toolbar-break'),
      el('ni-toolbar-label', 'span', 'Layouts'),
      this.names,
      this.name,
      button('ni-button', 'Keep what is on the screen under this name', () => this.save(), 'Save'),
    );
    this.toolbar.hidden = true;
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointermove', (e) => this.moved(e));
    window.addEventListener('pointerup', () => this.dropped());
    window.addEventListener('pointercancel', () => this.dropped());
    this.fit = fitOf(window.innerWidth, window.innerHeight);
  }

  /** Draws all of them larger or smaller; none leaves the screen. */
  set scale(k: number) {
    this.own = k;
    this.resize();
  }

  /** Makes a window of what it shows. */
  add(id: WindowId, content: HTMLElement): void {
    const pane = el('ni-window');
    pane.dataset.window = id;
    const cover = el('ni-cover', 'div', el('ni-cover-name', 'span', WINDOW_NAMES[id]));
    const eye = button('ni-cover-eye', 'Show or hide this window', () => {
      const { shown } = this.store.layout.windows[id];
      this.change(id, { shown: !shown });
    });
    cover.append(eye);
    cover.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.name.blur();
      const at = this.corner(id);
      this.chosen = id;
      this.drag = { id, dx: e.clientX - at.x, dy: e.clientY - at.y };
      this.refresh();
    });
    pane.append(content, cover);
    this.el.append(pane);
    this.panes.set(id, {
      el: pane,
      eye,
      where: new Slot((t) => (pane.style.transform = t)),
      back: new Slot((a) => pane.style.setProperty('--dense', percent(a))),
      outline: new Slot((on) => pane.classList.toggle('ni-outlined', on)),
      hidden: new Slot((on) => pane.classList.toggle('ni-off', on)),
      size: { width: 0, height: 0 },
    });
    this.sizes.observe(pane);
  }

  get locked(): boolean {
    return this.isLocked;
  }

  set locked(on: boolean) {
    this.isLocked = on;
    this.drag = this.chosen = null;
    this.toolbar.hidden = on;
    this.el.classList.toggle('ni-unlocked', !on);
    this.refresh();
  }

  dress(skin: Skin): void {
    this.skin = skin;
    this.refresh();
  }

  /** Draws the layout that is in use now. */
  refresh(): void {
    for (const id of WINDOW_IDS) this.put(id);
    this.showBar();
    this.changed();
  }

  private resize(): void {
    this.fit = fitOf(window.innerWidth, window.innerHeight) * this.own;
    for (const id of WINDOW_IDS) this.put(id);
  }

  private get screen(): { width: number; height: number } {
    return { width: window.innerWidth, height: window.innerHeight };
  }

  /** How much larger than designed it is drawn: never larger than the screen. */
  private sizeOf(id: WindowId, p: Place): number {
    const { width, height } = this.panes.get(id)!.size;
    const { screen } = this;
    const most =
      width && height ? Math.min(screen.width / width, screen.height / height) : Infinity;
    return Math.min(this.fit * p.size, most);
  }

  /** Whether one of them lies over another, as they may at a large size. */
  get overlap(): boolean {
    const edge = EDGE * this.fit;
    const all = [...this.panes.keys()]
      .map((id) => [id, this.store.layout.windows[id]] as const)
      .filter(([, p]) => p.shown)
      .map(([id, p]) => ({ ...this.corner(id), ...this.drawn(id, p) }));
    return all.some((a, i) =>
      all
        .slice(i + 1)
        .some(
          (b) =>
            a.x + a.width > b.x + edge &&
            b.x + b.width > a.x + edge &&
            a.y + a.height > b.y + edge &&
            b.y + b.height > a.y + edge,
        ),
    );
  }

  /** A window's size as it is drawn. */
  private drawn(id: WindowId, p: Place): { width: number; height: number } {
    const { width, height } = this.panes.get(id)!.size;
    const k = this.sizeOf(id, p);
    return { width: width * k, height: height * k };
  }

  private corner(id: WindowId): { x: number; y: number } {
    const p = this.store.layout.windows[id];
    return boxOf(p, this.drawn(id, p), this.screen, this.fit);
  }

  private put(id: WindowId): void {
    const pane = this.panes.get(id);
    if (!pane) return;
    const p = this.store.layout.windows[id];
    const { x, y } = this.corner(id);
    pane.where.set(`translate(${x}px, ${y}px) scale(${this.sizeOf(id, p).toFixed(3)})`);
    pane.back.set(p.back);
    if (this.skin) pane.outline.set(outlined(this.skin, p.back));
    pane.hidden.set(!p.shown);
    if (pane.eye.dataset.shown !== String(p.shown)) {
      pane.eye.dataset.shown = String(p.shown);
      pane.eye.textContent = p.shown ? 'Hide' : 'Show';
    }
  }

  private change(id: WindowId, to: Partial<Place>): void {
    this.store.layout = withWindow(this.store.layout, id, to);
    this.refresh();
  }

  /** Changes the chosen window, or all. */
  private each(to: Partial<Place>): void {
    let { layout } = this.store;
    for (const id of this.chosen ? [this.chosen] : WINDOW_IDS) layout = withWindow(layout, id, to);
    this.store.layout = layout;
    this.refresh();
  }

  private moved(e: PointerEvent): void {
    if (!this.drag) return;
    const { id, dx, dy } = this.drag;
    const p = this.store.layout.windows[id];
    const to = { x: e.clientX - dx, y: e.clientY - dy };
    this.store.layout = withWindow(
      this.store.layout,
      id,
      placedAt(p, to, this.drawn(id, p), this.screen, this.fit),
    );
    this.put(id);
  }

  private dropped(): void {
    if (!this.drag) return;
    this.drag = null;
    this.changed();
  }

  private save(): void {
    // The keys are the game's again.
    this.name.blur();
    if (!this.store.saveAs(this.name.value)) return;
    this.name.value = '';
    this.refresh();
  }

  private slider(
    label: string,
    least: number,
    most: number,
    set: (v: number) => void,
  ): HTMLInputElement {
    const input = el('ni-slider', 'input');
    input.type = 'range';
    input.min = String(least);
    input.max = String(most);
    input.step = '0.01';
    input.addEventListener('input', () => set(Number(input.value)));
    // The arrows are the game's again once it is let go.
    input.addEventListener('change', () => input.blur());
    this.toolbar.append(el('ni-toolbar-slider', 'label', label, input));
    return input;
  }

  private showBar(): void {
    if (this.isLocked) return;
    const { chosen, store } = this;
    const p = store.layout.windows[chosen ?? 'group'];
    this.what.set(
      chosen ? WINDOW_NAMES[chosen] : 'Drag any window to move it. The sliders are for all.',
    );
    this.back.value = String(p.back);
    this.size.value = String(p.size);
    for (const [id, pane] of this.panes) pane.el.classList.toggle('ni-chosen', id === chosen);
    const now = JSON.stringify([store.names, store.name]);
    if (now === this.listed) return;
    this.listed = now;
    this.names.replaceChildren(
      ...store.names.map((name) => {
        const use = button(
          'ni-button ni-layout',
          `Use the layout ${name}`,
          () => {
            store.use(name);
            this.refresh();
          },
          name,
        );
        use.setAttribute('aria-pressed', String(name === store.name));
        return use;
      }),
      ...(store.name === FIRST_LAYOUT
        ? []
        : [
            button(
              'ni-button ni-drop',
              `Forget the layout ${store.name}`,
              () => {
                store.drop();
                this.refresh();
              },
              iconPicture('close', { size: 12 }),
            ),
          ]),
    );
  }
}
