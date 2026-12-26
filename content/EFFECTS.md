# Sprite & Effects Guide

Creator reference for the sprite/effects metadata in `content/catalog.json`, the catalog-driven
Sprite & Effects Lab, and the browser regression. For campaigns, maps, events and towns see
`GUIDE.md` and `TOWNS.md`.

## Sprite & Effects Lab (gallery)

Serve the repository over HTTP and open `http://127.0.0.1:8764/gallery.html` (also linked as
**Effects Gallery** on the title screen). The lab reads only `content/catalog.json`; it does not
load a campaign manifest, maps, saves or player state. Reload after correcting the catalog.

- **Creature lab** — all 16 enemies. Pick a sprite, scrub **Vitality** to cross damage-stage
  thresholds, switch **Pose** (`idle`, `attack`, `hit`) and **Phase** (1–3), and preview all eight
  **Defeat effects**. The catalog default is marked (`Catalog · <effect>`); playback supports
  play/pause, replay, scrubbing (0–1 progress) and `.5x` / `1x` / `2x` speed. The anchor toggle
  overlays local anchor points on the preview.
- **Scene cuts** — all nine transitions on real `BattleScene` backdrop pairs. Each card shows an
  example use, from/to scenes, origin (center or pixel `x,y`, used by `radial` and `iris`) and
  duration. **Catalog bindings** highlights entries in `catalog.transitions` that map to that
  kind. Playback/scrubbing uses the same 0–1 progress model as `SceneFX.draw`.

The lab prefers reduced motion when the browser requests it and falls back gracefully to legacy
painters/backdrops if a shared renderer is unavailable. The regression below does not depend on
the gallery DOM.

## Catalog metadata examples

Every enemy entry carries `artwork` and `effects`. Ordinary enemy (`slime`):

```json
"artwork": { "sprite": "slime", "width": 48, "height": 48, "damageStates": [] },
"effects": { "death": "liquid", "deathDuration": 0.5, "entrance": "blinds", "hit": "splash" }
```

Boss (`warden`; `tidekeeper` is the same shape at `96x96` with `liquid`, `2.9` and `splash`):

```json
"artwork": { "sprite": "warden", "width": 88, "height": 80, "damageStates": [75, 50, 25] },
"effects": { "death": "mechanical", "deathDuration": 2.25, "entrance": "mosaic", "hit": "metal" },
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
playback (for example ordinary `0.45–0.65`, large `~0.8`, Warden `2.25`, Tidekeeper `2.9`).
`effects.hit` is one of `metal`, `splash`, `flash` and selects the small alive-frame hit feedback.

## Transitions

`SceneFX` (`field/scenes.js`), independent of `SpriteRig`, implements nine deterministic 256x240
transitions, each with exact `from` at progress 0 and `to` at progress 1:

`tile`, `mosaic`, `radial`, `blinds`, `checker`, `spiral`, `palette`, `iris`, `wipe`.

`catalog.transitions` maps gameplay contexts to those kinds (all 11 keys are required):

| Context | Kind |
| --- | --- |
| `random` | `radial` |
| `fixed` | `blinds` |
| `boss` | `mosaic` |
| `victory` | `tile` |
| `escape` | `blinds` |
| `defeat` | `palette` |
| `building` | `iris` |
| `stairs` | `wipe` |
| `region` | `mosaic` |
| `magic` | `spiral` |
| `local` | `checker` |

`effects.entrance` is a transition kind: ordinary enemies use `blinds`, bosses use `mosaic`.
`radial` and `iris` accept an optional origin `{ x, y }` in pixels (default centre); other kinds
ignore it. `SceneFX.draw` never cross-fades and writes pixels deterministically.

Validation (`node tests/validate.cjs`) currently pins the shipped catalog values: transition
keys/mappings, sprite ids, native dimensions, damage thresholds per enemy/boss, death kinds,
durations, entrance kinds, hit kinds, and boss legacy `scale: 2`. Change these together with the
renderers and tests if you intentionally revise them.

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
