const $ = (id) => document.getElementById(id);
const list = $('list');

const TITLES = { vfx: 'VFX', sfx: 'Sound effects', lagu: 'Music', other: 'Unsupported' };
const NOTE = String.fromCharCode(0xf001);

let tab = 'vfx';
let sortKey = 'modified';
let direction = -1;
let config = {};
let files = [];
let shown = [];
let selected = new Set();
let anchor = null;   // start of a Shift selection
let current = null;  // file in the preview
let scanId = 0;
let dups = null;     // duplicate groups while that view is open, otherwise null
let searching = false;

const mb = (bytes) => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
const date = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const thumbs = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    thumbs.unobserve(entry.target);
    const { file, pic } = entry.target;
    const show = (url, fallback) => {
      if (!url) return;
      const img = el('img');
      img.onload = () => pic.replaceChildren(img);
      if (fallback) img.onerror = fallback; // PSD, TIFF, HEIC and friends
      img.src = url;
    };
    const viaFfmpeg = () => window.api.thumb(file.path).then((url) => show(url));
    if (file.kind === 'image') show(file.url, viaFfmpeg);
    else viaFfmpeg();
  }
}, { root: list, rootMargin: '200px' });

function render() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (f) => {
    const text = `${f.folder} ${f.name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const headings = new Map(); // index in `shown` -> the group that starts there
  if (dups) {
    const byPath = new Map(files.map((f) => [f.path, f]));
    shown = [];
    for (const group of dups) {
      const members = group.paths.map((p) => byPath.get(p)).filter(Boolean);
      // A group with one file left is no longer a duplicate.
      if (members.length < 2 || !members.some(found)) continue;
      headings.set(shown.length, { type: group.type, count: members.length });
      shown.push(...members);
    }
    $('dupsummary').textContent = headings.size
      ? `${headings.size} group${headings.size === 1 ? '' : 's'}, ${shown.length} files. Preview before deleting.`
      : 'No duplicates found.';
    $('dupselect').disabled = ![...headings.values()].some((g) => g.type === 'identical');
  } else {
    shown = files.filter(found).sort((a, b) => direction * (sortKey === 'name'
      ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : a[sortKey] - b[sortKey]));
  }

  // Hidden files are never left selected, so Delete only hits what is visible.
  const visible = new Set(shown.map((f) => f.path));
  selected = new Set([...selected].filter((p) => visible.has(p)));

  thumbs.disconnect();
  const rows = shown.map((file, index) => {
    const row = el('div', 'row');
    row.draggable = true;
    row.dataset.index = index;
    const pic = el('div', file.kind === 'audio' ? 'pic fa' : 'pic', file.kind === 'audio' ? NOTE : file.name.split('.').pop().toUpperCase());
    const info = el('div');
    info.append(el('div', 'name', file.name), el('div', 'sub', tab === 'other' ? `${file.reason} · ${file.folder}` : file.folder));
    row.append(pic, info, el('div', 'num', date(sortKey === 'added' ? file.added : file.modified)), el('div', 'num', mb(file.size)));
    row.title = file.name;
    Object.assign(row, { file, pic });
    if (file.kind !== 'audio') thumbs.observe(row);
    return row;
  });
  if (!rows.length) {
    const why = dups && !words.length ? 'No duplicates in this library.' : 'No matching files.';
    const none = !config.master?.length && !config[tab]?.length;
    const empty = tab === 'other' && !none ? 'Nothing unsupported here.' : none ? 'No folders yet. Click "Master folder" or drop one here.' : why;
    rows.push(el('div', '', empty));
    rows[0].id = 'empty';
  }
  for (const [index, group] of [...headings].reverse()) {
    const label = group.type === 'identical' ? 'IDENTICAL FILES' : 'PROBABLY THE SAME (name or tags and length match)';
    rows.splice(index, 0, el('div', `group ${group.type}`, `${label} · ${group.count}`));
  }
  list.replaceChildren(...rows);
  paint();
}

function paint() {
  for (const row of list.querySelectorAll('.row')) row.classList.toggle('sel', selected.has(row.file.path));
  const picked = shown.filter((f) => selected.has(f.path));
  const size = picked.reduce((sum, f) => sum + f.size, 0);
  $('status').textContent = `${shown.length} file${shown.length === 1 ? '' : 's'}` + (picked.length ? ` · ${picked.length} selected (${mb(size)})` : '');
  $('trash').disabled = !picked.length;
  $('reveal').disabled = picked.length !== 1;
}

function preview(file) {
  current = file;
  const box = $('preview');
  box.querySelector('video, audio')?.pause();
  box.replaceChildren(...(file ? [] : [el('span', 'fa placeholder', String.fromCharCode(0xf04b))]));
  $('title').textContent = file ? file.name : 'Click a file to preview it';
  $('info').textContent = file ? `${mb(file.size)} · modified ${date(file.modified)} · added ${date(file.added)}` : '';
  $('meta').replaceChildren();
  paintMove(file);
  if (!file) return;
  if (file.reason) $('info').textContent += ` · ${file.reason}`;
  window.api.metadata(file.path).then((meta) => { if (current === file && meta) showMetadata(meta); });
  if (file.kind === 'image') {
    const img = el('img');
    img.onerror = () => {
      img.onerror = null;
      window.api.thumb(file.path).then((url) => { if (url && current === file) img.src = url; });
    };
    img.src = file.url;
    box.append(img);
    return;
  }
  const media = el(file.kind);
  media.controls = true;
  media.autoplay = true;
  let converted = false;
  const convert = async () => {
    if (converted || current !== file) return;
    converted = true;
    $('info').textContent = 'Converting this format for preview...';
    const url = await window.api.proxy(file.path);
    if (current !== file) return;
    $('info').textContent = url ? 'Converted preview. Dragging still uses the original file.' : 'No preview available. Check that FFmpeg is installed.';
    if (url) media.src = url;
  };
  media.addEventListener('error', convert);
  // ProRes and similar load their audio but no picture, without raising an error.
  media.addEventListener('loadedmetadata', () => { if (file.kind === 'video' && !media.videoWidth) convert(); });
  media.src = file.url;
  box.append(media);
}

function showMetadata(meta) {
  const clock = (s) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
  const rows = [
    ['Title', meta.title], ['Artist', meta.artist], ['Album', meta.album],
    ['Length', meta.duration && clock(meta.duration)],
    ['Picture', meta.width && `${meta.width} × ${meta.height}`],
    ['Video', meta.videoCodec], ['Audio', meta.audioCodec],
    ['Sample rate', meta.sampleRate && `${meta.sampleRate / 1000} kHz`],
    ['Bitrate', meta.duration && meta.bitrate && `${Math.round(meta.bitrate / 1000)} kbps`]
  ].filter(([, value]) => value);
  $('meta').replaceChildren(...rows.flatMap(([label, value]) => [el('dt', '', label), el('dd', '', value)]));
}

function showDups(groups) {
  dups = groups;
  $('sort').hidden = Boolean(groups);
  $('dupbar').hidden = !groups;
  selected.clear();
  anchor = null;
  list.scrollTop = 0;
  render();
}

async function findDups() {
  if (searching || !files.length) return;
  searching = true;
  $('finddups').disabled = true;
  const id = scanId;
  $('status').textContent = 'Looking for duplicates...';
  try {
    const groups = await window.api.duplicates(files.map(({ path, name, size, kind }) => ({ path, name, size, kind })));
    if (id === scanId) showDups(groups); // the library was not switched or reloaded meanwhile
  } finally {
    searching = false;
    $('finddups').disabled = false;
  }
}

// In each identical group keep the oldest copy and select the rest. "Probably" groups are left to the user.
function selectCopies() {
  selected.clear();
  const byPath = new Map(files.map((f) => [f.path, f]));
  const visible = new Set(shown.map((f) => f.path));
  for (const group of dups.filter((g) => g.type === 'identical')) {
    const members = group.paths.filter((p) => visible.has(p)).map((p) => byPath.get(p));
    members.sort((a, b) => a.added - b.added || a.name.length - b.name.length);
    for (const extra of members.slice(1)) selected.add(extra.path);
  }
  paint();
}

async function load() {
  const id = ++scanId;
  $('status').textContent = 'Reading folders...';
  const result = await window.api.scan(tab);
  if (id !== scanId) return;
  files = result.files;
  for (const button of document.querySelectorAll('.nav')) button.querySelector('small').textContent = result.counts[button.dataset.tab] || '';
  renderFolders(result.missing);
  if (dups) showDups(null); // results belong to the previous list of files
  else render();
}

function renderFolders(missing = []) {
  const entries = [...(config.master || []).map((folder) => ['master', folder]), ...(config[tab] || []).map((folder) => [tab, folder])];
  const chips = entries.map(([key, folder]) => {
    const lost = missing.includes(folder);
    const master = key === 'master';
    const chip = el('span', `folder${master ? ' master' : ''}${lost ? ' missing' : ''}`);
    const icon = lost ? 0xf071 : master ? 0xf187 : 0xf07b;
    chip.append(el('span', 'fa', String.fromCharCode(icon)), el('span', '', lost ? `Not found: ${folder}` : folder));
    if (master) chip.title = 'Master folder: sorted into every section';
    const remove = el('button', 'fa', String.fromCharCode(0xf00d));
    remove.title = 'Remove from this list (files are not deleted)';
    remove.onclick = async () => { setConfig(await window.api.removeFolder(key, folder)); load(); };
    chip.append(remove);
    return chip;
  });
  $('folders').replaceChildren(...chips);
}

// Lets the user correct a wrong guess between sound effect and music.
function paintMove(file) {
  const button = $('move');
  button.hidden = !file || file.kind !== 'audio' || !['sfx', 'lagu'].includes(tab);
  if (button.hidden) return;
  const to = tab === 'sfx' ? 'lagu' : 'sfx';
  button.textContent = `Move to ${TITLES[to]}`;
  button.onclick = async () => {
    preview(null);
    setConfig(await window.api.setSection(file.path, to));
    load();
  };
}

function paintSort() {
  for (const chip of document.querySelectorAll('.chip')) chip.classList.toggle('on', chip.dataset.key === sortKey);
  const words = { modified: ['Oldest first', 'Newest first'], added: ['Oldest first', 'Newest first'], name: ['A to Z', 'Z to A'], size: ['Smallest first', 'Largest first'] };
  const icon = el('span', 'fa', String.fromCharCode(direction > 0 ? 0xf160 : 0xf161));
  $('direction').replaceChildren(icon, words[sortKey][direction > 0 ? 0 : 1]);
  $('datehead').textContent = sortKey === 'added' ? 'ADDED' : 'MODIFIED';
}

function resort() {
  paintSort();
  list.scrollTop = 0;
  render();
}

function switchTab(next) {
  tab = next;
  for (const button of document.querySelectorAll('.nav')) button.classList.toggle('on', button.dataset.tab === tab);
  $('heading').textContent = TITLES[tab];
  $('add').hidden = tab === 'other';
  files = [];
  anchor = null;
  preview(null);
  renderFolders();
  showDups(null);
  list.scrollTop = 0;
  load();
}

function select(index, { ctrl, shift }) {
  const file = shown[index];
  if (shift && anchor !== null) {
    const start = Math.max(0, shown.findIndex((f) => f.path === anchor));
    if (!ctrl) selected.clear();
    for (let i = Math.min(start, index); i <= Math.max(start, index); i++) selected.add(shown[i].path);
  } else if (ctrl) {
    if (!selected.delete(file.path)) selected.add(file.path);
    anchor = file.path;
  } else {
    selected = new Set([file.path]);
    anchor = file.path;
  }
  paint();
}

list.addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (!row) return;
  select(Number(row.dataset.index), { ctrl: e.ctrlKey, shift: e.shiftKey });
  preview(row.file);
});

list.addEventListener('dragstart', (e) => {
  e.preventDefault();
  const row = e.target.closest('.row');
  if (!row) return;
  ownDrag = true;
  if (!selected.has(row.file.path)) select(Number(row.dataset.index), {});
  window.api.drag(shown.filter((f) => selected.has(f.path)).map((f) => f.path));
});

// Resolves to true when the user confirms. Esc and Cancel both mean no.
function askDelete(paths) {
  const dialog = $('confirm');
  const names = paths.slice(0, 8).map((p) => p.split(/[\\/]/).pop());
  if (paths.length > 8) names.push(`... and ${paths.length - 8} more`);
  $('confirm-title').textContent = `Delete ${paths.length} file${paths.length > 1 ? 's' : ''}?`;
  $('confirm-names').textContent = names.join('\n');
  $('dontask').checked = false;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

function setConfig(next) {
  config = next;
  $('asktoggle').checked = config.confirmDelete;
}

let deleting = false;
async function trash() {
  if (!selected.size || deleting) return;
  deleting = true;
  try {
    const paths = [...selected];
    if (config.confirmDelete) {
      if (!(await askDelete(paths))) return;
      // Only remembered when the delete is confirmed, never on Cancel.
      if ($('dontask').checked) setConfig(await window.api.setConfirmDelete(false));
    }
    if (current && paths.includes(current.path)) preview(null); // release the file first
    const gone = new Set(await window.api.trash(paths));
    files = files.filter((f) => !gone.has(f.path));
    render();
    if (gone.size) $('status').textContent = `Moved ${gone.size} file${gone.size > 1 ? 's' : ''} to the Recycle Bin`;
  } finally {
    deleting = false;
  }
}

$('confirm-ok').onclick = () => $('confirm').close('ok');
$('confirm-cancel').onclick = () => $('confirm').close();
$('asktoggle').onchange = async () => setConfig(await window.api.setConfirmDelete($('asktoggle').checked));

// Dropping folders from Explorer. Dragging our own files out must not count.
let ownDrag = false;
document.addEventListener('mousedown', () => { ownDrag = false; });
document.addEventListener('mousemove', (e) => { if (!e.buttons) ownDrag = false; });
const fromOutside = (e) => !ownDrag && !$('confirm').open && e.dataTransfer.types.includes('Files');

// Left half of the window adds to the open section, right half adds a master folder.
const dropTarget = (e) => (tab === 'other' || e.clientX >= window.innerWidth / 2 ? 'master' : tab);

document.addEventListener('dragover', (e) => {
  e.preventDefault(); // without this, dropping a file would open it in place of the app
  const ok = fromOutside(e);
  e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
  $('drop').hidden = !ok;
  if (!ok) return;
  $('drop-here').hidden = tab === 'other';
  $('drop-here').querySelector('b').textContent = `Add to ${TITLES[tab]}`;
  $('drop-here').classList.toggle('on', dropTarget(e) !== 'master');
  $('drop-master').classList.toggle('on', dropTarget(e) === 'master');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  if (!fromOutside(e)) return;
  const paths = [...e.dataTransfer.files].map((file) => window.api.pathOf(file)).filter(Boolean);
  const result = await window.api.dropFolders(dropTarget(e), paths);
  setConfig(result.config);
  if (result.folders) load();
  else $('status').textContent = 'Only folders can be added. Drop a folder, not a file.';
});

$('trash').onclick = trash;
$('reveal').onclick = () => window.api.reveal([...selected][0]);
$('refresh').onclick = load;
$('search').oninput = () => { list.scrollTop = 0; render(); };
$('add').onclick = async () => { setConfig(await window.api.addFolder(tab)); load(); };
$('addmaster').onclick = async () => { setConfig(await window.api.addFolder('master')); load(); };
$('direction').onclick = () => { direction = -direction; resort(); };
for (const chip of document.querySelectorAll('.chip')) {
  chip.onclick = () => {
    sortKey = chip.dataset.key;
    direction = sortKey === 'name' ? 1 : -1;
    resort();
  };
}
for (const button of document.querySelectorAll('.nav')) button.onclick = () => switchTab(button.dataset.tab);

document.addEventListener('keydown', (e) => {
  if ($('confirm').open) return;
  if (e.key === 'F5') return load();
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); return $('search').focus(); }
  if (e.target === $('search') || e.target.closest('video, audio')) return;
  if (e.key === 'Delete') trash();
  else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); selected = new Set(shown.map((f) => f.path)); paint(); }
  else if (e.key === 'Escape') { selected.clear(); paint(); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) {
    e.preventDefault();
    const at = shown.findIndex((f) => f.path === current?.path);
    const next = Math.min(shown.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    select(next, { shift: e.shiftKey });
    preview(shown[next]);
    list.querySelectorAll('.row')[next].scrollIntoView({ block: 'nearest' });
  }
});

$('finddups').onclick = findDups;
$('dupback').onclick = () => showDups(null);
$('dupselect').onclick = selectCopies;
window.api.onDuplicatesProgress((done, total) => {
  if (searching) $('status').textContent = `Looking for duplicates... ${done} of ${total}`;
});

paintSort();
window.api.hasFfmpeg().then((found) => { $('warning').hidden = found; });
window.api.config().then((saved) => { setConfig(saved); switchTab(tab); });
