/**
 * What a hero learns as it goes (WP-3.38): kills by their color, each place at its first sight, and the
 * first fall of whoever leads one. Headless: it is told what happened and answers with what that taught.
 * While the hero is not on its own journey (a visit, a test, a challenge) nothing teaches anything.
 */
import { CLIMB, killWorth, learn, needAt, UNLEARNED, wayOn } from './climb';
import type { Learned } from './climb';

export interface Lesson {
  /** In words, for the messages. */
  text: string;
  points: number;
  /** The level it led to, where it did. */
  rose?: number;
}

export interface LearningHost {
  /** Whether the hero is on its journey. */
  on(): boolean;
  level(): number;
  rise(level: number): void;
}

export class Learning {
  private into = 0;
  private done = new Set<string>();

  /** What counts once belongs to its world. */
  private seed = '';

  constructor(private readonly host: LearningHost) {}

  /** Goes on from what a hero had learned, in this world. */
  begin(seed: string, from: Learned = UNLEARNED): void {
    this.seed = seed;
    this.into = from.into;
    this.done = new Set(from.done);
  }

  get learned(): Learned {
    return { into: this.into, done: [...this.done] };
  }

  /** How far to the next level, 0 to 1. */
  get way(): number {
    return wayOn(this.host.level(), this.into);
  }

  /** The level, the points since it and the points to the next (0: none yet); null off the journey. */
  get view(): { level: number; into: number; need: number } | null {
    if (!this.host.on()) return null;
    const level = this.host.level();
    return { level, into: this.into, need: needAt(level) };
  }

  /** A foe fell, of so high a level, and the hero had `share` of it; `leads` where it leads a place. */
  felled(name: string, level: number, share: number, leads?: string): Lesson[] {
    const out: Lesson[] = [];
    if (share <= 0) return out;
    const points = killWorth(this.host.level(), level, share);
    if (points > 0) this.take(out, name, points);
    if (leads !== undefined && this.first(`leader ${leads}`))
      this.take(out, `The first fall of ${name}`, CLIMB.leader);
    return out;
  }

  /** Whether the hero has been at a place of this world. */
  knows(id: string): boolean {
    return this.done.has(`${this.seed}/place ${id}`);
  }

  /** The hero is at a place. */
  at(id: string, title: string): Lesson[] {
    const out: Lesson[] = [];
    if (this.first(`place ${id}`)) this.take(out, title, CLIMB.place);
    return out;
  }

  private first(what: string): boolean {
    const key = `${this.seed}/${what}`;
    if (!this.host.on() || this.done.has(key)) return false;
    this.done.add(key);
    return true;
  }

  private take(out: Lesson[], text: string, points: number): void {
    if (!this.host.on() || this.way === 1) return;
    const before = this.host.level();
    const to = learn(before, this.into, points);
    this.into = to.into;
    if (to.level > before) this.host.rise(to.level);
    out.push({ text, points, ...(to.level > before ? { rose: to.level } : {}) });
  }
}
