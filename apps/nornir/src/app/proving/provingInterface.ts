/** The game's interface on the proving ground (P-084): `GameInterface` with that ground's name and its map. */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { ProvingGround } from '../../game/proving';
import type { GameView, MapView } from '../interface/view';
import { GameInterface } from './gameInterface';
import type { Company, Here } from './gameInterface';
import type { Raised } from './playerInterface';
import type { ProvingFight } from './provingFight';
import { provingMap } from './provingMap';

/** Quests until there are some; the interface says that they are samples. */
const SAMPLE_QUESTS: GameView['quests'] = [
  { name: 'The Miller’s Debt', line: 'Drive the raiders off, 3 of 6' },
  { name: 'A Blade for Hedda', line: 'Search the barrow above Kessmoor' },
];

export class ProvingInterface extends GameInterface {
  private ground!: ProvingGround;
  private zone = '';
  private map: MapView | null = null;

  /** Opens it over the page, once the fight is there. */
  open(
    fight: ProvingFight,
    company: Company,
    zone: string,
    more: Pick<Raised, 'bag' | 'train' | 'script' | 'others' | 'keyLines'>,
  ): void {
    this.ground = fight.ground;
    this.zone = zone;
    this.over(fight, company, more);
  }

  protected here(): Here {
    const { ground } = this;
    const { x, y } = ground.local(this.me.feet);
    const { half } = ground.layout;
    this.map ??= provingMap(ground);
    return {
      zone: this.zone,
      place: '',
      marks: [],
      quests: SAMPLE_QUESTS,
      sample: true,
      sky: null,
      map: { ...this.map, x: (x + half) / (2 * half), y: (half - y) / (2 * half) },
    };
  }

  protected heading(forward: Readonly<Vec3d>): number {
    const { east, north } = this.ground;
    return Math.atan2(forward.dot(east), forward.dot(north));
  }
}
