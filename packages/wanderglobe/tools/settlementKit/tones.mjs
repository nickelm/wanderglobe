// Bakes the engine's material textures (src/workers/materialKit.ts) for the previews, so that a
// sheet shows a part as the game will: node tools/settlementKit/tones.mjs <folder>, then
// build.py --tones <folder>. Raw RGBA8, 256 x 256, row 0 at v = 0.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const out = resolve(process.argv[2] ?? 'tones');
const engine = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
mkdirSync(out, { recursive: true });
await build({
  configFile: false,
  logLevel: 'error',
  root: engine,
  cacheDir: join(out, 'cache'),
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    lib: { entry: join(engine, 'src/workers/materialKit.ts'), formats: ['es'], fileName: 'kit' },
  },
});
const { MATERIAL_KIT, bakeMaterial } = await import(pathToFileURL(join(out, 'kit.js')).href);
MATERIAL_KIT.layers.forEach((layer, k) => {
  writeFileSync(join(out, `${layer.kind}.rgba`), bakeMaterial(k).data);
});
rmSync(join(out, 'kit.js'));
console.log(`${MATERIAL_KIT.layers.length} layers in ${out}`);
