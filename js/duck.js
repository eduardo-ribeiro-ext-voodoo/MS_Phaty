// ============================================================
// duck.js — Rubber Ducks & Bathtubs (prototype)
//
// Rubber Ducks rest on Duck boxes. Opening a box next to a Duck
// (or the Duck's own box) knocks the Duck down: it falls through
// the funnel like a big marble and lands on the belt, where it
// takes up 2 marble slots.
//
// Bathtubs cover some customers in the sorting queue. A covered
// customer takes no marbles. When a Bathtub is the front customer
// of its column, Ducks passing that column hop into it. 3 Ducks
// fill a Bathtub: it lifts away and reveals the customer under it,
// which then takes marbles as usual. Ducks with no Bathtub to go
// to keep riding the belt.
//
// Level settings:
//   duckTubs      number of Bathtubs (0 or missing = 1 per 3 Ducks)
//   duckTubSpots  optional [{ col, row }] — where each Bathtub sits
//                 (row 0 = front of the queue). Default: the first
//                 one at the front of column 2, the second as the
//                 7th customer of column 3.
// ============================================================

var DUCKS_PER_TUB = 3;
var DUCK_TUB_SPOTS = [{ col: 1, row: 0 }, { col: 2, row: 6 }, { col: 0, row: 3 }, { col: 3, row: 9 }];
var DUCK_R_FACTOR = 1.1;         // falling Duck collision radius vs a marble (bigger ones jam the funnel neck)
var DUCK_ENTRY_RANGE = 0.08;     // like a marble: how far from the drop point it may land
var DUCK_MATCH_RANGE = 0.015;    // like a marble: how close to a column it hops in
var DUCK_JUMP_SPEED = 0.035;     // a touch slower than a marble (0.04)
var DUCK_TUB_LIFT_FRAMES = 40;

var boardDucks = [];   // boxes that still carry a Duck

// ── Init (called at the end of initGame) ──
function duckInit(lvl) {
  boardDucks = [];
  for (var i = 0; i < stock.length; i++) {
    var b = stock[i];
    b.hasDuck = (!b.empty && !b.isTunnel && !b.isWall && b.boxType === 'duck');
    if (b.hasDuck) boardDucks.push(b);
  }
  for (var s = 0; s < beltSlots.length; s++) beltSlots[s].duck = null;

  var tubs = (lvl && lvl.duckTubs > 0) ? lvl.duckTubs : Math.ceil(boardDucks.length / DUCKS_PER_TUB);
  var spots = (lvl && lvl.duckTubSpots && lvl.duckTubSpots.length) ? lvl.duckTubSpots : DUCK_TUB_SPOTS;
  for (var t = 0; t < tubs && t < spots.length; t++) {
    var col = sortCols[Math.max(0, Math.min(sortCols.length - 1, spots[t].col))];
    if (!col || col.length === 0) continue;
    var row = Math.max(0, Math.min(col.length - 1, spots[t].row));
    // Never on a lock button or a customer that already has a tub: take the next one back.
    while (row < col.length && (col[row].type === 'lock' || col[row].tub)) row++;
    if (row >= col.length) continue;
    col[row].tub = { ducks: 0, done: false, liftT: 0, splashT: 0 };
  }
}

function duckTubCovers(box) {
  return !!(box && box.tub && !box.tub.done);
}

// ── Tap hook (called by handleTap after a box opens) ──
function duckOnBoxOpened(idx) {
  var row = Math.floor(idx / L.cols), col = idx % L.cols;
  var cells = [idx];
  if (row > 0)          cells.push((row - 1) * L.cols + col);
  if (row < L.rows - 1) cells.push((row + 1) * L.cols + col);
  if (col > 0)          cells.push(row * L.cols + (col - 1));
  if (col < L.cols - 1) cells.push(row * L.cols + (col + 1));
  for (var i = 0; i < cells.length; i++) {
    var b = stock[cells[i]];
    if (b && b.hasDuck) duckKnockDown(b);
  }
}

function duckKnockDown(b) {
  b.hasDuck = false;
  var k = boardDucks.indexOf(b);
  if (k >= 0) boardDucks.splice(k, 1);
  var p = duckBoardPos(b);
  physMarbles.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 2 * S, vy: -5 * S,
    ci: DUCK_CI, r: getMR() * DUCK_R_FACTOR, spawnT: 1.0 });
  duckSqueak();
  spawnBurst(p.x, p.y, COLORS[DUCK_CI].fill, 10);
}

function duckBoardPos(b) {
  return { x: b.x + L.bw / 2, y: b.y + L.bh * 0.22 };
}

function duckSqueak() {
  tone(1100, 0.09, 'square', 0.04, 1700);
  setTimeout(function () { tone(1500, 0.07, 'square', 0.03, 1000); }, 90);
}

// ── Belt entry (called by physicsStep when a Duck reaches the funnel exit) ──
// Needs 2 free slots next to each other; until then it waits in the funnel.
function duckEnterBelt(m) {
  var entryT = getBeltEntryT();
  var best = -1, bestDist = Infinity;
  for (var k = 0; k < BELT_SLOTS; k++) {
    var head = (k + 1) % BELT_SLOTS;
    if (beltSlots[k].marble >= 0 || beltSlots[head].marble >= 0) continue;
    var mid = (getSlotT(k) + 0.5 / BELT_SLOTS) % 1;
    var diff = Math.abs(mid - entryT); diff = Math.min(diff, 1 - diff);
    if (diff < bestDist) { bestDist = diff; best = k; }
  }
  if (best < 0 || bestDist >= DUCK_ENTRY_RANGE) return false;
  var h = (best + 1) % BELT_SLOTS;
  beltSlots[best].marble = DUCK_CI; beltSlots[best].duck = 'tail'; beltSlots[best].arriveAnim = 0.6;
  beltSlots[h].marble = DUCK_CI;    beltSlots[h].duck = 'head';    beltSlots[h].arriveAnim = 0.6;
  duckSqueak();
  spawnBurst(m.x, m.y, COLORS[DUCK_CI].fill, 8);
  return true;
}

function duckTailOf(si) { return (si - 1 + BELT_SLOTS) % BELT_SLOTS; }

// ── Belt → Bathtub (called by update() for a slot holding a Duck) ──
function duckTryJump(si) {
  var slot = beltSlots[si];
  if (slot.duck !== 'head') return;
  var mid = (getSlotT(si) - 0.5 / BELT_SLOTS + 1) % 1;
  for (var c = 0; c < sortCols.length; c++) {
    var col = sortCols[c]; var tv = -1;
    for (var r = 0; r < col.length; r++) { if (col[r].vis) { tv = r; break; } }
    if (tv < 0 || !duckTubCovers(col[tv])) continue;
    var inFlight = 0;
    for (var j = 0; j < jumpers.length; j++) if (jumpers[j].targetCol === c && jumpers[j].ci === DUCK_CI) inFlight++;
    if (col[tv].tub.ducks + inFlight >= DUCKS_PER_TUB) continue;
    var diff = Math.abs(mid - L.sortBeltT[c]); var wdiff = Math.min(diff, 1 - diff);
    if (wdiff >= DUCK_MATCH_RANGE) continue;
    var a = getSlotPos(si), b = getSlotPos(duckTailOf(si));
    jumpers.push({ ci: DUCK_CI, slotIdx: si, startX: (a.x + b.x) / 2, startY: (a.y + b.y) / 2,
      targetCol: c, targetSlot: col[tv].tub.ducks + inFlight, t: 0 });
    var tail = duckTailOf(si);
    slot.marble = -1; slot.duck = null;
    beltSlots[tail].marble = -1; beltSlots[tail].duck = null;
    duckSqueak();
    return;
  }
}

// ── A Duck lands in its Bathtub (called by update() when its jump ends) ──
function duckLand(j) {
  var col = sortCols[j.targetCol]; var tv = -1;
  for (var r = 0; r < col.length; r++) { if (col[r].vis) { tv = r; break; } }
  var x = L.sSx + j.targetCol * (L.sBw + L.sColGap) + L.sBw / 2;
  var y = getSortBoxY(j.targetCol, 0) + L.sBh / 2;
  if (tv < 0 || !duckTubCovers(col[tv])) return;
  var box = col[tv];
  box.tub.ducks++;
  box.tub.splashT = 1;
  box.squishT = 1;
  duckFoam(x, y, 8);
  sfx.sort();
  if (box.tub.ducks >= DUCKS_PER_TUB) {
    box.tub.done = true;
    box.tub.liftT = 1;
    box.shineT = 1;
    sfx.complete();
    duckFoam(x, y, 22);
    spawnConfetti(x, y, 12);
  }
}

function duckFoam(x, y, n) {
  for (var p = 0; p < n; p++) {
    var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = 1.5 + Math.random() * 3.5;
    particles.push({ x: x + (Math.random() - 0.5) * L.sBw * 0.6, y: y - L.sBh * 0.2,
      vx: Math.cos(a) * sp * S, vy: Math.sin(a) * sp * S,
      r: (2 + Math.random() * 4) * S, color: Math.random() > 0.4 ? 'rgba(255,255,255,0.95)' : 'rgba(170,225,255,0.9)',
      life: 1, decay: 0.02 + Math.random() * 0.02, grav: false });
  }
}

// ── Per-frame update (called from update()) ──
function duckUpdate() {
  for (var c = 0; c < sortCols.length; c++) {
    var col = sortCols[c];
    for (var r = 0; r < col.length; r++) {
      var tub = col[r].tub;
      if (!tub) continue;
      if (tub.splashT > 0) tub.splashT = Math.max(0, tub.splashT - 0.04);
      if (tub.done) {
        tub.liftT = Math.max(0, tub.liftT - 1 / DUCK_TUB_LIFT_FRAMES);
        if (tub.liftT <= 0) col[r].tub = null;
      }
    }
  }
}

// ── Drawing ──

// A rubber Duck centred on (x, y). s = half its body length. dir 1 = faces right.
function drawDuckShape(x, y, s, dir, rot, scale) {
  dir = dir || 1;
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  if (scale && scale !== 1) ctx.scale(scale, scale);
  ctx.scale(dir, 1);
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
  // body
  var g = ctx.createLinearGradient(0, -s * 0.6, 0, s * 0.7);
  g.addColorStop(0, '#FFE98A'); g.addColorStop(1, '#F5B800');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-s * 1.0, -s * 0.35);                                   // tail tip
  ctx.quadraticCurveTo(-s * 0.75, s * 0.1, -s * 0.85, s * 0.25);
  ctx.quadraticCurveTo(-s * 0.6, s * 0.72, s * 0.15, s * 0.68);
  ctx.quadraticCurveTo(s * 0.95, s * 0.62, s * 0.85, s * 0.05);
  ctx.quadraticCurveTo(s * 0.6, -s * 0.1, s * 0.1, -s * 0.05);
  ctx.quadraticCurveTo(-s * 0.6, -s * 0.05, -s * 1.0, -s * 0.35);
  ctx.closePath(); ctx.fill();
  // head
  ctx.beginPath(); ctx.arc(s * 0.38, -s * 0.48, s * 0.46, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // beak
  ctx.fillStyle = '#FF8A1F';
  ctx.beginPath();
  ctx.moveTo(s * 0.74, -s * 0.52);
  ctx.quadraticCurveTo(s * 1.2, -s * 0.5, s * 1.12, -s * 0.32);
  ctx.quadraticCurveTo(s * 0.95, -s * 0.24, s * 0.74, -s * 0.34);
  ctx.closePath(); ctx.fill();
  // wing
  ctx.fillStyle = 'rgba(230,160,0,0.55)';
  ctx.beginPath(); ctx.ellipse(-s * 0.15, s * 0.22, s * 0.42, s * 0.24, -0.25, 0, Math.PI * 2); ctx.fill();
  // eye + shine
  ctx.fillStyle = '#2A2020';
  ctx.beginPath(); ctx.arc(s * 0.5, -s * 0.6, s * 0.09, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath(); ctx.arc(s * 0.53, -s * 0.63, s * 0.035, 0, Math.PI * 2); ctx.fill();
  // head shine
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(s * 0.22, -s * 0.72, s * 0.14, s * 0.08, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function duckBeltSize() { return 8 * S * 1.7; }

// Ducks still sitting on their boxes. Called from frame() after drawStock().
function drawDuckBoardLayer() {
  var s = Math.min(L.bw, L.bh) * 0.36;
  for (var i = 0; i < boardDucks.length; i++) {
    var b = boardDucks[i];
    var p = duckBoardPos(b);
    var bob = Math.sin(tick * 0.06 + b.idlePhase) * 1.2 * S;
    var tilt = Math.sin(tick * 0.04 + b.idlePhase) * 0.08;
    drawDuckShape(p.x, p.y - s * 0.3 + bob, s, (i % 2 === 0) ? 1 : -1, tilt, 1);
  }
}

// A Duck falling through the funnel. Called by drawPhysMarbles().
function drawFallingDuck(m, bounce) {
  drawDuckShape(m.x, m.y, duckBeltSize(), m.vx < 0 ? -1 : 1, m.vx * 0.04, bounce);
}

// A Duck riding the belt, drawn once for its front ("head") slot.
function drawBeltDuck(si, bounce) {
  var a = getSlotPos(si), b = getSlotPos(duckTailOf(si));
  var x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
  var dx = a.x - b.x, dy = a.y - b.y;
  var dir = dx >= 0 ? 1 : -1;
  var rot = dir > 0 ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx);
  drawDuckShape(x, y - 2 * S, duckBeltSize(), dir, rot * 0.5, bounce);
}

// A Duck hopping from the belt into its Bathtub. Called by drawJumpers().
function drawJumpingDuck(j, x, y) {
  var tx = L.sSx + j.targetCol * (L.sBw + L.sColGap) + L.sBw / 2;
  drawDuckShape(x, y, duckBeltSize(), tx >= j.startX ? 1 : -1, Math.sin(j.t * Math.PI * 2) * 0.3, 1);
}

// Where each Duck floats inside a Bathtub, in the customer's local coordinates.
function duckTubSpot(k) {
  return { x: (k - 1) * L.sBw / 4, y: -L.sBh * 0.12 };
}

// The Bathtub over a customer. Called by drawSortArea() inside the customer's
// transform (origin at the customer's centre). isFront = it takes Ducks now.
function drawTubCover(box, isFront) {
  var tub = box.tub;
  var w = L.sBw * 1.04, h = L.sBh * 1.15;
  ctx.save();
  if (tub.done) {
    var t = 1 - tub.liftT;                   // 0 → 1 while lifting away
    ctx.globalAlpha = Math.max(0, 1 - t * 1.2);
    ctx.translate(0, -t * L.sBh * 1.2);
    ctx.scale(1 + t * 0.15, 1 + t * 0.15);
  } else if (tub.splashT > 0) {
    var sq = Math.sin(tub.splashT * Math.PI);
    ctx.scale(1 + sq * 0.06, 1 - sq * 0.05);
  }

  var rimY = -h * 0.12;                       // water line / rim height
  var bodyTop = rimY, bodyBot = h / 2;
  var r = 10 * S;

  // feet
  ctx.fillStyle = '#C9A24A';
  for (var f = -1; f <= 1; f += 2) {
    ctx.beginPath(); ctx.ellipse(f * w * 0.36, bodyBot - 1 * S, w * 0.05, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  }

  // porcelain body
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 5 * S; ctx.shadowOffsetY = 3 * S;
  var g = ctx.createLinearGradient(0, bodyTop, 0, bodyBot);
  g.addColorStop(0, isFront ? '#FFFFFF' : '#F1F4F8'); g.addColorStop(1, isFront ? '#D6E4F2' : '#C3CDD8');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-w / 2, bodyTop);
  ctx.lineTo(w / 2, bodyTop);
  ctx.quadraticCurveTo(w / 2, bodyBot, w / 2 - r * 2, bodyBot - 2 * S);
  ctx.lineTo(-w / 2 + r * 2, bodyBot - 2 * S);
  ctx.quadraticCurveTo(-w / 2, bodyBot, -w / 2, bodyTop);
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(120,140,165,0.6)'; ctx.lineWidth = 1 * S; ctx.stroke();

  // water surface
  ctx.fillStyle = isFront ? '#7CCBFF' : '#9CC4DE';
  ctx.beginPath(); ctx.ellipse(0, rimY, w / 2 - 1 * S, h * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  // rim
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5 * S;
  ctx.beginPath(); ctx.ellipse(0, rimY, w / 2 - 1 * S, h * 0.16, 0, 0, Math.PI * 2); ctx.stroke();

  // ducks already in the tub (behind the foam)
  for (var k = 0; k < tub.ducks && k < DUCKS_PER_TUB; k++) {
    var sp = duckTubSpot(k);
    var bob = Math.sin(tick * 0.08 + k * 1.7) * 1 * S;
    drawDuckShape(sp.x, sp.y - h * 0.08 + bob, Math.min(duckBeltSize(), L.sBw * 0.13), k % 2 === 0 ? 1 : -1, 0, 1);
  }

  // soap foam: bubbles heaped on the water and over the rim
  // big clumps at both ends, small ones between the Ducks so the water shows
  var bubbles = [[-0.44, 0.17], [-0.33, 0.13], [-0.13, 0.07], [0.12, 0.08], [0.33, 0.14], [0.44, 0.18], [-0.38, 0.1], [0.39, 0.1]];
  for (var i = 0; i < bubbles.length; i++) {
    var bx = bubbles[i][0] * w;
    var wob = Math.sin(tick * 0.05 + i * 1.3) * 0.8 * S;
    var br = h * bubbles[i][1];
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(bx, rimY - br * 0.25 + wob, br, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(200,230,255,0.7)';
    ctx.beginPath(); ctx.arc(bx + br * 0.3, rimY + br * 0.15 + wob, br * 0.45, 0, Math.PI * 2); ctx.fill();
  }

  // floating soap bubbles drifting up
  for (var q = 0; q < 3; q++) {
    var life = ((tick * 0.012 + q * 0.33) % 1);
    var qx = (q - 1) * w * 0.3 + Math.sin(tick * 0.04 + q) * 3 * S;
    var qy = rimY - life * h * 0.9;
    ctx.strokeStyle = 'rgba(160,210,255,' + (0.8 * (1 - life)) + ')';
    ctx.lineWidth = 1 * S;
    ctx.beginPath(); ctx.arc(qx, qy, (2 + q) * S, 0, Math.PI * 2); ctx.stroke();
  }

  // empty duck places on the tub's front (filled ones glow)
  for (var p = 0; p < DUCKS_PER_TUB; p++) {
    var px = (p - 1) * w * 0.16, py = bodyBot - h * 0.22;
    ctx.fillStyle = p < tub.ducks ? '#FFC21A' : 'rgba(120,140,165,0.35)';
    ctx.beginPath(); ctx.arc(px, py, 2.6 * S, 0, Math.PI * 2); ctx.fill();
  }

  if (box.shineT > 0 && !tub.done) {
    ctx.fillStyle = 'rgba(255,255,255,' + box.shineT * 0.4 + ')';
    rRect(-w / 2, -h / 2, w, h, 8 * S); ctx.fill();
  }
  ctx.restore();
}
