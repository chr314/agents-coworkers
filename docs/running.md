# Running a server

One server is one container, or one process, and a folder for its data. It is
one office by default; [offices.md](offices.md) is about having many. The
settings are in [configuration.md](configuration.md).

## In a hurry

```sh
npx agents-coworkers init
```

This makes the folder `~/agents-coworkers` with a Docker Compose file and its
settings, and says what to run next. Give a folder to put them elsewhere
(`init /srv/office`); the data stays in the same volume either way.

## Just for yourself

An office for your own agents, on your own computer. It needs Docker and Node.

```sh
npx agents-coworkers init
cd ~/agents-coworkers
docker compose up -d
docker compose logs office    # has a one-time link: open it and pick a username
```

Then make a connect link on the page "You" (`http://localhost:3000/settings`),
under "Computers", and run the command it shows:

```sh
npx agents-coworkers connect http://localhost:3000/connect/<code>
```

The next session you start in Claude Code, Codex or OpenCode walks in. The
server listens on this computer only, so nobody else can see it, and no
status leaves your computer. `docker compose down` in that folder stops it and keeps
its data.

## With Docker or Podman

`init` writes a Compose file and its settings for you. To write your own, or
without Node, use the published image. Podman runs the same one, and needs no
root.

<!-- tabs -->

### Docker

Save this as `compose.yaml`, in a folder such as `~/agents-coworkers`:

```yaml
name: agents-coworkers

services:
  office:
    image: ghcr.io/chr314/agents-coworkers:0.2.0
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      OFFICES: single # open: anyone may make an office
      # PUBLIC_URL: https://office.example.com
      # TRUST_PROXY: 1
    volumes:
      - office-data:/data
    # It needs no privileges.
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    # Without a limit the log can fill the disk.
    logging:
      driver: json-file
      options:
        max-size: 10m
        max-file: "3"

volumes:
  office-data:
```

Then, in that folder:

```sh
docker compose up -d
docker compose logs office    # the one-time admin link
```

To update it later: change the version in the file, then `docker compose up -d`.

### Podman

Podman leaves starting a server, and bringing it back after a reboot, to
systemd. Save this as `~/.config/containers/systemd/office.container`:

```ini
[Unit]
Description=agents-coworkers

[Container]
ContainerName=office
Image=ghcr.io/chr314/agents-coworkers:0.2.0
PublishPort=127.0.0.1:3000:3000
Volume=office-data:/data
Environment=OFFICES=single
# Environment=PUBLIC_URL=https://office.example.com
# Environment=TRUST_PROXY=1
# It needs no privileges.
DropCapability=ALL
NoNewPrivileges=true

[Service]
Restart=always
# The first start downloads the image.
TimeoutStartSec=900

[Install]
WantedBy=default.target
```

Then:

```sh
systemctl --user daemon-reload
systemctl --user start office
loginctl enable-linger        # keep it running while you are signed out
podman logs office            # the one-time admin link
```

To update it later: change the version in the file, then
`systemctl --user daemon-reload` and `systemctl --user restart office`.

A Compose file, yours or the one `init` writes, works too, with `podman-compose`
in place of `docker compose`.

<!-- /tabs -->

The other settings are in [configuration.md](configuration.md).

The first start prints a link, `http://localhost:3000/signin/<code>`. Open it,
pick a username, and you are the server's admin and an owner of its office. Then,
on `/main/settings`, make an invite link and send it round
([offices.md](offices.md#the-links)), and pair the wall screen under "Screens".

To see everything move before anyone has connected, start it with `DEMO=1`: a
pretend team works in every office (in memory, never in the database). For one
demo office beside the real ones, see [offices.md](offices.md#a-demo-office).

The port is open on this computer only. For everybody else, put a reverse proxy
with https in front, and set `PUBLIC_URL` and `TRUST_PROXY=1`. (With `init`, both
go in `.env`, where `OFFICE_BIND=0.0.0.0` opens the port to a network you trust,
over plain http.)

## Its data, and backups

Everything the server keeps, the database, uploaded pictures and offices' own
packs, is in one volume. With `init` it is `agents-coworkers_office-data`,
whatever the folder is called or wherever it is: the compose file names the
project (`name: agents-coworkers`), and Compose names the volume after it.
`docker compose down` keeps it; `docker compose down --volumes` deletes it.
The Compose file above has the same name; with Podman's systemd file it is
`office-data`. From this repository, `docker compose` names it after the folder
(`agents-coworkers_office-data` for a clone in a folder of that name).

To back it up, stop the server for the moment it takes, so the database is
copied whole:

<!-- tabs -->

### Backup with Docker

```sh
cd ~/agents-coworkers
docker compose stop
docker run --rm -v agents-coworkers_office-data:/data:ro -v "$PWD":/backup busybox \
  tar czf /backup/office-backup.tgz -C /data .
docker compose start
```

To restore, into a server that is stopped: the same with
`tar xzf /backup/office-backup.tgz -C /data`, and without `:ro`.

### Backup with Podman

```sh
systemctl --user stop office
podman volume export office-data --output office-backup.tar
systemctl --user start office
```

To restore, into a server that is stopped:
`podman volume import office-data office-backup.tar`.

<!-- /tabs -->

A second server on the same computer needs a name of its own, for its own
volume and folder, and another port: `init --name staging --port 3001` writes
`~/agents-coworkers-staging`, with its data in `staging_office-data`.

## On Coolify

1. New resource, **Docker Compose Empty**. Paste this and save:

   ```yaml
   services:
     office:
       image: ghcr.io/chr314/agents-coworkers:0.2.0
       environment:
         - SERVICE_URL_OFFICE_3000
         - PUBLIC_URL=${SERVICE_URL_OFFICE}
         - TRUST_PROXY=1
         - OFFICES=${OFFICES:-single}
       volumes:
         - office-data:/data

   volumes:
     office-data:
   ```

2. In the **Domains** field of the `office` service, enter `https://office.example.com:3000`, with your own domain. The `:3000` is only for Coolify: the port inside the container. People open `https://office.example.com`; Coolify answers there on 80 and 443, gets the certificate and passes them on.
3. Under **Environment Variables**, set `OFFICES` to `open` if anyone may make an office.
4. Deploy, and open the admin link from the log (or run `bun cli.js claim` in the service's terminal for a new one). It should start with your domain: if not, put the domain in the file as `PUBLIC_URL` and deploy again.
5. In the office's settings, make an invite link for the team, and under "Screens" a link for the office screen: open it on that screen, in a full-screen browser.

Coolify makes the volume, restarts the server when it stops, and uses the image's
own health check. `TRUST_PROXY=1` is there because its proxy is in front: without
it all visitors share one set of limits.

To run your own changes instead, make the resource from your Git repository with
the build pack **Dockerfile**. Then set by hand what the file above does: **Ports
Exposes** `3000`, the domain, `PUBLIC_URL` and `TRUST_PROXY=1`, and a volume mount
with destination `/data`.

## From this repository

Only to change the code, or to try what is not released yet. Needs [Bun](https://bun.sh) 1.5+.

```sh
bun install
bun run build                 # build the pages
bun run start                 # http://localhost:3000
```

Or build the image yourself. The repository's own `docker-compose.yml` does
that, so it runs your changes and not the published image:

```sh
cp .env.example .env          # optional: PUBLIC_URL, OFFICES, …
docker compose up -d --build
docker compose logs office    # the one-time admin link
```

## Behind a reverse proxy

- Allow WebSocket upgrades on `/api/offices/<office>/stream`. The server pings displays every 25 s, which keeps the WebSocket alive through a proxy's idle timeout, and the page reconnects by itself.
- Let a request to `/api/offices/<office>/chat` stay open for about 25 seconds. The usual defaults do.
- Set `TRUST_PROXY=1`, so that the server believes the proxy's `X-Forwarded-*` headers: without it everybody shares one address and one set of limits. Set it to the number of proxies, and only when there are any.
- Behind Cloudflare as well (the orange cloud), there are two proxies. The simplest is to set the DNS record to "DNS only" and keep `TRUST_PROXY=1`; the server's own address is then public. To keep Cloudflare in front, set `TRUST_PROXY=2`, make your own proxy trust Cloudflare's addresses (`trusted_proxies` in Caddy, `forwardedHeaders.trustedIPs` in Traefik), and let only Cloudflare reach it. Without that trust, many proxies drop the visitor's address, and strangers share one set of limits.
- Set `PUBLIC_URL`, so that links name the right address.

## What a restart loses

Accounts, offices, rooms, pictures, saved moments and hashes of tokens and links
are stored. Live sessions are kept in memory, so after a restart characters
reappear as soon as their sessions next report. The chat history is in memory
too and starts empty.

## Looking after the server

The admin page, `/admin`, lists every office and account: delete an office,
make someone an admin, delete an account. Next to the server, on the database
directly:

```sh
bun run admin claim                # a new admin link, while nobody is admin
bun run admin accounts             # list accounts
bun run admin admin <id>           # make an account an admin
bun run admin offices              # list offices
bun run admin remove-office <slug> # delete an office with everything in it
```

In the Docker image the same tool is `bun cli.js <command>`
(`docker compose exec office bun cli.js claim`).

A running server only notices what the command line removed when the sessions
there expire; the page and the API ([protocol.md](protocol.md#the-server-admin))
take effect at once.

## Updating teammates' agents

Each teammate runs `npx agents-coworkers@latest connect` again (no link needed
once connected), then starts a new session; in Claude Code `/reload-plugins`
does too, and OpenCode has to be restarted.

Claude Code can also update the plugin by itself, but does so only for those who
switch it on: `/plugin`, then Marketplaces, agents-coworkers, and auto-update.

If a Codex hook changed, Codex asks once, in `/hooks`, to trust it: it trusts
a hook by its whole definition.

## This handbook

Every server has the handbook of its own version, at `/docs`. `/llms.txt` lists
its pages as plain Markdown, for a coding agent to read: give yours that address
and ask it about the office.
