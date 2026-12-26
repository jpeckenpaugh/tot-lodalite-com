# Content Author Guide

This guide describes the content contract implemented by the current code. Examples use real
map files and tested behavior in `content/driftwood/`, `content/pass/` and
`content/stonehaven/`. For town/interior authoring recipes (linked house, props, NPC motion,
merchant stock, restrictions and checks) see `TOWNS.md`. See `README.md` for running the game
and tests.

## 1. How a campaign boots

`index.html` loads `field/props.js`, `field/settlement.js` and `field/loader.js`. The loader:

1. Reads `?campaign=<id>` from the URL (`[A-Za-z0-9_-]+`); omitted means `driftwood`.
2. Fetches `content/<id>/manifest.json`, its `catalog` path relative to the manifest, and every
   map in `manifest.maps` from `content/<id>/<mapId>.json` (alongside the manifest).
3. Publishes `window.Book = { manifest, maps: { id: map }, catalog }`.
4. Loads the runtime classic scripts (`world.js`, `atlas.js`, `ui.js`, `duel.js`, `rpg.js`,
   `maps.js`, `island.js`, `foes.js`, `backdrops.js`, `fight.js`, `validation.js`,
   `campaign.js`), validates the book with `IslandValidation.validate(Book)`, then deep-freezes
   the content definitions. Invalid content stops boot with a visible error listing file,
   record id and problem. `tests/invalid.json` is the deliberately malformed fixture;
   `node tests/validate.cjs` checks Driftwood, pass, Stonehaven when present, and its
   diagnostics.

Saves are versioned (`v: 1`) and bound to `manifest.id` under
`localStorage["tot-island-v1:" + manifest.id]`. The old key `tot-adventure-v1` is preserved and
migrated/offered recovery through `manifest.legacy` (see the audit below). `theme` is runtime
state and is not persisted.

### Manifest

Current Driftwood manifest shape (abbreviated):

```json
{
  "id": "driftwood",
  "entry": { "map": "village", "spawn": "pier" },
  "recovery": { "map": "village", "spawn": "gate" },
  "maps": ["village", "inn", "inn-upstairs", "store", "island", "f1", "f2", "f3", "f4", "f5"],
  "catalog": "../catalog.json",
  "questItems": ["offering"],
  "objectives": [
    { "when": { "stage": "done" }, "text": "Explore the island.\nThe tide is calm." },
    { "when": {}, "text": "Explore Driftwood and\nfind a way north." }
  ],
  "lightFlag": "crystalRestored",
  "homeward": { "map": "island", "spawn": "tower" },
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
- Optional `homeward` is a `{ map, spawn }` destination used after the ending when present.
- `legacy` maps old save map ids/spawns and optional `flags`, `items`, `won`, `stages` and
  `rules`; empty object means no legacy mapping. Validation checks `legacy.wild`.

### Maps, profiles and art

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
- **Profiles/themes:** `village` is the town profile (`theme: "village"`, town renderer with
  building templates/looks, props and NPC styles); `local` is for interiors and local maps
  (`theme: "village"` or `"wild"` in current content); `overworld` uses `IslandArt` (`wild` or
  other valid theme); `tower` uses `TowerArt` (`f1`–`f5`).
- Validation accepts only the known art lists for the profile unless extra names are
  registered in JS (`IslandValidation.registerArt(renderer, category, names)` or
  `manifest.artRegistry`/`registries`). Current town/room content uses built-in arts only; see
  `TOWNS.md` and `field/validation.js` for the exact lists.
- Buildings are data records: templates allow `art` `cottage` or `gate` (default footprint
  `5x4`, door offset `{ "x": 2, "y": 3 }`), and instances take optional look fields `style`,
  `roof`, `walls`, `sign`. Props use `art: "prop"` plus `prop`; NPCs use `art: "npc"` plus
  optional `style`, `motion` and `business`. See `TOWNS.md`.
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
| `Atlas.buildings(g)` | Building instances with footprint, door position and look metadata (`style`, `roof`, `walls`, `sign`). |

## 2. Link maps and place buildings

Town and interior examples are in `content/stonehaven/` and `TOWNS.md`; `content/pass/` shows a
small overworld/tower campaign. Every transfer uses the same `go` effect shape:
`{ "go": { "map": "id", "spawn": "name" } }`.

Buildings derive door, footprint, art and return spawn from one instance:

```json
"templates": {
  "cottage": { "art": "cottage", "w": 5, "h": 4, "door": { "x": 2, "y": 3 } }
},
"buildings": [
  {
    "id": "my_inn",
    "template": "cottage",
    "x": 4,
    "y": 2,
    "style": "inn",
    "roof": "#b5533c",
    "walls": "timber",
    "sign": "inn",
    "cases": [
      { "effects": [{ "go": { "map": "my_inn_room", "spawn": "south" } }] }
    ]
  }
]
```

- Footprint is `x,y` top-left plus template `w,h`; the door event is at
  `(x + door.x, y + door.y)` with id equal to the building id and the instance/template `cases`.
- `Atlas.spawn(map, "return-<buildingId>")` resolves to `(doorX, doorY + 1)` facing `down`.
  Interior exits link back to that auto spawn, so moving the instance moves artwork, collision,
  door interaction and return point together. Keep the return tile in bounds and walkable.
- All event/building ids are unique across the whole campaign. Validation checks templates,
  door offsets, look fields, active doors, cases, footprint bounds and auto-return walkability.
- A building may carry optional `when` to toggle it with the same condition contract as events.
- `stairUp`/`stairDown` props link floors through ordinary `go` effects (see
  `content/driftwood/inn.json` and `inn-upstairs.json`).

## 3. Conditions, cases, effects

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
- `map`: exact match to the current map id.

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
before `take`; validation/runtime check **all** `take` requirements in the selected case before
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
| `{ "service": "inn" }` | Opens a town service UI: `inn`, `shop`, `smith`, `temple` or `tavern`. If the triggering NPC event has `business`, that NPC's business object (stock/cost/rumors) is passed to the service UI for that opening; see `TOWNS.md`. |
| `{ "stage": "accepted" }` | Sets quest stage to `accepted`, `return`, or `done`. |
| `{ "ending": true }` | Sets `manifest.lightFlag`, returns to `manifest.entry`, clears the effect queue, plays the crystal beam, then shows the completion/reward panel; continuing puts the player back on the entry map at the entry spawn. |

Battle-first is implemented in `field/campaign.js`: `triggerEvent` separates battle effects from
the rest of the chosen case, queues battles first, and passes the remaining effects and
`saveGame` as the victory continuation. Example from `content/pass/pass_office.json`
(`Quinn`): the real trial battle `pass_trial` must be won before `give: "pass"`,
`set: "passGranted"` and the reward line run; losing or escaping leaves `pass` ungranted and
`won.pass_trial` unset.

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

## 4. Current campaigns

### Driftwood (default)

`content/driftwood/manifest.json` lists the town `village`, its interiors (`inn`, `inn-upstairs`,
`store`, `smith`, `temple`, `tavern`, `elder`, `warehouse`, `fisher`, `cottage`), overworld
`island`, `woods`, `beach`, `shrine`, and tower `f1`–`f5`. The town uses `profile: "village"`,
`theme: "village"` with styled `cottage`/`gate` building instances, props and styled NPCs.
Interiors use `profile: "local"`. `village-merchant` in `village.json` and `inn-innkeeper` in
`inn.json` carry NPC-scoped `business` data; `inn.json`/`inn-upstairs.json` exercise stairs.

### Stonehaven

`content/stonehaven/` is the reusable town-and-rooms campaign: `stonehaven.json` (town with
ten building instances, `cottage` and `gate` templates, props, NPCs and `sh_cart_merchant`
merchant stock) plus ten `stonehaven_*.json` interiors (`inn`, `apothecary`, `iron_smith`,
`steel_smith`, `elderhouse`, `tavern`, `temple`, `warehouse`, `miner_cottage`, `mine`). It uses
the shared `content/catalog.json`, has `legacy: {}` and launches with
`?campaign=stonehaven`. See `TOWNS.md`.

### Pass fixture (`?campaign=pass`)

The pass campaign is made entirely from content files plus the shared catalog, art, renderers
and runtime. Launch it with `?campaign=pass`. It exercises a second content-only campaign:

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

Saves are stored under `tot-island-v1:pass`, separate from `tot-island-v1:driftwood` and
`tot-island-v1:stonehaven`; because `legacy` is `{}` and there is no matching old map, an old
`tot-adventure-v1` save is not silently merged into the fixture. `tests/pass.cjs` drives the
full route with real battles and asserts the Driftwood save bytes are unchanged, then reloads
both campaigns to verify separate progress. `tests/validate.cjs` validates all three campaigns
with the same validator.

## 5. Audit: remaining campaign assumptions and gaps

These are code-audit findings from the current tree, not new engine edits.

### Still engine-coupled or finite

- **Campaign selection defaults to Driftwood.** `field/loader.js` defaults omitted
  `?campaign=` to `driftwood`, restricts campaign ids to `[A-Za-z0-9_-]+`, and assumes the
  directory layout `content/<campaign>/manifest.json` with map files alongside. Selection is
  via URL (`?campaign=stonehaven`, `?campaign=pass`); there is no in-game campaign picker.
- **Dormant fallback loader/new-game in `field/campaign.js`.** Because the normal loader
  populates `window.Book`, the in-controller `loadBook`/`pickManifestUrl` path is normally not
  used, but it still contains `content/driftwood/manifest.json` and `?manifest`/`?book`/
  `?fixture` fallbacks. `fallbackNewGame` also still hardcodes village `(12,24)`, the four
  Driftwood heroes and fallback item counts; it is used only if `RPG.newGame` is unavailable or
  fails. The normal new-game path uses `manifest.entry` and `catalog.json`.
- **Party presentation is tuned to the catalog's four heroes** (`aldric`, `mira`, `orin`,
  `rowan`); other hero ids get a generic menu appearance. The catalog and AdventureFight are
  data-driven, but a different roster/class kit is not exercised by the fixtures.
- **Art registries are finite built-in lists per profile.** `field/validation.js` defines known
  terrain/event art for `VillageArt`, `IslandArt` and `TowerArt`; optional runtime registration
  exists (`IslandValidation.registerArt`, `artRegistry`/`registries`), but current campaigns use
  built-in art only. Town building looks use the fixed template arts (`cottage`, `gate`) and
  style/roof/walls/sign fields; props use the fixed `TownProps` prop list; NPCs use the fixed
  `TownProps` style list with `wander`/`patrol`/`seated`/`working` motion. Arbitrary new sprite
  art, fonts, palettes or gameplay behavior cannot be added from content JSON alone.
- **Theme/runtime coupling.** `TowerArt` selects tile visuals by `map.theme` (`f1`–`f5`);
  combinations outside that theme's vocabulary can fall back to wall drawing, so copied rooms
  keep their theme and matching tile vocabulary. The village profile paints its harbor setting
  and town renderer around the map's rows/buildings/events; it is a reusable town layout with
  the built-in vocabulary, not an arbitrary new backdrop engine.
- **Legacy migration is campaign-declared but only `legacy.wild` is validated.**
  `field/validation.js` checks the `legacy.wild` reference; optional `legacy.stages`,
  `legacy.flags`, `legacy.items`, `legacy.won` and `legacy.rules` are trusted at runtime, and
  `tot-adventure-v1` is preserved. Unmappable legacy saves require explicit recovery
  confirmation.
- **Story flags are content-driven.** No Driftwood story flag names (such as `crossing`,
  `offering`, `petReturned`, `drain`, `warden`, `tidekeeper`, `crystalRestored`, `marenDone`)
  are read by engine branches; quest stages are generic (`arrive`/`accepted`/`return`/`done`)
  and `lightFlag` comes from the manifest.

### Demonstrated versus untested assumptions

- **Covered by repository checks:** `node tests/validate.cjs` validates Driftwood, pass,
  Stonehaven and the intentionally invalid fixture with file/record diagnostics. `node --test`
  covers Node-side campaign/battle/fight/maps, town/prop/NPC/business data, renderer registries
  and content-only relocation/insertion. Browser scripts cover the full Driftwood route
  (`smoke.cjs`, including `TOUCH=1` and `BEACH=1` variants), the town/services walk
  (`TOWNS=1` against Driftwood and `?campaign=stonehaven`, including buildings, returns,
  upstairs, services and scoped stock), the alternate pass route and save isolation
  (`tests/pass.cjs`), and legacy migration, unmappable recovery, blocked-spawn recovery, defeat
  recovery, input consumption, bridge gating and shrine/bridge reload persistence
  (`tests/recovery.cjs`). Those browser scripts need `playwright-core` and a Chromium/Chrome
  binary; the game runtime itself needs no dependency install.
- **Not exercised:** campaigns outside the current three, new terrain/event art without engine
  registration, a hero roster other than the catalog's four heroes, a sixth tower theme, extra
  legacy mappings beyond those in the manifest, or arbitrary non-`catalog.json` balance systems.
  These remain engine assumptions rather than proven content-only extensions.
