/**
 * Where the interface keeps what a player chose (P-084): the skin, the size of all of it, the layouts and
 * the keys, each in the browser under a key of its own, apart from each other and from what stands in the slots
 * (`proving/barsStore.ts`). Without storage they last as long as the page.
 */
import type { Keymap } from '../input/actions';
import { readKeys, writeKeys } from '../input/keymap';
import { DEFAULT_LAYOUT, readLayout, SCALES } from './layout';
import type { Layout } from './layout';
import { isSkin } from './skin';
import type { SkinId } from './skin';

export type Keeper = () => Pick<Storage, 'getItem' | 'setItem'> | null;

export const browserStorage: Keeper = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

function read(keep: Keeper, key: string): unknown {
  try {
    return JSON.parse(keep()?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(keep: Keeper, key: string, value: unknown): void {
  try {
    keep()?.setItem(key, JSON.stringify(value));
  } catch {
    // Full or barred: for this visit only.
  }
}

const SKIN_KEY = 'nornir.interface.skin';

export class SkinStore {
  private id: SkinId;

  constructor(private readonly keep: Keeper) {
    const kept = read(keep, SKIN_KEY);
    this.id = isSkin(kept) ? kept : 'vellum';
  }

  get skin(): SkinId {
    return this.id;
  }

  set skin(id: SkinId) {
    this.id = id;
    write(this.keep, SKIN_KEY, id);
  }
}

const SCALE_KEY = 'nornir.interface.scale';

/** How large the whole interface is, one of `SCALES`; it is neither the skin's nor a layout's. */
export class ScaleStore {
  private now: number;

  constructor(private readonly keep: Keeper) {
    const kept = read(keep, SCALE_KEY);
    this.now = SCALES.find((k) => k === kept) ?? 1;
  }

  get scale(): number {
    return this.now;
  }

  set scale(k: number) {
    this.now = SCALES.find((s) => s === k) ?? 1;
    write(this.keep, SCALE_KEY, this.now);
  }
}

const FULL_KEY = 'nornir.interface.fullOnEntering';

/** Whether the game takes the whole screen as a hero enters a world: unless the player says no. */
export class FullStore {
  constructor(private readonly keep: Keeper) {}

  get on(): boolean {
    return read(this.keep, FULL_KEY) !== false;
  }

  set on(on: boolean) {
    write(this.keep, FULL_KEY, on);
  }
}

const LAYOUT_KEY = 'nornir.interface.layouts';
/** The layout that is always there. */
export const FIRST_LAYOUT = 'Default';
export const LAYOUT_LIMITS = { layouts: 12, name: 24 };

/** The layouts a player has named, and the one in use. Each change to that one is kept at once. */
export class LayoutStore {
  private readonly all = new Map<string, Layout>([[FIRST_LAYOUT, DEFAULT_LAYOUT]]);
  private now = FIRST_LAYOUT;

  constructor(private readonly keep: Keeper) {
    const raw = read(keep, LAYOUT_KEY) as { all?: unknown; now?: unknown } | null;
    if (Array.isArray(raw?.all))
      for (const one of raw.all.slice(0, LAYOUT_LIMITS.layouts) as unknown[]) {
        const [name, layout] = Array.isArray(one) ? (one as unknown[]) : [];
        if (typeof name === 'string' && name.trim())
          this.all.set(name.slice(0, LAYOUT_LIMITS.name), readLayout(layout));
      }
    if (typeof raw?.now === 'string' && this.all.has(raw.now)) this.now = raw.now;
  }

  get names(): string[] {
    return [...this.all.keys()];
  }

  get name(): string {
    return this.now;
  }

  get layout(): Layout {
    return this.all.get(this.now)!;
  }

  set layout(l: Layout) {
    this.all.set(this.now, l);
    this.write();
  }

  /** Keeps what is on the screen under a name, and goes on with that. False for no name or too many. */
  saveAs(name: string): boolean {
    const as = name.trim().slice(0, LAYOUT_LIMITS.name);
    if (!as || (!this.all.has(as) && this.all.size >= LAYOUT_LIMITS.layouts)) return false;
    this.all.set(as, this.layout);
    this.use(as);
    return true;
  }

  use(name: string): void {
    if (!this.all.has(name)) return;
    this.now = name;
    this.write();
  }

  /** On to the next one, after the last to the first. */
  next(): string {
    const { names } = this;
    this.use(names[(names.indexOf(this.now) + 1) % names.length]);
    return this.now;
  }

  /** Puts all of the one in use back as it was at first. */
  reset(): void {
    this.layout = DEFAULT_LAYOUT;
  }

  /** Forgets the one in use; the first one stays. */
  drop(): void {
    if (this.now === FIRST_LAYOUT) return;
    this.all.delete(this.now);
    this.use(FIRST_LAYOUT);
  }

  private write(): void {
    write(this.keep, LAYOUT_KEY, { now: this.now, all: [...this.all] });
  }
}

const KEYS_KEY = 'nornir.interface.keys';

/** The keys as a player has changed them; only what differs from the `first` ones is kept. */
export class KeyStore {
  private now: Keymap;

  constructor(
    private readonly keep: Keeper,
    readonly first: Keymap,
  ) {
    this.now = readKeys(read(keep, KEYS_KEY), first);
  }

  get map(): Keymap {
    return this.now;
  }

  set map(map: Keymap) {
    this.now = map;
    write(this.keep, KEYS_KEY, writeKeys(map, this.first));
  }
}
