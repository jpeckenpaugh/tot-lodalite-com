# Authoring Towns and Rooms

Towns and interiors are plain JSON files loaded by `field/loader.js`. A town uses
`profile: "village"` and `theme: "village"`; a linked interior uses `profile: "local"`.
Existing examples:

- `content/stonehaven/stonehaven.json` — town with `cottage` and `gate` templates, styled
  buildings, props, wandering/patrolling/working NPCs and a merchant with stock.
- `content/stonehaven/stonehaven_inn.json`, `stonehaven_temple.json`,
  `stonehaven_iron_smith.json` — local interiors with props and service NPCs.
- `content/driftwood/village.json` — harbor town with building looks, props and
  `village-merchant` (`business.stock` plus `business.rumors`).
- `content/driftwood/inn.json` and `inn-upstairs.json` — inn interior, innkeeper
  `business.cost`/`rumors`, `stairUp`/`stairDown` links and NPC motion.

## A house with a linked room

Put all three files in `content/exampletown/` and add `"exampletown"` as the campaign id.
`mytown.json` has a 5×4 cottage at `(4,2)`, so its door is `(6,5)` and the automatic return
spawn `return-my_inn` is `(6,6)`, facing `down`.

**`content/exampletown/manifest.json`**

```json
{
  "id": "exampletown",
  "entry": { "map": "mytown", "spawn": "start" },
  "recovery": { "map": "mytown", "spawn": "start" },
  "maps": ["mytown", "my_inn_room"],
  "catalog": "../catalog.json",
  "questItems": [],
  "objectives": [{ "when": {}, "text": "Explore the town." }],
  "lightFlag": "townLit",
  "legacy": {}
}
```

**`content/exampletown/mytown.json`**

```json
{
  "id": "mytown",
  "profile": "village",
  "theme": "village",
  "rows": [
    "################",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "#..............#",
    "################"
  ],
  "tiles": {
    "#": { "art": "wall", "walk": false },
    ".": { "art": "grass", "walk": true }
  },
  "spawns": {
    "start": { "x": 2, "y": 9, "facing": "down" }
  },
  "templates": {
    "house": { "art": "cottage", "w": 5, "h": 4, "door": { "x": 2, "y": 3 } }
  },
  "buildings": [
    {
      "id": "my_inn",
      "template": "house",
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
  ],
  "events": [
    {
      "id": "my_guard",
      "x": 11,
      "y": 3,
      "art": "npc",
      "style": "guard",
      "name": "Gate Guard",
      "motion": {
        "kind": "patrol",
        "points": [{ "x": 11, "y": 3 }, { "x": 11, "y": 7 }]
      },
      "cases": [{ "effects": [{ "say": "The square is quiet today." }] }]
    },
    {
      "id": "my_merchant",
      "x": 3,
      "y": 3,
      "art": "npc",
      "style": "merchant",
      "name": "Market Merchant",
      "motion": { "kind": "wander", "radius": 2 },
      "business": {
        "stock": [
          { "id": "potion", "price": 12 },
          { "id": "antidote", "price": 8 }
        ],
        "cost": 5,
        "rumors": [["HARBOR GOSSIP", "The inn stays warm all winter."]]
      },
      "cases": [{ "effects": [{ "service": "shop" }] }]
    },
    {
      "id": "my_crate",
      "x": 12,
      "y": 8,
      "art": "prop",
      "prop": "crate",
      "cases": [{ "effects": [{ "say": "A crate of apples." }] }]
    }
  ],
  "overlays": [],
  "encounters": { "chance": 0, "groups": [] }
}
```

**`content/exampletown/my_inn_room.json`**

```json
{
  "id": "my_inn_room",
  "profile": "local",
  "theme": "village",
  "rows": [
    "############",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "############"
  ],
  "tiles": {
    "#": { "art": "wall", "walk": false },
    ".": { "art": "floor", "walk": true }
  },
  "spawns": {
    "south": { "x": 6, "y": 8, "facing": "up" }
  },
  "templates": {},
  "buildings": [],
  "events": [
    {
      "id": "my_inn_exit",
      "x": 6,
      "y": 9,
      "art": "door",
      "cases": [
        { "effects": [{ "go": { "map": "mytown", "spawn": "return-my_inn" } }] }
      ]
    },
    {
      "id": "my_room_table",
      "x": 5,
      "y": 3,
      "art": "prop",
      "prop": "table",
      "cases": [{ "effects": [{ "say": "A table by the fire." }] }]
    },
    {
      "id": "my_room_keeper",
      "x": 4,
      "y": 2,
      "art": "npc",
      "style": "villager",
      "name": "Innkeeper",
      "motion": { "kind": "seated" },
      "cases": [{ "effects": [{ "say": "Rest by the fire." }] }]
    }
  ],
  "overlays": [],
  "encounters": { "chance": 0, "groups": [] }
}
```

This example validates with `node tests/validate.cjs`-style checks: every map id matches its
filename, every spawn and the auto return tile are walkable in the base state, and every
`go` target exists.

## Buildings and templates

- A template in `templates` needs `art`: **`cottage` or `gate` only**. `w`, `h` default to
  `5`, `4`; `door` defaults to `{ "x": 2, "y": 3 }`.
- A building instance in `buildings` needs `id`, `template`, integer `x`, `y`. `x,y` is the
  top-left of the footprint. The door event is created at `(x + door.x, y + door.y)` with the
  building's `id`; its interaction uses instance `cases` or template `cases`.
- Optional look fields on a template or instance: `style` (below), `roof` as `#rgb` or
  `#rrggbb`, `walls` as `stone` or `timber`, and `sign` as a style name. Optional instance
  fields include `when`, `name`, `doorArt`; `cases` must exist on the instance or template.
- The automatic spawn named `return-<buildingId>` is always the door tile plus one tile down,
  facing `down`. It must be in bounds and walkable. Validation also requires every active
  building door tile to resolve.
- Building ids share the campaign-wide event id namespace. All ids across all maps/events/
  buildings must be unique.

Allowed `style` / `sign` names:

`inn`, `apothecary`, `smith`, `temple`, `tavern`, `elder`, `warehouse`, `fisher`,
`cottage`, `gate`, `stall`.

## Props

Add a prop as an event with `art: "prop"` and a `prop` string. Existing event art names keep
working. Allowed `prop` values:

`table`, `chair`, `wardrobe`, `shelf`, `bottle`, `forge`, `anvil`, `pew`, `altar`,
`candle`, `lamp`, `barrel`, `crate`, `plant`, `painting`, `book`, `fireplace`,
`partition`, `stairUp`, `stairDown`, `net`, `cart`, `stall`, `boat`, `fence`, `well`,
`fountain`, `flower`, `tree`, `bush`, `rock`, `post`, `laundry`, `garden`, `sack`.

```json
{
  "id": "room-wardrobe",
  "x": 2,
  "y": 2,
  "art": "prop",
  "prop": "wardrobe",
  "cases": [{ "effects": [{ "say": "Winter coats line the wardrobe." }] }]
}
```

## NPCs, motion and merchant stock

Use `art: "npc"` and a `style` string. Allowed styles:

`guard`, `sailor`, `worker`, `merchant`, `elder`, `priest`, `child`, `villager`, `smith`,
`fisher`, `maren`, `cat`, `dog`.

Optional `motion` is only valid on `art: "npc"` and accepts these shapes:

```json
{ "kind": "wander", "radius": 2 }
{ "kind": "patrol", "points": [{ "x": 11, "y": 3 }, { "x": 11, "y": 7 }] }
{ "kind": "seated" }
{ "kind": "working" }
```

`motion.kind` must be one of `wander`, `patrol`, `seated`, `working`; unknown fields are
rejected. `radius`, when present, is a positive integer and `patrol` requires a non-empty
`points` array. Every point and the event's `radius` box must stay in map bounds. Example:
`content/stonehaven/stonehaven.json` uses patrol for `sh_mine_guard` and wander for
`sh_mine_wanderer`; `content/driftwood/inn.json` uses `seated` and `working`.

Optional `business` is only valid on `art: "npc"` and belongs to that NPC. Put the service
effect on the same NPC so its stock/cost/rumors are opened with that service:

```json
{
  "id": "my_merchant",
  "x": 3,
  "y": 3,
  "art": "npc",
  "style": "merchant",
  "name": "Market Merchant",
  "business": {
    "stock": [
      { "id": "potion", "price": 12 },
      { "id": "antidote", "price": 8 }
    ],
    "cost": 5,
    "rumors": [["HARBOR GOSSIP", "The inn stays warm all winter."]]
  },
  "cases": [{ "effects": [{ "service": "shop" }] }]
}
```

- `stock` is an array of `{ "id", "price" }`; `id` must be in `catalog.items`,
  `catalog.gear` or `manifest.questItems`; `price` is a non-negative integer.
- `cost` is a non-negative integer (used by e.g. inn/temple service pricing; see
  `content/stonehaven/stonehaven_inn.json` and `stonehaven_temple.json`).
- `rumors` is an array of `[title, text]` string pairs, both non-empty.
- Unknown business fields are rejected. Existing examples: `sh_cart_merchant` in
  `content/stonehaven/stonehaven.json`, `sh_apoth_shopkeeper` in
  `stonehaven_apothecary.json`, `sh_iron_smith_npc` in `stonehaven_iron_smith.json`, and
  `inn-innkeeper` in `content/driftwood/inn.json`.

## Upper floors and exits

Use `stairUp`/`stairDown` props with `go` effects. Existing two-floor example:
`content/driftwood/inn.json` has `inn-stairs-up` (`prop: "stairUp"`) going to map
`inn-upstairs` spawn `south`; `inn-upstairs.json` has a spawn `return-inn-upstairs` and
`inn-upstairs-exit` (`prop: "stairDown"`) going back to `inn` spawn `return-inn-upstairs`.
Interior exits normally return to the town via the auto spawn `return-<buildingId>`.

## Restrictions checklist

- Only `profile`: `village` (town, `theme: "village"`), `local` (rooms, current rooms use
  `theme: "village"` or `"wild"`), `overworld`, `tower`; themes are `wild`, `village`,
  `f1`–`f5`. See `field/validation.js` for the authoritative art lists per profile.
- Rows must be rectangular non-empty strings; every symbol used must be a single-character key
  in `tiles` with a known `art` for that profile and boolean `walk`.
- Spawns need integer `x,y` in bounds, walkable tiles, and `facing` one of
  `up`, `down`, `left`, `right`.
- Map `id` must equal the filename and manifest `maps` entry. Every map listed in
  `manifest.maps` must be loaded and vice versa.
- Events need unique ids, in-bounds `x,y`, `art` valid for the profile, and at least one case.
  Only `art: "prop"` uses `prop`; `style`/`motion`/`business` are only valid on `art: "npc"`.
- New colors/fonts/art are not data-driven: use the listed prop/NPC/building styles or add
  engine art registration; arbitrary code/expression strings in JSON are not supported.
- Conditions and effects are the existing single-key contract documented in
  `content/GUIDE.md`.

## Launch Stonehaven

```sh
python3 -m http.server 8764
# then open:
# http://127.0.0.1:8764/?campaign=stonehaven
```

Omitted `?campaign=` still opens Driftwood. Stonehaven's manifest lists the town
`stonehaven` and ten `stonehaven_*.json` rooms/maps (`stonehaven_inn`, `_apothecary`,
`_iron_smith`, `_steel_smith`, `_elderhouse`, `_tavern`, `_temple`, `_warehouse`,
`_miner_cottage`, `_mine`), all sharing `content/catalog.json`.

## Validation and tests

```sh
node tests/validate.cjs
node --test
```

`node tests/validate.cjs` validates Driftwood, pass, and Stonehaven (when
`content/stonehaven/manifest.json` exists), plus the intentionally malformed
`tests/invalid.json` fixture. It checks map dimensions, symbols, art names, unique event/
building ids, spawn/return walkability, template/door/building look fields, props, NPC
styles/motion, business stock/cost/rumors, and map/spawn references; failures report the
source file and record id.

Browser check for towns and services (requires the static server and `playwright-core`, as in
the README):

```sh
NODE_PATH=../lodalite-net/node_modules TOWNS=1 node smoke.cjs
# optional target URL:
NODE_PATH=../lodalite-net/node_modules TOWNS=1 node smoke.cjs http://127.0.0.1:8764/
```

`TOWNS=1` walks Driftwood and `?campaign=stonehaven` town maps, building doors/returns,
rooms, upstairs links, services, and verifies scoped stock differences.
