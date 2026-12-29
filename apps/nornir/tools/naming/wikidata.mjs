/**
 * Writes `src/naming/wikidataLists.ts` (D-988): real places and peoples, given names, surnames, figures of myth and
 * story, and games, from Wikidata (CC0).
 *
 *     node --use-env-proxy apps/nornir/tools/naming/wikidata.mjs
 *
 * `ONLY=peoples` asks for that list alone and adds it to what the file has.
 *
 * A list holds the English labels of the items of some classes that have a page in at least so many
 * wikis; that count stands for how well a thing is known. The lists change as Wikidata does.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Wikis an item needs, and its classes. */
const LISTS = {
  cities: [40, 'Q515 Q1549591 Q1637706 Q5119 Q3957 Q200250 Q174844'],
  countries: [35, 'Q6256 Q3624078 Q3024240 Q82794 Q107390 Q35657 Q10864048 Q5107 Q23442'],
  waters: [40, 'Q4022 Q23397 Q165 Q8502 Q46831 Q8072'],
  // Ethnic groups, and languages: Wikidata has a page of either for most peoples.
  peoples: [
    8,
    'Q41710 Q2472587 Q11197007 Q133311 Q34770 Q1288568 Q33742 Q33215 Q436240 Q45762 Q25295',
  ],
  given: [4, 'Q202444 Q12308941 Q11879590 Q3409032'],
  surnames: [7, 'Q101352'],
  myth: [
    12,
    'Q178885 Q22989102 Q4271324 Q205985 Q11688446 Q16513904 Q24336466 Q21070568 Q146083 Q3247351 Q22988604 Q20902363 Q24434794',
  ],
  legend: [
    25,
    'Q2239243 Q24336068 Q215627 Q13002315 Q24335899 Q20830276 Q3658341 Q15773347 Q15773317 Q15632617',
  ],
  fiction: [
    12,
    'Q3895768 Q14623646 Q1964711 Q61951717 Q15707583 Q15831598 Q17624054 Q15702752 Q1191794',
  ],
  games: [25, 'Q7889 Q7058673'],
};
/** Lists where the longer words of a name of several words count too: "Sherlock Holmes". */
const SPLIT = new Set(['myth', 'legend', 'fiction']);
/** Which of the filter's lists each joins. */
const JOINS = {
  places: ['cities', 'countries', 'waters', 'peoples'],
  persons: ['given', 'surnames'],
  myth: ['myth'],
  franchise: ['legend', 'fiction', 'games'],
};

const ascii = (w) =>
  w
    .toLowerCase()
    .replaceAll('ø', 'o')
    .replaceAll('æ', 'ae')
    .replaceAll('œ', 'oe')
    .replaceAll('ß', 'ss')
    .replaceAll('ł', 'l')
    .replaceAll('ı', 'i')
    .replaceAll('đ', 'd')
    .replaceAll('ð', 'd')
    .replaceAll('þ', 'th')
    .normalize('NFD')
    .replace(/[\p{M}'’ʻʼ]/gu, '');

async function labels([least, classes]) {
  const query = `SELECT DISTINCT ?l WHERE {
    VALUES ?c { ${classes
      .split(' ')
      .map((q) => `wd:${q}`)
      .join(' ')} } ?i wdt:P31 ?c; wikibase:sitelinks ?n. FILTER(?n >= ${least})
    ?i rdfs:label ?l. FILTER(LANG(?l) = "en") }`;
  for (let k = 0; ; k++) {
    const answer = await fetch(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`,
      { headers: { 'User-Agent': 'word-list-builder/1.0 (offline list generation)' } },
    );
    // A query that runs out of time ends its answer in the middle, with an error for the rest.
    const read = answer.ok ? await answer.json().catch(() => null) : null;
    if (read) return read.results.bindings.map((b) => b.l.value);
    if (k === 5) throw new Error(`Wikidata answered ${answer.status}`);
    await new Promise((done) => setTimeout(done, 5000));
  }
}

const file = join(import.meta.dirname, '../../src/naming/wikidataLists.ts');
const only = process.env.ONLY?.split(',');
/** What the file has of a list. */
const kept = (list) => {
  const [, body] = new RegExp(`\\n  ${list}:\\n([^,]*),`).exec(readFileSync(file, 'utf8'));
  const code = [...body.matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
  return Buffer.from(code, 'base64').toString().split(' ');
};

const words = {};
for (const [key, spec] of Object.entries(LISTS)) {
  if (only && !only.includes(key)) continue;
  const out = new Set();
  for (const label of await labels(spec)) {
    const parts = ascii(label.replace(/ (people|peoples|language|languages)$/i, '')).split(
      /[\s-]+/,
    );
    if (parts.length === 1 || SPLIT.has(key))
      for (const w of parts)
        if (/^[a-z]+$/.test(w) && w.length >= (parts.length === 1 ? 3 : 5)) {
          out.add(w);
          // A people is listed as many, and a name may be one of them: Evenks, Evenk.
          if (key === 'peoples' && /[^s]s$/.test(w) && w.length >= 5) out.add(w.slice(0, -1));
        }
  }
  words[key] = out;
  console.log(`${key}: ${out.size}`);
}
const text = Object.entries(JOINS).map(([list, keys]) => {
  const all = [
    ...new Set([...(only ? kept(list) : []), ...keys.flatMap((k) => [...(words[k] ?? [])])]),
  ].sort();
  const code = Buffer.from(all.join(' ')).toString('base64');
  return `  ${list}:\n${code
    .match(/.{1,900}/g)
    .map((l) => `    '${l}'`)
    .join(' +\n')},\n`;
});
writeFileSync(
  file,
  `/**
 * Real places and peoples, persons, figures of myth, and characters and games, from Wikidata (CC0;
 * \`PROVENANCE.md\`), encoded as \`lists.ts\` is. Written by \`tools/naming/wikidata.mjs\`; not edited by
 * hand.
 */
export const WIKIDATA = {
${text.join('')}};
`,
);
