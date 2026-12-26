#!/usr/bin/env node
'use strict';

/*
 * Tower of Tides — sprite & effects browser regression.
 *
 * Usage:
 *   NODE_PATH=../lodalite-net/node_modules node tests/effects.cjs [base-url]
 *
 * Real Chromium, real campaign boot, no gallery DOM. Covers catalog artwork /
 * effects / transitions metadata, SpriteRig frames and draws for every enemy,
 * native Warden/Tide paint modules, all eight DefeatFX kinds and all nine
 * SceneFX transitions on synthetic opaque canvases. Only pixel structure,
 * alpha masks, determinism and endpoint equality are asserted — never brittle
 * exact effect colors.
 */

const { chromium } = require('playwright-core');

const BASE_URL = normalizeBase(process.argv[2] || 'http://127.0.0.1:8764/');

const DEFEAT_KINDS = ['slice', 'pixel', 'shatter', 'collapse', 'ash', 'liquid', 'spectral', 'mechanical'];
const SCENE_KINDS = ['tile', 'mosaic', 'radial', 'blinds', 'checker', 'spiral', 'palette', 'iris', 'wipe'];
const TRANSITIONS = {
  random: 'radial',
  fixed: 'blinds',
  boss: 'mosaic',
  victory: 'tile',
  escape: 'blinds',
  defeat: 'palette',
  building: 'iris',
  stairs: 'wipe',
  region: 'mosaic',
  magic: 'spiral',
  local: 'checker'
};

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

/* Shared canvas helpers, installed into the page after boot. */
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
  function overlap(a, b) {
    if (a.width !== b.width || a.height !== b.height) return 0;
    const da = dataOf(a), db = dataOf(b);
    let n = 0;
    for (let i = 3; i < da.length; i += 4) {
      if (da[i] > 0 && db[i] > 0) n++;
    }
    return n;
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
  function blocks2x(c) {
    const d = dataOf(c), w = c.width, h = c.height;
    let blocks = 0, nonUniform = 0;
    for (let y = 0; y + 1 < h; y += 2) {
      for (let x = 0; x + 1 < w; x += 2) {
        blocks++;
        const i0 = (y * w + x) * 4;
        const i1 = (y * w + x + 1) * 4;
        const i2 = ((y + 1) * w + x) * 4;
        const i3 = ((y + 1) * w + x + 1) * 4;
        const same = d[i0] === d[i1] && d[i0 + 1] === d[i1 + 1] &&
          d[i0 + 2] === d[i1 + 2] && d[i0 + 3] === d[i1 + 3] &&
          d[i0] === d[i2] && d[i0 + 1] === d[i2 + 1] &&
          d[i0 + 2] === d[i2 + 2] && d[i0 + 3] === d[i2 + 3] &&
          d[i0] === d[i3] && d[i0 + 1] === d[i3 + 1] &&
          d[i0 + 2] === d[i3 + 2] && d[i0 + 3] === d[i3 + 3];
        if (!same) nonUniform++;
      }
    }
    return { blocks, nonUniform };
  }
  function synthetic(which) {
    const c = make(256, 240);
    const ctx = getCtx(c);
    const img = ctx.createImageData(256, 240);
    const d = img.data;
    let k = 0;
    for (let y = 0; y < 240; y++) {
      for (let x = 0; x < 256; x++) {
        let r, g, b;
        if (which === 0) {
          const chk = (((x >> 4) + (y >> 4)) & 1);
          r = 20 + chk * 95 + (x & 15) * 4;
          g = 35 + ((y >> 3) & 31) * 5;
          b = 120 + ((x & 7) << 3) + ((y & 7) << 1);
        } else {
          const chk2 = ((((x >> 4) + (y >> 4)) & 1) ^ 1);
          r = 235 - chk2 * 100 - (x & 15) * 3;
          g = 60 + ((x >> 3) & 31) * 5;
          b = 25 + ((y & 15) * 8);
        }
        d[k++] = r;
        d[k++] = g;
        d[k++] = b;
        d[k++] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
  function iota(m) {
    return Math.abs(m.a - 1) < 1e-6 && Math.abs(m.b) < 1e-6 &&
      Math.abs(m.c) < 1e-6 && Math.abs(m.d - 1) < 1e-6 &&
      Math.abs(m.e) < 1e-6 && Math.abs(m.f) < 1e-6;
  }
  function anchorsEqual(a, b) {
    if (!a || !b) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      const pa = a[k], pb = b[k];
      if (!pa || !pb || typeof pa.x !== 'number' || typeof pa.y !== 'number' ||
          typeof pb.x !== 'number' || typeof pb.y !== 'number') return false;
      if (Math.abs(pa.x - pb.x) > 1e-9 || Math.abs(pa.y - pb.y) > 1e-9) return false;
    }
    return true;
  }
  function check(cond, msg) {
    if (!cond) throw new Error(msg);
  }
  window.__FXH__ = {
    make, getCtx, dataOf, hashData, hashCanvas, stats, diffData, diffCanvas,
    overlap, bbox, blocks2x, synthetic, iota, anchorsEqual, check
  };
}

async function openPage(browser) {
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

async function main() {
  let browser = null;
  let opened = null;
  const failures = [];
  try {
    browser = await launchBrowser();
    opened = await openPage(browser);
    const page = opened.page;

    const groups = [
      ['catalog metadata', () => {
        const H = window.__FXH__;
        const C = H.check;
        const cat = window.Book && window.Book.catalog;
        C(cat && typeof cat === 'object', 'catalog missing');
        const expectedTransitions = {
          random: 'radial', fixed: 'blinds', boss: 'mosaic', victory: 'tile',
          escape: 'blinds', defeat: 'palette', building: 'iris', stairs: 'wipe',
          region: 'mosaic', magic: 'spiral', local: 'checker'
        };
        const transitions = cat.transitions;
        C(transitions && typeof transitions === 'object', 'catalog.transitions missing');
        const keys = Object.keys(expectedTransitions);
        C(Object.keys(transitions).length === keys.length,
          'catalog.transitions key count expected ' + keys.length + ', got ' + Object.keys(transitions).length);
        for (const k of keys) {
          C(transitions[k] === expectedTransitions[k],
            'catalog.transitions.' + k + ' expected ' + expectedTransitions[k] + ', got ' + transitions[k]);
        }
        const defeatKinds = ['slice', 'pixel', 'shatter', 'collapse', 'ash', 'liquid', 'spectral', 'mechanical'];
        const sceneKinds = ['tile', 'mosaic', 'radial', 'blinds', 'checker', 'spiral', 'palette', 'iris', 'wipe'];
        const enemies = cat.enemies;
        C(enemies && typeof enemies === 'object', 'catalog.enemies missing');
        const ids = Object.keys(enemies);
        C(ids.length > 0, 'catalog.enemies empty');
        C(!!enemies.warden && !!enemies.tidekeeper, 'warden/tidekeeper missing from catalog.enemies');
        for (const id of ids) {
          const en = enemies[id];
          C(en && typeof en === 'object', id + ': enemy entry missing');
          const art = en.artwork;
          C(art && typeof art === 'object', id + ': artwork missing');
          C(typeof art.sprite === 'string' && art.sprite === id, id + ': artwork.sprite must equal id');
          const isBoss = id === 'warden' || id === 'tidekeeper';
          const ew = isBoss ? (id === 'warden' ? 88 : 96) : 48;
          const eh = isBoss ? (id === 'warden' ? 80 : 96) : 48;
          C(art.width === ew && art.height === eh,
            id + ': artwork dimensions expected ' + ew + 'x' + eh + ', got ' + art.width + 'x' + art.height);
          C(Array.isArray(art.damageStates), id + ': damageStates must be an array');
          if (isBoss) {
            C(JSON.stringify(art.damageStates) === '[75,50,25]',
              id + ': damageStates expected [75,50,25], got ' + JSON.stringify(art.damageStates));
            C(en.presentation && en.presentation.scale === 2,
              id + ': presentation.scale must stay 2 for legacy art');
          } else {
            C(art.damageStates.length === 0,
              id + ': ordinary damageStates must be [], got ' + JSON.stringify(art.damageStates));
          }
          const ef = en.effects;
          C(ef && typeof ef === 'object', id + ': effects missing');
          C(typeof ef.death === 'string' && defeatKinds.indexOf(ef.death) >= 0,
            id + ': effects.death invalid "' + ef.death + '"');
          C(typeof ef.entrance === 'string' &&
            (sceneKinds.indexOf(ef.entrance) >= 0 || Object.prototype.hasOwnProperty.call(transitions, ef.entrance)),
            id + ': effects.entrance invalid "' + ef.entrance + '"');
          C(typeof ef.deathDuration === 'number' && isFinite(ef.deathDuration) && ef.deathDuration > 0,
            id + ': effects.deathDuration must be positive seconds');
          C(typeof ef.hit === 'string' && ef.hit.length > 0,
            id + ': effects.hit must be a non-empty effect key');
        }
        return ids.length + ' enemies, 11 transitions, native dimensions and damage thresholds';
      }],

      ['sprite frames & draws', () => {
        const H = window.__FXH__;
        const C = H.check;
        const R = window.SpriteRig;
        C(R && typeof R.frame === 'function' && typeof R.draw === 'function',
          'window.SpriteRig.frame/draw missing');
        const enemies = window.Book.catalog.enemies;
        const ids = Object.keys(enemies);
        const poses = ['idle', 'attack', 'hit'];
        const stageHashes = { warden: {}, tidekeeper: {} };
        let framesChecked = 0, drawsChecked = 0;
        for (const id of ids) {
          const art = enemies[id].artwork;
          const w = art.width, h = art.height;
          const isBoss = art.damageStates.length > 0;
          const hpSamples = isBoss
            ? [[0.9, 0], [0.6, 1], [0.4, 2], [0.1, 3]]
            : [[1, 0], [0.5, 0], [0.1, 0]];
          for (const pose of poses) {
            for (const [hp, wantStage] of hpSamples) {
              const t = 0.37, form = 1;
              const label = id + '/' + pose + ' hp=' + hp + ' form=' + form;
              let f;
              try { f = R.frame(id, pose, t, hp, form); }
              catch (e) { throw new Error(label + ': SpriteRig.frame threw ' + e.message); }
              C(f && f.canvas && f.canvas.width === w && f.canvas.height === h,
                label + ': canvas expected ' + w + 'x' + h + ', got ' +
                (f && f.canvas ? f.canvas.width + 'x' + f.canvas.height : 'none'));
              C(f.anchors && typeof f.anchors === 'object' && f.anchors.core,
                label + ': anchors.core missing');
              for (const k of Object.keys(f.anchors)) {
                const a = f.anchors[k];
                C(a && Number.isFinite(a.x) && Number.isFinite(a.y),
                  label + ': anchor "' + k + '" is not numeric');
                C(a.x >= -2 && a.x <= w + 2 && a.y >= -2 && a.y <= h + 2,
                  label + ': anchor "' + k + '" (' + a.x + ',' + a.y + ') is not native-local');
              }
              const st = H.stats(f.canvas);
              C(st.vis > 0, label + ': frame has no visible pixels');
              C(st.transparent > 0, label + ': frame background is not transparent');
              C(st.opaque > 0, label + ': frame lacks opaque pixels');
              C(Number.isInteger(f.stage) && f.stage === wantStage,
                label + ': stage expected ' + wantStage + ', got ' + f.stage);
              const f2 = R.frame(id, pose, t, hp, form);
              C(f2.stage === f.stage && H.anchorsEqual(f2.anchors, f.anchors),
                label + ': anchors/stage are not deterministic');
              C(H.diffCanvas(f.canvas, f2.canvas) === 0,
                label + ': pixels are not deterministic for same inputs');
              framesChecked++;
              if (isBoss && pose === 'idle' && form === 1) {
                stageHashes[id][f.stage] = H.hashCanvas(f.canvas);
              }
            }
          }
          const formHashes = [];
          for (const form of [1, 2, 3]) {
            const f = R.frame(id, 'idle', 0.4, 0.9, form);
            C(f.canvas.width === w && f.canvas.height === h, id + ' form ' + form + ': wrong dims');
            C(f.stage === 0, id + ' form ' + form + ': expected stage 0 at hp 0.9, got ' + f.stage);
            C(H.stats(f.canvas).vis > 0, id + ' form ' + form + ': no visible pixels');
            formHashes.push(H.hashCanvas(f.canvas));
          }
          if (isBoss) {
            C(new Set(formHashes).size === 3, id + ': boss forms 1..3 must produce distinct art');
          }
          for (const pose of poses) {
            const label = id + '/' + pose + ' draw';
            const c = H.make(256, 240);
            R.draw(H.getCtx(c), id, 128, 180, pose, 0.37, 1, 1, null);
            const st = H.stats(c);
            C(st.vis > 0, label + ': no visible pixels');
            const bb = H.bbox(c);
            C(bb, label + ': empty bounding box');
            C(bb.w <= w + 8 && bb.h <= h + 8,
              label + ': rendered ' + bb.w + 'x' + bb.h + ' exceeds native ' + w + 'x' + h);
            C(bb.x0 >= 128 - w - 8 && bb.x1 <= 128 + w + 8 &&
              bb.y0 >= 180 - h - 8 && bb.y1 <= 180 + 8,
              label + ': footprint not aligned to feet at native scale (' +
              bb.x0 + ',' + bb.y0 + '..' + bb.x1 + ',' + bb.y1 + ')');
            const c2 = H.make(256, 240);
            R.draw(H.getCtx(c2), id, 128, 180, pose, 0.37, 1, 1, null);
            C(H.diffCanvas(c, c2) === 0, label + ': not deterministic');
            const ca = H.make(256, 240), ctxa = H.getCtx(ca);
            ctxa.globalAlpha = 0.43;
            R.draw(ctxa, id, 128, 180, pose, 0.37, 1, 1, null);
            C(Math.abs(ctxa.globalAlpha - 0.43) < 1e-6,
              label + ': leaked globalAlpha (' + ctxa.globalAlpha + ')');
            drawsChecked++;
          }
          const c0 = H.make(256, 240);
          R.draw(H.getCtx(c0), id, 128, 180, 'idle', 0.37, 1, 1, 0);
          C(H.stats(c0).vis > 0, id + '/draw death=0: source not visible');
          const cm = H.make(256, 240);
          R.draw(H.getCtx(cm), id, 128, 180, 'idle', 0.37, 1, 1, 0.5);
          C(H.stats(cm).vis > 0, id + '/draw death=0.5: no visible pixels');
          const ce = H.make(256, 240);
          R.draw(H.getCtx(ce), id, 128, 180, 'idle', 0.37, 1, 1, 1);
          C(H.stats(ce).transparent === 256 * 240, id + '/draw death=1: not transparent/gone');
          const co = H.make(256, 240);
          R.draw(H.getCtx(co), id, 128, 180, 'idle', 0.37, 1, 1, 0.5, 'pixel');
          C(H.stats(co).vis > 0, id + '/draw override "pixel": no visible pixels at mid');
        }
        for (const id of ['warden', 'tidekeeper']) {
          const hashes = Object.values(stageHashes[id]);
          C(hashes.length === 4 && new Set(hashes).size === 4,
            id + ': damage stages 0..3 must produce four distinct frames');
        }
        return framesChecked + ' frames, ' + drawsChecked + ' draws across ' + ids.length + ' enemies';
      }],

      ['boss native modules', () => {
        const H = window.__FXH__;
        const C = H.check;
        const R = window.SpriteRig;
        const specs = [
          ['warden', 'WardenSprite', 88, 80],
          ['tidekeeper', 'TideSprite', 96, 96]
        ];
        for (const [id, spriteName, w, h] of specs) {
          const sp = window[spriteName];
          C(sp && typeof sp === 'object', 'window.' + spriteName + ' missing');
          C(sp.anchors && typeof sp.anchors === 'object' && sp.anchors.core,
            spriteName + '.anchors.core missing');
          C(typeof sp.paint === 'function', spriteName + '.paint missing');
          for (const k of Object.keys(sp.anchors)) {
            const a = sp.anchors[k];
            C(a && Number.isFinite(a.x) && Number.isFinite(a.y),
              spriteName + '.anchors.' + k + ' is not numeric');
            C(a.x >= -2 && a.x <= w + 2 && a.y >= -2 && a.y <= h + 2,
              spriteName + '.anchors.' + k + ' is not native-local');
          }
          const cases = [
            ['idle', 0.37, 1, 1, 0],
            ['attack', 0.81, 0.6, 2, 1],
            ['hit', 1.23, 0.4, 3, 2]
          ];
          for (const [pose, t, hp, form, stage] of cases) {
            const label = id + '/' + pose + ' stage=' + stage;
            const f = R.frame(id, pose, t, hp, form);
            C(f.stage === stage, label + ': frame stage expected ' + stage + ', got ' + f.stage);
            C(f.canvas.width === w && f.canvas.height === h,
              label + ': frame dims expected native ' + w + 'x' + h);
            const blocks = H.blocks2x(f.canvas);
            C(blocks.nonUniform > 0,
              label + ': pixels appear 2x-replicated (zero non-uniform 2x2 blocks)');
            const pc = H.make(w, h), pctx = H.getCtx(pc);
            pctx.globalAlpha = 0.37;
            sp.paint(pctx, pose, t, stage, form, f.anchors);
            C(Math.abs(pctx.globalAlpha - 0.37) < 1e-6,
              spriteName + '.paint leaked globalAlpha (' + pctx.globalAlpha + ')');
            C(H.iota(pctx.getTransform()),
              spriteName + '.paint changed/used global canvas transform');
            const ps = H.stats(pc);
            C(ps.vis > 0, spriteName + '.paint produced no pixels');
            C(ps.transparent > 0, spriteName + '.paint background is not transparent');
            const peq = H.make(w, h), ectx = H.getCtx(peq);
            sp.paint(ectx, pose, t, stage, form, f.anchors);
            C(H.diffCanvas(peq, f.canvas) === 0,
              label + ': WardenSprite/TideSprite.paint does not match native frame canvas');
          }
          const c = H.make(256, 240);
          R.draw(H.getCtx(c), id, 128, 180, 'idle', 0.37, 1, 1, null);
          const bb = H.bbox(c);
          C(bb && bb.w <= w + 8 && bb.h <= h + 8,
            id + ' draw: footprint ' + (bb && (bb.w + 'x' + bb.h)) + ' not native ' + w + 'x' + h);
          C(bb.w < w * 1.5 && bb.h < h * 1.5,
            id + ' draw: boss art enlarged beyond native resolution');
        }
        return 'Warden 88x80 and Tidekeeper 96x96 paint locally at native resolution';
      }],

      ['DefeatFX all 8 kinds', () => {
        const H = window.__FXH__;
        const C = H.check;
        const FX = window.DefeatFX;
        C(FX && typeof FX.draw === 'function', 'window.DefeatFX.draw missing');
        const R = window.SpriteRig;
        const kinds = ['slice', 'pixel', 'shatter', 'collapse', 'ash', 'liquid', 'spectral', 'mechanical'];
        const cases = [
          { id: 'slime', pose: 'idle', t: 0.37, hp: 1, form: 1, x: 128, y: 180 },
          { id: 'warden', pose: 'idle', t: 0.37, hp: 0.6, form: 1, x: 128, y: 180 }
        ];
        function render(frame, c, kind, p, alpha) {
          const cv = H.make(256, 240);
          const ctx = H.getCtx(cv);
          if (alpha !== undefined) ctx.globalAlpha = alpha;
          FX.draw(ctx, frame, c.x, c.y, kind, p);
          if (alpha !== undefined) {
            C(Math.abs(ctx.globalAlpha - alpha) < 1e-6,
              c.id + '/' + kind + ' p=' + p + ': leaked globalAlpha (' + ctx.globalAlpha + ')');
          }
          return cv;
        }
        let checked = 0;
        for (const c of cases) {
          const frame = R.frame(c.id, c.pose, c.t, c.hp, c.form);
          const src = H.make(256, 240);
          R.draw(H.getCtx(src), c.id, c.x, c.y, c.pose, c.t, c.hp, c.form, null);
          const srcStats = H.stats(src);
          C(srcStats.vis > 0, c.id + ': source frame not visible');
          for (const kind of kinds) {
            const label = c.id + '/' + kind;
            const c0 = render(frame, c, kind, 0);
            const s0 = H.stats(c0);
            C(s0.vis > 0, label + ' p=0: source not visible');
            const ov = H.overlap(c0, src);
            C(ov >= Math.max(1, Math.ceil(srcStats.vis * 0.5)),
              label + ' p=0: source mask not visible at feet position (overlap ' + ov + '/' + srcStats.vis + ')');
            const cm = render(frame, c, kind, 0.5);
            const sm = H.stats(cm);
            C(sm.vis > 0, label + ' p=0.5: effect is blank');
            C(H.diffCanvas(c0, cm) > 0, label + ' p=0.5: no visible change from start');
            const cm2 = render(frame, c, kind, 0.5);
            C(H.diffCanvas(cm, cm2) === 0, label + ' p=0.5: not deterministic');
            const ce = render(frame, c, kind, 1);
            C(H.stats(ce).transparent === 256 * 240,
              label + ' p=1: not fully transparent/gone');
            render(frame, c, kind, 0.5, 0.37);
            checked++;
          }
        }
        return checked + ' kind/frame cases at p=0, 0.5 and 1';
      }],

      ['SceneFX all 9 kinds', () => {
        const H = window.__FXH__;
        const C = H.check;
        const FX = window.SceneFX;
        C(FX && typeof FX.draw === 'function', 'window.SceneFX.draw missing');
        const kinds = ['tile', 'mosaic', 'radial', 'blinds', 'checker', 'spiral', 'palette', 'iris', 'wipe'];
        const from = H.synthetic(0);
        const to = H.synthetic(1);
        const fromStats = H.stats(from), toStats = H.stats(to);
        C(fromStats.opaque === 256 * 240 && toStats.opaque === 256 * 240,
          'synthetic endpoints are not fully opaque');
        C(H.diffCanvas(from, to) > 0, 'synthetic endpoints are identical');
        function render(kind, p, origin, alpha) {
          const cv = H.make(256, 240);
          const ctx = H.getCtx(cv);
          if (alpha !== undefined) ctx.globalAlpha = alpha;
          FX.draw(ctx, from, to, kind, p, origin);
          if (alpha !== undefined) {
            C(Math.abs(ctx.globalAlpha - alpha) < 1e-6,
              kind + ' p=' + p + ': leaked globalAlpha (' + ctx.globalAlpha + ')');
          }
          return cv;
        }
        const hashes = {};
        const originA = { x: 60, y: 70 };
        const originB = { x: 190, y: 160 };
        for (const kind of kinds) {
          const c0 = render(kind, 0);
          C(H.diffCanvas(c0, from) === 0, kind + ' p=0: does not equal from canvas');
          const c1 = render(kind, 1);
          C(H.diffCanvas(c1, to) === 0, kind + ' p=1: does not equal to canvas');
          C(H.diffCanvas(render(kind, 0, originA), from) === 0,
            kind + ' p=0 with origin: does not equal from canvas');
          C(H.diffCanvas(render(kind, 1, originA), to) === 0,
            kind + ' p=1 with origin: does not equal to canvas');
          const mid = render(kind, 0.5);
          const ms = H.stats(mid);
          C(ms.width === 256 && ms.height === 240, kind + ': not full 256x240');
          C(ms.opaque === 256 * 240, kind + ' p=0.5: output is not a full opaque composite');
          C(H.diffCanvas(mid, from) > 0 && H.diffCanvas(mid, to) > 0,
            kind + ' p=0.5: intermediate equals an endpoint');
          C(H.diffCanvas(mid, render(kind, 0.5)) === 0,
            kind + ' p=0.5: not deterministic');
          const midO = render(kind, 0.5, originA);
          C(H.diffCanvas(midO, render(kind, 0.5, originA)) === 0,
            kind + ' p=0.5 with origin: not deterministic');
          if (kind === 'radial' || kind === 'iris') {
            for (const p of [0.25, 0.75]) {
              const oA = render(kind, p, originA);
              C(H.diffCanvas(oA, render(kind, p, originA)) === 0,
                kind + ' p=' + p + ' with origin: not deterministic');
              const oB = render(kind, p, originB);
              C(H.diffCanvas(oA, oB) > 0,
                kind + ' p=' + p + ': origin does not affect intermediate');
            }
          }
          render(kind, 0.5, undefined, 0.37);
          hashes[kind] = [
            H.hashCanvas(render(kind, 0.25)),
            H.hashCanvas(mid),
            H.hashCanvas(render(kind, 0.75))
          ].join('|');
        }
        C(new Set(Object.values(hashes)).size === kinds.length,
          'scene intermediates are not distinct across all 9 kinds');
        return kinds.length + ' kinds exact endpoints, distinct deterministic intermediates';
      }],

      ['campaign unaffected', async () => {
        const H = window.__FXH__;
        const C = H.check;
        C(!document.getElementById('load-error'), 'load-error overlay present');
        C(window.Book && window.Book.maps && Object.keys(window.Book.maps).length > 0,
          'Book maps missing');
        C(window.Atlas && typeof window.Atlas.tile === 'function',
          'Atlas.tile missing');
        C(window.RPG && typeof window.RPG.newGame === 'function',
          'RPG.newGame missing');
        C(window.AdventureFight && typeof window.AdventureFight.start === 'function',
          'AdventureFight.start missing');
        C(window.BattleScene && typeof window.BattleScene.draw === 'function',
          'BattleScene.draw missing');
        C(window.FoeArt && typeof window.FoeArt.draw === 'function',
          'FoeArt.draw missing');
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
        C(lit > 500, 'campaign title canvas did not render (lit pixels=' + lit + ')');
        return 'campaign boots and renders normally (' + lit + ' lit pixels)';
      }]
    ];

    for (const [name, fn] of groups) {
      const failure = await runGroup(page, name, fn);
      if (failure) failures.push(failure);
    }
    if (opened.pageErrors.length) {
      failures.push('pageerror: ' + opened.pageErrors.join(' | '));
    }
  } catch (err) {
    failures.push('harness: ' + (err && (err.stack || err.message) || String(err)));
  } finally {
    if (opened && opened.context) {
      try { await opened.context.close(); } catch (e) { /* ignore */ }
    }
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }

  console.log('\n=== SPRITE & EFFECTS SUMMARY ===');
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
  console.error('effects.cjs fatal error:', err && (err.stack || err.message) ? (err.stack || err.message) : err);
  process.exit(1);
});
