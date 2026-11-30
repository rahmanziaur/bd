import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, checkSource } from '../scripts/research/apply.mjs';
import { findFlagged, staleSources } from '../scripts/research/report.mjs';

const registry = { src: { title: 't', publisher: 'p', url: 'https://x', licence: 'l', reference_date: '2022', accessed: '2026-11-30' } };
const metric = (value, status) => ({ label: 'Area', value, unit: 'km²', year: 2011, source: 'src', status });
const fresh = () => ({ a: { area_km2: metric(100, 'verified'), pop: metric(5, 'needs-review'), facts: [{ category: 'history', text: 'Old fact', source: 'src', status: 'verified' }] } });

test('rejects unknown source without new_source', () => {
  const r = applyChange(fresh(), { pointer: '/a/area_km2', value: metric(1, 'verified'), source: 'nope', evidence: 'x' }, registry);
  assert.equal(r.action, 'rejected');
});

test('rejects incomplete or non-https new_source', () => {
  assert.match(checkSource('n', registry, { title: 't' }), /lacks/);
  assert.match(checkSource('n', registry, { ...registry.src, url: 'http://x' }), /https/);
  assert.equal(checkSource('n', registry, registry.src), null);
});

test('never overwrites a verified value: conflict is queued', () => {
  const d = fresh();
  const r = applyChange(d, { pointer: '/a/area_km2', value: metric(200, 'verified'), source: 'src', evidence: 'Table 1' }, registry);
  assert.equal(r.action, 'queued');
  assert.equal(d.a.area_km2.value, 100);
  assert.equal(r.queueItem.status, 'needs-review');
  assert.equal(r.queueItem.proposed.value, 200);
});

test('verified + evidence replaces a needs-review value', () => {
  const d = fresh();
  const r = applyChange(d, { pointer: '/a/pop', value: metric(6, 'verified'), source: 'src', evidence: 'Table 2' }, registry);
  assert.equal(r.action, 'updated');
  assert.equal(d.a.pop.value, 6);
});

test('verified without evidence is downgraded and then queued, not applied', () => {
  const d = fresh();
  const r = applyChange(d, { pointer: '/a/pop', value: metric(7, 'verified'), source: 'src' }, registry);
  assert.equal(r.action, 'queued');
  assert.equal(r.queueItem.proposed.status, 'unverified');
  assert.equal(d.a.pop.value, 5);
});

test('adds missing values and new facts; dedupes facts by text', () => {
  const d = fresh();
  assert.equal(applyChange(d, { pointer: '/b/area_km2', value: metric(9, 'verified'), source: 'src', evidence: 'e' }, registry).action, 'added');
  assert.equal(d.b.area_km2.value, 9);
  const fact = { category: 'culture', text: 'New fact', status: 'verified' };
  assert.equal(applyChange(d, { op: 'append', pointer: '/a/facts', value: fact, source: 'src', evidence: 'e' }, registry).action, 'added');
  assert.equal(applyChange(d, { op: 'append', pointer: '/a/facts', value: fact, source: 'src', evidence: 'e' }, registry).action, 'unchanged');
  assert.equal(d.a.facts.length, 2);
});

test('report finds non-verified items and stale sources', () => {
  const flagged = findFlagged(fresh());
  assert.deepEqual(flagged.map((f) => f.pointer), ['/a/pop']);
  assert.equal(staleSources(registry, new Date('2028-01-01'), 365).length, 1);
  assert.equal(staleSources(registry, new Date('2026-12-01'), 365).length, 0);
});
