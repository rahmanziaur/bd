// Game HUD and challenge panel. All rules live in game-core.js; this file only does DOM + storage.
import * as G from './game-core.js';

const CLS = { discovered: 'game-discovered', hint: 'game-hint', target: 'game-target' };

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k === 'text') n.textContent = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
}

function load(admin) {
  try {
    const raw = localStorage.getItem(G.STORAGE_KEY);
    if (raw) return G.deserialize(raw, admin);
  } catch { /* storage blocked: play without saving */ }
  return G.createState();
}

function save(state) {
  try { localStorage.setItem(G.STORAGE_KEY, G.serialize(state)); } catch { /* ignore */ }
}

export function initGame({ map, data, root, hud, rng = Math.random }) {
  const { admin } = data;
  const district = (id) => admin.districts.find((d) => d.id === id);
  const division = (id) => admin.divisions.find((d) => d.id === id);
  const named = (x) => (x.name_bn ? `${x.name} (${x.name_bn})` : x.name);
  let state = load(admin);
  let round = null;
  let view = 'menu'; // only the menu re-renders on background state changes
  const sourceName = (id) => data.sources?.[id]?.title || id;

  // ---------- HUD ----------
  const out = {};
  const stat = (key, label) => el('span', { class: 'game-hud__stat' }, el('span', { class: 'game-hud__label', text: label }), ' ', (out[key] = el('strong')));
  const toggle = el('button', { type: 'button', class: 'game-btn game-btn--primary', 'aria-expanded': 'false', 'aria-controls': root.id || 'game-panel', text: 'Challenges', on: { click: () => setOpen(root.hidden) } });
  const live = el('div', { class: 'game-toasts', role: 'status', 'aria-live': 'polite' });
  hud.replaceChildren(
    el('div', { class: 'game-hud__stats' }, stat('score', 'Score'), stat('rank', 'Rank'), stat('found', 'Discovered'), stat('unified', 'Unified')),
    toggle, live,
  );
  hud.classList.add('game-hud');
  root.classList.add('game-panel');
  root.hidden = true;
  root.setAttribute('aria-label', 'Challenges');
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setOpen(false); toggle.focus(); } });

  function renderHud() {
    const r = G.rank(state.score);
    out.score.textContent = state.score;
    out.rank.textContent = r.name;
    out.found.textContent = `${state.discovered.length}/${admin.districts.length}`;
    out.unified.textContent = `${state.unified.length}/${admin.divisions.length}`;
    out.rank.title = r.next ? `${r.next.min - state.score} points to ${r.next.name}` : 'Highest rank';
  }

  function announce(msg, kind = '') {
    const t = el('p', { class: `game-toast ${kind}`, text: msg });
    live.append(t);
    setTimeout(() => t.remove(), 6000);
  }

  // Apply a state change, award achievements, persist, refresh.
  function commit(next) {
    const prevRank = G.rank(state.score).name;
    const won = G.checkAchievements(next, data, rng);
    state = G.unlock(next, won);
    for (const a of won) announce(`Achievement unlocked: ${a.title}. ${a.description}`, 'game-toast--achievement');
    const nowRank = G.rank(state.score).name;
    if (nowRank !== prevRank) announce(`New rank: ${nowRank}`, 'game-toast--achievement');
    save(state);
    renderHud();
    if (!round && view === 'menu' && !root.hidden) renderMenu();
  }

  // ---------- map ----------
  state.discovered.forEach((id) => map.highlight(id, CLS.discovered));

  map.on('districtclick', ({ id } = {}) => {
    if (!id) return;
    const r = G.discover(state, id, admin);
    if (r.isNew) {
      map.highlight(id, CLS.discovered);
      announce(`Discovered ${named(district(id))} (+${G.POINTS.discover})`);
      r.unified.forEach((v) => announce(`${named(division(v))} Division unified! (+${G.POINTS.unify})`, 'game-toast--achievement'));
      commit(r.state);
    }
    if (round?.q.type === 'locate' && !round.answered) answerLocate(id);
  });

  // ---------- panel ----------
  function setOpen(open) {
    if (!open) endRound();
    root.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) { renderMenu(); root.querySelector('button')?.focus(); }
  }

  function renderMenu() {
    const types = G.availableChallenges(data, rng);
    const unlocked = new Set(state.achievements);
    view = 'menu';
    root.replaceChildren(
      el('h2', { class: 'game-panel__title', text: 'Challenges' }),
      el('div', { class: 'game-menu' }, ...types.map((t) => el('button', {
        type: 'button', class: 'game-btn game-menu__item', on: { click: () => startRound(t) },
      }, el('strong', { text: G.CHALLENGES[t].title }), el('span', { text: G.CHALLENGES[t].blurb })))),
      el('p', { class: 'game-muted', text: `${G.ROUND_LENGTH} questions per round. Best streak: ${state.bestStreak}.` }),
      el('h3', { text: `Achievements (${unlocked.size}/${G.achievementList(admin).length})` }),
      el('ul', { class: 'game-achievements' }, ...G.achievementList(admin).map((a) => el('li', {
        class: unlocked.has(a.id) ? 'is-unlocked' : 'is-locked',
      }, el('span', { class: 'game-achievements__mark', 'aria-hidden': 'true', text: unlocked.has(a.id) ? '★' : '☆' }),
      el('span', {}, el('strong', { text: a.title }), ` — ${a.description}`),
      el('span', { class: 'visually-hidden game-sr', text: unlocked.has(a.id) ? ' (unlocked)' : ' (locked)' })))),
      el('div', { class: 'game-actions' },
        el('button', { type: 'button', class: 'game-btn game-btn--danger', text: 'Reset progress', on: { click: reset } }),
        el('button', { type: 'button', class: 'game-btn', text: 'Close', on: { click: () => { setOpen(false); toggle.focus(); } } })),
    );
  }

  function reset() {
    if (!confirm('Reset all game progress? Your score, discoveries and achievements will be lost.')) return;
    endRound();
    state = G.createState();
    [CLS.discovered, CLS.hint, CLS.target].forEach((c) => map.clearHighlights(c));
    save(state);
    renderHud();
    renderMenu();
    announce('Progress reset.');
  }

  // ---------- rounds ----------
  function startRound(type) {
    round = { type, index: 0, score: 0, right: 0, perfect: true, seen: new Set() };
    nextQuestion();
  }

  function endRound() {
    round = null;
    map.clearHighlights(CLS.hint);
    map.clearHighlights(CLS.target);
  }

  function nextQuestion() {
    map.clearHighlights(CLS.hint);
    map.clearHighlights(CLS.target);
    if (round.index >= G.ROUND_LENGTH) return finishRound();
    let q;
    for (let i = 0; i < 10; i++) { // avoid repeating a question within a round
      q = G.GENERATORS[round.type](data, rng);
      if (!q || !round.seen.has(q.prompt + (q.text || ''))) break;
    }
    if (!q) return finishRound();
    round.seen.add(q.prompt + (q.text || ''));
    Object.assign(round, { q, attempt: 0, answered: false, index: round.index + 1 });
    renderQuestion();
  }

  function renderQuestion() {
    const { q } = round;
    round.feedback = el('p', { class: 'game-feedback', role: 'status', 'aria-live': 'polite' });
    round.next = el('button', { type: 'button', class: 'game-btn game-btn--primary', hidden: true, text: round.index >= G.ROUND_LENGTH ? 'See results' : 'Next question', on: { click: nextQuestion } });
    const body = q.type === 'locate'
      ? [el('p', { class: 'game-muted', text: `Select the district on the map. ${G.LOCATE_ATTEMPTS} attempts.` }),
        el('button', { type: 'button', class: 'game-btn', text: 'Reveal', on: { click: () => finishLocate(false) } })]
      : [q.text ? el('blockquote', { class: 'game-fact', text: q.text }) : null,
        el('div', { class: 'game-options' }, ...q.options.map((o) => el('button', {
          type: 'button', class: 'game-btn game-option', 'data-id': o.id, text: o.label, on: { click: () => answerChoice(o.id) },
        })))];
    root.replaceChildren(
      el('p', { class: 'game-muted', text: `${G.CHALLENGES[q.type].title} · Question ${round.index} of ${G.ROUND_LENGTH} · ${round.score} pts` }),
      el('h2', { class: 'game-panel__title', tabindex: '-1', text: q.prompt }),
      ...body, round.feedback,
      el('div', { class: 'game-actions' }, round.next,
        el('button', { type: 'button', class: 'game-btn', text: 'Quit round', on: { click: () => { endRound(); renderMenu(); } } })),
    );
    root.querySelector('h2').focus();
  }

  function score(correct, points) {
    round.answered = true;
    if (correct) { round.score += points; round.right++; }
    commit(G.recordAnswer(state, correct, points));
    round.next.hidden = false;
    round.next.focus();
  }

  function answerLocate(id) {
    const { q } = round;
    const res = G.checkLocate(q, id, round.attempt);
    if (res.correct) return finishLocate(true, res.points);
    round.perfect = false;
    round.attempt++;
    if (res.done) return finishLocate(false);
    admin.districts.filter((d) => d.division === q.division).forEach((d) => map.highlight(d.id, CLS.hint));
    const left = G.LOCATE_ATTEMPTS - round.attempt;
    round.feedback.textContent = `Not quite: that is ${district(id).name}. Hint: it lies in ${division(q.division).name} Division (highlighted). ${left} attempt${left > 1 ? 's' : ''} left.`;
  }

  function finishLocate(correct, points = 0) {
    if (!correct) round.perfect = false;
    const d = district(round.q.answer);
    map.clearHighlights(CLS.hint);
    reveal(d.id);
    round.feedback.textContent = correct ? `Correct! ${named(d)} (+${points})` : `This is ${named(d)}, in ${division(d.division).name} Division.`;
    round.feedback.className = `game-feedback ${correct ? 'is-good' : 'is-bad'}`;
    score(correct, points);
  }

  function reveal(id) {
    map.highlight(id, CLS.target);
    map.focus(id);
  }

  function answerChoice(id) {
    if (round.answered) return;
    const { q } = round;
    const correct = G.checkAnswer(q, id);
    if (!correct) round.perfect = false;
    for (const b of root.querySelectorAll('.game-option')) {
      b.disabled = true;
      if (b.dataset.id === q.answer) { b.classList.add('is-good'); b.prepend('✓ '); }
      else if (b.dataset.id === id) { b.classList.add('is-bad'); b.prepend('✗ '); }
    }
    const answerLabel = q.options.find((o) => o.id === q.answer).label;
    let msg = correct ? `Correct! (+${G.POINTS[q.type]})` : `The answer is ${answerLabel}.`;
    if (q.type === 'compare') {
      const fmt = (o) => { const m = q.values[o.id]; return `${o.label}: ${m.value.toLocaleString('en-GB')} (${m.year}, source: ${sourceName(m.source)})`; };
      msg += ` ${q.options.map(fmt).join('; ')}.`;
    }
    if (q.type === 'fact') msg += ` Source: ${sourceName(q.source)}.`;
    round.feedback.textContent = msg;
    round.feedback.className = `game-feedback ${correct ? 'is-good' : 'is-bad'}`;
    if (q.type === 'division') reveal(q.district);
    if (q.type === 'fact') reveal(q.answer);
    score(correct, G.POINTS[q.type]);
  }

  function finishRound() {
    const { type, right, score: pts, perfect, index } = round;
    endRound();
    commit(G.recordRound(state, type, perfect && right === index));
    view = 'summary';
    root.replaceChildren(
      el('h2', { class: 'game-panel__title', tabindex: '-1', text: 'Round complete' }),
      el('p', { text: `${G.CHALLENGES[type].title}: ${right} of ${index} correct, +${pts} points.` }),
      perfect && right === index ? el('p', { class: 'game-feedback is-good', text: 'Perfect round!' }) : null,
      el('div', { class: 'game-actions' },
        el('button', { type: 'button', class: 'game-btn game-btn--primary', text: 'Play again', on: { click: () => startRound(type) } }),
        el('button', { type: 'button', class: 'game-btn', text: 'All challenges', on: { click: renderMenu } })),
    );
    root.querySelector('h2').focus();
  }

  renderHud();
  return { getState: () => state };
}
