/**
 * Every file of the repository has a name that Windows accepts. Windows keeps some names for its
 * devices, whatever the extension (`con.ts`, `aux.ts`), and a pull that brings one stops with "invalid
 * path" (2027-01-01).
 */
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const refused = (path: string): boolean =>
  path.split('/').some((n) => DEVICE.test(n) || /[. ]$|[<>:"|?*\\]/.test(n));

it('names no file as Windows would refuse', () => {
  expect(refused('src/game/con.ts')).toBe(true);
  expect(refused('src/game/icon.ts')).toBe(false);
  const files = execFileSync('git', ['ls-files', '-z'], {
    cwd: new URL('../../..', import.meta.url),
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
    .split('\0')
    .filter(Boolean);
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter(refused)).toEqual([]);
  // Windows holds two names that differ only in case for one file.
  const lower = files.map((f) => f.toLowerCase());
  expect(files.filter((_, i) => lower.indexOf(lower[i]!) !== i)).toEqual([]);
});
