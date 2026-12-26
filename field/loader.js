/* Tower of Tides — static campaign loader
   Classic script. Resolves content relative to this script URL, fetches the
   selected campaign manifest, catalog and map JSON, publishes window.Book,
   then loads the runtime scripts in order and validates before campaign.js. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  if (typeof document === 'undefined') return;

  var loaderScript = document.currentScript;
  var scriptSrc = loaderScript && loaderScript.src;
  if (!scriptSrc) {
    var found = document.querySelector('script[src*="loader.js"]');
    scriptSrc = found && found.src;
  }

  /* world.js provides renderers and a fallback Atlas; load it first so the
     shared Atlas implementation below owns window.Atlas. */
  var SCRIPT_ORDER = [
    'world.js',
    'atlas.js',
    'ui.js',
    'duel.js',
    'rpg.js',
    'maps.js',
    'island.js',
    'foes.js',
    'warden.js',
    'tide.js',
    'defeat.js',
    'rig.js',
    'scenes.js',
    'backdrops.js',
    'bossart.js',
    'pacing.js',
    'partyfx.js',
    'cutscenes.js',
    'battletalk.js',
    'fight.js',
    'validation.js',
    'campaign.js'
  ];
  var ASSET_VERSION = '9';
  var diagnostics = {
    campaign: null,
    manifestUrl: null,
    script: null,
    errors: []
  };
  root.BookDiagnostics = diagnostics;
  var activeLoad = null;
  var bootSettled = false;

  function deepFreeze(value, seen) {
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) return value;
    seen = seen || [];
    if (seen.indexOf(value) >= 0) return value;
    seen.push(value);
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) {
      deepFreeze(value[keys[i]], seen);
    }
    try { Object.freeze(value); } catch (ignore) { /* ignore */ }
    return value;
  }

  function showError(err, context) {
    var message = err && err.message ? err.message : String(err);
    var stack = err && err.stack ? String(err.stack) : '';
    var entry = {
      message: message,
      stack: stack,
      context: context || '',
      script: activeLoad ? activeLoad.name : diagnostics.script,
      url: activeLoad ? activeLoad.url : ''
    };
    diagnostics.errors.push(entry);
    diagnostics.script = entry.script;
    root.BookError = err || new Error(message);
    try {
      if (root.console && root.console.error) {
        root.console.error('[Tower of Tides] ' + message, err);
      }
    } catch (ignore) { /* ignore */ }

    var el = document.getElementById('load-error');
    if (!el) {
      el = document.createElement('div');
      el.id = 'load-error';
      el.setAttribute('role', 'alert');
      el.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;' +
        'background:#0b0d17;color:#ffd7d7;padding:24px;overflow:auto;' +
        'font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;';
      (document.body || document.documentElement).appendChild(el);
    }
    var details = 'The Tower of Tides could not start.\n\n' + message;
    if (entry.context) details += '\n\n' + entry.context;
    if (entry.script || entry.url) {
      details += '\n\nScript: ' + (entry.script || '(unknown)') +
        (entry.url ? '\nURL: ' + entry.url : '');
    }
    if (stack && stack.indexOf(message) !== 0) details += '\n\n' + stack;
    else if (stack && stack !== message) details += '\n\n' + stack;
    details += '\n\nDiagnostics: ' + JSON.stringify(diagnostics.errors, null, 2);
    el.textContent = details;
  }

  if (root.addEventListener) {
    root.addEventListener('error', function (event) {
      var msg = event && event.message ? event.message : 'Script error';
      var where = event && event.filename
        ? ' at ' + event.filename + ':' + (event.lineno || 0) + ':' + (event.colno || 0)
        : '';
      var activeName = activeLoad ? activeLoad.name : diagnostics.script;
      var err = new Error('Script error' + (activeName ? ' while loading "' + activeName + '"' : '') +
        ': ' + msg + where);
      if (activeLoad && !activeLoad.settled) {
        activeLoad.settled = true;
        var reject = activeLoad.reject;
        activeLoad = null;
        if (reject) reject(err);
      } else if (!bootSettled) {
        showError(err, 'Uncaught script error.');
      }
    });
    root.addEventListener('unhandledrejection', function (event) {
      if (bootSettled) return;
      var reason = event && event.reason;
      var msg = reason && reason.message ? reason.message : String(reason);
      showError(reason || new Error(msg), 'Unhandled promise rejection.');
    });
  }

  function campaignId() {
    var search = (root.location && root.location.search) || '';
    var m = /[?&]campaign=([^&#]*)/.exec(search);
    var raw = m ? m[1] : '';
    var value = '';
    if (raw) {
      try { value = decodeURIComponent(raw.replace(/\+/g, ' ')); }
      catch (err) { value = raw; }
    }
    if (!value) value = 'driftwood';
    if (!/^[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error('Invalid campaign name "' + value + '" in the URL campaign parameter.');
    }
    return value;
  }

  async function fetchJson(url, label) {
    var res;
    try {
      res = await root.fetch(url, { cache: 'no-store' });
    } catch (err) {
      throw new Error('Could not fetch ' + label + ' at ' + url + ': ' +
        (err && err.message ? err.message : String(err)));
    }
    if (!res || !res.ok) {
      var status = res && res.status !== undefined ? res.status : '?';
      throw new Error('Could not fetch ' + label + ' at ' + url + ' (HTTP ' + status + ').');
    }
    var text = await res.text();
    try {
      return JSON.parse(text);
    } catch (err2) {
      throw new Error('Invalid JSON in ' + label + ' at ' + url + ': ' +
        (err2 && err2.message ? err2.message : String(err2)));
    }
  }

  function scriptUrl(name, fieldBase) {
    var url = new URL(name, fieldBase);
    url.searchParams.set('v', ASSET_VERSION);
    return url.href;
  }

  function loadScript(url, name) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var state = { name: name, url: url, reject: reject, settled: false };
      activeLoad = state;
      function finishError(err) {
        if (state.settled) return;
        state.settled = true;
        script.onload = null;
        script.onerror = null;
        if (activeLoad === state) activeLoad = null;
        diagnostics.script = name;
        reject(err);
      }
      script.async = false;
      script.onload = function () {
        if (state.settled) return;
        state.settled = true;
        script.onload = null;
        script.onerror = null;
        if (activeLoad === state) activeLoad = null;
        resolve(url);
      };
      script.onerror = function (ev) {
        var detail = ev && ev.type ? ' (' + ev.type + ')' : '';
        finishError(new Error('Could not load script "' + name + '" at ' + url +
          ' - network failure or script error' + detail + '.'));
      };
      script.src = url;
      (document.head || document.body || document.documentElement).appendChild(script);
    });
  }

  async function boot() {
    if (!scriptSrc) {
      throw new Error('Campaign loader could not determine its own script URL.');
    }

    var fieldBase = new URL('.', scriptSrc);
    var contentBase = new URL('../content/', scriptSrc);
    var campaign = campaignId();
    var manifestUrl = new URL(campaign + '/manifest.json', contentBase).href;
    diagnostics.campaign = campaign;
    diagnostics.manifestUrl = manifestUrl;

    var manifest = await fetchJson(manifestUrl, 'manifest for campaign "' + campaign + '"');
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      throw new Error('Campaign manifest at ' + manifestUrl + ' must be a JSON object.');
    }
    if (!Array.isArray(manifest.maps)) {
      throw new Error('Campaign manifest at ' + manifestUrl + ' must include a maps array.');
    }

    var catalogRel = typeof manifest.catalog === 'string' && manifest.catalog
      ? manifest.catalog
      : '../catalog.json';
    var catalogUrl = new URL(catalogRel, manifestUrl).href;

    var jobs = manifest.maps.map(function (id) {
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) {
        return Promise.reject(new Error('Invalid map id in ' + manifestUrl + ': ' + JSON.stringify(id)));
      }
      var mapUrl = new URL(id + '.json', manifestUrl).href;
      return fetchJson(mapUrl, 'map "' + id + '"').then(function (map) {
        return { id: id, map: map };
      });
    });
    jobs.push(fetchJson(catalogUrl, 'catalog'));

    var results = await Promise.all(jobs);
    var catalog = results.pop();
    var maps = {};
    for (var i = 0; i < results.length; i++) {
      maps[results[i].id] = results[i].map;
    }

    root.Book = {
      manifest: manifest,
      maps: maps,
      catalog: catalog
    };

    var book = root.Book;
    for (var j = 0; j < SCRIPT_ORDER.length; j++) {
      var name = SCRIPT_ORDER[j];
      var url = scriptUrl(name, fieldBase);
      diagnostics.script = name;
      await loadScript(url, name);
      if (name === 'validation.js') {
        var validation = root.IslandValidation;
        if (!validation || typeof validation.validate !== 'function') {
          throw new Error('validation.js did not define IslandValidation.validate(Book).');
        }
        await validation.validate(book);
        /* Static definitions are immutable once validated and before the
           campaign/runtime scripts register or boot. */
        deepFreeze(book, []);
      }
    }
    diagnostics.script = null;
  }

  var ready = boot();
  root.BookReady = ready;
  ready.then(function () {
    bootSettled = true;
  }, function (err) {
    bootSettled = true;
    showError(err, 'Campaign boot failed.');
  });
})();
