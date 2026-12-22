import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// What keeps CI honest, checked by CI itself.

const root = join(import.meta.dir, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const workflows = readdirSync(join(root, '.github/workflows')).map((file) => `.github/workflows/${file}`);

type Step = { uses?: string; with?: Record<string, unknown> };
type Job = { steps?: Step[]; uses?: string; 'timeout-minutes'?: number };
const jobsOf = (path: string) => Object.entries((Bun.YAML.parse(read(path)) as { jobs: Record<string, Job> }).jobs);

test('the image runs the Bun of package.json, each stage pinned to its exact image', () => {
  const bun = JSON.parse(read('package.json')).packageManager.replace('bun@', '');
  const from = [...read('Dockerfile').matchAll(/^FROM (\S+)/gm)].map((m) => m[1]);
  expect(from).toHaveLength(2);
  for (const image of from)
    expect(image).toMatch(new RegExp(`^oven/bun:${bun.replaceAll('.', '\\.')}(-slim)?@sha256:[a-f0-9]{64}$`));
});

test('every action is pinned to a commit, and Bun comes from package.json', () => {
  for (const path of workflows)
    for (const [name, job] of jobsOf(path))
      for (const step of job.steps ?? []) {
        if (!step.uses) continue;
        expect([path, name, step.uses]).toEqual([path, name, expect.stringMatching(/^[\w-]+\/[\w-]+@[a-f0-9]{40}$/)]);
        if (step.uses.startsWith('oven-sh/setup-bun@'))
          expect(step.with).toEqual({ 'bun-version-file': 'package.json' });
      }
});

test('every job has a time limit, and no checkout keeps the token on disk', () => {
  for (const path of workflows)
    for (const [name, job] of jobsOf(path)) {
      if (job.uses) continue;
      expect([path, name, typeof job['timeout-minutes']]).toEqual([path, name, 'number']);
      for (const step of job.steps ?? [])
        if (step.uses?.startsWith('actions/checkout@'))
          expect([path, name, step.with?.['persist-credentials']]).toEqual([path, name, false]);
    }
});

test('the packages CI packs are the ones a release publishes', () => {
  const packed = read('scripts/ci/pack.sh')
    .match(/for package in ([^;]+);/)![1]!
    .split(' ');
  const names = packed.map((dir) => JSON.parse(read(`${dir}/package.json`)).name);
  expect(read('.github/workflows/release.yml')).toContain(`for name in ${names.join(' ')};`);
});
