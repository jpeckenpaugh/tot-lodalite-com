#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — browser recovery / persistence integration checks.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/recovery.cjs http://127.0.0.1:8764/
 *
 * Uses an isolated Chromium context per scenario (no shared profile, no real
 * saves, no repo writes). Read-only state getters are injected in memory into
 * campaign.js and fight.js so real keyboard controls, real game rendering,
 * real saves and real battle logic are exercised without modifying files.
 * Virtual animation frames make movement, dialogue and battles deterministic;
 * no wall-clock sleeps are used.
 */

const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const BASE_URL = normalizeBase(process.argv[2] || 'http://127.0.0.1:8764/');
const SAVE_KEY = 'tot-island-v1:driftwood';
const LEGACY_KEY = 'tot-adventure-v1';

const DIRS = {
  up: { dx: 0, dy: -1, key: 'ArrowUp' },
  down: { dx: 0, dy: 1, key: 'ArrowDown' },
  left: { dx: -1, dy: 0, key: 'ArrowLeft' },
  right: { dx: 1, dy: 0, key: 'ArrowRight' }
};

const BASE_ITEMS = {
  potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1
};

const HERO_DEFS = [
  { id: 'aldric', name: 'Aldric', cls: 'WARRIOR', hp: 40, mp: 0, str: 9, def: 8, mag: 1, agi: 3 },
  { id: 'mira', name: 'Mira', cls: 'MONK', hp: 30, mp: 20, str: 5, def: 4, mag: 8, agi: 6 },
  { id: 'orin', name: 'Orin', cls: 'MAGE', hp: 20, mp: 30, str: 2, def: 2, mag: 10, agi: 5 },
  { id: 'rowan', name: 'Rowan', cls: 'ARCHER', hp: 28, mp: 0, str: 7, def: 4, mag: 2, agi: 9 }
];

function normalizeBase(raw) {
  let s = String(raw || '');
  if (!s.endsWith('/')) s += '/';
  return s;
}

function makeHeroes(opts) {
  opts = opts || {};
  return HERO_DEFS.map(function (d) {
    const hp = opts.hp === undefined ? d.hp : (typeof opts.hp === 'number' ? Math.min(d.hp, opts.hp) : (opts.hp[d.id] === undefined ? d.hp : opts.hp[d.id]));
    const mp = opts.mp === undefined ? d.mp : (typeof opts.mp === 'number' ? Math.min(d.mp, opts.mp) : (opts.mp[d.id] === undefined ? d.mp : opts.mp[d.id]));
    return {
      id: d.id, name: d.name, cls: d.cls, level: 1,
      hp: hp, maxHp: d.hp, mp: mp, maxMp: d.mp,
      str: d.str, def: d.def, mag: d.mag, agi: d.agi,
      poison: false,
      equip: { weapon: null, armor: null, accessory: null },
      abilities: []
    };
  });
}

function campaignFixture(patch) {
  const base = {
    v: 1,
    campaign: 'driftwood',
    map: 'village', x: 12, y: 24, facing: 'up', stage: 'arrive',
    flags: {}, won: {}, rng: 12345, gold: 0, xp: 0, level: 1,
    items: Object.assign({}, BASE_ITEMS),
    heroes: makeHeroes()
  };
  if (!patch) return base;
  const out = Object.assign({}, base);
  for (const key of Object.keys(patch)) {
    if (key === 'flags' || key === 'won' || key === 'items') {
      out[key] = Object.assign({}, base[key], patch[key] || {});
    } else if (key === 'heroes') {
      out.heroes = JSON.parse(JSON.stringify(patch.heroes));
    } else {
      out[key] = patch[key];
    }
  }
  return out;
}

function legacyFixture(patch) {
  const base = {
    v: 1,
    map: 'wild', x: 20, y: 20, facing: 'left', stage: 'accepted',
    flags: {}, won: {}, rng: 777, gold: 123, xp: 60, level: 3,
    items: Object.assign({}, BASE_ITEMS, { potion: 1, greater: 1, ether: 2, antidote: 1, leaf: 0, offering: 0 }),
    heroes: makeHeroes({ hp: { aldric: 17, mira: 22, orin: 11, rowan: 9 }, mp: { mira: 7, orin: 12 } })
  };
  if (!patch) return base;
  const out = Object.assign({}, base);
  for (const key of Object.keys(patch)) {
    if (key === 'flags' || key === 'won' || key === 'items') {
      out[key] = Object.assign({}, base[key], patch[key] || {});
    } else if (key === 'heroes') {
      out.heroes = JSON.parse(JSON.stringify(patch.heroes));
    } else {
      out[key] = patch[key];
    }
  }
  return out;
}

function sortedMap(obj) {
  const out = {};
  const keys = Object.keys(obj || {}).sort();
  for (const k of keys) out[k] = obj[k];
  return out;
}

function sortedTruthy(obj) {
  const out = {};
  const keys = Object.keys(obj || {}).sort();
  for (const k of keys) if (obj[k]) out[k] = obj[k];
  return out;
}

/* ------------------------------------------------------------------ *
 *  In-memory read-only state bridges (never written to disk)
 * ------------------------------------------------------------------ */
const CAMPAIGN_BRIDGE = [
  '',
  '  /* __RECOVERY_BRIDGE__ read-only state getter (test interception only) */',
  '  Object.defineProperty(window, \'__RECOVERY__\', {',
  '    value: Object.freeze({',
  '      getState: function () {',
  '        var snapG = null;',
  '        try { snapG = g ? JSON.parse(JSON.stringify(g)) : null; } catch (e) { snapG = null; }',
  '        return {',
  '          g: snapG,',
  '          mode: mode,',
  '          move: move ? { fx: move.fx, fy: move.fy, tx: move.tx, ty: move.ty, dir: move.dir, elapsed: move.elapsed, dur: move.dur } : null,',
  '          dialogue: dialogue ? { index: dialogue.index, pages: dialogue.pages.length, chars: dialogue.chars, closable: dialogue.closable } : null,',
  '          titleChoice: titleChoice,',
  '          hasSave: hasSave,',
  '          saveProblem: saveProblem ? { status: saveProblem.status } : null,',
  '          legacyProblem: legacyProblem ? { status: legacyProblem.status } : null,',
  '          choice: choice ? { index: choice.index, title: choice.title, options: choice.options.map(function (o) { return o.label; }) } : null,',
  '          activeFight: activeFight ? { uid: activeFight.uid || null, ids: activeFight.ids.slice() } : null,',
  '          fightArmed: !!fightArmed,',
  '          lastReward: { xp: lastReward.xp || 0, gold: lastReward.gold || 0 },',
  '          townKind: townKind,',
  '          effectBusy: !!effectQueue,',
  '          pendingLegacy: !!pendingLegacy',
  '        };',
  '      }',
  '    }),',
  '    writable: false,',
  '    configurable: false,',
  '    enumerable: false',
  '  });',
  ''
].join('\n');

const FIGHT_BRIDGE = [
  '',
  '  /* __RECOVERY_FIGHT__ read-only state getter (test interception only) */',
  '  Object.defineProperty(window, \'__RECOVERY_FIGHT__\', {',
  '    value: Object.freeze({',
  '      getState: function () {',
  '        var d = fight;',
  '        if (!d) return null;',
  '        var cmds = [];',
  '        if (Array.isArray(d.commands)) {',
  '          for (var ci = 0; ci < d.commands.length; ci++) {',
  '            var c = d.commands[ci];',
  '            cmds.push(c ? { action: c.action || null, target: c.target, skill: c.skill || null, item: c.item || null } : null);',
  '          }',
  '        }',
  '        var res = d.result || (d.battle && d.battle.result) || null;',
  '        var out = {',
  '          phase: d.phase || null,',
  '          stage: d.stage || null,',
  '          active: d.active,',
  '          menuIndex: d.menuIndex,',
  '          reviewSel: d.reviewSel,',
  '          autoMode: !!d.autoMode,',
  '          hint: Array.isArray(d.hint) ? d.hint.slice(0, 2).map(function (x) { return String(x); }) : null,',
  '          round: d.round,',
  '          resultT: d.resultT,',
  '          finished: !!d.finished,',
  '          msg1: d.msg1 ? String(d.msg1) : \'\',',
  '          msg2: d.msg2 ? String(d.msg2) : \'\',',
  '          commands: cmds,',
  '          result: res ? { status: res.status, xp: res.xp || 0, gold: res.gold || 0, drop: res.drop === undefined ? null : res.drop } : null,',
  '          heroes: [],',
  '          enemies: []',
  '        };',
  '        var B = d.battle || {};',
  '        var i;',
  '        if (Array.isArray(B.heroes)) {',
  '          for (i = 0; i < B.heroes.length; i++) {',
  '            var h = B.heroes[i] || {};',
  '            out.heroes.push({ id: h.id || \'\', hp: h.hp, maxHp: h.maxHp, mp: h.mp, maxMp: h.maxMp, alive: !!h.alive, defending: !!h.defending });',
  '          }',
  '        }',
  '        if (Array.isArray(B.enemies)) {',
  '          for (i = 0; i < B.enemies.length; i++) {',
  '            var e = B.enemies[i] || {};',
  '            out.enemies.push({ id: e.id || \'\', hp: e.hp, maxHp: e.maxHp, alive: !!e.alive });',
  '          }',
  '        }',
  '        return out;',
  '      }',
  '    }),',
  '    writable: false,',
  '    configurable: false,',
  '    enumerable: false',
  '  });',
  ''
].join('\n');

function injectCampaignBridge(source) {
  const idx = source.lastIndexOf('})();');
  if (idx < 0) throw new Error('campaign.js closing IIFE not found');
  return source.slice(0, idx) + CAMPAIGN_BRIDGE + '\n' + source.slice(idx);
}

function injectFightBridge(source) {
  const idx = source.lastIndexOf('})(typeof window');
  if (idx < 0) throw new Error('fight.js closing export not found');
  return source.slice(0, idx) + FIGHT_BRIDGE + '\n' + source.slice(idx);
}

/* Installed before page scripts. Game time only advances through clock.tick. */
function virtualClockInit() {
  'use strict';
  const clock = { now: 1000, nextId: 1, queue: new Map() };
  window.requestAnimationFrame = function (cb) {
    const id = clock.nextId++;
    clock.queue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    clock.queue.delete(id);
  };
  try {
    Object.defineProperty(window.performance, 'now', {
      configurable: true,
      value: function () { return clock.now; }
    });
  } catch (e) { /* ignore */ }
  try {
    Date.now = function () { return clock.now; };
  } catch (e) { /* ignore */ }
  window.__RECOVERY_CLOCK__ = {
    tick: function (ms, frames) {
      const step = (typeof ms === 'number' && ms > 0) ? ms : 100;
      const count = (frames === undefined) ? 1 : Math.max(1, frames | 0);
      for (let i = 0; i < count; i++) {
        clock.now += step;
        const pending = Array.from(clock.queue.entries());
        clock.queue.clear();
        for (const entry of pending) {
          try {
            entry[1](clock.now);
          } catch (err) {
            window.__recoveryFrameError = String((err && err.stack) || err);
          }
        }
      }
      return clock.now;
    },
    pending: function () { return clock.queue.size; },
    now: function () { return clock.now; }
  };
}

/* ------------------------------------------------------------------ *
 *  Browser lifecycle + page helpers
 * ------------------------------------------------------------------ */
async function launchBrowser() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  candidates.push(null);
  candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  candidates.push('/usr/bin/google-chrome');
  candidates.push('/usr/bin/chromium');
  candidates.push('/usr/bin/chromium-browser');
  let lastErr = null;
  for (const exe of candidates) {
    try {
      const opts = { headless: true };
      if (exe) opts.executablePath = exe;
      return await chromium.launch(opts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Unable to launch Chromium via playwright-core');
}

async function interceptScript(route, injector) {
  try {
    const resp = await route.fetch();
    const body = await resp.text();
    await route.fulfill({
      status: resp.status(),
      contentType: 'application/javascript; charset=utf-8',
      body: injector(body)
    });
  } catch (err) {
    try { await route.continue(); } catch (e) { /* ignore */ }
  }
}

async function awaitReady(page) {
  await page.waitForFunction(
    () => !!((window.__RECOVERY__ && typeof window.__RECOVERY__.getState === 'function' && window.Book) ||
      window.BookError || document.getElementById('load-error')),
    null,
    { polling: 25, timeout: 20000 }
  );
  const diag = await page.evaluate(async () => {
    try { if (window.BookReady) await window.BookReady; } catch (e) { /* report below */ }
    if (window.__RECOVERY__ && typeof window.__RECOVERY__.getState === 'function' && window.Book) {
      return { ok: true };
    }
    const el = document.getElementById('load-error');
    return {
      ok: false,
      message: (window.BookError && window.BookError.message) ||
        (el && el.textContent) || 'campaign runtime did not become ready'
    };
  });
  if (!diag.ok) throw new Error('Campaign boot failed: ' + diag.message);
  await page.evaluate(() => window.__RECOVERY_CLOCK__.tick(100, 1));
}

async function openIsolatedPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: 1
  });
  await context.addInitScript(virtualClockInit);
  await context.route(/\/field\/campaign\.js(?:[?#]|$)/, async (route) => {
    await interceptScript(route, injectCampaignBridge);
  });
  await context.route(/\/field\/fight\.js(?:[?#]|$)/, async (route) => {
    await interceptScript(route, injectFightBridge);
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(String((err && (err.stack || err.message)) || err));
  });
  await page.goto(BASE_URL, { waitUntil: 'load', timeout: 30000 });
  await awaitReady(page);
  return { context, page, pageErrors };
}

function pageApi(page, pageErrors) {
  const api = {
    page: page,
    pageErrors: pageErrors,
    async state() {
      return await page.evaluate(() => {
        const b = window.__RECOVERY__;
        if (!b || typeof b.getState !== 'function') throw new Error('campaign state bridge unavailable');
        return b.getState();
      });
    },
    async fightState() {
      return await page.evaluate(() => {
        const b = window.__RECOVERY_FIGHT__;
        if (!b || typeof b.getState !== 'function') return null;
        return b.getState();
      });
    },
    async tick(ms, frames) {
      const err = await page.evaluate(([m, f]) => {
        const clock = window.__RECOVERY_CLOCK__;
        if (!clock) return 'virtual frame clock missing';
        clock.tick(m === undefined ? 100 : m, f === undefined ? 1 : f);
        const e = window.__recoveryFrameError || null;
        window.__recoveryFrameError = null;
        return e;
      }, [ms === undefined ? 100 : ms, frames === undefined ? 1 : frames]);
      if (err) throw new Error('animation frame error: ' + err);
    },
    async press(key) {
      await page.keyboard.press(key);
    },
    async keyDown(key) {
      await page.keyboard.down(key);
    },
    async keyUp(key) {
      await page.keyboard.up(key);
    },
    async tap(key, ms, frames) {
      await page.keyboard.press(key);
      await api.tick(ms === undefined ? 50 : ms, frames === undefined ? 1 : frames);
    },
    async reload() {
      await page.reload({ waitUntil: 'load', timeout: 30000 });
      await awaitReady(page);
    },
    async seed(entries) {
      await page.evaluate((data) => {
        const realSet = Storage.prototype.setItem;
        localStorage.clear();
        for (const key of Object.keys(data)) {
          const val = data[key];
          if (val === null || val === undefined) continue;
          realSet.call(localStorage, key, typeof val === 'string' ? val : JSON.stringify(val));
        }
        /* The current page may still be in an active game; block its unload
           autosave from overwriting the freshly seeded fixture during reload.
           This patch lives only in the old document being unloaded. */
        try {
          Storage.prototype.setItem = function () {};
        } catch (e) { /* ignore */ }
      }, entries);
      await api.reload();
    },
    async storage(key) {
      return await page.evaluate((k) => {
        try { return localStorage.getItem(k); } catch (e) { return null; }
      }, key);
    },
    async campaignSave() {
      const raw = await api.storage(SAVE_KEY);
      if (!raw) return null;
      try { return JSON.parse(raw); } catch (e) { return { __invalidJson: raw }; }
    },
    async dismissDialogue(label) {
      let guard = 0;
      let cutGuard = 0;
      while (true) {
        const s = await api.state();
        if (s.mode === 'cutscene') {
          cutGuard++;
          if (cutGuard > 60) throw new Error((label || 'dialogue') + ': cutscene did not finish');
          await api.tick(500, 10);
          continue;
        }
        if (s.mode !== 'dialogue') return s;
        guard++;
        if (guard > 800) throw new Error((label || 'dialogue') + ': dialogue did not close');
        await api.press('e');
        await api.tick(20, 1);
      }
    },
    async continueFromTitle(label) {
      let s = await api.state();
      if (s.mode !== 'title') throw new Error((label || 'continue') + ': expected title, got ' + s.mode);
      if (!s.hasSave) throw new Error((label || 'continue') + ': expected a usable save on title');
      if (s.titleChoice !== 0) {
        await api.press('ArrowUp');
        await api.tick(25, 1);
        s = await api.state();
      }
      if (s.titleChoice !== 0) throw new Error((label || 'continue') + ': Continue option not selected');
      await api.press('Enter');
      await api.tick(50, 1);
      s = await api.state();
      if (s.mode === 'confirm') throw new Error((label || 'continue') + ': opened overwrite confirmation instead of Continue');
      if (s.mode === 'dialogue' || s.mode === 'cutscene') s = await api.dismissDialogue(label);
      if (s.mode !== 'field') throw new Error((label || 'continue') + ': expected field after Continue, got ' + s.mode);
      return s;
    }
  };
  return api;
}

async function moveOne(api, dir, tx, ty, label) {
  const d = DIRS[dir];
  if (!d) throw new Error(label + ': bad direction ' + dir);
  const before = await api.state();
  if (before.mode !== 'field') throw new Error(label + ': expected field before move, got ' + before.mode);
  if (before.g.x === tx && before.g.y === ty) return before;
  if (before.g.x + d.dx !== tx || before.g.y + d.dy !== ty) {
    throw new Error(label + ': target (' + tx + ',' + ty + ') is not one step ' + dir + ' from (' + before.g.x + ',' + before.g.y + ')');
  }
  await api.press(d.key);
  await api.tick(100, 2);
  let s = await api.state();
  for (let i = 0; i < 4 && s.mode === 'field' && s.move; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  if (s.mode !== 'field') throw new Error(label + ': mode became ' + s.mode + ' moving to (' + tx + ',' + ty + ')');
  if (s.move) throw new Error(label + ': still moving after ticks');
  if (s.g.x !== tx || s.g.y !== ty) {
    throw new Error(label + ': landed at (' + s.g.x + ',' + s.g.y + ') expected (' + tx + ',' + ty + ')');
  }
  return s;
}

async function bridgeRenderFacts(api) {
  return await api.page.evaluate(() => {
    const st = window.__RECOVERY__.getState();
    const g = st.g;
    if (!g) throw new Error('no game state');
    const islandState = JSON.parse(JSON.stringify(g));
    islandState.map = 'island';
    islandState.x = 26;
    islandState.y = 28;
    islandState.facing = 'up';
    const coords = [[26, 24], [26, 25], [26, 26], [26, 27], [26, 28], [26, 23]];
    const tiles = coords.map(([x, y]) => {
      const t = window.Atlas.tile(islandState, x, y);
      return { x, y, art: t.art, walk: !!t.walk, encounter: !!t.encounter };
    });
    const activeIds = window.Atlas.events(islandState).map((e) => e.id);
    const bridgeEvents = activeIds.filter((id) => id === 'isl_bridge_south' || id === 'isl_bridge_north');

    function digestFor(gState, x, y, facing) {
      const cv = document.createElement('canvas');
      cv.width = 256;
      cv.height = 240;
      const ctx = cv.getContext('2d');
      window.IslandArt.draw(ctx, gState, x, y, facing, 0, 0);
      const data = ctx.getImageData(0, 0, 256, 240).data;
      let h = 2166136261 >>> 0;
      for (let i = 0; i < data.length; i++) {
        h ^= data[i];
        h = Math.imul(h, 16777619) >>> 0;
      }
      return ('00000000' + h.toString(16)).slice(-8);
    }

    const canonical = digestFor(islandState, 26, 28, 'up');
    const current = digestFor(g, g.x, g.y, g.facing || 'down');
    return {
      canonical: canonical,
      current: current,
      tiles: tiles,
      bridgeEvents: bridgeEvents,
      flags: g.flags || {},
      won: g.won || {},
      map: g.map,
      x: g.x,
      y: g.y,
      facing: g.facing
    };
  });
}

async function currentTileFacts(api) {
  return await api.page.evaluate(() => {
    const st = window.__RECOVERY__.getState();
    const g = st.g;
    if (!g) throw new Error('no game state');
    const t = window.Atlas.tile(g, g.x, g.y);
    const eventsHere = window.Atlas.events(g).filter((e) => e.x === g.x && e.y === g.y).map((e) => e.id);
    return {
      map: g.map, x: g.x, y: g.y, facing: g.facing,
      art: t.art, walk: !!t.walk, symbol: t.symbol || null,
      eventsHere: eventsHere
    };
  });
}

async function activeEventIds(api, mapOverride) {
  return await api.page.evaluate((mapId) => {
    const st = window.__RECOVERY__.getState();
    const g = JSON.parse(JSON.stringify(st.g));
    if (mapId) g.map = mapId;
    return window.Atlas.events(g).map((e) => e.id);
  }, mapOverride || null);
}

/* ------------------------------------------------------------------ *
 *  Scenario: legacy v1 save (wild map) migrates through manifest.legacy
 * ------------------------------------------------------------------ */
async function scenarioLegacyMigration(api, log) {
  const legacy = legacyFixture({
    map: 'wild', x: 20, y: 20, facing: 'left', stage: 'return',
    flags: {
      questAccepted: true, offeringTaken: true, crossing: true,
      pet: true, petReturned: true, drain: true, warden: true,
      tidekeeper: true, crystalRestored: true, woods_chest: true,
      isl_chest_north: true, shrineGardenChest: true
    },
    won: { woods_guard: true, f1_a: true, warden: true, tidekeeper: true }
  });
  await api.seed({ [LEGACY_KEY]: legacy });
  const rawBefore = await api.storage(LEGACY_KEY);
  assert.ok(rawBefore, 'legacy fixture should be stored');

  let st = await api.state();
  assert.equal(st.mode, 'title', 'boot should show title');
  assert.equal(st.hasSave, true, 'legacy save should be offered as Continue');
  assert.equal(st.titleChoice, 0, 'Continue should be the default title choice');
  assert.equal(await api.storage(SAVE_KEY), null, 'migration must not write a campaign save before Continue');

  let s = await api.continueFromTitle('legacy migration');
  assert.equal(s.g.map, 'island', 'legacy wild map must migrate to island');
  assert.equal(s.g.x, 31, 'legacy wild must land on island town spawn x');
  assert.equal(s.g.y, 45, 'legacy wild must land on island town spawn y');
  assert.equal(s.g.facing, 'up', 'legacy wild must use island town spawn facing');
  assert.equal(s.g.stage, 'return', 'legacy stage should be preserved');
  assert.equal(s.g.gold, legacy.gold, 'legacy gold preserved');
  assert.equal(s.g.xp, legacy.xp, 'legacy xp preserved');
  assert.equal(s.g.level, legacy.level, 'legacy level preserved');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(legacy.flags), 'legacy flags preserved without extra flags');
  assert.deepEqual(sortedMap(s.g.won), sortedMap(legacy.won), 'legacy won flags preserved without extra flags');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(legacy.items), 'legacy items preserved');
  for (const def of HERO_DEFS) {
    const got = s.g.heroes.find((h) => h.id === def.id);
    const src = legacy.heroes.find((h) => h.id === def.id);
    assert.ok(got, 'legacy hero ' + def.id + ' present');
    assert.equal(got.hp, src.hp, 'legacy ' + def.id + ' hp preserved');
    assert.equal(got.mp, src.mp, 'legacy ' + def.id + ' mp preserved');
  }
  assert.equal(await api.storage(LEGACY_KEY), rawBefore, 'original legacy save must remain byte-for-byte intact after migration');
  const saved = await api.campaignSave();
  assert.ok(saved, 'campaign save should be written after Continue');
  assert.equal(saved.v, 1, 'campaign save version is 1');
  assert.equal(saved.campaign, 'driftwood', 'campaign save is bound to driftwood');
  assert.equal(saved.map, 'island', 'saved map is migrated island');
  assert.equal(saved.x, 31, 'saved x is town spawn');
  assert.equal(saved.y, 45, 'saved y is town spawn');
  assert.deepEqual(sortedMap(saved.flags), sortedMap(legacy.flags), 'saved flags match migrated flags');
  assert.deepEqual(sortedMap(saved.won), sortedMap(legacy.won), 'saved won match migrated won');
  log('legacy wild migrated to island town spawn with flags/won/items/party/gold/xp preserved; legacy key intact');

  await api.reload();
  st = await api.state();
  assert.equal(st.mode, 'title');
  assert.equal(st.hasSave, true, 'campaign save should be offered after reload');
  s = await api.continueFromTitle('legacy reload');
  assert.equal(s.g.map, 'island');
  assert.equal(s.g.x, 31);
  assert.equal(s.g.y, 45);
  assert.equal(s.g.stage, 'return');
  assert.equal(s.g.gold, legacy.gold);
  assert.equal(s.g.xp, legacy.xp);
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(legacy.flags), 'flags stable across reload');
  assert.deepEqual(sortedMap(s.g.won), sortedMap(legacy.won), 'won stable across reload');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(legacy.items), 'items stable across reload');
  assert.equal(await api.storage(LEGACY_KEY), rawBefore, 'legacy key still intact after reloaded campaign save');
  log('reloaded migrated campaign at island town spawn with no duplicated progress and legacy still intact');
}

/* ------------------------------------------------------------------ */
/*  Scenario: legacy v1 on a known map keeps an unambiguous position   */
/* ------------------------------------------------------------------ */
async function scenarioLegacyKnownMap(api, log) {
  const legacy = legacyFixture({
    map: 'village', x: 12, y: 20, facing: 'right', stage: 'accepted',
    flags: { questAccepted: true, pet: true },
    won: { woods_guard: true },
    gold: 42, xp: 20, level: 2,
    items: { potion: 4, greater: 0, ether: 0, antidote: 1, leaf: 1 }
  });
  await api.seed({ [LEGACY_KEY]: legacy });
  const rawBefore = await api.storage(LEGACY_KEY);
  const s = await api.continueFromTitle('legacy known map');
  assert.equal(s.g.map, 'village');
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 20);
  assert.equal(s.g.facing, 'right');
  assert.equal(s.g.stage, 'accepted');
  assert.equal(s.g.gold, 42);
  assert.equal(s.g.xp, 20);
  assert.equal(s.g.level, 2);
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(legacy.flags));
  assert.deepEqual(sortedMap(s.g.won), sortedMap(legacy.won));
  assert.deepEqual(sortedMap(s.g.items), sortedMap(legacy.items));
  assert.equal(await api.storage(LEGACY_KEY), rawBefore, 'legacy key preserved for known-map migration');
  log('legacy village map preserved saved tile and progress');
}

/* ------------------------------------------------------------------ */
/*  Scenario: unmappable legacy save requires explicit recovery        */
/* ------------------------------------------------------------------ */
async function scenarioUnmappable(api, log) {
  const legacy = legacyFixture({
    map: 'sunken_city', x: 9, y: 9, facing: 'down', stage: 'return',
    flags: { crystalRestored: true, warden: true },
    won: { warden: true },
    gold: 500, xp: 800, level: 8
  });
  await api.seed({ [LEGACY_KEY]: legacy });
  const rawBefore = await api.storage(LEGACY_KEY);

  let st = await api.state();
  assert.equal(st.mode, 'title');
  assert.equal(st.hasSave, false, 'unmappable legacy must not be silently loaded');
  assert.equal(await api.storage(SAVE_KEY), null, 'no campaign save before explicit recovery');
  log('boot flagged unmappable legacy as non-continuable');

  await api.press('Enter');
  await api.tick(30, 1);
  st = await api.state();
  assert.equal(st.mode, 'confirm', 'Enter must require an explicit new-campaign choice');
  assert.equal(await api.storage(SAVE_KEY), null, 'confirm prompt must not reset or save yet');

  await api.press('Escape');
  await api.tick(30, 1);
  st = await api.state();
  assert.equal(st.mode, 'title', 'B/Escape must back out of recovery confirmation');
  assert.equal(st.hasSave, false);
  assert.equal(await api.storage(SAVE_KEY), null, 'backing out must not create a campaign save');
  assert.equal(await api.storage(LEGACY_KEY), rawBefore, 'backing out must leave legacy untouched');
  log('backing out preserved unmappable legacy and created no save');

  await api.press('Enter');
  await api.tick(30, 1);
  st = await api.state();
  assert.equal(st.mode, 'confirm', 'recovery prompt should reappear');
  await api.press('e');
  await api.tick(30, 1);
  st = await api.state();
  if (st.mode === 'dialogue' || st.mode === 'cutscene') st = await api.dismissDialogue('unmappable intro');
  assert.equal(st.mode, 'field', 'explicit confirmation should start a new campaign');
  assert.equal(st.g.map, 'village');
  assert.equal(st.g.x, 12);
  assert.equal(st.g.y, 24);
  assert.equal(st.g.facing, 'up');
  assert.equal(st.g.stage, 'arrive');
  assert.deepEqual(sortedMap(st.g.flags), {}, 'new campaign must not inherit unmappable flags');
  assert.deepEqual(sortedMap(st.g.won), {}, 'new campaign must not inherit unmappable won');
  assert.equal(st.g.gold, 0, 'new campaign must not inherit unmappable gold');
  assert.equal(st.g.xp, 0, 'new campaign must not inherit unmappable xp');
  assert.deepEqual(sortedMap(st.g.items), sortedMap(BASE_ITEMS), 'new campaign starts with standard items');
  const saved = await api.campaignSave();
  assert.ok(saved, 'explicit recovery should create a campaign save');
  assert.equal(saved.campaign, 'driftwood');
  assert.equal(saved.map, 'village');
  assert.equal(await api.storage(LEGACY_KEY), rawBefore, 'original unmappable legacy remains intact after explicit recovery');
  log('explicit A:YES started fresh campaign with no inherited flags; original legacy intact');
}

/* ------------------------------------------------------------------ */
/*  Scenario: blocked/changed saved spawns resume at a safe tile       */
/* ------------------------------------------------------------------ */
async function scenarioBlockedSpawnRecovery(api, log) {
  // A. Campaign save inside inn building footprint in the village.
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'village', x: 6, y: 11, facing: 'left', stage: 'accepted',
      flags: { questAccepted: true }, won: {},
      gold: 25, xp: 20, level: 2
    })
  });
  let s = await api.continueFromTitle('blocked village spawn');
  assert.equal(s.g.map, 'village');
  assert.ok(!(s.g.x === 6 && s.g.y === 11), 'blocked building tile must be relocated');
  let tf = await currentTileFacts(api);
  assert.equal(tf.walk, true, 'relocated village tile must be walkable');
  assert.equal(tf.eventsHere.length, 0, 'relocated village tile must not contain an active event');
  assert.ok(Math.max(Math.abs(s.g.x - 6), Math.abs(s.g.y - 11)) <= 12, 'relocation should stay near saved position');
  assert.equal(s.g.gold, 25, 'blocked spawn recovery preserves gold');
  assert.equal(s.g.xp, 20, 'blocked spawn recovery preserves xp');
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true }, 'blocked spawn recovery introduces no flags');
  assert.deepEqual(sortedMap(s.g.won), {}, 'blocked spawn recovery introduces no won flags');
  let saved = await api.campaignSave();
  assert.equal(saved.x, s.g.x, 'relocated village x saved');
  assert.equal(saved.y, s.g.y, 'relocated village y saved');
  log('village building-blocked saved position relocated to walkable (' + s.g.x + ',' + s.g.y + ')');

  // B. Campaign save on the collapsed bridge tile without the crossing flag.
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'island', x: 26, y: 25, facing: 'up', stage: 'accepted',
      flags: { questAccepted: true }, won: {},
      gold: 10, xp: 0, level: 1
    })
  });
  s = await api.continueFromTitle('blocked bridge spawn');
  assert.equal(s.g.map, 'island', 'blocked island save stays on island');
  assert.ok(!(s.g.x === 26 && s.g.y === 25), 'broken bridge tile must be relocated');
  tf = await currentTileFacts(api);
  assert.equal(tf.walk, true, 'relocated island tile must be walkable');
  assert.notEqual(tf.art, 'broken', 'relocated island tile must not be collapsed bridge');
  assert.notEqual(tf.art, 'river', 'relocated island tile must not be river');
  assert.equal(tf.eventsHere.length, 0, 'relocated island tile must not contain an active event');
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true }, 'blocked bridge recovery does not grant crossing');
  assert.deepEqual(sortedMap(s.g.won), {});
  assert.equal(s.g.gold, 10);
  saved = await api.campaignSave();
  assert.equal(saved.x, s.g.x);
  assert.equal(saved.y, s.g.y);
  log('collapsed-bridge saved position relocated to walkable (' + s.g.x + ',' + s.g.y + ') without granting crossing');

  // C. Campaign save whose map no longer exists falls back to entry map safely.
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'removed_region', x: 3, y: 3, facing: 'right', stage: 'accepted',
      flags: { questAccepted: true, pet: true }, won: {},
      gold: 7, xp: 0, level: 1
    })
  });
  s = await api.continueFromTitle('changed map save');
  assert.equal(s.g.map, 'village', 'unknown saved map falls back to campaign entry map');
  tf = await currentTileFacts(api);
  assert.equal(tf.walk, true, 'fallback map position must be walkable');
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true, pet: true }, 'changed-map recovery preserves only known saved flags');
  assert.deepEqual(sortedMap(s.g.won), {});
  assert.equal(s.g.gold, 7);
  saved = await api.campaignSave();
  assert.equal(saved.map, 'village');
  assert.equal(saved.x, s.g.x);
  assert.equal(saved.y, s.g.y);
  log('removed-map saved game resumed on village at walkable (' + s.g.x + ',' + s.g.y + ')');
}

/* ------------------------------------------------------------------ */
/*  Scenario: defeat recovery with held movement into a fight          */
/* ------------------------------------------------------------------ */
async function scenarioDefeatRecovery(api, log) {
  const solvedFlags = {
    questAccepted: true, offeringTaken: true, crossing: true,
    pet: true, petReturned: true, woods_guard: true,
    woods_chest: true, isl_chest_north: true, shrineGardenChest: true,
    drain: true, warden: true
  };
  const solvedWon = { woods_guard: true, warden: true };
  const zeroItems = { potion: 0, greater: 0, ether: 0, antidote: 0, leaf: 0 };
  const weakHeroes = makeHeroes({ hp: 1, mp: 0 });
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'woods', x: 5, y: 10, facing: 'up', stage: 'accepted',
      flags: solvedFlags, won: solvedWon, gold: 0, xp: 0, level: 1,
      items: zeroItems, heroes: weakHeroes
    })
  });
  let s = await api.continueFromTitle('defeat setup');
  assert.equal(s.g.map, 'woods');
  assert.equal(s.g.x, 5);
  assert.equal(s.g.y, 10);
  assert.equal(s.g.gold, 0);
  assert.equal(s.g.xp, 0);
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(solvedFlags));
  assert.deepEqual(sortedMap(s.g.won), sortedMap(solvedWon));
  for (const h of s.g.heroes) {
    assert.equal(h.hp, 1, 'seeded hero starts at 1 HP');
    assert.equal(h.mp, 0, 'seeded hero starts at 0 MP');
  }
  log('seeded zero gold, zero items, 1 HP heroes near woods_west fight');

  // Hold ArrowUp: walk (5,10)->(5,9), keep holding into event (5,8) woods_west.
  await api.keyDown('ArrowUp');
  for (let i = 0; i < 12 && s.mode === 'field'; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  assert.equal(s.mode, 'fight', 'held movement into woods_west must start a fight');
  assert.ok(s.activeFight, 'active fight session present');
  assert.equal(s.activeFight.uid, 'woods_west', 'active event battle is woods_west');
  assert.deepEqual(s.activeFight.ids, ['rat', 'slime'], 'woods_west enemies are rat and slime');
  assert.equal(s.g.x, 5, 'battle starts from the approach tile x');
  assert.equal(s.g.y, 9, 'battle starts from the approach tile y');
  assert.equal(s.fightArmed, false, 'held movement key keeps fight input disarmed');

  const fsHeld = await api.fightState();
  assert.ok(fsHeld, 'fight state available');
  assert.equal(fsHeld.phase, 'command');
  assert.equal(fsHeld.stage, 'menu');
  assert.equal(fsHeld.menuIndex, 0);
  await api.press('e');
  await api.tick(20, 1);
  await api.press('ArrowDown');
  await api.tick(20, 1);
  const fsStillHeld = await api.fightState();
  assert.equal(fsStillHeld.phase, 'command', 'input while key held must not leave command phase');
  assert.equal(fsStillHeld.stage, 'menu', 'input while key held must not change menu stage');
  assert.equal(fsStillHeld.menuIndex, 0, 'input while key held must not move menu cursor');
  assert.ok(fsStillHeld.commands.every((c) => c === null), 'input while key held must not issue commands');
  assert.equal((await api.state()).fightArmed, false, 'fight stays disarmed until movement key release');

  await api.keyUp('ArrowUp');
  await api.tick(25, 1);
  s = await api.state();
  assert.equal(s.fightArmed, true, 'releasing held key arms fight controls');
  log('held movement into fight disarmed controls until key release');

  // Real controls only: choose DEFEND for every living hero each round until defeat.
  let result = null;
  let defendRounds = 0;
  let sawDefendOrders = false;
  let guard = 0;
  while (guard++ < 4000) {
    const cur = await api.state();
    if (cur.mode !== 'fight' && !cur.activeFight) break;
    const fs = await api.fightState();
    if (!fs) {
      if (cur.mode !== 'fight') break;
      throw new Error('fight state missing during active battle');
    }
    if (fs.finished) break;
    if (fs.phase === 'result') {
      if (fs.result) result = fs.result;
      await api.press('e');
      await api.tick(40, 1);
      continue;
    }
    if (fs.phase === 'resolve') {
      await api.tick(100, 10);
      continue;
    }
    if (fs.phase === 'command') {
      if (fs.stage === 'menu') {
        if (fs.menuIndex !== 1) {
          await api.press('ArrowDown');
          await api.tick(20, 1);
          continue;
        }
        await api.press('e');
        await api.tick(20, 1);
        continue;
      }
      if (fs.stage === 'review') {
        const living = fs.heroes.filter((h) => h.alive).length;
        const issued = fs.commands.filter(Boolean);
        assert.equal(issued.length, living, 'every living hero must have an order at review');
        for (const c of issued) {
          assert.equal(c.action, 'defend', 'only DEFEND may be issued in this test');
          sawDefendOrders = true;
        }
        defendRounds++;
        await api.press('e');
        await api.tick(20, 1);
        continue;
      }
      throw new Error('unexpected fight command stage ' + fs.stage);
    }
    await api.tick(100, 5);
  }

  assert.ok(result, 'battle result should be received');
  assert.equal(result.status, 'defeat', '1 HP defending party must lose');
  assert.equal(result.xp, 0, 'defeat awards no xp');
  assert.equal(result.gold, 0, 'defeat awards no gold');
  assert.equal(result.drop, null, 'defeat awards no drop');
  assert.ok(defendRounds >= 1, 'battle used at least one DEFEND round');
  assert.equal(sawDefendOrders, true, 'DEFEND orders were issued through real controls');
  log('real controls issued DEFEND for ' + defendRounds + ' round(s) and lost');

  s = await api.state();
  assert.equal(s.g.map, 'village', 'defeat recovery moves party to village');
  assert.equal(s.g.x, 12, 'defeat recovery uses recovery spawn x');
  assert.equal(s.g.y, 6, 'defeat recovery uses recovery spawn y');
  assert.equal(s.g.facing, 'down', 'defeat recovery uses recovery respawn facing');
  assert.equal(s.g.stage, 'accepted', 'defeat recovery keeps quest stage');
  assert.equal(s.g.gold, 0, 'zero gold remains zero after recovery');
  assert.equal(s.g.xp, 0, 'xp unchanged after defeat');
  assert.equal(s.g.level, 1, 'level unchanged after defeat');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(zeroItems), 'items unchanged after defeat');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(solvedFlags), 'solved flags retained exactly after defeat');
  assert.deepEqual(sortedMap(s.g.won), sortedMap(solvedWon), 'solved won records retained exactly after defeat');
  assert.equal(!!(s.g.flags && s.g.flags.woods_west), false, 'losing woods_west must not set its flag');
  assert.equal(!!(s.g.won && s.g.won.woods_west), false, 'losing woods_west must not set its won record');
  assert.equal(!!(s.g.flags && s.g.flags.crystalRestored), false, 'no unearned crystalRestored flag');
  assert.equal(!!(s.g.flags && s.g.flags.tidekeeper), false, 'no unearned tidekeeper flag');
  for (const h of s.g.heroes) {
    assert.ok(h.hp > 0 && h.hp === h.maxHp, 'defeated hero ' + h.id + ' restored to full HP');
    assert.equal(h.mp, h.maxMp, 'defeated hero ' + h.id + ' restored to full MP');
  }
  assert.equal(s.mode, 'dialogue', 'defeat recovery shows the wake-up message');
  s = await api.dismissDialogue('defeat recovery dialogue');
  assert.equal(s.mode, 'field', 'dialogue closes back to field');
  assert.equal(s.g.map, 'village');
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 6);

  const saved = await api.campaignSave();
  assert.ok(saved, 'recovery state saved');
  assert.equal(saved.map, 'village');
  assert.equal(saved.x, 12);
  assert.equal(saved.y, 6);
  assert.equal(saved.facing, 'down');
  assert.deepEqual(sortedMap(saved.flags), sortedMap(solvedFlags), 'saved flags retain solved events and no unearned flags');
  assert.deepEqual(sortedMap(saved.won), sortedMap(solvedWon), 'saved won records retain solved events and no unearned flags');
  assert.equal(saved.gold, 0, 'saved gold remains zero');
  assert.deepEqual(sortedMap(saved.items), sortedMap(zeroItems), 'saved items unchanged');

  const woodsEvents = await activeEventIds(api, 'woods');
  assert.ok(!woodsEvents.includes('woods_guard'), 'solved woods_guard event stays gone');
  assert.ok(!woodsEvents.includes('woods_chest'), 'opened woods_chest event stays gone');
  assert.ok(woodsEvents.includes('woods_west'), 'lost woods_west fight remains active');
  const islandEvents = await activeEventIds(api, 'island');
  assert.ok(!islandEvents.includes('isl_chest_north'), 'opened chest event remains solved on island');
  log('recovery at village gate kept solved flags/won, restored party, no unearned flags, zero gold intact');

  await api.reload();
  s = await api.continueFromTitle('defeat recovery reload');
  assert.equal(s.g.map, 'village', 'reloaded recovery save is in town');
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 6);
  assert.equal(s.g.facing, 'down');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(solvedFlags), 'reloaded recovery save keeps exact solved flags');
  assert.deepEqual(sortedMap(s.g.won), sortedMap(solvedWon), 'reloaded recovery save keeps exact won records');
  assert.equal(s.g.gold, 0);
  assert.equal(s.g.xp, 0);
  assert.deepEqual(sortedMap(s.g.items), sortedMap(zeroItems));
  for (const h of s.g.heroes) {
    assert.equal(h.hp, h.maxHp, 'reloaded hero ' + h.id + ' remains at full HP');
    assert.equal(h.mp, h.maxMp, 'reloaded hero ' + h.id + ' remains at full MP');
  }
  s = await moveOne(api, 'down', 12, 7, 'move after defeat recovery');
  assert.equal(s.g.map, 'village');
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 7);
  log('reloaded recovery at town and walked with real controls');
}

/* ------------------------------------------------------------------ */
/*  Scenario: held movement through transfer consumes/stops input      */
/* ------------------------------------------------------------------ */
async function scenarioHeldTransfer(api, log) {
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'village', x: 12, y: 7, facing: 'up', stage: 'accepted',
      flags: { questAccepted: true }, won: {}, gold: 3, xp: 0, level: 1
    })
  });
  let s = await api.continueFromTitle('held transfer setup');
  assert.equal(s.g.map, 'village');
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 7);

  // Hold ArrowUp through gate building door (12,5) -> island town spawn.
  await api.keyDown('ArrowUp');
  for (let i = 0; i < 16 && s.g.map === 'village'; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  assert.equal(s.mode, 'field', 'transfer lands in field mode');
  assert.equal(s.g.map, 'island', 'held movement through village gate transfers to island');
  assert.equal(s.g.x, 31, 'island transfer uses town spawn x');
  assert.equal(s.g.y, 45, 'island transfer uses town spawn y');
  assert.equal(s.g.facing, 'up', 'island transfer uses town spawn facing');
  for (let i = 0; i < 8; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  assert.equal(s.g.map, 'island', 'held key does not re-trigger transfer');
  assert.equal(s.g.x, 31, 'held key does not stray-move x after transfer');
  assert.equal(s.g.y, 45, 'held key does not stray-move y after transfer');
  assert.equal(s.mode, 'field');
  await api.keyUp('ArrowUp');
  await api.tick(100, 2);
  s = await api.state();
  assert.equal(s.g.x, 31);
  assert.equal(s.g.y, 45);
  log('held ArrowUp transferred village->island and stopped without stray movement');

  // Hold ArrowDown into island return gate (31,46) -> village gate spawn (12,6).
  await api.keyDown('ArrowDown');
  for (let i = 0; i < 8 && s.g.map === 'island'; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  assert.equal(s.mode, 'field');
  assert.equal(s.g.map, 'village', 'held movement through island gate returns to village');
  assert.equal(s.g.x, 12, 'village return uses gate spawn x');
  assert.equal(s.g.y, 6, 'village return uses gate spawn y');
  assert.equal(s.g.facing, 'down', 'village return uses gate spawn facing');
  for (let i = 0; i < 8; i++) {
    await api.tick(100, 1);
    s = await api.state();
  }
  assert.equal(s.g.map, 'village');
  assert.equal(s.g.x, 12, 'held key does not stray-move x after return transfer');
  assert.equal(s.g.y, 6, 'held key does not stray-move y after return transfer');
  await api.keyUp('ArrowDown');
  await api.tick(100, 2);
  s = await api.state();
  assert.equal(s.g.x, 12);
  assert.equal(s.g.y, 6);
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true }, 'held transfers add no flags');
  assert.deepEqual(sortedMap(s.g.won), {});
  const saved = await api.campaignSave();
  assert.equal(saved.map, 'village');
  assert.equal(saved.x, 12);
  assert.equal(saved.y, 6);
  assert.equal(saved.facing, 'down');
  log('held ArrowDown transferred island->village gate and stopped without stray movement');
}

/* ------------------------------------------------------------------ */
/*  Scenario: collapsed bridge blocks and grants no flags             */
/* ------------------------------------------------------------------ */
async function scenarioBrokenBridgeGate(api, log) {
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'island', x: 26, y: 28, facing: 'up', stage: 'accepted',
      flags: { questAccepted: true }, won: {}, gold: 0, xp: 0, level: 1
    })
  });
  let s = await api.continueFromTitle('broken bridge setup');
  assert.equal(s.g.map, 'island');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  const facts = await bridgeRenderFacts(api);
  const bridgeTiles = facts.tiles.slice(0, 4);
  for (const t of bridgeTiles) {
    assert.equal(t.art, 'broken', 'collapsed bridge tile (' + t.x + ',' + t.y + ') uses broken art');
    assert.equal(t.walk, false, 'collapsed bridge tile (' + t.x + ',' + t.y + ') blocks movement');
  }
  assert.deepEqual(facts.bridgeEvents, ['isl_bridge_south', 'isl_bridge_north'], 'both collapsed-bridge inspect events active');
  assert.deepEqual(sortedMap(facts.flags), { questAccepted: true }, 'collapsed bridge does not start with crossing');
  assert.deepEqual(sortedMap(facts.won), {});
  const brokenDigest = facts.canonical;

  // Bump into collapsed bridge from south bank: dialogue only, no crossing flag.
  await api.press('ArrowUp');
  await api.tick(30, 1);
  s = await api.state();
  assert.equal(s.mode, 'dialogue', 'bumping collapsed bridge opens inspection dialogue');
  assert.equal(s.g.x, 26, 'blocked bridge does not move player x');
  assert.equal(s.g.y, 28, 'blocked bridge does not move player y');
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true }, 'collapsed bridge inspect sets no crossing flag');
  assert.deepEqual(sortedMap(s.g.won), {});
  s = await api.dismissDialogue('broken bridge inspect');
  assert.equal(s.mode, 'field');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  const after = await bridgeRenderFacts(api);
  assert.equal(after.canonical, brokenDigest, 'collapsed bridge graphics remain unchanged');
  assert.deepEqual(after.bridgeEvents, ['isl_bridge_south', 'isl_bridge_north']);
  log('collapsed bridge blocked south-bank bump, kept broken tiles/graphics, granted no crossing flag');
}

/* ------------------------------------------------------------------ */
/*  Scenario: shrine restoration once, persistent visuals, no repeats  */
/* ------------------------------------------------------------------ */
async function scenarioShrineRestore(api, log) {
  await api.seed({
    [SAVE_KEY]: campaignFixture({
      map: 'shrine', x: 11, y: 5, facing: 'up', stage: 'accepted',
      flags: { questAccepted: true, offeringTaken: true }, won: {},
      gold: 50, xp: 0, level: 1, items: { offering: 1 }
    })
  });
  let s = await api.continueFromTitle('shrine setup');
  assert.equal(s.g.map, 'shrine');
  assert.equal(s.g.x, 11);
  assert.equal(s.g.y, 5);
  assert.equal(s.g.items.offering, 1);
  assert.deepEqual(sortedMap(s.g.flags), { questAccepted: true, offeringTaken: true });

  const before = await bridgeRenderFacts(api);
  for (const t of before.tiles.slice(0, 4)) {
    assert.equal(t.art, 'broken');
    assert.equal(t.walk, false);
  }
  assert.deepEqual(before.bridgeEvents, ['isl_bridge_south', 'isl_bridge_north']);
  const brokenDigest = before.canonical;

  // Real A on altar facing up: takes offering, sets crossing, +15 xp +20 gold once.
  await api.press('e');
  await api.tick(30, 1);
  s = await api.state();
  assert.equal(s.mode, 'dialogue', 'altar activates dialogue');
  assert.equal(s.g.flags.crossing, true, 'offering sets crossing flag');
  assert.equal(s.g.items.offering, 0, 'altar consumes the offering');
  assert.equal(s.g.xp, 15, 'altar grants 15 xp once');
  assert.equal(s.g.gold, 70, 'altar grants 20 gold once');
  assert.equal(s.g.stage, 'accepted', 'shrine restoration does not change quest stage');
  assert.deepEqual(sortedMap(s.g.flags), {
    questAccepted: true, offeringTaken: true, crossing: true
  }, 'shrine sets crossing and no other flags');
  assert.deepEqual(sortedMap(s.g.won), {}, 'shrine does not add battle won flags');
  s = await api.dismissDialogue('shrine restore dialogue');
  assert.equal(s.mode, 'field');

  const after = await bridgeRenderFacts(api);
  for (const t of after.tiles.slice(0, 4)) {
    assert.equal(t.art, 'bridge', 'restored bridge tile (' + t.x + ',' + t.y + ') uses bridge art');
    assert.equal(t.walk, true, 'restored bridge tile (' + t.x + ',' + t.y + ') is walkable');
  }
  assert.deepEqual(after.bridgeEvents, [], 'bridge blockage events are inactive once repaired');
  assert.ok(after.canonical !== brokenDigest, 'repaired bridge artwork differs from broken artwork');
  const repairedDigest = after.canonical;
  log('shrine consumed offering once, set crossing, changed bridge collision and rendered digest ' + brokenDigest + '->' + repairedDigest);

  // Revisit altar immediately: no duplicate reward.
  const preRepeat = await api.state();
  await api.press('e');
  await api.tick(30, 1);
  s = await api.state();
  assert.equal(s.mode, 'dialogue', 'repeat altar gives acknowledgement dialogue');
  s = await api.dismissDialogue('shrine repeat dialogue');
  assert.equal(s.mode, 'field');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(preRepeat.g.flags), 'repeat altar changes no flags');
  assert.deepEqual(sortedMap(s.g.won), sortedMap(preRepeat.g.won), 'repeat altar changes no won records');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(preRepeat.g.items), 'repeat altar does not re-give offering');
  assert.equal(s.g.xp, preRepeat.g.xp, 'repeat altar grants no xp');
  assert.equal(s.g.gold, preRepeat.g.gold, 'repeat altar grants no gold');
  log('immediate altar revisit granted no duplicate rewards');

  // Reload at shrine: repaired graphics/collision persist; repeat again still no reward.
  await api.reload();
  s = await api.continueFromTitle('shrine reload');
  assert.equal(s.g.map, 'shrine');
  assert.equal(s.g.x, 11);
  assert.equal(s.g.y, 5);
  assert.equal(s.g.facing, 'up');
  assert.equal(s.g.flags.crossing, true, 'crossing flag persists across reload');
  assert.equal(s.g.items.offering, 0, 'consumed offering stays consumed');
  assert.equal(s.g.xp, 15, 'xp persists across reload');
  assert.equal(s.g.gold, 70, 'gold persists across reload');
  assert.deepEqual(sortedMap(s.g.flags), {
    questAccepted: true, offeringTaken: true, crossing: true
  });
  const reloaded = await bridgeRenderFacts(api);
  assert.equal(reloaded.canonical, repairedDigest, 'repaired bridge rendering digest persists across reload');
  for (const t of reloaded.tiles.slice(0, 4)) {
    assert.equal(t.art, 'bridge');
    assert.equal(t.walk, true);
  }
  assert.deepEqual(reloaded.bridgeEvents, []);
  await api.press('e');
  await api.tick(30, 1);
  s = await api.state();
  assert.equal(s.mode, 'dialogue');
  s = await api.dismissDialogue('shrine post-reload repeat');
  assert.deepEqual(sortedMap(s.g.flags), {
    questAccepted: true, offeringTaken: true, crossing: true
  }, 'post-reload repeat altar adds no flags');
  assert.equal(s.g.xp, 15, 'post-reload repeat altar grants no xp');
  assert.equal(s.g.gold, 70, 'post-reload repeat altar grants no gold');
  assert.equal(s.g.items.offering, 0, 'post-reload repeat altar does not restore offering');
  log('reloaded shrine kept repaired bridge digest/collision and repeat altar paid nothing');
}

/* ------------------------------------------------------------------ */
/*  Scenario: reload on both sides of the repaired bridge              */
/* ------------------------------------------------------------------ */
async function scenarioBridgeBothSidesReload(api, log) {
  const flags = { questAccepted: true, offeringTaken: true, crossing: true };
  const items = Object.assign({}, BASE_ITEMS, { offering: 0 });
  const initial = campaignFixture({
    map: 'island', x: 26, y: 28, facing: 'up', stage: 'accepted',
    flags: flags, won: {}, gold: 70, xp: 15, level: 1, items: items
  });
  await api.seed({ [SAVE_KEY]: initial });
  let s = await api.continueFromTitle('bridge south setup');
  assert.equal(s.g.map, 'island');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  assert.equal(s.g.facing, 'up');

  function assertBridgeOpen(facts, label) {
    for (const t of facts.tiles.slice(0, 4)) {
      assert.equal(t.art, 'bridge', label + ': bridge tile (' + t.x + ',' + t.y + ') art');
      assert.equal(t.walk, true, label + ': bridge tile (' + t.x + ',' + t.y + ') walkable');
    }
    assert.deepEqual(facts.bridgeEvents, [], label + ': no broken-bridge blocker events');
    assert.deepEqual(sortedMap(facts.flags), sortedMap(flags), label + ': flags exact');
    assert.deepEqual(sortedMap(facts.won), {}, label + ': won exact');
  }

  const southFacts = await bridgeRenderFacts(api);
  assertBridgeOpen(southFacts, 'south reloaded setup');
  assert.equal(southFacts.canonical, southFacts.current, 'south canonical view matches actual view at spawn');
  const repairedDigest = southFacts.canonical;
  log('south bank reloaded with repaired bridge digest ' + repairedDigest);

  // Cross south -> north with real keyboard steps.
  const northPath = [
    [26, 27], [26, 26], [26, 25], [26, 24], [26, 23]
  ];
  for (const [tx, ty] of northPath) {
    s = await moveOne(api, 'up', tx, ty, 'bridge south->north');
    assert.equal(s.g.map, 'island');
  }
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 23);
  assert.equal(s.g.facing, 'up');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(flags), 'crossing bridge changes no flags');
  assert.deepEqual(sortedMap(s.g.won), {});
  assert.equal(s.g.gold, 70, 'crossing bridge grants no gold');
  assert.equal(s.g.xp, 15, 'crossing bridge grants no xp');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(items), 'crossing bridge changes no items');
  const northBefore = await bridgeRenderFacts(api);
  assertBridgeOpen(northBefore, 'north before reload');
  assert.equal(northBefore.canonical, repairedDigest, 'canonical repaired bridge artwork unchanged from north side');
  const northViewDigest = northBefore.current;
  assert.equal((await api.campaignSave()).y, 23, 'step saves north bank position');
  log('walked south->north across repaired bridge with real controls');

  // Reload while on north bank.
  await api.reload();
  s = await api.continueFromTitle('bridge north reload');
  assert.equal(s.g.map, 'island', 'north reload keeps map');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 23);
  assert.equal(s.g.facing, 'up');
  assert.equal(s.g.gold, 70, 'north reload keeps gold');
  assert.equal(s.g.xp, 15, 'north reload keeps xp');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(items), 'north reload keeps items');
  const northAfter = await bridgeRenderFacts(api);
  assertBridgeOpen(northAfter, 'north after reload');
  assert.equal(northAfter.current, northViewDigest, 'north-bank graphics identical after reload');
  assert.equal(northAfter.canonical, repairedDigest, 'repaired bridge canonical graphics persist after north reload');
  log('north-bank reload preserved graphics, collision and no duplicate rewards');

  // Cross north -> south with real keyboard steps.
  const southPath = [
    [26, 24], [26, 25], [26, 26], [26, 27], [26, 28]
  ];
  for (const [tx, ty] of southPath) {
    s = await moveOne(api, 'down', tx, ty, 'bridge north->south');
    assert.equal(s.g.map, 'island');
  }
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  assert.equal(s.g.facing, 'down');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(flags), 'return crossing changes no flags');
  assert.deepEqual(sortedMap(s.g.won), {});
  assert.equal(s.g.gold, 70);
  assert.equal(s.g.xp, 15);
  assert.deepEqual(sortedMap(s.g.items), sortedMap(items));
  const southBackBefore = await bridgeRenderFacts(api);
  assertBridgeOpen(southBackBefore, 'south back before reload');
  assert.equal(southBackBefore.canonical, repairedDigest);
  const southViewDigest = southBackBefore.current;
  assert.equal((await api.campaignSave()).y, 28, 'step saves south bank return position');
  log('walked north->south back across repaired bridge with real controls');

  // Reload while back on south bank.
  await api.reload();
  s = await api.continueFromTitle('bridge south reload');
  assert.equal(s.g.map, 'island', 'south reload keeps map');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  assert.equal(s.g.facing, 'down');
  assert.equal(s.g.gold, 70, 'south reload keeps gold');
  assert.equal(s.g.xp, 15, 'south reload keeps xp');
  assert.deepEqual(sortedMap(s.g.items), sortedMap(items), 'south reload keeps items');
  assert.deepEqual(sortedMap(s.g.flags), sortedMap(flags), 'south reload keeps exact flags');
  assert.deepEqual(sortedMap(s.g.won), {}, 'south reload keeps exact won records');
  const southAfter = await bridgeRenderFacts(api);
  assertBridgeOpen(southAfter, 'south after reload');
  assert.equal(southAfter.current, southViewDigest, 'south-bank graphics identical after reload');
  assert.equal(southAfter.canonical, repairedDigest, 'repaired bridge canonical graphics persist after south reload');
  s = await moveOne(api, 'up', 26, 27, 'bridge step after south reload');
  assert.equal(s.g.map, 'island');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 27);
  assert.equal((await bridgeRenderFacts(api)).canonical, repairedDigest, 'collision step onto bridge keeps repaired art');
  s = await moveOne(api, 'down', 26, 28, 'bridge step back after south reload');
  assert.equal(s.g.x, 26);
  assert.equal(s.g.y, 28);
  log('south-bank reload preserved graphics/collision and no duplicate rewards');
}

/* ------------------------------------------------------------------ *
 *  Runner
 * ------------------------------------------------------------------ */
const SCENARIOS = [
  ['legacy-v1 migration', scenarioLegacyMigration],
  ['legacy-v1 known map', scenarioLegacyKnownMap],
  ['unmappable legacy recovery', scenarioUnmappable],
  ['blocked spawn recovery', scenarioBlockedSpawnRecovery],
  ['defeat recovery', scenarioDefeatRecovery],
  ['held movement transfer', scenarioHeldTransfer],
  ['broken bridge gate', scenarioBrokenBridgeGate],
  ['shrine restoration', scenarioShrineRestore],
  ['bridge both-side reload', scenarioBridgeBothSidesReload]
];

async function main() {
  const failures = [];
  const summary = [];
  let browser = null;
  try {
    browser = await launchBrowser();
    for (const [name, fn] of SCENARIOS) {
      const trace = [];
      const log = (msg) => { trace.push(String(msg)); };
      let opened = null;
      try {
        opened = await openIsolatedPage(browser);
        const api = pageApi(opened.page, opened.pageErrors);
        await fn(api, log);
        if (opened.pageErrors.length) {
          throw new Error('pageerror: ' + opened.pageErrors.join(' | '));
        }
        summary.push({ name, ok: true, trace });
        console.log('PASS - ' + name);
        for (const line of trace) console.log('    ' + line);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (opened && opened.pageErrors.length) {
          failures.push(name + ': ' + msg + ' [pageerrors: ' + opened.pageErrors.join(' | ') + ']');
        } else {
          failures.push(name + ': ' + msg);
        }
        summary.push({ name, ok: false, trace, error: msg });
        console.log('FAIL - ' + name + ': ' + msg);
        for (const line of trace) console.log('    ' + line);
      } finally {
        if (opened && opened.context) {
          try { await opened.context.close(); } catch (e) { /* ignore */ }
        }
      }
    }
  } catch (err) {
    failures.push('harness: ' + (err && err.stack ? err.stack : String(err)));
  } finally {
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }

  console.log('\n=== RECOVERY INTEGRATION SUMMARY ===');
  console.log('Target: ' + BASE_URL);
  const passed = summary.filter((s) => s.ok).length;
  console.log('Scenarios: ' + passed + '/' + summary.length + ' passed');
  if (failures.length) {
    console.log('\nFailures (' + failures.length + '):');
    failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
    console.log('\nResult: FAIL');
    process.exitCode = 1;
  } else {
    console.log('\nResult: PASS');
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error('recovery.cjs fatal error:', err && err.stack ? err.stack : err);
  process.exit(1);
});
