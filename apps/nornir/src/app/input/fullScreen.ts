/**
 * The full screen, and the browser's own keys (P-084). Some browsers change tabs with Ctrl and a number,
 * the keys of the second bar. In full screen Chromium's hand such keys to a page that asks
 * (`keyboard.lock`). Elsewhere nothing can be asked beforehand: `TabWatch` notices a page that is
 * left with Ctrl down, so that Shift with the numbers can be offered.
 */
interface LockingKeyboard {
  lock?(codes?: readonly string[]): Promise<void>;
  unlock?(): void;
}

const keyboard = (): LockingKeyboard | undefined =>
  typeof navigator === 'undefined'
    ? undefined
    : (navigator as unknown as { keyboard?: LockingKeyboard }).keyboard;

/** What a hand in a fight comes to and a browser acts on. Escape clears the target; held, it ends the full screen. */
const LOCKED = [
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
  ...['KeyW', 'KeyN', 'KeyT', 'KeyR', 'KeyF', 'KeyD', 'KeyE', 'Tab', 'Escape'],
];

/** Whether the browser hands its keys to a page in full screen. */
export const canLockKeys = (): boolean => typeof keyboard()?.lock === 'function';

/** Into the full screen or out of it; has to come of a key or a click. */
export async function toggleFullScreen(): Promise<void> {
  if (!document.fullscreenElement) return enterFullScreen();
  try {
    keyboard()?.unlock?.();
    await document.exitFullscreen();
  } catch {
    // Left already.
  }
}

/** Into the full screen, soon after a key or a click. */
export async function enterFullScreen(): Promise<void> {
  if (document.fullscreenElement) return;
  try {
    await document.documentElement.requestFullscreen();
    await keyboard()?.lock?.(LOCKED);
  } catch {
    // Refused: the page stays as it is.
  }
}

/** Notices that the page was left with Ctrl held, and tells of it once when it is back. */
export class TabWatch {
  private ctrl = false;
  private left = false;
  private told = false;

  constructor(
    page: Pick<Window, 'addEventListener'>,
    doc: Pick<Document, 'addEventListener' | 'visibilityState'>,
    tell: () => void,
  ) {
    // Who presses Ctrl Tab, or opens a tab, means to go.
    page.addEventListener('keydown', (e) => {
      this.ctrl = (e.ctrlKey || /^Control/.test(e.code)) && !/^(Tab|KeyT|KeyN)$/.test(e.code);
    });
    page.addEventListener('keyup', (e) => {
      if (/^Control/.test(e.code)) this.ctrl = false;
    });
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') {
        this.left = this.ctrl;
        this.ctrl = false;
      } else if (this.left && !this.told) {
        this.told = true;
        tell();
      }
    });
  }
}
