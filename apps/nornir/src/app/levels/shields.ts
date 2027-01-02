/**
 * The villages in which the realms begin, as the world's map marks them: each with its realm's shield
 * (D-1431's colors; round for the Norse, long for the Celtic, pointed for the English) and its name. They
 * show whether or not the levels do, for they say where one may begin.
 */
import type { Start } from '../../game/hero';

export type Shield = 'shield-round' | 'shield-oval' | 'shield-pointed';

/** What the map's `setGamePlaces` takes. */
export interface RealmPlace {
  at: readonly [number, number, number];
  name: string;
  shield: Shield;
  /** sRGB. */
  color: number;
  /** The settlement it is, whose own dot and name give way. */
  settlement: number;
}

const SHIELDS: Readonly<Record<Start['realm'], { shield: Shield; color: number }>> = {
  norse: { shield: 'shield-round', color: 0x2b5c9e },
  celtic: { shield: 'shield-oval', color: 0x2f7a3e },
  english: { shield: 'shield-pointed', color: 0xb0241c },
};

export const placesOf = (
  starts: readonly (Start & { readonly settlement: number })[],
): RealmPlace[] =>
  starts.map(({ realm, dir, village, settlement }) => ({
    at: [dir.x, dir.y, dir.z],
    name: village,
    ...SHIELDS[realm],
    settlement,
  }));
