# RakAset

<img src="assets/icon.png" width="96" align="right">

A small desktop asset browser for video editors. Point it at your VFX, sound effect and music folders,
find what you need, preview it, and drag it straight into Premiere Pro or After Effects.
It also makes cleaning out old, unused assets quick.

*"Rak aset" is Indonesian for "asset shelf".*

![RakAset screenshot](docs/screenshot.png)

## Features

- **Master folder:** point the app at one folder that holds everything and it sorts itself. Video and images go
  to VFX. Audio goes to Sound effects or Music based on folder names (`SFX`, `Effects`, `Music`, `BGM`, ...),
  otherwise by length (60 seconds or more counts as music). Wrong guess? Use **Move to ...** under the preview.
  Nothing is moved on disk.
- **Separate folders** also work: add folders to VFX, Sound effects or Music only.
- **Unsupported section:** media that Premiere Pro / After Effects on Windows usually can't import (HEIC, AVIF,
  WebP, SVG, MKV, WebM, FLV, OGG, Opus, FLAC, and AV1/VP9 video) is kept apart, with what to convert it to.
  This is a conservative list; newer Adobe versions, extra codecs or plugins may open some of them.
  Edit the table in `src/library.js` to change it.
- **Works on your folders as they are.** Nothing is imported, copied, renamed or moved.
- **Sort** by date modified, date added, name or size, and **search** file and folder names (sub-folders included).
- **Preview** audio, video and images. Formats the player can't show (such as ProRes) are converted to a
  temporary preview copy with FFmpeg.
- **Drag and drop** one or many files into your editor. The original files are used.
- **Add folders by dropping them** from File Explorer onto the window.
- **Metadata:** the preview panel shows title, artist, length, picture size, codecs and bitrate.
- **Find duplicates** in the current library, to catch things you downloaded twice:
  *identical files* (same content, whatever the name) and *probably the same* (same name or title/artist tags
  and the same length). **Select identical copies** keeps the oldest of each identical group.
- **Safe delete:** files go to the Recycle Bin. A confirmation pop-up has a "Don't ask me again" checkbox,
  and "Ask before deleting" in the sidebar turns it back on.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.12 or newer, LTS recommended (only to build or run from source)
- [FFmpeg](https://www.gyan.dev/ffmpeg/builds/) on your `PATH` for video thumbnails, converted previews,
  metadata and finding *probably the same* files. Without it only identical files are detected.

## Installation

```bash
git clone https://github.com/koutasatouu/rakaset.git
cd rakaset
```

Or use **Code > Download ZIP** on GitHub and extract it.

### Option 1: Build the app (recommended)

Double-click **`build.bat`**. It downloads Electron (about 140 MB the first time), builds `dist\RakAset\RakAset.exe`,
and adds Start Menu and Desktop shortcuts. Keep the folder where it is, because the shortcuts point into it.

### Option 2: Run from source

Double-click `run_from_source.bat`, or:

```bash
npm install
npm start
```

## Usage

1. Click **Master folder**, or drop a folder from File Explorer onto the window. Dropping on the right half
   adds a master folder, on the left half adds it to the open section only.
2. Sort with the buttons above the list, or type in the search box.
3. Click a file to preview it.
4. Select files and drag them into Premiere Pro or After Effects.

| Shortcut | Action |
|---|---|
| `Ctrl` / `Shift` + click | Select several files |
| `Ctrl` + `A` | Select all shown files |
| `Up` / `Down` | Move and preview |
| `Delete` | Move selected files to the Recycle Bin |
| `Ctrl` + `F` | Search |
| `F5` | Re-read the folders |
| `Esc` | Clear the selection |

## Good to know

- Deleting a file that a Premiere or After Effects project still uses leaves it **offline** in that project.
- If RakAset runs as administrator, Windows blocks folders dropped from a normal Explorer window.
- Drag and drop fails if your editor runs **as administrator** and RakAset does not.
- "Date added" is when the file was created in its current location, so files copied in one batch share a date.
  "Date modified" is usually the more useful one.
- The app isn't code-signed, so Windows or your antivirus may warn about it. You can read the source and build it yourself.

## Data and privacy

RakAset works offline and sends nothing anywhere. Your folder list, thumbnails and preview copies are stored in:

```
%APPDATA%\RakAset
```

Delete the `cache` folder there at any time to free space.

## Running tests

With FFmpeg on your `PATH`:

```bash
npm test
```

## Contributing

Issues and pull requests are welcome.

## License

MIT, see [LICENSE](LICENSE).

Icons are Font Awesome 4.7 by Dave Gandy, under the SIL Open Font License 1.1
(see [assets/FONT-LICENSE.txt](assets/FONT-LICENSE.txt)).
[Electron](https://www.electronjs.org) and FFmpeg are separate projects with their own licenses; FFmpeg is not included.
