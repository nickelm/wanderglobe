/**
 * The people who have been seen (D-161): 32 bytes each, in columns, and what follows from them.
 *
 * **Who they are** is where they were first met: the cell, the stratum (side, class, band) and the
 * slot in it. `keyOf` packs the three into one number, every draw about a person hangs on it and the
 * world's seed, and so name, home, traits and past need no room in the record. A slot belongs to its
 * first bearer for good: once seen, slot 3 of a stratum is that person wherever they go, and the
 * stratum's next stranger is the next slot nobody has had. That a stratum shrinks and grows again
 * touches only slots nobody has seen.
 *
 * **Where they stand** (`level`, `cell`) moves on with every tick of the field, by the field's own
 * law (`population.ts`). `last` is the hour they were last looked at.
 */
import { BANDS, bandOf, CLASS_COUNT } from './numbers';

export const FREE = 0;
/** In a roll or in view: held out of the field while it is open. */
export const SHOWN = 1;
export const FOLLOWED = 2;
export const PLAYED = 3;
export const DEAD = 4;
export const RETIRED = 5;
export type Status = 0 | 1 | 2 | 3 | 4 | 5;

/** Flags: the player's star, whether they ever played them, and whether they made them. */
export const STAR = 1;
export const KNOWN_HAND = 2;
export const MADE = 4;

/** Slots from here on belong to the heroes the player makes. */
export const MADE_SLOTS = 1 << 23;

/** The spell of someone who casts nothing. */
export const NO_SPELL = 255;

/** Column types; their widths are the record's bytes. */
const COLUMNS = {
  originCell: Uint16Array,
  originStratum: Uint16Array,
  slot: Uint32Array,
  /** The level with its fraction: 14.6 is a hero of level 14, well on the way to 15. */
  level: Float32Array,
  cell: Uint16Array,
  /** The cell they came from on their last journey, and the hour they set out; or the hour of the end. */
  from: Uint16Array,
  moved: Int32Array,
  first: Int32Array,
  last: Int32Array,
  status: Uint8Array,
  activity: Uint8Array,
  flags: Uint8Array,
  /** The spell they live by, `NO_SPELL` for those who cast nothing (`resonance.ts`). */
  spell: Uint8Array,
} as const;
type Column = keyof typeof COLUMNS;
type Columns = { [K in Column]: InstanceType<(typeof COLUMNS)[K]> };
const NAMES = Object.keys(COLUMNS) as Column[];

/** Bytes a seen hero takes, in memory and in a save. */
export const RECORD_BYTES = NAMES.reduce((sum, k) => sum + COLUMNS[k].BYTES_PER_ELEMENT, 0);

/** Strata of one cell: side, class, band. */
export const stratumOf = (side: number, role: number, band: number): number =>
  (side * CLASS_COUNT + role) * BANDS + band;
export const sideOf = (stratum: number): number => Math.floor(stratum / (CLASS_COUNT * BANDS));
export const classOf = (stratum: number): number => Math.floor(stratum / BANDS) % CLASS_COUNT;
export const bandIn = (stratum: number): number => stratum % BANDS;

const SLOTS = 16777216;
export const keyOf = (cell: number, stratum: number, slot: number): number =>
  (cell * 65536 + stratum) * SLOTS + slot;
export const idOf = (cell: number, stratum: number, slot: number): string =>
  `${cell}.${stratum}.${slot}`;
export function keyFromId(id: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(id);
  return m ? keyOf(Number(m[1]), Number(m[2]), Number(m[3])) : -1;
}

export class Heroes {
  count = 0;
  private room = 0;
  private columns = {} as Columns;
  private readonly byKey = new Map<number, number>();
  /** Seen slots of a stratum (by cell and stratum): `next` is the first unseen, `slots` those beyond it. */
  private readonly taken = new Map<number, { slots: Set<number>; next: number }>();

  constructor() {
    this.grow(256);
  }

  private grow(room: number): void {
    const set = <K extends Column>(k: K): void => {
      const wider = new COLUMNS[k](room) as Columns[K];
      if (this.count > 0) wider.set(this.columns[k] as never);
      this.columns[k] = wider;
    };
    NAMES.forEach(set);
    this.room = room;
  }

  get level(): Float32Array {
    return this.columns.level;
  }
  get cell(): Uint16Array {
    return this.columns.cell;
  }
  get from(): Uint16Array {
    return this.columns.from;
  }
  get moved(): Int32Array {
    return this.columns.moved;
  }
  get first(): Int32Array {
    return this.columns.first;
  }
  get last(): Int32Array {
    return this.columns.last;
  }
  get status(): Uint8Array {
    return this.columns.status;
  }
  get activity(): Uint8Array {
    return this.columns.activity;
  }
  get flags(): Uint8Array { return this.columns.flags; } // prettier-ignore
  get spell(): Uint8Array { return this.columns.spell; } // prettier-ignore

  key(i: number): number {
    const c = this.columns;
    return keyOf(c.originCell[i], c.originStratum[i], c.slot[i]);
  }
  id(i: number): string {
    const c = this.columns;
    return idOf(c.originCell[i], c.originStratum[i], c.slot[i]);
  }
  /** Number of the hero with a key, −1 for one never seen. */
  find(key: number): number {
    return this.byKey.get(key) ?? -1;
  }
  originCell(i: number): number {
    return this.columns.originCell[i];
  }
  /** The band they were first met in. */
  firstBand(i: number): number {
    return bandIn(this.columns.originStratum[i]);
  }
  /** Whether a hero still is in the band they were first met in (`Laws.gained`). */
  isInFirstBand(i: number): boolean {
    return !this.isMade(i) && bandOf(Math.floor(this.level[i])) === this.firstBand(i);
  }
  isMade(i: number): boolean {
    return (this.columns.flags[i] & MADE) !== 0;
  }
  sideIn(stratum: number): number {
    return sideOf(stratum);
  }
  side(i: number): number {
    return sideOf(this.columns.originStratum[i]);
  }
  role(i: number): number {
    return classOf(this.columns.originStratum[i]);
  }
  /** The stratum they are counted in today: side and class are for life, the band is not. */
  stratum(i: number): number {
    return stratumOf(this.side(i), this.role(i), bandOf(Math.floor(this.level[i])));
  }
  isAlive(i: number): boolean {
    return this.status[i] < DEAD;
  }
  isHeld(i: number): boolean {
    const s = this.status[i];
    return s === SHOWN || s === FOLLOWED || s === PLAYED;
  }

  /** The first `n` slots of a stratum nobody has been seen in. */
  unseen(cell: number, stratum: number, n: number): number[] {
    const t = this.taken.get(cell * 65536 + stratum);
    const out: number[] = [];
    for (let j = t?.next ?? 0; out.length < n; j++) if (!t?.slots.has(j)) out.push(j);
    return out;
  }
  /** How many heroes the player has made in a stratum, as the next one's slot. */
  nextMade(cell: number, stratum: number): number {
    let j = MADE_SLOTS;
    while (this.byKey.has(keyOf(cell, stratum, j))) j++;
    return j;
  }

  add(cell: number, stratum: number, slot: number, level: number, hour: number): number {
    if (this.count === this.room) this.grow(2 * this.room);
    const i = this.count++;
    const c = this.columns;
    c.originCell[i] = c.cell[i] = c.from[i] = cell;
    c.originStratum[i] = stratum;
    c.slot[i] = slot;
    c.level[i] = level;
    c.spell[i] = NO_SPELL;
    c.moved[i] = -1000000;
    c.first[i] = c.last[i] = hour;
    this.note(i);
    return i;
  }

  private note(i: number): void {
    const c = this.columns;
    this.byKey.set(this.key(i), i);
    const slot = c.slot[i];
    if (slot >= MADE_SLOTS) return;
    const s = c.originCell[i] * 65536 + c.originStratum[i];
    let t = this.taken.get(s);
    if (!t) this.taken.set(s, (t = { slots: new Set(), next: 0 }));
    t.slots.add(slot);
    while (t.slots.delete(t.next)) t.next++;
  }

  save(): Record<string, ArrayBufferView> {
    return Object.fromEntries(NAMES.map((k) => [k, this.columns[k].slice(0, this.count)]));
  }

  static load(saved: Record<string, ArrayBufferView>): Heroes {
    const h = new Heroes();
    const count = (saved.slot as Uint32Array).length;
    h.count = 0;
    h.grow(Math.max(256, count));
    for (const k of NAMES) h.columns[k].set(saved[k] as never);
    h.count = count;
    for (let i = 0; i < count; i++) h.note(i);
    return h;
  }
}
