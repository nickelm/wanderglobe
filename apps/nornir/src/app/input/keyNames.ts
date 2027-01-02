/**
 * What a key is called on the player's own keyboard. A binding is of a place on it
 * (`KeyboardEvent.code`); a browser that tells the layout (Chromium) gives the letter printed there,
 * and elsewhere it is the American one.
 */
const NAMES: Readonly<Record<string, string>> = {
  Minus: '−',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  IntlBackslash: '<',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  NumLock: 'Num Lock',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

let layout: ReadonlyMap<string, string> | null = null;

/** Asks the browser for the keyboard's layout, where it tells. Never rejects. */
export async function readLayout(): Promise<void> {
  const { keyboard } = navigator as unknown as {
    keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> };
  };
  try {
    layout = (await keyboard?.getLayoutMap?.()) ?? null;
  } catch {
    // The American names stand.
  }
}

export function keyName(code: string): string {
  const own = layout?.get(code);
  if (own) return own.toUpperCase();
  if (code.startsWith('Mouse')) return code.replace('Mouse', 'Mouse ');
  return NAMES[code] ?? code.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad/, 'Num ');
}

/** Keys as a bind has them (`comboOf`), as one reads them: `Shift E`. */
export const comboName = (keys: string): string => {
  const parts = keys.split('+');
  return [...parts.slice(0, -1), keyName(parts.at(-1)!)].join(' ');
};
