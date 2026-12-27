/**
 * What is on record: the deeds of adventurers nobody named and the lives that were lost, with those
 * who have claimed them (D-162).
 *
 * Deeds are numbered through: first the open ones of the history, dated by their year, then those of
 * play, dated by the hour. Losses are folded by tick and stratum, `count` of them, of which `named`
 * have a name: that of a hero who fell there, or that of a dead friend a hero speaks of. A name once
 * given is never taken back: whoever holds a deed keeps it whatever becomes of them.
 */
import { firstOf, BANDS, POPULATION } from './numbers';
import type { OldDeed, Region } from './region';

export interface Deed {
  /** Year of a deed of the history; hour of a deed of play. One of them is there. */
  year?: number;
  hour?: number;
  cell: number;
  side: number;
  levels: readonly [number, number];
  /** How many may claim it. */
  room: number;
  what: string;
}

/** Trouble that camps near a settlement, the weakest first, a fifth of the levels each; `{at}` is where. */
const CAMPS: readonly (readonly string[])[] = [
  ['drove a pack of vargar from {at}', 'chased a gang of rövare out of {at}', 'caught a bjära in {at}'],
  ['chased a gang of rövare out of {at}', 'killed a jättevarg in {at}', 'drove a pack of vargar from {at}'],
  ['broke a gang of bärsärkar in {at}', 'laid the draugar of a howe in {at} to rest', 'killed a pair of ulvhednar in {at}'],
  ['laid the draugar of a howe in {at} to rest', 'killed a bergrese in {at}', 'killed a lindorm in {at}'],
  ['killed a pair of bergresar in {at}', 'killed a lindorm in {at}', 'killed a drake in {at}'],
]; // prettier-ignore
export function campWords(level: number, u: number, at: string): string {
  const list = CAMPS[Math.min(CAMPS.length - 1, Math.floor((level - 1) / 10))];
  return list[Math.floor(u * list.length)].replace('{at}', at);
}

export interface PlayDeed {
  hour: number;
  cell: number;
  side: number;
  /** The camp's band, its place in the cell, and how many went. */
  band: number;
  camp: number;
  company: number;
}
export interface Loss {
  hour: number;
  cell: number;
  stratum: number;
  count: number;
  named: number;
}

export class Ledger {
  readonly play: PlayDeed[] = [];
  readonly losses: Loss[] = [];
  /** Claimants of a deed, by the numbers of the heroes, and the reverse. */
  readonly claims = new Map<number, number[]>();
  readonly byHero = new Map<number, number[]>();
  /** The loss in which a hero lost a friend. */
  readonly mourned = new Map<number, number>();
  private readonly byCell: number[][];

  constructor(
    private readonly region: Region,
    private readonly say: (d: PlayDeed) => string,
  ) {
    this.byCell = region.cells.map(() => []);
    region.deeds.forEach((d: OldDeed, i) => this.byCell[d.cell].push(i));
  }

  get count(): number {
    return this.region.deeds.length + this.play.length;
  }
  deed(n: number): Deed {
    const old = this.region.deeds;
    if (n < old.length) {
      const { year, cell, side, levels, room, what } = old[n];
      return { year, cell, side, levels, room, what };
    }
    const d = this.play[n - old.length];
    return {
      hour: d.hour,
      cell: d.cell,
      side: d.side,
      levels: [
        firstOf(Math.max(0, d.band - 1)),
        firstOf(Math.min(BANDS - 1, d.band + 1)) + POPULATION.bandLevels - 1,
      ],
      room: d.company,
      what: this.say(d),
    };
  }
  /** Numbers of the deeds done in a cell, the oldest first. */
  deedsIn(cell: number): readonly number[] {
    return this.byCell[cell];
  }
  record(d: PlayDeed): number {
    this.play.push(d);
    const n = this.count - 1;
    this.byCell[d.cell].push(n);
    return n;
  }

  /** How many places of a deed nobody has claimed. */
  roomIn(n: number): number {
    return this.deed(n).room - (this.claims.get(n)?.length ?? 0);
  }
  claim(n: number, hero: number): void {
    if (this.roomIn(n) <= 0) throw new Error(`population: deed ${n} is full`);
    this.claims.set(n, [...(this.claims.get(n) ?? []), hero]);
    this.byHero.set(hero, [...(this.byHero.get(hero) ?? []), n]);
  }

  lose(hour: number, cell: number, stratum: number, count: number, named: number): void {
    this.losses.push({ hour, cell, stratum, count, named });
  }
  /** Gives one of the nameless dead of a loss a name. */
  mourn(loss: number, hero: number): void {
    const l = this.losses[loss];
    if (l.named >= l.count) throw new Error(`population: every one of loss ${loss} has a name`);
    l.named++;
    this.mourned.set(hero, loss);
  }

  save(): Record<string, Int32Array | Uint16Array | Uint8Array> {
    const pairs = [...this.claims].flatMap(([n, list]) => list.flatMap((h) => [n, h]));
    return {
      playHour: Int32Array.from(this.play, (d) => d.hour),
      playCell: Uint16Array.from(this.play, (d) => d.cell),
      playSide: Uint8Array.from(this.play, (d) => d.side),
      playBand: Uint8Array.from(this.play, (d) => d.band),
      playCamp: Uint8Array.from(this.play, (d) => d.camp),
      playCompany: Uint8Array.from(this.play, (d) => d.company),
      lossHour: Int32Array.from(this.losses, (l) => l.hour),
      lossCell: Uint16Array.from(this.losses, (l) => l.cell),
      lossStratum: Uint16Array.from(this.losses, (l) => l.stratum),
      lossCount: Uint16Array.from(this.losses, (l) => l.count),
      lossNamed: Uint16Array.from(this.losses, (l) => l.named),
      claims: Int32Array.from(pairs),
      mourned: Int32Array.from([...this.mourned].flat()),
    };
  }
  load(s: Record<string, ArrayLike<number>>): void {
    for (let i = 0; i < s.playHour.length; i++)
      this.record({
        hour: s.playHour[i],
        cell: s.playCell[i],
        side: s.playSide[i],
        band: s.playBand[i],
        camp: s.playCamp[i],
        company: s.playCompany[i],
      });
    for (let i = 0; i < s.lossHour.length; i++) {
      this.lose(s.lossHour[i], s.lossCell[i], s.lossStratum[i], s.lossCount[i], s.lossNamed[i]);
    }
    for (let i = 0; i < s.claims.length; i += 2) this.claim(s.claims[i], s.claims[i + 1]);
    for (let i = 0; i < s.mourned.length; i += 2) this.mourned.set(s.mourned[i], s.mourned[i + 1]);
  }
}
