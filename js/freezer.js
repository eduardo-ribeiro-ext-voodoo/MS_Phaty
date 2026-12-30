// ============================================================
// freezer.js — Freezer + Ice Lockers (prototype)
//
// A Freezer is a 1-cell block of ice sitting on top of a box. The box
// under it cannot be opened while the Freezer is there. The Freezer
// shows a timer: every box the player opens takes 1 off it.
//
// • Opening a box right next to it (up, down, left, right) hits it.
//   2 hits before the timer runs out → it breaks and simply disappears.
// • Timer reaches 0 first → it disappears by itself, but throws
//   2 Ice Lockers onto 2 random customers (sort-area trays you can see).
//
// The box under the Freezer becomes a normal box either way.
// On one tap, the hit is counted before the timer, so a Freezer that
// breaks on that tap does not also throw its Ice Lockers.
//
// Ice Locker (same rules as the game's Ice Customer): the customer is
// frozen and takes no marbles. It has 2 hits. It takes a hit each time a
// customer in a lane directly left or right completes, while the frozen
// customer is at the front of its lane. Soft-lock rescue: a frozen front
// customer with no neighbouring lane able to complete a customer
// (empty, or its front is frozen too) shatters on its own.
//
// Level data: a box cell carries `freezer: <timer>`, e.g.
//   { ci: 2, type: 'default', freezer: 6 }
// ============================================================

var FREEZER_HP = 2;
var ICE_LOCKER_HP = 2;
var ICE_LOCKERS_PER_FREEZER = 2;
var ICE_FLIGHT_FRAMES = 42;        // 0.7 s at 60 fps
var ICE_FLIGHT_ARC = 0.18;         // arc height as a share of the screen height
var FREEZER_FX_FRAMES = 30;        // shatter / melt effect, 0.5 s

var freezerShards = [];  // flying Ice Lockers { fx, fy, tx, ty, t, cust, col, spin }
var freezerFx = [];      // vanish effects { x, y, w, h, t, melt }

// ── Init (called at the end of initGame) ──
function freezerInit(lvl) {
  freezerShards = []; freezerFx = [];
  if (!lvl || !lvl.grid) return;
  for (var i = 0; i < stock.length && i < lvl.grid.length; i++) {
    var cell = lvl.grid[i];
    var b = stock[i];
    b.freezerHP = 0; b.freezerT = 0; b.freezerHitT = 0; b.freezerTickT = 0;
    if (!cell || typeof cell !== 'object' || cell.tunnel || cell.wall) continue;
    if (b.empty || b.isTunnel || b.isWall) continue;
    if (cell.freezer && cell.freezer > 0) {
      b.freezerHP = FREEZER_HP;
      b.freezerT = cell.freezer;
    }
  }
}

function hasFreezer(b) { return b && b.freezerHP > 0; }

// ── Tap hook (called by handleTap after a box opens) ──
function freezerOnBoxOpened(idx) {
  var row = Math.floor(idx / L.cols), col = idx % L.cols;
  var neighbors = [];
  if (row > 0)          neighbors.push((row - 1) * L.cols + col);
  if (row < L.rows - 1) neighbors.push((row + 1) * L.cols + col);
  if (col > 0)          neighbors.push(row * L.cols + (col - 1));
  if (col < L.cols - 1) neighbors.push(row * L.cols + (col + 1));

  // 1. Hits from the opened box
  for (var n = 0; n < neighbors.length; n++) {
    var nb = stock[neighbors[n]];
    if (!hasFreezer(nb)) continue;
    nb.freezerHP--;
    nb.freezerHitT = 1; nb.shakeT = 0.4;
    var bx = nb.x + L.bw / 2, by = nb.y + L.bh / 2;
    if (nb.freezerHP > 0) {
      sfx.pop();
      freezerSparkle(bx, by, 12, 3);
    } else {
      freezerRemove(nb, false);
    }
  }

  // 2. Every other Freezer's timer goes down by 1
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    if (!hasFreezer(b)) continue;
    b.freezerT--;
    b.freezerTickT = 1;
    if (b.freezerT <= 0) freezerExpire(b);
  }
}

function freezerRemove(b, melt) {
  b.freezerHP = 0;
  b.popT = 0.8;
  freezerFx.push({ x: b.x, y: b.y, w: L.bw, h: L.bh, t: 1, melt: melt });
  var bx = b.x + L.bw / 2, by = b.y + L.bh / 2;
  if (melt) {
    freezerSparkle(bx, by, 14, 2);
  } else {
    sfx.complete();
    freezerSparkle(bx, by, 26, 6);
  }
}

// Timer ran out: the Freezer goes and throws Ice Lockers at customers.
function freezerExpire(b) {
  freezerRemove(b, true);
  freezerIceSound();
  var fx = b.x + L.bw / 2, fy = b.y + L.bh / 2;
  var targets = freezerPickCustomers(ICE_LOCKERS_PER_FREEZER);
  for (var k = 0; k < targets.length; k++) {
    var t = targets[k];
    t.cust.iceIncoming = true;
    freezerShards.push({ fx: fx, fy: fy, tx: 0, ty: 0, t: -k * 0.12, cust: t.cust, col: t.col, spin: Math.random() * Math.PI });
  }
}

// Customers the player can see, not a lock button, not frozen, not full.
function freezerPickCustomers(count) {
  var pool = [];
  for (var c = 0; c < sortCols.length; c++) {
    var vis = 0;
    for (var r = 0; r < sortCols[c].length && vis < SORT_VISIBLE_ROWS; r++) {
      var cu = sortCols[c][r];
      if (!cu.vis) continue;
      vis++;
      if (cu.type === 'lock') continue;
      if (cu.iceLock > 0 || cu.iceIncoming) continue;
      if (cu.filled >= SORT_CAP) continue;
      if (vis === 1 && freezerLaneHasJumpers(c)) continue;  // a marble is already flying to it
      pool.push({ cust: cu, col: c });
    }
  }
  shuffle(pool);
  return pool.slice(0, count);
}

function freezerLaneHasJumpers(c) {
  for (var j = 0; j < jumpers.length; j++) if (jumpers[j].targetCol === c) return true;
  return false;
}

function freezerCustomerPos(c, cust) {
  var vi = 0;
  for (var r = 0; r < sortCols[c].length; r++) {
    var cu = sortCols[c][r];
    if (!cu.vis) continue;
    if (cu === cust) break;
    vi++;
  }
  vi = Math.min(vi, SORT_VISIBLE_ROWS - 1);
  return { x: L.sSx + c * (L.sBw + L.sColGap) + L.sBw / 2, y: getSortBoxY(c, vi) + L.sBh / 2 };
}

// Is this customer frozen? (called by the belt → sort matching)
function customerIsIced(cust) { return cust && cust.iceLock > 0; }

function frontCustomer(c) {
  var col = sortCols[c];
  for (var r = 0; r < col.length; r++) if (col[r].vis) return col[r];
  return null;
}

// Called by the jumper code when a customer in lane c completes.
function freezerOnCustomerCompleted(c) {
  var lanes = [c - 1, c + 1];
  for (var k = 0; k < lanes.length; k++) {
    var n = lanes[k];
    if (n < 0 || n >= sortCols.length) continue;
    var f = frontCustomer(n);
    if (f && f.iceLock > 0) iceLockerHit(f, n);
  }
}

function iceLockerHit(cust, c) {
  cust.iceLock--;
  cust.iceHitT = 1;
  var p = freezerCustomerPos(c, cust);
  if (cust.iceLock > 0) {
    sfx.pop();
    freezerSparkle(p.x, p.y, 10, 3);
  } else {
    sfx.complete();
    freezerSparkle(p.x, p.y, 22, 5);
    cust.shineT = 1;
  }
}

// ── Per-frame update ──
function freezerUpdate() {
  // Box effects
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    if (b.freezerHitT > 0) b.freezerHitT = Math.max(0, b.freezerHitT - 0.04);
    if (b.freezerTickT > 0) b.freezerTickT = Math.max(0, b.freezerTickT - 0.05);
  }
  for (var e = freezerFx.length - 1; e >= 0; e--) {
    freezerFx[e].t -= 1 / FREEZER_FX_FRAMES;
    if (freezerFx[e].t <= 0) freezerFx.splice(e, 1);
  }

  // Flying Ice Lockers
  for (var s = freezerShards.length - 1; s >= 0; s--) {
    var sh = freezerShards[s];
    sh.t += 1 / ICE_FLIGHT_FRAMES;
    sh.spin += 0.15;
    if (sh.t < 1) continue;
    var cu = sh.cust;
    cu.iceIncoming = false;
    if (cu.vis && cu.filled < SORT_CAP) {
      cu.iceLock = ICE_LOCKER_HP;
      cu.iceHitT = 0; cu.iceLandT = 1; cu.squishT = 1;
      var p = freezerCustomerPos(sh.col, cu);
      freezerSparkle(p.x, p.y, 16, 4);
      sfx.drop();
    }
    freezerShards.splice(s, 1);
  }

  // Customer effects + soft-lock rescue
  for (var c = 0; c < sortCols.length; c++) {
    var col = sortCols[c];
    for (var r = 0; r < col.length; r++) {
      var cu2 = col[r];
      if (cu2.iceHitT > 0) cu2.iceHitT = Math.max(0, cu2.iceHitT - 0.04);
      if (cu2.iceLandT > 0) cu2.iceLandT = Math.max(0, cu2.iceLandT - 0.04);
    }
    var f = frontCustomer(c);
    if (f && f.iceLock > 0 && !freezerLaneCanBreak(c)) {
      while (f.iceLock > 0) iceLockerHit(f, c);
    }
  }
}

// Can a neighbouring lane still complete a customer to crack lane c's ice?
function freezerLaneCanBreak(c) {
  var lanes = [c - 1, c + 1];
  for (var k = 0; k < lanes.length; k++) {
    var n = lanes[k];
    if (n < 0 || n >= sortCols.length) continue;
    var f = frontCustomer(n);
    if (f && !(f.iceLock > 0)) return true;
  }
  return false;
}

// ── Effects ──
function freezerSparkle(x, y, count, speed) {
  for (var p = 0; p < count; p++) {
    var a = Math.PI * 2 * p / count + Math.random() * 0.4, sp = (1 + Math.random()) * speed;
    particles.push({ x: x, y: y, vx: Math.cos(a) * sp * S, vy: Math.sin(a) * sp * S - S,
      r: (1.5 + Math.random() * 3) * S,
      color: Math.random() > 0.5 ? 'rgba(170,220,255,0.9)' : 'rgba(235,248,255,0.95)',
      life: 1, decay: 0.02 + Math.random() * 0.02, grav: speed > 4 });
  }
}

function freezerIceSound() {
  [1568, 1319, 1047].forEach(function (f, i) {
    setTimeout(function () { tone(f, 0.18, 'triangle', 0.08); }, i * 70);
  });
}

// ── Drawing ──
function drawSnowflake(x, y, r, color, width) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  for (var k = 0; k < 6; k++) {
    var a = k * Math.PI / 3;
    var ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    var mx = x + Math.cos(a) * r * 0.6, my = y + Math.sin(a) * r * 0.6;
    for (var s = -1; s <= 1; s += 2) {
      var ba = a + s * 0.7;
      ctx.beginPath(); ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(ba) * r * 0.3, my + Math.sin(ba) * r * 0.3); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawIceCrack(x, y, w, h, width) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = width; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.15, y + h * 0.1);
  ctx.lineTo(x + w * 0.4, y + h * 0.42);
  ctx.lineTo(x + w * 0.32, y + h * 0.62);
  ctx.lineTo(x + w * 0.55, y + h * 0.92);
  ctx.moveTo(x + w * 0.4, y + h * 0.42);
  ctx.lineTo(x + w * 0.78, y + h * 0.3);
  ctx.lineTo(x + w * 0.9, y + h * 0.48);
  ctx.stroke();
  ctx.restore();
}

function drawIceBlock(x, y, w, h, radius, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  var g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, 'rgba(235,248,255,0.92)');
  g.addColorStop(0.5, 'rgba(160,215,250,0.86)');
  g.addColorStop(1, 'rgba(110,180,235,0.9)');
  ctx.fillStyle = g;
  rRect(x, y, w, h, radius); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 * S;
  rRect(x, y, w, h, radius); ctx.stroke();
  // glints
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.12, y + h * 0.12); ctx.lineTo(x + w * 0.42, y + h * 0.12);
  ctx.lineTo(x + w * 0.12, y + h * 0.42); ctx.closePath(); ctx.fill();
  ctx.restore();
}

// Freezers on the board (drawn right after the stock)
function drawFreezers() {
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    if (!hasFreezer(b)) continue;
    var ox = b.shakeT > 0 ? Math.sin(b.shakeT * 28) * 5 * S * b.shakeT : 0;
    var pad = -2 * S;
    var x = b.x + pad + ox, y = b.y + pad, w = L.bw - pad * 2, h = L.bh - pad * 2;
    var pulse = 1 + Math.sin(tick * 0.06 + i) * 0.015;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(pulse, pulse); ctx.translate(-(x + w / 2), -(y + h / 2));
    ctx.shadowColor = 'rgba(60,140,210,0.45)'; ctx.shadowBlur = 8 * S;
    drawIceBlock(x, y, w, h, 7 * S, 1);
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
    drawSnowflake(x + w / 2, y + h * 0.56, Math.min(w, h) * 0.24, 'rgba(255,255,255,0.95)', 2.2 * S);
    if (b.freezerHP < FREEZER_HP) drawIceCrack(x, y, w, h, 2 * S);
    if (b.freezerHitT > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + b.freezerHitT * 0.6 + ')';
      rRect(x, y, w, h, 7 * S); ctx.fill();
    }
    ctx.restore();

    // Timer badge (top-right corner)
    var urgent = b.freezerT <= 1;
    var br = Math.min(L.bw, L.bh) * 0.24 * (1 + b.freezerTickT * 0.35);
    var bx = b.x + L.bw - br * 0.55 + ox, by = b.y + br * 0.55;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 1 * S;
    ctx.fillStyle = urgent ? (Math.sin(tick * 0.25) > 0 ? '#E8403A' : '#B82A25') : '#2D6FB5';
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8 * S; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.round(br * 1.15) + 'px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(b.freezerT), bx, by + br * 0.06);
    ctx.restore();
  }

  // Vanish effects: shatter (broken) or melt (timer ran out)
  for (var e = 0; e < freezerFx.length; e++) {
    var f = freezerFx[e];
    var t = f.t;
    if (f.melt) {
      drawIceBlock(f.x, f.y + (1 - t) * f.h * 0.3, f.w, f.h * t, 7 * S, t * 0.9);
    } else {
      var sc = 1 + (1 - t) * 0.4;
      ctx.save();
      ctx.translate(f.x + f.w / 2, f.y + f.h / 2); ctx.scale(sc, sc);
      drawIceBlock(-f.w / 2, -f.h / 2, f.w, f.h, 7 * S, t * 0.8);
      ctx.restore();
    }
  }
}

// Ice Lockers on customers + flying ones (drawn right after the sort area)
function drawIceLockers() {
  for (var c = 0; c < sortCols.length; c++) {
    var col = sortCols[c];
    var vi = 0;
    for (var r = 0; r < col.length && vi < SORT_VISIBLE_ROWS; r++) {
      var cu = col[r];
      if (!cu.vis) continue;
      var thisVi = vi; vi++;
      var showing = cu.iceLock > 0 || cu.iceHitT > 0;
      if (!showing) continue;
      var x = L.sSx + c * (L.sBw + L.sColGap), y = getSortBoxY(c, thisVi);
      var pad = -2 * S;
      var land = cu.iceLandT > 0 ? 1 + Math.sin(cu.iceLandT * Math.PI) * 0.12 : 1;
      var alpha = cu.iceLock > 0 ? 0.9 : cu.iceHitT * 0.9;
      ctx.save();
      ctx.translate(x + L.sBw / 2, y + L.sBh / 2); ctx.scale(land, land);
      var w = L.sBw - pad * 2, h = L.sBh - pad * 2;
      drawIceBlock(-w / 2, -h / 2, w, h, 9 * S, alpha);
      if (cu.iceLock > 0) {
        drawSnowflake(0, 0, Math.min(w, h) * 0.3, 'rgba(255,255,255,0.95)', 2 * S);
        if (cu.iceLock < ICE_LOCKER_HP) drawIceCrack(-w / 2, -h / 2, w, h, 2 * S);
      }
      if (cu.iceHitT > 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + cu.iceHitT * 0.5 + ')';
        rRect(-w / 2, -h / 2, w, h, 9 * S); ctx.fill();
      }
      ctx.restore();
    }
  }

  // Flying Ice Lockers
  for (var s = 0; s < freezerShards.length; s++) {
    var sh = freezerShards[s];
    if (sh.t < 0) continue;
    var p = freezerCustomerPos(sh.col, sh.cust);
    var t = sh.t;
    var e = t * t * (3 - 2 * t);
    var px = sh.fx + (p.x - sh.fx) * e;
    var py = sh.fy + (p.y - sh.fy) * e - Math.sin(t * Math.PI) * H * ICE_FLIGHT_ARC;
    var sz = Math.min(L.bw, L.bh) * (0.75 - t * 0.15);
    ctx.save();
    ctx.translate(px, py); ctx.rotate(sh.spin);
    ctx.shadowColor = 'rgba(80,170,240,0.7)'; ctx.shadowBlur = 10 * S;
    drawIceBlock(-sz / 2, -sz / 2, sz, sz, 5 * S, 1);
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
    drawSnowflake(0, 0, sz * 0.3, 'rgba(255,255,255,0.95)', 1.8 * S);
    ctx.restore();
    if (tick % 3 === 0) {
      particles.push({ x: px, y: py, vx: (Math.random() - 0.5) * S, vy: (Math.random() - 0.5) * S,
        r: (1.5 + Math.random() * 2) * S, color: 'rgba(210,240,255,0.9)', life: 0.7, decay: 0.04, grav: false });
    }
  }
}
