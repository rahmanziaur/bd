import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointInGeometry, touchesPolygon, bboxOf, placedInDistrict, distanceKm, haversineKm, bearingDeg, compass, pathLegs } from '../js/geo-util.js';

// 10×10 square with a 2×2 hole in the middle
const sq = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };

test('pointInGeometry respects holes and multipolygons', () => {
  assert.equal(pointInGeometry([1, 1], sq), true);
  assert.equal(pointInGeometry([5, 5], sq), false);
  assert.equal(pointInGeometry([11, 1], sq), false);
  const multi = { type: 'MultiPolygon', coordinates: [sq.coordinates, [[[20, 20], [21, 20], [21, 21], [20, 21], [20, 20]]]] };
  assert.equal(pointInGeometry([20.5, 20.5], multi), true);
});

test('touchesPolygon: inside vertex, pass-through segment, and miss', () => {
  assert.equal(touchesPolygon({ type: 'LineString', coordinates: [[1, 1], [20, 20]] }, sq), true);
  // no vertex inside, but the segment crosses the square
  assert.equal(touchesPolygon({ type: 'LineString', coordinates: [[-5, 2], [15, 2]] }, sq), true);
  assert.equal(touchesPolygon({ type: 'MultiLineString', coordinates: [[[-5, -5], [-1, 20]]] }, sq), false);
  assert.deepEqual(bboxOf(sq), [0, 0, 10, 10]);
});

test('placedInDistrict: inside, near-coast gap, and inside a neighbour', () => {
  const own = { type: 'Polygon', coordinates: [[[90, 22], [90.1, 22], [90.1, 22.1], [90, 22.1], [90, 22]]] };
  const other = { type: 'Polygon', coordinates: [[[90.1, 22], [90.2, 22], [90.2, 22.1], [90.1, 22.1], [90.1, 22]]] };
  assert.equal(placedInDistrict([90.05, 22.05], own, [other]), true);
  assert.equal(placedInDistrict([90.05, 21.99], own, [other]), true); // ~1 km offshore
  assert.equal(placedInDistrict([90.05, 21.9], own, [other]), false); // ~11 km offshore
  assert.equal(placedInDistrict([90.15, 22.05], own, [other]), false); // in the neighbour
  assert.ok(Math.abs(distanceKm([90.05, 21.99], own) - 1.11) < 0.05);
});

test('distance and bearing: Dhaka → Chattogram and cardinal directions', () => {
  const dhaka = [90.4125, 23.8103], ctg = [91.8317, 22.3569];
  const km = haversineKm(dhaka, ctg);
  assert.ok(km > 210 && km < 220, `Dhaka–Chattogram straight line ≈ 214 km, got ${km}`);
  assert.equal(compass(bearingDeg(dhaka, ctg)), 'SE');
  assert.ok(Math.abs(bearingDeg([90, 23], [90, 24])) < 1e-9); // due north
  assert.ok(Math.abs(bearingDeg([90, 23], [91, 23]) - 90) < 0.5); // east
  assert.equal(compass(359), 'N');
  const { legs, totalKm } = pathLegs([dhaka, ctg, dhaka]);
  assert.equal(legs.length, 2);
  assert.ok(Math.abs(totalKm - 2 * km) < 1e-9);
});
