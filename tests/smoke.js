// End-to-end smoke test: `npm test` (needs FFmpeg on PATH to generate sample files).
const { app, dialog, shell } = require('electron');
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

const data = path.join(tmp, 'data');
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ vfx: [assets], sfx: [assets], lagu: [] }));
process.env.RAKASET_DATA = data;

// No real dialogs, drags or Recycle Bin during tests.
let dragged = [];
dialog.showMessageBox = async () => ({ response: 1 });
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

      await click('click #1.wav');
      await js("document.getElementById('trash').click()");
      check('delete removes the file and its row', await until("!document.querySelector('#list .row')")
        && !fs.existsSync(path.join(assets, 'whoosh', 'click #1.wav')));
    } catch (error) {
      check(error.message, false);
    }
    // Electron can still hold files in its data folder; leftovers in %TEMP% are harmless.
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
    app.exit(failed ? 1 : 0);
  });
});

require('../src/main.js');
