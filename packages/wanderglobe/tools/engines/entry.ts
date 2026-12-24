/**
 * The program `compare.mjs` runs in every engine, bundled into one classic script. It reads
 * `globalThis.ENGINE_RUN`, which `compare.mjs` writes before it, and prints one line per
 * fingerprint: the stage, the name, the value and the stage's milliseconds, between tabs. Lines
 * that start with `#` are remarks.
 */
import './shims';
import { GENERATOR_VERSION } from '../../src/world/worldStore';
import { unpack } from './pack';
import { runStages } from './stages';
import type { EngineDump } from './stages';

interface EngineRun {
  /** The dump's files, `dump.json` and `dump.bin`: paths, or addresses in a page. */
  text: string;
  bytes: string;
  isolated: boolean;
  /** Reads a file, where only the script itself can (`require` is not a global). */
  read?: (path: string) => Uint8Array;
}

/** A file's bytes, by whatever this shell has. */
function shellBytes(path: string): Uint8Array {
  const g = globalThis as unknown as {
    /** SpiderMonkey's. */
    os?: { file?: { readFile(path: string, type: 'binary'): Uint8Array } };
    /** JavaScriptCore's: bytes with 'binary', which older ones do not know. */
    read?: (path: string, type?: 'binary') => Uint8Array | string;
    readFile?: (path: string) => Uint8Array | ArrayBuffer | string;
  };
  if (g.os?.file?.readFile) return g.os.file.readFile(path, 'binary');
  for (const got of [() => g.read?.(path, 'binary'), () => g.readFile?.(path)]) {
    const raw = got();
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (raw && typeof raw !== 'string') return raw;
  }
  throw new Error('This shell has no way known here to read a file as bytes');
}

/** The text of ASCII bytes; `dump.preview.ts` writes the rest as escapes. */
function ascii(bytes: Uint8Array): string {
  let out = '';
  for (let at = 0; at < bytes.length; at += 8192)
    out += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return out;
}

async function main(
  run: EngineRun,
  bytesOf: (path: string) => Uint8Array | Promise<Uint8Array>,
  print: (line: string) => void,
): Promise<void> {
  try {
    const text = ascii(await bytesOf(run.text));
    // A copy: the arrays want a buffer of their own, on a word's edge.
    const bytes = Uint8Array.from(await bytesOf(run.bytes));
    const dump = unpack({ text, bytes }) as EngineDump;
    if (dump.version !== GENERATOR_VERSION)
      print(`# the dump is generator ${dump.version}'s, the code is ${GENERATOR_VERSION}`);
    await runStages(
      dump,
      run.isolated,
      ({ stage, name, value, ms }) =>
        print([stage, name, value, ms === undefined ? '' : ms.toFixed(0)].join('\t')),
      (text) => print(`# ${text}`),
    );
    print('done');
  } catch (err) {
    print(`# failed: ${String(err)}\n${(err as Error).stack ?? ''}`.replace(/\n/g, '\n# '));
  }
}

const here = globalThis as unknown as {
  ENGINE_RUN?: EngineRun;
  engineMain?: typeof main;
  document?: unknown;
  print?: (line: string) => void;
};
// A page calls it itself, with a way to fetch.
here.engineMain = main;
if (here.document === undefined && here.ENGINE_RUN)
  void main(
    here.ENGINE_RUN,
    here.ENGINE_RUN.read ?? shellBytes,
    here.print ?? ((line) => console.log(line)),
  );
