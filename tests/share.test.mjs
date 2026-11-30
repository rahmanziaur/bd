import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHash } from '../js/ui.js';

test('parseHash reads selection, view position and Earth-view parameters', () => {
  assert.deepEqual(parseHash('#union=madhupur-alokdia&at=90.12,24.6,8.5&view=terrain&pitch=60'), {
    sel: { type: 'union', id: 'madhupur-alokdia' }, at: { lon: 90.12, lat: 24.6, zoom: 8.5 }, params: { view: 'terrain', pitch: '60' },
  });
  assert.deepEqual(parseHash('#at=90,23'), { sel: null, at: { lon: 90, lat: 23, zoom: 1 }, params: {} });
  // junk is ignored rather than trusted
  assert.deepEqual(parseHash('#district=<script>&at=x,y&view=a%22b'), { sel: null, at: null, params: {} });
});
