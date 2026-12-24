/* Tower of Tides — 8-bit field overlay UI.
   Classic script. Defines window.Pixel and window.FieldUI.

   Pixel.text(ctx, str, x, y, color)  top-left bitmap text, uppercase, 8px advance.
   Pixel.box(ctx, x, y, w, h)         opaque dark panel with a double pixel border.
   FieldUI.draw(ctx, state, t)        title lettering, pause menu, dialogue, confirm.

   Logical picture: 256 x 240. No input handling lives here. */
(function () {
  'use strict';

  var W = 256;
  var H = 240;

  /* ------------------------------------------------------------------ *
   * Original 5 x 7 bitmap font in an 8 x 8 cell (row 7 is descender room)
   * ------------------------------------------------------------------ */
  var FONT = {
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....', '.....'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..', '.....'],
    '"': ['.#.#.', '.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
    '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.', '.....'],
    '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..', '.....'],
    '%': ['##..#', '##..#', '...#.', '..#..', '.#...', '#..##', '#..##', '.....'],
    '&': ['.##..', '#..#.', '#..#.', '.##..', '#.#.#', '#..#.', '.##.#', '.....'],
    "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....', '.....'],
    '(': ['..#..', '.#...', '#....', '#....', '#....', '.#...', '..#..', '.....'],
    ')': ['..#..', '...#.', '....#', '....#', '....#', '...#.', '..#..', '.....'],
    '*': ['.....', '..#..', '#.#.#', '.###.', '#.#.#', '..#..', '.....', '.....'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....', '.....'],
    ',': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
    '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....', '.....'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..', '.....'],
    '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....', '.....'],
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.', '.....'],
    '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.', '.....'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####', '.....'],
    '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.', '.....'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.', '.....'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.', '.....'],
    '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.', '.....'],
    '7': ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..', '.....'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.', '.....'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.', '.....'],
    ':': ['.....', '.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
    ';': ['.....', '.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
    '<': ['...#.', '..#..', '.#...', '#....', '.#...', '..#..', '...#.', '.....'],
    '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....', '.....'],
    '>': ['.#...', '..#..', '...#.', '....#', '...#.', '..#..', '.#...', '.....'],
    '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..', '.....'],
    '@': ['.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.###.', '.....'],
    'A': ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....'],
    'B': ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.', '.....'],
    'C': ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.', '.....'],
    'D': ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.', '.....'],
    'E': ['#####', '#....', '#....', '####.', '#....', '#....', '#####', '.....'],
    'F': ['#####', '#....', '#....', '####.', '#....', '#....', '#....', '.....'],
    'G': ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.', '.....'],
    'H': ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....'],
    'I': ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.', '.....'],
    'J': ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..', '.....'],
    'K': ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#', '.....'],
    'L': ['#....', '#....', '#....', '#....', '#....', '#....', '#####', '.....'],
    'M': ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#', '.....'],
    'N': ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#', '.....'],
    'O': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....'],
    'P': ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....', '.....'],
    'Q': ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.###.', '....#'],
    'R': ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#', '.....'],
    'S': ['.####', '#....', '#....', '.###.', '....#', '....#', '####.', '.....'],
    'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '.....'],
    'U': ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....'],
    'V': ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..', '.....'],
    'W': ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#', '.....'],
    'X': ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#', '.....'],
    'Y': ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..', '.....'],
    'Z': ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####', '.....'],
    '[': ['.###.', '.#...', '.#...', '.#...', '.#...', '.#...', '.###.', '.....'],
    '\\': ['#....', '#....', '.#...', '..#..', '...#.', '....#', '....#', '.....'],
    ']': ['.###.', '...#.', '...#.', '...#.', '...#.', '...#.', '.###.', '.....'],
    '^': ['..#..', '.#.#.', '#...#', '.....', '.....', '.....', '.....', '.....'],
    '_': ['.....', '.....', '.....', '.....', '.....', '.....', '.....', '#####'],
    '`': ['.#...', '..#..', '.....', '.....', '.....', '.....', '.....', '.....'],
    '{': ['...##', '..#..', '..#..', '.#...', '..#..', '..#..', '...##', '.....'],
    '|': ['..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '.....'],
    '}': ['##...', '..#..', '..#..', '...#.', '..#..', '..#..', '##...', '.....'],
    '~': ['.....', '.....', '.#...', '#.#.#', '...#.', '.....', '.....', '.....']
  };

  /* ------------------------------------------------------------------ *
   * Palette
   * ------------------------------------------------------------------ */
  var COL = {
    screen: '#070f1f',
    shadow: '#06101f',
    sunken: '#050b16',
    divider: '#2b4166',
    rule: '#3a5175',
    text: '#f4f0e2',
    gold: '#ffd35a',
    goldHi: '#fff2b0',
    goldDim: '#e2a843',
    muted: '#8ea6c8',
    steel: '#a9c2e2',
    hp: '#5dd06a',
    hpHi: '#a6f29c',
    hpBack: '#1a2d4a',
    mp: '#4dbbe8',
    mpHi: '#a9edff',
    outline: '#180d20',
    drop: '#3a1c2e'
  };

  var TITLE_GOLD = ['#fff8d6', '#ffe98c', '#ffdb5c', '#ffc744', '#f2a637', '#dc8a2e', '#b96a24', '#96501e'];

  var PARTY = [
    { name: 'ALDRIC', cls: 'WARRIOR', hp: '40/40', mp: '0/0', hpBar: 8, mpBar: 0, color: '#d94a3d', hi: '#ff8064', lo: '#8e2a2e' },
    { name: 'MIRA', cls: 'MONK', hp: '30/30', mp: '20/20', hpBar: 8, mpBar: 6, color: '#4fbd68', hi: '#93e88f', lo: '#276c46' },
    { name: 'ORIN', cls: 'MAGE', hp: '20/20', mp: '30/30', hpBar: 8, mpBar: 6, color: '#8f58e3', hi: '#c79cff', lo: '#512e8d' },
    { name: 'ROWAN', cls: 'ARCHER', hp: '28/28', mp: '0/0', hpBar: 8, mpBar: 0, color: '#eab040', hi: '#ffe58c', lo: '#966222' }
  ];

  var ICONS = {
    xp: {
      rows: [
        '...o...',
        '..oho..',
        '.ohhho.',
        'ohhhhho',
        '.ohhho.',
        '..oho..',
        '...o...'
      ],
      pal: { o: '#f0b545', h: '#ffe58c' }
    },
    potion: {
      rows: [
        '..ccc..',
        '..www..',
        '.wwgww.',
        'wwgggww',
        'wghhhgw',
        'wwgggww',
        '.wwwww.'
      ],
      pal: { c: '#d9a45a', w: '#b9e6f4', g: '#3f9fe0', h: '#8fe6ff' }
    },
    coin: {
      rows: [
        '..ooo..',
        '.ohhho.',
        'ohhdhho',
        'ohhdhho',
        'ohhdhho',
        '.ohhho.',
        '..ooo..'
      ],
      pal: { o: '#e2a23a', h: '#ffe58c', d: '#a56622' }
    }
  };

  var POINTER = ['l...', 'lo..', 'loo.', 'looo', 'loo.', 'lo..', 'l...'];
  var POINTER_PAL = { l: '#fff2b0', o: '#ffd35a' };

  /* ------------------------------------------------------------------ *
   * Small raster helpers
   * ------------------------------------------------------------------ */
  function rect(ctx, color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function normalize(str) {
    return String(str == null ? '' : str)
      .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u00A0/g, ' ')
      .toUpperCase();
  }

  /* ------------------------------------------------------------------ *
   * Public Pixel API
   * ------------------------------------------------------------------ */
  function text(ctx, str, x, y, color) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var s = normalize(str);
    if (!s.length) return;
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    ctx.fillStyle = color || COL.text;
    for (var i = 0; i < s.length; i++) {
      var glyph = FONT[s.charAt(i)] || FONT['?'];
      var gx = x + i * 8;
      for (var r = 0; r < 8; r++) {
        var row = glyph[r];
        var c = 0;
        while (c < 5) {
          if (row.charAt(c) !== '#') { c++; continue; }
          var start = c;
          while (c < 5 && row.charAt(c) === '#') c++;
          ctx.fillRect(gx + start, y + r, c - start, 1);
        }
      }
    }
  }

  function box(ctx, x, y, w, h) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    w = Math.round(Number(w) || 0);
    h = Math.round(Number(h) || 0);
    if (w <= 0 || h <= 0) return;
    rect(ctx, '#0c1830', x, y, w, h);
    rect(ctx, '#f6ecca', x, y, w, 1);
    rect(ctx, '#f6ecca', x, y + h - 1, w, 1);
    rect(ctx, '#f6ecca', x, y, 1, h);
    rect(ctx, '#f6ecca', x + w - 1, y, 1, h);
    if (w > 4 && h > 4) {
      rect(ctx, '#c7903e', x + 2, y + 2, w - 4, 1);
      rect(ctx, '#c7903e', x + 2, y + h - 3, w - 4, 1);
      rect(ctx, '#c7903e', x + 2, y + 2, 1, h - 4);
      rect(ctx, '#c7903e', x + w - 3, y + 2, 1, h - 4);
    }
  }

  window.Pixel = { text: text, box: box };

  /* ------------------------------------------------------------------ *
   * Layout helpers built on Pixel
   * ------------------------------------------------------------------ */
  function inkWidth(str, scale) {
    var s = normalize(str);
    scale = scale || 1;
    if (!s.length) return 0;
    return ((s.length - 1) * 8 + 5) * scale;
  }

  function centerX(str, scale) {
    return Math.round((W - inkWidth(str, scale)) / 2);
  }

  function rightText(ctx, str, rightEdge, y, color) {
    var n = normalize(str).length;
    if (!n) return;
    text(ctx, str, rightEdge - 4 - (n - 1) * 8, y, color);
  }

  function centerText(ctx, str, y, color, shadowColor) {
    var x = centerX(str);
    if (shadowColor) text(ctx, str, x + 1, y + 1, shadowColor);
    text(ctx, str, x, y, color);
  }

  function textParts(ctx, parts, x, y, shadowColor) {
    var cx = x;
    for (var i = 0; i < parts.length; i++) {
      if (shadowColor) text(ctx, parts[i][0], cx + 1, y + 1, shadowColor);
      text(ctx, parts[i][0], cx, y, parts[i][1]);
      cx += parts[i][0].length * 8;
    }
  }

  function blink(t, period, onFraction) {
    var p = t % period;
    if (p < 0) p += period;
    return p < period * onFraction;
  }

  function drawPattern(ctx, rows, x, y, palette) {
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      for (var c = 0; c < row.length; c++) {
        var color = palette[row.charAt(c)];
        if (color) rect(ctx, color, x + c, y + r, 1, 1);
      }
    }
  }

  function drawPatternOutlined(ctx, rows, x, y, palette, outline, drop) {
    var r, c, ox, oy, row;
    if (drop) {
      for (r = 0; r < rows.length; r++) {
        row = rows[r];
        for (c = 0; c < row.length; c++) {
          if (palette[row.charAt(c)]) rect(ctx, drop, x + c + 1, y + r + 1, 1, 1);
        }
      }
    }
    if (outline) {
      for (r = 0; r < rows.length; r++) {
        row = rows[r];
        for (c = 0; c < row.length; c++) {
          if (!palette[row.charAt(c)]) continue;
          for (oy = -1; oy <= 1; oy++) {
            for (ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oy === 0) continue;
              rect(ctx, outline, x + c + ox, y + r + oy, 1, 1);
            }
          }
        }
      }
    }
    drawPattern(ctx, rows, x, y, palette);
  }

  function diamondRaw(ctx, cx, cy, r, color) {
    for (var dy = -r; dy <= r; dy++) {
      var hw = r - Math.abs(dy);
      rect(ctx, color, cx - hw, cy + dy, hw * 2 + 1, 1);
    }
  }

  function drawGem(ctx, cx, cy, r) {
    diamondRaw(ctx, cx + 1, cy + 1, r, COL.outline);
    diamondRaw(ctx, cx, cy, r, COL.gold);
    for (var k = 0; k < r; k++) {
      rect(ctx, COL.goldHi, cx - k, cy - r + k, 1, 1);
      rect(ctx, '#c9822d', cx + k, cy + r - k, 1, 1);
    }
  }

  function drawPointer(ctx, x, y, t) {
    var bob = ((Math.floor(t * 2.5) % 2) + 2) % 2;
    drawPatternOutlined(ctx, POINTER, x + bob, y, POINTER_PAL, COL.outline, COL.drop);
  }

  function drawKeycap(ctx, x, y, ch) {
    rect(ctx, COL.sunken, x, y, 13, 13);
    rect(ctx, '#c7903e', x + 1, y + 1, 11, 11);
    rect(ctx, '#15233e', x + 2, y + 2, 9, 9);
    rect(ctx, '#24395e', x + 2, y + 2, 9, 1);
    text(ctx, ch, x + 4, y + 3, COL.goldHi);
  }

  /* ------------------------------------------------------------------ *
   * Title screen lettering
   * ------------------------------------------------------------------ */
  function eachTitlePixel(str, x, y, scale, cb) {
    var s = normalize(str);
    for (var i = 0; i < s.length; i++) {
      var glyph = FONT[s.charAt(i)] || FONT['?'];
      var gx = x + i * 8 * scale;
      for (var r = 0; r < 8; r++) {
        var row = glyph[r];
        for (var c = 0; c < 5; c++) {
          if (row.charAt(c) === '#') cb(gx + c * scale, y + r * scale, r, c);
        }
      }
    }
  }

  function drawTitleText(ctx, str, x, y, scale) {
    var drop = scale >= 3 ? 4 : 2;
    eachTitlePixel(str, x, y, scale, function (bx, by) {
      rect(ctx, COL.drop, bx + drop, by + drop, scale, scale);
    });
    eachTitlePixel(str, x, y, scale, function (bx, by) {
      rect(ctx, COL.outline, bx - 1, by - 1, scale + 2, scale + 2);
    });
    eachTitlePixel(str, x, y, scale, function (bx, by, r) {
      rect(ctx, TITLE_GOLD[r], bx, by, scale, scale);
    });
  }

  function drawRule(ctx, x1, x2, y) {
    var w = x2 - x1 + 1;
    if (w <= 0) return;
    rect(ctx, COL.drop, x1 + 1, y + 1, w, 1);
    rect(ctx, COL.goldDim, x1, y, w, 1);
  }

  function drawSparkle(ctx, cx, cy, t, phase) {
    var p = ((t * 1.3 + phase) % 3 + 3) % 3;
    var color = p < 0.45 ? '#fff8d6' : (p < 1.15 ? '#ffdb5c' : null);
    if (!color) return;
    rect(ctx, COL.outline, cx - 2, cy, 5, 1);
    rect(ctx, COL.outline, cx, cy - 2, 1, 5);
    rect(ctx, color, cx - 2, cy, 5, 1);
    rect(ctx, color, cx, cy - 2, 1, 5);
    rect(ctx, '#fff8d6', cx - 1, cy, 3, 1);
    rect(ctx, '#fff8d6', cx, cy - 1, 1, 3);
    rect(ctx, '#fff8d6', cx, cy, 1, 1);
  }

  function drawTitleLogo(ctx, t) {
    var x = centerX('THE', 2);
    drawTitleText(ctx, 'THE', x, 12, 2);
    drawRule(ctx, x - 31, x - 8, 19);
    drawRule(ctx, W - 1 - (x - 8), W - 1 - (x - 31), 19);
    drawGem(ctx, x - 36, 19, 1);
    drawGem(ctx, W - 1 - (x - 36), 19, 1);

    x = centerX('TOWER', 3);
    drawTitleText(ctx, 'TOWER', x, 34, 3);

    x = centerX('OF TIDES', 3);
    drawTitleText(ctx, 'OF TIDES', x, 62, 3);

    /* little crest under the words */
    drawRule(ctx, 86, 118, 94);
    drawRule(ctx, 137, 169, 94);
    drawGem(ctx, 81, 94, 1);
    drawGem(ctx, W - 1 - 81, 94, 1);
    drawGem(ctx, 128, 94, 3);

    if (t !== undefined) {
      drawSparkle(ctx, 202, 30, t, 0.2);
      drawSparkle(ctx, 48, 58, t, 1.3);
      drawSparkle(ctx, 210, 78, t, 2.1);
    }
  }

  function drawTitleChoices(ctx, state, t) {
    var labels = ['CONTINUE', 'NEW GAME'];
    var ys = [176, 198];
    var sel = Number(state.choice) === 1 ? 1 : 0;
    for (var i = 0; i < 2; i++) {
      var x = centerX(labels[i]);
      var color = i === sel ? '#ffe27a' : '#ded6bd';
      text(ctx, labels[i], x + 1, ys[i] + 1, COL.shadow);
      text(ctx, labels[i], x, ys[i], color);
    }
    drawPointer(ctx, 80, ys[sel], t);
  }

  function drawTitle(ctx, state, t) {
    drawTitleLogo(ctx, t);
    if (state.hasSave) {
      drawTitleChoices(ctx, state, t);
    } else if (blink(t, 0.9, 0.62)) {
      centerText(ctx, 'PRESS START', 196, '#ffe27a', COL.shadow);
    }
  }

  /* ------------------------------------------------------------------ *
   * Confirm window (overwrite save?)
   * ------------------------------------------------------------------ */
  function drawConfirm(ctx) {
    var bx = 32;
    var by = 84;
    var bw = 192;
    var bh = 68;
    rect(ctx, '#03070f', bx + 3, by + 3, bw, bh);
    box(ctx, bx, by, bw, bh);

    centerText(ctx, 'OVERWRITE SAVE?', 99, COL.gold);
    rect(ctx, COL.rule, 48, 112, 160, 1);

    var keyY = 123;
    var labelY = 126;
    var ax = 82;
    drawKeycap(ctx, ax, keyY, 'A');
    text(ctx, 'YES', ax + 16, labelY, COL.text);
    var bx2 = ax + 13 + 4 + inkWidth('YES') + 24;
    drawKeycap(ctx, bx2, keyY, 'B');
    text(ctx, 'NO', bx2 + 16, labelY, COL.text);
  }

  /* ------------------------------------------------------------------ *
   * Pause / party menu
   * ------------------------------------------------------------------ */
  function drawHeader(ctx, label, y) {
    var tx = centerX(label);
    var ly = y + 3;
    text(ctx, label, tx, y, COL.gold);

    var lx1 = tx - 26;
    var lw = 17;
    var rx1 = (W - 1) - (lx1 + lw - 1);
    rect(ctx, COL.goldDim, lx1, ly, lw, 1);
    rect(ctx, COL.goldDim, rx1, ly, lw, 1);
    drawGem(ctx, tx - 31, ly, 1);
    drawGem(ctx, (W - 1) - (tx - 31), ly, 1);
  }

  function drawBar(ctx, x, y, segments, filled, color, hi) {
    for (var i = 0; i < segments; i++) {
      var sx = x + i * 6;
      rect(ctx, COL.hpBack, sx, y, 5, 4);
      rect(ctx, '#243c60', sx, y, 5, 1);
      if (i < filled) {
        rect(ctx, color, sx, y, 5, 4);
        rect(ctx, hi, sx, y, 5, 1);
      }
    }
  }

  function drawPartyRow(ctx, hero, top) {
    /* class-colour gem */
    rect(ctx, COL.sunken, 19, top - 1, 9, 9);
    rect(ctx, hero.color, 20, top, 7, 7);
    rect(ctx, hero.hi, 20, top, 3, 2);
    rect(ctx, hero.hi, 20, top + 2, 1, 1);
    rect(ctx, hero.lo, 25, top + 5, 2, 2);
    rect(ctx, hero.lo, 23, top + 6, 2, 1);

    text(ctx, hero.name, 30, top, COL.text);
    text(ctx, hero.cls, 84, top, COL.steel);

    rightText(ctx, hero.hp, 190, top, COL.hp);
    rightText(ctx, hero.mp, 234, top, COL.mp);

    drawBar(ctx, 144, top + 10, 8, hero.hpBar, COL.hp, COL.hpHi);
    drawBar(ctx, 200, top + 10, 6, hero.mpBar, COL.mp, COL.mpHi);
  }

  function drawIcon(ctx, kind, x, y) {
    var icon = ICONS[kind];
    if (icon) drawPattern(ctx, icon.rows, x, y, icon.pal);
  }

  function drawMenu(ctx, state) {
    rect(ctx, COL.screen, 0, 0, W, H);

    rect(ctx, '#03070f', 11, 9, 240, 228);
    box(ctx, 8, 6, 240, 228);

    drawHeader(ctx, 'PAUSE MENU', 14);
    rect(ctx, COL.divider, 18, 26, 220, 1);

    /* objective reminder */
    box(ctx, 14, 33, 228, 36);
    drawGem(ctx, 21, 44, 1);
    text(ctx, 'REMINDER', 27, 41, COL.gold);
    var reminder = state.objective || 'FIND MAREN IN DRIFTWOOD.';
    text(ctx, reminder, 18, 54, COL.text);

    /* party table heading */
    text(ctx, 'HERO', 30, 78, COL.muted);
    text(ctx, 'CLASS', 84, 78, COL.muted);
    text(ctx, 'HP', 166, 78, COL.muted);
    text(ctx, 'MP', 210, 78, COL.muted);
    rect(ctx, COL.divider, 18, 88, 220, 1);

    var party = (state.party && state.party.length) ? state.party : PARTY;
    for (var i = 0; i < party.length && i < 4; i++) {
      var top = 94 + i * 25;
      drawPartyRow(ctx, party[i], top);
      rect(ctx, COL.divider, 18, top + 20, 220, 1);
    }

    /* experience, potions and purse */
    var xp = Math.max(0, Math.floor(Number(state.xp) || 0));
    var potionCount = Math.max(0, Math.floor(Number(state.potions) || 0));
    var gold = Math.max(0, Math.floor(Number(state.gold) || 0));

    drawIcon(ctx, 'xp', 20, 193);
    text(ctx, 'XP', 30, 194, COL.gold);
    rightText(ctx, String(xp), 82, 194, COL.text);

    drawIcon(ctx, 'potion', 88, 193);
    text(ctx, 'POTIONS', 98, 194, COL.gold);
    rightText(ctx, String(potionCount), 186, 194, COL.text);

    drawIcon(ctx, 'coin', 20, 207);
    text(ctx, 'GOLD', 30, 208, COL.gold);
    text(ctx, String(gold), 70, 208, COL.text);

    rect(ctx, COL.divider, 18, 217, 220, 1);

    var hint = 'START: RESUME   B: BACK';
    var hx = centerX(hint);
    textParts(ctx, [
      ['START', COL.gold],
      [': RESUME', COL.text],
      ['   ', COL.text],
      ['B', COL.gold],
      [': BACK', COL.text]
    ], hx, 220);
  }

  /* ------------------------------------------------------------------ *
   * Dialogue windows (intro, talk, locked, tower)
   * ------------------------------------------------------------------ */
  function drawDialogue(ctx, state, t) {
    var raw = Array.isArray(state.lines) ? state.lines : [];
    var lines = [];
    for (var i = 0; i < raw.length; i++) {
      lines.push(normalize(raw[i]).slice(0, 28));
    }
    if (!lines.length) lines.push('');
    var total = 0;
    for (i = 0; i < lines.length; i++) total += lines[i].length;

    var n = lines.length;
    var maxLines = Math.max(1, Math.floor((H - 16 - 50) / 12) + 1);
    if (n > maxLines) {
      n = maxLines;
      lines = lines.slice(0, n);
    }

    var speaker = normalize(state.speaker).slice(0, 28);
    var hasSpeaker = speaker.length > 0;
    var boxX = 8;
    var boxW = 240;
    var boxBottom = 232;
    var boxH = (hasSpeaker ? 50 : 40) + (n - 1) * 12;
    var boxY = boxBottom - boxH;

    rect(ctx, '#03070f', boxX + 3, boxY + 3, boxW, boxH);
    box(ctx, boxX, boxY, boxW, boxH);

    if (hasSpeaker) {
      text(ctx, speaker, 18, boxY + 9, COL.gold);
      rect(ctx, COL.rule, 16, boxY + 20, 224, 1);
    }

    var chars = Math.floor(Number(state.chars) || 0);
    if (chars < 0) chars = 0;
    var remaining = chars;
    var firstY = boxY + (hasSpeaker ? 27 : 16);
    for (i = 0; i < n; i++) {
      var line = lines[i];
      if (remaining > 0 && line.length) {
        var shown = line.slice(0, Math.min(line.length, remaining));
        text(ctx, shown, 18, firstY + i * 12, COL.text);
        remaining -= line.length;
      } else if (remaining > 0) {
        remaining -= line.length;
      }
    }

    if (chars >= total && blink(t, 0.8, 0.55)) {
      var my = boxBottom - 13;
      rect(ctx, '#ffe27a', 228, my, 7, 1);
      rect(ctx, COL.gold, 229, my + 1, 5, 1);
      rect(ctx, '#e0a43c', 230, my + 2, 3, 1);
      rect(ctx, '#b97828', 231, my + 3, 1, 1);
    }
  }

  /* ------------------------------------------------------------------ *
   * Compact victory reward window
   * ------------------------------------------------------------------ */
  function drawReward(ctx, state, t) {
    var reward = state.reward || {};
    var xp = Math.max(0, Math.floor(Number(reward.xp) || 0));
    var gold = Math.max(0, Math.floor(Number(reward.gold) || 0));

    var bx = 56;
    var by = 154;
    var bw = 144;
    var bh = 64;
    rect(ctx, '#03070f', bx + 3, by + 3, bw, bh);
    box(ctx, bx, by, bw, bh);

    centerText(ctx, 'LIGHT RESTORED', by + 7, COL.gold);
    rect(ctx, COL.rule, bx + 12, by + 17, bw - 24, 1);

    drawIcon(ctx, 'xp', bx + 42, by + 24);
    text(ctx, '+' + xp + ' XP', bx + 53, by + 24, COL.text);

    drawIcon(ctx, 'coin', bx + 42, by + 36);
    text(ctx, '+' + gold + ' GOLD', bx + 53, by + 36, COL.text);

    if (blink(t, 0.9, 0.6)) {
      centerText(ctx, 'A: CONTINUE', by + 49, COL.muted);
    }
  }

  /* ------------------------------------------------------------------ *
   * Public FieldUI API
   * ------------------------------------------------------------------ */
  function draw(ctx, state, t) {
    if (!ctx || !state) return;
    var mode = state.mode;
    if (mode === 'field' || mode === 'sanctuary' || mode === 'battle' || mode === 'beam') return;

    var time = Number(t);
    if (!isFinite(time)) time = 0;

    if (mode === 'title') drawTitle(ctx, state, time);
    else if (mode === 'menu') drawMenu(ctx, state);
    else if (mode === 'confirm') drawConfirm(ctx);
    else if (mode === 'reward') drawReward(ctx, state, time);
    else if (mode === 'dialogue' || mode === 'intro' || mode === 'talk' || mode === 'locked' || mode === 'tower') {
      drawDialogue(ctx, state, time);
    }
  }

  window.FieldUI = { draw: draw };
})();
