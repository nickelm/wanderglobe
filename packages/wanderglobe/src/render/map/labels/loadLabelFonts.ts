/**
 * The map's label fonts loaded and set (WP-2.136): the three fonts fetched (`fetchLabelFonts`),
 * their atlas built (`buildFontAtlas`) and given to the map, as the app's shell did; the map
 * draws no names until they are in. Rejects when a font fails to load.
 */
import type { WorldMapScene } from '../mapScene';
import { buildFontAtlas } from './fontAtlas';
import { fetchLabelFonts } from './fonts';

export async function loadLabelFonts(map: WorldMapScene): Promise<void> {
  const fonts = await fetchLabelFonts();
  map.setLabelFonts(buildFontAtlas(fonts));
}
