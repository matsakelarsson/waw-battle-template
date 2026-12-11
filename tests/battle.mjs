// node --test tests/*.mjs: no build, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import { clock, lerpAngle, minutes, parseClock, pathUntil, projection, trackAt } from '../site/battle-time.js';
import { compileBattle, gazetteer, gradeMarks, mentions } from '../tools/compile.mjs';
import { momentAt } from '../site/panel.js';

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
  for (const want of ['unknown top-level key colour', 'side c is not one of the sides', 'type must be one of', 'out of time order', 'outside the battle', 'with nobody is not one of the units']) {
    assert.ok(errors.some((e) => e.includes(want)), `expected an error with "${want}" in ${JSON.stringify(errors)}`);
  }
});

test('the weather compiles: light, haze, fires; bad values are errors', async () => {
  const base = {
    id: 'x', name: 'X', start: '1700-01-01T09:00', end: '1700-01-01T12:00', view: { center: [0, 0], size_km: [2, 2] },
    sides: [{ id: 'a', name: 'A', ink: 'blue' }, { id: 'b', name: 'B', ink: 'red' }],
    moments: [{ t: '1700-01-01T09:00', title: 'T', body: ['x'] }], sources: [{ title: 's' }],
    weather: {
      light: { first: '1700-01-01T08:00', last: '1700-01-01T16:00' },
      haze: [{ t: '1700-01-01T11:00', amount: 0.2 }, { t: '1700-01-01T09:00', amount: 0.6 }],
      fires: [{ name: 'Mill', at: [0.001, 0], radius_m: 50, from: '1700-01-01T10:00' }],
    },
  };
  const { battle, errors } = compileBattle(base);
  assert.deepEqual(errors, []);
  assert.deepEqual(battle.weather.light, { first: 480, last: 960 });
  assert.deepEqual(battle.weather.haze.map((h) => h.m), [540, 660]);
  assert.equal(battle.weather.fires[0].from, 600);
  const { lightAt, airWords } = await import('../site/sky.js');
  {
    assert.equal(lightAt(battle.weather.light, 720), null);
    assert.ok(lightAt(battle.weather.light, 1000).a > 0.4);
    assert.equal(airWords(battle.weather, 540), 'thick haze');
  }
  const bad = structuredClone(base);
  bad.weather.haze[0].amount = 3; bad.weather.rain = true;
  const e = compileBattle(bad).errors;
  assert.ok(e.some((x) => x.includes('amount from 0')) && e.some((x) => x.includes('unknown key rain')), JSON.stringify(e));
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
