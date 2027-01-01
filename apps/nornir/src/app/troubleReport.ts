/**
 * The trouble log as a file (WP-2.122, D-715): its entries as review places, in the form
 * `appendReviewPlace` merges into the engine's committed list, each with the `?goto=` that puts
 * the body there in its line.
 */
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { appendReviewPlace, eyeOf } from '@nickelm/wanderglobe/dev';
import type { ReviewFile } from '@nickelm/wanderglobe/dev';
import { bodyGoto } from '../game/character/trouble';
import type { Trouble, TroubleKind } from '../game/character/trouble';

const NAMES: Record<TroubleKind, string> = {
  stuck: 'stuck',
  slide: 'a slide on a path',
  block: 'blocked on open ground',
  fall: 'through the ground',
  lift: 'lifted out of the ground',
};

/** The review file of a log: one place per entry, the eye at the body's head, looking its way. */
export function troubleReview(
  seed: WorldSeed,
  entries: readonly Trouble[],
  date: string,
): ReviewFile {
  let file: ReviewFile = {
    description: `The trouble log of world ${seed} (WP-2.122, D-715): merge with appendReviewPlace.`,
    places: [],
  };
  const n: Partial<Record<TroubleKind, number>> = {};
  for (const t of entries) {
    n[t.kind] = (n[t.kind] ?? 0) + 1;
    file = appendReviewPlace(file, {
      seed: String(seed),
      package: 'WP-2.122',
      date,
      name: `trouble: ${NAMES[t.kind]} ${n[t.kind]}`,
      look: `${t.note}${t.count > 1 ? `, ${t.count} times` : ''}; the body there: ?seed=${seed}&goto=${bodyGoto(t)}`,
      eye: eyeOf(t.spot, t.heading, -0.35, 2.5),
    });
  }
  return file;
}

/** Hands `file` to the browser as a download. */
export function downloadJson(name: string, file: unknown): void {
  downloadText(name, JSON.stringify(file, null, 2));
}

/** Hands `text` to the browser as a download. */
export function downloadText(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
