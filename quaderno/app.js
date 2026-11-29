'use strict';

/* ================= Utilità ================= */
const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDay = k => parseDay(k).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtStamp = t => {
  const d = new Date(t), now = new Date();
  if (dayKey(d) === dayKey(now)) return 'Oggi, ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
const isNarrow = () => window.innerWidth <= 900;

/* ================= Database (memoria dell'iPad: IndexedDB) ================= */
const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('quaderno', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('events')) d.createObjectStore('events', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    all: s => run(s, 'readonly', st => st.getAll()),
    put: (s, v) => run(s, 'readwrite', st => st.put(v)),
    del: (s, id) => run(s, 'readwrite', st => st.delete(id)),
  };
})();

/* ================= Stato ================= */
const prefs = Object.assign({
  tool: 'pen', penColor: '#2b2620', hlColor: '#ffe14d', stickyColor: '#ffe873', size: 2.5, finger: false, lastNote: null, view: 'notes'
}, JSON.parse(localStorage.getItem('quaderno-prefs') || '{}'));
const savePrefs = () => localStorage.setItem('quaderno-prefs', JSON.stringify(prefs));

const PEN_COLORS = ['#2b2620', '#1f5eff', '#d9342b', '#1a9b4b', '#8e44ad'];
const HL_COLORS = ['#ffe14d', '#8be28d', '#ff9ecb', '#86d3ff'];
const STICKY_COLORS = ['#ffe873', '#ffb3c7', '#a8dcff', '#b5eba0', '#ffc98a', '#d6c1ff'];
const EV_COLORS = ['#c2643a', '#1f5eff', '#1a9b4b', '#8e44ad', '#d9a400'];

const state = {
  notes: [], events: [], current: null,
  calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selDay: dayKey(new Date()),
  editingEvent: null, evColor: EV_COLORS[0],
};

/* ================= Salvataggio ================= */
let saveTimer = null;
const ic = (name, cls = 'i') => `<svg class="${cls}"><use href="#i-${name}"/></svg>`;
function setStatus(t, kind = '') { $('#statusText').textContent = t; $('#status').className = kind; }
function markDirty() {
  const n = state.current; if (!n) return;
  n.updated = Date.now(); n._dirty = true;
  setStatus('Salvataggio…', 'saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}
function serialize(n) { const { _dirty, ...rest } = n; return rest; }
async function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  const n = state.current;
  if (!n || !n._dirty) return;
  n._dirty = false;
  try { await DB.put('notes', serialize(n)); setStatus("Salvato sull'iPad"); }
  catch (e) { n._dirty = true; setStatus('Errore nel salvataggio', 'error'); console.error(e); }
  renderNoteList();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
window.addEventListener('pagehide', flushSave);

/* ================= Elenco note ================= */
const noteTitle = n => n.title.trim() || n.text.trim().split('\n')[0].slice(0, 60) || (n.strokes.length ? 'Nota a mano' : 'Nota senza titolo');

function renderNoteList() {
  const q = $('#search').value.trim().toLowerCase();
  const list = state.notes
    .filter(n => !q || (n.title + ' ' + n.text).toLowerCase().includes(q))
    .sort((a, b) => b.updated - a.updated);
  $('#noteList').innerHTML = list.map(n => `
    <li data-id="${n.id}" class="${state.current && state.current.id === n.id ? 'active' : ''}">
      <div class="t">${esc(noteTitle(n))}</div>
      <div class="m"><span>${fmtStamp(n.updated)}</span>${n.strokes.length ? ic('pen') : ''}${n.stickies && n.stickies.length ? ic('sticky') : ''}${n.date ? ic('calendar') + '<span>' + esc(parseDay(n.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })) + '</span>' : ''}</div>
      ${n.text.trim() ? `<div class="p">${esc(n.text.trim().slice(0, 90))}</div>` : ''}
    </li>`).join('') || `<li class="none">${q ? 'Nessun risultato' : 'Nessuna nota'}</li>`;
}
$('#noteList').addEventListener('click', e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  openNote(state.notes.find(n => n.id === li.dataset.id));
  if (isNarrow()) document.body.classList.add('side-hidden');
});
$('#search').addEventListener('input', renderNoteList);

async function newNote(date = null) {
  await flushSave();
  const n = {
    id: uid(), title: date ? 'Note del ' + parseDay(date).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : '',
    text: '', strokes: [], stickies: [], paper: 'lines', date, created: Date.now(), updated: Date.now()
  };
  state.notes.push(n);
  await DB.put('notes', serialize(n));
  showView('notes');
  openNote(n);
  if (isNarrow()) document.body.classList.add('side-hidden');
  if (!date) setTimeout(() => $('#noteTitle').focus(), 50);
}
$('#newNote').onclick = () => newNote();
$('#emptyNew').onclick = () => newNote();

$('#deleteNote').onclick = async () => {
  const n = state.current; if (!n) return;
  if (!confirm(`Eliminare "${noteTitle(n)}"? Non si può annullare.`)) return;
  clearTimeout(saveTimer); n._dirty = false;
  await DB.del('notes', n.id);
  state.notes = state.notes.filter(x => x.id !== n.id);
  state.current = null;
  const next = [...state.notes].sort((a, b) => b.updated - a.updated)[0];
  next ? openNote(next) : showEmpty();
  renderNoteList();
};

/* ================= Editor ================= */
const scroller = $('#scroller'), paper = $('#paper'), canvas = $('#ink'), ctx = canvas.getContext('2d');
const ta = $('#noteText'), titleIn = $('#noteTitle');
let undoStack = [], redoStack = [];

function showEmpty() {
  $('#empty').hidden = false;
  titleIn.value = ''; ta.value = ''; $('#noteDate').innerHTML = '';
  $('#stickies').innerHTML = '';
  redraw();
}

function openNote(n) {
  if (!n) return showEmpty();
  if (state.current && state.current !== n) flushSave();
  state.current = n;
  undoStack = []; redoStack = []; updateUndoBtns();
  $('#empty').hidden = true;
  titleIn.value = n.title;
  ta.value = n.text;
  $('#paperSel').value = n.paper || 'lines';
  paper.className = n.paper || 'lines';
  $('#noteDate').innerHTML = n.date ? ic('calendar') + esc(fmtDay(n.date)) : '';
  prefs.lastNote = n.id; savePrefs();
  autoGrow();
  scroller.scrollTop = 0;
  resizeCanvas();
  renderStickies();
  layoutPaper();
  renderNoteList();
}

titleIn.addEventListener('input', () => { if (!state.current) return; state.current.title = titleIn.value; markDirty(); });
ta.addEventListener('input', () => { if (!state.current) return; state.current.text = ta.value; autoGrow(); layoutPaper(); markDirty(); });
$('#paperSel').addEventListener('change', e => {
  if (!state.current) return;
  state.current.paper = e.target.value; paper.className = e.target.value; markDirty();
});

function autoGrow() { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

function layoutPaper(extraY = 0) {
  const n = state.current; if (!n) return;
  let maxY = extraY;
  for (const s of n.strokes) maxY = Math.max(maxY, bbox(s).maxY);
  for (const p of n.stickies || []) maxY = Math.max(maxY, p.y + p.h);
  const vh = scroller.clientHeight;
  const h = Math.max(vh * 1.3, maxY + vh * 0.8, ta.offsetTop + ta.offsetHeight + vh * 0.5);
  paper.style.height = Math.ceil(h) + 'px';
}

/* ---------- Strumenti ---------- */
function setTool(t) {
  if (t === 'sticky' && prefs.tool !== 'sticky') state.prevTool = prefs.tool;
  prefs.tool = t; savePrefs();
  document.querySelectorAll('#toolSeg button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  document.body.classList.toggle('tool-text', t === 'text');
  document.body.classList.toggle('tool-sticky', t === 'sticky');
  if (t !== 'text') ta.blur();
  renderColors();
}
function renderColors() {
  const t = prefs.tool;
  const box = $('#colors');
  const bare = t === 'text' || t === 'eraser';
  $('#palette').classList.toggle('compact', bare);
  if (bare) { box.innerHTML = ''; $('#sizeSeg').style.display = 'none'; return; }
  $('#sizeSeg').style.display = '';
  const list = t === 'highlighter' ? HL_COLORS : t === 'sticky' ? STICKY_COLORS : PEN_COLORS;
  const cur = t === 'highlighter' ? prefs.hlColor : t === 'sticky' ? prefs.stickyColor : prefs.penColor;
  $('#sizeSeg').style.display = t === 'sticky' ? 'none' : '';
  $('#sep2').style.display = t === 'sticky' ? 'none' : '';
  box.innerHTML = list.map(c => `<button class="swatch ${c === cur ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="colore"></button>`).join('');
  document.querySelectorAll('#sizeSeg button').forEach(b => b.classList.toggle('on', +b.dataset.size === prefs.size));
}
$('#toolSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); });
$('#colors').addEventListener('click', e => {
  const b = e.target.closest('.swatch'); if (!b) return;
  if (prefs.tool === 'highlighter') prefs.hlColor = b.dataset.c;
  else if (prefs.tool === 'sticky') prefs.stickyColor = b.dataset.c;
  else prefs.penColor = b.dataset.c;
  savePrefs(); renderColors();
});
$('#sizeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; prefs.size = +b.dataset.size; savePrefs(); renderColors(); });
function setFinger(on) {
  prefs.finger = on; savePrefs();
  $('#fingerBtn').classList.toggle('on', on);
  document.body.classList.toggle('finger', on);
}
$('#fingerBtn').onclick = () => setFinger(!prefs.finger);

/* ---------- Inchiostro ---------- */
// Ogni tratto: { tool, color, width, points: [[x, y, pressione], ...] } in coordinate del foglio.
const bboxCache = new WeakMap();
function bbox(s) {
  let b = bboxCache.get(s);
  if (!b) {
    b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [x, y] of s.points) { if (x < b.minX) b.minX = x; if (x > b.maxX) b.maxX = x; if (y < b.minY) b.minY = y; if (y > b.maxY) b.maxY = y; }
    const m = s.width * (s.tool === 'highlighter' ? 4 : 2);
    b.minX -= m; b.minY -= m; b.maxX += m; b.maxY += m;
    bboxCache.set(s, b);
  }
  return b;
}

function drawStroke(c, s) {
  const p = s.points; if (!p.length) return;
  c.save();
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = s.color;
  if (s.tool === 'highlighter') {
    c.globalAlpha = 0.38;
    c.lineWidth = s.width * 6;
    c.lineCap = 'butt';
    c.beginPath(); c.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) c.lineTo(p[i][0], p[i][1]);
    if (p.length === 1) c.lineTo(p[0][0] + 0.1, p[0][1]);
    c.stroke();
  } else if (p.length < 3) {
    c.beginPath(); c.arc(p[0][0], p[0][1], s.width * (0.4 + p[0][2]) * 0.6, 0, Math.PI * 2); c.fill();
    if (p.length === 2) { c.lineWidth = s.width * (0.4 + p[1][2]); c.beginPath(); c.moveTo(p[0][0], p[0][1]); c.lineTo(p[1][0], p[1][1]); c.stroke(); }
  } else {
    // curve morbide tra i punti medi, spessore in base alla pressione della penna
    let mx = p[0][0], my = p[0][1];
    for (let i = 1; i < p.length - 1; i++) {
      const [x, y, pr] = p[i];
      const nx = (x + p[i + 1][0]) / 2, ny = (y + p[i + 1][1]) / 2;
      c.lineWidth = s.width * (0.4 + pr * 1.2);
      c.beginPath(); c.moveTo(mx, my); c.quadraticCurveTo(x, y, nx, ny); c.stroke();
      mx = nx; my = ny;
    }
    const last = p[p.length - 1];
    c.beginPath(); c.moveTo(mx, my); c.lineTo(last[0], last[1]); c.stroke();
  }
  c.restore();
}

let dpr = 1;
function resizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = scroller.clientWidth, h = scroller.clientHeight;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; canvas.style.marginBottom = -h + 'px';
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  redraw();
}
function viewTransform(c) { c.setTransform(dpr, 0, 0, dpr, 0, -scroller.scrollTop * dpr); }
function redraw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const n = state.current; if (!n || !$('#empty').hidden) return;
  const top = scroller.scrollTop, bottom = top + scroller.clientHeight;
  viewTransform(ctx);
  for (const s of n.strokes) { const b = bbox(s); if (b.maxY >= top && b.minY <= bottom) drawStroke(ctx, s); }
}
let rafPending = false;
scroller.addEventListener('scroll', () => {
  if (rafPending || live) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; redraw(); });
}, { passive: true });
let wasNarrow = isNarrow();
window.addEventListener('resize', () => {
  // ruotando l'iPad: in orizzontale l'elenco resta visibile, in verticale si nasconde
  if (isNarrow() !== wasNarrow) { wasNarrow = isNarrow(); document.body.classList.toggle('side-hidden', wasNarrow); }
  resizeCanvas(); layoutPaper();
});
// in verticale, toccando fuori dall'elenco lo si chiude
document.querySelector('main').addEventListener('pointerdown', e => {
  if (isNarrow() && !document.body.classList.contains('side-hidden') && !e.target.closest('#toggleSide, #toggleSide2')) document.body.classList.add('side-hidden');
}, true);

// --- Disegno con Apple Pencil (pointer events) ---
let live = null, activePointer = null, erasing = null;
const snap = document.createElement('canvas');

function pt(e) {
  const r = canvas.getBoundingClientRect();
  const pr = e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5;
  return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top + scroller.scrollTop) * 10) / 10, Math.round(pr * 100) / 100];
}
const canDraw = e => state.current && $('#empty').hidden && prefs.tool !== 'text' && prefs.tool !== 'sticky' && (e.pointerType !== 'touch' || prefs.finger);

// Impedisce che la penna faccia scorrere la pagina (il dito invece scorre).
const blockStylusScroll = e => {
  if (prefs.tool === 'text') return;
  for (const t of e.changedTouches) if (t.touchType === 'stylus' || prefs.finger) { e.preventDefault(); return; }
};
canvas.addEventListener('touchstart', blockStylusScroll, { passive: false });
canvas.addEventListener('touchmove', blockStylusScroll, { passive: false });

canvas.addEventListener('pointerdown', e => {
  if (!canDraw(e) || activePointer !== null) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!canvas.width || !canvas.height) { resizeCanvas(); if (!canvas.width || !canvas.height) return; }
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  activePointer = e.pointerId;
  const p = pt(e);
  if (prefs.tool === 'eraser') {
    erasing = { before: state.current.strokes, changed: false };
    eraseAt(p, p);
    return;
  }
  live = { tool: prefs.tool, color: prefs.tool === 'highlighter' ? prefs.hlColor : prefs.penColor, width: prefs.size, points: [p] };
  snap.width = canvas.width; snap.height = canvas.height;
  const sc = snap.getContext('2d'); sc.clearRect(0, 0, snap.width, snap.height); sc.drawImage(canvas, 0, 0);
  drawLive();
});

canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== activePointer) return;
  e.preventDefault();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  const list = evs.length ? evs : [e];
  if (erasing) {
    let prev = erasing.last;
    for (const ev of list) { const p = pt(ev); eraseAt(prev || p, p); prev = p; }
    return;
  }
  if (!live) return;
  for (const ev of list) {
    const p = pt(ev), l = live.points[live.points.length - 1];
    if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) >= 0.8) live.points.push(p);
  }
  const lastY = live.points[live.points.length - 1][1];
  if (lastY > paper.offsetHeight - 250) paper.style.height = Math.ceil(lastY + scroller.clientHeight * 0.8) + 'px';
  if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; drawLive(); }); }
});

function drawLive() {
  if (!live) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(snap, 0, 0);
  viewTransform(ctx);
  drawStroke(ctx, live);
}

function endStroke(e) {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  if (erasing) {
    if (erasing.changed) { pushUndo(erasing.before); markDirty(); layoutPaper(); }
    erasing = null;
    return;
  }
  if (!live) return;
  pushUndo(state.current.strokes);
  state.current.strokes = [...state.current.strokes, live];
  live = null;
  markDirty();
  layoutPaper();
  redraw();
}
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);

// Gomma: cancella i tratti interi che tocca.
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function eraseAt(a, b) {
  erasing.last = b;
  const R = 12;
  const minX = Math.min(a[0], b[0]) - R, maxX = Math.max(a[0], b[0]) + R, minY = Math.min(a[1], b[1]) - R, maxY = Math.max(a[1], b[1]) + R;
  const keep = state.current.strokes.filter(s => {
    const bb = bbox(s);
    if (bb.maxX < minX || bb.minX > maxX || bb.maxY < minY || bb.minY > maxY) return true;
    const pts = s.points, r = R + s.width * (s.tool === 'highlighter' ? 3 : 1);
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i], q2 = pts[Math.min(i + 1, pts.length - 1)];
      // distanza tra il segmento della gomma e il segmento del tratto (approssimata sui vertici)
      if (distToSeg(q[0], q[1], a[0], a[1], b[0], b[1]) < r || distToSeg(b[0], b[1], q[0], q[1], q2[0], q2[1]) < r) return false;
    }
    return true;
  });
  if (keep.length !== state.current.strokes.length) {
    state.current.strokes = keep; erasing.changed = true; redraw();
  }
}

/* ---------- Post-it ---------- */
// Ogni post-it: { id, x, y, w, h, color, text, rot } in coordinate del foglio.
const layer = $('#stickies');
let drag = null, zTop = 1;

function stickyHTML(p) {
  return `<div class="sticky" data-id="${p.id}" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px;--c:${p.color};--r:${p.rot || 0}deg">
    <div class="sticky-bar">
      <div class="sticky-colors">${STICKY_COLORS.map(c => `<button class="sdot ${c === p.color ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="colore"></button>`).join('')}</div>
      <button class="sticky-x" title="Elimina post-it">${ic('x')}</button>
    </div>
    <textarea placeholder="Scrivi…">${esc(p.text)}</textarea>
    <div class="sticky-resize" title="Ridimensiona"></div>
  </div>`;
}
function renderStickies() {
  const n = state.current;
  layer.innerHTML = n ? (n.stickies || []).map(stickyHTML).join('') : '';
}
const stickyData = el => state.current.stickies.find(p => p.id === el.dataset.id);
function selectSticky(el) {
  layer.querySelectorAll('.sticky.sel').forEach(s => { if (s !== el) s.classList.remove('sel'); });
  if (el) { el.classList.add('sel'); el.style.zIndex = ++zTop; }
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('.sticky')) selectSticky(null); }, true);

// Tocca il foglio per attaccare un post-it
paper.addEventListener('click', e => {
  if (prefs.tool !== 'sticky' || !state.current || e.target.closest('.sticky')) return;
  const r = paper.getBoundingClientRect();
  const w = 210, h = 190;
  const x = Math.max(8, Math.min(r.width - w - 8, e.clientX - r.left - w / 2));
  const y = Math.max(8, e.clientY - r.top - 24);
  const p = { id: uid(), x: Math.round(x), y: Math.round(y), w, h, color: prefs.stickyColor, text: '', rot: +(Math.random() * 3 - 1.5).toFixed(1) };
  state.current.stickies = [...(state.current.stickies || []), p];
  markDirty(); renderStickies(); layoutPaper();
  setTool(state.prevTool && state.prevTool !== 'sticky' ? state.prevTool : 'pen');
  const el = layer.querySelector(`[data-id="${p.id}"]`);
  selectSticky(el);
  el.querySelector('textarea').focus();
});

layer.addEventListener('input', e => {
  const el = e.target.closest('.sticky'); if (!el || e.target.tagName !== 'TEXTAREA') return;
  stickyData(el).text = e.target.value; markDirty();
});
layer.addEventListener('click', e => {
  const el = e.target.closest('.sticky'); if (!el) return;
  const dot = e.target.closest('.sdot');
  if (dot) {
    const p = stickyData(el); p.color = dot.dataset.c;
    el.style.setProperty('--c', p.color);
    el.querySelectorAll('.sdot').forEach(d => d.classList.toggle('on', d === dot));
    markDirty(); return;
  }
  if (e.target.closest('.sticky-x')) {
    const p = stickyData(el);
    if (p.text.trim() && !confirm('Eliminare questo post-it?')) return;
    state.current.stickies = state.current.stickies.filter(x => x !== p);
    el.remove(); markDirty(); layoutPaper();
  }
});

// Trascina dalla barra in alto, ridimensiona dall'angolo
layer.addEventListener('pointerdown', e => {
  const el = e.target.closest('.sticky'); if (!el) return;
  selectSticky(el);
  const resize = e.target.closest('.sticky-resize');
  if (!resize && (!e.target.closest('.sticky-bar') || e.target.closest('button'))) return;
  e.preventDefault();
  try { el.setPointerCapture(e.pointerId); } catch (_) {}
  const p = stickyData(el);
  drag = { el, p, id: e.pointerId, mode: resize ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, x: p.x, y: p.y, w: p.w, h: p.h };
  el.classList.add('dragging');
});
layer.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  e.preventDefault();
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy, p = drag.p, W = paper.clientWidth;
  if (drag.mode === 'move') {
    p.x = Math.round(Math.max(0, Math.min(W - p.w, drag.x + dx)));
    p.y = Math.round(Math.max(0, drag.y + dy));
    drag.el.style.left = p.x + 'px'; drag.el.style.top = p.y + 'px';
    if (p.y + p.h > paper.offsetHeight - 120) paper.style.height = Math.ceil(p.y + p.h + scroller.clientHeight * 0.5) + 'px';
  } else {
    p.w = Math.round(Math.max(140, Math.min(W - p.x, drag.w + dx)));
    p.h = Math.round(Math.max(110, drag.h + dy));
    drag.el.style.width = p.w + 'px'; drag.el.style.height = p.h + 'px';
  }
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.el.classList.remove('dragging');
  drag = null; markDirty(); layoutPaper();
};
layer.addEventListener('pointerup', endDrag);
layer.addEventListener('pointercancel', endDrag);

/* ---------- Annulla / Ripeti ---------- */
function updateUndoBtns() { $('#undoBtn').disabled = !undoStack.length; $('#redoBtn').disabled = !redoStack.length; }
function pushUndo(strokes) { undoStack.push(strokes); if (undoStack.length > 200) undoStack.shift(); redoStack = []; updateUndoBtns(); }
function undo() {
  if (!state.current || !undoStack.length) return;
  redoStack.push(state.current.strokes); state.current.strokes = undoStack.pop();
  markDirty(); redraw(); updateUndoBtns();
}
function redo() {
  if (!state.current || !redoStack.length) return;
  undoStack.push(state.current.strokes); state.current.strokes = redoStack.pop();
  markDirty(); redraw(); updateUndoBtns();
}
$('#undoBtn').onclick = undo;
$('#redoBtn').onclick = redo;
document.addEventListener('keydown', e => {
  if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
});

/* ---------- Barra laterale ---------- */
const toggleSide = () => document.body.classList.toggle('side-hidden');
$('#toggleSide').onclick = toggleSide;
$('#toggleSide2').onclick = toggleSide;
document.body.addEventListener('transitionend', e => { if (e.target.id === 'sidebar') { resizeCanvas(); layoutPaper(); } });

/* ================= Viste ================= */
function showView(v) {
  prefs.view = v; savePrefs();
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $('#editorView').hidden = v !== 'notes';
  $('#notesSide').hidden = v !== 'notes';
  $('#calendarView').hidden = v !== 'calendar';
  $('#calSide').hidden = v !== 'calendar';
  if (v === 'notes') { resizeCanvas(); layoutPaper(); } else { flushSave(); renderCalendar(); }
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showView(b.dataset.view));

/* ================= Calendario ================= */
const eventsOn = k => state.events.filter(e => e.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
const notesOn = k => state.notes.filter(n => n.date === k || (!n.date && dayKey(new Date(n.created)) === k));

function renderCalendar() {
  const m = state.calMonth;
  $('#calTitle').textContent = m.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const offset = (m.getDay() + 6) % 7;
  const first = new Date(m.getFullYear(), m.getMonth(), 1 - offset);
  const today = dayKey(new Date());
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
    const k = dayKey(d), evs = eventsOn(k), nn = notesOn(k).length;
    html += `<button class="day ${d.getMonth() !== m.getMonth() ? 'out' : ''} ${k === today ? 'today' : ''} ${k === state.selDay ? 'sel' : ''}" data-day="${k}">
      <span class="num">${d.getDate()}</span>
      ${evs.slice(0, 3).map(e => `<span class="chip" style="--c:${e.color}"><span>${e.time ? esc(e.time) + ' ' : ''}${esc(e.title)}</span></span>`).join('')}
      ${evs.length > 3 ? `<span class="more">+${evs.length - 3} altri</span>` : ''}
      ${nn ? '<span class="notedot">' + ic('note') + '</span>' : ''}
    </button>`;
  }
  $('#calGrid').innerHTML = html;
  renderDay();
  renderUpcoming();
}
$('#calGrid').addEventListener('click', e => {
  const b = e.target.closest('.day'); if (!b) return;
  state.selDay = b.dataset.day;
  const d = parseDay(state.selDay);
  if (d.getMonth() !== state.calMonth.getMonth()) state.calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  resetEventForm();
  renderCalendar();
});
$('#prevMonth').onclick = () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1); renderCalendar(); };
$('#nextMonth').onclick = () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1); renderCalendar(); };
$('#todayBtn').onclick = () => { const t = new Date(); state.calMonth = new Date(t.getFullYear(), t.getMonth(), 1); state.selDay = dayKey(t); renderCalendar(); };

// scorrimento col dito a sinistra/destra per cambiare mese
(() => {
  let sx = null, sy = null;
  const g = $('#calGrid');
  g.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  g.addEventListener('touchend', e => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? $('#nextMonth') : $('#prevMonth')).click();
  });
})();

function renderDay() {
  const k = state.selDay;
  $('#dayTitle').textContent = fmtDay(k);
  const evs = eventsOn(k);
  $('#dayEvents').innerHTML = evs.map(e => `
    <li class="ev" style="--c:${e.color}" data-id="${e.id}">
      <span class="bar"></span>
      <div class="body"><div class="time">${e.time ? esc(e.time) : 'Tutto il giorno'}</div><div class="t">${esc(e.title)}</div>${e.notes ? `<div class="d">${esc(e.notes)}</div>` : ''}</div>
      <button class="x" data-del="${e.id}" title="Elimina">${ic('x')}</button>
    </li>`).join('') || '<li class="none">Nessun impegno</li>';
  const ns = notesOn(k);
  $('#dayNotes').innerHTML = ns.map(n => `<li data-id="${n.id}"><div class="t">${esc(noteTitle(n))}</div><div class="m">${fmtStamp(n.updated)}</div></li>`).join('') || '<li class="none">Nessuna nota</li>';
}
$('#dayEvents').addEventListener('click', async e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    const ev = state.events.find(x => x.id === del.dataset.del);
    if (!ev || !confirm(`Eliminare "${ev.title}"?`)) return;
    await DB.del('events', ev.id);
    state.events = state.events.filter(x => x.id !== ev.id);
    resetEventForm(); renderCalendar(); return;
  }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const ev = state.events.find(x => x.id === li.dataset.id);
  state.editingEvent = ev;
  $('#evTitle').value = ev.title; $('#evTime').value = ev.time || ''; $('#evNotes').value = ev.notes || '';
  state.evColor = ev.color; renderEvColors();
  $('#evSubmit').textContent = 'Salva modifiche'; $('#evCancel').hidden = false;
  $('#evTitle').focus();
});
$('#dayNotes').addEventListener('click', e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  showView('notes'); openNote(state.notes.find(n => n.id === li.dataset.id));
});
$('#dayNewNote').onclick = () => newNote(state.selDay);

function renderEvColors() {
  $('#evColors').innerHTML = EV_COLORS.map(c => `<button type="button" class="swatch ${c === state.evColor ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="colore"></button>`).join('');
}
$('#evColors').addEventListener('click', e => { const b = e.target.closest('.swatch'); if (b) { state.evColor = b.dataset.c; renderEvColors(); } });
function resetEventForm() {
  state.editingEvent = null;
  $('#eventForm').reset();
  $('#evSubmit').textContent = 'Aggiungi'; $('#evCancel').hidden = true;
  state.evColor = EV_COLORS[0]; renderEvColors();
}
$('#evCancel').onclick = resetEventForm;
$('#eventForm').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('#evTitle').value.trim(); if (!title) return;
  const ev = state.editingEvent || { id: uid(), date: state.selDay, created: Date.now() };
  Object.assign(ev, { title, time: $('#evTime').value, notes: $('#evNotes').value.trim(), color: state.evColor });
  await DB.put('events', ev);
  if (!state.editingEvent) state.events.push(ev);
  resetEventForm(); renderCalendar();
});

function renderUpcoming() {
  const today = dayKey(new Date());
  const list = state.events.filter(e => e.date >= today)
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 25);
  $('#upcoming').innerHTML = list.map(e => `
    <li class="ev up" style="--c:${e.color}" data-day="${e.date}">
      <span class="bar"></span>
      <div class="body"><div class="when">${e.date === today ? 'Oggi' : esc(fmtDay(e.date))}${e.time ? ' · ' + esc(e.time) : ''}</div><div class="t">${esc(e.title)}</div></div>
    </li>`).join('') || '<li class="none">Nessun impegno in arrivo</li>';
}
$('#upcoming').addEventListener('click', e => {
  const li = e.target.closest('li[data-day]'); if (!li) return;
  state.selDay = li.dataset.day;
  const d = parseDay(state.selDay); state.calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  resetEventForm(); renderCalendar();
  if (isNarrow()) document.body.classList.add('side-hidden');
});

/* ================= Backup e ripristino ================= */
$('#backupBtn').onclick = async () => {
  await flushSave();
  const data = { app: 'quaderno', version: 1, exported: new Date().toISOString(), notes: state.notes.map(serialize), events: state.events };
  const name = `quaderno-backup-${dayKey(new Date())}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Backup Quaderno' }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#restoreBtn').onclick = () => $('#restoreFile').click();
$('#restoreFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'quaderno') throw new Error('formato');
    if (!confirm(`Ripristinare ${data.notes.length} note e ${data.events.length} impegni? Quelli con lo stesso nome verranno sostituiti, gli altri restano.`)) return;
    for (const n of data.notes) await DB.put('notes', n);
    for (const ev of data.events) await DB.put('events', ev);
    await loadAll();
    alert('Ripristino completato.');
  } catch (err) { alert('Questo file non sembra un backup di Quaderno.'); }
});

/* ================= Avvio ================= */
async function loadAll() {
  state.notes = (await DB.all('notes')).map(n => ({ strokes: [], stickies: [], text: '', title: '', paper: 'lines', ...n }));
  state.events = await DB.all('events');
  const last = state.notes.find(n => n.id === prefs.lastNote) || [...state.notes].sort((a, b) => b.updated - a.updated)[0];
  state.current = null;
  last ? openNote(last) : showEmpty();
  renderNoteList();
  if (prefs.view === 'calendar') renderCalendar();
}

(async function start() {
  if (isNarrow()) document.body.classList.add('side-hidden');
  setTool(prefs.tool === 'sticky' ? 'pen' : prefs.tool);
  setFinger(prefs.finger);
  renderEvColors();
  showView(prefs.view);
  await loadAll();
  // chiede all'iPad di non cancellare mai i dati dell'app
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
