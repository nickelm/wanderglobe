/**
 * The messages (P-084, WP-2.291b): of what kind each is, which tab shows which kinds, in which window a
 * tab stands, and the color of each kind. All of it is the player's to set and is kept with the layout.
 * Plain data and functions; what is drawn is `notes.ts`'s, what is set `talkPanel.ts`'s.
 */

/** What a message may tell of. */
export const KINDS = [
  'game',
  'place',
  'lesson',
  'death',
  'dealt',
  'taken',
  'effect',
  'group',
] as const;
export type MessageKind = (typeof KINDS)[number];

export const KIND_NAMES: Readonly<Record<MessageKind, string>> = {
  game: 'The game',
  place: 'Places',
  lesson: 'What you learn',
  death: 'Who falls and rises',
  dealt: 'Your blows and spells',
  taken: 'Blows and spells on you',
  effect: 'What holds whom',
  group: 'Your group’s fight',
};

/** The colors a kind may have: each is one of the skin's own for words over the world. */
export const DYES = ['white', 'gold', 'orange', 'red', 'green', 'blue'] as const;
export type Dye = (typeof DYES)[number];

/** The two windows that tabs may stand in. The second shows once a tab is moved there. */
export const TALK_WINDOWS = ['messages', 'messages2'] as const;
export type TalkWindow = (typeof TALK_WINDOWS)[number];

export interface TalkTab {
  readonly name: string;
  readonly window: TalkWindow;
  readonly kinds: readonly MessageKind[];
}

export interface Talk {
  readonly tabs: readonly TalkTab[];
  readonly colors: Readonly<Record<MessageKind, Dye>>;
  /** Which of each window's tabs is open, counted among that window's. */
  readonly open: Readonly<Record<TalkWindow, number>>;
}

export const TALK_LIMITS = { tabs: 4, name: 12 };

/** A fight has a tab of its own, and so leaves the first one readable. */
export const DEFAULT_TALK: Talk = {
  tabs: [
    { name: 'Main', window: 'messages', kinds: ['game', 'place', 'lesson', 'death'] },
    { name: 'Combat', window: 'messages', kinds: ['death', 'dealt', 'taken', 'effect'] },
    { name: 'Group', window: 'messages', kinds: ['death', 'effect', 'group'] },
  ],
  colors: {
    game: 'white',
    place: 'gold',
    lesson: 'blue',
    death: 'gold',
    dealt: 'white',
    taken: 'red',
    effect: 'orange',
    group: 'green',
  },
  open: { messages: 0, messages2: 0 },
};

export const tabsIn = (t: Talk, w: TalkWindow): readonly TalkTab[] =>
  t.tabs.filter((x) => x.window === w);

/** The tab that is open in a window, null for a window without any. */
export const openIn = (t: Talk, w: TalkWindow): TalkTab | null => {
  const all = tabsIn(t, w);
  return all[Math.min(t.open[w], all.length - 1)] ?? null;
};

const changed = (t: Talk, at: number, to: Partial<TalkTab>): Talk => ({
  ...t,
  tabs: t.tabs.map((x, i) => (i === at ? { ...x, ...to } : x)),
});

/** With a kind shown in a tab, or no longer. */
export function withKind(t: Talk, at: number, kind: MessageKind, on: boolean): Talk {
  const { kinds } = t.tabs[at];
  return changed(t, at, { kinds: KINDS.filter((k) => (k === kind ? on : kinds.includes(k))) });
}

/** A tab without a name keeps the one it had. */
export const withName = (t: Talk, at: number, name: string): Talk => {
  const as = name.trim().slice(0, TALK_LIMITS.name);
  return as ? changed(t, at, { name: as }) : t;
};

/** With a tab in the other window, where it is the one that is open. */
export function moved(t: Talk, at: number): Talk {
  const window: TalkWindow = t.tabs[at].window === 'messages' ? 'messages2' : 'messages';
  const to = changed(t, at, { window });
  const place = tabsIn(to, window).indexOf(to.tabs[at]);
  return { ...to, open: { messages: 0, messages2: 0, [window]: place } };
}

/** With one tab more, which shows nothing yet; as it was where there is no room. */
export const withTab = (t: Talk): Talk =>
  t.tabs.length >= TALK_LIMITS.tabs
    ? t
    : {
        ...t,
        tabs: [...t.tabs, { name: `Tab ${t.tabs.length + 1}`, window: 'messages', kinds: [] }],
      };

/** Without a tab; the last one stays. */
export const withoutTab = (t: Talk, at: number): Talk =>
  t.tabs.length < 2
    ? t
    : { ...t, tabs: t.tabs.filter((_, i) => i !== at), open: { messages: 0, messages2: 0 } };

/** With the next color for a kind, after the last the first. */
export const nextDye = (t: Talk, kind: MessageKind): Talk => ({
  ...t,
  colors: { ...t.colors, [kind]: DYES[(DYES.indexOf(t.colors[kind]) + 1) % DYES.length] },
});

const record = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};

/** Reads it from JSON; whatever is missing or cannot be is as at first. */
export function readTalk(raw: unknown): Talk {
  const { tabs, colors, open } = record(raw);
  const own = (Array.isArray(tabs) ? (tabs as unknown[]) : [])
    .slice(0, TALK_LIMITS.tabs)
    .map(record)
    .flatMap(({ name, window, kinds }): TalkTab[] =>
      typeof name === 'string' && name.trim() && Array.isArray(kinds)
        ? [
            {
              name: name.trim().slice(0, TALK_LIMITS.name),
              window: window === 'messages2' ? window : 'messages',
              kinds: KINDS.filter((k) => kinds.includes(k)),
            },
          ]
        : [],
    );
  const c = record(colors);
  const o = record(open);
  const place = (x: unknown): number =>
    typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < TALK_LIMITS.tabs ? x : 0;
  return {
    tabs: own.length ? own : DEFAULT_TALK.tabs,
    colors: Object.fromEntries(
      KINDS.map((k) => [k, DYES.find((d) => d === c[k]) ?? DEFAULT_TALK.colors[k]]),
    ) as Talk['colors'],
    open: { messages: place(o.messages), messages2: place(o.messages2) },
  };
}

// ---- What was said.

export interface Said {
  readonly text: string;
  readonly kind: MessageKind;
  /** When, by the clock of whoever says it (s). */
  at: number;
  /** A critical hit: in bold. */
  readonly strong?: boolean;
}

/** How many of one kind are kept, so that no fight pushes the rest out. */
export const KEPT = 60;
/** Kinds of which two alike are two: as many blows. The others are told once, and stand for longer. */
const EACH: ReadonlySet<MessageKind> = new Set<MessageKind>(['dealt', 'taken', 'group']);

/** All that was said lately, the newest last. */
export class Sayings {
  readonly all: Said[] = [];

  say(text: string, kind: MessageKind, at: number, strong = false): void {
    const { all } = this;
    const last = all.findLast((m) => m.kind === kind);
    if (last?.text === text && !EACH.has(kind)) {
      // It is the newest again.
      all.splice(all.indexOf(last), 1);
      last.at = at;
      all.push(last);
      return;
    }
    all.push({ text, kind, at, ...(strong && { strong }) });
    if (all.filter((m) => m.kind === kind).length > KEPT)
      all.splice(
        all.findIndex((m) => m.kind === kind),
        1,
      );
  }
}
