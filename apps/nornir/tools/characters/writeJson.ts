import { writeFileSync } from 'node:fs';
import { format } from 'prettier';

/** JSON as prettier would leave it, so that `npm run format` changes nothing. */
export async function writeJson(path: string, value: unknown): Promise<void> {
  const text = JSON.stringify(value);
  writeFileSync(path, await format(text, { parser: 'json', printWidth: 100 }));
}
