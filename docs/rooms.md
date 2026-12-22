# Rooms, lines and looks

What the office looks like and what its people say is data. Seven rooms and six
packs of lines ship with the server. An office's owners build more rooms
in the browser; a server's admin can add rooms and lines for every office in a
pack ([packs.md](packs.md)). Nothing has to be rebuilt.

| You want | You make | You switch it on |
|---|---|---|
| another room for one office | a room in the room editor, `/<office>/room` | "Use it in the office" in the editor, or Room on the settings page |
| another room for every office | a room file in a pack, plus any `.png` pictures it uses | Room on an office's settings page |
| your own lines | a lines file in a pack | Chatter on an office's settings page |
| another look for somebody | nothing: they pick it when they join, and change it in their settings | |

What the characters do (when they take a break, what a strike is) is code, and
so is how a few kinds of furniture move; the last section says where.

## The room editor

Owners open it from the settings page. A new room starts as a copy of one of
the server's rooms. Then:

- **Add** furniture of any kind the server's packs have, a desk, a place (see [Spots](#spots)), or a picture you upload (a PNG up to 960 × 540 pixels and `MAX_ASSET_KB`).
- **Drag** things about; the wheel zooms, a right or middle drag pans. Snap to 1, 4 or 8 pixels.
- **Select** one to set its position, size (for furniture that can be resized) and colour (for furniture that has one). `Delete` or `Backspace` removes it, `Esc` lets go.
- **Room:** its name, width and height, and the wall's and floor's style and colours.
- `Z` undoes, `Y` redoes.

Nobody draws paths: people find their own way round the furniture. The editor
checks the room as you go, with the same rules as below, and says what is wrong,
such as a place nobody can reach from the door; it saves nothing until the room is right. Each save is a new
version. If another owner saved the same room in the meantime, the save is
refused rather than undoing their work: reload it first. Saving the room the
office is using shows the change on every screen at once.

Under the editor is a room file like the ones below, so what follows is also
what the editor makes.

## A room

The smallest room is a size, a door and a desk:

```json
{
  "id": "tiny",
  "size": { "w": 200, "h": 140 },
  "props": [{ "kind": "door", "x": 20, "y": 12 }],
  "desks": [{ "x": 100, "y": 100 }]
}
```

Everything is in scene pixels, with `0,0` at the top left. The display scales
the room until it touches two edges of the window, and carries the wall and
floor on past the other two.

| Field | Default | What it is |
|---|---|---|
| `id` | required | lower-case letters, digits and dashes. The office's own rooms get one from the server |
| `version` | `1` | raise it when you move furniture, see [Saved moments](#saved-moments). The editor does this itself |
| `name` | the id | 1 to 40 characters |
| `size` | required | `{ "w": 160 to 960, "h": 120 to 540 }`. The built-in office is 480 by 270 |
| `wallH` | `64` | height of the back wall; the floor starts here. From 40 to half the room's height |
| `surfaces` | cream wall, blue-grey tiles | colours and styles of wall and floor, below |
| `props` | none | furniture and pictures, up to 120 |
| `desks` | required | where people work, 1 to 40 |
| `spots` | none | places that belong to no furniture, up to 80 |
| `blocked` | none | extra rectangles `{ "x", "y", "w", "h" }` nobody may walk on, up to 40 |

A room file that is wrong is refused whole, with every problem at once. A
server leaves a pack with a wrong room out and says why in its log; a display
that cannot use the office's room shows the default office instead, with a
note on screen and the reasons in the browser console.

### Surfaces

Every part may be left out.

```json
"surfaces": {
  "wall":  { "style": "brick", "color": "#9c4a3c", "alt": "#7d382d", "trim": "#5a4636", "skirting": "#3d2f26" },
  "floor": { "style": "planks", "color": "#b08a5b", "alt": "#9c7a4f" }
}
```

- Wall `style`: `plain` or `brick`. `alt` is the mortar, `trim` the band along the top, `skirting` the board along the bottom.
- Floor `style`: `tiles`, `planks` or `plain`. `alt` is every other tile, or the gaps between planks.
- Colours are `#rrggbb`.

### Desks

```json
"desks": [
  { "x": 68, "y": 94 },
  { "x": 68, "y": 146, "spare": true }
]
```

`x`,`y` is where the person sits; the desk stands in front of them and is
about 40 wide. `x` must be at least 24 from either wall, and `y` at least 20
below the back wall and 18 above the bottom.

Desks that share an `x` are a column, and a column belongs to one person:
their first session takes the desk in it, a second session the next one down.
A `spare` desk is only there while somebody sits at it, so a room for six does
not show twelve empty chairs.

### Props

```json
{ "kind": "sofa", "x": 178, "y": 200, "color": "#2a9d8f" }
```

`kind` is a kind of furniture: a name alone (`sofa`) is from the default pack,
`<pack>/<kind>` from another one. `x`,`y` is the top-left corner unless the
table says otherwise. `w` and `h` are optional and only stretch the kinds that
can be resized; `color` only colours the kinds that have one.

The default pack has:

| Kind | Size | Where | Gives people | Resize, colour | Notes |
|---|---|---|---|---|---|
| `door` | 28×43 | wall | the way in and out | | exactly one per room |
| `window` | 80×34 | wall | a view, one place per 32 px of glass | `w`, `h` | the sky follows the clock; things fly past |
| `whiteboard` | 92×40 | wall | somewhere to plan, 5 places | | plan mode happens here |
| `coffee` | 50×37 | wall | coffee, 4 places | | |
| `cooler` | 14×41 | wall | | | |
| `logo` | 16×24 | wall | | | the framed office mark |
| `clock` | 16×16 | wall | | | `x`,`y` is the middle of the face. Shows the real time |
| `dartboard` | 16×16 | wall | | | |
| `rug` | 156×56 | floor, flat | | `w`, `h`, `color` | walked over |
| `sofa` | 56×33 | floor | a seat per 24 px | `w`, `color` | |
| `beanbag` | 20×16 | floor | one seat | `color` | |
| `pingpong` | 36×18 | floor | a game for two | `w` | |
| `arcade` | 20×40 | floor | a game for one | | |
| `plant` | 12×28 | floor | | | `x`,`y` is the middle of the pot's base |
| `rack` | 28×48 | floor | | | server rack with blinking lights |
| `fridge` | 24×50 | floor | | | |
| `printer` | 32×33 | floor | | | |
| `bookshelf` | 40×46 | floor | | | |
| `image` | the picture's | floor | | | your own PNG, below |

Wall props hang on the back wall, so their `y` is small (the built-in rooms
use 8 to 20). Floor props are sorted by depth with the people: somebody
standing behind the fridge is hidden by it. An unknown kind is left out, and
the display says so.

A room does not need every kind. With no whiteboard, planners stay at their
desks; with no sofa or games, breaks are coffee and the window; with no
windows, nothing flies past.

### Pictures

```json
{ "kind": "image", "src": "lamp.png", "x": 284, "y": 120,
  "footprint": { "x": 2, "y": 30, "w": 10, "h": 6 } }
```

- `src` is a PNG: in a pack, a lower-case file name beside the room file; in an office's own room, the hash the upload gave it. Draw it at scene size (a floor lamp is about 14×36); it is shown pixel for pixel, without smoothing.
- `footprint` is the part of the floor it stands on, relative to the picture's corner. People walk round it. Without one, the picture blocks nothing.
- `z` is the depth line: the room `y` at which somebody stops being behind the picture and starts being in front of it. It defaults to the picture's bottom edge.

### Spots

Furniture brings its own places. Places that belong to no furniture are listed
by hand:

```json
"spots": [
  { "role": "overflow", "x": 60, "y": 252 },
  { "role": "picket", "x": 150, "y": 84 }
]
```

| Role | What happens there |
|---|---|
| `overflow` | where sessions stand when every desk is taken. Give a room a few |
| `picket` | where a strike gathers. With none, the room has no strikes |

You can also add places for the roles furniture normally brings, for a spot
your own picture should offer: `door`, `coffee`, `board`, `window`, `lounge`,
`play`. A spot stands on the floor: at least 8 from either wall, 4 below the
back wall and 4 above the bottom.

### How people walk

Nobody writes paths. The room is cut into a grid of 4-pixel cells; furniture
footprints, desks and `blocked` rectangles are closed, and people take the
shortest way round in straight legs with as few turns as it takes.

So the one way to break a room is to wall a place in. Every place is checked
when the room is loaded, and any that cannot be reached from the door is
named: in the editor as you work, and on the office page in the browser
console. To see the grid there, run:

```js
office.debug('grid')   // again to hide it
office.room.problems   // [] when every place can be reached
```

Red dots are closed cells, yellow squares are places, blue ones are seats.

### Saved moments

A saved moment records the room it was taken in and that room's `version`.
Opened later, it is shown in that room, whatever room the office shows live.
If the room's `version` has changed since, the moment is shown with a note
that things may have moved; if the office can no longer have that room, it
cannot be shown and the display says so. In a pack, raise `version` when you
move desks or furniture, and leave it alone for colours; the editor raises it
on every save.

## Lines

A lines file sits in a pack, and the pack's `pack.json` gives it its id
([packs.md](packs.md)): `"lines": { "house": "lines/house.json" }` makes it
`<pack>/house` on the settings page.

```json
{
  "name": "House lines",
  "about": "What we say round here.",
  "lines": {
    "arrive": ["Morning. Coffee first, questions later."],
    "blocked": [
      "{me}, I need a yes or a no.",
      "{other} would have approved this by now."
    ]
  }
}
```

`name` is 1 to 40 characters, `about` up to 300. Each line is a text
of at most 200 characters, and a trigger has at most 200 lines.

A pack can have as many sets as it likes, as it can rooms. The packs that ship
keep their `clean`, `cheeky` and `rude` lines in three sets, so an office picks
how rude it is by picking sets.

A set does not have to cover every trigger. The office picks from all its sets
together, so the default ones plus your own adds your lines to them, and
your own alone leaves the characters silent wherever it has nothing.

Lines that are wrong are left out and named in the browser console; the rest
of the set is used.

### Names

| Placeholder | Becomes | Example |
|---|---|---|
| `{me}` | the name of the speaker's human | Ada |
| `{other}` | somebody else's human | Bob |

A line with `other` in it is only used when there is somebody else in the room.

### Triggers

| When | Triggers |
|---|---|
| Coming and going | `arrive` `leave` |
| Working | `think` `work` `grind` (a long turn) `meltdown` (a very long one) `plan` `delegate` `compact` `yolo` |
| Waiting for the human | `blocked` `blockedLong` `asking` |
| Things going wrong and right | `facepalm` `dunce` `zap` `startled` `relief` `celebrate` |
| Breaks | `coffee` `window` `board` `sofa` `pingpong` `logo` `sleep` `gripe` |
| Being called back | `runBack` `trip` `dragged` `chained` |
| Each other | `roast` `roastReply` `fart` `fartNeighbour` |
| The office | `cat` `blackout` `flyby` `strike` `strikeEnd` `scab` |
| From the chat | `tomato` `paper` `coffeeGift` (said by the one it lands on) `thrower` (said by the one who threw) |

`sofa` is said at any `lounge` place and `pingpong` at any `play` place,
whatever furniture they belong to.

The default pack's sets are `clean.json`, `cheeky.json` and `rude.json` in
`packs/default/lines/`, and are the best guide to the tone: a line should be a joke by itself, never a
plain sentence with a rude word on the end.

Nothing a character says depends on what its agent is working on. Lines are
picked from the coarse status alone, which is all the server knows.

## Looks

When they join, each person picks a body (`human` or `robot`, or one from
another pack), a shirt colour, skin, hair colour, hair style and one extra
(glasses, cap or headphones), with a live preview. They can change it later in
their settings (`/settings`), and every character of theirs on screen changes
at once. People with no look of their own get one worked out from their id,
with the body the office's settings name.

What each number means is up to the body: for a robot the same choices mean
metal, the colour of its lights, and what sits on top of its head.

## Adding to the code

Most of the office is data now: furniture, bodies and logos are in a pack's
sprite sheets ([packs.md](packs.md)). Some things are still code, each in one
place.

**Something that happens.** The simulation is in `packages/engine/src/sim/`
and knows nothing about drawing: `people.ts` decides where everyone is and
what they are doing, `state.ts` is where each character means to be and how
it is getting there, and each
running joke is a small class in `sim/systems/`. It runs on an injected clock
and dice, so a test can play an hour of office in a few milliseconds and get
the same hour every time (`sim/sim.test.ts`, with the helpers in
`sim/testing.ts`). The simulation asks the room for places by role
(`room.byRole('coffee')`) and never by coordinates, which is what lets one
behaviour work in every room.

**A new role or pose.** The roles a place can have are `SPOT_ROLES` in
`packages/protocol/src/room.ts`; the poses a body can be in are `POSES` in
`packages/engine/src/sim/pose.ts`. A new pose needs drawing in every body, or
a `fallback` in each body's file.

**Furniture that moves on its own.** The wall clock (`"drawn": "clock"`) and
the ping-pong ball are drawn in `packages/engine/src/render/`; everything else
a piece of furniture does is in its file.
