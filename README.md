# RakAset

<img src="assets/icon.png" width="96" align="right">

A small desktop asset browser for video editors. Point it at your VFX, sound effect and music folders,
find what you need, preview it, and drag it straight into Premiere Pro or After Effects.
It also makes cleaning out old, unused assets quick.

*"Rak aset" is Indonesian for "asset shelf".*

![RakAset screenshot](docs/screenshot.png)

## Features

- **Three libraries:** VFX (video and images), Sound effects, and Music, each with as many folders as you like.
  The same folder can be added to more than one library; each shows only its own file types.
- **Works on your folders as they are.** Nothing is imported, copied, renamed or moved.
- **Sort** by date modified, date added, name or size, and **search** file and folder names (sub-folders included).
- **Preview** audio, video and images. Formats the player can't show (such as ProRes) are converted to a
  temporary preview copy with FFmpeg.
- **Drag and drop** one or many files into your editor. The original files are used.
- **Add folders by dropping them** from File Explorer onto the window.
- **Safe delete:** files go to the Recycle Bin. A confirmation pop-up has a "Don't ask me again" checkbox,
  and "Ask before deleting" in the sidebar turns it back on.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.12 or newer, LTS recommended (only to build or run from source)
- [FFmpeg](https://www.gyan.dev/ffmpeg/builds/) on your `PATH` for video thumbnails and converted previews.
  The app works without it, minus those two things.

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

1. Pick **VFX**, **Sound effects** or **Music** in the sidebar, then click **Add folder** or drop folders
   from File Explorer onto the window.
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
