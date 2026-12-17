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
// The page also has clickOn(sel), type(text), key('Enter'), waitFor(expr),
// settle() and overflows(): see openPage, shared with the main site's probe.
// The browser is the first of $BROWSER, Brave and Chrome that exists.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

// ── Shared with ~/projects/europe-at-war/tools/probe.mjs, from here to
// the end of openPage: change both alike (that repo's tests/probe.mjs compares them). ──
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSERS = [process.env.BROWSER, '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const PHONE = { width: 390, height: 844, mobile: true }, DESKTOP = { width: 1300, height: 850, mobile: false };
/** A call the browser has not answered in this long fails, so a hung browser cannot hang a run. */
const CALL_TIMEOUT = 60e3;
/**
 * A browser that has not opened its DevTools port in this long fails. The first
 * start on a fresh CI runner reads the browser's files from a cold disk: it took
 * up to 36 s there, and under 1 s once they had been read.
 */
const START_TIMEOUT = 90e3;
// Keys by name, with the codes a page's keydown handlers read; Enter types a return.
const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, Space: 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34, Home: 36, End: 35 };

// Every browser still open, killed however this process ends: 'exit' alone
// misses a signal, so a signal ends the process through it, unless the
// program has its own handler (which cleans up first, then exits). A
// browser runs in its own process group, killed whole: its helper processes
// outlive the main one otherwise.
const running = new Map();   // child → its profile folder
const kill = (child) => { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } };
process.on('exit', () => {
  for (const child of running.keys()) kill(child);
  for (const profile of running.values()) try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
});
for (const [signal, n] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) {
  process.on(signal, () => { if (process.listenerCount(signal) === 1) process.exit(128 + n); });
}

/** Opens a headless browser on a blank page; the page's close() ends it. */
export async function openPage({ phone = false } = {}) {
  if (typeof WebSocket !== 'function') throw new Error('probe.mjs needs Node 22 or newer (a built-in WebSocket)');
  const { width, height, mobile } = phone ? PHONE : DESKTOP;
  const exe = BROWSERS.find((b) => b && existsSync(b));
  if (!exe) throw new Error('no browser found: set $BROWSER to a Chromium-based browser');
  const profile = await mkdtemp(join(tmpdir(), 'waw-probe-'));
  // CI's Linux runners forbid Chrome's sandbox; their machines are thrown away after each run.
  const child = spawn(exe, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${width},${height}`, '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-first-run', '--disable-component-update', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'],
  { stdio: 'ignore', detached: true, env: { ...process.env, TMPDIR: profile } });
  running.set(child, profile);
  let ws;
  const close = async () => {
    ws?.close();
    kill(child);
    await sleep(300);
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    running.delete(child);
  };
  try {
    let port;
    for (const end = Date.now() + START_TIMEOUT; !port && Date.now() < end;) {
      await sleep(200);
      if (child.exitCode !== null) throw new Error(`${exe} exited (${child.exitCode})`);
      try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim(); } catch {}
    }
    if (!port) throw new Error(`the browser did not start in ${START_TIMEOUT / 1000} s`);
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('could not connect to the browser')); });
    let id = 0, closed = false;
    const pending = new Map(), errors = [], loading = new Set();
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data), p = msg.params;
      if (msg.id && pending.has(msg.id)) {
        const { r, j, method, timer } = pending.get(msg.id);
        pending.delete(msg.id); clearTimeout(timer);
        msg.error ? j(new Error(`${method}: ${msg.error.message}`)) : r(msg.result);
      }
      else if (msg.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description?.split('\n')[0] || p.exceptionDetails.text);
      else if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) errors.push(p.args.map((x) => x.value ?? x.description).join(' '));
      else if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url || ''}`.trim());
      else if (msg.method === 'Network.requestWillBeSent') loading.add(p.requestId);
      else if (msg.method === 'Network.loadingFinished' || msg.method === 'Network.loadingFailed') loading.delete(p.requestId);
      // A worker reports its own loads (its script among them) and errors: listen to it as to the
      // page. Each new target waits (setAutoAttach below) until that is set up, then runs.
      else if (msg.method === 'Target.attachedToTarget') {
        const s = p.sessionId, domains = p.targetInfo.type === 'worker' ? ['Runtime', 'Log', 'Network'] : [];
        Promise.all(domains.map((d) => send(`${d}.enable`, {}, s))).catch(() => {})
          .then(() => send('Runtime.runIfWaitingForDebugger', {}, s)).catch(() => {});
      }
    };
    ws.onclose = () => {
      closed = true;
      for (const { j, timer } of pending.values()) { clearTimeout(timer); j(new Error('the browser went away')); }
      pending.clear();
    };
    const send = (method, params = {}, sessionId = undefined) => new Promise((r, j) => {
      if (closed) { j(new Error('the browser went away')); return; }
      const n = ++id;
      const timer = setTimeout(() => { pending.delete(n); j(new Error(`${method} took over ${CALL_TIMEOUT / 1000} s`)); }, CALL_TIMEOUT);
      pending.set(n, { r, j, method, timer });
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
    await Promise.all(['Runtime', 'Log', 'Page', 'Network'].map((d) => send(`${d}.enable`)));
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // Coordinates are CSS pixels; a NaN would come back as CDP's bare "Invalid parameters".
    const at = (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`not a point on the page: (${x}, ${y})`); };
    const page = {
      /** The page's errors and warnings since it was opened; empty it with errors.length = 0. */
      errors, send, sleep, close,
      /** The browser's process id and profile folder, both gone once it is closed. */
      pid: child.pid, profile,
      /** How many requests are still loading. */
      loading: () => loading.size,
      /** Loads a URL and waits for `until` (an expression) to be true, or `settle` ms without one. */
      async go(url, { until = null, settle = 2500 } = {}) {
        await send('Page.navigate', { url });
        if (until) await page.waitFor(until);
        else await sleep(settle);
      },
      /** Waits until nothing has loaded for `quiet` ms, so that fetches a page starts after its first are done too. */
      async settle(quiet = 800, ms = 30e3) {
        for (let since = Date.now(), end = since + ms; Date.now() < end; await sleep(100)) {
          if (loading.size) since = Date.now();
          else if (Date.now() - since >= quiet) return;
        }
      },
      /** Waits until the expression is true; fails after `ms`. */
      async waitFor(expression, ms = 30e3) {
        for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await page.eval(`!!(${expression})`)) return;
        throw new Error(`still not true after ${ms / 1000} s: ${expression}`);
      },
      async eval(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async shot(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(file, Buffer.from(data, 'base64')); },
      /** Whether the page is wider than the window, so that it scrolls sideways. */
      async overflows() { return page.eval('document.documentElement.scrollWidth > innerWidth'); },
      /** The element's box in CSS pixels: { x, y, width, height }. */
      async rect(sel) {
        const r = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
        if (!r) throw new Error(`nothing on the page matches ${sel}`);
        return r;
      },
      async mouse(type, x, y, extra = {}) { at(x, y); await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra }); },
      async click(x, y) { await page.mouse('mouseMoved', x, y, { buttons: 0 }); await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); },
      /** Scrolls the element into view (unless it is in a scrolling list, which scrolls itself) and clicks its middle. */
      async clickOn(sel, settle = 150) {
        await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e && !e.closest('[role=listbox]')) e.scrollIntoView({ block: 'center' }); })()`);
        const r = await page.rect(sel);
        await page.click(r.x + r.width / 2, r.y + r.height / 2);
        await sleep(settle);
      },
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
      /** Types into the focused element, one character at a time, as a reader would. */
      async type(text, ms = 40) { for (const ch of text) { await send('Input.insertText', { text: ch }); await sleep(ms); } await sleep(150); },
      /** Presses and releases a key by name (Enter, Escape, Tab, ArrowDown, …, or a letter); `modifiers` as CDP's (1 Alt, 2 Ctrl, 4 Meta, 8 Shift). */
      async key(key, { modifiers = 0, settle = 120 } = {}) {
        const keyCode = KEYS[key] ?? key.toUpperCase().charCodeAt(0);
        const name = key === 'Space' ? ' ' : key;
        for (const type of ['keyDown', 'keyUp']) {
          await send('Input.dispatchKeyEvent', { type, key: name, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers,
            ...(type === 'keyDown' && key === 'Enter' ? { text: '\r' } : {}) });
        }
        await sleep(settle);
      },
    };
    return page;
  } catch (e) { await close(); throw e; }
}
// ── End of the shared part. ──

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
