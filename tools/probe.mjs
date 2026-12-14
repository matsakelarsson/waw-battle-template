// Drives the built site (dist/) in a headless browser over the Chrome DevTools
// Protocol, with real input events: for checking a change before pushing.
//
// As a command, screenshots, each at a deep link:
//
//   node tools/probe.mjs [--phone] [--dark] [--at lon,lat,km | --on unit[,km]] '#/t/10:00' out.png ['#/t/11:10' out2.png …]
//
// --phone is 390×844 with touch, --dark the dark theme, --at frames a place
// km wide, --on frames a unit where it is drawn at each shot's time (5 km
// wide unless given). Each shot is framed anew. It serves dist/ itself, prints the page's errors, exits 1 on any,
// and closes the browser and server whatever happens.
//
// As a library, for a scripted check (drag the dial, follow someone, time frames):
//
//   import { withSite } from './tools/probe.mjs';
//   await withSite({ phone: false }, async (page, url) => {
//     await page.go(url('#/t/10:00', { theme: 'dark' }));
//     const r = await page.rect('#map');                    // { x, y, width, height }
//     await page.drag(r.x + 400, r.y + 300, r.x + 200, r.y + 400);
//     console.log(await page.eval('battleDebug.frames()')); // pages opened by url() have ?debug
//   });
//
// The browser is the first of $BROWSER, Brave and Chrome that exists.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSERS = [process.env.BROWSER, '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const PHONE = { width: 390, height: 844, mobile: true }, DESKTOP = { width: 1300, height: 850, mobile: false };

// Every browser still open, killed however this process ends: 'exit' alone
// misses a signal (a timeout's SIGTERM), so signals end the process through it.
// A browser runs in its own process group, killed whole: its helper processes
// outlive the main one otherwise.
const running = new Map();   // child → its profile folder
const kill = (child) => { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } };
process.on('exit', () => {
  for (const child of running.keys()) kill(child);
  for (const profile of running.values()) try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
});
for (const [signal, n] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) process.on(signal, () => process.exit(128 + n));

/** Opens a headless browser on a blank page; the page's close() ends it. */
export async function openPage({ phone = false } = {}) {
  const { width, height, mobile } = phone ? PHONE : DESKTOP;
  const exe = BROWSERS.find((b) => b && existsSync(b));
  if (!exe) throw new Error('no browser found: set $BROWSER to a Chromium-based browser');
  const profile = await mkdtemp(join(tmpdir(), 'waw-probe-'));
  const child = spawn(exe, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${width},${height}`, '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-first-run', '--disable-component-update', 'about:blank'], { stdio: 'ignore', detached: true, env: { ...process.env, TMPDIR: profile } });
  running.set(child, profile);
  const close = async () => { kill(child); await sleep(300); await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); running.delete(child); };
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) { await sleep(200); try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim(); } catch {} }
    if (!port) throw new Error('the browser did not start');
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map(), errors = [];
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data), p = msg.params;
      if (msg.id && pending.has(msg.id)) { const { r, j, method } = pending.get(msg.id); pending.delete(msg.id); msg.error ? j(new Error(`${method}: ${msg.error.message}`)) : r(msg.result); }
      else if (msg.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description?.split('\n')[0] || p.exceptionDetails.text);
      else if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) errors.push(p.args.map((x) => x.value ?? x.description).join(' '));
      else if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url || ''}`);
    };
    const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; pending.set(n, { r, j, method }); ws.send(JSON.stringify({ id: n, method, params })); });
    await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // Coordinates are CSS pixels; a NaN would come back as CDP's bare "Invalid parameters".
    const at = (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`not a point on the page: (${x}, ${y})`); };
    const page = {
      errors, send, sleep, close,
      /** Loads a URL and waits for the map to settle. */
      async go(url, settle = 2500) { await send('Page.navigate', { url }); await sleep(settle); },
      async eval(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async shot(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(file, Buffer.from(data, 'base64')); },
      /** The element's box in CSS pixels: { x, y, width, height }. */
      async rect(sel) { return page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`); },
      async mouse(type, x, y, extra = {}) { at(x, y); await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra }); },
      async click(x, y) { await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); },
      async drag(x0, y0, x1, y1, steps = 12, ms = 16) {
        await page.mouse('mousePressed', x0, y0);
        for (let i = 1; i <= steps; i++) { await page.mouse('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await sleep(ms); }
        await page.mouse('mouseReleased', x1, y1);
      },
      /**
       * Fingers on a touch screen (--phone): `type` is touchStart, touchMove or
       * touchEnd, and `points` are [x, y, id], the id telling fingers apart. A
       * touchStart or touchMove lists every finger down; a touchEnd lists only
       * the fingers that lift.
       */
      async touch(type, points) { for (const [x, y] of points) at(x, y); await send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) }); },
      /** Two fingers round (x, y), from `from` px apart to `to` apart, side by side; `lift` false keeps both down. */
      async pinch(x, y, from, to, { steps = 10, ms = 16, lift = true } = {}) {
        const pair = (d) => [[x - d / 2, y, 0], [x + d / 2, y, 1]];
        await page.touch('touchStart', pair(from));
        for (let i = 1; i <= steps; i++) { await page.touch('touchMove', pair(from + ((to - from) * i) / steps)); await sleep(ms); }
        if (lift) await page.touch('touchEnd', pair(to));
      },
      /** A wheel or two-finger trackpad turn; deltaY < 0 zooms in on the map. */
      async wheel(x, y, deltaX, deltaY, modifiers = 0) { at(x, y); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY, modifiers }); },
      async key(key, code = key, keyCode = 0) {
        for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
      },
    };
    return page;
  } catch (e) { await close(); throw e; }
}

/**
 * Serves dist/, opens a page and runs fn(page, url), closing both afterwards
 * whatever happens. url(hash, { theme }) is the address of a deep link, with
 * ?debug so the page offers window.battleDebug.
 */
export async function withSite(options, fn) {
  const server = await serve(0);
  const base = `http://localhost:${server.address().port}/`;
  const url = (hash = '', { theme = 'light' } = {}) => `${base}?debug&theme=${theme}${hash}`;
  let page;
  try {
    page = await openPage(options);
    return await fn(page, url);
  } finally {
    await page?.close();
    server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), flag = (f) => { const i = args.indexOf(f); return i >= 0 && args.splice(i, 1).length > 0; };
  const phone = flag('--phone'), dark = flag('--dark');
  // --at lon,lat,km: three numbers, the last above 0.
  const atIndex = args.indexOf('--at'), at = atIndex >= 0 ? args.splice(atIndex, 2)[1] : null;
  const parts = at?.split(',') ?? [], place = parts.map((p) => (p.trim() === '' ? NaN : Number(p)));
  // --on unit[,km]: a unit's id, and a width above 0.
  const onIndex = args.indexOf('--on'), on = onIndex >= 0 ? args.splice(onIndex, 2)[1] ?? '' : null;
  const [onId, onKm = '5'] = on?.split(',') ?? [], km = Number(onKm);
  const badPlace = (atIndex >= 0 && (place.length !== 3 || !place.every(Number.isFinite) || place[2] <= 0)) || (onIndex >= 0 && (!onId || !(km > 0))) || (atIndex >= 0 && onIndex >= 0);
  // Every flag comes once, before the shots: a second --at would be taken for a shot and written as a file.
  if (!args.length || args.length % 2 || badPlace || args.some((x) => x.startsWith('--'))) {
    console.error("usage: node tools/probe.mjs [--phone] [--dark] [--at lon,lat,km | --on unit[,km]] '#/t/10:00' out.png ['#/t/11:10' out2.png …]");
    process.exit(2);
  }
  const errors = await withSite({ phone }, async (page, url) => {
    for (let k = 0; k < args.length; k += 2) {
      await page.go(url(args[k], { theme: dark ? 'dark' : 'light' }));
      if (at) { await page.eval(`battleDebug.go(${place.join(',')})`); await sleep(1500); }
      if (on) {
        if (!(await page.eval(`battleDebug.on(${JSON.stringify(onId)}, ${km})`))) { page.errors.push(`--on: no unit ${onId} in this battle`); break; }
        await sleep(1500);
      }
      await page.shot(resolve(args[k + 1]));
      console.log(`${args[k]} → ${args[k + 1]}`);
    }
    return page.errors;
  });
  for (const e of errors) console.error(`page error: ${e}`);
  process.exit(errors.length ? 1 : 0);
}
