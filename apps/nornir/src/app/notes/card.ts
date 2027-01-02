/**
 * A note as one picture for the clipboard (Niklas, 2027-01-01: "Just a way to copy the view is probably
 * enough"): what was on the screen, and under it the words, the place and the link. A chat takes a pasted
 * picture and drops the text beside it, so the text stands in the picture.
 */
import type { Note } from './notes';

const CARD = { width: 1280, pad: 20, line: 26, font: '18px system-ui, sans-serif' } as const;

/** The text under the picture, broken where `measure` says a line is full (px). */
export function cardLines(
  { text, where, hour, hero, view }: Pick<Note, 'text' | 'where' | 'hour' | 'hero' | 'view'>,
  measure: (s: string) => number,
  width: number,
): string[] {
  const broken = (s: string): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const whole of s.split(/\s+/).filter(Boolean)) {
      let word = whole;
      // A link is one word, longer than any line.
      while (measure(word) > width) {
        if (line) lines.push(line);
        line = '';
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > width) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      const longer = line ? `${line} ${word}` : word;
      if (line && measure(longer) > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return line ? [...lines, line] : lines;
  };
  return [text, [hero, where, hour].filter(Boolean).join(' · '), view].flatMap(broken);
}

/** The card as a PNG. */
export async function noteCard(note: Note): Promise<Blob> {
  const image = note.picture
    ? await createImageBitmap(await (await fetch(note.picture)).blob())
    : null;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  pen.font = CARD.font;
  const width = image?.width ?? CARD.width;
  const lines = cardLines(note, (s) => pen.measureText(s).width, width - 2 * CARD.pad);
  const top = image?.height ?? 0;
  canvas.width = width;
  canvas.height = top + lines.length * CARD.line + 2 * CARD.pad;
  pen.fillStyle = '#ffffff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  if (image) pen.drawImage(image, 0, 0);
  // A canvas forgets its font when its size changes.
  pen.font = CARD.font;
  pen.fillStyle = '#222222';
  pen.textBaseline = 'middle';
  lines.forEach((l, k) => pen.fillText(l, CARD.pad, top + CARD.pad + (k + 0.5) * CARD.line));
  return new Promise((done, failed) =>
    canvas.toBlob((b) => (b ? done(b) : failed(new Error('no picture'))), 'image/png'),
  );
}
