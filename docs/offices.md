# Offices

One server can hold one office or many. Which one is a single setting.

| `OFFICES` | What the server is |
|---|---|
| `single` (default) | one office, made on first start at `/<OFFICE_SLUG>` (`/main`); `/` leads there. Only the server's admins can make another, from `/new` |
| `open` | a front page where anyone can make an office and invite people to it |

The code path is the same in both: offices, people and links work alike.
Switching a server from one to the other keeps its offices.

## Accounts and roles

There are no e-mail addresses and no passwords. A person is an account: a
username, a shirt colour and a look, and a name if they like, made the first
time they join an office or make one.

- **The username** is one word (letters of any alphabet, numbers, `-`, `_`, `.`), and nobody else's on the whole server; capitals and accents do not make it another. The chat, requests and lists use it, and `@username` in a command means exactly that person.
- **The name** is optional, any text of up to 40 characters. The display shows it over their characters and in balloons, instead of the username. It cannot be somebody else's username.

A browser is signed in with a cookie; a computer reports with a
token of its own. Everything else is a link that carries a one-time code, and
the server keeps only a hash of each code, cookie and token.

| Who | May |
|---|---|
| **Admin** of the server | everything, in every office; the admin page at `/admin`. The first admin claims the server with the link it prints on start ([configuration.md](configuration.md#the-first-admin)); an admin makes others |
| **Owner** of an office | its settings page and room editor: settings, invite links, screens, people and their roles, deleting the office. Whoever made the office is its first owner; an owner can make others owners. The last owner cannot be removed or made a member again, and cannot leave while there are other members |
| **Member** of an office | watch it, chat, do things to colleagues, save moments, delete their own moments. Their sessions show in it |
| **Screen** | a browser paired with one office: watch it and save moments. Nobody is signed in on it |
| **Visitor** | only in an office set to "Anyone with the address": watch it, and nothing else (saved moments, the colleague menu and what people say in the chat, balloons on the display included, are for its people) |

One account can be in several offices. Its sessions show in each, unless the
person switches "Show my agents" off for one in their settings. No office sees
anything of another's chat, moments or rooms.

Someone in two or more offices picks a home office, also in their settings:
their chat, `/office open`, `npx agents-coworkers open` and anything their agent
writes go there.

## The links

| Link | Address | What it is for |
|---|---|---|
| Office | `/<office>` | the office itself. Members and screens see it; with "Anyone with the address", everyone does |
| Invite | `/<office>/join/<code>` | become a member: pick a username and a look. Made by an owner; one works at a time, until it is replaced or switched off, or somebody is removed from the office |
| Connect | `/connect/<code>` | for a terminal: `npx agents-coworkers connect <link>` trades it for that computer's token. Made when someone joins, or under "Computers" in their settings. Works once, for 30 minutes |
| Sign in | `/signin/<code>` | signs a browser in as a member. Made by `/office open` in Claude Code or `npx agents-coworkers open`. Works once, for two minutes |
| Screen | `/signin/<code>` | pairs the browser that opens it as one of the office's screens, for `SCREEN_DAYS` (365). Made by an owner under "Screens". Works once, within a day |
| Claim | `/signin/<code>` | makes its opener the server's first admin. Printed by the server on start. Works once, for 7 days |
| Settings | `/<office>/settings`, `/<office>/room` | for owners and admins |
| Your settings | `/settings` | your username, name and look, your offices, your computers, deleting your account |

Opening a link does not use it up; pressing the button on the page it opens
does. A connect link opened in a browser only says to run it in a terminal.

## Wall screens

A screen is a browser that shows the office without anyone signed in on it,
like the TV on the wall. It only shows; opened by a member signed in as
themselves, the office also has the chat, requests and more
([using.md](using.md#on-your-own-screen)). To add one, an owner gives it a name under "Screens"
on the settings page and opens the link it makes on that screen. The screen
stays paired for a year, and the settings page lists each one with when it
was last seen and who added it. Links nobody has opened yet are listed too, and can be
cancelled; those of an owner go when they stop being one. Removing a screen unpairs it at once.

## The settings page

An office's owners (and the server's admins) have `/<office>/settings`. A change
reaches the screens at once: they reload with the new settings.

- **General:** the name, the address (fixed by `OFFICE_SLUG` on a single-office server), and who can watch.
- **Room:** the room and the default body. The room editor, `/<office>/room`, builds the office's own rooms ([rooms.md](rooms.md)).
- **Chatter:** which lines, how often things happen.
- **Features** and **Gags:** the switches of [configuration.md](configuration.md#office-settings).
- **Invite people:** make an invite link, replace it, or switch invites off. A link is shown once, when it is made.
- **People:** make someone an owner or a member again, or remove them; their characters leave at once, and the invite link stops working, since they may still have it.
- **Screens:** pair a new screen, cancel a link nobody has opened, or remove a screen.
- **Delete the office:** removes it with its memberships, screens, rooms, pictures and saved moments. The people keep their accounts. A single-office server's office cannot be deleted: it is the one `/` shows.

## Running an open server

`OFFICES=open` lets strangers make offices on your server. What is in place for
that:

| Guard | Setting | Default |
|---|---|---|
| Offices one address may make per hour | `OFFICES_PER_IP_PER_HOUR` | 3 |
| Offices in total | `MAX_OFFICES` | 200 |
| People per office | `MAX_MEMBERS` | 30 |
| Rooms and pictures per office | `MAX_ROOMS_PER_OFFICE`, `MAX_ASSETS_PER_OFFICE`, `MAX_ASSET_KB` | 20, 60, 256 KB |
| An office in which nothing happened for this long is removed | `OFFICE_IDLE_DAYS` | 60 (`0`: never) |
| An office that was made and never used is removed | fixed | 7 days |
| An account in no office, unused | fixed | 14 days |
| An address an office gave up is kept from others | fixed | a year |
| Joins per address per hour | fixed | 60 |
| Offices made by people without an account, per hour, in total | fixed | 30 |
| Saved moments per office, and of those per person | fixed | 300, 100 |
| Office pages and screens open per office, and per address | `STREAMS_PER_OFFICE`, `STREAMS_PER_ADDRESS` | 50, 20 (visitors of a public office get at most half of the 50; members count by person, not by address) |
| Invite and one-time links that turn out wrong, per address per minute | fixed | 20 |

The server's admins are not held to the first two.

- **Behind a reverse proxy, set `TRUST_PROXY=1`** (or the number of proxies, when there are several)**.** Otherwise every visitor seems to come from the proxy's address and shares one limit. Only set it when there is a proxy: it makes the server believe the address your proxy adds at the end of the `X-Forwarded-For` header. Set too low, everybody shares the outer proxy's address; too high, visitors can make one up.
- **Search engines** may list the front page and the handbook of an open server. Every other page, offices included, asks them not to, and so does all of a single-office server.
- **"Something happened"** means a status event, somebody joining, a picture uploaded, or an owner changing something. An office with a session in it is never removed.
- **What people upload is shown.** Owners can upload PNG pictures for their own rooms. They are checked to be PNGs within the size limits, and are served only to those who can see that office. Packs, which every office can use, are only added by you.
- **What people type is shown.** The chat and the names people choose appear on screens you host. The chat keeps its limits per person (`CHAT_PER_MINUTE`), and you can delete an office or an account.
- **You hold other people's data.** See [privacy.md](privacy.md) for what is stored. Say on your own site how long you keep it.

### A demo office

`DEMO=demo` gives people something to look at before they make an office. The
server makes one at `/demo`, set to "Anyone with the address", with a pretend
team working in it, and an open server's front page links to it. The other
offices have only real people in them.

- Nobody can join it, and it is never removed for being idle.
- Up to 1000 visitors can watch it at once, whatever `STREAMS_PER_OFFICE` says.
- The server's admins can change its name, room and lines on `/demo/settings`.
- Another address in `DEMO` moves it. Without `DEMO`, its pretend team is gone, and an open server removes the empty office like any other that is not used.

### Looking after it

The admin page, `/admin`, lists every office (its members, when it was made,
when something last happened in it) and every account, and deletes either; it
also makes an account an admin. The same can be done next to the server, on the
command line: [running.md](running.md#looking-after-the-server).

## How far one server goes

Everything live (who is in each office, the recent chat) is in the memory of
one process, and everything kept is in one SQLite file. That is deliberate:
the whole thing is one container and a volume. An office produces a few small
events per second, so one process is enough for a great many of them.

The server is written so that this can change without touching the routes.
Two interfaces in `apps/server/src/sessions/live.ts` are the seam:

- **`Bus`**: carries each office's messages to the displays watching it. The one that exists, `MemoryBus`, publishes each message once to a Bun pub/sub topic per office, which every display's socket subscribes to, so Bun sends it to all of them; code in the process can listen too. One that relays through Redis pub/sub would let a display connected to one instance see what another instance took in.
- **`LiveStore`**: holds the sessions and the recent chat of each office. The one that exists, `MemoryLiveStore`, is a few maps in memory.

Running several instances would need a shared version of both, and a database
that instances can share in place of the SQLite file. None of that exists; it
is not needed until one process is not enough, or until a restart that makes
every character reappear a moment later is not acceptable.
