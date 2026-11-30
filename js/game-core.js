// Pure game logic: no DOM, no storage. Importable in Node for tests.
// Every state-changing function returns a new state object; inputs are never mutated.

export const VERSION = 1;
export const STORAGE_KEY = 'bdciv.v1';
export const ROUND_LENGTH = 5;

export const POINTS = { discover: 5, unify: 25, locate: [3, 2, 1], division: 2, compare: 2, fact: 3 };
export const LOCATE_ATTEMPTS = POINTS.locate.length;

export const RANKS = [
  { name: 'Traveller', min: 0 },
  { name: 'Explorer', min: 50 },
  { name: 'Cartographer', min: 200 },
  { name: 'Scholar', min: 500 },
  { name: 'Guardian of Bengal', min: 900 },
];

export const CHALLENGES = {
  locate: { title: 'Locate', blurb: 'Find a district on the map.' },
  division: { title: 'Division match', blurb: 'Name the division a district belongs to.' },
  compare: { title: 'Compare', blurb: 'Pick the district with the larger figure.' },
  fact: { title: 'Fact detective', blurb: 'Identify the district from a sourced fact.' },
};

export function createState() {
  return {
    version: VERSION, score: 0, discovered: [], unified: [], achievements: [],
    streak: 0, bestStreak: 0, answered: 0, correct: 0, rounds: {},
  };
}

export function rank(score) {
  let i = 0;
  while (i + 1 < RANKS.length && score >= RANKS[i + 1].min) i++;
  return { ...RANKS[i], index: i, next: RANKS[i + 1] || null };
}

const byId = (list, id) => list.find((x) => x.id === id);
const districtsOf = (admin, divId) => admin.districts.filter((d) => d.division === divId);

/** Discover a district. Returns { state, points, isNew, unified: [divisionId] }. */
export function discover(state, id, admin) {
  const d = byId(admin.districts, id);
  if (!d || state.discovered.includes(id)) return { state, points: 0, isNew: false, unified: [] };
  const discovered = [...state.discovered, id];
  const unified = [];
  if (!state.unified.includes(d.division) &&
      districtsOf(admin, d.division).every((x) => discovered.includes(x.id))) unified.push(d.division);
  const points = POINTS.discover + unified.length * POINTS.unify;
  return {
    state: { ...state, discovered, unified: [...state.unified, ...unified], score: state.score + points },
    points, isNew: true, unified,
  };
}

/** Record one answered question. */
export function recordAnswer(state, correct, points = 0) {
  const streak = correct ? state.streak + 1 : 0;
  return {
    ...state,
    score: state.score + (correct ? points : 0),
    answered: state.answered + 1,
    correct: state.correct + (correct ? 1 : 0),
    streak, bestStreak: Math.max(state.bestStreak, streak),
  };
}

/** Record a finished round; perfect = every answer right first time. */
export function recordRound(state, type, perfect) {
  const r = state.rounds[type] || { played: 0, perfect: 0 };
  return { ...state, rounds: { ...state.rounds, [type]: { played: r.played + 1, perfect: r.perfect + (perfect ? 1 : 0) } } };
}

// ---------- questions ----------

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const label = (x) => (x.name_bn ? `${x.name} (${x.name_bn})` : x.name);
const opt = (x) => ({ id: x.id, label: label(x) });

/** Pick `n` distinct items from `pool` excluding `answer`, then shuffle answer in. */
function options(answer, pool, rng, n = 4) {
  const others = shuffle(pool.filter((x) => x.id !== answer.id), rng).slice(0, n - 1);
  return shuffle([answer, ...others], rng).map(opt);
}

export function makeLocateQuestion(data, rng = Math.random) {
  const d = pick(data.admin.districts, rng);
  return { type: 'locate', answer: d.id, division: d.division, prompt: `Find ${label(d)}` };
}

export function makeDivisionQuestion(data, rng = Math.random) {
  const d = pick(data.admin.districts, rng);
  const div = byId(data.admin.divisions, d.division);
  return {
    type: 'division', answer: div.id, district: d.id,
    prompt: `Which division is ${label(d)} in?`, options: options(div, data.admin.divisions, rng),
  };
}

/** Districts with a verified numeric value for metricKey. */
function verifiedMetric(data, key) {
  const stats = data.stats?.districts || {};
  return data.admin.districts
    .map((d) => ({ d, m: stats[d.id]?.[key] }))
    .filter(({ m }) => m && m.status === 'verified' && typeof m.value === 'number');
}

/** Returns null when fewer than two districts have distinct verified values. */
export function makeCompareQuestion(data, rng = Math.random, metricKey = 'population') {
  const pool = verifiedMetric(data, metricKey);
  if (new Set(pool.map((p) => p.m.value)).size < 2) return null;
  const a = pick(pool, rng);
  const rest = pool.filter((p) => p.m.value !== a.m.value);
  const b = pick(rest, rng);
  const pair = shuffle([a, b], rng);
  const winner = a.m.value > b.m.value ? a : b;
  const what = (a.m.label || metricKey).toLowerCase();
  return {
    type: 'compare', metric: metricKey, answer: winner.d.id,
    prompt: `Which has the larger ${what}: ${pair[0].d.name} or ${pair[1].d.name}?`,
    options: pair.map((p) => opt(p.d)),
    values: Object.fromEntries(pair.map((p) => [p.d.id, p.m])),
  };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace every spelling of the district's name (English, aliases, Bangla) with a mask. */
export function maskName(text, d) {
  const names = [d.name, ...(d.aliases || []), d.name_bn].filter(Boolean)
    .sort((a, b) => b.length - a.length).map(escapeRe);
  return text.replace(new RegExp(names.join('|'), 'gi'), '▢▢▢');
}

/** Returns null when no district has a verified fact. */
export function makeFactQuestion(data, rng = Math.random) {
  const kd = data.knowledge?.districts || {};
  const pool = data.admin.districts
    .map((d) => ({ d, facts: (kd[d.id]?.facts || []).filter((f) => f.status === 'verified' && f.text) }))
    .filter((x) => x.facts.length);
  if (!pool.length) return null;
  const { d, facts } = pick(pool, rng);
  const fact = pick(facts, rng);
  const siblings = districtsOf(data.admin, d.division);
  // Same-division options make it harder; top up from elsewhere if the division is small.
  const others = shuffle(siblings.filter((x) => x.id !== d.id), rng).slice(0, 3);
  const filler = shuffle(data.admin.districts.filter((x) => x.division !== d.division), rng).slice(0, 3 - others.length);
  return {
    type: 'fact', answer: d.id, source: fact.source, category: fact.category,
    prompt: 'Which district is this fact about?', text: maskName(fact.text, d),
    options: shuffle([d, ...others, ...filler], rng).map(opt),
  };
}

export const GENERATORS = {
  locate: makeLocateQuestion, division: makeDivisionQuestion,
  compare: makeCompareQuestion, fact: makeFactQuestion,
};

/** Challenge types whose generator can produce a question with this data. */
export function availableChallenges(data, rng = Math.random) {
  return Object.keys(GENERATORS).filter((t) => GENERATORS[t](data, rng) !== null);
}

export function checkAnswer(question, choiceId) {
  return question.answer === choiceId;
}

/** Locate answer; attempt is 0-based. Returns { correct, points, done }. */
export function checkLocate(question, clickedId, attempt) {
  const correct = question.answer === clickedId;
  return {
    correct, points: correct ? POINTS.locate[attempt] || 0 : 0,
    done: correct || attempt + 1 >= LOCATE_ATTEMPTS,
  };
}

// ---------- achievements ----------

export function achievementList(admin) {
  const total = admin.districts.length;
  return [
    { id: 'first-steps', title: 'First steps', description: 'Discover your first district.', test: (s) => s.discovered.length >= 1 },
    { id: 'wayfarer', title: 'Wayfarer', description: 'Discover 10 districts.', test: (s) => s.discovered.length >= 10 },
    { id: 'halfway', title: 'Halfway there', description: `Discover ${Math.ceil(total / 2)} districts.`, test: (s) => s.discovered.length >= Math.ceil(total / 2) },
    { id: 'all-districts', title: 'Sixty-four', description: `Discover all ${total} districts.`, test: (s) => s.discovered.length >= total },
    { id: 'unifier', title: 'Unifier', description: 'Unify any division.', test: (s) => s.unified.length >= 1 },
    ...admin.divisions.map((v) => ({
      id: `unify-${v.id}`, title: `${v.name} unified`, description: `Discover every district of ${label(v)} Division.`,
      test: (s) => s.unified.includes(v.id),
    })),
    { id: 'pathfinder', title: 'Pathfinder', description: 'Finish a Locate round with every district found first time.', test: (s) => (s.rounds.locate?.perfect || 0) >= 1 },
    { id: 'streak-10', title: 'On a roll', description: 'Answer 10 questions in a row correctly.', test: (s) => s.bestStreak >= 10 },
    { id: 'quiz-25', title: 'Well read', description: 'Answer 25 questions correctly.', test: (s) => s.correct >= 25 },
    { id: 'all-rounder', title: 'All-rounder', description: 'Finish a round of every challenge type.', test: (s, types) => types.length > 0 && types.every((t) => s.rounds[t]?.played) },
    { id: 'guardian', title: 'Guardian of Bengal', description: 'Reach the highest rank.', test: (s) => s.score >= RANKS[RANKS.length - 1].min },
  ];
}

/** Achievements newly satisfied by `state` (not yet in state.achievements). */
export function checkAchievements(state, data, rng = Math.random) {
  const types = availableChallenges(data, rng);
  return achievementList(data.admin).filter((a) => !state.achievements.includes(a.id) && a.test(state, types));
}

export function unlock(state, list) {
  return list.length ? { ...state, achievements: [...state.achievements, ...list.map((a) => a.id)] } : state;
}

// ---------- persistence format ----------

export function serialize(state) {
  return JSON.stringify(state);
}

const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const count = (v) => Number.isFinite(v) && v >= 0;

/** Parse saved state; anything corrupt or from another version gives a fresh state. */
export function deserialize(text, admin) {
  let s;
  try { s = JSON.parse(text); } catch { return createState(); }
  if (!s || typeof s !== 'object' || s.version !== VERSION) return createState();
  const base = createState();
  for (const k of ['discovered', 'unified', 'achievements']) if (!strings(s[k])) return base;
  for (const k of ['score', 'streak', 'bestStreak', 'answered', 'correct']) if (!count(s[k])) return base;
  const rounds = s.rounds && typeof s.rounds === 'object' && !Array.isArray(s.rounds) ? s.rounds : {};
  const out = { ...base, ...s, rounds };
  if (admin) {
    // Drop ids no longer in the register so counts stay honest.
    out.discovered = [...new Set(s.discovered)].filter((id) => admin.districts.some((d) => d.id === id));
    out.unified = [...new Set(s.unified)].filter((id) => admin.divisions.some((d) => d.id === id));
  }
  return out;
}
