// Reads media metadata with ffprobe and groups files that look like double downloads.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SAME_LENGTH = 1; // seconds

function ffprobe(file) {
  const entries = 'format=duration,bit_rate:format_tags=title,artist,album:stream=codec_type,codec_name,width,height,sample_rate'
    + ':stream_tags=title,artist,album:stream_disposition=attached_pic';
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', entries, '-of', 'json', file],
      { windowsHide: true, timeout: 30000 }, (error, stdout) => {
        if (error) return resolve(null);
        try { resolve(parse(JSON.parse(stdout))); } catch { resolve(null); }
      });
  });
}

function parse({ format = {}, streams = [] }) {
  const tags = {};
  for (const source of [...streams, format]) {
    for (const [key, value] of Object.entries(source.tags || {})) tags[key.toLowerCase()] = value;
  }
  // Cover art in an MP3 shows up as a video stream; it is not the picture size of the file.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  return {
    duration: Number(format.duration) || null,
    bitrate: Number(format.bit_rate) || null,
    title: tags.title || '',
    artist: tags.artist || '',
    album: tags.album || '',
    width: video?.width || null,
    height: video?.height || null,
    videoCodec: video?.codec_name || '',
    audioCodec: audio?.codec_name || '',
    sampleRate: Number(audio?.sample_rate) || null
  };
}

const cache = new Map();
let cacheFile = null;
let dirty = false;

// Keeps what was read between launches, so large libraries only need probing once.
function loadCache(file) {
  cacheFile = file;
  try {
    for (const [key, value] of JSON.parse(fs.readFileSync(file, 'utf8'))) cache.set(key, value);
  } catch { /* first run */ }
}
function saveCache() {
  if (!cacheFile || !dirty) return;
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify([...cache]));
    dirty = false;
  } catch { /* only a speed-up, safe to skip */ }
}

async function metadata(file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const key = `${file}|${stat.mtimeMs}|${stat.size}`;
  if (!cache.has(key)) {
    const found = await ffprobe(file);
    if (!found) return null; // not remembered, so it is retried once FFmpeg is installed
    cache.set(key, found);
    dirty = true;
  }
  return cache.get(key);
}

const words = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "y2mate.com - Boom_480p (1).mp4" and "Boom.mp4" both become "boom".
function cleanName(name) {
  let text = name.slice(0, name.length - path.extname(name).length);
  text = text.replace(/^(y2mate\.com\s*-|utomp3\.com\s*-|ytdown(\.com)?_youtube_|snaptik_)\s*/i, '');
  let before;
  do {
    before = text;
    text = text
      .replace(/\s*\(\d{1,2}\)$/, '')
      .replace(/[\s_-]+copy(\s*\(\d+\))?$/i, '')
      .replace(/\s*\((\d{3,4}p)[^)]*\)$/i, '')
      .replace(/[\s_-]+v?\d{3,4}p(fhr)?$/i, '')
      .replace(/\.(mp3|mp4|wav|m4a)$/i, '');
  } while (text !== before);
  return words(text);
}

function hashOf(file) {
  return new Promise((resolve) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', () => resolve(null));
  });
}

async function inParallel(items, limit, work) {
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

const bucket = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);

// files: [{ path, name, size, kind }]. Returns [{ type: 'identical' | 'likely', paths: [...] }].
async function findDuplicates(files, onProgress = () => {}) {
  // 1. Same bytes. Only files that share a size need to be read.
  const sizes = new Map();
  for (const file of files) if (file.size) bucket(sizes, file.size, file);
  const sameSize = [...sizes.values()].filter((group) => group.length > 1).flat();
  const hashes = new Map();
  await inParallel(sameSize, 4, async (file) => {
    const hash = await hashOf(file.path);
    if (hash) hashes.set(file.path, hash);
  });

  // 2. Same name or title and artist, confirmed by length (or picture size for images).
  const info = new Map();
  let done = 0;
  await inParallel(files, 6, async (file) => {
    info.set(file.path, await metadata(file.path));
    onProgress(++done, files.length);
  });

  const parent = new Map(files.map((f) => [f.path, f.path]));
  const root = (p) => (parent.get(p) === p ? p : root(parent.get(p)));
  const join = (a, b) => parent.set(root(a), root(b));

  const identical = new Map();
  for (const [file, hash] of hashes) bucket(identical, hash, file);
  for (const group of identical.values()) for (const other of group.slice(1)) join(group[0], other);

  const alike = new Map();
  for (const file of files) {
    const meta = info.get(file.path);
    if (!meta) continue;
    const name = cleanName(file.name);
    if (name) bucket(alike, `${file.kind}|name|${name}`, file.path);
    const title = words(meta.title);
    if (title.length > 3) bucket(alike, `${file.kind}|tags|${title}|${words(meta.artist)}`, file.path);
  }
  const matches = (a, b) => {
    const x = info.get(a);
    const y = info.get(b);
    if (x.duration && y.duration) return Math.abs(x.duration - y.duration) <= SAME_LENGTH;
    return !x.duration && !y.duration && Boolean(x.width) && x.width === y.width && x.height === y.height;
  };
  for (const group of alike.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) if (matches(group[i], group[j])) join(group[i], group[j]);
    }
  }

  const groups = new Map();
  for (const file of files) bucket(groups, root(file.path), file.path);
  return [...groups.values()]
    .filter((paths) => paths.length > 1)
    .map((paths) => ({
      type: hashes.has(paths[0]) && paths.every((p) => hashes.get(p) === hashes.get(paths[0])) ? 'identical' : 'likely',
      paths
    }))
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'identical' ? -1 : 1));
}

module.exports = { findDuplicates, metadata, cleanName, loadCache, saveCache };
