#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — Pacing, PartyFX, Cutscenes and IslandArt browser regression.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/cinematics.cjs [base-url]
 *
 * Real Chromium, real campaign boot and the real gallery boot. Covers:
 *   - Pacing.cut exact seconds for all 11 transition contexts
 *   - Pacing.kill kind mappings, defaults, material overrides and boss precedence
 *   - PartyFX.draw idle / fall (1.2s) / down / revive (2s) animation differences
 *   - IslandArt.draw(..., { hideLeader: true }) omitting the leader while keeping
 *     the map tile x,y camera anchor
 *   - Cutscenes.ids, durations, deterministic full 256x240 opaque frames across
 *     broken / intermediate / restored times, with no game-state mutation
 *   - Gallery Book.maps loading for shrine and island, null-state Cutscenes and
 *     IslandArt rendering on the gallery page
 *
 * Only the real 2D canvas pixels, determinism, timing contracts and state
 * immutability are asserted; exact artwork colours are not pinned.
 */

const { chromium } = require('playwright-core');

const BASE_URL = normalizeBase(process.argv[2] || 'http://127.0.0.1:8764/');

function normalizeBase(raw) {
  let s = String(raw || '');
  if (!s.endsWith('/')) s += '/';
  return s;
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

/* Shared canvas helpers, installed into a page after boot. */
function installFxHelpers() {
  'use strict';
  function make(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  function getCtx(c) {
    return c.getContext('2d', { willReadFrequently: true });
  }
  function dataOf(c) {
    return getCtx(c).getImageData(0, 0, c.width, c.height).data;
  }
  function hashData(d) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < d.length; i++) {
      h ^= d[i];
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16);
  }
  function hashCanvas(c) { return hashData(dataOf(c)); }
  function stats(c) {
    const d = dataOf(c);
    let vis = 0, transparent = 0, opaque = 0;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a === 0) transparent++;
      else vis++;
      if (a === 255) opaque++;
    }
    return { width: c.width, height: c.height, total: c.width * c.height, vis, transparent, opaque };
  }
  function diffData(a, b) {
    if (a.length !== b.length) return -1;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
    }
    return n;
  }
  function diffCanvas(a, b) {
    if (a.width !== b.width || a.height !== b.height) return -1;
    return diffData(dataOf(a), dataOf(b));
  }
  function bbox(c) {
    const d = dataOf(c), w = c.width, h = c.height;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 0) {
          count++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (!count) return null;
    return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, count };
  }
  function iota(m) {
    return Math.abs(m.a - 1) < 1e-6 && Math.abs(m.b) < 1e-6 &&
      Math.abs(m.c) < 1e-6 && Math.abs(m.d - 1) < 1e-6 &&
      Math.abs(m.e) < 1e-6 && Math.abs(m.f) < 1e-6;
  }
  function check(cond, msg) {
    if (!cond) throw new Error(msg);
  }
  function renderParty(P, id, x, y, state, elapsed, alpha) {
    const cv = make(256, 240);
    const ctx = getCtx(cv);
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    P.draw(ctx, id, x, y, state, elapsed);
    if (alpha !== undefined) {
      check(Math.abs(ctx.globalAlpha - alpha) < 1e-6,
        'PartyFX.draw leaked globalAlpha (' + ctx.globalAlpha + ') for ' + id + '/' + state);
    }
    check(iota(ctx.getTransform()),
      'PartyFX.draw changed the canvas transform for ' + id + '/' + state);
    return cv;
  }
  function renderCut(C, id, t, g, alpha) {
    const cv = make(256, 240);
    const ctx = getCtx(cv);
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    C.draw(ctx, id, t, g);
    if (alpha !== undefined) {
      check(Math.abs(ctx.globalAlpha - alpha) < 1e-6,
        'Cutscenes.draw leaked globalAlpha (' + ctx.globalAlpha + ') for ' + id + ' t=' + t);
    }
    check(iota(ctx.getTransform()),
      'Cutscenes.draw changed the canvas transform for ' + id + ' t=' + t);
    return cv;
  }
  function renderIsland(Art, g, x, y, facing, step, t, opts, alpha) {
    const cv = make(256, 240);
    const ctx = getCtx(cv);
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    Art.draw(ctx, g, x, y, facing, step, t, opts);
    if (alpha !== undefined) {
      check(Math.abs(ctx.globalAlpha - alpha) < 1e-6,
        'IslandArt.draw leaked globalAlpha (' + ctx.globalAlpha + ')');
    }
    check(iota(ctx.getTransform()),
      'IslandArt.draw changed the canvas transform');
    return cv;
  }
  window.__CINE__ = {
    make, getCtx, dataOf, hashCanvas, stats, diffCanvas, bbox, iota, check,
    renderParty, renderCut, renderIsland
  };
}

async function openCampaignPage(browser) {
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
    () => !!(window.BookReady || window.BookError || document.getElementById('load-error')),
    null,
    { polling: 25, timeout: 30000 }
  );
  const boot = await page.evaluate(async () => {
    let state = 'missing';
    if (window.BookReady) {
      state = await Promise.race([
        Promise.resolve(window.BookReady).then(() => 'ready', (err) => 'rejected: ' + String((err && err.message) || err)),
        new Promise((resolve) => setTimeout(() => resolve('timeout'), 15000))
      ]);
    }
    const el = document.getElementById('load-error');
    const message = (window.BookError && window.BookError.message) ||
      (el && el.textContent) || '';
    return {
      ok: state === 'ready' && !!window.Book && !window.BookError,
      state,
      message
    };
  });
  if (!boot.ok) {
    await context.close().catch(() => {});
    throw new Error('Campaign boot failed (' + boot.state + '): ' + (boot.message || 'window.Book unavailable'));
  }
  await page.evaluate(installFxHelpers);
  return { context, page, pageErrors };
}

async function openGalleryPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(String((err && (err.stack || err.message)) || err));
  });
  const url = new URL('gallery.html', BASE_URL).href;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  try {
    await page.waitForFunction(
      () => !!(window.Book && window.Book.maps && window.Book.maps.shrine &&
        window.Book.maps.island && window.Cutscenes && window.PartyFX &&
        window.Pacing && window.IslandArt),
      null,
      { polling: 25, timeout: 30000 }
    );
  } catch (err) {
    const diag = await page.evaluate(() => {
      const errEl = document.getElementById('boot-error');
      const msgEl = document.getElementById('boot-error-msg');
      return {
        errorText: (errEl && !errEl.hidden) ? ((msgEl && msgEl.textContent) || errEl.textContent || '') : '',
        maps: (window.Book && window.Book.maps) ? Object.keys(window.Book.maps) : [],
        hasCutscenes: !!(window.Cutscenes && typeof window.Cutscenes.draw === 'function')
      };
    }).catch(() => ({ errorText: '', maps: [], hasCutscenes: false }));
    await context.close().catch(() => {});
    const detail = diag.errorText ? ' — ' + diag.errorText : '';
    throw new Error('Gallery boot did not expose maps/APIs' + detail +
      ' (maps=' + JSON.stringify(diag.maps) + ', Cutscenes=' + diag.hasCutscenes + ')');
  }
  await page.evaluate(installFxHelpers);
  return { context, page, pageErrors };
}

async function runGroup(page, name, fn) {
  try {
    const detail = await page.evaluate(fn);
    console.log('PASS - ' + name + (detail ? ': ' + detail : ''));
    return null;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.log('FAIL - ' + name + ': ' + msg);
    return name + ': ' + msg;
  }
}

function campaignGroups() {
  return [
    ['Pacing.cut timings', () => {
      const H = window.__CINE__;
      const C = H.check;
      const P = window.Pacing;
      C(P && typeof P === 'object', 'window.Pacing missing');
      C(typeof P.cut === 'function', 'Pacing.cut missing');
      const expected = {
        random: 1.1, fixed: 1.3, boss: 2.2, victory: 1.1, escape: 0.9,
        defeat: 2.5, building: 0.8, stairs: 0.9, region: 1.2, magic: 1.8, local: 0.8
      };
      const keys = Object.keys(expected);
      for (const k of keys) {
        const v = Number(P.cut(k));
        C(Number.isFinite(v) && Math.abs(v - expected[k]) < 1e-9,
          'Pacing.cut("' + k + '") expected ' + expected[k] + 's, got ' + P.cut(k));
      }
      return keys.length + ' context durations exact';
    }],

    ['Pacing.kill mappings, materials and boss precedence', () => {
      const H = window.__CINE__;
      const C = H.check;
      const P = window.Pacing;
      C(P && typeof P.kill === 'function', 'Pacing.kill missing');
      const cat = window.Book && window.Book.catalog;
      const enemies = cat && cat.enemies;
      C(enemies && typeof enemies === 'object', 'Book.catalog.enemies missing');
      const catBefore = JSON.stringify(cat);

      function kill(id, kind) {
        const r = P.kill(id, kind);
        const label = id + '/' + String(kind);
        C(r && typeof r === 'object', label + ': Pacing.kill did not return an object');
        C(typeof r.effect === 'string' && ['slice', 'pixel', 'shatter', 'collapse', 'ash', 'liquid', 'spectral', 'mechanical'].indexOf(r.effect) >= 0,
          label + ': invalid effect "' + r.effect + '"');
        C(typeof r.duration === 'number' && Number.isFinite(r.duration) && r.duration > 0,
          label + ': duration must be positive seconds, got ' + r.duration);
        return r;
      }
      function eq(r, effect, duration, label) {
        C(r.effect === effect && Math.abs(r.duration - duration) < 1e-9,
          label + ': expected ' + effect + ' (' + duration + 's), got ' + r.effect + ' (' + r.duration + 's)');
      }

      /* Kind mappings on rat (flash material, catalog default slice). */
      const expectedByKind = [
        ['slash', 'slice', 1],
        ['heavy', 'collapse', 1.2],
        ['fire', 'ash', 1.5],
        ['ice', 'shatter', 1.3],
        ['lightning', 'pixel', 1.2],
        ['water', 'liquid', 1.2],
        ['holy', 'spectral', 1.6],
        ['default', 'slice', 1],
        ['shot', 'slice', 1],
        ['arrows', 'slice', 1],
        ['blow', 'collapse', 1.2],
        ['physical', 'collapse', 1.2],
        ['tidal', 'liquid', 1.2],
        ['magic', 'spectral', 1.6],
        ['star', 'spectral', 1.6],
        ['poison', 'slice', 1],
        ['spark', 'pixel', 1.2]
      ];
      for (const [kind, effect, dur] of expectedByKind) {
        eq(kill('rat', kind), effect, dur, 'rat/' + kind);
      }
      C(Math.abs(P.cut('random') - 1.1) < 1e-9, 'Pacing.cut changed after kill calls');

      /* Defaults for every enemy use the catalog death style and full duration. */
      const enemyIds = Object.keys(enemies);
      for (const id of enemyIds) {
        const fx = enemies[id].effects;
        C(fx && typeof fx.death === 'string' && Number.isFinite(Number(fx.deathDuration)),
          id + ': catalog effects missing');
        const dur = Number(fx.deathDuration);
        eq(kill(id), fx.death, dur, id + '/omitted default');
        eq(kill(id, 'default'), fx.death, dur, id + '/"default"');
      }
      eq(kill('rat', 'mystery'), 'slice', 1, 'rat/unknown kind falls back to catalog default');

      /* Material overrides: gelatinous bodies do not slice; spirits disperse. */
      eq(kill('slime', 'slash'), 'liquid', 1.2, 'slime slash material override');
      eq(kill('blue', 'slash'), 'liquid', 1.2, 'blue slash material override');
      eq(kill('crystal', 'slash'), 'shatter', 1.3, 'crystal slash material override');
      eq(kill('spirit', 'slash'), 'spectral', 1.6, 'spirit slash material override');
      eq(kill('wisp', 'slash'), 'spectral', 1.6, 'wisp slash material override');
      eq(kill('slime', 'fire'), 'ash', 1.5, 'slime fire ignores slash exception');
      eq(kill('sentry', 'slash'), 'slice', 1, 'generic slash mapping');

      /* Boss precedence ignores the killing blow kind entirely. */
      const kinds = ['slash', 'heavy', 'fire', 'ice', 'lightning', 'water', 'holy',
        'default', 'shot', 'arrows', 'blow', 'magic', 'star', 'tidal', 'poison'];
      for (const kind of kinds) {
        eq(kill('warden', kind), 'mechanical', 4.5, 'warden/' + kind + ' boss precedence');
        eq(kill('tidekeeper', kind), 'liquid', 5.5, 'tidekeeper/' + kind + ' boss precedence');
      }
      eq(kill('warden'), 'mechanical', 4.5, 'warden/omitted boss precedence');
      eq(kill('tidekeeper'), 'liquid', 5.5, 'tidekeeper/omitted boss precedence');

      /* Every enemy resolves every supported killing-blow string without throwing. */
      let calls = 0;
      for (const id of enemyIds) {
        for (const [kind] of expectedByKind) {
          kill(id, kind);
          calls++;
        }
      }
      C(JSON.stringify(cat) === catBefore, 'Pacing.kill mutated Book.catalog');
      return calls + ' kill resolutions, ' + enemyIds.length + ' defaults, material overrides and boss precedence';
    }],

    ['PartyFX idle, fall, down and revive animation contracts', () => {
      const H = window.__CINE__;
      const C = H.check;
      const P = window.PartyFX;
      C(P && typeof P === 'object' && typeof P.draw === 'function', 'PartyFX.draw missing');
      const catBefore = JSON.stringify(window.Book && window.Book.catalog);
      const x = 128, y = 180;
      const downHashes = new Set();
      const idleHashes = new Set();
      for (const id of ['aldric', 'mira', 'orin', 'rowan']) {
        const rp = (state, elapsed, alpha) => H.renderParty(P, id, x, y, state, elapsed, alpha);
        const idle = rp('idle', 0.37);
        const idleAgain = rp('idle', 0.37);
        C(H.diffCanvas(idle, idleAgain) === 0, id + ': idle not deterministic');
        const st = H.stats(idle);
        C(st.width === 256 && st.height === 240, id + ': party canvas not 256x240');
        C(st.vis > 0 && st.opaque > 0, id + ': idle has no visible pixels');
        C(st.transparent > 0, id + ': idle background is not transparent');
        const bb = H.bbox(idle);
        C(bb && bb.x0 >= x - 40 && bb.x1 <= x + 40 && bb.y0 >= y - 48 && bb.y1 <= y + 8,
          id + ': idle footprint not anchored at feet (' + JSON.stringify(bb) + ')');

        const down = rp('down', 0);
        const downAgain = rp('down', 0);
        C(H.diffCanvas(idle, down) > 0, id + ': down pose must differ from idle');
        C(H.diffCanvas(down, downAgain) === 0, id + ': down pose is not deterministic');
        const downStats = H.stats(down);
        C(downStats.vis > 0 && downStats.opaque > 0, id + ': down pose has no visible pixels');
        const downBox = H.bbox(down);
        C(downBox && downBox.x0 >= x - 48 && downBox.x1 <= x + 48 && downBox.y0 >= y - 56 && downBox.y1 <= y + 12,
          id + ': down footprint not anchored at feet (' + JSON.stringify(downBox) + ')');

        const fallStart = rp('fall', 0);
        const fallMid = rp('fall', 0.6);
        const fallLate = rp('fall', 1.0);
        const fallEnd = rp('fall', 1.2);
        const fallPast = rp('fall', 5);
        const downAtEnd = rp('down', 1.2);
        const downAtPast = rp('down', 5);
        C(H.diffCanvas(fallStart, idle) === 0, id + ': fall at 0s must start from idle pose');
        C(H.diffCanvas(fallStart, fallMid) > 0, id + ': fall did not animate from 0 to 0.6s');
        C(H.diffCanvas(fallMid, fallLate) > 0, id + ': fall did not continue animating to 1.0s');
        C(H.diffCanvas(fallLate, downAtEnd) > 0, id + ': fall at 1.0s already equals down pose before 1.2s');
        C(H.diffCanvas(fallMid, fallEnd) > 0, id + ': fall at 0.6s equals settled down pose');
        C(H.diffCanvas(fallEnd, downAtEnd) === 0, id + ': fall at 1.2s must equal down pose');
        C(H.diffCanvas(fallPast, downAtPast) === 0, id + ': fall after 1.2s must remain down');

        const reviveStart = rp('revive', 0);
        const reviveMid = rp('revive', 0.9);
        const reviveMid2 = rp('revive', 1.4);
        const reviveEnd = rp('revive', 2);
        const revivePast = rp('revive', 5);
        const idleAt2 = rp('idle', 2);
        const idleAt5 = rp('idle', 5);
        C(H.diffCanvas(reviveStart, down) === 0, id + ': revive at 0s must start from down pose');
        C(H.diffCanvas(reviveStart, reviveMid) > 0, id + ': revive did not animate from 0 to 0.9s');
        C(H.diffCanvas(reviveMid, reviveMid2) > 0, id + ': revive did not continue animating to 1.4s');
        C(H.diffCanvas(reviveMid, reviveEnd) > 0, id + ': revive at 0.9s equals restored idle');
        C(H.diffCanvas(reviveEnd, idleAt2) === 0, id + ': revive at 2s must equal restored idle');
        C(H.diffCanvas(revivePast, idleAt5) === 0, id + ': revive after 2s must remain idle');

        C(H.diffCanvas(fallMid, reviveMid) > 0, id + ': fall and revive intermediates must differ');
        C(H.diffCanvas(idle, down) > 0 && H.diffCanvas(idle, fallMid) > 0 && H.diffCanvas(idle, reviveMid) > 0,
          id + ': state renders are not distinct');

        /* Alpha and transform must be preserved in every state. */
        rp('idle', 0.37, 0.37);
        rp('fall', 0.6, 0.43);
        rp('down', 0, 0.57);
        rp('revive', 0.9, 0.61);

        downHashes.add(H.hashCanvas(down));
        idleHashes.add(H.hashCanvas(idle));
      }
      C(downHashes.size === 4, 'four heroes must produce four distinct down sprites');
      C(idleHashes.size === 4, 'four heroes must produce four distinct idle sprites');
      C(JSON.stringify(window.Book && window.Book.catalog) === catBefore,
        'PartyFX.draw mutated Book.catalog');
      return '4 heroes, exact 1.2s fall and 2s revive endpoints, distinct down/idle art';
    }],

    ['IslandArt hideLeader keeps tile x,y camera and does not mutate state', () => {
      const H = window.__CINE__;
      const C = H.check;
      const Art = window.IslandArt;
      C(Art && typeof Art.draw === 'function', 'IslandArt.draw missing');
      C(window.RPG && typeof window.RPG.newGame === 'function', 'RPG.newGame missing');
      C(window.Book && window.Book.maps && window.Book.maps.island && window.Book.maps.shrine,
        'Book.maps.island/shrine missing');
      const mapsSnap = JSON.stringify({
        island: window.Book.maps.island,
        shrine: window.Book.maps.shrine
      });
      const cases = [
        { map: 'island', x: 26, y: 28, farX: 31, farY: 45 },
        { map: 'shrine', x: 11, y: 10, farX: 4, farY: 4 }
      ];
      let checked = 0;
      for (const tc of cases) {
        const g = window.RPG.newGame();
        g.map = tc.map;
        g.x = tc.x;
        g.y = tc.y;
        g.facing = 'up';
        g.stage = 'accepted';
        g.flags = {};
        g.items = {};
        g.won = {};
        const before = JSON.stringify(g);
        const r = (x, y, facing, step, t, opts, alpha) =>
          H.renderIsland(Art, g, x, y, facing, step, t, opts, alpha);
        const t = 1.25;
        const normal = r(tc.x, tc.y, 'down', 0, t);
        const normalFacing = r(tc.x, tc.y, 'left', 2, t);
        const hiddenDown = r(tc.x, tc.y, 'down', 0, t, { hideLeader: true });
        const hiddenFacing = r(tc.x, tc.y, 'left', 2, t, { hideLeader: true });
        const hiddenAgain = r(tc.x, tc.y, 'down', 0, t, { hideLeader: true });
        const explicitFalse = r(tc.x, tc.y, 'down', 0, t, { hideLeader: false });
        const hiddenFar = r(tc.farX, tc.farY, 'down', 0, t, { hideLeader: true });
        const normalStats = H.stats(normal);
        C(normalStats.width === 256 && normalStats.height === 240, tc.map + ': not 256x240');
        C(normalStats.opaque === normalStats.total, tc.map + ': frame is not fully opaque');
        C(H.diffCanvas(normal, normalFacing) > 0,
          tc.map + ': leader should respond to facing/step when visible');
        C(H.diffCanvas(normal, hiddenDown) > 0,
          tc.map + ': hideLeader did not remove the party leader');
        C(H.diffCanvas(normal, explicitFalse) === 0,
          tc.map + ': hideLeader:false must match normal draw');
        C(H.diffCanvas(hiddenDown, hiddenFacing) === 0,
          tc.map + ': hidden leader still changed with facing/step');
        C(H.diffCanvas(hiddenDown, hiddenAgain) === 0,
          tc.map + ': hideLeader draw is not deterministic');
        C(H.diffCanvas(hiddenDown, hiddenFar) > 0,
          tc.map + ': tile x,y camera anchor did not affect hidden-leader frame');
        const hiddenStats = H.stats(hiddenDown);
        C(hiddenStats.opaque === hiddenStats.total,
          tc.map + ': hideLeader frame is not full opaque 256x240');
        r(tc.x, tc.y, 'left', 2, t, { hideLeader: true }, 0.37);
        C(JSON.stringify(g) === before, tc.map + ': IslandArt.draw mutated game state');
        checked++;
      }
      C(JSON.stringify({
        island: window.Book.maps.island,
        shrine: window.Book.maps.shrine
      }) === mapsSnap, 'IslandArt.draw mutated Book.maps');
      return checked + ' maps render hideLeader frames with stable camera and unchanged state';
    }],

    ['Cutscenes frames, timing stages and state immutability', () => {
      const H = window.__CINE__;
      const C = H.check;
      const CUT = window.Cutscenes;
      C(CUT && typeof CUT === 'object', 'window.Cutscenes missing');
      C(Array.isArray(CUT.ids) && JSON.stringify(CUT.ids) === '["bridge","warden","tidekeeper"]',
        'Cutscenes.ids expected ["bridge","warden","tidekeeper"], got ' + JSON.stringify(CUT.ids));
      C(typeof CUT.duration === 'function' && typeof CUT.draw === 'function',
        'Cutscenes.duration/draw missing');
      C(window.RPG && typeof window.RPG.newGame === 'function', 'RPG.newGame missing');
      const mapsSnap = JSON.stringify({
        island: window.Book.maps && window.Book.maps.island,
        shrine: window.Book.maps && window.Book.maps.shrine
      });

      const states = [];
      for (const flagSet of [{ crossing: false }, { crossing: true, crystalRestored: true }]) {
        const g = window.RPG.newGame();
        g.map = 'island';
        g.x = 26;
        g.y = 28;
        g.facing = 'up';
        g.stage = 'accepted';
        g.flags = Object.assign({}, flagSet);
        g.items = { offering: 1 };
        g.won = {};
        states.push({ g, before: JSON.stringify(g), label: JSON.stringify(flagSet) });
      }

      let totalFrames = 0;
      for (const id of CUT.ids) {
        const d = Number(CUT.duration(id));
        C(Number.isFinite(d) && d > 0, id + ': duration must be positive seconds, got ' + CUT.duration(id));
        C(Math.abs(Number(CUT.duration(id)) - d) < 1e-12, id + ': duration is not deterministic');
        const st = states[0];
        const frames = [];
        for (const [label, t] of [['broken', 0], ['intermediate', d * 0.5], ['restored', d]]) {
          const cv = H.renderCut(CUT, id, t, st.g);
          const cstats = H.stats(cv);
          C(cstats.width === 256 && cstats.height === 240, id + '/' + label + ': not 256x240');
          C(cstats.opaque === cstats.total, id + '/' + label + ': not a full opaque frame');
          C(cstats.vis === cstats.total, id + '/' + label + ': no visible picture');
          const cv2 = H.renderCut(CUT, id, t, st.g);
          C(H.diffCanvas(cv, cv2) === 0, id + '/' + label + ' t=' + t + ': not deterministic');
          frames.push(cv);
          totalFrames++;
        }
        C(H.diffCanvas(frames[0], frames[1]) > 0,
          id + ': intermediate frame equals broken/start frame');
        C(H.diffCanvas(frames[1], frames[2]) > 0,
          id + ': restored/end frame equals intermediate frame');
        if (id === 'bridge') {
          C(H.diffCanvas(frames[0], frames[2]) > 0,
            'bridge: broken and restored frames must differ');
        }
        H.renderCut(CUT, id, d * 0.5, states[1].g);
        H.renderCut(CUT, id, 0.37, states[0].g, 0.37);
        const ret = CUT.draw(H.getCtx(H.make(256, 240)), id, 0.37, states[0].g);
        C(ret !== false, id + ': Cutscenes.draw returned false');
      }
      for (const st of states) {
        C(JSON.stringify(st.g) === st.before,
          'Cutscenes.draw mutated campaign state ' + st.label);
      }
      C(JSON.stringify({
        island: window.Book.maps && window.Book.maps.island,
        shrine: window.Book.maps && window.Book.maps.shrine
      }) === mapsSnap, 'Cutscenes.draw mutated Book.maps');
      return totalFrames + ' deterministic full-frame renders across broken/intermediate/restored and flag states';
    }],

    ['Cutscenes bridge repair tiles match shared IslandArt references', () => {
      const H = window.__CINE__;
      const C = H.check;
      const CUT = window.Cutscenes;
      const Art = window.IslandArt;
      C(CUT && typeof CUT.draw === 'function', 'Cutscenes.draw missing');
      C(Art && typeof Art.draw === 'function', 'IslandArt.draw missing');
      C(window.RPG && typeof window.RPG.newGame === 'function', 'RPG.newGame missing');

      /* Center bridge strip: column x26, rows y24..27 (four 16px tiles). */
      const SX = 120, SY = 88, TILE = 16, STRIP_W = 16, STRIP_H = 64;
      /* Ignore a 1px rim around each comparison so tiny edge shake is not decisive. */
      const INSET = 1;

      function makeState(crossing) {
        const g = window.RPG.newGame();
        g.map = 'island';
        g.x = 26;
        g.y = 28;
        g.facing = 'up';
        g.stage = 'accepted';
        g.flags = { crossing: !!crossing };
        g.items = { offering: 1 };
        g.won = {};
        return g;
      }
      function crop(cv, x, y, w, h) {
        return H.getCtx(cv).getImageData(x, y, w, h).data;
      }
      function meanDiff(a, b, w, h) {
        let sum = 0, n = 0;
        for (let y = INSET; y < h - INSET; y++) {
          for (let x = INSET; x < w - INSET; x++) {
            const i = (y * w + x) * 4;
            sum += Math.abs(a[i] - b[i]) +
              Math.abs(a[i + 1] - b[i + 1]) +
              Math.abs(a[i + 2] - b[i + 2]);
            n++;
          }
        }
        return n ? sum / n : 0;
      }
      function renderAt(t, cutState, falseState, trueState) {
        return {
          cut: H.renderCut(CUT, 'bridge', t, cutState),
          refFalse: H.renderIsland(Art, falseState, 26, 28, 'down', 0, t, { hideLeader: true }),
          refTrue: H.renderIsland(Art, trueState, 26, 28, 'down', 0, t, { hideLeader: true })
        };
      }
      function compareRegion(rendered, x, y, w, h) {
        const a = crop(rendered.cut, x, y, w, h);
        const f = crop(rendered.refFalse, x, y, w, h);
        const t = crop(rendered.refTrue, x, y, w, h);
        return {
          toFalse: meanDiff(a, f, w, h),
          toTrue: meanDiff(a, t, w, h),
          refGap: meanDiff(f, t, w, h)
        };
      }
      /* Gold/glow/dust overlays alter some pixels, so require the cutscene
         region to be relatively closer to the expected crossing reference
         than to the opposite one at the same time. */
      function closer(label, m, expected) {
        const toExpected = expected === 'false' ? m.toFalse : m.toTrue;
        const toOpposite = expected === 'false' ? m.toTrue : m.toFalse;
        C(m.refGap > 0, label + ': shared IslandArt crossing false/true references do not differ');
        C(toExpected < toOpposite,
          label + ': expected crossing ' + expected + ' but diff to expected ' +
          toExpected.toFixed(2) + ' is not below diff to opposite ' + toOpposite.toFixed(2));
      }

      const cutState = makeState(false);
      const falseState = makeState(false);
      const trueState = makeState(true);

      /* Broken span near t4.6: all four tiles should read as un-repaired. */
      const broken = renderAt(4.6, cutState, falseState, trueState);
      closer('bridge broken t=4.6 strip', compareRegion(broken, SX, SY, STRIP_W, STRIP_H), 'false');
      for (let k = 0; k < 4; k++) {
        closer('bridge broken t=4.6 tile ' + k,
          compareRegion(broken, SX, SY + k * TILE, TILE, TILE), 'false');
      }

      /* Intermediate t7.65: row y24 is fully repaired, rows y26/y27 are untouched.
         Row y25 is mid-rise at this instant and is intentionally not classified. */
      const intermediate = renderAt(7.65, cutState, falseState, trueState);
      closer('bridge intermediate t=7.65 first tile (y24)',
        compareRegion(intermediate, SX, SY, TILE, TILE), 'true');
      closer('bridge intermediate t=7.65 third tile (y26)',
        compareRegion(intermediate, SX, SY + 2 * TILE, TILE, TILE), 'false');
      closer('bridge intermediate t=7.65 fourth tile (y27)',
        compareRegion(intermediate, SX, SY + 3 * TILE, TILE, TILE), 'false');

      /* Repaired span near t10.8: all four tiles should match the restored bridge. */
      const repaired = renderAt(10.8, cutState, falseState, trueState);
      closer('bridge repaired t=10.8 strip', compareRegion(repaired, SX, SY, STRIP_W, STRIP_H), 'true');
      for (let k = 0; k < 4; k++) {
        closer('bridge repaired t=10.8 tile ' + k,
          compareRegion(repaired, SX, SY + k * TILE, TILE, TILE), 'true');
      }

      return 'center bridge strip tracks shared IslandArt broken, intermediate and repaired bridge tiles';
    }],

    ['campaign still boots and renders', async () => {
      const H = window.__CINE__;
      const C = H.check;
      C(!document.getElementById('load-error'), 'load-error overlay present');
      C(window.Book && window.Book.maps && Object.keys(window.Book.maps).length > 0,
        'Book maps missing');
      C(window.Pacing && window.PartyFX && window.Cutscenes && window.IslandArt,
        'shared APIs missing');
      const game = document.getElementById('game');
      C(game && game.width === 256 && game.height === 240,
        'game canvas missing or resized');
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        if (window.requestAnimationFrame) {
          let n = 0;
          const tick = () => { if (++n >= 3) finish(); else window.requestAnimationFrame(tick); };
          window.requestAnimationFrame(tick);
        }
        setTimeout(finish, 500);
      });
      const d = H.dataOf(game);
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0 && (d[i] || d[i + 1] || d[i + 2])) lit++;
      }
      C(lit > 500, 'campaign canvas did not render (lit pixels=' + lit + ')');
      return 'campaign renders (' + lit + ' lit pixels)';
    }]
  ];
}

function galleryGroups() {
  return [
    ['Gallery maps, null Cutscenes and IslandArt', () => {
      const H = window.__CINE__;
      const C = H.check;
      const maps = window.Book && window.Book.maps;
      C(maps && typeof maps === 'object', 'gallery Book.maps missing');
      C(maps.shrine && typeof maps.shrine === 'object' && Array.isArray(maps.shrine.rows) &&
        maps.shrine.rows.length > 0, 'gallery Book.maps.shrine missing or malformed');
      C(maps.island && typeof maps.island === 'object' && Array.isArray(maps.island.rows) &&
        maps.island.rows.length > 0, 'gallery Book.maps.island missing or malformed');
      const errEl = document.getElementById('boot-error');
      C(!errEl || errEl.hidden, 'gallery boot-error is visible');
      const CUT = window.Cutscenes;
      C(CUT && JSON.stringify(CUT.ids) === '["bridge","warden","tidekeeper"]',
        'gallery Cutscenes.ids missing/mismatched');
      C(window.IslandArt && window.PartyFX && window.Pacing,
        'gallery shared renderers missing');
      const shrineSnap = JSON.stringify(maps.shrine);
      const islandSnap = JSON.stringify(maps.island);

      let frames = 0;
      for (const id of CUT.ids) {
        const d = Number(CUT.duration(id));
        C(Number.isFinite(d) && d > 0, id + ': gallery duration invalid');
        const c0 = H.renderCut(CUT, id, 0, null);
        const mid = H.renderCut(CUT, id, d * 0.5, null);
        const ce = H.renderCut(CUT, id, d, null);
        const c0Again = H.renderCut(CUT, id, 0, null);
        for (const [label, cv] of [['start', c0], ['mid', mid], ['end', ce]]) {
          const s = H.stats(cv);
          C(s.width === 256 && s.height === 240, 'gallery ' + id + '/' + label + ': not 256x240');
          C(s.opaque === s.total, 'gallery ' + id + '/' + label + ': not full opaque');
          C(s.vis === s.total, 'gallery ' + id + '/' + label + ': blank frame');
          frames++;
        }
        C(H.diffCanvas(c0, c0Again) === 0, 'gallery ' + id + ': null-state draw not deterministic');
        C(H.diffCanvas(c0, mid) > 0, 'gallery ' + id + ': mid frame equals start');
        C(H.diffCanvas(mid, ce) > 0, 'gallery ' + id + ': end frame equals mid');
        if (id === 'bridge') {
          C(H.diffCanvas(c0, ce) > 0, 'gallery bridge: broken and restored equal');
        }
        H.renderCut(CUT, id, d * 0.5, null, 0.37);
      }

      /* Gallery maps drive IslandArt hideLeader previews for both map profiles. */
      const Art = window.IslandArt;
      const mapCases = [
        { map: 'island', x: 26, y: 28, farX: 31, farY: 45 },
        { map: 'shrine', x: 11, y: 10, farX: 4, farY: 4 }
      ];
      for (const tc of mapCases) {
        const g = {
          map: tc.map, x: tc.x, y: tc.y, facing: 'up', stage: 'accepted',
          flags: {}, items: {}, won: {}, level: 1, heroes: []
        };
        const before = JSON.stringify(g);
        const r = (x, y, facing, step, opts) =>
          H.renderIsland(Art, g, x, y, facing, step, 1.25, opts);
        const normal = r(tc.x, tc.y, 'down', 0);
        const hidden = r(tc.x, tc.y, 'down', 0, { hideLeader: true });
        const hiddenFacing = r(tc.x, tc.y, 'left', 2, { hideLeader: true });
        const hiddenFar = r(tc.farX, tc.farY, 'down', 0, { hideLeader: true });
        const s = H.stats(hidden);
        C(s.width === 256 && s.height === 240 && s.opaque === s.total,
          'gallery ' + tc.map + ': hideLeader frame not full opaque 256x240');
        C(H.diffCanvas(normal, hidden) > 0,
          'gallery ' + tc.map + ': hideLeader did not remove leader');
        C(H.diffCanvas(hidden, hiddenFacing) === 0,
          'gallery ' + tc.map + ': hidden leader changed with facing/step');
        C(H.diffCanvas(hidden, hiddenFar) > 0,
          'gallery ' + tc.map + ': camera did not follow tile x,y');
        C(JSON.stringify(g) === before,
          'gallery ' + tc.map + ': IslandArt.draw mutated preview state');
      }
      C(JSON.stringify(window.Book.maps.shrine) === shrineSnap,
        'gallery Cutscenes/IslandArt mutated Book.maps.shrine');
      C(JSON.stringify(window.Book.maps.island) === islandSnap,
        'gallery Cutscenes/IslandArt mutated Book.maps.island');
      return frames + ' null-state full-frame cutscene renders, shrine and island maps loaded';
    }]
  ];
}

async function main() {
  let browser = null;
  let campaign = null;
  let gallery = null;
  const failures = [];
  try {
    browser = await launchBrowser();
    campaign = await openCampaignPage(browser);

    for (const [name, fn] of campaignGroups()) {
      const failure = await runGroup(campaign.page, name, fn);
      if (failure) failures.push(failure);
    }

    try {
      gallery = await openGalleryPage(browser);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.log('FAIL - Gallery maps, null Cutscenes and IslandArt: ' + msg);
      failures.push('Gallery maps, null Cutscenes and IslandArt: ' + msg);
    }
    if (gallery) {
      for (const [name, fn] of galleryGroups()) {
        const failure = await runGroup(gallery.page, name, fn);
        if (failure) failures.push(failure);
      }
      if (gallery.pageErrors.length) {
        failures.push('gallery pageerror: ' + gallery.pageErrors.join(' | '));
      }
    }
    if (campaign.pageErrors.length) {
      failures.push('pageerror: ' + campaign.pageErrors.join(' | '));
    }
  } catch (err) {
    failures.push('harness: ' + (err && (err.stack || err.message) || String(err)));
  } finally {
    if (gallery && gallery.context) {
      try { await gallery.context.close(); } catch (e) { /* ignore */ }
    }
    if (campaign && campaign.context) {
      try { await campaign.context.close(); } catch (e) { /* ignore */ }
    }
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }

  console.log('\n=== CINEMATICS SUMMARY ===');
  console.log('Target: ' + BASE_URL);
  if (failures.length) {
    console.log('Result: FAIL (' + failures.length + ')');
    failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
    process.exitCode = 1;
  } else {
    console.log('Result: PASS');
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error('cinematics.cjs fatal error:', err && (err.stack || err.message) ? (err.stack || err.message) : err);
  process.exit(1);
});
