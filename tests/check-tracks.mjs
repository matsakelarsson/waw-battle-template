// node --test tests/*.mjs: tools/check-tracks.mjs on small battles written here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTracks, readAllow } from '../tools/check-tracks.mjs';

// A night across a month's end: 30 November to 1 December. 1 km east is about 0.0176° at 59.4°N.
const base = () => ({
  start: '1700-11-30T22:00', end: '1700-12-01T02:00', view: { center: [28.17, 59.38], size_km: [4, 4] },
  units: [
    { id: 'a', side: 'x', type: 'infantry', track: [{ t: '1700-11-30T22:00', at: [28.17, 59.38], facing: 90, frontage_m: 100, depth_m: 10, state: 'formed' }, { t: '1700-12-01T02:00', at: [28.17, 59.38], facing: 90, state: 'formed' }] },
    { id: 'b', side: 'y', type: 'infantry', track: [{ t: '1700-11-30T22:00', at: [28.2, 59.38], facing: 270, frontage_m: 100, depth_m: 10, state: 'formed' }, { t: '1700-12-01T02:00', at: [28.2, 59.38], facing: 270, state: 'formed' }] },
  ],
  people: [{ id: 'p', side: 'x', track: [{ t: '1700-11-30T22:00', with: 'a' }], events: [{ t: '1700-12-01T01:00', kind: 'wounded', at: [28.17, 59.38] }] }],
});

test('an event after midnight at the turn of a month is placed with its person', () => {
  const { findings, errors } = checkTracks(base());
  assert.deepEqual(errors, []);
  assert.deepEqual(findings, []);
});

test('an event before its person is on the field is an error, not a finding', () => {
  const b = base(); b.people[0].events[0].t = '1700-11-30T21:00'; b.start = '1700-11-30T20:00';
  assert.equal(checkTracks(b).errors.length, 1);
});

test('enemies close and neither engaged are found, and keyed for the allow file', () => {
  const b = base(); b.units[1].track.forEach((p) => { p.at = [28.1712, 59.38]; });
  const { findings } = checkTracks(b);
  assert.deepEqual(findings.map((f) => f.key), ['close a × b']);
  b.units[1].track.forEach((p) => { p.state = 'engaged'; });
  assert.deepEqual(checkTracks(b).findings, []);
});

test('the river, from a wet test, and a move faster than a trot', () => {
  const b = base(); b.units[1].track[1].t = '1700-11-30T22:01'; b.units[1].track[1].at = [28.25, 59.38]; b.units[1].track.push({ t: '1700-12-01T02:00', at: [28.25, 59.38], facing: 270, state: 'formed' });
  const keys = checkTracks(b, { wet: ([lon]) => lon > 28.24 }).findings.map((f) => f.key);
  assert.ok(keys.includes('fast b 22:00'));
  assert.ok(keys.includes('formed b 22:00'));
  assert.ok(keys.includes('river b'));
});

test('the allow file: keys up to a #, blank lines skipped', () => {
  assert.deepEqual([...readAllow('close a × b  # the surrender\n\n# a comment\nriver b\n')], ['close a × b', 'river b']);
});

test('tools/research/tracks.mjs: p and n times land on the days either side, across a month', async () => {
  const { tracks } = await import('../tools/research/tracks.mjs');
  const T = tracks({ origin: [28, 59], kx: 57000, ky: 111000, day: '1700-12-01' });
  assert.equal(T.stamp(T.minutes('p23:30')), '1700-11-30T23:30');
  assert.equal(T.stamp(T.minutes('08:05')), '1700-12-01T08:05');
  assert.equal(T.stamp(T.minutes('n00:10')), '1700-12-02T00:10');
  assert.equal(T.stamp(T.minutes('n305:01')), '1700-12-04T05:01');
  assert.equal(T.stamp(T.minutes('p223:00')), '1700-11-29T23:00');
  assert.throws(() => T.minutes('2:00x'));
  for (const t of ['p223:00', 'p23:30', '08:05', 'n00:10', 'n305:01']) assert.equal(T.time(T.minutes(t)), t);
});

test('allies are friends; aircraft fly fast and over anything; ships keep to 700 m/min', async () => {
  const { readAllies } = await import('../tools/check-tracks.mjs');
  assert.deepEqual(readAllies('allies: x y  # one army\nclose a × b\n'), [['x', 'y']]);
  const b = base(); b.units[1].track.forEach((p) => { p.at = [28.1712, 59.38]; });
  assert.deepEqual(checkTracks(b, { allies: [['x', 'y']] }).findings, []);
  const fly = base(); fly.units[1].type = 'aircraft'; fly.units[1].track[0].state = 'moving'; fly.units[1].track[1].t = '1700-11-30T22:01';
  fly.units[1].track[1].at = [28.17, 59.38];
  fly.units[1].track.push({ t: '1700-12-01T02:00', at: [28.17, 59.38], facing: 0, state: 'moving' });
  assert.deepEqual(checkTracks(fly).findings, []);
  const sail = base(); sail.units[1].type = 'ship'; sail.units[1].track[0].state = 'moving'; sail.units[1].track[1].t = '1700-11-30T22:03';
  sail.units[1].track.push({ t: '1700-12-01T02:00', at: [28.2, 59.38], facing: 0, state: 'moving' });
  sail.units[1].track[1].at = [28.2 + 1500 / 56800, 59.38];
  sail.units[1].track.forEach((p) => { p.state = 'moving'; });
  assert.deepEqual(checkTracks(sail).findings.map((f) => f.kind), []);
  sail.units[1].track[1].at = [28.2 + 2500 / 56800, 59.38];
  assert.ok(checkTracks(sail).findings.some((f) => f.kind === 'fast'));
  // A warship of 1942 makes 30 knots and more (1,000 m a minute), not 40.
  const steam = structuredClone(sail);
  for (const u of steam.units) for (const p of u.track) p.t = p.t.replace('1700-11-30', '1942-06-04').replace('1700-12-01', '1942-06-05');
  Object.assign(steam, { start: '1942-06-04T22:00', end: '1942-06-05T02:00' });
  steam.people[0].events[0].t = '1942-06-05T01:00';
  steam.units[1].track[1].at = [28.2 + 3000 / 56800, 59.38];
  assert.ok(!checkTracks(steam).findings.some((f) => f.kind === 'fast'));
  steam.units[1].track[1].at = [28.2 + 3600 / 56800, 59.38];
  assert.ok(checkTracks(steam).findings.some((f) => f.kind === 'fast'));
});

test('a unit that goes over to the other side is checked as its new side from then on', () => {
  // b stands 57 m from a, formed: enemies too close, until b goes over to a's side at midnight.
  const b = base();
  b.units[1].track = [
    { t: '1700-11-30T22:00', at: [28.1720, 59.38], facing: 270, frontage_m: 100, depth_m: 10, state: 'formed' },
    { t: '1700-12-01T00:00', at: [28.1720, 59.38], facing: 270, state: 'formed', side: 'x' },
    { t: '1700-12-01T02:00', at: [28.1720, 59.38], facing: 270, state: 'formed' },
  ];
  const close = checkTracks(b).findings.find((f) => f.key === 'close a × b');
  assert.ok(close && /22:00/.test(close.text));
  b.units[1].track[0].side = 'x';
  assert.equal(checkTracks(b).findings.some((f) => f.key === 'close a × b'), false);
});

test('tools/research/tracks.mjs prints named: false for a unit drawn without its name', async () => {
  const { tracks } = await import('../tools/research/tracks.mjs');
  const T = tracks({ origin: [28, 59], kx: 57000, ky: 111000, day: '1700-12-01' });
  T.U('a', 'x', 'A', '', 'ship', null, null, null, [['08:00', [0, 0], 0, 10, 50, 'moving'], ['09:00', [1000, 0], 0, 10, 50, 'moving']]).named = false;
  T.U('b', 'x', 'B', 'B', 'ship', null, null, null, [['08:00', [0, 500], 0, 10, 50, 'moving']]);
  const log = console.log, err = process.stderr.write; let out = '';
  console.log = (s) => { out += s; }; process.stderr.write = () => true;
  try { T.print(); } finally { console.log = log; process.stderr.write = err; }
  const { units } = JSON.parse(out);
  assert.match(units, /id: a\n {4}side: x\n {4}name: "A"\n {4}short: ""\n {4}named: false\n/);
  assert.equal(units.match(/named: false/g).length, 1);
});

test('a ship keeping station on a slow tow must point along it; slower than that she drifts', () => {
  // Ship b moves 10 m a minute north for four hours (just under way for the check, not for the site).
  const tow = (facing, mPerMin) => {
    const b = base(); b.units[1].type = 'ship';
    b.units[1].track = [{ t: '1700-11-30T22:00', at: [28.2, 59.38], facing, state: 'moving' }, { t: '1700-12-01T02:00', at: [28.2, 59.38 + (240 * mPerMin) / 111320], facing, state: 'moving' }];
    return checkTracks(b).findings.filter((f) => f.kind === 'heading');
  };
  assert.deepEqual(tow(90, 10).map((f) => f.key), ['heading b 22:00']);
  assert.deepEqual(tow(0, 10), []);
  assert.deepEqual(tow(90, 5), []);
});
