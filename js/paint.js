// ============================================================
// paint.js — Paint Canvas & Paint Tubes (prototype)
//
// A Canvas is a rectangular cover laid over boxes of the grid
// (2x2, 2x3 or 3x3 cells). It shows a black-and-white sketch and has
// one brush per colour the sketch needs lying in its corner:
//   2x2 — sun in the sky       — yellow, blue
//   2x3 — flower on the grass  — green, purple, orange   (2 wide, 3 tall)
//   3x3 — ship in the sea      — teal, red, pink, light blue
// While a Canvas is there, everything under it is hidden and blocked:
// boxes can't be opened, tunnels don't spawn, and the cells block the
// path to the bottom of the grid.
//
// Paint Tubes rest on sorting customers (lane + place in the queue,
// chosen in the level editor) and ride forward with them. When their
// customer reaches the front of its lane, the tube flies to a Canvas
// that still needs its colour: that part of the sketch gets painted
// and the brush of that colour disappears. When the last brush is gone
// the Canvas soars away and frees what was under it.
//
// Level data:
//   canvases: [{ size: '2x2' | '2x3' | '3x3', cell: <top-left grid index> }]
//   tubes:    [{ paint: 'yellow' | ..., lane: 0-3, row: 2.. (1 = front) }]
// A tube never starts on the front customer (row 1): nothing flies at level start.
// ============================================================

var PAINT_COLORS = {
  yellow:    { fill: '#FFD23F', dark: '#C99A0A', name: 'Yellow' },
  blue:      { fill: '#2F7FE0', dark: '#1C56A3', name: 'Blue' },
  green:     { fill: '#45C15A', dark: '#2A8A3C', name: 'Green' },
  purple:    { fill: '#9B5BD6', dark: '#6A3A9C', name: 'Purple' },
  orange:    { fill: '#FF8A2A', dark: '#C25E0C', name: 'Orange' },
  red:       { fill: '#E8384F', dark: '#A81E31', name: 'Red' },
  pink:      { fill: '#FF8FC4', dark: '#D2558F', name: 'Pink' },
  lightblue: { fill: '#8FD8FF', dark: '#4A9ECB', name: 'Light blue' },
  teal:      { fill: '#1FB5A6', dark: '#127A70', name: 'Teal' }
};
var PAINT_ORDER = ['yellow', 'blue', 'green', 'purple', 'orange', 'red', 'pink', 'lightblue', 'teal'];

var PAINT_MIN_ROW = 2;          // tubes start on the 2nd customer of a lane or further back
var PAINT_FRONT_DELAY = 30;     // frames a tube waits at the front before it flies (0.5 s)
var PAINT_FLIGHT_FRAMES = 42;   // tube flight, 0.7 s
var PAINT_COLOR_FRAMES = 34;    // painting a part of the sketch
var PAINT_BRUSH_FRAMES = 22;    // brush pop-away
var PAINT_HOLD_FRAMES = 24;     // pause after the last part is painted
var PAINT_LEAVE_FRAMES = 70;    // canvas soaring away
var PAINT_RELEASE_AT = 0.3;     // leave progress at which the cells underneath are freed
var PAINT_SKETCH = '#2B2522';

// ── Sketch definitions (unit space: x 0..1 of width, y 0..1 of height; m = min(w,h)) ──
function paintEllipseSub(ctx, x, y, rx, ry, rot) {
  ctx.moveTo(x + Math.cos(rot) * rx, y + Math.sin(rot) * rx);
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

var CANVAS_DEFS = {
  '2x2': {
    w: 2, h: 2, label: 'Sun in the sky', emoji: '\u2600\uFE0F',
    colors: ['yellow', 'blue'],
    parts: [
      { paint: 'blue', cx: 0.5, cy: 0.5, path: function (c, w, h) { c.rect(0, 0, w, h); } },
      { paint: null, cx: 0.7, cy: 0.75, path: function (c, w, h) {
        c.moveTo(0.50 * w, 0.86 * h);
        c.bezierCurveTo(0.40 * w, 0.86 * h, 0.41 * w, 0.71 * h, 0.52 * w, 0.73 * h);
        c.bezierCurveTo(0.53 * w, 0.61 * h, 0.69 * w, 0.61 * h, 0.70 * w, 0.70 * h);
        c.bezierCurveTo(0.76 * w, 0.63 * h, 0.89 * w, 0.66 * h, 0.86 * w, 0.76 * h);
        c.bezierCurveTo(0.95 * w, 0.78 * h, 0.93 * w, 0.88 * h, 0.84 * w, 0.86 * h);
        c.closePath();
      } },
      { paint: 'yellow', cx: 0.36, cy: 0.37, path: function (c, w, h) {
        var m = Math.min(w, h), x = 0.36 * w, y = 0.37 * h, r = 0.16 * m;
        c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2);
        for (var k = 0; k < 8; k++) {
          var a = k * Math.PI / 4, a1 = a - 0.16, a2 = a + 0.16;
          c.moveTo(x + Math.cos(a1) * r * 1.22, y + Math.sin(a1) * r * 1.22);
          c.lineTo(x + Math.cos(a) * r * 1.75, y + Math.sin(a) * r * 1.75);
          c.lineTo(x + Math.cos(a2) * r * 1.22, y + Math.sin(a2) * r * 1.22);
          c.closePath();
        }
      } }
    ],
    lines: function (c, w, h) {
      var m = Math.min(w, h), x = 0.36 * w, y = 0.37 * h;
      c.moveTo(x - 0.055 * m + 0.012 * m, y - 0.04 * m); c.arc(x - 0.055 * m, y - 0.04 * m, 0.012 * m, 0, Math.PI * 2);
      c.moveTo(x + 0.055 * m + 0.012 * m, y - 0.04 * m); c.arc(x + 0.055 * m, y - 0.04 * m, 0.012 * m, 0, Math.PI * 2);
      c.moveTo(x - 0.07 * m, y + 0.03 * m); c.quadraticCurveTo(x, y + 0.1 * m, x + 0.07 * m, y + 0.03 * m);
    }
  },
  '2x3': {
    w: 2, h: 3, label: 'Flower on the grass', emoji: '\uD83C\uDF38',
    colors: ['green', 'purple', 'orange'],
    parts: [
      { paint: 'green', cx: 0.5, cy: 0.8, path: function (c, w, h) {
        // grass
        c.moveTo(0, 0.8 * h);
        for (var i = 0; i < 10; i++) {
          c.lineTo((i + 0.5) / 10 * w, (i % 2 ? 0.73 : 0.75) * h);
          c.lineTo((i + 1) / 10 * w, 0.8 * h);
        }
        c.lineTo(w, h); c.lineTo(0, h); c.closePath();
        // stem
        c.moveTo(0.48 * w, 0.42 * h);
        c.quadraticCurveTo(0.43 * w, 0.62 * h, 0.48 * w, 0.8 * h);
        c.lineTo(0.53 * w, 0.8 * h);
        c.quadraticCurveTo(0.48 * w, 0.62 * h, 0.53 * w, 0.42 * h);
        c.closePath();
        // leaves
        c.moveTo(0.47 * w, 0.64 * h);
        c.quadraticCurveTo(0.28 * w, 0.53 * h, 0.18 * w, 0.58 * h);
        c.quadraticCurveTo(0.30 * w, 0.68 * h, 0.47 * w, 0.66 * h);
        c.closePath();
        c.moveTo(0.50 * w, 0.71 * h);
        c.quadraticCurveTo(0.70 * w, 0.60 * h, 0.82 * w, 0.64 * h);
        c.quadraticCurveTo(0.70 * w, 0.75 * h, 0.50 * w, 0.73 * h);
        c.closePath();
      } },
      { paint: 'purple', cx: 0.5, cy: 0.32, path: function (c, w, h) {
        var m = Math.min(w, h), x = 0.5 * w, y = 0.32 * h;
        for (var k = 0; k < 6; k++) {
          var a = k * Math.PI / 3 - Math.PI / 2;
          paintEllipseSub(c, x + Math.cos(a) * 0.22 * m, y + Math.sin(a) * 0.22 * m, 0.16 * m, 0.1 * m, a);
        }
      } },
      { paint: 'orange', cx: 0.5, cy: 0.32, path: function (c, w, h) {
        var m = Math.min(w, h), x = 0.5 * w, y = 0.32 * h, r = 0.12 * m;
        c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2);
      } }
    ],
    lines: function (c, w, h) {
      var m = Math.min(w, h), x = 0.5 * w, y = 0.32 * h;
      for (var k = 0; k < 5; k++) {
        var a = k * 1.3, rr = (k % 2 ? 0.05 : 0.035) * m, d = 0.012 * m;
        c.moveTo(x + Math.cos(a) * rr + d, y + Math.sin(a) * rr); c.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, d, 0, Math.PI * 2);
      }
    }
  },
  '3x3': {
    w: 3, h: 3, label: 'Ship in the sea', emoji: '\u26F5',
    colors: ['teal', 'red', 'pink', 'lightblue'],
    parts: [
      { paint: 'lightblue', cx: 0.5, cy: 0.3, path: function (c, w, h) { c.rect(0, 0, w, 0.7 * h); } },
      { paint: 'teal', cx: 0.5, cy: 0.85, path: function (c, w, h) {
        c.moveTo(0, 0.68 * h);
        for (var i = 0; i < 6; i++) c.quadraticCurveTo((i + 0.5) / 6 * w, 0.62 * h, (i + 1) / 6 * w, 0.68 * h);
        c.lineTo(w, h); c.lineTo(0, h); c.closePath();
      } },
      { paint: null, cx: 0.52, cy: 0.4, path: function (c, w, h) { c.rect(0.505 * w, 0.14 * h, 0.03 * w, 0.48 * h); } },
      { paint: 'pink', cx: 0.6, cy: 0.42, path: function (c, w, h) {
        c.moveTo(0.555 * w, 0.17 * h); c.lineTo(0.555 * w, 0.58 * h); c.lineTo(0.82 * w, 0.58 * h); c.closePath();
        c.moveTo(0.485 * w, 0.24 * h); c.lineTo(0.485 * w, 0.58 * h); c.lineTo(0.27 * w, 0.58 * h); c.closePath();
      } },
      { paint: 'red', cx: 0.52, cy: 0.68, path: function (c, w, h) {
        c.moveTo(0.16 * w, 0.6 * h); c.lineTo(0.88 * w, 0.6 * h); c.lineTo(0.76 * w, 0.78 * h);
        c.lineTo(0.27 * w, 0.78 * h); c.closePath();
      } }
    ],
    lines: function (c, w, h) {
      // birds
      var bs = [[0.16, 0.16], [0.26, 0.1], [0.8, 0.12]];
      for (var b = 0; b < bs.length; b++) {
        var x = bs[b][0] * w, y = bs[b][1] * h, s = 0.04 * w;
        c.moveTo(x - s, y); c.quadraticCurveTo(x - s * 0.5, y - s * 0.6, x, y);
        c.quadraticCurveTo(x + s * 0.5, y - s * 0.6, x + s, y);
      }
      // portholes
      for (var p = 0; p < 3; p++) {
        var px = (0.38 + p * 0.13) * w, py = 0.68 * h, r = 0.025 * w;
        c.moveTo(px + r, py); c.arc(px, py, r, 0, Math.PI * 2);
      }
      // waves
      for (var wv = 0; wv < 3; wv++) {
        var wy = (0.84 + wv * 0.06) * h, wx = (0.12 + (wv % 2) * 0.3) * w;
        for (var k = 0; k < 2; k++) {
          var sx = wx + k * 0.38 * w;
          c.moveTo(sx, wy); c.quadraticCurveTo(sx + 0.05 * w, wy - 0.03 * h, sx + 0.1 * w, wy);
        }
      }
    }
  }
};

var paintCanvases = [];   // runtime canvases
var paintTubes = [];      // runtime tubes

// ── Init ──
// Called by initGame() after the stock is built, before the first reveal pass.
function paintInitCanvases(lvl) {
  paintCanvases = []; paintTubes = [];
  if (!lvl || !lvl.canvases) return;
  for (var i = 0; i < lvl.canvases.length; i++) {
    var cv = lvl.canvases[i];
    var def = CANVAS_DEFS[cv.size];
    if (!def) continue;
    var r0 = Math.floor(cv.cell / L.cols), c0 = cv.cell % L.cols;
    if (r0 + def.h > L.rows || c0 + def.w > L.cols) continue;
    var cells = [];
    for (var r = 0; r < def.h; r++) for (var c = 0; c < def.w; c++) cells.push((r0 + r) * L.cols + (c0 + c));
    var brushes = [];
    for (var b = 0; b < def.colors.length; b++) brushes.push({ paint: def.colors[b], gone: false, goneT: 0 });
    paintCanvases.push({
      def: def, size: cv.size, r: r0, c: c0, cells: cells,
      need: def.colors.slice(), incoming: {}, colorT: {}, brushes: brushes,
      wiggleT: 0, holdT: 0, leaving: false, leaveT: 0, released: false, done: false
    });
  }
}

// Called at the end of initGame(), once the customers (sortCols) exist.
function paintInitTubes(lvl) {
  paintTubes = [];
  if (!lvl || !lvl.tubes) return;
  for (var i = 0; i < lvl.tubes.length; i++) {
    var t = lvl.tubes[i];
    if (!PAINT_COLORS[t.paint]) continue;
    var lane = Math.max(0, Math.min(sortCols.length - 1, t.lane | 0));
    var customers = [];
    for (var r = 0; r < sortCols[lane].length; r++) if (sortCols[lane][r].type !== 'lock') customers.push(sortCols[lane][r]);
    if (customers.length === 0) continue;
    if (customers.length < PAINT_MIN_ROW) continue;   // no customer behind the front one
    var box = customers[Math.min(customers.length - 1, Math.max(PAINT_MIN_ROW, t.row || PAINT_MIN_ROW) - 1)];
    var slot = 0;
    for (var k = 0; k < paintTubes.length; k++) if (paintTubes[k].box === box) slot++;
    paintTubes.push({ paint: t.paint, lane: lane, box: box, slot: slot, state: 'riding',
      frontT: 0, placed: false, x: 0, y: 0, rot: 0, scale: 1,
      fx: 0, fy: 0, tx: 0, ty: 0, t: 0, target: null });
  }
}

// ── Queries used by the rest of the game ──
function paintCovers(idx) {
  for (var i = 0; i < paintCanvases.length; i++) {
    var cv = paintCanvases[i];
    if (cv.released) continue;
    if (cv.cells.indexOf(idx) >= 0) return true;
  }
  return false;
}

function paintCanvasRect(cv) {
  var pad = 3 * S;
  var x = L.sx + cv.c * (L.bw + L.bg) - pad;
  var y = L.sy + cv.r * (L.bh + L.bg) - pad;
  var w = cv.def.w * L.bw + (cv.def.w - 1) * L.bg + pad * 2;
  var h = cv.def.h * L.bh + (cv.def.h - 1) * L.bg + pad * 2;
  return { x: x, y: y, w: w, h: h };
}

function paintInnerRect(cv) {
  var o = paintCanvasRect(cv), f = 4 * S;
  return { x: o.x + f, y: o.y + f, w: o.w - f * 2, h: o.h - f * 2 };
}

// Tap on a canvas: it wiggles, nothing underneath opens.
function paintTapCanvas(px, py) {
  for (var i = 0; i < paintCanvases.length; i++) {
    var cv = paintCanvases[i];
    if (cv.released) continue;
    var rc = paintCanvasRect(cv);
    if (px >= rc.x && px <= rc.x + rc.w && py >= rc.y && py <= rc.y + rc.h) {
      cv.wiggleT = 1;
      return true;
    }
  }
  return false;
}

// ── Tube helpers ──
function paintVisibleIndex(tube) {
  var col = sortCols[tube.lane], vi = 0;
  for (var r = 0; r < col.length; r++) {
    if (!col[r].vis) continue;
    if (col[r] === tube.box) return vi;
    vi++;
  }
  return -1;
}

function paintTubeSeat(tube, vi) {
  var x = L.sSx + tube.lane * (L.sBw + L.sColGap) + L.sBw / 2;
  var y = getSortBoxY(tube.lane, vi) + L.sBh / 2;
  return { x: x + L.sBw * 0.16 - tube.slot * L.sBw * 0.3, y: y - L.sBh * 0.12 };
}

function paintPartCenter(cv, paint) {
  var ir = paintInnerRect(cv);
  for (var p = 0; p < cv.def.parts.length; p++) {
    var part = cv.def.parts[p];
    if (part.paint === paint) return { x: ir.x + part.cx * ir.w, y: ir.y + part.cy * ir.h };
  }
  return { x: ir.x + ir.w / 2, y: ir.y + ir.h / 2 };
}

function paintFindTarget(paint) {
  for (var i = 0; i < paintCanvases.length; i++) {
    var cv = paintCanvases[i];
    if (cv.leaving || cv.done) continue;
    if (cv.need.indexOf(paint) >= 0 && !cv.incoming[paint]) return cv;
  }
  return null;
}

function paintLaunchTube(tube) {
  tube.state = 'flying';
  tube.t = 0;
  tube.fx = tube.x; tube.fy = tube.y;
  var cv = paintFindTarget(tube.paint);
  tube.target = cv;
  if (cv) {
    cv.incoming[tube.paint] = true;
    var pc = paintPartCenter(cv, tube.paint);
    tube.tx = pc.x; tube.ty = pc.y;
  } else {
    // Nothing needs this colour: it pops up and away.
    tube.tx = tube.x; tube.ty = tube.y - L.sBh * 3;
  }
  sfx.pop();
}

function paintTubeArrive(tube) {
  tube.state = 'done';
  var cv = tube.target;
  var col = PAINT_COLORS[tube.paint];
  spawnBurst(tube.x, tube.y, col.fill, 24);
  if (!cv) { sfx.drop(); return; }
  var ni = cv.need.indexOf(tube.paint);
  if (ni >= 0) cv.need.splice(ni, 1);
  cv.incoming[tube.paint] = false;
  cv.colorT[tube.paint] = 0.001;
  for (var b = 0; b < cv.brushes.length; b++) {
    var br = cv.brushes[b];
    if (br.paint === tube.paint && !br.gone) {
      br.gone = true; br.goneT = 1;
      var bp = paintBrushPos(cv, b);
      spawnBurst(bp.x, bp.y, col.fill, 12);
      break;
    }
  }
  sfx.sort();
}

// ── Per-frame update (called from update()) ──
function paintUpdate() {
  // Tubes
  for (var i = 0; i < paintTubes.length; i++) {
    var tube = paintTubes[i];
    if (tube.state === 'riding') {
      var vi = paintVisibleIndex(tube);
      if (vi < 0) {   // its customer finished before the tube left: go now
        paintLaunchTube(tube);
        continue;
      }
      if (vi < SORT_VISIBLE_ROWS) {
        var seat = paintTubeSeat(tube, vi);
        if (!tube.placed) { tube.x = seat.x; tube.y = seat.y; tube.placed = true; }
        else { tube.x += (seat.x - tube.x) * 0.25; tube.y += (seat.y - tube.y) * 0.25; }
        tube.rot = -0.14 + Math.sin(tick * 0.05 + i) * 0.02;
      } else {
        tube.placed = false;
      }
      if (vi === 0 && tube.placed) {
        tube.frontT++;
        if (tube.frontT >= PAINT_FRONT_DELAY) paintLaunchTube(tube);
      }
    } else if (tube.state === 'flying') {
      tube.t = Math.min(1, tube.t + 1 / PAINT_FLIGHT_FRAMES);
      var e = tube.t < 0.5 ? 2 * tube.t * tube.t : 1 - Math.pow(-2 * tube.t + 2, 2) / 2;
      var arc = Math.sin(tube.t * Math.PI) * L.bh * 1.6;
      tube.x = tube.fx + (tube.tx - tube.fx) * e;
      tube.y = tube.fy + (tube.ty - tube.fy) * e - arc;
      tube.rot = -0.14 + tube.t * Math.PI * 2;
      tube.scale = 1 + Math.sin(tube.t * Math.PI) * 0.6;
      if (!tube.target) tube.scale *= (1 - tube.t * 0.6);
      if (tube.t >= 1) paintTubeArrive(tube);
    }
  }

  // Canvases
  for (var c = paintCanvases.length - 1; c >= 0; c--) {
    var cv = paintCanvases[c];
    if (cv.wiggleT > 0) cv.wiggleT = Math.max(0, cv.wiggleT - 0.05);
    for (var p in cv.colorT) {
      if (cv.colorT[p] > 0 && cv.colorT[p] < 1) cv.colorT[p] = Math.min(1, cv.colorT[p] + 1 / PAINT_COLOR_FRAMES);
    }
    var allGone = true;
    for (var b = 0; b < cv.brushes.length; b++) {
      var br = cv.brushes[b];
      if (br.gone && br.goneT > 0) br.goneT = Math.max(0, br.goneT - 1 / PAINT_BRUSH_FRAMES);
      if (!br.gone || br.goneT > 0) allGone = false;
    }
    var allPainted = true;
    for (var k = 0; k < cv.def.colors.length; k++) if (!(cv.colorT[cv.def.colors[k]] >= 1)) allPainted = false;

    if (!cv.leaving && allGone && allPainted) {
      cv.holdT++;
      if (cv.holdT === 1) {
        var rc = paintCanvasRect(cv);
        spawnConfetti(rc.x + rc.w / 2, rc.y + rc.h / 2, 18);
      }
      if (cv.holdT >= PAINT_HOLD_FRAMES) { cv.leaving = true; cv.leaveT = 0; sfx.complete(); }
    }
    if (cv.leaving) {
      cv.leaveT = Math.min(1, cv.leaveT + 1 / PAINT_LEAVE_FRAMES);
      if (!cv.released && cv.leaveT >= PAINT_RELEASE_AT) {
        cv.released = true;
        updateBoxReveals(true);
      }
      if (cv.leaveT >= 1) paintCanvases.splice(c, 1);
    }
  }

  for (var j = paintTubes.length - 1; j >= 0; j--) if (paintTubes[j].state === 'done') paintTubes.splice(j, 1);
}

// ── Drawing ──
function paintBrushGap(cv) {
  var ir = paintInnerRect(cv);
  return Math.min(L.bw * 0.22, ir.w * 0.5 / cv.brushes.length);
}

function paintBrushPos(cv, b) {
  var ir = paintInnerRect(cv);
  var n = cv.brushes.length;
  return { x: ir.x + ir.w - L.bw * 0.2 - (n - 1 - b) * paintBrushGap(cv), y: ir.y + ir.h - L.bh * 0.36 };
}

// Empty wooden palette lying in the corner, under the brushes.
function drawPalette(cv) {
  var ir = paintInnerRect(cv);
  var n = cv.brushes.length, gap = paintBrushGap(cv);
  var rx = (n - 1) * gap / 2 + L.bw * 0.52, ry = L.bh * 0.3;
  var cx = ir.x + ir.w - L.bw * 0.36 - (n - 1) * gap / 2, cy = ir.y + ir.h - ry - L.bh * 0.03;
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-0.08);
  ctx.beginPath();
  ctx.moveTo(-0.95 * rx, -0.1 * ry);
  ctx.bezierCurveTo(-1.0 * rx, -0.9 * ry, -0.2 * rx, -1.1 * ry, 0.4 * rx, -0.95 * ry);
  ctx.bezierCurveTo(1.05 * rx, -0.8 * ry, 1.1 * rx, 0.7 * ry, 0.45 * rx, 0.95 * ry);
  ctx.bezierCurveTo(-0.1 * rx, 1.1 * ry, -0.6 * rx, 0.95 * ry, -0.55 * rx, 0.5 * ry);
  ctx.quadraticCurveTo(-0.38 * rx, 0.22 * ry, -0.66 * rx, 0.2 * ry);
  ctx.bezierCurveTo(-0.85 * rx, 0.2 * ry, -0.93 * rx, 0.08 * ry, -0.95 * rx, -0.1 * ry);
  ctx.closePath();
  var hr = Math.min(rx, ry) * 0.26, hx = -0.66 * rx, hy = -0.38 * ry;
  ctx.moveTo(hx + hr, hy); ctx.arc(hx, hy, hr, 0, Math.PI * 2);   // thumb hole
  ctx.shadowColor = 'rgba(0,0,0,0.22)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
  var g = ctx.createLinearGradient(0, -ry, 0, ry);
  g.addColorStop(0, '#E6BC85'); g.addColorStop(1, '#B07A43');
  ctx.fillStyle = g; ctx.fill('evenodd');
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#8A5A2B'; ctx.lineWidth = 1.2 * S; ctx.stroke();
  // wood grain
  ctx.strokeStyle = 'rgba(120,75,30,0.25)'; ctx.lineWidth = 0.8 * S;
  ctx.beginPath();
  ctx.moveTo(-0.3 * rx, 0.55 * ry); ctx.quadraticCurveTo(0.2 * rx, 0.35 * ry, 0.7 * rx, 0.5 * ry);
  ctx.moveTo(-0.1 * rx, -0.6 * ry); ctx.quadraticCurveTo(0.3 * rx, -0.75 * ry, 0.75 * rx, -0.5 * ry);
  ctx.stroke();
  ctx.restore();
}

function drawBrushShape(x, y, len, rot, paint, scale, alpha) {
  var col = PAINT_COLORS[paint];
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;
  var th = len * 0.14;
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 3 * S; ctx.shadowOffsetY = 1.5 * S;
  // handle: puffy, in the brush's colour
  var hg = ctx.createLinearGradient(0, -th * 0.7, 0, th * 0.7);
  hg.addColorStop(0, col.fill); hg.addColorStop(0.45, col.fill); hg.addColorStop(1, col.dark);
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.moveTo(len * 0.12, -th * 0.42);
  ctx.bezierCurveTo(-len * 0.05, -th * 0.42, -len * 0.18, -th * 0.72, -len * 0.38, -th * 0.6);
  ctx.bezierCurveTo(-len * 0.56, -th * 0.5, -len * 0.56, th * 0.5, -len * 0.38, th * 0.6);
  ctx.bezierCurveTo(-len * 0.18, th * 0.72, -len * 0.05, th * 0.42, len * 0.12, th * 0.42);
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = col.dark; ctx.lineWidth = 1 * S; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.ellipse(-len * 0.3, -th * 0.28, len * 0.12, th * 0.12, -0.05, 0, Math.PI * 2); ctx.fill();
  // ferrule
  var fg = ctx.createLinearGradient(0, -th, 0, th);
  fg.addColorStop(0, '#F2F2F2'); fg.addColorStop(0.5, '#B9BEC4'); fg.addColorStop(1, '#8D939A');
  ctx.fillStyle = fg;
  ctx.fillRect(len * 0.1, -th * 0.46, len * 0.14, th * 0.92);
  // bristles: plain, unpainted
  ctx.fillStyle = '#F1E2C4';
  ctx.beginPath();
  ctx.moveTo(len * 0.24, -th * 0.46);
  ctx.quadraticCurveTo(len * 0.42, -th * 0.62, len * 0.5, 0);
  ctx.quadraticCurveTo(len * 0.42, th * 0.62, len * 0.24, th * 0.46);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#9C8460'; ctx.lineWidth = 1 * S; ctx.stroke();
  ctx.restore();
}

// Which drawing a colour belongs to (every colour is used by one drawing only).
function paintDrawingFor(paint) {
  for (var size in CANVAS_DEFS) if (CANVAS_DEFS[size].colors.indexOf(paint) >= 0) return size;
  return null;
}

// Tiny icon of the tube's drawing (sun, flower or ship) for the white sticker, in the tube's colour.
function drawStickerIcon(x, y, r, paint) {
  var col = PAINT_COLORS[paint];
  var size = paintDrawingFor(paint);
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = col.fill; ctx.strokeStyle = col.dark; ctx.lineWidth = 0.7 * S; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (size === '2x2') {
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    for (var k = 0; k < 8; k++) {
      var a = k * Math.PI / 4;
      ctx.moveTo(Math.cos(a - 0.26) * r * 0.68, Math.sin(a - 0.26) * r * 0.68);
      ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      ctx.lineTo(Math.cos(a + 0.26) * r * 0.68, Math.sin(a + 0.26) * r * 0.68);
      ctx.closePath();
    }
  } else if (size === '2x3') {
    for (var p = 0; p < 5; p++) {
      var b = p * Math.PI * 2 / 5 - Math.PI / 2;
      paintEllipseSub(ctx, Math.cos(b) * r * 0.5, Math.sin(b) * r * 0.5, r * 0.45, r * 0.3, b);
    }
  } else if (size === '3x3') {
    ctx.moveTo(-r, r * 0.25); ctx.lineTo(r, r * 0.25); ctx.lineTo(r * 0.65, r * 0.8); ctx.lineTo(-r * 0.65, r * 0.8); ctx.closePath();
    ctx.moveTo(r * 0.08, -r); ctx.lineTo(r * 0.08, r * 0.12); ctx.lineTo(r * 0.75, r * 0.12); ctx.closePath();
    ctx.moveTo(-r * 0.08, -r * 0.7); ctx.lineTo(-r * 0.08, r * 0.12); ctx.lineTo(-r * 0.6, r * 0.12); ctx.closePath();
  } else {
    ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
  }
  ctx.fill(); ctx.stroke();
  if (size === '2x3') {   // flower centre
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function drawPaintTube(x, y, len, rot, paint, scale) {
  var col = PAINT_COLORS[paint];
  var th = len * 0.36;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
  // body
  var g = ctx.createLinearGradient(0, -th / 2, 0, th / 2);
  g.addColorStop(0, col.fill); g.addColorStop(0.35, col.fill); g.addColorStop(1, col.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-len * 0.4, -th * 0.42);
  ctx.lineTo(len * 0.2, -th * 0.5);
  ctx.quadraticCurveTo(len * 0.3, -th * 0.5, len * 0.32, -th * 0.22);
  ctx.lineTo(len * 0.32, th * 0.22);
  ctx.quadraticCurveTo(len * 0.3, th * 0.5, len * 0.2, th * 0.5);
  ctx.lineTo(-len * 0.4, th * 0.42);
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = col.dark; ctx.lineWidth = 1 * S; ctx.stroke();
  // label band
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillRect(-len * 0.25, -th * 0.46, len * 0.32, th * 0.92);
  drawStickerIcon(-len * 0.09, 0, th * 0.4, paint);
  // highlight
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-len * 0.38, -th * 0.32, len * 0.16, th * 0.12);
  // crimped end
  var cg = ctx.createLinearGradient(0, -th / 2, 0, th / 2);
  cg.addColorStop(0, '#F4F4F4'); cg.addColorStop(1, '#9CA2A8');
  ctx.fillStyle = cg;
  ctx.fillRect(-len * 0.5, -th * 0.46, len * 0.11, th * 0.92);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.8 * S;
  for (var k = 1; k < 3; k++) {
    ctx.beginPath(); ctx.moveTo(-len * 0.5 + k * len * 0.035, -th * 0.42); ctx.lineTo(-len * 0.5 + k * len * 0.035, th * 0.42); ctx.stroke();
  }
  // nozzle + cap
  ctx.fillStyle = '#B9BEC4';
  ctx.fillRect(len * 0.32, -th * 0.16, len * 0.06, th * 0.32);
  var capG = ctx.createLinearGradient(0, -th * 0.3, 0, th * 0.3);
  capG.addColorStop(0, '#FFFFFF'); capG.addColorStop(1, '#C9CDD2');
  ctx.fillStyle = capG;
  rRect(len * 0.37, -th * 0.3, len * 0.13, th * 0.6, 2 * S); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.stroke();
  ctx.restore();
}

function drawCanvasBody(cv) {
  var rc = paintCanvasRect(cv);
  var ir = paintInnerRect(cv);
  // frame + shadow
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 8 * S; ctx.shadowOffsetY = 4 * S;
  var fg = ctx.createLinearGradient(rc.x, rc.y, rc.x + rc.w, rc.y + rc.h);
  fg.addColorStop(0, '#E8C99A'); fg.addColorStop(1, '#B98B55');
  ctx.fillStyle = fg;
  rRect(rc.x, rc.y, rc.w, rc.h, 4 * S); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#FCFAF4';
  ctx.fillRect(ir.x, ir.y, ir.w, ir.h);

  // sketch: each part back to front — white, then its paint growing from its centre, then outline
  ctx.save();
  ctx.beginPath(); ctx.rect(ir.x, ir.y, ir.w, ir.h); ctx.clip();
  ctx.translate(ir.x, ir.y);
  var parts = cv.def.parts;
  var maxR = Math.sqrt(ir.w * ir.w + ir.h * ir.h);
  for (var p = 0; p < parts.length; p++) {
    var part = parts[p];
    ctx.beginPath(); part.path(ctx, ir.w, ir.h);
    ctx.fillStyle = '#FCFAF4'; ctx.fill();
    var t = part.paint ? (cv.colorT[part.paint] || 0) : 0;
    if (t > 0) {
      ctx.save();
      ctx.beginPath(); ctx.arc(part.cx * ir.w, part.cy * ir.h, maxR * (1 - Math.pow(1 - t, 2)), 0, Math.PI * 2); ctx.clip();
      ctx.beginPath(); part.path(ctx, ir.w, ir.h);
      ctx.fillStyle = PAINT_COLORS[part.paint].fill; ctx.fill();
      ctx.restore();
    }
    ctx.beginPath(); part.path(ctx, ir.w, ir.h);
    ctx.strokeStyle = PAINT_SKETCH; ctx.lineWidth = 1.6 * S; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.stroke();
  }
  if (cv.def.lines) {
    ctx.beginPath(); cv.def.lines(ctx, ir.w, ir.h);
    ctx.strokeStyle = PAINT_SKETCH; ctx.lineWidth = 1.4 * S; ctx.stroke();
  }
  ctx.restore();

  // empty palette + brushes in the corner
  drawPalette(cv);
  var blen = L.bw * 0.78;
  for (var b = 0; b < cv.brushes.length; b++) {
    var br = cv.brushes[b];
    if (br.gone && br.goneT <= 0) continue;
    var bp = paintBrushPos(cv, b);
    var sc = 1, al = 1;
    if (br.gone) { sc = 1 + (1 - br.goneT) * 0.6; al = br.goneT; }
    drawBrushShape(bp.x, bp.y, blen, -0.95, br.paint, sc, al);
  }
}

function drawOneCanvas(cv) {
  var rc = paintCanvasRect(cv);
  var cx = rc.x + rc.w / 2, cy = rc.y + rc.h / 2;
  ctx.save();
  var rot = 0, sc = 1, dy = 0, al = 1;
  if (cv.wiggleT > 0) rot = Math.sin(cv.wiggleT * Math.PI * 4) * 0.035 * cv.wiggleT;
  if (cv.holdT > 0 && !cv.leaving) sc = 1 + Math.sin(Math.min(1, cv.holdT / PAINT_HOLD_FRAMES) * Math.PI) * 0.05;
  if (cv.leaving) {
    var t = cv.leaveT;
    dy = -t * t * H * 0.55;
    rot = Math.sin(t * Math.PI * 3) * 0.12 * (1 - t);
    sc = 1 + Math.sin(Math.min(1, t * 2) * Math.PI / 2) * 0.12 - t * 0.35;
    al = 1 - Math.max(0, (t - 0.45) / 0.55);
  }
  ctx.globalAlpha = Math.max(0, al);
  ctx.translate(cx, cy + dy); ctx.rotate(rot); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
  drawCanvasBody(cv);
  ctx.restore();
}

// Called from frame() right after drawStock(): canvases lying on the grid.
function drawPaintCanvases() {
  for (var i = 0; i < paintCanvases.length; i++) if (!paintCanvases[i].leaving) drawOneCanvas(paintCanvases[i]);
}

// Called from frame() after drawSortArea(): tubes on customers, flying tubes, soaring canvases.
function drawPaintTopLayer() {
  var tlen = L.sBw * 0.6;
  for (var i = 0; i < paintTubes.length; i++) {
    var tube = paintTubes[i];
    if (tube.state === 'riding' && tube.placed) drawPaintTube(tube.x, tube.y, tlen, tube.rot, tube.paint, 1);
  }
  for (var c = 0; c < paintCanvases.length; c++) if (paintCanvases[c].leaving) drawOneCanvas(paintCanvases[c]);
  for (var j = 0; j < paintTubes.length; j++) {
    var ft = paintTubes[j];
    if (ft.state === 'flying') drawPaintTube(ft.x, ft.y, tlen, ft.rot, ft.paint, ft.scale);
  }
}
