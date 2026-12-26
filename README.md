# The Tower of Tides

A static, classic-script browser RPG. `index.html` loads `field/props.js`, `field/settlement.js`
and `field/world.js`, then `field/loader.js`, which loads a JSON campaign into `window.Book` and
then loads the existing renderers and runtime.

Content lives in `content/`:

- `content/driftwood/` — the main campaign (`manifest.json` + one JSON file per map, including
  the village and its interiors).
- `content/stonehaven/` — the reusable town-and-rooms campaign (`manifest.json` + town and
  interiors), launched with `?campaign=stonehaven`.
- `content/pass/` — the alternate campaign fixture, launched with `?campaign=pass`.
- `content/catalog.json` — shared heroes, items, abilities, gear and enemies.
- `content/GUIDE.md` — author guide, examples, fixture explanation and audit notes.
- `content/TOWNS.md` — concise town/room authoring: linked house example, props, NPC motion,
  merchant stock, restrictions, Stonehaven launch and validation tests.
- `content/EFFECTS.md` — creator guide for the five-tab Sprite & Effects Lab gallery, catalog
  artwork/effects metadata, legacy `presentation.scale`, transitions, `Pacing` killing blows and
  material exceptions, `PartyFX`, `Cutscenes` timelines/skipping, and `tests/effects.cjs` /
  `tests/cinematics.cjs`.

## Run locally

The game fetches JSON with `fetch`, so serve the repository over static HTTP (no build step,
bundler or install is required for the game itself):

```sh
python3 -m http.server 8764
# Open http://127.0.0.1:8764/
# Sprite & Effects Lab (standalone gallery, no saves): http://127.0.0.1:8764/gallery.html
# Stonehaven campaign: http://127.0.0.1:8764/?campaign=stonehaven
# Alternate campaign fixture: http://127.0.0.1:8764/?campaign=pass
```

No `?campaign=` parameter loads `driftwood`. Keyboard: arrows/WASD move, E/Space interact and
confirm, Escape cancels, Enter opens the menu. On touch devices the on-screen D-pad, START,
A and B buttons appear and drive the same inputs.

## Tests

Run from the repository root.

```sh
node tests/validate.cjs              # content validation (Driftwood, pass, Stonehaven, invalid fixture)
node --test                          # Node unit tests (battle, campaign, fight, maps, etc.)
```

Browser tests use `playwright-core` and a headless Chromium/Chrome. `playwright-core` is not a
repository dependency; make it resolvable with `NODE_PATH` (for example a sibling install) and
optionally set `CHROME_PATH` if Chromium is not found automatically. Start the static server
above first. The runners intercept scripts in memory only for read-only state getters and use
a virtual clock; they do not modify repository files.

```sh
# Full-route smoke playthrough (default target http://127.0.0.1:8764/; optional url or html path)
NODE_PATH=../lodalite-net/node_modules node smoke.cjs
TOUCH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs          # 390x844 touch controls
BEACH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs          # optional beach-first detour
TOUCH=1 BEACH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs

# Standalone town/services walk against Driftwood and ?campaign=stonehaven
TOWNS=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]

# Alternate campaign browser acceptance (?campaign=pass; default target 127.0.0.1:8764)
NODE_PATH=../lodalite-net/node_modules node tests/pass.cjs [url]

# Legacy migration, recovery, input consumption, bridge/shrine persistence checks
NODE_PATH=../lodalite-net/node_modules node tests/recovery.cjs [url]

# Catalog metadata, SpriteRig, Warden/Tide paint, all 8 DefeatFX and 9 SceneFX checks
NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs [url]

# Pacing timings/killing blows, PartyFX, IslandArt hideLeader, Cutscenes and gallery boot
NODE_PATH=../lodalite-net/node_modules node tests/cinematics.cjs [url]
```

`smoke.cjs` drives the real battle UI, prints a playtest summary (time, battles, level at bridge
and tower) and accepts `TOUCH=1` / `BEACH=1` / `TOWNS=1`. `TOWNS=1` visits the town maps, doors,
returns, interiors, upstairs links, services and scoped merchant stock in Driftwood and
Stonehaven. `tests/pass.cjs` and `tests/recovery.cjs` do not use `TOUCH`/`BEACH`/`TOWNS`; they
take an optional target URL argument and default to `http://127.0.0.1:8764/`. Saves are
campaign-bound under `tot-island-v1:<campaign>`; `tests/pass.cjs` creates a Driftwood save in
the same browser context, runs the full pass route, and asserts the Driftwood save bytes and
both Continue paths stay independent. `tests/cinematics.cjs` also boots both the real campaign
and the gallery and checks timings, killing blows, party/cutscene renderers, full-frame
determinism and state immutability.

## Layout

- `index.html` — page shell and touch buttons; loads `field/props.js`, `field/settlement.js`,
  `field/world.js` and `field/loader.js`. Links to the Sprite & Effects Lab (`gallery.html`,
  `gallery.css`, `field/gallery.js`, `field/studio.js`).
- `field/` — loader, validation, Atlas, town prop/NPC/settlement art (`props.js`,
  `settlement.js`), renderers (`world.js`, `island.js`, `maps.js`), shared presentation timing
  (`pacing.js`), party choreography (`partyfx.js`), full-frame cutscenes (`cutscenes.js`),
  gallery tabs (`gallery.js`, `studio.js`), UI/RPG/battle code and the generic campaign
  controller (`campaign.js`).
- `content/driftwood/` — Driftwood manifest and maps (town `village`, interiors `inn`,
  `inn-upstairs`, `store`, `smith`, `temple`, `tavern`, `elder`, `warehouse`, `fisher`,
  `cottage`, plus `island`, `woods`, `beach`, `shrine`, `f1`–`f5`).
- `content/stonehaven/` — reusable town campaign (`stonehaven` town plus ten interior/mine maps).
- `content/pass/` — alternate campaign (`pass_island`, `pass_office`, `pass_vault`).
- `tests/` — validation, effects, cinematics, boss, walking, pass and recovery browser tests
  plus `invalid.json`.
- `smoke.cjs` — full-route browser smoke runner.
