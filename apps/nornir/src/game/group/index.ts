/**
 * The group (WP-2.220, WP-2.221; P-070, P-072): who goes along with a leader and what each does,
 * headless. `lists.ts` has the plans as data, `script.ts` reads and writes them as text, `plans.ts` has
 * the ones that come with the game, and `company.ts` runs them.
 */
export { Company, GROUP, roleOf } from './company';
export { listFor } from './lists';
export type { Action, Aim, Condition, Plan, Role, RoleList, Rule } from './lists';
export { TANK_AND_ASSIST } from './plans';
export { AIM_WORDS, readScript, ruleText, SCRIPT, SCRIPT_WORDS } from './script';
export type { Read, ScriptError } from './script';
