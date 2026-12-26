#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — moving-resident (walking) browser regression.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/walking.cjs http://127.0.0.1:8764/
 *
 * Real Chromium, isolated storage per scenario. Seeds a save next to the
 * Child in village, the Cat in inn and the Cat in warehouse using coordinates
 * read from the loaded content Book, then continues through the real title.
 * A virtual frame clock makes every animation frame deterministic.
 *
 * Contract under test:
 *   Atlas.events(g) for active moving NPCs exposes integer logical x/y (used
 *   for collision) and fractional drawX/drawY in tile units (used for smooth
 *   rendering). Actual TownProps.npc calls are observed while the player moves
 *   inside a clamped, fixed camera region.
 */

const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const BASE_URL = normalizeBase(process.argv[2] || 'http://127.0.0.1:8764/');
const SAVE_KEY = 'tot-island-v1:driftwood';

const BASE_ITEMS = { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 };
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

function makeHeroes() {
  return HERO_DEFS.map((d) => ({
    id: d.id, name: d.name, cls: d.cls, level: 1,
    hp: d.hp, maxHp: d.hp, mp: d.mp, maxMp: d.mp,
    str: d.str, def: d.def, mag: d.mag, agi: d.agi,
    poison: false,
    equip: { weapon: null, armor: null, accessory: null },
    abilities: []
  }));
}

function campaignFixture(patch) {
  return Object.assign({
    v: 1,
    campaign: 'driftwood',
    map: 'village', x: 12, y: 24, facing: 'up', stage: 'accepted',
    flags: { questAccepted: true }, won: {},
    rng: 12345, gold: 0, xp: 0, level: 1,
    items: Object.assign({}, BASE_ITEMS),
    heroes: makeHeroes()
  }, patch);
}

/* ------------------------------------------------------------------ *
 *  In-memory read-only bridge + virtual frame clock
 * ------------------------------------------------------------------ */
const CAMPAIGN_BRIDGE = [
  '',
  '  /* __WALKING__ read-only state bridge (test interception only) */',
  '  Object.defineProperty(window, \'__WALKING__\', {',
  '    value: Object.freeze({',
  '      getGame: function () { return g; },',
  '      getMode: function () { return mode; },',
  '      getPlayer: function () {',
  '        return g ? { map: g.map, x: g.x, y: g.y, facing: g.facing } : null;',
  '      },',
  '      getState: function () {',
  '        var snapG = null;',
  '        try { snapG = g ? JSON.parse(JSON.stringify(g)) : null; } catch (e) { snapG = null; }',
  '        return {',
  '          g: snapG,',
  '          mode: mode,',
  '          titleChoice: titleChoice,',
  '          hasSave: hasSave,',
  '          dialogue: dialogue ? { index: dialogue.index, pages: dialogue.pages.length, chars: dialogue.chars, closable: dialogue.closable } : null,',
  '          move: move ? { fx: move.fx, fy: move.fy, tx: move.tx, ty: move.ty, dir: move.dir, elapsed: move.elapsed, dur: move.dur } : null',
  '        };',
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

/* Installed before page scripts. Game time only advances via __WALK_CLOCK__.tick. */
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
  window.__WALK_CLOCK__ = {
    tick: function (ms, frames) {
      const step = (typeof ms === 'number' && ms > 0) ? ms : 50;
      const count = (frames === undefined) ? 1 : Math.max(1, frames | 0);
      for (let i = 0; i < count; i++) {
        clock.now += step;
        const pending = Array.from(clock.queue.entries());
        clock.queue.clear();
        for (const entry of pending) {
          try {
            entry[1](clock.now);
          } catch (err) {
            window.__walkFrameError = String((err && err.stack) || err);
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
 *  Browser lifecycle and page helpers (mirrors tests/recovery.cjs)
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
    () => !!((window.__WALKING__ && typeof window.__WALKING__.getState === 'function' && window.Book) ||
      window.BookError || document.getElementById('load-error')),
    null,
    { polling: 25, timeout: 20000 }
  );
  const diag = await page.evaluate(async () => {
    try { if (window.BookReady) await window.BookReady; } catch (e) { /* report below */ }
    if (window.__WALKING__ && typeof window.__WALKING__.getState === 'function' && window.Book) {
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
  await page.evaluate(() => window.__WALK_CLOCK__.tick(100, 1));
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
      return await page.evaluate(() => window.__WALKING__.getState());
    },
    async tick(ms, frames) {
      const err = await page.evaluate(([m, f]) => {
        const clock = window.__WALK_CLOCK__;
        if (!clock) return 'virtual frame clock missing';
        clock.tick(m === undefined ? 50 : m, f === undefined ? 1 : f);
        const e = window.__walkFrameError || null;
        window.__walkFrameError = null;
        return e;
      }, [ms === undefined ? 50 : ms, frames === undefined ? 1 : frames]);
      if (err) throw new Error('animation frame error: ' + err);
    },
    async press(key) {
      await page.keyboard.press(key);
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
        /* Prevent the old page's unload autosave from overwriting the fixture. */
        try { Storage.prototype.setItem = function () {}; } catch (e) { /* ignore */ }
      }, entries);
      await api.reload();
    },
    async dismissDialogue(label) {
      let guard = 0;
      while (true) {
        const s = await api.state();
        if (s.mode !== 'dialogue') return s;
        guard++;
        if (guard > 800) throw new Error((label || 'dialogue') + ': dialogue did not close');
        await api.press('e');
        await api.tick(20, 1);
      }
    }
  };
  return api;
}

async function continueUnticked(api, label) {
  let s = await api.state();
  if (s.mode !== 'title') throw new Error(label + ': expected title, got ' + s.mode);
  if (!s.hasSave) throw new Error(label + ': expected usable save on title');
  if (s.titleChoice !== 0) {
    await api.press('ArrowUp');
    await api.tick(25, 1);
    s = await api.state();
  }
  if (s.titleChoice !== 0) throw new Error(label + ': Continue not selected');
  await api.press('Enter');
  s = await api.state();
  if (s.mode === 'title') {
    await api.tick(16, 1);
    s = await api.state();
  }
  if (s.mode === 'dialogue') s = await api.dismissDialogue(label);
  if (s.mode !== 'field') throw new Error(label + ': expected field after Continue, got ' + s.mode);
  return s;
}

/* Read the real content event and pick a walkable neighbour from the Book. */
async function readContentSeed(api, mapId, eventId, neighborDx, neighborDy) {
  return await api.page.evaluate(({ mapId, eventId, neighborDx, neighborDy }) => {
    const map = window.Book && window.Book.maps && window.Book.maps[mapId];
    if (!map) throw new Error('content map missing: ' + mapId);
    const ev = (map.events || []).find((e) => e && e.id === eventId);
    if (!ev) throw new Error('content event missing: ' + mapId + '/' + eventId);
    const kind = ev.motion && typeof ev.motion === 'object' ? String(ev.motion.kind || '') : '';
    if (kind !== 'wander') throw new Error(eventId + ' should be a wander NPC in content, got ' + kind);
    const sx = ev.x + neighborDx;
    const sy = ev.y + neighborDy;
    const probe = { map: mapId, flags: {}, items: {}, won: {}, level: 1, stage: 'accepted' };
    const tile = window.Atlas.tile(probe, sx, sy, { ignoreNpc: true });
    if (!tile || tile.walk !== true) {
      throw new Error('seed neighbour not walkable in content: (' + sx + ',' + sy + ')');
    }
    const towardKey = neighborDx === 1 ? 'ArrowLeft' : neighborDx === -1 ? 'ArrowRight' :
      neighborDy === 1 ? 'ArrowUp' : 'ArrowDown';
    const facing = towardKey === 'ArrowLeft' ? 'left' : towardKey === 'ArrowRight' ? 'right' :
      towardKey === 'ArrowUp' ? 'up' : 'down';
    return {
      mapId: mapId, eventId: eventId,
      eventX: ev.x, eventY: ev.y, motionKind: kind,
      seedX: sx, seedY: sy, facing: facing, towardKey: towardKey
    };
  }, { mapId, eventId, neighborDx, neighborDy });
}

/* Press into the NPC while it still occupies the seeded home tile. */
async function checkLogicalBlockAfterContinue(api, info, label) {
  const before = await api.page.evaluate((eventId) => {
    const b = window.__WALKING__;
    const g = b.getGame();
    const player = b.getPlayer();
    const ev = window.Atlas.events(g).find((e) => e && e.id === eventId) || null;
    return {
      mode: b.getMode(),
      player: player,
      ev: ev ? { x: ev.x, y: ev.y, drawX: ev.drawX, drawY: ev.drawY } : null
    };
  }, info.eventId);
  assert.equal(before.mode, 'field', label + ': field mode after Continue');
  assert.ok(before.ev, label + ': active moving NPC in Atlas.events(g)');
  assert.equal(before.ev.x, info.eventX, label + ': NPC starts on content home x');
  assert.equal(before.ev.y, info.eventY, label + ': NPC starts on content home y');
  const dx = before.ev.x - before.player.x;
  const dy = before.ev.y - before.player.y;
  assert.equal(Math.abs(dx) + Math.abs(dy), 1,
    label + ': seeded player must be adjacent to logical NPC tile');

  await api.press(info.towardKey);
  let s = await api.state();
  assert.equal(s.g.x, before.player.x, label + ': pressing into NPC keeps player x');
  assert.equal(s.g.y, before.player.y, label + ': pressing into NPC keeps player y');
  if (s.mode === 'dialogue') {
    s = await api.dismissDialogue(label + ' npc bump');
  } else {
    assert.equal(s.mode, 'field', label + ': bumping NPC stays in field or opens dialogue');
    await api.tick(50, 4);
    s = await api.state();
    assert.equal(s.mode, 'field', label + ': still in field after blocked press');
    assert.equal(s.g.x, before.player.x, label + ': blocked press did not move player x');
    assert.equal(s.g.y, before.player.y, label + ': blocked press did not move player y');
  }
  assert.ok(!(s.g.x === before.ev.x && s.g.y === before.ev.y),
    label + ': player never enters logical NPC tile');
  return s;
}

async function stepPlayer(api, key, tx, ty, label) {
  const before = await api.state();
  assert.equal(before.mode, 'field', label + ': field before player step');
  await api.press(key);
  let s = await api.state();
  for (let i = 0; i < 12; i++) {
    await api.tick(50, 1);
    s = await api.state();
    if (s.mode !== 'field') throw new Error(label + ': player step changed mode to ' + s.mode);
    if (!s.move && s.g.x === tx && s.g.y === ty) return s;
  }
  throw new Error(label + ': player did not arrive at (' + tx + ',' + ty + '), got (' +
    s.g.x + ',' + s.g.y + ')');
}

/* Wrap the real TownProps.npc so every render call's anchor + transform is captured. */
async function installNpcSpy(api) {
  await api.page.evaluate(() => {
    if (window.__walkNpcSpyInstalled) return;
    const tp = window.TownProps;
    if (!tp || typeof tp.npc !== 'function') throw new Error('TownProps.npc unavailable');
    const orig = tp.npc;
    window.__walkNpcCalls = [];
    tp.npc = function (ctx, ev, x, y, t, lit) {
      let camX = null;
      let camY = null;
      try {
        if (ctx && typeof ctx.getTransform === 'function') {
          const m = ctx.getTransform();
          camX = m.e;
          camY = m.f;
        }
      } catch (e) { /* ignore */ }
      try {
        window.__walkNpcCalls.push({
          id: (ev && typeof ev.id === 'string') ? ev.id : null,
          x: Number(x), y: Number(y), t: Number(t),
          drawX: ev ? ev.drawX : undefined,
          drawY: ev ? ev.drawY : undefined,
          camX: camX, camY: camY
        });
      } catch (e) { /* ignore */ }
      return orig.apply(this, arguments);
    };
    window.__walkNpcSpyInstalled = true;
  });
}

async function sampleFrames(api, count, ms, targetId) {
  return await api.page.evaluate(({ count, ms, targetId }) => {
    const out = [];
    const clock = window.__WALK_CLOCK__;
    const b = window.__WALKING__;
    const calls = window.__walkNpcCalls || [];
    for (let i = 0; i < count; i++) {
      calls.length = 0;
      clock.tick(ms, 1);
      const err = window.__walkFrameError || null;
      if (err) window.__walkFrameError = null;
      const g = b.getGame();
      const evs = window.Atlas.events(g);
      const ev = evs.find((e) => e && e.id === targetId) || null;
      const targetCalls = calls.filter((c) => c.id === targetId);
      const call = targetCalls.length ? targetCalls[targetCalls.length - 1] : null;
      let tileWalk = null;
      let baseWalk = null;
      if (ev) {
        const t1 = window.Atlas.tile(g, ev.x, ev.y);
        const t2 = window.Atlas.tile(g, ev.x, ev.y, { ignoreNpc: true });
        tileWalk = !!(t1 && t1.walk);
        baseWalk = !!(t2 && t2.walk);
      }
      out.push({
        err: err,
        mode: b.getMode(),
        player: b.getPlayer(),
        ev: ev ? {
          id: ev.id, x: ev.x, y: ev.y,
          drawX: ev.drawX, drawY: ev.drawY, facing: ev.facing
        } : null,
        tileWalk: tileWalk,
        baseWalk: baseWalk,
        call: call ? {
          x: call.x, y: call.y, t: call.t,
          drawX: call.drawX, drawY: call.drawY,
          camX: call.camX, camY: call.camY
        } : null
      });
    }
    return out;
  }, { count: count, ms: ms, targetId: targetId });
}

function checkFrames(frames, label, targetId) {
  assert.ok(frames.length >= 60, label + ': enough sampled frames');
  let prev = null;
  let fractional = 0;
  let movingFrames = 0;
  let logicalSteps = 0;
  let path = 0;
  let maxJump = 0;
  let missingCall = 0;
  let cam0 = null;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    assert.equal(f.err, null, label + ': frame ' + i + ' page error: ' + f.err);
    assert.equal(f.mode, 'field', label + ': frame ' + i + ' remains in field mode');
    assert.ok(f.ev && f.ev.id === targetId, label + ': frame ' + i + ' target NPC active');
    const ev = f.ev;
    assert.ok(Number.isInteger(ev.x), label + ': frame ' + i + ' logical x integer (' + ev.x + ')');
    assert.ok(Number.isInteger(ev.y), label + ': frame ' + i + ' logical y integer (' + ev.y + ')');
    assert.ok(typeof ev.drawX === 'number' && Number.isFinite(ev.drawX),
      label + ': frame ' + i + ' drawX finite number (' + ev.drawX + ')');
    assert.ok(typeof ev.drawY === 'number' && Number.isFinite(ev.drawY),
      label + ': frame ' + i + ' drawY finite number (' + ev.drawY + ')');

    const fx = Math.abs(ev.drawX - Math.round(ev.drawX));
    const fy = Math.abs(ev.drawY - Math.round(ev.drawY));
    if (fx > 1e-4 || fy > 1e-4) fractional++;

    assert.equal(f.tileWalk, false,
      label + ': logical NPC tile (' + ev.x + ',' + ev.y + ') blocks collision at frame ' + i);
    assert.equal(f.baseWalk, true,
      label + ': underlying tile under NPC (' + ev.x + ',' + ev.y + ') is walkable at frame ' + i);
    assert.ok(!(f.player.x === ev.x && f.player.y === ev.y),
      label + ': player never shares logical NPC tile at frame ' + i);
    assert.ok(Math.hypot(ev.drawX - ev.x, ev.drawY - ev.y) <= 1.5,
      label + ': draw position stays near logical tile at frame ' + i +
      ' draw=(' + ev.drawX + ',' + ev.drawY + ') logical=(' + ev.x + ',' + ev.y + ')');

    if (!f.call) {
      missingCall++;
    } else {
      assert.ok(Number.isFinite(f.call.x) && Number.isFinite(f.call.y),
        label + ': frame ' + i + ' TownProps.npc coordinates finite');
      assert.ok(Number.isFinite(f.call.camX) && Number.isFinite(f.call.camY),
        label + ': frame ' + i + ' TownProps.npc transform readable');
      if (!cam0) cam0 = { x: f.call.camX, y: f.call.camY };
      assert.ok(Math.abs(f.call.camX - cam0.x) <= 0.01 && Math.abs(f.call.camY - cam0.y) <= 0.01,
        label + ': camera transform fixed at frame ' + i +
        ' got (' + f.call.camX + ',' + f.call.camY + ') expected (' + cam0.x + ',' + cam0.y + ')');
    }

    if (prev) {
      const step = Math.hypot(ev.drawX - prev.ev.drawX, ev.drawY - prev.ev.drawY);
      path += step;
      if (step > 1e-4) movingFrames++;
      if (step > maxJump) maxJump = step;

      const ldx = Math.abs(ev.x - prev.ev.x);
      const ldy = Math.abs(ev.y - prev.ev.y);
      assert.ok(ldx <= 1 && ldy <= 1 && (ldx + ldy) <= 1,
        label + ': logical NPC moves at most one cardinal tile per frame at frame ' + i +
        ' (' + prev.ev.x + ',' + prev.ev.y + ')->(' + ev.x + ',' + ev.y + ')');
      if (ldx + ldy === 1) logicalSteps++;
    }
    prev = f;
  }

  assert.equal(missingCall, 0,
    label + ': TownProps.npc was called for the target NPC on every rendered frame');
  assert.ok(fractional >= Math.max(5, Math.floor(frames.length * 0.1)),
    label + ': drawX/drawY expose fractional tile positions (' + fractional + '/' + frames.length + ' frames)');
  assert.ok(movingFrames >= 10,
    label + ': NPC draw position changes over multiple frames (' + movingFrames + ' moving frames)');
  assert.ok(path > 0.75,
    label + ': NPC makes real progress over samples (path=' + path.toFixed(3) + ' tiles)');
  assert.ok(maxJump <= 0.35,
    label + ': no draw position jumps between frames (max=' + maxJump.toFixed(4) + ' tiles)');
  assert.ok(logicalSteps >= 1,
    label + ': integer logical NPC position advances during sample (' + logicalSteps + ' logical steps)');

  /* Verify the sprite anchor follows drawX/drawY smoothly, allowing either
     pixel units (16 px per tile, current TownProps convention) or tile units. */
  let best = null;
  for (const scale of [16, 1]) {
    let maxErr = 0;
    let sumErr = 0;
    let maxCallJump = 0;
    let callPath = 0;
    let callMoves = 0;
    let prevCall = null;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (!f.call) continue;
      if (prevCall) {
        const pc = prevCall.call;
        const dcx = (f.call.x - pc.x) / scale;
        const dcy = (f.call.y - pc.y) / scale;
        const ddx = f.ev.drawX - prevCall.ev.drawX;
        const ddy = f.ev.drawY - prevCall.ev.drawY;
        const ex = Math.abs(dcx - ddx);
        const ey = Math.abs(dcy - ddy);
        maxErr = Math.max(maxErr, ex, ey);
        sumErr += ex + ey;
        const jump = Math.hypot(dcx, dcy);
        if (jump > 1e-5) callMoves++;
        callPath += jump;
        if (jump > maxCallJump) maxCallJump = jump;
      }
      prevCall = f;
    }
    if (!best || sumErr < best.sumErr) {
      best = { scale: scale, maxErr: maxErr, sumErr: sumErr, maxCallJump: maxCallJump, callPath: callPath, callMoves: callMoves };
    }
  }
  assert.ok(best, label + ': TownProps.npc sample data available');
  assert.ok(best.maxErr <= 0.15,
    label + ': TownProps.npc sprite coordinates follow drawX/drawY at scale ' + best.scale +
    ' (max delta error=' + best.maxErr.toFixed(4) + ' tiles)');
  assert.ok(best.callMoves >= 10 && best.callPath > 0.75,
    label + ': TownProps.npc anchor actually moves smoothly (path=' + best.callPath.toFixed(3) + ' tiles)');
  assert.ok(best.maxCallJump <= 0.35,
    label + ': TownProps.npc anchor has no tile jumps (max=' + best.maxCallJump.toFixed(4) + ' tiles)');
}

/* ------------------------------------------------------------------ *
 *  Scenarios
 * ------------------------------------------------------------------ */
const SCENARIOS = [
  {
    name: 'village Child smooth wander',
    label: 'village Child',
    mapId: 'village',
    eventId: 'village-child',
    neighborDx: 1,
    neighborDy: 0,
    preMoves: [
      { key: 'ArrowRight', tx: 4, ty: 16 },
      { key: 'ArrowRight', tx: 5, ty: 16 }
    ],
    sampleMove: { key: 'ArrowRight', tx: 6, ty: 16 }
  },
  {
    name: 'inn Cat smooth wander',
    label: 'inn Cat',
    mapId: 'inn',
    eventId: 'inn-cat',
    neighborDx: -1,
    neighborDy: 0,
    preMoves: [],
    sampleMove: { key: 'ArrowLeft', tx: 14, ty: 10 }
  },
  {
    name: 'warehouse Cat smooth wander',
    label: 'warehouse Cat',
    mapId: 'warehouse',
    eventId: 'warehouse-cat',
    neighborDx: 1,
    neighborDy: 0,
    preMoves: [
      { key: 'ArrowRight', tx: 14, ty: 10 },
      { key: 'ArrowRight', tx: 15, ty: 10 }
    ],
    sampleMove: { key: 'ArrowRight', tx: 16, ty: 10 }
  }
];

async function runScenario(page, pageErrors, scenario, log) {
  const api = pageApi(page, pageErrors);
  const info = await readContentSeed(api, scenario.mapId, scenario.eventId, scenario.neighborDx, scenario.neighborDy);
  assert.equal(info.eventX + scenario.neighborDx, info.seedX);
  const save = campaignFixture({
    map: info.mapId,
    x: info.seedX,
    y: info.seedY,
    facing: info.facing
  });
  await api.seed({ [SAVE_KEY]: save });
  let s = await api.state();
  assert.equal(s.mode, 'title', scenario.label + ': reload lands on title');
  assert.equal(s.hasSave, true, scenario.label + ': seeded save is continuable');
  log('seeded ' + info.mapId + ' at (' + info.seedX + ',' + info.seedY + ') near ' +
    info.eventId + ' (' + info.eventX + ',' + info.eventY + ', ' + info.motionKind + ')');

  s = await continueUnticked(api, scenario.label + ' continue');
  assert.equal(s.g.map, info.mapId, scenario.label + ': Continue restores map');
  assert.equal(s.g.x, info.seedX, scenario.label + ': Continue restores x');
  assert.equal(s.g.y, info.seedY, scenario.label + ': Continue restores y');

  s = await checkLogicalBlockAfterContinue(api, info, scenario.label);
  log('pressed into logical NPC tile at (' + info.eventX + ',' + info.eventY +
    '): player stayed at (' + s.g.x + ',' + s.g.y + ')');

  for (const move of (scenario.preMoves || [])) {
    s = await stepPlayer(api, move.key, move.tx, move.ty, scenario.label + ' pre-position');
  }
  await installNpcSpy(api);

  let frames = await sampleFrames(api, 30, 50, scenario.eventId);
  const beforeSampleMove = await api.state();
  await api.press(scenario.sampleMove.key);
  frames = frames.concat(await sampleFrames(api, 130, 50, scenario.eventId));
  const afterSampleMove = await api.state();
  assert.equal(afterSampleMove.mode, 'field', scenario.label + ': still field after sampled player move');
  assert.equal(afterSampleMove.g.x, scenario.sampleMove.tx, scenario.label + ': player reached sampled move x');
  assert.equal(afterSampleMove.g.y, scenario.sampleMove.ty, scenario.label + ': player reached sampled move y');
  assert.ok(frames.some((f) => f.player.x === scenario.sampleMove.tx && f.player.y === scenario.sampleMove.ty),
    scenario.label + ': player moved through frames while camera stayed fixed');
  assert.ok(frames.some((f) => f.player.x === beforeSampleMove.g.x && f.player.y === beforeSampleMove.g.y),
    scenario.label + ': sampled frames include player starting position');

  checkFrames(frames, scenario.label, scenario.eventId);
  const drawSamples = frames.filter((f) => f.ev &&
    (Math.abs(f.ev.drawX - Math.round(f.ev.drawX)) > 1e-4 ||
     Math.abs(f.ev.drawY - Math.round(f.ev.drawY)) > 1e-4)).length;
  log('verified ' + frames.length + ' frames: smooth fractional drawX/drawY (' +
    drawSamples + ' fractional), no jumps, integer collision tile blocked, ' +
    'TownProps.npc anchor tracked draw while player moved with fixed camera');
}

async function main() {
  const failures = [];
  const summary = [];
  let browser = null;
  try {
    browser = await launchBrowser();
    for (const scenario of SCENARIOS) {
      const trace = [];
      const log = (msg) => { trace.push(String(msg)); };
      let opened = null;
      try {
        opened = await openIsolatedPage(browser);
        await runScenario(opened.page, opened.pageErrors, scenario, log);
        if (opened.pageErrors.length) {
          throw new Error('pageerror: ' + opened.pageErrors.join(' | '));
        }
        summary.push({ name: scenario.name, ok: true, trace: trace });
        console.log('PASS - ' + scenario.name);
        for (const line of trace) console.log('    ' + line);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        const extra = opened && opened.pageErrors.length
          ? ' [pageerrors: ' + opened.pageErrors.join(' | ') + ']' : '';
        failures.push(scenario.name + ': ' + msg + extra);
        summary.push({ name: scenario.name, ok: false, trace: trace, error: msg });
        console.log('FAIL - ' + scenario.name + ': ' + msg + extra);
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

  console.log('\n=== WALKING INTEGRATION SUMMARY ===');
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
  console.error('walking.cjs fatal error:', err && err.stack ? err.stack : err);
  process.exit(1);
});
