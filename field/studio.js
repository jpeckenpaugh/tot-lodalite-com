/* Tower of Tides — Studio tabs for the Sprite & Effects Lab.
   Classic script. Adds Party Lab, Combat Effects and Cutscenes using the
   shared PartyFX, IslandArt, Pacing, SpriteRig, BattleScene and Cutscenes
   renderers. Exposes window.GalleryStudio. No saves, no campaign runtime. */
(function () {
  'use strict';

  var W = 256, H = 240, FX = 128, FY = 134;
  var ICON_PLAY = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 1h2v8H2zM6 1h2v8H6z" fill="currentColor"/></svg>';

  var PARTY_STATES = ['idle', 'fall', 'down', 'revive'];
  var PARTY_LABEL = { idle: 'Idle', fall: 'Fall', down: 'Down', revive: 'Revive' };
  var PARTY_DURATION = { idle: 2.4, fall: 1.2, down: 1.2, revive: 2.0 };
  var PARTY_MAP_LABEL = { shrine: 'Shrine', island: 'Island' };
  var HERO_FALLBACK = [
    { id: 'aldric', name: 'Aldric', cls: 'Warrior' },
    { id: 'mira', name: 'Mira', cls: 'Monk' },
    { id: 'orin', name: 'Orin', cls: 'Mage' },
    { id: 'rowan', name: 'Rowan', cls: 'Archer' }
  ];

  var KILLS = [
    { id: 'default', label: 'Default' },
    { id: 'slash', label: 'Slash' },
    { id: 'heavy', label: 'Heavy' },
    { id: 'fire', label: 'Fire' },
    { id: 'ice', label: 'Ice' },
    { id: 'lightning', label: 'Lightning' },
    { id: 'water', label: 'Water' },
    { id: 'holy', label: 'Holy' }
  ];
  var KILL_LABEL = {};
  KILLS.forEach(function (k) { KILL_LABEL[k.id] = k.label; });
  var KILL_EFFECT = {
    default: '', slash: 'slice', heavy: 'collapse', fire: 'ash',
    ice: 'shatter', lightning: 'mechanical', water: 'liquid', holy: 'spectral'
  };

  var ENEMY_BACKDROP = {
    slime: 'wild', blue: 'f2', rat: 'wild', bat: 'f1',
    thorn: 'wild', bear: 'wild', crab: 'f2', spirit: 'f2',
    scout: 'f3', sentry: 'f3', wisp: 'f4', drone: 'f4',
    crystal: 'f5', construct: 'f4', warden: 'f5', tidekeeper: 'f5'
  };
  var EFFECT_LABEL = {
    slice: 'Slice', pixel: 'Pixel', shatter: 'Shatter', collapse: 'Collapse',
    ash: 'Ash', liquid: 'Liquid', spectral: 'Spectral', mechanical: 'Mechanical'
  };

  var CUTS = [
    { id: 'bridge', label: 'Bridge', desc: 'Broken crossing approach across the water.' },
    { id: 'warden', label: 'Warden', desc: 'Iron Warden gate before the tower floor.' },
    { id: 'tidekeeper', label: 'Tidekeeper', desc: 'Tidekeeper rising in the crystal chamber.' }
  ];
  var CUT_META = {};
  CUTS.forEach(function (c) { CUT_META[c.id] = c; });
  var CUT_FALLBACK_DURATION = { bridge: 3.0, warden: 4.0, tidekeeper: 5.0 };

  var api = null;
  var dom = {};
  var heroes = [];
  var S = {
    loaded: false,
    party: { hero: 'aldric', state: 'idle', map: 'shrine', p: 0, playing: false, speed: 1, t: 0, duration: 2.4, dirty: true, visited: false },
    combat: { enemy: 'slime', kind: 'default', effect: 'liquid', duration: 0.5, p: 0, playing: false, speed: 1, t: 0, dirty: true, visited: false },
    cutscene: { id: 'bridge', duration: 3.0, p: 0, playing: false, speed: 1, dirty: true, visited: false }
  };

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function isFn(v) { return typeof v === 'function'; }
  function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }
  function setAttr(node, name, value) { if (node && node.getAttribute(name) !== value) node.setAttribute(name, value); }
  function setPressed(node, on) { setAttr(node, 'aria-pressed', on ? 'true' : 'false'); }
  function setRange(input, fraction) {
    if (!input) return;
    input.style.setProperty('--track-fill', (clamp(fraction, 0, 1) * 100).toFixed(1) + '%');
  }
  function announce(msg) { if (api && isFn(api.announce)) api.announce(msg); }
  function activeTab() { return api && isFn(api.getTab) ? api.getTab() : 'creature'; }
  function effectLabel(id) { return EFFECT_LABEL[id] || String(id || ''); }
  function whichForTab(tab) {
    if (tab === 'party') return 'party';
    if (tab === 'combat') return 'combat';
    if (tab === 'cutscenes') return 'cutscene';
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Catalog metadata
   * ------------------------------------------------------------------ */
  function buildHeroes() {
    var cat = api && isFn(api.getCatalog) ? api.getCatalog() : null;
    var raw = cat && Array.isArray(cat.heroes) && cat.heroes.length ? cat.heroes : HERO_FALLBACK;
    heroes = raw.map(function (h, i) {
      return {
        id: String(h.id || HERO_FALLBACK[i % HERO_FALLBACK.length].id),
        name: String(h.name || h.id || 'Hero'),
        cls: String(h.cls || h.className || 'Hero')
      };
    });
  }

  function enemyFor(id) {
    if (api && isFn(api.getEnemy)) {
      var e = api.getEnemy(id);
      if (e) return e;
    }
    return null;
  }

  function enemyIds() {
    return api && isFn(api.getEnemyIds) ? api.getEnemyIds() : [];
  }

  function fallbackEffectFor(enemy, kind) {
    if (kind && kind !== 'default' && KILL_EFFECT[kind]) return KILL_EFFECT[kind];
    var fx = enemy && enemy.effects;
    if (fx && typeof fx.death === 'string' && fx.death) return fx.death;
    if (enemy && enemy.id && KILL_EFFECT.default) return 'pixel';
    return 'slice';
  }

  function fallbackDurationFor(enemy) {
    var fx = enemy && enemy.effects;
    if (fx && isFinite(Number(fx.deathDuration)) && Number(fx.deathDuration) > 0) return Number(fx.deathDuration);
    return enemy && enemy.boss ? 2.2 : 1.0;
  }

  function resolveKill(id, kind) {
    var enemy = enemyFor(id);
    var res = null;
    if (window.Pacing && isFn(window.Pacing.kill)) {
      try { res = window.Pacing.kill(id, kind); } catch (err) { res = null; }
    }
    var effect = res && typeof res.effect === 'string' && res.effect ? res.effect : fallbackEffectFor(enemy, kind);
    var dur = res && isFinite(Number(res.duration)) && Number(res.duration) > 0 ? Number(res.duration) : fallbackDurationFor(enemy);
    return { effect: effect, duration: dur };
  }

  function cutsceneDuration(id) {
    if (window.Cutscenes && isFn(window.Cutscenes.duration)) {
      try {
        var d = Number(window.Cutscenes.duration(id));
        if (isFinite(d) && d > 0) return d;
      } catch (err) { /* fall through */ }
    }
    return CUT_FALLBACK_DURATION[id] || 3.0;
  }

  /* ------------------------------------------------------------------ *
   * Canvas helpers
   * ------------------------------------------------------------------ */
  function begin(ctx) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
  }

  function fallbackScene(ctx, label) {
    ctx.fillStyle = '#0b1425';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#13233c';
    ctx.fillRect(0, 24, W, 96);
    ctx.fillStyle = '#19314b';
    ctx.fillRect(0, 120, W, 74);
    ctx.fillStyle = '#0d1930';
    ctx.fillRect(0, 194, W, 46);
    for (var i = 0; i < 12; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#2b4a66' : (i % 3 === 1 ? '#23405b' : '#1d3450');
      ctx.fillRect((i * 47 + 11) % (W - 18), 20 + ((i * 31 + 9) % 120), 16, 3);
    }
    ctx.fillStyle = '#e9eef7';
    ctx.font = '700 11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(label || '').toUpperCase(), W / 2, 128);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function paintHeroFallback(ctx, id, x, y, state) {
    if (window.Sanctuary && isFn(window.Sanctuary.actor)) {
      try {
        window.Sanctuary.actor(ctx, id, x, y, state === 'down' ? 'down' : 'idle');
        return;
      } catch (err) { /* ignore */ }
    }
    ctx.fillStyle = '#eab25c';
    ctx.fillRect(Math.round(x - 6), Math.round(y - 22), 12, 22);
    ctx.fillStyle = '#182134';
    ctx.fillRect(Math.round(x - 4), Math.round(y - 18), 8, 4);
  }

  function paintEnemyFallback(ctx, id, x, y, p) {
    if (window.FoeArt && isFn(window.FoeArt.draw)) {
      ctx.save();
      try {
        ctx.globalAlpha = clamp(1 - p, 0, 1);
        window.FoeArt.draw(ctx, id, x, y, 'idle', 0.3);
      } catch (err) { /* ignore */ }
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#43c7bd';
    ctx.fillRect(Math.round(x - 10), Math.round(y - 20), 20, 20);
  }

  function fitFrameThumb(ctx, frame, size) {
    var fw = Number(frame.canvas.width) || 48;
    var fh = Number(frame.canvas.height) || 48;
    var scale = Math.min((size - 4) / fw, (size - 4) / fh, 1);
    var dw = Math.max(1, Math.round(fw * scale));
    var dh = Math.max(1, Math.round(fh * scale));
    var dx = Math.round((size - dw) / 2);
    var dy = size - 2 - dh;
    ctx.imageSmoothingEnabled = false;
    try { ctx.drawImage(frame.canvas, dx, dy, dw, dh); } catch (err) { /* ignore */ }
  }

  function safeFrame(id, pose, t, hp, form) {
    var SR = window.SpriteRig;
    if (!SR || !isFn(SR.frame)) return null;
    try {
      var f = SR.frame(id, pose, t, hp, form);
      return f && f.canvas ? f : null;
    } catch (err) { return null; }
  }

  /* ------------------------------------------------------------------ *
   * Party Lab
   * ------------------------------------------------------------------ */
  function buildPartyGrid() {
    if (!dom.partyGrid) return;
    dom.partyGrid.innerHTML = '';
    heroes.forEach(function (h, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sprite-tile party-tile';
      btn.dataset.hero = h.id;
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', h.name + ', ' + h.cls);
      btn.title = h.name;
      var thumb = document.createElement('span');
      thumb.className = 'sprite-thumb';
      var cv = document.createElement('canvas');
      cv.width = 64; cv.height = 64;
      cv.setAttribute('aria-hidden', 'true');
      thumb.appendChild(cv);
      var name = document.createElement('span');
      name.className = 'tile-name';
      name.textContent = h.name;
      btn.appendChild(thumb);
      btn.appendChild(name);
      dom.partyGrid.appendChild(btn);
      paintPartyThumb(cv, h.id, i);
    });
    setText($('party-count'), String(heroes.length));
  }

  function paintPartyThumb(cv, id, i) {
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 64, 64);
    ctx.imageSmoothingEnabled = false;
    if (window.PartyFX && isFn(window.PartyFX.draw)) {
      try {
        window.PartyFX.draw(ctx, id, 32, 56, 'idle', 0.2 + i * 0.13);
        return;
      } catch (err) { /* fall through */ }
    }
    paintHeroFallback(ctx, id, 32, 56, 'idle');
  }

  function heroById(id) {
    for (var i = 0; i < heroes.length; i++) if (heroes[i].id === id) return heroes[i];
    return heroes[0] || HERO_FALLBACK[0];
  }

  function updatePartyUI() {
    var s = S.party, hero = heroById(s.hero);
    var idx = 0;
    for (var i = 0; i < heroes.length; i++) if (heroes[i].id === hero.id) idx = i;
    if (dom.partyGrid) {
      var tiles = dom.partyGrid.querySelectorAll('.party-tile');
      for (var j = 0; j < tiles.length; j++) {
        var on = tiles[j].dataset.hero === hero.id;
        tiles[j].classList.toggle('is-active', on);
        setPressed(tiles[j], on);
      }
    }
    if (dom.panelParty) {
      var stBtns = dom.panelParty.querySelectorAll('[data-party-state]');
      for (var k = 0; k < stBtns.length; k++) setPressed(stBtns[k], stBtns[k].dataset.partyState === s.state);
      var mapBtns = dom.panelParty.querySelectorAll('[data-party-map]');
      for (var m = 0; m < mapBtns.length; m++) setPressed(mapBtns[m], mapBtns[m].dataset.partyMap === s.map);
    }
    setText(dom.partyKicker, 'Party ' + pad2(idx + 1) + ' / ' + pad2(heroes.length) + ' · ' + hero.cls);
    setText(dom.partyName, hero.name);
    setText(dom.partySpecState, PARTY_LABEL[s.state]);
    setText(dom.partySpecDuration, s.duration.toFixed(2) + ' s');
    setText(dom.partySpecMap, PARTY_MAP_LABEL[s.map] || s.map);
    setText(dom.partyChip, PARTY_LABEL[s.state] + ' · ' + (PARTY_MAP_LABEL[s.map] || s.map));
    setText(dom.roPartyHero, hero.name);
    setText(dom.roPartyState, PARTY_LABEL[s.state]);
    if (dom.partyCanvas) {
      dom.partyCanvas.setAttribute('aria-label',
        hero.name + ' ' + PARTY_LABEL[s.state].toLowerCase() + ' choreography on the ' +
        (PARTY_MAP_LABEL[s.map] || s.map) + ' map');
    }
    updatePartyTimeline();
    updateTransport('party');
  }

  function updatePartyTimeline() {
    var s = S.party;
    var elapsed = s.p * s.duration;
    setText(dom.partyTime, elapsed.toFixed(2) + ' / ' + s.duration.toFixed(2) + ' s');
    setText(dom.roPartyTime, elapsed.toFixed(2) + ' s');
    if (dom.partyScrub) {
      dom.partyScrub.value = String(Math.round(s.p * 1000));
      setRange(dom.partyScrub, s.p);
      setAttr(dom.partyScrub, 'aria-valuetext',
        Math.round(s.p * 100) + ' percent, ' + elapsed.toFixed(2) + ' of ' + s.duration.toFixed(2) + ' seconds');
    }
  }

  function drawParty() {
    if (!dom.partyCanvas) return;
    var ctx = dom.partyCanvas.getContext('2d');
    if (!ctx) return;
    var s = S.party;
    begin(ctx);
    var g = { map: s.map, flags: {}, items: {}, won: {}, stage: 'accepted' };
    var drawX = s.map === 'island' ? 31 : 11;
    var drawY = s.map === 'island' ? 42 : 10;
    var drew = false;
    if (window.IslandArt && isFn(window.IslandArt.draw)) {
      try {
        window.IslandArt.draw(ctx, g, drawX, drawY, 'down', 0, s.t, { hideLeader: true });
        drew = true;
      } catch (err) { drew = false; }
    }
    if (!drew) fallbackScene(ctx, PARTY_MAP_LABEL[s.map] || s.map);
    var elapsed = s.p * s.duration;
    var heroDrew = false;
    if (window.PartyFX && isFn(window.PartyFX.draw)) {
      try {
        window.PartyFX.draw(ctx, s.hero, 128, 162, s.state, elapsed);
        heroDrew = true;
      } catch (err2) { heroDrew = false; }
    }
    if (!heroDrew) paintHeroFallback(ctx, s.hero, 128, 162, s.state);
  }

  function selectPartyHero(id) {
    var h = heroById(id);
    var s = S.party;
    if (s.hero === h.id) return;
    s.hero = h.id;
    s.p = 0;
    s.playing = activeTab() === 'party' && !api.reduced();
    s.dirty = true;
    updatePartyUI();
    if (activeTab() === 'party') { drawParty(); s.dirty = false; }
    announce(h.name + ' selected.');
  }

  function selectPartyState(name) {
    if (PARTY_STATES.indexOf(name) < 0) return;
    var s = S.party;
    s.state = name;
    s.duration = PARTY_DURATION[name];
    s.p = 0;
    s.playing = activeTab() === 'party' && !api.reduced();
    s.dirty = true;
    updatePartyUI();
    if (activeTab() === 'party') { drawParty(); s.dirty = false; }
    announce('Party ' + PARTY_LABEL[name].toLowerCase() + ' selected.');
  }

  function selectPartyMap(map) {
    if (!PARTY_MAP_LABEL[map]) return;
    var s = S.party;
    s.map = map;
    s.p = 0;
    s.playing = activeTab() === 'party' && !api.reduced();
    s.dirty = true;
    updatePartyUI();
    if (activeTab() === 'party') { drawParty(); s.dirty = false; }
    announce((PARTY_MAP_LABEL[map] || map) + ' backdrop selected.');
  }

  /* ------------------------------------------------------------------ *
   * Combat Effects
   * ------------------------------------------------------------------ */
  function buildCombatGrid() {
    if (!dom.combatGrid) return;
    dom.combatGrid.innerHTML = '';
    var ids = enemyIds();
    ids.forEach(function (id) {
      var e = enemyFor(id) || { id: id, name: id };
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sprite-tile';
      btn.dataset.enemy = id;
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', e.name);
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
      dom.combatGrid.appendChild(btn);
      paintEnemyThumb(cv, id);
      var sz = e._size || { w: 48, h: 48 };
      btn.setAttribute('aria-label', e.name + (e.boss ? ', boss' : '') + ', ' + sz.w + ' by ' + sz.h + ' pixels');
    });
    setText($('combat-count'), String(ids.length));
  }

  function paintEnemyThumb(cv, id) {
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 64, 64);
    ctx.imageSmoothingEnabled = false;
    var frame = safeFrame(id, 'idle', 0.3, 1, 1);
    if (frame) {
      fitFrameThumb(ctx, frame, 64);
      return;
    }
    if (window.FoeArt && isFn(window.FoeArt.draw)) {
      ctx.save();
      try { window.FoeArt.draw(ctx, id, 32, 59, 'idle', 0.3); } catch (err) { /* ignore */ }
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#43c7bd';
    ctx.fillRect(22, 22, 20, 20);
  }

  function buildKillGrid() {
    if (!dom.killGrid) return;
    dom.killGrid.innerHTML = '';
    KILLS.forEach(function (k) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-btn';
      btn.dataset.kill = k.id;
      btn.textContent = k.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.title = k.label + ' killing blow';
      dom.killGrid.appendChild(btn);
    });
  }

  function updateCombatUI() {
    var s = S.combat;
    var e = enemyFor(s.enemy) || { id: s.enemy, name: s.enemy };
    var ids = enemyIds();
    var idx = ids.indexOf(s.enemy);
    if (dom.combatGrid) {
      var tiles = dom.combatGrid.querySelectorAll('[data-enemy]');
      for (var i = 0; i < tiles.length; i++) {
        var on = tiles[i].dataset.enemy === s.enemy;
        tiles[i].classList.toggle('is-active', on);
        setPressed(tiles[i], on);
      }
    }
    if (dom.killGrid) {
      var kb = dom.killGrid.querySelectorAll('[data-kill]');
      for (var j = 0; j < kb.length; j++) setPressed(kb[j], kb[j].dataset.kill === s.kind);
    }
    var killLabel = KILL_LABEL[s.kind] || s.kind;
    var fxLabel = effectLabel(s.effect);
    setText(dom.combatKicker, 'Specimen ' + pad2(Math.max(0, idx) + 1) + ' / ' + pad2(ids.length) + ' · Combat');
    setText(dom.combatName, e.name);
    setText(dom.combatSpecBlow, killLabel);
    setText(dom.combatSpecEffect, fxLabel);
    setText(dom.combatSpecDuration, s.duration.toFixed(2) + ' s');
    setText(dom.combatChip, killLabel + ' · ' + fxLabel);
    setText(dom.roCombatEnemy, e.name);
    setText(dom.roCombatBlow, killLabel);
    setText(dom.roCombatEffect, fxLabel);
    setText(dom.roCombatDuration, s.duration.toFixed(2) + ' s');
    setText(dom.combatResolvedNote, killLabel + ' blow');
    setText(dom.combatDesc,
      e.name + ' falls to a ' + killLabel.toLowerCase() + ' blow with a ' + fxLabel.toLowerCase() +
      ' effect. Full sequence lasts ' + s.duration.toFixed(2) + ' s.');
    if (dom.combatCanvas) {
      dom.combatCanvas.setAttribute('aria-label',
        e.name + ' killing blow preview, ' + killLabel + ', ' + fxLabel +
        ' effect, duration ' + s.duration.toFixed(2) + ' seconds');
    }
    updateCombatTimeline();
    updateTransport('combat');
  }

  function updateCombatTimeline() {
    var s = S.combat;
    var elapsed = s.p * s.duration;
    setText(dom.combatTime, elapsed.toFixed(2) + ' / ' + s.duration.toFixed(2) + ' s');
    if (dom.combatScrub) {
      dom.combatScrub.value = String(Math.round(s.p * 1000));
      setRange(dom.combatScrub, s.p);
      setAttr(dom.combatScrub, 'aria-valuetext',
        Math.round(s.p * 100) + ' percent, ' + elapsed.toFixed(2) + ' of ' + s.duration.toFixed(2) + ' seconds');
    }
  }

  function drawCombat() {
    if (!dom.combatCanvas) return;
    var ctx = dom.combatCanvas.getContext('2d');
    if (!ctx) return;
    var s = S.combat;
    var e = enemyFor(s.enemy) || { id: s.enemy };
    var map = ENEMY_BACKDROP[s.enemy] || (e.boss ? 'f5' : 'wild');
    begin(ctx);
    if (window.BattleScene && isFn(window.BattleScene.draw)) {
      try { window.BattleScene.draw(ctx, map, s.t + 0.35); }
      catch (err) { fallbackScene(ctx, e.name || s.enemy); }
    } else {
      fallbackScene(ctx, e.name || s.enemy);
    }
    var SR = window.SpriteRig;
    var drew = false;
    if (SR && isFn(SR.draw)) {
      try {
        SR.draw(ctx, s.enemy, FX, FY, 'idle', s.t, 1, 1, clamp(s.p, 0, 1), s.effect);
        drew = true;
      } catch (err2) { drew = false; }
    }
    if (!drew) paintEnemyFallback(ctx, s.enemy, FX, FY, s.p);
  }

  function selectCombatEnemy(id) {
    if (!enemyFor(id)) return;
    var s = S.combat;
    if (s.enemy === id) return;
    s.enemy = id;
    var r = resolveKill(s.enemy, s.kind);
    s.effect = r.effect;
    s.duration = r.duration;
    s.p = 0;
    s.playing = activeTab() === 'combat' && !api.reduced();
    s.dirty = true;
    updateCombatUI();
    if (activeTab() === 'combat') { drawCombat(); s.dirty = false; }
    announce((enemyFor(id).name || id) + ' selected.');
  }

  function selectKill(kind) {
    var ok = false;
    for (var i = 0; i < KILLS.length; i++) if (KILLS[i].id === kind) ok = true;
    if (!ok) return;
    var s = S.combat;
    s.kind = kind;
    var r = resolveKill(s.enemy, kind);
    s.effect = r.effect;
    s.duration = r.duration;
    s.p = 0;
    s.playing = activeTab() === 'combat' && !api.reduced();
    s.dirty = true;
    updateCombatUI();
    if (activeTab() === 'combat') { drawCombat(); s.dirty = false; }
    announce((KILL_LABEL[kind] || kind) + ' killing blow: ' + effectLabel(s.effect) + ', ' + s.duration.toFixed(2) + ' seconds.');
  }

  /* ------------------------------------------------------------------ *
   * Cutscenes
   * ------------------------------------------------------------------ */
  function buildCutsceneList() {
    if (!dom.cutsceneList) return;
    dom.cutsceneList.innerHTML = '';
    CUTS.forEach(function (c, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cut-card cutscene-card';
      btn.dataset.cutscene = c.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.setAttribute('aria-label', c.label + ' cutscene. ' + c.desc);
      var no = document.createElement('span');
      no.className = 'cut-no';
      no.textContent = pad2(i + 1);
      var glyph = document.createElement('span');
      glyph.className = 'cut-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      var copy = document.createElement('span');
      copy.className = 'cut-copy';
      var strong = document.createElement('strong');
      strong.textContent = c.label;
      var small = document.createElement('small');
      small.textContent = cutsceneDuration(c.id).toFixed(2) + ' s · 256×240';
      copy.appendChild(strong);
      copy.appendChild(small);
      btn.appendChild(no);
      btn.appendChild(glyph);
      btn.appendChild(copy);
      dom.cutsceneList.appendChild(btn);
    });
  }

  function selectCutscene(id) {
    if (!CUT_META[id]) return;
    var s = S.cutscene;
    if (s.id === id && S.loaded) {
      // Allow reselect to restart via card click? Keep idempotent if same.
      if (activeTab() === 'cutscenes') {
        s.p = 0;
        s.playing = !api.reduced();
        s.dirty = true;
        updateCutsceneUI();
        drawCutscene();
        s.dirty = false;
      }
      return;
    }
    s.id = id;
    s.duration = cutsceneDuration(id);
    s.p = 0;
    s.playing = activeTab() === 'cutscenes' && !api.reduced();
    s.dirty = true;
    updateCutsceneUI();
    if (activeTab() === 'cutscenes') { drawCutscene(); s.dirty = false; }
    announce((CUT_META[id].label || id) + ' cutscene selected.');
  }

  function updateCutsceneUI() {
    var s = S.cutscene;
    var info = CUT_META[s.id] || CUTS[0];
    var idx = 0;
    for (var i = 0; i < CUTS.length; i++) if (CUTS[i].id === info.id) idx = i;
    if (dom.cutsceneList) {
      var cards = dom.cutsceneList.querySelectorAll('.cutscene-card');
      for (var j = 0; j < cards.length; j++) {
        var on = cards[j].dataset.cutscene === info.id;
        cards[j].classList.toggle('is-active', on);
        setAttr(cards[j], 'aria-checked', on ? 'true' : 'false');
        cards[j].tabIndex = on ? 0 : -1;
      }
    }
    setText(dom.cutsceneKicker, 'Cut ' + pad2(idx + 1) + ' / ' + pad2(CUTS.length) + ' · Cutscene');
    setText(dom.cutsceneName, info.label);
    setText(dom.cutsceneSpecId, info.label);
    setText(dom.cutsceneSpecDuration, s.duration.toFixed(2) + ' s');
    setText(dom.cutsceneSpecFrame, '256×240');
    setText(dom.cutsceneChip, info.label + ' · 256×240');
    setText(dom.roCutsceneId, pad2(idx + 1) + ' / ' + pad2(CUTS.length));
    setText(dom.roCutsceneName, info.label);
    setText(dom.cutsceneDesc, info.desc);
    if (dom.cutsceneCanvas) {
      dom.cutsceneCanvas.setAttribute('aria-label', info.label + ' full-frame cutscene, 256 by 240');
    }
    updateCutsceneTimeline();
    updateTransport('cutscene');
  }

  function updateCutsceneTimeline() {
    var s = S.cutscene;
    var elapsed = s.p * s.duration;
    setText(dom.cutsceneTime, elapsed.toFixed(2) + ' / ' + s.duration.toFixed(2) + ' s');
    setText(dom.roCutsceneTime, elapsed.toFixed(2) + ' s');
    if (dom.cutsceneScrub) {
      dom.cutsceneScrub.value = String(Math.round(s.p * 1000));
      setRange(dom.cutsceneScrub, s.p);
      setAttr(dom.cutsceneScrub, 'aria-valuetext',
        Math.round(s.p * 100) + ' percent, ' + elapsed.toFixed(2) + ' of ' + s.duration.toFixed(2) + ' seconds');
    }
  }

  function drawCutscene() {
    if (!dom.cutsceneCanvas) return;
    var ctx = dom.cutsceneCanvas.getContext('2d');
    if (!ctx) return;
    var s = S.cutscene;
    var info = CUT_META[s.id] || CUTS[0];
    begin(ctx);
    ctx.fillStyle = '#050912';
    ctx.fillRect(0, 0, W, H);
    if (window.Cutscenes && isFn(window.Cutscenes.draw)) {
      try {
        window.Cutscenes.draw(ctx, s.id, s.p * s.duration, null);
        return;
      } catch (err) { /* fall through */ }
    }
    fallbackScene(ctx, info.label);
  }

  /* ------------------------------------------------------------------ *
   * Transport (play / scrub / speed / replay)
   * ------------------------------------------------------------------ */
  function updateTransport(which) {
    var s = S[which];
    if (!s) return;
    var d = which === 'party' ? dom.party : (which === 'combat' ? dom.combat : dom.cutscene);
    if (!d) return;
    setText(d.label, s.playing ? 'Pause' : 'Play');
    var icon = s.playing ? ICON_PAUSE : ICON_PLAY;
    if (d.icon && d.icon.innerHTML !== icon) d.icon.innerHTML = icon;
    setAttr(d.play, 'aria-label', s.playing ? 'Pause ' + d.name : 'Play ' + d.name);
  }

  function updateSpeedUI(which) {
    var panel = which === 'party' ? dom.panelParty : (which === 'combat' ? dom.panelCombat : dom.panelCutscenes);
    if (!panel) return;
    var s = S[which];
    var btns = panel.querySelectorAll('[data-speed]');
    for (var i = 0; i < btns.length; i++) {
      setPressed(btns[i], Number(btns[i].dataset.speed) === s.speed);
    }
  }

  function playPause(which) {
    var s = S[which];
    if (!s || !S.loaded) return;
    if (s.playing) {
      s.playing = false;
      announce('Playback paused.');
    } else {
      if (s.p >= 0.999) s.p = 0;
      s.playing = true;
      announce('Playing.');
    }
    s.dirty = true;
    updateTransport(which);
    if (activeTab() === (which === 'cutscene' ? 'cutscenes' : which)) drawActive(which);
  }

  function replay(which) {
    var s = S[which];
    if (!s || !S.loaded) return;
    s.p = 0;
    s.playing = true;
    s.dirty = true;
    updateTransport(which);
    updateTimeline(which);
    if (activeTab() === (which === 'cutscene' ? 'cutscenes' : which)) drawActive(which);
    announce('Replaying from start.');
  }

  function scrub(which, p) {
    var s = S[which];
    if (!s || !S.loaded) return;
    s.p = clamp(p, 0, 1);
    s.playing = false;
    s.dirty = true;
    updateTransport(which);
    updateTimeline(which);
    if (activeTab() === (which === 'cutscene' ? 'cutscenes' : which)) {
      drawActive(which);
      s.dirty = false;
    }
  }

  function setSpeed(which, value) {
    if (value !== 0.5 && value !== 1 && value !== 2) return;
    var s = S[which];
    if (!s) return;
    s.speed = value;
    updateSpeedUI(which);
    s.dirty = true;
    announce(value === 0.5 ? 'Half speed.' : (value === 2 ? 'Double speed.' : 'Normal speed.'));
  }

  function updateTimeline(which) {
    if (which === 'party') updatePartyTimeline();
    else if (which === 'combat') updateCombatTimeline();
    else updateCutsceneTimeline();
  }

  function drawActive(which) {
    if (which === 'party') drawParty();
    else if (which === 'combat') drawCombat();
    else drawCutscene();
  }

  /* ------------------------------------------------------------------ *
   * Frame loop + tab activation
   * ------------------------------------------------------------------ */
  function advance(which, dt, reduced) {
    var s = S[which];
    if (!s) return;
    var tab = which === 'cutscene' ? 'cutscenes' : which;
    if (activeTab() !== tab) return;
    if (which !== 'cutscene' && !reduced) s.t += dt * s.speed;
    if (s.playing) {
      s.p = clamp(s.p + dt * s.speed / Math.max(0.05, s.duration), 0, 1);
      if (s.p >= 1) {
        s.p = 1;
        s.playing = false;
        updateTransport(which);
        announce('Sequence complete.');
      }
      updateTimeline(which);
      s.dirty = true;
    }
    if (s.dirty || (!reduced && which !== 'cutscene')) {
      drawActive(which);
      s.dirty = false;
    }
  }

  function tick(dt, reduced) {
    if (!api || !S.loaded) return;
    var tab = activeTab();
    if (tab === 'party') advance('party', dt, reduced);
    else if (tab === 'combat') advance('combat', dt, reduced);
    else if (tab === 'cutscenes') advance('cutscene', dt, reduced);
  }

  function setActive(tab, prev, reduced) {
    if (!api) return;
    var prevWhich = whichForTab(prev);
    var nextWhich = whichForTab(tab);
    if (prevWhich && prevWhich !== nextWhich) {
      var ps = S[prevWhich];
      if (ps.playing) {
        ps.playing = false;
        updateTransport(prevWhich);
      }
    }
    if (!nextWhich || !S.loaded) return;
    var s = S[nextWhich];
    if (!s.visited) {
      s.visited = true;
      if (!reduced) {
        s.p = 0;
        s.playing = true;
      }
    } else if (s.playing && s.p >= 0.999) {
      s.p = 0;
    }
    updateTransport(nextWhich);
    updateTimeline(nextWhich);
    s.dirty = true;
    drawActive(nextWhich);
    s.dirty = false;
  }

  /* ------------------------------------------------------------------ *
   * Boot + events
   * ------------------------------------------------------------------ */
  function init(galleryApi) {
    api = galleryApi;
    dom.panelParty = $('panel-party');
    dom.panelCombat = $('panel-combat');
    dom.panelCutscenes = $('panel-cutscenes');
    dom.partyGrid = $('party-grid');
    dom.partyKicker = $('party-kicker');
    dom.partyName = $('party-name');
    dom.partySpecState = $('party-spec-state');
    dom.partySpecDuration = $('party-spec-duration');
    dom.partySpecMap = $('party-spec-map');
    dom.partyChip = $('party-chip');
    dom.partyCanvas = $('party-canvas');
    dom.roPartyHero = $('ro-party-hero');
    dom.roPartyState = $('ro-party-state');
    dom.roPartyTime = $('ro-party-time');
    dom.partyTime = $('party-time');
    dom.partyScrub = $('party-scrub');
    dom.partyPlay = $('party-play');
    dom.partyPlayIcon = $('party-play-icon');
    dom.partyPlayLabel = $('party-play-label');
    dom.partyReplay = $('party-replay');
    dom.party = { play: dom.partyPlay, icon: dom.partyPlayIcon, label: dom.partyPlayLabel, name: 'party sequence' };

    dom.combatGrid = $('combat-enemy-grid');
    dom.killGrid = $('combat-kill-grid');
    dom.combatKicker = $('combat-kicker');
    dom.combatName = $('combat-name');
    dom.combatSpecBlow = $('combat-spec-blow');
    dom.combatSpecEffect = $('combat-spec-effect');
    dom.combatSpecDuration = $('combat-spec-duration');
    dom.combatChip = $('combat-chip');
    dom.combatCanvas = $('combat-canvas');
    dom.roCombatEnemy = $('ro-combat-enemy');
    dom.roCombatBlow = $('ro-combat-blow');
    dom.roCombatEffect = $('ro-combat-effect');
    dom.roCombatDuration = $('ro-combat-duration');
    dom.combatResolvedNote = $('combat-resolved-note');
    dom.combatDesc = $('combat-desc');
    dom.combatTime = $('combat-time');
    dom.combatScrub = $('combat-scrub');
    dom.combatPlay = $('combat-play');
    dom.combatPlayIcon = $('combat-play-icon');
    dom.combatPlayLabel = $('combat-play-label');
    dom.combatReplay = $('combat-replay');
    dom.combat = { play: dom.combatPlay, icon: dom.combatPlayIcon, label: dom.combatPlayLabel, name: 'combat effect' };

    dom.cutsceneList = $('cutscene-list');
    dom.cutsceneKicker = $('cutscene-kicker');
    dom.cutsceneName = $('cutscene-name');
    dom.cutsceneSpecId = $('cutscene-spec-id');
    dom.cutsceneSpecDuration = $('cutscene-spec-duration');
    dom.cutsceneSpecFrame = $('cutscene-spec-frame');
    dom.cutsceneChip = $('cutscene-chip');
    dom.cutsceneCanvas = $('cutscene-canvas');
    dom.roCutsceneId = $('ro-cutscene-id');
    dom.roCutsceneName = $('ro-cutscene-name');
    dom.roCutsceneTime = $('ro-cutscene-time');
    dom.cutsceneDesc = $('cutscene-desc');
    dom.cutsceneTime = $('cutscene-time');
    dom.cutsceneScrub = $('cutscene-scrub');
    dom.cutscenePlay = $('cutscene-play');
    dom.cutscenePlayIcon = $('cutscene-play-icon');
    dom.cutscenePlayLabel = $('cutscene-play-label');
    dom.cutsceneReplay = $('cutscene-replay');
    dom.cutscene = { play: dom.cutscenePlay, icon: dom.cutscenePlayIcon, label: dom.cutscenePlayLabel, name: 'cutscene' };

    if (dom.partyPlayIcon) dom.partyPlayIcon.innerHTML = ICON_PLAY;
    if (dom.combatPlayIcon) dom.combatPlayIcon.innerHTML = ICON_PLAY;
    if (dom.cutscenePlayIcon) dom.cutscenePlayIcon.innerHTML = ICON_PLAY;

    bindEvents();
  }

  function panelTarget(panel, selector, e) {
    var t = e.target;
    if (!t || !t.closest || !panel || !panel.contains(t)) return null;
    return t.closest(selector);
  }

  function bindEvents() {
    if (dom.panelParty) {
      dom.panelParty.addEventListener('click', function (e) {
        var hero = panelTarget(dom.panelParty, '[data-hero]', e);
        if (hero) { selectPartyHero(hero.dataset.hero); return; }
        var stateBtn = panelTarget(dom.panelParty, '[data-party-state]', e);
        if (stateBtn) { selectPartyState(stateBtn.dataset.partyState); return; }
        var mapBtn = panelTarget(dom.panelParty, '[data-party-map]', e);
        if (mapBtn) { selectPartyMap(mapBtn.dataset.partyMap); return; }
        var speed = panelTarget(dom.panelParty, '[data-speed]', e);
        if (speed) { setSpeed('party', Number(speed.dataset.speed)); return; }
        if (panelTarget(dom.panelParty, '#party-play', e)) { playPause('party'); return; }
        if (panelTarget(dom.panelParty, '#party-replay', e)) replay('party');
      });
    }
    if (dom.partyScrub) {
      dom.partyScrub.addEventListener('input', function () {
        scrub('party', (Number(dom.partyScrub.value) || 0) / 1000);
      });
    }

    if (dom.panelCombat) {
      dom.panelCombat.addEventListener('click', function (e) {
        var enemy = panelTarget(dom.panelCombat, '[data-enemy]', e);
        if (enemy) { selectCombatEnemy(enemy.dataset.enemy); return; }
        var kill = panelTarget(dom.panelCombat, '[data-kill]', e);
        if (kill) { selectKill(kill.dataset.kill); return; }
        var speed = panelTarget(dom.panelCombat, '[data-speed]', e);
        if (speed) { setSpeed('combat', Number(speed.dataset.speed)); return; }
        if (panelTarget(dom.panelCombat, '#combat-play', e)) { playPause('combat'); return; }
        if (panelTarget(dom.panelCombat, '#combat-replay', e)) replay('combat');
      });
    }
    if (dom.combatScrub) {
      dom.combatScrub.addEventListener('input', function () {
        scrub('combat', (Number(dom.combatScrub.value) || 0) / 1000);
      });
    }

    if (dom.panelCutscenes) {
      dom.panelCutscenes.addEventListener('click', function (e) {
        var card = panelTarget(dom.panelCutscenes, '[data-cutscene]', e);
        if (card) { selectCutscene(card.dataset.cutscene); return; }
        var speed = panelTarget(dom.panelCutscenes, '[data-speed]', e);
        if (speed) { setSpeed('cutscene', Number(speed.dataset.speed)); return; }
        if (panelTarget(dom.panelCutscenes, '#cutscene-play', e)) { playPause('cutscene'); return; }
        if (panelTarget(dom.panelCutscenes, '#cutscene-replay', e)) replay('cutscene');
      });
      dom.panelCutscenes.addEventListener('keydown', function (e) {
        var card = e.target && e.target.closest ? e.target.closest('.cutscene-card') : null;
        if (!card) return;
        var key = e.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown' &&
            key !== 'Home' && key !== 'End') return;
        var idx = 0;
        for (var i = 0; i < CUTS.length; i++) if (CUTS[i].id === card.dataset.cutscene) idx = i;
        var next = idx;
        if (key === 'ArrowLeft' || key === 'ArrowUp') next = (idx + CUTS.length - 1) % CUTS.length;
        else if (key === 'ArrowRight' || key === 'ArrowDown') next = (idx + 1) % CUTS.length;
        else if (key === 'Home') next = 0;
        else next = CUTS.length - 1;
        e.preventDefault();
        selectCutscene(CUTS[next].id);
        var target = dom.cutsceneList && dom.cutsceneList.children[next];
        if (target && isFn(target.focus)) target.focus();
      });
    }
    if (dom.cutsceneScrub) {
      dom.cutsceneScrub.addEventListener('input', function () {
        scrub('cutscene', (Number(dom.cutsceneScrub.value) || 0) / 1000);
      });
    }
  }

  function reset() {
    S.loaded = false;
    ['party', 'combat', 'cutscene'].forEach(function (which) {
      var s = S[which];
      s.p = 0;
      s.playing = false;
      s.speed = 1;
      s.dirty = true;
      s.visited = false;
    });
    S.party.t = 0;
    S.combat.t = 0;
    if (dom.partyGrid) dom.partyGrid.innerHTML = '';
    if (dom.combatGrid) dom.combatGrid.innerHTML = '';
    if (dom.killGrid) dom.killGrid.innerHTML = '';
    if (dom.cutsceneList) dom.cutsceneList.innerHTML = '';
  }

  function load() {
    buildHeroes();
    buildPartyGrid();
    buildCombatGrid();
    buildKillGrid();
    buildCutsceneList();

    S.party.hero = (heroes[0] && heroes[0].id) || 'aldric';
    S.party.state = 'idle';
    S.party.map = 'shrine';
    S.party.duration = PARTY_DURATION.idle;
    S.party.p = 0;
    S.party.playing = false;
    S.party.speed = 1;
    S.party.t = 0;
    S.party.visited = false;

    var ids = enemyIds();
    var initialEnemy = ids.indexOf('warden') >= 0 ? 'warden' : (ids[0] || 'slime');
    S.combat.enemy = initialEnemy;
    S.combat.kind = 'default';
    var r = resolveKill(initialEnemy, 'default');
    S.combat.effect = r.effect;
    S.combat.duration = r.duration;
    S.combat.p = 0;
    S.combat.playing = false;
    S.combat.speed = 1;
    S.combat.t = 0;
    S.combat.visited = false;

    S.cutscene.id = CUTS[0].id;
    S.cutscene.duration = cutsceneDuration(CUTS[0].id);
    S.cutscene.p = 0;
    S.cutscene.playing = false;
    S.cutscene.speed = 1;
    S.cutscene.visited = false;

    S.loaded = true;
    updatePartyUI();
    updateCombatUI();
    updateCutsceneUI();
    updateSpeedUI('party');
    updateSpeedUI('combat');
    updateSpeedUI('cutscene');
    if (activeTab() === 'party') drawParty();
    else if (activeTab() === 'combat') drawCombat();
    else if (activeTab() === 'cutscenes') drawCutscene();
  }

  window.GalleryStudio = {
    init: init,
    reset: reset,
    load: load,
    tick: tick,
    setActive: setActive
  };
})();
