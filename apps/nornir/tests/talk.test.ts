/** The messages' tabs, kinds and colors, and what each tab shows (P-084, WP-2.291b). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, readLayout, withTalk } from '../src/app/interface/layout';
import { linesOf, MESSAGES } from '../src/app/interface/notes';
import {
  DEFAULT_TALK,
  DYES,
  KEPT,
  KINDS,
  moved,
  nextDye,
  openIn,
  readTalk,
  Sayings,
  TALK_LIMITS,
  tabsIn,
  withKind,
  withName,
  withoutTab,
  withTab,
} from '../src/app/interface/talk';

const [MAIN, COMBAT] = DEFAULT_TALK.tabs;

describe('what was said', () => {
  it('stays readable in the first tab through a long fight', () => {
    const s = new Sayings();
    s.say('You enter Skarholm.', 'place', 0);
    for (let i = 0; i < 300; i++) s.say(`You hit Raider for ${i}.`, 'dealt', 1 + i / 100);
    expect(linesOf(s.all, MAIN, 4).map((m) => m.text)).toEqual(['You enter Skarholm.']);
    const fight = linesOf(s.all, COMBAT, 4);
    expect(fight).toHaveLength(MESSAGES.most);
    expect(fight.at(-1)!.text).toBe('You hit Raider for 299.');
    expect(s.all.filter((m) => m.kind === 'dealt')).toHaveLength(KEPT);
    expect(s.all.filter((m) => m.kind === 'place')).toHaveLength(1);
  });

  it('fades after a while, and is there again for one who reads back', () => {
    const s = new Sayings();
    for (let i = 0; i < 9; i++) s.say(`Word ${i}`, 'game', i);
    expect(linesOf(s.all, MAIN, 100)).toEqual([]);
    expect(linesOf(s.all, MAIN, 100, true)).toHaveLength(9);
  });

  it('tells a word said twice once, and two like blows twice', () => {
    const s = new Sayings();
    s.say('No target', 'game', 0);
    s.say('You hit Raider for 5.', 'dealt', 1);
    s.say('No target', 'game', 2);
    s.say('You hit Raider for 5.', 'dealt', 3);
    expect(s.all.map((m) => m.text)).toEqual([
      'You hit Raider for 5.',
      'No target',
      'You hit Raider for 5.',
    ]);
    expect(s.all[1].at).toBe(2);
  });
});

describe('the tabs', () => {
  it('show every kind somewhere at first', () => {
    for (const k of KINDS)
      expect(
        DEFAULT_TALK.tabs.some((t) => t.kinds.includes(k)),
        k,
      ).toBe(true);
    expect(MAIN.kinds).not.toContain('dealt');
    expect(MAIN.kinds).not.toContain('taken');
  });

  it('change one thing at a time', () => {
    const on = withKind(DEFAULT_TALK, 0, 'dealt', true);
    expect(on.tabs[0].kinds).toContain('dealt');
    expect(withKind(on, 0, 'dealt', false)).toEqual(DEFAULT_TALK);
    expect(withName(DEFAULT_TALK, 1, '  Fight  ').tabs[1].name).toBe('Fight');
    expect(withName(DEFAULT_TALK, 1, '  ')).toBe(DEFAULT_TALK);
    let t = DEFAULT_TALK;
    for (let i = 0; i < DYES.length; i++) t = nextDye(t, 'taken');
    expect(t).toEqual(DEFAULT_TALK);
  });

  it('are one to four', () => {
    let t = DEFAULT_TALK;
    for (let i = 0; i < 9; i++) t = withTab(t);
    expect(t.tabs).toHaveLength(TALK_LIMITS.tabs);
    for (let i = 0; i < 9; i++) t = withoutTab(t, 0);
    expect(t.tabs).toHaveLength(1);
  });

  it('may stand in the second window, which shows while one is there', () => {
    const to = withTalk(DEFAULT_LAYOUT, moved(DEFAULT_TALK, 1));
    expect(DEFAULT_LAYOUT.windows.messages2.shown).toBe(false);
    expect(to.windows.messages2.shown).toBe(true);
    expect(tabsIn(to.talk, 'messages').map((t) => t.name)).toEqual(['Main', 'Group']);
    expect(openIn(to.talk, 'messages2')?.name).toBe('Combat');
    expect(withTalk(to, moved(to.talk, 1)).windows.messages2.shown).toBe(false);
  });
});

describe('the tabs as the browser keeps them', () => {
  it('come back with the layout as they were', () => {
    let t = nextDye(withKind(moved(DEFAULT_TALK, 2), 1, 'place', true), 'dealt');
    t = { ...t, open: { ...t.open, messages: 1 } };
    const l = withTalk(DEFAULT_LAYOUT, t);
    expect(readLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it('are those of the start where nothing sound is kept', () => {
    for (const junk of [null, 7, { tabs: 'x' }, { tabs: [] }, { tabs: [{ name: 3 }] }])
      expect(readTalk(junk)).toEqual(DEFAULT_TALK);
    const read = readTalk({
      tabs: [{ name: 'Mine', window: 'nowhere', kinds: ['dealt', 'gossip'] }],
      colors: { dealt: 'mauve', taken: 'blue' },
      open: { messages: 99 },
    });
    expect(read.tabs).toEqual([{ name: 'Mine', window: 'messages', kinds: ['dealt'] }]);
    expect(read.colors).toEqual({ ...DEFAULT_TALK.colors, taken: 'blue' });
    expect(read.open.messages).toBe(0);
  });
});
