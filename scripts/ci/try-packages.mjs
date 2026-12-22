// Installs the packed npm packages the way a teammate gets them, in an empty folder with nothing else
// from this repository, and runs them. Node only, no Bun: what teammates have.
//
//   node scripts/ci/try-packages.mjs <folder with the .tgz files>
//
// The reporter's --dry-run prints its event on stderr. With EXPECT_IMAGE set, `init` must write that image: the one the release published.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(import.meta.dirname, '../..');
const from = resolve(process.argv[2] ?? 'out/packages');
const scratch = mkdtempSync(join(tmpdir(), 'acw-try-'));
const home = join(scratch, 'home');
mkdirSync(home);
// A home of its own, so nothing here reads or changes the runner's settings.
const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home };
for (const name of ['AGENTS_COWORKERS_URL', 'AGENTS_COWORKERS_TOKEN']) delete env[name];

const manifest = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
const tarball = (dir) => {
  const { name, version } = manifest(join(repo, dir));
  const file = join(from, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`);
  if (!existsSync(file)) throw new Error(`${file} is missing`);
  return file;
};
const version = manifest(join(repo, 'packages/cli')).version;

function run(command, args, { cwd = scratch, input, stream = 'stdout' } = {}) {
  const r = spawnSync(command, args, { cwd, env, input, encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${r.status}):\n${r.stdout}${r.stderr}`);
  return r[stream];
}
const node = (args, options) => run(process.execPath, args, options);
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
  console.log(`ok: ${what}`);
};

function install(dir, files) {
  mkdirSync(dir);
  writeFileSync(join(dir, 'package.json'), '{"private":true}\n');
  // Our packages depend on each other by exact version: given here, none is fetched from npm.
  run('npm', ['install', '--no-audit', '--no-fund', ...files], { cwd: dir });
  return join(dir, 'node_modules');
}

try {
  const app = install(join(scratch, 'app'), [
    tarball('packages/core'),
    tarball('packages/cli'),
    tarball('packages/alias'),
  ]);
  const cli = join(app, '@agents-coworkers/cli');
  const bin = join(cli, manifest(cli).bin['agents-coworkers'] ?? Object.values(manifest(cli).bin)[0]);

  expect(node([bin, '--version']).trim() === version, `the CLI is ${version}`);
  expect(
    node([join(app, 'agents-coworkers/bin.js'), 'help']).startsWith(`agents-coworkers ${version}:`),
    'the short name runs it',
  );
  expect(node([bin, 'status']).includes('Not connected'), 'status works before connecting');

  const office = join(scratch, 'office');
  const image = process.env.EXPECT_IMAGE;
  node([bin, 'init', office, ...(image ? [] : ['--image', 'example.test/office:1'])]);
  const compose = readFileSync(join(office, 'docker-compose.yml'), 'utf8');
  expect(
    compose.includes(`image: ${image ?? 'example.test/office:1'}`),
    `init writes a compose file for ${image ?? 'the image given'}`,
  );
  expect(readFileSync(join(office, '.env'), 'utf8').includes('OFFICE_PORT='), 'and its .env');

  const codex = readFileSync(join(repo, 'packages/core/fixtures/codex.jsonl'), 'utf8').split('\n')[2];
  const reporter = join(app, '@agents-coworkers/core/dist/report.js');
  const event = JSON.parse(node([reporter, '--tool', 'codex', '--dry-run'], { input: codex, stream: 'stderr' }));
  expect(event.v === 1 && typeof event.ev === 'string', 'the reporter turns a Codex hook into an event');

  const copy = join(cli, 'assets/claude/plugins/claude/core/report.js');
  const claude = JSON.parse(
    node([copy, '--tool', 'claude', 'PreToolUse', '--dry-run'], {
      input: '{"session_id":"s","tool_name":"Bash","cwd":"/secret/project"}',
      stream: 'stderr',
    }),
  );
  expect(
    claude.ev === 'tool_start' && !JSON.stringify(claude).includes('secret'),
    "the Claude plugin's copy runs, and keeps the path to itself",
  );

  const opencode = join(
    install(join(scratch, 'opencode'), [tarball('plugins/opencode')]),
    '@agents-coworkers/opencode',
  );
  for (const file of ['server.js', 'tui.tsx', 'core/chat.js', 'core/adapters/opencode.js'])
    expect(existsSync(join(opencode, file)), `the OpenCode plugin has ${file}`);
  const { default: plugin } = await import(pathToFileURL(join(opencode, 'server.js')).href);
  expect(plugin?.id === 'agents-coworkers' && typeof plugin.setup === 'function', 'its status part loads in Node');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
