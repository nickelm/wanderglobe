/** What the JavaScript shells lack of a browser and the world's code uses. Imported first. */
interface Shell {
  print?: (text: string) => void;
  performance?: { now(): number };
  console?: object;
  TextEncoder?: unknown;
}
const shell = globalThis as unknown as Shell;

if (typeof shell.performance?.now !== 'function')
  shell.performance = Object.assign(shell.performance ?? {}, { now: () => Date.now() });

if (typeof shell.console === 'undefined') {
  const say = (...parts: unknown[]) => shell.print?.(`# ${parts.map(String).join(' ')}`);
  shell.console = { log: say, info: say, warn: say, error: say, debug: say };
}

/** UTF-8, for the random streams' names (`core/rng.ts`). */
shell.TextEncoder ??= class {
  encode(text = ''): Uint8Array {
    const out: number[] = [];
    for (const c of text) {
      let code = c.codePointAt(0)!;
      if (code >= 0xd800 && code < 0xe000) code = 0xfffd;
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      else if (code < 0x10000)
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      else
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 63),
          0x80 | ((code >> 6) & 63),
          0x80 | (code & 63),
        );
    }
    return Uint8Array.from(out);
  }
};

export {};
