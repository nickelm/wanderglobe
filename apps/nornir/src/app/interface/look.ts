/**
 * How the interface looks (P-084, WP-2.265): the skins, each with its colors, a picture of the one that is
 * on over snow, grass and night, and the size of all of it. A press puts a skin or a size on at once, and
 * neither the windows' places nor the slots change with it.
 */
import { button, el, fillOf } from './dom';
import { iconPicture } from './icons';
import type { IconId } from './icons';
import { SCALES } from './layout';
import { outlined, SKIN_IDS, SKINS } from './skin';
import type { SkinId, Tile } from './skin';
import { tileOf } from './mainWindow';

export interface LookHost {
  skin: SkinId;
  scale: number;
  /** How dense the background of one's own window is. */
  readonly dense: number;
  /** Whether windows lie over each other at this size. */
  readonly overlap: boolean;
  /** Unlocks the windows. */
  unlock(): void;
}

const SAMPLE: readonly (readonly [IconId, Tile])[] = [
  ['sword', 'red'],
  ['shield', 'green'],
  ['star', 'plain'],
  ['book', 'blue'],
  ['bag', 'gold'],
  ['branch', 'violet'],
];

const bar = (cls: string, share: number): HTMLElement => {
  const fill = el('ni-fill');
  fillOf(fill)(share);
  return el(`ni-bar ${cls}`, 'div', fill);
};

export class Look {
  readonly el = el('ni-panel ni-look');
  private readonly skins = new Map<SkinId, HTMLElement>();
  private readonly sizes = new Map<number, HTMLElement>();
  private readonly over = el(
    'ni-look-over',
    'div',
    el('ni-quick-note', 'div', 'Some windows now lie over each other.'),
    button(
      'ni-button',
      'Unlock the windows to drag them apart',
      () => {
        this.open = false;
        this.host.unlock();
      },
      'Move them',
    ),
  );
  private readonly sample = el('ni-look-sample');

  constructor(private readonly host: LookHost) {
    const cards = SKIN_IDS.map((id) => {
      const { name, back, accent, tiles, swatch } = SKINS[id];
      const strip = el('ni-look-strip');
      strip.style.background = `linear-gradient(90deg, ${back} 50%, ${accent} 50% 75%, ${tiles[swatch]} 75%)`;
      const card = button(
        'ni-look-skin',
        `The skin ${name}`,
        () => {
          host.skin = id;
          this.show();
        },
        strip,
        el('ni-look-name', 'span', name, iconPicture('check', { size: 15 })),
      );
      this.skins.set(id, card);
      return card;
    });
    const sizes = SCALES.map((k) => {
      const words = `${Math.round(100 * k)}%`;
      const b = button(
        'ni-button',
        `The interface at ${words}`,
        () => {
          host.scale = k;
          this.show();
        },
        words,
      );
      this.sizes.set(k, b);
      return b;
    });
    this.sample.append(
      el(
        'ni-back ni-look-unit',
        'div',
        el('ni-head', 'div', el('ni-name', 'div', 'Sigrun'), el('ni-number', 'div', '12')),
        bar('ni-health', 0.82),
        bar('ni-mana', 0.6),
      ),
      el(
        'ni-look-row',
        'div',
        ...SAMPLE.map(([icon, tile]) => tileOf({ icon, tile, aim: 'none' }, 'ni-look-tile')),
      ),
    );
    this.el.append(
      el(
        'ni-quick-head',
        'div',
        el('ni-quick-title', 'div', 'Skin'),
        button(
          'ni-button ni-drop',
          'Close',
          () => (this.open = false),
          iconPicture('close', { size: 12 }),
        ),
      ),
      el('ni-look-skins', 'div', ...cards),
      this.sample,
      el(
        'ni-quick-note',
        'div',
        'A skin is colors, corners, borders and fonts. The windows and the slots stay as they are.',
      ),
      el('ni-quick-title', 'div', 'Size'),
      el('ni-look-sizes', 'div', ...sizes),
      this.over,
    );
    this.el.hidden = true;
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set open(on: boolean) {
    this.el.hidden = !on;
    this.show();
  }

  /** Marks what is on. */
  show(): void {
    if (!this.open) return;
    const { skin, scale, dense, overlap } = this.host;
    this.over.hidden = !overlap;
    for (const [id, card] of this.skins) card.setAttribute('aria-pressed', String(id === skin));
    for (const [k, b] of this.sizes) b.setAttribute('aria-pressed', String(k === scale));
    this.sample.style.setProperty('--dense', `${Math.round(100 * dense)}%`);
    this.sample.classList.toggle('ni-outlined', outlined(SKINS[skin], dense));
  }
}
