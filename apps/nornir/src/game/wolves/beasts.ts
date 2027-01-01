/**
 * The animals of the land beside the wolves (WP-3.22c, P-093): each has a wolf's body of rules
 * (`wolves.ts`) with numbers and a temper of its own. None howls and none is led. Health and blows are for
 * level 30, as the wolves' are, and another level has its share of them (`shareAt`).
 *
 * They are ordinary animals to farm, easier than a robber of their level, and none outruns a sprint
 * (D-1584). The bäckahäst is the one that is no animal: a gray horse by the water, as the lore has it,
 * that drowns whoever mounts it.
 */
import { WOLVES } from './numbers';
import type { WolfNumbers } from './numbers';

/** Whom it attacks unasked: anybody it sees, nobody, or anybody after dark. */
export type Temper = 'hostile' | 'neutral' | 'night';

export const BEAST_IDS = ['rav', 'hind', 'kronhjort', 'uroxe', 'backahast'] as const;
export type BeastId = (typeof BEAST_IDS)[number];

export interface Beast {
  /** Its name as a label, and its other forms as the foes' kinds have them. */
  name: string;
  plural: string;
  temper: Temper;
  /** Those of its group that are not struck run from who strikes one. */
  shy: boolean;
  numbers: WolfNumbers;
}

const DEG = Math.PI / 180;

interface Body {
  size: number;
  radius: number;
  height: number;
  health: number;
  bite: { interval: number; damage: [number, number]; windup: number; reach: number };
  chase: number;
  walk: number;
  step: number;
  wade: number;
}

const beast = (b: Body): WolfNumbers => ({
  ...WOLVES,
  size: b.size,
  health: b.health,
  radius: b.radius,
  height: b.height,
  bite: { ...b.bite, arc: 120 * DEG },
  pack: { min: 1, max: 6, home: 25, assist: 30 },
  howl: 0,
  speed: { ...WOLVES.speed, chase: b.chase, flee: b.chase - 1, roam: b.walk, sniff: b.walk },
  body: { ...WOLVES.body, step: b.step, stepDown: b.step * 1.2, wade: b.wade },
  // None of them runs hurt: a kill begun is a kill.
  flee: { ...WOLVES.flee, below: 0 },
  rest: { ...WOLVES.rest, sniffRadius: 25, pause: [4, 14] },
});

export const BEASTS: Readonly<Record<BeastId, Beast>> = {
  rav: {
    name: 'Räv',
    plural: 'rävar',
    temper: 'neutral',
    shy: false,
    numbers: beast({
      size: 0.64,
      radius: 0.28,
      height: 0.6,
      health: 300,
      bite: { interval: 1.9, damage: [15, 22], windup: 0.45, reach: 0.9 },
      chase: 10,
      walk: 1.1,
      step: 0.22,
      wade: 0.25,
    }),
  },
  hind: {
    name: 'Hind',
    plural: 'hindar',
    temper: 'neutral',
    shy: true,
    numbers: beast({
      size: 1,
      radius: 0.4,
      height: 1.5,
      health: 360,
      bite: { interval: 2.2, damage: [16, 24], windup: 0.4, reach: 1.1 },
      chase: 10,
      walk: 1.1,
      step: 0.35,
      wade: 0.6,
    }),
  },
  kronhjort: {
    name: 'Kronhjort',
    plural: 'kronhjortar',
    temper: 'neutral',
    shy: false,
    numbers: beast({
      size: 1.15,
      radius: 0.45,
      height: 1.8,
      health: 520,
      bite: { interval: 2.2, damage: [30, 42], windup: 0.45, reach: 1.3 },
      chase: 10,
      walk: 1.2,
      step: 0.4,
      wade: 0.7,
    }),
  },
  uroxe: {
    name: 'Uroxe',
    plural: 'uroxar',
    temper: 'neutral',
    shy: false,
    numbers: beast({
      size: 1.45,
      radius: 0.65,
      height: 1.7,
      health: 740,
      bite: { interval: 2.8, damage: [42, 58], windup: 0.6, reach: 1.5 },
      chase: 9.5,
      walk: 0.9,
      step: 0.4,
      wade: 0.7,
    }),
  },
  backahast: {
    name: 'Bäckahäst',
    plural: 'bäckahästar',
    temper: 'neutral',
    shy: false,
    numbers: beast({
      size: 1.35,
      radius: 0.5,
      height: 1.8,
      health: 940,
      bite: { interval: 2.2, damage: [48, 66], windup: 0.6, reach: 1.4 },
      chase: 11,
      walk: 1.2,
      step: 0.4,
      wade: 1,
    }),
  },
};

export const isBeast = (id: string): id is BeastId => Object.hasOwn(BEASTS, id);
