/* Tower of Tides — battle dialogue box.
   Classic script. Defines window.BattleTalk.

   BattleTalk.draw(ctx, line, speakerName, elapsed) paints the complete bottom
   battle panel inside the 256 x 240 picture, preserving the playfield above
   y = 144. `line` is a { speaker, text } record (a plain string also works),
   `speakerName` is the resolved display name for the speaker tab, and
   `elapsed` drives the gentle A-button prompt pulse. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var PANEL = { x: 2, y: 144, w: 252, h: 96 };
  var MAX_CHARS = 28;
  var MAX_LINES = 4;
  var LINE_H = 12;
  var FIRST_LINE_Y = 171;

  var COL = {
    shadow: '#070f1f',
    header: '#12213d',
    headerLine: '#22375a',
    accent: '#ffd35a',
    accentHi: '#fff2b0',
    label: '#ffd35a',
    labelShadow: '#3a1c2e',
    text: '#f4f0e2',
    textShadow: '#050b16',
    divider: '#3a5175',
    rule: '#2b4166',
    keyDark: '#050b16',
    keyBorder: '#c7903e',
    keyBorderHot: '#fff2b0',
    keyFace: '#15233e',
    keyHi: '#2b4166',
    keyText: '#ffd35a',
    keyTextHot: '#fff8d6'
  };

  function rect(ctx, color, x, y, w, h) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    if (w <= 0 || h <= 0) return;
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
      .replace(/\s+/g, ' ')
      .trim();
  }

  function wrapText(text) {
    var clean = normalize(text);
    if (!clean) return [''];
    if (clean.length > 600) clean = clean.slice(0, 600);

    var words = clean.split(' ');
    var lines = [];
    var current = '';
    var i;

    for (i = 0; i < words.length; i++) {
      var word = words[i];
      if (!word) continue;
      if (current && current.length + 1 + word.length <= MAX_CHARS) {
        current += ' ' + word;
        continue;
      }
      if (current) {
        lines.push(current);
        current = '';
      }
      while (word.length > MAX_CHARS) {
        lines.push(word.slice(0, MAX_CHARS));
        word = word.slice(MAX_CHARS);
      }
      current = word;
    }
    if (current) lines.push(current);
    if (!lines.length) lines.push('');

    if (lines.length > MAX_LINES) {
      lines = lines.slice(0, MAX_LINES);
      var tail = lines[MAX_LINES - 1];
      if (tail.length > MAX_CHARS - 3) tail = tail.slice(0, MAX_CHARS - 3);
      lines[MAX_LINES - 1] = tail.replace(/\s+$/, '') + '...';
    }
    return lines;
  }

  function readLine(line, speakerName) {
    var speaker = '';
    if (speakerName !== undefined && speakerName !== null) {
      speaker = String(speakerName).trim();
    }
    var text = '';
    if (typeof line === 'string') {
      text = line;
    } else if (Array.isArray(line)) {
      var parts = [];
      for (var i = 0; i < line.length; i++) {
        if (typeof line[i] === 'string') parts.push(line[i]);
      }
      text = parts.join(' ');
    } else if (line && typeof line === 'object') {
      if (typeof line.text === 'string') text = line.text;
      else if (typeof line.line === 'string') text = line.line;
      if (!speaker) {
        if (line.speakerName !== undefined && line.speakerName !== null) {
          speaker = String(line.speakerName).trim();
        } else if (line.name !== undefined && line.name !== null) {
          speaker = String(line.name).trim();
        } else if (line.speaker !== undefined && line.speaker !== null) {
          speaker = String(line.speaker).trim();
        }
      }
    }
    return { speaker: speaker, text: text };
  }

  function drawKeyGlyph(ctx, px, x, y, hot) {
    /* Small pixel "A" button cap with a one-pixel highlight lip. */
    rect(ctx, COL.keyDark, x, y, 15, 15);
    rect(ctx, hot ? COL.keyBorderHot : COL.keyBorder, x + 1, y + 1, 13, 13);
    rect(ctx, COL.keyFace, x + 2, y + 2, 11, 11);
    rect(ctx, COL.keyHi, x + 2, y + 2, 11, 1);
    rect(ctx, hot ? COL.keyBorderHot : COL.keyBorder, x + 1, y + 13, 13, 1);
    if (px && typeof px.text === 'function') {
      px.text(ctx, 'A', x + 5, y + 4, hot ? COL.keyTextHot : COL.keyText);
    }
  }

  function draw(ctx, line, speakerName, elapsed) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var px = root.Pixel;
    var time = Number(elapsed);
    if (!isFinite(time)) time = 0;

    var info = readLine(line, speakerName);
    var speaker = normalize(info.speaker).slice(0, 27);
    var lines = wrapText(info.text);

    /* The complete bottom band, with a slim side margin outside Pixel.box. */
    rect(ctx, COL.shadow, 0, PANEL.y, 256, PANEL.h);
    if (px && typeof px.box === 'function') {
      px.box(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
    } else {
      rect(ctx, '#0c1830', PANEL.x, PANEL.y, PANEL.w, PANEL.h);
      rect(ctx, '#f6ecca', PANEL.x, PANEL.y, PANEL.w, 1);
      rect(ctx, '#f6ecca', PANEL.x, PANEL.y + PANEL.h - 1, PANEL.w, 1);
      rect(ctx, '#f6ecca', PANEL.x, PANEL.y, 1, PANEL.h);
      rect(ctx, '#f6ecca', PANEL.x + PANEL.w - 1, PANEL.y, 1, PANEL.h);
    }

    /* Inset speaker tab. */
    rect(ctx, COL.header, 8, 148, 240, 14);
    rect(ctx, COL.headerLine, 8, 148, 240, 1);
    rect(ctx, COL.accent, 8, 149, 2, 11);
    rect(ctx, COL.accentHi, 8, 149, 2, 1);

    if (speaker && px && typeof px.text === 'function') {
      px.text(ctx, speaker, 15, 152, COL.labelShadow);
      px.text(ctx, speaker, 14, 151, COL.label);
    }

    rect(ctx, COL.divider, 12, 164, 232, 1);

    for (var i = 0; i < lines.length; i++) {
      var ty = FIRST_LINE_Y + i * LINE_H;
      if (px && typeof px.text === 'function') {
        px.text(ctx, lines[i], 13, ty + 1, COL.textShadow);
        px.text(ctx, lines[i], 12, ty, COL.text);
      }
    }

    rect(ctx, COL.rule, 12, 217, 198, 1);

    var pulseFrame = Math.floor(time * 2.5);
    var hot = ((pulseFrame % 2) + 2) % 2 === 1;
    var bob = hot ? 1 : 0;

    /* Breathing down-arrow beside the A prompt. */
    rect(ctx, hot ? COL.accentHi : COL.accent, 218, 225 + bob, 5, 1);
    rect(ctx, hot ? COL.accentHi : COL.accent, 219, 226 + bob, 3, 1);
    rect(ctx, hot ? COL.accentHi : COL.accent, 220, 227 + bob, 1, 1);

    drawKeyGlyph(ctx, px, 230, 220, hot);
  }

  root.BattleTalk = { draw: draw };
})();
