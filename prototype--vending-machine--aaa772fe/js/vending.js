// ============================================================
// vending.js — Vending Machine mechanic
// A machine covers a vertical block of cells (1x2 or 2x3) and
// holds a queue of boxes. Each time the player picks a box that
// touches the machine, the machine serves its next box into the
// cell that box leaves. A counter shows how many boxes are left.
// When the last box is served, the machine disappears and the
// boxes it was covering (one per cell, if the level gives them) appear.
//
// Level data: the top-left cell holds
//   { vending: true, w: 1|2, h: 2|3, contents: [{ ci, type }, ...] }
// and every other covered cell holds { vendingPart: <top-left index> }.
// Any covered cell may also carry under: { ci, type } — the box hidden
// under the machine in that cell.
// ============================================================

var VEND_SIZES = [{ w: 1, h: 2 }, { w: 2, h: 3 }];
var VEND_SERVE_DELAY = 10;   // ticks between the cell freeing and the box dropping out
var VEND_FLY_SPEED = 0.045;  // progress per tick of a served box flying to its cell
var VEND_VANISH_SPEED = 0.025;

var vendFlyers = [];  // boxes in flight from a machine's slot to their cell

// ── Grid helpers ──

function vendCoveredCells(anchorIdx, w, h, cols) {
  var r0 = Math.floor(anchorIdx / cols), c0 = anchorIdx % cols;
  var cells = [];
  for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) cells.push((r0 + r) * cols + (c0 + c));
  return cells;
}

function vendFitsAt(anchorIdx, w, h, cols, rows) {
  var r0 = Math.floor(anchorIdx / cols), c0 = anchorIdx % cols;
  return r0 + h <= rows && c0 + w <= cols;
}

function vendMachineRect(anchor) {
  return {
    x: anchor.x, y: anchor.y,
    w: anchor.vendW * L.bw + (anchor.vendW - 1) * L.bg,
    h: anchor.vendH * L.bh + (anchor.vendH - 1) * L.bg
  };
}

function vendMakeEmptyCell(idx) {
  var r = Math.floor(idx / L.cols), c = idx % L.cols;
  return { ci: 0, used: false, remaining: 0, spawning: false, spawnIdx: 0,
    revealed: true, empty: true, boxType: 'default', isTunnel: false, isWall: false, isVending: false,
    iceHP: 0, iceCrackT: 0, iceShatterT: 0, blockerCount: 0,
    x: L.sx + c * (L.bw + L.bg), y: L.sy + r * (L.bh + L.bg),
    shakeT: 0, hoverT: 0, popT: 0, revealT: 0, emptyT: 0, idlePhase: 0 };
}

function vendMakeBox(idx, item) {
  var r = Math.floor(idx / L.cols), c = idx % L.cols;
  var isIce = (item.type === 'ice');
  var isBlocker = (item.type === 'blocker');
  return { ci: item.ci, used: false, remaining: MRB_PER_BOX, spawning: false, spawnIdx: 0,
    revealed: false, empty: false, boxType: item.type || 'default',
    isTunnel: false, isWall: false, isVending: false,
    iceHP: isIce ? 2 : 0, iceCrackT: 0, iceShatterT: 0,
    blockerCount: isBlocker ? BLOCKER_PER_BOX : 0,
    x: L.sx + c * (L.bw + L.bg), y: L.sy + r * (L.bh + L.bg),
    shakeT: 0, hoverT: 0, popT: 0.8, revealT: 0, emptyT: 0,
    idlePhase: Math.random() * Math.PI * 2 };
}

// Stock entry for one covered cell. The top-left one carries the queue.
function vendMakeStockCell(idx, anchorIdx, def, under) {
  var r = Math.floor(idx / L.cols), c = idx % L.cols;
  var s = { isVending: true, vendAnchor: anchorIdx, isTunnel: false, isWall: false,
    ci: 0, used: false, remaining: 0, spawning: false, spawnIdx: 0,
    revealed: false, empty: false, boxType: 'default',
    iceHP: 0, iceCrackT: 0, iceShatterT: 0, blockerCount: 0,
    x: L.sx + c * (L.bw + L.bg), y: L.sy + r * (L.bh + L.bg),
    shakeT: 0, hoverT: 0, popT: 0, revealT: 0, emptyT: 0, idlePhase: 0,
    vendUnder: under ? { ci: under.ci, type: under.type || 'default' } : null };
  if (idx === anchorIdx) {
    s.vendW = def.w;
    s.vendH = def.h;
    s.vendContents = def.contents.map(function (it) { return { ci: it.ci, type: it.type || 'default' }; });
    s.vendTotal = s.vendContents.length;
    s.vendPending = 0;      // orders placed but not yet served
    s.vendServeT = 0;       // flash when a box is served
    s.vendShakeT = 0;
    s.vendVanishT = 0;      // 0 = alive, counts 1 → 0 while disappearing
    s.vendGone = false;
  }
  return s;
}

// Reads the level grid into { anchorIdx: def }, { coveredIdx: anchorIdx }
// and { coveredIdx: box under the machine }.
function vendParseGrid(grid, cols, rows) {
  var machines = {}, cover = {}, under = {};
  for (var i = 0; i < grid.length; i++) {
    var cell = grid[i];
    if (!cell || !cell.vending) continue;
    var w = cell.w || 1, h = cell.h || 2;
    if (!vendFitsAt(i, w, h, cols, rows)) continue;
    machines[i] = { w: w, h: h, contents: cell.contents ? cell.contents.slice() : [] };
    var cells = vendCoveredCells(i, w, h, cols);
    for (var k = 0; k < cells.length; k++) {
      cover[cells[k]] = i;
      var uc = grid[cells[k]];
      if (uc && uc.under && uc.under.ci >= 0) under[cells[k]] = { ci: uc.under.ci, type: uc.under.type || 'default' };
    }
  }
  return { machines: machines, cover: cover, under: under };
}

function vendIsAlive(anchor) {
  return anchor && anchor.isVending && !anchor.vendGone;
}

// ── Gameplay ──

// Called when the player picks the box at idx. If it touches a machine
// that still has boxes to give, that machine reserves its next box for
// this cell; the box is served once the cell is free.
function vendOnBoxPicked(idx) {
  var b = stock[idx];
  var row = Math.floor(idx / L.cols), col = idx % L.cols;
  var nbrs = [];
  if (row > 0)          nbrs.push(idx - L.cols);
  if (row < L.rows - 1) nbrs.push(idx + L.cols);
  if (col > 0)          nbrs.push(idx - 1);
  if (col < L.cols - 1) nbrs.push(idx + 1);
  for (var n = 0; n < nbrs.length; n++) {
    var s = stock[nbrs[n]];
    if (!s || !s.isVending) continue;
    var anchor = stock[s.vendAnchor];
    if (!vendIsAlive(anchor) || anchor.vendVanishT > 0) continue;
    if (anchor.vendContents.length - anchor.vendPending <= 0) continue;
    anchor.vendPending++;
    anchor.vendShakeT = 0.5;
    b.vendOrder = s.vendAnchor;
    b.vendDelay = VEND_SERVE_DELAY;
    return;
  }
}

function vendUpdate() {
  // Serve boxes into cells that have been freed
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    if (b.vendOrder === undefined || b.vendOrder < 0 || !b.used) continue;
    if (b.vendDelay > 0) { b.vendDelay--; continue; }
    var anchorIdx = b.vendOrder;
    var anchor = stock[anchorIdx];
    b.vendOrder = -1;
    if (!vendIsAlive(anchor) || anchor.vendContents.length === 0) continue;
    var item = anchor.vendContents.shift();
    anchor.vendPending = Math.max(0, anchor.vendPending - 1);
    anchor.vendServeT = 1;
    var rect = vendMachineRect(anchor);
    var fromX = rect.x + rect.w / 2, fromY = rect.y + rect.h - L.bh * 0.25;
    vendFlyers.push({ item: item, toIdx: i, fromX: fromX, fromY: fromY,
      toX: b.x + L.bw / 2, toY: b.y + L.bh / 2, t: 0, anchorIdx: anchorIdx });
    b.vendIncoming = true;
    sfx.drop();
  }

  // Move flying boxes; land them in their cell
  for (var f = vendFlyers.length - 1; f >= 0; f--) {
    var fl = vendFlyers[f];
    fl.t += VEND_FLY_SPEED;
    if (fl.t < 1) continue;
    vendFlyers.splice(f, 1);
    var nb = vendMakeBox(fl.toIdx, fl.item);
    stock[fl.toIdx] = nb;
    spawnBurst(fl.toX, fl.toY, COLORS[fl.item.ci].fill, 12);
    sfx.pop();
    updateBoxReveals(true);
  }

  // Machine timers and disappearing
  for (var k = 0; k < stock.length; k++) {
    var a = stock[k];
    if (!a.isVending || a.vendAnchor !== k || a.vendGone) continue;
    if (a.vendServeT > 0) a.vendServeT = Math.max(0, a.vendServeT - 0.04);
    if (a.vendShakeT > 0) a.vendShakeT = Math.max(0, a.vendShakeT - 0.04);
    var flying = false;
    for (var q = 0; q < vendFlyers.length; q++) if (vendFlyers[q].anchorIdx === k) { flying = true; break; }
    if (a.vendContents.length === 0 && a.vendPending === 0 && !flying && a.vendVanishT === 0 && a.vendTotal > 0) {
      a.vendVanishT = 1;
      sfx.complete();
    }
    if (a.vendVanishT > 0) {
      a.vendVanishT = Math.max(0, a.vendVanishT - VEND_VANISH_SPEED);
      if (a.vendVanishT === 0) vendRemoveMachine(k);
    }
  }
}

function vendRemoveMachine(anchorIdx) {
  var a = stock[anchorIdx];
  var rect = vendMachineRect(a);
  var cells = vendCoveredCells(anchorIdx, a.vendW, a.vendH, L.cols);
  for (var i = 0; i < cells.length; i++) {
    var under = stock[cells[i]].vendUnder;
    stock[cells[i]] = under ? vendMakeBox(cells[i], under) : vendMakeEmptyCell(cells[i]);
  }
  spawnBurst(rect.x + rect.w / 2, rect.y + rect.h / 2, '#FF6B6B', 24);
  spawnConfetti(rect.x + rect.w / 2, rect.y + rect.h / 2, 30);
  updateBoxReveals(true);
}

// Tapping the machine itself just wobbles it.
function vendHandleTap(px, py) {
  for (var k = 0; k < stock.length; k++) {
    var a = stock[k];
    if (!a.isVending || a.vendAnchor !== k || a.vendGone) continue;
    var r = vendMachineRect(a);
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
      a.vendShakeT = 0.6;
      return true;
    }
  }
  return false;
}

function vendHasBoxesLeft() {
  for (var k = 0; k < stock.length; k++) {
    var a = stock[k];
    if (a.isVending && a.vendAnchor === k && !a.vendGone && a.vendContents.length > 0) return true;
  }
  return vendFlyers.length > 0;
}

// ── Drawing ──

function drawVendingMachines() {
  for (var k = 0; k < stock.length; k++) {
    var a = stock[k];
    if (!a.isVending || a.vendAnchor !== k || a.vendGone) continue;
    drawVendingMachine(a);
  }
}

function drawVendingMachine(a) {
  var rect = vendMachineRect(a);
  var x = rect.x, y = rect.y, w = rect.w, h = rect.h;
  var cx = x + w / 2, cy = y + h / 2;
  var rad = 8 * S;

  ctx.save();
  // Shake when an order comes in / the machine is tapped; shrink when leaving
  var ox = a.vendShakeT > 0 ? Math.sin(a.vendShakeT * 30) * 3 * S * a.vendShakeT : 0;
  var sc = 1 + a.vendServeT * 0.03;
  var alpha = 1;
  if (a.vendVanishT > 0) {
    sc *= a.vendVanishT;
    alpha = Math.min(1, a.vendVanishT * 1.5);
  }
  ctx.globalAlpha = alpha;
  ctx.translate(cx + ox, cy);
  ctx.scale(sc, sc);
  ctx.translate(-cx, -cy);

  // Cabinet
  ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 8 * S; ctx.shadowOffsetY = 3 * S;
  var body = ctx.createLinearGradient(x, y, x + w, y);
  body.addColorStop(0, '#E85A5A'); body.addColorStop(0.5, '#F27272'); body.addColorStop(1, '#C23E44');
  ctx.fillStyle = body;
  rRect(x, y, w, h, rad); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#8E2A30'; ctx.lineWidth = 2 * S;
  rRect(x, y, w, h, rad); ctx.stroke();

  var pad = Math.max(4 * S, w * 0.08);

  // Header with the counter display
  var headH = Math.min(L.bh * 0.55, h * 0.2);
  var hx = x + pad, hy = y + pad * 0.8, hw = w - pad * 2;
  ctx.fillStyle = '#2B2233';
  rRect(hx, hy, hw, headH, 4 * S); ctx.fill();
  var lcdW = Math.min(hw * 0.75, headH * 2.2);
  var lcdX = hx + (hw - lcdW) / 2, lcdY = hy + headH * 0.14, lcdH = headH * 0.72;
  ctx.fillStyle = '#12301F';
  rRect(lcdX, lcdY, lcdW, lcdH, 3 * S); ctx.fill();
  var left = a.vendContents.length;
  var flash = a.vendServeT > 0 ? (Math.sin(a.vendServeT * 25) > 0) : false;
  ctx.fillStyle = flash ? '#FFFFFF' : (left > 0 ? '#5CFF9A' : '#3C6E50');
  ctx.shadowColor = 'rgba(92,255,154,0.7)'; ctx.shadowBlur = 6 * S;
  ctx.font = 'bold ' + Math.round(lcdH * 0.85) + 'px monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(left), lcdX + lcdW / 2, lcdY + lcdH / 2 + 1 * S);
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;

  // Marquee lights along the header
  var nLights = a.vendW === 1 ? 3 : 5;
  for (var li = 0; li < nLights; li++) {
    var lx = hx + hw * (li + 0.5) / nLights;
    var on = ((Math.floor(tick / 12) + li) % 2) === 0;
    ctx.fillStyle = on ? '#FFE27A' : '#B0863A';
    ctx.beginPath(); ctx.arc(lx, y + pad * 0.45, 1.6 * S, 0, Math.PI * 2); ctx.fill();
  }

  // Dispenser slot at the bottom
  var slotH = Math.min(L.bh * 0.32, h * 0.13);
  var slotY = y + h - pad * 0.8 - slotH;
  ctx.fillStyle = '#2B2233';
  rRect(x + pad, slotY, w - pad * 2, slotH, 4 * S); ctx.fill();
  ctx.fillStyle = a.vendServeT > 0 ? 'rgba(255,230,140,' + (0.4 + a.vendServeT * 0.5) + ')' : 'rgba(255,255,255,0.12)';
  rRect(x + pad * 1.6, slotY + slotH * 0.25, w - pad * 3.2, slotH * 0.5, 3 * S); ctx.fill();

  // Glass window with the boxes still inside
  var gx = x + pad, gy = hy + headH + pad * 0.6;
  var gw = w - pad * 2, gh = slotY - pad * 0.6 - gy;
  ctx.fillStyle = 'rgba(205,235,255,0.92)';
  rRect(gx, gy, gw, gh, 4 * S); ctx.fill();

  ctx.save();
  rRect(gx, gy, gw, gh, 4 * S); ctx.clip();
  var perRow = a.vendW === 1 ? 1 : 2;
  var maxRows = a.vendW === 1 ? 3 : 4;
  var cellW = gw / perRow;
  var cellH = gh / maxRows;
  var mb = Math.min(cellW, cellH) * 0.78;
  var shown = Math.min(a.vendContents.length, perRow * maxRows);
  // Next box to come out sits at the bottom of the window
  for (var bi = 0; bi < shown; bi++) {
    var it = a.vendContents[bi];
    var rr = Math.floor(bi / perRow), cc = bi % perRow;
    var bxp = gx + cc * cellW + (cellW - mb) / 2;
    var byp = gy + gh - (rr + 1) * cellH + (cellH - mb) / 2;
    // Shelf line under each row
    if (cc === 0) {
      ctx.fillStyle = 'rgba(120,150,175,0.55)';
      ctx.fillRect(gx, gy + gh - rr * cellH - 1.5 * S, gw, 1.5 * S);
    }
    if (it.type === 'hidden') {
      ctx.fillStyle = '#8C8296';
      rRect(bxp, byp, mb, mb, 3 * S); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold ' + Math.round(mb * 0.7) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('?', bxp + mb / 2, byp + mb / 2 + 1 * S);
    } else {
      drawBox(bxp, byp, mb, mb, it.ci);
    }
  }
  // Glass shine
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(gx + gw * 0.15, gy); ctx.lineTo(gx + gw * 0.38, gy);
  ctx.lineTo(gx + gw * 0.05, gy + gh); ctx.lineTo(gx - gw * 0.18, gy + gh);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(70,90,110,0.6)'; ctx.lineWidth = 1.5 * S;
  rRect(gx, gy, gw, gh, 4 * S); ctx.stroke();

  ctx.restore();
}

function drawVendFlyers() {
  for (var f = 0; f < vendFlyers.length; f++) {
    var fl = vendFlyers[f];
    var t = fl.t;
    var e = t * t * (3 - 2 * t);
    var px = fl.fromX + (fl.toX - fl.fromX) * e;
    var py = fl.fromY + (fl.toY - fl.fromY) * e - Math.sin(Math.PI * t) * L.bh * 0.6;
    var sz = L.bw * (0.45 + 0.55 * e);
    ctx.save();
    if (fl.item.type === 'hidden') {
      ctx.fillStyle = '#8C8296';
      rRect(px - sz / 2, py - sz / 2, sz, sz, 5 * S); ctx.fill();
    } else {
      drawBox(px - sz / 2, py - sz / 2, sz, sz, fl.item.ci);
    }
    ctx.restore();
  }
}
