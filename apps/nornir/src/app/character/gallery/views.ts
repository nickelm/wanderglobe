/**
 * The gallery's views (P-051): each has an id that stands in the page's address
 * (`clip:Walk_Loop`, `change:sit>sitUp`, `fight:bow`), and the lists of them are read from the
 * manifest, the role table, the state machine, the item types and the peoples. Headless.
 */
import type { AnimClip, ClipSet } from '../../../game/animation';
import {
  ACTION_TRANSITIONS,
  BASE_TRANSITIONS,
  CLIP_ROLES,
  WEAPON_CLASSES,
} from '../../../game/animation';
import type { AnimWeaponClass, ClipRole } from '../../../game/animation';
import { BODY_FRAMES, peopleById, PEOPLES } from '../../../game/character/peoples';
import type { BodyFrame } from '../../../game/character/peoples';
import { ITEM_TYPES } from '../../../game/items';
import { outfitChoices, words } from './cast';
import type { CastWish } from './cast';
import {
  allChanges,
  changeProgram,
  clipProgram,
  fightProgram,
  findClip,
  peopleProgram,
  roleProgram,
  rolesOf,
  stateProgram,
  wearProgram,
} from './program';
import type { Program } from './program';

export const VIEW_KINDS = [
  'clip',
  'role',
  'state',
  'change',
  'fight',
  'armor',
  'item',
  'people',
] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

/** What the views are made from: the loaded characters' clips, by frame. */
export interface Shelf {
  /** Every clip of the library. */
  clips: Readonly<Record<BodyFrame, readonly AnimClip[]>>;
  sets: Readonly<Record<BodyFrame, ClipSet>>;
  /** What single peoples, and foes of any people, have in the place of these. */
  own: readonly { people: string; clips: readonly AnimClip[]; set: ClipSet }[];
}

export interface View {
  id: string;
  kind: ViewKind;
  title: string;
  /** A second line: which roles a clip fills, say. */
  note: string;
  /** What each body does; the clips' lengths may differ between the frames. */
  program(frame: BodyFrame): Program;
  /** Who stands in it, where the address does not say otherwise. */
  cast: Partial<CastWish>;
  /** Whose clips they play (`FigureOptions.moves`), where not their people's. */
  moves?: string;
}

export interface ViewGroup {
  id: string;
  title: string;
  views: string[];
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** All views, in the order the gallery goes through them. */
export function viewGroups(shelf: Shelf): ViewGroup[] {
  const ids = (kind: ViewKind, list: readonly string[]) => list.map((x) => `${kind}:${x}`);
  const change = (layer: 'base' | 'action') =>
    allChanges()
      .filter((c) => c.layer === layer)
      .map((c) => `${c.from}>${c.to}`);
  return [
    {
      id: 'clips',
      title: 'Clips',
      views: ids(
        'clip',
        [shelf.clips.masculine, ...shelf.own.map((o) => o.clips)].flat().map((c) => c.name),
      ),
    },
    { id: 'fights', title: 'Weapon classes', views: ids('fight', WEAPON_CLASSES) },
    {
      id: 'armor',
      title: 'Outfits',
      views: ids(
        'armor',
        outfitChoices().map((c) => c.id),
      ),
    },
    {
      id: 'items',
      title: 'Pieces of armor',
      views: ids(
        'item',
        ITEM_TYPES.filter((t) => t.slot !== 'mainHand' && t.slot !== 'offHand').map((t) => t.id),
      ),
    },
    {
      id: 'peoples',
      title: 'Peoples',
      views: ids(
        'people',
        PEOPLES.map((p) => p.id),
      ),
    },
    { id: 'body', title: 'Changes of the body', views: ids('change', change('base')) },
    { id: 'actions', title: 'Changes of the action', views: ids('change', change('action')) },
    {
      id: 'states',
      title: 'States',
      views: ids('state', [...Object.keys(BASE_TRANSITIONS), ...Object.keys(ACTION_TRANSITIONS)]),
    },
    {
      id: 'roles',
      title: 'Roles',
      views: ids(
        'role',
        CLIP_ROLES.map((r) => r.role).filter((r) => shelf.sets.masculine.get(r)),
      ),
    },
  ];
}

/** The view of an id, or null for one there is not. */
export function viewOf(id: string, shelf: Shelf): View | null {
  const cut = id.indexOf(':');
  const kind = VIEW_KINDS.find((k) => k === id.slice(0, cut));
  const what = id.slice(cut + 1);
  if (!kind) return null;
  const both = (make: (f: BodyFrame) => Program | null): View['program'] | null => {
    const made = {} as Record<BodyFrame, Program>;
    for (const f of BODY_FRAMES) {
      const p = make(f);
      if (!p) return null;
      made[f] = p;
    }
    return (f) => made[f];
  };
  const view = (
    title: string,
    note: string,
    program: View['program'] | null,
    cast: Partial<CastWish> = {},
    name = what,
  ): View | null => {
    if (!program) return null;
    const { weapon, drawn, offHand } = program('masculine');
    return {
      id: `${kind}:${name}`,
      kind,
      title,
      note,
      program,
      cast: {
        ...(weapon ? { weapon } : {}),
        ...(drawn === undefined ? {} : { drawn }),
        ...(offHand ? { offHand } : {}),
        ...cast,
      },
    };
  };
  const { sets, clips } = shelf;
  switch (kind) {
    case 'clip': {
      for (const { people, clips: theirs, set } of shelf.own) {
        const clip = theirs.find((c) => c.name === what);
        if (!clip) continue;
        const program = clipProgram(clip, set);
        const shown = view(what, `${people}: ${rolesOf(what, set).join(', ')}`, () => program, {
          people: [peopleById(people) ? people : 'human'],
        });
        return shown && { ...shown, moves: people };
      }
      const name = findClip(
        what,
        clips.masculine.map((c) => c.name),
      );
      if (!name) return null;
      const roles = rolesOf(name, sets.masculine);
      return view(
        name,
        roles.length ? roles.join(', ') : 'fills no role; played by itself',
        both((f) => {
          const clip = clips[f].find((c) => c.name === name);
          return clip ? clipProgram(clip, sets[f]) : null;
        }),
        {},
        name,
      );
    }
    case 'role': {
      const role = CLIP_ROLES.find((r) => r.role === what)?.role as ClipRole | undefined;
      if (!role) return null;
      const lent = sets.masculine.report.fallenBack.find((b) => b.role === role);
      const clip = sets.masculine.get(role)?.name ?? '';
      return view(
        role,
        lent ? `${clip}, borrowed from ${lent.to}` : clip,
        both((f) => roleProgram(role, sets[f])),
      );
    }
    case 'state':
      return view(
        words(what),
        '',
        both(() => stateProgram(what)),
      );
    case 'change': {
      const [from, to] = what.split('>');
      const c = allChanges().find((x) => x.from === from && x.to === to);
      return c
        ? view(
            `${words(from)} to ${words(to).toLowerCase()}`,
            c.layer === 'base' ? 'the body' : 'the action',
            both(() => changeProgram(c)),
          )
        : null;
    }
    case 'fight': {
      const weapon = WEAPON_CLASSES.find((c) => c === what) as AnimWeaponClass | undefined;
      return weapon
        ? view(
            words(weapon),
            'the whole set',
            both((f) => fightProgram(weapon, sets[f])),
            // Dressed for it, each class in an outfit of its own.
            { outfit: `random.${WEAPON_CLASSES.indexOf(weapon) + 1}` },
          )
        : null;
    }
    case 'armor': {
      const c = outfitChoices().find((x) => x.id === what);
      return c
        ? view(
            c.name,
            '',
            both((f) => wearProgram(sets[f])),
            { outfit: c.id },
          )
        : null;
    }
    case 'item': {
      const t = ITEM_TYPES.find((x) => x.id === what);
      return t
        ? view(
            capital(words(t.id)),
            `${t.slot}, ${t.armorWeight ?? 'carried'}`,
            both((f) => wearProgram(sets[f])),
            { outfit: `item.${t.id}` },
          )
        : null;
    }
    case 'people': {
      const p = PEOPLES.find((x) => x.id === what);
      return p
        ? view(
            p.name,
            '',
            both(() => peopleProgram()),
            { people: [p.id], frame: 'both', builds: [-1, 0, 1], outfit: 'none' },
          )
        : null;
    }
  }
}
