// node --test tests/*.mjs: the map's camera under drag, pinch and wheel, with
// the pointer events a browser sends played into it by hand (no browser).
// What each test holds to: the place under a finger stays under it.
import test from 'node:test';
import assert from 'node:assert/strict';

// The little of the browser the camera touches. Frames run only when a test says.
const frames = new Map();
let frameId = 0;
globalThis.requestAnimationFrame = (f) => { frames.set(++frameId, f); return frameId; };
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
globalThis.matchMedia = () => ({ matches: false });
globalThis.window = { devicePixelRatio: 1 };
const runFrames = () => { while (frames.size) { const [id, f] = frames.entries().next().value; frames.delete(id); f(performance.now() + 10000); } };
const { Camera } = await import('../site/map.js');

/** A camera over an 800 × 600 map, and fingers and a wheel to move it with. */
function setup() {
  frames.clear();
  const on = {};
  const cam = new Camera({ addEventListener: (type, f) => { on[type] = f; }, setPointerCapture() {} }, () => {});
  Object.assign(cam, { w: 800, h: 600, cx: 0, cy: 0, scale: 0.5 });
  let unlocked = 0, time = 0;
  cam.onUnlock = () => { unlocked++; };
  const fire = (type, e) => on[type]({ type, preventDefault() {}, timeStamp: time, ...e });
  const down = (id, [x, y]) => fire('pointerdown', { pointerId: id, offsetX: x, offsetY: y });
  const move = (id, [x, y]) => fire('pointermove', { pointerId: id, offsetX: x, offsetY: y });
  const up = (id, [x, y]) => fire('pointerup', { pointerId: id, offsetX: x, offsetY: y });
  const wheel = (dx, dy, { ctrl = false, gap = 16 } = {}) => { time += gap; fire('wheel', { deltaX: dx, deltaY: dy, deltaMode: 0, ctrlKey: ctrl, offsetX: 400, offsetY: 300 }); };
  return { cam, down, move, up, wheel, unlocked: () => unlocked };
}
const near = (got, want, what) => assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.01, `${what}: ${got} should be ${want}`);
const steps = (from, to, n = 5) => Array.from({ length: n }, (_, i) => [from[0] + ((to[0] - from[0]) * (i + 1)) / n, from[1] + ((to[1] - from[1]) * (i + 1)) / n]);

test('a drag keeps the place under the finger under it', () => {
  const { cam, down, move, up } = setup();
  const held = cam.toWorld([100, 100]);
  down(1, [100, 100]);
  for (const p of steps([100, 100], [250, 40])) move(1, p);
  near(cam.toScreen(held), [250, 40], 'the place grabbed');
  up(1, [250, 40]);
});

test('a pinch holds the place under its midpoint, and the finger left after it moves the map with it', () => {
  const { cam, down, move, up } = setup();
  const s0 = cam.scale, held = cam.toWorld([400, 300]);
  down(1, [300, 300]); down(2, [500, 300]);
  for (const [a, b] of steps([300, 300], [250, 340]).map((p, i) => [p, steps([500, 300], [650, 340])[i]])) { move(1, a); move(2, b); }
  assert.ok(Math.abs(cam.scale / s0 - 2) < 1e-9, `zoomed ×${cam.scale / s0}, the fingers spread ×2`);
  near(cam.toScreen(held), [450, 340], 'the place under the midpoint');
  up(2, [650, 340]);
  const under = cam.toWorld([250, 340]);
  for (const p of steps([250, 340], [260, 340])) move(1, p);
  near(cam.toScreen(under), [260, 340], 'the place under the finger left');
});

test('a wheel event zooms by at most about ×1.6, however big', () => {
  const { cam, wheel } = setup();
  const s0 = cam.scale;
  wheel(0, -2000);
  assert.ok(Math.abs(cam.scale / s0 - Math.exp(0.5)) < 1e-9);
});

test('a slow swipe zooms, its small moves saved up until they show which way it goes', () => {
  const { cam, wheel } = setup();
  const s0 = cam.scale;
  for (let i = 0; i < 20; i++) wheel(0, -1, { gap: 8 });
  assert.ok(Math.abs(cam.scale / s0 - Math.exp(0.0022 * 20)) < 1e-9, `zoomed ×${cam.scale / s0}`);
});

test('a swipe keeps to panning or zooming until it pauses, and a trackpad pinch always zooms', () => {
  const { cam, wheel } = setup();
  const s0 = cam.scale, cx0 = cam.cx;
  for (const [dx, dy] of [[20, 2], [20, 15], [15, 25], [20, 30]]) wheel(dx, dy);
  assert.equal(cam.scale, s0, 'a sideways swipe that wanders does not zoom');
  assert.ok(Math.abs((cam.cx - cx0) * cam.scale - 75) < 1e-9, 'it pans by the sideways moves');
  for (let i = 0; i < 5; i++) wheel(0, -10, { ctrl: true });
  assert.ok(Math.abs(cam.scale / s0 - Math.exp(0.5)) < 1e-9, 'a pinch right after it zooms');
  const s1 = cam.scale;
  for (const [dx, dy] of [[1, -20], [30, -2], [40, -5]]) wheel(dx, dy, { gap: 300 });
  assert.ok(cam.scale > s1, 'after a pause, a swipe up and down zooms again');
});

test('a drag, pinch or wheel while the map glides to someone lets go of them', () => {
  for (const hand of ['drag', 'pinch', 'wheel']) {
    const { cam, down, move, wheel, unlocked } = setup();
    cam.follow(() => [1000, 500], 0.3);
    assert.ok(cam.toward && !cam.lock, 'gliding');
    if (hand === 'drag') { down(1, [100, 100]); move(1, [120, 100]); }
    if (hand === 'pinch') { down(1, [300, 300]); down(2, [500, 300]); }
    if (hand === 'wheel') wheel(0, -100);
    assert.equal(unlocked(), 1, `${hand}: lets go`);
    assert.ok(!cam.toward && !cam.lock, `${hand}: following no one`);
    assert.equal(frames.size, 0, `${hand}: the glide stopped`);
  }
});

test('once someone is followed a wheel zooms round them and keeps them; a drag lets go', () => {
  const { cam, down, move, wheel, unlocked } = setup();
  cam.follow(() => [1000, 500], 0.3);
  runFrames();
  assert.ok(cam.lock && !cam.toward, 'followed');
  wheel(0, -100);
  assert.equal(unlocked(), 0);
  assert.deepEqual([cam.cx, cam.cy], [1000, 500], 'still on them');
  down(1, [100, 100]); move(1, [120, 100]);
  assert.equal(unlocked(), 1);
});

test('a tap is a tap, and a pinch never ends in one', () => {
  const { cam, down, move, up } = setup();
  const taps = [];
  cam.onTap = (at) => taps.push(at);
  down(1, [100, 100]); move(1, [101, 101]); up(1, [101, 101]);
  down(1, [300, 300]); down(2, [500, 300]); move(2, [520, 300]); up(2, [520, 300]); up(1, [300, 300]);
  assert.deepEqual(taps, [[101, 101]]);
});

test('the scale bar has a round length for a map of hundreds of kilometres', async () => {
  const { scaleBar } = await import('../site/map.js');
  assert.deepEqual(scaleBar({ scale: 0.1 }), { px: 100, label: '1 km' });
  const far = scaleBar({ scale: 0.0012 });   // 600 km across a phone's 720 px
  assert.equal(far.label, '100 km');
  assert.ok(far.px > 60 && far.px < 170);
});
