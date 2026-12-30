/** The plans that come with the game, written in the players' language (`script.ts`). */
import { readScript } from './script';

/**
 * The tank holds the foe, all strike its target, and the healer keeps the tank up (WP-2.220). Whoever can
 * keeps the foes nobody fights asleep or rooted meanwhile (WP-2.222).
 */
export const TANK_AND_ASSIST = readScript(`script Tank and assist

tank:
  fight a loose foe, the leader's target, the nearest foe
  when I am held: break free
  care for the weakest
  when in a fight and I am under 40%: second wind
  when in a fight and my target is after another: taunt
  when in a fight: use a style

damage:
  fight the main assist's target, the leader's target, the nearest foe
  when I am held: break free
  when in a fight and I am under 40%: second wind
  change weapon
  when at rest: ward myself
  when in a fight and my target is over 12 m away: charge
  when in a fight: quick cast
  when in a fight: sleep the crowd
  when in a fight: sleep a spare foe
  when in a fight: root a spare foe
  when in a fight and my target is over 60%: curse
  when in a fight: strike
  when in a fight: use a style
  when at rest and a friend has fallen: raise them

healer:
  when I am held: break free
  when a friend is under 30%: cast instant heal on them
  when 2 friends are under 40%: cast instant group heal
  when a friend is under 55%: cast great heal or heal or small heal on them
  when in a fight and a friend is asleep: cast wake on them
  when in a fight: sleep the crowd
  when in a fight: sleep a spare foe
  when in a fight: root a spare foe
  when a friend has fallen: raise them
  when 2 friends are under 75%: cast group heal
  when a friend is under 80%: cast heal or small heal on them
  when in a fight: haste for all
  when at rest and a friend is under 95%: cast small heal on them
  when at rest: strengthen all

shaman:
  fight the main assist's target, the leader's target
  when I am held: break free
  when a friend is under 50%: cast heal or small heal on them
  when a friend is diseased: cast cure on them
  when a friend is blighted: cast cure on them
  when in a fight: root a spare foe
  when a friend has fallen: raise them
  when 2 friends are under 75%: cast group renewal or group heal
  when a friend is under 85%: cast renewal on them
  when a friend is under 70%: cast heal or small heal on them
  when in a fight and my mana is over 40%: cast disease
  when 2 foes are near my target and my mana is over 40%: cast blight cloud
  when in a fight and my mana is over 40%: cast blight
  when in a fight and my mana is over 40%: strike
  when at rest and a friend is under 95%: cast small heal on them
  when at rest: strengthen all
`).plan;
