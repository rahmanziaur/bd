// Entry point for atlas.html: division cards + sortable/filterable district table.
import { loadAll } from './data.js';
import { esc, formatValue, metricKeys, metricLabel, sourceLink, statusTag } from './ui.js';

const $ = (s) => document.querySelector(s);

const allItems = (k) => [k?.summary, ...(k?.facts || []), ...(k?.landmarks || [])].filter(Boolean);
const countVerified = (k) => (k?.facts || []).filter((f) => f.status === 'verified').length;

function cards(data) {
  const { admin, stats, knowledge, sources } = data;
  const cell = (m) => `${esc(formatValue(m))}${m ? ` ${sourceLink(sources, m.source)}${statusTag(m.status)}` : ''}`;
  $('#division-cards').innerHTML = admin.divisions.map((d) => {
    const s = stats.divisions?.[d.id] || {};
    const dists = admin.districts.filter((x) => x.division === d.id);
    const facts = countVerified(knowledge.divisions?.[d.id]) + dists.reduce((n, x) => n + countVerified(knowledge.districts?.[x.id]), 0);
    return `<li class="card" style="border-top-color:var(--div-${esc(d.id)})">
      <h3>${esc(d.name)} <span class="bn" lang="bn">${esc(d.name_bn)}</span></h3>
      <dl>
        <dt>Population</dt><dd>${cell(s.population)}</dd>
        <dt>Area</dt><dd>${cell(s.area_km2)}</dd>
        <dt>Districts</dt><dd>${dists.length}</dd>
        <dt>Verified facts</dt><dd>${facts}</dd>
      </dl>
      <a href="index.html#division=${esc(d.id)}">Open on map</a>
    </li>`;
  }).join('');
}

function table(data) {
  const { admin, stats, knowledge, sources } = data;
  const divName = Object.fromEntries(admin.divisions.map((d) => [d.id, d.name]));
  const keys = metricKeys(stats.districts);
  const rows = admin.districts.map((d) => {
    const s = stats.districts?.[d.id] || {};
    const k = knowledge.districts?.[d.id];
    const items = [...keys.map((key) => s[key]).filter(Boolean), ...allItems(k)];
    const pending = items.filter((i) => i.status !== 'verified').length;
    const upazilas = (admin.upazilas ?? []).filter((u) => u.district === d.id).length;
    return { d, s, upazilas, facts: (k?.facts || []).length, verified: countVerified(k), items: items.length, pending,
      search: [d.name, d.name_bn, ...(d.aliases || [])].join(' ').toLowerCase() };
  });

  const cols = [
    { key: 'name', label: 'District', get: (r) => r.d.name },
    { key: 'division', label: 'Division', get: (r) => divName[r.d.division] },
    { key: 'upazilas', label: 'Upazilas', num: true, get: (r) => r.upazilas || null },
    ...keys.map((key) => ({ key, label: metricLabel(key, stats.districts), num: true, get: (r) => r.s[key]?.value ?? null })),
    { key: 'facts', label: 'Facts (verified)', num: true, get: (r) => r.verified },
    { key: 'status', label: 'Review status', num: true, get: (r) => r.pending },
  ];
  let sort = { key: 'name', dir: 1 };

  const thead = $('#district-table thead'), tbody = $('#district-table tbody');
  const renderHead = () => {
    thead.innerHTML = `<tr>${cols.map((c) => `<th scope="col" aria-sort="${sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}">
      <button type="button" class="sort-btn" data-key="${esc(c.key)}">${esc(c.label)}</button></th>`).join('')}</tr>`;
  };
  const cellHtml = (r, c) => {
    if (c.key === 'name') return `<th scope="row"><a href="index.html#district=${esc(r.d.id)}">${esc(r.d.name)}</a> <span lang="bn">${esc(r.d.name_bn)}</span></th>`;
    if (c.key === 'division') return `<td>${esc(divName[r.d.division])}</td>`;
    if (c.key === 'facts') return `<td class="num">${r.verified} / ${r.facts}</td>`;
    if (c.key === 'upazilas') return `<td class="num">${r.upazilas || '<span class="muted">—</span>'}</td>`;
    if (c.key === 'status') {
      return `<td>${!r.items ? '<span class="muted small">no data</span>'
        : r.pending ? `<span class="tag tag-warn">${r.pending} to review</span>` : '<span class="tag tag-ok">verified</span>'}</td>`;
    }
    const m = r.s[c.key];
    return `<td class="num">${m ? `${esc(formatValue(m, false))}${m.year ? ` <span class="year">${esc(m.year)}</span>` : ''}
      <span class="cell-src">${sourceLink(sources, m.source)}${statusTag(m.status)}</span>` : '<span class="muted">—</span>'}</td>`;
  };

  function render() {
    const q = $('#filter-text').value.trim().toLowerCase();
    const div = $('#filter-division').value;
    const col = cols.find((c) => c.key === sort.key);
    const shown = rows
      .filter((r) => (!q || r.search.includes(q)) && (!div || r.d.division === div))
      .sort((a, b) => {
        const x = col.get(a), y = col.get(b);
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // blanks last
        return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
      });
    renderHead();
    tbody.innerHTML = shown.map((r) => `<tr>${cols.map((c) => cellHtml(r, c)).join('')}</tr>`).join('')
      || `<tr><td colspan="${cols.length}" class="muted">No districts match.</td></tr>`;
    $('#row-count').textContent = `${shown.length} of ${rows.length} districts`;
  }

  $('#filter-division').insertAdjacentHTML('beforeend', admin.divisions.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join(''));
  $('#filter-text').addEventListener('input', render);
  $('#filter-division').addEventListener('change', render);
  thead.addEventListener('click', (e) => {
    const b = e.target.closest('.sort-btn');
    if (!b) return;
    sort = { key: b.dataset.key, dir: sort.key === b.dataset.key ? -sort.dir : 1 };
    render();
    thead.querySelector(`[data-key="${CSS.escape(sort.key)}"]`).focus();
  });
  render();
}

try {
  const data = await loadAll('./data/');
  cards(data);
  table(data);
  if (data.missing.some((f) => f.startsWith('stats/') || f.startsWith('knowledge/'))) {
    $('#atlas-status').innerHTML = '<p class="notice">Some statistics or facts could not be loaded; affected cells show “—”.</p>';
  }
} catch (err) {
  console.error(err);
  $('#atlas-status').innerHTML = `<p class="notice" role="alert"><strong>Data loading failed.</strong> ${esc(err.message)}</p>`;
}
