/**
 * The spells' part of the population's report (P-030, package 1): a year of a region in which a spell of
 * each form is recovered on day 60 and the most used is forgotten on day 150, told in tables and drawn.
 */
import type { Region, SpellView } from '../../src/game/population';
import type { Setting } from '../../tests/population/checks';
import { Watch } from '../../tests/population/magic';
import type { Event } from '../../tests/population/magic';

const FORMS = ['bolt', 'mend'] as const;
const YEAR = 365;
const RECOVERED = 60;
const FORGOTTEN = 150;

const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);
const signed = (x: number): string => {
  const n = Math.round(100 * x);
  return `${n < 0 ? '−' : n > 0 ? '+' : ''}${Math.abs(n)}%`;
};
export const wordsOf = (id: string): string => {
  const [form, school, n] = id.split('.');
  return `${school.replace('+', ' and ')} ${form} ${n}`;
};

/** Plays the year. The recovered spell is the lost one whose schools are strongest over the player's side. */
export function storyYear(s: Setting): Watch {
  const side = s.side ?? 0;
  const { region } = s;
  const w = new Watch(s).run(RECOVERED);
  const felt = (x: SpellView): number =>
    region.cells.reduce((all, c, i) => {
      const f = x.schools.map((a) => region.schools.find((y) => y.aspect === a)!.strength[i]);
      return c.side === side ? all + c.people * Math.min(...f) : all;
    }, 0);
  for (const form of FORMS) {
    const lost = w.now.filter((x) => x.form === form && !x.taught.some(Boolean));
    lost.sort((a, b) => felt(b) - felt(a));
    if (lost.length > 0) w.event('recover', lost[0].id, [side]);
  }
  w.run(FORGOTTEN - RECOVERED);
  for (const form of FORMS) {
    const pool = w.now.filter((x) => x.form === form && !w.events.some((e) => e.spell === x.id));
    pool.sort((a, b) => sum(b.users) - sum(a.users));
    w.event(
      'forget',
      pool[0].id,
      region.sides.flatMap((_, k) => (pool[0].taught[k] ? [k] : [])),
    );
  }
  return w.run(YEAR - FORGOTTEN);
}

const BLOCKS = '▁▂▃▄▅▆▇█';
/** A year in 26 characters, a fortnight each, from −30% to +30%. */
const spark = (r: readonly number[]): string =>
  Array.from({ length: 26 }, (_, k) => {
    const part = r.slice(14 * k, 14 * (k + 1));
    const x = (sum(part) / part.length + 0.3) / 0.6;
    return BLOCKS[Math.max(0, Math.min(7, Math.floor(8 * x)))];
  }).join('');

export function describeResonance(
  region: Region,
  w: Watch,
  picture: string,
  table: (head: readonly string[], rows: readonly (readonly (string | number)[])[]) => string[],
): string[] {
  const out = ['## The schools here', ''];
  const over = (side: number, k: number): string => {
    const f = region.cells.reduce((all, c, i) => all + (c.side === side ? c.people * region.schools[k].strength[i] : 0), 0); // prettier-ignore
    return (f / region.sides[side].people).toFixed(2);
  };
  out.push('Strength of each school over a side’s people, 0 to 1; its patron’s in bold.', '');
  out.push(
    ...table(
      ['Side', ...region.schools.map((x) => x.aspect)],
      region.sides.map((x, side) => [
        x.name,
        ...region.schools.map((_, k) => (k === x.patron ? `**${over(side, k)}**` : over(side, k))),
      ]),
    ),
    '',
    '## Resonance over a year',
    '',
    ...w.events.map((e) => `- Day ${e.day}: the ${wordsOf(e.spell)} is ${e.what === 'recover' ? `recovered by ${region.sides[w.p.side].name}` : 'forgotten by all'}.`), // prettier-ignore
    '',
    `![Resonance of every spell over the year](${picture})`,
    '',
    'Each row is a spell; the strip runs over the year, a fortnight to a block, from −30% (▁) to +30% (█). Users of all sides together.',
    '',
  );
  const at = [0, 60, 90, 150, 210, 365];
  for (const form of FORMS)
    out.push(
      ...table(
        ['Spell', 'Taught at first by', 'The year', ...at.map((d) => `Day ${d}`), 'Users then'],
        w.now.flatMap((x, k) => {
          if (x.form !== form) return [];
          const r = w.days.map((d) => d[k].resonance);
          const by = region.sides.filter((_, side) => w.days[0][k].taught[side]).map((y) => y.name);
          return [
            [
              wordsOf(x.id),
              by.join(', ') || 'nobody',
              spark(r),
              ...at.map((d) => signed(r[d])),
              at.map((d) => sum(w.days[d][k].users)).join(' · '),
            ],
          ];
        }),
      ),
      '',
    );
  return out;
}

/** The same as a picture: one panel for each form, the two spells of the story in color over the others. */
export function drawResonance(w: Watch, title: string): string {
  const [W, H, left, right, top, gap] = [860, 230, 48, 190, 74, 44];
  const ink = { text: '#191919', soft: '#666666', grid: '#e4e4e4', rest: '#b4b4b4' };
  const color: Record<Event['what'], string> = { recover: '#257de0', forget: '#f47230' };
  const done = { recover: 'recovered', forget: 'forgotten' };
  const x = (day: number): number => left + ((W - left - right) * day) / YEAR;
  const out: string[] = [];
  const text = (px: number, py: number, words: string, more = ''): number =>
    out.push(`<text x="${px.toFixed(1)}" y="${py.toFixed(1)}" fill="${ink.soft}" ${more}>${words}</text>`); // prettier-ignore
  const height = top + FORMS.length * (H + gap) + 16;
  FORMS.forEach((form, row) => {
    const y0 = top + row * (H + gap);
    const y = (r: number): number => y0 + (H * (0.35 - r)) / 0.7;
    text(left, y0 - 10, form === 'bolt' ? 'Bolts, of the runristare and besvärjare' : 'Mends, of the helare', `style="fill:${ink.text};font-weight:600"`); // prettier-ignore
    for (const r of [-0.3, -0.15, 0, 0.15, 0.3]) {
      out.push(`<line x1="${left}" x2="${W - right}" y1="${y(r)}" y2="${y(r)}" stroke="${ink.grid}"/>`); // prettier-ignore
      text(left - 6, y(r) + 4, r === 0 ? '0' : signed(r), 'text-anchor="end"');
    }
    for (let d = 0; d <= 360; d += 60) text(x(d), y0 + H + 14, `day ${d}`, 'text-anchor="middle"');
    const line = (k: number, stroke: string, width: number): number =>
      out.push(`<polyline fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" points="${w.days.map((d, day) => `${x(day).toFixed(1)},${y(d[k].resonance).toFixed(1)}`).join(' ')}"/>`); // prettier-ignore
    const story = w.events.flatMap((e) => {
      const k = w.now.findIndex((s) => s.id === e.spell);
      return w.now[k].form === form ? [{ e, k }] : [];
    });
    w.now.forEach((s, k) => {
      // A spell that stays lost stands at the limit all year.
      const isUsed = w.days.some((d) => sum(d[k].users) > 0);
      if (s.form === form && isUsed && !story.some((z) => z.k === k)) line(k, ink.rest, 1);
    });
    const ends: number[] = [];
    for (const { e, k } of story) {
      line(k, color[e.what], 2);
      const [px, py] = [x(e.day), y(w.days[e.day][k].resonance)];
      out.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${color[e.what]}" stroke="#ffffff" stroke-width="2"/>`); // prettier-ignore
      let end = y(w.now[k].resonance) + 4;
      if (ends.some((z) => Math.abs(z - end) < 30)) end += 30;
      ends.push(end);
      out.push(`<circle cx="${W - right + 10}" cy="${end - 4}" r="4" fill="${color[e.what]}"/>`);
      text(W - right + 20, end, wordsOf(e.spell), `style="fill:${ink.text}"`);
      text(W - right + 20, end + 14, `${done[e.what]} on day ${e.day}`);
    }
  });
  text(left, 24, title, `style="fill:${ink.text};font-size:15px;font-weight:600"`);
  text(
    left,
    42,
    'Resonance of every spell in use, day by day. Gray: the spells nothing was done to.',
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" font-family="system-ui, sans-serif" font-size="12"><rect width="100%" height="100%" fill="#ffffff"/>${out.join('\n')}</svg>\n`;
}
