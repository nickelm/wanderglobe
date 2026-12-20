import { join } from 'node:path';

/**
 * The engine's offline tools, run from the repository's root as before the split
 * (`npx vitest run --config vitest.tools.config.ts tools/render.preview.ts`, `npm run maps`).
 * The tools name their files relative to the working directory (tools/out, docs/art-references,
 * ALIGNMENTS=tools/out/…), which was the root and is now the engine's folder, so the run moves
 * there before Vitest starts its workers.
 */
process.chdir(join(import.meta.dirname, 'packages', 'wanderglobe'));

export { default } from './packages/wanderglobe/vitest.tools.config.ts';
