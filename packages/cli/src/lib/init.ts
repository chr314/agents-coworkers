import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Context, writeFileAtomic } from './common.ts';

export type InitOptions = {
  dir?: string;
  name?: string;
  open?: boolean;
  port?: number;
  image?: string;
  force?: boolean;
};

export const SERVER_NAME = 'agents-coworkers';

/** What Docker Compose takes for a project name. */
const isProjectName = (name: string) => /^[a-z0-9][a-z0-9_-]{0,62}$/.test(name);

/** Compose names the volume after the project: `<name>_office-data`. */
export const volumeOf = (name: string): string => `${name}_office-data`;

export function composeFile(image: string, name = SERVER_NAME): string {
  return `# One agents-coworkers server: its offices, their displays, and a volume for its data.
#
#   docker compose up -d
#   docker compose logs office        # the one-time admin link is in the log
#
# Offices, rooms and people are managed in the browser; see the project's docs/configuration.md.

# Fixed, so that the data stays in the volume ${volumeOf(name)} wherever this folder is or
# whatever it is called. A second server on the same computer needs a name of its own.
name: ${name}

services:
  office:
    image: ${image}
    restart: unless-stopped
    env_file: .env
    environment:
      PORT: 3000
      DATA_DIR: /data
      # So that the links in the log name the port below.
      PUBLISHED_PORT: "\${OFFICE_PORT:-3000}"
    ports:
      # This computer only, unless OFFICE_BIND says otherwise: the port speaks plain http.
      - "\${OFFICE_BIND:-127.0.0.1}:\${OFFICE_PORT:-3000}:3000"
    volumes:
      - office-data:/data
    # It needs no privileges.
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    # Without a limit the log can fill the disk. Podman does not know Docker's "local" driver.
    logging:
      driver: json-file
      options:
        max-size: 10m
        max-file: "3"

volumes:
  office-data:
`;
}

export function envFile({ open, port }: { open: boolean; port: number }): string {
  return `# Made by npx agents-coworkers init.

# The port on this machine.
OFFICE_PORT=${port}

# Who can reach that port: this computer only. For others, put a reverse proxy with https in front of it.
# 0.0.0.0 opens it to the network, where tokens and sign-ins can then be read on the way.
# OFFICE_BIND=0.0.0.0

# The address people reach the server at; links the server prints and hands out use it.
# PUBLIC_URL=https://office.example.com

# "single": one office. "open": anyone may make an office on the front page (read docs/offices.md first).
OFFICES=${open ? 'open' : 'single'}

# Behind a reverse proxy, so limits per address see the real address.
# TRUST_PROXY=1

# Fill the office with pretend sessions, to see it work before anyone has connected. Remove when done.
# DEMO=1
`;
}

export function init(
  ctx: Pick<Context, 'out' | 'home'>,
  { dir, name = SERVER_NAME, open = false, port = 3000, image, force = false }: InitOptions = {},
): { compose: string; env: string } {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('--port needs a number from 1 to 65535.');
  if (!isProjectName(name))
    throw new Error('--name takes lowercase letters, digits, - and _, starting with a letter or digit.');
  if (!image) {
    throw new Error(
      "Say which image to run, e.g. --image ghcr.io/chr314/agents-coworkers:latest (the project's release workflow publishes it there).",
    );
  }
  const target = resolve(dir ?? join(ctx.home, name === SERVER_NAME ? SERVER_NAME : `${SERVER_NAME}-${name}`));
  const compose = join(target, 'docker-compose.yml');
  const env = join(target, '.env');
  for (const file of [compose, env]) {
    if (existsSync(file) && !force)
      throw new Error(`${file} exists already: left alone. Use another folder, or --force to replace it.`);
  }
  writeFileAtomic(compose, composeFile(image, name));
  writeFileAtomic(env, envFile({ open, port }), 0o600);

  ctx.out(`Wrote ${compose}`);
  ctx.out(`Wrote ${env} (readable by you only)`);
  ctx.out(`Its data:      the Docker volume ${volumeOf(name)}, kept when the container goes`);
  ctx.out('');
  ctx.out(`Start it:      cd ${target} && docker compose up -d`);
  ctx.out('Then:          docker compose logs office');
  ctx.out('               The log has a one-time link: open it to become the admin and make the first invite.');
  if (open) ctx.out(`Front page:    http://localhost:${port}/  (anyone can make an office there)`);
  ctx.out('');
  ctx.out('Only this computer can reach it. For everybody else put it behind HTTPS, and set PUBLIC_URL and');
  ctx.out('TRUST_PROXY=1 in .env.');
  return { compose, env };
}
