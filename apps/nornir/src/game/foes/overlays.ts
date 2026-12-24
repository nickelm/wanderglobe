/**
 * The kinds' overlays over the foes' base machine (WP-2.161): one entry per kind whose rules go
 * beyond it. A kind left out is the base machine as it is (the rövare, on both its peoples'
 * bodies). An overlay is a `FoeOverlay` (`foes.ts`) in a file of its own, which imports only the
 * types of `foes.ts`: the bärsärk's bite, rage and spent (`berserk.ts`), the draug's day and
 * night (`draug.ts`) and the bjära's flight (`bjara.ts`).
 */
import { BERSERK } from './berserk';
import { BJARA } from './bjara';
import { DRAUG } from './draug';
import type { FoeOverlay } from './foes';
import type { FoeKindId } from './kinds';

export const FOE_OVERLAYS: Partial<Record<FoeKindId, FoeOverlay>> = {
  barsark: BERSERK,
  draug: DRAUG,
  bjara: BJARA,
};
