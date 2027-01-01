/**
 * Leaving a note while one plays (WP-3.37): F2 takes the picture and opens one line to write in. Ctrl Enter
 * keeps it and copies it as one picture, to paste into a chat.
 */
import type { LogPage } from '../../game/hero';
import { newSaveId } from '../saves';
import { noteCard } from './card';
import { NOTE_VERSION, notesPage, NoteStore } from './notes';
import type { Note } from './notes';
import { framePicture } from './picture';
import './notes.css';

export { NOTE_STORE } from './notes';

export interface NotesHost {
  device: GPUDevice;
  canvas: HTMLCanvasElement;
  /** What the place, the hour and the hero are now. */
  told(): Pick<Note, 'view' | 'where' | 'hour' | 'hero'>;
  /** What the hero's log book says of the evening. */
  log(): readonly LogPage[];
  /** The line is open: the keys are its own. */
  listen(on: boolean): void;
  save(name: string, text: string, type: string): void;
  say(text: string): void;
  /** The start screen's box for them. */
  box: HTMLElement;
}

export class Notes {
  private readonly line = document.createElement('form');
  private readonly text = document.createElement('input');
  private readonly count = document.createElement('div');
  private readonly send = document.createElement('button');
  private readonly clear = document.createElement('button');
  private draft: (Omit<Note, 'text'> & { taking: Promise<string> }) | null = null;
  /** Resolves with the next frame drawn, while the canvas still holds it. */
  private wanted: ((picture: string) => void) | null = null;

  constructor(
    private readonly host: NotesHost,
    private readonly store = new NoteStore(),
  ) {
    this.line.className = 'wg-panel wg-note-line';
    this.line.hidden = true;
    this.text.type = 'text';
    this.text.maxLength = 1000;
    this.text.placeholder = 'A note about what you see';
    this.text.setAttribute('aria-label', 'A note about what you see');
    const words = document.createElement('div');
    words.className = 'wg-note';
    words.textContent =
      'Enter keeps it with a picture and the place; Ctrl Enter also copies it, to paste into a chat; Esc leaves it.';
    this.line.append(this.text, words);
    this.line.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.keep();
    });
    this.line.addEventListener('keydown', (e) => {
      // Nothing typed here is a key of the game's.
      e.stopPropagation();
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.keep(true);
      }
    });
    document.body.append(this.line);

    this.count.className = 'wg-note wg-save-text';
    this.send.textContent = 'Save to a file';
    this.send.addEventListener('click', () => void this.toFile());
    this.clear.textContent = 'Clear';
    let armed = 0;
    this.clear.addEventListener('click', () => {
      if (!armed) {
        this.clear.textContent = 'Clear all?';
        armed = window.setTimeout(() => {
          armed = 0;
          this.clear.textContent = 'Clear';
        }, 3000);
        return;
      }
      void this.store.clear().then(() => this.tell());
    });
    const row = document.createElement('div');
    row.className = 'wg-row';
    row.append(this.count, this.send, this.clear);
    host.box.append(row);
    void this.tell();
  }

  private async tell(): Promise<void> {
    const n = (await this.store.all().catch(() => [])).length;
    this.count.textContent = n
      ? `${n} ${n === 1 ? 'note' : 'notes'}`
      : 'F2 in the world leaves a note with a picture and the place.';
    this.send.hidden = this.clear.hidden = n === 0;
  }

  /** While the player writes, the world waits (D-1602). */
  get open(): boolean {
    return this.draft !== null;
  }

  /** Takes the picture of this moment and asks for the words. */
  begin(): void {
    if (this.draft) return;
    const at = Date.now() / 1000;
    this.draft = {
      v: NOTE_VERSION,
      id: newSaveId(at),
      at,
      ...this.host.told(),
      picture: '',
      taking: new Promise<string>((done) => {
        this.wanted = done;
        // A page that draws nothing gives no picture.
        window.setTimeout(() => done(''), 5000);
      }),
    };
    this.host.listen(true);
    this.line.hidden = false;
    this.text.value = '';
    this.text.focus();
  }

  private close(): void {
    this.draft = null;
    this.wanted = null;
    this.line.hidden = true;
    this.text.blur();
    this.host.listen(false);
  }

  private async keep(copy = false): Promise<void> {
    const { draft } = this;
    if (!draft) return;
    const text = this.text.value.trim();
    // The picture was asked for as the line opened: `wanted` is left for it.
    const { wanted } = this;
    this.close();
    this.wanted = wanted;
    const { taking, ...rest } = draft;
    const note = taking.then((picture): Note => ({ ...rest, text, picture }));
    // The browser lets a page write to the clipboard only within the key's own task: the card comes later.
    const copied = copy ? this.copy(note.then(noteCard)) : null;
    try {
      await this.store.put(await note);
      this.host.say(
        !copied
          ? 'Noted.'
          : (await copied)
            ? 'Noted, and copied: paste it into the chat.'
            : 'Noted. The clipboard refused the picture.',
      );
    } catch (e) {
      console.warn('The note could not be kept', e);
      this.host.say('The note could not be kept (see the console).');
    }
    await this.tell();
  }

  private async copy(card: Promise<Blob>): Promise<boolean> {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': card })]);
      return true;
    } catch (e) {
      console.warn('The note was not copied', e);
      return false;
    }
  }

  /** At the end of a frame, while the canvas still holds what was drawn. */
  drawn(): void {
    const { wanted } = this;
    if (!wanted) return;
    this.wanted = null;
    framePicture(this.host.device, this.host.canvas).then(wanted, (e: unknown) => {
      console.warn('No picture for the note', e);
      wanted('');
    });
  }

  private async toFile(): Promise<void> {
    const notes = await this.store.all();
    const day = new Date().toISOString().slice(0, 10);
    const app = location.origin + location.pathname;
    this.host.save(`nornir-notes-${day}.html`, notesPage(notes, app, this.host.log()), 'text/html');
  }
}
