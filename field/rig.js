/* Tower of Tides — SpriteRig
   Classic script. Exposes window.SpriteRig. Loads before Book (catalog reads
   are lazy, so it is safe to include before campaign data is available).

   Public API
   ----------
   SpriteRig.frame(id, pose, t, hp, form) -> {
     canvas,                independent transparent native-size canvas
     anchors,               LOCAL anchors {core:{x,y},...} from canvas top-left
     stage,                 damage stage 0..3 from artwork.damageStates
     hp, form, pose, t,     normalized inputs (hp is a 0..1 ratio)
     id, sprite, width, height, artwork, effects
   }
     pose is idle | attack | hit. form is 1..3. hp is a 0..1 ratio. For
     damageStates [75,50,25], stages advance at <=75, <=50 and <=25 percent;
     ordinary enemies have [] and stay at stage 0.

   SpriteRig.draw(ctx, id, x, y, pose, t, hp, form, death, override)
     (x, y) are the feet pixel position. death is null while alive, or a
     0..1 progress value. override optionally names the DefeatFX death kind.
     Alive draws compose native pixels once with a whole-sprite idle bob,
     attack lunge or hit recoil and small pixel hit feedback selected by
     catalog effects.hit (metal | splash | flash). Death draws a frozen idle
     frame through DefeatFX.draw with no motion offset; at progress >= 1
     nothing at all is drawn. Native artwork is never scaled here.

   SpriteRig.enemyMeta(id), SpriteRig.stageFor(meta, hp),
   SpriteRig.hasSprite(id), SpriteRig.size(id) are read-only helpers.

   Native art providers:
     WardenSprite { anchors, paint(ctx, pose, t, stage, form, anchors) } 88x80
     TideSprite   { anchors, paint(ctx, pose, t, stage, form, anchors) } 96x96
     FoeArt.draw(ctx, id, width/2, height-3, pose, t)                    48x48
   Providers paint in local canvas coordinates without global translation.
*/
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var FALLBACK_ALIASES = {
    green_slime: 'slime', blue_slime: 'blue', wild_rat: 'rat', night_bat: 'bat',
    thorn_beast: 'thorn', forest_bear: 'bear', reef_crab: 'crab',
    water_spirit: 'spirit', scout_bot: 'scout', iron_sentry: 'sentry',
    arcane_wisp: 'wisp', repair_drone: 'drone', crystal_slime: 'crystal',
    ancient_construct: 'construct', iron_warden: 'warden'
  };
  var KNOWN_IDS = {
    slime: 1, blue: 1, rat: 1, bat: 1, thorn: 1, bear: 1, crab: 1,
    spirit: 1, scout: 1, sentry: 1, wisp: 1, drone: 1, crystal: 1,
    construct: 1, warden: 1, tidekeeper: 1
  };
  var DEFAULT_EFFECTS = {
    slime: { death: 'liquid', deathDuration: 0.5, entrance: 'blinds', hit: 'splash' },
    blue: { death: 'liquid', deathDuration: 0.55, entrance: 'blinds', hit: 'splash' },
    rat: { death: 'slice', deathDuration: 0.45, entrance: 'blinds', hit: 'flash' },
    bat: { death: 'slice', deathDuration: 0.5, entrance: 'blinds', hit: 'flash' },
    thorn: { death: 'ash', deathDuration: 0.6, entrance: 'blinds', hit: 'flash' },
    bear: { death: 'collapse', deathDuration: 0.8, entrance: 'blinds', hit: 'flash' },
    crab: { death: 'shatter', deathDuration: 0.6, entrance: 'blinds', hit: 'splash' },
    spirit: { death: 'spectral', deathDuration: 0.8, entrance: 'blinds', hit: 'splash' },
    scout: { death: 'pixel', deathDuration: 0.55, entrance: 'blinds', hit: 'metal' },
    sentry: { death: 'mechanical', deathDuration: 0.8, entrance: 'blinds', hit: 'metal' },
    wisp: { death: 'spectral', deathDuration: 0.6, entrance: 'blinds', hit: 'flash' },
    drone: { death: 'pixel', deathDuration: 0.55, entrance: 'blinds', hit: 'metal' },
    crystal: { death: 'shatter', deathDuration: 0.8, entrance: 'blinds', hit: 'splash' },
    construct: { death: 'mechanical', deathDuration: 0.8, entrance: 'blinds', hit: 'metal' },
    warden: { death: 'mechanical', deathDuration: 2.25, entrance: 'mosaic', hit: 'metal' },
    tidekeeper: { death: 'liquid', deathDuration: 2.9, entrance: 'mosaic', hit: 'splash' }
  };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isObj(v) { return !!v && typeof v === 'object'; }
  function num(v, def) {
    if (v !== null && v !== undefined && v !== '') {
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return def;
  }
  function ihash(n) {
    n = Math.imul((n | 0) ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = n ^ (n >>> 16);
    return (n >>> 0) / 4294967296;
  }
  function strHash(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function catalog() {
    var b = root && root.Book;
    return b && isObj(b.catalog) ? b.catalog : null;
  }

  function enemyMeta(rawId) {
    var requested = rawId === null || rawId === undefined ? '' : String(rawId);
    var cat = catalog();
    var enemies = cat && isObj(cat.enemies) ? cat.enemies : null;
    var aliases = cat && isObj(cat.enemyAliases) ? cat.enemyAliases : null;
    var id = requested;
    if (!(enemies && Object.prototype.hasOwnProperty.call(enemies, id))) {
      if (aliases && typeof aliases[id] === 'string' &&
          enemies && Object.prototype.hasOwnProperty.call(enemies, aliases[id])) {
        id = aliases[id];
      } else if (FALLBACK_ALIASES[id]) {
        id = FALLBACK_ALIASES[id];
      }
    }
    var entry = enemies && Object.prototype.hasOwnProperty.call(enemies, id) ? enemies[id] : null;
    var bossId = id === 'warden' || id === 'tidekeeper';
    if (!entry && !bossId && !KNOWN_IDS[id]) return null;
    var art = entry && isObj(entry.artwork) ? entry.artwork : null;
    var sprite = art && typeof art.sprite === 'string' && art.sprite ? art.sprite : id;
    var width = art ? Math.round(num(art.width, 0)) : 0;
    var height = art ? Math.round(num(art.height, 0)) : 0;
    if (width <= 0) width = (sprite === 'warden' || id === 'warden') ? 88 :
      ((sprite === 'tidekeeper' || id === 'tidekeeper') ? 96 : 48);
    if (height <= 0) height = (sprite === 'warden' || id === 'warden') ? 80 :
      ((sprite === 'tidekeeper' || id === 'tidekeeper') ? 96 : 48);
    var thresholds = [];
    if (art && Array.isArray(art.damageStates)) {
      for (var i = 0; i < art.damageStates.length && thresholds.length < 3; i++) {
        var th = num(art.damageStates[i], NaN);
        if (isFinite(th)) thresholds.push(th);
      }
    } else if (bossId) {
      thresholds = [75, 50, 25];
    }
    var fallbackFx = DEFAULT_EFFECTS[id] || {};
    var fx = entry && isObj(entry.effects) ? entry.effects : fallbackFx;
    return {
      id: id, requested: requested, entry: entry, sprite: sprite,
      boss: bossId || !!(entry && entry.boss === true),
      width: width, height: height, thresholds: thresholds,
      damageStates: thresholds, effects: fx, art: art
    };
  }

  function normalizePose(pose) {
    return pose === 'attack' || pose === 'hit' ? pose : 'idle';
  }
  function normalizeTime(t) {
    t = Number(t);
    return isFinite(t) && t > 0 ? t : 0;
  }
  function normalizeHp(hp) {
    if (hp === undefined || hp === null || hp === '') return 1;
    var n = Number(hp);
    if (!isFinite(n)) return 1;
    return clamp(n, 0, 1);
  }
  function normalizeForm(form) {
    if (form === undefined || form === null || form === '') return 1;
    var n = Number(form);
    if (!isFinite(n)) return 1;
    return clamp(Math.floor(n), 1, 3);
  }
  function stageFor(meta, hp) {
    if (typeof meta === 'string') meta = enemyMeta(meta);
    if (!meta) return 0;
    var thresholds = meta.thresholds || meta.damageStates;
    if (!thresholds || !thresholds.length) return 0;
    var pct = normalizeHp(hp) * 100;
    var stage = 0;
    for (var i = 0; i < thresholds.length; i++) {
      if (pct <= Number(thresholds[i]) + 1e-7) stage++;
    }
    return clamp(stage, 0, 3);
  }

  /* ------------------------------------------------------------------ *
   *  Canvas helpers
   * ------------------------------------------------------------------ */
  function makeCanvas(w, h) {
    var canvas = null;
    try {
      if (typeof document !== 'undefined' && document &&
          typeof document.createElement === 'function') {
        canvas = document.createElement('canvas');
        if (canvas) { canvas.width = w; canvas.height = h; }
      }
    } catch (e) { canvas = null; }
    if (!canvas) {
      try {
        if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(w, h);
        else if (root && typeof root.OffscreenCanvas === 'function') canvas = new root.OffscreenCanvas(w, h);
      } catch (e2) { canvas = null; }
    }
    return canvas;
  }
  function getCtx(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    var ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
    if (ctx) {
      try { ctx.imageSmoothingEnabled = false; } catch (e2) { /* ignore */ }
    }
    return ctx;
  }

  var scratchPool = Object.create(null);
  function getScratch(w, h) {
    var key = w + 'x' + h;
    var slot = scratchPool[key];
    if (!slot || !slot.canvas) {
      var canvas = makeCanvas(w, h);
      slot = { canvas: canvas, ctx: getCtx(canvas) };
      scratchPool[key] = slot;
    }
    return slot;
  }

  function providerFor(meta) {
    if (meta.sprite === 'warden' || meta.id === 'warden') return {
      kind: 'warden', obj: root.WardenSprite
    };
    if (meta.sprite === 'tidekeeper' || meta.id === 'tidekeeper') return {
      kind: 'tidekeeper', obj: root.TideSprite
    };
    return { kind: 'ordinary', obj: null };
  }

  function ordinaryAnchors(w, h) {
    var cx = Math.round(w / 2);
    return {
      core: { x: cx, y: Math.round(h * 0.56) },
      head: { x: cx, y: Math.round(h * 0.28) },
      feet: { x: cx, y: Math.round(h * 0.94) }
    };
  }

  function providerAnchors(meta, stage, form) {
    var p = providerFor(meta);
    var raw = null;
    if (p.kind === 'ordinary') {
      var fa = root.FoeArt;
      raw = fa && fa.anchors;
      if (typeof raw === 'function') {
        try { raw = raw(meta.sprite, stage, form); } catch (e) { raw = null; }
      } else if (isObj(raw) && isObj(raw[meta.sprite])) {
        raw = raw[meta.sprite];
      }
    } else if (p.obj) {
      raw = p.obj.anchors;
      if (typeof raw === 'function') {
        try { raw = raw(meta.id, stage, form); } catch (e2) { raw = null; }
      } else if (isObj(raw) && isObj(raw[meta.id]) && raw[meta.id].x === undefined) {
        raw = raw[meta.id];
      }
    }
    return raw;
  }

  function buildAnchors(meta, stage, form) {
    var raw = providerAnchors(meta, stage, form);
    var out = {};
    var any = false;
    if (isObj(raw)) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var v = raw[key];
        var x, y;
        if (Array.isArray(v) && v.length >= 2) {
          x = Number(v[0]); y = Number(v[1]);
        } else if (isObj(v)) {
          x = Number(v.x); y = Number(v.y);
        } else {
          continue;
        }
        if (isFinite(x) && isFinite(y)) {
          out[key] = { x: x, y: y };
          any = true;
        }
      }
    }
    if (!any) {
      out = ordinaryAnchors(meta.width, meta.height);
    } else if (!out.core) {
      if (out.center) out.core = { x: out.center.x, y: out.center.y };
      else out.core = ordinaryAnchors(meta.width, meta.height).core;
    }
    return out;
  }

  function feetAnchor(meta, anchors) {
    if (anchors && anchors.feet && isFinite(anchors.feet.x) && isFinite(anchors.feet.y)) {
      return anchors.feet;
    }
    if (anchors && anchors.core && providerFor(meta).kind === 'ordinary') {
      return { x: anchors.core.x, y: meta.height - 3 };
    }
    return {
      x: meta.width / 2,
      y: providerFor(meta).kind === 'ordinary' ? meta.height - 3 : meta.height
    };
  }

  /* ------------------------------------------------------------------ *
   *  Painting / fallbacks
   * ------------------------------------------------------------------ */
  function fallbackPaint(ctx, meta, pose, t, stage, form) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var cols = {
      slime: '#4fae5a', blue: '#3f8dd6', rat: '#8a7a6a', bat: '#7a58a8',
      thorn: '#3f8f4c', bear: '#8a5a3a', crab: '#d26a45', spirit: '#5fb6e8',
      scout: '#8d9bb0', sentry: '#93a8c8', wisp: '#7ac8f0', drone: '#a0b0c0',
      crystal: '#7fd6f2', construct: '#8d9bb0', warden: '#64789c', tidekeeper: '#2f7f9f'
    };
    var body = pose === 'hit' ? '#fff8d0' : (cols[meta.id] || '#7f8fa8');
    var w = meta.width, h = meta.height;
    var cx = Math.round(w / 2), base = Math.round(h * 0.94);
    var bob = pose === 'idle' ? Math.round(Math.sin((Number(t) || 0) * 2.8) * 1) : 0;
    var lunge = pose === 'attack' ? 3 : (pose === 'hit' ? -3 : 0);
    function R(x, y, ww, hh, c) {
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(ww)), Math.max(1, Math.round(hh)));
    }
    var bw = Math.max(14, Math.round(w * 0.5));
    var bh = Math.max(14, Math.round(h * 0.45));
    R(cx - bw / 2 + lunge, base - bh + bob, bw, bh, '#101828');
    R(cx - bw / 2 + 2 + lunge, base - bh + 2 + bob, bw - 4, bh - 4, body);
    R(cx - Math.round(bw * 0.28) + lunge, base - bh - Math.round(bh * 0.35) + bob,
      Math.round(bw * 0.56), Math.round(bh * 0.38), '#101828');
    R(cx - Math.round(bw * 0.28) + 2 + lunge, base - bh - Math.round(bh * 0.35) + 2 + bob,
      Math.round(bw * 0.56) - 4, Math.round(bh * 0.38) - 4, body);
    if (meta.boss) {
      R(cx - 3 + lunge, base - bh + Math.round(bh * 0.3) + bob, 6, 6, '#ffd35a');
    } else {
      R(cx - 5 + lunge, base - bh - Math.round(bh * 0.12) + bob, 3, 3, '#ffffff');
      R(cx + 2 + lunge, base - bh - Math.round(bh * 0.12) + bob, 3, 3, '#ffffff');
    }
  }

  function paintNative(ctx, meta, pose, t, stage, form, anchors) {
    var p = providerFor(meta);
    if (p.kind === 'ordinary') {
      var fa = root.FoeArt;
      if (fa && typeof fa.draw === 'function') {
        try {
          fa.draw(ctx, meta.sprite, meta.width / 2, meta.height - 3, pose, t);
          return;
        } catch (e) { /* fall through */ }
      }
      fallbackPaint(ctx, meta, pose, t, stage, form);
      return;
    }
    if (p.obj && typeof p.obj.paint === 'function') {
      try {
        p.obj.paint(ctx, pose, t, stage, form, anchors);
        return;
      } catch (e2) { /* fall through */ }
    }
    fallbackPaint(ctx, meta, pose, t, stage, form);
  }

  function paintToCanvas(canvas, ctx, meta, pose, t, stage, form, anchors) {
    if (!ctx) return false;
    if (typeof ctx.clearRect === 'function') {
      try { ctx.clearRect(0, 0, meta.width, meta.height); } catch (e) { /* ignore */ }
    }
    try { ctx.imageSmoothingEnabled = false; } catch (e2) { /* ignore */ }
    try { ctx.globalAlpha = 1; } catch (e3) { /* ignore */ }
    try { ctx.globalCompositeOperation = 'source-over'; } catch (e4) { /* ignore */ }
    if (typeof ctx.setTransform === 'function') {
      try { ctx.setTransform(1, 0, 0, 1, 0, 0); } catch (e5) { /* ignore */ }
    }
    paintNative(ctx, meta, pose, t, stage, form, anchors);
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Frame construction
   * ------------------------------------------------------------------ */
  function buildFrame(rawId, pose, t, hp, form, useScratch) {
    if (rawId === null || rawId === undefined || rawId === '') return null;
    var meta = enemyMeta(rawId);
    if (!meta) return null;
    var p = normalizePose(pose);
    var time = normalizeTime(t);
    var ratio = normalizeHp(hp);
    var fm = normalizeForm(form);
    var stage = stageFor(meta, ratio);
    var anchors = buildAnchors(meta, stage, fm);
    var canvas = null, ctx = null;
    if (useScratch) {
      var slot = getScratch(meta.width, meta.height);
      canvas = slot.canvas; ctx = slot.ctx;
      if (canvas) {
        if (canvas.width !== meta.width) canvas.width = meta.width;
        if (canvas.height !== meta.height) canvas.height = meta.height;
      }
    } else {
      canvas = makeCanvas(meta.width, meta.height);
      ctx = getCtx(canvas);
    }
    if (canvas && ctx) paintToCanvas(canvas, ctx, meta, p, time, stage, fm, anchors);
    return {
      id: meta.id,
      requested: meta.requested,
      sprite: meta.sprite,
      width: meta.width,
      height: meta.height,
      canvas: canvas,
      anchors: anchors,
      stage: stage,
      hp: ratio,
      form: fm,
      pose: p,
      t: time,
      artwork: {
        sprite: meta.sprite, width: meta.width, height: meta.height,
        damageStates: meta.thresholds.slice()
      },
      effects: meta.effects
    };
  }

  function frame(id, pose, t, hp, form) {
    return buildFrame(id, pose, t, hp, form, false);
  }

  /* ------------------------------------------------------------------ *
   *  Composition: bob / recoil / lunge and hit feedback
   * ------------------------------------------------------------------ */
  function motionOffset(id, pose, t) {
    var phase = (strHash(id) % 628) / 100;
    if (pose === 'attack') return { x: 3, y: 0 };
    if (pose === 'hit') {
      var jig = Math.min(0, Math.round(Math.sin(t * 46 + phase)));
      return { x: -3 + jig, y: 0 };
    }
    var bob = Math.min(0, Math.round(Math.sin(t * 2.4 + phase)));
    return { x: 0, y: bob };
  }

  function drawHitFeedback(ctx, meta, anchors, dx, dy, t) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var kind = meta.effects && typeof meta.effects.hit === 'string'
      ? meta.effects.hit : (DEFAULT_EFFECTS[meta.id] && DEFAULT_EFFECTS[meta.id].hit) || 'flash';
    var core = anchors && anchors.core ? anchors.core : { x: meta.width / 2, y: meta.height * 0.55 };
    var cx = Math.round(dx + core.x + meta.width * 0.26);
    var cy = Math.round(dy + core.y - meta.height * 0.12);
    var beat = Math.floor((Number(t) || 0) * 30);
    var h = ihash((strHash(meta.id) + beat * 37) | 0);
    var dir = h < 0.5 ? -1 : 1;
    if (kind === 'metal') {
      ctx.fillStyle = '#fff8d0';
      ctx.fillRect(cx + dir * 5, cy - 4, 2, 2);
      ctx.fillStyle = '#ffe15c';
      ctx.fillRect(cx + dir * 8, cy - 1, 1, 1);
      ctx.fillRect(cx + dir * 3, cy - 7, 1, 2);
      ctx.fillStyle = '#93a8c8';
      ctx.fillRect(cx + dir * 6, cy + 2, 1, 1);
      ctx.fillRect(cx - dir * 2, cy - 5, 1, 1);
    } else if (kind === 'splash') {
      ctx.fillStyle = '#d8f6ff';
      ctx.fillRect(cx + dir * 4, cy - 2, 2, 2);
      ctx.fillStyle = '#5ac8f0';
      ctx.fillRect(cx + dir * 7, cy - 5, 1, 2);
      ctx.fillRect(cx + dir * 8, cy + 1, 1, 1);
      ctx.fillStyle = '#2e86d8';
      ctx.fillRect(cx + dir * 5, cy + 4, 1, 1);
      ctx.fillRect(cx - dir * 3, cy - 4, 1, 1);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + dir * 3, cy - 3, 3, 3);
      ctx.fillRect(cx + dir * 2, cy - 1, 1, 5);
      ctx.fillRect(cx + dir * 1, cy, 3, 1);
      ctx.fillStyle = '#fff3a8';
      ctx.fillRect(cx + dir * 6, cy - 6, 1, 2);
      ctx.fillRect(cx + dir * 7, cy + 1, 1, 1);
      ctx.fillStyle = '#ffd35a';
      ctx.fillRect(cx - dir * 4, cy - 2, 1, 1);
    }
  }

  function drawSprite(ctx, id, x, y, pose, t, hp, form, death, override) {
    if (!ctx || id === null || id === undefined || id === '') return false;
    var meta = enemyMeta(id);
    if (!meta) return false;
    x = Math.round(num(x, 0));
    y = Math.round(num(y, 0));

    var deathActive = !(death === null || death === undefined || death === false || death === '');
    var dp = null;
    if (deathActive) {
      var dn = Number(death);
      if (isFinite(dn)) dp = clamp(dn, 0, 1);
    }
    if (dp !== null) {
      if (dp >= 1) return true; /* completely invisible */
      var kind = '';
      if (typeof override === 'string' && override.trim()) kind = override.trim();
      else if (meta.effects && typeof meta.effects.death === 'string' && meta.effects.death.trim()) {
        kind = meta.effects.death.trim();
      } else if (DEFAULT_EFFECTS[meta.id]) kind = DEFAULT_EFFECTS[meta.id].death;
      else kind = 'pixel';

      /* Frozen idle frame, independent canvas, no composition offset. */
      var frozen = buildFrame(meta.id, 'idle', 0, hp, form, false);
      if (!frozen) return true;
      var FX = root.DefeatFX;
      if (FX && typeof FX.draw === 'function') {
        var ok = false;
        try {
          FX.draw(ctx, frozen, x, y, kind, dp);
          ok = true;
        } catch (e) { ok = false; }
        if (ok) return true;
      }
      if (frozen.canvas && typeof ctx.drawImage === 'function') {
        var feet = feetAnchor(meta, frozen.anchors);
        var saved = false;
        if (typeof ctx.save === 'function') { try { ctx.save(); saved = true; } catch (e2) {} }
        try { ctx.imageSmoothingEnabled = false; } catch (e3) {}
        var prevAlpha = ctx.globalAlpha;
        try { ctx.globalAlpha = clamp(1 - dp, 0, 1) * (prevAlpha === undefined ? 1 : prevAlpha); } catch (e4) {}
        try { ctx.drawImage(frozen.canvas, Math.round(x - feet.x), Math.round(y - feet.y)); } catch (e5) {}
        try { if (prevAlpha !== undefined) ctx.globalAlpha = prevAlpha; } catch (e6) {}
        if (saved && typeof ctx.restore === 'function') { try { ctx.restore(); } catch (e7) {} }
      }
      return true;
    }

    var p = normalizePose(pose);
    var time = normalizeTime(t);
    var ratio = normalizeHp(hp);
    var fm = normalizeForm(form);
    var stage = stageFor(meta, ratio);
    var anchors = buildAnchors(meta, stage, fm);
    var slot = getScratch(meta.width, meta.height);
    if (!slot || !slot.canvas || !slot.ctx) return false;
    if (slot.canvas.width !== meta.width) slot.canvas.width = meta.width;
    if (slot.canvas.height !== meta.height) slot.canvas.height = meta.height;
    paintToCanvas(slot.canvas, slot.ctx, meta, p, time, stage, fm, anchors);

    var off = motionOffset(meta.id, p, time);
    var feet = feetAnchor(meta, anchors);
    var dx = Math.round(x - feet.x + off.x);
    var dy = Math.round(y - feet.y + off.y);

    var didSave = false;
    if (typeof ctx.save === 'function') {
      try { ctx.save(); didSave = true; } catch (e) { didSave = false; }
    }
    try { ctx.imageSmoothingEnabled = false; } catch (e2) { /* ignore */ }
    if (typeof ctx.drawImage === 'function') {
      try { ctx.drawImage(slot.canvas, dx, dy); } catch (e3) { /* ignore */ }
    }
    if (p === 'hit') drawHitFeedback(ctx, meta, anchors, dx, dy, time);
    if (didSave && typeof ctx.restore === 'function') {
      try { ctx.restore(); } catch (e4) { /* ignore */ }
    }
    return true;
  }

  function hasSprite(id) {
    if (id === null || id === undefined || id === '') return false;
    return !!enemyMeta(id);
  }
  function size(id) {
    if (id === null || id === undefined || id === '') return null;
    var meta = enemyMeta(id);
    return meta ? { width: meta.width, height: meta.height } : null;
  }

  var SpriteRig = {
    frame: frame,
    draw: drawSprite,
    enemyMeta: enemyMeta,
    stageFor: stageFor,
    hasSprite: hasSprite,
    size: size
  };
  if (root) root.SpriteRig = SpriteRig;
  if (typeof module !== 'undefined' && module.exports) module.exports = SpriteRig;
})();
