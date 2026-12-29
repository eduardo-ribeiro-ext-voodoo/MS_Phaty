// ============================================================
// sand.js — Sand Bucket & Sand Blocks (prototype)
//
// Two kinds of cover, each sitting on top of one box:
//   • Sand Bucket — a beach-toy pail with a little shovel, standing
//     on a block of sand. It takes no damage while any of its sand
//     is still on the board.
//   • Sand Block — a block of packed sand. One adjacent pick (a box
//     opened right next to it, up/down/left/right) collects it: the
//     sand flies into its own bucket.
// When a bucket has received all of its sand it cleans itself away
// on its own, uncovering the box underneath.
//
// A bucket and its sand blocks form a group. Every group has its own
// colour and shape (red star, blue heart, ...): the pail wears that
// shape and every sand block of the group has it pressed into the
// sand, with a rim in the group colour. Pips on the bucket count the
// sand already collected.
//
// Level data: a box cell carries  sand: { g: 0-5, part: 'bucket'|'block' }
// Sand blocks belong next to their bucket (side or diagonal).
// ============================================================

var SAND_GROUPS = [
  { name: 'Red Star',      color: '#E5473B', light: '#FF8A7F', dark: '#A82A21', shape: 'star' },
  { name: 'Blue Heart',    color: '#2D7FE0', light: '#7DB6FF', dark: '#1A54A0', shape: 'heart' },
  { name: 'Yellow Shell',  color: '#F2B21C', light: '#FFD970', dark: '#B07C05', shape: 'shell' },
  { name: 'Green Diamond', color: '#2FAE5E', light: '#7EDB9F', dark: '#1C7A3E', shape: 'diamond' },
  { name: 'Purple Moon',   color: '#9150D8', light: '#C59BFF', dark: '#5E2D99', shape: 'moon' },
  { name: 'Teal Fish',     color: '#16A9A6', light: '#6FE0DC', dark: '#0B6F6D', shape: 'fish' }
];
var SAND_SHAPE_SYMBOLS = { star: '\u2605', heart: '\u2665', shell: '\u2742', diamond: '\u25C6', moon: '\u263E', fish: '\u2B2C' };

var SAND_FLY_FRAMES = 30;      // sand clump flight to its bucket, 0.5 s
var SAND_CLEAN_FRAMES = 40;    // bucket cleaning away, ~0.65 s
var SAND_NOPE_FRAMES = 24;     // bucket wiggle when picked next to before its sand is in

var sandCovers = [];    // { idx, g, part, state:'on'|'gone', fill, total, cleanT, nopeT, popT }
var sandFlying = [];    // { g, fx, fy, tx, ty, t, bucket }

// ── Helpers ──
function sandCoverAt(idx) {
  for (var i = 0; i < sandCovers.length; i++) {
    if (sandCovers[i].idx === idx && sandCovers[i].state === 'on') return sandCovers[i];
  }
  return null;
}

// Covered boxes cannot be tapped (called by isBoxTappable).
function sandBlocksBox(idx) {
  return sandCoverAt(idx) !== null;
}

function sandBucketOf(g) {
  for (var i = 0; i < sandCovers.length; i++) {
    if (sandCovers[i].part === 'bucket' && sandCovers[i].g === g) return sandCovers[i];
  }
  return null;
}

function sandGroup(g) { return SAND_GROUPS[((g % SAND_GROUPS.length) + SAND_GROUPS.length) % SAND_GROUPS.length]; }

// ── Init (called at the end of initGame) ──
function sandInit(lvl) {
  sandCovers = []; sandFlying = [];
  if (!lvl || !lvl.grid) return;
  for (var i = 0; i < stock.length; i++) {
    var cell = lvl.grid[i];
    var b = stock[i];
    if (!cell || !cell.sand || !b || b.empty || b.isWall || b.isTunnel) continue;
    sandCovers.push({ idx: i, g: cell.sand.g || 0, part: cell.sand.part === 'bucket' ? 'bucket' : 'block',
      state: 'on', fill: 0, total: 0, cleanT: 0, nopeT: 0, popT: 0 });
  }
  // Each bucket waits for every sand block of its group.
  for (var k = 0; k < sandCovers.length; k++) {
    var c = sandCovers[k];
    if (c.part !== 'block') continue;
    var bk = sandBucketOf(c.g);
    if (bk) bk.total++;
  }
  // A bucket with no sand at all is clean from the start; a block with no bucket just vanishes when picked.
  for (var m = 0; m < sandCovers.length; m++) {
    if (sandCovers[m].part === 'bucket' && sandCovers[m].total === 0) sandCovers[m].state = 'gone';
  }
}

// ── Pick hook (called by handleTap after a box opens) ──
function sandOnPick(idx) {
  var row = Math.floor(idx / L.cols), col = idx % L.cols;
  var nbrs = [];
  if (row > 0)          nbrs.push(idx - L.cols);
  if (row < L.rows - 1) nbrs.push(idx + L.cols);
  if (col > 0)          nbrs.push(idx - 1);
  if (col < L.cols - 1) nbrs.push(idx + 1);
  for (var n = 0; n < nbrs.length; n++) {
    var cov = sandCoverAt(nbrs[n]);
    if (!cov) continue;
    if (cov.part === 'block') sandCollectBlock(cov);
    else if (cov.fill < cov.total) { cov.nopeT = 1; stock[cov.idx].shakeT = 0.35; }
  }
}

function sandCollectBlock(cov) {
  cov.state = 'gone';
  var b = stock[cov.idx];
  var cx = b.x + L.bw / 2, cy = b.y + L.bh / 2;
  b.popT = 0.6;
  sfx.pop();
  sandGrainBurst(cx, cy, 16);
  var bucket = sandBucketOf(cov.g);
  if (!bucket || bucket.state !== 'on') return;
  var bb = stock[bucket.idx];
  sandFlying.push({ g: cov.g, fx: cx, fy: cy, tx: bb.x + L.bw / 2, ty: bb.y + L.bh * 0.32, t: 0, bucket: bucket });
}

function sandGrainBurst(x, y, n) {
  for (var p = 0; p < n; p++) {
    var a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3.5;
    particles.push({ x: x, y: y, vx: Math.cos(a) * sp * S, vy: Math.sin(a) * sp * S - 1.5 * S,
      r: (1.5 + Math.random() * 2.5) * S, color: Math.random() > 0.5 ? '#E8C98A' : '#C9A35F',
      life: 0.9, decay: 0.025 + Math.random() * 0.02, grav: true });
  }
}

// ── Per-frame update (called from update()) ──
function sandUpdate() {
  for (var i = sandFlying.length - 1; i >= 0; i--) {
    var f = sandFlying[i];
    f.t = Math.min(1, f.t + 1 / SAND_FLY_FRAMES);
    if (f.t >= 1) {
      sandFlying.splice(i, 1);
      var bk = f.bucket;
      if (bk.state !== 'on') continue;
      bk.fill++;
      bk.popT = 1;
      sfx.sort();
      var bb = stock[bk.idx];
      sandGrainBurst(bb.x + L.bw / 2, bb.y + L.bh * 0.3, 8);
      if (bk.fill >= bk.total) { bk.cleanT = 1; }
    }
  }
  for (var k = 0; k < sandCovers.length; k++) {
    var c = sandCovers[k];
    if (c.nopeT > 0) c.nopeT = Math.max(0, c.nopeT - 1 / SAND_NOPE_FRAMES);
    if (c.popT > 0) c.popT = Math.max(0, c.popT - 0.05);
    if (c.part === 'bucket' && c.state === 'on' && c.cleanT > 0) {
      c.cleanT = Math.max(0, c.cleanT - 1 / SAND_CLEAN_FRAMES);
      if (c.cleanT === 0) {
        c.state = 'gone';
        var b = stock[c.idx];
        var g = sandGroup(c.g);
        b.popT = 1;
        sfx.complete();
        spawnBurst(b.x + L.bw / 2, b.y + L.bh / 2, g.color, 18);
        spawnConfetti(b.x + L.bw / 2, b.y + L.bh / 2, 10);
        sandGrainBurst(b.x + L.bw / 2, b.y + L.bh / 2, 14);
      }
    }
  }
}

// ── Drawing: shapes ──
function sandShapePath(shape, cx, cy, r) {
  ctx.beginPath();
  if (shape === 'star') {
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = (i % 2 === 0) ? r : r * 0.45;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
  } else if (shape === 'heart') {
    ctx.moveTo(cx, cy + r * 0.85);
    ctx.bezierCurveTo(cx - r * 1.25, cy + r * 0.05, cx - r * 0.75, cy - r * 1.05, cx, cy - r * 0.38);
    ctx.bezierCurveTo(cx + r * 0.75, cy - r * 1.05, cx + r * 1.25, cy + r * 0.05, cx, cy + r * 0.85);
    ctx.closePath();
  } else if (shape === 'shell') {
    ctx.moveTo(cx, cy + r * 0.85);
    ctx.lineTo(cx - r * 0.95, cy - r * 0.15);
    ctx.quadraticCurveTo(cx - r * 0.9, cy - r * 0.95, cx, cy - r * 0.95);
    ctx.quadraticCurveTo(cx + r * 0.9, cy - r * 0.95, cx + r * 0.95, cy - r * 0.15);
    ctx.closePath();
  } else if (shape === 'diamond') {
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.75, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.75, cy);
    ctx.closePath();
  } else if (shape === 'moon') {
    ctx.arc(cx, cy, r * 0.9, Math.PI * 0.3, Math.PI * 1.7, false);
    ctx.arc(cx + r * 0.42, cy, r * 0.68, Math.PI * 1.55, Math.PI * 0.45, true);
    ctx.closePath();
  } else { // fish
    ctx.ellipse(cx - r * 0.15, cy, r * 0.65, r * 0.45, 0, 0, Math.PI * 2);
    ctx.moveTo(cx + r * 0.4, cy);
    ctx.lineTo(cx + r * 0.95, cy - r * 0.45);
    ctx.lineTo(cx + r * 0.95, cy + r * 0.45);
    ctx.closePath();
  }
}

// Shell ridges drawn over the filled shell shape
function sandShellRidges(cx, cy, r, color) {
  if (!color) return;
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.12);
  for (var k = -2; k <= 2; k++) {
    ctx.beginPath(); ctx.moveTo(cx, cy + r * 0.75); ctx.lineTo(cx + k * r * 0.38, cy - r * 0.7); ctx.stroke();
  }
}

// Packed sand base, shared by blocks and the bucket's stand
function sandDrawBase(x, y, w, h, rim, rimW) {
  var g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#F3DDA6'); g.addColorStop(0.55, '#E5C485'); g.addColorStop(1, '#C9A160');
  ctx.fillStyle = g;
  rRect(x, y, w, h, 7 * S); ctx.fill();
  // grains
  ctx.save();
  rRect(x, y, w, h, 7 * S); ctx.clip();
  for (var i = 0; i < 26; i++) {
    var gx = x + ((i * 37) % 100) / 100 * w, gy = y + ((i * 61 + 13) % 100) / 100 * h;
    ctx.fillStyle = (i % 3 === 0) ? 'rgba(255,248,225,0.7)' : 'rgba(150,110,55,0.35)';
    ctx.beginPath(); ctx.arc(gx, gy, (0.9 + (i % 3) * 0.45) * S, 0, Math.PI * 2); ctx.fill();
  }
  // soft top highlight
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath(); ctx.ellipse(x + w * 0.5, y + h * 0.1, w * 0.45, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (rim) {
    ctx.strokeStyle = rim; ctx.lineWidth = rimW;
    rRect(x + rimW / 2, y + rimW / 2, w - rimW, h - rimW, 7 * S); ctx.stroke();
  }
}

function sandDrawBlock(cx, cy, w, h, g) {
  var grp = sandGroup(g);
  var x = cx - w / 2, y = cy - h / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(90,60,20,0.3)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
  sandDrawBase(x, y, w, h, null, 0);
  ctx.restore();
  // group-coloured rim
  ctx.strokeStyle = grp.color; ctx.lineWidth = 3 * S;
  rRect(x + 1.5 * S, y + 1.5 * S, w - 3 * S, h - 3 * S, 7 * S); ctx.stroke();
  // pressed-in mould shape: darker recess + group-colour fill
  var r = Math.min(w, h) * 0.27;
  ctx.save();
  ctx.translate(0, 1.2 * S);
  sandShapePath(grp.shape, cx, cy + h * 0.04, r);
  ctx.fillStyle = 'rgba(120,85,40,0.45)'; ctx.fill();
  ctx.restore();
  sandShapePath(grp.shape, cx, cy + h * 0.04, r);
  ctx.fillStyle = grp.color; ctx.fill();
  ctx.strokeStyle = grp.dark; ctx.lineWidth = 1.2 * S; ctx.stroke();
  if (grp.shape === 'shell') sandShellRidges(cx, cy + h * 0.04, r, grp.dark);
}

function sandDrawBucket(cx, cy, w, h, g, fill, total, t) {
  var grp = sandGroup(g);
  var x = cx - w / 2, y = cy - h / 2;
  // sand stand
  ctx.save();
  ctx.shadowColor = 'rgba(90,60,20,0.3)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
  sandDrawBase(x, y, w, h, null, 0);
  ctx.restore();
  ctx.strokeStyle = grp.color; ctx.lineWidth = 3 * S;
  rRect(x + 1.5 * S, y + 1.5 * S, w - 3 * S, h - 3 * S, 7 * S); ctx.stroke();

  // shovel stuck in the sand behind the pail (right side, leaning)
  ctx.save();
  ctx.translate(cx + w * 0.27, cy + h * 0.2);
  ctx.rotate(0.38);
  ctx.fillStyle = grp.light; ctx.strokeStyle = grp.dark; ctx.lineWidth = 1 * S;
  rRect(-w * 0.035, -h * 0.62, w * 0.07, h * 0.5, 2 * S); ctx.fill(); ctx.stroke();      // handle
  rRect(-w * 0.075, -h * 0.68, w * 0.15, h * 0.08, 2 * S); ctx.fill(); ctx.stroke();     // grip
  ctx.beginPath();                                                                          // blade
  ctx.moveTo(-w * 0.09, -h * 0.13);
  ctx.lineTo(w * 0.09, -h * 0.13);
  ctx.quadraticCurveTo(w * 0.09, h * 0.08, 0, h * 0.12);
  ctx.quadraticCurveTo(-w * 0.09, h * 0.08, -w * 0.09, -h * 0.13);
  ctx.closePath();
  ctx.fillStyle = grp.light; ctx.fill(); ctx.stroke();
  ctx.restore();

  // pail
  var pw = w * 0.56, ph = h * 0.5;
  var px = cx - w * 0.08, top = cy - h * 0.3;
  var topHalf = pw / 2, botHalf = pw * 0.36;
  // handle
  ctx.strokeStyle = grp.dark; ctx.lineWidth = 2 * S;
  ctx.beginPath(); ctx.ellipse(px, top, topHalf * 0.92, ph * 0.55, 0, Math.PI, Math.PI * 2); ctx.stroke();
  // body
  var bg = ctx.createLinearGradient(px - topHalf, 0, px + topHalf, 0);
  bg.addColorStop(0, grp.light); bg.addColorStop(0.45, grp.color); bg.addColorStop(1, grp.dark);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(px - topHalf, top);
  ctx.lineTo(px + topHalf, top);
  ctx.lineTo(px + botHalf, top + ph);
  ctx.quadraticCurveTo(px, top + ph + ph * 0.1, px - botHalf, top + ph);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = grp.dark; ctx.lineWidth = 1.2 * S; ctx.stroke();
  // sand inside (rises with collected sand)
  var ratio = total > 0 ? Math.min(1, fill / total) : 1;
  ctx.fillStyle = '#5E3B1A';
  ctx.beginPath(); ctx.ellipse(px, top, topHalf, ph * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  if (ratio > 0) {
    ctx.fillStyle = '#E9C98A';
    ctx.beginPath(); ctx.ellipse(px, top, topHalf * 0.9, ph * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(px, top, topHalf * 0.8, ph * 0.45 * ratio, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,248,225,0.5)';
    ctx.beginPath(); ctx.ellipse(px - topHalf * 0.25, top - ph * 0.2 * ratio, topHalf * 0.2, ph * 0.08 * ratio + 0.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  // rim
  ctx.strokeStyle = grp.light; ctx.lineWidth = 2.2 * S;
  ctx.beginPath(); ctx.ellipse(px, top, topHalf, ph * 0.13, 0, 0, Math.PI * 2); ctx.stroke();
  // group shape on the pail
  var sr = pw * 0.22;
  sandShapePath(grp.shape, px, top + ph * 0.55, sr);
  ctx.fillStyle = '#FFFFFF'; ctx.fill();
  if (grp.shape === 'shell') sandShellRidges(px, top + ph * 0.55, sr, grp.color);

  // pips: collected / total
  var n = Math.max(total, 1);
  var pr = Math.min(w * 0.06, 4.5 * S), gap = pr * 2.8;
  var py = y + h - pr * 2.1;
  var startX = cx - (n - 1) * gap / 2;
  for (var i = 0; i < n; i++) {
    ctx.beginPath(); ctx.arc(startX + i * gap, py, pr, 0, Math.PI * 2);
    ctx.fillStyle = i < fill ? grp.color : 'rgba(255,255,255,0.75)'; ctx.fill();
    ctx.strokeStyle = grp.dark; ctx.lineWidth = 1 * S; ctx.stroke();
  }
}

// ── Drawing layers ──
// Covers: called from frame() right after drawStock().
function drawSandLayer() {
  for (var i = 0; i < sandCovers.length; i++) {
    var c = sandCovers[i];
    if (c.state !== 'on') continue;
    var b = stock[c.idx];
    var ox = 0;
    if (b.shakeT > 0) ox = Math.sin(b.shakeT * 28) * 5 * S * b.shakeT;
    var cx = b.x + L.bw / 2 + ox, cy = b.y + L.bh / 2;
    ctx.save();
    ctx.translate(cx, cy);
    if (c.part === 'bucket') {
      var sc = 1 + c.popT * 0.1;
      var rot = c.nopeT > 0 ? Math.sin(c.nopeT * 30) * 0.06 * c.nopeT : 0;
      var alpha = 1, lift = 0;
      if (c.cleanT > 0) {
        var t = 1 - c.cleanT;
        sc *= 1 + Math.sin(t * Math.PI) * 0.18;
        if (t > 0.55) { alpha = 1 - (t - 0.55) / 0.45; lift = -(t - 0.55) * L.bh * 0.8; }
      }
      ctx.globalAlpha = alpha;
      ctx.translate(0, lift);
      ctx.rotate(rot); ctx.scale(sc, sc);
      sandDrawBucket(0, 0, L.bw, L.bh, c.g, c.fill, c.total, tick);
    } else {
      sandDrawBlock(0, 0, L.bw, L.bh, c.g);
    }
    ctx.restore();
  }
}

// Flying sand: called from frame() late, so it passes over everything.
function drawSandFx() {
  for (var i = 0; i < sandFlying.length; i++) {
    var f = sandFlying[i];
    var t = f.t, e = t * t * (3 - 2 * t);
    var x = f.fx + (f.tx - f.fx) * e;
    var y = f.fy + (f.ty - f.fy) * e - Math.sin(t * Math.PI) * L.bh * 1.1;
    var grp = sandGroup(f.g);
    var r = L.bw * (0.2 - t * 0.06);
    ctx.save();
    ctx.fillStyle = '#E5C485';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,248,225,0.6)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = grp.color; ctx.lineWidth = 2.5 * S;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

// ============================================================
// Level Editor support (called from editor.js)
// ============================================================

function editorSandCellStyle(cell, v) {
  var grp = sandGroup(v.sand.g || 0);
  var sym = SAND_SHAPE_SYMBOLS[grp.shape];
  cell.style.background = 'linear-gradient(160deg,#F3DDA6,#C9A160)';
  cell.style.borderColor = grp.color;
  cell.style.borderWidth = '3px';
  cell.title = grp.name + (v.sand.part === 'bucket' ? ' bucket' : ' sand') + ' over a ' + CLR_NAMES[v.ci] + ' box';
  var dot = '<span style="position:absolute;right:2px;bottom:1px;width:8px;height:8px;border-radius:50%;background:' +
    COLORS[v.ci].fill + ';border:1px solid rgba(0,0,0,0.25)"></span>';
  if (v.sand.part === 'bucket') {
    cell.innerHTML = '<span class="ed-cell-dot" style="font-size:15px;line-height:1">\uD83E\uDEA3</span>' +
      '<span style="position:absolute;left:2px;top:0;font-size:11px;color:' + grp.color + ';font-weight:900">' + sym + '</span>' + dot;
  } else {
    cell.innerHTML = '<span class="ed-cell-dot" style="font-size:17px;color:' + grp.color + ';font-weight:900">' + sym + '</span>' + dot;
  }
  cell.style.position = 'relative';
}

function editorSandClick(idx) {
  var v = editor.grid[idx];
  if (editor.sandPart === 'erase') {
    if (v && v.sand) { delete v.sand; }
  } else if (v && (v.tunnel || v.wall)) {
    editorShowToast('Sand covers go on boxes');
    return;
  } else {
    if (!v || !(v.ci >= 0)) {
      v = { ci: editor.activeColor >= 0 ? editor.activeColor : 0, type: 'default' };
      editor.grid[idx] = v;
    }
    if (v.sand && v.sand.g === editor.sandGroup && v.sand.part === editor.sandPart) {
      delete v.sand;   // same cover again: toggle off
    } else {
      if (editor.sandPart === 'bucket') {
        // one bucket per group: move it here
        for (var i = 0; i < editor.grid.length; i++) {
          var o = editor.grid[i];
          if (i !== idx && o && o.sand && o.sand.part === 'bucket' && o.sand.g === editor.sandGroup) delete o.sand;
        }
      }
      v.sand = { g: editor.sandGroup, part: editor.sandPart };
    }
  }
  editorRenderGrid();
  editorUpdateStats();
}

function editorRenderSandToolbar(el) {
  var row = document.createElement('div');
  row.className = 'ed-color-row';
  var parts = [['bucket', '\uD83E\uDEA3', 'Bucket'], ['block', '\u25A6', 'Sand block'], ['erase', '\u2716', 'Remove cover']];
  for (var p = 0; p < parts.length; p++) {
    var pb = document.createElement('button');
    pb.className = 'ed-tool' + (editor.sandPart === parts[p][0] ? ' active' : '');
    pb.style.background = parts[p][0] === 'erase' ? 'rgba(180,165,145,0.5)' : 'linear-gradient(160deg,#F3DDA6,#C9A160)';
    pb.style.fontSize = '15px';
    pb.innerHTML = parts[p][1];
    pb.title = parts[p][2];
    pb.setAttribute('data-part', parts[p][0]);
    pb.addEventListener('click', function () { editor.sandPart = this.getAttribute('data-part'); editorRenderToolbar(); });
    row.appendChild(pb);
  }
  var sep = document.createElement('span');
  sep.style.cssText = 'width:1px;height:24px;background:rgba(160,140,120,0.4);margin:0 4px';
  row.appendChild(sep);
  for (var g = 0; g < SAND_GROUPS.length; g++) {
    var gb = document.createElement('button');
    gb.className = 'ed-tool' + (editor.sandGroup === g ? ' active' : '');
    gb.style.background = SAND_GROUPS[g].color;
    gb.style.color = '#fff';
    gb.style.fontSize = '15px';
    gb.innerHTML = SAND_SHAPE_SYMBOLS[SAND_GROUPS[g].shape];
    gb.title = SAND_GROUPS[g].name;
    gb.setAttribute('data-g', g);
    gb.addEventListener('click', function () { editor.sandGroup = parseInt(this.getAttribute('data-g')); editorRenderToolbar(); });
    row.appendChild(gb);
  }
  el.appendChild(row);
  var hint = document.createElement('div');
  hint.className = 'ed-color-row';
  hint.innerHTML = '<span style="font-size:11px;color:#9C8A70">Pick a group, then click boxes: 1 bucket + 3 sand blocks next to it (side or diagonal). Empty cell = adds a box in the last colour.</span>';
  el.appendChild(hint);
}

function editorSandStats() {
  var buckets = {}, blocks = {};
  for (var i = 0; i < editor.grid.length; i++) {
    var v = editor.grid[i];
    if (!v || !v.sand) continue;
    var g = v.sand.g || 0;
    if (v.sand.part === 'bucket') { (buckets[g] = buckets[g] || []).push(i); }
    else { (blocks[g] = blocks[g] || []).push(i); }
  }
  var html = '', warn = '';
  for (var gi = 0; gi < SAND_GROUPS.length; gi++) {
    var bk = buckets[gi] || [], bl = blocks[gi] || [];
    if (bk.length === 0 && bl.length === 0) continue;
    var grp = SAND_GROUPS[gi];
    html += '<span class="ed-stat-chip" style="background:' + grp.color + '">' + SAND_SHAPE_SYMBOLS[grp.shape] + ' ' +
      (bk.length ? '\uD83E\uDEA3' : 'no bucket') + ' + ' + bl.length + ' sand</span>';
    if (warn) continue;
    if (bk.length === 0) { warn = grp.name + ': sand blocks have no bucket'; continue; }
    if (bl.length !== 3) { warn = grp.name + ': has ' + bl.length + ' sand blocks (expected 3)'; continue; }
    var br = Math.floor(bk[0] / 7), bc = bk[0] % 7;
    for (var k = 0; k < bl.length; k++) {
      var r = Math.floor(bl[k] / 7), c = bl[k] % 7;
      if (Math.abs(r - br) > 1 || Math.abs(c - bc) > 1) { warn = grp.name + ': a sand block is not next to its bucket'; break; }
    }
  }
  return { html: html, warn: warn };
}
