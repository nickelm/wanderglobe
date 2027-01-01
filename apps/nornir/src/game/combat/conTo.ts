/** What color one fighter is to another (D-1581): the rules' table (`../rules/conOf.ts`) asked of two. */
import { PLAIN } from '../classes';
import { conOf } from '../rules';
import type { Con } from '../rules';
import type { Fighter } from './combat';

type Leveled = { readonly spec: Pick<Fighter['spec'], 'level'> };

const levelOf = ({ spec }: Leveled): number => spec.level ?? PLAIN.level;

/** The color of `foe` to `looker`. */
export const conTo = (looker: Leveled, foe: Leveled): Con => conOf(levelOf(looker), levelOf(foe));

/** Whether `foe` is so far under `looker` that it leaves it alone. */
export const isGray = (looker: Leveled, foe: Leveled): boolean => conTo(looker, foe) === 'gray';
