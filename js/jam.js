// ============================================================
// jam.js — Jam Jar & Fruit (prototype)
//
// Two kinds of cover, each sitting on top of one box:
//   • Jam Jar — a glass jar of jam with a cloth lid and a fruit
//     sticker. It takes no damage while any of its fruit is still on
//     the board.
//   • Fruit — fresh fruit of the jar's kind. One adjacent pick (a box
//     opened right next to it, up/down/left/right) collects it: the
//     fruit flies into its own jar and the jam level rises.
// When a jar has received all of its fruit it clears itself away on
// its own, uncovering the box underneath.
//
// A jar and its fruit form a group. Five groups: Orange, Strawberry,
// Green Apple, Blueberry, Raspberry. Jam shades are deep preserve
// tones, kept apart from the bright marble colours. Every cover of a
// group has a rim in its jam colour; dots under a jar count the fruit
// already collected.
//
// Level data: a box cell carries  jam: { g: 0-4, part: 'jar'|'fruit' }
// Fruit belongs next to its jar (side or diagonal).
// ============================================================

var JAM_GROUPS = [
  { name: 'Orange',      fruit: 'orange',     color: '#D9650B', light: '#F4A04A', dark: '#8F3F00' },
  { name: 'Strawberry',  fruit: 'strawberry', color: '#C3112B', light: '#EE5468', dark: '#760918' },
  { name: 'Green Apple', fruit: 'apple',      color: '#86B232', light: '#BEDD76', dark: '#4E6E17' },
  { name: 'Blueberry',   fruit: 'blueberry',  color: '#3A3688', light: '#7C78C8', dark: '#1F1C58' },
  { name: 'Raspberry',   fruit: 'raspberry',  color: '#961A52', light: '#D3588D', dark: '#580A2D' }
];

var JAM_FLY_FRAMES = 30;      // fruit flight to its jar, 0.5 s
var JAM_CLEAN_FRAMES = 40;    // jar clearing away, ~0.65 s
var JAM_NOPE_FRAMES = 24;     // jar wiggle when picked next to before its fruit is in
var JAM_START_LEVEL = 0.42;   // jam level in an empty jar (0..1 of the jar)

var jamCovers = [];    // { idx, g, part, state:'on'|'gone', fill, total, cleanT, nopeT, popT, shown }
var jamFlying = [];    // { g, fx, fy, tx, ty, t, jar }

// ── Helpers ──
function jamCoverAt(idx) {
  for (var i = 0; i < jamCovers.length; i++) {
    if (jamCovers[i].idx === idx && jamCovers[i].state === 'on') return jamCovers[i];
  }
  return null;
}

// Covered boxes cannot be tapped (called by isBoxTappable).
function jamBlocksBox(idx) {
  return jamCoverAt(idx) !== null;
}

function jamJarOf(g) {
  for (var i = 0; i < jamCovers.length; i++) {
    if (jamCovers[i].part === 'jar' && jamCovers[i].g === g) return jamCovers[i];
  }
  return null;
}

function jamGroup(g) { return JAM_GROUPS[((g % JAM_GROUPS.length) + JAM_GROUPS.length) % JAM_GROUPS.length]; }

// ── Init (called at the end of initGame) ──
function jamInit(lvl) {
  jamCovers = []; jamFlying = [];
  if (!lvl || !lvl.grid) return;
  for (var i = 0; i < stock.length; i++) {
    var cell = lvl.grid[i];
    var b = stock[i];
    if (!cell || !cell.jam || !b || b.empty || b.isWall || b.isTunnel) continue;
    jamCovers.push({ idx: i, g: cell.jam.g || 0, part: cell.jam.part === 'jar' ? 'jar' : 'fruit',
      state: 'on', fill: 0, total: 0, cleanT: 0, nopeT: 0, popT: 0, shown: 0 });
  }
  // Each jar waits for every fruit of its group.
  for (var k = 0; k < jamCovers.length; k++) {
    var c = jamCovers[k];
    if (c.part !== 'fruit') continue;
    var jar = jamJarOf(c.g);
    if (jar) jar.total++;
  }
  // A jar with no fruit at all is clear from the start; fruit with no jar just vanishes when picked.
  for (var m = 0; m < jamCovers.length; m++) {
    if (jamCovers[m].part === 'jar' && jamCovers[m].total === 0) jamCovers[m].state = 'gone';
  }
}

// ── Pick hook (called by handleTap after a box opens) ──
function jamOnPick(idx) {
  var row = Math.floor(idx / L.cols), col = idx % L.cols;
  var nbrs = [];
  if (row > 0)          nbrs.push(idx - L.cols);
  if (row < L.rows - 1) nbrs.push(idx + L.cols);
  if (col > 0)          nbrs.push(idx - 1);
  if (col < L.cols - 1) nbrs.push(idx + 1);
  for (var n = 0; n < nbrs.length; n++) {
    var cov = jamCoverAt(nbrs[n]);
    if (!cov) continue;
    if (cov.part === 'fruit') jamCollectFruit(cov);
    else if (cov.fill < cov.total) { cov.nopeT = 1; stock[cov.idx].shakeT = 0.35; }
  }
}

function jamCollectFruit(cov) {
  cov.state = 'gone';
  var b = stock[cov.idx];
  var cx = b.x + L.bw / 2, cy = b.y + L.bh / 2;
  var grp = jamGroup(cov.g);
  b.popT = 0.6;
  sfx.pop();
  jamSplash(cx, cy, grp, 12);
  var jar = jamJarOf(cov.g);
  if (!jar || jar.state !== 'on') return;
  var jb = stock[jar.idx];
  jamFlying.push({ g: cov.g, fx: cx, fy: cy, tx: jb.x + L.bw / 2, ty: jb.y + L.bh * 0.3, t: 0, jar: jar });
}

function jamSplash(x, y, grp, n) {
  for (var p = 0; p < n; p++) {
    var a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3.5;
    particles.push({ x: x, y: y, vx: Math.cos(a) * sp * S, vy: Math.sin(a) * sp * S - 1.5 * S,
      r: (1.5 + Math.random() * 2.5) * S, color: Math.random() > 0.4 ? grp.color : grp.light,
      life: 0.9, decay: 0.025 + Math.random() * 0.02, grav: true });
  }
}

// ── Per-frame update (called from update()) ──
function jamUpdate() {
  for (var i = jamFlying.length - 1; i >= 0; i--) {
    var f = jamFlying[i];
    f.t = Math.min(1, f.t + 1 / JAM_FLY_FRAMES);
    if (f.t >= 1) {
      jamFlying.splice(i, 1);
      var jar = f.jar;
      if (jar.state !== 'on') continue;
      jar.fill++;
      jar.popT = 1;
      sfx.sort();
      var jb = stock[jar.idx];
      jamSplash(jb.x + L.bw / 2, jb.y + L.bh * 0.25, jamGroup(jar.g), 8);
      if (jar.fill >= jar.total) { jar.cleanT = 1; }
    }
  }
  for (var k = 0; k < jamCovers.length; k++) {
    var c = jamCovers[k];
    if (c.nopeT > 0) c.nopeT = Math.max(0, c.nopeT - 1 / JAM_NOPE_FRAMES);
    if (c.popT > 0) c.popT = Math.max(0, c.popT - 0.05);
    if (c.part === 'jar') {
      var target = c.total > 0 ? Math.min(1, c.fill / c.total) : 1;
      c.shown += (target - c.shown) * 0.12;   // jam level eases up
    }
    if (c.part === 'jar' && c.state === 'on' && c.cleanT > 0) {
      c.cleanT = Math.max(0, c.cleanT - 1 / JAM_CLEAN_FRAMES);
      if (c.cleanT === 0) {
        c.state = 'gone';
        var b = stock[c.idx];
        var g = jamGroup(c.g);
        b.popT = 1;
        sfx.complete();
        spawnBurst(b.x + L.bw / 2, b.y + L.bh / 2, g.color, 18);
        spawnConfetti(b.x + L.bw / 2, b.y + L.bh / 2, 10);
        jamSplash(b.x + L.bw / 2, b.y + L.bh / 2, g, 12);
      }
    }
  }
}

// ============================================================
// Drawing — every helper takes its 2D context (c) so the editor can
// reuse them on small canvases. Sizes are relative to the cell.
// ============================================================

function jamRoundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

// ── Fruit ──
function jamLeaf(c, x, y, len, ang, col) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.fillStyle = col || '#4FA12E';
  c.beginPath(); c.moveTo(0, 0);
  c.quadraticCurveTo(len * 0.5, -len * 0.35, len, 0);
  c.quadraticCurveTo(len * 0.5, len * 0.35, 0, 0);
  c.fill();
  c.restore();
}

function jamDrawFruit(c, kind, cx, cy, r) {
  c.save();
  var lw = Math.max(0.8, r * 0.06);
  if (kind === 'orange') {
    var g = c.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#FFC46B'); g.addColorStop(0.6, '#F58A12'); g.addColorStop(1, '#C25E00');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(160,70,0,0.35)';
    for (var d = 0; d < 9; d++) {
      var da = d * 2.4, dr = r * (0.25 + (d % 3) * 0.22);
      c.beginPath(); c.arc(cx + Math.cos(da) * dr, cy + Math.sin(da) * dr, r * 0.04, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath(); c.ellipse(cx - r * 0.38, cy - r * 0.4, r * 0.2, r * 0.12, -0.6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#5B3A12'; c.beginPath(); c.arc(cx + r * 0.05, cy - r * 0.92, r * 0.09, 0, Math.PI * 2); c.fill();
    jamLeaf(c, cx + r * 0.08, cy - r * 0.95, r * 0.7, -0.5, '#3F9A2B');
  } else if (kind === 'strawberry') {
    var g2 = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g2.addColorStop(0, '#FF5A5F'); g2.addColorStop(1, '#B30F25');
    c.fillStyle = g2;
    c.beginPath();
    c.moveTo(cx, cy + r);
    c.bezierCurveTo(cx - r * 0.6, cy + r * 0.75, cx - r * 1.05, cy - r * 0.1, cx - r * 0.85, cy - r * 0.55);
    c.quadraticCurveTo(cx, cy - r * 0.85, cx + r * 0.85, cy - r * 0.55);
    c.bezierCurveTo(cx + r * 1.05, cy - r * 0.1, cx + r * 0.6, cy + r * 0.75, cx, cy + r);
    c.closePath(); c.fill();
    c.fillStyle = '#FFE38A';
    var seeds = [[-0.45, -0.25], [0, -0.3], [0.45, -0.25], [-0.25, 0.1], [0.25, 0.1], [-0.5, 0.05], [0.5, 0.05], [0, 0.45], [-0.18, 0.62], [0.18, 0.62], [0, 0.05]];
    for (var s = 0; s < seeds.length; s++) {
      c.beginPath(); c.ellipse(cx + seeds[s][0] * r, cy + seeds[s][1] * r, r * 0.045, r * 0.07, 0, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#3E9A2A';
    for (var l = 0; l < 5; l++) {
      jamLeaf(c, cx, cy - r * 0.62, r * 0.55, -Math.PI / 2 + (l - 2) * 0.55, '#3E9A2A');
    }
    c.fillStyle = '#2E7A1E'; c.fillRect(cx - lw, cy - r * 1.05, lw * 2, r * 0.35);
  } else if (kind === 'apple') {
    var g3 = c.createRadialGradient(cx - r * 0.35, cy - r * 0.25, r * 0.1, cx, cy, r * 1.05);
    g3.addColorStop(0, '#D9F27C'); g3.addColorStop(0.6, '#8CC43A'); g3.addColorStop(1, '#5B8A1E');
    c.fillStyle = g3;
    c.beginPath();
    c.moveTo(cx, cy - r * 0.62);
    c.bezierCurveTo(cx - r * 0.55, cy - r * 1.0, cx - r * 1.1, cy - r * 0.55, cx - r * 0.95, cy + r * 0.15);
    c.bezierCurveTo(cx - r * 0.8, cy + r * 0.85, cx - r * 0.3, cy + r * 1.0, cx, cy + r * 0.85);
    c.bezierCurveTo(cx + r * 0.3, cy + r * 1.0, cx + r * 0.8, cy + r * 0.85, cx + r * 0.95, cy + r * 0.15);
    c.bezierCurveTo(cx + r * 1.1, cy - r * 0.55, cx + r * 0.55, cy - r * 1.0, cx, cy - r * 0.62);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath(); c.ellipse(cx - r * 0.45, cy - r * 0.25, r * 0.13, r * 0.25, 0.3, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#6B4420'; c.lineWidth = lw * 1.8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx, cy - r * 0.55); c.quadraticCurveTo(cx + r * 0.05, cy - r * 0.9, cx + r * 0.18, cy - r * 1.05); c.stroke();
    jamLeaf(c, cx + r * 0.1, cy - r * 0.85, r * 0.6, -0.35, '#4FA12E');
  } else if (kind === 'blueberry') {
    var spots = [[-0.42, 0.2, 0.55], [0.42, 0.22, 0.55], [0, -0.3, 0.58]];
    for (var b = 0; b < spots.length; b++) {
      var bx = cx + spots[b][0] * r, by = cy + spots[b][1] * r, br = spots[b][2] * r;
      var g4 = c.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.1, bx, by, br);
      g4.addColorStop(0, '#8C93E8'); g4.addColorStop(0.55, '#3C3F9E'); g4.addColorStop(1, '#1E1F5E');
      c.fillStyle = g4; c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(200,210,255,0.25)';
      c.beginPath(); c.arc(bx - br * 0.3, by - br * 0.3, br * 0.35, 0, Math.PI * 2); c.fill();
      // crown
      c.strokeStyle = '#191A4A'; c.lineWidth = lw * 1.2;
      for (var k = 0; k < 5; k++) {
        var ka = k * Math.PI * 2 / 5;
        c.beginPath(); c.moveTo(bx + br * 0.15 * Math.cos(ka), by - br * 0.35 + br * 0.15 * Math.sin(ka));
        c.lineTo(bx + br * 0.3 * Math.cos(ka), by - br * 0.35 + br * 0.3 * Math.sin(ka)); c.stroke();
      }
    }
  } else { // raspberry
    var rows = [[3, -0.45], [4, -0.12], [4, 0.2], [3, 0.5], [2, 0.76]];
    var dr2 = r * 0.21;
    for (var ri = 0; ri < rows.length; ri++) {
      var cnt = rows[ri][0], yy = cy + rows[ri][1] * r;
      for (var ci = 0; ci < cnt; ci++) {
        var xx = cx + (ci - (cnt - 1) / 2) * dr2 * 1.75;
        var g5 = c.createRadialGradient(xx - dr2 * 0.3, yy - dr2 * 0.3, dr2 * 0.1, xx, yy, dr2);
        g5.addColorStop(0, '#FF7FAE'); g5.addColorStop(0.6, '#C8215E'); g5.addColorStop(1, '#7C0D36');
        c.fillStyle = g5; c.beginPath(); c.arc(xx, yy, dr2, 0, Math.PI * 2); c.fill();
      }
    }
    for (var lf = 0; lf < 4; lf++) jamLeaf(c, cx, cy - r * 0.62, r * 0.5, -Math.PI / 2 + (lf - 1.5) * 0.6, '#3E9A2A');
  }
  c.restore();
}

// ── Wooden board under every cover, with a rim in the jam colour ──
function jamDrawTile(c, x, y, w, h, grp) {
  var rad = w * 0.12;
  var g = c.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#F6E6C8'); g.addColorStop(1, '#DDC39A');
  c.fillStyle = g;
  jamRoundRect(c, x, y, w, h, rad); c.fill();
  c.save();
  jamRoundRect(c, x, y, w, h, rad); c.clip();
  c.strokeStyle = 'rgba(160,120,70,0.18)'; c.lineWidth = Math.max(1, w * 0.02);
  for (var i = 1; i < 4; i++) {
    c.beginPath(); c.moveTo(x, y + h * i / 4 + Math.sin(i) * h * 0.03);
    c.bezierCurveTo(x + w * 0.3, y + h * i / 4 - h * 0.04, x + w * 0.7, y + h * i / 4 + h * 0.04, x + w, y + h * i / 4); c.stroke();
  }
  c.restore();
  var rw = Math.max(2, w * 0.065);
  c.strokeStyle = grp.color; c.lineWidth = rw;
  jamRoundRect(c, x + rw / 2, y + rw / 2, w - rw, h - rw, rad); c.stroke();
}

function jamDrawFruitCover(c, cx, cy, w, h, g) {
  var grp = jamGroup(g);
  jamDrawTile(c, cx - w / 2, cy - h / 2, w, h, grp);
  // a second, smaller fruit behind for a little pile
  jamDrawFruit(c, grp.fruit, cx + w * 0.2, cy - h * 0.14, w * 0.16);
  jamDrawFruit(c, grp.fruit, cx - w * 0.04, cy + h * 0.06, w * 0.27);
}

function jamDrawJar(c, cx, cy, w, h, g, level, fill, total) {
  var grp = jamGroup(g);
  var x = cx - w / 2, y = cy - h / 2;
  jamDrawTile(c, x, y, w, h, grp);

  var jw = w * 0.7, jh = h * 0.56;
  var jx = cx - jw / 2, jy = cy - h * 0.26;
  var jr = jw * 0.2;
  // glass body
  c.fillStyle = 'rgba(225,240,250,0.55)';
  jamRoundRect(c, jx, jy, jw, jh, jr); c.fill();
  // jam inside
  var lv = JAM_START_LEVEL + (1 - JAM_START_LEVEL) * Math.max(0, Math.min(1, level));
  var inset = jw * 0.07;
  var top = jy + jh - (jh - inset * 2) * lv - inset;
  c.save();
  jamRoundRect(c, jx + inset, jy + inset, jw - inset * 2, jh - inset * 2, jr * 0.7); c.clip();
  var jg = c.createLinearGradient(jx, 0, jx + jw, 0);
  jg.addColorStop(0, grp.dark); jg.addColorStop(0.35, grp.color); jg.addColorStop(0.7, grp.color); jg.addColorStop(1, grp.dark);
  c.fillStyle = jg;
  c.fillRect(jx, top, jw, jy + jh - top);
  c.fillStyle = grp.light;
  c.beginPath(); c.ellipse(cx, top, jw * 0.45, jh * 0.04 + 0.5, 0, 0, Math.PI * 2); c.fill();
  c.restore();
  // glass outline + shine
  c.strokeStyle = 'rgba(120,150,170,0.65)'; c.lineWidth = Math.max(1, w * 0.025);
  jamRoundRect(c, jx, jy, jw, jh, jr); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.6)';
  jamRoundRect(c, jx + jw * 0.1, jy + jh * 0.12, jw * 0.08, jh * 0.6, jw * 0.04); c.fill();
  // neck ring
  c.fillStyle = 'rgba(200,220,232,0.9)';
  jamRoundRect(c, jx + jw * 0.04, jy - jh * 0.06, jw * 0.92, jh * 0.12, jh * 0.05); c.fill();
  // cloth lid (gingham) tied with string
  var lx = jx - jw * 0.06, ly = jy - jh * 0.3, lw = jw * 1.12, lh = jh * 0.3;
  c.save();
  c.beginPath();
  c.moveTo(lx, ly + lh);
  c.quadraticCurveTo(lx + lw * 0.05, ly, lx + lw * 0.5, ly);
  c.quadraticCurveTo(lx + lw * 0.95, ly, lx + lw, ly + lh);
  for (var sc = 6; sc >= 0; sc--) { c.lineTo(lx + lw * sc / 6, ly + lh + (sc % 2 ? lh * 0.22 : 0)); }
  c.closePath();
  c.fillStyle = '#FFFFFF'; c.fill();
  c.clip();
  c.fillStyle = grp.color; c.globalAlpha = 0.55;
  var cs = lw / 7;
  for (var gx = 0; gx < 8; gx++) c.fillRect(lx + gx * cs, ly, cs * 0.5, lh * 1.3);
  for (var gy = 0; gy < 4; gy++) c.fillRect(lx, ly + gy * cs * 0.9, lw, cs * 0.45);
  c.restore();
  c.strokeStyle = '#B08A55'; c.lineWidth = Math.max(1, w * 0.03);
  c.beginPath(); c.moveTo(jx + jw * 0.02, jy + jh * 0.01); c.lineTo(jx + jw * 0.98, jy + jh * 0.01); c.stroke();
  // fruit sticker
  var sr = jw * 0.22, sx = cx, sy = jy + jh * 0.42;
  c.fillStyle = '#FFFDF5';
  c.beginPath(); c.arc(sx, sy, sr, 0, Math.PI * 2); c.fill();
  c.strokeStyle = grp.color; c.lineWidth = Math.max(1, sr * 0.14);
  c.beginPath(); c.arc(sx, sy, sr * 0.9, 0, Math.PI * 2); c.stroke();
  jamDrawFruit(c, grp.fruit, sx, sy + sr * 0.05, sr * 0.58);

  // dots: collected / total
  if (total > 0) {
    var pr = Math.max(1.5, w * 0.045), gap = pr * 2.8;
    var py = y + h - pr * 2.2;
    var startX = cx - (total - 1) * gap / 2;
    for (var i = 0; i < total; i++) {
      c.beginPath(); c.arc(startX + i * gap, py, pr, 0, Math.PI * 2);
      c.fillStyle = i < fill ? grp.color : 'rgba(255,255,255,0.9)'; c.fill();
      c.strokeStyle = grp.dark; c.lineWidth = Math.max(0.8, pr * 0.3); c.stroke();
    }
  }
}

// ── Drawing layers ──
// Covers: called from frame() right after drawStock().
function drawJamLayer() {
  for (var i = 0; i < jamCovers.length; i++) {
    var cv = jamCovers[i];
    if (cv.state !== 'on') continue;
    var b = stock[cv.idx];
    var ox = 0;
    if (b.shakeT > 0) ox = Math.sin(b.shakeT * 28) * 5 * S * b.shakeT;
    ctx.save();
    ctx.translate(b.x + L.bw / 2 + ox, b.y + L.bh / 2);
    if (cv.part === 'jar') {
      var sc = 1 + cv.popT * 0.1;
      var rot = cv.nopeT > 0 ? Math.sin(cv.nopeT * 30) * 0.06 * cv.nopeT : 0;
      var alpha = 1, lift = 0;
      if (cv.cleanT > 0) {
        var t = 1 - cv.cleanT;
        sc *= 1 + Math.sin(t * Math.PI) * 0.18;
        if (t > 0.55) { alpha = 1 - (t - 0.55) / 0.45; lift = -(t - 0.55) * L.bh * 0.8; }
      }
      ctx.globalAlpha = alpha;
      ctx.translate(0, lift);
      ctx.rotate(rot); ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(80,50,20,0.25)'; ctx.shadowBlur = 4 * S; ctx.shadowOffsetY = 2 * S;
      jamDrawJar(ctx, 0, 0, L.bw, L.bh, cv.g, cv.shown, cv.fill, cv.total);
    } else {
      jamDrawFruitCover(ctx, 0, 0, L.bw, L.bh, cv.g);
    }
    ctx.restore();
  }
}

// Flying fruit: called from frame() late, so it passes over everything.
function drawJamFx() {
  for (var i = 0; i < jamFlying.length; i++) {
    var f = jamFlying[i];
    var t = f.t, e = t * t * (3 - 2 * t);
    var x = f.fx + (f.tx - f.fx) * e;
    var y = f.fy + (f.ty - f.fy) * e - Math.sin(t * Math.PI) * L.bh * 1.1;
    var grp = jamGroup(f.g);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(t * Math.PI * 2);
    jamDrawFruit(ctx, grp.fruit, 0, 0, L.bw * (0.26 - t * 0.1));
    ctx.restore();
  }
}

// ============================================================
// Level Editor support (called from editor.js)
// ============================================================

function jamMiniCanvas(size, drawFn) {
  var cv = document.createElement('canvas');
  var dpr = window.devicePixelRatio || 1;
  cv.width = size * dpr; cv.height = size * dpr;
  cv.style.width = size + 'px'; cv.style.height = size + 'px';
  cv.style.pointerEvents = 'none';
  var c = cv.getContext('2d');
  c.scale(dpr, dpr);
  drawFn(c, size);
  return cv;
}

function editorJamCellStyle(cell, v) {
  var grp = jamGroup(v.jam.g || 0);
  cell.style.background = 'transparent';
  cell.style.borderColor = 'transparent';
  cell.style.position = 'relative';
  cell.style.padding = '0';
  cell.title = grp.name + (v.jam.part === 'jar' ? ' jar' : ' fruit') + ' over a ' + CLR_NAMES[v.ci] + ' box';
  cell.innerHTML = '';
  var size = cell.getBoundingClientRect().width || 40;
  size = Math.max(28, Math.min(size, 64));
  var mini = jamMiniCanvas(size, function (c, s) {
    if (v.jam.part === 'jar') jamDrawJar(c, s / 2, s / 2, s, s, v.jam.g || 0, 0, 0, 0);
    else jamDrawFruitCover(c, s / 2, s / 2, s, s, v.jam.g || 0);
  });
  mini.style.position = 'absolute'; mini.style.left = '50%'; mini.style.top = '50%';
  mini.style.transform = 'translate(-50%,-50%)';
  cell.appendChild(mini);
  var dot = document.createElement('span');
  dot.style.cssText = 'position:absolute;right:1px;bottom:1px;width:8px;height:8px;border-radius:50%;border:1px solid rgba(0,0,0,0.3);background:' + COLORS[v.ci].fill;
  cell.appendChild(dot);
}

function editorJamClick(idx) {
  var v = editor.grid[idx];
  if (editor.jamPart === 'erase') {
    if (v && v.jam) { delete v.jam; }
  } else if (v && (v.tunnel || v.wall)) {
    editorShowToast('Jars and fruit go on boxes');
    return;
  } else {
    if (!v || !(v.ci >= 0)) {
      v = { ci: editor.activeColor >= 0 ? editor.activeColor : 0, type: 'default' };
      editor.grid[idx] = v;
    }
    if (v.jam && v.jam.g === editor.jamGroup && v.jam.part === editor.jamPart) {
      delete v.jam;   // same cover again: toggle off
    } else {
      if (editor.jamPart === 'jar') {
        // one jar per group: move it here
        for (var i = 0; i < editor.grid.length; i++) {
          var o = editor.grid[i];
          if (i !== idx && o && o.jam && o.jam.part === 'jar' && o.jam.g === editor.jamGroup) delete o.jam;
        }
      }
      v.jam = { g: editor.jamGroup, part: editor.jamPart };
    }
  }
  editorRenderGrid();
  editorUpdateStats();
}

function editorRenderJamToolbar(el) {
  var row = document.createElement('div');
  row.className = 'ed-color-row';
  var grp = jamGroup(editor.jamGroup);
  var parts = [['jar', 'Jar'], ['fruit', 'Fruit'], ['erase', 'Remove cover']];
  for (var p = 0; p < parts.length; p++) {
    var pb = document.createElement('button');
    pb.className = 'ed-tool' + (editor.jamPart === parts[p][0] ? ' active' : '');
    pb.title = parts[p][1];
    pb.setAttribute('data-part', parts[p][0]);
    pb.style.position = 'relative';
    if (parts[p][0] === 'erase') {
      pb.style.background = 'rgba(180,165,145,0.5)';
      pb.innerHTML = '\u2716';
    } else {
      pb.style.background = 'transparent';
      pb.style.padding = '0';
      (function (part) {
        pb.appendChild(jamMiniCanvas(30, function (c, s) {
          if (part === 'jar') jamDrawJar(c, s / 2, s / 2, s, s, editor.jamGroup, 0.5, 0, 0);
          else jamDrawFruitCover(c, s / 2, s / 2, s, s, editor.jamGroup);
        }));
      })(parts[p][0]);
    }
    pb.addEventListener('click', function () { editor.jamPart = this.getAttribute('data-part'); editorRenderToolbar(); });
    row.appendChild(pb);
  }
  var sep = document.createElement('span');
  sep.style.cssText = 'width:1px;height:24px;background:rgba(160,140,120,0.4);margin:0 4px';
  row.appendChild(sep);
  for (var g = 0; g < JAM_GROUPS.length; g++) {
    var gb = document.createElement('button');
    gb.className = 'ed-tool' + (editor.jamGroup === g ? ' active' : '');
    gb.style.background = JAM_GROUPS[g].color;
    gb.style.padding = '0';
    gb.title = JAM_GROUPS[g].name;
    gb.setAttribute('data-g', g);
    (function (gi) {
      gb.appendChild(jamMiniCanvas(26, function (c, s) { jamDrawFruit(c, JAM_GROUPS[gi].fruit, s / 2, s / 2 + 1, s * 0.34); }));
    })(g);
    gb.addEventListener('click', function () { editor.jamGroup = parseInt(this.getAttribute('data-g')); editorRenderToolbar(); });
    row.appendChild(gb);
  }
  el.appendChild(row);
  var hint = document.createElement('div');
  hint.className = 'ed-color-row';
  hint.innerHTML = '<span style="font-size:11px;color:#9C8A70">' + grp.name + ': click boxes to place 1 jar + 3 fruit next to it (side or diagonal). Empty cell = adds a box in the last colour.</span>';
  el.appendChild(hint);
}

function editorJamStats() {
  var jars = {}, fruits = {};
  for (var i = 0; i < editor.grid.length; i++) {
    var v = editor.grid[i];
    if (!v || !v.jam) continue;
    var g = v.jam.g || 0;
    if (v.jam.part === 'jar') { (jars[g] = jars[g] || []).push(i); }
    else { (fruits[g] = fruits[g] || []).push(i); }
  }
  var html = '', warn = '';
  for (var gi = 0; gi < JAM_GROUPS.length; gi++) {
    var jr = jars[gi] || [], fr = fruits[gi] || [];
    if (jr.length === 0 && fr.length === 0) continue;
    var grp = JAM_GROUPS[gi];
    html += '<span class="ed-stat-chip" style="background:' + grp.color + '">' + grp.name + ': ' +
      (jr.length ? 'jar' : 'no jar') + ' + ' + fr.length + ' fruit</span>';
    if (warn) continue;
    if (jr.length === 0) { warn = grp.name + ': fruit has no jar'; continue; }
    if (fr.length !== 3) { warn = grp.name + ': has ' + fr.length + ' fruit (expected 3)'; continue; }
    var br = Math.floor(jr[0] / 7), bc = jr[0] % 7;
    for (var k = 0; k < fr.length; k++) {
      var r = Math.floor(fr[k] / 7), c = fr[k] % 7;
      if (Math.abs(r - br) > 1 || Math.abs(c - bc) > 1) { warn = grp.name + ': a fruit is not next to its jar'; break; }
    }
  }
  return { html: html, warn: warn };
}
