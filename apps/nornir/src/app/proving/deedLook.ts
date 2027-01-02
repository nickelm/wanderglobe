/**
 * How each thing one can do looks in a slot (P-084): its icon, the color of its kind, and whom it is for.
 * Colors by kind: blue for blows of magic and for wards, violet for what holds or weakens, green for
 * what heals or roots, gold for what strengthens, red for what burns or bleeds, plain for the rest.
 */
import { LINE_STYLES } from '../../game/classes';
import type { Deed } from '../../game/bars';
import type { SlotLook } from '../interface/slot';

const [E, F, S, N] = ['enemy', 'friend', 'self', 'none'] as const;
type Row = readonly [icon: SlotLook['icon'], tile: SlotLook['tile'], aim: SlotLook['aim']];

const LOOKS: Readonly<Record<string, Row>> = {
  'spell:shardStrike': ['shard', 'blue', E],
  'spell:shardBolt': ['spear', 'blue', E],
  'spell:heavyStrike': ['bolt', 'violet', E],
  'spell:greatBolt': ['spear', 'violet', E],
  'spell:slowingStrike': ['boot', 'blue', E],
  'spell:drain': ['drop', 'red', E],
  'spell:shardBurst': ['burst', 'blue', E],
  'spell:heavyBurst': ['burst', 'violet', E],
  'spell:slowingBurst': ['boot', 'violet', E],
  'spell:ringBurst': ['ring', 'red', E],
  'spell:stoneStrike': ['stone', 'gold', E],
  'spell:stoneBolt': ['stone', 'plain', E],
  'spell:blight': ['mushroom', 'red', E],
  'spell:blightCloud': ['cloud', 'red', E],
  'spell:weakness': ['weak', 'violet', E],
  'spell:clumsiness': ['hand', 'violet', E],
  'spell:sloth': ['hourglass', 'violet', E],
  'spell:shardArmor': ['armor', 'blue', S],
  'spell:ward': ['shield', 'blue', F],
  'spell:travel': ['chevrons', 'gold', F],
  'spell:burst': ['chevrons', 'plain', S],
  'spell:shot': ['bow', 'plain', E],
  'spell:closeShot': ['aim', 'gold', E],
  'spell:powerShot': ['bow', 'red', E],
  'spell:longShot': ['aim', 'blue', E],
  'spell:smallHeal': ['leaf', 'green', F],
  'spell:heal': ['plus', 'green', F],
  'spell:greatHeal': ['cross', 'green', F],
  'spell:groupHeal': ['crosses', 'green', F],
  'spell:spreadHeal': ['branch', 'green', F],
  'spell:instantHeal': ['quickHeart', 'green', F],
  'spell:instantGroupHeal': ['heart', 'green', F],
  'spell:renewal': ['sprig', 'green', F],
  'spell:groupRenewal': ['sprig', 'gold', F],
  'spell:giveHealth': ['gift', 'green', F],
  'spell:raise': ['rise', 'gold', F],
  'spell:sleep': ['moon', 'violet', E],
  'spell:sleepCrowd': ['spiral', 'violet', E],
  'spell:sleepRound': ['spiral', 'blue', E],
  'spell:root': ['roots', 'green', E],
  'spell:rootCrowd': ['roots', 'gold', E],
  'spell:stun': ['stunned', 'gold', E],
  'spell:stunCrowd': ['stunned', 'red', E],
  'spell:wake': ['eye', 'gold', F],
  'spell:disease': ['flask', 'red', E],
  'spell:diseaseCloud': ['cloud', 'violet', E],
  'spell:cure': ['flask', 'green', F],
  'spell:haste': ['quick', 'gold', F],
  'spell:groupHaste': ['horn', 'gold', F],
  'spell:hardArmor': ['armor', 'gold', F],
  'spell:lendStrength': ['up', 'gold', F],
  'spell:lendArmor': ['armor', 'green', F],
  'spell:lendConstitution': ['heart', 'gold', F],
  'spell:lendDexterity': ['hand', 'gold', F],
  'spell:lendMight': ['up', 'red', F],
  'spell:lendGrace': ['wind', 'gold', F],
  'spell:lendInsight': ['eye', 'blue', F],
  'spell:lendEdge': ['sword', 'gold', F],
  'spell:lendThorns': ['burst', 'green', F],
  'spell:ownMight': ['up', 'plain', S],
  'spell:ownEdge': ['sword', 'plain', S],
  'spell:thorns': ['burst', 'plain', S],
  'spell:keenEdge': ['sword', 'blue', S],
  'slot:plain': ['sword', 'plain', E],
  'slot:place': ['swap', 'gold', E],
  'slot:answer': ['shieldBlow', 'blue', E],
  'slot:follow': ['chain', 'red', E],
  'charm:curse': ['weak', 'violet', E],
  'charm:ward': ['shield', 'blue', S],
  'charm:travel': ['chevrons', 'gold', F],
  'care:guard': ['guard', 'blue', F],
  'care:protect': ['shield', 'gold', F],
  'care:intercept': ['swap', 'blue', F],
  'ability:strike': ['sword', 'red', E],
  'ability:hamstring': ['boot', 'red', E],
  'ability:secondWind': ['wind', 'green', S],
  quick: ['quick', 'blue', S],
  swap: ['bow', 'plain', N],
  buffs: ['gift', 'gold', F],
  rally: ['horn', 'gold', F],
  surge: ['chevrons', 'red', S],
  sprint: ['sprint', 'gold', S],
  free: ['brokenChain', 'gold', S],
  target: ['aim', 'plain', N],
  attack: ['swords', 'red', E],
  face: ['eye', 'plain', E],
  stick: ['chain', 'plain', E],
  follow: ['boot', 'plain', N],
  engage: ['eye', 'gold', E],
};

const LINES: Readonly<Record<string, SlotLook['icon']>> = {
  sword: 'sword',
  axe: 'axe',
  hammer: 'stone',
  spear: 'spear',
  twoWeapons: 'swap',
  shield: 'shieldBlow',
};
const KINDS: Readonly<Record<string, SlotLook['tile']>> = {
  stun: 'gold',
  snare: 'blue',
  bleed: 'red',
  slowSwing: 'violet',
};

const made = new Map<Deed, SlotLook>();

/** How it looks; the same object for the same thing. */
export function lookOf(deed: Deed): SlotLook {
  let look = made.get(deed);
  if (!look) {
    const [icon, tile, aim] = LOOKS[deed] ?? styleRow(deed.slice('style:'.length));
    made.set(deed, (look = { icon, tile, aim }));
  }
  return look;
}

/** A style by its line, in the color of what it leaves behind. */
function styleRow(id: string): Row {
  const line = id.split('.')[0];
  const does = LINE_STYLES[line as keyof typeof LINE_STYLES]?.find((s) => s.id === id)?.does;
  return [LINES[line] ?? 'sword', KINDS[does?.kind ?? ''] ?? 'plain', E];
}
