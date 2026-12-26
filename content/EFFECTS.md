# Sprite & Effects Guide

Creator reference for the sprite/effects metadata in `content/catalog.json`, the Sprite &
Effects Lab, shared presentation timing, party and cinematic APIs, and the browser regressions.
For campaigns, maps, events and towns see `GUIDE.md` and `TOWNS.md`.

## Sprite & Effects Lab (gallery)

Serve the repository over HTTP and open `http://127.0.0.1:8764/gallery.html` (also linked as
**Effects Gallery** on the title screen). The lab fetches `content/catalog.json` and the two
preview maps `content/driftwood/shrine.json` and `content/driftwood/island.json` into
`window.Book.maps`; it does not load a campaign manifest, player state, or create/read saves.
Reload after correcting the catalog or preview maps.

The lab has five tabs:

- **Creature lab** — all 16 enemies. Pick a sprite, scrub **Vitality** to cross damage-stage
  thresholds, switch **Pose** (`idle`, `attack`, `hit`) and **Phase** (1–3), and preview all eight
  **Defeat effects**. The catalog default is marked (`Catalog · <effect>`); playback supports
  play/pause, replay, scrubbing (0–1 progress) and `.5x` / `1x` / `2x` speed. The anchor toggle
  overlays local anchor points on the preview.
- **Scene cuts** — all nine transitions on real `BattleScene` backdrop pairs. Each card shows an
  example use, from/to scenes, origin (center or pixel `x,y`, used by `radial` and `iris`) and
  duration. **Catalog bindings** highlights entries in `catalog.transitions` that map to that
  kind. Playback/scrubbing uses the same 0–1 progress model as `SceneFX.draw`.
- **Party lab** — all four heroes (`aldric`, `mira`, `orin`, `rowan`) with `idle`, `fall`, `down`
  and `revive` choreography on the Shrine and Island backdrops (`IslandArt.draw` with
  `hideLeader: true`). Fall lasts `1.2s` and revive `2.0s`; play/pause, replay, scrub and speed
  drive the shared `PartyFX.draw`.
- **Combat effects** — all 16 enemies with selectable killing blows (`Default`, `Slash`, `Heavy`,
  `Fire`, `Ice`, `Lightning`, `Water`, `Holy`). Each choice resolves through `Pacing.kill` to an
  effect kind and full duration, then previews that defeat sequence on the shared combat backdrop.
- **Cutscenes** — the three full-frame 256×240 scenes (`bridge`, `warden`, `tidekeeper`), played
  through `Cutscenes.draw` with a null game state. Cards show each scene's live duration from
  `Cutscenes.duration`; the timeline supports play/pause, replay, scrubbing and `.5x` / `1x` /
  `2x` speed.

The lab prefers reduced motion when the browser requests it and falls back gracefully to legacy
painters/backdrops if a shared renderer is unavailable. The regressions below assert APIs and
pixels rather than gallery controls.

## Catalog metadata examples

Every enemy entry carries `artwork` and `effects`. Ordinary enemy (`slime`):

```json
"artwork": { "sprite": "slime", "width": 48, "height": 48, "damageStates": [] },
"effects": { "death": "liquid", "deathDuration": 1.2, "entrance": "blinds", "hit": "splash" }
```

Boss (`warden`; `tidekeeper` is the same shape at `96x96` with `liquid`, `5.5` and `splash`):

```json
"artwork": { "sprite": "warden", "width": 88, "height": 80, "damageStates": [75, 50, 25] },
"effects": { "death": "mechanical", "deathDuration": 4.5, "entrance": "mosaic", "hit": "metal" },
"presentation": { "scale": 2, "style": "iron", "intro": [], "victory": [], "beats": {} }
```

`artwork` fields: `sprite` is the sprite id used by `SpriteRig` (currently equal to the enemy id),
`width`/`height` are the native canvas size (ordinary enemies `48x48`, Warden `88x80`,
Tidekeeper `96x96`), and `damageStates` are descending percentage thresholds (`[]` for ordinary
enemies, `[75,50,25]` for both bosses). Damage stages are 0–3: `[75,50,25]` advances at `<=75`,
`<=50` and `<=25` percent health.

### Scale legacy

`presentation.scale` (currently `2` on Warden and Tidekeeper) is **legacy metadata only**. It is
retained for old callers and validation accepts an integer 1–4 on a boss presentation, but no
renderer multiplies native artwork by it: `BossArt.draw` accepts `presentation` for compatibility
and ignores it, and `SpriteRig` draws the native `artwork.width x artwork.height` once at feet
position. `tests/effects.cjs` checks both that boss entries keep `presentation.scale === 2` and
that rendered footprints stay at native resolution (`88x80` / `96x96`), including the native
`WardenSprite` and `TideSprite` paint modules. Do not use `scale` to resize sprites; update native
artwork and `artwork.width`/`height` instead (and keep validation/tests in sync).

## Defeat effects (`effects.death`, `deathDuration`)

`SpriteRig.draw(ctx, id, x, y, pose, t, hp, form, death, override)` uses the catalog death kind
unless `override` is supplied. `DefeatFX` (`field/defeat.js`) exposes eight deterministic pixel-art
kinds; progress `0` preserves the untouched frame, progress `1` draws nothing, and intermediate
frames use opaque sampled-colour pixels rather than whole-sprite alpha fades:

`slice`, `pixel`, `shatter`, `collapse`, `ash`, `liquid`, `spectral`, `mechanical`.

`deathDuration` is the positive duration in seconds used by the gallery timeline and death
playback. Current ordinary durations are `1`–`1.6` (`slice` 1, `pixel` 1.2, `shatter` 1.3,
`collapse` 1.2, `liquid` 1.2, `ash` 1.5, `spectral` 1.6, `mechanical` 1.5), Warden is `4.5`,
and Tidekeeper is `5.5`.
`effects.hit` is one of `metal`, `splash`, `flash` and selects the small alive-frame hit feedback.

## Transitions

`SceneFX` (`field/scenes.js`), independent of `SpriteRig`, implements nine deterministic 256x240
transitions, each with exact `from` at progress 0 and `to` at progress 1:

`tile`, `mosaic`, `radial`, `blinds`, `checker`, `spiral`, `palette`, `iris`, `wipe`.

`catalog.transitions` maps gameplay contexts to those kinds (all 11 keys are required), and
`Pacing.cut(key)` (`field/pacing.js`) owns the duration in seconds for each context:

| Context | Kind | Duration (s) |
| --- | --- | --- |
| `random` | `radial` | 1.1 |
| `fixed` | `blinds` | 1.3 |
| `boss` | `mosaic` | 2.2 |
| `victory` | `tile` | 1.1 |
| `escape` | `blinds` | 0.9 |
| `defeat` | `palette` | 2.5 |
| `building` | `iris` | 0.8 |
| `stairs` | `wipe` | 0.9 |
| `region` | `mosaic` | 1.2 |
| `magic` | `spiral` | 1.8 |
| `local` | `checker` | 0.8 |

`effects.entrance` is a transition kind: ordinary enemies use `blinds`, bosses use `mosaic`.
`radial` and `iris` accept an optional origin `{ x, y }` in pixels (default centre); other kinds
ignore it. `SceneFX.draw` never cross-fades and writes pixels deterministically.

## Killing blows and material exceptions (`field/pacing.js`)

`Pacing.kill(id, kind, enemyRecord)` returns `{ effect, duration }` without mutating the
catalog. It normalizes ids/aliases and maps the blow `kind` to a defeat effect:

- `slash`/`slice` → `slice`; `blow`/`physical`/`heavy`/`collapse` → `collapse`;
  `fire`/`ash` → `ash`; `ice`/`shatter` → `shatter`; `lightning`/`pixel`/`spark` → `pixel`;
  `water`/`liquid`/`tidal` → `liquid`; `holy`/`spectral`/`magic`/`star` → `spectral`.
- `default`, `arrows`, `shot`, `poison`, `enemy`, `item` and unknown kinds resolve to the
  enemy's catalog `effects.death` (falling back to `slice`). Effect durations come from
  `Pacing.effectDurations`: `slice` 1, `pixel` 1.2, `shatter` 1.3, `ash` 1.5, `collapse` 1.2,
  `liquid` 1.2, `spectral` 1.6, `mechanical` 1.5 seconds.

Material exceptions (`Pacing.materialExceptions`, also aliased as `exceptions`, `overrides` and
`materialRules`) override the blow mapping:

- Gelatinous material (`slime`, `blue`, `crystal`): `slash` does **not** slice; it resolves to
  the catalog default death (`liquid` 1.2s for slime/blue, `shatter` 1.3s for crystal).
- Spirit material (`spirit`, `wisp`): `slash` disperses as `spectral` (1.6s).
- Explicit elemental blows still win (`slime` + `fire` → `ash` 1.5s), and an enemy record may
  provide its own `overrides`/`materialOverrides`.

Boss precedence ignores the blow kind entirely: Warden always returns `mechanical` at `4.5s`
and Tidekeeper always returns `liquid` at `5.5s`. Any other enemy with `boss: true` keeps its
catalog death style and uses its catalog `effects.deathDuration` when present. The gallery
Combat effects tab exposes the eight selectable blows above; campaign code may pass any
supported blow string.

## Party choreography and map previews

`PartyFX` (`field/partyfx.js`) exposes `PartyFX.draw(ctx, id, x, y, state, elapsed)` for the
four hero ids, with `state` one of `idle`, `fall`, `down`, `revive`. Fall settles into `down`
at `1.2s` (`PartyFX.fallDuration`); revive returns to `idle` at `2.0s`
(`PartyFX.reviveDuration`). Drawing is deterministic, restores canvas alpha/transform state,
and `PartyFX.heroes` lists the four heroes.

`IslandArt.draw(ctx, g, x, y, facing, step, t, opts)` accepts `opts.hideLeader: true` for
cutscene and gallery previews. It omits the party sprite while keeping the camera anchored to
tile `x,y` and does not mutate the game state or `Book.maps`.

## Cinematic cutscenes (`field/cutscenes.js`)

`window.Cutscenes` exposes `Cutscenes.ids` (`["bridge", "warden", "tidekeeper"]`),
`Cutscenes.duration(id)` in seconds, and `Cutscenes.draw(ctx, id, t, g)`. `t` is absolute
seconds clamped to the scene duration; every frame is a pure, deterministic, full-opaque
256×240 render. The supplied game state `g` is never mutated (maps/flags are cloned), and `g`
may be `null` when `Book.maps.shrine`/`island` are loaded, as in the gallery. `draw` restores
the destination canvas transform, alpha and composite state.

Scenes are declarative timelines compiled by `compileTimeline`. Nodes run in sequence unless
wrapped in `parallel`; every node accepts an optional `at` offset in seconds. Supported ops:

- `showMap` — initial/full scene state. `mode: 'map'` takes `map`, `x`, `y`, `facing`, `step`,
  `hideLeader`, `camera` and `flags` overrides; `mode: 'battle'` takes `map`,
  `boss` (`id`, `x`, `y`, `pose`, `form`, `hp`, `alpha`, `reveal`, `facing`) and `party`.
- `camera` (`x,y` instant) and `pan` (`x,y,dur` smooth view move).
- `moveActor` (`actor: 'boss'|'leader'`, `x`/`y` or `dx`/`dy`, `dur`, optional `steps`/`moveFrac`
  or `ease: 'linear'|'in'|'out'`), `faceActor` (`actor`, `facing`) and `pose` (`actor: 'boss'`,
  `pose`, `dur`, `revert`, `alpha`/`reveal` or `fromAlpha`/`toAlpha`/`fromReveal`/`toReveal`).
- `wait` (`dur`), `transition` (`dur`, `kind`, optional `origin`, `to` scene spec rendered via
  `SceneFX`) and `return` (restore the first `showMap` state).
- `dialogue` (`speaker`, `text`, `dur`, `cps`), `particles` (`kind`: `glow`, `gold`, `sparks`,
  `dust`, `water`; `water` also takes `mode`: `gather`, `column`, `motes`, `ripples`, `drips`),
  `shake` (`dur`, `amp`, `freq`, `seed`), `flash` (`dur`, `peak`, `color`, `rise`, `hold`,
  `fall`) and `animateTiles` (`map`, `repairedFlags`, `dur`, `tiles: [{ x, y, at, dur }]`).
- `parallel` (`steps`) runs its children concurrently; timeline duration is the longest child
  end, including `at` offsets.

To add another scene:

1. Define a timeline array in `field/cutscenes.js` (e.g. `var MY_SCENE = [...]`), starting with
   a `showMap` op and using the ops above.
2. Register it in `TIMELINES` (`myScene: compileTimeline(MY_SCENE)`) and add `'myScene'` to
   `IDS`; `Cutscenes.duration("myScene")` then reports its compiled length. If it should appear
   in the gallery's **Cutscenes** tab, also add an entry to `CUTS` in `field/studio.js`.
3. Connect a trigger in `field/campaign.js` (the loader already loads `cutscenes.js`):
   - The shrine cutscene is inserted by `runEffects` after the first `say` when a
     shrine/altar event has no prior `crossing` flag and sets `crossing`; it currently queues
     the hardcoded `'bridge'` id.
   - Boss cutscenes are selected by `bossCutsceneIdFor(ids)` before `launchEventBattle`: an
     event battle whose ids include `warden` or `tidekeeper` plays the matching cutscene id
     first. Add a new boss id there to use the same hook.
   - Any other trigger can call the campaign-internal `startCutscene(id, onDone)` directly.
     It returns `false` when there is no game state, `id` is not in `Cutscenes.ids`, or a
     cutscene is already active; `onDone(skipped)` runs when it ends.

Skip behavior: while a cutscene runs, field/fight updates pause and confirm, start and
movement inputs are ignored. Only cancel (`Escape`, or the touch B button) requests a skip,
with a `0.5s` grace period (`CUTSCENE_GRACE`). Pressing cancel before `0.5s` sets a held skip
flag: holding through `0.5s` finishes the cutscene, releasing earlier cancels it; pressing
cancel at or after `0.5s` skips immediately. Both natural completion and skipping release held
inputs and queued presses, return to field mode, and invoke `onDone(skipped === true)`. If the
cutscene renderer is missing or throws, the cutscene finishes as skipped (a thrown draw fills a
dark fallback frame first).

## Run the sprites & cinematics regressions

Start the static server from the repository root, then run the browser regressions with a
headless Chromium/Chrome available via `playwright-core`:

```sh
python3 -m http.server 8764
NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs
NODE_PATH=../lodalite-net/node_modules node tests/cinematics.cjs
# Optional target URL (default http://127.0.0.1:8764/):
NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs http://127.0.0.1:8764/
NODE_PATH=../lodalite-net/node_modules node tests/cinematics.cjs http://127.0.0.1:8764/
```

Set `CHROME_PATH` if Chromium/Chrome is not discovered automatically. `tests/effects.cjs` boots
the real campaign at the target URL (not the gallery) and checks catalog metadata,
`SpriteRig.frame/draw` for every enemy pose/form/health case, Warden/Tide native paint modules,
all eight `DefeatFX` kinds on synthetic opaque canvases, all nine `SceneFX` kinds (exact
endpoints, distinct deterministic intermediates, origin sensitivity for `radial`/`iris`, no
global-alpha leakage), and that the campaign still boots and renders. `tests/cinematics.cjs`
boots both the real campaign and the real gallery: it checks `Pacing.cut` exact durations,
`Pacing.kill` mappings/defaults/material overrides/boss precedence without catalog mutation,
`PartyFX` idle/fall (`1.2s`)/down/revive (`2.0s`) contracts, `IslandArt` `hideLeader` camera and
state immutability, `Cutscenes` ids/durations, full-frame opaque deterministic renders across
broken/intermediate/restored times (including null-state gallery rendering), no state or
`Book.maps` mutation, gallery map loading, and canvas state preservation. Both print a
`PASS`/`FAIL` summary with exit code 0 or 1.
## Run the sprite & effects regression

Start the static server from the repository root, then run `tests/effects.cjs` with a headless
Chromium/Chrome available via `playwright-core`:

```sh
python3 -m http.server 8764
NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs
# Optional target URL (default http://127.0.0.1:8764/):
NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs http://127.0.0.1:8764/
```

Set `CHROME_PATH` if Chromium/Chrome is not discovered automatically. The runner boots the real
campaign at the target URL (not the gallery) and checks catalog metadata, `SpriteRig.frame/draw`
for every enemy pose/form/health case, Warden/Tide native paint modules, all eight `DefeatFX`
kinds on synthetic opaque canvases, all nine `SceneFX` kinds (exact endpoints, distinct
deterministic intermediates, origin sensitivity for `radial`/`iris`, no global-alpha leakage),
and that the campaign still boots and renders. It asserts structure, masks, determinism and
endpoints rather than exact effect colours, and prints a `PASS`/`FAIL` summary with exit code 0
or 1.
