#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — alternate campaign ("pass") browser acceptance test.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/pass.cjs [url]
 *
 * Default target: http://127.0.0.1:8764/
 * Any deployed URL can be supplied (for example https://tot.lodalite.com/).
 *
 * The test uses isolated headless Chromium and real keyboard input. Like
 * smoke.cjs, it intercepts field/campaign.js and field/fight.js in memory
 * only to add read-only state getters, and replaces requestAnimationFrame
 * with a virtual clock so movement, dialogue, battles and the ending beam
 * advance deterministically. It never mutates game state, wins a fight
 * without the real AdventureFight UI, or writes repo files.
 *
 * Covered route (?campaign=pass):
 *   dock -> locked/blocked mountain gate check -> ferry office -> Quinn's
 *   real battle trial -> pass reward -> mountain gate opens -> reused vault
 *   room -> chest reward (once only) -> beacon ending beam -> entry island.
 *
 * Isolation:
 *   A Driftwood save is created first in the same browser context. The pass
 *   campaign must not see or change it; after the pass run and a pass reload,
 *   Driftwood's Continue must restore its own untouched progress.
 */

const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_URL = 'http://127.0.0.1:8764/';
const SAVE_PREFIX = 'tot-island-v1:';
const PASS_KEY = SAVE_PREFIX + 'pass';
const DRIFTWOOD_KEY = SAVE_PREFIX + 'driftwood';
const KEY_FOR_DIR = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const DIRS = [
  ['up', 0, -1],
  ['down', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0]
];

function resolveTarget(arg) {
  if (!arg) return DEFAULT_URL;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(arg)) return arg;
  return pathToFileURL(path.resolve(process.cwd(), arg)).href;
}

function campaignUrl(base, id) {
  const u = new URL(base);
  if (id) u.searchParams.set('campaign', id);
  else u.searchParams.delete('campaign');
  return u.href;
}

function contentUrl(base, rel) {
  return new URL(rel, new URL('.', base)).href;
}

async function launchBrowser() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  candidates.push(null, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome',
    '/usr/bin/chromium', '/usr/bin/chromium-browser');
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

/* Virtual requestAnimationFrame / clock installed before page scripts run. */
function virtualClockInit() {
  'use strict';
  const clock = { now: 1000, nextId: 1, queue: new Map() };
  window.requestAnimationFrame = function (cb) {
    const id = clock.nextId++;
    clock.queue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = function (id) { clock.queue.delete(id); };
  try {
    Object.defineProperty(window.performance, 'now', {
      configurable: true,
      value: function () { return clock.now; }
    });
  } catch (e) { /* ignore */ }
  try { Date.now = function () { return clock.now; }; } catch (e) { /* ignore */ }
  window.__passClock = {
    tick: function (ms, frames) {
      const step = (typeof ms === 'number' && ms > 0) ? ms : 100;
      const count = (frames === undefined) ? 1 : Math.max(1, frames | 0);
      for (let i = 0; i < count; i++) {
        clock.now += step;
        const pending = Array.from(clock.queue.entries());
        clock.queue.clear();
        for (const entry of pending) {
          try { entry[1](clock.now); }
          catch (err) { window.__passFrameError = String((err && err.stack) || err); }
        }
      }
      return clock.now;
    }
  };
}

/* Read-only campaign state bridge injected in memory. */
const CAMPAIGN_BRIDGE_CODE = [
  '',
  '  /* __TOT_PASS_BRIDGE__ read-only state getter (test instrumentation only) */',
  '  Object.defineProperty(window, \'__TOT_PASS__\', {',
  '    value: Object.freeze({',
  '      getState: function () {',
  '        var snapG = null;',
  '        try { snapG = g ? JSON.parse(JSON.stringify(g)) : null; } catch (e) { snapG = null; }',
  '        return {',
  '          g: snapG,',
  '          mode: mode,',
  '          move: move ? { tx: move.tx, ty: move.ty, dir: move.dir } : null,',
  '          dialogue: dialogue ? { index: dialogue.index, pages: dialogue.pages.length, chars: dialogue.chars } : null,',
  '          titleChoice: titleChoice,',
  '          hasSave: hasSave,',
  '          activeFight: activeFight ? { uid: activeFight.uid, ids: activeFight.ids.slice() } : null,',
  '          lastReward: { xp: lastReward.xp || 0, gold: lastReward.gold || 0 },',
  '          beamElapsed: beamElapsed,',
  '          objective: g ? currentObjective() : \'\'',
  '        };',
  '      }',
  '    }),',
  '    writable: false,',
  '    configurable: false,',
  '    enumerable: false',
  '  });',
  ''
].join('\n');

function injectBridge(source) {
  const idx = source.lastIndexOf('})();');
  if (idx < 0) throw new Error('campaign.js closing IIFE not found');
  return source.slice(0, idx) + CAMPAIGN_BRIDGE_CODE + '\n' + source.slice(idx);
}

/* Read-only fight state bridge injected in memory. */
const FIGHT_BRIDGE_CODE = [
  '',
  '  /* __TOT_PASS_FIGHT__ read-only state getter (test instrumentation only) */',
  '  Object.defineProperty(window, \'__TOT_PASS_FIGHT__\', {',
  '    value: Object.freeze({',
  '      getState: function () {',
  '        var d = fight;',
  '        if (!d) return null;',
  '        var out = {',
  '          phase: d.phase || null,',
  '          stage: d.stage || null,',
  '          menuIndex: d.menuIndex,',
  '          round: d.round,',
  '          finished: !!d.finished,',
  '          autoMode: !!d.autoMode,',
  '          hint: Array.isArray(d.hint) ? d.hint.slice(0, 2).map(function (x) { return String(x); }) : null,',
  '          result: null',
  '        };',
  '        if (d.result && typeof d.result === \'object\') {',
  '          out.result = {',
  '            status: d.result.status,',
  '            xp: d.result.xp,',
  '            gold: d.result.gold,',
  '            drop: d.result.drop === undefined ? null : d.result.drop',
  '          };',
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

function injectFightBridge(source) {
  const idx = source.lastIndexOf('})(typeof window');
  if (idx < 0) throw new Error('fight.js closing IIFE not found');
  return source.slice(0, idx) + FIGHT_BRIDGE_CODE + '\n' + source.slice(idx);
}

function makeChecker() {
  let count = 0;
  return {
    check(cond, msg) {
      if (!cond) throw new Error('FAIL: ' + msg);
      count++;
    },
    get count() { return count; }
  };
}

async function main() {
  const target = resolveTarget(process.argv[2]);
  const driftUrl = campaignUrl(target, 'driftwood');
  const passUrl = campaignUrl(target, 'pass');
  const log = [];
  const checker = makeChecker();
  const check = checker.check;
  const record = (msg) => { log.push(String(msg)); };

  const browser = await launchBrowser();
  let context = null;
  let page = null;
  const failures = [];

  async function interceptScript(route, injector, fileName) {
    const reqUrl = route.request().url();
    try {
      let body;
      if (reqUrl.indexOf('file:') === 0) {
        body = require('fs').readFileSync(require('url').fileURLToPath(reqUrl.split(/[?#]/)[0]), 'utf8');
        await route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: injector(body) });
      } else {
        const resp = await route.fetch();
        body = await resp.text();
        const status = resp.status();
        if (status >= 400) throw new Error(fileName + ' HTTP ' + status);
        await route.fulfill({ status, contentType: 'application/javascript; charset=utf-8', body: injector(body) });
      }
    } catch (err) {
      await route.continue().catch(() => {});
      throw err;
    }
  }

  async function tick(ms, frames) {
    const err = await page.evaluate(([m, f]) => {
      const clock = window.__passClock;
      if (!clock) return 'virtual animation clock missing';
      clock.tick(m, f);
      const e = window.__passFrameError || null;
      window.__passFrameError = null;
      return e;
    }, [ms === undefined ? 100 : ms, frames === undefined ? 1 : frames]);
    if (err) throw new Error('animation frame error: ' + err);
  }

  async function bootCampaign(url, label) {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    try {
      await page.waitForFunction(
        () => !!window.__TOT_PASS__ && !!window.Book && !!window.BookDiagnostics &&
          window.BookDiagnostics.script === null && !!window.__TOT_PASS_FIGHT__,
        null,
        { polling: 50, timeout: 30000 }
      );
    } catch (err) {
      const diag = await page.evaluate(() => ({
        err: window.BookError && window.BookError.message,
        loadError: document.getElementById('load-error') && document.getElementById('load-error').textContent,
        diag: window.BookDiagnostics,
        hasCampaign: !!window.__TOT_PASS__,
        hasFight: !!window.__TOT_PASS_FIGHT__
      }));
      throw new Error(label + ': page did not boot: ' + JSON.stringify(diag));
    }
    await tick(100, 2);
    const diag = await page.evaluate(() => ({ errors: window.BookDiagnostics.errors || [], error: window.BookError && window.BookError.message }));
    if (diag.error || diag.errors.length) throw new Error(label + ': boot diagnostics: ' + JSON.stringify(diag));
  }

  async function state(label) {
    const s = await page.evaluate(() => {
      const b = window.__TOT_PASS__;
      return b && typeof b.getState === 'function' ? b.getState() : null;
    });
    if (!s) throw new Error((label || 'state') + ': campaign read-only bridge missing');
    return s;
  }

  async function fightState() {
    return await page.evaluate(() => {
      const b = window.__TOT_PASS_FIGHT__;
      return b && typeof b.getState === 'function' ? b.getState() : null;
    });
  }

  async function storageGet(key) {
    return await page.evaluate((k) => {
      try { return window.localStorage.getItem(k); } catch (e) { return null; }
    }, key);
  }

  async function pressKey(key) {
    await page.keyboard.press(key);
  }

  async function tapKey(key, ms) {
    await pressKey(key);
    await tick(ms === undefined ? 60 : ms, 1);
  }

  async function advanceDialogue(label) {
    let guard = 0;
    while (true) {
      const s = await state(label + ' dialogue');
      if (s.mode !== 'dialogue') break;
      guard++;
      if (guard > 400) throw new Error(label + ': dialogue did not close');
      await tapKey('e', 50);
    }
  }

  async function selectTitleContinue() {
    let s = await state('title');
    let guard = 0;
    while (s.titleChoice !== 0 && guard < 5) {
      await tapKey(s.hasSave ? 'ArrowDown' : 'ArrowUp', 40);
      s = await state('title continue');
      guard++;
    }
    if (s.titleChoice !== 0) throw new Error('Could not select Continue on title (choice=' + s.titleChoice + ')');
  }

  async function startGameFlow(label) {
    let s = await state(label + ' boot');
    if (s.mode !== 'title') throw new Error(label + ': expected title mode, got ' + s.mode);
    if (s.hasSave) {
      let guard = 0;
      while (s.titleChoice !== 1 && guard < 5) {
        await tapKey('ArrowDown', 40);
        s = await state(label + ' title new game');
        guard++;
      }
      if (s.titleChoice !== 1) throw new Error(label + ': could not select New Game');
      await pressKey('Enter');
      await tick(70, 1);
      s = await state(label + ' after new enter');
      if (s.mode === 'confirm') {
        await tapKey('e', 70);
        s = await state(label + ' after confirm');
      }
    } else {
      await pressKey('Enter');
      await tick(70, 1);
      s = await state(label + ' after enter');
      if (s.mode === 'confirm') {
        await tapKey('e', 70);
        s = await state(label + ' after confirm');
      }
    }
    if (s.mode === 'dialogue') {
      await advanceDialogue(label + ' intro');
      s = await state(label + ' intro done');
    }
    if (s.mode !== 'field') throw new Error(label + ': new game did not enter field (mode=' + s.mode + ')');
    if (!s.g) throw new Error(label + ': no game state after new game');
    return s;
  }

  async function continueGameFlow(label) {
    let s = await state(label + ' title');
    if (s.mode !== 'title') throw new Error(label + ': expected title mode, got ' + s.mode);
    if (!s.hasSave) throw new Error(label + ': expected hasSave=true');
    await selectTitleContinue();
    await pressKey('Enter');
    await tick(80, 1);
    s = await state(label + ' continued');
    if (s.mode === 'confirm') throw new Error(label + ': Continue opened overwrite confirmation');
    if (s.mode !== 'field') throw new Error(label + ': Continue did not enter field (mode=' + s.mode + ')');
    if (!s.g) throw new Error(label + ': no state after Continue');
    return s;
  }

  /* Read walkability from the live Atlas/Book for the current state. */
  async function walkGrid(label) {
    const info = await page.evaluate(() => {
      const st = window.__TOT_PASS__.getState();
      const g = st.g;
      const map = window.Book.maps[g.map];
      const h = map.rows.length;
      let w = 0;
      for (const r of map.rows) w = Math.max(w, String(r).length);
      const walk = new Array(w * h).fill(0);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let t = null;
          try { t = window.Atlas.tile(g, x, y); } catch (e) { t = null; }
          walk[y * w + x] = (t && t.walk === true) ? 1 : 0;
        }
      }
      return { w, h, walk, map: g.map, x: g.x, y: g.y };
    });
    if (!info || info.map !== (await state(label)).g.map) {
      throw new Error(label + ': grid map mismatch');
    }
    return info;
  }

  function bfsTo(grid, sx, sy, goalFn) {
    const start = sy * grid.w + sx;
    if (sx < 0 || sx >= grid.w || sy < 0 || sy >= grid.h) return null;
    const prev = new Int32Array(grid.w * grid.h).fill(-1);
    const prevDir = new Array(grid.w * grid.h).fill(null);
    const q = [start];
    prev[start] = start;
    let head = 0;
    let goal = -1;
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % grid.w;
      const cy = (cur / grid.w) | 0;
      if (goalFn(cx, cy)) { goal = cur; break; }
      for (const [dir, dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= grid.w || ny < 0 || ny >= grid.h) continue;
        const ni = ny * grid.w + nx;
        if (prev[ni] !== -1 || !grid.walk[ni]) continue;
        prev[ni] = cur;
        prevDir[ni] = dir;
        q.push(ni);
      }
    }
    if (goal < 0) return null;
    const steps = [];
    let cur = goal;
    while (cur !== start) {
      steps.push({ x: cur % grid.w, y: (cur / grid.w) | 0, dir: prevDir[cur] });
      cur = prev[cur];
    }
    steps.reverse();
    return steps;
  }

  async function moveOne(dir, tx, ty, label) {
    const before = await state(label + ' before');
    if (before.mode !== 'field') throw new Error(label + ': not in field before move (mode=' + before.mode + ')');
    if (before.g.x === tx && before.g.y === ty) return before;
    const fromMap = before.g.map;
    const fx = before.g.x, fy = before.g.y;
    await pressKey(KEY_FOR_DIR[dir]);
    await tick(100, 2);
    let after = await state(label + ' after');
    if (after.g.map !== fromMap) {
      throw new Error(label + ': map changed from ' + fromMap + ' to ' + after.g.map + ' moving ' + dir);
    }
    if (after.mode === 'dialogue') throw new Error(label + ': unexpected dialogue moving to (' + tx + ',' + ty + ')');
    if (after.mode === 'fight') throw new Error(label + ': unexpected battle moving to (' + tx + ',' + ty + ')');
    if (after.mode !== 'field' || after.move) {
      await tick(100, 2);
      after = await state(label + ' after extra tick');
    }
    if (after.mode !== 'field' || after.move) {
      throw new Error(label + ': move did not settle at (' + tx + ',' + ty + ') (mode=' + after.mode + ', moving=' + !!after.move + ')');
    }
    if (after.g.x !== tx || after.g.y !== ty) {
      throw new Error(label + ': move ' + dir + ' from (' + fx + ',' + fy + ') landed on (' + after.g.x + ',' + after.g.y + ') instead of (' + tx + ',' + ty + ')');
    }
    return after;
  }

  async function walkTo(tx, ty, label) {
    for (let guard = 0; guard < 8; guard++) {
      const s = await state(label);
      if (s.g.x === tx && s.g.y === ty) return s;
      const grid = await walkGrid(label);
      const steps = bfsTo(grid, s.g.x, s.g.y, (x, y) => x === tx && y === ty);
      if (!steps) throw new Error(label + ': no walkable path on ' + grid.map + ' from (' + s.g.x + ',' + s.g.y + ') to (' + tx + ',' + ty + ')');
      for (const step of steps) await moveOne(step.dir, step.x, step.y, label);
      const after = await state(label + ' arrived');
      if (after.g.x === tx && after.g.y === ty) return after;
    }
    throw new Error(label + ': walkTo (' + tx + ',' + ty + ') did not converge');
  }

  /* Walk to a walkable tile orthogonally adjacent to (tx,ty), return dir facing it. */
  async function walkAdjacentTo(tx, ty, label) {
    const s = await state(label);
    const grid = await walkGrid(label);
    const steps = bfsTo(grid, s.g.x, s.g.y, (x, y) => Math.abs(x - tx) + Math.abs(y - ty) === 1);
    if (!steps) throw new Error(label + ': no walkable tile adjacent to (' + tx + ',' + ty + ') on ' + grid.map);
    for (const step of steps) await moveOne(step.dir, step.x, step.y, label);
    const cur = await state(label + ' adjacent');
    if (Math.abs(cur.g.x - tx) + Math.abs(cur.g.y - ty) !== 1) {
      throw new Error(label + ': expected adjacent to (' + tx + ',' + ty + '), at (' + cur.g.x + ',' + cur.g.y + ')');
    }
    let dir = null;
    for (const [name, dx, dy] of DIRS) {
      if (cur.g.x + dx === tx && cur.g.y + dy === ty) { dir = name; break; }
    }
    if (!dir) throw new Error(label + ': cannot face target');
    return { state: cur, dir };
  }

  async function bumpEvent(tx, ty, label) {
    const at = await walkAdjacentTo(tx, ty, label);
    const before = at.state;
    await pressKey(KEY_FOR_DIR[at.dir]);
    await tick(60, 1);
    const after = await state(label + ' triggered');
    if (after.g.map !== before.g.map && after.mode === 'field') return { before, after, dir: at.dir, mapChanged: true };
    if (after.mode === 'field' && !after.move && after.g.x === before.g.x && after.g.y === before.g.y && !after.activeFight) {
      // No event triggered (e.g. repeat interaction with a now-inactive event).
      return { before, after, dir: at.dir, mapChanged: false, noEvent: true };
    }
    return { before, after, dir: at.dir, mapChanged: after.g.map !== before.g.map };
  }

  /* Drive the real AdventureFight battle through Auto UI controls only. */
  async function driveBattle(label) {
    let cs = await state(label + ' battle start');
    if (cs.mode !== 'fight') throw new Error(label + ': expected fight mode, got ' + cs.mode);
    const session = cs.activeFight ? { uid: cs.activeFight.uid, ids: cs.activeFight.ids.slice() } : null;
    if (!session || !session.ids.length) throw new Error(label + ': fight started without activeFight session');
    let result = null;
    let rounds = 0;
    let warnings = 0;
    let autoSelections = 0;
    let commits = 0;
    let dismissals = 0;
    let guard = 0;
    let lastPhase = '';
    let lastStage = '';
    while (true) {
      guard++;
      if (guard > 40000) throw new Error(label + ': battle did not finish (phase=' + lastPhase + ', stage=' + lastStage + ')');
      const st = await fightState();
      if (!st) throw new Error(label + ': fight state bridge missing');
      lastPhase = String(st.phase || '');
      lastStage = String(st.stage || '');
      if (st.finished) break;
      if (typeof st.round === 'number' && st.round > rounds) rounds = st.round;
      if (st.phase === 'result') {
        result = st.result ? {
          status: st.result.status,
          xp: st.result.xp || 0,
          gold: st.result.gold || 0,
          drop: st.result.drop === undefined ? null : st.result.drop
        } : null;
        await pressKey('e');
        await tick(60, 1);
        dismissals++;
        const fin = await fightState();
        if (fin && fin.finished) break;
        if (dismissals >= 4) throw new Error(label + ': result modal did not dismiss');
        continue;
      }
      if (st.phase === 'resolve') {
        await tick(100, 10);
        continue;
      }
      if (st.phase === 'command') {
        if (st.stage === 'menu') {
          if (st.hint && st.hint.length && String(st.hint[0]).indexOf('AUTO STOPPED') === 0) warnings++;
          if (st.menuIndex !== 5) {
            await pressKey('ArrowDown');
            await tick(50, 1);
            continue;
          }
          await pressKey('e');
          await tick(50, 1);
          autoSelections++;
          const sel = await fightState();
          if (!sel) throw new Error(label + ': fight state missing after Auto select');
          if (sel.phase === 'command' && sel.stage === 'review') {
            await pressKey('e');
            await tick(50, 1);
            commits++;
          }
          continue;
        }
        if (st.stage === 'review') {
          await pressKey('e');
          await tick(50, 1);
          commits++;
          continue;
        }
        await pressKey('Escape');
        await tick(50, 1);
        continue;
      }
      await tick(100, 5);
    }
    if (!result) {
      const fin = await fightState();
      if (fin && fin.result) result = { status: fin.result.status, xp: fin.result.xp || 0, gold: fin.result.gold || 0 };
    }
    if (!result) result = { status: 'unknown', xp: 0, gold: 0 };
    record(label + ': real battle [' + session.uid + '] ' + session.ids.join(',') + ' -> ' + result.status +
      ' +' + result.xp + 'xp +' + result.gold + 'g rounds=' + rounds + ' warnings=' + warnings);
    if (result.status !== 'victory') throw new Error(label + ': battle ended in ' + result.status);
    if (autoSelections < 1 || commits < 1 || dismissals < 1) {
      throw new Error(label + ': battle not driven through real Auto/commit/dismiss controls');
    }
    let after = await state(label + ' after battle');
    if (session.uid) {
      if (!after.g.won || !after.g.won[session.uid]) throw new Error(label + ': won.' + session.uid + ' not committed on victory');
    }
    return { session, result, state: after, warnings, rounds };
  }

  function sameItems(a, b) {
    const ak = Object.keys(a || {}).sort();
    const bk = Object.keys(b || {}).sort();
    if (ak.join(',') !== bk.join(',')) return false;
    for (const k of ak) if (a[k] !== b[k]) return false;
    return true;
  }

  try {
    context = await browser.newContext({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });
    await context.addInitScript(virtualClockInit);
    await context.route(/\/field\/campaign\.js(?:[?#]|$)/, async (route) => {
      await interceptScript(route, injectBridge, 'campaign.js');
    });
    await context.route(/\/field\/fight\.js(?:[?#]|$)/, async (route) => {
      await interceptScript(route, injectFightBridge, 'fight.js');
    });
    page = await context.newPage();
    page.on('pageerror', (err) => failures.push('pageerror: ' + String((err && err.message) || err)));

    record('target: ' + target);

    /* ================================================================
     * Phase 1 — Create an independent Driftwood save in this context.
     * ================================================================ */
    await bootCampaign(driftUrl, 'driftwood');
    let bookD = await page.evaluate(() => ({
      id: window.Book.manifest.id,
      maps: Object.keys(window.Book.maps),
      entry: window.Book.manifest.entry,
      lightFlag: window.Book.manifest.lightFlag,
      atlas: ['test', 'tile', 'events', 'spawn'].every((k) => typeof window.Atlas[k] === 'function'),
      arts: [window.VillageArt, window.IslandArt, window.TowerArt].every((a) => a && typeof a.draw === 'function')
    }));
    check(bookD.id === 'driftwood', 'driftwood Book.manifest.id');
    check(bookD.atlas, 'driftwood Atlas API present');
    check(bookD.arts, 'driftwood renderers present');
    let s = await state('driftwood boot');
    check(s.mode === 'title' && !s.hasSave, 'driftwood starts at title with no save');
    s = await startGameFlow('driftwood');
    check(s.g.map === 'village' && s.g.x === 12 && s.g.y === 24, 'driftwood new game spawns at village pier (12,24)');
    check(s.g.stage === 'arrive' && s.g.flags && !s.g.flags.questAccepted, 'driftwood starts before accepting quest');
    const marenAt = await walkAdjacentTo(12, 14, 'driftwood Maren');
    await pressKey(KEY_FOR_DIR[marenAt.dir]);
    await tick(60, 1);
    s = await state('driftwood Maren talk');
    check(s.mode === 'dialogue', 'driftwood Maren opens dialogue');
    await advanceDialogue('driftwood Maren');
    s = await state('driftwood after Maren');
    check(s.mode === 'field' && s.g.map === 'village', 'driftwood returns to field after Maren');
    check(s.g.stage === 'accepted' && s.g.flags.questAccepted === true, 'driftwood Maren accepts quest');
    const driftRawBefore = await storageGet(DRIFTWOOD_KEY);
    check(!!driftRawBefore, 'driftwood save exists under campaign-bound key');
    const driftSaved = JSON.parse(driftRawBefore);
    check(driftSaved.v === 1 && driftSaved.campaign === 'driftwood', 'driftwood save is versioned and campaign-bound');
    check(!(await storageGet(PASS_KEY)), 'pass save does not exist before pass run');
    const driftwoodBefore = JSON.parse(JSON.stringify(s.g));
    record('driftwood baseline: village (' + s.g.x + ',' + s.g.y + ') stage=' + s.g.stage +
      ' flags=' + JSON.stringify(s.g.flags) + ' gold=' + s.g.gold + ' xp=' + s.g.xp +
      ' save=' + driftRawBefore.length + ' chars');

    /* ================================================================
     * Phase 2 — Run the alternate "pass" campaign from scratch.
     * ================================================================ */
    await bootCampaign(passUrl, 'pass');
    s = await state('pass boot');
    check(s.mode === 'title', 'pass boots to title');
    check(s.hasSave === false, 'pass title ignores the Driftwood save in the same origin');
    const bookP = await page.evaluate(() => {
      const m = window.Book.manifest;
      const maps = window.Book.maps;
      const api = window.Atlas;
      return {
        id: m.id,
        entry: m.entry,
        recovery: m.recovery,
        mapIds: m.maps,
        bookMaps: Object.keys(maps),
        catalog: !!(window.Book.catalog && window.Book.catalog.items && window.Book.catalog.enemies),
        questItems: m.questItems,
        lightFlag: m.lightFlag,
        objectives: Array.isArray(m.objectives) && m.objectives.length,
        atlasFns: ['test', 'tile', 'events', 'spawn'].every((k) => typeof api[k] === 'function'),
        canvas: (() => { const c = document.getElementById('game'); return c && c.width === 256 && c.height === 240; })(),
        renderers: !!(window.IslandArt && typeof window.IslandArt.draw === 'function' &&
          window.TowerArt && typeof window.TowerArt.draw === 'function' &&
          window.VillageArt && typeof window.VillageArt.draw === 'function'),
        profiles: Object.fromEntries(Object.entries(maps).map(([id, map]) => [id, map.profile])),
        themes: Object.fromEntries(Object.entries(maps).map(([id, map]) => [id, map.theme])),
        officeTemplate: maps.pass_island.templates && maps.pass_island.templates.cottage,
        ferryBuilding: maps.pass_island.buildings && maps.pass_island.buildings[0],
        events: Object.fromEntries(Object.entries(maps).map(([id, map]) => [id, (map.events || []).map((e) => e.id)]))
      };
    });
    check(bookP.id === 'pass', 'pass Book.manifest.id is pass');
    check(bookP.bookMaps.join(',') === 'pass_island,pass_office,pass_vault', 'pass loads its 3 maps');
    check(bookP.catalog, 'pass Book.catalog loaded');
    check(bookP.atlasFns, 'window.Atlas API present in pass');
    check(bookP.canvas, 'canvas is 256x240');
    check(bookP.renderers, 'VillageArt/IslandArt/TowerArt renderers present');
    check(bookP.entry.map === 'pass_island' && bookP.entry.spawn === 'dock', 'pass entry is pass_island/dock');
    check(bookP.profiles.pass_island === 'overworld' && bookP.profiles.pass_office === 'local' && bookP.profiles.pass_vault === 'tower', 'pass map profiles');
    check(bookP.themes.pass_vault === 'f1', 'pass vault uses f1 theme');
    check(Array.isArray(bookP.questItems) && bookP.questItems.indexOf('pass') >= 0, 'pass manifest declares questItems pass');
    check(bookP.lightFlag === 'passBeaconLit', 'pass lightFlag is passBeaconLit');
    check(bookP.officeTemplate && bookP.officeTemplate.art === 'cottage' && bookP.officeTemplate.w === 5 && bookP.officeTemplate.h === 4, 'pass reuses cottage template');
    check(bookP.ferryBuilding && bookP.ferryBuilding.id === 'pass_ferryOffice' && bookP.ferryBuilding.template === 'cottage', 'ferry office is a cottage instance');
    check(bookP.events.pass_island.includes('pass_gate') && bookP.events.pass_office.includes('pass_quinn') &&
      bookP.events.pass_vault.includes('pass_vaultBeacon') && bookP.events.pass_vault.includes('pass_vaultChest'),
      'pass events present with distinct IDs');
    const autoReturn = await page.evaluate(() => window.Atlas.spawn('pass_island', 'return-pass_ferryOffice'));
    check(autoReturn && autoReturn.x === 7 && autoReturn.y === 17 && autoReturn.facing === 'down',
      'auto return-pass_ferryOffice resolves one below door facing down');
    const passBeforeRaw = await storageGet(PASS_KEY);
    check(passBeforeRaw === null, 'pass has no save before new game');

    s = await startGameFlow('pass');
    check(s.g.map === 'pass_island' && s.g.x === 6 && s.g.y === 21 && s.g.facing === 'up', 'pass new game spawns at dock (6,21)');
    check(s.g.flags && Object.keys(s.g.flags).length === 0 && Object.keys(s.g.won || {}).length === 0, 'pass new game starts with clean flags/won');
    check(Number(s.g.items.pass || 0) === 0, 'pass new game does not start holding pass');
    check(s.objective.indexOf('ferry office') >= 0, 'pass initial objective points to ferry office');
    record('pass new game: pass_island dock (6,21), objective="' + s.objective.replace(/\n/g, ' ') + '"');

    /* Gate is locked before the pass: real bump from the south bank. */
    const gatePre = await page.evaluate(() => {
      const g = window.__TOT_PASS__.getState().g;
      return {
        walk: window.Atlas.tile(g, 15, 10).walk,
        active: window.Atlas.events(g).some((e) => e.id === 'pass_gate')
      };
    });
    check(gatePre.walk === false && gatePre.active, 'mountain gate blocks the path before pass');
    let bump = await bumpEvent(15, 10, 'blocked mountain gate');
    check(bump.after.mode === 'dialogue' && bump.after.g.map === 'pass_island', 'blocked mountain gate explains itself');
    await advanceDialogue('blocked mountain gate');
    s = await state('after blocked gate');
    check(s.mode === 'field' && s.g.map === 'pass_island' && !s.g.flags.passGateOpen && Number(s.g.items.pass || 0) === 0,
      'blocked gate does not open or grant pass');
    check((s.g.x === 15 && s.g.y === 11), 'player remains on south bank after blocked gate');
    record('mountain gate held before pass at south bank (15,11)');

    /* Enter the ferry office (cottage door at 7,16). */
    bump = await bumpEvent(7, 16, 'ferry office door');
    s = bump.after;
    check(bump.mapChanged && s.mode === 'field' && s.g.map === 'pass_office', 'bumping cottage door enters pass_office');
    check(s.g.x === 7 && s.g.y === 9 && s.g.facing === 'up', 'pass_office spawn south is (7,9) facing up');
    record('entered ferry office (pass_office) at (7,9)');

    /* Talk to Quinn: real battle first, then pass + flag + say on victory. */
    const quinnBump = await bumpEvent(7, 4, 'Quinn');
    s = quinnBump.after;
    check(s.mode === 'fight', 'talking to Quinn starts battle before rewards');
    check(s.activeFight && s.activeFight.uid === 'pass_trial' && s.activeFight.ids.join(',') === 'slime,rat',
      'Quinn triggers pass_trial with slime,rat');
    check(Number(s.g.items.pass || 0) === 0 && !s.g.flags.passGranted, 'pass not granted before battle victory');
    const battle = await driveBattle('Quinn trial');
    s = battle.state;
    check(s.mode === 'dialogue', 'post-battle say effect opens dialogue');
    if (s.mode === 'dialogue') await advanceDialogue('Quinn reward');
    s = await state('after Quinn reward');
    check(s.mode === 'field' && s.g.map === 'pass_office', 'Quinn reward returns to pass_office field');
    check(Number(s.g.items.pass || 0) === 1, 'pass obtained after winning trial');
    check(s.g.flags.passGranted === true, 'passGranted set after winning trial');
    check(s.g.won && s.g.won.pass_trial === true, 'won.pass_trial committed after victory');
    check(s.objective.indexOf('mountain gate') >= 0, 'objective updates to mountain gate after pass');
    record('Quinn trial won: pass=1, flags=' + JSON.stringify(s.g.flags) + ' gold=' + s.g.gold + ' xp=' + s.g.xp +
      ' level=' + s.g.level);

    /* Leave the ferry office via its south exit event, landing at auto return. */
    await walkTo(7, 9, 'office exit walk');
    await pressKey('ArrowDown');
    await tick(70, 1);
    s = await state('left office');
    check(s.mode === 'field' && s.g.map === 'pass_island' && s.g.x === 7 && s.g.y === 17 && s.g.facing === 'down',
      'leaving office returns one below cottage door facing down');
    record('left office via auto spawn return-pass_ferryOffice (7,17) facing down');

    /* Open the mountain gate with the pass: pass consumed, flag set, path walkable. */
    bump = await bumpEvent(15, 10, 'mountain gate');
    check(bump.after.mode === 'dialogue', 'showing pass opens gate dialogue');
    await advanceDialogue('mountain gate');
    s = await state('after gate open');
    check(s.g.map === 'pass_island' && s.mode === 'field', 'still on pass_island after gate opens');
    check(s.g.flags.passGateOpen === true, 'passGateOpen flag set');
    check(Number(s.g.items.pass || 0) === 0, 'pass consumed at mountain gate');
    const gatePost = await page.evaluate(() => {
      const g = window.__TOT_PASS__.getState().g;
      return {
        walk: window.Atlas.tile(g, 15, 10).walk,
        active: window.Atlas.events(g).some((e) => e.id === 'pass_gate')
      };
    });
    check(gatePost.walk === true && gatePost.active === false, 'mountain gate tile becomes walkable after opening');
    check(s.objective.indexOf('vault') >= 0, 'objective updates to vault after gate');
    record('mountain gate opened: pass consumed, passGateOpen=true, tile walkable');

    /* Walk the mountain route through the opened gate to the vault stairs at (15,4). */
    await walkTo(15, 5, 'mountain route');
    s = await state('at vault door');
    check(s.g.x === 15 && s.g.y === 5, 'walked through opened gate to north side (15,5)');
    await pressKey('ArrowUp');
    await tick(70, 1);
    s = await state('entered vault');
    check(s.mode === 'field' && s.g.map === 'pass_vault' && s.g.x === 9 && s.g.y === 18 && s.g.facing === 'up',
      'vault stairs enter pass_vault at south (9,18) facing up');
    record('mountain route crossed opened gate; entered pass_vault at (9,18)');

    /* Verify the vault is the reused f1 room layout with a different reward. */
    const reuse = await page.evaluate(async (f1Url) => {
      const res = await fetch(f1Url);
      if (!res.ok) return { error: 'HTTP ' + res.status };
      const f1 = await res.json();
      const pv = window.Book.maps.pass_vault;
      const f1c = (f1.events || []).find((e) => e.id === 'f1_c1');
      const pvc = (pv.events || []).find((e) => e.id === 'pass_vaultChest');
      return {
        rowsEqual: JSON.stringify(f1.rows) === JSON.stringify(pv.rows),
        dims: pv.rows.length + 'x' + pv.rows[0].length,
        idsDiffer: f1.id !== pv.id,
        f1Chest: f1c ? JSON.stringify(f1c.cases) : null,
        passChest: pvc ? JSON.stringify(pvc.cases) : null,
        eventsDistinct: (pv.events || []).every((e) => !(f1.events || []).some((x) => x.id === e.id))
      };
    }, contentUrl(target, 'content/driftwood/f1.json'));
    check(!reuse.error, 'driftwood f1 content reachable to compare reused room');
    check(reuse.rowsEqual && reuse.dims === '20x20', 'pass_vault reuses f1 20x20 room rows');
    check(reuse.idsDiffer && reuse.eventsDistinct, 'pass_vault has distinct map/event IDs from f1');
    check(reuse.f1Chest !== reuse.passChest && reuse.f1Chest && reuse.passChest && reuse.f1Chest.indexOf('potion') >= 0 &&
      reuse.passChest.indexOf('greater') >= 0 && reuse.passChest.indexOf('gold') >= 0,
      'pass_vault chest gives a different reward from f1');
    record('reused room verified: pass_vault rows match f1 but IDs/rewards differ');

    /* Open the vault chest at (12,16): greater potion + 50 gold, once only. */
    const beforeChest = await state('before chest');
    const greaterBefore = Number(beforeChest.g.items.greater || 0);
    const goldBefore = beforeChest.g.gold;
    bump = await bumpEvent(12, 16, 'vault chest');
    s = bump.after;
    check(s.mode === 'dialogue', 'vault chest opens with reward dialogue');
    await advanceDialogue('vault chest');
    s = await state('after vault chest');
    check(s.mode === 'field' && s.g.flags.passVaultChest === true, 'passVaultChest flag set');
    check(Number(s.g.items.greater || 0) === greaterBefore + 1, 'chest grants exactly one greater potion');
    check(s.g.gold === goldBefore + 50, 'chest grants exactly 50 gold');
    const chestTile = await page.evaluate(() => {
      const g = window.__TOT_PASS__.getState().g;
      return { walk: window.Atlas.tile(g, 12, 16).walk, active: window.Atlas.events(g).some((e) => e.id === 'pass_vaultChest') };
    });
    check(chestTile.walk === true && chestTile.active === false, 'opened chest event is removed and tile walkable');
    await pressKey('e');
    await tick(50, 1);
    s = await state('chest repeat interact');
    check(s.mode === 'field' && s.g.gold === goldBefore + 50 && Number(s.g.items.greater || 0) === greaterBefore + 1,
      'repeat interact does not duplicate chest reward');
    record('vault chest reward: +1 greater, +50 gold, repeat blocked; flags=' + JSON.stringify(s.g.flags));

    /* Wake the beacon at (9,2): ending beam then return to entry island dock. */
    bump = await bumpEvent(9, 2, 'vault beacon');
    s = bump.after;
    check(s.mode === 'beam', 'beacon starts ending beam');
    check(s.g.flags.passBeaconLit === true, 'ending sets lightFlag passBeaconLit');
    check(s.g.map === 'pass_island' && s.g.x === 6 && s.g.y === 21 && s.g.facing === 'up',
      'ending moves party to manifest entry pass_island dock');
    check(s.objective.indexOf('beacon') >= 0, 'objective updates to beacon lit');
    const beamStart = s.beamElapsed;
    await tick(100, 6);
    s = await state('beam mid');
    check(s.mode === 'beam' && s.beamElapsed > beamStart, 'ending beam animates before reward');
    await pressKey('e');
    await tick(60, 1);
    s = await state('beam skipped');
    check(s.mode === 'reward', 'real A/E skips ending beam to reward panel');
    await pressKey('e');
    await tick(60, 1);
    s = await state('ending done');
    check(s.mode === 'field' && s.g.map === 'pass_island' && s.g.x === 6 && s.g.y === 21,
      'closing ending reward returns to entry island dock field');
    const passFinished = JSON.parse(JSON.stringify(s.g));
    const passRawFinished = await storageGet(PASS_KEY);
    const savedPass = JSON.parse(passRawFinished);
    check(!!passRawFinished && savedPass.campaign === 'pass' && savedPass.v === 1, 'pass save written and campaign-bound');
    check(savedPass.map === 'pass_island' && savedPass.flags.passBeaconLit === true &&
      savedPass.flags.passGateOpen === true && savedPass.flags.passVaultChest === true &&
      savedPass.won.pass_trial === true && Number(savedPass.items.pass || 0) === 0,
      'pass save persists pass route state');
    record('pass ending complete: beam -> reward -> pass_island dock (6,21), flag passBeaconLit=true, ' +
      'gold=' + passFinished.gold + ' xp=' + passFinished.xp + ' level=' + passFinished.level + ' save=' + passRawFinished.length + ' chars');

    /* Driftwood save must be byte-for-byte untouched by the pass run. */
    const driftRawAfterPass = await storageGet(DRIFTWOOD_KEY);
    check(driftRawAfterPass === driftRawBefore, 'pass campaign did not alter Driftwood save bytes');
    record('isolation: Driftwood save bytes unchanged after full pass run');

    /* Reload pass and Continue: completed state restored without replay/duplication. */
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(
      () => !!window.__TOT_PASS__ && !!window.Book && !!window.BookDiagnostics &&
        window.BookDiagnostics.script === null && !!window.__TOT_PASS_FIGHT__,
      null, { polling: 50, timeout: 30000 }
    );
    await tick(100, 2);
    s = await state('pass reloaded title');
    check(s.mode === 'title' && s.hasSave === true, 'pass reload title hasSave');
    s = await continueGameFlow('pass reload');
    check(s.g.map === 'pass_island' && s.g.x === 6 && s.g.y === 21, 'pass Continue restores island dock position');
    check(s.g.flags.passBeaconLit === true && s.g.flags.passGateOpen === true && s.g.flags.passVaultChest === true &&
      s.g.flags.passGranted === true, 'pass Continue restores all route flags');
    check(s.g.won && s.g.won.pass_trial === true, 'pass Continue restores won.pass_trial');
    check(s.g.gold === passFinished.gold && s.g.xp === passFinished.xp && s.g.level === passFinished.level,
      'pass Continue restores gold/xp/level');
    check(sameItems(s.g.items, passFinished.items), 'pass Continue restores inventory');
    check(!s.g.flags.questAccepted && Number(s.g.items.offering || 0) === 0, 'pass save carries no Driftwood progress');
    record('pass reload Continue verified: pass_island dock, all flags/won/items/rewards preserved');

    /* ================================================================
     * Phase 3 — Driftwood save still independent after pass reload.
     * ================================================================ */
    await bootCampaign(driftUrl, 'driftwood');
    s = await state('driftwood return title');
    check(s.mode === 'title' && s.hasSave === true, 'Driftwood title still sees its own save');
    s = await continueGameFlow('driftwood return');
    check(s.g.map === driftwoodBefore.map && s.g.x === driftwoodBefore.x && s.g.y === driftwoodBefore.y &&
      s.g.facing === driftwoodBefore.facing, 'Driftwood Continue restores its own map/position/facing');
    check(s.g.stage === driftwoodBefore.stage && s.g.stage === 'accepted', 'Driftwood Continue restores stage accepted');
    check(s.g.flags.questAccepted === true && !s.g.flags.passBeaconLit && !s.g.flags.passGateOpen &&
      !s.g.flags.passGranted && !s.g.flags.passVaultChest, 'Driftwood flags unaffected by pass flags');
    check(s.g.gold === driftwoodBefore.gold && s.g.xp === driftwoodBefore.xp && s.g.level === driftwoodBefore.level,
      'Driftwood gold/xp/level unchanged');
    check(sameItems(s.g.items, driftwoodBefore.items), 'Driftwood inventory unchanged');
    check(Number(s.g.items.pass || 0) === 0 && !(s.g.won && s.g.won.pass_trial), 'Driftwood has no pass items/wins');
    const passRawAfterDriftwood = await storageGet(PASS_KEY);
    check(passRawAfterDriftwood === passRawFinished, 'Driftwood Continue did not alter pass save bytes');
    record('isolation: Driftwood Continue restored village (' + s.g.x + ',' + s.g.y + ') stage accepted; pass save bytes unchanged');

    const finalPassKey = await storageGet(PASS_KEY);
    check(finalPassKey === passRawFinished, 'both campaign saves remain separate at end');
    check(await storageGet('tot-adventure-v1') === null, 'no legacy save was fabricated');

    if (failures.length) throw new Error(failures.join('; '));
    for (const line of log) console.log(line);
    console.log('PASS: alternate campaign browser test completed all checks (' + checker.count + ' assertions)');
  } finally {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
