const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, Menu } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { findDuplicates, metadata, loadCache, saveCache } = require('./duplicates');

if (process.env.RAKASET_DATA) app.setPath('userData', process.env.RAKASET_DATA);
app.setAppUserModelId('RakAset');

const library = require('./library');
const KEYS = ['master', 'vfx', 'sfx', 'lagu'];

// Only files found by a scan may be dragged, deleted or previewed.
const known = new Set();

const configFile = () => path.join(app.getPath('userData'), 'config.json');
function loadConfig() {
  const config = { master: [], vfx: [], sfx: [], lagu: [], overrides: {}, confirmDelete: true };
  try {
    const saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    for (const key of KEYS) if (Array.isArray(saved[key])) config[key] = saved[key];
    config.overrides = { ...saved.overrides };
    config.confirmDelete = saved.confirmDelete !== false;
  } catch { /* first run */ }
  return config;
}
function saveConfig(config) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(config, null, 2));
}

ipcMain.handle('config', () => loadConfig());

ipcMain.handle('has-ffmpeg', () => new Promise((resolve) => {
  execFile('ffmpeg', ['-version'], { windowsHide: true }, (error) => resolve(!error));
}));

ipcMain.handle('scan', async (_e, section) => {
  const { files, missing } = await library.scan(loadConfig());
  saveCache();
  const counts = { vfx: 0, sfx: 0, lagu: 0, other: 0 };
  for (const file of files) {
    known.add(file.path);
    for (const name of file.sections) counts[name]++;
  }
  return { files: files.filter((f) => f.sections.includes(section)), counts, missing };
});

// Where an audio file is listed. Only changes the app, the file stays where it is.
ipcMain.handle('set-section', (_e, file, section) => {
  const config = loadConfig();
  if (known.has(file) && ['sfx', 'lagu'].includes(section)) {
    config.overrides[file] = section;
    saveConfig(config);
  }
  return config;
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
    try { return KEYS.includes(tab) && fs.statSync(p).isDirectory(); } catch { return false; }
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

ipcMain.handle('metadata', (_e, file) => (known.has(file) ? metadata(file) : null));

ipcMain.handle('duplicates', (e, files) => {
  const list = files.filter((f) => known.has(f.path));
  return findDuplicates(list, (done, total) => {
    if (!e.sender.isDestroyed() && (done % 10 === 0 || done === total)) e.sender.send('duplicates-progress', done, total);
  });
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
  if (library.kindOf(file) === 'audio') return cached(file, '.m4a', (out) => ffmpeg(['-i', file, '-vn', '-c:a', 'aac', out]));
  return cached(file, '.mp4', (out) => ffmpeg(['-i', file, '-vf', 'scale=640:-2', '-pix_fmt', 'yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', out]));
});

app.whenReady().then(() => {
  loadCache(path.join(app.getPath('userData'), 'metadata.json'));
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
app.on('will-quit', saveCache);
