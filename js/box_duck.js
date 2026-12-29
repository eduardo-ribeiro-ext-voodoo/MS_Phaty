// ============================================================
// box_duck.js — Duck box (Rubber Ducks prototype)
// A normal box with a rubber Duck resting on it. Looks and plays
// like a Default box; the Duck itself is drawn by duck.js on top
// of the grid. Opening this box or a box next to it knocks the
// Duck down onto the belt.
// ============================================================

// The Duck travels as its own "colour" so the belt, physics and
// particle code can treat it like a marble where that is enough.
var DUCK_CI = COLORS.length;
COLORS.push({ fill: '#FFD43B', light: '#FFE98A', dark: '#E0A800', glow: 'rgba(255,212,59,0.5)' });

registerBoxType('duck', {
  label: 'Duck',
  editorColor: '#FFD43B',

  drawClosed: function (ctx, x, y, w, h, ci, S, tick, idlePhase) {
    getBoxType('default').drawClosed(ctx, x, y, w, h, ci, S, tick, idlePhase);
  },

  drawReveal: function (ctx, x, y, w, h, ci, S, phase, remaining, tick) {
    getBoxType('default').drawReveal(ctx, x, y, w, h, ci, S, phase, remaining, tick);
  },

  editorCellStyle: function (ci) {
    var c = COLORS[ci];
    return { background: 'linear-gradient(135deg,' + c.light + ',' + c.dark + ')', borderColor: '#FFD43B' };
  },

  editorCellHTML: function (ci) {
    return '<span class="ed-cell-dot">\uD83E\uDD86</span>';
  }
});
