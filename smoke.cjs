#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — headless full-route smoke runner.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *   TOUCH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *
 * Default target is file://<repo>/index.html. TOUCH=1 runs the same full
 * route in a phone-sized 390x844 Chromium touch context using the real
 * on-screen virtual buttons (page.touchscreen.tap at button box centers),
 * and checks the layout for scrolling, clipping and control overlap.
 *
 * What this runner does:
 *   - Launches an isolated headless Chromium context (no shared profile / save).
 *   - Intercepts field/campaign.js and field/fight.js in memory only to add
 *     read-only state getters inside each closure (g, mode, move, dialogue,
 *     and the live battle UI state).
 *   - Replaces requestAnimationFrame with a virtual clock so movement,
 *     dialogue, battles and the ending beam can be fast-forwarded
 *     deterministically.
 *   - Drives the game with real keyboard events (or real virtual touch
 *     buttons in TOUCH=1 mode): field movement, town
 *     menus and REAL UI battles (D-pad to Auto, A to choose and commit,
 *     dismiss result modals, re-enter Auto after warning pauses).
 *   - No combat stub or mutation of AdventureFight: maps, movement, collision,
 *     flags, rewards, saves, town services, battles and rendering stay real.
 *   - Starts a new game, talks to Maren, walks to the tower, explores every
 *     reachable map action (chests, fights, switches, fountain, pet, offering,
 *     shrine, bosses, exits) with BFS over WorldMap.tile + WorldMap.events,
 *     wakes the crystal, returns to Maren, verifies stage "done", reloads and
 *     verifies the saved game continues in the done state with the same gold
 *     and XP.
 *
 * No repo files are written by this script. No packages are installed.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { chromium } = require('playwright-core');

const ROOT = __dirname;
const SAVE_KEY = 'tot-adventure-v1';
const SCAN_MAX = 64;
const TOUCH = process.env.TOUCH === '1';
const TOUCH_VIEWPORT = { width: 390, height: 844 };
const TERRAIN = new Set(['floor', 'woods', 'road']);
const DIRS = [
  ['up', 0, -1, 'ArrowUp'],
  ['down', 0, 1, 'ArrowDown'],
  ['left', -1, 0, 'ArrowLeft'],
  ['right', 1, 0, 'ArrowRight']
];
const KEY_FOR_DIR = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const VILLAGE_W = 32;
const VILLAGE_H = 34;
const MAREN = { x: 12, y: 14 };
const TOWER_DOOR = { x: 12, y: 5 };
/* Doors and NPCs that campaign.js treats as blocked village tiles. */
const VILLAGE_BLOCKED = new Set([
  '12,14', /* Maren */
  '10,20', /* fisher */
  '13,11', /* scholar */
  '8,16',  /* traveler */
  '15,17', /* tavern keeper */
  '7,13',  /* west house door */
  '17,13', /* east house door */
  '12,5'   /* tower door */
]);

/* Injected into campaign.js in memory, immediately before its closing IIFE. */
const BRIDGE_CODE = [
  '',
  '  /* __TOT_SMOKE_BRIDGE__ read-only state getter (test interception only) */',
  '  Object.defineProperty(window, \'__TOT_SMOKE__\', {',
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
  '          choice: choice ? { index: choice.index, title: choice.title, options: choice.options.map(function (o) { return o.label; }) } : null,',
  '          activeFight: activeFight ? { uid: activeFight.uid, ids: activeFight.ids.slice() } : null,',
  '          lastReward: { xp: lastReward.xp || 0, gold: lastReward.gold || 0 },',
  '          townKind: townKind',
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
  return source.slice(0, idx) + BRIDGE_CODE + '\n' + source.slice(idx);
}

/* Injected into fight.js in memory, immediately before its closing IIFE. */
const FIGHT_BRIDGE_CODE = [
  '',
  '  /* __TOT_SMOKE_FIGHT__ read-only state getter (test interception only) */',
  '  Object.defineProperty(window, \'__TOT_SMOKE_FIGHT__\', {',
  '    value: Object.freeze({',
  '      getState: function () {',
  '        var d = fight;',
  '        if (!d) return null;',
  '        var out = {',
  '          phase: d.phase || null,',
  '          stage: d.stage || null,',
  '          active: d.active,',
  '          menuIndex: d.menuIndex,',
  '          reviewSel: d.reviewSel,',
  '          autoMode: !!d.autoMode,',
  '          autoJustStarted: !!d.autoJustStarted,',
  '          hint: Array.isArray(d.hint) ? d.hint.slice(0, 2).map(function (x) { return String(x); }) : null,',
  '          round: d.round,',
  '          resultT: d.resultT,',
  '          finished: !!d.finished,',
  '          msg1: d.msg1 ? String(d.msg1) : \'\',',
  '          msg2: d.msg2 ? String(d.msg2) : \'\',',
  '          result: null,',
  '          heroes: [],',
  '          enemies: []',
  '        };',
  '        if (d.result && typeof d.result === \'object\') {',
  '          out.result = {',
  '            status: d.result.status,',
  '            xp: d.result.xp,',
  '            gold: d.result.gold,',
  '            drop: d.result.drop === undefined ? null : d.result.drop',
  '          };',
  '        }',
  '        var B = d.battle || {};',
  '        var i;',
  '        if (Array.isArray(B.heroes)) {',
  '          for (i = 0; i < B.heroes.length; i++) {',
  '            var h = B.heroes[i] || {};',
  '            out.heroes.push({ id: h.id || \'\', hp: h.hp, maxHp: h.maxHp, mp: h.mp, maxMp: h.maxMp, alive: !!h.alive });',
  '          }',
  '        }',
  '        if (Array.isArray(B.enemies)) {',
  '          for (i = 0; i < B.enemies.length; i++) {',
  '            var e = B.enemies[i] || {};',
  '            out.enemies.push({ id: e.id || \'\', hp: e.hp, maxHp: e.maxHp, alive: !!e.alive, charging: !!e.charging, phase: e.phase, guard: e.guard });',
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

function injectFightBridge(source) {
  const idx = source.lastIndexOf('})(typeof window');
  if (idx < 0) throw new Error('fight.js closing IIFE not found');
  return source.slice(0, idx) + FIGHT_BRIDGE_CODE + '\n' + source.slice(idx);
}

function resolveTarget(arg) {
  if (!arg) return pathToFileURL(path.join(ROOT, 'index.html')).href;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(arg)) return arg;
  return pathToFileURL(path.resolve(process.cwd(), arg)).href;
}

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

/* Virtual requestAnimationFrame / clock installed before page scripts run. */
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
  window.__smokeClock = {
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
            window.__smokeFrameError = String((err && err.stack) || err);
          }
        }
      }
      return clock.now;
    },
    pending: function () { return clock.queue.size; },
    now: function () { return clock.now; }
  };
}

async function main() {
  const targetUrl = resolveTarget(process.argv[2]);
  const traceLog = [];
  const failures = [];
  const handledActions = new Set();
  let combatLog = [];
  let lastState = null;
  let finalState = null;
  let browser = null;
  let context = null;
  let page = null;

  function record(msg) {
    traceLog.push(String(msg));
  }

  function fail(msg) {
    failures.push(String(msg));
  }

  async function getState() {
    const s = await page.evaluate(() => {
      const bridge = window.__TOT_SMOKE__;
      if (!bridge || typeof bridge.getState !== 'function') return null;
      return bridge.getState();
    });
    if (s) lastState = s;
    return s;
  }

  async function stateOrThrow(label) {
    const s = await getState();
    if (!s) throw new Error(label + ': read-only campaign state getter is unavailable');
    return s;
  }

  async function tick(ms, frames) {
    const err = await page.evaluate(([m, f]) => {
      const clock = window.__smokeClock;
      if (!clock) return 'virtual animation clock missing';
      clock.tick(m, f);
      const e = window.__smokeFrameError || null;
      window.__smokeFrameError = null;
      return e;
    }, [ms === undefined ? 100 : ms, frames === undefined ? 1 : frames]);
    if (err) throw new Error('animation frame error: ' + err);
  }

  function touchSelectorFor(key) {
    switch (key) {
      case 'ArrowUp': return '.tbtn.dir[data-dir="up"]';
      case 'ArrowDown': return '.tbtn.dir[data-dir="down"]';
      case 'ArrowLeft': return '.tbtn.dir[data-dir="left"]';
      case 'ArrowRight': return '.tbtn.dir[data-dir="right"]';
      case 'Enter':
      case 'NumpadEnter': return '.tbtn[data-act="start"]';
      case 'e':
      case 'E':
      case 'KeyE':
      case 'Space':
      case 'Spacebar': return '.tbtn[data-act="confirm"]';
      case 'Escape':
      case 'Esc': return '.tbtn[data-act="cancel"]';
      default: return null;
    }
  }

  /* Send one input through real keyboard events (default) or the on-screen
     virtual buttons (TOUCH=1). Touch taps use page.touchscreen.tap at the
     button's boundingBox center, bypassing locator.tap actionability waits
     that would stall under the virtual rAF clock. */
  async function pressInput(key) {
    if (!TOUCH) {
      await page.keyboard.press(key);
      return;
    }
    const selector = touchSelectorFor(key);
    if (!selector) throw new Error('TOUCH mode: no virtual button mapped for key ' + key);
    const handle = await page.$(selector);
    if (!handle) throw new Error('TOUCH mode: virtual button missing: ' + selector);
    let box = null;
    try {
      box = await handle.boundingBox();
    } finally {
      await handle.dispose();
    }
    if (!box || box.width <= 0 || box.height <= 0) {
      throw new Error('TOUCH mode: virtual button has no visible box: ' + selector);
    }
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }

  async function tapKey(key, ms) {
    await pressInput(key);
    await tick(ms === undefined ? 80 : ms, 1);
  }

  async function verifyTouchLayout(label) {
    if (!TOUCH) return;
    const info = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const doc = document.documentElement;
      const body = document.body;
      const canvasEl = document.getElementById('game');
      const controlsEl = document.getElementById('touch-controls');
      const btnEls = Array.from(document.querySelectorAll('#touch-controls .tbtn'));
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const buttons = btnEls.map((el) => {
        const r = rect(el);
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = (cx >= 0 && cy >= 0 && cx < vw && cy < vh) ? document.elementFromPoint(cx, cy) : null;
        return {
          label: el.getAttribute('data-dir') ? 'dir:' + el.getAttribute('data-dir') : 'act:' + el.getAttribute('data-act'),
          rect: r,
          hitSelf: !!hit && (hit === el || el.contains(hit))
        };
      });
      return {
        vw: vw,
        vh: vh,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        docScrollLeft: doc.scrollLeft,
        docScrollTop: doc.scrollTop,
        bodyScrollLeft: body.scrollLeft,
        bodyScrollTop: body.scrollTop,
        docScrollW: doc.scrollWidth,
        docScrollH: doc.scrollHeight,
        bodyScrollW: body.scrollWidth,
        bodyScrollH: body.scrollHeight,
        touchClass: body.classList.contains('touch'),
        controlsDisplay: controlsEl ? window.getComputedStyle(controlsEl).display : 'missing',
        canvas: rect(canvasEl),
        controls: rect(controlsEl),
        buttons: buttons
      };
    });
    const problems = [];
    if (info.vw !== TOUCH_VIEWPORT.width || info.vh !== TOUCH_VIEWPORT.height) {
      problems.push('viewport expected ' + TOUCH_VIEWPORT.width + 'x' + TOUCH_VIEWPORT.height + ', got ' + info.vw + 'x' + info.vh);
    }
    if (!info.touchClass) problems.push('body.touch class missing (virtual controls not enabled)');
    if (info.controlsDisplay === 'none' || info.controlsDisplay === 'missing') {
      problems.push('touch controls not displayed');
    }
    if (info.scrollX !== 0 || info.scrollY !== 0 || info.docScrollLeft !== 0 || info.docScrollTop !== 0 ||
        info.bodyScrollLeft !== 0 || info.bodyScrollTop !== 0) {
      problems.push('page is scrolled (window ' + info.scrollX + ',' + info.scrollY +
        ', doc ' + info.docScrollLeft + ',' + info.docScrollTop +
        ', body ' + info.bodyScrollLeft + ',' + info.bodyScrollTop + ')');
    }
    if (info.docScrollW > info.vw || info.docScrollH > info.vh || info.bodyScrollW > info.vw || info.bodyScrollH > info.vh) {
      problems.push('page overflows viewport (doc ' + info.docScrollW + 'x' + info.docScrollH +
        ', body ' + info.bodyScrollW + 'x' + info.bodyScrollH + ', viewport ' + info.vw + 'x' + info.vh + ')');
    }
    const inView = (r) => !!r && r.left >= -0.01 && r.top >= -0.01 && r.right <= info.vw + 0.01 && r.bottom <= info.vh + 0.01;
    const overlaps = (a, b) => {
      if (!a || !b) return false;
      return (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5) &&
        (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5);
    };
    if (!inView(info.canvas)) problems.push('canvas outside viewport');
    if (!inView(info.controls)) problems.push('touch controls outside viewport');
    if (overlaps(info.canvas, info.controls)) problems.push('canvas overlaps touch controls');
    if (info.buttons.length !== 7) problems.push('expected 7 virtual buttons, found ' + info.buttons.length);
    for (const b of info.buttons) {
      if (!b.rect || b.rect.width <= 0 || b.rect.height <= 0) problems.push(b.label + ' has zero size');
      else if (!inView(b.rect)) problems.push(b.label + ' outside viewport');
      if (!b.hitSelf) problems.push(b.label + ' center is covered or not hit-testable');
    }
    for (let i = 0; i < info.buttons.length; i++) {
      for (let j = i + 1; j < info.buttons.length; j++) {
        if (overlaps(info.buttons[i].rect, info.buttons[j].rect)) {
          problems.push('buttons overlap: ' + info.buttons[i].label + ' / ' + info.buttons[j].label);
        }
      }
    }
    if (problems.length) {
      throw new Error('touch layout check failed (' + label + '): ' + problems.join('; '));
    }
    record('touch layout [' + label + ']: ' + info.vw + 'x' + info.vh +
      ', no scroll, no overlap, 7 hit-testable virtual buttons (canvas ' +
      Math.round(info.canvas.width) + 'x' + Math.round(info.canvas.height) + ')');
  }

  async function fightState() {
    return await page.evaluate(() => {
      const bridge = window.__TOT_SMOKE_FIGHT__;
      if (!bridge || typeof bridge.getState !== 'function') return null;
      return bridge.getState();
    });
  }

  /* Drive a REAL AdventureFight battle through the UI only: D-pad to AUTO,
     A to choose, A to commit, accelerated virtual frames, A to dismiss the
     result modal and re-select AUTO after any warning pause. */
  async function driveBattle(label) {
    let cs = await stateOrThrow(label + ' battle start');
    const session = cs.activeFight
      ? { uid: cs.activeFight.uid || null, ids: cs.activeFight.ids.slice() }
      : { uid: null, ids: [] };
    if (!session.ids.length) throw new Error(label + ': battle started without active fight ids');

    let lastRound = 0;
    let warnings = 0;
    let autoSelections = 0;
    let commits = 0;
    let dismissals = 0;
    let result = null;
    let guard = 0;
    let lastPhase = '';
    let lastStage = '';

    while (true) {
      guard++;
      if (guard > 40000) {
        throw new Error(label + ': real battle did not finish (phase=' + lastPhase + ', stage=' + lastStage + ')');
      }
      const st = await fightState();
      if (!st) throw new Error(label + ': fight.js read-only state getter missing or no active battle');
      lastPhase = String(st.phase || '');
      lastStage = String(st.stage || '');
      if (st.finished) break;
      if (typeof st.round === 'number' && st.round > lastRound) lastRound = st.round;

      if (st.phase === 'result') {
        result = st.result
          ? {
              status: st.result.status,
              xp: st.result.xp || 0,
              gold: st.result.gold || 0,
              drop: st.result.drop === undefined ? null : st.result.drop
            }
          : null;
        await pressInput('e');
        await tick(60, 1);
        dismissals++;
        const fin = await fightState();
        if (fin && fin.finished) break;
        if (dismissals >= 4) throw new Error(label + ': result modal did not dismiss');
        continue;
      }

      if (st.phase === 'resolve') {
        /* 10 virtual frames = 1.0s of battle time, safely below the 2.8s
           result auto-close so the real A press can dismiss the modal. */
        await tick(100, 10);
        continue;
      }

      if (st.phase === 'command') {
        if (st.stage === 'menu') {
          if (st.hint && st.hint.length && String(st.hint[0]).indexOf('AUTO STOPPED') === 0) {
            warnings++;
            record(label + ': Auto paused for warning at round ' + st.round + ' (' + st.hint[0] + ')');
          }
          if (st.menuIndex !== 5) {
            await pressInput('ArrowDown');
            await tick(50, 1);
            continue;
          }
          await pressInput('e'); /* A: select AUTO */
          await tick(50, 1);
          autoSelections++;
          const sel = await fightState();
          if (!sel) throw new Error(label + ': battle state missing after selecting Auto');
          if (sel.phase === 'command' && sel.stage === 'review') {
            await pressInput('e'); /* A: commit orders */
            await tick(50, 1);
            commits++;
          }
          continue;
        }
        if (st.stage === 'review') {
          await pressInput('e');
          await tick(50, 1);
          commits++;
          continue;
        }
        /* Unexpected command stage: back out with B to the command menu. */
        await pressInput('Escape');
        await tick(50, 1);
        continue;
      }

      await tick(100, 5);
    }

    cs = await stateOrThrow(label + ' battle done');
    if (!result) {
      const fin = await fightState();
      if (fin && fin.result) {
        result = {
          status: fin.result.status,
          xp: fin.result.xp || 0,
          gold: fin.result.gold || 0,
          drop: fin.result.drop === undefined ? null : fin.result.drop
        };
      }
    }
    if (!result) result = { status: 'unknown', xp: 0, gold: 0, drop: null };
    const entry = {
      uid: session.uid,
      ids: session.ids,
      status: result.status,
      xp: result.xp || 0,
      gold: result.gold || 0,
      drop: result.drop === undefined ? null : result.drop,
      rounds: lastRound,
      warnings: warnings,
      autoSelections: autoSelections,
      commits: commits,
      dismissals: dismissals,
      label: label
    };
    combatLog.push(entry);
    record(label + ': real battle ' + (session.uid ? '[' + session.uid + '] ' : '[wild] ') +
      session.ids.join(',') + ' -> ' + entry.status + ' +' + entry.xp + 'xp +' + entry.gold + 'g' +
      (entry.drop ? ' drop=' + entry.drop : '') + ' rounds=' + entry.rounds + ' warnings=' + entry.warnings);
    if (entry.status !== 'victory') {
      throw new Error(label + ': battle ' + session.ids.join(',') + ' ended in ' + entry.status + ' instead of victory');
    }
    if (entry.autoSelections < 1 || entry.commits < 1) {
      throw new Error(label + ': battle was not driven through Auto selection and commit controls');
    }
    if (entry.dismissals < 1) {
      throw new Error(label + ': battle result modal was not dismissed with A');
    }
    if (cs.mode !== 'field') {
      throw new Error(label + ': battle victory did not return to field (mode=' + cs.mode + ', map=' + cs.g.map + ')');
    }
    return entry;
  }

  function dirToward(fx, fy, tx, ty) {
    const dx = tx - fx;
    const dy = ty - fy;
    if (dx === 0 && dy === -1) return 'up';
    if (dx === 0 && dy === 1) return 'down';
    if (dx === -1 && dy === 0) return 'left';
    if (dx === 1 && dy === 0) return 'right';
    return null;
  }

  async function advanceDialogue(label) {
    let guard = 0;
    while (true) {
      const s = await stateOrThrow(label);
      if (s.mode !== 'dialogue') break;
      guard++;
      if (guard > 500) throw new Error(label + ': dialogue did not close');
      await tapKey('e', 50);
    }
  }

  /* One tile move with actual keyboard input and virtual frame ticks. */
  async function moveOne(dir, tx, ty, label) {
    const before = await stateOrThrow(label + ' before move');
    if (before.mode !== 'field') throw new Error(label + ': expected field mode before move, got ' + before.mode);
    if (before.g.x === tx && before.g.y === ty) return before;
    const mapBefore = before.g.map;
    const fromX = before.g.x;
    const fromY = before.g.y;
    await pressInput(KEY_FOR_DIR[dir]);
    let st = null;
    for (let i = 0; i < 10; i++) {
      await tick(100, 1);
      st = await stateOrThrow(label + ' after move tick');
      if (st.g.map !== mapBefore) {
        if (st.mode === 'field' && st.g.x === tx && st.g.y === ty) return st;
        throw new Error(label + ': map changed unexpectedly from ' + mapBefore + ' to ' + st.g.map + ' moving to (' + tx + ',' + ty + ')');
      }
      if (st.mode === 'fight') {
        record(label + ': wild encounter during move, driving real battle UI');
        await driveBattle(label + ' wild fight');
        st = await stateOrThrow(label + ' after wild fight');
        if (st.g.map !== mapBefore) {
          throw new Error(label + ': map changed during battle from ' + mapBefore + ' to ' + st.g.map);
        }
      }
      if (st.mode === 'dialogue') {
        throw new Error(label + ': unexpected dialogue moving to (' + tx + ',' + ty + ')');
      }
      if (st.mode === 'field' && !st.move && st.g.x === tx && st.g.y === ty) return st;
      if (st.mode === 'field' && !st.move && (st.g.x !== fromX || st.g.y !== fromY)) {
        throw new Error(label + ': move ' + dir + ' landed on (' + st.g.x + ',' + st.g.y + ') instead of (' + tx + ',' + ty + ')');
      }
    }
    const nowText = st ? ('(' + st.g.x + ',' + st.g.y + ') mode=' + st.mode + ' moving=' + !!st.move) : 'no state';
    throw new Error(label + ': timed out moving ' + dir + ' from (' + fromX + ',' + fromY + ') to (' + tx + ',' + ty + '); now ' + nowText);
  }

  /* ------------------------------------------------------------------ *
   * Village grid and movement (FieldArt.walkable + campaign actors/doors)
   * ------------------------------------------------------------------ */
  async function loadVillageGrid() {
    const raw = await page.evaluate(() => {
      const W = 32;
      const H = 34;
      const arr = new Array(W * H).fill(0);
      const FA = window.FieldArt;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let ok = false;
          try {
            ok = !!(FA && typeof FA.walkable === 'function' && FA.walkable(x, y));
          } catch (e) {
            ok = false;
          }
          arr[y * W + x] = ok ? 1 : 0;
        }
      }
      return arr;
    });
    for (const key of VILLAGE_BLOCKED) {
      const parts = key.split(',');
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      if (x >= 0 && x < VILLAGE_W && y >= 0 && y < VILLAGE_H) raw[y * VILLAGE_W + x] = 0;
    }
    return { w: VILLAGE_W, h: VILLAGE_H, pass: raw };
  }

  function villagePathToAdjacent(grid, sx, sy, tx, ty) {
    const startIdx = sy * grid.w + sx;
    if (sx < 0 || sx >= grid.w || sy < 0 || sy >= grid.h) return null;
    const dist = new Int16Array(grid.w * grid.h);
    dist.fill(-1);
    const parent = new Array(grid.w * grid.h).fill(null);
    dist[startIdx] = 0;
    const q = [startIdx];
    let head = 0;
    let goal = -1;
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % grid.w;
      const cy = (cur / grid.w) | 0;
      if (Math.abs(cx - tx) + Math.abs(cy - ty) === 1) {
        goal = cur;
        break;
      }
      for (const [dir, dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= grid.w || ny < 0 || ny >= grid.h) continue;
        const ni = ny * grid.w + nx;
        if (dist[ni] !== -1) continue;
        if (!grid.pass[ni]) continue;
        dist[ni] = dist[cur] + 1;
        parent[ni] = { prev: cur, dir: dir };
        q.push(ni);
      }
    }
    if (goal < 0) return null;
    const steps = [];
    let cur = goal;
    while (cur !== startIdx) {
      const p = parent[cur];
      if (!p) return null;
      steps.push({ x: cur % grid.w, y: (cur / grid.w) | 0, dir: p.dir });
      cur = p.prev;
    }
    steps.reverse();
    return steps;
  }

  async function walkVillageToAdjacent(tx, ty, label) {
    const grid = await loadVillageGrid();
    const s = await stateOrThrow(label);
    if (s.g.map !== 'village') throw new Error(label + ': expected village map, on ' + s.g.map);
    const path = villagePathToAdjacent(grid, s.g.x, s.g.y, tx, ty);
    if (!path) throw new Error(label + ': no walkable path to a tile adjacent to (' + tx + ',' + ty + ')');
    for (const step of path) {
      await moveOne(step.dir, step.x, step.y, label);
    }
    const cur = await stateOrThrow(label + ' arrived');
    if (Math.abs(cur.g.x - tx) + Math.abs(cur.g.y - ty) !== 1) {
      throw new Error(label + ': expected to stand adjacent to (' + tx + ',' + ty + '), at (' + cur.g.x + ',' + cur.g.y + ')');
    }
    const dir = dirToward(cur.g.x, cur.g.y, tx, ty);
    if (!dir) throw new Error(label + ': cannot face target (' + tx + ',' + ty + ') from (' + cur.g.x + ',' + cur.g.y + ')');
    return { state: cur, dir: dir };
  }

  async function firstMarenTalk() {
    const label = 'Maren (first talk)';
    const at = await walkVillageToAdjacent(MAREN.x, MAREN.y, label);
    record('village: walked from dock to Maren at (' + at.state.g.x + ',' + at.state.g.y + '), facing ' + at.dir);
    await pressInput(KEY_FOR_DIR[at.dir]);
    let s = await stateOrThrow(label + ' trigger');
    if (s.mode !== 'dialogue') throw new Error(label + ': talking did not open dialogue (mode ' + s.mode + ')');
    await advanceDialogue(label);
    s = await stateOrThrow(label + ' done');
    if (!s.g || s.g.stage !== 'accepted') throw new Error(label + ': expected stage accepted, got ' + (s.g && s.g.stage));
    record('Maren: quest accepted (stage=accepted)');
  }

  async function enterTowerDoorFromVillage() {
    const label = 'village tower door';
    const at = await walkVillageToAdjacent(TOWER_DOOR.x, TOWER_DOOR.y, label);
    record('village: walked to tower door at (' + at.state.g.x + ',' + at.state.g.y + '), facing ' + at.dir);
    await pressInput(KEY_FOR_DIR[at.dir]);
    let s = await stateOrThrow(label + ' triggered');
    if (s.mode === 'dialogue') {
      await advanceDialogue(label);
      s = await stateOrThrow(label + ' after dialogue');
    }
    if (s.mode !== 'field' || s.g.map !== 'wild') {
      throw new Error(label + ': tower door did not enter wild (map=' + s.g.map + ', mode=' + s.mode + ')');
    }
    record('tower door: entered wild at (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);
  }

  /* ------------------------------------------------------------------ *
   * WorldMap grid, BFS helpers and interactions
   * ------------------------------------------------------------------ */
  function actionDoneByFlag(action, flags) {
    if (!action) return false;
    if (action.indexOf('chest:') === 0) return !!(flags && flags[action.slice(6)]);
    if (action.indexOf('fight:') === 0) {
      const uid = action.split(':')[1];
      return !!(uid && flags && flags[uid]);
    }
    if (action === 'drain') return !!(flags && flags.drain);
    return false;
  }

  function buildWorldGrid(raw, flags, map) {
    const max = raw.max;
    const kind = new Array(max * max).fill('wall');
    const action = new Array(max * max).fill(null);
    for (let i = 0; i < max * max; i++) {
      const t = raw.tiles[i];
      if (TERRAIN.has(t)) {
        kind[i] = 'passable';
      } else if (!t || t === 'wall') {
        kind[i] = 'wall';
      } else {
        kind[i] = 'action';
        action[i] = String(t);
      }
    }
    for (let i = 0; i < raw.events.length; i++) {
      const e = raw.events[i];
      if (!e || !Number.isInteger(e.x) || !Number.isInteger(e.y)) continue;
      if (e.x < 0 || e.x >= max || e.y < 0 || e.y >= max) continue;
      const idx = e.y * max + e.x;
      if (kind[idx] === 'passable' && !action[idx]) {
        const a = String(e.action || '');
        if (a && !actionDoneByFlag(a, flags)) action[idx] = a;
      }
    }
    return { max: max, kind: kind, action: action, map: map };
  }

  async function readWorldGrid(label) {
    const s = await stateOrThrow(label || 'readWorldGrid');
    const raw = await page.evaluate((g) => {
      const WM = window.WorldMap;
      if (!WM || typeof WM.tile !== 'function' || typeof WM.events !== 'function') {
        return { error: 'WorldMap contract missing (tile/events)' };
      }
      const MAX = 64;
      const tiles = new Array(MAX * MAX).fill('wall');
      for (let y = 0; y < MAX; y++) {
        for (let x = 0; x < MAX; x++) {
          let t;
          try {
            t = WM.tile(g, x, y);
          } catch (e) {
            t = 'wall';
          }
          tiles[y * MAX + x] = (typeof t === 'string' && t) ? t : 'wall';
        }
      }
      let events = [];
      try {
        events = WM.events(g);
      } catch (e) {
        events = [];
      }
      if (!Array.isArray(events)) events = [];
      const outEvents = [];
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (!e) continue;
        outEvents.push({ x: Number(e.x), y: Number(e.y), action: String(e.action || '') });
      }
      return { max: MAX, tiles: tiles, events: outEvents };
    }, s.g);
    if (raw.error) throw new Error(raw.error);
    return { state: s, grid: buildWorldGrid(raw, (s.g && s.g.flags) || {}, s.g.map) };
  }

  function bfsGrid(grid, sx, sy) {
    const max = grid.max;
    const n = max * max;
    const dist = new Int16Array(n);
    dist.fill(-1);
    const parent = new Array(n).fill(null);
    const startIdx = (sx >= 0 && sx < max && sy >= 0 && sy < max) ? (sy * max + sx) : -1;
    if (startIdx < 0) return { dist: dist, parent: parent, start: startIdx, max: max };
    dist[startIdx] = 0;
    const q = [startIdx];
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % max;
      const cy = (cur / max) | 0;
      for (const [dir, dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= max || ny < 0 || ny >= max) continue;
        const ni = ny * max + nx;
        if (dist[ni] !== -1) continue;
        if (grid.kind[ni] !== 'passable' || grid.action[ni]) continue;
        dist[ni] = dist[cur] + 1;
        parent[ni] = { prev: cur, dir: dir };
        q.push(ni);
      }
    }
    return { dist: dist, parent: parent, start: startIdx, max: max };
  }

  function reachableNeighbor(bfs, grid, x, y) {
    const max = grid.max;
    let best = null;
    for (const [dir, dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= max || ny < 0 || ny >= max) continue;
      const ni = ny * max + nx;
      if (bfs.dist[ni] < 0) continue;
      if (!best || bfs.dist[ni] < best.dist) best = { idx: ni, dist: bfs.dist[ni] };
    }
    return best;
  }

  function pathFromBfs(bfs, grid, goalIdx) {
    if (goalIdx === bfs.start) return [];
    const steps = [];
    let cur = goalIdx;
    while (cur !== bfs.start) {
      const p = bfs.parent[cur];
      if (!p) return null;
      steps.push({ x: cur % grid.max, y: (cur / grid.max) | 0, dir: p.dir });
      cur = p.prev;
    }
    steps.reverse();
    return steps;
  }

  function actionCleared(action, x, y, map, flags, handled) {
    const key = map + ':' + x + ',' + y;
    if (handled.has(key)) return true;
    if (action.indexOf('chest:') === 0) return !!(flags && flags[action.slice(6)]);
    if (action.indexOf('fight:') === 0) {
      const uid = action.split(':')[1];
      return !!(uid && flags && flags[uid]);
    }
    if (action === 'drain') return !!(flags && flags.drain);
    if (action === 'pet') return !!(flags && flags.pet);
    if (action === 'offering') return !!(flags && flags.offering);
    if (action === 'shrine') return !!(flags && flags.shrine);
    return false;
  }

  function actionPriority(action) {
    if (action === 'crystal') return 0;
    if (action === 'drain') return 1;
    if (action === 'offering') return 2;
    if (action.indexOf('fight:') === 0) return 3;
    if (action.indexOf('chest:') === 0) return 4;
    if (action === 'pet') return 5;
    if (action === 'fountain') return 6;
    if (action === 'shrine') return 7;
    return 8;
  }

  function chooseActionCandidate(grid, state, handled) {
    const g = state.g;
    const flags = g.flags || {};
    const bfs = bfsGrid(grid, g.x, g.y);
    const max = grid.max;
    let best = null;
    for (let idx = 0; idx < max * max; idx++) {
      const a = grid.action[idx];
      if (!a) continue;
      if (a === 'north' || a === 'south') continue;
      const x = idx % max;
      const y = (idx / max) | 0;
      if (a === 'crystal') {
        if (!flags.tidekeeper) continue;
      } else {
        if (actionCleared(a, x, y, grid.map, flags, handled)) continue;
        if (a === 'shrine' && !flags.offering) continue;
      }
      const nb = reachableNeighbor(bfs, grid, x, y);
      if (!nb) continue;
      const cand = { x: x, y: y, action: a, goalIdx: nb.idx, dist: nb.dist, pri: actionPriority(a) };
      if (!best ||
          cand.pri < best.pri ||
          (cand.pri === best.pri && cand.dist < best.dist) ||
          (cand.pri === best.pri && cand.dist === best.dist && (cand.y < best.y || (cand.y === best.y && cand.x < best.x)))) {
        best = cand;
      }
    }
    if (!best) return null;
    const path = pathFromBfs(bfs, grid, best.goalIdx);
    if (!path) return null;
    return { x: best.x, y: best.y, action: best.action, path: path };
  }

  function chooseNamedAction(grid, state, name) {
    const g = state.g;
    const bfs = bfsGrid(grid, g.x, g.y);
    const max = grid.max;
    let best = null;
    for (let idx = 0; idx < max * max; idx++) {
      if (grid.action[idx] !== name) continue;
      const x = idx % max;
      const y = (idx / max) | 0;
      const nb = reachableNeighbor(bfs, grid, x, y);
      if (!nb) continue;
      const cand = { x: x, y: y, action: name, goalIdx: nb.idx, dist: nb.dist };
      if (!best || cand.dist < best.dist || (cand.dist === best.dist && (cand.y < best.y || (cand.y === best.y && cand.x < best.x)))) {
        best = cand;
      }
    }
    if (!best) return null;
    const path = pathFromBfs(bfs, grid, best.goalIdx);
    if (!path) return null;
    return { x: best.x, y: best.y, action: name, path: path };
  }

  function listLeftoverActions(grid, state, handled) {
    const g = state.g;
    const flags = g.flags || {};
    const out = [];
    for (let idx = 0; idx < grid.max * grid.max; idx++) {
      const a = grid.action[idx];
      if (!a) continue;
      const x = idx % grid.max;
      const y = (idx / grid.max) | 0;
      if (a === 'north' || a === 'south') continue;
      if (a === 'crystal') {
        if (!flags.tidekeeper) out.push(a + '@' + x + ',' + y);
        continue;
      }
      if (actionCleared(a, x, y, grid.map, flags, handled)) continue;
      out.push(a + '@' + x + ',' + y);
    }
    return out;
  }

  /* Walk the BFS path, then press the direction key into the action tile. */
  async function triggerActionAt(target, map, label) {
    const s0 = await stateOrThrow(label);
    if (s0.g.map !== map) throw new Error(label + ': expected map ' + map + ', on ' + s0.g.map);
    for (const step of target.path) {
      await moveOne(step.dir, step.x, step.y, label);
    }
    const s1 = await stateOrThrow(label + ' adjacent');
    if (s1.g.map !== map) throw new Error(label + ': map changed while walking to (' + target.x + ',' + target.y + ')');
    const dir = dirToward(s1.g.x, s1.g.y, target.x, target.y);
    if (!dir) {
      throw new Error(label + ': not adjacent to action (' + target.x + ',' + target.y + '), at (' + s1.g.x + ',' + s1.g.y + ')');
    }
    await pressInput(KEY_FOR_DIR[dir]);
    return await stateOrThrow(label + ' triggered');
  }

  async function checkBlockedGate(map, actionName, flagName) {
    let s = await stateOrThrow('gate ' + map);
    if (s.mode !== 'field' || s.g.map !== map) return false;
    if (s.g.flags && s.g.flags[flagName]) return false;
    const loaded = await readWorldGrid('gate ' + map);
    const target = chooseNamedAction(loaded.grid, s, actionName);
    if (!target) {
      record('[' + map + '] gate check skipped: no reachable ' + actionName + ' before ' + flagName);
      return false;
    }
    record('[' + map + '] gate check: try ' + actionName + ' before ' + flagName);
    const immediate = await triggerActionAt(target, map, '[' + map + '] gate ' + actionName);
    if (immediate.mode === 'dialogue') await advanceDialogue('[' + map + '] gate ' + actionName);
    const after = await stateOrThrow('[' + map + '] gate after ' + actionName);
    if (after.g.map !== map) {
      throw new Error('[' + map + '] gate violation: ' + actionName + ' left map before ' + flagName + ' (now ' + after.g.map + ')');
    }
    if (after.g.flags && after.g.flags[flagName]) {
      throw new Error('[' + map + '] gate violation: ' + actionName + ' set flags.' + flagName + ' unexpectedly early');
    }
    record('[' + map + '] gate held: still on ' + map + ', flags.' + flagName + ' unset');
    return true;
  }

  async function performWorldAction(map, target, handled) {
    const before = await stateOrThrow('action ' + target.action);
    const immediate = await triggerActionAt(target, map, '[' + map + '] ' + target.action);
    if (immediate.mode === 'dialogue') {
      await advanceDialogue('[' + map + '] ' + target.action);
    } else if (immediate.mode === 'fight') {
      await driveBattle('[' + map + '] ' + target.action);
    } else if (immediate.mode === 'reward' || immediate.mode === 'town' || immediate.mode === 'choice' || immediate.mode === 'beam') {
      throw new Error('[' + map + '] ' + target.action + ': unexpected mode ' + immediate.mode);
    }
    const after = await stateOrThrow('action ' + target.action + ' done');
    const flags = (after.g && after.g.flags) || {};
    const key = map + ':' + target.x + ',' + target.y;
    const a = target.action;

    if (a.indexOf('chest:') === 0) {
      const uid = a.slice(6);
      if (!uid || !flags[uid]) throw new Error('[' + map + '] chest ' + uid + ' did not set its flag');
      handled.add(key);
      record('[' + map + '] chest ' + uid + ' opened (flags.' + uid + '=true)');
    } else if (a.indexOf('fight:') === 0) {
      const uid = a.split(':')[1];
      if (!uid || !flags[uid]) throw new Error('[' + map + '] fight ' + a + ' did not set flags.' + uid);
      handled.add(key);
      record('[' + map + '] fight ' + uid + ' won: +' + Math.max(0, after.g.xp - before.g.xp) + ' xp, +' +
        Math.max(0, after.g.gold - before.g.gold) + ' gold, level ' + after.g.level);
    } else if (a === 'drain') {
      if (!flags.drain) throw new Error('[' + map + '] drain switch did not set flags.drain');
      handled.add(key);
      record('[' + map + '] drain switch pulled (flags.drain=true)');
    } else if (a === 'pet') {
      if (!flags.pet) throw new Error('[' + map + '] pet action did not set flags.pet');
      handled.add(key);
      record('[' + map + '] found the harbor pet (flags.pet=true)');
    } else if (a === 'offering') {
      if (!flags.offering) throw new Error('[' + map + '] offering action did not set flags.offering');
      handled.add(key);
      record('[' + map + '] took the shrine offering (flags.offering=true)');
    } else if (a === 'shrine') {
      if (!flags.shrine) throw new Error('[' + map + '] shrine action did not set flags.shrine');
      handled.add(key);
      record('[' + map + '] gave the offering at the shrine (flags.shrine=true)');
    } else if (a === 'fountain') {
      handled.add(key);
      record('[' + map + '] drank from the fountain');
    } else {
      handled.add(key);
      record('[' + map + '] action ' + a + ' handled (no flag contract)');
    }
    return after;
  }

  async function runWorldRoute() {
    let s = await stateOrThrow('world start');
    if (s.g.map !== 'wild') throw new Error('world route expected wild, on ' + s.g.map);
    const advanceMap = { wild: 'f1', f1: 'f2', f2: 'f3', f3: 'f4', f4: 'f5' };

    for (let mapGuard = 0; mapGuard < 8; mapGuard++) {
      s = await stateOrThrow('map loop');
      if (s.g.map === 'village') break;
      if (s.mode === 'beam') break;
      const map = s.g.map;
      if (!['wild', 'f1', 'f2', 'f3', 'f4', 'f5'].includes(map)) {
        throw new Error('world route reached unexpected map ' + map);
      }
      record('[' + map + '] begin at (' + s.g.x + ',' + s.g.y + ') flags=' + JSON.stringify(s.g.flags || {}));

      if (map === 'f2' && !(s.g.flags && s.g.flags.drain)) await checkBlockedGate(map, 'north', 'drain');
      if (map === 'f3' && !(s.g.flags && s.g.flags.warden)) await checkBlockedGate(map, 'north', 'warden');
      if (map === 'f5' && !(s.g.flags && s.g.flags.tidekeeper)) await checkBlockedGate(map, 'crystal', 'tidekeeper');

      let actionGuard = 0;
      while (true) {
        s = await stateOrThrow('[' + map + '] action loop');
        if (s.mode === 'beam' || s.g.map !== map) break;
        if (s.mode !== 'field') throw new Error('[' + map + '] expected field before next action, mode=' + s.mode);
        const loaded = await readWorldGrid('[' + map + '] pick');
        const cand = chooseActionCandidate(loaded.grid, s, handledActions);
        if (!cand) {
          const left = listLeftoverActions(loaded.grid, s, handledActions);
          if (left.length) record('[' + map + '] note: leftover/blocked actions: ' + left.join(', '));
          break;
        }
        actionGuard++;
        if (actionGuard > 120) throw new Error('[' + map + '] too many actions, possible loop');
        record('[' + map + '] action ' + cand.action + ' at (' + cand.x + ',' + cand.y + ')');

        if (cand.action === 'crystal') {
          const immediate = await triggerActionAt(cand, map, '[' + map + '] crystal');
          if (immediate.mode === 'dialogue') await advanceDialogue('[' + map + '] crystal');
          const after = await stateOrThrow('[' + map + '] crystal result');
          if (after.mode !== 'beam' || after.g.map !== 'village' || after.g.stage !== 'return') {
            throw new Error('[f5] crystal did not start the beam/return sequence (mode=' + after.mode + ', map=' + after.g.map + ', stage=' + after.g.stage + ')');
          }
          record('[f5] crystal awakened: mode=beam, map=village, stage=return');
          s = after;
          break;
        }
        await performWorldAction(map, cand, handledActions);
      }

      s = await stateOrThrow('[' + map + '] after actions');
      if (s.mode === 'beam' || s.g.map === 'village') break;
      if (s.g.map !== map) throw new Error('[' + map + '] map changed unexpectedly to ' + s.g.map + ' during actions');
      if (map === 'f5') {
        throw new Error('[f5] actions finished but crystal was not awakened (flags.tidekeeper=' + !!(s.g.flags && s.g.flags.tidekeeper) + ')');
      }

      const loaded = await readWorldGrid('[' + map + '] exit');
      const exit = chooseNamedAction(loaded.grid, s, 'north');
      if (!exit) throw new Error('[' + map + '] no reachable north exit action found');
      record('[' + map + '] exit north at (' + exit.x + ',' + exit.y + ')');
      const immediate = await triggerActionAt(exit, map, '[' + map + '] north exit');
      if (immediate.mode === 'dialogue') {
        await advanceDialogue('[' + map + '] north exit');
        const after = await stateOrThrow('[' + map + '] north exit blocked');
        throw new Error('[' + map + '] north exit was blocked: flags=' + JSON.stringify(after.g.flags || {}));
      }
      const after = await stateOrThrow('[' + map + '] exit result');
      const next = advanceMap[map];
      if (after.mode !== 'field' || after.g.map !== next) {
        throw new Error('[' + map + '] north exit expected ' + next + ', got map=' + after.g.map + ' mode=' + after.mode);
      }
      record('entered ' + next + ' at (' + after.g.x + ',' + after.g.y + ')');
    }

    s = await stateOrThrow('world route end');
    if (s.mode !== 'beam' || s.g.map !== 'village' || s.g.stage !== 'return') {
      throw new Error('world route did not reach beam/village/return (mode=' + s.mode + ', map=' + s.g.map + ', stage=' + s.g.stage + ')');
    }
  }

  async function resolveBeamAndReward() {
    let s = await stateOrThrow('beam start');
    if (s.mode === 'beam') {
      await tick(100, 10);
      s = await stateOrThrow('beam ticked');
      if (s.mode === 'beam') {
        await tapKey('e', 60);
        s = await stateOrThrow('beam confirm');
      }
    }
    if (s.mode === 'reward') {
      record('reward panel: xp=' + (s.lastReward && s.lastReward.xp) + ', gold=' + (s.lastReward && s.lastReward.gold));
      await tick(100, 2);
      await tapKey('e', 80);
      s = await stateOrThrow('reward confirm');
    }
    if (s.mode !== 'field') throw new Error('beam/reward sequence did not return to field (mode=' + s.mode + ')');
    if (s.g.map !== 'village') throw new Error('beam/reward expected village map, got ' + s.g.map);
    if (s.g.stage !== 'return') throw new Error('beam/reward expected stage return, got ' + s.g.stage);
    record('reward closed: back in village at (' + s.g.x + ',' + s.g.y + '), stage=return');
  }

  async function returnToMaren() {
    const label = 'Maren (return)';
    const at = await walkVillageToAdjacent(MAREN.x, MAREN.y, label);
    record('village: walked from dock to Maren at (' + at.state.g.x + ',' + at.state.g.y + '), facing ' + at.dir);
    await pressInput(KEY_FOR_DIR[at.dir]);
    let s = await stateOrThrow(label + ' trigger');
    if (s.mode !== 'dialogue') throw new Error(label + ': talking did not open dialogue (mode ' + s.mode + ')');
    await advanceDialogue(label);
    s = await stateOrThrow(label + ' done');
    if (!s.g || s.g.stage !== 'done') throw new Error(label + ': expected stage done, got ' + (s.g && s.g.stage));
    record('Maren: acknowledged the restored crystal (stage=done)');
  }

  function checkNewGameContract(g) {
    const bad = [];
    if (!g || typeof g !== 'object') {
      bad.push('state is not an object');
    } else {
      const scalar = [
        ['map', 'village'], ['x', 12], ['y', 24], ['facing', 'up'], ['stage', 'arrive'],
        ['rng', 12345], ['gold', 0], ['xp', 0], ['level', 1]
      ];
      for (const [k, v] of scalar) {
        if (g[k] !== v) bad.push('g.' + k + ' expected ' + v + ', got ' + g[k]);
      }
      if (!g.flags || typeof g.flags !== 'object' || Array.isArray(g.flags)) bad.push('g.flags is not a plain object');
      const items = (g.items && typeof g.items === 'object') ? g.items : {};
      const exItems = { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 };
      for (const k of Object.keys(exItems)) {
        if (items[k] !== exItems[k]) bad.push('g.items.' + k + ' expected ' + exItems[k] + ', got ' + items[k]);
      }
      const stats = {
        aldric: [40, 0, 9, 8, 1, 3],
        mira: [30, 20, 5, 4, 8, 6],
        orin: [20, 30, 2, 2, 10, 5],
        rowan: [28, 0, 7, 4, 2, 9]
      };
      if (!Array.isArray(g.heroes) || g.heroes.length !== 4) {
        bad.push('g.heroes expected 4 heroes');
      } else {
        const ids = g.heroes.map((h) => h && h.id).join(',');
        if (ids !== 'aldric,mira,orin,rowan') bad.push('hero ids expected aldric,mira,orin,rowan, got ' + ids);
        for (const id of Object.keys(stats)) {
          const h = g.heroes.find((x) => x && x.id === id);
          if (!h) {
            bad.push('missing hero ' + id);
            continue;
          }
          if (typeof h.name !== 'string' || !h.name) bad.push('hero ' + id + ' missing name');
          const fields = ['hp', 'maxHp', 'mp', 'maxMp', 'str', 'def', 'mag', 'agi'];
          for (const f of fields) {
            if (typeof h[f] !== 'number' || !isFinite(h[f])) bad.push('hero ' + id + ' missing numeric ' + f);
          }
          const vals = [h.maxHp, h.maxMp, h.str, h.def, h.mag, h.agi];
          const labels = ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi'];
          for (let i = 0; i < labels.length; i++) {
            if (vals[i] !== stats[id][i]) bad.push('hero ' + id + ' ' + labels[i] + ' expected ' + stats[id][i] + ', got ' + vals[i]);
          }
          if (h.hp !== h.maxHp) bad.push('hero ' + id + ' expected full starting hp');
          if (h.mp !== h.maxMp) bad.push('hero ' + id + ' expected full starting mp');
        }
      }
    }
    if (bad.length) {
      for (const b of bad) fail('new game contract: ' + b);
      record('new game contract mismatches: ' + bad.join('; '));
    } else {
      record('new game contract verified: state, items, 4 hero ids and base stats');
    }
  }

  async function verifyApis() {
    const info = await page.evaluate(() => {
      const has = (o, ks) => !!o && typeof o === 'object' && ks.every((k) => typeof o[k] === 'function');
      return {
        bridge: !!(window.__TOT_SMOKE__ && typeof window.__TOT_SMOKE__.getState === 'function'),
        fightBridge: !!(window.__TOT_SMOKE_FIGHT__ && typeof window.__TOT_SMOKE_FIGHT__.getState === 'function'),
        Pixel: has(window.Pixel, ['box', 'text']),
        RPG: has(window.RPG, ['newGame', 'gain', 'rest', 'random']),
        Town: has(window.Town, ['open', 'input', 'draw']),
        FieldArt: has(window.FieldArt, ['draw', 'walkable']),
        WorldMap: has(window.WorldMap, ['draw', 'tile', 'spawn', 'events']),
        AdventureFight: has(window.AdventureFight, ['start', 'input', 'draw']),
        FoeArt: has(window.FoeArt, ['draw'])
      };
    });
    if (!info.bridge) throw new Error('campaign.js read-only state bridge is missing (route interception failed)');
    if (!info.fightBridge) throw new Error('fight.js read-only state bridge is missing (route interception failed)');
    for (const name of ['Pixel', 'RPG', 'Town', 'FieldArt', 'WorldMap', 'AdventureFight', 'FoeArt']) {
      if (!info[name]) {
        fail('missing shared API: window.' + name);
        record('API check missing: window.' + name);
      }
    }
    if (!info.WorldMap) {
      throw new Error('WorldMap is unavailable (field/maps.js is missing or failed to load); cannot run the tower route yet');
    }
    record('API check passed: ' + Object.keys(info).filter((k) => info[k]).join(', '));
  }

  async function startNewGameFlow() {
    let s = await stateOrThrow('boot');
    if (s.mode !== 'title') throw new Error('expected title mode on boot, got ' + s.mode);
    record('title: hasSave=' + s.hasSave + ', choice=' + s.titleChoice);

    if (s.hasSave) {
      if (s.titleChoice !== 1) {
        await pressInput('ArrowDown');
        await tick(60, 1);
        s = await stateOrThrow('title choose new');
      }
      if (s.titleChoice !== 1) throw new Error('title: could not select New Game (choice=' + s.titleChoice + ')');
      await tapKey('Enter', 60);
      s = await stateOrThrow('title new game confirm');
      if (s.mode !== 'confirm') throw new Error('title: expected overwrite confirmation, got ' + s.mode);
      await tapKey('e', 60);
    } else {
      if (s.titleChoice !== 1) {
        await tapKey('ArrowUp', 60);
        s = await stateOrThrow('title choose new');
      }
      await pressInput('Enter');
      await tick(60, 1);
    }

    s = await stateOrThrow('new game started');
    if (s.mode === 'confirm') {
      await tapKey('e', 60);
      s = await stateOrThrow('new game confirmed');
    }
    if (s.mode !== 'dialogue') throw new Error('new game expected intro dialogue, got mode ' + s.mode);
    record('new game: intro dialogue opened');
    await advanceDialogue('intro');
    s = await stateOrThrow('intro done');
    if (s.mode !== 'field' || !s.g) throw new Error('intro did not reach field mode');
    if (s.g.map !== 'village' || s.g.x !== 12 || s.g.y !== 24 || s.g.stage !== 'arrive') {
      throw new Error('new game expected village (12,24) stage arrive, got map=' + s.g.map + ' (' + s.g.x + ',' + s.g.y + ') stage=' + s.g.stage);
    }
    checkNewGameContract(s.g);
    record('new game ready: village (12,24), stage=arrive');
  }

  function itemMapsEqual(a, b) {
    const ak = Object.keys(a || {}).sort();
    const bk = Object.keys(b || {}).sort();
    if (ak.join(',') !== bk.join(',')) return false;
    for (const k of ak) if (a[k] !== b[k]) return false;
    return true;
  }

  async function verifyDoneReload(before) {
    const savedRaw = await page.evaluate((key) => {
      try { return window.localStorage.getItem(key); } catch (e) { return null; }
    }, SAVE_KEY);
    if (!savedRaw) fail('localStorage save missing before reload');
    else record('localStorage save present before reload (' + savedRaw.length + ' chars)');

    await page.reload({ waitUntil: 'load' });
    await verifyTouchLayout('after reload');
    let s = await stateOrThrow('after reload');
    if (s.mode !== 'title') throw new Error('after reload expected title mode, got ' + s.mode);
    if (!s.hasSave) throw new Error('after reload expected hasSave=true from saved done game');
    record('reload: title mode, hasSave=true, titleChoice=' + s.titleChoice);

    let tries = 0;
    while (s.titleChoice !== 0 && tries < 4) {
      await tapKey('ArrowUp', 60);
      s = await stateOrThrow('reload title select continue');
      tries++;
    }
    if (s.titleChoice !== 0) throw new Error('reload: Continue is not selectable (titleChoice=' + s.titleChoice + ')');
    await pressInput('Enter');
    await tick(80, 1);
    s = await stateOrThrow('after continue');
    if (s.mode === 'confirm') throw new Error('reload: Enter opened overwrite confirmation instead of Continue');
    if (s.mode !== 'field') throw new Error('reload: expected field after Continue, got ' + s.mode);
    if (!s.g) throw new Error('reload: no game state after Continue');

    if (s.g.stage !== 'done') fail('reload: expected stage done, got ' + s.g.stage);
    else record('reload: continued at ' + s.g.map + ' (' + s.g.x + ',' + s.g.y + '), stage=done');
    if (s.g.map !== 'village') fail('reload: expected map village, got ' + s.g.map);
    if (s.g.gold !== before.g.gold || s.g.xp !== before.g.xp) {
      fail('reload: gold/xp changed across reload (before ' + before.g.gold + '/' + before.g.xp + ', after ' + s.g.gold + '/' + s.g.xp + ')');
    } else {
      record('reload: gold=' + s.g.gold + ', xp=' + s.g.xp + ', level=' + s.g.level + ' preserved');
    }
    if (!itemMapsEqual(before.g.items, s.g.items)) fail('reload: items changed across reload');
    for (const flag of ['drain', 'warden', 'tidekeeper', 'pet', 'offering', 'shrine']) {
      if (before.g.flags[flag] && !(s.g.flags && s.g.flags[flag])) fail('reload: lost flag ' + flag);
    }
    if (s.g.flags && before.g.flags && before.g.flags.tidekeeper && !s.g.flags.tidekeeper) {
      fail('reload: tidekeeper flag missing after Continue');
    }
    finalState = s;
    return s;
  }

  async function interceptScript(route, injector, fileName) {
    const reqUrl = route.request().url();
    try {
      let body;
      if (reqUrl.indexOf('file:') === 0) {
        const clean = reqUrl.split(/[?#]/)[0];
        const filePath = fileURLToPath(clean);
        body = fs.readFileSync(filePath, 'utf8');
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: injector(body)
        });
      } else {
        const resp = await route.fetch();
        body = await resp.text();
        await route.fulfill({
          status: resp.status(),
          contentType: 'application/javascript; charset=utf-8',
          body: injector(body)
        });
      }
    } catch (err) {
      fail(fileName + ' in-memory interception failed: ' + ((err && err.message) || err));
      try { await route.continue(); } catch (e2) { /* ignore */ }
    }
  }

  async function runAll() {
    browser = await launchBrowser();
    context = await browser.newContext(TOUCH ? {
      viewport: { width: TOUCH_VIEWPORT.width, height: TOUCH_VIEWPORT.height },
      screen: { width: TOUCH_VIEWPORT.width, height: TOUCH_VIEWPORT.height },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true
    } : {
      viewport: { width: 1024, height: 768 },
      deviceScaleFactor: 1
    });
    await context.addInitScript(virtualClockInit);

    await context.route(/\/field\/campaign\.js(?:[?#]|$)/, async (route) => {
      await interceptScript(route, injectBridge, 'campaign.js');
    });
    await context.route(/\/field\/fight\.js(?:[?#]|$)/, async (route) => {
      await interceptScript(route, injectFightBridge, 'fight.js');
    });

    page = await context.newPage();
    page.on('pageerror', (err) => {
      record('pageerror: ' + String((err && err.message) || err));
      fail('pageerror: ' + String((err && err.message) || err));
    });
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (/\/field\/(campaign|maps|fight)\.js/.test(u)) {
        record('requestfailed: ' + u.split('/').pop());
      }
    });

    record('mode: ' + (TOUCH ? 'TOUCH (390x844 virtual buttons)' : 'KEYBOARD'));
    record('target: ' + targetUrl);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
    await verifyTouchLayout('initial');
    await verifyApis();
    record('read-only state bridges installed for campaign.js and fight.js; real battle UI driving enabled');

    await startNewGameFlow();
    await firstMarenTalk();
    await enterTowerDoorFromVillage();
    await runWorldRoute();
    await resolveBeamAndReward();

    const beforeReload = await stateOrThrow('before reload');
    record('pre-reload: stage=' + beforeReload.g.stage + ', gold=' + beforeReload.g.gold + ', xp=' + beforeReload.g.xp + ', level=' + beforeReload.g.level);
    await returnToMaren();
    const doneState = await stateOrThrow('done before reload');
    await verifyDoneReload(doneState);
    await verifyTouchLayout('final');
  }

  try {
    await runAll();
  } catch (err) {
    const msg = (err && err.message) ? err.message : String(err);
    if (!failures.some((f) => f.indexOf(msg) >= 0)) fail(msg);
    record('ABORTED: ' + msg);
  } finally {
    if (finalState) lastState = finalState;
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }

  /* ----------------------------- report ----------------------------- */
  console.log('\n=== TOWER OF TIDES — FULL ROUTE SMOKE ===');
  console.log('Input: ' + (TOUCH ? 'TOUCH (390x844 virtual buttons)' : 'KEYBOARD'));
  console.log('Target: ' + targetUrl);
  console.log('\nTrace:');
  if (!traceLog.length) console.log('  (no trace recorded)');
  else for (const line of traceLog) console.log('  ' + line);

  if (combatLog.length) {
    console.log('\nReal UI battles (' + combatLog.length + '):');
    for (const entry of combatLog) {
      console.log('  ' + (entry.uid ? '[' + entry.uid + '] ' : '[wild] ') + (entry.ids || []).join(',') +
        ' -> ' + entry.status + ' +' + entry.xp + 'xp +' + entry.gold + 'g' + (entry.drop ? ' drop=' + entry.drop : '') +
        ' [' + entry.rounds + ' rounds, ' + entry.warnings + ' warning pause' + (entry.warnings === 1 ? '' : 's') + ']');
    }
  } else {
    console.log('\nReal UI battles: none recorded');
  }

  console.log('\nFailures:');
  if (!failures.length) console.log('  none');
  else failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));

  console.log('\nFinal state:');
  if (lastState && lastState.g) {
    const g = lastState.g;
    console.log('  map=' + g.map + ' (' + g.x + ',' + g.y + ') stage=' + g.stage + ' mode=' + lastState.mode + ' level=' + g.level);
    console.log('  gold=' + g.gold);
    console.log('  xp=' + g.xp);
    console.log('  flags=' + JSON.stringify(g.flags || {}));
    console.log('  items=' + JSON.stringify(g.items || {}));
    if (Array.isArray(g.heroes)) {
      console.log('  party=' + g.heroes.map((h) => h.id + ':' + h.hp + '/' + h.maxHp + ' hp ' + h.mp + '/' + h.maxMp + ' mp').join(' | '));
    }
  } else {
    console.log('  unavailable');
    console.log('  gold=unknown');
    console.log('  xp=unknown');
  }

  console.log('\nResult: ' + (failures.length ? 'FAIL (' + failures.length + ' failure' + (failures.length === 1 ? '' : 's') + ')' : 'PASS'));
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((err) => {
  console.error('smoke.cjs fatal error:', err && err.stack ? err.stack : err);
  process.exit(1);
});
