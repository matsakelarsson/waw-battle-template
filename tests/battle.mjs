// node --test tests/*.mjs: no build, no browser. These run in every battle
// (tools/sync.mjs copies them), on its own battle.yaml: assert of it only
// what holds for any battle; anything about the sample battle uses a small
// battle written in the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import { AIR_RADIUS, SHIP_RADIUS, airTrack, bearing, clock, dayAfter, dayNumber, isTime, lerpAngle, minutes, parseClock, pathUntil, projection, shipTrack, sideAt, trackAt } from '../site/battle-time.js';
import { compileBattle, gazetteer, gradeMarks, mentions } from '../tools/compile.mjs';
import { dateText, momentAt, whenText } from '../site/panel.js';

test('battle time counts minutes from midnight of the first day, and past it', () => {
  assert.equal(minutes('1632-11-16T11:05', '1632-11-16'), 665);
  assert.equal(minutes('1632-11-17T01:00', '1632-11-16'), 1500);
  assert.equal(clock(665), '11:05');
  assert.equal(clock(1500), '01:00 +1');
  assert.equal(clock(665.9), '11:05');
  assert.equal(parseClock('11:05'), 665);
  assert.equal(parseClock('01:00+1'), 1500);
  assert.equal(parseClock('25:00'), null);
});

test('a battle of more than one day tells the date with the time', () => {
  assert.equal(dayAfter('1863-07-01', 2), '1863-07-03');
  assert.equal(dayAfter('1582-10-04', 1), '1582-10-15');
  assert.equal(dayAfter('-490-12-31', 1), '-489-01-01');
  assert.equal(dayAfter('-1-12-31', 1), '1-01-01');
  assert.equal(whenText({ day: '1863-07-01', end: 3 * 1440 - 240 }, 2 * 1440 + 925), '15:25, 3 July');
  assert.equal(whenText({ day: '1632-11-16', end: 1020 }, 665), '11:05');
});

test('dates before year 1 count as historians count them, Julian before 1582', () => {
  assert.equal(dayNumber('2000-01-01'), 2451545);
  assert.equal(dayNumber('-4713-01-01'), 0);                                   // Julian day 0
  assert.equal(dayNumber('1582-10-15') - dayNumber('1582-10-04'), 1);         // the Gregorian reform
  assert.equal(dayNumber('1-01-01') - dayNumber('-1-12-31'), 1);              // no year 0
  assert.equal(minutes('-490-09-13T01:00', '-490-09-12'), 1500);
  assert.ok(isTime('-490-09-12T06:00') && !isTime('0-01-01T00:00') && !isTime('-0-01-01T00:00') && !isTime('-490-13-01T00:00'));
  assert.ok(!isTime('1815-02-30T10:00') && !isTime('1582-10-10T10:00') && isTime('1600-02-29T10:00') && !isTime('1700-02-29T10:00') && isTime('1500-02-29T10:00') && isTime('-489-02-29T10:00'));   // -489 is 489 BCE, a Julian leap year
  assert.equal(dateText('-490-09-12'), '12 September 490 BCE');
  assert.equal(dateText('1815-06-18'), '18 June 1815');
});

test('the flat projection goes there and back', () => {
  const p = projection([12.14, 51.26]);
  const xy = p.toXY([12.17, 51.28]);
  assert.ok(Math.abs(xy[1] - 2210.8) < 1, `north ${xy[1]}`);
  assert.ok(Math.abs(xy[0] - 2090) < 5, `east ${xy[0]}`);
  const back = p.toLonLat(xy);
  assert.ok(Math.abs(back[0] - 12.17) < 1e-9 && Math.abs(back[1] - 51.28) < 1e-9);
});

test('a track is where its points say, in between, and stays at its end', () => {
  const pts = [{ m: 0, at: [0, 0], facing: 350 }, { m: 10, at: [100, 0], facing: 10 }];
  assert.equal(trackAt(pts, -1), null);
  const mid = trackAt(pts, 5);
  assert.deepEqual(mid.at, [50, 0]);
  assert.ok(Math.abs(mid.facing) < 1e-9 || Math.abs(mid.facing - 360) < 1e-9, 'turns the short way round through north');
  assert.equal(mid.moving, true);
  assert.deepEqual(trackAt(pts, 99).at, [100, 0]);
  assert.equal(trackAt(pts, 99).moving, false);
  assert.equal(lerpAngle(350, 10, 0.25), 355);
  // With no facing given, it faces the way it goes.
  assert.equal(trackAt([{ m: 0, at: [0, 0] }, { m: 1, at: [0, 10] }], 0).facing, 0);
  assert.equal(trackAt([{ m: 0, at: [0, 0] }, { m: 1, at: [10, 0] }], 0).facing, 90);
  assert.deepEqual(pathUntil(pts, 5), [[0, 0], [50, 0]]);
});

test('a ship sails the way she points, turns through a bend and gathers and loses way', () => {
  // From rest, 50 m a minute north for 20 minutes, a right angle, 20 minutes east, and lying still.
  const tr = shipTrack([{ m: 0, at: [0, 0], facing: 0 }, { m: 20, at: [0, 1000] }, { m: 40, at: [1000, 1000] }, { m: 60, at: [1000, 1000], facing: 90 }], 50);
  const at = (m) => trackAt(tr, m);
  // Gathering way over the first 4 minutes, then the faster (1/0.9) to be where the track says at 20.
  assert.deepEqual(at(10).at.map(Math.round), [0, 444]);
  for (let m = 1; m < 40; m += 0.5) {                                          // the heading is the course, all along
    const a = at(m).at, b = at(m + 0.25).at;
    assert.ok(Math.abs(((bearing(a, b) - at(m + 0.125).facing + 540) % 360) - 180) < 4, `at ${m}`);
  }
  const bend = [16, 18, 20, 22, 24].map((m) => at(m).facing);
  assert.ok(bend[0] < 1 && bend[4] > 89 && bend.every((f, i) => !i || f >= bend[i - 1]), bend.join());
  assert.ok(Math.hypot(...at(20).at.map((v, i) => v - [0, 1000][i])) > SHIP_RADIUS * 50 * 0.3);  // she cuts the corner
  const speed = (m) => Math.hypot(at(m + 0.5).at[0] - at(m).at[0], at(m + 0.5).at[1] - at(m).at[1]) * 2;
  assert.ok(speed(0) < 15 && speed(39.5) < 15 && speed(8) > 50, `${speed(0)} ${speed(39.5)} ${speed(8)}`);
  assert.deepEqual(at(50).at.map(Math.round), [1000, 1000]);
});

test('the template battle compiles with no errors', async () => {
  const b = YAML.parse(await readFile(new URL('../battle.yaml', import.meta.url), 'utf8'));
  const { battle, errors } = compileBattle(b);
  assert.deepEqual(errors, []);
  assert.ok(battle.units.length > 0 && battle.people.length > 0);
  assert.equal(momentAt(battle.moments, battle.start).title, battle.moments[0].title);
});

test('a bad battle gives errors that say where', () => {
  const base = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T10:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    moments: [{ t: '1700-01-01T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
  };
  assert.deepEqual(compileBattle(base).errors, []);
  const bad = structuredClone(base);
  bad.units = [{ id: 'u', side: 'c', type: 'tank', track: [{ t: '1700-01-01T09:30', at: [0, 0] }, { t: '1700-01-01T09:10', at: [0, 0] }, { t: '1700-01-01T11:00', at: [0, 0] }] }];
  bad.people = [{ id: 'p', name: 'P', side: 'a', track: [{ t: '1700-01-01T09:00', with: 'nobody' }] }];
  bad.colour = 1;
  const { errors } = compileBattle(bad);
  for (const want of ['battle.yaml: unknown key colour', 'side c is not one of the sides', 'type must be one of', 'out of time order', 'outside the battle', 'with nobody is not one of the units']) {
    assert.ok(errors.some((e) => e.includes(want)), `expected an error with "${want}" in ${JSON.stringify(errors)}`);
  }
});

test('a key where it does nothing, and two moments at one time, are errors', () => {
  const b = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T10:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    terrain: { ground: { areas: [{ kind: 'heath', name: 'Down', aliases: ['the down'], polygon: [[0, 0], [0.001, 0], [0, 0.001]] }] } },
    units: [{ id: 'u', side: 'a', type: 'infantry', label: false, track: [{ t: '1700-01-01T09:00', at: [0, 0], frontage: 100 }] }],
    moments: [{ t: '1700-01-01T09:00', title: 'One', body: ['x'] }, { t: '1700-01-01T09:00', title: 'Two', body: ['y'] }], sources: [{ title: 's' }],
  };
  const { errors } = compileBattle(b);
  for (const want of ['units[0] (u): unknown key label', 'track[0]: unknown key frontage', 'aliases need a label', 'moments "One" and "Two" are at the same time']) {
    assert.ok(errors.some((e) => e.includes(want)), `expected an error with "${want}" in ${JSON.stringify(errors)}`);
  }
});

test('a labelled ground area is named in the moments by its aliases too', () => {
  const b = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T10:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    terrain: { ground: { areas: [{ kind: 'sand', name: 'Long beach', label: 'Long beach', aliases: ['the strand'], polygon: [[0, 0], [0.001, 0], [0, 0.001]] }] } },
    moments: [{ t: '1700-01-01T09:00', title: 'T', body: ['They land on the strand.'] }], sources: [{ title: 's' }],
  };
  const { battle, errors } = compileBattle(b);
  assert.deepEqual(errors, []);
  assert.deepEqual(battle.moments[0].links[0].map(([from, to]) => 'They land on the strand.'.slice(from, to)), ['the strand']);
});

test('a track point without the frontage of the one before warns that it falls back to the default', () => {
  const b = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T10:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    units: [{ id: 'u', side: 'a', type: 'infantry', track: [{ t: '1700-01-01T09:00', at: [0, 0], frontage_m: 300, depth_m: 12 }, { t: '1700-01-01T09:30', at: [0, 0], depth_m: 12 }] }],
    moments: [{ t: '1700-01-01T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
  };
  const { errors, warnings } = compileBattle(b);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, ["units[0] (u) track[1]: no frontage_m, so it is drawn at the infantry's default, not the 300 m before"]);
});

test('the weather compiles: haze, sun, fires; bad values are errors', async () => {
  const base = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T12:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    moments: [{ t: '1700-01-01T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
    weather: {
      haze: [{ t: '1700-01-01T11:00', amount: 0.2 }, { t: '1700-01-01T09:00', amount: 0.6 }],
      fires: [{ name: 'Mill', at: [0.001, 0], radius_m: 50, from: '1700-01-01T10:00' }],
    },
  };
  const { battle, errors } = compileBattle(base);
  assert.deepEqual(errors, []);
  assert.deepEqual(battle.weather.haze.map((h) => h.m), [540, 660]);
  assert.equal(battle.weather.fires[0].from, 600);
  const { airWords } = await import('../site/sky.js');
  assert.equal(airWords(battle, 540), 'thick haze');   // 09:00 at the equator: the sun stands 40° up
  const bad = structuredClone(base);
  bad.weather.haze[0].amount = 3; bad.weather.rain = true; bad.weather.light = {}; bad.utc_offset = '1h';
  bad.weather.sun = [{ t: '1700-01-01T09:00', amount: -1 }];
  const e = compileBattle(bad).errors;
  assert.ok(e.some((x) => x.includes('haze[0]: amount from 0')) && e.some((x) => x.includes('unknown key rain')) && e.some((x) => x.includes('hidden by cloud'))
    && e.some((x) => x.includes('light now follows the sun')) && e.some((x) => x.includes('utc_offset: "1h"')), JSON.stringify(e));
  assert.equal(compileBattle({ ...base, utc_offset: '-02:30' }).battle.utc_offset, -2.5);
});

test('the sun rises and sets where and when it did', async () => {
  const { sunAt, sunGlow } = await import('../site/sky.js');
  // Waterloo, 18 June 1815, local mean time: sunrise 3:46 in the north-east, sunset 20:16 in the north-west.
  const at = [4.4325, 50.6815], rise = sunAt('1815-06-18', at, 3 * 60 + 46), set = sunAt('1815-06-18', at, 20 * 60 + 16);
  assert.ok(Math.abs(rise.alt + 0.83) < 0.3 && Math.abs(rise.az - 50) < 2, JSON.stringify(rise));
  assert.ok(Math.abs(set.alt + 0.83) < 0.3 && Math.abs(set.az - 310) < 2, JSON.stringify(set));
  assert.ok(sunAt('1815-06-18', at, 12 * 60).alt > 60);
  const battle = { day: '1815-06-18', view: { center: at }, weather: {} };
  assert.ok(sunGlow(battle, 20 * 60 + 10).amount > 0.5 && !sunGlow(battle, 20 * 60 + 10).rising);
  assert.equal(sunGlow(battle, 12 * 60).amount, 0);
  battle.weather.sun = [{ m: 0, amount: 0 }];
  assert.equal(sunGlow(battle, 20 * 60 + 10).amount, 0);
  // Marathon, 490 BCE, Julian: five centuries of the Julian year's drift put the autumn equinox on 29 September.
  const noon = (day) => Math.max(...Array.from({ length: 240 }, (_, i) => sunAt(day, [23.98, 38.12], 600 + i).alt));
  assert.ok(Math.abs(noon('-490-09-29') - (90 - 38.12)) < 0.25 && noon('-490-09-25') - (90 - 38.12) > 1.2);
  // Lützen, 16 November 1632, by a clock an hour ahead of Greenwich: sunrise about 7:32, not 7:21.
  const lu = [12.15, 51.25], up = (m, utc) => Math.abs(sunAt('1632-11-16', lu, m, utc).alt + 0.83) < 0.3;
  assert.ok(up(7 * 60 + 21) && up(7 * 60 + 32, 1) && !up(7 * 60 + 21, 1));
});

test('the light follows the sun: night, a long dawn, full day only once the sun is well up', async () => {
  const { lightAt, sunAt } = await import('../site/sky.js');
  const battle = { day: '1815-06-18', view: { center: [4.4325, 50.6815] }, utc_offset: null, weather: {} };
  const a = (hh, mm = 0) => lightAt(battle, hh * 60 + mm)?.a ?? 0;
  assert.ok(a(1) > 0.5);                            // night, the sun 15° below
  assert.ok(a(3, 50) > 0.4 && a(4, 30) > 0.3);      // sunrise at 3:46, and still a dawn light 45 minutes on
  assert.ok(a(5) > 0 && a(5) < a(4, 30));           // fading as the sun climbs
  assert.equal(a(6), 0); assert.equal(a(12), 0);    // full day once it stands 15° up
  assert.ok(a(19, 30) > 0 && a(20, 30) > 0.4 && a(22, 30) > 0.5);   // evening, dusk, night
  assert.equal(lightAt({ ...battle, weather: null }, 60), null);
  // Dawn lasts as long as the sun takes to climb: sunrise to full day at Waterloo's latitude
  // is longer in June than in March, longer still in December, and quickest at the equator.
  const dawn = (day, center) => {   // minutes from sunrise until the light is full day
    const b = { ...battle, day, view: { center } };
    let m = 0; while (m < 720 && sunAt(day, center, m).alt < -0.83) m++;
    const rise = m; while (m < 720 && lightAt(b, m)) m++;
    assert.ok(rise < m && m < 720, `${day} ${center}: no sunrise and full day before noon`);
    return m - rise;
  };
  const w = [4.4325, 50.6815], march = dawn('1815-03-20', w), june = dawn('1815-06-18', w), dec = dawn('1815-12-21', w);
  assert.ok(dawn('1815-03-20', [0, 0]) < march && march < june && june < dec, JSON.stringify({ march, june, dec }));
  // Narva at midwinter: the sun never stands 15° up, and the light turns from morning to evening without a step.
  const narva = { ...battle, day: '1700-12-21', view: { center: [28.2, 59.4] } };
  for (let m = 9 * 60; m < 15 * 60; m++) {
    const x = lightAt(narva, m), y = lightAt(narva, m + 1);
    assert.ok(x && Math.abs(x.a - y.a) < 0.01 && x.c.split(',').every((v, i) => Math.abs(parseInt(v.replace(/\D/g, '')) - parseInt(y.c.split(',')[i].replace(/\D/g, ''))) <= 2), `${m}: ${x?.c} ${y?.c}`);
  }
});

test('a unit is drawn from its first point until it is gone from the field', async () => {
  const { placeUnits } = await import('../site/units.js');
  const track = [
    { m: 60, at: [0, 0], state: 'formed', frontage: 100, depth: 10 },
    { m: 120, at: [1, 0], state: 'moving', frontage: 100, depth: 10 },
    { m: 180, at: [2, 0], state: 'gone', frontage: 100, depth: 10 },
  ];
  const cam = { scale: 1, toScreen: ([x, y]) => [x, y] };
  const shown = (m) => placeUnits([{ id: 'u', type: 'infantry', track }], m, cam).length;
  assert.deepEqual([30, 60, 150, 179, 180, 240].map(shown), [0, 1, 1, 1, 0, 0]);
});

test('someone riding with a unit stays with it, then rides to their next place in time', async () => {
  const { personAt } = await import('../site/people.js');
  const units = new Map([
    ['a', { id: 'a', track: [{ m: 0, at: [0, 0] }] }],
    ['b', { id: 'b', track: [{ m: 0, at: [2000, 0] }] }],
  ]);
  const p = { track: [{ m: 0, with: 'a' }, { m: 100, with: 'b' }] };
  assert.deepEqual(personAt(p, 50, units).at, [0, 0]);   // still with a, not halfway
  assert.deepEqual(personAt(p, 90, units).at, [0, 0]);   // 2 km at 200 m a minute: sets off at 90
  assert.deepEqual(personAt(p, 95, units).at, [1000, 0]);
  assert.deepEqual(personAt(p, 100, units).at, [2000, 0]);
});

test('aboard an aircraft or a ship someone stays aboard until it brings them near their next place', async () => {
  const { personAt } = await import('../site/people.js');
  // A plane flies 100 km back to its carrier, which steams 10 km meanwhile, and lands at 100.
  const units = new Map([
    ['plane', { id: 'plane', type: 'aircraft', track: [{ m: 0, at: [-100000, 0] }, { m: 100, at: [10000, 0] }] }],
    ['ship', { id: 'ship', type: 'carrier', track: [{ m: 0, at: [0, 0] }, { m: 100, at: [10000, 0] }] }],
  ]);
  const p = { track: [{ m: 0, with: 'plane' }, { m: 100, with: 'ship' }] };
  assert.deepEqual(personAt(p, 50, units).at, [-45000, 0]);   // with the plane, not crawling toward the ship
  assert.deepEqual(personAt(p, 100, units).at, [10000, 0]);
});

test('places are found in a moment by name, part of a name, a leading "the" and aliases', () => {
  const features = [
    { kind: 'earthwork', name: 'Redoubt No. 1 (Canrobert\'s Hill)', lines: [[[0, 0], [10, 10]]], aliases: ['No. 1'] },
    { kind: 'earthwork', name: 'Redoubt No. 10', lines: [[[50, 0], [60, 10]]] },
    { kind: 'hill', name: 'The Causeway Heights', at: [100, 100] },
    { kind: 'block', settlement: 'Kadikoi', polygons: [[[200, 200], [220, 200], [220, 220]]] },
    { kind: 'block', settlement: 'Kadikoi', polygons: [[[230, 200], [240, 210], [235, 230]]] },
  ];
  const places = gazetteer(features, { areas: [{ kind: 'marsh', label: 'Wet ground', polygons: [[[0, 0], [1, 1], [0, 1]]] }] });
  assert.deepEqual(places.map((p) => p.name), ['Redoubt No. 1 (Canrobert\'s Hill)', 'Redoubt No. 10', 'The Causeway Heights', 'Kadikoi', 'Wet ground']);
  assert.deepEqual(places[3].box, [200, 200, 240, 230]);
  const text = "Canrobert's Hill falls; No. 1 and No. 10 are lost, the Causeway Heights held, Kadikoikoi is no place, Kadikoi is.";
  const said = (t) => mentions(t, places).map(([a, z, i]) => [t.slice(a, z), places[i].name]);
  assert.deepEqual(said(text), [
    ["Canrobert's Hill", "Redoubt No. 1 (Canrobert's Hill)"], ['No. 1', "Redoubt No. 1 (Canrobert's Hill)"],
    ['the Causeway Heights', 'The Causeway Heights'], ['Kadikoi', 'Kadikoi'],
  ]);
  assert.deepEqual(said('Redoubt No. 10 and No. 1.'), [['Redoubt No. 10', 'Redoubt No. 10'], ['No. 1', "Redoubt No. 1 (Canrobert's Hill)"]]);
});

test('a road is marked where it climbs, pointing uphill, by how steep it is', () => {
  // 1 km due east: flat for 300 m, then up at 7 %, then down at 15 %.
  const height = ([x]) => (x < 300 ? 0 : x < 600 ? (x - 300) * 0.07 : 21 - (x - 600) * 0.15);
  const marks = gradeMarks([[0, 0], [500, 0], [1000, 0]], height);
  assert.ok(marks.length >= 3);
  for (const [x, , ux, , level] of marks) {
    assert.ok(x > 240, `no mark on the flat (at ${x})`);
    if (x > 360 && x < 540) assert.deepEqual([ux, level], [1, 1]);     // up to the east, one chevron
    if (x > 660 && x < 900) assert.deepEqual([ux, level], [-1, 3]);    // up to the west, three
  }
  assert.ok(marks.every((m, i) => !i || m[0] - marks[i - 1][0] >= 140), 'spaced out');
});

test('a unit named: false has no name beside it, at any zoom', async () => {
  const { drawUnitLabels } = await import('../site/units.js');
  const written = [];
  const ctx = { measureText: (t) => ({ width: t.length * 6 }), strokeText() {}, fillText: (t) => written.push(t) };
  const unit = (id, named) => ({ u: { id, name: `${id} name`, short: id, named }, s: { state: 'formed' }, x: id === 'a' ? 100 : 300, y: 100, w: 10, d: 10 });
  for (const scale of [0.1, 0.5, 2]) drawUnitLabels(ctx, [unit('a'), unit('b', false)], { scale, w: 1000 }, { body: 'x', halo: '#fff', ink: '#000' });
  assert.deepEqual(written, ['a', 'a', 'a name']);
  const src = YAML.parse(await readFile(new URL('../battle.yaml', import.meta.url), 'utf8'));
  const { battle } = await compileBattle(src);
  assert.deepEqual(battle.units.map((u) => u.named !== false), src.units.map((u) => u.named !== false), 'named unless named: false');
});

test('a unit can go over to another side at a point of its track', async () => {
  const b = YAML.parse(await readFile(new URL('../battle.yaml', import.meta.url), 'utf8'));
  const u = b.units[0], other = b.sides.find((s) => s.id !== u.side).id;
  u.track[u.track.length - 1].side = other;
  const { battle, errors } = compileBattle(b);
  assert.deepEqual(errors, []);
  const c = battle.units[0], at = c.track.at(-1).m;
  assert.deepEqual(c.turns, [{ m: at, side: other }]);
  assert.equal(sideAt(c, at - 1), u.side);
  assert.equal(sideAt(c, at), other);
  u.track[0].side = 'nobody';
  assert.ok(compileBattle(b).errors.some((e) => /side nobody is not one of the sides/.test(e)));
});

test('a battle across the 180° meridian writes longitudes on past it, and they lie where they should', () => {
  const b = {
    id: 'x', name: 'X', start: '1942-06-04T09:00', end: '1942-06-04T10:00', view: { center: [-179.5, 30], size_km: [200, 200] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    units: [{ id: 'u', side: 'a', type: 'carrier', track: [{ t: '1942-06-04T09:00', at: [-180.5, 30] }, { t: '1942-06-04T10:00', at: [-179.5, 30] }] }],
    moments: [{ t: '1942-06-04T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
  };
  const { battle, errors } = compileBattle(b);
  assert.deepEqual(errors, []);
  const x = battle.units[0].track[0].at[0];
  assert.ok(Math.abs(x + 96400) < 200, `179.5° E lies 96 km west of 179.5° W at 30° N, not ${x}`);
  b.units[0].track[0].at = [-361, 30];
  assert.ok(compileBattle(b).errors.some((e) => /expected \[lon, lat\]/.test(e)));
});

test('carriers and submarines are ships; runways and islands are features', async () => {
  const { UNIT_TYPES, TERRAIN_KINDS } = await import('../site/lists.js');
  assert.equal(UNIT_TYPES.carrier.kind, 'ship');
  assert.equal(UNIT_TYPES.submarine.kind, 'ship');
  assert.deepEqual(TERRAIN_KINDS.runway, ['line']);
  assert.deepEqual(TERRAIN_KINDS.island, ['label']);
});

test('a ship out of action but afloat is disabled, and compiles', async () => {
  const { UNIT_STATES } = await import('../site/lists.js');
  assert.ok(UNIT_STATES.includes('disabled'));
});

test('the open sea may reach far past the view without a warning; any other far point warns', () => {
  const sea = (ring) => ({ kind: 'water', name: 'Sea', source: 's', polygons: [ring] });
  const b = {
    id: 'x', name: 'X', start: '1942-06-04T09:00', end: '1942-06-04T10:00', view: { center: [-177, 30], size_km: [200, 200] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    terrain: { features: [sea([[-190, 20], [-165, 20], [-165, 40], [-190, 40], [-190, 20]])] },
    moments: [{ t: '1942-06-04T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
  };
  const far = (r) => r.warnings.filter((w) => /well outside/.test(w));
  assert.deepEqual(far(compileBattle(b)), []);
  b.terrain.features[0] = sea([[-176, 30], [-170, 30], [-170, 31], [-176, 30]]);
  assert.equal(far(compileBattle(b)).length, 1, 'a lake that does not surround the view, far off');
});

test('an aircraft is flown: nose the way it goes, no tighter than its circle, and back over its points', () => {
  // Out east 20 km, straight back west (a reversal), then down onto a deck that stays put.
  const tr = airTrack([
    { m: 0, at: [0, 0], facing: 0 }, { m: 6, at: [20000, 0], facing: 0 }, { m: 12, at: [0, 0], facing: 0 }, { m: 20, at: [0, 0], facing: 45 },
  ]);
  const ang = (a, b) => Math.abs(((((b - a) % 360) + 540) % 360) - 180);
  let worstOff = 0;
  for (let m = 0.25; m < 11.5; m += 0.25) {
    const s = trackAt(tr, m), s2 = trackAt(tr, m + 0.25), d = Math.hypot(s2.at[0] - s.at[0], s2.at[1] - s.at[1]);
    if (d > 10) worstOff = Math.max(worstOff, ang(bearing(s.at, s2.at), s.facing));
    const v = d / 0.25, rate = ang(s.facing, s2.facing) / 0.25;
    assert.ok(rate <= 1.05 * Math.max(90, (v / AIR_RADIUS) * 180 / Math.PI) + 1, `turns ${rate}°/min at ${m}`);
  }
  assert.ok(worstOff < 30, `points ${worstOff}° off the way it goes`);
  assert.ok(Math.hypot(...trackAt(tr, 6).at.map((x, i) => x - [20000, 0][i])) < 1200);   // over its turning point
  assert.deepEqual(trackAt(tr, 15).at, [0, 0]);   // down where the track says
  assert.equal(trackAt(tr, 20).facing, 45);
});
