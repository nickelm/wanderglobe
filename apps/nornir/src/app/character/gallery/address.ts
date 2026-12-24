/**
 * The gallery's address (P-051): everything on show stands in the page's URL, so that a link
 * brings back the same people in the same pose. Headless.
 */
import { FRAME_CHOICES } from './cast';
import type { FrameChoice } from './cast';
import { GROUNDS } from './yard';

export interface GalleryAddress {
  /** `viewGroups`' ids; empty for the first of them. */
  view: string;
  /** Null: as the view would have it. */
  people: string | null;
  frame: FrameChoice | null;
  /** Shapes along the row (`shapesOf`): `bear`, `bear.black`, `none,bear`; null for no one's. */
  shape: string | null;
  /** Null, one build, or several side by side, each −1 to 1. */
  builds: number[] | null;
  outfit: string | null;
  weapon: string | null;
  drawn: boolean | null;
  ground: string | null;
  /** Where the time starts (s), and whether it stands there. */
  t: number;
  pause: boolean;
  speed: number;
  /** A level of detail for all, or null for the camera's own. */
  level: number | null;
  bones: boolean;
  sockets: boolean;
  /** The camera's turn against the view's own (degrees) and its nearness. */
  cam: readonly [yaw: number, pitch: number, zoom: number];
  /** Goes on to the next view after a round. */
  cycle: boolean;
  /** A crowd of so many is measured in place of the views; 0 for none. */
  bench: number;
}

export const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2] as const;
/** The dye table's rows bound a crowd (`dyes.ts`, `ROWS`). */
export const MOST = 120;

export const START: Readonly<GalleryAddress> = {
  view: '',
  people: null,
  frame: null,
  shape: null,
  builds: null,
  outfit: null,
  weapon: null,
  drawn: null,
  ground: null,
  t: 0,
  pause: false,
  speed: 1,
  level: null,
  bones: false,
  sockets: false,
  cam: [0, 0, 1],
  cycle: false,
  bench: 0,
};

const finite = (text: string | null, or: number, lo: number, hi: number): number => {
  const v = text === null || text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or;
};
const flag = (q: URLSearchParams, name: string): boolean => q.has(name) && q.get(name) !== '0';

export function readAddress(search: string): GalleryAddress {
  const q = new URLSearchParams(search);
  const builds = (q.get('build') ?? '')
    .split(',')
    .filter((b) => b.trim() !== '')
    .map((b) => finite(b, 0, -1, 1));
  const cam = (q.get('cam') ?? '').split(',');
  const frame = q.get('frame');
  return {
    view: q.get('view') ?? '',
    people: q.get('people') || null,
    frame: FRAME_CHOICES.find((f) => f === frame) ?? null,
    shape: q.get('shape') || null,
    builds: builds.length ? builds.slice(0, 5) : null,
    outfit: q.get('outfit') || null,
    weapon: q.get('weapon') || null,
    drawn: q.has('drawn') ? flag(q, 'drawn') : null,
    ground: GROUNDS.find((g) => g.id === q.get('ground'))?.id ?? null,
    t: finite(q.get('t'), 0, 0, 600),
    pause: flag(q, 'pause'),
    speed: finite(q.get('speed'), 1, 0.05, 4),
    level: q.has('level') ? Math.round(finite(q.get('level'), 0, 0, 2)) : null,
    bones: flag(q, 'bones'),
    sockets: flag(q, 'sockets'),
    cam: [
      finite(cam[0] ?? null, 0, -360, 360),
      finite(cam[1] ?? null, 0, -90, 90),
      finite(cam[2] ?? null, 1, 0.1, 4),
    ],
    cycle: flag(q, 'cycle'),
    bench: q.has('bench') ? Math.round(finite(q.get('bench'), 31, 1, MOST)) : 0,
  };
}

/** The query of an address, with only what differs from the start. */
export function writeAddress(a: GalleryAddress): string {
  const q: string[] = [];
  const put = (name: string, v: string | number) =>
    q.push(`${name}=${encodeURIComponent(v).replace(/%3A/g, ':').replace(/%2C/g, ',')}`);
  if (a.view) put('view', a.view);
  if (a.people) put('people', a.people);
  if (a.frame) put('frame', a.frame);
  if (a.shape) put('shape', a.shape);
  if (a.builds) put('build', a.builds.join(','));
  if (a.outfit) put('outfit', a.outfit);
  if (a.weapon) put('weapon', a.weapon);
  if (a.drawn !== null) put('drawn', a.drawn ? 1 : 0);
  if (a.ground) put('ground', a.ground);
  if (a.t > 0) put('t', Number(a.t.toFixed(3)));
  if (a.pause) put('pause', 1);
  if (a.speed !== 1) put('speed', a.speed);
  if (a.level !== null) put('level', a.level);
  if (a.bones) put('bones', 1);
  if (a.sockets) put('sockets', 1);
  const [yaw, pitch, zoom] = a.cam;
  if (yaw || pitch || zoom !== 1)
    put('cam', [yaw.toFixed(0), pitch.toFixed(0), Number(zoom.toFixed(2))].join(','));
  if (a.cycle) put('cycle', 1);
  if (a.bench) put('bench', a.bench);
  return q.join('&');
}
