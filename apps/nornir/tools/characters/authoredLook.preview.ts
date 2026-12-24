/**
 * Contact sheets of the clips made in code (P-051), with sticks for what the hands hold:
 * `CLIPS=a,b` (all where left out), `COUNT` frames each, from `YAWS` (rad), to
 * tools/out/characters/<TAG>-n.png. Prints how well each pose was reached.
 */
import { join } from 'node:path';
import { it } from 'vitest';
import type { SocketFrame } from '../../src/game/character/manifest';
import { authorClips } from './authored';
import { draugClips } from './authoredFoes';
import type { MadeClip } from './authoredPose';
import { collectClips } from './clips';
import { Body, readLibrary } from './clipsLib';
import { renderSheet, spread } from './clipsSheet';
import type { SheetProp } from './clipsSheet';
import { readManifest } from './files';
import { packsFolder } from './rig';

/** Which wrist is worst twisted and when. */
function worst({ report }: MadeClip): string {
  const at = report!.wrists.findIndex((w) => Math.abs(w.twist) >= report!.wristTwist - 0.5);
  return at < 0 ? '' : ` (${report!.wrists[at].side}, frame ${at >> 1})`;
}

it('draws the authored clips', async () => {
  const packs = packsFolder();
  const lib = await readLibrary(packs);
  const { clips, puppet } = authorClips(lib);
  const { grip } = puppet.hands;
  const held = (kind: SheetProp['kind'], socket: SocketFrame): SheetProp => ({ kind, socket });
  const props = (name: string): SheetProp[] => {
    if (/^Dual|Roar/.test(name)) return [held('sword', grip.r), held('sword', grip.l)];
    if (/TwoHanded|_Back$|Draug_Ready/.test(name) && !/Walk|Run|Hit/.test(name))
      return [held('greatsword', grip.r)];
    if (/Staff/.test(name)) return [held('staff', grip.r)];
    if (/Shield/.test(name))
      return [
        held('sword', grip.r),
        held('shield', readManifest().sockets.masculine['hand_l.shield']),
      ];
    if (/_Hip|Sword|Focus/.test(name)) return [held('sword', grip.r)];
    if (/Bow/.test(name) && name !== 'Bow_Emote') return [held('bow', grip.l)];
    return [];
  };
  const made = collectClips(lib);
  const all = [...made, ...draugClips(lib, made).clips, ...lib.clips.values()];
  const names = process.env.CLIPS?.split(',') ?? clips.map((c) => c.name);
  const count = Number(process.env.COUNT ?? 8);
  const yaws = (process.env.YAWS ?? '0.5').split(',').map(Number);
  const chosen = names.map((n) => all.find((c) => c.name === n)!);
  for (const c of chosen as MadeClip[])
    if (c.report)
      console.log(
        `${c.name.padEnd(18)} hand ${(c.report.handMiss * 1000).toFixed(0)} mm, foot ${(c.report.footMiss * 1000).toFixed(0)} mm, wrist bends ${c.report.wristBend.toFixed(0)}, twists ${c.report.wristTwist.toFixed(0)} deg${worst(c)}`,
      );
  const cells = chosen.flatMap((c) => spread(c, count, props(c.name), yaws));
  const page = Number(process.env.ROWS ?? 5) * count;
  const body = new Body(lib.rig);
  for (let i = 0; i * page < cells.length; i++)
    await renderSheet(
      packs,
      body,
      cells.slice(i * page, (i + 1) * page),
      join(import.meta.dirname, `../out/characters/${process.env.TAG ?? 'authored'}-${i}.png`),
      { cols: count, cell: [240, 300] },
    );
});
