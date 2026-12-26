/* Tower of Tides — Cutscenes
   Classic script. Exposes window.Cutscenes.

   Public API
   ----------
   Cutscenes.ids                 ['bridge', 'warden', 'tidekeeper']
   Cutscenes.duration(id)        seconds
   Cutscenes.draw(ctx, id, t, g) absolute seconds, deterministic 256x240 frame

   The three scenes are compiled from a small declarative timeline DSL. Ops:
   wait, transition, camera, pan, showMap, moveActor, faceActor, pose,
   dialogue, particles, shake, flash, animateTiles, parallel, return.

   Every frame is a pure function of t. The supplied game state g is never
   mutated (map/flag state is cloned before it reaches IslandArt), and g may
   be null for the gallery as long as Book.maps has shrine/island loaded. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var W = 256, H = 240, TS = 16;
  var TAU = Math.PI * 2;

  /* ------------------------------------------------------------------ *
   *  Small deterministic helpers
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function isObj(v) { return !!v && typeof v === 'object'; }
  function num(v, def) {
    if (v !== null && v !== undefined && v !== '') {
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return def;
  }
  function smooth(u) {
    u = clamp(u, 0, 1);
    return u * u * (3 - 2 * u);
  }
  function easeOut(u) {
    u = clamp(u, 0, 1);
    return 1 - Math.pow(1 - u, 3);
  }
  function hash(i, seed) {
    var n = Math.imul((i | 0) + 1, 374761393) ^
      Math.imul((seed | 0) + 7, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function roundTime(v) { return Math.round(v * 1000) / 1000; }

  function copyObj(src) {
    var out = {};
    if (!src || typeof src !== 'object') return out;
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    }
    return out;
  }

  /* Clone only what a map renderer reads, and clone the mutable maps and
     flags so nothing in the caller's game state can be touched. */
  function cloneMapState(mapG, mapId, flagOverrides) {
    var out = {};
    if (mapG && typeof mapG === 'object') {
      for (var k in mapG) {
        if (!Object.prototype.hasOwnProperty.call(mapG, k)) continue;
        if (k === 'flags' || k === 'items' || k === 'won' || k === 'map') continue;
        out[k] = mapG[k];
      }
    }
    out.map = mapId;
    out.flags = copyObj(mapG && mapG.flags);
    out.items = copyObj(mapG && mapG.items);
    out.won = copyObj(mapG && mapG.won);
    if (flagOverrides && typeof flagOverrides === 'object') {
      for (var f in flagOverrides) {
        if (Object.prototype.hasOwnProperty.call(flagOverrides, f)) {
          out.flags[f] = flagOverrides[f];
        }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Declarative timeline DSL + compiler
   * ------------------------------------------------------------------ */
  function nodeDuration(node) {
    if (!node) return 0;
    var type = node.op || node.type;
    if (type === 'parallel') {
      var kids = node.steps || node.children || node.ops || [];
      var longest = 0;
      for (var i = 0; i < kids.length; i++) {
        var at = num(kids[i] && kids[i].at, 0);
        var end = at + nodeDuration(kids[i]);
        if (end > longest) longest = end;
      }
      return longest;
    }
    if (type === 'pose') return num(node.dur, 0);
    if (type === 'wait' || type === 'transition' || type === 'pan' ||
        type === 'moveActor' || type === 'particles' || type === 'shake' ||
        type === 'flash' || type === 'dialogue' || type === 'animateTiles') {
      return num(node.dur, 0);
    }
    return 0;
  }

  function compileTimeline(steps) {
    var ops = [];
    var seq = 0;

    function compileNode(node, start) {
      if (!node) return start;
      var type = node.op || node.type;
      var at = roundTime(start + num(node.at, 0));
      var dur = roundTime(nodeDuration(node));
      if (type === 'parallel') {
        var kids = node.steps || node.children || node.ops || [];
        var end = at;
        for (var i = 0; i < kids.length; i++) {
          var childEnd = compileNode(kids[i], at);
          if (childEnd > end) end = childEnd;
        }
        return roundTime(end);
      }
      var opEnd = roundTime(at + dur);
      ops.push({
        type: type,
        at: at,
        dur: dur,
        end: opEnd,
        node: node,
        seq: seq++
      });
      return opEnd;
    }

    var cursor = 0;
    for (var i = 0; i < steps.length; i++) {
      cursor = compileNode(steps[i], cursor);
    }
    ops.sort(function (a, b) {
      if (a.at !== b.at) return a.at - b.at;
      return a.seq - b.seq;
    });
    return { ops: ops, duration: roundTime(cursor) };
  }

  /* ------------------------------------------------------------------ *
   *  The three cinematic sequences
   * ------------------------------------------------------------------ */
  var BRIDGE = [
    { op: 'showMap', mode: 'map', map: 'shrine', x: 11, y: 4, facing: 'down',
      hideLeader: true, flags: { crossing: false } },
    { op: 'camera', x: 11, y: 4 },
    { op: 'faceActor', actor: 'leader', facing: 'down' },

    /* 0.0–2.7  offering shrine glow / pulse */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 2.7 },
      { op: 'particles', kind: 'glow', x: 128, y: 66, radius: 27, dur: 2.7,
        color: '#ffe08a', freq: 1.5, seed: 11 },
      { op: 'particles', kind: 'gold', x: 128, y: 66, rx: 27, ry: 18,
        count: 24, dur: 2.7, rise: 26, seed: 12 },
      { op: 'dialogue', speaker: '', at: 0.25, dur: 2.0, cps: 24,
        text: 'The shrine stirs.' },
      { op: 'shake', at: 2.15, dur: 0.55, amp: 1.2, freq: 8, seed: 13 },
      { op: 'flash', at: 2.25, dur: 0.45, peak: 0.28, color: '#ffe6a0',
        rise: 0.15, hold: 0.05, fall: 0.25 }
    ]},

    /* 2.7–3.6  dissolve to the broken bridge */
    { op: 'transition', dur: 0.9, kind: 'mosaic', origin: { x: 128, y: 70 },
      to: { mode: 'map', map: 'island', x: 26, y: 28, facing: 'down',
        hideLeader: true, flags: { crossing: false } } },

    /* 3.6–6.8  hold river centered on x26 y28, gold motes gather */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 3.2 },
      { op: 'pan', x: 26, y: 28, dur: 3.2 },
      { op: 'particles', kind: 'gold', x: 128, y: 108, rx: 25, ry: 36,
        count: 22, dur: 3.2, rise: 20, seed: 21 },
      { op: 'particles', kind: 'glow', x: 128, y: 118, radius: 18, dur: 3.2,
        color: '#ffd86a', freq: 1.1, strength: 0.5, seed: 22 }
    ]},

    /* 6.8–9.6  four real stone tiles rise y24–27 (6.8–9.0), dust, shake, flash */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 2.8 },
      { op: 'animateTiles', dur: 2.2, map: 'island', repairedFlags: { crossing: true },
        tiles: [
          { x: 26, y: 24, at: 0.0, dur: 0.7 },
          { x: 26, y: 25, at: 0.5, dur: 0.7 },
          { x: 26, y: 26, at: 1.0, dur: 0.7 },
          { x: 26, y: 27, at: 1.5, dur: 0.7 }
        ] },
      { op: 'particles', kind: 'gold', x: 128, y: 112, rx: 28, ry: 36,
        count: 30, dur: 2.7, rise: 34, seed: 31 },
      { op: 'particles', kind: 'glow', x: 128, y: 118, radius: 22, dur: 2.8,
        color: '#ffe08a', freq: 1.7, strength: 0.75, seed: 32 },
      { op: 'particles', kind: 'dust', x: 128, y: 138, rx: 14, ry: 5,
        count: 16, dur: 2.3, rise: 12, seed: 33 },
      { op: 'shake', at: 0.55, dur: 0.22, amp: 1.4, freq: 18, seed: 34 },
      { op: 'shake', at: 1.05, dur: 0.22, amp: 1.8, freq: 18, seed: 35 },
      { op: 'shake', at: 1.55, dur: 0.22, amp: 2.2, freq: 18, seed: 36 },
      { op: 'shake', at: 1.98, dur: 0.48, amp: 4.2, freq: 15, seed: 37 },
      { op: 'flash', at: 2.0, dur: 0.65, peak: 0.92, color: '#fff6cf',
        rise: 0.10, hold: 0.22, fall: 0.33 }
    ]},

    /* 9.6–11.45  hold the repaired span */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 1.85 },
      { op: 'particles', kind: 'gold', x: 128, y: 112, rx: 26, ry: 38,
        count: 20, dur: 1.85, rise: 22, seed: 41 },
      { op: 'particles', kind: 'glow', x: 128, y: 118, radius: 22, dur: 1.85,
        color: '#ffe08a', freq: 1.2, strength: 0.55, seed: 42 }
    ]},

    /* 11.45–12.4  dissolve back to the shrine, now with its footbridge mended */
    { op: 'transition', dur: 0.95, kind: 'mosaic', origin: { x: 128, y: 70 },
      to: { mode: 'map', map: 'shrine', x: 11, y: 4, facing: 'down',
        hideLeader: true, flags: { crossing: true } } },

    /* 12.4–13.0  return via baseline state, then show the restored shrine */
    { op: 'return' },
    { op: 'showMap', mode: 'map', map: 'shrine', x: 11, y: 4, facing: 'down',
      hideLeader: true, flags: { crossing: true } },
    { op: 'parallel', steps: [
      { op: 'wait', dur: 0.6 },
      { op: 'particles', kind: 'gold', x: 128, y: 66, rx: 24, ry: 16,
        count: 10, dur: 0.6, rise: 16, seed: 51 }
    ]}
  ];

  var WARDEN = [
    { op: 'showMap', mode: 'battle', map: 'f3',
      boss: { id: 'warden', x: 62, y: 132, pose: 'idle', form: 1, hp: 1,
        alpha: 1, reveal: 1 },
      party: true },
    { op: 'faceActor', actor: 'boss', facing: 'right' },

    /* 0.0–1.35  dormant machinery sparks to life in the dark */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 1.35 },
      { op: 'flash', at: 0, dur: 1.15, peak: 0.58, color: '#030914',
        rise: 0, hold: 0.18, fall: 0.97 },
      { op: 'particles', kind: 'sparks', x: 64, y: 88, radius: 20,
        count: 30, dur: 1.35, rise: 14, seed: 101 },
      { op: 'particles', kind: 'glow', x: 64, y: 88, radius: 15, dur: 1.35,
        color: '#ffd35a', freq: 1.9, strength: 0.55, seed: 102 },
      { op: 'particles', kind: 'dust', x: 62, y: 130, rx: 18, ry: 4,
        count: 10, dur: 1.0, rise: 8, seed: 103 },
      { op: 'shake', at: 0.12, dur: 0.32, amp: 1.2, freq: 16, seed: 104 },
      { op: 'shake', at: 0.72, dur: 0.34, amp: 2.2, freq: 18, seed: 105 },
      { op: 'pose', actor: 'boss', pose: 'hit', at: 0.92, dur: 0.24, revert: 'idle' }
    ]},

    /* 1.35–1.85  relays catch, golden overload */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 0.5 },
      { op: 'flash', at: 0, dur: 0.4, peak: 0.72, color: '#ffe9ad',
        rise: 0.08, hold: 0.08, fall: 0.24 },
      { op: 'particles', kind: 'sparks', x: 64, y: 88, radius: 26,
        count: 26, dur: 0.5, rise: 18, seed: 111 },
      { op: 'shake', at: 0, dur: 0.36, amp: 2.4, freq: 16, seed: 112 }
    ]},

    /* 1.85–4.95  three heavy mechanical steps forward, then ready stance */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 3.1 },
      { op: 'moveActor', actor: 'boss', x: 94, y: 132, dur: 1.8,
        steps: 3, moveFrac: 0.58 },
      { op: 'particles', kind: 'sparks', x: 94, y: 88, radius: 18,
        count: 18, dur: 1.8, rise: 16, seed: 121 },
      { op: 'shake', at: 0.34, dur: 0.2, amp: 2.6, freq: 18, seed: 122 },
      { op: 'shake', at: 0.94, dur: 0.2, amp: 3.0, freq: 18, seed: 123 },
      { op: 'shake', at: 1.54, dur: 0.24, amp: 4.2, freq: 16, seed: 124 },
      { op: 'particles', kind: 'dust', at: 0.30, dur: 0.36, x: 76, y: 131,
        rx: 8, ry: 3, count: 8, rise: 8, seed: 125 },
      { op: 'particles', kind: 'dust', at: 0.90, dur: 0.36, x: 86, y: 131,
        rx: 8, ry: 3, count: 8, rise: 8, seed: 126 },
      { op: 'particles', kind: 'dust', at: 1.50, dur: 0.42, x: 96, y: 131,
        rx: 10, ry: 3, count: 10, rise: 9, seed: 127 },
      { op: 'flash', at: 1.58, dur: 0.36, peak: 0.28, color: '#ffe9ad',
        rise: 0.10, hold: 0.04, fall: 0.22 },
      { op: 'pose', actor: 'boss', pose: 'attack', at: 1.62, dur: 0.5,
        revert: 'idle' },
      { op: 'particles', kind: 'glow', at: 1.8, dur: 1.3, x: 96, y: 88,
        radius: 18, color: '#ffd35a', freq: 1.5, strength: 0.6, seed: 128 },
      { op: 'particles', kind: 'sparks', at: 1.8, dur: 1.3, x: 96, y: 86,
        radius: 20, count: 14, rise: 12, seed: 129 },
      { op: 'shake', at: 1.56, dur: 0.32, amp: 1.5, freq: 12, seed: 130 }
    ]},
    { op: 'wait', dur: 0.05 }
  ];

  var TIDEKEEPER = [
    { op: 'showMap', mode: 'battle', map: 'f5',
      boss: { id: 'tidekeeper', x: 72, y: 132, pose: 'idle', form: 1, hp: 1,
        alpha: 0, reveal: 0 },
      party: true },

    /* 0.0–1.6  water gathers from all sides toward the tide core */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 1.6 },
      { op: 'flash', at: 0, dur: 1.2, peak: 0.46, color: '#041226',
        rise: 0, hold: 0.12, fall: 1.08 },
      { op: 'particles', kind: 'water', mode: 'gather', x: 74, y: 88,
        radius: 118, count: 68, dur: 1.6, seed: 201 },
      { op: 'particles', kind: 'water', mode: 'ripples', x: 72, y: 131,
        radius: 34, count: 3, dur: 1.6, seed: 202 },
      { op: 'particles', kind: 'water', mode: 'motes', x: 72, y: 104,
        radius: 56, count: 28, dur: 1.6, seed: 203 },
      { op: 'shake', at: 0.2, dur: 1.4, amp: 1.1, freq: 7, seed: 204 }
    ]},

    /* 1.6–2.55  column of water and bottom-up materialization */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 0.95 },
      { op: 'pose', actor: 'boss', pose: 'idle', at: 0, dur: 0.95,
        fromAlpha: 0, toAlpha: 1, fromReveal: 0, toReveal: 1 },
      { op: 'particles', kind: 'water', mode: 'column', x: 74, y: 88,
        radius: 30, height: 88, count: 46, dur: 0.95, seed: 211 },
      { op: 'particles', kind: 'water', mode: 'gather', x: 74, y: 88,
        radius: 86, count: 40, dur: 0.95, seed: 212 },
      { op: 'particles', kind: 'water', mode: 'ripples', x: 72, y: 131,
        radius: 40, count: 4, dur: 0.95, seed: 213 },
      { op: 'shake', at: 0, dur: 0.95, amp: 2.6, freq: 14, seed: 214 },
      { op: 'flash', at: 0.55, dur: 0.40, peak: 0.82, color: '#c8f8ff',
        rise: 0.08, hold: 0.10, fall: 0.22 }
    ]},

    /* 2.55–4.95  tide form holds, drips and ripples settle */
    { op: 'parallel', steps: [
      { op: 'wait', dur: 2.4 },
      { op: 'particles', kind: 'water', mode: 'drips', x: 72, y: 132,
        radius: 38, count: 34, dur: 2.4, seed: 221 },
      { op: 'particles', kind: 'water', mode: 'ripples', x: 72, y: 132,
        radius: 34, count: 4, dur: 2.4, seed: 222 },
      { op: 'particles', kind: 'water', mode: 'motes', x: 74, y: 98,
        radius: 42, count: 22, dur: 2.4, seed: 223 },
      { op: 'shake', at: 0, dur: 0.25, amp: 1.6, freq: 16, seed: 224 },
      { op: 'pose', actor: 'boss', pose: 'attack', at: 0.55, dur: 0.42,
        revert: 'idle' }
    ]},
    { op: 'wait', dur: 0.05 }
  ];

  var TIMELINES = {
    bridge: compileTimeline(BRIDGE),
    warden: compileTimeline(WARDEN),
    tidekeeper: compileTimeline(TIDEKEEPER)
  };

  var IDS = ['bridge', 'warden', 'tidekeeper'];

  /* ------------------------------------------------------------------ *
   *  State evaluation
   * ------------------------------------------------------------------ */
  function emptyState() {
    return {
      mode: 'map', map: '', mapG: null, x: 1, y: 1, viewX: 1, viewY: 1,
      facing: 'down', step: 0, hideLeader: true,
      battleMap: '', boss: null, party: false
    };
  }

  function applyScene(state, spec, baseG) {
    if (!spec || typeof spec !== 'object') return state;
    var mode = spec.mode === 'battle' ? 'battle' : 'map';
    state.mode = mode;
    if (mode === 'battle') {
      state.map = '';
      state.mapG = null;
      state.x = 0; state.y = 0; state.viewX = 0; state.viewY = 0;
      state.facing = 'down'; state.step = 0; state.hideLeader = true;
      state.battleMap = spec.map || 'f5';
      state.party = spec.party !== false;
      if (spec.boss && typeof spec.boss === 'object') {
        var b = copyObj(spec.boss);
        b.id = b.id || 'warden';
        b.x = num(b.x, 72);
        b.y = num(b.y, 132);
        b.pose = b.pose || 'idle';
        b.form = num(b.form, 1);
        b.hp = num(b.hp, 1);
        b.alpha = num(b.alpha, 1);
        b.reveal = num(b.reveal, 1);
        b.facing = b.facing || 'right';
        state.boss = b;
      } else {
        state.boss = null;
      }
    } else {
      state.map = spec.map || 'shrine';
      state.mapG = cloneMapState(baseG, state.map, spec.flags || {});
      state.x = num(spec.x, 1);
      state.y = num(spec.y, 1);
      var cam = isObj(spec.camera) ? spec.camera : null;
      state.viewX = cam ? num(cam.x, state.x) : state.x;
      state.viewY = cam ? num(cam.y, state.y) : state.y;
      state.facing = spec.facing || 'down';
      state.step = num(spec.step, 0);
      state.hideLeader = spec.hideLeader !== false;
      state.battleMap = '';
      state.boss = null;
      state.party = false;
    }
    return state;
  }

  function cloneState(state) {
    var out = {
      mode: state.mode,
      map: state.map,
      mapG: null,
      x: state.x,
      y: state.y,
      viewX: state.viewX,
      viewY: state.viewY,
      facing: state.facing,
      step: state.step,
      hideLeader: state.hideLeader,
      battleMap: state.battleMap,
      boss: state.boss ? copyObj(state.boss) : null,
      party: state.party
    };
    if (state.mapG) out.mapG = cloneMapState(state.mapG, state.map, null);
    return out;
  }

  function stepEase(u, steps, moveFrac) {
    u = clamp(u, 0, 1);
    if (u >= 1) return 1;
    var n = Math.max(1, Math.floor(steps));
    var span = 1 / n;
    var k = Math.min(n - 1, Math.floor(u / span));
    var f = clamp((u - k * span) / span, 0, 1);
    var m = clamp(moveFrac, 0.05, 1);
    var e = f < m ? smooth(f / m) : 1;
    return (k + e) / n;
  }

  function moveEase(u, node) {
    u = clamp(u, 0, 1);
    if (node.steps && node.steps > 1) {
      return stepEase(u, node.steps, num(node.moveFrac, 0.6));
    }
    if (node.ease === 'linear') return u;
    if (node.ease === 'in') return u * u;
    if (node.ease === 'out') return easeOut(u);
    return smooth(u);
  }

  function evaluate(tl, t, baseG) {
    var state = emptyState();
    var initial = null;
    var transition = null;
    var overlays = {
      particles: [], shakes: [], flashes: [], dialogues: [], tiles: []
    };
    var ops = tl.ops;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.at > t + 1e-9) break;
      var node = op.node;
      var type = op.type;

      if (type === 'showMap') {
        applyScene(state, node, baseG);
        if (!initial) initial = cloneState(state);
      } else if (type === 'camera') {
        if (node.x != null) state.viewX = num(node.x, state.viewX);
        if (node.y != null) state.viewY = num(node.y, state.viewY);
      } else if (type === 'pan') {
        var sx = state.viewX, sy = state.viewY;
        var tx = node.x != null ? num(node.x, sx) : sx;
        var ty = node.y != null ? num(node.y, sy) : sy;
        if (t >= op.end - 1e-9) {
          state.viewX = tx; state.viewY = ty;
        } else {
          var pu = smooth(clamp((t - op.at) / Math.max(0.0001, op.dur), 0, 1));
          state.viewX = lerp(sx, tx, pu);
          state.viewY = lerp(sy, ty, pu);
        }
      } else if (type === 'transition') {
        if (t < op.end - 1e-9) {
          var fromS = cloneState(state);
          var toS = cloneState(state);
          applyScene(toS, node.to, baseG);
          transition = {
            fromState: fromS,
            toState: toS,
            op: node,
            kind: node.kind || 'mosaic',
            origin: node.origin,
            p: clamp((t - op.at) / Math.max(0.0001, op.dur), 0, 1)
          };
        } else {
          applyScene(state, node.to, baseG);
        }
      } else if (type === 'return') {
        if (initial) state = cloneState(initial);
      } else if (type === 'moveActor') {
        var actor = node.actor || 'boss';
        if (actor === 'boss' && state.boss) {
          var bx = state.boss.x, by = state.boss.y;
          var mx = node.x != null ? num(node.x, bx) : (node.dx != null ? bx + num(node.dx, 0) : bx);
          var my = node.y != null ? num(node.y, by) : (node.dy != null ? by + num(node.dy, 0) : by);
          if (t >= op.end - 1e-9) {
            state.boss.x = mx; state.boss.y = my;
          } else {
            var mu = moveEase((t - op.at) / Math.max(0.0001, op.dur), node);
            state.boss.x = lerp(bx, mx, mu);
            state.boss.y = lerp(by, my, mu);
          }
        } else if (actor !== 'boss') {
          var ax = state.x, ay = state.y;
          var lx = node.x != null ? num(node.x, ax) : (node.dx != null ? ax + num(node.dx, 0) : ax);
          var ly = node.y != null ? num(node.y, ay) : (node.dy != null ? ay + num(node.dy, 0) : ay);
          var lu = t >= op.end - 1e-9 ? 1
            : moveEase((t - op.at) / Math.max(0.0001, op.dur), node);
          state.x = lerp(ax, lx, lu);
          state.y = lerp(ay, ly, lu);
        }
      } else if (type === 'faceActor') {
        var fa = node.actor || 'leader';
        if (fa === 'boss' && state.boss) state.boss.facing = node.facing || 'right';
        else state.facing = node.facing || 'down';
      } else if (type === 'pose') {
        if (state.boss) {
          var boss = state.boss;
          var poseName = node.pose || boss.pose;
          if (t >= op.end - 1e-9) {
            boss.pose = poseName;
            if (node.alpha != null) boss.alpha = num(node.alpha, boss.alpha);
            if (node.reveal != null) boss.reveal = num(node.reveal, boss.reveal);
            if (node.toAlpha != null) boss.alpha = num(node.toAlpha, boss.alpha);
            if (node.toReveal != null) boss.reveal = num(node.toReveal, boss.reveal);
            if (op.dur > 0 && node.revert) boss.pose = node.revert;
          } else {
            boss.pose = poseName;
            var q = clamp((t - op.at) / Math.max(0.0001, op.dur), 0, 1);
            if (node.fromAlpha != null && node.toAlpha != null) {
              boss.alpha = lerp(num(node.fromAlpha, 0), num(node.toAlpha, 1), q);
            } else if (node.alpha != null) {
              boss.alpha = num(node.alpha, boss.alpha);
            }
            if (node.fromReveal != null && node.toReveal != null) {
              boss.reveal = lerp(num(node.fromReveal, 0), num(node.toReveal, 1), q);
            } else if (node.reveal != null) {
              boss.reveal = num(node.reveal, boss.reveal);
            }
          }
        }
      } else if (type === 'particles') {
        if (t <= op.end + 1e-9) overlays.particles.push(op);
      } else if (type === 'shake') {
        if (t <= op.end + 1e-9) overlays.shakes.push(op);
      } else if (type === 'flash') {
        if (t <= op.end + 1e-9) overlays.flashes.push(op);
      } else if (type === 'dialogue') {
        if (t <= op.end + 1e-9) overlays.dialogues.push(op);
      } else if (type === 'animateTiles') {
        if (t >= op.at - 1e-9) overlays.tiles.push(op);
      }
    }
    return { state: state, transition: transition, overlays: overlays };
  }

  /* ------------------------------------------------------------------ *
   *  Offscreen scratch buffers
   * ------------------------------------------------------------------ */
  var scratch = null;
  var scratchTried = false;

  function makeCanvas(w, h) {
    try {
      if (typeof document !== 'undefined' && document &&
          typeof document.createElement === 'function') {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function getScratch() {
    if (scratchTried) return scratch;
    scratchTried = true;
    var frame = makeCanvas(W, H);
    var from = makeCanvas(W, H);
    var to = makeCanvas(W, H);
    var repair = makeCanvas(W, H);
    if (!frame || !from || !to || !repair) {
      scratch = null;
      return null;
    }
    var fc = frame.getContext('2d');
    var ac = from.getContext('2d');
    var bc = to.getContext('2d');
    var rc = repair.getContext('2d');
    if (!fc || !ac || !bc || !rc) {
      scratch = null;
      return null;
    }
    scratch = {
      frame: frame, frameCtx: fc,
      from: from, fromCtx: ac,
      to: to, toCtx: bc,
      repair: repair, repairCtx: rc
    };
    return scratch;
  }

  function resetCanvas(c, bg) {
    if (!c) return;
    try { if (typeof c.setTransform === 'function') c.setTransform(1, 0, 0, 1, 0, 0); } catch (e) { /* ignore */ }
    try { c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; } catch (e2) { /* ignore */ }
    try { c.imageSmoothingEnabled = false; } catch (e3) { /* ignore */ }
    if (c.fillStyle !== undefined) c.fillStyle = bg || '#0a1428';
    if (typeof c.fillRect === 'function') c.fillRect(0, 0, W, H);
  }

  /* ------------------------------------------------------------------ *
   *  Low-level pixel helpers
   * ------------------------------------------------------------------ */
  function rect(c, x, y, w, h, color) {
    if (!c || !(w > 0) || !(h > 0)) return;
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function px(c, x, y, color) {
    rect(c, x, y, 1, 1, color);
  }
  function ellipseFill(c, cx, cy, rx, ry, color) {
    rx = Math.round(rx); ry = Math.round(ry);
    if (rx < 0 || ry < 0) return;
    cx = Math.round(cx); cy = Math.round(cy);
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (ry === 0 ? 0 : (dy * dy) / (ry * ry));
      var hw = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      rect(c, cx - hw, cy + dy, hw * 2 + 1, 1, color);
    }
  }
  function ellipseRing(c, cx, cy, rx, ry, color, thick) {
    rx = Math.max(1, Math.round(rx));
    ry = Math.max(1, Math.round(ry));
    cx = Math.round(cx); cy = Math.round(cy);
    thick = Math.max(1, Math.round(thick || 1));
    var prev = -1;
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (dy * dy) / (ry * ry);
      var hw = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      if (hw === prev) continue;
      prev = hw;
      rect(c, cx - hw, cy + dy, thick, 1, color);
      rect(c, cx + hw - thick + 1, cy + dy, thick, 1, color);
    }
    /* top / bottom spans keep the ring readable at pixel scale */
    rect(c, cx - Math.floor(rx * 0.55), cy - ry, Math.floor(rx * 1.1) + 1, thick, color);
    rect(c, cx - Math.floor(rx * 0.55), cy + ry - thick + 1, Math.floor(rx * 1.1) + 1, thick, color);
  }

  /* ------------------------------------------------------------------ *
   *  Map rendering (IslandArt + repaired tile extraction)
   * ------------------------------------------------------------------ */
  function mapDefFor(mapId) {
    var book = root.Book;
    if (!book || !book.maps || !mapId) return null;
    return book.maps[mapId] || null;
  }

  function mapDims(mapDef) {
    var rows = (mapDef && Array.isArray(mapDef.rows)) ? mapDef.rows : [];
    var w = 0;
    for (var i = 0; i < rows.length; i++) {
      var len = String(rows[i] == null ? '' : rows[i]).length;
      if (len > w) w = len;
    }
    return { w: w, h: rows.length };
  }

  /* Mirrors IslandArt's viewport centering so extracted tiles land exactly
     on the rendered map. */
  function tileScreenPos(mapDef, viewX, viewY, tx, ty) {
    var dims = mapDims(mapDef);
    var worldW = dims.w * TS, worldH = dims.h * TS;
    var footX = (viewX + 0.5) * TS;
    var footY = (viewY + 0.5) * TS;
    var offX, offY;
    if (worldW <= W) offX = Math.floor((W - worldW) / 2);
    else offX = -clamp(Math.round(footX - W / 2), 0, worldW - W);
    if (worldH <= H) offY = Math.floor((H - worldH) / 2);
    else if ((mapDef && mapDef.profile) === 'overworld') {
      offY = -clamp(Math.round(footY - 160), 0, worldH - H);
    } else {
      offY = -clamp(Math.round(footY - H / 2), 0, worldH - H);
    }
    return { x: offX + tx * TS, y: offY + ty * TS };
  }

  function paintFallbackMap(c) {
    rect(c, 0, 0, W, H, '#10233c');
    rect(c, 0, 64, W, 96, '#16324d');
    rect(c, 0, 160, W, 80, '#0c1b2e');
  }

  function drawIsland(c, state, mapG, t, hideLeader) {
    var IA = root.IslandArt;
    if (IA && typeof IA.draw === 'function') {
      try {
        IA.draw(c, mapG, state.viewX, state.viewY, state.facing, state.step, t,
          { hideLeader: !!hideLeader });
        return true;
      } catch (err) { /* fall through */ }
    }
    paintFallbackMap(c);
    return false;
  }

  function renderRepairTiles(c, state, op, t, buf) {
    var local = t - op.at;
    if (local < 0) return;
    var mapDef = mapDefFor(state.map);
    if (!mapDef || !buf || !buf.repairCtx || !buf.repair) return;

    var node = op.node || {};
    var repairedG = cloneMapState(state.mapG, state.map,
      node.repairedFlags || { crossing: true });
    resetCanvas(buf.repairCtx, '#0c2438');
    drawIsland(buf.repairCtx, state, repairedG, t, true);

    var tiles = Array.isArray(node.tiles) ? node.tiles : [];
    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i];
      if (!tile) continue;
      var start = num(tile.at, 0);
      var dur = Math.max(0.001, num(tile.dur, 0.7));
      var u = clamp((local - start) / dur, 0, 1);
      if (u <= 0) continue;
      var pos = tileScreenPos(mapDef, state.viewX, state.viewY,
        num(tile.x, 0), num(tile.y, 0));
      var tx = pos.x, ty = pos.y;
      var e = easeOut(u);
      var offset = Math.round((1 - e) * TS);

      var saved = false;
      if (c.save) { try { c.save(); saved = true; } catch (e1) { saved = false; } }
      try { c.imageSmoothingEnabled = false; } catch (e2) { /* ignore */ }
      if (c.beginPath && c.rect && c.clip) {
        c.beginPath();
        c.rect(tx, ty, TS, TS);
        c.clip();
      }
      try {
        c.drawImage(buf.repair, tx, ty, TS, TS, tx, ty + offset, TS, TS);
      } catch (e3) { /* ignore */ }
      if (saved && c.restore) { try { c.restore(); } catch (e4) { /* ignore */ } }

      /* bright leading edge while the stone is still rising */
      if (u < 1) {
        var edgeY = ty + Math.max(0, offset);
        if (edgeY < ty + TS) {
          var prevAlpha = c.globalAlpha;
          try { c.globalAlpha = clamp(1 - u, 0, 1) * 0.9; } catch (e5) { /* ignore */ }
          rect(c, tx, edgeY, TS, 1, '#fff6cf');
          rect(c, tx, edgeY - 1, TS, 1, '#ffe08a');
          try { c.globalAlpha = prevAlpha; } catch (e6) { /* ignore */ }
        }
      }
    }
  }

  function renderMapFrame(c, state, t, ev, buf) {
    drawIsland(c, state, state.mapG, t, state.hideLeader);
    if (ev && ev.overlays && ev.overlays.tiles) {
      var tiles = ev.overlays.tiles;
      for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].node.map === state.map) {
          renderRepairTiles(c, state, tiles[i], t, buf);
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Battle-scene rendering (BattleScene + PartyFX + SpriteRig)
   * ------------------------------------------------------------------ */
  function drawFallbackBoss(c, boss, t) {
    var w = boss.id === 'tidekeeper' ? 96 : 88;
    var h = boss.id === 'tidekeeper' ? 96 : 80;
    var x = Math.round(boss.x), y = Math.round(boss.y);
    var body = boss.id === 'tidekeeper' ? '#2f7f9f' : '#7f8fa8';
    rect(c, x - w / 2, y - h, w, h, '#101828');
    rect(c, x - w / 2 + 5, y - h + 5, w - 10, h - 8, body);
    rect(c, x - 9, y - h + 22, 5, 5, '#ffe36e');
    rect(c, x + 4, y - h + 22, 5, 5, '#ffe36e');
    rect(c, x - w / 2 + 12, y - 14, w - 24, 6, '#0c1830');
  }

  function drawBoss(c, boss, t) {
    if (!boss) return;
    var alpha = clamp(num(boss.alpha, 1), 0, 1);
    var reveal = clamp(num(boss.reveal, 1), 0, 1);
    if (alpha <= 0 || reveal <= 0) return;
    var bx = Math.round(num(boss.x, 72));
    var by = Math.round(num(boss.y, 132));
    var pose = boss.pose || 'idle';
    var hp = clamp(num(boss.hp, 1), 0, 1);
    var form = clamp(Math.floor(num(boss.form, 1)), 1, 3);
    var SR = root.SpriteRig;
    if (!SR || typeof SR.draw !== 'function') {
      drawFallbackBoss(c, boss, t);
      return;
    }
    if (alpha >= 1 && reveal >= 1) {
      try {
        SR.draw(c, boss.id, bx, by, pose, t, hp, form, null, null);
        return;
      } catch (e1) { /* fall through to fallback */ }
    }
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e2) { saved = false; } }
    try { c.globalAlpha = alpha; } catch (e3) { /* ignore */ }
    if (reveal < 1 && c.beginPath && c.rect && c.clip) {
      var size = (typeof SR.size === 'function') ? SR.size(boss.id) : null;
      var bw = (size && size.width ? size.width : 100) + 28;
      var bh = (size && size.height ? size.height : 100) + 20;
      c.beginPath();
      c.rect(Math.round(bx - bw / 2), Math.round(by - bh * reveal),
        Math.round(bw), Math.round(bh * reveal) + 6);
      c.clip();
    }
    var drew = false;
    try {
      SR.draw(c, boss.id, bx, by, pose, t, hp, form, null, null);
      drew = true;
    } catch (e4) { drew = false; }
    if (saved && c.restore) { try { c.restore(); } catch (e5) { /* ignore */ } }
    if (!drew) drawFallbackBoss(c, boss, t);
  }

  var PARTY_IDS = ['aldric', 'mira', 'orin', 'rowan'];
  var PARTY_X = [150, 176, 202, 228];
  var PARTY_COLORS = ['#6f93c8', '#d9b25c', '#9a7ad0', '#5fa874'];
  var PARTY_FALLBACK_H = [24, 21, 23, 21];

  function drawParty(c, t) {
    var FX = root.PartyFX;
    if (FX && typeof FX.draw === 'function') {
      var ok = true;
      for (var i = 0; i < PARTY_IDS.length; i++) {
        try {
          FX.draw(c, PARTY_IDS[i], PARTY_X[i], 132, 'idle', t);
        } catch (e) { ok = false; break; }
      }
      if (ok) return;
    }
    /* graceful fallback if PartyFX has not loaded yet */
    for (var j = 0; j < PARTY_IDS.length; j++) {
      var x = PARTY_X[j], y = 132, h = PARTY_FALLBACK_H[j];
      var bob = Math.round(Math.sin(t * 2.4 + j * 1.3) * 0.6);
      rect(c, x - 6, y - h + bob, 12, h, '#101828');
      rect(c, x - 4, y - h + 2 + bob, 8, h - 5, PARTY_COLORS[j]);
      rect(c, x - 3, y - h - 4 + bob, 6, 6, '#f6cc9e');
      rect(c, x - 4, y - h - 5 + bob, 8, 2, '#3a2618');
    }
  }

  function renderBattleFrame(c, state, t) {
    var BS = root.BattleScene;
    if (BS && typeof BS.draw === 'function') {
      try { BS.draw(c, state.battleMap || 'f5', t); }
      catch (e) { rect(c, 0, 0, W, H, '#0c1830'); }
    } else {
      rect(c, 0, 0, W, H, '#0c1830');
      rect(c, 0, 0, W, 144, '#152747');
    }
    if (state.party) drawParty(c, t);
    if (state.boss) drawBoss(c, state.boss, t);
  }

  function renderStateFrame(c, state, t, ev, buf) {
    if (state.mode === 'battle') renderBattleFrame(c, state, t);
    else renderMapFrame(c, state, t, ev, buf);
  }

  function renderTransition(c, ev, t, buf) {
    var tr = ev.transition;
    if (!tr) return;
    if (buf && buf.fromCtx && buf.toCtx && buf.from && buf.to) {
      resetCanvas(buf.fromCtx, '#0a1428');
      renderStateFrame(buf.fromCtx, tr.fromState, t, ev, buf);
      resetCanvas(buf.toCtx, '#0a1428');
      renderStateFrame(buf.toCtx, tr.toState, t, ev, buf);
      var SFX = root.SceneFX;
      if (SFX && typeof SFX.draw === 'function') {
        try {
          SFX.draw(c, buf.from, buf.to, tr.kind || 'mosaic', tr.p, tr.origin);
          return;
        } catch (err) { /* fall through to deterministic neighbour */ }
      }
      /* fallback: draw the nearer scene without any mutation */
      try {
        if (typeof c.drawImage === 'function') {
          c.drawImage(tr.p < 0.5 ? buf.from : buf.to, 0, 0);
        }
      } catch (e2) { /* ignore */ }
      return;
    }
    renderStateFrame(c, tr.p < 0.5 ? tr.fromState : tr.toState, t, ev, buf);
  }

  /* ------------------------------------------------------------------ *
   *  Particle emitters
   * ------------------------------------------------------------------ */
  function emitterEnvelope(local, dur) {
    var a = Math.min(1, local / 0.12);
    var b = Math.min(1, Math.max(0, dur - local) / 0.18);
    return clamp(a * b, 0, 1);
  }

  function drawGlow(c, op, local, env, seed) {
    var cx = num(op.x, 128), cy = num(op.y, 120);
    var base = num(op.radius, 22);
    var freq = num(op.freq, 1.4);
    var strength = num(op.strength, 1);
    var col = op.color || '#ffe08a';
    var pulse = 0.5 + 0.5 * Math.sin(local * TAU * freq - Math.PI / 2);
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e) { saved = false; } }

    for (var k = 0; k < 3; k++) {
      var rr = base * (0.5 + 0.27 * k + 0.18 * pulse);
      var a = env * strength * (0.16 - k * 0.035 + 0.10 * pulse);
      try { c.globalAlpha = clamp(a, 0, 1); } catch (e2) { /* ignore */ }
      ellipseFill(c, cx, cy, rr, rr * 0.8, k === 2 ? '#fff3b8' : col);
    }
    try { c.globalAlpha = clamp(env * strength * (0.35 + 0.35 * pulse), 0, 1); } catch (e3) { /* ignore */ }
    ellipseRing(c, cx, cy, base * (0.85 + 0.18 * pulse), base * 0.68, col, 2);
    try { c.globalAlpha = clamp(env * strength * (0.5 + 0.3 * pulse), 0, 1); } catch (e4) { /* ignore */ }
    ellipseRing(c, cx, cy, base * 0.45, base * 0.38, '#fff8d0', 1);

    var rays = 8;
    for (var i = 0; i < rays; i++) {
      var ang = (i / rays) * TAU + local * 0.25;
      var r0 = base * (0.95 + 0.15 * pulse);
      var r1 = r0 + 4 + 5 * ((i % 2) ? pulse : 1 - pulse);
      try { c.globalAlpha = clamp(env * strength * 0.5 * (0.5 + 0.5 * pulse), 0, 1); } catch (e5) { /* ignore */ }
      for (var s = 0; s < 4; s++) {
        var r = r0 + (r1 - r0) * s / 3;
        px(c, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.82,
          s < 2 ? col : '#fff8d0');
      }
    }
    /* a handful of upward sparkles inside the halo */
    for (var j = 0; j < 6; j++) {
      var h1 = hash(j, seed + 3), h2 = hash(j, seed + 19), h3 = hash(j, seed + 41);
      var u = (local * (0.5 + 0.4 * h3) + h1) % 1;
      var sx = cx + (h2 * 2 - 1) * base * 0.8;
      var sy = cy + base * 0.55 - u * base * 1.25;
      try { c.globalAlpha = clamp(env * strength * Math.sin(Math.PI * u) * 0.9, 0, 1); } catch (e6) { /* ignore */ }
      px(c, sx, sy, j % 2 ? '#fffbe0' : col);
    }
    if (saved && c.restore) { try { c.restore(); } catch (e7) { /* ignore */ } }
  }

  function drawGold(c, op, local, env, seed) {
    var cnt = Math.max(1, num(op.count, 18));
    var x = num(op.x, 128), y = num(op.y, 120);
    var rx = num(op.rx, 24), ry = num(op.ry, 16);
    var rise = num(op.rise, 24);
    var speed = num(op.speed, 1);
    var palette = ['#fff8d0', '#ffe06a', '#ffd35a', '#fffbe0'];
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e) { saved = false; } }
    for (var i = 0; i < cnt; i++) {
      var h1 = hash(i, seed), h2 = hash(i, seed + 17);
      var h3 = hash(i, seed + 31), h4 = hash(i, seed + 53);
      var u = (local * ((0.35 + 0.65 * h3) * speed) / 1.4 + h1) % 1;
      if (u < 0) u += 1;
      var fade = Math.sin(Math.PI * u);
      var px0 = x + (h2 * 2 - 1) * rx +
        Math.sin(local * (1.5 + h4 * 1.8) + i * 2.1) * 4 * (0.4 + u);
      var py0 = y + (h4 * 2 - 1) * ry - u * rise;
      var twinkle = 0.5 + 0.5 * Math.sin(local * (5 + h3 * 6) + i * 1.7);
      try { c.globalAlpha = clamp(env * fade * (0.45 + 0.55 * twinkle), 0, 1); } catch (e2) { /* ignore */ }
      var col = palette[i % palette.length];
      var big = h3 > 0.78 && twinkle > 0.5;
      rect(c, px0, py0, big ? 2 : 1, big ? 2 : 1, col);
      if (big && twinkle > 0.65) {
        px(c, px0 + Math.round(Math.cos(local * 3 + i) * 3), py0 - 1, '#fffbe0');
      }
    }
    if (saved && c.restore) { try { c.restore(); } catch (e3) { /* ignore */ } }
  }

  function drawSparks(c, op, local, env, seed) {
    var cnt = Math.max(1, num(op.count, 20));
    var x = num(op.x, 64), y = num(op.y, 96);
    var radius = num(op.radius, 18), rise = num(op.rise, 14);
    var palette = ['#fff8d0', '#ffd35a', '#8fe8ff', '#ffffff'];
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e) { saved = false; } }
    for (var i = 0; i < cnt; i++) {
      var h1 = hash(i, seed), h2 = hash(i, seed + 13);
      var h3 = hash(i, seed + 29), h4 = hash(i, seed + 47);
      var cycle = 0.26 + 0.38 * h3;
      var u = ((local / cycle) + h1) % 1;
      if (u < 0) u += 1;
      var ang = h2 * TAU;
      var r0 = radius * (0.25 + 0.4 * h4);
      var dist = rise * (0.5 + h3) * u;
      var sx = x + Math.cos(ang) * (r0 + dist) + (h4 * 2 - 1) * 6;
      var sy = y + Math.sin(ang) * (r0 * 0.6 + dist * 0.5) -
        rise * u * 0.6 + 16 * u * u;
      var col = palette[i % palette.length];
      var a = env * (1 - u) * (0.6 + 0.4 * Math.sin(local * 20 + i));
      try { c.globalAlpha = clamp(a, 0, 1); } catch (e2) { /* ignore */ }
      if (h3 > 0.7) {
        px(c, sx, sy, col);
        px(c, sx + 1, sy, col);
        if (u < 0.6) { px(c, sx, sy - 1, '#fff8d0'); px(c, sx + 1, sy + 1, col); }
      } else {
        px(c, sx, sy, col);
      }
    }
    if (saved && c.restore) { try { c.restore(); } catch (e3) { /* ignore */ } }
  }

  function drawDust(c, op, local, env, seed) {
    var cnt = Math.max(1, num(op.count, 12));
    var x = num(op.x, 128), y = num(op.y, 176);
    var rx = num(op.rx, 12), ry = num(op.ry, 4);
    var rise = num(op.rise, 10);
    var cols = ['#c9b48a', '#9d8f77', '#e6d5aa', '#7c7568'];
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e) { saved = false; } }
    for (var i = 0; i < cnt; i++) {
      var h1 = hash(i, seed), h2 = hash(i, seed + 11);
      var h3 = hash(i, seed + 23), h4 = hash(i, seed + 37);
      var u = (local * (0.8 + 0.7 * h3) / 1.05 + h1) % 1;
      if (u < 0) u += 1;
      var dx = (h2 * 2 - 1) * rx * (0.3 + u * 1.1);
      var dy = (h4 * 2 - 1) * ry - u * rise + 2 * Math.sin(u * Math.PI);
      try { c.globalAlpha = clamp(env * (1 - u) * 0.7, 0, 1); } catch (e2) { /* ignore */ }
      var s = h3 > 0.6 ? 2 : 1;
      rect(c, x + dx, y + dy, s + 1, s, cols[i % cols.length]);
    }
    if (saved && c.restore) { try { c.restore(); } catch (e3) { /* ignore */ } }
  }

  function drawWater(c, op, local, env, seed) {
    var mode = op.mode || 'gather';
    var cnt = Math.max(1, num(op.count, 30));
    var x = num(op.x, 72), y = num(op.y, 100);
    var saved = false;
    if (c.save) { try { c.save(); saved = true; } catch (e) { saved = false; } }
    var i, h1, h2, h3, h4, u, a, sx, sy;

    if (mode === 'gather') {
      var radius = num(op.radius, 100);
      for (i = 0; i < cnt; i++) {
        h1 = hash(i, seed); h2 = hash(i, seed + 12);
        h3 = hash(i, seed + 27); h4 = hash(i, seed + 43);
        var cycle = 0.55 + 0.7 * h3;
        u = ((local / cycle) + h1) % 1;
        if (u < 0) u += 1;
        var e = smooth(u);
        var ang0 = h2 * TAU;
        var r0 = radius * (0.42 + 0.58 * h4);
        var rr = r0 * (1 - e);
        var ang = ang0 + e * 2.8 + Math.sin(local * 2.2 + i) * 0.25;
        sx = x + Math.cos(ang) * rr;
        sy = y + Math.sin(ang) * rr * 0.58;
        a = env * Math.sin(Math.PI * u) * 0.9;
        try { c.globalAlpha = clamp(a, 0, 1); } catch (e1) { /* ignore */ }
        var col = i % 4 === 0 ? '#ffffff' : (i % 3 === 0 ? '#8fe8ff' : '#4fc4ec');
        if (h3 > 0.62) {
          rect(c, sx, sy, 2, 2, col);
          px(c, sx - 1, sy + 1, '#bfeaff');
        } else {
          rect(c, sx, sy, 2, 1, col);
        }
      }
    } else if (mode === 'column') {
      var colR = num(op.radius, 30), height = num(op.height, 88);
      var baseY = num(op.baseY, y + 44);
      var topY = baseY - height;
      for (i = 0; i < cnt; i++) {
        h1 = hash(i, seed); h2 = hash(i, seed + 14);
        h3 = hash(i, seed + 29); h4 = hash(i, seed + 53);
        u = (local * (0.8 + 0.55 * h3) + h1) % 1;
        if (u < 0) u += 1;
        var angc = h2 * TAU + local * (2.0 + h4) + u * 2.4;
        var radc = colR * (0.6 + 0.4 * h4) * (1 - 0.22 * u);
        sx = x + Math.cos(angc) * radc;
        sy = baseY + (topY - baseY) * u + Math.sin(local * 8 + i) * 2;
        a = env * Math.sin(Math.PI * u) * 0.9;
        try { c.globalAlpha = clamp(a, 0, 1); } catch (e2) { /* ignore */ }
        var colc = i % 5 === 0 ? '#ffffff' : (i % 2 ? '#8fe8ff' : '#4fc4ec');
        rect(c, sx, sy, 1, 3, colc);
        if (h3 > 0.66) { px(c, sx + 1, sy, '#d9fbff'); px(c, sx - 1, sy + 2, '#62c9ea'); }
        if (h4 > 0.84) px(c, sx, sy - 2, '#ffffff');
      }
    } else if (mode === 'motes') {
      var mr = num(op.radius, 44);
      for (i = 0; i < cnt; i++) {
        h1 = hash(i, seed); h2 = hash(i, seed + 15);
        h3 = hash(i, seed + 31); h4 = hash(i, seed + 59);
        u = (local * (0.5 + 0.5 * h3) / 1.5 + h1) % 1;
        if (u < 0) u += 1;
        var angm = h2 * TAU + local * (0.8 + h4 * 1.2);
        var rm = mr * (0.3 + 0.7 * h3) * (1 - 0.15 * u);
        sx = x + Math.cos(angm) * rm;
        sy = y + Math.sin(angm) * rm * 0.55 - u * 12;
        a = env * Math.sin(Math.PI * u) * 0.7;
        try { c.globalAlpha = clamp(a, 0, 1); } catch (e3) { /* ignore */ }
        var colm = i % 4 === 0 ? '#ffffff' : (i % 2 ? '#8fe8ff' : '#5ac8f0');
        rect(c, sx, sy, h3 > 0.8 ? 2 : 1, h3 > 0.8 ? 2 : 1, colm);
      }
    } else if (mode === 'ripples') {
      var baseR = num(op.radius, 32);
      var rings = Math.max(1, num(op.count, 3));
      for (i = 0; i < rings; i++) {
        u = ((local * 0.62 / 1.25) + i / rings) % 1;
        if (u < 0) u += 1;
        var rrx = baseR * (0.22 + 0.82 * u);
        a = env * (1 - u) * 0.62;
        try { c.globalAlpha = clamp(a, 0, 1); } catch (e4) { /* ignore */ }
        ellipseRing(c, x, y, rrx, rrx * 0.34, i % 2 ? '#bfeaff' : '#5ac8f0', 1);
        if (i === 0) {
          rect(c, x - Math.floor(rrx * 0.25), y - 1, Math.floor(rrx * 0.5), 1, '#eaffff');
        }
      }
    } else if (mode === 'drips') {
      var dr = num(op.radius, 34);
      for (i = 0; i < cnt; i++) {
        h1 = hash(i, seed); h2 = hash(i, seed + 16);
        h3 = hash(i, seed + 33); h4 = hash(i, seed + 57);
        u = (local * (0.65 + 0.65 * h3) + h1) % 1;
        if (u < 0) u += 1;
        sx = x + (h2 * 2 - 1) * dr + Math.sin(local * 2 + i) * 2;
        sy = y - 68 + u * 78;
        a = env * Math.sin(Math.PI * u) * 0.82;
        try { c.globalAlpha = clamp(a, 0, 1); } catch (e5) { /* ignore */ }
        var cold = i % 4 === 0 ? '#ffffff' : (i % 2 ? '#8fe8ff' : '#4fc4ec');
        rect(c, sx, sy, 1, 2, cold);
        if (h3 > 0.74) { px(c, sx + 1, sy + 1, '#bfeaff'); px(c, sx, sy - 2, cold); }
      }
    }
    if (saved && c.restore) { try { c.restore(); } catch (e6) { /* ignore */ } }
  }

  function drawEmitter(c, op, t) {
    var dur = Math.max(0.001, num(op.node.dur, 1));
    var local = t - op.at;
    if (local < -1e-6 || local > dur + 1e-6) return;
    local = clamp(local, 0, dur);
    var node = op.node;
    var env = emitterEnvelope(local, dur);
    var seed = num(node.seed, 7);
    var kind = node.kind || 'gold';
    if (kind === 'glow') drawGlow(c, node, local, env, seed);
    else if (kind === 'gold') drawGold(c, node, local, env, seed);
    else if (kind === 'sparks') drawSparks(c, node, local, env, seed);
    else if (kind === 'dust') drawDust(c, node, local, env, seed);
    else if (kind === 'water') drawWater(c, node, local, env, seed);
  }

  /* ------------------------------------------------------------------ *
   *  Screen overlays: dialogue, flash, shake
   * ------------------------------------------------------------------ */
  function wrapText(text, maxChars) {
    var words = String(text == null ? '' : text).split(/\s+/);
    var lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w) continue;
      if (!line) {
        while (w.length > maxChars) {
          lines.push(w.slice(0, maxChars));
          w = w.slice(maxChars);
        }
        line = w;
      } else if ((line + ' ' + w).length <= maxChars) {
        line += ' ' + w;
      } else {
        lines.push(line);
        line = w;
        while (line.length > maxChars) {
          lines.push(line.slice(0, maxChars));
          line = line.slice(maxChars);
        }
      }
    }
    if (line) lines.push(line);
    if (!lines.length) lines.push('');
    return lines;
  }

  function drawDialogue(c, op, t) {
    if (t < op.at - 1e-6 || t > op.end + 1e-6) return;
    var local = clamp(t - op.at, 0, op.dur);
    var x = 12, y = 173, w = 232, h = 59;
    rect(c, x + 2, y + 3, w, h, '#02060d');
    rect(c, x, y, w, h, '#08111f');
    rect(c, x, y, w, 2, '#f1d58a');
    rect(c, x, y + h - 2, w, 2, '#a87c32');
    rect(c, x, y, 2, h, '#f1d58a');
    rect(c, x + w - 2, y, 2, h, '#a87c32');
    rect(c, x + 4, y + 4, w - 8, 1, '#3b4c6a');
    rect(c, x + 4, y + h - 5, w - 8, 1, '#1d2a42');

    var node = op.node || {};
    var speaker = node.speaker ? String(node.speaker) : '';
    var lines = wrapText(node.text, 27);
    var visible = Math.floor(Math.max(0, local - 0.08) * num(node.cps, 34));
    var shown = 0;
    var tx = x + 10;
    var ty = y + 10;
    if (c.save) { try { c.save(); } catch (e) { /* ignore */ } }
    try { c.textAlign = 'left'; c.textBaseline = 'top'; } catch (e2) { /* ignore */ }
    try { c.font = '700 8px "Courier New", Courier, monospace'; } catch (e3) { /* ignore */ }
    if (speaker) {
      rect(c, tx, ty, w - 20, 9, '#101d33');
      try { c.fillStyle = '#ffe38a'; } catch (e4) { /* ignore */ }
      if (typeof c.fillText === 'function') c.fillText(speaker.toUpperCase(), tx + 2, ty + 1);
      ty += 12;
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var take = Math.max(0, Math.min(line.length, visible - shown));
      shown += line.length + 1;
      if (take <= 0) break;
      var part = line.slice(0, take);
      try { c.fillStyle = '#dbe7f5'; } catch (e5) { /* ignore */ }
      if (c.fillText) {
        try { c.fillStyle = '#03070f'; c.fillText(part, tx + 1, ty + 1); } catch (e6) { /* ignore */ }
        try { c.fillStyle = '#dbe7f5'; c.fillText(part, tx, ty); } catch (e7) { /* ignore */ }
      }
      ty += 11;
    }
    /* blinking continuation mark once the line is fully revealed */
    var totalChars = 0;
    for (var j = 0; j < lines.length; j++) totalChars += lines[j].length;
    if (visible >= totalChars && Math.floor(local * 3) % 2 === 0) {
      try { c.fillStyle = '#ffe38a'; } catch (e8) { /* ignore */ }
      if (c.fillText) c.fillText('\u25BC', x + w - 16, y + h - 14);
    }
    if (c.restore) { try { c.restore(); } catch (e9) { /* ignore */ } }
  }

  function flashAlpha(op, t) {
    var local = t - op.at;
    if (local < -1e-6 || local > op.dur + 1e-6) return 0;
    local = clamp(local, 0, op.dur);
    var rise = op.node.rise != null ? num(op.node.rise, 0.12) : 0.12;
    var hold = op.node.hold != null ? num(op.node.hold, 0.15) : 0.15;
    var fall = op.node.fall != null ? num(op.node.fall, Math.max(0, op.dur - rise - hold)) : Math.max(0, op.dur - rise - hold);
    var a;
    if (rise > 0 && local < rise) a = local / rise;
    else if (local < rise + hold) a = 1;
    else a = 1 - clamp((local - rise - hold) / Math.max(0.0001, fall), 0, 1);
    return clamp(a * num(op.node.peak, 0.85), 0, 1);
  }

  function drawFlash(c, op, t) {
    var a = flashAlpha(op, t);
    if (a <= 0) return;
    var prev = c.globalAlpha;
    try { c.globalAlpha = a; } catch (e) { /* ignore */ }
    rect(c, 0, 0, W, H, op.node.color || '#ffffff');
    try { c.globalAlpha = prev; } catch (e2) { /* ignore */ }
  }

  function shakeOffset(ops, t) {
    var sx = 0, sy = 0;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      var local = t - op.at;
      if (local < -1e-6 || local > op.dur + 1e-6) continue;
      local = clamp(local, 0, op.dur);
      var env = Math.min(1, local / 0.04) *
        Math.min(1, Math.max(0, op.dur - local) / 0.10);
      var amp = num(op.node.amp, 2);
      var freq = num(op.node.freq, 18);
      var seed = num(op.node.seed, 1) * 1.7;
      sx += Math.sin(local * freq * TAU + seed) * amp * env;
      sy += Math.cos(local * freq * TAU * 0.73 + seed * 1.3) * amp * 0.55 * env;
    }
    return { x: Math.round(sx), y: Math.round(sy) };
  }

  /* ------------------------------------------------------------------ *
   *  Public draw
   * ------------------------------------------------------------------ */
  function drawInto(ctx, id, t, g) {
    if (!ctx) return;
    var tl = Object.prototype.hasOwnProperty.call(TIMELINES, id) ? TIMELINES[id] : null;
    if (!tl) return;
    var time = Number(t);
    if (!isFinite(time)) time = 0;
    time = clamp(time, 0, tl.duration);

    var ev = evaluate(tl, time, g);
    var buf = getScratch();
    var shake = shakeOffset(ev.overlays.shakes, time);

    if (buf && buf.frameCtx && buf.frame && typeof ctx.drawImage === 'function') {
      var fc = buf.frameCtx;
      resetCanvas(fc, '#070d18');
      if (ev.transition) renderTransition(fc, ev, time, buf);
      else renderStateFrame(fc, ev.state, time, ev, buf);

      for (var i = 0; i < ev.overlays.particles.length; i++) {
        drawEmitter(fc, ev.overlays.particles[i], time);
      }
      for (var d = 0; d < ev.overlays.dialogues.length; d++) {
        drawDialogue(fc, ev.overlays.dialogues[d], time);
      }
      for (var f = 0; f < ev.overlays.flashes.length; f++) {
        drawFlash(fc, ev.overlays.flashes[f], time);
      }
      try { fc.globalAlpha = 1; fc.globalCompositeOperation = 'source-over'; } catch (e0) { /* ignore */ }

      if (ctx.save) { try { ctx.save(); } catch (e1) { /* ignore */ } }
      try { if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0); } catch (e2) { /* ignore */ }
      try { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; } catch (e3) { /* ignore */ }
      try { ctx.imageSmoothingEnabled = false; } catch (e4) { /* ignore */ }
      rect(ctx, 0, 0, W, H, '#050a12');
      try {
        ctx.drawImage(buf.frame, shake.x, shake.y);
      } catch (e5) { /* ignore */ }
      if (ctx.restore) { try { ctx.restore(); } catch (e6) { /* ignore */ } }
      return;
    }

    /* Fallback when no offscreen canvas exists (headless/mock contexts). */
    if (ctx.save) { try { ctx.save(); } catch (e7) { /* ignore */ } }
    try { if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0); } catch (e8) { /* ignore */ }
    try { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; } catch (e9) { /* ignore */ }
    rect(ctx, 0, 0, W, H, '#070d18');
    if (ev.transition) renderTransition(ctx, ev, time, null);
    else renderStateFrame(ctx, ev.state, time, ev, null);
    for (var p = 0; p < ev.overlays.particles.length; p++) {
      drawEmitter(ctx, ev.overlays.particles[p], time);
    }
    for (var dd = 0; dd < ev.overlays.dialogues.length; dd++) {
      drawDialogue(ctx, ev.overlays.dialogues[dd], time);
    }
    for (var ff = 0; ff < ev.overlays.flashes.length; ff++) {
      drawFlash(ctx, ev.overlays.flashes[ff], time);
    }
    try { ctx.globalAlpha = 1; } catch (e10) { /* ignore */ }
    if (ctx.restore) { try { ctx.restore(); } catch (e11) { /* ignore */ } }
  }

  var Cutscenes = {
    ids: IDS.slice(),
    duration: function (id) {
      var tl = Object.prototype.hasOwnProperty.call(TIMELINES, id) ? TIMELINES[id] : null;
      return tl ? tl.duration : 0;
    },
    draw: function (ctx, id, t, g) {
      drawInto(ctx, id, t, g);
    }
  };

  if (root) root.Cutscenes = Cutscenes;
  if (typeof module !== 'undefined' && module.exports) module.exports = Cutscenes;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
