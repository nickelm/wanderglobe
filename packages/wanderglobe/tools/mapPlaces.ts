/** `PLACES=Freksholm:shield-round:2f62b5,…` of the map's tools: settlements marked as a game marks them. */
import type { PlaceShield } from '../src/render/map/overlays/mapOverlayModel';
import type { GamePlace } from '../src/render/map/overlays/placeMarks';
import type { SettlementList } from '../src/world/graph/graph';

export const placesFromEnv = (s: SettlementList): GamePlace[] =>
  (process.env.PLACES ?? '')
    .split(',')
    .filter(Boolean)
    .map((t) => {
      const [name, shield, color] = t.split(':') as [string, PlaceShield, string];
      const settlement = s.names.indexOf(name);
      if (settlement < 0) throw new Error(`PLACES: no settlement is called ${name}`);
      const [x, y, z] = s.points.subarray(3 * settlement, 3 * settlement + 3);
      return { at: [x!, y!, z!], name, shield, color: parseInt(color, 16), settlement };
    });
