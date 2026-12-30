// ============================================================
// fountain.js — Fountain (prototype)
//
// A Fountain is a 2x2 cover that sits on top of four grid cells.
// The cells under it are hidden: they cannot be tapped and they block
// the path to the bottom, like a wall.
//
// Every box the player opens next to the Fountain (sharing an edge
// with one of its four cells) feeds it:
//   picks 1-3  fill its three tiers with regular water, bottom first;
//   pick 4     activates it: it shines like a rainbow, cycles through
//              the colours and settles on the level's MOST POPULAR
//              colour, then overflows: the water paints one box of the
//              RAREST colour (and that box's customers) into the
//              popular colour. Then the Fountain is gone and the four
//              cells under it are uncovered.
//
// Colour counts use the boxes still to open (on the board and in
// tunnels). The rarest colour must have a box on the board to paint;
// an uncovered box is preferred, then the row furthest from the conveyor
// (the top of the grid), then the box nearest the Fountain. A box of M
// marbles with sort cap C moves M/C customers (rounded the same way
// the level builds them) from the rare colour to the popular one.
//
// Level data: fountains: [{ r, c }] — the top-left cell of each
// Fountain, at most 3 per level, no overlaps.
// ============================================================

var FOUNTAIN_MAX = 3;
var FOUNTAIN_LAYERS = 3;
var FOUNTAIN_RAINBOW_FRAMES = 70;   // rainbow shine
var FOUNTAIN_CHOOSE_FRAMES = 55;    // colour cycling, settles on the popular colour
var FOUNTAIN_DROP_FRAMES = 34;      // one water blob's flight
var FOUNTAIN_CUSTOMER_STAGGER = 8;  // frames between customer blobs
var FOUNTAIN_FADE_FRAMES = 30;
var FOUNTAIN_LAYER_FILL_SPEED = 0.045;

var fountains = [];
var fountainDrops = [];      // { fx, fy, tx, ty, t, delay, ci, onArrive }
var fountainColorTotals = []; // regular marbles per colour for the whole level

// ── Cover helpers ──
function fountainCells(f) {
  var a = f.r * L.cols + f.c;
  return [a, a + 1, a + L.cols, a + L.cols + 1];
}

function fountainCoversCell(idx) {
  for (var i = 0; i < fountains.length; i++) {
    var f = fountains[i];
    if (f.state === 'gone') continue;
    var r = Math.floor(idx / L.cols), c = idx % L.cols;
    if (r >= f.r && r <= f.r + 1 && c >= f.c && c <= f.c + 1) return true;
  }
  return false;
}

function fountainIsNeighbour(f, idx) {
  var r = Math.floor(idx / L.cols), c = idx % L.cols;
  var inRows = r >= f.r && r <= f.r + 1;
  var inCols = c >= f.c && c <= f.c + 1;
  if (inRows && (c === f.c - 1 || c === f.c + 2)) return true;
  if (inCols && (r === f.r - 1 || r === f.r + 2)) return true;
  return false;
}

// Valid list of fountains from level data (in-grid, no overlap, max 3).
function fountainSanitize(list) {
  var out = [];
  if (!list) return out;
  for (var i = 0; i < list.length && out.length < FOUNTAIN_MAX; i++) {
    var p = list[i];
    if (!p || p.r < 0 || p.c < 0 || p.r > 5 || p.c > 5) continue;
    var clash = false;
    for (var j = 0; j < out.length; j++) {
      if (Math.abs(out[j].r - p.r) < 2 && Math.abs(out[j].c - p.c) < 2) { clash = true; break; }
    }
    if (!clash) out.push({ r: p.r, c: p.c });
  }
  return out;
}

// ── Init (called by initGame before the first reveal pass) ──
function fountainInit(lvl, colorTotals) {
  fountains = []; fountainDrops = [];
  fountainColorTotals = colorTotals ? colorTotals.slice() : [];
  var list = fountainSanitize(lvl && lvl.fountains);
  for (var i = 0; i < list.length; i++) {
    fountains.push({ r: list[i].r, c: list[i].c, filled: 0, layerT: [0, 0, 0],
      state: 'fill', t: 0, readyT: 0, shakeT: 0, ci: -1, fadeT: 0, pending: 0, splashT: 0 });
  }
}

// Optional fixed customer order from level data (`customerOrder`: colour
// indices, front first, dealt across the 4 columns in turn). Applied only if
// it has exactly the customers the level needs; returns false otherwise so
// initGame shuffles as usual (levels made in the editor have none).
function fountainApplyCustomerOrder(lvl, customers) {
  var order = lvl && lvl.customerOrder;
  if (!order || order.length !== customers.length) return false;
  var need = [], have = [];
  for (var c = 0; c < NUM_COLORS; c++) { need.push(0); have.push(0); }
  for (var i = 0; i < customers.length; i++) need[customers[i].ci]++;
  for (var k = 0; k < order.length; k++) {
    if (order[k] < 0 || order[k] >= NUM_COLORS) return false;
    have[order[k]]++;
  }
  for (var c2 = 0; c2 < NUM_COLORS; c2++) if (need[c2] !== have[c2]) return false;
  for (var j = 0; j < customers.length; j++) customers[j].ci = order[j];
  return true;
}

// ── Tap hook (called by handleTap after a box opens) ──
function fountainOnBoxOpened(idx) {
  for (var i = 0; i < fountains.length; i++) {
    var f = fountains[i];
    if (f.state !== 'fill' || !fountainIsNeighbour(f, idx)) continue;
    var b = stock[idx];
    fountainSpawnSpray(b.x + L.bw / 2, b.y + L.bh / 2, f);
    if (f.filled < FOUNTAIN_LAYERS) {
      f.filled++;
      f.shakeT = 0.6;
      sfx.sort();
    } else {
      f.state = 'rainbow'; f.t = 0; f.shakeT = 0.8;
      sfx.complete();
    }
  }
}

// A few water droplets hop from the opened box into the fountain.
function fountainSpawnSpray(x, y, f) {
  var g = fountainGeom(f);
  for (var p = 0; p < 6; p++) {
    fountainDrops.push({ fx: x, fy: y, tx: g.cx + (Math.random() - 0.5) * g.w * 0.4, ty: g.y + g.h * 0.45,
      t: 0, delay: p * 3, ci: -1, size: 0.55, onArrive: null });
  }
}

// ── Colour choice ──
function fountainMarblesInBox(b) {
  return Math.max(0, (b.remaining || 0) - (b.blockerCount || 0));
}

function fountainPaintable(b, idx) {
  if (!b || b.empty || b.isWall || b.isTunnel || b.used || b.spawning) return false;
  if (b.fountainHold) return false;
  return true;
}

function fountainPick(f) {
  var boxes = [], onBoard = [], visible = [];
  for (var c = 0; c < NUM_COLORS; c++) { boxes.push(0); onBoard.push(0); visible.push(0); }
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    if (b.isTunnel) {
      var tc = b.tunnelContents || [];
      for (var k = 0; k < tc.length; k++) if (tc[k].ci < NUM_COLORS) boxes[tc[k].ci]++;
      continue;
    }
    if (!fountainPaintable(b, i)) continue;
    boxes[b.ci]++; onBoard[b.ci]++;
    if (!fountainCoversCell(i)) visible[b.ci]++;
  }
  var rare = -1, pop = -1;
  for (var c2 = 0; c2 < NUM_COLORS; c2++) {
    if (boxes[c2] > 0 && (pop < 0 || boxes[c2] > boxes[pop])) pop = c2;
  }
  // Ties for rarest: prefer a colour with a box the player can see.
  for (var c3 = 0; c3 < NUM_COLORS; c3++) {
    if (c3 === pop || onBoard[c3] === 0) continue;
    if (rare < 0 || boxes[c3] < boxes[rare] ||
        (boxes[c3] === boxes[rare] && visible[c3] > 0 && visible[rare] === 0)) rare = c3;
  }
  if (pop < 0 || rare < 0) return null;

  // Rare box: uncovered first, then the row furthest from the conveyor
  // (the top row), then the one nearest the fountain.
  var g = fountainGeom(f), best = -1, bestScore = 0;
  for (var j = 0; j < stock.length; j++) {
    var bj = stock[j];
    if (!fountainPaintable(bj, j) || bj.ci !== rare) continue;
    var dx = bj.x + L.bw / 2 - g.cx, dy = bj.y + L.bh / 2 - (g.y + g.h / 2);
    var score = Math.sqrt(dx * dx + dy * dy) + Math.floor(j / L.cols) * 1000 + (fountainCoversCell(j) ? 100000 : 0);
    if (best < 0 || score < bestScore) { best = j; bestScore = score; }
  }
  if (best < 0) return null;
  return { rare: rare, pop: pop, boxIdx: best };
}

// Customers to repaint, front-most first; plus how many to add / drop.
function fountainPlanCustomers(rare, pop, marbles) {
  var cap = SORT_CAP > 0 ? SORT_CAP : 1;
  var tr = fountainColorTotals[rare] || 0, tp = fountainColorTotals[pop] || 0;
  var kR = Math.ceil(tr / cap) - Math.ceil(Math.max(0, tr - marbles) / cap);
  var kP = Math.ceil((tp + marbles) / cap) - Math.ceil(tp / cap);
  fountainColorTotals[rare] = Math.max(0, tr - marbles);
  fountainColorTotals[pop] = tp + marbles;

  var cands = [];
  for (var c = 0; c < sortCols.length; c++) {
    var vi = 0;
    for (var r = 0; r < sortCols[c].length; r++) {
      var cu = sortCols[c][r];
      if (!cu.vis) continue;
      if (cu.type !== 'lock' && cu.ci === rare && cu.filled === 0 && !cu.fountainHold) cands.push({ cu: cu, col: c, vi: vi });
      vi++;
    }
  }
  cands.sort(function (a, b) { return a.vi - b.vi || a.col - b.col; });
  var repaint = cands.slice(0, Math.min(kR, kP, cands.length));
  var drop = cands.slice(repaint.length, repaint.length + Math.max(0, kR - kP));
  return { repaint: repaint, drop: drop, add: Math.max(0, kP - kR) };
}

function fountainCustomerPos(col, vi) {
  var row = Math.min(vi, SORT_VISIBLE_ROWS);
  return { x: L.sSx + col * (L.sBw + L.sColGap) + L.sBw / 2, y: getSortBoxY(col, row) + L.sBh / 2 };
}

// ── Overflow: send the coloured water ──
function fountainOverflow(f, pick) {
  var g = fountainGeom(f);
  var box = stock[pick.boxIdx];
  box.fountainHold = true;
  var plan = fountainPlanCustomers(pick.rare, pick.pop, fountainMarblesInBox(box));
  f.pending = 1 + plan.repaint.length;

  for (var i = 0; i < plan.repaint.length; i++) plan.repaint[i].cu.fountainHold = true;

  var topX = g.cx, topY = g.y + g.h * 0.18;
  fountainDrops.push({ fx: topX, fy: topY, tx: box.x + L.bw / 2, ty: box.y + L.bh / 2, t: 0, delay: 0,
    ci: pick.pop, size: 1.4, onArrive: function () {
      box.ci = pick.pop; box.fountainHold = false; box.popT = 1; box.shakeT = 0.3;
      if (box.revealed) box.revealT = 0;
      fountainSplash(box.x + L.bw / 2, box.y + L.bh / 2, pick.pop, 26);
      sfx.pop();
      f.pending--;
    } });

  for (var k = 0; k < plan.repaint.length; k++) {
    (function (entry, n) {
      var pos = fountainCustomerPos(entry.col, entry.vi);
      fountainDrops.push({ fx: topX, fy: topY, tx: pos.x, ty: pos.y, t: 0,
        delay: FOUNTAIN_DROP_FRAMES * 0.6 + n * FOUNTAIN_CUSTOMER_STAGGER, ci: pick.pop, size: 1.0,
        onArrive: function () {
          entry.cu.ci = pick.pop; entry.cu.fountainHold = false; entry.cu.shineT = 1; entry.cu.squishT = 1;
          fountainSplash(pos.x, pos.y, pick.pop, 14);
          sfx.sort();
          f.pending--;
        } });
    })(plan.repaint[k], k);
  }

  // Uneven marble counts: drop surplus rare customers / add popular ones.
  for (var d = 0; d < plan.drop.length; d++) {
    var arr = sortCols[plan.drop[d].col];
    var at = arr.indexOf(plan.drop[d].cu);
    if (at >= 0) arr.splice(at, 1);
  }
  for (var a = 0; a < plan.add; a++) {
    var shortest = 0;
    for (var c = 1; c < sortCols.length; c++) if (sortCols[c].length < sortCols[shortest].length) shortest = c;
    sortCols[shortest].push({ ci: pick.pop, filled: 0, popT: 0, vis: true, shineT: 1, squishT: 0 });
  }
}

function fountainSplash(x, y, ci, n) {
  var col = ci >= 0 ? COLORS[ci] : null;
  for (var p = 0; p < n; p++) {
    var a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 4;
    particles.push({ x: x, y: y, vx: Math.cos(a) * sp * S, vy: Math.sin(a) * sp * S - 2 * S,
      r: (2 + Math.random() * 3.5) * S,
      color: col ? (Math.random() > 0.4 ? col.fill : col.light) : (Math.random() > 0.5 ? '#A8E8FF' : '#E4F8FF'),
      life: 1, decay: 0.02 + Math.random() * 0.02, grav: true });
  }
}

function fountainRemove(f) {
  f.state = 'gone';
  var g = fountainGeom(f);
  spawnBurst(g.cx, g.y + g.h / 2, '#B4EAFF', 22);
  spawnConfetti(g.cx, g.y + g.h / 2, 18);
  updateBoxReveals(true);
}

// ── Per-frame update (called from update()) ──
function fountainUpdate() {
  for (var i = 0; i < fountains.length; i++) {
    var f = fountains[i];
    if (f.state === 'gone') continue;
    if (f.shakeT > 0) f.shakeT = Math.max(0, f.shakeT - 0.04);
    for (var l = 0; l < FOUNTAIN_LAYERS; l++) {
      var target = (l < f.filled) ? 1 : 0;
      if (f.layerT[l] < target) f.layerT[l] = Math.min(1, f.layerT[l] + FOUNTAIN_LAYER_FILL_SPEED);
    }
    if (f.state === 'fill') {
      f.readyT = f.filled >= FOUNTAIN_LAYERS && f.layerT[FOUNTAIN_LAYERS - 1] >= 1 ? Math.min(1, f.readyT + 0.05) : 0;
    } else if (f.state === 'rainbow') {
      f.t++;
      if (f.t % 6 === 0) { var g = fountainGeom(f); spawnBurst(g.cx + (Math.random() - 0.5) * g.w * 0.7, g.y + Math.random() * g.h * 0.8, 'hsl(' + (f.t * 9 % 360) + ',95%,65%)', 3); }
      if (f.t >= FOUNTAIN_RAINBOW_FRAMES) {
        f.state = 'choose'; f.t = 0;
        f.pick = fountainPick(f);
        if (f.pick) { stock[f.pick.boxIdx].fountainHold = true; }
      }
    } else if (f.state === 'choose') {
      f.t++;
      // Cycle the colours, slowing down, and land on the popular one.
      var steps = [0, 4, 8, 12, 16, 21, 27, 34, 42];
      var seen = 0;
      for (var s = 0; s < steps.length; s++) if (f.t >= steps[s]) seen = s;
      if (f.pick) {
        var left = steps.length - 1 - seen;
        f.ci = left === 0 ? f.pick.pop : (f.pick.pop + left * 3) % NUM_COLORS;
        if (steps.indexOf(f.t) >= 0) sfx.drop();
      }
      if (f.t >= FOUNTAIN_CHOOSE_FRAMES) {
        if (f.pick) {
          stock[f.pick.boxIdx].fountainHold = false;
          f.state = 'pour'; f.t = 0; f.splashT = 1;
          fountainOverflow(f, f.pick);
          sfx.complete();
        } else {
          f.state = 'fade'; f.fadeT = 1;
        }
      }
    } else if (f.state === 'pour') {
      f.t++;
      if (f.t % 4 === 0) {
        var gp = fountainGeom(f);
        fountainSplash(gp.cx + (Math.random() - 0.5) * gp.w * 0.6, gp.y + gp.h * 0.35, f.ci, 2);
      }
      if (f.pending <= 0) { f.state = 'fade'; f.fadeT = 1; }
    } else if (f.state === 'fade') {
      f.fadeT = Math.max(0, f.fadeT - 1 / FOUNTAIN_FADE_FRAMES);
      if (f.fadeT <= 0) fountainRemove(f);
    }
  }

  for (var d = fountainDrops.length - 1; d >= 0; d--) {
    var dr = fountainDrops[d];
    if (dr.delay > 0) { dr.delay--; continue; }
    dr.t = Math.min(1, dr.t + 1 / FOUNTAIN_DROP_FRAMES);
    if (dr.t >= 1) {
      fountainDrops.splice(d, 1);
      if (dr.onArrive) dr.onArrive();
    }
  }
}

// ── Geometry ──
function fountainGeom(f) {
  var a = stock[f.r * L.cols + f.c];
  var w = 2 * L.bw + L.bg, h = 2 * L.bh + L.bg;
  return { x: a.x, y: a.y, w: w, h: h, cx: a.x + w / 2 };
}

// ── Drawing ──
var FOUNTAIN_STONE = { body: '#A3A6AB', dark: '#6C7077', rim: '#CDD0D4' };
var FOUNTAIN_BUSH = { base: '#1F5E2B', mid: '#2C7536', light: '#3D8C45', dark: '#164A21' };

// Leafy bush filling the 2x2 cover; clumps are placed the same way every frame.
function drawFountainBush(f, x, y, w, h) {
  var seed = f.r * 7 + f.c + 1;
  function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 6 * S; ctx.shadowOffsetY = 3 * S;
  ctx.fillStyle = FOUNTAIN_BUSH.dark; rRect(x, y, w, h, 14 * S); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // bumpy outline: leaf clumps along the edge
  var r0 = Math.min(w, h) * 0.085, n = 9;
  for (var s = 0; s < n; s++) {
    var t = (s + 0.5) / n;
    var pts = [[x + w * t, y + r0 * 0.8], [x + w * t, y + h - r0 * 0.8], [x + r0 * 0.8, y + h * t], [x + w - r0 * 0.8, y + h * t]];
    for (var q = 0; q < 4; q++) {
      ctx.fillStyle = FOUNTAIN_BUSH.base;
      ctx.beginPath(); ctx.arc(pts[q][0], pts[q][1], r0 * (0.9 + rnd() * 0.3), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = FOUNTAIN_BUSH.base; rRect(x + r0 * 0.6, y + r0 * 0.6, w - r0 * 1.2, h - r0 * 1.2, 10 * S); ctx.fill();
  // leaf clumps: shadow, body, highlight
  for (var i = 0; i < 34; i++) {
    var cxp = x + r0 + rnd() * (w - r0 * 2), cyp = y + r0 + rnd() * (h - r0 * 2), cr = r0 * (0.55 + rnd() * 0.5);
    ctx.fillStyle = FOUNTAIN_BUSH.dark;
    ctx.beginPath(); ctx.arc(cxp + cr * 0.15, cyp + cr * 0.25, cr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = (i % 3 === 0) ? FOUNTAIN_BUSH.light : FOUNTAIN_BUSH.mid;
    ctx.beginPath(); ctx.arc(cxp, cyp, cr * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.arc(cxp - cr * 0.3, cyp - cr * 0.3, cr * 0.35, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function fountainTierColors(f, layer) {
  // Returns { body, dark, rim, inner } for one tier, or the plain water look while filling.
  if (f.state === 'rainbow' || (f.state === 'choose' && !f.pick)) {
    var hue = (tick * 6 + layer * 70) % 360;
    return { body: 'hsl(' + hue + ',90%,62%)', dark: 'hsl(' + hue + ',80%,42%)', rim: 'hsl(' + ((hue + 40) % 360) + ',95%,78%)', inner: 'hsl(' + ((hue + 120) % 360) + ',90%,70%)' };
  }
  if ((f.state === 'choose' || f.state === 'pour' || f.state === 'fade') && f.ci >= 0) {
    var c = COLORS[f.ci];
    return { body: c.fill, dark: c.dark, rim: c.light, inner: c.light };
  }
  // Pale sky-blue water, clearly lighter than the blue marbles (#4A9FFF).
  return { body: '#A8E8FF', dark: '#62C3EC', rim: '#E4F8FF', inner: '#C6F0FF' };
}

// flood 0..1: water pouring over the rim and down the stone until the tier is
// covered; sheet 0..1: the thin water layer resting in the bowl.
function drawFountainTier(cx, bottomY, w, h, gold, water, flood, sheet, wave) {
  var ry = w * 0.13;
  var topY = bottomY - h;
  // body (grey stone)
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, topY);
  ctx.lineTo(cx - w * 0.44, bottomY);
  ctx.ellipse(cx, bottomY, w * 0.44, ry * 0.9, 0, Math.PI, 0, true);
  ctx.lineTo(cx + w / 2, topY);
  ctx.closePath();
  var g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  g.addColorStop(0, gold.dark); g.addColorStop(0.35, gold.body); g.addColorStop(0.65, gold.body); g.addColorStop(1, gold.dark);
  ctx.fillStyle = g; ctx.fill();
  // stone courses and a few pits
  ctx.save(); ctx.clip();
  ctx.strokeStyle = 'rgba(60,62,66,0.35)'; ctx.lineWidth = 1 * S;
  ctx.beginPath(); ctx.moveTo(cx - w / 2, topY + h * 0.55); ctx.lineTo(cx + w / 2, topY + h * 0.55); ctx.stroke();
  for (var bk = 1; bk < 4; bk++) {
    var kx = cx - w / 2 + w * bk / 4 + ((bk % 2) ? w * 0.06 : -w * 0.04);
    ctx.beginPath(); ctx.moveTo(kx, topY + h * 0.55); ctx.lineTo(kx, bottomY + ry); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(70,72,76,0.35)';
  for (var pt = 0; pt < 5; pt++) {
    ctx.beginPath(); ctx.arc(cx - w * 0.38 + w * 0.19 * pt, topY + h * (0.3 + 0.12 * (pt % 2)), 0.9 * S, 0, Math.PI * 2); ctx.fill();
  }
  // overflow: a sheet of water running down from the rim, wavy leading edge
  if (flood > 0 && water) {
    var wy = topY - ry + (h + ry * 3) * Math.min(1, flood);
    var wg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    wg.addColorStop(0, water.dark); wg.addColorStop(0.4, water.body); wg.addColorStop(0.6, water.body); wg.addColorStop(1, water.dark);
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(cx - w, topY - ry * 2);
    ctx.lineTo(cx + w, topY - ry * 2);
    for (var sx = 12; sx >= 0; sx--) {
      var px = cx - w / 2 + w * sx / 12;
      ctx.lineTo(px, wy + Math.sin(sx * 1.3 + wave) * ry * 0.25);
    }
    ctx.closePath(); ctx.fill();
    // falling streaks + shine
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1 * S;
    for (var st = 0; st < 4; st++) {
      var sxp = cx - w * 0.33 + w * 0.22 * st, off = ((wave * 3 + st * 0.37) % 1) * h * 0.4;
      ctx.beginPath(); ctx.moveTo(sxp, topY + off); ctx.lineTo(sxp, Math.min(wy, topY + off + h * 0.35)); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(cx - w * 0.3, topY, w * 0.07, Math.max(0, wy - topY));
  }
  ctx.restore();

  // scalloped band under the rim (water once the tier is covered)
  ctx.fillStyle = (flood >= 1 && water) ? water.rim : gold.rim;
  var bumps = 7;
  for (var b = 0; b < bumps; b++) {
    var bx = cx - w / 2 + w * (b + 0.5) / bumps;
    ctx.beginPath(); ctx.arc(bx, topY + ry * 0.55, w / bumps * 0.42, 0, Math.PI); ctx.fill();
  }

  // rim + bowl
  ctx.beginPath(); ctx.ellipse(cx, topY, w / 2, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = gold.rim; ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx, topY, w * 0.42, ry * 0.7, 0, 0, Math.PI * 2);
  ctx.fillStyle = gold.dark; ctx.fill();
  // a thin sheet of water in the bowl: the fountain is mostly dry
  if (sheet > 0 && water) {
    var k = Math.min(1, sheet);
    ctx.save(); ctx.globalAlpha *= 0.4 + 0.6 * k;
    ctx.beginPath(); ctx.ellipse(cx, topY + ry * 0.08, w * 0.4 * k, ry * 0.6 * k, 0, 0, Math.PI * 2);
    ctx.fillStyle = water.body; ctx.fill();
    ctx.strokeStyle = water.rim; ctx.lineWidth = 1 * S; ctx.stroke();
    ctx.restore();
  }
  if (sheet >= 1 && flood <= 0 && water) {
    // thin trickle over the lip
    ctx.strokeStyle = water.body; ctx.lineWidth = 1.4 * S; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx + w * 0.3, topY + ry * 0.5);
    ctx.quadraticCurveTo(cx + w * 0.47, topY + ry * 0.9, cx + w * 0.44, topY + h * 0.6 + Math.sin(wave) * ry * 0.1); ctx.stroke();
  }
  if (sheet >= 1 && water) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.2 * S;
    var rp = (wave * 0.15) % 1;
    ctx.beginPath(); ctx.ellipse(cx, topY, w * 0.42 * rp, ry * 0.7 * rp, 0, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawFountainBody(f) {
  var g = fountainGeom(f);
  var alpha = f.state === 'fade' ? f.fadeT : 1;
  var scale = 1;
  if (f.state === 'fade') scale = 1 + (1 - f.fadeT) * 0.15;
  if (f.state === 'rainbow') scale = 1 + Math.sin(f.t * 0.35) * 0.02;
  if (f.state === 'fill' && f.readyT > 0) scale = 1 + Math.sin(tick * 0.12) * 0.025 * f.readyT;
  var ox = f.shakeT > 0 ? Math.sin(f.shakeT * 30) * 4 * S * f.shakeT : 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(g.cx + ox, g.y + g.h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-g.cx, -(g.y + g.h / 2));

  // Base: a thick, dark garden bush (darker than every marble green)
  var pad = 1 * S, x = g.x + pad, y = g.y + pad, w = g.w - pad * 2, h = g.h - pad * 2;
  var inset = 5 * S;
  drawFountainBush(f, x, y, w, h);

  // Rainbow / ready glow
  if (f.state === 'rainbow' || (f.state === 'fill' && f.readyT > 0)) {
    var glowA = f.state === 'rainbow' ? 0.55 : 0.25 * f.readyT * (0.6 + 0.4 * Math.sin(tick * 0.12));
    var rg = ctx.createRadialGradient(g.cx, g.y + g.h * 0.5, 2 * S, g.cx, g.y + g.h * 0.5, g.w * 0.6);
    var hue = (tick * 6) % 360;
    rg.addColorStop(0, f.state === 'rainbow' ? 'hsla(' + hue + ',100%,80%,' + glowA + ')' : 'rgba(255,255,255,' + glowA + ')');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg; rRect(x + inset, y + inset, w - inset * 2, h - inset * 2, 7 * S); ctx.fill();
  }

  // Shadow under the fountain
  ctx.fillStyle = 'rgba(8,30,12,0.45)';
  ctx.beginPath(); ctx.ellipse(g.cx, g.y + g.h * 0.86, g.w * 0.38, g.w * 0.07, 0, 0, Math.PI * 2); ctx.fill();

  // Tiers, bottom to top
  var gold = FOUNTAIN_STONE;   // grey stone tiers (name kept from the gold version)
  var widths = [0.74, 0.56, 0.38], heights = [0.15, 0.14, 0.13];
  var bottomY = g.y + g.h * 0.85;
  var wave = tick * 0.12;
  for (var l = 0; l < FOUNTAIN_LAYERS; l++) {
    var tw = g.w * widths[l], th = g.h * heights[l];
    var water = fountainTierColors(f, l);
    var flood = (f.state === 'fill') ? f.layerT[l] : 1;   // pick n floods tier n from the bottom
    drawFountainTier(g.cx, bottomY, tw, th, gold, water, flood, 1, wave + l);
    bottomY = bottomY - th + tw * 0.13 * 0.25;
    // stem between tiers
    if (l < FOUNTAIN_LAYERS - 1) {
      var sw = g.w * widths[l + 1] * 0.32, sh = g.h * 0.035;
      ctx.fillStyle = gold.body; ctx.fillRect(g.cx - sw / 2, bottomY - sh, sw, sh + 1);
      bottomY -= sh;
    }
  }

  // Marble floating on a thin water jet above the top tier
  var jc = fountainTierColors(f, 2);
  var cyb = bottomY - g.h * 0.005;
  var mr = g.w * 0.075;
  var bob = Math.sin(tick * 0.08 + f.c) * g.h * 0.012;
  var my = cyb - g.h * 0.05 - mr + bob;
  ctx.strokeStyle = jc.rim; ctx.lineWidth = 1.6 * S; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(g.cx, cyb); ctx.lineTo(g.cx, my + mr * 0.6); ctx.stroke();
  fountainDrawMarble(f, g.cx, my, mr);

  // Water spills off the marble once it flows
  if (f.state === 'pour' || f.state === 'rainbow' || (f.state === 'choose')) {
    var jh = g.h * (f.state === 'pour' ? 0.12 : 0.06) * (0.85 + 0.15 * Math.sin(tick * 0.4));
    ctx.strokeStyle = jc.rim; ctx.lineWidth = 3 * S; ctx.lineCap = 'round';
    for (var j = -1; j <= 1; j += 2) {
      ctx.beginPath();
      ctx.moveTo(g.cx + j * mr * 0.6, my - mr * 0.4);
      ctx.quadraticCurveTo(g.cx + j * g.w * 0.14, my - mr - jh, g.cx + j * g.w * 0.2, cyb + g.h * 0.02);
      ctx.stroke();
    }
  }

  // Progress pips: 3 tiers + the activation tap
  if (f.state === 'fill') {
    var pr = 3.2 * S, py = g.y + g.h - 9 * S;
    for (var p = 0; p < FOUNTAIN_LAYERS + 1; p++) {
      var px = g.cx + (p - 1.5) * pr * 3;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2);
      if (p < f.filled) ctx.fillStyle = '#C6F0FF';
      else if (p === FOUNTAIN_LAYERS && f.readyT > 0) ctx.fillStyle = 'hsl(' + (tick * 6 % 360) + ',95%,70%)';
      else ctx.fillStyle = 'rgba(0,35,10,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1 * S; ctx.stroke();
    }
  }
  ctx.restore();
}

// Floating marble: grey stone (like the tiers) while filling, rainbow when activated,
// then the chosen colour.
function fountainDrawMarble(f, x, y, r) {
  var light, mid, dark;
  if (f.state === 'rainbow' || (f.state === 'choose' && !f.pick)) {
    var hue = (tick * 8) % 360;
    light = 'hsl(' + hue + ',100%,85%)'; mid = 'hsl(' + hue + ',90%,60%)'; dark = 'hsl(' + ((hue + 60) % 360) + ',80%,40%)';
  } else if (f.ci >= 0 && f.state !== 'fill') {
    light = COLORS[f.ci].light; mid = COLORS[f.ci].fill; dark = COLORS[f.ci].dark;
  } else {
    light = FOUNTAIN_STONE.rim; mid = FOUNTAIN_STONE.body; dark = FOUNTAIN_STONE.dark;
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 3 * S; ctx.shadowOffsetY = 1.5 * S;
  var gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  gr.addColorStop(0, light); gr.addColorStop(0.55, mid); gr.addColorStop(1, dark);
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.4, r * 0.28, r * 0.18, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Called from frame() right after drawStock(): covers the four cells.
function drawFountains() {
  for (var i = 0; i < fountains.length; i++) {
    if (fountains[i].state !== 'gone') drawFountainBody(fountains[i]);
  }
}

// Called from frame() after drawSortArea(): flying water.
function drawFountainFX() {
  for (var d = 0; d < fountainDrops.length; d++) {
    var dr = fountainDrops[d];
    if (dr.delay > 0) continue;
    var t = dr.t;
    var arc = Math.sin(t * Math.PI) * Math.max(40 * S, Math.abs(dr.ty - dr.fy) * 0.35);
    var x = dr.fx + (dr.tx - dr.fx) * t;
    var y = dr.fy + (dr.ty - dr.fy) * t - arc;
    var r = 5 * S * (dr.size || 1);
    var col = dr.ci >= 0 ? COLORS[dr.ci] : { fill: '#A8E8FF', light: '#E4F8FF', dark: '#62C3EC' };
    // trail
    for (var k = 1; k <= 3; k++) {
      var tt = Math.max(0, t - k * 0.04);
      var tx = dr.fx + (dr.tx - dr.fx) * tt;
      var ty = dr.fy + (dr.ty - dr.fy) * tt - Math.sin(tt * Math.PI) * Math.max(40 * S, Math.abs(dr.ty - dr.fy) * 0.35);
      ctx.globalAlpha = 0.35 / k;
      ctx.fillStyle = col.light;
      ctx.beginPath(); ctx.arc(tx, ty, r * (1 - k * 0.15), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    gr.addColorStop(0, col.light); gr.addColorStop(1, col.fill);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
