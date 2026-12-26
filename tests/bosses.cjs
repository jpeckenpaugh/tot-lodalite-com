#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — boss presentation browser regression.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/bosses.cjs [url]
 *
 * Focused Chromium check (isolated context per scenario, no route/code
 * injection). Boots the real campaign runtime, builds a leveled party with
 * RPG.gain, starts AdventureFight.start(g, [id], finish) directly, and drives
 * the returned UI with AdventureFight.input plus repeated offscreen
 * AdventureFight.draw(ctx, t) at a virtual frame step. BossArt.draw and
 * BattleTalk.draw are wrapped in the page to observe their arguments.
 *
 * Covered:
 *   - Iron Warden and Tidekeeper catalog presentation shape and styles
 *   - intro lines, beat lines (guard/summon/charge) and victory lines shown
 *     through BattleTalk.draw with actual speaker names
 *   - BossArt.draw contract, returned true, forms 1/2/3, alive death=null,
 *     death progress monotonic 0..1 over a visible duration
 *   - victory dialogue finishes before the result screen / callback
 *   - finish callback fires exactly once and matches deterministic simulate
 *   - ordinary monster control (slime) uses no boss art or battle talk
 */

const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const BASE_URL = normalizeBase(process.argv[2] || 'http://127.0.0.1:8764/');
const XP_LEVELED = 360; /* level 6: wins both bosses and exercises both phases */
const SEED = 12345;
const MAX_FRAMES = 240000;

function normalizeBase(raw) {
  let s = String(raw || '');
  if (!s.endsWith('/')) s += '/';
  return s;
}

const SCENARIOS = [
  { name: 'boss:iron_warden', id: 'warden', style: 'iron', boss: true },
  { name: 'boss:tidekeeper', id: 'tidekeeper', style: 'tide', boss: true },
  { name: 'control:slime', id: 'slime', boss: false }
];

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

async function openIsolatedPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(String((err && (err.stack || err.message)) || err));
  });
  await page.goto(BASE_URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(
    () => !!(
      (window.Book && window.BookReady && window.AdventureFight && window.RPG &&
        window.BossArt && window.BattleTalk) ||
      window.BookError || document.getElementById('load-error')
    ),
    null,
    { polling: 25, timeout: 30000 }
  );
  const boot = await page.evaluate(async () => {
    try { if (window.BookReady) await window.BookReady; } catch (err) { /* report below */ }
    const missing = [];
    if (!window.Book) missing.push('Book');
    if (!window.AdventureFight || typeof window.AdventureFight.start !== 'function') missing.push('AdventureFight');
    if (!window.RPG || typeof window.RPG.gain !== 'function') missing.push('RPG');
    if (!window.BossArt || typeof window.BossArt.draw !== 'function') missing.push('BossArt.draw');
    if (!window.BattleTalk || typeof window.BattleTalk.draw !== 'function') missing.push('BattleTalk.draw');
    const el = document.getElementById('load-error');
    return {
      ok: missing.length === 0,
      missing,
      message: (window.BookError && window.BookError.message) ||
        (el && el.textContent) || ('missing runtime: ' + missing.join(', '))
    };
  });
  if (!boot.ok) {
    await context.close().catch(() => {});
    throw new Error('Campaign boot failed: ' + boot.message);
  }
  return { context, page, pageErrors };
}

async function runFight(page, scenario) {
  return await page.evaluate(({ id, xp, seed, maxFrames, isBoss }) => {
    const AF = window.AdventureFight;
    const RPG = window.RPG;
    const catalog = window.Book.catalog;
    const enemyDef = catalog.enemies && catalog.enemies[id];
    if (!enemyDef) throw new Error('catalog enemy missing: ' + id);
    const pres = enemyDef.presentation || null;
    const BossArt = window.BossArt;
    const BattleTalk = window.BattleTalk;
    const origBossDraw = BossArt.draw;
    const origTalkDraw = BattleTalk.draw;

    const speakerNames = {};
    for (const k of Object.keys(catalog.enemies || {})) {
      if (catalog.enemies[k] && catalog.enemies[k].name) speakerNames[k] = catalog.enemies[k].name;
    }
    for (const h of (Array.isArray(catalog.heroes) ? catalog.heroes : [])) {
      if (h && h.id && h.name) speakerNames[h.id] = h.name;
    }

    let ui = null;
    let frame = 0;
    let t = 0;
    const bossCalls = [];
    const talkCalls = [];
    const talkSegments = [];
    let talkActive = false;
    let lastSeg = null;

    BossArt.draw = function (ctx, bid, x, y, pose, bt, presentation, form, death) {
      const ret = origBossDraw.apply(this, arguments);
      bossCalls.push({
        frame, t: bt, phase: ui ? ui.phase : null,
        id: bid, x, y, pose,
        presRef: presentation === pres,
        presScale: presentation && presentation.scale,
        presStyle: presentation && presentation.style,
        form, death, ret
      });
      return ret;
    };

    BattleTalk.draw = function (ctx, line, speakerName, elapsed) {
      const ret = origTalkDraw.apply(this, arguments);
      let text = '';
      if (typeof line === 'string') text = line;
      else if (Array.isArray(line)) text = line.map((part) => String(part == null ? '' : part)).join(' ');
      else if (line && typeof line === 'object') {
        if (typeof line.text === 'string') text = line.text;
        else if (typeof line.line === 'string') text = line.line;
      } else if (line != null) text = String(line);
      const rec = {
        frame, t, phase: ui ? ui.phase : null,
        line: text,
        speakerName: typeof speakerName === 'string' ? speakerName : String(speakerName == null ? '' : speakerName),
        elapsed, ret
      };
      talkCalls.push(rec);
      const key = rec.line + '\u0000' + rec.speakerName;
      if (!lastSeg || lastSeg.key !== key || rec.frame - lastSeg.lastFrame > 1) {
        lastSeg = {
          key, line: rec.line, speakerName: rec.speakerName,
          firstFrame: rec.frame, lastFrame: rec.frame, count: 1,
          firstPhase: rec.phase
        };
        talkSegments.push(lastSeg);
      } else {
        lastSeg.lastFrame = rec.frame;
        lastSeg.count++;
      }
      talkActive = true;
      return ret;
    };

    const baseG = RPG.newGame();
    baseG.map = 'village';
    baseG.x = 12;
    baseG.y = 24;
    baseG.facing = 'up';
    RPG.gain(baseG, xp, 0);
    baseG.items = Object.assign({}, baseG.items, {
      potion: 5, greater: 3, ether: 2, antidote: 2, leaf: 2
    });
    RPG.rest(baseG);
    baseG.rng = seed;

    const simG = JSON.parse(JSON.stringify(baseG));
    const sim = AF.simulate(simG, [id]);

    const g = JSON.parse(JSON.stringify(baseG));
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const cbCalls = [];
    ui = AF.start(g, [id], function (result) {
      cbCalls.push({
        frame, t, phase: ui ? ui.phase : null, finished: ui ? !!ui.finished : null,
        result: result ? JSON.parse(JSON.stringify(result)) : null
      });
    });
    if (!ui || typeof ui !== 'object') throw new Error('AdventureFight.start did not return a UI object');

    const dt = 1 / 30;
    let firstResultFrame = null;
    let prevTalkKey = '';
    let talkAge = 0;
    let otherFrames = 0;
    let lastInputFrame = -100;
    let lastResolveSig = '';
    let resolveStall = 0;
    let blindMenu = 0;

    function talkSig() {
      if (!talkActive || !talkCalls.length) return '';
      const last = talkCalls[talkCalls.length - 1];
      return last.line + '\u0000' + last.speakerName;
    }
    function send(key) {
      lastInputFrame = frame;
      AF.input(key);
    }
    function pressOther() {
      if (frame - lastInputFrame >= 16) {
        send('a');
        otherFrames = 0;
      }
    }

    while (frame < maxFrames && !ui.finished) {
      frame++;
      talkActive = false;
      AF.draw(ctx, t);
      const phase = ui.phase;
      if (phase === 'result' && firstResultFrame === null) firstResultFrame = frame;
      if (ui.finished) break;

      const sig = talkSig();
      if (sig && sig === prevTalkKey) talkAge++;
      else { prevTalkKey = sig; talkAge = 0; }

      if (phase === 'result') {
        if (talkActive && talkAge < 300) { /* let pending dialogue finish */ }
        else if (frame - lastInputFrame >= 10) send('a');
      } else if (phase === 'resolve') {
        otherFrames = 0;
        if (talkActive) {
          if (talkAge >= 300 && frame - lastInputFrame >= 20) send('a');
        } else {
          const ev = ui.event;
          const rsig = String(ui.round) + '|' + String(ui.evIndex) + '|' +
            (ev ? (String(ev.type) + ':' + String(ev.kind) + ':' + Number(ev.elapsed || 0).toFixed(3)) : 'none');
          if (rsig === lastResolveSig) resolveStall++;
          else { lastResolveSig = rsig; resolveStall = 0; }
          if (resolveStall >= 150 && frame - lastInputFrame >= 20) {
            send('a');
            resolveStall = 0;
          }
        }
      } else if (phase === 'command') {
        otherFrames = 0;
        if (talkActive) {
          if (talkAge >= 300 && frame - lastInputFrame >= 20) send('a');
          else if (frame - lastInputFrame >= 2 && ui.stage !== 'menu' && ui.stage !== 'review') send('b');
        } else if (frame - lastInputFrame >= 2) {
          if (ui.stage === 'menu') {
            if (typeof ui.menuIndex === 'number') {
              if (ui.menuIndex !== 5) send('down');
              else { send('a'); blindMenu = 0; }
            } else if (blindMenu < 5) {
              blindMenu++; send('down');
            } else if (blindMenu === 5) {
              blindMenu++; send('a');
            } else {
              blindMenu = 0;
            }
          } else if (ui.stage === 'review') {
            send('a');
          } else {
            send('b');
          }
        }
      } else {
        /* Intro / dialogue / death / any new presentation phase: let timed
           animation play, only prompt after several virtual seconds. */
        resolveStall = 0;
        otherFrames++;
        if (talkActive) {
          if (talkAge >= 300) pressOther();
        } else if (otherFrames >= 150) {
          pressOther();
        }
      }
      t += dt;
    }

    const finishedByLoop = !!ui.finished;
    const cbFrame = cbCalls.length ? cbCalls[0].frame : null;
    /* Keep drawing/input briefly past completion to catch duplicate callbacks. */
    const postStart = frame;
    for (let k = 0; k < 24; k++) {
      frame++;
      t += dt;
      AF.draw(ctx, t);
      if (k % 6 === 5) AF.input('a');
    }

    BossArt.draw = origBossDraw;
    BattleTalk.draw = origTalkDraw;

    return {
      id,
      isBoss,
      uiReturned: !!ui,
      finished: !!ui.finished,
      finishedByLoop,
      level: g.level,
      partyLevel: baseG.level,
      presentation: pres,
      speakerNames,
      sim,
      cbCalls,
      cbFrame,
      firstResultFrame,
      finishedFrame: ui.finished ? postStart : null,
      framesRun: frame,
      finalPhase: ui.phase || null,
      finalResult: ui.result ? JSON.parse(JSON.stringify(ui.result)) : null,
      bossCalls,
      talkCalls,
      talkSegments
    };
  }, { id: scenario.id, xp: XP_LEVELED, seed: SEED, maxFrames: MAX_FRAMES, isBoss: !!scenario.boss });
}

function verifyPresentation(rec, scenario) {
  const pres = rec.presentation;
  assert.ok(pres && typeof pres === 'object', scenario.name + ': catalog presentation missing');
  assert.equal(pres.scale, 2, scenario.name + ': presentation.scale must be 2');
  assert.equal(pres.style, scenario.style, scenario.name + ': presentation.style');
  assert.ok(Array.isArray(pres.intro) && pres.intro.length > 0, scenario.name + ': intro lines required');
  assert.ok(Array.isArray(pres.victory) && pres.victory.length > 0, scenario.name + ': victory lines required');
  assert.ok(pres.beats && typeof pres.beats === 'object', scenario.name + ': beats object required');
  for (const key of ['guard', 'summon', 'charge']) {
    assert.ok(Array.isArray(pres.beats[key]), scenario.name + ': beats.' + key + ' must be an array');
  }
  if (scenario.id === 'warden') {
    assert.ok(pres.beats.guard.length > 0, 'warden guard beat lines required');
  }
  if (scenario.id === 'tidekeeper') {
    assert.ok(pres.beats.summon.length > 0, 'tidekeeper summon beat lines required');
    assert.ok(pres.beats.charge.length > 0, 'tidekeeper charge beat lines required');
  }
  const checkLines = (arr, label) => {
    for (const item of arr) {
      assert.ok(item && typeof item === 'object', scenario.name + ' ' + label + ': line object');
      assert.equal(typeof item.speaker, 'string', scenario.name + ' ' + label + ': speaker id');
      assert.ok(Object.prototype.hasOwnProperty.call(rec.speakerNames, item.speaker),
        scenario.name + ' ' + label + ': unknown speaker id ' + item.speaker);
      assert.equal(typeof item.text, 'string', scenario.name + ' ' + label + ': text');
      assert.ok(item.text.length > 0, scenario.name + ' ' + label + ': empty text');
    }
  };
  checkLines(pres.intro, 'intro');
  checkLines(pres.victory, 'victory');
  for (const key of ['guard', 'summon', 'charge']) checkLines(pres.beats[key], 'beat:' + key);
}

function verifyTalk(rec, scenario) {
  assert.ok(rec.talkCalls.length > 0, scenario.name + ': BattleTalk.draw was never called');
  for (const call of rec.talkCalls) {
    assert.ok(call.line.length > 0, scenario.name + ': empty BattleTalk line');
    assert.ok(call.speakerName.length > 0, scenario.name + ': empty BattleTalk speakerName');
    assert.ok(Object.values(rec.speakerNames).includes(call.speakerName),
      scenario.name + ': BattleTalk speakerName is not an actual catalog name: ' + call.speakerName);
    assert.equal(typeof call.elapsed, 'number', scenario.name + ': BattleTalk elapsed number');
    assert.ok(isFinite(call.elapsed) && call.elapsed >= 0, scenario.name + ': BattleTalk elapsed finite >= 0');
  }
  /* Every call for a presentation line must use the actual speaker name. */
  const lines = [];
  for (const l of rec.presentation.intro) lines.push(l);
  for (const l of rec.presentation.victory) lines.push(l);
  for (const key of ['guard', 'summon', 'charge']) {
    for (const l of rec.presentation.beats[key]) lines.push(l);
  }
  for (const l of lines) {
    const actual = rec.speakerNames[l.speaker];
    const segs = rec.talkSegments.filter((s) => s.line === l.text);
    assert.ok(segs.length > 0, scenario.name + ': line never drawn: "' + l.text + '"');
    for (const s of segs) {
      assert.equal(s.speakerName, actual,
        scenario.name + ': speaker for "' + l.text + '" should be ' + actual + ', got ' + s.speakerName);
    }
  }
}

function verifyBoss(rec, scenario) {
  verifyPresentation(rec, scenario);
  verifyTalk(rec, scenario);

  const pres = rec.presentation;
  const calls = rec.bossCalls.filter((c) => c.id === scenario.id);
  assert.ok(calls.length > 10, scenario.name + ': BossArt.draw not called for boss');
  const allowedForms = new Set([1, 2, 3]);
  const forms = new Set();
  for (const c of calls) {
    assert.equal(c.ret, true, scenario.name + ': BossArt.draw should return true when handled');
    assert.equal(typeof c.x, 'number', scenario.name + ': BossArt x number');
    assert.equal(typeof c.y, 'number', scenario.name + ': BossArt y number');
    assert.ok(isFinite(c.x) && isFinite(c.y), scenario.name + ': BossArt x/y finite');
    assert.ok(c.x >= 0 && c.x <= 256 && c.y >= 0 && c.y <= 240, scenario.name + ': BossArt feet inside canvas');
    assert.equal(typeof c.pose, 'string', scenario.name + ': BossArt pose string');
    assert.ok(c.pose.length > 0, scenario.name + ': BossArt pose non-empty');
    assert.equal(typeof c.t, 'number', scenario.name + ': BossArt t number');
    assert.ok(isFinite(c.t), scenario.name + ': BossArt t finite');
    assert.equal(c.presScale, 2, scenario.name + ': BossArt presentation.scale');
    assert.equal(c.presStyle, scenario.style, scenario.name + ': BossArt presentation.style');
    assert.ok(Number.isInteger(c.form) && allowedForms.has(c.form),
      scenario.name + ': BossArt form must be integer 1/2/3, got ' + c.form);
    forms.add(c.form);
    if (c.death === null) {
      assert.ok(c.form >= 1, scenario.name + ': alive boss has form');
    } else {
      assert.equal(typeof c.death, 'number', scenario.name + ': death is null or progress number');
      assert.ok(c.death >= 0 && c.death <= 1, scenario.name + ': death progress 0..1');
    }
  }
  assert.ok(forms.has(1), scenario.name + ': default form 1 should be observed');
  if (scenario.id === 'warden') {
    assert.ok(forms.has(2), 'warden: damaged form 2 should be observed');
  }
  if (scenario.id === 'tidekeeper') {
    assert.ok(forms.has(2), 'tidekeeper: damaged form 2 should be observed');
    assert.ok(forms.has(3), 'tidekeeper: transformed form 3 should be observed');
  }

  const deaths = calls.filter((c) => c.death !== null);
  assert.ok(deaths.length >= 4, scenario.name + ': boss death should animate across frames');
  let prev = -1;
  for (const d of deaths) {
    assert.ok(d.death + 1e-9 >= prev,
      scenario.name + ': death progress must be nondecreasing (' + prev + ' -> ' + d.death + ')');
    prev = d.death;
  }
  const distinct = new Set(deaths.map((d) => d.death.toFixed(4)));
  assert.ok(distinct.size >= 3, scenario.name + ': death progression should have multiple values');
  assert.ok(deaths[deaths.length - 1].death >= 0.99,
    scenario.name + ': death progression should reach 1, got ' + deaths[deaths.length - 1].death);
  const deathDuration = deaths[deaths.length - 1].t - deaths[0].t;
  assert.ok(deathDuration >= 0.15, scenario.name + ': death duration too short: ' + deathDuration);
  const expectedDeathDuration = scenario.id === 'warden' ? 4.5 : (scenario.id === 'tidekeeper' ? 5.5 : null);
  if (expectedDeathDuration !== null) {
    assert.ok(Math.abs(deathDuration - expectedDeathDuration) <= 0.5,
      scenario.name + ': death duration ' + deathDuration + ' should be close to ' + expectedDeathDuration);
  }

  /* Intro and beat lines each need their own presentation segment. */
  const maxLineSeg = (line) => rec.talkSegments.filter((s) => s.line === line.text &&
    s.speakerName === rec.speakerNames[line.speaker]).length;
  for (const l of pres.intro) {
    assert.ok(maxLineSeg(l) >= 1, scenario.name + ': intro line missing: ' + l.text);
  }
  const beatKeys = ['guard', 'summon', 'charge'];
  for (const key of beatKeys) {
    for (const l of pres.beats[key]) {
      assert.ok(maxLineSeg(l) >= 1, scenario.name + ': ' + key + ' beat line missing: ' + l.text);
    }
  }

  /* Callback once with deterministic result. */
  assert.equal(rec.cbCalls.length, 1, scenario.name + ': finish callback must fire exactly once');
  const cb = rec.cbCalls[0];
  assert.ok(cb.result, scenario.name + ': callback result missing');
  assert.equal(cb.result.status, 'victory', scenario.name + ': boss battle should be won');
  assert.equal(cb.result.status, rec.sim.status, scenario.name + ': status must match simulate');
  assert.equal(cb.result.xp, rec.sim.xp, scenario.name + ': xp must match simulate');
  assert.equal(cb.result.gold, rec.sim.gold, scenario.name + ': gold must match simulate');
  assert.equal(cb.result.drop, rec.sim.drop, scenario.name + ': drop must match simulate');
  assert.equal(rec.finished, true, scenario.name + ': UI should finish');
  assert.ok(rec.cbFrame !== null && rec.finishedFrame !== null, scenario.name + ': completion frames');

  /* Victory dialogue before the result screen and before callback. */
  assert.ok(rec.firstResultFrame !== null, scenario.name + ': result phase never observed');
  const cbFrame = rec.cbFrame;
  for (const l of pres.victory) {
    const segs = rec.talkSegments.filter((s) => s.line === l.text &&
      s.speakerName === rec.speakerNames[l.speaker]);
    assert.ok(segs.length > 0, scenario.name + ': victory line missing: ' + l.text);
    for (const s of segs) {
      assert.ok(s.firstFrame < rec.firstResultFrame,
        scenario.name + ': victory line shown after result phase: ' + l.text);
      assert.ok(s.firstPhase !== 'result',
        scenario.name + ': victory line drawn during result phase: ' + l.text);
      assert.ok(s.lastFrame < cbFrame,
        scenario.name + ': victory line drew after callback: ' + l.text);
    }
  }
  const lastDeathFrame = deaths[deaths.length - 1].frame;
  assert.ok(lastDeathFrame <= cbFrame, scenario.name + ': callback before boss death animation completes');
  assert.ok(deaths[0].frame <= rec.firstResultFrame,
    scenario.name + ': boss death should begin before result screen');
}

function verifyControl(rec, scenario) {
  assert.equal(rec.bossCalls.length, 0, scenario.name + ': BossArt.draw must not run for normal monsters');
  assert.equal(rec.talkCalls.length, 0, scenario.name + ': BattleTalk.draw must not run for normal monsters');
  assert.equal(rec.cbCalls.length, 1, scenario.name + ': finish callback must fire exactly once');
  const cb = rec.cbCalls[0];
  assert.ok(cb.result, scenario.name + ': callback result missing');
  assert.equal(cb.result.status, 'victory', scenario.name + ': control battle should be won');
  assert.equal(cb.result.status, rec.sim.status, scenario.name + ': control status matches simulate');
  assert.equal(cb.result.xp, rec.sim.xp, scenario.name + ': control xp matches simulate');
  assert.equal(cb.result.gold, rec.sim.gold, scenario.name + ': control gold matches simulate');
  assert.equal(cb.result.drop, rec.sim.drop, scenario.name + ': control drop matches simulate');
  assert.equal(rec.finished, true, scenario.name + ': control UI should finish');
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
        const rec = await runFight(opened.page, scenario);
        log('level=' + rec.partyLevel + ' sim=' + rec.sim.status + ' xp=' + rec.sim.xp +
          ' gold=' + rec.sim.gold + ' drop=' + rec.sim.drop +
          ' frames=' + rec.framesRun + ' bossDraws=' + rec.bossCalls.length +
          ' talkCalls=' + rec.talkCalls.length + ' segments=' + rec.talkSegments.length);
        if (scenario.boss) verifyBoss(rec, scenario);
        else verifyControl(rec, scenario);
        if (opened.pageErrors.length > 0) {
          throw new Error('pageerror: ' + opened.pageErrors.join(' | '));
        }
        summary.push({ name: scenario.name, ok: true, trace });
        console.log('PASS - ' + scenario.name);
        for (const line of trace) console.log('    ' + line);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        const extra = opened && opened.pageErrors.length
          ? ' [pageerrors: ' + opened.pageErrors.join(' | ') + ']' : '';
        failures.push(scenario.name + ': ' + msg + extra);
        summary.push({ name: scenario.name, ok: false, trace, error: msg });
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

  console.log('\n=== BOSS PRESENTATION SUMMARY ===');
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
  console.error('bosses.cjs fatal error:', err && err.stack ? err.stack : err);
  process.exit(1);
});
