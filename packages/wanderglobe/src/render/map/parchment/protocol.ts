/** The messages of the parchment map's worker (WP-2.295). */
import type { SheetPicture } from './drawSheet';
import type { ParchmentSheet } from './sheet';

export type ToParchmentWorker =
  | { sheet: ParchmentSheet; picture: SheetPicture }
  /** The map's italic, or null where it did not load: the names are then in the browser's serif. */
  | { font: ArrayBuffer | null };

/** What is on the picture: `land` the relief, the waters and the woods; `made` all of it. */
export type ParchmentStep = 'land' | 'made';
export type FromParchmentWorker =
  { step: ParchmentStep; bitmap: ImageBitmap; ms: number } | { error: string };
