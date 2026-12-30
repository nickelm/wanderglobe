/**
 * Every material of the views has a name: a pipeline that holds the GPU process is told by it on the
 * console (`GpuWatch`), and a cover waits for some of them by name (`WorldScene.pictureWhole`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = join(import.meta.dirname, '../src/render');

it('names every node material where it is made', () => {
  const nameless: string[] = [];
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(/new \w*NodeMaterial\(/g)) {
      const after = text.slice(m.index, m.index + 1200);
      if (!/\bname\s*[:=]/.test(after))
        nameless.push(`${file}:${text.slice(0, m.index).split('\n').length}`);
    }
  }
  expect(nameless).toEqual([]);
});
