/**
 * Writes `src/naming/publicLists.ts`, the public list of offensive words (D-988), from an unpacked
 * `naughty-words` package:
 *
 *     node apps/nornir/tools/naming/publicLists.mjs <folder with en.json, da.json, …>
 *
 * Kept are single words of three letters or more that ASCII can spell. Russian is in Cyrillic there;
 * our own list has it romanized.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LANGUAGES = 'cs da de en es fi fr it nl no pl pt sv tr'.split(' ');
const ascii = (w) =>
  w
    .toLowerCase()
    .replaceAll('ø', 'o')
    .replaceAll('æ', 'ae')
    .replaceAll('ß', 'ss')
    .replaceAll('ł', 'l')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

const from = process.argv[2];
const words = new Set();
for (const l of LANGUAGES)
  for (const w of JSON.parse(readFileSync(join(from, `${l}.json`), 'utf8')))
    if (/^[a-z]{3,}$/.test(ascii(w))) words.add(ascii(w));
const code = Buffer.from([...words].sort().join(' ')).toString('base64');
const lines = code.match(/.{1,92}/g).map((l) => `  '${l}'`);
writeFileSync(
  join(import.meta.dirname, '../../src/naming/publicLists.ts'),
  `/**
 * Offensive words of fourteen languages from the "List of Dirty, Naughty, Obscene, and Otherwise Bad
 * Words" (CC BY 4.0; \`PROVENANCE.md\`), encoded as \`lists.ts\` is. Written by
 * \`tools/naming/publicLists.mjs\`; not edited by hand.
 */
export const PUBLIC_OFFENSIVE =
${lines.join(' +\n')};
`,
);
console.log(`${words.size} words`);
