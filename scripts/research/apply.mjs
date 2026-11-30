#!/usr/bin/env node
// Research workflow: apply proposal files to data/ without ever silently overwriting verified data.
//   node scripts/research/apply.mjs                 dry run of research/proposals/*.json
//   node scripts/research/apply.mjs --write         apply, queue conflicts, archive proposals
//   node scripts/research/apply.mjs --resolve       apply human decisions recorded in research/review-queue.json
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, renameSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATUSES = ['verified', 'unverified', 'needs-review'];
const REG_FIELDS = ['title', 'publisher', 'url', 'licence', 'reference_date', 'accessed'];

// ---------- pure helpers (tested in tests/research.test.mjs) ----------

export function getAt(obj, pointer) {
  return pointer.split('/').slice(1).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setAt(obj, pointer, value) {
  const keys = pointer.split('/').slice(1);
  const last = keys.pop();
  let o = obj;
  for (const k of keys) o = o[k] ??= {};
  o[last] = value;
}

const keyOf = (v) => (v && typeof v === 'object' ? JSON.stringify(v.value ?? v.text ?? v.name) : JSON.stringify(v));
const same = (a, b) => keyOf(a) === keyOf(b);

export function checkSource(id, registry, newSource) {
  if (registry[id]) return null;
  if (!newSource) return `source "${id}" is not in data/sources/ and no new_source was given`;
  const missing = REG_FIELDS.filter((f) => !newSource[f]);
  if (missing.length) return `new_source "${id}" lacks ${missing.join(', ')}`;
  if (!/^https:\/\//.test(newSource.url)) return `new_source "${id}" url must be https`;
  return null;
}

/**
 * Decide what to do with one proposed change. Mutates `data` only for 'added'/'updated'.
 * change: { op: 'set'|'append', pointer, value, source, evidence?, new_source? }
 * Returns { action: 'added'|'updated'|'unchanged'|'queued'|'rejected', reason, queueItem? }
 */
export function applyChange(data, change, registry) {
  const { op = 'set', pointer, source, evidence } = change;
  if (!pointer?.startsWith('/')) return { action: 'rejected', reason: 'pointer must start with /' };
  const err = checkSource(source, registry, change.new_source);
  if (err) return { action: 'rejected', reason: err };
  if (!change.value || typeof change.value !== 'object') return { action: 'rejected', reason: 'value must be an object' };

  const value = { ...change.value, source };
  if (!STATUSES.includes(value.status)) value.status = 'unverified';
  // A "verified" claim needs evidence (quote, table number, page) that a reviewer can check.
  if (value.status === 'verified' && !evidence) value.status = 'unverified';

  let target = pointer;
  let current;
  if (op === 'append') {
    const arr = getAt(data, pointer);
    if (arr !== undefined && !Array.isArray(arr)) return { action: 'rejected', reason: `${pointer} is not an array` };
    const i = (arr ?? []).findIndex((x) => same(x, value) || (x.name && x.name === value.name));
    if (i === -1) {
      if (!arr) setAt(data, pointer, []);
      getAt(data, pointer).push(value);
      return { action: 'added', reason: 'new item' };
    }
    target = `${pointer}/${i}`;
    current = arr[i];
  } else if (op === 'set') {
    current = getAt(data, pointer);
    if (current === undefined) { setAt(data, pointer, value); return { action: 'added', reason: 'no existing value' }; }
  } else return { action: 'rejected', reason: `unknown op "${op}"` };

  if (same(current, value)) {
    if (current.status !== 'verified' && value.status === 'verified') {
      setAt(data, target, { ...current, ...value });
      return { action: 'updated', reason: 'same value, now verified against a source' };
    }
    return { action: 'unchanged', reason: 'same value already present' };
  }
  if (current.status !== 'verified' && value.status === 'verified') {
    setAt(data, target, value);
    return { action: 'updated', reason: `replaced ${current.status} value with a verified one` };
  }
  // Never overwrite verified data, and never replace one unchecked value with another: a human decides.
  return {
    action: 'queued',
    reason: current.status === 'verified' ? 'conflicts with a verified value' : 'conflicting unverified values',
    queueItem: { pointer: target, current, proposed: value, evidence: evidence ?? null, status: 'needs-review', decision: null },
  };
}

// ---------- CLI ----------

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const write = (p, v) => writeFileSync(join(ROOT, p), JSON.stringify(v, null, 2) + '\n');

function loadRegistry() {
  const reg = {};
  for (const f of read('data/sources/index.json')) Object.assign(reg, read(`data/sources/${f}`));
  return reg;
}

function log(lines) {
  const p = join(ROOT, 'research', 'CHANGELOG.md');
  if (!existsSync(p)) writeFileSync(p, '# Data changelog\n\nWritten by scripts/research/apply.mjs.\n');
  appendFileSync(p, `\n## ${new Date().toISOString().slice(0, 10)}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}

function runProposals(doWrite) {
  const dir = join(ROOT, 'research', 'proposals');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  if (!files.length) { console.log('No proposals in research/proposals/.'); return 0; }
  const registry = loadRegistry();
  const queue = read('research/review-queue.json');
  const cache = {};
  const changed = new Set();
  const lines = [];
  let rejected = 0;
  for (const f of files) {
    const prop = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    for (const c of prop.changes ?? []) {
      const data = (cache[c.file] ??= read(c.file));
      const r = applyChange(data, c, registry);
      const where = `${c.file}#${c.pointer}`;
      console.log(`${r.action.padEnd(9)} ${where} — ${r.reason}`);
      if (r.action === 'rejected') { rejected++; continue; }
      if (r.action === 'queued') queue.push({ id: `${f}:${c.pointer}`, file: c.file, ...r.queueItem, proposed_by: prop.proposed_by ?? 'unknown', proposal: f });
      if (r.action === 'added' || r.action === 'updated') changed.add(c.file);
      if (c.new_source && !registry[c.source]) { registry[c.source] = c.new_source; changed.add('new_sources'); (cache.__new ??= {})[c.source] = c.new_source; }
      if (r.action !== 'unchanged') lines.push(`${r.action}: \`${where}\` (${c.source}) — ${r.reason} [${f}]`);
    }
  }
  if (!doWrite) { console.log(`\nDry run. ${rejected} rejected. Re-run with --write to apply.`); return rejected ? 1 : 0; }
  for (const file of changed) if (file !== 'new_sources') write(file, cache[file]);
  if (cache.__new) {
    const regFile = 'data/sources/research.json';
    const reg = existsSync(join(ROOT, regFile)) ? read(regFile) : {};
    write(regFile, { ...reg, ...cache.__new });
    const index = read('data/sources/index.json');
    if (!index.includes('research.json')) write('data/sources/index.json', [...index, 'research.json']);
  }
  write('research/review-queue.json', queue);
  if (lines.length) log(lines);
  mkdirSync(join(dir, 'applied'), { recursive: true });
  for (const f of files) renameSync(join(dir, f), join(dir, 'applied', f));
  console.log(`\nApplied. ${rejected} rejected change(s) stayed out. Now run: npm run validate && npm test`);
  return 0;
}

function runResolve() {
  const queue = read('research/review-queue.json');
  const keep = [];
  const lines = [];
  const cache = {};
  for (const item of queue) {
    if (!item.file || item.decision == null) { keep.push(item); continue; }
    const data = (cache[item.file] ??= read(item.file));
    if (item.decision === 'accept') {
      setAt(data, item.pointer, { ...item.proposed, status: 'verified', reviewed_by: item.reviewed_by ?? 'maintainer' });
      lines.push(`accepted: \`${item.file}#${item.pointer}\` — ${item.note ?? 'human review'}`);
    } else if (item.decision === 'keep-current') {
      setAt(data, item.pointer, { ...item.current, status: item.current.status === 'needs-review' ? 'verified' : item.current.status, reviewed_by: item.reviewed_by ?? 'maintainer' });
      lines.push(`kept current: \`${item.file}#${item.pointer}\` — ${item.note ?? 'human review'}`);
    } else { keep.push(item); continue; }
  }
  for (const [file, data] of Object.entries(cache)) write(file, data);
  write('research/review-queue.json', keep);
  if (lines.length) log(lines);
  console.log(lines.length ? lines.join('\n') : 'No decisions to apply (set "decision": "accept" | "keep-current").');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  process.exit(args.includes('--resolve') ? runResolve() : runProposals(args.includes('--write')));
}
