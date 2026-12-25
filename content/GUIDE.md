# Content Author Guide

This guide describes the content contract implemented by the current code. Examples use real
map files and tested behavior in `content/driftwood/` and `content/pass/`. See `README.md` for
running the game and tests.

## 1. How a campaign boots

`index.html` loads only `field/loader.js`. The loader:

1. Reads `?campaign=<id>` from the URL (`[A-Za-z0-9_-]+`); omitted means `driftwood`.
2. Fetches `content/<id>/manifest.json`, its `catalog` path relative to the manifest, and every
   map in `manifest.maps` from `content/<id>/<mapId>.json` (alongside the manifest).
3. Publishes `window.Book = { manifest, maps: { id: map }, catalog }`.
4. Loads the runtime classic scripts, validates the book with `IslandValidation.validate(Book)`,
   then deep-freezes the content definitions. Invalid content stops boot with a visible error
   listing file, record id and problem. `tests/invalid.json` is the deliberately malformed
   fixture; `node tests/validate.cjs` checks both campaigns and its diagnostics.

Saves are versioned (`v: 1`) and bound to `manifest.id` under
`localStorage["tot-island-v1:" + manifest.id]`. The old key `tot-adventure-v1` is preserved and
migrated/offered recovery through `manifest.legacy` (see the audit below). `theme` is runtime
state and is not persisted.

### Manifest

```json
{
  "id": "driftwood",
  "entry": { "map": "village", "spawn": "pier" },
  "recovery": { "map": "village", "spawn": "gate" },
  "maps": ["village", "inn", "store", "island", "woods", "beach", "shrine", "f1", "f2", "f3", "f4", "f5"],
  "catalog": "../catalog.json",
  "questItems": ["offering"],
  "objectives": [
    { "when": { "stage": "done" }, "text": "Explore the island.\nThe tide is calm." },
    { "when": {}, "text": "Explore Driftwood and\nfind a way north." }
  ],
  "lightFlag": "crystalRestored",
  "legacy": { "wild": { "map": "island", "spawn": "town" } }
}
```

- `entry` is used for a new game and after `ending`; `recovery` is the defeat/recovery point.
- `maps` lists every loaded map id; each map's `id` must equal its filename/manifest id.
- `catalog` is relative to the manifest. Custom quest items (such as `offering` or `pass`) must
  be listed in `questItems`; all other item ids come from `catalog.items`.
- `objectives` are evaluated top to bottom with the same condition shape as events;
  `Atlas.objective(g)` returns the first matching case. End with `{ "when": {}, "text": "..." }`.
- `lightFlag` is required. Renderers read it to light the Driftwood harbor/village and the
  miniature island/tower; `ending` sets it. Optional `intro` string is shown as dialogue when a
  new game starts if present.
- `legacy` maps old save map ids/spawns and optional `flags`, `items`, `won`, `stages`; empty
  object means no legacy mapping. Validation checks `legacy.wild`; the runtime reads other keys
  if present.

### Maps and tiles

```json
{
  "id": "beach",
  "profile": "local",
  "theme": "wild",
  "rows": ["...equal-width strings..."],
  "tiles": {
    "T": { "art": "tree", "walk": false },
    ".": { "art": "grass", "walk": true, "encounter": true }
  },
  "spawns": { "south": { "x": 13, "y": 16, "facing": "up" } },
  "events": [],
  "buildings": [],
  "templates": {},
  "overlays": [],
  "encounters": { "chance": 4, "groups": [["rat"], ["slime", "rat"]] }
}
```

- `rows` is rectangular. Every symbol used must be defined in `tiles`; each tile has an art
  name and boolean `walk`. Optional `encounter: true` marks walkable tiles that can roll a
  random encounter using `encounters.chance` (0–100) and `groups` (enemy id arrays).
- **Profiles/themes:** `village` uses `VillageArt` (theme `village`); `overworld` and `local`
  use `IslandArt` (`wild` or other valid theme); `tower` uses `TowerArt` (`f1`–`f5`).
  Validation accepts only the known terrain/event art lists for the profile unless extra names
  are registered in JS (`IslandValidation.registerArt(renderer, category, names)` or
  `manifest.artRegistry`/`registries`). The pass fixture reuses existing art only.
- `spawns` must be in bounds and walkable under the base state (not a blocked tile, active
  event, building footprint or door). Omitting `facing` defaults to `up` at runtime; validation
  requires one of `up`, `down`, `left`, `right`.
- Events, buildings and their doors come through `window.Atlas`:

| API | Behavior |
|---|---|
| `Atlas.test(g, when)` | True when all condition keys match; omitted/`null` `when` is true. |
| `Atlas.tile(g, x, y)` | Resolved tile object copied from `tiles` with `walk` forced false for out-of-bounds/unknown symbols, active building footprints, active events at that tile, and active building doors. Preserves extra fields such as `encounter`. |
| `Atlas.events(g)` | Active map events (event `when` true) plus active building door events (`id = building.id`, `x/y` at door, `cases` from instance/template). |
| `Atlas.spawn(mapId, name)` | Named spawn, or automatic `return-<buildingId>` one tile below the door facing `down`. |
| `Atlas.objective(g)` | First matching manifest objective text. |
| `Atlas.buildings(g)` | Active building instances with footprint, door position and art metadata. |

## 2. Add a new location and link back

Use actual existing files as templates. The smallest local map is
`content/pass/pass_office.json`; the woods/beach/shrine exits in Driftwood show the same return
pattern. To add a new local location `grove` to Driftwood:

**1. Create `content/driftwood/grove.json`** (11 rows × 16 columns; all art names are valid
`local`/`wild` art):

```json
{
  "id": "grove",
  "profile": "local",
  "theme": "wild",
  "rows": [
    "################",
    "#..............#",
    "#..............#",
    "#...pppppppp...#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#....pppppp....#",
    "#..............#",
    "#..............#",
    "#######.########"
  ],
  "tiles": {
    "#": { "art": "wall", "walk": false },
    ".": { "art": "grass", "walk": true },
    "p": { "art": "path", "walk": true }
  },
  "spawns": {
    "south": { "x": 7, "y": 9, "facing": "up" }
  },
  "events": [
    {
      "id": "grove_exit",
      "x": 7,
      "y": 10,
      "art": "stairs",
      "cases": [
        { "effects": [{ "go": { "map": "island", "spawn": "grove" } }] }
      ]
    },
    {
      "id": "grove_sign",
      "x": 4,
      "y": 4,
      "art": "sign",
      "cases": [
        { "effects": [{ "say": "A quiet grove beyond the eastern road." }] }
      ]
    }
  ],
  "buildings": [],
  "templates": {},
  "overlays": [],
  "encounters": { "chance": 0, "groups": [] }
}
```

Notice the interior exit event sits on the bottom doorway tile and sends the player to the
island's named `grove` spawn. Event ids (`grove_exit`, `grove_sign`) must be unique across all
maps and buildings in the campaign.

**2. Register the map** by adding `"grove"` to `manifest.maps` in
`content/driftwood/manifest.json`.

**3. Link from the island and back** in `content/driftwood/island.json`. On row 41, columns
38–39 are open grass reachable from town; add a spawn one tile below the landmark and a blocking
threshold event at the landmark:

```json
"spawns": {
  "grove": { "x": 38, "y": 42, "facing": "down" }
},
"events": [
  {
    "id": "isl_to_grove",
    "x": 38,
    "y": 41,
    "art": "forest",
    "cases": [
      { "effects": [{ "go": { "map": "grove", "spawn": "south" } }] }
    ]
  }
]
```

The existing pattern is exactly what `content/driftwood/island.json` does for
`isl_to_woods` (14,36) → `woods` spawn `south`, and `woods.json` `woods_exit` (12,17) →
`island` spawn `woods` (14,37, facing `down`). The player arrives below the landmark facing away
from it, transition input is consumed, and the arrival grace stops an encounter on arrival.
"Link back" is just the reverse `go` to the island spawn beside the landmark; no destination
special-casing exists in the engine.

Run `node tests/validate.cjs` after editing: it checks dimensions, symbols, art names, ids,
spawn walkability, exits and all referenced maps/spawns.

## 3. Move the inn with one placement record

`content/driftwood/village.json` defines the building template and one instance:

```json
"templates": {
  "inn": { "art": "cottage", "w": 5, "h": 4, "door": { "x": 2, "y": 3 } }
},
"buildings": [
  {
    "id": "inn",
    "template": "inn",
    "x": 5,
    "y": 10,
    "cases": [
      { "effects": [{ "go": { "map": "inn", "spawn": "south" } }] }
    ]
  }
]
```

Change only the instance placement, for example `"x": 3, "y": 10`. Everything derived from the
same record moves together:

- footprint: 5×4 rectangle at x 3–7, y 10–13 (blocked by `Atlas.tile`/`Atlas.buildings`);
- door: template offset `(2,3)` → `(5,13)`, which creates the door event at that tile using the
  instance `cases`;
- artwork: `IslandArt`/`VillageArt` draw the cottage at the footprint/door anchor;
- return point: `Atlas.spawn("village", "return-inn")` automatically becomes `(5,14)` facing
  `down` (one below the door).

`content/driftwood/inn.json` already exits with
`{ "go": { "map": "village", "spawn": "return-inn" } }`, so no coordinate in the interior needs
editing. The validation rule requires the auto return tile to be in bounds and walkable; keep
the footprint clear of other events, doors and intended walkways. The pass fixture reuses this
mechanism with a `cottage` template and building `pass_ferryOffice`: its `return-pass_ferryOffice`
spawn at `(7,17)` is generated from building `(5,13)` + door `(2,3)`. Instances can also override
`cases`, `doorArt` or `name`; a building's `when` condition hides/blocks it while false.

## 4. Copy a dungeon floor

Tower maps are plain data: `profile: "tower"`, `theme` one of `f1`–`f5`, and the same
rows/tiles/spawns/events/overlays shape. To insert a new floor `f4b` between `f4` and `f5`:

1. Copy `content/driftwood/f4.json` to `content/driftwood/f4b.json`.
2. Set `"id": "f4b"` and keep `"profile": "tower", "theme": "f4"` (the theme selects
   `TowerArt`'s tile/background vocabulary; f4's rows use `f4` terrain arts). Rename **every**
   event id, because ids are globally unique across the campaign:

```json
{
  "id": "f4b",
  "profile": "tower",
  "theme": "f4",
  "spawns": {
    "south": { "x": 9, "y": 18, "facing": "up" },
    "north": { "x": 9, "y": 1, "facing": "down" }
  },
  "events": [
    { "id": "f4b_south", "x": 9, "y": 19, "art": "stairsDown", "cases": [{ "effects": [{ "go": { "map": "f4", "spawn": "north" } }] }] },
    { "id": "f4b_north", "x": 9, "y": 0, "art": "stairsUp", "cases": [{ "effects": [{ "go": { "map": "f5", "spawn": "south" } }] }] },
    { "id": "f4b_fountain", "x": 2, "y": 10, "art": "fountain", "cases": [{ "effects": [{ "rest": true }, { "say": "The clear water sparkles. Your party is restored." }] }] },
    { "id": "f4b_a", "x": 12, "y": 11, "art": "fight", "when": { "unset": "f4b_a" }, "cases": [{ "effects": [{ "battle": { "id": "f4b_a", "ids": ["wisp", "drone"] } }, { "set": "f4b_a" }] }] },
    { "id": "f4b_b", "x": 17, "y": 10, "art": "fight", "when": { "unset": "f4b_b" }, "cases": [{ "effects": [{ "battle": { "id": "f4b_b", "ids": ["drone", "construct"] } }, { "set": "f4b_b" }] }] },
    { "id": "f4b_c1", "x": 11, "y": 1, "art": "chest", "when": { "unset": "f4b_c1" }, "cases": [{ "effects": [{ "give": "greater" }, { "set": "f4b_c1" }] }] },
    { "id": "f4b_c2", "x": 17, "y": 9, "art": "chest", "when": { "unset": "f4b_c2" }, "cases": [{ "effects": [{ "give": "leaf" }, { "set": "f4b_c2" }] }] }
  ],
  "overlays": [],
  "encounters": { "chance": 0, "groups": [["wisp", "drone"], ["drone", "construct"]] }
}
```

3. Add `"f4b"` to `manifest.maps`.
4. Relink the stairs in the neighbouring files:
   - `f4.json` `f4_north`: change `go` to `{ "map": "f4b", "spawn": "south" }`.
   - `f5.json` `f5_south`: change `go` to `{ "map": "f4b", "spawn": "north" }`.
   - `f4b_south` goes to `f4/north`; `f4b_north` goes to `f5/south`.

You can copy any floor this way; copy `f3` with `theme: "f3"` for its stone/wood/carpet art
vocabulary, or `f2` with `theme: "f2"` if you also want flooded/drained tiles. If a copied floor
has its own drain/warden gate, use a new flag or battle id and update its overlays/cases; do not
share a solved flag unless it is meant to be the same world gate. Validation reports duplicate
event/building ids and bad stair targets.

## 5. Conditions, cases, effects, buildings and overlays

### Conditions

Every `when` is an object of optional keys; **all** must be true (logical AND). An omitted
`when`, `{}` or `null` is true.

```json
{
  "flag": "crossing",
  "unset": "marenDone",
  "item": "offering",
  "level": 5,
  "won": "isl_trial",
  "notWon": "isl_trial",
  "stage": "accepted",
  "map": "shrine"
}
```

- `flag` / `unset`: `g.flags[key]` truthy / falsy (`set` sets flags to `true`).
- `item`: `g.items[key]` count is greater than 0.
- `level`: party level `g.level >= value`.
- `won` / `notWon`: `g.won[key]` truthy / falsy. `won` keys are set **only on victory** for
  `battle.id`; validation requires the id to be defined by some battle effect.
- `stage`: exact match to `g.stage`, one of `arrive` (new game start), `accepted`, `return`,
  `done`. `stage` effects may set only `accepted`, `return`, `done`.
- `map`: exact match to the current map id (used by Driftwood objectives).

Unknown condition keys fail validation; `Atlas.test` throws on them at runtime.

### Events and first matching case

An event has `id`, `x`, `y`, `art`, optional `name` (speaker), optional `when`, and `cases`.
While its `when` is true the event tile is blocked by `Atlas.tile`, drawn by the renderer, and
triggered by bumping it or pressing confirm while facing it. Active events block movement.
When `cases` is evaluated, the **first** case whose `when` is true (or has no `when`) runs;
later cases are ignored. Include a fallback case with no `when` for repeat/early visits.

Actual example from `content/driftwood/shrine.json` (`shrine_altar`):

```json
{
  "cases": [
    {
      "when": { "flag": "crossing" },
      "effects": [
        { "say": "The shrine glows warmly. Far away, the Old Stone Bridge stands whole." },
        { "say": "The little footbridge in the garden has mended too." }
      ]
    },
    {
      "when": { "item": "offering" },
      "effects": [
        { "take": "offering" },
        { "set": "crossing" },
        { "xp": 15 },
        { "gold": 20 },
        { "say": "You lay the moss-wrapped offering in the stone bowl." },
        { "say": "Far away stone grinds. The Old Stone Bridge is whole again!" }
      ]
    },
    {
      "effects": [{ "say": "The old shrine waits for an offering from the Whispering Woods." }]
    }
  ]
}
```

The flag case comes first, so revisiting after `crossing` is set only shows dialogue and cannot
consume a second offering or duplicate the 15 XP / 20 gold. The middle case checks `item`
before `take`; the runtime also checks **all** `take` requirements in the selected case before
running any effect, so an insufficient selected case is a no-op rather than a partial consume.

### Effects

Each effect is a single-key object. Validation allows these keys:

| Effect | Behavior |
|---|---|
| `{ "say": "text" }` | Opens dialogue, auto-wraps into pages, uses event `name`/speaker. Dialogue pauses the queue and resumes remaining effects after closing. |
| `{ "go": { "map": "id", "spawn": "name" } }` | Transfers immediately, sets map/position/facing, resets movement and sets arrival encounter grace. Validation checks map and spawn (including `return-<building>`). |
| `{ "battle": { "id": "encID", "ids": ["rat"] } }` | Runs a real fight first, in listed order, max 5 enemy ids. On victory only, records `g.won[encID] = true` and then runs the case's remaining effects. On escape no won/remaining effects run. On defeat the party is restored and moved to `manifest.recovery`; remaining effects and `won` are not committed. |
| `{ "take": "item" }` | Decrements item by 1; validation item must be in `catalog.items` or `manifest.questItems`. |
| `{ "give": "item" }` | Adds 1 of the item. |
| `{ "set": "flag" }` | Sets `g.flags.flag = true`. |
| `{ "gold": 20 }` / `{ "xp": 10 }` | Non-negative integer rewards; XP can level the party. |
| `{ "rest": true }` | Restores the party (`RPG.rest`). |
| `{ "service": "inn" }` | Opens a town service UI: `inn`, `shop`, `smith`, `temple` or `tavern`. |
| `{ "stage": "accepted" }` | Sets quest stage to `accepted`, `return`, or `done`. |
| `{ "ending": true }` | Sets `manifest.lightFlag`, returns to `manifest.entry`, clears the effect queue, plays the crystal beam, then shows the completion/reward panel; continuing puts the player back on the entry map at the entry spawn. |

Battle-first is implemented in `field/campaign.js`: `triggerEvent` separates battle effects from
the rest of the chosen case, queues battles first, and passes the remaining effects and `saveGame`
as the victory continuation. Example from `content/pass/pass_office.json` (`Quinn`): the real
trial battle `pass_trial` must be won before `give: "pass"`, `set: "passGranted"` and the reward
line run; losing or escaping leaves `pass` ungranted and `won.pass_trial` unset.

### Buildings and templates

```json
"templates": {
  "cottage": { "art": "cottage", "w": 5, "h": 4, "door": { "x": 2, "y": 3 } }
},
"buildings": [
  {
    "id": "pass_ferryOffice",
    "template": "cottage",
    "x": 5,
    "y": 13,
    "cases": [{ "effects": [{ "go": { "map": "pass_office", "spawn": "south" } }] }]
  }
]
```

`x,y` are the top-left of the footprint. The template supplies `w,h`, art and relative door
offset; the runtime creates a blocked door event at `(x+door.x, y+door.y)` with id equal to the
building id and uses instance `cases` (falling back to template `cases`). The automatic
`return-<id>` spawn is always `(doorX, doorY+1)` facing `down`. A building id shares the global
event id namespace and must be unique. Validation checks bounds, template/door/art, active door
art and return spawn walkability.

### Overlays and persistent geography

Overlays replace a row symbol at `(x,y)` when their `when` matches; they are checked in array
order, so the last matching overlay wins. Art, collision and interaction all read the same
resolved symbol/state. Driftwood's Old Stone Bridge is the working example in
`content/driftwood/island.json`:

- Base rows have `B` (`{ "art": "broken", "walk": false }`) across the river at column 26,
  rows 24–27.
- Two bridge events (`isl_bridge_south` at 26,27 and `isl_bridge_north` at 26,24) have
  `"when": { "unset": "crossing" }` and explain the break from either bank.
- Four overlays switch `(26,24)`–`(26,27)` to tile `"="` (`{ "art": "bridge", "walk": true }`)
  when `{ "flag": "crossing" }`. After the shrine sets `crossing`, the tiles become walkable
  and the blocking bridge events become inactive from the same save state.
- The same state also drives signs/NPC dialogue and the miniature bridge artwork; reload on
  either bank keeps the change because flags are saved.

`f2.json` uses the same overlay technique for `drain` (flooded tiles become `F` drained and the
north gate opens), and `f5.json` overlays the crystal tile to lit `k` when `crystalRestored`.
If you add a one-time reward, combine a flag/`unset` guard (or `notWon` for fights) with a
first-case repeat branch so reloading cannot grant it twice.

## 6. Alternate campaign fixture (`?campaign=pass`)

The pass campaign is made entirely from content files plus existing catalog, art, renderers and
runtime. Launch `http://127.0.0.1:8764/?campaign=pass` (or append `?campaign=pass` to any hosted
URL). It exercises the second acceptance demonstration without engine edits:

- `content/pass/manifest.json`: `id: "pass"`, entry/recovery `pass_island`/`dock`,
  `maps: ["pass_island", "pass_office", "pass_vault"]`, shared `catalog: "../catalog.json"`,
  `questItems: ["pass"]`, `lightFlag: "passBeaconLit"`, `legacy: {}`, and objectives ordered
  beacon → gate open → pass granted → ferry office → default.
- `pass_island.json`: `profile: "overworld"`, `theme: "wild"`. Starts at dock (6,21) facing up.
  A `cottage` template is instantiated as building `pass_ferryOffice` at (5,13), producing its
  door at (7,16) and automatic return spawn `return-pass_ferryOffice` at (7,17) facing down.
  `pass_gate` at (15,10) has `when: { "unset": "passGateOpen" }`; while active it blocks the
  road with a sealed-gate explanation. Its first case checks `item: "pass"`, then consumes
  `take: "pass"`, sets `passGateOpen`, and says the gate opens. Once set, the event is inactive
  and the underlying road tile is walkable. The guide NPC Wren and signs respond to
  `passGranted`, `passGateOpen`, and `passBeaconLit`.
- `pass_office.json`: `profile: "local"`, `theme: "wild"` interior behind the cottage door.
  Ferrymaster Quinn offers a real battle (`pass_trial`, enemies `slime` and `rat`). Only after
  victory do `give: "pass"`, `set: "passGranted"` and the reward dialogue run. Its exit event
  goes to `pass_island` spawn `return-pass_ferryOffice`, placing the player back below the
  ferry-office door facing down.
- `pass_vault.json`: `profile: "tower"`, `theme: "f1"`. Its rows are a reused f1 dungeon room
  with distinct map/event/flag ids. The chest `passVaultChest` is guarded by
  `unset: "passVaultChest"` and grants a Greater Potion and 50 gold once. The beacon event
  `pass_vaultBeacon` has a repeat case when `passBeaconLit` is already set, otherwise
  `set: "passBeaconLit"` plus `ending: true`; the ending sets the same light flag, returns to
  `pass_island` dock, plays the beam and shows the completion panel. `pass_island` event
  `pass_vaultDoor` enters the vault, and `pass_vaultExit` returns to `pass_island` spawn
  `vault`.

Saves are stored under `tot-island-v1:pass`, separate from `tot-island-v1:driftwood`; because
`legacy` is `{}` and there is no matching old map, an old `tot-adventure-v1` save is not
silently merged into the fixture. `tests/pass.cjs` drives the full route with real battles and
asserts the Driftwood save bytes are unchanged, then reloads both campaigns to verify separate
progress. `tests/validate.cjs` validates the pass campaign with the same validator as Driftwood.

## 7. Audit: remaining campaign assumptions and gaps

These are code-audit findings from the current tree, not new engine edits. The pass fixture is
demonstrated to run through the shared engine and shared catalog; it does not exercise every
content shape.

### Still Driftwood-specific or engine-coupled

- **Campaign selection defaults to Driftwood.** `field/loader.js` defaults omitted `?campaign=`
  to `driftwood`, restricts campaign ids to `[A-Za-z0-9_-]+`, and assumes the directory layout
  `content/<campaign>/manifest.json` with map files alongside. The alternate launcher is the
  tested `?campaign=pass` option; there is no campaign picker in the UI.
- **Dormant fallback loader/new-game in `field/campaign.js`.** Because the normal loader
  populates `window.Book`, the in-controller `loadBook`/`pickManifestUrl` path is normally not
  used, but it still contains `content/driftwood/manifest.json` and `?manifest`/`?book`/`?fixture`
  fallbacks. `fallbackNewGame` also still hardcodes village `(12,24)`, the four Driftwood heroes
  and fallback item counts; it is used only if `RPG.newGame` is unavailable or fails. The normal
  new-game path uses `manifest.entry` and `catalog.json`.
- **Party presentation is tuned to the catalog's four heroes.** `campaign.js` has `HERO_VIS`
  entries and fallback colors/classes for `aldric`, `mira`, `orin`, `rowan`; other hero ids get
  a generic menu appearance. The catalog and AdventureFight are data-driven, but a different
  roster/class kit is not exercised by the pass fixture.
- **Village profile is not generic.** `VillageArt` in `field/world.js` paints the hand-built
  Driftwood harbor backdrop at fixed coordinates (sea line `SEA_Y`, dock ropes/plaza medallion,
  fixed props and palette). It reads map rows/tiles, building instances and active events, but
  only has bespoke drawing for some event arts (sign/notice, well, lamp and NPC styles) plus
  building variants; other event art names accepted by validation are not painted there. The
  alternate fixture avoids `profile: "village"` entirely. New locations should normally use
  `overworld`, `local` or `tower`.
- **Fixed art registries and renderer semantics.** Terrain/event art names are checked against
  the lists in `field/validation.js` plus optional runtime registrations; the pass fixture adds
  no art, only new arrangements. `IslandArt` directly reads only `manifest.lightFlag` for
  lighting, but its `bridge` event art is drawn as the collapsed bridge and its landmark art is
  a fixed set of sprites. `TowerArt` (in `field/maps.js`) selects tile visuals by `map.theme`
  (`f1`–`f5`): tile/art combinations outside that theme's character table fall back to wall
  drawing, so copied rooms should keep their theme and matching tile vocabulary. It also
  special-cases enemy ids `warden` and `tidekeeper` for boss marker colors and hints. The
  pass vault uses a sign sprite shared by tower rooms. The optional `manifest.homeward`
  destination sets where play resumes after the ending.
- **Legacy migration is campaign-declared but only `legacy.wild` is validated.** The runtime
  supports `manifest.legacy` entries keyed by old map id, plus optional `legacy.stages`,
  `legacy.flags`, `legacy.items`, `legacy.won` and `legacy.rules` progress mappings, and preserves `tot-adventure-v1`.
  `field/validation.js` only checks the `legacy.wild` reference; other legacy keys are trusted
  at runtime. Unmappable legacy saves require explicit recovery confirmation.
- **Story flags are content-driven.** No Driftwood story flag names (such as `crossing`,
  `offering`, `petReturned`, `drain`, `warden`, `tidekeeper`, `crystalRestored`, `marenDone`)
  are read by engine branches; quest stages are generic (`arrive`/`accepted`/`return`/`done`)
  and `lightFlag` comes from the manifest. Remaining special cases are the defaults/art cases
  listed above rather than progression logic.

### Demonstrated versus untested assumptions

- **Covered by repository checks:** `node tests/validate.cjs` validates Driftwood, pass and the
  intentionally invalid fixture with file/record diagnostics. `node --test` covers Node-side
  campaign/battle/fight/maps logic. Browser test scripts cover the full Driftwood route
  (`smoke.cjs`, including `TOUCH=1` and `BEACH=1` variants), the alternate pass route and save
  isolation (`tests/pass.cjs`), and legacy migration, unmappable recovery, blocked-spawn
  recovery, defeat recovery, input consumption, bridge gating and shrine/bridge reload
  persistence (`tests/recovery.cjs`). Those browser scripts need `playwright-core` and a
  Chromium/Chrome binary; the game runtime itself needs no dependency install.
- **Not exercised by the pass fixture:** campaigns using `profile: "village"` with a changed
  backdrop, new terrain/event art without engine registration, a hero roster other than the
  catalog's four heroes, a sixth tower theme, extra legacy mapping keys beyond `legacy.wild`,
  and arbitrary non-`catalog.json` art/balance systems. These remain assumptions of the current
  renderers/runtime rather than proven content-only extensions.
