import { defineConfig } from 'bumpp';

// `bun run release`: DEVELOPMENT.md, "Releasing". The tag it pushes starts .github/workflows/release.yml.
export default defineConfig({
  files: [
    'packages/*/package.json',
    'apps/*/package.json',
    'plugins/opencode/package.json',
    'plugins/*/.claude-plugin/plugin.json',
    'packages/protocol/src/api.ts',
    'docs/configuration.md',
    'docs/running.md',
    '.env.example',
  ],
  execute: 'bun run release:check',
  commit: '{tag}',
  // bun.lock too, which `bun install` changes. `prerelease` in package.json sees that nothing else is lying around.
  all: true,
});
