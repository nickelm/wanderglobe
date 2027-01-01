/**
 * The wolves on the proving ground's page (WP-2.127): `WolfHost`, and the panel's buttons. The buttons (and
 * `?wolves=2|3|4`) start a pack resting at the layout's den, replacing any there; × takes them away; the
 * page's reset (R) puts every pack back at its den. With `?dev`, `spawnAt(x, y, n)` adds a pack anywhere,
 * for the tools. A pack may have a jättevarg above it (WP-2.161): the J button, `?wolves=3j` (`packOf`),
 * `{ leader: true }`.
 */
import type { Combat } from '../../game/combat';
import type { DenPiece, ProvingGround } from '../../game/proving';
import { WolfHost } from './wolfHost';
import type { WolfHostOptions } from './wolfHost';
import type { WolfViewFactory } from './wolfView';

/** A pack as the page starts it: its wolves, and whether a jättevarg leads them. */
export interface PackSpec {
  n: number;
  leader: boolean;
}

/**
 * The pack `?wolves=` names: `2`, `3` or `4` wolves, and with a `j` after the number (`3j`) a
 * jättevarg above them; null for anything else.
 */
export function packOf(text: string | null): PackSpec | null {
  const m = /^([234])(j?)$/i.exec((text ?? '').trim());
  return m ? { n: Number(m[1]), leader: m[2] !== '' } : null;
}

export class ProvingWolves extends WolfHost {
  private readonly den: DenPiece | null;

  constructor(
    override readonly ground: ProvingGround,
    combat: Combat,
    opts: WolfHostOptions,
    factory: WolfViewFactory,
  ) {
    super(ground, combat, opts, factory);
    this.den = (ground.layout.pieces.find((p) => p.kind === 'den') as DenPiece | undefined) ?? null;
  }

  /** A pack of `n` at the den, replacing those there; with `leader`, a jättevarg above it. */
  put(n: number, opts: { leader?: boolean } = {}): void {
    if (!this.den) return;
    this.rules.clear();
    this.spawnAt(this.den.x, this.den.y, n, opts);
  }

  /** A pack of `n` resting at local (x, y) of the proving ground, beside any others. */
  spawnAt(x: number, y: number, n: number, opts: { leader?: boolean } = {}): void {
    this.spawn(this.ground.direction(x, y), n, { leader: opts.leader });
  }
}
