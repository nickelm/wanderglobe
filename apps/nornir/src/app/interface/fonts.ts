/**
 * The interface's fonts (D-1509): Alegreya Sans for all text and Alegreya for titles, both under the SIL
 * Open Font License (`assets/fonts/`, `assets/PROVENANCE.md`). They are fetched as the interface opens;
 * until they are there, and without them, a face of the system stands in.
 */
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const EXTENDED =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

const FACES: readonly [family: string, file: string, weight: string][] = [
  ['Alegreya Sans', 'alegreya-sans', '500'],
  ['Alegreya Sans', 'alegreya-sans', '700'],
  ['Alegreya Sans', 'alegreya-sans', '800'],
  ['Alegreya', 'alegreya', '700'],
];

/** Fetches them. Never rejects. */
export async function loadFonts(): Promise<void> {
  const all = FACES.flatMap(([family, file, weight]) =>
    [
      ['latin', LATIN],
      ['latin-ext', EXTENDED],
    ].map(([part, unicodeRange]) => {
      const url = `${import.meta.env.BASE_URL}fonts/${file}-${part}-${weight}-normal.woff2`;
      const face = new FontFace(family, `url(${url})`, { weight, unicodeRange, display: 'swap' });
      document.fonts.add(face);
      return { face, now: part === 'latin' };
    }),
  );
  // The rest is fetched by the browser once a name has such a letter.
  await Promise.allSettled(all.filter((f) => f.now).map((f) => f.face.load()));
}
