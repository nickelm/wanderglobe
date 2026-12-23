/**
 * The gallery's pictures (P-051): plays a view once through and takes its pictures at the moments
 * the program names, each beside the same view without its people, so that an empty one is found
 * out. `tools/characters/gallery.shots.mjs` lays them out on sheets, through `composeSheet`.
 */
import type { GalleryStage } from './stage';
import { STEP } from './stage';
import type { CharacterAnimator } from '../../../game/animation';
import type { Program } from './program';

type AnimatorState = Pick<
  CharacterAnimator['state'],
  'base' | 'action' | 'baseClip' | 'actionClip'
>;

export interface Shot {
  /** What the first of the people is doing. */
  caption: string;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Where the people stand in it (px). */
  names: { label: string; x: number }[];
  /** The share of its own box the least visible of the people fills. */
  least: number;
  who: string;
}

/** A person less visible than this in its box is missing. */
export const LEAST = 0.05;

/** An animator's states and the clip it plays, in a line. */
export function doing(s: AnimatorState): string {
  const what = s.action === 'none' ? s.base : `${s.base}, ${s.action}`;
  const clip = s.actionClip ?? s.baseClip;
  return clip ? `${what}, ${clip}` : what;
}

export const shotCount = (p: Program): number =>
  p.beats.reduce((n, b) => n + (b.pictures?.length ?? 0), 0);

/** Takes a view's pictures; the people must stand at the start. */
export async function takeShots(stage: GalleryStage, w: number, h: number): Promise<Shot[]> {
  const out: Shot[] = [];
  const first = stage.people[0];
  const { player } = first;
  const total = shotCount(player.program);
  let beat = -1;
  let next = 0;
  // No program is longer than a minute.
  for (let i = 0; i < 60 / STEP && player.rounds === 0 && out.length < total; i++) {
    stage.step(STEP);
    if (player.index !== beat) {
      beat = player.index;
      next = 0;
    }
    const { label, pictures = [] } = player.beat;
    if (next >= pictures.length || player.time < pictures[next] + 0.5 * STEP) continue;
    // Two moments within one step make one picture.
    while (next < pictures.length && player.time >= pictures[next] + 0.5 * STEP) next++;
    const pixels = await stage.capture(w, h);
    const bare = await stage.capture(w, h, false);
    const { state } = first.figure.animator;
    const places = stage.taken;
    let least = 1;
    let who = '';
    for (const p of places) {
      const share = differing(pixels, bare, w, h, p);
      if (share >= least) continue;
      least = share;
      who = p.label;
    }
    const what = doing(state);
    out.push({
      caption: `${label} ${player.time.toFixed(2)} s | ${what}`,
      pixels,
      names: places,
      least,
      who,
    });
  }
  return out;
}

/** The share of a person's box in which the two pictures differ. */
export function differing(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  h: number,
  box: { x: number; top: number; bottom: number; half: number },
): number {
  const [x0, x1] = [Math.max(0, Math.floor(box.x - box.half)), Math.min(w, box.x + box.half)];
  const [y0, y1] = [Math.max(0, Math.floor(box.top)), Math.min(h, box.bottom)];
  let off = 0;
  let all = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      all++;
      if (
        Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) >
        24
      )
        off++;
    }
  return all === 0 ? 0 : off / all;
}

export interface SheetRow {
  title: string;
  note: string;
  shots: Shot[];
}

/** One contact sheet: each view's title over its pictures, `columns` side by side. */
export function composeSheet(
  heading: string,
  rows: readonly SheetRow[],
  o: { w: number; h: number; columns: number },
): HTMLCanvasElement {
  const { w, h, columns } = o;
  const [line, foot, gap] = [30, 20, 6];
  const tall = (r: SheetRow) => line + Math.ceil(r.shots.length / columns) * (h + foot);
  const canvas = document.createElement('canvas');
  canvas.width = columns * (w + gap) + gap;
  canvas.height = 44 + rows.reduce((s, r) => s + tall(r), 0) + gap;
  const c = canvas.getContext('2d')!;
  const font = (px: number, bold = false) => `${bold ? '600 ' : ''}${px}px ui-monospace, monospace`;
  c.fillStyle = '#101214';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.textBaseline = 'middle';
  const text = (s: string, x: number, y: number, color: string, f: string, most?: number) => {
    c.font = f;
    c.fillStyle = color;
    c.fillText(s, x, y, most);
  };
  text(heading, gap, 22, '#ffb347', font(18, true));
  let y = 44;
  for (const r of rows) {
    text(r.title, gap, y + line / 2, '#f2f2f2', font(16, true));
    const after = c.measureText(r.title).width + 24;
    text(r.note, gap + after, y + line / 2, '#b9c0c8', font(13));
    r.shots.forEach((s, i) => {
      const x = gap + (i % columns) * (w + gap);
      const top = y + line + Math.floor(i / columns) * (h + foot);
      c.putImageData(new ImageData(s.pixels, w, h), x, top);
      text(s.caption, x + 2, top + h + foot / 2, '#d5dade', font(11), w - 4);
      if (i > 0) return;
      c.textAlign = 'center';
      for (const n of s.names) text(n.label, x + n.x, top + 9, '#10181c', font(11));
      c.textAlign = 'start';
    });
    y += tall(r);
  }
  return canvas;
}
