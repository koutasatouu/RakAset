// End-to-end smoke test: `npm test` (needs FFmpeg on PATH to generate sample files).
const { app, shell } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rakaset-test-'));
const assets = path.join(tmp, 'assets');
fs.mkdirSync(path.join(assets, 'whoosh'), { recursive: true });

const make = (name, ...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, path.join(assets, name)]);
make('old boom.mp3', '-f', 'lavfi', '-i', 'sine=d=2');
make(path.join('whoosh', 'click #1.wav'), '-f', 'lavfi', '-i', 'sine=f=300:d=1');
make('fire.mp4', '-f', 'lavfi', '-i', 'testsrc=d=3:s=320x180', '-pix_fmt', 'yuv420p', '-c:v', 'libx264');
make('smoke prores.mov', '-f', 'lavfi', '-i', 'testsrc2=d=3:s=320x180', '-c:v', 'prores_ks');
make('sticker.png', '-f', 'lavfi', '-i', 'testsrc=s=200x200', '-frames:v', '1');
fs.utimesSync(path.join(assets, 'old boom.mp3'), new Date('2020-01-01'), new Date('2020-01-01'));

// Music library for the duplicate finder: a copy, a re-download, and a namesake with another length.
const music = path.join(tmp, 'music');
fs.mkdirSync(music);
const tune = (name, seconds, ...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=500:d=${seconds}`, ...args, path.join(music, name)]);
tune('anthem.mp3', 4, '-metadata', 'title=Test Anthem', '-b:a', '128k');
fs.copyFileSync(path.join(music, 'anthem.mp3'), path.join(music, 'anthem copy.mp3'));
tune('rain.mp3', 3, '-b:a', '128k');
tune('y2mate.com - rain (1).mp3', 3, '-b:a', '64k');
tune('wind.mp3', 2);
tune('wind (1).mp3', 8);

// Master folder: everything in one place, to be sorted by the app.
const master = path.join(tmp, 'everything');
fs.mkdirSync(path.join(master, 'Sound Effects'), { recursive: true });
fs.mkdirSync(path.join(master, 'loose'));
const put = (name, ...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, path.join(master, name)]);
put(path.join('Sound Effects', 'hit.mp3'), '-f', 'lavfi', '-i', 'sine=d=2');
put(path.join('loose', 'long tune.mp3'), '-f', 'lavfi', '-i', 'sine=d=70');
put(path.join('loose', 'blip.mp3'), '-f', 'lavfi', '-i', 'sine=d=1');
put(path.join('loose', 'clip.mp4'), '-f', 'lavfi', '-i', 'testsrc=d=1:s=160x90', '-pix_fmt', 'yuv420p', '-c:v', 'libx264');
put(path.join('loose', 'new codec.mp4'), '-f', 'lavfi', '-i', 'testsrc=d=1:s=160x90', '-pix_fmt', 'yuv420p', '-c:v', 'libsvtav1');
fs.writeFileSync(path.join(master, 'loose', 'photo.heic'), 'not a real picture');
fs.writeFileSync(path.join(master, 'loose', 'notes.txt'), 'ignored');

const data = path.join(tmp, 'data');
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ vfx: [assets], sfx: [assets], lagu: [music] }));
process.env.RAKASET_DATA = data;

// A folder and a file to drop onto the window, like from Explorer.
const extra = path.join(tmp, 'dropped folder');
fs.mkdirSync(extra);
fs.copyFileSync(path.join(assets, 'old boom.mp3'), path.join(extra, 'dropped.mp3'));

// No real drags or Recycle Bin during tests.
let dragged = [];
shell.trashItem = async (file) => fs.rmSync(file);

let failed = 0;
const check = (label, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.on('web-contents-created', (_e, wc) => {
  wc.startDrag = (item) => { dragged = item.files; };
  wc.once('did-finish-load', async () => {
    const js = (code) => wc.executeJavaScript(code);
    const until = async (code, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await js(code)) return true;
      return false;
    };
    const names = async () => (await js("[...document.querySelectorAll('#list .name')].map((n) => n.textContent)")).join('|');
    const click = (name, keys = '{}') => js(`[...document.querySelectorAll('#list .row')].find((r) => r.file.name === ${JSON.stringify(name)})
      .dispatchEvent(new MouseEvent('click', { bubbles: true, ...${keys} }))`);
    try {
      await until("document.querySelectorAll('#list .row').length === 3");
      check('VFX tab lists videos and images only', (await names()).split('|').length === 3);
      check('thumbnails are generated', await until("document.querySelectorAll('#list .pic img').length === 3"));

      await click('smoke prores.mov');
      check('ProRes gets a converted preview', await until("document.querySelector('#preview video')?.videoWidth === 640"));
      await click('fire.mp4', '{ ctrlKey: true }');
      await js("document.querySelector('#list .row.sel').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))");
      await wait(300);
      check('dragging sends every selected file', dragged.length === 2);

      await js("document.querySelector('[data-tab=sfx]').click()");
      await until("document.querySelectorAll('#list .row').length === 2");
      await js("document.getElementById('direction').click()");
      check('oldest first sorting', (await names()) === 'old boom.mp3|click #1.wav');
      await js("const q = document.getElementById('search'); q.value = 'whoosh click'; q.oninput()");
      check('search matches folder and name', (await names()) === 'click #1.wav');

      const exists = (...p) => fs.existsSync(path.join(...p));
      const open = () => js("document.getElementById('confirm').open");
      const press = (id) => js(`document.getElementById('${id}').click()`);

      await click('click #1.wav');
      await press('trash');
      check('delete asks first', await open());
      await press('dontask');
      await press('confirm-cancel');
      await wait(300);
      check('cancel keeps the file and keeps asking', exists(assets, 'whoosh', 'click #1.wav')
        && await js("document.getElementById('asktoggle').checked"));

      await press('trash');
      await press('dontask');
      await press('confirm-ok');
      check('confirmed delete removes the file and its row', await until("!document.querySelector('#list .row')")
        && !exists(assets, 'whoosh', 'click #1.wav'));
      check("\"don't ask again\" is remembered", JSON.parse(fs.readFileSync(path.join(data, 'config.json'))).confirmDelete === false);

      await js("const s = document.getElementById('search'); s.value = ''; s.oninput()");
      await click('old boom.mp3');
      await press('trash');
      check('next delete goes straight to the Recycle Bin', !(await open())
        && await until("!document.querySelector('#list .row')") && !exists(assets, 'old boom.mp3'));

      await js("document.querySelector('[data-tab=lagu]').click()");
      await until("document.querySelectorAll('#list .row').length === 6");
      await press('finddups');
      check('duplicate search finds two groups', await until("document.querySelectorAll('#list .group').length === 2"));
      check('identical and probable copies are told apart', await js(
        "document.querySelectorAll('.group.identical').length === 1 && document.querySelectorAll('.group.likely').length === 1"));
      check('same name with another length is not a duplicate', !(await names()).includes('wind'));
      await click('anthem.mp3');
      check('preview shows metadata', await until("document.getElementById('meta').textContent.includes('Test Anthem')"));
      await press('dupselect');
      check('one extra identical copy gets selected', await js("document.querySelectorAll('#list .row.sel').length === 1"));
      await press('trash');
      await press('confirm-ok');
      check('the resolved group disappears', await until("document.querySelectorAll('#list .group').length === 1"));
      await press('dupback');
      check('back to all files', await js("document.querySelectorAll('#list .row').length === 5"));
      await js("document.querySelector('[data-tab=sfx]').click()");
      await until("document.querySelector('[data-tab=sfx].on') && !document.querySelector('#list .row')");

      // A real OS-style drop, so the dropped items carry their paths.
      wc.debugger.attach();
      const drop = async (item, x = 500) => {
        for (const type of ['dragEnter', 'dragOver', 'drop']) {
          await wc.debugger.sendCommand('Input.dispatchDragEvent',
            { type, x, y: 400, data: { items: [], files: [item], dragOperationsMask: 1 } });
        }
        await wait(800);
      };
      await js("document.dispatchEvent(new MouseEvent('mousedown'))");
      await drop(path.join(extra, 'dropped.mp3'));
      check('dropping a file adds nothing', await js("document.querySelectorAll('.folder').length === 1"));
      await drop(extra);
      check('dropping a folder adds it', await until("document.querySelectorAll('.folder').length === 2")
        && await until("document.querySelector('#list .name')?.textContent === 'dropped.mp3'"));
      fs.writeFileSync(path.join(os.tmpdir(), 'rakaset-ui.png'), (await wc.capturePage()).toPNG());
      await press('asktoggle');
      await click('dropped.mp3');
      await press('trash');
      await wait(300);
      check('asking can be turned back on', await open());
      fs.writeFileSync(path.join(os.tmpdir(), 'rakaset-dialog.png'), (await wc.capturePage()).toPNG());
      await press('confirm-cancel');

      // Master folder, dropped on the right half of the window.
      await js("document.querySelector('[data-tab=sfx]').click()");
      await wait(800);
      await js("document.dispatchEvent(new MouseEvent('mousedown'))");
      await drop(master, 1000);
      const section = async (name) => {
        await js(`document.querySelector('[data-tab=${name}]').click()`);
        await wait(1500);
        return names();
      };
      await until("document.querySelector('.folder.master')");
      const sfx = await section('sfx');
      check('master: sound effects by folder name and length', sfx.includes('hit.mp3') && sfx.includes('blip.mp3') && !sfx.includes('long tune'));
      const tunes = await section('lagu');
      check('master: long audio goes to music', tunes.includes('long tune.mp3') && !tunes.includes('blip'));
      const vfx = await section('vfx');
      check('master: video goes to VFX, AV1 and HEIC do not', vfx.includes('clip.mp4') && !vfx.includes('new codec') && !vfx.includes('heic'));
      const other = await section('other');
      check('unsupported section lists AV1 and HEIC only', other.split('|').sort().join('|') === 'new codec.mp4|photo.heic');
      check('the reason is shown', await js("document.querySelector('#list .sub').textContent.includes('convert') || document.querySelector('#list').textContent.includes('Convert')"));
      fs.writeFileSync(path.join(os.tmpdir(), 'rakaset-other.png'), (await wc.capturePage()).toPNG());

      await section('sfx');
      await click('blip.mp3');
      await press('move');
      await wait(1500);
      check('a wrong guess can be moved', (await section('lagu')).includes('blip.mp3'));
      check('master files are not moved on disk', exists(master, 'loose', 'blip.mp3'));
      fs.writeFileSync(path.join(os.tmpdir(), 'rakaset-master.png'), (await wc.capturePage()).toPNG());
    } catch (error) {
      check(error.message, false);
    }
    // Electron can still hold files in its data folder; leftovers in %TEMP% are harmless.
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
    app.exit(failed ? 1 : 0);
  });
});

require('../src/main.js');
