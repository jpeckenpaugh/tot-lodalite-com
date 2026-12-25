#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — The first island headless full-route smoke runner.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *   TOUCH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *   BEACH=1 NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *   CAPTURE_DIR=/tmp/tot-capture NODE_PATH=../lodalite-net/node_modules node smoke.cjs [url-or-html-path]
 *
 * Default target is the local static server http://127.0.0.1:8764/ . Pass a
 * full http(s) URL (including production) or a local HTML path to override.
 * TOUCH=1 drives the phone-sized 390x844 touch context through the real
 * on-screen buttons. BEACH=1 inserts the optional beach-first pet detour.
 * CAPTURE_DIR saves lossless canvas PNGs (frame00000.png, ...) every 450
 * virtual ms from the village gate through the island and home, capped at 900.
 *
 * The runner intercepts field/campaign.js and field/fight.js in memory only
 * to add read-only state getters inside each closure. It replaces
 * requestAnimationFrame with a virtual clock, drives real keyboard/touch input,
 * and drives every battle through the real AdventureFight UI (Auto, commit,
 * result modal). Navigation is BFS over Atlas.tile(g,x,y) and Atlas.events(g)
 * plus Book metadata from the loaded JSON campaign. No repo files are written
 * and no dependencies are installed.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { chromium } = require('playwright-core');

const ROOT = __dirname;
const DEFAULT_URL = 'http://127.0.0.1:8764/';
const TOUCH = process.env.TOUCH === '1';
const BEACH = process.env.BEACH === '1';
const CAPTURE_DIR = process.env.CAPTURE_DIR ? path.resolve(process.cwd(), process.env.CAPTURE_DIR) : null;
const CAPTURE_INTERVAL_MS = 450;
const CAPTURE_MAX_FRAMES = 900;
const TOUCH_VIEWPORT = { width: 390, height: 844 };
const DIRS = [
  ['up', 0, -1, 'ArrowUp'],
  ['down', 0, 1, 'ArrowDown'],
  ['left', -1, 0, 'ArrowLeft'],
  ['right', 1, 0, 'ArrowRight']
];
const KEY_FOR_DIR = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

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
  '          townKind: townKind,',
  '          beamElapsed: typeof beamElapsed === \'number\' ? beamElapsed : 0,',
  '          saveProblem: saveProblem ? String(saveProblem.status || \'problem\') : null,',
  '          legacyProblem: legacyProblem ? String(legacyProblem.status || \'problem\') : null',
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
  if (!arg) return DEFAULT_URL;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(arg)) return arg;
  const abs = path.resolve(process.cwd(), arg);
  if (abs === ROOT || abs.startsWith(ROOT + path.sep)) {
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    return new URL(rel, DEFAULT_URL).href;
  }
  return pathToFileURL(abs).href;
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
  const handledEvents = new Set();
  const combatLog = [];
  const metrics = {
    startWall: Date.now(),
    startVirtual: 0,
    levelAtBridge: null,
    levelAtTower: null,
    bridgeLevelRecorded: false,
    towerLevelRecorded: false
  };
  let meta = null;
  let saveKey = null;
  let lastState = null;
  let finalState = null;
  let browser = null;
  let context = null;
  let page = null;
  let captureNext = null;
  let captureCount = 0;
  let virtualNow = 0;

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

  function writeCaptureFrame(dataUrl) {
    if (!CAPTURE_DIR || captureCount >= CAPTURE_MAX_FRAMES) return;
    const b64 = String(dataUrl || '').replace(/^data:image\/png;base64,/, '');
    if (!b64) return;
    const name = 'frame' + String(captureCount).padStart(5, '0') + '.png';
    fs.writeFileSync(path.join(CAPTURE_DIR, name), Buffer.from(b64, 'base64'));
    captureCount++;
  }

  async function saveCanvasFrame() {
    if (!CAPTURE_DIR || captureCount >= CAPTURE_MAX_FRAMES) return;
    const dataUrl = await page.evaluate(() => {
      const canvas = document.getElementById('game');
      return canvas && typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : null;
    });
    if (dataUrl) writeCaptureFrame(dataUrl);
  }

  async function startCapture() {
    if (!CAPTURE_DIR) return;
    await saveCanvasFrame();
    captureNext = virtualNow + CAPTURE_INTERVAL_MS;
    record('capture: started in ' + CAPTURE_DIR + ' (every ' + CAPTURE_INTERVAL_MS +
      ' virtual ms, max ' + CAPTURE_MAX_FRAMES + ' frames)');
  }

  async function stopCapture() {
    if (!CAPTURE_DIR) return;
    captureNext = null;
    await saveCanvasFrame();
    record('capture: saved ' + captureCount + ' PNG frames to ' + CAPTURE_DIR);
  }

  async function tick(ms, frames) {
    const m = ms === undefined ? 100 : ms;
    const f = frames === undefined ? 1 : frames;
    if (!CAPTURE_DIR) {
      const err = await page.evaluate(([m, f]) => {
        const clock = window.__smokeClock;
        if (!clock) return 'virtual animation clock missing';
        clock.tick(m, f);
        const e = window.__smokeFrameError || null;
        window.__smokeFrameError = null;
        return e;
      }, [m, f]);
      if (err) throw new Error('animation frame error: ' + err);
      return;
    }
    const res = await page.evaluate(([m, f, nextAt, interval, maxFrames]) => {
      const clock = window.__smokeClock;
      if (!clock) return { err: 'virtual animation clock missing', now: 0, shots: [], nextAt: nextAt };
      const step = (typeof m === 'number' && m > 0) ? m : 100;
      const count = (f === undefined) ? 1 : Math.max(1, f | 0);
      const shots = [];
      let next = nextAt;
      let now = clock.now();
      for (let i = 0; i < count; i++) {
        now = clock.tick(step, 1);
        if (next !== null && now >= next && shots.length < maxFrames) {
          const canvas = document.getElementById('game');
          if (canvas && typeof canvas.toDataURL === 'function') {
            shots.push(canvas.toDataURL('image/png'));
          }
          next = now + interval;
        }
      }
      const e = window.__smokeFrameError || null;
      window.__smokeFrameError = null;
      return { err: e, now: now, shots: shots, nextAt: next };
    }, [m, f, captureNext, CAPTURE_INTERVAL_MS, Math.max(0, CAPTURE_MAX_FRAMES - captureCount)]);
    if (res.err) throw new Error('animation frame error: ' + res.err);
    virtualNow = res.now;
    if (res.nextAt !== null && res.nextAt !== undefined) captureNext = res.nextAt;
    for (const dataUrl of res.shots || []) writeCaptureFrame(dataUrl);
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
    await tick(ms === undefined ? 50 : ms, 1);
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
    const map = cs.g && cs.g.map;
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
        /* 10 virtual frames = 1.0s, below the real result auto-close. */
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
      map: map,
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
    if (cs.mode === 'fight') {
      throw new Error(label + ': battle victory did not leave fight mode (map=' + (cs.g && cs.g.map) + ')');
    }
    return entry;
  }

  /* ----------------------------- world helpers ----------------------------- */
  async function advanceDialogue(label) {
    let guard = 0;
    while (true) {
      const s = await stateOrThrow(label);
      if (s.mode !== 'dialogue') break;
      guard++;
      if (guard > 600) throw new Error(label + ': dialogue did not close');
      await tapKey('e', 40);
    }
  }

  async function resolvePending(label) {
    let guard = 0;
    while (true) {
      guard++;
      if (guard > 2000) throw new Error(label + ': effect flow did not settle');
      const s = await stateOrThrow(label);
      if (s.mode === 'dialogue') {
        await tapKey('e', 40);
        continue;
      }
      if (s.mode === 'fight') {
        await driveBattle(label);
        continue;
      }
      return s;
    }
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

  async function moveOne(dir, tx, ty, label) {
    const before = await stateOrThrow(label + ' before move');
    if (before.mode !== 'field') throw new Error(label + ': expected field mode before move, got ' + before.mode);
    if (before.g.x === tx && before.g.y === ty) return before;
    const mapBefore = before.g.map;
    const fromX = before.g.x;
    const fromY = before.g.y;
    await pressInput(KEY_FOR_DIR[dir]);
    let st = null;
    for (let i = 0; i < 12; i++) {
      await tick(100, 1);
      st = await stateOrThrow(label + ' after move tick');
      if (st.g.map !== mapBefore) {
        if (st.mode === 'field' && st.g.x === tx && st.g.y === ty) return st;
        throw new Error(label + ': map changed unexpectedly from ' + mapBefore + ' to ' + st.g.map + ' moving to (' + tx + ',' + ty + ')');
      }
      if (st.mode === 'fight') {
        record(label + ': wild encounter during move, driving real battle UI');
        await driveBattle(label + ' wild fight');
        st = await resolvePending(label + ' after wild fight');
        if (st.g.map !== mapBefore) {
          throw new Error(label + ': map changed during battle from ' + mapBefore + ' to ' + st.g.map);
        }
        if (st.mode === 'field' && !st.move && st.g.x === tx && st.g.y === ty) return st;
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

  function buildGrid(raw) {
    const w = raw.w;
    const h = raw.h;
    const pass = new Array(w * h).fill(false);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = raw.tiles[y] && raw.tiles[y][x];
        pass[y * w + x] = !!(t && t.walk === true);
      }
    }
    const events = Array.isArray(raw.events) ? raw.events : [];
    const eventAt = new Array(w * h).fill(null);
    for (const ev of events) {
      if (!ev || !Number.isInteger(ev.x) || !Number.isInteger(ev.y)) continue;
      if (ev.x < 0 || ev.x >= w || ev.y < 0 || ev.y >= h) continue;
      eventAt[ev.y * w + ev.x] = ev;
    }
    return { map: raw.map, w: w, h: h, pass: pass, events: events, eventAt: eventAt };
  }

  async function readMap(label) {
    const s = await stateOrThrow(label || 'readMap');
    const raw = await page.evaluate((g) => {
      const A = window.Atlas;
      const B = window.Book;
      if (!A || typeof A.tile !== 'function' || typeof A.events !== 'function') {
        return { error: 'Atlas contract missing (tile/events)' };
      }
      const map = B && B.maps ? B.maps[g.map] : null;
      if (!map || !Array.isArray(map.rows) || !map.rows.length) {
        return { error: 'Book map metadata missing for ' + g.map };
      }
      const h = map.rows.length;
      const w = String(map.rows[0] || '').length;
      const tiles = [];
      for (let y = 0; y < h; y++) {
        const row = [];
        for (let x = 0; x < w; x++) {
          let t = null;
          try { t = A.tile(g, x, y); } catch (e) { t = null; }
          row.push({
            walk: !!(t && t.walk === true),
            art: (t && t.art) ? String(t.art) : '',
            encounter: !!(t && t.encounter)
          });
        }
        tiles.push(row);
      }
      let evs = [];
      try { evs = A.events(g) || []; } catch (e) { evs = []; }
      if (!Array.isArray(evs)) evs = [];
      const events = [];
      for (let i = 0; i < evs.length; i++) {
        const ev = evs[i];
        if (!ev) continue;
        const x = Number(ev.x);
        const y = Number(ev.y);
        if (!isFinite(x) || !isFinite(y)) continue;
        events.push({
          id: ev.id === undefined ? '' : String(ev.id),
          x: x,
          y: y,
          art: ev.art === undefined ? '' : String(ev.art),
          name: ev.name === undefined ? '' : String(ev.name),
          building: ev.building === undefined ? '' : String(ev.building)
        });
      }
      return { map: g.map, w: w, h: h, tiles: tiles, events: events };
    }, s.g);
    if (raw.error) throw new Error(label + ': ' + raw.error);
    return { state: s, grid: buildGrid(raw) };
  }

  function bfsGrid(grid, sx, sy, blocked) {
    const w = grid.w;
    const h = grid.h;
    const n = w * h;
    const dist = new Int16Array(n);
    dist.fill(-1);
    const parent = new Array(n).fill(null);
    const start = (sx >= 0 && sx < w && sy >= 0 && sy < h) ? (sy * w + sx) : -1;
    if (start < 0) return { dist: dist, parent: parent, start: start, w: w, h: h };
    dist[start] = 0;
    const q = [start];
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % w;
      const cy = (cur / w) | 0;
      for (const [dir, dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const ni = ny * w + nx;
        if (dist[ni] !== -1) continue;
        if (!grid.pass[ni]) continue;
        if (blocked && blocked.has(ni)) continue;
        dist[ni] = dist[cur] + 1;
        parent[ni] = { prev: cur, dir: dir };
        q.push(ni);
      }
    }
    return { dist: dist, parent: parent, start: start, w: w, h: h };
  }

  function reachableNeighbor(bfs, grid, x, y) {
    let best = null;
    for (const [dir, dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= grid.w || ny < 0 || ny >= grid.h) continue;
      const ni = ny * grid.w + nx;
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
      steps.push({ x: cur % grid.w, y: (cur / grid.w) | 0, dir: p.dir });
      cur = p.prev;
    }
    steps.reverse();
    return steps;
  }

  async function findEvent(mapId, predicate, label) {
    const loaded = await readMap(label);
    const s = loaded.state;
    if (s.g.map !== mapId) throw new Error(label + ': expected map ' + mapId + ', on ' + s.g.map);
    if (s.mode !== 'field') throw new Error(label + ': expected field before route, mode=' + s.mode);
    const grid = loaded.grid;
    const bfs = bfsGrid(grid, s.g.x, s.g.y);
    let best = null;
    for (const ev of grid.events) {
      if (!predicate(ev)) continue;
      const nb = reachableNeighbor(bfs, grid, ev.x, ev.y);
      if (!nb) continue;
      const cand = { id: ev.id, x: ev.x, y: ev.y, art: ev.art, goalIdx: nb.idx, dist: nb.dist };
      if (!best || cand.dist < best.dist ||
          (cand.dist === best.dist && (cand.y < best.y || (cand.y === best.y && cand.x < best.x)))) {
        best = cand;
      }
    }
    if (!best) return null;
    const path = pathFromBfs(bfs, grid, best.goalIdx);
    if (!path) return null;
    best.path = path;
    return best;
  }

  async function triggerCandidate(mapId, cand, label) {
    for (const step of cand.path) {
      await moveOne(step.dir, step.x, step.y, label);
    }
    const s = await stateOrThrow(label + ' adjacent');
    if (s.mode !== 'field') throw new Error(label + ': expected field adjacent to ' + cand.id + ', mode=' + s.mode);
    if (s.g.map !== mapId) {
      throw new Error(label + ': map changed while walking to ' + cand.id + ' at (' + cand.x + ',' + cand.y + '), now ' + s.g.map);
    }
    const dir = dirToward(s.g.x, s.g.y, cand.x, cand.y);
    if (!dir) {
      throw new Error(label + ': not adjacent to ' + cand.id + ' at (' + cand.x + ',' + cand.y + '), at (' + s.g.x + ',' + s.g.y + ')');
    }
    await pressInput(KEY_FOR_DIR[dir]);
    await tick(40, 1);
    return await resolvePending(label + ' ' + cand.id);
  }

  async function triggerEventById(mapId, id, label, opts) {
    opts = opts || {};
    const cand = await findEvent(mapId, (ev) => ev.id === id, label + ' seek ' + id);
    if (!cand) {
      if (opts.optional) return null;
      const loaded = await readMap(label + ' list');
      const active = loaded.grid.events.map((e) => e.id + '@' + e.x + ',' + e.y).join(', ');
      throw new Error(label + ': active event "' + id + '" not found or not reachable on ' + mapId + ' from (' +
        loaded.state.g.x + ',' + loaded.state.g.y + '); active=[' + active + ']');
    }
    if (!opts.quiet) {
      const cur = await stateOrThrow(label + ' reach');
      record(label + ': reach event ' + id + ' at (' + cand.x + ',' + cand.y + ') from (' +
        cur.g.x + ',' + cur.g.y + ')');
    }
    return await triggerCandidate(mapId, cand, label + ' ' + id);
  }

  async function assertSpawn(s, mapId, spawnName, label) {
    const exp = await page.evaluate(([m, n]) => {
      if (!window.Atlas || typeof window.Atlas.spawn !== 'function') return null;
      return window.Atlas.spawn(m, n);
    }, [mapId, spawnName]);
    if (!exp) throw new Error(label + ': Atlas.spawn(' + mapId + ',' + spawnName + ') returned null');
    if (!s.g || s.g.map !== mapId || s.g.x !== exp.x || s.g.y !== exp.y) {
      throw new Error(label + ': expected ' + mapId + ' spawn ' + spawnName + ' at (' + exp.x + ',' + exp.y +
        '), got map=' + (s.g && s.g.map) + ' (' + (s.g && s.g.x) + ',' + (s.g && s.g.y) + ')');
    }
    if (exp.facing && s.g.facing !== exp.facing) {
      throw new Error(label + ': expected facing ' + exp.facing + ' at ' + mapId + ':' + spawnName + ', got ' + s.g.facing);
    }
    return exp;
  }

  async function tileInfo(x, y) {
    const s = await stateOrThrow('tile info');
    return await page.evaluate(([g, tx, ty]) => {
      if (!window.Atlas || typeof window.Atlas.tile !== 'function') return null;
      const t = window.Atlas.tile(g, tx, ty);
      return t ? { walk: !!t.walk, art: t.art || '', encounter: !!t.encounter } : null;
    }, [s.g, x, y]);
  }

  async function activeEventIds() {
    const loaded = await readMap('active events');
    return loaded.grid.events.map((e) => e.id);
  }

  async function closeTown(label) {
    let guard = 0;
    while (true) {
      const s = await stateOrThrow(label);
      if (s.mode !== 'town') break;
      guard++;
      if (guard > 12) throw new Error(label + ': town/town service did not close');
      await tapKey('Escape', 50);
    }
    return await resolvePending(label);
  }

  /* Clear reachable active events matching predicate/ids; each is marked handled. */
  async function clearEvents(mapId, label, opts) {
    opts = opts || {};
    let count = 0;
    let guard = 0;
    while (true) {
      guard++;
      if (guard > 120) throw new Error(label + ': too many events, possible loop');
      const loaded = await readMap(label + ' scan');
      const s = loaded.state;
      if (s.g.map !== mapId) return count;
      if (s.mode !== 'field') throw new Error(label + ': expected field while clearing, mode=' + s.mode);
      const grid = loaded.grid;
      const bfs = bfsGrid(grid, s.g.x, s.g.y);
      let best = null;
      for (const ev of grid.events) {
        if (opts.skip && opts.skip(ev)) continue;
        if (opts.ids && opts.ids.indexOf(ev.id) < 0) continue;
        if (opts.predicate && !opts.predicate(ev)) continue;
        if (handledEvents.has(mapId + ':' + ev.id)) continue;
        const nb = reachableNeighbor(bfs, grid, ev.x, ev.y);
        if (!nb) continue;
        const cand = { id: ev.id, x: ev.x, y: ev.y, art: ev.art, goalIdx: nb.idx, dist: nb.dist };
        if (!best || cand.dist < best.dist ||
            (cand.dist === best.dist && (cand.y < best.y || (cand.y === best.y && cand.x < best.x)))) {
          best = cand;
        }
      }
      if (!best) break;
      const path = pathFromBfs(bfs, grid, best.goalIdx);
      if (!path) break;
      best.path = path;
      const before = await stateOrThrow(label + ' before ' + best.id);
      record(label + ': action ' + best.id + ' at (' + best.x + ',' + best.y + ')');
      const after = await triggerCandidate(mapId, best, label + ' ' + best.id);
      handledEvents.add(mapId + ':' + best.id);
      count++;
      const flags = (after.g && after.g.flags) || {};
      const won = (after.g && after.g.won) || {};
      const a = best.id;
      if ((after.g && after.g.map) === mapId) {
        if (a.indexOf('chest') >= 0) {
          record(label + ': chest ' + a + ' handled (flags.' + a + '=' + !!flags[a] + ')');
        } else if (!!won[a] || a === 'warden' || a === 'tidekeeper' || a.indexOf('fight') >= 0) {
          record(label + ': fight ' + a + ' complete (won=' + !!won[a] + ', flags.' + a + '=' + !!flags[a] +
            ', +' + Math.max(0, after.g.xp - before.g.xp) + ' xp, +' + Math.max(0, after.g.gold - before.g.gold) +
            ' gold, level ' + after.g.level + ')');
        } else {
          record(label + ': action ' + a + ' complete (level ' + after.g.level + ')');
        }
      }
      if (opts.max && count >= opts.max) break;
    }
    return count;
  }

  function itemMapsEqual(a, b) {
    const ak = Object.keys(a || {}).sort();
    const bk = Object.keys(b || {}).sort();
    if (ak.join(',') !== bk.join(',')) return false;
    for (const k of ak) if (a[k] !== b[k]) return false;
    return true;
  }

  function checkNewGameContract(g) {
    const bad = [];
    if (!g || typeof g !== 'object') {
      bad.push('state is not an object');
    } else {
      if ((g.stage) !== 'arrive') bad.push('g.stage expected arrive, got ' + g.stage);
      for (const [k, v] of [['rng', 12345], ['gold', 0], ['xp', 0], ['level', 1]]) {
        if (k === 'rng') {
          if (typeof g.rng !== 'number' || !isFinite(g.rng)) bad.push('g.rng is not numeric');
        } else if (g[k] !== v) bad.push('g.' + k + ' expected ' + v + ', got ' + g[k]);
      }
      if (!g.flags || typeof g.flags !== 'object' || Array.isArray(g.flags)) bad.push('g.flags is not a plain object');
      if (!g.won || typeof g.won !== 'object' || Array.isArray(g.won)) bad.push('g.won is not a plain object');
      const exItems = (meta && meta.startingItems) || {};
      const items = (g.items && typeof g.items === 'object') ? g.items : {};
      for (const k of Object.keys(exItems)) {
        if (items[k] !== exItems[k]) bad.push('g.items.' + k + ' expected ' + exItems[k] + ', got ' + items[k]);
      }
      const baseHeroes = (meta && meta.heroes) || {};
      if (!Array.isArray(g.heroes) || g.heroes.length !== 4) {
        bad.push('g.heroes expected 4 heroes');
      } else {
        const ids = g.heroes.map((h) => h && h.id).join(',');
        if (ids !== 'aldric,mira,orin,rowan') bad.push('hero ids expected aldric,mira,orin,rowan, got ' + ids);
        for (const id of Object.keys(baseHeroes)) {
          const h = g.heroes.find((x) => x && x.id === id);
          const base = baseHeroes[id];
          if (!h) { bad.push('missing hero ' + id); continue; }
          if (typeof h.name !== 'string' || !h.name) bad.push('hero ' + id + ' missing name');
          const map = { maxHp: 'hp', maxMp: 'mp', str: 'str', def: 'def', mag: 'mag', agi: 'agi' };
          for (const field of Object.keys(map)) {
            if (typeof h[field] !== 'number' || !isFinite(h[field])) bad.push('hero ' + id + ' missing numeric ' + field);
            if (base[map[field]] !== undefined && h[field] !== base[map[field]]) {
              bad.push('hero ' + id + ' ' + field + ' expected ' + base[map[field]] + ', got ' + h[field]);
            }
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

  async function waitForBoot() {
    let bootErr = null;
    try {
      await page.evaluate(() => {
        if (window.BookReady && typeof window.BookReady.then === 'function') return window.BookReady;
        return null;
      });
    } catch (err) {
      bootErr = err;
    }
    if (bootErr) {
      let diag = '';
      try {
        diag = await page.evaluate(() => {
          const d = window.BookDiagnostics;
          if (d) return JSON.stringify({ script: d.script, errors: d.errors || [] });
          if (window.BookError) return String(window.BookError.message || window.BookError);
          return '';
        });
      } catch (e) { diag = ''; }
      throw new Error('campaign boot failed: ' + ((bootErr && bootErr.message) || bootErr) + (diag ? ' [' + diag + ']' : ''));
    }
    await tick(16, 2);
  }

  async function loadMeta() {
    meta = await page.evaluate(() => {
      const B = window.Book;
      if (!B || !B.manifest || !B.catalog) return null;
      const mf = B.manifest;
      const heroes = {};
      const list = Array.isArray(B.catalog.heroes) ? B.catalog.heroes : [];
      for (const h of list) if (h && h.id) heroes[h.id] = Object.assign({}, h);
      return {
        id: mf.id,
        entry: mf.entry,
        recovery: mf.recovery,
        homeward: mf.homeward && typeof mf.homeward === 'object'
          ? { map: mf.homeward.map, spawn: mf.homeward.spawn }
          : null,
        lightFlag: mf.lightFlag,
        maps: Array.isArray(mf.maps) ? mf.maps.slice() : [],
        startingItems: Object.assign({}, B.catalog.startingItems || {}),
        heroes: heroes
      };
    });
    if (!meta) throw new Error('window.Book metadata unavailable after boot');
    saveKey = 'tot-island-v1:' + meta.id;
  }

  async function verifyApis() {
    const info = await page.evaluate(() => {
      const has = (o, ks) => !!o && typeof o === 'object' && ks.every((k) => typeof o[k] === 'function');
      const b = window.Book;
      return {
        bridge: !!(window.__TOT_SMOKE__ && typeof window.__TOT_SMOKE__.getState === 'function'),
        fightBridge: !!(window.__TOT_SMOKE_FIGHT__ && typeof window.__TOT_SMOKE_FIGHT__.getState === 'function'),
        Pixel: has(window.Pixel, ['box', 'text']),
        RPG: has(window.RPG, ['newGame', 'gain', 'rest', 'random']),
        Town: has(window.Town, ['open', 'input', 'draw']),
        VillageArt: has(window.VillageArt, ['draw']),
        IslandArt: has(window.IslandArt, ['draw']),
        TowerArt: has(window.TowerArt, ['draw']),
        AdventureFight: has(window.AdventureFight, ['start', 'input', 'draw']),
        FoeArt: has(window.FoeArt, ['draw']),
        Atlas: has(window.Atlas, ['test', 'tile', 'events', 'spawn']),
        Book: !!(b && b.manifest && b.maps && b.catalog && Object.keys(b.maps).length > 0)
      };
    });
    if (!info.bridge) throw new Error('campaign.js read-only state bridge is missing (route interception failed)');
    if (!info.fightBridge) throw new Error('fight.js read-only state bridge is missing (route interception failed)');
    for (const name of ['Pixel', 'RPG', 'Town', 'VillageArt', 'IslandArt', 'TowerArt', 'AdventureFight', 'FoeArt', 'Atlas', 'Book']) {
      if (!info[name]) {
        fail('missing shared API: window.' + name);
        record('API check missing: window.' + name);
      }
    }
    if (!info.Atlas || !info.Book) throw new Error('Book/Atlas unavailable after boot; cannot run the island route');
    record('API check passed: ' + Object.keys(info).filter((k) => info[k]).join(', '));
  }

  async function startNewGameFlow() {
    let s = await stateOrThrow('boot');
    if (s.mode !== 'title') throw new Error('expected title mode on boot, got ' + s.mode);
    record('title: hasSave=' + s.hasSave + ', choice=' + s.titleChoice);

    if (s.hasSave) {
      let guard = 0;
      while (s.titleChoice !== 1 && guard < 4) {
        await tapKey('ArrowUp', 50);
        s = await stateOrThrow('title choose new');
        guard++;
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
      await tapKey('Enter', 60);
    }
    s = await stateOrThrow('new game started');
    if (s.mode === 'confirm') {
      await tapKey('e', 60);
      s = await stateOrThrow('new game confirmed');
    }
    s = await resolvePending('new game intro');
    if (s.mode !== 'field' || !s.g) throw new Error('new game did not reach field mode (mode=' + s.mode + ')');
    await assertSpawn(s, meta.entry.map, meta.entry.spawn, 'new game entry');
    if (s.g.stage !== 'arrive') throw new Error('new game expected stage arrive, got ' + s.g.stage);
    checkNewGameContract(s.g);
    record('new game ready: ' + s.g.map + ' (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing + ', stage=arrive');
    return s;
  }

  async function walkToPoint(mapId, tx, ty, label, visitedTiles, opts) {
    opts = opts || {};
    const loaded = await readMap(label);
    const s = loaded.state;
    if (s.g.map !== mapId) throw new Error(label + ': expected map ' + mapId + ', on ' + s.g.map);
    let blocked = null;
    if (opts.avoidEvents) {
      blocked = new Set();
      for (const ev of loaded.grid.events) {
        if (ev.x === tx && ev.y === ty) continue;
        if (ev.x < 0 || ev.x >= loaded.grid.w || ev.y < 0 || ev.y >= loaded.grid.h) continue;
        blocked.add(ev.y * loaded.grid.w + ev.x);
      }
    }
    const bfs = bfsGrid(loaded.grid, s.g.x, s.g.y, blocked);
    const goal = ty * loaded.grid.w + tx;
    if (tx < 0 || tx >= loaded.grid.w || ty < 0 || ty >= loaded.grid.h) {
      throw new Error(label + ': target (' + tx + ',' + ty + ') out of bounds');
    }
    if (bfs.dist[goal] < 0) {
      throw new Error(label + ': no walkable route from (' + s.g.x + ',' + s.g.y + ') to (' + tx + ',' + ty + ') on ' + mapId);
    }
    const path = pathFromBfs(bfs, loaded.grid, goal);
    if (!path) throw new Error(label + ': could not reconstruct path to (' + tx + ',' + ty + ')');
    const visited = new Set();
    for (const step of path) {
      await moveOne(step.dir, step.x, step.y, label);
      visited.add(step.x + ',' + step.y);
    }
    if (visitedTiles && visitedTiles.length) {
      for (const vt of visitedTiles) {
        if (!visited.has(vt.x + ',' + vt.y)) {
          throw new Error(label + ': route did not cross required tile (' + vt.x + ',' + vt.y + ')');
        }
      }
    }
    const after = await stateOrThrow(label + ' arrived');
    if (after.g.map !== mapId || after.g.x !== tx || after.g.y !== ty) {
      throw new Error(label + ': expected (' + tx + ',' + ty + ') on ' + mapId + ', got (' + after.g.x + ',' + after.g.y + ') on ' + after.g.map);
    }
    return after;
  }

  async function crossingOverlayTiles(mapId) {
    return await page.evaluate((id) => {
      const m = window.Book && window.Book.maps ? window.Book.maps[id] : null;
      const ovs = m && Array.isArray(m.overlays) ? m.overlays : [];
      const out = [];
      for (const o of ovs) {
        if (o && o.when && o.when.flag === 'crossing') out.push({ x: Number(o.x), y: Number(o.y) });
      }
      return out;
    }, mapId);
  }

  async function tileStates(tiles) {
    const s = await stateOrThrow('tile states');
    return await page.evaluate(([g, list]) => {
      const A = window.Atlas;
      const out = [];
      for (const t of list) {
        const r = A && typeof A.tile === 'function' ? A.tile(g, t.x, t.y) : null;
        out.push({ x: t.x, y: t.y, walk: !!(r && r.walk), art: (r && r.art) ? String(r.art) : '' });
      }
      return out;
    }, [s.g, tiles]);
  }

  async function talkMaren(label) {
    const before = await stateOrThrow(label);
    const s = await triggerEventById('village', 'village-maren', label);
    if (s.mode !== 'field' || s.g.map !== 'village') {
      throw new Error(label + ': expected field on village after Maren, got mode=' + s.mode + ' map=' + s.g.map);
    }
    return { before: before, after: s };
  }

  async function visitInnAndStore() {
    let s = await triggerEventById('village', 'inn', 'inn door');
    if (s.mode !== 'field' || s.g.map !== 'inn') {
      throw new Error('inn door: expected inn local map, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'inn', 'south', 'inn entry');
    record('inn: entered local interior at (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);

    s = await triggerEventById('inn', 'inn-bed-left', 'inn bed');
    if (s.mode !== 'field' || s.g.map !== 'inn') throw new Error('inn bed: did not return to inn field');
    for (const h of s.g.heroes || []) {
      if (h.hp !== h.maxHp || h.mp !== h.maxMp) throw new Error('inn bed: ' + h.id + ' not fully rested');
    }
    record('inn: free bed rest restored full HP/MP');

    let svc = await triggerEventById('inn', 'inn-innkeeper', 'inn service');
    if (svc.mode !== 'town' || svc.townKind !== 'inn') {
      throw new Error('inn service: expected town mode kind inn, got mode=' + svc.mode + ' kind=' + svc.townKind);
    }
    record('inn: innkeeper opened service inn (town UI)');
    s = await closeTown('inn service close');
    if (s.mode !== 'field' || s.g.map !== 'inn') throw new Error('inn service: did not close back to inn');

    s = await triggerEventById('inn', 'inn-exit', 'inn exit');
    if (s.mode !== 'field' || s.g.map !== 'village') {
      throw new Error('inn exit: expected village, got mode=' + s.mode + ' map=' + s.g.map);
    }
    const ret = await assertSpawn(s, 'village', 'return-inn', 'inn return');
    record('inn: returned beside door at (' + ret.x + ',' + ret.y + ') facing ' + ret.facing);

    s = await triggerEventById('village', 'store', 'store door');
    if (s.mode !== 'field' || s.g.map !== 'store') {
      throw new Error('store door: expected store local map, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'store', 'south', 'store entry');
    record('store: entered local interior at (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);

    svc = await triggerEventById('store', 'store-shopkeeper', 'store shop service');
    if (svc.mode !== 'town' || svc.townKind !== 'shop') {
      throw new Error('store shop: expected town mode kind shop, got mode=' + svc.mode + ' kind=' + svc.townKind);
    }
    record('store: shopkeeper opened service shop (town UI)');
    await closeTown('store shop close');

    svc = await triggerEventById('store', 'store-smith', 'store smith service');
    if (svc.mode !== 'town' || svc.townKind !== 'smith') {
      throw new Error('store smith: expected town mode kind smith, got mode=' + svc.mode + ' kind=' + svc.townKind);
    }
    record('store: smith opened service smith (town UI)');
    s = await closeTown('store smith close');
    if (s.mode !== 'field' || s.g.map !== 'store') throw new Error('store smith: did not close back to store');

    s = await triggerEventById('store', 'store-exit', 'store exit');
    if (s.mode !== 'field' || s.g.map !== 'village') {
      throw new Error('store exit: expected village, got mode=' + s.mode + ' map=' + s.g.map);
    }
    const ret2 = await assertSpawn(s, 'village', 'return-store', 'store return');
    record('store: returned beside door at (' + ret2.x + ',' + ret2.y + ') facing ' + ret2.facing);
  }

  async function verifyBrokenCrossing() {
    let s = await stateOrThrow('broken crossing start');
    if (s.g.map !== 'island') throw new Error('broken crossing: expected island, on ' + s.g.map);
    if (s.g.flags && s.g.flags.crossing) throw new Error('broken crossing: crossing flag already set before shrine');
    const tiles = await crossingOverlayTiles('island');
    if (!tiles.length) throw new Error('broken crossing: no crossing overlay tiles found in island.json');
    let states = await tileStates(tiles);
    for (const t of states) {
      if (t.walk) throw new Error('broken crossing: bridge tile (' + t.x + ',' + t.y + ') is walkable before repair');
    }
    record('island: broken bridge tiles blocked before repair (' + states.length + ' tiles, art=' + states[0].art + ')');

    const at = await triggerEventById('island', 'isl_bridge_south', 'island broken bridge');
    if (at.mode !== 'field' || at.g.map !== 'island') {
      throw new Error('broken bridge inspection: expected to stay on island field, got mode=' + at.mode + ' map=' + at.g.map);
    }
    if (at.g.flags && at.g.flags.crossing) throw new Error('broken bridge inspection: unexpectedly set flags.crossing');
    states = await tileStates(tiles);
    for (const t of states) {
      if (t.walk) throw new Error('broken bridge inspection: bridge tile (' + t.x + ',' + t.y + ') became walkable early');
    }
    record('island: inspected broken crossing; flags.crossing unset, bridge still blocked');
  }

  async function runBeachDetour() {
    let s = await triggerEventById('island', 'isl_to_beach', 'beach first');
    if (s.mode !== 'field' || s.g.map !== 'beach') {
      throw new Error('beach first: expected local beach map, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'beach', 'south', 'beach entry');
    record('beach: entered Eastern Beach local map at (' + s.g.x + ',' + s.g.y + ')');

    s = await triggerEventById('beach', 'beach_pet', 'beach pet');
    if (!(s.g.flags && s.g.flags.pet)) throw new Error('beach pet: flags.pet was not set');
    record('beach: found the harbor pet (flags.pet=true)');

    await clearEvents('beach', 'beach', { ids: ['beach_crab', 'beach_chest'] });
    s = await stateOrThrow('beach actions');
    const bf = s.g.flags || {};
    if (!bf.beach_crab) throw new Error('beach: beach_crab fight did not set flag after victory');
    if (!bf.beach_chest) throw new Error('beach: beach_chest did not set flag');
    record('beach: cleared crab battle and chest; flags.beach_crab/beach_chest set');

    s = await triggerEventById('beach', 'beach_exit', 'beach exit');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error('beach exit: expected island, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'island', 'beach', 'beach return');
    record('beach: returned to island beside beach landmark facing ' + s.g.facing);

    s = await triggerEventById('island', 'isl_to_village', 'island gate return');
    if (s.mode !== 'field' || s.g.map !== 'village') {
      throw new Error('island gate return: expected village, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'village', 'gate', 'village gate return');
    record('island: gate returned to village gate spawn (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);

    const before = await stateOrThrow('fisher before');
    s = await triggerEventById('village', 'village-fisher', 'fisher pet return');
    const flags = s.g.flags || {};
    if (!flags.petReturned) throw new Error('fisher: flags.petReturned was not set');
    const beforeGreater = (before.g.items && before.g.items.greater) || 0;
    const afterGreater = (s.g.items && s.g.items.greater) || 0;
    if (afterGreater !== beforeGreater + 1) throw new Error('fisher: expected one greater potion reward, before ' + beforeGreater + ' after ' + afterGreater);
    if (s.g.gold !== before.g.gold + 30) throw new Error('fisher: expected +30 gold, before ' + before.g.gold + ' after ' + s.g.gold);
    if (s.g.xp !== before.g.xp + 10) throw new Error('fisher: expected +10 xp, before ' + before.g.xp + ' after ' + s.g.xp);
    record('fisher: returned pet; reward +1 greater potion, +30 gold, +10 xp, flags.petReturned=true');

    s = await triggerEventById('village', 'gate', 'village gate again');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error('village gate again: expected island, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'island', 'town', 'island town again');
    record('beach detour complete: back on island at town spawn (' + s.g.x + ',' + s.g.y + ')');
  }

  async function runWoods() {
    let s = await triggerEventById('island', 'isl_to_woods', 'woods enter');
    if (s.mode !== 'field' || s.g.map !== 'woods') {
      throw new Error('woods enter: expected woods local map, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'woods', 'south', 'woods entry');
    record('woods: entered Whispering Woods at (' + s.g.x + ',' + s.g.y + ')');

    s = await triggerEventById('woods', 'woods_guard', 'woods guard');
    if (!(s.g.flags && (s.g.flags.woods_guard || (s.g.won && s.g.won.woods_guard)))) {
      throw new Error('woods guard: guarded encounter not recorded after battle');
    }
    s = await triggerEventById('woods', 'woods_offering', 'woods offering');
    if (!(s.g.flags && s.g.flags.offeringTaken)) throw new Error('woods offering: flags.offeringTaken not set');
    if (!((s.g.items && s.g.items.offering) >= 1)) throw new Error('woods offering: item offering not in inventory');
    record('woods: took shrine offering (item offering, flags.offeringTaken=true)');

    s = await triggerEventById('woods', 'woods_shortcut', 'woods shortcut');
    if (!(s.g.flags && s.g.flags.woodsShortcut)) throw new Error('woods shortcut: flags.woodsShortcut not set');
    record('woods: shortcut boulder moved (flags.woodsShortcut=true)');

    s = await triggerEventById('woods', 'woods_west', 'woods west');
    if (!(s.g.flags && (s.g.flags.woods_west || (s.g.won && s.g.won.woods_west)))) {
      throw new Error('woods west: encounter not recorded after battle');
    }
    s = await triggerEventById('woods', 'woods_chest', 'woods chest');
    if (!(s.g.flags && s.g.flags.woods_chest)) throw new Error('woods chest: flag not set');
    record('woods: cleared west trail and chest (flags.woods_west/woods_chest set)');

    s = await triggerEventById('woods', 'woods_exit', 'woods exit');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error('woods exit: expected island, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'island', 'woods', 'woods return');
    record('woods: returned to island at woods spawn (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);
  }

  async function runShrine() {
    let s = await triggerEventById('island', 'isl_to_shrine', 'shrine enter');
    if (s.mode !== 'field' || s.g.map !== 'shrine') {
      throw new Error('shrine enter: expected shrine local map, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'shrine', 'south', 'shrine entry');
    record('shrine: entered Abandoned Shrine at (' + s.g.x + ',' + s.g.y + ')');

    const before = await stateOrThrow('shrine before altar');
    s = await triggerEventById('shrine', 'shrine_altar', 'shrine altar');
    if (!(s.g.flags && s.g.flags.crossing)) throw new Error('shrine altar: flags.crossing not set');
    if (((s.g.items && s.g.items.offering) || 0) !== 0) throw new Error('shrine altar: offering was not consumed');
    if (s.g.gold !== before.g.gold + 20) throw new Error('shrine altar: expected +20 gold, before ' + before.g.gold + ' after ' + s.g.gold);
    if (s.g.xp !== before.g.xp + 15) throw new Error('shrine altar: expected +15 xp, before ' + before.g.xp + ' after ' + s.g.xp);
    record('shrine: placed offering, flags.crossing=true, offering consumed, reward +20 gold/+15 xp');

    const gardenTiles = await crossingOverlayTiles('shrine');
    if (gardenTiles.length) {
      const gstates = await tileStates(gardenTiles);
      for (const t of gstates) {
        if (!t.walk) throw new Error('shrine garden: crossing overlay tile (' + t.x + ',' + t.y + ') still blocked');
      }
      record('shrine: garden footbridge repaired by crossing flag (' + gstates.length + ' tile)');
    }

    const beforeRepeat = await stateOrThrow('shrine repeat before');
    s = await triggerEventById('shrine', 'shrine_altar', 'shrine altar repeat');
    if (!(s.g.flags && s.g.flags.crossing)) throw new Error('shrine repeat: flags.crossing lost');
    if (((s.g.items && s.g.items.offering) || 0) !== 0) throw new Error('shrine repeat: offering reappeared');
    if (s.g.gold !== beforeRepeat.g.gold || s.g.xp !== beforeRepeat.g.xp || s.g.level !== beforeRepeat.g.level) {
      throw new Error('shrine repeat: duplicate rewards granted (gold ' + beforeRepeat.g.gold + '->' + s.g.gold +
        ', xp ' + beforeRepeat.g.xp + '->' + s.g.xp + ')');
    }
    record('shrine: repeat visit gave no duplicate reward');

    const chest = await triggerEventById('shrine', 'shrine_gardenChest', 'shrine garden chest', { optional: true });
    if (chest) {
      if (!(chest.g.flags && chest.g.flags.shrineGardenChest)) throw new Error('shrine garden chest: flag not set');
      record('shrine: opened garden chest (flags.shrineGardenChest=true)');
    }

    s = await triggerEventById('shrine', 'shrine_exit', 'shrine exit');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error('shrine exit: expected island, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'island', 'shrine', 'shrine return');
    record('shrine: returned to island at shrine spawn (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);
  }

  async function verifyRestoredBridgeAndCross() {
    let s = await stateOrThrow('restored bridge start');
    if (s.g.map !== 'island') throw new Error('restored bridge: expected island, on ' + s.g.map);
    if (!(s.g.flags && s.g.flags.crossing)) throw new Error('restored bridge: flags.crossing missing');
    const tiles = await crossingOverlayTiles('island');
    if (!tiles.length) throw new Error('restored bridge: no island crossing overlay tiles in metadata');
    const states = await tileStates(tiles);
    for (const t of states) {
      if (!t.walk) throw new Error('restored bridge: tile (' + t.x + ',' + t.y + ') still not walkable after crossing');
      if (t.art !== 'bridge') throw new Error('restored bridge: tile (' + t.x + ',' + t.y + ') art expected bridge, got ' + t.art);
    }
    const ids = await activeEventIds();
    if (ids.indexOf('isl_bridge_south') >= 0 || ids.indexOf('isl_bridge_north') >= 0) {
      throw new Error('restored bridge: blocked bridge events still active after crossing');
    }
    record('island: repaired bridge overlay active; all ' + states.length + ' tiles walkable as bridge');

    metrics.levelAtBridge = s.g.level;
    metrics.bridgeLevelRecorded = true;
    record('playtest: level at bridge=' + s.g.level + ' (gold=' + s.g.gold + ', xp=' + s.g.xp + ')');

    const bridgeX = tiles[0].x;
    const northY = Math.min.apply(null, tiles.map((t) => t.y)) - 1;
    const after = await walkToPoint('island', bridgeX, northY, 'cross restored bridge', tiles);
    if (!(after.g.flags && after.g.flags.crossing)) throw new Error('cross restored bridge: crossing flag lost while crossing');
    if (after.g.y > northY) throw new Error('cross restored bridge: party did not reach north bank');
    record('island: crossed restored Old Stone Bridge from south to north bank at (' + after.g.x + ',' + after.g.y + ')');
    return after;
  }

  async function runNorthApproachAndTowerEntry() {
    let s = await triggerEventById('island', 'isl_tough_crag', 'island north crag');
    if (s.mode !== 'field' || s.g.map !== 'island') throw new Error('north crag: did not stay on island field');
    if (!(s.g.won && s.g.won.isl_tough_crag)) throw new Error('north crag: won.isl_tough_crag not set after battle');
    record('island north: cleared crag guardians (won.isl_tough_crag=true), level ' + s.g.level);

    s = await triggerEventById('island', 'isl_to_tower', 'tower door');
    if (s.mode !== 'field' || s.g.map !== 'f1') {
      throw new Error('tower door: expected tower floor f1, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'f1', 'south', 'tower entry');
    metrics.levelAtTower = s.g.level;
    metrics.towerLevelRecorded = true;
    record('playtest: level at tower=' + s.g.level + ' (gold=' + s.g.gold + ', xp=' + s.g.xp + ')');
    record('tower: entered f1 at (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);
    return s;
  }

  function assertFlagSet(g, names, label) {
    const flags = (g && g.flags) || {};
    const won = (g && g.won) || {};
    for (const n of names) {
      if (!flags[n] && !won[n]) throw new Error(label + ': expected flag/won "' + n + '" to be set');
    }
  }

  async function runTower() {
    const floors = ['f1', 'f2', 'f3', 'f4', 'f5'];
    for (let fi = 0; fi < floors.length; fi++) {
      const mapId = floors[fi];
      let s = await stateOrThrow('tower ' + mapId + ' start');
      if (s.mode !== 'field' || s.g.map !== mapId) {
        throw new Error('tower ' + mapId + ': expected field on ' + mapId + ', got mode=' + s.mode + ' map=' + s.g.map);
      }
      if (fi > 0) await assertSpawn(s, mapId, 'south', 'tower ' + mapId + ' entry');
      record('[' + mapId + '] begin at (' + s.g.x + ',' + s.g.y + ') flags=' + JSON.stringify(s.g.flags || {}));

      let ids = await activeEventIds();
      if (mapId === 'f2' && !(s.g.flags && s.g.flags.drain) && ids.indexOf('f2_north') >= 0) {
        throw new Error('[f2] north exit active before drain');
      }
      if (mapId === 'f3' && !(s.g.flags && s.g.flags.warden) && ids.indexOf('f3_north') >= 0) {
        throw new Error('[f3] north exit active before warden');
      }
      if (mapId === 'f5' && !(s.g.flags && s.g.flags.tidekeeper) && ids.indexOf('crystal') >= 0) {
        throw new Error('[f5] crystal event active before tidekeeper');
      }

      const skipIds = new Set([mapId + '_south', mapId + '_north', 'crystal', 'fountain']);
      await clearEvents(mapId, 'tower ' + mapId, { skip: (ev) => skipIds.has(ev.id) });

      s = await stateOrThrow('tower ' + mapId + ' after clear');
      if (s.mode !== 'field' || s.g.map !== mapId) {
        throw new Error('[tower ' + mapId + '] left floor unexpectedly during actions (mode=' + s.mode + ' map=' + s.g.map + ')');
      }
      const flags = s.g.flags || {};
      const won = s.g.won || {};
      const loadedAfter = await readMap('tower ' + mapId + ' leftover');
      const leftover = loadedAfter.grid.events.filter((ev) => !skipIds.has(ev.id)).map((ev) => ev.id);
      if (leftover.length) {
        throw new Error('[tower ' + mapId + '] unreachable/leftover events after clearing: ' + leftover.join(', '));
      }

      if (mapId === 'f1') {
        assertFlagSet(s.g, ['f1_a', 'f1_b', 'f1_c1', 'f1_c2'], '[f1]');
        record('[f1] cleared fights f1_a/f1_b and chests f1_c1/f1_c2');
      } else if (mapId === 'f2') {
        if (!flags.drain) throw new Error('[f2] drain switch did not set flags.drain');
        assertFlagSet(s.g, ['f2_a', 'f2_b', 'f2_c1', 'f2_c2'], '[f2]');
        ids = await activeEventIds();
        if (ids.indexOf('f2_north') < 0) throw new Error('[f2] north exit did not unlock after drain');
        record('[f2] pulled drain switch, cleared fights/chests, north stairs unlocked');
      } else if (mapId === 'f3') {
        if (!flags.warden) throw new Error('[f3] Iron Warden battle did not set flags.warden');
        assertFlagSet(s.g, ['warden', 'f3_a', 'f3_b', 'f3_c1', 'f3_c2'], '[f3]');
        ids = await activeEventIds();
        if (ids.indexOf('f3_north') < 0) throw new Error('[f3] north exit did not unlock after warden');
        record('[f3] defeated Iron Warden and battles, opened chests, north stairs unlocked');
      } else if (mapId === 'f4') {
        assertFlagSet(s.g, ['f4_a', 'f4_b', 'f4_c1', 'f4_c2'], '[f4]');
        const ft = await triggerEventById('f4', 'fountain', 'tower f4 fountain');
        if (ft.mode !== 'field' || ft.g.map !== 'f4') throw new Error('[f4] fountain did not settle on field');
        for (const h of ft.g.heroes || []) {
          if (h.hp !== h.maxHp || h.mp !== h.maxMp) throw new Error('[f4] fountain did not fully restore ' + h.id);
        }
        record('[f4] cleared fights/chests, drank fountain: party fully restored');
        s = ft;
      } else if (mapId === 'f5') {
        if (!flags.tidekeeper) throw new Error('[f5] Tidekeeper battle did not set flags.tidekeeper');
        assertFlagSet(s.g, ['tidekeeper', 'f5_a', 'f5_b', 'f5_c1', 'f5_c2'], '[f5]');
        ids = await activeEventIds();
        if (ids.indexOf('crystal') < 0) throw new Error('[f5] crystal event did not activate after tidekeeper');
        record('[f5] defeated Tidekeeper and battles, opened chests; crystal is active');
      }

      if (mapId === 'f5') {
        s = await triggerEventById('f5', 'crystal', 'tower crystal');
        if (s.mode !== 'beam') throw new Error('[f5] crystal did not start beam, mode=' + s.mode);
        if (!(s.g.flags && s.g.flags.crystalRestored)) throw new Error('[f5] crystal did not set flags.crystalRestored');
        if (!meta.lightFlag || !s.g.flags[meta.lightFlag]) {
          throw new Error('[f5] manifest lightFlag "' + meta.lightFlag + '" not set by ending');
        }
        if (s.g.stage !== 'return') throw new Error('[f5] crystal expected stage return, got ' + s.g.stage);
        await assertSpawn(s, meta.entry.map, meta.entry.spawn, 'crystal ending entry');
        record('[f5] crystal awakened: mode=beam, map=' + s.g.map + ', stage=return, lightFlag=' + meta.lightFlag);
        return s;
      }

      const next = floors[fi + 1];
      s = await triggerEventById(mapId, mapId + '_north', 'tower ' + mapId + ' north exit');
      if (s.mode !== 'field' || s.g.map !== next) {
        throw new Error('[tower ' + mapId + '] north exit expected ' + next + ', got mode=' + s.mode + ' map=' + s.g.map);
      }
      await assertSpawn(s, next, 'south', 'tower ' + next + ' entry');
      record('tower: entered ' + next + ' at (' + s.g.x + ',' + s.g.y + ')');
    }
    throw new Error('tower route did not reach crystal');
  }

  async function resolveBeamAndReward() {
    let s = await stateOrThrow('beam start');
    if (s.mode !== 'beam') throw new Error('beam start: expected mode beam, got ' + s.mode);
    await tick(100, 10);
    s = await stateOrThrow('beam ticked');
    if (s.mode === 'beam') {
      await tapKey('e', 60);
      s = await stateOrThrow('beam confirm');
    }
    let guard = 0;
    while (s.mode === 'beam' && guard < 40) {
      await tick(100, 1);
      s = await stateOrThrow('beam advance');
      guard++;
    }
    if (s.mode !== 'reward') throw new Error('beam: expected reward mode, got ' + s.mode);
    record('reward panel: xp=' + (s.lastReward && s.lastReward.xp) + ', gold=' + (s.lastReward && s.lastReward.gold));
    await tick(100, 2);
    await tapKey('e', 80);
    s = await stateOrThrow('reward confirm');
    guard = 0;
    while (s.mode === 'reward' && guard < 5) {
      await tick(100, 1);
      await tapKey('e', 60);
      s = await stateOrThrow('reward close retry');
      guard++;
    }
    if (s.mode !== 'field') throw new Error('reward: did not return to field (mode=' + s.mode + ')');
    const expected = meta.homeward || meta.entry;
    const expectedKind = meta.homeward ? 'homeward' : 'entry';
    if (s.g.map !== expected.map) {
      throw new Error('reward: expected ' + expectedKind + ' map ' + expected.map + ', got ' + s.g.map);
    }
    if (s.g.stage !== 'return') throw new Error('reward: expected stage return, got ' + s.g.stage);
    if (!(s.g.flags && s.g.flags.crystalRestored)) throw new Error('reward: crystalRestored flag missing');
    await assertSpawn(s, expected.map, expected.spawn, 'ending return spawn');
    record('reward closed: back in ' + s.g.map + ' at (' + s.g.x + ',' + s.g.y + '), stage=return, crystalRestored=true (' +
      expectedKind + ')');
    return s;
  }

  async function returnHomeFromTower() {
    const label = 'homeward';
    let s = await stateOrThrow(label + ' start');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error(label + ': expected field on island after reward, got mode=' + s.mode + ' map=' + s.g.map);
    }
    if (!(s.g.flags && s.g.flags.crossing)) throw new Error(label + ': flags.crossing missing');
    if (!(s.g.flags && s.g.flags.crystalRestored)) throw new Error(label + ': flags.crystalRestored missing');
    const tiles = await crossingOverlayTiles('island');
    if (!tiles.length) throw new Error(label + ': no island crossing overlay tiles in metadata');
    const states = await tileStates(tiles);
    for (const t of states) {
      if (!t.walk) throw new Error(label + ': bridge tile (' + t.x + ',' + t.y + ') not walkable');
      if (t.art !== 'bridge') throw new Error(label + ': bridge tile (' + t.x + ',' + t.y + ') art expected bridge, got ' + t.art);
    }
    const town = await page.evaluate(() => {
      return window.Atlas && typeof window.Atlas.spawn === 'function' ? window.Atlas.spawn('island', 'town') : null;
    });
    if (!town) throw new Error(label + ': Atlas.spawn(island,town) returned null');
    s = await walkToPoint('island', town.x, town.y, label + ' south via repaired bridge', tiles, { avoidEvents: true });
    record('homeward: walked south from tower across repaired bridge to town spawn (' + s.g.x + ',' + s.g.y + ')');
    s = await triggerEventById('island', 'isl_to_village', label + ' enter village');
    if (s.mode !== 'field' || s.g.map !== 'village') {
      throw new Error(label + ': expected village via isl_to_village, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'village', 'gate', label + ' village gate');
    record('homeward: entered village via isl_to_village at gate spawn (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);
    return s;
  }

  async function returnToMaren() {
    const label = 'Maren return';
    const res = await talkMaren(label);
    const s = res.after;
    if (!(s.g.flags && s.g.flags.marenDone)) throw new Error(label + ': flags.marenDone not set');
    if (s.g.stage !== 'done') throw new Error(label + ': expected stage done, got ' + s.g.stage);
    let objective = '';
    try {
      objective = await page.evaluate((g) => window.Atlas.objective ? window.Atlas.objective(g) : '', s.g);
    } catch (e) { objective = ''; }
    record('Maren: acknowledged restored crystal (stage=done, flags.marenDone=true)' +
      (objective ? '; objective="' + objective.replace(/\n/g, ' / ') + '"' : ''));
    return s;
  }

  async function verifyDoneReload(before) {
    const savedRaw = await page.evaluate((key) => {
      try { return window.localStorage.getItem(key); } catch (e) { return null; }
    }, saveKey);
    if (!savedRaw) {
      fail('localStorage save missing before reload (' + saveKey + ')');
    } else {
      let parsed = null;
      try { parsed = JSON.parse(savedRaw); } catch (e) { parsed = null; }
      record('localStorage save present before reload: key=' + saveKey + ', ' + savedRaw.length + ' chars' +
        (parsed ? ', version=' + parsed.v + ', campaign=' + parsed.campaign : ''));
      if (!parsed) fail('save payload is not valid JSON');
      else {
        if (parsed.campaign !== meta.id) fail('save campaign id expected ' + meta.id + ', got ' + parsed.campaign);
        if (typeof parsed.v !== 'number') fail('save version missing');
      }
    }

    await page.reload({ waitUntil: 'load' });
    await waitForBoot();
    await verifyTouchLayout('after reload');
    let s = await stateOrThrow('after reload');
    if (s.mode !== 'title') throw new Error('after reload expected title mode, got ' + s.mode);
    if (!s.hasSave) throw new Error('after reload expected hasSave=true from saved game');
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
    if (s.g.gold !== before.g.gold || s.g.xp !== before.g.xp || s.g.level !== before.g.level) {
      fail('reload: gold/xp/level changed across reload (before ' + before.g.gold + '/' + before.g.xp + '/' +
        before.g.level + ', after ' + s.g.gold + '/' + s.g.xp + '/' + s.g.level + ')');
    } else {
      record('reload: gold=' + s.g.gold + ', xp=' + s.g.xp + ', level=' + s.g.level + ' preserved');
    }
    if (!itemMapsEqual(before.g.items, s.g.items)) fail('reload: items changed across reload');
    else record('reload: inventory preserved');

    const bflags = before.g.flags || {};
    const aflags = s.g.flags || {};
    let flagLost = false;
    for (const k of Object.keys(bflags)) {
      if (bflags[k] && !aflags[k]) {
        flagLost = true;
        fail('reload: lost flag ' + k);
      }
    }
    if (!flagLost) record('reload: all ' + Object.keys(bflags).filter((k) => bflags[k]).length + ' set flags preserved (crossing/drain/warden/tidekeeper/crystalRestored)');
    const bwon = before.g.won || {};
    const awon = s.g.won || {};
    let wonLost = false;
    for (const k of Object.keys(bwon)) {
      if (bwon[k] && !awon[k]) {
        wonLost = true;
        fail('reload: lost won encounter ' + k);
      }
    }
    if (!wonLost) record('reload: all ' + Object.keys(bwon).filter((k) => bwon[k]).length + ' won encounters preserved');
    if (before.g.flags && before.g.flags.crystalRestored && !(s.g.flags && s.g.flags.crystalRestored)) {
      fail('reload: crystalRestored flag missing after Continue');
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
    if (CAPTURE_DIR) fs.mkdirSync(CAPTURE_DIR, { recursive: true });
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
      if (/\/field\/(loader|campaign|maps|fight|atlas|validation|island)\.js/.test(u) || /\/content\//.test(u)) {
        record('requestfailed: ' + u);
      }
    });

    record('mode: ' + (TOUCH ? 'TOUCH (390x844 virtual buttons)' : 'KEYBOARD') +
      ' | route: ' + (BEACH ? 'BEACH-FIRST (optional pet detour)' : 'DIRECT'));
    record('target: ' + targetUrl);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
    await waitForBoot();
    await verifyTouchLayout('initial');
    await loadMeta();
    meta.startVirtual = await page.evaluate(() => window.__smokeClock ? window.__smokeClock.now() : 0);
    metrics.startVirtual = meta.startVirtual;
    virtualNow = meta.startVirtual;
    record('Book loaded: campaign=' + meta.id + ', maps=[' + meta.maps.join(',') + '], entry=' +
      meta.entry.map + ':' + meta.entry.spawn + ', recovery=' + meta.recovery.map + ':' + meta.recovery.spawn +
      ', homeward=' + (meta.homeward ? meta.homeward.map + ':' + meta.homeward.spawn : 'legacy entry'));
    await verifyApis();
    record('read-only state bridges installed for campaign.js and fight.js; real battle UI driving enabled');

    await startNewGameFlow();

    let s = await triggerEventById(meta.entry.map, 'village-maren', 'Maren first');
    if (!(s.g.flags && s.g.flags.questAccepted)) throw new Error('Maren first: flags.questAccepted not set');
    if (s.g.stage !== 'accepted') throw new Error('Maren first: expected stage accepted, got ' + s.g.stage);
    record('Maren: quest accepted (stage=accepted, flags.questAccepted=true)');

    await visitInnAndStore();

    await startCapture();
    s = await triggerEventById('village', 'gate', 'village gate');
    if (s.mode !== 'field' || s.g.map !== 'island') {
      throw new Error('village gate: expected island overworld, got mode=' + s.mode + ' map=' + s.g.map);
    }
    await assertSpawn(s, 'island', 'town', 'island town entry');
    record('island: gate entered overworld at town spawn (' + s.g.x + ',' + s.g.y + ') facing ' + s.g.facing);

    await verifyBrokenCrossing();

    if (BEACH) await runBeachDetour();

    await runWoods();
    await runShrine();
    await verifyRestoredBridgeAndCross();
    await runNorthApproachAndTowerEntry();
    await runTower();
    await resolveBeamAndReward();
    if (meta.homeward) {
      await returnHomeFromTower();
    } else {
      record('homeward: manifest.homeward not set; using legacy entry return');
    }

    const beforeReload = await stateOrThrow('before reload');
    record('pre-reload: stage=' + beforeReload.g.stage + ', gold=' + beforeReload.g.gold +
      ', xp=' + beforeReload.g.xp + ', level=' + beforeReload.g.level);
    const doneState = await returnToMaren();
    await stopCapture();
    metrics.endWall = Date.now();
    metrics.endVirtual = await page.evaluate(() => window.__smokeClock ? window.__smokeClock.now() : 0);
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
    if (!metrics.endWall) metrics.endWall = Date.now();
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }

  /* ----------------------------- report ----------------------------- */
  console.log('\n=== TOWER OF TIDES — FIRST ISLAND SMOKE (' +
    (BEACH ? 'BEACH-FIRST' : 'DIRECT') + ' / ' + (TOUCH ? 'TOUCH' : 'KEYBOARD') + ') ===');
  console.log('Target: ' + targetUrl);
  if (meta) console.log('Campaign: ' + meta.id + ' | maps: ' + meta.maps.join(', '));
  if (CAPTURE_DIR) console.log('Capture: ' + captureCount + ' PNG frames -> ' + CAPTURE_DIR);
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

  const wallSec = (metrics.endWall - metrics.startWall) / 1000;
  const virtSec = (metrics.endVirtual && metrics.startVirtual) ? (metrics.endVirtual - metrics.startVirtual) / 1000 : 0;
  const eventBattles = combatLog.filter((e) => !!e.uid).length;
  const wildBattles = combatLog.length - eventBattles;
  console.log('\nPlaytest summary:');
  console.log('  time: wall=' + wallSec.toFixed(1) + 's, game clock=' + virtSec.toFixed(1) + 's');
  console.log('  battles: total=' + combatLog.length + ' (event=' + eventBattles + ', wild=' + wildBattles + ')');
  console.log('  level at bridge: ' + (metrics.bridgeLevelRecorded ? metrics.levelAtBridge : 'not reached'));
  console.log('  level at tower: ' + (metrics.towerLevelRecorded ? metrics.levelAtTower : 'not reached'));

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
    console.log('  won=' + JSON.stringify(g.won || {}));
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
