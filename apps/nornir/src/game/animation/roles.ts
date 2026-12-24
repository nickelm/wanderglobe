/**
 * What the character needs clips for (P-051, section 5): a role names a use, one table maps
 * roles to a library's clips, and a role without its own clip falls back along its list. What is
 * missing or borrowed is reported, so it shows in a check rather than in play.
 */
import { DIRECTIONS, GAITS } from './blendspace';
import type { Direction, Gait, LocomotionClips } from './blendspace';
import { partOf, restClip } from './clip';
import type { AnimClip, GroundVelocity, Striking } from './clip';
import { createProportions } from './pose';
import type { Proportions } from './pose';
import type { Rig } from './rig';

export const WEAPON_CLASSES = ['unarmed', 'oneHanded', 'twoHanded', 'bow', 'staff'] as const;
/** How a weapon is held, as far as the clips care. */
export type AnimWeaponClass = (typeof WEAPON_CLASSES)[number];

/**
 * What the left hand has beside a one-handed weapon: a shield on the arm, a tome or an orb, or a
 * second weapon (`dual`), which has blows of its own.
 */
export const OFF_HANDS = ['none', 'shield', 'focus', 'dual'] as const;
export type AnimOffHand = (typeof OFF_HANDS)[number];

/** Whose blows and whose drawing: a weapon class's, or those of one in each hand. */
export type AnimSet = AnimWeaponClass | 'dual';
export const ANIM_SETS: readonly AnimSet[] = [...WEAPON_CLASSES, 'dual'];

/** The set that what is in the hands fights by. */
export const setOf = (weapon: AnimWeaponClass, offHand: AnimOffHand): AnimSet =>
  weapon === 'oneHanded' && offHand === 'dual' ? 'dual' : weapon;

export const EMOTES = ['wave', 'cheer', 'bow', 'dance', 'point', 'shrug', 'no', 'laugh'] as const;
export type Emote = (typeof EMOTES)[number];

/** What a character does with its hands and body outside a fight; `open` a chest's lid. */
export const LIFE_ACTIONS = ['gather', 'loot', 'open', 'door', 'talk1', 'talk2'] as const;
export type LifeAction = (typeof LIFE_ACTIONS)[number];

/** How a character takes its rest: `sit` on a seat, on the ground, or laid down on its back. */
export const POSTURES = ['sit', 'ground', 'lying'] as const;
export type Posture = (typeof POSTURES)[number];

/** A bärsärk's frenzy: the roar that tells its rage ahead, and its weapons brandished at the end of it. */
export const FRENZY = ['roar'] as const;
export type Frenzy = (typeof FRENZY)[number];

export const HIT_SIDES = ['front', 'back', 'left', 'right'] as const;
/** Where a blow came from. */
export type HitSide = (typeof HIT_SIDES)[number];

export type AttackVariant = 1 | 2 | 3;
export type CastPhase = 'start' | 'loop' | 'release';
/** What casts another way than with the empty left hand. */
export type CastHold = 'staff' | 'blade' | 'bow' | 'dual';

export type ClipRole =
  | 'locomotion.idle'
  | 'locomotion.idleShift'
  | 'locomotion.alert'
  | `locomotion.${Gait}.${Direction}`
  | 'locomotion.turnLeft'
  | 'locomotion.turnRight'
  | 'jump.start'
  | 'jump.loop'
  | 'jump.land'
  | 'fall'
  | 'swim.idle'
  | 'swim.forward'
  | 'slide'
  | `${'ready' | 'block' | 'draw' | 'sheathe'}.${AnimSet}`
  | `${'ready' | 'block'}.${Exclude<AnimOffHand, 'none'>}`
  | `attack.${AnimSet}.${AttackVariant}`
  | `cast.${CastPhase}`
  | `cast.${CastHold}.${CastPhase}`
  | `hit.${HitSide}`
  | 'stun'
  | 'death'
  | 'revive'
  | `${Posture}.${'down' | 'loop' | 'up'}`
  | `life.${LifeAction}`
  | `emote.${Emote}`
  | `frenzy.${Frenzy}`;

export interface RoleSpec {
  readonly role: ClipRole;
  readonly loop: boolean;
  /** The roles that stand in, best first, each with its own list after it. */
  readonly fallbacks: readonly ClipRole[];
  /** Whether the animator does without when nothing stands in. */
  readonly optional: boolean;
}

const spec = (
  role: ClipRole,
  loop: boolean,
  fallbacks: readonly ClipRole[] = [],
  optional = false,
): RoleSpec => ({ role, loop, fallbacks, optional });

const idle: ClipRole = 'locomotion.idle';

/** Every role. The blend space fills the gaits' missing directions itself, so those are optional. */
export const CLIP_ROLES: readonly RoleSpec[] = [
  spec(idle, true),
  // Standing at ease the body goes over to this one now and then: the same feet, another leg.
  spec('locomotion.idleShift', true, [], true),
  // In a fight, for a class whose stance is not there.
  spec('locomotion.alert', true, [idle]),
  ...GAITS.flatMap((g) =>
    DIRECTIONS.map((d) =>
      spec(`locomotion.${g}.${d}`, true, [], d !== 'forward' || g === 'brisk' || g === 'sprint'),
    ),
  ),
  spec('locomotion.turnLeft', true, [], true),
  spec('locomotion.turnRight', true, [], true),
  spec('jump.start', false, ['jump.loop']),
  spec('jump.loop', true, ['fall', idle]),
  spec('jump.land', false, [], true),
  spec('fall', true, ['jump.loop']),
  spec('swim.idle', true, ['swim.forward', idle]),
  spec('swim.forward', true, ['swim.idle']),
  // Without a clip a slide is stood out.
  spec('slide', true, [], true),
  ...WEAPON_CLASSES.flatMap((w): RoleSpec[] => {
    // A staff is held like a two-handed weapon, and that like a one-handed one.
    const like: AnimWeaponClass[] =
      w === 'staff' ? ['twoHanded', 'oneHanded'] : w === 'twoHanded' ? ['oneHanded'] : [];
    const other = <R extends string>(r: R) => like.map((l) => `${r}.${l}` as const);
    return [
      spec(`ready.${w}`, true, [...other('ready'), 'locomotion.alert']),
      spec(`attack.${w}.1`, false, [
        ...like.map((l): ClipRole => `attack.${l}.1`),
        ...(w === 'unarmed' ? [] : (['attack.unarmed.1'] as const)),
      ]),
      spec(`attack.${w}.2`, false, [`attack.${w}.1`]),
      spec(`attack.${w}.3`, false, [`attack.${w}.2`]),
      spec(
        `block.${w}`,
        true,
        [...other('block'), ...(w === 'unarmed' ? [] : (['block.unarmed'] as const))],
        true,
      ),
      spec(`draw.${w}`, false, other('draw'), true),
      spec(`sheathe.${w}`, false, other('sheathe'), true),
    ];
  }),
  // A weapon in each hand: the right hand's blow, the left hand's, and both.
  spec('ready.dual', true, ['ready.oneHanded']),
  spec('attack.dual.1', false, ['attack.oneHanded.1']),
  spec('attack.dual.2', false, ['attack.oneHanded.2']),
  spec('attack.dual.3', false, ['attack.oneHanded.3']),
  spec('block.dual', true, ['block.oneHanded'], true),
  spec('draw.dual', false, ['draw.oneHanded'], true),
  spec('sheathe.dual', false, ['sheathe.oneHanded'], true),
  // With a shield or a focus the left arm has a pose of its own; the rest is the weapon's.
  spec('ready.shield', true, ['ready.oneHanded']),
  spec('ready.focus', true, ['ready.oneHanded']),
  spec('block.shield', true, ['block.oneHanded'], true),
  spec('block.focus', true, ['block.oneHanded'], true),
  // A spell leaves the empty left hand. One that has a bow, a shield or half a haft in it
  // leaves it to the right one, or to the blade there; a staff throws it from its end.
  spec('cast.start', false, ['cast.loop']),
  spec('cast.loop', true, ['ready.staff']),
  spec('cast.release', false, ['attack.unarmed.1']),
  ...(['staff', 'blade', 'bow'] as const).flatMap((h): RoleSpec[] => [
    spec(`cast.${h}.start`, false, ['cast.start']),
    spec(`cast.${h}.loop`, true, ['cast.loop']),
    spec(`cast.${h}.release`, false, ['cast.release']),
  ]),
  // The right blade throws it here too, the left one drawn back out of its way.
  spec('cast.dual.start', false, ['cast.blade.start']),
  spec('cast.dual.loop', true, ['cast.blade.loop']),
  spec('cast.dual.release', false, ['cast.blade.release']),
  spec('hit.front', false, [], true),
  spec('hit.back', false, ['hit.front'], true),
  spec('hit.left', false, ['hit.front'], true),
  spec('hit.right', false, ['hit.front'], true),
  spec('stun', true, [idle]),
  spec('death', false),
  spec('revive', false, ['sit.up'], true),
  ...POSTURES.flatMap((p): RoleSpec[] => [
    spec(`${p}.down`, false, [`${p}.loop`]),
    spec(`${p}.loop`, true, p === 'sit' ? [idle] : ['sit.loop']),
    spec(`${p}.up`, false, [], true),
  ]),
  spec('life.gather', false, ['life.loot']),
  spec('life.loot', false, ['life.open', 'life.gather']),
  spec('life.open', false, ['attack.unarmed.1']),
  spec('life.door', false, ['life.open']),
  spec('life.talk1', true, [idle]),
  spec('life.talk2', true, ['life.talk1']),
  spec('emote.wave', false, ['emote.point'], true),
  spec('emote.cheer', false, ['emote.wave'], true),
  spec('emote.bow', false, ['emote.wave'], true),
  spec('emote.dance', true, ['emote.cheer'], true),
  spec('emote.point', false, ['emote.wave'], true),
  spec('emote.shrug', false, ['emote.no'], true),
  spec('emote.no', false, [], true),
  spec('emote.laugh', false, ['emote.cheer'], true),
  // Until its clip is there, or for ever on a body that has none: a cheer.
  spec('frenzy.roar', false, ['emote.cheer'], true),
];

const SPEC_OF = new Map(CLIP_ROLES.map((s) => [s.role, s]));

/**
 * The roles a fight with this in the hands plays, spells included: also those of the empty left
 * hand, by which everybody casts while the weapon is away.
 */
export function fightRoles(weapon: AnimWeaponClass, offHand: AnimOffHand = 'none'): ClipRole[] {
  const set = setOf(weapon, offHand);
  const hold =
    set === 'staff' || set === 'bow' || set === 'dual'
      ? `cast.${set}`
      : set === 'twoHanded' || offHand === 'shield'
        ? 'cast.blade'
        : 'cast';
  return CLIP_ROLES.map((s) => s.role).filter((role) => {
    const [use, of] = role.split('.');
    if (use === 'cast') {
      const by = role.slice(0, role.lastIndexOf('.'));
      return by === hold || by === 'cast';
    }
    const arms = use === 'ready' || use === 'block' || use === 'draw' || use === 'sheathe';
    return (arms || use === 'attack') && (of === set || (of === offHand && set !== 'dual'));
  });
}

/** A role's clip in a library, with the facts the clip itself does not carry. */
export interface ClipMapping {
  clip: string;
  /** Seconds into the clip. */
  impact?: number;
  release?: number;
  pick?: number;
  nock?: number;
  hold?: [number, number];
  /** Which hand strikes, where it is not the right one. */
  strikes?: Striking;
  /** When the left hand strikes, draws or puts away, where it does not with the right (s). */
  second?: number;
  /** Only this part of the clip (s), and backward; the moments above are in the part. */
  from?: number;
  to?: number;
  reverse?: boolean;
  /** m/s in model space, where the import could not read it. */
  speed?: GroundVelocity;
}

/** Which clip fills which role. */
export type ClipTable = Partial<Record<ClipRole, string | ClipMapping>>;

export interface ClipReport {
  /** Roles neither their own clip nor a fallback fills. */
  missing: ClipRole[];
  /** The same for roles the animator does without. */
  absent: ClipRole[];
  /** Roles another role's clip stands in for. */
  fallenBack: { role: ClipRole; to: ClipRole }[];
  /** Clips the table names and the library does not have. */
  unknown: { role: ClipRole; clip: string }[];
}

/**
 * The clips of one kind of character, by role. It may grow: a clip that comes later takes its role
 * from whatever stood in, and `version` tells who looked something up before. A clip keeps its
 * object as others come.
 */
export class ClipSet {
  report: Readonly<ClipReport> = { missing: [], absent: [], fallenBack: [], unknown: [] };
  locomotion: LocomotionClips;
  /** The rest pose, for where not even an idle is there. */
  readonly rest: AnimClip;
  /** One more each time clips came. */
  version = 0;
  private readonly own = new Map<ClipRole, AnimClip>();
  private readonly found = new Map<ClipRole, AnimClip>();

  constructor(
    readonly rig: Rig,
    library: ReadonlyMap<string, AnimClip> | readonly AnimClip[],
    private readonly table: ClipTable,
    /** The body the clips for two hands on one haft were made on; the rig's own where left out. */
    readonly body: Proportions = createProportions(rig),
  ) {
    this.rest = restClip(rig);
    this.locomotion = { idle: this.rest, walk: {}, run: {} };
    this.take(library, true);
  }

  /** Takes in more of the library's clips. */
  add(library: ReadonlyMap<string, AnimClip> | readonly AnimClip[]): void {
    if (this.take(library, false)) this.version++;
  }

  private take(
    library: ReadonlyMap<string, AnimClip> | readonly AnimClip[],
    first: boolean,
  ): boolean {
    const { rig, table, own, found } = this;
    const byName =
      library instanceof Map
        ? (library as ReadonlyMap<string, AnimClip>)
        : new Map((library as readonly AnimClip[]).map((c) => [c.name, c]));
    const report: ClipReport = { missing: [], absent: [], fallenBack: [], unknown: [] };
    let more = first;
    let walks = first;
    for (const { role, loop } of CLIP_ROLES) {
      const entry = table[role];
      if (entry === undefined || own.has(role)) continue;
      const m: ClipMapping = typeof entry === 'string' ? { clip: entry } : entry;
      const clip = byName.get(m.clip);
      if (!clip) {
        report.unknown.push({ role, clip: m.clip });
        continue;
      }
      if (clip.bones !== rig.count)
        throw new Error(`ClipSet: "${clip.name}" has ${clip.bones} bones, the rig ${rig.count}`);
      own.set(role, withFacts(clip, m, loop));
      more = true;
      walks ||= role.startsWith('locomotion.');
    }
    if (!more) return false;
    for (const { role, optional } of CLIP_ROLES) {
      const from = resolve(role, own, new Set());
      if (from === null) (optional ? report.absent : report.missing).push(role);
      else {
        found.set(role, own.get(from)!);
        if (from !== role) report.fallenBack.push({ role, to: from });
      }
    }
    this.report = report;
    if (walks) this.locomotion = this.gaits();
    return true;
  }

  private gaits(): LocomotionClips {
    const gait = (g: Gait) => {
      const out: Partial<Record<Direction, AnimClip>> = {};
      for (const d of DIRECTIONS) {
        const c = this.get(`locomotion.${g}.${d}`);
        if (c) out[d] = c;
      }
      return out;
    };
    return {
      idle: this.get('locomotion.idle') ?? this.rest,
      idleShift: this.get('locomotion.idleShift') ?? undefined,
      walk: gait('walk'),
      run: gait('run'),
      brisk: gait('brisk'),
      sprint: gait('sprint'),
      turnLeft: this.get('locomotion.turnLeft') ?? undefined,
      turnRight: this.get('locomotion.turnRight') ?? undefined,
    };
  }

  /** The clip of a role, its own or one that stands in, or null. */
  get(role: ClipRole): AnimClip | null {
    return this.found.get(role) ?? null;
  }
}

function withFacts(whole: AnimClip, m: ClipMapping, loop: boolean): AnimClip {
  const part = m.from !== undefined || m.to !== undefined || m.reverse === true;
  const clip = part ? partOf(whole, m) : whole;
  // A loop in a one-shot's role plays once: a death must not start over.
  const once = clip.loop && !loop;
  const { impact, release, pick, nock, hold, strikes, second } = m;
  const told = [impact, release, pick, nock, hold, strikes].some((v) => v !== undefined);
  if (!once && !told && !m.speed) return clip;
  return {
    ...clip,
    loop: clip.loop && loop,
    speed: m.speed ?? clip.speed,
    markers: {
      ...clip.markers,
      impact: impact ?? clip.markers.impact,
      release: release ?? clip.markers.release,
      ...(pick === undefined ? {} : { pick }),
      ...(nock === undefined ? {} : { nock }),
      ...(hold ? { hold } : {}),
      ...(strikes ? { strikes } : {}),
      ...(second === undefined ? {} : { second }),
    },
  };
}

/** The role whose clip fills `role`, following the fallbacks once each, or null. */
function resolve(
  role: ClipRole,
  own: ReadonlyMap<ClipRole, AnimClip>,
  tried: Set<ClipRole>,
): ClipRole | null {
  if (own.has(role)) return role;
  tried.add(role);
  for (const next of SPEC_OF.get(role)?.fallbacks ?? []) {
    if (tried.has(next)) continue;
    const found = resolve(next, own, tried);
    if (found) return found;
  }
  return null;
}

/** The report in words, one line a finding. */
export function describeReport(r: Readonly<ClipReport>): string[] {
  return [
    ...r.missing.map((role) => `missing: ${role}`),
    ...r.unknown.map((u) => `unknown clip: "${u.clip}" for ${u.role}`),
    ...r.fallenBack.map((f) => `fallen back: ${f.role} -> ${f.to}`),
    ...r.absent.map((role) => `without: ${role}`),
  ];
}
