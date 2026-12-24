/**
 * What the gallery's people do (P-051): a program is a list of beats, each a cue to a body and its
 * animator and the time or the state it waits for. Clips, states and their changes come from the
 * role table, the clip set and the state machine's own lists, so a new one shows up here by
 * itself; what a cue does not know yet is played as a plain clip, and `tests/gallery.test.ts`
 * tells which states have none. Headless.
 */
import {
  ACTION_TRANSITIONS,
  BASE_TRANSITIONS,
  CLIP_ROLES,
  EMOTES,
  FRENZY,
  HIT_SIDES,
  LIFE_ACTIONS,
  OFF_HANDS,
  POSTURES,
  WEAPON_CLASSES,
} from '../../../game/animation';
import type {
  ActionState,
  AnimClip,
  AnimOffHand,
  AnimWeaponClass,
  AttackVariant,
  BaseState,
  ClipRole,
  ClipSet,
  DriveEvent,
  Posture,
} from '../../../game/animation';
import type { Performer } from './performer';

export interface Beat {
  /** What is seen, in words. */
  label: string;
  begin?(p: Performer): void;
  /** Goes on once this holds; without it, after `seconds`. */
  until?(p: Performer): boolean;
  /** The longest it takes (s). */
  seconds: number;
  /** When the pictures of the contact sheets are taken, seconds into the beat. */
  pictures?: readonly number[];
}

export interface Program {
  beats: Beat[];
  /** The ground it is made for (`GROUNDS`), where the address names none. */
  ground: string;
  /** A weapon it needs, and whether that is in the hand from the start. */
  weapon?: AnimWeaponClass;
  drawn?: boolean;
  /** What must be in the other hand; left out, the row carries this and that. */
  offHand?: AnimOffHand;
  /** One behind the other and seen from the side, as a stride is best looked at. */
  file?: boolean;
  /** The clip played over the whole body in the place of `RAW_ROLE`'s. */
  raw?: string;
}

/** A clip without a role of its own is shown in the place of this one, which plays any clip whole. */
export const RAW_ROLE: ClipRole = 'emote.dance';

// ---- Cues ---------------------------------------------------------------------------------

const tell = (p: Performer, e: DriveEvent) => void p.puppet.drive.events.push(e);
const base = (p: Performer): string => p.puppet.animator.state.base;
const action = (p: Performer): string => p.puppet.animator.state.action;
const still = (p: Performer) => void (p.go.forward = p.go.right = p.go.turn = 0);
/** m/s forward of the facing for a body of any size. */
const walk = (p: Performer, speed: number) =>
  void (p.go.forward = speed * p.puppet.animator.locomotion.legScale);

/** Thrown up so fast (m/s), a body comes down hard; past `HIGH` it falls for a while. */
const HARD = 5.7;
const HIGH = 12;

/** How high a seat is, in statures. */
export const SEAT = 0.25;

/** Off its feet: on a seat behind it, on the ground, or on its back. */
function settle(p: Performer, posture: Posture): void {
  const { drive } = p.puppet;
  still(p);
  drive.posture = posture;
  drive.seat = posture === 'sit' ? SEAT * p.body.height : null;
  drive.sitting = true;
}

interface Cue {
  /** The state it must be reached from, where locomotion will not do. */
  through?: string;
  /** Asks for the state; `from` is the state the body is in. */
  begin(p: Performer, from: string): void;
  /** The longest it takes to come (s). */
  within?: number;
}

/** Ends whatever holds a body in a state of its own. */
function free(p: Performer, from: string): void {
  const { drive } = p.puppet;
  still(p);
  drive.sitting = drive.sliding = p.swims = false;
  if (from === 'stunned') tell(p, { type: 'stun', on: false });
  if (p.inTheAir) p.land(1);
}

/** How each base state is asked for. */
export const BASE_CUES: Readonly<Record<string, Cue>> = {
  locomotion: {
    begin(p, from) {
      // Who sits gets up by a state of its own, unless it walks off.
      if (from === 'sitDown' || from === 'sit') walk(p, 1.2);
      else free(p, from);
    },
    within: 3,
  },
  jump: {
    begin(p, from) {
      if (from !== 'air') free(p, from);
      p.leap(p.leapSpeed(), true);
    },
  },
  // Thrown up without a jump, as off a ledge.
  air: {
    begin(p, from) {
      if (from === 'stunned') tell(p, { type: 'stun', on: false });
      if (p.inTheAir) return;
      free(p, from);
      p.leap(HARD, false);
    },
    within: 1.5,
  },
  fall: {
    through: 'air',
    begin(p, from) {
      if (from === 'air' || from === 'jump') p.leap(HIGH, false);
    },
    within: 3,
  },
  land: {
    through: 'air',
    begin(p, from) {
      // A leap ends by itself; one that only began lands on something high.
      if (from === 'jump') p.land(HARD);
    },
    within: 3,
  },
  swim: {
    begin(p, from) {
      free(p, from);
      p.swims = true;
    },
  },
  slide: {
    begin(p, from) {
      free(p, from);
      p.puppet.drive.sliding = true;
      p.go.forward = 1.1;
    },
  },
  sitDown: {
    begin: (p) => settle(p, 'sit'),
  },
  sit: { through: 'sitDown', begin() {}, within: 3 },
  sitUp: {
    through: 'sit',
    begin(p) {
      p.puppet.drive.sitting = false;
    },
  },
  stunned: { begin: (p) => tell(p, { type: 'stun', on: true }) },
  dead: { begin: (p) => tell(p, { type: 'death' }) },
  rise: { through: 'dead', begin: (p) => tell(p, { type: 'revive' }) },
};

/** How each action is asked for; the feet stand meanwhile. */
export const ACTION_CUES: Readonly<Record<string, Cue>> = {
  none: {
    begin(p, from) {
      tell(p, { type: 'interrupt' });
      if (from === 'block') tell(p, { type: 'block', on: false });
      if (from === 'life') tell(p, { type: 'life', action: 'gather', on: false });
    },
    within: 4,
  },
  attack: {
    begin(p, from) {
      // A blow finds the weapon in the hand, as the rules have it (`CombatDrive`).
      if (from === 'sheathe') p.puppet.drive.drawn = true;
      tell(p, { type: 'attack', windup: 0.5 });
    },
  },
  castStart: { begin: (p) => tell(p, { type: 'castStart' }) },
  castLoop: { through: 'castStart', begin() {}, within: 3 },
  castRelease: { begin: (p) => tell(p, { type: 'castRelease' }) },
  block: { begin: (p) => tell(p, { type: 'block', on: true }) },
  draw: {
    begin(p) {
      p.puppet.drive.drawn = true;
      tell(p, { type: 'draw' });
    },
  },
  sheathe: {
    begin(p) {
      p.puppet.drive.drawn = false;
      tell(p, { type: 'sheathe' });
    },
  },
  life: {
    begin: (p, from) =>
      tell(p, { type: 'life', action: from === 'life' ? 'talk1' : 'gather', on: true }),
  },
  emote: {
    begin: (p, from) => tell(p, { type: 'emote', emote: from === 'emote' ? 'cheer' : 'wave' }),
  },
  frenzy: {
    begin: (p, from) => tell(p, { type: 'frenzy', phase: from === 'frenzy' ? 'roar' : 'bite' }),
  },
};

// ---- Changes of state ---------------------------------------------------------------------

export interface Change {
  layer: 'base' | 'action';
  from: string;
  to: string;
}

/** Every change the state machine allows, from its own lists. */
export function allChanges(): Change[] {
  const list = (layer: Change['layer'], from: Readonly<Record<string, readonly string[]>>) =>
    Object.entries(from).flatMap(([a, to]) => to.map((b) => ({ layer, from: a, to: b })));
  return [...list('base', BASE_TRANSITIONS), ...list('action', ACTION_TRANSITIONS)];
}

/**
 * Changes the state machine's lists allow and its rules never make in one step, with why. A test
 * holds this to what the animator does.
 */
export const NEVER_DIRECT: Readonly<Record<string, string>> = {
  'jump>fall': 'by way of the air',
  'land>sitDown': 'by way of standing',
  'block>block': 'a block that is up stays up',
};

const cuesOf = (layer: Change['layer']) => (layer === 'base' ? BASE_CUES : ACTION_CUES);
const stateOf = (layer: Change['layer']) => (layer === 'base' ? base : action);

/** The beats that bring a body from standing into a state. */
function into(layer: Change['layer'], state: string): Beat[] {
  const cue = cuesOf(layer)[state];
  const at = stateOf(layer);
  const start = layer === 'base' ? 'locomotion' : 'none';
  if (!cue || state === start) return [];
  return [
    ...(cue.through ? into(layer, cue.through) : []),
    {
      label: state,
      begin: (p) => cue.begin(p, at(p)),
      until: (p) => at(p) === state,
      seconds: cue.within ?? 0.6,
    },
  ];
}

/** How long a state is held before it is left, so that it can be recognized (s). */
const HELD: Readonly<Record<string, number>> = {
  jump: 0.12,
  air: 0.12,
  land: 0.15,
  sitDown: 0.5,
  sitUp: 0.4,
  castStart: 0.25,
  castRelease: 0.2,
  attack: 0.3,
  draw: 0.4,
  sheathe: 0.4,
  rise: 0.6,
  dead: 1.6,
  fall: 0.4,
};

/** What a body must have been through for a change to come at once. */
const FIRST: Readonly<Record<string, string>> = {
  // It was off the ground before the stun, so it is off the ground after it.
  'stunned>air': 'air',
};

/** Goes from one state into another. */
export function changeProgram(c: Change): Program {
  const cue = cuesOf(c.layer)[c.to];
  const at = stateOf(c.layer);
  const name = `${c.from}>${c.to}`;
  const wet = c.from === 'swim' || c.to === 'swim';
  const first = FIRST[name];
  const held = HELD[c.from] ?? 0.5;
  return {
    ground: wet ? 'pool' : c.from === 'slide' || c.to === 'slide' ? 'down' : 'rolling',
    // The weapon's own changes need one, on the side it starts from.
    ...(c.layer === 'action'
      ? { weapon: 'oneHanded' as const, drawn: c.from !== 'draw' && c.to !== 'draw' }
      : {}),
    beats: [
      { label: 'standing', begin: still, seconds: 0.4 },
      ...(first ? into(c.layer, first) : []),
      ...into(c.layer, c.from),
      {
        label: c.from,
        // Out of a fall near the ground, and out of a landing before it is over.
        until: (p) => at(p) !== c.from || (c.from === 'fall' && p.height < 1),
        seconds: held,
        pictures: [Math.min(0.1, held / 2)],
      },
      {
        label: `${c.from}, and then ${c.to}`,
        begin: (p) => cue?.begin(p, at(p)),
        until: (p) => at(p) !== c.from || c.from === c.to,
        seconds: cue?.within ?? 3,
      },
      { label: `${c.from} to ${c.to}`, seconds: 1.1, pictures: [0.05, 0.15, 0.45] },
      ...rest(),
    ],
  };
}

/** Enters a state and stays in it. */
export function stateProgram(state: string): Program | null {
  const layer = state in BASE_TRANSITIONS ? 'base' : state in ACTION_TRANSITIONS ? 'action' : null;
  if (!layer) return null;
  const wet = state === 'swim';
  return {
    ground: wet ? 'deep' : state === 'slide' ? 'down' : 'rolling',
    ...(layer === 'action' ? { weapon: 'oneHanded' as const, drawn: state !== 'draw' } : {}),
    beats: [
      { label: 'standing', begin: still, seconds: 0.4 },
      ...into(layer, state),
      { label: state, seconds: 2.5, pictures: [0.1, 0.5, 1.2] },
      ...rest(),
    ],
  };
}

/** Back to standing at the starting line, whatever went before. */
export function rest(): Beat[] {
  return [
    {
      label: 'at rest',
      begin(p) {
        const from = base(p);
        free(p, from);
        if (from === 'dead') tell(p, { type: 'revive' });
        tell(p, { type: 'interrupt' });
        tell(p, { type: 'block', on: false });
        const { actionClip } = p.puppet.animator.state;
        // What goes on by itself ends with a step.
        if (actionClip !== null && (action(p) === 'emote' || action(p) === 'life')) walk(p, 0.8);
      },
      until: (p) => action(p) === 'none' && base(p) === 'locomotion',
      seconds: 4,
    },
    { label: 'at rest', begin: (p) => p.back(), seconds: 0.3 },
  ];
}

// ---- Roles and clips ----------------------------------------------------------------------

const thirds = (d: number): number[] => [0.15 * d, 0.5 * d, 0.85 * d];
const later = (s: number, times: readonly number[]) => times.map((t) => t + s);
const TOWARD = {
  front: [0, 1],
  back: [0, -1],
  left: [1, 0],
  right: [-1, 0],
} as const satisfies Record<(typeof HIT_SIDES)[number], readonly [number, number]>;

/** The beats that play a role as the game would, or null for a role that has no cue here. */
function roleBeats(role: ClipRole, clip: AnimClip): (Partial<Program> & { beats: Beat[] }) | null {
  const [kind, a, b] = role.split('.');
  const d = clip.duration;
  const one = (begin: Beat['begin'], more: Partial<Beat> = {}): Beat => ({
    label: role,
    begin,
    seconds: Math.max(d, 0.6),
    pictures: thirds(d),
    ...more,
  });
  const fights = (p: Performer) => void (p.puppet.drive.stance = 'combat');
  const posture = POSTURES.find((x) => x === kind);
  if (posture) {
    const down: Beat = {
      label: `${kind}.down`,
      begin: (p) => settle(p, posture),
      until: (p) => base(p) === 'sit',
      seconds: 5,
    };
    if (a === 'down') return { beats: [{ ...down, pictures: thirds(d) }] };
    if (a === 'loop') return { beats: [down, one(undefined)] };
    return {
      beats: [
        down,
        { label: `${kind}.loop`, seconds: 0.5 },
        one((p) => void (p.puppet.drive.sitting = false)),
      ],
    };
  }
  switch (kind) {
    case 'locomotion': {
      if (a === 'idle') return { beats: [one(still, { seconds: Math.max(3, d) })] };
      if (a === 'turnLeft' || a === 'turnRight')
        return {
          beats: [
            one((p) => void (p.go.turn = a === 'turnLeft' ? -1.6 : 1.6), {
              seconds: 3.9,
              pictures: [0.6, 1.5, 2.4],
            }),
          ],
        };
      const { x, z } = clip.speed;
      return {
        file: true,
        beats: [
          one(
            (p) => {
              const k = p.puppet.animator.locomotion.legScale;
              p.go.forward = z * k;
              p.go.right = -x * k;
            },
            { seconds: Math.max(4, 1.2 + d), pictures: later(1.2, thirds(d)) },
          ),
        ],
      };
    }
    case 'jump':
    case 'fall': {
      const falls = kind === 'fall';
      const lands = a === 'land';
      return {
        file: true,
        beats: [
          one((p) => (falls ? p.leap(HIGH, false) : p.leap(p.leapSpeed(), true)), {
            // Down after about 1.1 s, and 2.45 s from the fall's height.
            seconds: falls ? 3.2 : 2.4,
            pictures: falls ? [2.1, 2.25, 2.4] : lands ? [1.14, 1.3, 1.6] : [0.06, 0.3, 0.8],
          }),
        ],
      };
    }
    case 'swim':
      return {
        ground: 'deep',
        file: true,
        beats: [
          one(
            (p) => {
              p.swims = true;
              p.go.forward = a === 'forward' ? 1.6 : 0;
            },
            { seconds: Math.max(4, 1.4 + d), pictures: later(1.4, thirds(d)) },
          ),
        ],
      };
    case 'slide':
      return {
        ground: 'down',
        file: true,
        beats: [
          one(
            (p) => {
              p.puppet.drive.sliding = true;
              p.go.forward = 2.4;
            },
            { seconds: 1.7, pictures: [0.35, 0.8, 1.4] },
          ),
        ],
      };
    case 'ready':
      return { drawn: true, beats: [one(fights, { seconds: Math.max(2, d) })] };
    case 'attack': {
      const at = clip.markers.impact ?? clip.markers.release ?? 0.4 * d;
      const variant = Number(b) as AttackVariant;
      return {
        drawn: true,
        beats: [
          { label: 'ready', begin: fights, seconds: 0.4 },
          one((p) => tell(p, { type: 'attack', windup: at, variant }), {
            pictures: [0.5 * at, at, at + 0.4 * (d - at)],
          }),
        ],
      };
    }
    case 'block':
      return {
        drawn: true,
        beats: [
          { label: 'ready', begin: fights, seconds: 0.4 },
          one((p) => tell(p, { type: 'block', on: true }), {
            seconds: 1.6,
            pictures: [0.08, 0.3, 1],
          }),
          { label: 'lowered', begin: (p) => tell(p, { type: 'block', on: false }), seconds: 0.4 },
        ],
      };
    case 'draw':
    case 'sheathe':
      return {
        drawn: kind === 'sheathe',
        beats: [
          { label: 'standing', begin: still, seconds: 0.3 },
          one((p) => ACTION_CUES[kind].begin(p, 'none')),
        ],
      };
    case 'cast': {
      const phase = b ?? a;
      const start: Beat = {
        label: role.replace(phase, 'start'),
        begin: (p) => tell(p, { type: 'castStart' }),
        until: (p) => action(p) === 'castLoop',
        seconds: 2,
      };
      const release = one((p) => tell(p, { type: 'castRelease' }));
      return {
        drawn: b !== undefined,
        beats: [
          { label: 'ready', begin: fights, seconds: 0.3 },
          phase === 'start' ? { ...start, pictures: thirds(d) } : start,
          phase === 'loop'
            ? { label: role, seconds: d, pictures: thirds(d) }
            : { label: 'held', seconds: 0.5 },
          phase === 'release' ? release : { ...release, label: 'released', pictures: [] },
        ],
      };
    }
    case 'hit': {
      const [x, z] = TOWARD[a as keyof typeof TOWARD] ?? TOWARD.front;
      return {
        beats: [
          one((p) => tell(p, { type: 'hit', x, z, severity: 1 }), {
            seconds: Math.max(1, d),
            pictures: [0.05, 0.13, 0.3],
          }),
        ],
      };
    }
    case 'stun':
      return {
        beats: [
          one((p) => tell(p, { type: 'stun', on: true })),
          { label: 'over', begin: (p) => tell(p, { type: 'stun', on: false }), seconds: 0.4 },
        ],
      };
    case 'death':
      return { beats: [one((p) => tell(p, { type: 'death' }), { seconds: d + 0.8 })] };
    case 'revive':
      return {
        beats: [
          { label: 'death', begin: (p) => tell(p, { type: 'death' }), seconds: 2.6 },
          one((p) => tell(p, { type: 'revive' })),
        ],
      };
    case 'life': {
      const act = LIFE_ACTIONS.find((x) => x === a);
      if (!act) return null;
      return { beats: [one((p) => tell(p, { type: 'life', action: act, on: true }))] };
    }
    case 'emote': {
      const emote = EMOTES.find((x) => x === a);
      if (!emote) return null;
      return { beats: [one((p) => tell(p, { type: 'emote', emote }))] };
    }
    case 'frenzy': {
      const phase = FRENZY.find((x) => x === a);
      if (!phase) return null;
      const does = one((p) => tell(p, { type: 'frenzy', phase }));
      return {
        drawn: true,
        beats: [
          { label: 'ready', begin: fights, seconds: 0.4 },
          ...(phase === 'roar'
            ? [does]
            : [
                { ...does, seconds: 2, pictures: [0.15, 0.6, 1.2] },
                {
                  label: 'torn away',
                  begin: (p: Performer) => tell(p, { type: 'frenzy', phase: 'end' }),
                  seconds: 0.8,
                },
              ]),
        ],
      };
    }
    default:
      return null;
  }
}

/** Plays a clip whole on a standing body, once through or round and round. */
function rawProgram(clip: AnimClip): Program {
  const beat: Beat = {
    label: clip.name,
    begin: (p) => tell(p, { type: 'emote', emote: 'dance' }),
    seconds: Math.max(0.6, clip.loop ? Math.max(clip.duration, 2.5) : clip.duration),
    pictures: thirds(clip.duration),
  };
  return { ground: 'rolling', raw: clip.name, beats: [beat, ...rest()] };
}

/** The weapon class a role belongs to; to bow is no archery, and two hands cast with the blade. */
const classOf = (role: ClipRole): AnimWeaponClass | undefined => {
  if (role.startsWith('emote') || role.startsWith('frenzy')) return undefined;
  if (role.startsWith('cast.blade')) return 'twoHanded';
  return WEAPON_CLASSES.find((c) => role.split('.')[1] === c);
};
/** The off hand's own set, a shield's or a focus's. */
const besideOf = (role: ClipRole): AnimOffHand | undefined =>
  role.startsWith('frenzy') ? 'shield' : OFF_HANDS.find((o) => role.split('.')[1] === o);

/** A role as the game plays it. */
export function roleProgram(role: ClipRole, clips: ClipSet): Program | null {
  const clip = clips.get(role);
  if (!clip) return null;
  const played = roleBeats(role, clip);
  if (!played) return rawProgram(clip);
  const offHand = besideOf(role);
  const weapon = offHand ? 'oneHanded' : classOf(role);
  return {
    ground: 'rolling',
    // A class's own stance and guard are those without a shield.
    ...(weapon ? { weapon, offHand: offHand ?? 'none' } : {}),
    ...played,
    beats: [...played.beats, ...rest()],
  };
}

/** The roles a library clip fills by itself, in the table's order. */
export const rolesOf = (clip: string, clips: ClipSet): ClipRole[] => {
  const lent = new Set(clips.report.fallenBack.map((f) => f.role));
  return CLIP_ROLES.map((s) => s.role).filter((r) => !lent.has(r) && clips.get(r)?.name === clip);
};

/** A library's clip by its name or the start of it, `Walk` for `Walk_Loop`. */
export function findClip(name: string, names: readonly string[]): string | null {
  const low = name.toLowerCase();
  return (
    names.find((n) => n.toLowerCase() === low) ??
    names.find((n) => n.toLowerCase() === `${low}_loop`) ??
    names.find((n) => n.toLowerCase().startsWith(low)) ??
    null
  );
}

/** A library's clip in its first role, or by itself where it has none. */
export function clipProgram(clip: AnimClip, clips: ClipSet): Program {
  const [role] = rolesOf(clip.name, clips);
  return (role && roleProgram(role, clips)) || rawProgram(clip);
}

// ---- Longer programs ----------------------------------------------------------------------

/** The roles of a weapon class's fight, in the order they are shown. */
export function fightRoles(weapon: AnimWeaponClass): ClipRole[] {
  const roles = CLIP_ROLES.map((s) => s.role);
  const own = roles.filter((r) => classOf(r) === weapon);
  // A spell of the hands, but where the class has casts of its own.
  const casts = own.some((r) => r.startsWith('cast'))
    ? []
    : roles.filter((r) => r.startsWith('cast') && !classOf(r));
  const all = roles.filter((r) => /^(hit|stun|death|revive)/.test(r));
  const first = own.filter((r) => r.startsWith('draw'));
  const last = own.filter((r) => r.startsWith('sheathe'));
  const between = own.filter((r) => !first.includes(r) && !last.includes(r));
  return [...first, ...between, ...casts, ...all, ...last];
}

/** The whole set of a weapon class: drawn, every attack, block, casts, blows taken, put away. */
export function fightProgram(weapon: AnimWeaponClass, clips: ClipSet): Program {
  const beats: Beat[] = [];
  for (const role of fightRoles(weapon)) {
    const clip = clips.get(role);
    const played = clip && roleBeats(role, clip);
    // The release holds the whole cast, and the way up the fall before it.
    if (!played || /^cast.*(start|loop)$|^death$/.test(role)) continue;
    // One picture each, of the middle one: a blow at its impact.
    for (const b of played.beats)
      beats.push({
        ...b,
        pictures:
          b.label === 'held'
            ? [0.3]
            : b.label === 'death'
              ? [1.1]
              : b.pictures?.length
                ? [b.pictures[1]]
                : [],
      });
    beats.push({ label: 'ready', begin: still, seconds: 0.35 });
  }
  return { ground: 'rolling', weapon, drawn: false, beats: [...beats, ...rest()] };
}

/** An outfit in the poses that try it: from both sides, at a run, striking, sitting, reaching. */
export function wearProgram(clips: ClipSet): Program {
  const strike = clips.get('attack.twoHanded.3') ?? clips.get('attack.unarmed.1')!;
  const at = strike.markers.impact ?? 0.4 * strike.duration;
  return {
    ground: 'rolling',
    beats: [
      { label: 'standing', begin: still, seconds: 1.2, pictures: [0.8] },
      { label: 'turned away', begin: turned(Math.PI), seconds: 1.2, pictures: [0.8] },
      {
        label: 'running',
        begin: (p) => (turned(0)(p), abreast(p, 5.5)),
        seconds: 1.8,
        pictures: [1.3],
      },
      { label: 'back', begin: (p) => p.back(), seconds: 0.4 },
      {
        label: 'striking',
        begin: (p) => tell(p, { type: 'attack', windup: at, variant: 3 }),
        seconds: 1.4,
        pictures: [0.6 * at],
      },
      {
        label: 'sitting',
        begin: (p) => settle(p, 'sit'),
        seconds: 2.4,
        pictures: [2.2],
      },
      { label: 'up', begin: (p) => void (p.puppet.drive.sitting = false), seconds: 1.4 },
      {
        label: 'waving',
        begin: (p) => tell(p, { type: 'emote', emote: 'wave' }),
        seconds: 1.8,
        pictures: [0.9],
      },
      ...rest(),
    ],
  };
}
/** The same speed for all, whatever their legs, so that the row stays one. */
const abreast = (p: Performer, speed: number) => void (p.go.forward = speed);
const turned = (by: number) => (p: Performer) => void (p.heading = p.facing + by);

/** A people's bodies: from the front, the side and behind, then walking. */
export function peopleProgram(): Program {
  return {
    ground: 'rolling',
    beats: [
      { label: 'front', begin: still, seconds: 1.4, pictures: [0.9] },
      { label: 'side', begin: turned(Math.PI / 2), seconds: 1.4, pictures: [0.9] },
      { label: 'back', begin: turned(Math.PI), seconds: 1.4, pictures: [0.9] },
      {
        label: 'walking',
        begin: (p) => (turned(0)(p), abreast(p, 1.3)),
        seconds: 3,
        pictures: [1.4],
      },
      ...rest(),
    ],
  };
}

// ---- Playing ------------------------------------------------------------------------------

/** Takes one body through a program, over and over. */
export class Player {
  /** The beat it is in, and how long (s). */
  index = 0;
  time = 0;
  /** Rounds finished. */
  rounds = 0;
  private begun = false;

  constructor(
    readonly program: Program,
    readonly performer: Performer,
  ) {}

  get beat(): Beat {
    return this.program.beats[this.index];
  }

  /** The cue for the step that comes, before the body moves. */
  step(dt: number): void {
    const { beats } = this.program;
    const b = beats[this.index];
    if (
      this.begun &&
      (this.time >= b.seconds - 1e-9 || (this.time > 0 && b.until?.(this.performer)))
    ) {
      this.index = (this.index + 1) % beats.length;
      if (this.index === 0) this.rounds++;
      this.time = 0;
      this.begun = false;
    }
    if (!this.begun) {
      this.begun = true;
      beats[this.index].begin?.(this.performer);
    }
    this.time += dt;
  }
}

export type { ActionState, BaseState };
