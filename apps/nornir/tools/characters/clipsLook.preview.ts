/**
 * Contact sheets of the libraries' own clips (P-051): `CLIPS=a,b` (all where left out), `COUNT`
 * frames each, from `YAWS` (rad), to tools/out/characters/<TAG>-n.png.
 */
import { join } from 'node:path';
import { it } from 'vitest';
import { Body, readLibrary } from './clipsLib';
import { renderSheet, spread } from './clipsSheet';
import { packsFolder } from './rig';

it('draws the library clips', async () => {
  const packs = packsFolder();
  const { rig, clips } = await readLibrary(packs);
  const names = process.env.CLIPS?.split(',') ?? [...clips.keys()];
  const count = Number(process.env.COUNT ?? 8);
  const yaws = (process.env.YAWS ?? '0.5').split(',').map(Number);
  const cells = names.flatMap((n) => spread(clips.get(n)!, count, [], yaws));
  const rows = 7 * count;
  const body = new Body(rig);
  for (let i = 0; i * rows < cells.length; i++)
    await renderSheet(
      packs,
      body,
      cells.slice(i * rows, (i + 1) * rows),
      join(import.meta.dirname, `../out/characters/${process.env.TAG ?? 'library'}-${i}.png`),
      { cols: count },
    );
});
