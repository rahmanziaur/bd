import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../js/game-core.js';

const admin = {
  divisions: [
    { id: 'north', name: 'North', name_bn: 'উত্তর' },
    { id: 'south', name: 'South', name_bn: 'দক্ষিণ' },
  ],
  districts: [
    { id: 'a', name: 'Alpha', name_bn: 'আলফা', division: 'north', aliases: ['Alfa'] },
    { id: 'b', name: 'Beta', name_bn: 'বেটা', division: 'north', aliases: [] },
    { id: 'c', name: 'Gamma', division: 'south' },
    { id: 'd', name: 'Delta', division: 'south' },
    { id: 'e', name: 'Epsilon', division: 'south' },
  ],
};
const pop = (value, status = 'verified') => ({ population: { value, unit: 'persons', year: 2022, source: 's', status, label: 'Population' } });
const data = {
  admin,
  stats: { districts: { a: pop(100), b: pop(200), c: pop(999, 'unverified'), d: pop(300, 'needs-review') } },
  knowledge: { districts: {
    a: { facts: [{ category: 'history', text: 'Alpha (also Alfa, আলফা) is old.', source: 's', status: 'verified' }] },
    c: { facts: [{ category: 'nature', text: 'Gamma has hills.', source: 's', status: 'unverified' }] },
  } },
};

// Seeded LCG so runs are reproducible.
const seeded = (seed = 1) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('discovery scores once and unifies a division', () => {
  let s = G.createState();
  let r = G.discover(s, 'a', admin);
  assert.equal(r.points, G.POINTS.discover);
  assert.equal(r.isNew, true);
  r = G.discover(r.state, 'a', admin);
  assert.equal(r.points, 0);
  assert.equal(G.discover(r.state, 'nope', admin).points, 0);
  r = G.discover(r.state, 'b', admin);
  assert.deepEqual(r.unified, ['north']);
  assert.equal(r.points, G.POINTS.discover + G.POINTS.unify);
  assert.equal(r.state.score, 2 * G.POINTS.discover + G.POINTS.unify);
  assert.deepEqual(r.state.unified, ['north']);
  assert.deepEqual(s.discovered, [], 'input state not mutated');
});

test('rank thresholds', () => {
  for (const [i, r] of G.RANKS.entries()) {
    assert.equal(G.rank(r.min).name, r.name);
    if (r.min > 0) assert.equal(G.rank(r.min - 1).index, i - 1);
  }
  assert.equal(G.rank(1e9).next, null);
  assert.equal(G.rank(0).next.name, G.RANKS[1].name);
});

const validOptions = (q, n) => {
  const ids = q.options.map((o) => o.id);
  assert.equal(ids.length, n);
  assert.equal(new Set(ids).size, n, 'no duplicates');
  assert.ok(ids.includes(q.answer), 'answer included');
};

test('locate question and attempts scoring', () => {
  const q = G.makeLocateQuestion(data, seeded(3));
  assert.ok(admin.districts.some((d) => d.id === q.answer && d.division === q.division));
  const wrong = admin.districts.find((d) => d.id !== q.answer).id;
  assert.deepEqual(G.checkLocate(q, q.answer, 0), { correct: true, points: 3, done: true });
  assert.deepEqual(G.checkLocate(q, q.answer, 2), { correct: true, points: 1, done: true });
  assert.deepEqual(G.checkLocate(q, wrong, 1), { correct: false, points: 0, done: false });
  assert.equal(G.checkLocate(q, wrong, 2).done, true);
});

test('division question', () => {
  for (let i = 1; i < 20; i++) {
    const q = G.makeDivisionQuestion(data, seeded(i));
    validOptions(q, 2); // fixture has only two divisions
    assert.equal(admin.districts.find((d) => d.id === q.district).division, q.answer);
    assert.ok(G.checkAnswer(q, q.answer));
  }
});

test('compare uses only verified metrics and skips when missing', () => {
  for (let i = 1; i < 20; i++) {
    const q = G.makeCompareQuestion(data, seeded(i));
    validOptions(q, 2);
    assert.deepEqual(q.options.map((o) => o.id).sort(), ['a', 'b']);
    assert.equal(q.answer, 'b');
  }
  assert.equal(G.makeCompareQuestion({ admin }, seeded()), null);
  assert.equal(G.makeCompareQuestion({ admin, stats: { districts: { a: pop(1), c: pop(5, 'unverified') } } }), null);
});

test('fact question masks the name and offers 4 options', () => {
  for (let i = 1; i < 20; i++) {
    const q = G.makeFactQuestion(data, seeded(i));
    assert.equal(q.answer, 'a', 'only verified facts');
    validOptions(q, 4);
    assert.ok(q.options.some((o) => o.id === 'b'), 'same-division sibling offered');
    assert.doesNotMatch(q.text, /Alpha|Alfa|আলফা/);
  }
  assert.equal(G.makeFactQuestion({ admin }), null);
  assert.deepEqual(G.availableChallenges({ admin }), ['locate', 'division']);
  assert.deepEqual(G.availableChallenges(data), ['locate', 'division', 'compare', 'fact']);
});

test('answers, streaks and achievements', () => {
  let s = G.createState();
  assert.deepEqual(G.checkAchievements(s, data), []);
  for (const id of ['a', 'b']) s = G.discover(s, id, admin).state;
  let got = G.checkAchievements(s, data).map((a) => a.id);
  assert.deepEqual(got, ['first-steps', 'unifier', 'unify-north']);
  s = G.unlock(s, G.checkAchievements(s, data));
  assert.deepEqual(G.checkAchievements(s, data), [], 'not re-awarded');

  for (let i = 0; i < 10; i++) s = G.recordAnswer(s, true, 2);
  s = G.recordAnswer(s, false);
  assert.equal(s.streak, 0);
  assert.equal(s.bestStreak, 10);
  assert.equal(s.answered, 11);
  s = G.recordRound(s, 'locate', true);
  got = G.checkAchievements(s, data).map((a) => a.id);
  assert.ok(got.includes('streak-10') && got.includes('pathfinder'));
  assert.ok(!got.includes('all-rounder'));
  for (const t of ['division', 'compare', 'fact']) s = G.recordRound(s, t, false);
  assert.ok(G.checkAchievements(s, data).some((a) => a.id === 'all-rounder'));
  assert.ok(G.achievementList(admin).length >= 10);
});

test('serialize round trip and corrupted input', () => {
  let s = G.discover(G.createState(), 'a', admin).state;
  s = G.recordRound(G.recordAnswer(s, true, 3), 'locate', true);
  assert.deepEqual(G.deserialize(G.serialize(s), admin), s);
  const fresh = G.createState();
  for (const bad of ['', 'not json', 'null', '[]', '{"version":99}',
    JSON.stringify({ ...s, discovered: 'a' }), JSON.stringify({ ...s, score: -1 }), JSON.stringify({ ...s, score: 'x' })]) {
    assert.deepEqual(G.deserialize(bad, admin), fresh, bad);
  }
  const unknown = G.deserialize(JSON.stringify({ ...s, discovered: ['a', 'zzz', 'a'] }), admin);
  assert.deepEqual(unknown.discovered, ['a']);
});

test('real admin register: 64 districts all discoverable, 8 unifications', () => {
  const real = JSON.parse(readFileSync(new URL('../data/admin.json', import.meta.url), 'utf8'));
  const rd = { admin: real };
  let s = G.createState();
  for (const d of real.districts) s = G.discover(s, d.id, real).state;
  assert.equal(s.discovered.length, 64);
  assert.equal(s.unified.length, 8);
  assert.equal(s.score, 64 * G.POINTS.discover + 8 * G.POINTS.unify);
  const ids = G.checkAchievements(s, rd).map((a) => a.id);
  assert.ok(ids.includes('all-districts') && real.divisions.every((v) => ids.includes(`unify-${v.id}`)));
  const rng = seeded(7);
  for (let i = 0; i < 50; i++) validOptions(G.makeDivisionQuestion(rd, rng), 4);
  assert.equal(G.makeCompareQuestion(rd, rng), null);
});
