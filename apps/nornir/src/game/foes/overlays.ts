/**
 * The kinds' overlays over the foes' base machine (WP-2.161): one entry per kind whose rules go
 * beyond it. A kind left out is the base machine as it is (the rövare, on every people's bodies).
 * An overlay is a `FoeOverlay` (`foes.ts`) in a file of its own, which imports only the types of
 * `foes.ts`: the roar, rage and spent of the bärsärk, the ulvhedin and the galtbärsärk
 * (`berserk.ts`), the huskarl's stag (`huskarl.ts`), the draug's day and night (`draug.ts`) and the
 * bjära's flight (`bjara.ts`).
 */
import { BERSERK } from './berserk';
import { BJARA } from './bjara';
import { DRAUG } from './draug';
import type { FoeOverlay } from './foes';
import { HUSKARL } from './huskarl';
import type { FoeKindId } from './kinds';

export const FOE_OVERLAYS: Partial<Record<FoeKindId, FoeOverlay>> = {
  barsark: BERSERK,
  ulvhedin: BERSERK,
  galtbarsark: BERSERK,
  huskarl: HUSKARL,
  draug: DRAUG,
  bjara: BJARA,
};
