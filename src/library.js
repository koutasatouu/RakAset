// Finds media files and decides which section each one belongs to.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { pathToFileURL } = require('url');
const { metadata } = require('./duplicates');

// What Premiere Pro / After Effects on Windows normally import.
const SUPPORTED = {
  audio: ['mp3', 'wav', 'm4a', 'aac', 'aif', 'aiff', 'wma', 'ac3'],
  video: ['mp4', 'mov', 'avi', 'mpeg', 'mpg', 'm4v', 'wmv', 'mxf', 'mts', 'm2t', 'm2ts', '3gp'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff', 'tga', 'psd', 'ai', 'eps']
};

// Media that usually needs converting first. A conservative list: newer Adobe versions,
// extra Windows codecs or third-party plugins may open some of these.
const CONVERT = {
  heic: ['image', 'HEIC needs the Windows HEIF extension. Convert to JPG or PNG'],
  heif: ['image', 'HEIF needs the Windows HEIF extension. Convert to JPG or PNG'],
  avif: ['image', 'AVIF: convert to PNG or JPG'],
  webp: ['image', 'WebP: convert to PNG or JPG'],
  svg: ['image', 'SVG: export as PNG or AI'],
  mkv: ['video', 'MKV: remux or convert to MP4'],
  webm: ['video', 'WebM: convert to MP4'],
  flv: ['video', 'FLV: convert to MP4'],
  ogv: ['video', 'OGV: convert to MP4'],
  rmvb: ['video', 'RMVB: convert to MP4'],
  ogg: ['audio', 'OGG: convert to WAV or MP3'],
  opus: ['audio', 'Opus: convert to WAV or MP3'],
  flac: ['audio', 'FLAC: convert to WAV'],
  ape: ['audio', 'APE: convert to WAV']
};
// Video codecs that are a problem even inside an MP4 or MOV.
const BAD_CODECS = { av1: 'AV1 video: convert to H.264 or H.265', vp9: 'VP9 video: convert to H.264 or H.265' };
const CHECK_CODEC = ['mp4', 'mov', 'm4v'];

const MUSIC_WORDS = ['music', 'musik', 'lagu', 'song', 'songs', 'bgm', 'ost', 'soundtrack', 'soundtracks'];
const SFX_WORDS = ['sfx', 'fx', 'effect', 'effects', 'efek', 'meme', 'memes', 'foley'];
const MUSIC_SECONDS = 60;

const extOf = (file) => path.extname(file).slice(1).toLowerCase();
const kindOf = (file) => {
  const ext = extOf(file);
  return Object.keys(SUPPORTED).find((kind) => SUPPORTED[kind].includes(ext)) || CONVERT[ext]?.[0];
};

// Folder names decide first (nearest wins), then the length of the sound.
async function guessAudio(file, root) {
  const inside = path.relative(path.dirname(root), path.dirname(file.path)).split(path.sep).reverse();
  for (const folder of inside) {
    const words = folder.toLowerCase().split(/[^a-z]+/);
    if (words.some((w) => MUSIC_WORDS.includes(w))) return 'lagu';
    if (words.some((w) => SFX_WORDS.includes(w))) return 'sfx';
  }
  const length = (await metadata(file.path))?.duration;
  if (length) return length >= MUSIC_SECONDS ? 'lagu' : 'sfx';
  return file.size > 2 * 1048576 && extOf(file.path) !== 'wav' ? 'lagu' : 'sfx'; // no FFmpeg
}

async function walk(dir, visit) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, visit);
    else if (entry.isFile() && kindOf(full)) await visit(full);
  }
}

// config: { master, vfx, sfx, lagu: [folders], overrides: { file: 'sfx' | 'lagu' } }
// Returns { files: [... with sections: [] and reason], missing: [folders] }.
async function scan(config) {
  const found = new Map();
  const missing = [];
  for (const source of ['vfx', 'sfx', 'lagu', 'master']) {
    for (const root of config[source]) {
      if (!fs.existsSync(root)) { missing.push(root); continue; }
      await walk(root, async (full) => {
        let file = found.get(full);
        if (!file) {
          let stat;
          try { stat = await fsp.stat(full); } catch { return; }
          file = {
            path: full,
            name: path.basename(full),
            folder: path.join(path.basename(root), path.relative(root, path.dirname(full))),
            kind: kindOf(full),
            size: stat.size,
            modified: stat.mtimeMs,
            added: stat.birthtimeMs,
            url: pathToFileURL(full).href,
            sources: new Set(),
            root
          };
          found.set(full, file);
        }
        file.sources.add(source);
        if (source === 'master') file.masterRoot = root;
      });
    }
  }

  const files = [...found.values()];
  let next = 0;
  const sort = async (file) => {
    const ext = extOf(file.path);
    file.reason = CONVERT[ext]?.[1] || '';
    if (!file.reason && CHECK_CODEC.includes(ext)) file.reason = BAD_CODECS[(await metadata(file.path))?.videoCodec] || '';
    const sections = new Set();
    if (file.reason) {
      sections.add('other');
    } else if (file.kind === 'audio') {
      const chosen = config.overrides[file.path];
      if (chosen) sections.add(chosen);
      else {
        for (const source of ['sfx', 'lagu']) if (file.sources.has(source)) sections.add(source);
        if (!sections.size && file.sources.has('master')) sections.add(await guessAudio(file, file.masterRoot));
      }
    } else if (file.sources.has('vfx') || file.sources.has('master')) {
      sections.add('vfx');
    }
    file.sections = [...sections];
    delete file.sources;
    delete file.masterRoot;
    delete file.root;
  };
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < files.length) await sort(files[next++]);
  }));

  return { files: files.filter((f) => f.sections.length), missing: [...new Set(missing)] };
}

module.exports = { scan, kindOf };
