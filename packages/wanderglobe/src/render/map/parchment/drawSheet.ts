/** The parchment map's picture in its two steps (WP-2.295), on a canvas of a worker's own. */
import { rng } from '../../../core/rng';
import { Pen, SoftNoise } from './ink';
import type { Ctx } from './ink';
import { drawLand } from './land';
import { parchmentLayout } from './layout';
import type { ParchmentLayout, SheetCut } from './layout';
import { drawMade } from './made';
import { drawNames } from './names';
import { drawFrame, drawPaper, paperColor } from './paper';
import type { PaperLook } from './paper';
import type { ParchmentSheet } from './sheet';

export interface SheetPicture {
  /** The picture's side (px). */
  size: number;
  look: PaperLook;
  /** Written over the frame. */
  title?: string;
  /** What is written: all, the settlements' names alone, or nothing. */
  words?: 'all' | 'places' | 'none';
  cut?: SheetCut;
}

/** The pens over one canvas, and the two steps in their order. */
export class SheetDrawing {
  readonly layout: ParchmentLayout;
  private readonly pen: Pen;
  private readonly hand: ReturnType<typeof rng>;
  constructor(
    readonly ctx: Ctx,
    readonly sheet: ParchmentSheet,
    readonly picture: SheetPicture,
  ) {
    this.layout = parchmentLayout(picture.size, sheet.side, picture.cut);
    this.hand = rng(sheet.seed, 'parchment');
    this.pen = new Pen(ctx, new SoftNoise(this.hand.fork('quiver')), this.layout.u);
  }
  /** The paper, the relief, the waters, the fields and the woods. */
  land(): void {
    drawPaper(this.ctx, this.layout, this.hand, this.picture.look);
    drawLand(this.pen, this.layout, this.sheet, this.hand.fork('land'));
    drawFrame(this.pen, this.layout);
  }
  /** The roads, the houses and the names, over the land. */
  made(): void {
    drawMade(this.pen, this.layout, this.sheet, this.hand.fork('made'));
    drawFrame(this.pen, this.layout);
    const { look, title, words } = this.picture;
    drawNames(this.pen, this.layout, this.sheet, paperColor(look), { title, words });
  }
}
