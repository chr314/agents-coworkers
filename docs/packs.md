# Packs

A pack is a folder of content that the server offers to every office on it:
rooms, sets of lines, furniture and characters. It holds data only: JSON and
PNG pictures, never code.

These ship with the server, in `packs/`:

| Pack | What is in it |
|---|---|
| `default` | the office and the loft, the usual chatter, the furniture, the human and robot bodies |
| `corporate` | Corporate: Headquarters, with slides, posters and a machine that says no. They circle back and touch base |
| `court` | Medieval court: the great hall, with a throne, the stocks and a dragon asleep on its gold. They await the royal seal |
| `union` | Union rep: the union hall, with a brazier, placards and the kettle. They file grievances |
| `comrade` | The People's Office: the people's hall, with a tractor, a samovar and the Leader. They share the coffee equally |
| `hustle` | Grindset: the penthouse, with a golden bull and an ice bath. They have been up since four |

Each of the last five has a room, the furniture in it (which the room editor
offers for any room) and chatter. They mix: one pack's room can
have another's chatter.

Each pack's chatter comes as three sets of lines: `clean`, `cheeky` and
`rude`. A new office uses the default pack's clean and cheeky sets until its
owners pick something else.

The server's admin adds more packs by putting folders under `<DATA_DIR>/packs/`
and restarting the server. An office's owners then pick its rooms, lines and
bodies on the office's settings page, and its furniture in the room editor.

## A pack's folder

```
<DATA_DIR>/packs/
  house/
    pack.json             what is in it
    rooms/studio.json     a room             -> "house/studio"
    rooms/lamp.png        a picture the room uses
    lines/house.json      a set of lines     -> "house/house"
    furniture/furniture.json, furniture.atlas.json, furniture.png
    characters/cat.json, cat.atlas.json, cat.png
    logos/logos.atlas.json, logos.png
```

`pack.json` names everything; the layout of the folder is up to you, one level
of subfolder deep.

```json
{
  "id": "house",
  "name": "House style",
  "about": "Our studio, our lines, and the furniture we actually have.",
  "rooms": { "studio": "rooms/studio.json" },
  "lines": { "house": "lines/house.json" },
  "furniture": "furniture/furniture.json",
  "characters": { "cat": "characters/cat.json" }
}
```

| Field | What it is |
|---|---|
| `id` | lower-case letters, digits and dashes, up to 32 characters. Every pack on a server needs its own |
| `name` | 1 to 60 characters, shown on the settings page |
| `about` | optional, up to 300 characters |
| `rooms` | room ids and their files ([rooms.md](rooms.md#a-room)) |
| `lines` | line set ids and their files ([rooms.md](rooms.md#lines)) |
| `furniture` | one furniture file, which may hold many kinds ([below](#furniture)) |
| `characters` | body ids and their files ([below](#characters)) |
| `logos` | the coding agents' logos ([below](#logos)) |

Every part is optional: a pack can be one room, or one set of lines.

### Names

Settings and rooms name what a pack holds as `<pack>/<name>`:

| What | Example | Named in |
|---|---|---|
| a room | `house/studio` | the office's settings |
| a set of lines | `house/house` | the office's settings |
| a kind of furniture | `house/lamp` | a room's `props[].kind` |
| a body | `house/cat` | the office's settings, a person's look |

Furniture and bodies from the default pack may leave the `default/` off:
`sofa`, `human`. A room may use furniture from any pack on the server.

## Loading

The server reads every pack when it starts: the ones it ships with
(`PACKS_DIR`), then those under `<DATA_DIR>/packs/`. A folder without a
`pack.json` is skipped, with a line in the log. A pack whose `pack.json`, rooms or lines are wrong, or
whose furniture or character files are missing, is left out whole, with one
line in the log saying why; the server starts regardless.

A display loads the furniture and characters of every pack, because any room
may use them, and the room and lines its office names. Furniture or a body
that does not pass the display's checks (every picture it names is in its
sprite sheet, every pose can be drawn, and so on) is left out, and the display
says why in the browser console.

### Served to anyone

`GET /packs/<id>/<path>` serves a pack's `.json` and `.png` files, up to 4 MB,
to anyone who asks, without signing in, cached for an hour. Other files in the
folder (notes, sources) are not served, and a path that leads out of the
folder, through `..` or a link, is refused. So put no JSON or PNG in a pack's
folder you would not show anybody. `GET /api/packs` lists the packs a
server has, with their rooms, lines and bodies.

## Pictures and sprite sheets

Rooms use whole PNG pictures. Furniture and characters are made of **pieces**:
small pictures cut from one PNG, the sprite sheet, and laid down in order. A
sprite sheet is a PNG and a JSON file beside it listing where each picture is,
in the format PixiJS reads:

```json
{
  "frames": {
    "12": { "frame": { "x": 0, "y": 0, "w": 1, "h": 1 } },
    "13": { "frame": { "x": 2, "y": 0, "w": 6, "h": 2 } }
  },
  "meta": { "image": "furniture.png" }
}
```

Frame names are up to 64 characters. Other fields Pixi writes are allowed and
left alone. Everything is drawn pixel for pixel, without smoothing.

### Pieces

```json
{ "f": "13", "x": -3, "y": [2, 1], "w": [6, 1], "h": 2, "tint": "color", "shade": -0.2,
  "when": { "occupied": [true] } }
```

| Field | What it is |
|---|---|
| `f` | the picture, by its frame name. Left out for an animated piece |
| `x`, `y` | where its top-left corner goes, from the furniture's `x`,`y` or the character's feet |
| `w`, `h` | stretch the picture to this size; meant for one-pixel pictures, which make plain rectangles |
| `tint` | a colour slot: the white of the picture is multiplied by it |
| `shade` | from `-1` to `1`: the slot's colour made darker or lighter |
| `when` | shown only when every variable listed has one of the values listed |
| `repeat` | `{ "every": 32, "count": { "per": 32, "less": 16, "min": 1 } }`: drawn again every 32 pixels to the right, `max(min, floor((width − less) / per) − minus)` times |
| `anim` | `{ "frames": [{ "f": "a", "x": 0, "y": 0, "ticks": 3 }, …], "phase": 0 }`: pictures in turn, each for so many ticks of 110 ms; `f: null` shows nothing for a while. `phase` shifts where the cycle starts |

A length on furniture (`x`, `y`, `w`, `h`) is a number, or `[a, b]` meaning
`a + b × the furniture's width` (for `x` and `w`) or height (for `y` and `h`),
so that a piece follows a resized window or sofa. A `y` of `{ "floor": n }`
is measured from where the back wall meets the floor rather than from the
furniture.

## Furniture

```json
{
  "atlas": "furniture.atlas.json",
  "kinds": {
    "lamp": {
      "name": "Floor lamp",
      "layer": "floor",
      "size": { "w": 14, "h": 36 },
      "footprint": { "x": 2, "y": 30, "w": 10, "h": 6 },
      "layers": [{ "z": 0, "pieces": [{ "f": "lamp", "x": 0, "y": 0 }] }]
    }
  }
}
```

| Field | What it is |
|---|---|
| `name` | optional, up to 40 characters |
| `layer` | `wall`: hangs on the back wall. `flat`: lies on the floor and is walked over. `floor`: stands in the room and is sorted by depth with the people |
| `size` | its size unless a room says otherwise |
| `resizable` | `{ "w": { "min", "max" }, "h": … }`: which sides a room may stretch, and how far |
| `color` | the colour of the `color` slot when a room gives none. Kinds without it take no colour |
| `footprint` | the part of the floor it stands on, which nobody walks through; lengths as above |
| `spots` | the places it gives people, below |
| `art` | the pieces, for `wall` and `flat` furniture: drawn once, behind everything |
| `layers` | the pieces, for `floor` furniture: each layer is sorted at its own depth line, `z` below the furniture's `y`, so a person can stand between a desk's top and its front |
| `drawn` | `"clock"`: drawn by the display in code (the clock shows the real time) |

A piece of furniture can be tinted with its `color` slot. Kind names are
lower-case letters, digits and dashes.

### Spots

```json
"spots": [
  { "role": "lounge", "x": 16, "y": 20, "pose": "sit", "approach": "down",
    "repeat": { "every": 24, "count": { "per": 24, "less": 8, "min": 1 } } }
]
```

| Field | What it is |
|---|---|
| `role` | what the place is for: `door`, `coffee`, `board`, `window`, `lounge`, `play`, `overflow`, `picket` |
| `x`, `y` | where the person stands, from the furniture's `x`,`y`; with `"from": "floor"`, `y` is from the floor line |
| `face` | which way they look: `down`, `up`, `left`, `right` |
| `pose` | what they do there, such as `sit`, `drink`, `reach` |
| `approach` | the side it is reached from when the furniture is in the way: `up` or `down` |
| `repeat` | one place every so many pixels, as for pieces: a sofa seats more the wider it is |

### Desks and chairs

The furniture file may also have a `desk` and a `chair`, each `{ "layers":
[…] }`, drawn at every seat with `0,0` where the person sits. A desk's pieces
may depend on the variables `occupied`, `cups` (0 to 5), `chained` and
`cobweb`, and its `"sticker": { "x": 0, "y": -7 }` is the middle of the
laptop's lid, where the agent's logo goes. The first pack in the server's list
that has a desk provides every desk, so the default pack's are the ones you
see.

## Logos

`"logos": "logos/logos.atlas.json"` in `pack.json` names the sprite sheet of
the coding agents' logos. Every picture is 7×7, named `<agent>/<picture>`:

| Picture | Where it shows |
|---|---|
| `sticker` | the laptop, while nothing is going on. The lid has room for 3×3 in the middle |
| `lit` | the same in white, tinted by what the agent is doing |
| `think-0` … `think-3` | in turn, in the thinking bubble |
| `helper-0`, `helper-1` | in turn, the body of a subagent; its legs are drawn under it |

The agents are `claude`, `codex`, `opencode`, `gemini`, `cursor` and `other`.
`other` is needed: it also stands for an agent that is not told, and for one
the sheet leaves out. As with desks, the first pack that has logos provides
them all.

## Characters

A body is one file and its sprite sheet.

```json
{
  "name": "Robot",
  "atlas": "robot.atlas.json",
  "slots": {
    "metal": { "from": "skin", "palette": ["#c9d1dc", "#aab2bd"] },
    "light": { "from": "hair", "palette": ["#56ccf2", "#4caf50"] },
    "shirt": { "from": "shirt" }
  },
  "blink": { "every": 41 },
  "poses": ["stand", "walk", "sit"],
  "fallback": { "type": "sit", "read": "sit" },
  "pieces": [{ "f": "0", "x": -6, "y": -24, "tint": "metal" }],
  "frames": [[0, 1, 2], [0, 1, 3]],
  "timelines": {
    "stand/down/standing": [[0, 1]],
    "stand/down/seated": [[1, 1]]
  }
}
```

| Field | What it is |
|---|---|
| `name` | up to 40 characters, shown when people pick a body |
| `atlas` | its sprite sheet |
| `slots` | the colours its pieces can be tinted with, and where each comes from: the person's `skin`, `hair` or `shirt` choice, or `seed`, a hash of the session (`shift` picks other bits of it). All but `shirt` pick from their `palette` by the person's number, so a robot's "skin" can be its metal |
| `blink` | the eyes close for one tick in every `every`: pieces with `"when": { "blink": [true] }` |
| `poses` | the poses it has drawings for; `stand` is required |
| `fallback` | for each pose it lacks, the pose to draw instead; every chain must end at one it has |
| `pieces` | every piece it is made of, by number |
| `frames` | each frame is a list of piece numbers, drawn in order |
| `timelines` | for each `<pose>/<facing>/<standing\|seated>`, the frames in turn as `[frame, ticks]`; a key ending in `/fast` is the hurried version |

Pieces are placed from the feet, at `0,0`. Besides `blink`, a piece may
depend on `hairStyle` (0 to 5), `accessory` (`none`, `glasses`, `cap`,
`headphones`), and the jokes `shades`, `flushed`, `party` and `dunce`.

There are 21 poses: `stand`, `walk`, `sit`, `type`, `read`, `search`,
`think`, `point`, `raise`, `wave`, `sleep`, `facepalm`, `cheer`, `draw`,
`drink`, `startled`, `zap`, `squeeze`, `flip`, `reach`, `picket`. Each pose a
body has needs a timeline for all four facings, standing and seated. A new
body can start with three poses and a fallback for the rest: the robot draws
13 of the 21.

## Changing the default pack's art

`packs/default` is the source: open a PNG in any pixel editor, change it and
reload the page. Its frame list is needed only to move, resize or add a
picture. The logos are the easiest, one row per agent on a grid of 8 pixels.
Bodies are the hardest, being many small pieces reused across poses.
