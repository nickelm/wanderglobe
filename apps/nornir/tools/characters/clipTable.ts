/**
 * Which clip fills which role (P-051), with the moments a blow lands or something leaves the
 * hand. The library's moments are read from the motion: where the blade's end, or the fist, is
 * straight ahead and at its fastest. Those of the clips made in code are the keys they were made
 * with.
 *
 * What stands in for what is left to `CLIP_ROLES`: here only clips of a role's own.
 */
import type { ClipMapping, ClipRole, ClipTable } from '../../src/game/animation';
import { frenzyTable } from './authoredFoes';
import type { MadeClip } from './authoredPose';
import type { DenseClip } from './clipsLib';

const frame = (n: number): number => Math.round((n / 30) * 1000) / 1000;

/** A clip played backward: a weapon is put away as it was drawn. */
const back = (clip: string): ClipMapping => ({ clip, reverse: true });
/** Where the hand has the next arrow, and where that lies on the string (s): keys of the shots. */
const NEXT_ARROW = { pick: 1.18, nock: 1.62 } as const;
/** Where one who gets up from lying sits on the ground (s): the frame `Rest_Ground` was made of. */
const SITTING = frame(14);

const TABLE: Partial<Record<ClipRole, string | ClipMapping>> = {
  'locomotion.idle': 'Idle_Calm',
  'locomotion.idleShift': 'Idle_Calm_Shift',
  'locomotion.alert': 'Idle_Loop',
  'locomotion.walk.forward': 'Walk_Loop',
  'locomotion.walk.back': 'Walk_Back',
  'locomotion.walk.left': 'Walk_Left',
  'locomotion.walk.right': 'Walk_Right',
  'locomotion.walk.backLeft': 'Walk_BackLeft',
  'locomotion.walk.backRight': 'Walk_BackRight',
  'locomotion.brisk.forward': 'Walk_Brisk',
  'locomotion.brisk.left': 'Walk_BriskLeft',
  'locomotion.brisk.right': 'Walk_BriskRight',
  'locomotion.run.forward': 'Jog_Fwd_Loop',
  'locomotion.run.back': 'Run_Back',
  'locomotion.run.left': 'Run_Left',
  'locomotion.run.right': 'Run_Right',
  'locomotion.run.backLeft': 'Run_BackLeft',
  'locomotion.run.backRight': 'Run_BackRight',
  'locomotion.sprint.forward': 'Sprint_Loop',
  'locomotion.turnLeft': 'Turn_Left',
  'locomotion.turnRight': 'Turn_Right',
  'jump.start': 'Jump_Start',
  'jump.loop': 'Jump_Loop',
  'jump.land': 'Jump_Land',
  'swim.idle': 'Swim_Idle_Loop',
  'swim.forward': 'Swim_Fwd_Loop',
  slide: 'Slide_Loop',

  'ready.unarmed': 'Fists_Ready',
  'attack.unarmed.1': { clip: 'Punch_Jab', impact: frame(6) },
  'attack.unarmed.2': { clip: 'Punch_Cross', impact: frame(8) },
  'attack.unarmed.3': 'Fists_Hook',
  'block.unarmed': 'Fists_Block',

  'ready.oneHanded': 'Sword_Idle',
  'attack.oneHanded.1': 'Sword_Cut',
  'attack.oneHanded.2': 'Sword_Backhand',
  'attack.oneHanded.3': 'Sword_Chop',
  'block.oneHanded': 'Sword_Guard',
  'draw.oneHanded': 'Draw_Hip',
  'sheathe.oneHanded': back('Draw_Hip'),
  'ready.shield': 'Shield_Ready',
  'block.shield': 'Shield_Block',
  'ready.focus': 'Focus_Ready',
  'block.focus': 'Focus_Block',

  'ready.dual': 'Dual_Ready',
  'attack.dual.1': 'Dual_CutRight',
  'attack.dual.2': 'Dual_CutLeft',
  'attack.dual.3': 'Dual_CutBoth',
  'block.dual': 'Dual_Block',
  'draw.dual': 'Dual_Draw',
  'sheathe.dual': back('Dual_Draw'),

  'ready.twoHanded': 'TwoHanded_Ready',
  'attack.twoHanded.1': 'TwoHanded_Cut',
  'attack.twoHanded.2': 'TwoHanded_Sweep',
  'attack.twoHanded.3': 'TwoHanded_Chop',
  'block.twoHanded': 'TwoHanded_Block',
  'draw.twoHanded': 'Draw_Back',
  'sheathe.twoHanded': back('Draw_Back'),

  'ready.staff': 'Staff_Ready',
  'attack.staff.1': 'Staff_Swing',
  'attack.staff.2': 'Staff_Thrust',
  'attack.staff.3': 'Staff_Rise',
  'block.staff': 'Staff_Block',
  'draw.staff': 'Draw_Staff',
  'sheathe.staff': back('Draw_Staff'),

  'ready.bow': 'Bow_Ready',
  'attack.bow.1': { clip: 'Bow_Shot', ...NEXT_ARROW },
  'attack.bow.2': { clip: 'Bow_Snap', ...NEXT_ARROW },
  'attack.bow.3': { clip: 'Bow_High', ...NEXT_ARROW },
  'block.bow': 'Bow_Block',
  'draw.bow': 'Draw_Bow',
  'sheathe.bow': back('Draw_Bow'),

  'cast.start': 'Spell_Simple_Enter',
  'cast.loop': 'Spell_Simple_Idle_Loop',
  // The hand is out from the clip's start, and only jerks as the spell goes.
  'cast.release': { clip: 'Spell_Release', release: frame(1) },
  'cast.staff.start': 'Staff_Cast_Enter',
  'cast.staff.loop': 'Staff_Cast_Loop',
  'cast.staff.release': 'Staff_Cast_Release',
  'cast.blade.start': 'Sword_Cast_Enter',
  'cast.blade.loop': 'Sword_Cast_Loop',
  'cast.blade.release': 'Sword_Cast_Release',
  'cast.dual.start': 'Dual_Cast_Enter',
  'cast.dual.loop': 'Dual_Cast_Loop',
  'cast.dual.release': 'Dual_Cast_Release',
  'cast.bow.start': 'Bow_Cast_Enter',
  'cast.bow.loop': 'Bow_Cast_Loop',
  'cast.bow.release': 'Bow_Cast_Release',

  'hit.front': 'Hit_Chest',
  'hit.back': 'Hit_Back',
  'hit.left': 'Hit_Left',
  'hit.right': 'Hit_Right',
  stun: 'Stunned',
  death: 'Death01',
  revive: 'LayToIdle',

  'sit.down': 'Sitting_Enter',
  'sit.loop': 'Sitting_Idle_Loop',
  'sit.up': 'Sitting_Exit',
  // Getting up from the ground passes through sitting on it, and lying down is the way back.
  'ground.down': { clip: 'LayToIdle', from: SITTING, reverse: true },
  'ground.loop': 'Rest_Ground',
  'ground.up': { clip: 'LayToIdle', from: SITTING },
  'lying.down': back('LayToIdle'),
  'lying.loop': 'Rest_Lying',
  'lying.up': 'LayToIdle',
  // Down on a knee, picking until it is told to stop, and up again.
  'life.gather': { clip: 'Fixing_Kneeling', impact: 1.1, hold: [1.5, 3.7] },
  'life.loot': { clip: 'Farm_PlantSeed', impact: 1.3 },
  'life.open': { clip: 'Chest_Open', impact: 0.55 },
  'life.door': { clip: 'Interact', impact: 0.75 },
  'life.talk1': 'Idle_Talking_Loop',
  'life.talk2': 'Idle_FoldArms_Loop',

  'emote.wave': 'Wave',
  'emote.cheer': 'Cheer',
  'emote.bow': 'Bow_Emote',
  'emote.dance': 'Dance_Loop',
  'emote.point': 'Point',
  'emote.shrug': 'Shrug',
  'emote.no': 'No',
  'emote.laugh': 'Laugh',

  ...frenzyTable(),
};

/** The table for a set of clips, the made ones' moments filled in. */
export function clipTable(clips: readonly DenseClip[], table: ClipTable = TABLE): ClipTable {
  const out: ClipTable = {};
  for (const [role, entry] of Object.entries(table) as [ClipRole, string | ClipMapping][]) {
    const m: ClipMapping = typeof entry === 'string' ? { clip: entry } : { ...entry };
    const clip = clips.find((c) => c.name === m.clip) as Partial<MadeClip> | undefined;
    if (!clip) throw new Error(`clipTable: no clip "${m.clip}" for ${role}`);
    const { frames = 1 } = clip;
    for (const k of ['impact', 'release', 'second'] as const) {
      const made = clip[k];
      if (m[k] !== undefined || made === undefined) continue;
      const t = m.reverse ? (frames - 1) / 30 - made : made;
      m[k] = Math.round(t * 1000) / 1000;
    }
    if (clip.strikes) m.strikes = clip.strikes;
    out[role] = m;
  }
  return out;
}
