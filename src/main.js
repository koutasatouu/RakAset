const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, Menu } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

if (process.env.RAKASET_DATA) app.setPath('userData', process.env.RAKASET_DATA);
app.setAppUserModelId('RakAset');

const TYPES = {
  audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'aif', 'aiff', 'wma'],
  video: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'mpeg', 'mpg', 'm4v', 'wmv', 'mxf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']
};
const TABS = { vfx: ['video', 'image'], sfx: ['audio'], lagu: ['audio'] };

// Only files found by a scan may be dragged, deleted or previewed.
const known = new Set();

const configFile = () => path.join(app.getPath('userData'), 'config.json');
function loadConfig() {
  const config = { vfx: [], sfx: [], lagu: [], confirmDelete: true };
  try {
    const saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    for (const tab of Object.keys(TABS)) if (Array.isArray(saved[tab])) config[tab] = saved[tab];
    config.confirmDelete = saved.confirmDelete !== false;
  } catch { /* first run */ }
  return config;
}
function saveConfig(config) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(config, null, 2));
}

const kindOf = (file) => {
  const ext = path.extname(file).slice(1).toLowerCase();
  return Object.keys(TYPES).find((kind) => TYPES[kind].includes(ext));
};

async function walk(dir, root, wanted, out) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { await walk(full, root, wanted, out); continue; }
    const kind = entry.isFile() && kindOf(full);
    if (!kind || !wanted.includes(kind) || out.has(full)) continue;
    try {
      const stat = await fsp.stat(full);
      known.add(full);
      out.set(full, {
        path: full,
        name: entry.name,
        folder: path.join(path.basename(root), path.relative(root, dir)),
        kind,
        size: stat.size,
        modified: stat.mtimeMs,
        added: stat.birthtimeMs,
        url: pathToFileURL(full).href
      });
    } catch { /* vanished while scanning */ }
  }
}

ipcMain.handle('config', () => loadConfig());

ipcMain.handle('has-ffmpeg', () => new Promise((resolve) => {
  execFile('ffmpeg', ['-version'], { windowsHide: true }, (error) => resolve(!error));
}));

ipcMain.handle('scan', async (_e, tab) => {
  const out = new Map();
  const missing = [];
  for (const root of loadConfig()[tab] || []) {
    if (!fs.existsSync(root)) { missing.push(root); continue; }
    await walk(root, root, TABS[tab], out);
  }
  return { files: [...out.values()], missing };
});

function addFolders(tab, folders) {
  const config = loadConfig();
  config[tab] = [...new Set([...config[tab], ...folders])];
  saveConfig(config);
  return config;
}

// Folders dropped from Explorer. Anything that is not a folder is ignored.
ipcMain.handle('drop-folders', (_e, tab, paths) => {
  const folders = paths.filter((p) => {
    try { return Boolean(TABS[tab]) && fs.statSync(p).isDirectory(); } catch { return false; }
  });
  return { config: addFolders(tab, folders), folders: folders.length };
});

ipcMain.handle('set-confirm-delete', (_e, value) => {
  const config = loadConfig();
  config.confirmDelete = Boolean(value);
  saveConfig(config);
  return config;
});

ipcMain.handle('add-folder', async (e, tab) => {
  const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Choose folders', properties: ['openDirectory', 'multiSelections']
  });
  return result.canceled ? loadConfig() : addFolders(tab, result.filePaths);
});

ipcMain.handle('remove-folder', (_e, tab, folder) => {
  const config = loadConfig();
  config[tab] = config[tab].filter((f) => f !== folder);
  saveConfig(config);
  return config;
});

// The confirmation pop-up lives in the window, see askDelete() in renderer.js.
ipcMain.handle('trash', async (_e, files) => {
  const list = files.filter((f) => known.has(f));
  const done = [];
  const failed = [];
  for (const file of list) {
    try { await shell.trashItem(file); known.delete(file); done.push(file); } catch { failed.push(path.basename(file)); }
  }
  if (failed.length) dialog.showErrorBox('Could not delete', failed.join('\n'));
  return done;
});

ipcMain.handle('reveal', (_e, file) => { if (known.has(file)) shell.showItemInFolder(file); });

function dragIcon() {
  const size = 32;
  const pixels = Buffer.alloc(size * size * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([255, 140, 90, 255], i); // BGRA
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}

ipcMain.on('drag', (e, files) => {
  const list = files.filter((f) => known.has(f) && fs.existsSync(f));
  if (list.length) e.sender.startDrag({ file: list[0], files: list, icon: dragIcon() });
});

// ffmpeg makes thumbnails, and preview copies for formats Chromium cannot play.
let active = 0;
const queue = [];
function ffmpeg(args) {
  return new Promise((resolve) => {
    queue.push({ args, resolve });
    pump();
  });
}
function pump() {
  if (active >= 2 || !queue.length) return;
  const { args, resolve } = queue.shift();
  active++;
  execFile('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true, timeout: 180000 }, (error) => {
    active--;
    resolve(!error);
    pump();
  });
}

const pending = new Map();
function cached(file, suffix, build) {
  let stamp;
  try { stamp = fs.statSync(file).mtimeMs; } catch { return Promise.resolve(null); }
  const key = crypto.createHash('sha1').update(`${file}|${stamp}`).digest('hex');
  const dir = path.join(app.getPath('userData'), 'cache');
  const target = path.join(dir, key + suffix);
  if (fs.existsSync(target)) return Promise.resolve(pathToFileURL(target).href);
  if (!pending.has(target)) {
    fs.mkdirSync(dir, { recursive: true });
    const temp = path.join(dir, `tmp-${key}${suffix}`);
    pending.set(target, build(temp).then((ok) => {
      pending.delete(target);
      if (!ok || !fs.existsSync(temp)) return null;
      fs.renameSync(temp, target);
      return pathToFileURL(target).href;
    }));
  }
  return pending.get(target);
}

ipcMain.handle('thumb', (_e, file) => !known.has(file) ? null : cached(file, '.jpg', async (out) => {
  const args = ['-i', file, '-frames:v', '1', '-vf', 'scale=160:-2', out];
  await ffmpeg(['-ss', '1', ...args]);
  return fs.existsSync(out) || ffmpeg(args); // clips shorter than 1 second
}));

ipcMain.handle('proxy', (_e, file) => {
  if (!known.has(file)) return null;
  if (kindOf(file) === 'audio') return cached(file, '.m4a', (out) => ffmpeg(['-i', file, '-vn', '-c:a', 'aac', out]));
  return cached(file, '.mp4', (out) => ffmpeg(['-i', file, '-vf', 'scale=640:-2', '-pix_fmt', 'yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', out]));
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 980, minHeight: 560,
    backgroundColor: '#161618',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    title: 'RakAset',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
