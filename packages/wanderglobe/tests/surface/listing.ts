/**
 * The published surface (WP-2.136): every entry of the package's exports map
 * and the names it exports, read from the type checker so that types count
 * as surely as values and no entry is evaluated (the dev pages run on import).
 * `contract.test.ts` holds the listing against `entries.txt` beside it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const PACKAGE = resolve(import.meta.dirname, '../..');

/**
 * Each published entry with the source file it resolves to under the `wanderglobe:source`
 * condition (WP-2.137, D-790); `testing/*` expands to its helpers.
 */
export function publishedEntries(): { entry: string; file: string }[] {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as {
    name: string;
    exports: Record<string, Record<string, string>>;
  };
  const out: { entry: string; file: string }[] = [];
  for (const [key, conditions] of Object.entries(manifest.exports)) {
    const target = conditions['wanderglobe:source'];
    if (!target) throw new Error(`surface: ${key} has no wanderglobe:source`);
    const name = manifest.name + key.slice(1);
    if (key.includes('*')) {
      const [before, after] = target.split('*');
      const folder = join(PACKAGE, dirname(before + 'x'));
      for (const f of readdirSync(folder).sort()) {
        if (!f.endsWith(after)) continue;
        const stem = f.slice(0, f.length - after.length);
        out.push({ entry: name.replace('*', stem), file: join(folder, f) });
      }
    } else out.push({ entry: name, file: join(PACKAGE, target) });
  }
  return out;
}

/**
 * One line per entry, then its exported names indented beneath it, types marked
 * `type`, in code-point order so the listing is the same on every machine.
 */
export function surfaceListing(): string {
  const entries = publishedEntries();
  const scripts = entries.filter((e) => e.file.endsWith('.ts'));
  const config = ts.getParsedCommandLineOfConfigFile(
    join(PACKAGE, 'tsconfig.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
  );
  if (!config) throw new Error('surface: no tsconfig');
  const program = ts.createProgram({
    rootNames: scripts.map((e) => e.file),
    options: { ...config.options, noEmit: true },
  });
  const checker = program.getTypeChecker();
  const lines: string[] = [];
  for (const { entry, file } of entries) {
    if (!file.endsWith('.ts')) {
      lines.push(`${entry} (asset)`);
      continue;
    }
    const source = program.getSourceFile(file);
    const symbol = source && checker.getSymbolAtLocation(source);
    const names = symbol
      ? checker.getExportsOfModule(symbol).map((s) => {
          const target = s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
          return target.flags & ts.SymbolFlags.Value ? s.name : `type ${s.name}`;
        })
      : [];
    const bare = (n: string) => n.replace(/^type /, '');
    names.sort((a, b) => (bare(a) < bare(b) ? -1 : bare(a) > bare(b) ? 1 : 0));
    lines.push(names.length ? entry : `${entry} (none)`);
    for (const n of names) lines.push(`  ${n}`);
  }
  return lines.join('\n') + '\n';
}
