/** Draws characters as portraits, on a stage of its own that no page shows (D-1707). */
import { playerOf } from '../../game/character/player';
import type { CharacterRecord } from '../../game/character/record';
import type { Painter } from '../first/portraits';
import { loadCharacterAssets } from './assets';
import { CreatorStage } from './creatorStage';

/** Twice as many pixels as it is shown with. */
const SIZE = { w: 384, h: 512 };

export async function portraitPainter(device?: GPUDevice): Promise<Painter> {
  const assets = await loadCharacterAssets();
  const stage = await CreatorStage.create(document.createElement('canvas'), device);
  return {
    paint: (c: CharacterRecord) => stage.portrait(assets, playerOf(c), SIZE.w, SIZE.h),
    done: () => stage.dispose(),
  };
}
