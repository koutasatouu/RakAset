const $ = (id) => document.getElementById(id);
const list = $('list');

const TITLES = { vfx: 'VFX', sfx: 'Sound effects', lagu: 'Music' };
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
    const show = (url) => {
      if (!url) return;
      const img = el('img');
      img.src = url;
      pic.replaceChildren(img);
    };
    if (file.kind === 'image') show(file.url);
    else window.api.thumb(file.path).then(show);
  }
}, { root: list, rootMargin: '200px' });

function render() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  shown = files.filter((f) => {
    const text = `${f.folder} ${f.name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort((a, b) => direction * (sortKey === 'name'
    ? a.name.localeCompare(b.name, undefined, { numeric: true })
    : a[sortKey] - b[sortKey]));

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
    info.append(el('div', 'name', file.name), el('div', 'sub', file.folder));
    row.append(pic, info, el('div', 'num', date(sortKey === 'added' ? file.added : file.modified)), el('div', 'num', mb(file.size)));
    row.title = file.name;
    Object.assign(row, { file, pic });
    if (file.kind !== 'audio') thumbs.observe(row);
    return row;
  });
  if (!rows.length) {
    rows.push(el('div', '', !config[tab]?.length ? 'No folders yet. Click "Add folder" to start.' : 'No matching files.'));
    rows[0].id = 'empty';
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
  if (!file) return;
  if (file.kind === 'image') {
    const img = el('img');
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

async function load() {
  const id = ++scanId;
  $('status').textContent = 'Reading folders...';
  const result = await window.api.scan(tab);
  if (id !== scanId) return;
  files = result.files;
  renderFolders(result.missing);
  render();
}

function renderFolders(missing = []) {
  const chips = (config[tab] || []).map((folder) => {
    const lost = missing.includes(folder);
    const chip = el('span', lost ? 'folder missing' : 'folder');
    chip.append(el('span', 'fa', String.fromCharCode(lost ? 0xf071 : 0xf07b)), el('span', '', lost ? `Not found: ${folder}` : folder));
    const remove = el('button', 'fa', String.fromCharCode(0xf00d));
    remove.title = 'Remove from this list (files are not deleted)';
    remove.onclick = async () => { config = await window.api.removeFolder(tab, folder); load(); };
    chip.append(remove);
    return chip;
  });
  $('folders').replaceChildren(...chips);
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
  files = [];
  selected.clear();
  anchor = null;
  preview(null);
  renderFolders();
  render();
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

document.addEventListener('dragover', (e) => {
  e.preventDefault(); // without this, dropping a file would open it in place of the app
  const ok = fromOutside(e);
  e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
  $('drop').hidden = !ok;
  if (ok) $('drop-text').textContent = `Drop folders to add them to ${TITLES[tab]}`;
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  if (!fromOutside(e)) return;
  const paths = [...e.dataTransfer.files].map((file) => window.api.pathOf(file)).filter(Boolean);
  const result = await window.api.dropFolders(tab, paths);
  setConfig(result.config);
  if (result.folders) load();
  else $('status').textContent = 'Only folders can be added. Drop a folder, not a file.';
});

$('trash').onclick = trash;
$('reveal').onclick = () => window.api.reveal([...selected][0]);
$('refresh').onclick = load;
$('search').oninput = () => { list.scrollTop = 0; render(); };
$('add').onclick = async () => { setConfig(await window.api.addFolder(tab)); load(); };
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
    list.children[next].scrollIntoView({ block: 'nearest' });
  }
});

paintSort();
window.api.hasFfmpeg().then((found) => { $('warning').hidden = found; });
window.api.config().then((saved) => { setConfig(saved); switchTab(tab); });
