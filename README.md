# The Tower of Tides

A static, classic-script browser RPG. `index.html` boots `field/loader.js`, which loads a
JSON campaign into `window.Book` and then loads the existing renderers and runtime.

Content lives in `content/`:

- `content/driftwood/` — the main campaign (`manifest.json` + one JSON file per map).
- `content/pass/` — the alternate campaign fixture, launched with `?campaign=pass`.
- `content/catalog.json` — shared heroes, items, abilities, gear and enemies.
- `content/GUIDE.md` — author guide, examples, fixture explanation and audit notes.

## Run locally

The game fetches JSON with `fetch`, so serve the repository over static HTTP (no build step,
bundler or install is required for the game itself):

```sh
python3 -m http.server 8764
# Open http://127.0.0.1:8764/
# Alternate campaign fixture: http://127.0.0.1:8764/?campaign=pass
```

No `?campaign=` parameter loads `driftwood`. Keyboard: arrows/WASD move, E/Space interact and
confirm, Escape cancels, Enter opens the menu. On touch devices the on-screen D-pad, START,
A and B buttons appear and drive the same inputs.

## Tests

Run from the repository root.

```sh
node tests/validate.cjs              # content validation (both campaigns + invalid fixture)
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

# Alternate campaign browser acceptance (?campaign=pass; default target 127.0.0.1:8764)
NODE_PATH=../lodalite-net/node_modules node tests/pass.cjs [url]

# Legacy migration, recovery, input consumption, bridge/shrine persistence checks
NODE_PATH=../lodalite-net/node_modules node tests/recovery.cjs [url]
```

`smoke.cjs` drives the real battle UI, prints a playtest summary (time, battles, level at bridge
and tower) and accepts `TOUCH=1` / `BEACH=1`. `tests/pass.cjs` and `tests/recovery.cjs` do not
use `TOUCH`/`BEACH`; they take an optional target URL argument and default to
`http://127.0.0.1:8764/`.

## Layout

- `index.html` — page shell and touch buttons; loads only `field/loader.js`.
- `field/` — loader, validation, Atlas, renderers (`world.js`, `island.js`, `maps.js`),
  UI/RPG/battle code and the generic campaign controller (`campaign.js`).
- `content/driftwood/` — Driftwood manifest and maps (`village`, `inn`, `store`, `island`,
  `woods`, `beach`, `shrine`, `f1`–`f5`).
- `content/pass/` — alternate campaign (`pass_island`, `pass_office`, `pass_vault`).
- `tests/` — validation script, browser acceptance/recovery tests and `invalid.json`.
- `smoke.cjs` — full-route browser smoke runner.
