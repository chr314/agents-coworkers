/**
 * Copies the plugins the package hands out into assets/: the Claude Code
 * marketplace with its plugins (installed from here when GitHub cannot be
 * reached) and the OpenCode plugin folder, with the core as built in
 * packages/core/dist. Run before packing.
 */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { copyCore } from '../../../scripts/compile.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const assets = fileURLToPath(new URL('../assets/', import.meta.url));

// Tests, type checks, the editor's type setup, installed modules and a local build of the core stay in the repository.
const filter = (path: string) =>
  !/\.(test|check)\.tsx?$|tsconfig\.json$|[\\/]node_modules([\\/]|$)|[\\/]\.claude-plugin[\\/]types([\\/]|$)|plugins[\\/]opencode[\\/]core([\\/]|$)|\.gitignore$/.test(
    path,
  );

rmSync(assets, { recursive: true, force: true });
mkdirSync(assets, { recursive: true });
cpSync(`${root}.claude-plugin`, `${assets}claude/.claude-plugin`, { recursive: true });
cpSync(`${root}plugins/claude`, `${assets}claude/plugins/claude`, { recursive: true, filter });
cpSync(`${root}plugins/claude-mcp`, `${assets}claude/plugins/claude-mcp`, { recursive: true });
cpSync(`${root}plugins/opencode`, `${assets}opencode`, { recursive: true, filter });
copyCore(`${root}packages/core/dist`, `${assets}opencode/core`);
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/')))
  console.log(`assets written to ${assets}`);
