/**
 * The editor of the group's script (WP-2.221, P-072): the text, what is wrong with it line by line, and
 * which rule each member did last. _Use it_ gives it to the group and keeps it in this browser. It
 * travels as a file or as a link that holds the text (`?script=`). A script is read as data and never
 * run (`game/group/script.ts`), so one from a stranger is safe to open.
 */
import { readScript, ruleText, SCRIPT, SCRIPT_WORDS, TANK_AND_ASSIST } from '../../game/group';
import type { Company } from '../../game/group';
import { panelButton } from './rows';

const KEY = 'nornir.proving.script';

/** A text as an address may hold it. */
export function scriptToLink(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The text an address holds; null where it holds none that can be read. */
export function scriptFromLink(link: string | null): string | null {
  if (!link || link.length > SCRIPT.length * 4) return null;
  try {
    const binary = atob(link.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class ScriptPanel {
  readonly el = el('section', 'pg-script');
  private readonly area = el('textarea', 'pg-script-text');
  private readonly says = el('div', 'pg-script-says');
  private readonly doing = el('div', 'pg-script-doing');
  private readonly lines = new Map<string, HTMLButtonElement>();

  constructor(
    private readonly company: Company,
    private readonly storage: () => Storage | null,
    link: string | null,
  ) {
    this.el.hidden = true;
    this.area.spellcheck = false;
    this.area.maxLength = SCRIPT.length;
    this.area.setAttribute('aria-label', 'The group’s script');
    this.area.addEventListener('input', () => this.check());
    // What is typed here is no key of the game's.
    for (const type of ['keydown', 'keyup'] as const)
      this.el.addEventListener(type, (e) => e.stopPropagation());
    const head = el('div', 'pg-script-head');
    head.append(
      el('strong', '', 'Group script'),
      panelButton('Close', 'Closes the editor', () => this.toggle()),
    );
    const file = el('input', '');
    file.type = 'file';
    file.accept = '.txt,text/plain';
    file.hidden = true;
    file.addEventListener('change', () => {
      const [f] = file.files ?? [];
      // Four bytes a character at the most.
      if (f && f.size <= SCRIPT.length * 4) void f.text().then((t) => this.write(t));
      else if (f) this.tell('That file is too long for a script');
      file.value = '';
    });
    const row = el('div', 'pg-script-row');
    row.append(
      panelButton('Use it', 'Gives it to the group and keeps it in this browser', () => this.use()),
      panelButton('First plan', 'Tank and assist, as it comes with the game', () =>
        this.write(TANK_AND_ASSIST.text),
      ),
      panelButton('Link', 'Copies a link that holds the script', () => this.copy()),
      panelButton('Save', 'Saves it as a file', () => this.save()),
      panelButton('Open', 'Reads it from a file', () => file.click()),
      file,
    );
    const help = el('details', 'pg-script-help');
    help.append(el('summary', '', 'What one may write'));
    for (const [word, all] of Object.entries(SCRIPT_WORDS))
      help.append(el('p', '', `${word}: ${all.join(' · ')}`));
    this.el.append(head, this.area, this.says, row, this.doing, help);

    const kept = scriptFromLink(link) ?? this.kept();
    this.write(kept ?? TANK_AND_ASSIST.text);
    if (kept !== null) this.company.plan = readScript(kept, TANK_AND_ASSIST).plan;
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
  }

  /** Each frame: the rule that each member last did, while the editor is open. */
  update(): void {
    if (this.el.hidden) return;
    const { members } = this.company;
    for (const [id, b] of this.lines)
      if (!members.some((m) => m.id === id)) {
        b.remove();
        this.lines.delete(id);
      }
    for (const { id, fighter } of members) {
      let b = this.lines.get(id);
      if (!b) {
        b = panelButton('', 'Shows the rule in the text', () => this.show(id));
        this.lines.set(id, b);
        this.doing.append(b);
      }
      const did = this.company.did(id);
      const at = did?.line ? `${did.line}: ` : '';
      const text = `${fighter.name} · ${did ? at + ruleText(did) : 'nothing yet'}`;
      if (b.textContent !== text) b.textContent = text;
    }
  }

  private write(text: string): void {
    this.area.value = text;
    this.check();
  }

  private tell(text: string): void {
    this.says.textContent = text;
  }

  /** Says what is not understood. */
  private check(): ReturnType<typeof readScript> {
    const read = readScript(this.area.value, TANK_AND_ASSIST);
    const { errors } = read;
    this.says.classList.toggle('pg-wrong', errors.length > 0);
    const more = errors.length > 4 ? [`and ${errors.length - 4} more`] : [];
    this.tell(
      errors.length
        ? [...errors.slice(0, 4).map((e) => `Line ${e.line}: ${e.says}`), ...more].join('\n')
        : 'Every line is understood',
    );
    return read;
  }

  private use(): void {
    const { plan, errors } = this.check();
    this.company.plan = plan;
    try {
      this.storage()?.setItem(KEY, this.area.value);
    } catch {
      // Kept for this visit only.
    }
    const left = errors.length
      ? `, without ${errors.length === 1 ? 'the line' : `the ${errors.length} lines`} it does not understand`
      : '';
    this.tell(`The group fights by “${plan.name}”${left}`);
  }

  private kept(): string | null {
    try {
      return this.storage()?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  }

  private copy(): void {
    const url = new URL(location.href);
    url.searchParams.set('script', scriptToLink(this.area.value));
    const { clipboard } = navigator;
    if (!clipboard) return this.tell('This browser gives no clipboard: save it as a file');
    clipboard.writeText(url.href).then(
      () => this.tell('The link is copied'),
      () => this.tell('The link could not be copied: save it as a file'),
    );
  }

  private save(): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([this.area.value], { type: 'text/plain' }));
    a.download = 'group-script.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** Marks the line a member last did, where it stands in this text. */
  private show(id: string): void {
    const line = this.company.did(id)?.line;
    if (!line) return;
    const all = this.area.value.split('\n');
    const from = all.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    this.area.focus();
    this.area.setSelectionRange(from, from + (all[line - 1]?.length ?? 0));
  }
}
