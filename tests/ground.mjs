// node --test tests/*.mjs: whether a point lies inside an area's rings, as the
// trees of a wood and a tap on the map ask it. What each test holds to: the
// answer of the plain even-odd rule, edge by edge over every ring.
import test from 'node:test';
import assert from 'node:assert/strict';

const { insidePolygons, polygonsBox } = await import('../site/ground.js');

/** The plain rule: a ray to the right crosses the rings' edges an odd number of times. */
function plain([x, y], polygons) {
  let c = false;
  for (const ring of polygons) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a], [xb, yb] = ring[b];
    if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) c = !c;
  }
  return c;
}

let seed = 3;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// A wood a few km across with long straight edges (crossing many bands), a
// clearing in it, and an island of trees in the clearing; corners on band lines.
const wood = [
  [[-2000, -1200], [2400, -1200], [2400, 400], [1800, 1600], [-1600, 1640], [-2000, 0]],
  [[-400, -400], [600, -400], [600, 520], [-400, 520]],
  [[0, 0], [200, 0], [200, 80], [0, 80]],
];

test('a wood with a clearing and an island in it: the same answer as the plain rule', () => {
  for (let i = 0; i < 20000; i++) {
    const pt = [-2500 + rnd() * 5500, -1500 + rnd() * 3500];
    assert.equal(insidePolygons(pt, wood), plain(pt, wood), `at ${pt}`);
  }
});

test('points on the lines between bands, and at the corners', () => {
  for (let y = -1240; y <= 1680; y += 40) for (let x = -2100; x <= 2500; x += 37) assert.equal(insidePolygons([x, y], wood), plain([x, y], wood), `at ${x},${y}`);
  for (const ring of wood) for (const [x, y] of ring) for (const dx of [-0.5, 0, 0.5]) assert.equal(insidePolygons([x + dx, y], wood), plain([x + dx, y], wood));
});

test('the clearing is a hole, the island in it is not', () => {
  assert.equal(insidePolygons([-1000, 0], wood), true);
  assert.equal(insidePolygons([300, 300], wood), false);
  assert.equal(insidePolygons([100, 40], wood), true);
  assert.equal(insidePolygons([5000, 0], wood), false);
});

test('the box round the rings', () => {
  assert.deepEqual(polygonsBox(wood), [-2000, -1200, 2400, 1640]);
});
