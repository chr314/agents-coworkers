/**
 * Builds the core and the npx package with tsc, each into its dist/, then gives the plugins their
 * copy of the core and writes the hook files from the adapters' tables:
 *
 *   packages/core/src  ->  packages/core/dist  ->  plugins/claude/core, plugins/opencode/core
 *   packages/cli/src   ->  packages/cli/dist
 *
 * plugins/claude/core is committed, because Claude Code installs that plugin straight from this
 * repository; a test fails while it is not what this would write. The rest is written when packed.
 *
 *   bun run compile
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeHooksJson } from '../packages/core/src/adapters/claude.ts';
import { codexHooks } from '../packages/core/src/adapters/codex.ts';

export const root = fileURLToPath(new URL('../', import.meta.url));
const CORE = join(root, 'packages/core');
const CLI = join(root, 'packages/cli');

/** Node takes .js for a module only below a package.json that says so: the copies of the core need their own. */
export const MODULE_PACKAGE = `${JSON.stringify({ type: 'module' })}\n`;

function tsc(project: string, outDir: string): void {
  rmSync(outDir, { recursive: true, force: true });
  const run = spawnSync(
    process.execPath,
    [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(project, 'tsconfig.build.json'), '--outDir', outDir],
    { cwd: project, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`tsc failed in ${relative(root, project)}:\n${run.stdout}${run.stderr}`);
}

export function copyCore(from: string, to: string): void {
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  writeFileSync(join(to, 'package.json'), MODULE_PACKAGE);
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const hookFiles = (): [string, string][] => [
  ['plugins/claude/hooks/hooks.json', json(claudeHooksJson(['./chat.tsx']))],
  ['plugins/codex/hooks.json', json({ hooks: codexHooks('node "/path/to/agents-coworkers/report.js" --tool codex') })],
];

/** Every file under `dir`, relative to it. */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

/** What the repository commits, path from the root -> text, from a fresh build of the core. */
export function committed(): Map<string, string> {
  const scratch = mkdtempSync(join(tmpdir(), 'acw-compile-'));
  try {
    tsc(CORE, join(scratch, 'dist'));
    copyCore(join(scratch, 'dist'), join(scratch, 'core'));
    const files = new Map<string, string>();
    for (const file of filesIn(join(scratch, 'core')))
      files.set(join('plugins/claude/core', file), readFileSync(join(scratch, 'core', file), 'utf8'));
    for (const [path, text] of hookFiles()) files.set(path, text);
    return files;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** packages/core/dist, then packages/cli/dist, which is typed against it. */
export function buildPackages(): void {
  tsc(CORE, join(CORE, 'dist'));
  tsc(CLI, join(CLI, 'dist'));
}

export function compile(): void {
  buildPackages();
  copyCore(join(CORE, 'dist'), join(root, 'plugins/claude/core'));
  copyCore(join(CORE, 'dist'), join(root, 'plugins/opencode/core'));
  for (const [path, text] of hookFiles()) writeFileSync(join(root, path), text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  compile();
  console.log('built packages/core and packages/cli, and the plugins’ copies of the core');
}
