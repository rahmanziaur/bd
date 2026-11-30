import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointInGeometry, touchesPolygon, bboxOf } from '../js/geo-util.js';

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
