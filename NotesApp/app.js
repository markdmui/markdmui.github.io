'use strict';
/* Notes in the browser. Reads the encrypted notes file published by Notes desktop and sends changes back through
   the mailbox. Notes desktop stays in charge: it applies each change, or keeps both versions if it also changed there. */
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const FILE = LOCAL ? 'test/notes-desk.bin' : 'https://phone-preview--notesapp-cld.netlify.app/notes-desk.bin';
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
const KEY = 'notes-browser:';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(KEY + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { return false; } };
const flat = s => s.replace(/\s+/g, ' ').trim();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const CATS = ['AI', 'Conversation', 'Creativity', 'Food', 'Health', 'Home', 'Humans + Tech', 'Jokes', 'Money', 'Original Thoughts', 'Parenting', 'Philosophy', 'Phrases', 'Psychology', 'Quotes', 'Records', 'Society', 'Software', 'Uncategorised', 'Wisdom'];

/* ---------- UNLOCK AND STORAGE ---------- */
// Only a remembered computer keeps anything: the key, the encrypted file, unsent changes and drafts.
let remember = load('remember', false), cryptoKey = null, fileHash = '', stamp = 0, MAILBOX = null;
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('notes-browser', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const db = async (mode, fn) => {
  const d = await openDb();
  return new Promise((ok, no) => {
    const t = d.transaction('kv', mode), r = fn(t.objectStore('kv'));
    t.oncomplete = () => { d.close(); ok(r?.result); };
    t.onerror = t.onabort = () => { d.close(); no(t.error); };
  });
};
/* File layout: 1 byte format, 4 bytes rounds, 16 bytes salt, 12 bytes iv, then the encrypted gzip */
const parts = buf => {
  const v = new DataView(buf);
  if (v.getUint8(0) !== 1) throw new Error('format');
  return { rounds: v.getUint32(1), salt: new Uint8Array(buf.slice(5, 21)), iv: new Uint8Array(buf.slice(21, 33)), data: buf.slice(33) };
};
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async data => hex(await crypto.subtle.digest('SHA-256', data));
async function deriveKey(phrase, p) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(phrase.normalize('NFKC').trim()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: p.salt, iterations: p.rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function decrypt(key, buf) {
  const p = parts(buf), plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: p.iv }, key, p.data);
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
const download = async () => { const r = await fetch(FILE, { cache: 'no-cache' }); if (!r.ok) throw new Error('download'); return r.arrayBuffer(); };

let started = false;
function showLock(message) {
  $('#lock').hidden = false; $('#app').inert = true; $('#lockmsg').textContent = message || ''; $('#keep').checked = remember; $('#pass').focus();
}
let unlocking = false;
$('#lock form').onsubmit = async e => {
  e.preventDefault();
  const phrase = $('#pass').value;
  if (unlocking || !phrase) return;
  unlocking = true; $('#lockmsg').textContent = 'Unlocking';
  let buf;
  try { buf = await download(); } catch { $('#lockmsg').textContent = 'No connection'; unlocking = false; return; }
  try {
    const key = await deriveKey(phrase, parts(buf)), data = await decrypt(key, buf);
    remember = $('#keep').checked; save('remember', remember);
    cryptoKey = key; fileHash = await sha(buf);
    if (remember) await db('readwrite', s => { s.put(key, 'key'); return s.put(buf, 'data'); }).catch(() => {});
    $('#pass').value = ''; $('#lock').hidden = true; $('#app').inert = false; document.activeElement.blur();
    start(data);
  } catch { $('#lockmsg').textContent = 'Wrong passphrase'; $('#pass').select(); }
  unlocking = false;
};
async function lock() {
  if (editing && !await leaveEdit()) return;
  await send();
  if (box.some(i => !i.sent)) { tell('Not locked: ' + unsentText() + '. Connect, then lock.'); return; }
  quiet = true; remember = false;
  for (const k of ['remember', 'box', 'draft', 'cur', 'pins', 'titles']) localStorage.removeItem(KEY + k);
  localStorage.removeItem('noteCloud4.v1');
  await db('readwrite', s => s.clear()).catch(() => {});
  location.reload();
}

/* ---------- NOTES ---------- */
const normal = s => s.replace(/\r\n|\r|\n/g, '\r\n').replace(/[\r\n]+$/, '');
const fingerprint = s => sha(new TextEncoder().encode(normal(s)));
const runText = r => typeof r === 'string' ? r : r[0];
const lineText = b => typeof b === 'string' ? b : (b.l === 'b' ? '•\t' : b.l === 'n' ? b.n + '.\t' : '') + b.r.map(runText).join('');
const textOf = blocks => blocks.map(lineText).join('\r\n');
const blocksOf = n => n.doc ?? normal(n.body).split('\r\n');

let raw = [], all = [], byKey = new Map(), master = [];
function prep(n) {
  n.blocks = blocksOf(n); n.text = n.blocks.map(lineText).join('\n').replace(/\n+$/, '');
  const lines = n.text.trimStart().split('\n'), low = n.title.trim().toLowerCase();
  const is = l => l !== undefined && (l.trim().toLowerCase() === low || l.length > 110 && l.slice(0, 110).trim().toLowerCase() === low);
  if (!is(lines[0]) && lines[0].trimEnd().length <= 110 && is(lines.slice(1).find(l => l.trim()))) n.title = lines[0].trim();
  n.own = lines.length > 1 && lines[0].trim().toLowerCase() === n.title.trim().toLowerCase();
  // `rest` is the note without the line already shown as its title.
  const first = n.blocks.findIndex(b => lineText(b).trim());
  n.rest = first >= 0 && lineText(n.blocks[first]).trim().toLowerCase() === n.title.trim().toLowerCase() ? n.blocks.slice(first + 1) : n.blocks;
  while (n.rest !== n.blocks && n.rest.length && !lineText(n.rest[0]).trim()) n.rest = n.rest.slice(1);
  n.heads = (n.title + '\n' + n.kw.join(' ') + (n.kw.some(k => /^(jp|jordan peterson)$/i.test(k)) ? ' JP Jordan Peterson' : '')).toLowerCase(); n.low = n.text.toLowerCase();
  const d = n.mod ? new Date(n.mod) : null;
  n.date = d ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : '';
  n.az = n.title.replace(/^[^\p{L}\p{N}]+/u, '');
  return n;
}
const titleFrom = text => text.trimStart().split(/\r?\n/)[0].trim().slice(0, 110);
// The published notes, with changes the desktop has not collected yet laid over them.
function build() {
  const edits = new Map(box.filter(i => i.change).map(i => [i.change.note, i]));
  const over = (n, i) => {
    const c = i.change, out = { ...n, pend: i };
    if (c.blocks) {
      if (titleFrom(n.body) === n.title.trim()) out.title = titleFrom(textOf(c.blocks));
      out.body = textOf(c.blocks); out.doc = c.blocks; out.mod = i.at;
    }
    if (c.category) out.cat = c.category;
    if (c.keywords) out.kw = c.keywords;
    if (c.favourite !== undefined) out.fav = c.favourite;
    return out;
  };
  const known = new Set(raw.map(n => n.key)), fresh = [];
  for (const i of box) {
    if (i.change?.new && !known.has(i.change.note)) fresh.push({ key: i.change.note, title: titleFrom(textOf(i.change.blocks)), body: '', cat: 'Uncategorised', kw: [], fav: false, added: i.at, at: i.at, item: i });
    // Notes written on the phone wait in the same mailbox.
    else if (i.phone && !known.has(i.id)) fresh.push({ key: i.id, title: titleFrom(i.text), body: i.text, cat: 'Uncategorised', kw: [], fav: false, added: i.at, at: i.at, mod: i.at, lock: 1, pend: i });
  }
  fresh.sort((a, b) => a.at - b.at).forEach((n, k) => { n.ord = n.masterOrd = -1 - k; });
  all = [...fresh.map(n => n.item ? over(n, n.item) : n), ...raw.map(n => edits.has(n.key) ? over(n, edits.get(n.key)) : n)].map(n => prep({ ...n }));
  byKey = new Map(all.map(n => [n.key, n]));
  master = [...all].sort((a, b) => a.masterOrd - b.masterOrd);
  if (cur) cur = byKey.get(cur.key) ?? null;
  if (pair) { pair = pair.map(n => byKey.get(n.key)); if (pair.includes(undefined)) pair = null; }
  if (fieldView.open) renderNoteField();
}
function setFile(data) {
  cloud = data.cloud ?? null; raw = data.notes.map(n => ({ kw: [], mod: 0, ...n, cat: { Technology: 'Software', Love: 'Uncategorised' }[n.cat] ?? n.cat })); MAILBOX = data.mailbox ?? null; stamp = data.at;
}

const fieldView = $('#fieldView'), fieldFrame = $('#fieldFrame'), fieldMessage = $('#fieldMessage');
let fieldWorker = null, fieldData = null, fieldRevision = '';
const fieldLink = new URL(location.href);
// Both maps open in the same frame. The cloud adds the places, links and groups worked out on the desktop.
const MAPS = {
  'note-field': { name: 'Note Field', page: 'note-field-3.html?embedded=1&header=2' },
  'note-cloud': { name: "Claude's Note Cloud", page: 'note-cloud.html?embedded=1' },
};
let mapView = 'note-field', cloud = null;
function cloudData(base) {
  const at = new Map(cloud.ids.map((id, i) => [id, i])), here = new Map(base.notes.map((n, i) => [n.i, i]));
  const now = list => list.map(j => here.get(cloud.ids[j])).filter(j => j !== undefined);
  const notes = base.notes.map(n => {
    const k = at.get(n.i);
    return { ...n, n: n.b.length, d: byKey.get(n.i)?.date ?? '', m: k === undefined ? null : cloud.m[k], r: k === undefined ? n.r : now(cloud.r[k]) };
  });
  // A note newer than the last desktop map sits among the notes it shares words with.
  const placed = notes.map(n => n.m);
  notes.forEach(n => {
    if (n.m) return;
    const near = n.r.map(j => placed[j]).filter(Boolean);
    n.m = [0, 1, 2].map(a => near.reduce((s, p) => s + p[a], 0) / (near.length || 1));
  });
  return {
    built: cloud.built, cats: base.cats, labels: cloud.labels, notes,
    groups: cloud.groups.map(g => ({ c: base.cats.indexOf(g.c), t: g.t, ids: now(g.ids).map(j => notes[j].i) })),
  };
}
function setFieldLink(open) {
  if (open) fieldLink.searchParams.set('view', mapView);
  else fieldLink.searchParams.delete('view');
  history.replaceState(history.state, '', fieldLink);
}

function renderNoteField() {
  const revision = stamp + ':' + box.map(i => i.id).join(',');
  if (fieldRevision === revision && (fieldWorker || fieldFrame.hasAttribute('src'))) return;
  fieldWorker?.terminate();
  fieldRevision = revision;
  if (mapView === 'note-cloud' && !cloud) {
    fieldRevision = '';
    fieldMessage.textContent = 'The cloud arrives with the next notes update.';
    return;
  }
  fieldMessage.textContent = 'Building map…';
  const worker = new Worker('note-field-graph.js');
  fieldWorker = worker;
  worker.onmessage = event => {
    if (fieldWorker !== worker) return;
    worker.terminate();
    fieldWorker = null;
    fieldData = mapView === 'note-cloud' ? cloudData(event.data) : event.data;
    fieldFrame.src = MAPS[mapView].page + '&v=' + encodeURIComponent(stamp);
  };
  worker.onerror = () => {
    if (fieldWorker !== worker) return;
    worker.terminate();
    fieldWorker = null;
    fieldRevision = '';
    fieldFrame.hidden = true;
    fieldMessage.textContent = 'The map could not be built. Open ' + MAPS[mapView].name + ' again to retry.';
  };
  // Use the same saved notes and pending changes as the list. Keep mailbox data out of the worker.
  const notes = all.map(({ key, title, body, cat, kw, fav, mod }) => ({ key, title, body, cat, kw, fav, mod }));
  worker.postMessage({ notes, cats: CATS });
}
fieldFrame.addEventListener('load', () => {
  if (!fieldView.open || !fieldData || !fieldFrame.hasAttribute('src')) return;
  const actions = fieldFrame.contentDocument?.querySelector('.topactions');
  if (!actions) {
    fieldFrame.hidden = true;
    fieldMessage.textContent = 'The map could not be loaded. Open ' + MAPS[mapView].name + ' again to retry.';
    return;
  }
  const back = fieldFrame.contentDocument.createElement('a');
  const notesUrl = new URL(fieldLink);
  notesUrl.searchParams.delete('view');
  back.href = notesUrl.href;
  back.target = '_top';
  back.textContent = 'Back to Notes';
  if (stamp) back.title = 'Notes updated ' + new Date(stamp).toLocaleString();
  back.onclick = e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    fieldView.close();
  };
  actions.prepend(back);
  fieldFrame.hidden = false;
  fieldFrame.contentWindow.postMessage({ type: 'notes-field', data: fieldData, keep: remember }, location.origin);
  fieldFrame.contentWindow.focus();
});

async function openNoteField(view) {
  if (!started || fieldView.open || editing && !await leaveEdit()) return;
  mapView = view; fieldView.ariaLabel = fieldFrame.title = MAPS[view].name;
  fieldView.showModal();
  setFieldLink(true);
  renderNoteField();
}
$('#fieldBtn').onclick = () => openNoteField('note-field');
$('#closeField').onclick = () => fieldView.close();
fieldView.addEventListener('close', () => {
  fieldWorker?.terminate();
  fieldWorker = null;
  fieldFrame.removeAttribute('src');
  fieldFrame.hidden = true;
  fieldData = null;
  fieldRevision = '';
  setFieldLink(false);
  $('#fieldBtn').focus();
});

/* ---------- MAILBOX ---------- */
// box: changes on their way. sent = in the mailbox, gone = collected by the desktop but not in the published file yet.
let box = [], sending = null;
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const through = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
const pack = async o => b64(await through(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream('deflate-raw')));
const unpack = async s => JSON.parse(new TextDecoder().decode(await through(Uint8Array.from(atob(s), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
const newHex = () => hex(crypto.getRandomValues(new Uint8Array(10)));
const keepBox = () => !remember || save('box', box.map(({ change, ...i }) => i));
async function readItem(i) {
  if (/^edit-[a-f0-9]{20}$/.test(i.id)) { try { const c = await unpack(i.text); if (c?.note) { c.bases ??= []; i.change = c; } } catch { /* not ours */ } }
  else if (/^phone-[a-f0-9]{20}$/.test(i.id)) i.phone = true;
  return i;
}
const post = data => fetch(MAILBOX.url, { method: 'POST', body: JSON.stringify({ k: MAILBOX.k, ...data }), keepalive: true }).then(r => r.json());
function send() {
  return sending ??= (async () => {
    await null; // Never finish before `sending` is set, or it would stay set.
    let moved = false;
    try {
      let i;
      while (MAILBOX && navigator.onLine && (i = box.find(i => !i.sent))) {
        const r = i.recall ? await post({ replaces: i.recall }) : await post({ id: i.id, text: i.text, at: i.at, replaces: i.replaces });
        if (!r.ok) break;
        if (i.recall) box = box.filter(x => x !== i); else i.sent = true;
        keepBox(); moved = true;
      }
    } catch { /* offline: tried again later */ }
    sending = null;
    if (moved && !editing) refresh(true); else status();
  })();
}
// What is still waiting, from any of Mark's devices. Returns true when the picture changed.
async function checkMailbox() {
  if (!MAILBOX || !navigator.onLine) return false;
  let list;
  try { const r = await fetch(MAILBOX.url + '?k=' + encodeURIComponent(MAILBOX.k)).then(r => r.json()); if (!r.ok) return false; list = r.notes; } catch { return false; }
  const before = JSON.stringify(box.map(i => [i.id, !!i.gone])), there = new Set(list.map(n => n.id)), mine = new Set(box.map(i => i.id));
  const replaced = new Set(box.flatMap(i => [i.replaces, i.recall]));
  for (const i of box) if (i.sent) { if (there.has(i.id)) delete i.gone; else i.gone ??= Date.now(); }
  for (const n of list) if (!mine.has(n.id) && !replaced.has(n.id)) box.push(await readItem({ id: n.id, text: n.text, at: n.at || 0, sent: true }));
  await settle();
  return before !== JSON.stringify(box.map(i => [i.id, !!i.gone]));
}
// Drop a change once the published notes show it, or show that the desktop text moved on.
async function settle() {
  const now = new Map(raw.map(n => [n.key, n])), keep = [];
  for (const i of box) {
    const c = i.change, n = now.get(i.phone ? i.id : c?.note);
    let drop = !i.recall && !c && !i.phone || i.phone && !!n || !!i.gone && Date.now() - i.gone > 864e5;
    if (i.gone && n && c) {
      const text = !c.blocks || normal(n.body) === normal(textOf(c.blocks)) && same(blocksOf(n), c.blocks) || !c.bases.includes(await fingerprint(n.body)) && normal(n.body) !== normal(textOf(c.blocks));
      drop ||= text && (!c.category || n.cat === c.category) && (!c.keywords || same(n.kw, c.keywords)) && (c.favourite === undefined || n.fav === c.favourite);
    }
    if (!drop) keep.push(i);
  }
  box = keep; keepBox();
}
// Adds to any change already waiting for the same note, so the desktop always gets one combined change.
async function change(n, patch) {
  const old = box.find(i => i.change?.note === n.key), was = old?.change, c = { ...was, note: n.key, ...patch };
  if (patch.blocks || was?.blocks) {
    const bases = new Set(was?.bases ?? []), base = raw.find(x => x.key === n.key);
    if (base) bases.add(await fingerprint(base.body));
    if (was?.blocks) bases.add(await fingerprint(textOf(was.blocks)));
    c.bases = [...bases].slice(-30);
  } else c.bases = was?.bases ?? [];
  const item = { id: 'edit-' + newHex(), text: await pack(c), at: Date.now(), change: c };
  if (old) item.replaces = old.sent ? old.id : old.replaces ?? old.id;
  // The mailbox holds at most 9 KB for one change.
  if (item.text.length > 8700) return 'Too long to send. Shorten it, or edit it at your desk.';
  const before = box;
  box = box.filter(i => i !== old).concat(item);
  if (!keepBox()) { box = before; return 'This browser has no room to keep the change.'; }
  build(); send(); return '';
}
function undoChange(n) {
  const i = n.pend; if (!i) return;
  box = box.filter(x => x !== i);
  if (i.sent || i.replaces) box.push({ id: 'recall-' + i.id, recall: i.sent ? i.id : i.replaces });
  keepBox(); build(); refresh(); send();
}
const unsentText = () => { const c = box.filter(i => !i.sent).length; return `${c} change${c === 1 ? '' : 's'} not sent yet`; };
let note = '', noteTimer;
function tell(text) { note = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ''; status(); }, 6000); status(); }
function status() {
  const waiting = box.filter(i => i.sent && !i.gone && !i.recall).length;
  $('#stamp').textContent = note || (box.some(i => !i.sent) && !sending ? unsentText() : waiting ? `${waiting} waiting for desktop` : 'Updated ' + new Date(stamp).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
}

/* ---------- STATE, SEARCH, SORT: same rules as Notes desktop ---------- */
let coll = load('coll', 'all'), cat = [load('cat', '')].map(c => CATS.includes(c) ? c : '')[0], q = '', terms = [], rx = null, hits = [], cur = null, pair = null, editing = null, viewer = load('viewer', true), zoom = load('zoom', 1), shown = 0;
// Pinned results stay on top of every list, and some results show only their title. Kept per remembered computer.
let pins = remember ? load('pins', []) : [], titles = new Set(remember ? load('titles', []) : []);
let panel = 1; // 0 left panel, 1 results, 2 note
const COLL = { all: ['All notes', () => true], fav: ['Favourites', n => n.fav], recent: ['Recently added', n => n.added > Date.now() - 14 * 864e5] };
for (const id of ['scope', 'mode', 'sort']) { $('#' + id).selectedIndex = load(id, 0); $('#' + id).onchange = e => { save(id, e.target.selectedIndex); e.target.blur(); $('#list').scrollTop = 0; refresh(); }; }
function parse() {
  const mode = $('#mode').selectedIndex, s = q.trim().toLowerCase();
  if (mode === 1) terms = s ? [s] : [];
  else { const t = [...s.matchAll(/"([^"]+)"|(\S+)/g)].map(m => m[1] || m[2]), w = t.filter(x => x !== 'and' && x !== '&'); terms = w.length ? w : t; }
  rx = terms.length ? new RegExp([...terms].sort((a, b) => b.length - a.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi') : null;
}
const swap = t => t.replace(/(?<=\s)(and|&)(?=\s)/g, m => m === '&' ? 'and' : '&');
const contains = (text, t) => text.includes(t) || t.includes(' ') && swap(t) !== t && text.includes(swap(t));
function match(n) {
  if (!terms.length) return true;
  const scope = $('#scope').selectedIndex, has = t => scope !== 2 && contains(n.heads, t) || scope !== 1 && contains(n.low, t);
  return $('#mode').selectedIndex === 2 ? terms.some(has) : terms.every(has);
}
const hl = s => { if (!rx) return esc(s); let o = '', a = 0; for (const m of s.matchAll(rx)) { o += esc(s.slice(a, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; a = m.index + m[0].length; } return o + esc(s.slice(a)); };
const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const SORT = [(a, b) => a.ord - b.ord, (a, b) => b.mod - a.mod, (a, b) => !a.az - !b.az || names.compare(a.az, b.az), (a, b) => a.masterOrd - b.masterOrd];
function refresh(keep) {
  parse(); const found = all.filter(match);
  hits = found.filter(n => COLL[coll][1](n) && (!cat || n.cat === cat)).sort(SORT[$('#sort').selectedIndex]);
  if (pins.length) hits = [...new Set([...pins.map(k => byKey.get(k)).filter(Boolean), ...hits])];
  drawNav(found); drawList(); status();
  if (editing) return position();
  if (!keep && !pair && hits.length && !hits.includes(cur)) pick(hits[0], 'quiet'); else { drawNote(keep); position(); }
}

/* ---------- LEFT PANEL ---------- */
function drawNav(found) {
  const inCat = found.filter(n => !cat || n.cat === cat), inColl = found.filter(COLL[coll][1]);
  const row = (k, v, name, count, on) => `<div class="nav${on ? ' sel' : ''}" data-${k}="${esc(v)}">${esc(name)}<span>${count}</span></div>`;
  $('#nav').innerHTML = '<h2 class="go" title="Reset search and filters">YOUR COLLECTION</h2><div>' + Object.entries(COLL).map(([k, [name, f]]) => row('coll', k, name, inCat.filter(f).length, k === coll)).join('') + '</div><h2>CATEGORIES</h2><div>'
    + row('cat', '', 'All categories', inColl.length, !cat) + CATS.map(c => row('cat', c, c, inColl.filter(n => n.cat === c).length, c === cat)).join('') + '</div>';
}
$('#nav').onclick = async e => {
  if (e.target.closest('.go')) { if (await leaveEdit()) resetAll(); return; }
  const d = e.target.closest('.nav'); if (!d || !await leaveEdit()) return;
  if ('coll' in d.dataset) { coll = d.dataset.coll; save('coll', coll); } else { cat = d.dataset.cat; save('cat', cat); }
  panel = 0; $('#list').scrollTop = 0; refresh();
};

/* ---------- RESULTS ---------- */
const ruler = document.createElement('canvas').getContext('2d'); ruler.font = '600 16px "Segoe UI"';
function preview(n, room) {
  const title = flat(n.title), body = flat(n.text), key = title.replace(/[.…\s]+$/, ''), fits = title && ruler.measureText(title).width <= room - (n.fav ? 27 : 0);
  let head = null, prev, lead = false;
  if (n.own) { head = title; prev = body.slice(title.length).trim(); if (!fits && !prev) { head = null; prev = body; lead = true; } }
  else if (fits) { head = title; prev = key && body.toLowerCase().startsWith(key.toLowerCase()) ? body.slice(key.length).replace(/^[\s.…:;,\-–—]+/, '') : body; }
  else { const s = body.match(/^.+?[.!?:](?=\s)/); if (s && ruler.measureText(s[0]).width <= room) { head = s[0]; prev = body.slice(head.length).trim(); } else { prev = body; lead = true; } }
  const at = Math.min(...terms.map(t => prev.toLowerCase().indexOf(t)).filter(i => i >= 0));
  if (at < 1e9 && at > 90) { prev = '… ' + prev.slice(prev.lastIndexOf(' ', at - 40) + 1); lead = false; }
  return { head, prev: prev.slice(0, 400), lead };
}
const waitLabel = n => !n.pend || n.pend.gone ? '' : n.pend.sent ? 'Waiting for desktop' : 'Not sent yet';
function rowHtml(n, i, room) {
  if (titles.has(n.key)) return `<div class="row${n.fav ? ' star' : ''}${isSel(n) ? ' sel' : ''}" data-i="${i}"><div class="t">${hl(flat(n.title) || 'Untitled')}</div>${waitLabel(n) ? `<div class="m"><i>${waitLabel(n)}</i></div>` : ''}</div>`;
  const p = preview(n, room); let prev = hl(p.prev);
  if (p.lead) { const w = p.prev.split(' '); prev = '<b>' + hl(w.slice(0, 5).join(' ')) + '</b> ' + hl(w.slice(5).join(' ')); }
  const wait = waitLabel(n);
  return `<div class="row${n.fav ? ' star' : ''}${isSel(n) ? ' sel' : ''}" data-i="${i}">${p.head ? `<div class="t">${hl(p.head)}</div>` : ''}${p.prev ? `<div class="p${p.lead ? ' lead' : ''}">${prev}</div>` : ''}<div class="m">${wait ? `<i>${wait}</i> · ` : ''}${esc([n.cat, ...n.kw.slice(0, 3)].join(' · '))}</div></div>`;
}
const isSel = n => pair ? pair.includes(n) : n === cur && !editing?.isNew;
function more(to) { if (shown >= hits.length) return; const end = Math.min(hits.length, Math.max(to ?? 0, shown + 60)), room = $('#list').clientWidth - 42; let h = ''; for (; shown < end; shown++) h += rowHtml(hits[shown], shown, room); $('#list').insertAdjacentHTML('beforeend', h); }
function drawList() {
  const l = $('#list'), y = l.scrollTop; shown = 0;
  l.innerHTML = hits.length ? '' : '<div id="none"><b>No notes found</b><button id="reset">Reset search and filters</button></div>';
  more(y / 60 + 40); l.scrollTop = y;
}
$('#list').onscroll = e => { const l = e.currentTarget; if (l.scrollTop + l.clientHeight > l.scrollHeight - 900) more(); };
$('#list').onclick = async e => {
  if (e.target.id === 'reset') { if (await leaveEdit()) resetAll(); return; }
  const d = e.target.closest('.row'); if (!d) return; const key = hits[d.dataset.i].key, two = e.ctrlKey || e.metaKey;
  if (!await leaveEdit()) return;
  panel = 1; const n = byKey.get(key); if (!n) return;
  if (two && cur && n !== cur) { pair = [cur, n]; marks(); drawNote(); return; }
  pick(n);
};
function resetAll() { clearTimeout(timer); q = $('#q').value = ''; coll = 'all'; cat = ''; save('coll', coll); save('cat', cat); for (const id of ['scope', 'mode']) { $('#' + id).selectedIndex = 0; save(id, 0); } $('#list').scrollTop = 0; refresh(); }
/* Right-click a result: the same menu as Notes desktop. */
const menu = $('#menu'), closeMenu = () => { menu.hidden = true; };
$('#list').oncontextmenu = e => {
  const d = e.target.closest('.row'); if (!d) return; e.preventDefault();
  const key = hits[d.dataset.i].key, pinned = pins.includes(key);
  menu.innerHTML = `<button role="menuitem" data-do="pin">${pinned ? 'Unpin from top' : 'Pin to top'}</button><button role="menuitemcheckbox" aria-checked="${titles.has(key)}" data-do="title" class="${titles.has(key) ? 'on' : ''}">Show title only</button>`;
  menu.dataset.key = key; menu.hidden = false;
  menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 4) + 'px'; menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 4) + 'px';
};
menu.onclick = e => {
  const what = e.target.closest('button')?.dataset.do, key = menu.dataset.key; if (!what) return; closeMenu();
  if (what === 'pin') pins = pins.includes(key) ? pins.filter(k => k !== key) : [key, ...pins]; else if (!titles.delete(key)) titles.add(key);
  if (remember) { save('pins', pins); save('titles', [...titles]); }
  refresh(true);
};
menu.oncontextmenu = e => e.preventDefault();
addEventListener('pointerdown', e => { if (!menu.contains(e.target)) closeMenu(); }, true);
addEventListener('wheel', closeMenu, { passive: true }); addEventListener('blur', closeMenu);
function marks() { for (const d of $('#list').querySelectorAll('.row')) d.classList.toggle('sel', isSel(hits[d.dataset.i])); position(); }
function position() { $('#pos').textContent = `${hits.indexOf(cur) + 1} / ${hits.length}`; }
function reveal() { const i = hits.indexOf(cur); if (i < 0) return; if (i >= shown) more(i + 20); $('#list').querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }); }

/* ---------- NOTE PANEL ---------- */
function choose(n, how) {
  cur = n; if (remember) save('cur', n.key);
  if (how === 'quiet' || how === 'key') history.replaceState({ k: n.key }, ''); else if (how !== 'back') history.pushState({ k: n.key }, '');
}
function pick(n, how) { pair = null; choose(n, how); marks(); drawNote(); if (how !== 'quiet') reveal(); }
addEventListener('popstate', async e => { const k = e.state?.k; if (!k || !started || !await leaveEdit()) return; const n = byKey.get(k); if (n) pick(n, 'back'); });

const link = html => html.replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;)[^\s<]|<\/?mark>)+/g, u => `<a href="${u.replace(/<\/?mark>/g, '')}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const runs = b => typeof b === 'string' ? link(hl(b)) : b.r.map(r => typeof r === 'string' ? link(hl(r)) : (r[1].includes('b') ? '<b>' : '') + (r[1].includes('i') ? '<em>' : '') + link(hl(r[0])) + (r[1].includes('i') ? '</em>' : '') + (r[1].includes('b') ? '</b>' : '')).join('');
function show(blocks) {
  return blocks.map(b => {
    if (typeof b === 'string') { const m = b.match(/^\s*(•|\d{1,3}[.)])\t(.*)$/); if (m) return `<div class="li"><span>${m[1]}</span><span>${link(hl(m[2]))}</span></div>`; }
    else if (b.l) return `<div class="li"><span>${b.l === 'b' ? '•' : b.n + '.'}</span><span>${runs(b)}</span></div>`;
    return `<div>${runs(b) || '<br>'}</div>`;
  }).join('');
}
const starHtml = n => `<button data-star="${esc(n.key)}" class="st" aria-label="Favourite">${n.fav ? '★' : '☆'}</button>`;
const block = i => { const n = master[i], w = waitLabel(n); return `<div class="block${n === cur ? ' sel' : ''}" data-m="${i}"><div class="strip">${w ? `<i>${w}</i>` : ''}<span>${n.date}</span>${starHtml(n)}</div><div class="body">${show(n.blocks)}</div></div>`; };
let from = 0, to = 0;
// Above the buttons: the active note's title in the Viewer, its category, title and keywords as a single note.
function drawHead() {
  const w = cur && waitLabel(cur);
  $('#head').innerHTML = !cur || pair ? '' : viewer ? `<h2>${hl(flat(cur.title))}</h2>`
    : `<div class="cat">${esc(cur.cat)}</div><h3>${hl(cur.title)}</h3><div class="chips">${cur.kw.map(k => `<button data-k="${esc(k)}">${esc(k)}</button>`).join('')}<span class="d">${w ? `<i>${w}</i>` : ''}<span>${cur.date}</span>${starHtml(cur)}</span></div>`;
}
// Save turns blue while there is something to save.
function cue() { $('#tools [data-a=save]')?.classList.toggle('cue', isDirty()); }
function tools() {
  const t = $('#tools'), size = '<span class="gap"></span><button data-a="less" aria-label="Smaller text">A−</button><button data-a="bigger" aria-label="Larger text">A+</button>';
  if (editing) {
    t.innerHTML = (editing.lock ? '<span class="why">This note’s formatting can only be edited at your desk</span>' : '<button data-a="b" title="Ctrl+B"><b>B</b></button><button data-a="i" title="Ctrl+I"><em>I</em></button><button data-a="ul">• List</button><button data-a="ol">1. List</button>')
      + size + '<span class="gap"></span><button data-a="cancel" title="Esc">Cancel</button><button data-a="save" title="Ctrl+S">Save</button>';
    return;
  }
  drawHead();
  t.innerHTML = (pair ? '<button data-a="unpair" title="Esc">Back to one note</button>'
    : `<button data-a="viewer" class="${viewer ? 'on' : ''}" title="V">Note Viewer</button><button data-a="single" class="${viewer ? '' : 'on'}" title="V">Single note</button><span class="gap"></span>${cur?.pend && !cur.pend.gone ? `<button data-a="undo">${cur.pend.change?.new || cur.pend.phone ? 'Delete' : 'Undo change'}</button>` : ''}${cur && !cur.pend?.phone ? '<button data-a="edit" title="Enter">Edit</button>' : ''}`) + size;
}
function drawNote(keep) {
  tools(); const r = $('#read'), y = r.scrollTop;
  if (editing) return;
  if (pair) { r.className = 'two'; r.innerHTML = pair.map(n => `<div class="col one"><div class="d">${n.date}</div><h3>${hl(n.title)}</h3><div class="body text">${show(n.rest)}</div></div>`).join(''); return; }
  if (!cur) { r.className = ''; r.innerHTML = ''; return; }
  if (viewer) {
    const was = keep && r.className === '' && r.querySelector('.sel')?.offsetTop;
    r.className = ''; const i = master.indexOf(cur); from = Math.max(0, i - 6); to = Math.min(master.length, i + 12);
    let h = ''; for (let k = from; k < to; k++) h += block(k); r.innerHTML = h;
    r.scrollTop = r.querySelector('.sel').offsetTop + (typeof was === 'number' ? y - was : 0); fill();
  } else {
    r.className = 'one';
    r.innerHTML = `<div class="block"><div class="body">${show(cur.rest)}</div></div>`;
    r.scrollTop = keep ? y : 0;
  }
}
// The Viewer runs through every note in master order, adding more as you scroll either way.
function fill() {
  const r = $('#read'); if (r.className || !cur) return;
  if (r.scrollTop < 700 && from > 0) { const a = Math.max(0, from - 8), was = r.scrollHeight, y = r.scrollTop; let h = ''; for (let k = a; k < from; k++) h += block(k); from = a; r.insertAdjacentHTML('afterbegin', h); r.scrollTop = y + r.scrollHeight - was; }
  if (r.scrollTop + r.clientHeight > r.scrollHeight - 900 && to < master.length) { const b = Math.min(master.length, to + 12); let h = ''; for (; to < b; to++) h += block(to); r.insertAdjacentHTML('beforeend', h); }
}
$('#read').onscroll = fill;
async function toggleStar(n) { if (n.pend?.phone) return; const key = n.key, why = await change(n, { favourite: !n.fav }); if (why) tell(why); cur = byKey.get(cur?.key) ?? cur; refresh(true); reveal(); return key; }
$('#head').onclick = $('#read').onclick = e => {
  if (editing || e.target.closest('a')) return; panel = 2;
  const s = e.target.closest('[data-star]'); if (s) { toggleStar(byKey.get(s.dataset.star)); return; }
  const k = e.target.dataset.k; if (k) { q = $('#q').value = k.includes(' ') ? `"${k}"` : k; $('#list').scrollTop = 0; refresh(); return; }
  const b = e.target.closest('[data-m]'); if (!b || getSelection().toString()) return;
  const n = master[b.dataset.m]; if (n === cur) return;
  choose(n); for (const x of $('#read').children) x.classList.toggle('sel', x === b); tools(); marks(); reveal();
};
$('#head').ondblclick = $('#read').ondblclick = e => { if (editing || pair || !cur || e.target.closest('a,button') || !e.target.closest('.block,h2,h3')) return; startEdit(cur); };
$('#tools').onmousedown = e => { if (editing && e.target.closest('button')) e.preventDefault(); }; // Keep the text selection.
$('#tools').onclick = e => {
  const b = e.target.closest('button'), a = b?.dataset.a; if (!a) return; if (!editing) b.blur();
  if (a === 'viewer' || a === 'single') setViewer(a === 'viewer');
  else if (a === 'unpair') unpair();
  else if (a === 'edit') startEdit(cur);
  else if (a === 'undo') undoChange(cur);
  else if (a === 'save') saveEdit();
  else if (a === 'cancel') leaveEdit();
  else if (a === 'less' || a === 'bigger') { zoom = Math.min(1.8, Math.max(.8, +(zoom + (a === 'less' ? -.1 : .1)).toFixed(1))); save('zoom', zoom); applyZoom(); }
  else format(a);
};
function setViewer(v) { viewer = v; save('viewer', v); drawNote(); }
function unpair() { pair = null; marks(); drawNote(); }
function applyZoom() { document.documentElement.style.setProperty('--z', zoom); }

/* ---------- EDITING ---------- */
const editRuns = b => (typeof b === 'string' ? [b] : b.r).map(r => typeof r === 'string' ? esc(r) : (r[1].includes('b') ? '<b>' : '') + (r[1].includes('i') ? '<i>' : '') + esc(r[0]) + (r[1].includes('i') ? '</i>' : '') + (r[1].includes('b') ? '</b>' : '')).join('') || '<br>';
function toHtml(blocks) {
  let h = '', open = '', last = 0;
  const close = () => { if (open) h += open === 'b' ? '</ul>' : '</ol>'; open = ''; };
  for (const b of blocks) {
    const l = b.l ?? '';
    if (!l || l !== open || l === 'n' && b.n !== last + 1) close();
    if (l && !open) { h += l === 'b' ? '<ul>' : `<ol start="${b.n}">`; open = l; }
    h += l ? `<li>${editRuns(b)}</li>` : `<div>${editRuns(b)}</div>`; last = b.n ?? 0;
  }
  close(); return h || '<div><br></div>';
}
function fromHtml(root) {
  const out = []; let line = null;
  const open = ctx => { line = { l: ctx.l, n: ctx.n, r: [] }; out.push(line); if (ctx.l) { ctx.l = ''; } };
  const walk = (node, style, ctx) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        c.data.split('\n').forEach((t, i) => {
          if (i) { if (!line) open(ctx); line = null; }
          if (!t) return;
          if (!line) open(ctx);
          const k = (style.b ? 'b' : '') + (style.i ? 'i' : ''), p = line.r[line.r.length - 1];
          if (p && p[1] === k) p[0] += t; else line.r.push([t, k]);
        });
      } else if (c.nodeType === 1) {
        const tag = c.tagName, w = c.style.fontWeight, st = { b: tag === 'B' || tag === 'STRONG' || w === 'bold' || +w >= 600 || style.b && !(w === 'normal' || w && +w < 600), i: tag === 'I' || tag === 'EM' || c.style.fontStyle === 'italic' || style.i && c.style.fontStyle !== 'normal' };
        if (tag === 'BR') { if (!line) open(ctx); line = null; }
        else if (tag === 'UL' || tag === 'OL') { line = null; let n = tag === 'OL' ? c.start : 0; for (const li of c.children) blockOf(li, st, li.tagName === 'LI' ? { l: tag === 'OL' ? 'n' : 'b', n: n++ } : { l: '' }); }
        else if (tag === 'DIV' || tag === 'P' || tag === 'LI') blockOf(c, st, ctx.l ? ctx : { l: '' });
        else walk(c, st, ctx);
      }
    }
  };
  const blockOf = (el, style, ctx) => { line = null; const n = out.length; walk(el, style, ctx); if (out.length === n) open(ctx); line = null; };
  walk(root, { b: false, i: false }, { l: '' });
  const blocks = out.map(({ l, n, r }) => {
    const packed = r.map(([t, k]) => k ? [t, k] : t);
    return l ? (l === 'n' ? { l, n, r: packed } : { l, r: packed }) : packed.every(x => typeof x === 'string') ? packed.join('') : { r: packed };
  });
  while (blocks.length && !lineText(blocks[blocks.length - 1]).trim() && !blocks[blocks.length - 1].l) blocks.pop();
  return blocks;
}
const trimmed = blocks => { const b = [...blocks]; while (b.length && !lineText(b[b.length - 1]).trim() && !b[b.length - 1].l) b.pop(); return b; };
const formKeywords = () => { const seen = new Set(); return $('#ekw').value.split(',').map(k => k.trim()).filter(k => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase())); };
const formState = () => ({ blocks: editing.lock ? editing.start.blocks : fromHtml($('#pad')), cat: $('#ecat').value, kw: formKeywords() });
const isDirty = () => !!editing && !same(formState(), editing.start);
function startEdit(n, draft) {
  if (editing || n?.pend?.phone) return;
  pair = null; const isNew = !n;
  const start = isNew ? { blocks: [], cat: cat || 'Uncategorised', kw: [] } : { blocks: trimmed(n.blocks), cat: n.cat, kw: n.kw };
  editing = { key: n?.key ?? null, isNew, lock: !!n?.lock, start };
  const now = draft ?? start, r = $('#read'), cats = CATS.includes(now.cat) ? CATS : [now.cat, ...CATS];
  r.className = 'write';
  $('#head').innerHTML = `<div id="meta"><select id="ecat" aria-label="Category">${cats.map(c => `<option${c === now.cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select><input id="ekw" placeholder="Add keywords comma separated" spellcheck="false" autocomplete="off" value="${esc(now.kw.join(', '))}"></div>`;
  r.innerHTML = `<div id="pad" class="text" ${editing.lock ? '' : 'contenteditable="true"'} spellcheck="false">${editing.lock ? show(n.blocks) : toHtml(now.blocks)}</div>`;
  const pad = $('#pad');
  if (!editing.lock) {
    document.execCommand('defaultParagraphSeparator', false, 'div');
    pad.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')); };
    pad.ondrop = e => e.preventDefault();
    if (isNew) pad.dataset.empty = 'First line becomes the title';
    const hint = () => pad.classList.toggle('blank', isNew && !pad.textContent && !pad.querySelector('li')); pad.addEventListener('input', hint); hint();
  }
  $('#note').oninput = () => { cue(); clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, 400); };
  tools(); cue(); marks();
  if (!editing.lock) { pad.focus(); if (isNew || draft) { getSelection().selectAllChildren(pad); getSelection().collapseToEnd(); } } else $('#ekw').focus();
  r.scrollTop = 0; pad.scrollTop = 0;
}
let draftTimer;
function keepDraft() { if (editing && remember && isDirty()) save('draft', { key: editing.key, ...formState() }); }
function endEdit() { clearTimeout(draftTimer); editing = null; $('#note').oninput = null; localStorage.removeItem(KEY + 'draft'); document.activeElement.blur(); }
function format(a) { $('#pad')?.focus(); document.execCommand({ b: 'bold', i: 'italic', ul: 'insertUnorderedList', ol: 'insertOrderedList' }[a]); }
let savingNow = false;
async function saveEdit() {
  if (!editing || savingNow) return true;
  const now = formState(), { start, isNew, key } = editing, text = textOf(now.blocks);
  if (!text.trim()) { if (isNew) { endEdit(); marks(); drawNote(); return true; } tell('A note needs some text'); return false; }
  if (/^(?:NOTESAPP |\/{3,}[ \t])/m.test(text.replace(/\r\n/g, '\n'))) { tell('A line cannot start with /// or NOTESAPP'); return false; }
  const patch = {};
  if (isNew || !same(now.blocks, start.blocks)) patch.blocks = now.blocks;
  if (isNew || now.cat !== start.cat) patch.category = now.cat;
  if (isNew || !same(now.kw, start.kw)) patch.keywords = now.kw;
  if (!Object.keys(patch).length) { endEdit(); marks(); drawNote(); return true; }
  savingNow = true;
  const target = isNew ? { key: 'phone-' + newHex() } : byKey.get(key) ?? { key };
  if (isNew) patch.new = true;
  let why; try { why = await change(target, patch); } finally { savingNow = false; }
  if (why) { tell(why); return false; }
  endEdit(); choose(byKey.get(target.key), isNew ? undefined : 'quiet');
  if (isNew) { q = $('#q').value = ''; coll = 'all'; cat = ''; $('#list').scrollTop = 0; }
  refresh(); reveal(); return true;
}
// Same choice as the desktop: Save, Discard or Keep editing.
let answer = null;
async function leaveEdit() {
  if (!editing) return true;
  if (answer) return false;
  if (isDirty()) {
    $('#ask').hidden = $('#cover').hidden = false; $('#keys').hidden = true; $('#ask [data-v=save]').focus();
    const v = await new Promise(ok => { answer = ok; }); answer = null; $('#cover').hidden = true;
    if (v === 'keep') { $('#pad').focus(); return false; }
    if (v === 'save') return saveEdit();
  }
  endEdit(); marks(); drawNote(); return true;
}
$('#ask').onclick = e => { e.stopPropagation(); const v = e.target.dataset.v; if (v) answer?.(v); };
async function startNew() { if (editing?.isNew) { $('#pad').focus(); return; } if (await leaveEdit()) startEdit(null); }

/* ---------- SEARCH BOX, THEME, PANELS ---------- */
let timer; $('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(() => { q = $('#q').value; $('#list').scrollTop = 0; refresh(); }, 60); };
$('#q').onfocus = () => { panel = 1; };
function clearSearch() { clearTimeout(timer); q = $('#q').value = ''; refresh(); reveal(); }
$('#clear').onclick = () => { clearSearch(); $('#q').focus(); };
function theme(d) { document.documentElement.classList.toggle('dark', d); $('#theme').textContent = d ? 'Light mode' : 'Dark mode'; save('dark', d); }
$('#theme').onclick = () => theme(!document.documentElement.classList.contains('dark'));
const keys = v => { $('#cover').hidden = !v; $('#keys').hidden = !v; $('#ask').hidden = true; };
$('#keysBtn').onclick = () => keys(true); $('#cover').onclick = () => answer ? answer('keep') : keys(false);
$('#lockBtn').onclick = lock; $('#new').onclick = startNew;

async function step(d) {
  if (panel === 0) { const rows = [...document.querySelectorAll('.nav')], at = rows.findIndex(r => cat ? r.dataset.cat === cat : r.dataset.coll === coll); rows[Math.min(rows.length - 1, Math.max(0, at + d))].click(); return; }
  if (panel === 2 && !viewer && !pair) { $('#read').scrollBy({ top: d * 90 }); return; }
  const set = panel === 2 && viewer ? master : hits, i = set.indexOf(cur), n = set[Math.min(set.length - 1, Math.max(0, i + d))]; if (n && n !== cur) pick(n, 'key');
}
addEventListener('keydown', e => {
  if (!$('#lock').hidden) return;
  if (!menu.hidden) {
    const b = [...menu.children], i = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + b.length) % b.length].focus(); return; }
    if (e.key === 'Enter' && i >= 0) return;
    closeMenu(); if (e.key === 'Escape') { e.preventDefault(); return; }
  }
  const k = e.key, c = k.toLowerCase(), typing = e.target.matches?.('input,textarea,select,[contenteditable=true]'), open = !$('#cover').hidden;
  if (answer) { if (k === 'Escape') { e.preventDefault(); answer('keep'); } return; }
  if (k === 'F9' || open && (k === 'Escape' || k === 'Enter')) { e.preventDefault(); keys(!open); return; }
  if (e.altKey && c === 'n') { e.preventDefault(); startNew(); return; }
  if (e.ctrlKey && c === 's') { e.preventDefault(); if (editing) saveEdit(); return; }
  if (editing && e.target.id === 'pad') {
    if (e.ctrlKey && !e.altKey && (c === 'l' || c === 'o')) { e.preventDefault(); format(c === 'l' ? 'ul' : 'ol'); return; }
    if (k === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '\t'); return; }
    if (e.ctrlKey && c === 'u') { e.preventDefault(); return; } // Underline cannot be stored.
  }
  if (k === 'Escape') { if (e.target.id === 'q' && editing) { e.target.blur(); return; } if (editing) leaveEdit(); else if (pair) unpair(); else if (q || $('#q').value) clearSearch(); if (!editing) document.activeElement.blur(); return; }
  if (e.target.id === 'q' && (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter')) { e.preventDefault(); if (editing) return; e.target.blur(); panel = 1; if ($('#q').value !== q) { clearTimeout(timer); q = $('#q').value; refresh(); } if (k === 'ArrowDown') step(1); return; }
  if (typing || e.ctrlKey || e.altKey || e.metaKey || editing) return;
  if (k === 'ArrowUp' || c === 'e') { e.preventDefault(); step(-1); }
  else if (k === 'ArrowDown' || c === 'd') { e.preventDefault(); step(1); }
  else if (k === 'ArrowLeft' || c === 's') { e.preventDefault(); panel = Math.max(0, panel - 1); glow(); }
  else if (k === 'ArrowRight' || c === 'f') { e.preventDefault(); panel = Math.min(2, panel + 1); glow(); }
  else if (k === '/') { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  else if (k === 'Enter' && !e.target.closest('button') && cur && !pair) { e.preventDefault(); startEdit(cur); }
  else if (c === 'r' && cur && !pair) toggleStar(cur);
  else if (c === 'v' && !pair) setViewer(!viewer);
});
function glow() { [$('#nav'), $('#list'), $('#read')][panel].animate([{ opacity: .55 }, { opacity: 1 }], { duration: 180 }); }

/* The divider is kept as a share of the window, so both panels follow its size. */
const SIDE = 209; // Left panel and the two gaps.
const split = s => { const r = document.documentElement.style; r.setProperty('--ra', s * 100 + 'fr'); r.setProperty('--rb', (1 - s) * 100 + 'fr'); };
// The search options share the top row only while they fit beside the buttons, like Notes desktop.
let listWidth = 0;
function fit() {
  const mid = $('#mid'), opts = $('#opts'), narrow = mid.offsetWidth < 420 || innerWidth < 1300 || $('#btns').offsetWidth + 8 > $('#note').offsetWidth;
  $('#app').classList.toggle('narrow', narrow);
  if (narrow !== (opts.parentNode === mid)) narrow ? $('#box').after(opts) : $('#top').before(opts);
  if (listWidth !== mid.offsetWidth) { listWidth = mid.offsetWidth; if (started) drawList(); }
}
new ResizeObserver(fit).observe($('#mid')); addEventListener('resize', () => { closeMenu(); fit(); });
$('#split').onpointerdown = e => {
  const s = e.currentTarget, a = $('#mid').getBoundingClientRect().left; s.setPointerCapture(e.pointerId);
  s.onpointermove = v => { const all = $('main').clientWidth - SIDE, share = Math.max(280, Math.min(all - 395, v.clientX - a)) / all; split(share); save('share', share); };
  s.onpointerup = s.onpointercancel = () => { s.onpointermove = s.onpointerup = null; };
};

/* ---------- START AND KEEP UP TO DATE ---------- */
let quiet = false, last = 0, updating = false;
addEventListener('beforeunload', e => { if (quiet) return; keepDraft(); if (!remember && (box.some(i => !i.sent) || isDirty()) || remember && isDirty()) e.preventDefault(); });
async function start(data) {
  setFile(data); started = true;
  box = []; if (remember) for (const i of load('box', [])) box.push(i.recall ? i : await readItem(i));
  await settle(); build();
  cur = byKey.get(remember ? load('cur', '') : '') ?? null;
  refresh(); reveal();
  const draft = remember && load('draft', null);
  if (draft && (!draft.key || byKey.has(draft.key))) startEdit(draft.key ? byKey.get(draft.key) : null, draft);
  const view = fieldLink.searchParams.get('view');
  if (Object.hasOwn(MAPS, view) && !editing) await openNoteField(view);
  last = Date.now(); await send(); if (await checkMailbox()) redraw(); else status();
}
// New notes never disturb an open editor: the screen is redrawn when editing ends.
function redraw() { build(); if (!editing) refresh(true); else status(); }
async function update(force) {
  if (!started || updating || !force && Date.now() - last < 60000) return;
  updating = true; last = Date.now();
  try {
    let fresh = false;
    try {
      const buf = await download(), hash = await sha(buf);
      if (hash !== fileHash) {
        const data = await decrypt(cryptoKey, buf);
        fileHash = hash; setFile(data); fresh = true;
        if (remember) await db('readwrite', s => s.put(buf, 'data')).catch(() => {});
      }
    } catch { /* offline, or a new passphrase: keep the notes on screen */ }
    await send();
    const moved = await checkMailbox();
    if (fresh) await settle();
    if (fresh || moved) redraw(); else status();
  } finally { updating = false; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) keepDraft(); else update(); });
addEventListener('online', () => update(true));
setInterval(() => { if (!document.hidden) update(); }, 120000);
if ('serviceWorker' in navigator && !LOCAL) navigator.serviceWorker.register('sw.js').catch(() => {});

{ const all = $('main').clientWidth - SIDE; split(load('share', 0) || Math.max(280, Math.min(all - 395, load('rw', 500))) / all); } fit(); applyZoom(); theme(load('dark', false));
(async () => {
  if (remember) {
    try {
      const [key, buf] = [await db('readonly', s => s.get('key')), await db('readonly', s => s.get('data'))];
      if (key && buf) { const data = await decrypt(key, buf); cryptoKey = key; fileHash = await sha(buf); await start(data); update(true); return; }
    } catch { /* ask for the passphrase */ }
  }
  showLock();
})();
