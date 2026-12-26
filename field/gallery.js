/* Tower of Tides — Sprite & Effects Lab
   Standalone classic script for /gallery.html.
   Fetches content/catalog.json and drives the shared renderers:
   SpriteRig, DefeatFX, SceneFX, WardenSprite, TideSprite, BossArt,
   FoeArt, BattleScene and Sanctuary. No campaign loader, no player saves. */
(function () {
  'use strict';

  var W = 256, H = 240;
  var FX = 128, FY = 134;

  var EFFECTS = [
    { id: 'slice', label: 'Slice' },
    { id: 'pixel', label: 'Pixel' },
    { id: 'shatter', label: 'Shatter' },
    { id: 'collapse', label: 'Collapse' },
    { id: 'ash', label: 'Ash' },
    { id: 'liquid', label: 'Liquid' },
    { id: 'spectral', label: 'Spectral' },
    { id: 'mechanical', label: 'Mechanical' }
  ];
  var EFFECT_IDS = EFFECTS.map(function (f) { return f.id; });

  var FALLBACK_EFFECT = {
    slime: 'liquid', blue: 'liquid', rat: 'pixel', bat: 'ash',
    thorn: 'shatter', bear: 'collapse', crab: 'shatter', spirit: 'spectral',
    scout: 'mechanical', sentry: 'mechanical', wisp: 'ash', drone: 'mechanical',
    crystal: 'shatter', construct: 'collapse', warden: 'mechanical', tidekeeper: 'liquid'
  };

  var FALLBACK_TRANSITIONS = {
    random: 'radial', fixed: 'blinds', boss: 'mosaic', victory: 'tile',
    escape: 'blinds', defeat: 'palette', building: 'iris', stairs: 'wipe',
    region: 'mosaic', magic: 'spiral', local: 'checker'
  };

  var ENEMY_BACKDROP = {
    slime: 'wild', blue: 'f2', rat: 'wild', bat: 'f1',
    thorn: 'wild', bear: 'wild', crab: 'f2', spirit: 'f2',
    scout: 'f3', sentry: 'f3', wisp: 'f4', drone: 'f4',
    crystal: 'f5', construct: 'f4', warden: 'f5', tidekeeper: 'f5'
  };

  var SCENE_FULL = {
    wild: 'Whispering Wilds', f1: 'Mossy Ruins', f2: 'Flooded Hall',
    f3: 'Old Barracks', f4: 'Arcane Lab', f5: 'Sanctuary'
  };
  var SCENE_SHORT = {
    wild: 'Wilds', f1: 'Ruins', f2: 'Flooded Hall',
    f3: 'Barracks', f4: 'Arcane Lab', f5: 'Sanctuary'
  };

  var CUTS = [
    { kind: 'tile', key: 'victory', label: 'Tile', example: 'Victory return', desc: 'Square tiles flip over to reveal the next scene after a victory.', from: 'f5', to: 'wild', origin: null, duration: 1.1 },
    { kind: 'mosaic', key: 'boss', label: 'Mosaic', example: 'Boss gate · Region', desc: 'Mosaic cells resolve from a focal point for boss gates and region changes.', from: 'f1', to: 'f3', origin: { x: 128, y: 112 }, duration: 2.2 },
    { kind: 'radial', key: 'random', label: 'Radial', example: 'Random encounter', desc: 'A circular sweep expands from the encounter point.', from: 'f1', to: 'f4', origin: { x: 128, y: 116 }, duration: 1.1 },
    { kind: 'blinds', key: 'fixed', label: 'Blinds', example: 'Escape · Fixed fight', desc: 'Pixel blinds snap shut for fixed fights and escape routes.', from: 'f2', to: 'f5', origin: null, duration: 1.3 },
    { kind: 'checker', key: 'local', label: 'Checker', example: 'Local exit', desc: 'A checkerboard handoff between local spaces.', from: 'wild', to: 'f2', origin: null, duration: 0.8 },
    { kind: 'spiral', key: 'magic', label: 'Spiral', example: 'Magic', desc: 'A spiral twist turns the frame over for magic cuts.', from: 'f4', to: 'f5', origin: { x: 128, y: 116 }, duration: 1.8 },
    { kind: 'palette', key: 'defeat', label: 'Palette', example: 'Defeat fade', desc: 'The old scene drops through the palette before the next arrives.', from: 'f3', to: 'f2', origin: null, duration: 2.5 },
    { kind: 'iris', key: 'building', label: 'Iris', example: 'Building entrance', desc: 'An iris opens from the doorway onto the interior.', from: 'wild', to: 'f5', origin: { x: 128, y: 120 }, duration: 0.8 },
    { kind: 'wipe', key: 'stairs', label: 'Wipe', example: 'Stairs', desc: 'A hard diagonal wipe carries the camera between floors.', from: 'f2', to: 'f4', origin: null, duration: 0.9 }
  ];
  var CUT_BY_KIND = {};
  CUTS.forEach(function (cut) { CUT_BY_KIND[cut.kind] = cut; });
  var FALLBACK_CUT_TIME = {
    random: 1.1, fixed: 1.3, boss: 2.2, victory: 1.1, escape: 0.9, defeat: 2.5,
    building: 0.8, stairs: 0.9, region: 1.2, magic: 1.8, local: 0.8
  };
  var TAB_ORDER = ['creature', 'scene', 'party', 'combat', 'cutscenes'];
  var MAP_FILES = {
    shrine: 'content/driftwood/shrine.json',
    island: 'content/driftwood/island.json'
  };

  var ICON_PLAY = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 1h2v8H2zM6 1h2v8H6z" fill="currentColor"/></svg>';

  var dom = {};
  var state = {
    catalog: null,
    enemyIds: [],
    byId: {},
    transitions: FALLBACK_TRANSITIONS,
    tab: 'creature',
    reduced: false,
    ready: false,
    sceneVisited: false,
    sceneCache: {},
    creature: {
      id: null, enemy: null, pose: 'idle', hp: 100, form: 1,
      thresholds: [], stage: 0, anchors: false,
      effect: 'slice', defaultEffect: 'slice', duration: 1,
      p: 0, playing: false, speed: 1, t: 0.25, dirty: true
    },
    scene: {
      kind: 'mosaic', route: 'boss', cut: null, duration: 2.2,
      p: 0, playing: false, speed: 1, dirty: true
    }
  };
  var rafId = 0;
  var lastTime = 0;
  var anchorSig = '';
  var announceTimer = 0;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function isFn(v) { return typeof v === 'function'; }
  function $(id) { return document.getElementById(id); }

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }
  function setAttr(node, name, value) {
    if (node && node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  function setPressed(node, on) {
    setAttr(node, 'aria-pressed', on ? 'true' : 'false');
  }

  function announce(message) {
    if (!dom.liveRegion) return;
    if (announceTimer) clearTimeout(announceTimer);
    dom.liveRegion.textContent = '';
    announceTimer = setTimeout(function () {
      dom.liveRegion.textContent = message;
      announceTimer = 0;
    }, 40);
  }

  /* ------------------------------------------------------------------ *
   * Catalog-derived helpers
   * ------------------------------------------------------------------ */
  function sizeFor(enemy) {
    var a = enemy && enemy.artwork;
    if (a && isFinite(Number(a.width)) && isFinite(Number(a.height)) &&
        Number(a.width) > 0 && Number(a.height) > 0) {
      return { w: Math.round(Number(a.width)), h: Math.round(Number(a.height)) };
    }
    if (enemy && enemy.id === 'warden') return { w: 88, h: 80 };
    if (enemy && enemy.id === 'tidekeeper') return { w: 96, h: 96 };
    return { w: 48, h: 48 };
  }

  function thresholdsFor(enemy) {
    var a = enemy && enemy.artwork;
    if (a && Array.isArray(a.damageStates)) {
      return a.damageStates.map(Number).filter(function (n) { return isFinite(n); });
    }
    return enemy && enemy.boss ? [75, 50, 25] : [];
  }

  function defaultEffectFor(enemy) {
    var fx = enemy && enemy.effects;
    if (fx && typeof fx.death === 'string' && EFFECT_IDS.indexOf(fx.death) >= 0) return fx.death;
    if (enemy && FALLBACK_EFFECT[enemy.id]) return FALLBACK_EFFECT[enemy.id];
    return 'slice';
  }

  function defaultIsFromCatalog(enemy) {
    var fx = enemy && enemy.effects;
    return !!(fx && typeof fx.death === 'string' && EFFECT_IDS.indexOf(fx.death) >= 0);
  }

  function deathDurationFor(enemy) {
    var fx = enemy && enemy.effects;
    if (fx && isFinite(Number(fx.deathDuration)) && Number(fx.deathDuration) > 0) {
      return Number(fx.deathDuration);
    }
    return enemy && enemy.boss ? 1.7 : 1.0;
  }

  function stageFor(pct, thresholds) {
    if (!thresholds || !thresholds.length) return 0;
    var stage = 0;
    for (var i = 0; i < thresholds.length; i++) {
      if (pct <= thresholds[i]) stage++;
    }
    return clamp(stage, 0, 3);
  }

  function effectLabel(id) {
    for (var i = 0; i < EFFECTS.length; i++) if (EFFECTS[i].id === id) return EFFECTS[i].label;
    return id;
  }

  function mapName(map) { return SCENE_FULL[map] || String(map || ''); }
  function mapShort(map) { return SCENE_SHORT[map] || String(map || ''); }

  function paceCut(key) {
    var P = window.Pacing;
    if (P && isFn(P.cut)) {
      try {
        var n = Number(P.cut(key));
        if (isFinite(n) && n > 0) return n;
      } catch (err) { /* fall through */ }
    }
    return FALLBACK_CUT_TIME[key] || 1.0;
  }

  function cutRouteKey(kind) {
    var cut = CUT_BY_KIND[kind];
    return cut ? cut.key : 'random';
  }

  /* ------------------------------------------------------------------ *
   * Rendering bridge (shared renderers, with graceful fallbacks)
   * ------------------------------------------------------------------ */
  function safeFrame(id, pose, t, hp, form) {
    var SR = window.SpriteRig;
    if (!SR || !isFn(SR.frame)) return null;
    try {
      var frame = SR.frame(id, pose, t, hp, form);
      return frame && frame.canvas ? frame : null;
    } catch (err) { return null; }
  }

  function setRange(input, fraction, color) {
    if (!input) return;
    input.style.setProperty('--track-fill', (clamp(fraction, 0, 1) * 100).toFixed(1) + '%');
    if (color) input.style.setProperty('--track-color', color);
  }

  function paintFallbackScene(ctx, map) {
    ctx.fillStyle = '#0b1425';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#13233c';
    ctx.fillRect(0, 0, W, 96);
    ctx.fillStyle = '#19314b';
    ctx.fillRect(0, 96, W, 78);
    ctx.fillStyle = '#0d1930';
    ctx.fillRect(0, 174, W, 66);
    var seed = (String(map || '').length * 13 + 7);
    for (var i = 0; i < 14; i++) {
      var x = (i * 47 + seed * 11) % (W - 20);
      var y = 18 + ((i * 29 + seed) % 132);
      ctx.fillStyle = i % 3 === 0 ? '#2b4a66' : (i % 3 === 1 ? '#23405b' : '#1d3450');
      ctx.fillRect(x, y, 16, 3);
    }
    ctx.fillStyle = '#e9eef7';
    ctx.font = '700 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mapName(map), W / 2, 122);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function fallbackDrawAlive(ctx, c, fx, fy, ratio, alpha, frame) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.imageSmoothingEnabled = false;
    var handled = false;

    if (frame && frame.canvas) {
      var fw = Number(frame.canvas.width) || c.enemy._size.w;
      var fh = Number(frame.canvas.height) || c.enemy._size.h;
      try {
        ctx.drawImage(frame.canvas, Math.round(fx - fw / 2), Math.round(fy - fh));
        handled = true;
      } catch (err) { handled = false; }
    }

    if (!handled) {
      var NS = c.id === 'warden' ? window.WardenSprite
        : (c.id === 'tidekeeper' ? window.TideSprite : null);
      if (NS && isFn(NS.paint)) {
        try {
          var sz = c.enemy._size;
          var cv = document.createElement('canvas');
          cv.width = sz.w; cv.height = sz.h;
          var g = cv.getContext('2d');
          if (g) {
            NS.paint(g, c.pose, c.t, stageFor(c.hp, c.thresholds), c.form, NS.anchors || {});
            ctx.drawImage(cv, Math.round(fx - sz.w / 2), Math.round(fy - sz.h));
            handled = true;
          }
        } catch (err2) { handled = false; }
      }
    }

    if (!handled && c.enemy.boss && window.BossArt && isFn(window.BossArt.draw)) {
      try {
        var pres = c.enemy.presentation || { style: c.id === 'tidekeeper' ? 'tide' : 'iron' };
        handled = window.BossArt.draw(ctx, c.id, fx, fy, c.pose, c.t, pres, c.form, null) === true;
      } catch (err3) { handled = false; }
    }

    if (!handled && window.FoeArt && isFn(window.FoeArt.draw)) {
      try {
        window.FoeArt.draw(ctx, c.id, fx, fy, c.pose, c.t);
        handled = true;
      } catch (err4) { handled = false; }
    }

    ctx.restore();
  }

  function paintCreature(ctx, c, t) {
    var ratio = clamp(c.hp / 100, 0, 1);
    var map = ENEMY_BACKDROP[c.id] || (c.enemy.boss ? 'f5' : 'wild');
    if (window.BattleScene && isFn(window.BattleScene.draw)) {
      try { window.BattleScene.draw(ctx, map, t + 0.35); }
      catch (err) { paintFallbackScene(ctx, map); }
    } else {
      paintFallbackScene(ctx, map);
    }
  }

  function drawCreature() {
    var c = state.creature;
    if (!c || !c.enemy || !dom.creatureCanvas) return;
    var ctx = dom.creatureCanvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    paintCreature(ctx, c, c.t);

    var ratio = clamp(c.hp / 100, 0, 1);
    var p = clamp(c.p, 0, 1);
    var stage = stageFor(c.hp, c.thresholds);
    var frame = null;
    var SR = window.SpriteRig;
    var DF = window.DefeatFX;

    if (p > 0) {
      if (SR && isFn(SR.frame) && DF && isFn(DF.draw)) {
        frame = safeFrame(c.id, 'idle', 0, ratio, c.form);
        if (frame) {
          if (frame.stage !== undefined && frame.stage !== null && isFinite(Number(frame.stage))) {
            stage = clamp(Math.floor(Number(frame.stage)), 0, 3);
          }
          try { DF.draw(ctx, frame, FX, FY, c.effect, p); }
          catch (err) { fallbackDrawAlive(ctx, c, FX, FY, ratio, 1 - p, frame); }
        } else {
          fallbackDrawAlive(ctx, c, FX, FY, ratio, 1 - p, null);
        }
      } else if (SR && isFn(SR.draw)) {
        try { SR.draw(ctx, c.id, FX, FY, c.pose, c.t, ratio, c.form, p, c.effect); }
        catch (err2) { fallbackDrawAlive(ctx, c, FX, FY, ratio, 1 - p, frame); }
      } else {
        fallbackDrawAlive(ctx, c, FX, FY, ratio, 1 - p, frame);
      }
    } else {
      var drew = false;
      if (SR && isFn(SR.draw)) {
        try {
          SR.draw(ctx, c.id, FX, FY, c.pose, c.t, ratio, c.form, null, null);
          drew = true;
        } catch (err3) { drew = false; }
      }
      if (!drew) fallbackDrawAlive(ctx, c, FX, FY, ratio, 1, frame);
    }

    if (c.anchors) {
      if (!frame && SR && isFn(SR.frame)) frame = safeFrame(c.id, c.pose, c.t, ratio, c.form);
      if (frame && frame.stage !== undefined && frame.stage !== null && isFinite(Number(frame.stage))) {
        stage = clamp(Math.floor(Number(frame.stage)), 0, 3);
      }
    }

    if (stage !== c.stage) {
      c.stage = stage;
      setText(dom.roStage, String(stage));
      var maxHp = Math.round(Number(c.enemy.hp) || 100);
      dom.hpRange.setAttribute('aria-valuetext',
        Math.round(c.hp) + ' percent, ' + Math.round(maxHp * c.hp / 100) + ' of ' + maxHp +
        ' HP, damage stage ' + stage);
    }

    updateAnchorOverlay(c, frame, FX, FY);
  }

  /* ------------------------------------------------------------------ *
   * Anchor overlay
   * ------------------------------------------------------------------ */
  function anchorsLocal(src, keys, w, h) {
    if (!(w > 0 && h > 0)) return false;
    var inside = true, maxAbs = 0;
    for (var i = 0; i < keys.length; i++) {
      var a = src[keys[i]];
      var ax = Number(a.x), ay = Number(a.y);
      if (ax < -0.5 || ay < -0.5 || ax > w + 0.5 || ay > h + 0.5) inside = false;
      if (Math.abs(ax) > maxAbs) maxAbs = Math.abs(ax);
      if (Math.abs(ay) > maxAbs) maxAbs = Math.abs(ay);
    }
    if (!inside) return false;
    return maxAbs > Math.min(w, h) * 0.25;
  }

  function updateAnchorOverlay(c, frame, fx, fy) {
    var layer = dom.anchorLayer, legend = dom.anchorLegend;
    if (!layer || !legend) return;
    if (!c.anchors) {
      layer.hidden = true;
      legend.hidden = true;
      anchorSig = '';
      return;
    }
    layer.hidden = false;

    var src = null, w = 0, h = 0;
    if (frame && frame.anchors && frame.canvas) {
      src = frame.anchors;
      w = Number(frame.canvas.width) || c.enemy._size.w;
      h = Number(frame.canvas.height) || c.enemy._size.h;
    } else {
      var NS = c.id === 'warden' ? window.WardenSprite
        : (c.id === 'tidekeeper' ? window.TideSprite : null);
      if (NS && NS.anchors) {
        src = NS.anchors;
        w = c.enemy._size.w;
        h = c.enemy._size.h;
      }
    }

    if (!src || typeof src !== 'object') {
      if (anchorSig !== 'none') {
        layer.innerHTML = '';
        legend.innerHTML = '';
        anchorSig = 'none';
      }
      legend.textContent = 'Anchors unavailable';
      legend.hidden = false;
      return;
    }

    var keys = Object.keys(src).filter(function (key) {
      var a = src[key];
      return a && isFinite(Number(a.x)) && isFinite(Number(a.y));
    });
    if (!keys.length) {
      if (anchorSig !== 'empty') {
        layer.innerHTML = '';
        legend.innerHTML = '';
        anchorSig = 'empty';
      }
      legend.textContent = 'No anchors defined';
      legend.hidden = false;
      return;
    }

    var local = anchorsLocal(src, keys, w, h);
    var entries = keys.map(function (key) {
      var a = src[key];
      var ax = Number(a.x), ay = Number(a.y);
      return {
        key: key, rawX: ax, rawY: ay,
        wx: local ? (fx - w / 2 + ax) : (fx + ax),
        wy: local ? (fy - h + ay) : (fy + ay),
        dup: 0
      };
    });
    /* Separate stacked anchors (for example weapon/trident on Tidekeeper). */
    var seen = {};
    entries.forEach(function (en) {
      var at = Math.round(en.wx) + ',' + Math.round(en.wy);
      en.dup = seen[at] || 0;
      seen[at] = en.dup + 1;
    });

    var sig = keys.join('|') + '|' + w + 'x' + h + '|' + (local ? 'L' : 'F');
    if (anchorSig !== sig) {
      anchorSig = sig;
      layer.innerHTML = '';
      legend.innerHTML = '';
      entries.forEach(function (en, i) {
        var marker = document.createElement('span');
        marker.className = 'anchor-mark c' + (i % 4);
        marker.dataset.anchor = en.key;
        marker.textContent = String(i + 1);
        layer.appendChild(marker);

        var chip = document.createElement('span');
        chip.className = 'anchor-chip c' + (i % 4);
        var num = document.createElement('i');
        num.textContent = String(i + 1);
        var b = document.createElement('b');
        b.textContent = en.key;
        chip.appendChild(num);
        chip.appendChild(b);
        chip.appendChild(document.createTextNode(' ' + en.rawX + ',' + en.rawY));
        legend.appendChild(chip);
      });
    }
    legend.hidden = false;

    for (var i = 0; i < entries.length; i++) {
      var m = layer.children[i];
      if (!m) continue;
      var offset = entries[i].dup * 13;
      var leftPct = clamp((entries[i].wx + offset) / W * 100, -4, 104);
      var topPct = clamp(entries[i].wy / H * 100, -4, 104);
      m.style.left = leftPct.toFixed(2) + '%';
      m.style.top = topPct.toFixed(2) + '%';
    }
  }

  /* ------------------------------------------------------------------ *
   * Scene rendering
   * ------------------------------------------------------------------ */
  function getSceneCanvases(cut) {
    var cached = state.sceneCache[cut.kind];
    if (cached) return cached;
    var a = document.createElement('canvas');
    a.width = W; a.height = H;
    var b = document.createElement('canvas');
    b.width = W; b.height = H;
    var actx = a.getContext('2d');
    var bctx = b.getContext('2d');
    var BS = window.BattleScene;
    if (BS && isFn(BS.draw)) {
      try { BS.draw(actx, cut.from, 0.85); } catch (e1) { if (actx) paintFallbackScene(actx, cut.from); }
      try { BS.draw(bctx, cut.to, 1.9); } catch (e2) { if (bctx) paintFallbackScene(bctx, cut.to); }
    } else {
      if (actx) paintFallbackScene(actx, cut.from);
      if (bctx) paintFallbackScene(bctx, cut.to);
    }
    state.sceneCache[cut.kind] = { from: a, to: b };
    return state.sceneCache[cut.kind];
  }

  function crossfadeScene(ctx, from, to, p) {
    ctx.globalAlpha = 1;
    ctx.drawImage(from, 0, 0);
    if (p > 0) {
      ctx.globalAlpha = clamp(p, 0, 1);
      ctx.drawImage(to, 0, 0);
      ctx.globalAlpha = 1;
    }
  }

  function drawScene() {
    var s = state.scene;
    if (!s.cut || !dom.sceneCanvas) return;
    var ctx = dom.sceneCanvas.getContext('2d');
    if (!ctx) return;
    var pair = getSceneCanvases(s.cut);
    var p = clamp(s.p, 0, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    var SFX = window.SceneFX;
    if (SFX && isFn(SFX.draw)) {
      var origin = s.cut.origin ? { x: s.cut.origin.x, y: s.cut.origin.y } : undefined;
      try { SFX.draw(ctx, pair.from, pair.to, s.cut.kind, p, origin); }
      catch (err) { crossfadeScene(ctx, pair.from, pair.to, p); }
    } else {
      crossfadeScene(ctx, pair.from, pair.to, p);
    }
  }

  /* ------------------------------------------------------------------ *
   * Creature UI
   * ------------------------------------------------------------------ */
  function updateHpTicks(thresholds) {
    dom.hpTicks.innerHTML = '';
    thresholds.forEach(function (th) {
      var tick = document.createElement('span');
      tick.className = 'range-tick';
      tick.style.left = clamp(th, 0, 100) + '%';
      var mark = document.createElement('i');
      var label = document.createElement('b');
      label.textContent = String(th);
      tick.appendChild(mark);
      tick.appendChild(label);
      dom.hpTicks.appendChild(tick);
    });
  }

  function refreshStage() {
    var c = state.creature;
    if (!c || !c.enemy) return;
    var stage = stageFor(c.hp, c.thresholds);
    var frame = safeFrame(c.id, c.pose, c.t, c.hp / 100, c.form);
    if (frame && frame.stage !== undefined && frame.stage !== null && isFinite(Number(frame.stage))) {
      stage = clamp(Math.floor(Number(frame.stage)), 0, 3);
    }
    c.stage = stage;
    setText(dom.roStage, String(stage));
    var maxHp = Math.round(Number(c.enemy.hp) || 100);
    var cur = Math.round(maxHp * c.hp / 100);
    dom.hpRange.setAttribute('aria-valuetext',
      Math.round(c.hp) + ' percent, ' + cur + ' of ' + maxHp + ' HP, damage stage ' + stage);
  }

  function updateHpUI() {
    var c = state.creature;
    if (!c || !c.enemy) return;
    var pct = Math.round(c.hp);
    setText(dom.hpPct, pct + '%');
    var maxHpNum = Number(c.enemy.hp);
    if (!isFinite(maxHpNum) || maxHpNum <= 0) maxHpNum = 100;
    var maxHp = Math.round(maxHpNum);
    var cur = Math.round(maxHp * pct / 100);
    setText(dom.hpAbs, cur + ' / ' + maxHp + ' HP');
    dom.hpRange.value = String(pct);
    var color = pct > 50 ? 'var(--teal)' : (pct > 25 ? 'var(--gold)' : 'var(--coral)');
    setRange(dom.hpRange, pct / 100, color);
    setText(dom.roHp, pct + '%');
  }

  function updateSpriteStaticUI() {
    var c = state.creature, e = c.enemy;
    var idx = state.enemyIds.indexOf(c.id);
    setText(dom.creatureKicker,
      'Specimen ' + pad2(idx + 1) + ' / ' + pad2(state.enemyIds.length) + ' · ' +
      (e.boss ? 'Boss' : 'Ordinary'));
    setText(dom.creatureName, e.name);
    setText(dom.specSize, e._size.w + '×' + e._size.h);
    setText(dom.specStates, c.thresholds.length ? c.thresholds.join('·') : 'none');
    setText(dom.specDefeat, c.effect);
    dom.creatureCanvas.setAttribute('aria-label',
      e.name + ' on a battle backdrop, ' + c.pose + ' pose, phase ' + c.form + ', ' +
      Math.round(c.hp) + ' percent health');
    updateHpTicks(c.thresholds);
    setText(dom.hpNote, c.thresholds.length
      ? 'Damage stages at ' + c.thresholds.join('% · ') + '%'
      : 'Ordinary sprite · no damage stages');
  }

  function updatePoseUI() {
    var c = state.creature;
    var btns = dom.panelCreature.querySelectorAll('[data-pose]');
    for (var i = 0; i < btns.length; i++) {
      setPressed(btns[i], btns[i].dataset.pose === c.pose);
    }
    setText(dom.roPose, c.pose.charAt(0).toUpperCase() + c.pose.slice(1));
  }

  function updateFormUI() {
    var c = state.creature;
    var btns = dom.panelCreature.querySelectorAll('[data-form]');
    for (var i = 0; i < btns.length; i++) {
      setPressed(btns[i], Number(btns[i].dataset.form) === c.form);
    }
    setText(dom.roForm, String(c.form));
  }

  function updateEffectsUI() {
    var c = state.creature;
    var btns = dom.fxGrid.querySelectorAll('.fx-btn');
    for (var i = 0; i < btns.length; i++) {
      var id = btns[i].dataset.effect;
      setPressed(btns[i], id === c.effect);
      btns[i].classList.toggle('is-default', id === c.defaultEffect);
    }
    setText(dom.specDefeat, c.effect);
    setText(dom.fxDefaultNote,
      (c.enemy._defaultFromCatalog ? 'Catalog' : 'Default') + ' · ' + c.defaultEffect);
  }

  function updateCreatureTimelineUI() {
    var c = state.creature;
    if (!c) return;
    setText(dom.fxTime, (c.p * c.duration).toFixed(2) + ' / ' + c.duration.toFixed(2) + ' s');
    dom.fxScrub.value = String(Math.round(c.p * 1000));
    setRange(dom.fxScrub, c.p, 'var(--gold)');
    setAttr(dom.fxScrub, 'aria-valuetext',
      Math.round(c.p * 100) + ' percent, ' + (c.p * c.duration).toFixed(2) + ' of ' +
      c.duration.toFixed(2) + ' seconds');
  }

  function updateCreatureTransportUI() {
    var c = state.creature;
    if (!c) return;
    setText(dom.fxPlayLabel, c.playing ? 'Pause' : 'Play');
    setAttr(dom.fxPlay, 'aria-label', c.playing ? 'Pause defeat sequence' : 'Play defeat sequence');
    var icon = c.playing ? ICON_PAUSE : ICON_PLAY;
    if (dom.fxPlayIcon.innerHTML !== icon) dom.fxPlayIcon.innerHTML = icon;
    updateCreatureTimelineUI();
  }

  function buildRoster() {
    dom.spriteGrid.innerHTML = '';
    state.enemyIds.forEach(function (id) {
      var e = state.byId[id];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sprite-tile';
      btn.dataset.sprite = id;
      btn.tabIndex = -1;
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', e.name + (e.boss ? ', boss' : '') + ', ' +
        e._size.w + ' by ' + e._size.h + ' pixels');
      btn.title = e.name;

      var thumb = document.createElement('span');
      thumb.className = 'sprite-thumb';
      var cv = document.createElement('canvas');
      cv.width = 64; cv.height = 64;
      cv.setAttribute('aria-hidden', 'true');
      thumb.appendChild(cv);
      if (e.boss) {
        var flag = document.createElement('span');
        flag.className = 'boss-flag';
        flag.setAttribute('aria-hidden', 'true');
        flag.textContent = 'Boss';
        thumb.appendChild(flag);
      }
      var name = document.createElement('span');
      name.className = 'tile-name';
      name.textContent = e.name;

      btn.appendChild(thumb);
      btn.appendChild(name);
      dom.spriteGrid.appendChild(btn);
    });
    setText(dom.spriteCount, String(state.enemyIds.length));
  }

  function fitFrameThumb(ctx, frame) {
    var fw = Number(frame.canvas.width) || 48;
    var fh = Number(frame.canvas.height) || 48;
    var scale = Math.min(60 / fw, 60 / fh, 1);
    var dw = Math.max(1, Math.round(fw * scale));
    var dh = Math.max(1, Math.round(fh * scale));
    var dx = Math.round((64 - dw) / 2);
    var dy = 64 - 2 - dh;
    ctx.imageSmoothingEnabled = false;
    try { ctx.drawImage(frame.canvas, dx, dy, dw, dh); } catch (err) { /* ignore */ }
  }

  function renderThumbnails() {
    var tiles = dom.spriteGrid.querySelectorAll('.sprite-tile');
    for (var i = 0; i < tiles.length; i++) {
      var id = tiles[i].dataset.sprite;
      var e = state.byId[id];
      var cv = tiles[i].querySelector('canvas');
      if (!cv) continue;
      var ctx = cv.getContext('2d');
      if (!ctx) continue;
      ctx.clearRect(0, 0, 64, 64);
      ctx.imageSmoothingEnabled = false;
      var frame = safeFrame(id, 'idle', 0.3, 1, 1);
      if (frame) {
        fitFrameThumb(ctx, frame);
      } else if (window.FoeArt && isFn(window.FoeArt.draw)) {
        ctx.save();
        try { window.FoeArt.draw(ctx, id, 32, 59, 'idle', 0.3); } catch (err) { /* ignore */ }
        ctx.restore();
      } else {
        ctx.fillStyle = '#43c7bd';
        ctx.fillRect(22, 22, 20, 20);
        ctx.fillStyle = '#0a1220';
        ctx.fillRect(27, 27, 4, 4);
        ctx.fillRect(34, 34, 4, 4);
      }
      tiles[i].setAttribute('aria-label', e.name + (e.boss ? ', boss' : '') + ', ' +
        e._size.w + ' by ' + e._size.h + ' pixels');
    }
  }

  function buildEffects() {
    dom.fxGrid.innerHTML = '';
    EFFECTS.forEach(function (fx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-btn';
      btn.dataset.effect = fx.id;
      btn.textContent = fx.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.title = fx.label + ' defeat effect';
      dom.fxGrid.appendChild(btn);
    });
  }

  function selectSprite(id, initial) {
    var e = state.byId[id];
    if (!e) return;
    var c = state.creature;
    if (!initial && c.id === id) return;

    c.id = id;
    c.enemy = e;
    c.pose = 'idle';
    c.hp = 100;
    c.form = 1;
    c.p = 0;
    c.playing = false;
    c.t = 0.25;
    c.dirty = true;
    c.thresholds = e._thresholds.slice();
    c.defaultEffect = defaultEffectFor(e);
    c.effect = c.defaultEffect;
    c.duration = e._duration;
    c.stage = 0;

    var tiles = dom.spriteGrid.querySelectorAll('.sprite-tile');
    for (var i = 0; i < tiles.length; i++) {
      var on = tiles[i].dataset.sprite === id;
      tiles[i].classList.toggle('is-active', on);
      setAttr(tiles[i], 'aria-pressed', on ? 'true' : 'false');
      tiles[i].tabIndex = on ? 0 : -1;
    }

    updateSpriteStaticUI();
    updateHpUI();
    updatePoseUI();
    updateFormUI();
    updateEffectsUI();
    refreshStage();
    updateCreatureTransportUI();

    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    if (!initial) announce(e.name + ' selected.');
  }

  function selectPose(pose) {
    if (pose !== 'idle' && pose !== 'attack' && pose !== 'hit') return;
    var c = state.creature;
    if (!c.enemy) return;
    c.pose = pose;
    c.p = 0;
    c.playing = false;
    c.dirty = true;
    updatePoseUI();
    updateCreatureTransportUI();
    refreshStage();
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    announce('Pose ' + pose + '.');
  }

  function selectForm(form) {
    if (form !== 1 && form !== 2 && form !== 3) return;
    var c = state.creature;
    if (!c.enemy) return;
    c.form = form;
    c.p = 0;
    c.playing = false;
    c.dirty = true;
    updateFormUI();
    updateCreatureTransportUI();
    refreshStage();
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    announce('Phase ' + form + '.');
  }

  function selectEffect(kind) {
    if (EFFECT_IDS.indexOf(kind) < 0) return;
    var c = state.creature;
    if (!c.enemy) return;
    c.effect = kind;
    c.p = 0;
    c.playing = !state.reduced;
    c.dirty = true;
    updateEffectsUI();
    updateCreatureTransportUI();
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    announce(effectLabel(kind) + ' defeat effect.');
  }

  function toggleAnchors() {
    var c = state.creature;
    if (!c.enemy) return;
    c.anchors = !c.anchors;
    setPressed(dom.anchorToggle, c.anchors);
    c.dirty = true;
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    announce('Anchor markers ' + (c.anchors ? 'on.' : 'off.'));
  }

  function creaturePlayPause() {
    var c = state.creature;
    if (!c.enemy) return;
    if (c.playing) {
      c.playing = false;
      announce('Defeat sequence paused.');
    } else {
      if (c.p >= 0.999) c.p = 0;
      c.playing = true;
      announce('Playing defeat sequence.');
    }
    c.dirty = true;
    updateCreatureTransportUI();
  }

  function creatureReplay() {
    var c = state.creature;
    if (!c.enemy) return;
    c.p = 0;
    c.playing = true;
    c.t = 0.25;
    c.dirty = true;
    updateCreatureTransportUI();
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
    announce('Replaying defeat sequence.');
  }

  function creatureScrub(p) {
    var c = state.creature;
    if (!c.enemy) return;
    c.p = clamp(p, 0, 1);
    c.playing = false;
    c.dirty = true;
    updateCreatureTransportUI();
    if (state.tab === 'creature') {
      drawCreature();
      c.dirty = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Scene UI
   * ------------------------------------------------------------------ */
  function buildCuts() {
    dom.cutList.innerHTML = '';
    CUTS.forEach(function (cut, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cut-card';
      btn.dataset.kind = cut.kind;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.setAttribute('aria-label', cut.label + ' transition. ' + cut.example + '.');
      btn.tabIndex = -1;

      var no = document.createElement('span');
      no.className = 'cut-no';
      no.textContent = pad2(i + 1);
      var glyph = document.createElement('span');
      glyph.className = 'cut-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      var copy = document.createElement('span');
      copy.className = 'cut-copy';
      var strong = document.createElement('strong');
      strong.textContent = cut.label;
      var small = document.createElement('small');
      small.textContent = cut.example;
      copy.appendChild(strong);
      copy.appendChild(small);

      btn.appendChild(no);
      btn.appendChild(glyph);
      btn.appendChild(copy);
      dom.cutList.appendChild(btn);
    });
  }

  function updateCutUI() {
    var kind = state.scene.kind;
    var cards = dom.cutList.querySelectorAll('.cut-card');
    for (var i = 0; i < cards.length; i++) {
      var on = cards[i].dataset.kind === kind;
      cards[i].classList.toggle('is-active', on);
      setAttr(cards[i], 'aria-checked', on ? 'true' : 'false');
      cards[i].tabIndex = on ? 0 : -1;
    }
  }

  function updateSceneUI() {
    var s = state.scene, cut = s.cut;
    if (!cut) return;
    var idx = CUTS.indexOf(cut);
    setText(dom.sceneKicker, 'Cut ' + pad2(idx + 1) + ' / ' + pad2(CUTS.length) + ' · Transition');
    setText(dom.sceneName, cut.label);
    setText(dom.specRoute, cut.from.toUpperCase() + ' → ' + cut.to.toUpperCase());
    dom.specRoute.title = mapName(cut.from) + ' to ' + mapName(cut.to);
    setText(dom.specOrigin, cut.origin ? cut.origin.x + ',' + cut.origin.y : 'center');
    setText(dom.specDuration, s.duration.toFixed(2) + ' s');
    setText(dom.sceneExample, cut.example + ' · ' + s.route);
    setText(dom.roFrom, mapName(cut.from));
    setText(dom.roTo, mapName(cut.to));
    setText(dom.roOrigin, cut.origin ? cut.origin.x + ', ' + cut.origin.y : 'Center');
    dom.roFrom.title = mapName(cut.from);
    dom.roTo.title = mapName(cut.to);
    dom.sceneCanvas.setAttribute('aria-label',
      cut.label + ' transition from ' + mapName(cut.from) + ' to ' + mapName(cut.to));

    // Catalog bindings for this cut
    var contexts = Object.keys(state.transitions).filter(function (key) {
      return state.transitions[key] === cut.kind;
    });
    dom.sceneBindings.innerHTML = '';
    if (!contexts.length) {
      var empty = document.createElement('span');
      empty.className = 'binding-empty';
      empty.textContent = 'No catalog binding';
      dom.sceneBindings.appendChild(empty);
    } else {
      contexts.forEach(function (key) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'binding-chip';
        chip.dataset.route = key;
        var on = key === s.route;
        chip.classList.toggle('is-active', on);
        chip.setAttribute('aria-pressed', on ? 'true' : 'false');
        chip.title = 'Use Pacing.cut("' + key + '") = ' + paceCut(key).toFixed(2) + ' s';
        var b = document.createElement('b');
        b.textContent = key;
        var arrow = document.createElement('i');
        arrow.textContent = '→';
        arrow.setAttribute('aria-hidden', 'true');
        var target = document.createElement('span');
        target.textContent = cut.kind;
        var sec = document.createElement('em');
        sec.textContent = paceCut(key).toFixed(2) + 's';
        chip.appendChild(b);
        chip.appendChild(arrow);
        chip.appendChild(target);
        chip.appendChild(sec);
        dom.sceneBindings.appendChild(chip);
      });
    }

    // Route row
    dom.sceneRoute.innerHTML = '';
    dom.sceneRoute.setAttribute('aria-label', 'From ' + mapName(cut.from) + ' to ' + mapName(cut.to));
    function addStop(tag, map) {
      var stop = document.createElement('div');
      stop.className = 'route-stop';
      var em = document.createElement('em');
      em.textContent = tag;
      var b = document.createElement('b');
      b.textContent = mapName(map);
      b.title = mapName(map);
      stop.appendChild(em);
      stop.appendChild(b);
      dom.sceneRoute.appendChild(stop);
    }
    addStop('From', cut.from);
    var arrow = document.createElement('span');
    arrow.className = 'route-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    dom.sceneRoute.appendChild(arrow);
    addStop('To', cut.to);

    setText(dom.sceneDesc, cut.desc);
  }

  function updateSceneTimelineUI() {
    var s = state.scene;
    if (!s) return;
    setText(dom.scTime, (s.p * s.duration).toFixed(2) + ' / ' + s.duration.toFixed(2) + ' s');
    dom.scScrub.value = String(Math.round(s.p * 1000));
    setRange(dom.scScrub, s.p, 'var(--gold)');
    setAttr(dom.scScrub, 'aria-valuetext',
      Math.round(s.p * 100) + ' percent, ' + (s.p * s.duration).toFixed(2) + ' of ' +
      s.duration.toFixed(2) + ' seconds');
  }

  function updateSceneTransportUI() {
    var s = state.scene;
    if (!s) return;
    setText(dom.scPlayLabel, s.playing ? 'Pause' : 'Play');
    setAttr(dom.scPlay, 'aria-label', s.playing ? 'Pause scene cut' : 'Play scene cut');
    var icon = s.playing ? ICON_PAUSE : ICON_PLAY;
    if (dom.scPlayIcon.innerHTML !== icon) dom.scPlayIcon.innerHTML = icon;
    updateSceneTimelineUI();
  }

  function selectCut(kind, initial) {
    var cut = CUT_BY_KIND[kind];
    if (!cut) return;
    var s = state.scene;
    if (!initial && s.kind === kind) return;

    s.kind = kind;
    s.cut = cut;
    s.route = cut.key;
    s.duration = paceCut(s.route);
    s.p = 0;
    s.playing = !initial && state.tab === 'scene' && !state.reduced;
    s.dirty = true;

    updateCutUI();
    updateSceneUI();
    updateSceneTransportUI();

    if (state.tab === 'scene') {
      drawScene();
      s.dirty = false;
    }
    if (!initial) announce(cut.label + ' cut selected.');
  }

  function selectRoute(route) {
    var s = state.scene;
    if (!s.cut || !state.transitions || state.transitions[route] !== s.cut.kind) return;
    if (s.route === route) return;
    s.route = route;
    s.duration = paceCut(route);
    s.p = 0;
    s.playing = state.tab === 'scene' && !state.reduced;
    s.dirty = true;
    updateSceneUI();
    updateSceneTransportUI();
    if (state.tab === 'scene') {
      drawScene();
      s.dirty = false;
    }
    announce(route + ' route, ' + s.duration.toFixed(2) + ' seconds.');
  }

  function scenePlayPause() {
    var s = state.scene;
    if (!s.cut) return;
    if (s.playing) {
      s.playing = false;
      announce('Scene cut paused.');
    } else {
      if (s.p >= 0.999) s.p = 0;
      s.playing = true;
      announce('Playing scene cut.');
    }
    s.dirty = true;
    updateSceneTransportUI();
  }

  function sceneReplay() {
    var s = state.scene;
    if (!s.cut) return;
    s.p = 0;
    s.playing = true;
    s.dirty = true;
    updateSceneTransportUI();
    if (state.tab === 'scene') {
      drawScene();
      s.dirty = false;
    }
    announce('Replaying scene cut.');
  }

  function sceneScrub(p) {
    var s = state.scene;
    if (!s.cut) return;
    s.p = clamp(p, 0, 1);
    s.playing = false;
    s.dirty = true;
    updateSceneTransportUI();
    if (state.tab === 'scene') {
      drawScene();
      s.dirty = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Tabs and animation loop
   * ------------------------------------------------------------------ */
  function updateTabUI() {
    TAB_ORDER.forEach(function (tab) {
      var btn = dom.tabBtns && dom.tabBtns[tab];
      var on = state.tab === tab;
      if (btn) {
        btn.classList.toggle('is-active', on);
        setAttr(btn, 'aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
      }
      var panel = dom.panels && dom.panels[tab];
      if (panel) panel.hidden = !state.ready || !on;
    });
    dom.main.dataset.tab = state.tab;
  }

  function setTab(tab, moveFocus) {
    if (!state.ready) return;
    if (TAB_ORDER.indexOf(tab) < 0) return;
    var prev = state.tab;
    state.tab = tab;
    updateTabUI();
    if (window.GalleryStudio && isFn(window.GalleryStudio.setActive)) {
      window.GalleryStudio.setActive(tab, prev, state.reduced);
    }

    if (tab === 'scene') {
      if (prev !== 'scene') {
        if (!state.sceneVisited && !state.reduced && state.scene.cut) {
          state.scene.p = 0;
          state.scene.playing = true;
        }
        state.sceneVisited = true;
        if (state.scene.playing && state.scene.p >= 0.999) state.scene.p = 0;
        updateSceneTransportUI();
      }
      state.scene.dirty = true;
      drawScene();
      state.scene.dirty = false;
    } else if (tab === 'creature') {
      if (state.scene.playing) {
        state.scene.playing = false;
        updateSceneTransportUI();
      }
      state.creature.dirty = true;
      drawCreature();
      state.creature.dirty = false;
    } else if (state.scene.playing) {
      state.scene.playing = false;
      updateSceneTransportUI();
    }
    if (moveFocus && dom.tabBtns && dom.tabBtns[tab]) dom.tabBtns[tab].focus();
    announce((dom.tabBtns && dom.tabBtns[tab] && dom.tabBtns[tab].querySelector('strong').textContent) || tab);
  }

  function setSpeed(scope, value) {
    if (value !== 0.5 && value !== 1 && value !== 2) return;
    var st = state[scope];
    if (!st) return;
    st.speed = value;
    var panel = scope === 'creature' ? dom.panelCreature : dom.panelScene;
    var btns = panel.querySelectorAll('[data-speed]');
    for (var i = 0; i < btns.length; i++) {
      setPressed(btns[i], Number(btns[i].dataset.speed) === value);
    }
    st.dirty = true;
    announce((value === 0.5 ? 'Half speed.' : (value === 2 ? 'Double speed.' : 'Normal speed.')));
  }

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    if (document.hidden) {
      lastTime = now;
      return;
    }
    var dt = lastTime ? (now - lastTime) / 1000 : 0;
    lastTime = now;
    if (dt > 0.1) dt = 0.1;
    if (!state.ready) return;

    if (state.tab === 'creature') {
      var c = state.creature;
      if (!c.enemy) return;
      if (!state.reduced) c.t += dt * c.speed;
      if (c.playing) {
        c.p = clamp(c.p + dt * c.speed / Math.max(0.05, c.duration), 0, 1);
        if (c.p >= 1) {
          c.p = 1;
          c.playing = false;
          updateCreatureTransportUI();
          announce('Defeat sequence complete.');
        } else {
          updateCreatureTimelineUI();
        }
        c.dirty = true;
      }
      if (c.dirty || !state.reduced) {
        drawCreature();
        c.dirty = false;
      }
    } else if (state.tab === 'scene') {
      var s = state.scene;
      if (!s.cut) return;
      if (s.playing) {
        s.p = clamp(s.p + dt * s.speed / Math.max(0.05, s.duration), 0, 1);
        if (s.p >= 1) {
          s.p = 1;
          s.playing = false;
          updateSceneTransportUI();
          announce('Cut complete.');
        } else {
          updateSceneTimelineUI();
        }
        s.dirty = true;
      }
      if (s.dirty) {
        drawScene();
        s.dirty = false;
      }
    } else if (window.GalleryStudio && isFn(window.GalleryStudio.tick)) {
      window.GalleryStudio.tick(dt, state.reduced);
    }
  }

  function startLoop() {
    if (rafId) return;
    lastTime = 0;
    rafId = requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------ *
   * Input wiring
   * ------------------------------------------------------------------ */
  function gridColumns(node) {
    try {
      var cols = window.getComputedStyle(node).gridTemplateColumns;
      if (!cols || cols === 'none') return 4;
      var parts = cols.trim().split(/\s+/);
      return Math.max(1, parts.length);
    } catch (err) { return 4; }
  }

  function onTabsKey(e) {
    var key = e.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    e.preventDefault();
    var order = TAB_ORDER;
    var idx = order.indexOf(state.tab);
    var next = idx;
    if (key === 'ArrowLeft') next = (idx + order.length - 1) % order.length;
    else if (key === 'ArrowRight') next = (idx + 1) % order.length;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = order.length - 1;
    setTab(order[next], true);
  }

  function onRosterKey(e) {
    var target = e.target;
    var btn = target && target.closest ? target.closest('.sprite-tile') : null;
    if (!btn) return;
    var key = e.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' &&
        key !== 'ArrowDown' && key !== 'Home' && key !== 'End') return;
    var idx = state.enemyIds.indexOf(btn.dataset.sprite);
    if (idx < 0) return;
    var len = state.enemyIds.length;
    var cols = gridColumns(dom.spriteGrid);
    var next = idx;
    if (key === 'ArrowLeft') next = idx - 1;
    else if (key === 'ArrowRight') next = idx + 1;
    else if (key === 'ArrowUp') next = idx - cols;
    else if (key === 'ArrowDown') next = idx + cols;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = len - 1;
    next = clamp(next, 0, len - 1);
    e.preventDefault();
    if (next !== idx) {
      var id = state.enemyIds[next];
      selectSprite(id);
      var focusTarget = dom.spriteGrid.children[next];
      if (focusTarget && isFn(focusTarget.focus)) focusTarget.focus();
    }
  }

  function onCutKey(e) {
    var target = e.target;
    var btn = target && target.closest ? target.closest('.cut-card') : null;
    if (!btn) return;
    var key = e.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' &&
        key !== 'ArrowDown' && key !== 'Home' && key !== 'End') return;
    var idx = -1;
    for (var i = 0; i < CUTS.length; i++) if (CUTS[i].kind === btn.dataset.kind) idx = i;
    if (idx < 0) return;
    var cols = gridColumns(dom.cutList);
    var len = CUTS.length;
    var next = idx;
    if (key === 'ArrowLeft') next = idx - 1;
    else if (key === 'ArrowRight') next = idx + 1;
    else if (key === 'ArrowUp') next = idx - cols;
    else if (key === 'ArrowDown') next = idx + cols;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = len - 1;
    next = clamp(next, 0, len - 1);
    e.preventDefault();
    if (next !== idx) {
      selectCut(CUTS[next].kind);
      var focusTarget = dom.cutList.children[next];
      if (focusTarget && isFn(focusTarget.focus)) focusTarget.focus();
    }
  }

  function bindEvents() {
    dom.tabs.addEventListener('keydown', onTabsKey);
    TAB_ORDER.forEach(function (tab) {
      var btn = dom.tabBtns && dom.tabBtns[tab];
      if (btn) btn.addEventListener('click', function () { setTab(tab, false); });
    });

    dom.spriteGrid.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.sprite-tile') : null;
      if (btn) selectSprite(btn.dataset.sprite);
    });
    dom.spriteGrid.addEventListener('keydown', onRosterKey);

    dom.cutList.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.cut-card') : null;
      if (btn) selectCut(btn.dataset.kind);
    });
    dom.cutList.addEventListener('keydown', onCutKey);

    dom.panelCreature.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var pose = target.closest('[data-pose]');
      if (pose) { selectPose(pose.dataset.pose); return; }
      var form = target.closest('[data-form]');
      if (form) { selectForm(Number(form.dataset.form)); return; }
      var fx = target.closest('[data-effect]');
      if (fx) { selectEffect(fx.dataset.effect); return; }
      var speed = target.closest('[data-speed]');
      if (speed) { setSpeed('creature', Number(speed.dataset.speed)); return; }
    });

    dom.panelScene.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var route = target.closest('[data-route]');
      if (route) { selectRoute(route.dataset.route); return; }
      var speed = target.closest('[data-speed]');
      if (speed) { setSpeed('scene', Number(speed.dataset.speed)); return; }
    });

    dom.hpRange.addEventListener('input', function () {
      var c = state.creature;
      if (!c.enemy) return;
      c.hp = clamp(Number(dom.hpRange.value) || 0, 0, 100);
      updateHpUI();
      refreshStage();
      c.dirty = true;
      if (state.tab === 'creature') {
        drawCreature();
        c.dirty = false;
      }
    });

    dom.anchorToggle.addEventListener('click', toggleAnchors);

    dom.fxPlay.addEventListener('click', creaturePlayPause);
    dom.fxReplay.addEventListener('click', creatureReplay);
    dom.fxScrub.addEventListener('input', function () {
      creatureScrub((Number(dom.fxScrub.value) || 0) / 1000);
    });

    dom.scPlay.addEventListener('click', scenePlayPause);
    dom.scReplay.addEventListener('click', sceneReplay);
    dom.scScrub.addEventListener('input', function () {
      sceneScrub((Number(dom.scScrub.value) || 0) / 1000);
    });

    dom.bootRetry.addEventListener('click', function () { loadCatalog(); });

    document.addEventListener('visibilitychange', function () { lastTime = 0; });
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  function resetForLoad() {
    state.ready = false;
    state.sceneVisited = false;
    state.sceneCache = {};
    state.enemyIds = [];
    state.byId = {};
    state.creature.id = null;
    state.creature.enemy = null;
    state.creature.p = 0;
    state.creature.playing = false;
    state.scene.p = 0;
    state.scene.playing = false;
    state.scene.cut = null;
    state.scene.route = 'boss';
    state.tab = 'creature';
    anchorSig = '';
    if (dom.anchorLayer) { dom.anchorLayer.innerHTML = ''; dom.anchorLayer.hidden = true; }
    if (dom.anchorLegend) { dom.anchorLegend.innerHTML = ''; dom.anchorLegend.hidden = true; }
    if (dom.anchorToggle) setPressed(dom.anchorToggle, false);
    if (window.GalleryStudio && isFn(window.GalleryStudio.reset)) window.GalleryStudio.reset();
    updateTabUI();
  }

  async function loadMaps() {
    var maps = (window.Book && window.Book.maps && typeof window.Book.maps === 'object') ? window.Book.maps : {};
    var keys = Object.keys(MAP_FILES);
    await Promise.all(keys.map(async function (id) {
      var url = MAP_FILES[id];
      var res;
      try { res = await fetch(url, { cache: 'no-store' }); }
      catch (fetchErr) {
        throw new Error('Could not fetch ' + url + '. Serve this folder over HTTP and retry.');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status + ' while reading ' + url + '.');
      var text = await res.text();
      try { maps[id] = JSON.parse(text); }
      catch (err) { throw new Error(url + ' could not be parsed as JSON.'); }
    }));
    if (!window.Book || typeof window.Book !== 'object') window.Book = {};
    window.Book.catalog = state.catalog;
    window.Book.maps = maps;
    if (!window.Book.manifest || typeof window.Book.manifest !== 'object') {
      window.Book.manifest = { id: 'gallery', entry: { map: 'shrine' }, lightFlag: '' };
    }
  }

  function setupCatalog(catalog) {
    state.catalog = catalog;
    /* Shared renderers read root.Book.catalog for artwork/effects metadata
       and root.Book.maps for IslandArt / Cutscenes previews. No campaign
       loader or player saves are created. */
    if (!window.Book || typeof window.Book !== 'object') window.Book = {};
    window.Book.catalog = catalog;
    state.transitions = (catalog.transitions && typeof catalog.transitions === 'object' &&
      !Array.isArray(catalog.transitions)) ? catalog.transitions : FALLBACK_TRANSITIONS;

    var ids = Object.keys(catalog.enemies);
    state.enemyIds = ids;
    state.byId = {};
    ids.forEach(function (id) {
      var raw = catalog.enemies[id] || {};
      var e = Object.assign({}, raw);
      e.id = id;
      e.name = (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.trim() : id;
      e._size = sizeFor(e);
      e._thresholds = thresholdsFor(e);
      e._duration = deathDurationFor(e);
      e._defaultFromCatalog = defaultIsFromCatalog(e);
      state.byId[id] = e;
    });
  }

  async function loadCatalog() {
    resetForLoad();
    dom.bootState.hidden = false;
    dom.bootError.hidden = true;
    try {
      var res;
      try {
        res = await fetch('content/catalog.json', { cache: 'no-store' });
      } catch (fetchErr) {
        throw new Error('Could not fetch content/catalog.json. Serve this folder over HTTP and retry.');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status + ' while reading content/catalog.json.');
      var text = await res.text();
      var catalog;
      try { catalog = JSON.parse(text); }
      catch (err) { throw new Error('content/catalog.json could not be parsed as JSON.'); }
      if (!catalog || typeof catalog !== 'object' || !catalog.enemies ||
          typeof catalog.enemies !== 'object') {
        throw new Error('Catalog is missing its enemies collection.');
      }

      setupCatalog(catalog);
      if (!state.enemyIds.length) throw new Error('Catalog contains no enemies.');
      await loadMaps();

      buildRoster();
      buildEffects();
      buildCuts();
      renderThumbnails();

      var initialSprite = state.byId.warden ? 'warden' : state.enemyIds[0];
      selectSprite(initialSprite, true);
      selectCut('mosaic', true);

      state.tab = 'creature';
      state.ready = true;
      updateTabUI();
      dom.bootState.hidden = true;
      dom.bootError.hidden = true;
      if (window.GalleryStudio && isFn(window.GalleryStudio.load)) window.GalleryStudio.load();

      drawCreature();
      state.creature.dirty = false;

      var tabSmall = dom.tabCreature.querySelector('small');
      if (tabSmall) {
        setText(tabSmall, state.enemyIds.length + ' sprites · 8 defeat effects');
      }
      startLoop();
    } catch (err) {
      state.ready = false;
      dom.bootState.hidden = true;
      dom.bootError.hidden = false;
      setText(dom.bootErrorMsg, (err && err.message) ? err.message : String(err));
      if (window.console && window.console.warn) window.console.warn('[Gallery]', err);
    }
  }

  function init() {
    dom.main = $('lab');
    dom.tabs = document.querySelector('.tabs');
    dom.tabCreature = $('tab-creature');
    dom.tabScene = $('tab-scene');
    dom.tabBtns = {
      creature: dom.tabCreature,
      scene: dom.tabScene,
      party: $('tab-party'),
      combat: $('tab-combat'),
      cutscenes: $('tab-cutscenes')
    };
    dom.panels = {
      creature: $('panel-creature'),
      scene: $('panel-scene'),
      party: $('panel-party'),
      combat: $('panel-combat'),
      cutscenes: $('panel-cutscenes')
    };
    dom.bootState = $('boot-state');
    dom.bootError = $('boot-error');
    dom.bootErrorMsg = $('boot-error-msg');
    dom.bootRetry = $('boot-retry');
    dom.panelCreature = dom.panels.creature;
    dom.panelScene = dom.panels.scene;
    dom.spriteGrid = $('sprite-grid');
    dom.spriteCount = $('sprite-count');
    dom.creatureKicker = $('creature-kicker');
    dom.creatureName = $('creature-name');
    dom.specSize = $('spec-size');
    dom.specStates = $('spec-states');
    dom.specDefeat = $('spec-defeat');
    dom.creatureCanvas = $('creature-canvas');
    dom.anchorToggle = $('anchor-toggle');
    dom.anchorLayer = $('anchor-layer');
    dom.anchorLegend = $('anchor-legend');
    dom.roPose = $('ro-pose');
    dom.roStage = $('ro-stage');
    dom.roHp = $('ro-hp');
    dom.roForm = $('ro-form');
    dom.hpRange = $('hp-range');
    dom.hpTicks = $('hp-ticks');
    dom.hpNote = $('hp-note');
    dom.hpPct = $('hp-pct');
    dom.hpAbs = $('hp-abs');
    dom.fxGrid = $('fx-grid');
    dom.fxDefaultNote = $('fx-default-note');
    dom.fxTime = $('fx-time');
    dom.fxScrub = $('fx-scrub');
    dom.fxPlay = $('fx-play');
    dom.fxPlayIcon = $('fx-play-icon');
    dom.fxPlayLabel = $('fx-play-label');
    dom.fxReplay = $('fx-replay');

    dom.cutList = $('cut-list');
    dom.sceneKicker = $('scene-kicker');
    dom.sceneName = $('scene-name');
    dom.specRoute = $('spec-route');
    dom.specOrigin = $('spec-origin');
    dom.specDuration = $('spec-duration');
    dom.sceneExample = $('scene-example');
    dom.sceneCanvas = $('scene-canvas');
    dom.roFrom = $('ro-from');
    dom.roTo = $('ro-to');
    dom.roOrigin = $('ro-origin');
    dom.scTime = $('sc-time');
    dom.scScrub = $('sc-scrub');
    dom.scPlay = $('sc-play');
    dom.scPlayIcon = $('sc-play-icon');
    dom.scPlayLabel = $('sc-play-label');
    dom.scReplay = $('sc-replay');
    dom.sceneBindings = $('scene-bindings');
    dom.sceneRoute = $('scene-route');
    dom.sceneDesc = $('scene-desc');
    dom.liveRegion = $('live-region');

    try {
      state.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) { state.reduced = false; }

    if (window.GalleryStudio && isFn(window.GalleryStudio.init)) {
      window.GalleryStudio.init({
        clamp: clamp,
        pad2: pad2,
        isFn: isFn,
        announce: announce,
        getTab: function () { return state.tab; },
        getCatalog: function () { return state.catalog; },
        getEnemyIds: function () { return state.enemyIds; },
        getEnemy: function (id) { return state.byId[id]; },
        reduced: function () { return state.reduced; }
      });
    }

    bindEvents();
    loadCatalog();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
