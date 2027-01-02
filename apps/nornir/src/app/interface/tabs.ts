/** The eight tabs of the main window (P-084), in the bank and in the window alike. */
import type { TabAction } from '../input/actions';
import type { IconId } from './icons';

export const TABS: Readonly<Record<TabAction, readonly [name: string, icon: IconId]>> = {
  tabCharacter: ['Character', 'person'],
  tabInventory: ['Inventory', 'bag'],
  tabAbilities: ['Abilities', 'star'],
  tabStyles: ['Styles', 'sword'],
  tabMagic: ['Magic', 'book'],
  tabSpecialization: ['Specialization', 'branch'],
  tabGroup: ['Group', 'people'],
  tabGame: ['Game', 'gear'],
};
