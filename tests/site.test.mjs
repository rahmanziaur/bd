// Static accessibility / hygiene checks on the real pages. Pages that don't exist yet are skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseTags, cleanHtml } from '../scripts/validate.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const PAGES = ['index.html', 'atlas.html', 'about.html'];
const stripTags = (s) => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
const LABEL_ATTRS = ['aria-label', 'aria-labelledby'];

for (const page of PAGES) {
  const path = root + page;
  const html = existsSync(path) ? cleanHtml(readFileSync(path, 'utf8')) : null;
  const tags = html ? parseTags(html) : [];
  const check = (name, fn) => test(`${page}: ${name}`, (t) => (html ? fn() : t.skip(`${page} does not exist yet`)));

  check('<html lang> is set', () => {
    assert.ok(tags.find((t) => t.tag === 'html')?.attrs.lang, 'missing lang on <html>');
  });

  check('has a non-empty <title>', () => {
    assert.ok(stripTags(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''), 'missing or empty <title>');
  });

  check('meta viewport and description', () => {
    const meta = (name) => tags.find((t) => t.tag === 'meta' && t.attrs.name?.toLowerCase() === name)?.attrs.content;
    assert.ok(meta('viewport'), 'missing <meta name="viewport" content>');
    assert.ok(meta('description'), 'missing <meta name="description" content>');
  });

  check('exactly one <h1>', () => {
    assert.equal(tags.filter((t) => t.tag === 'h1').length, 1);
  });

  check('images have alt', () => {
    const bad = tags.filter((t) => t.tag === 'img' && !('alt' in t.attrs)).map((t) => t.attrs.src);
    assert.deepEqual(bad, [], `<img> without alt: ${bad.join(', ')}`);
  });

  check('form controls are labelled', () => {
    const forIds = new Set(tags.filter((t) => t.tag === 'label' && t.attrs.for).map((t) => t.attrs.for));
    const labelSpans = [...html.matchAll(/<label\b[\s\S]*?<\/label>/gi)].map((m) => [m.index, m.index + m[0].length]);
    const insideLabel = (i) => labelSpans.some(([a, b]) => i > a && i < b);
    const unlabelled = tags.filter((t) => {
      if (!['input', 'select', 'textarea'].includes(t.tag)) return false;
      if (t.tag === 'input' && ['hidden', 'submit', 'button', 'reset', 'image'].includes(t.attrs.type?.toLowerCase())) return false;
      return !LABEL_ATTRS.some((a) => t.attrs[a]) && !(t.attrs.id && forIds.has(t.attrs.id)) && !insideLabel(t.index);
    });
    const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].filter(
      (m) => !/\baria-label(ledby)?\s*=\s*["'][^"']+/i.test(m[1]) && !/\btitle\s*=\s*["'][^"']+/i.test(m[1]) && !stripTags(m[2]),
    );
    const desc = [...unlabelled.map((t) => `<${t.tag}${t.attrs.id ? ` id="${t.attrs.id}"` : ''}>`), ...buttons.map((m) => `<button${m[1]}>`)];
    assert.deepEqual(desc, [], `unlabelled controls: ${desc.join(', ')}`);
  });

  check('no inline event handlers', () => {
    const bad = tags.flatMap((t) => Object.keys(t.attrs).filter((a) => /^on[a-z]+$/.test(a)).map((a) => `<${t.tag} ${a}>`));
    assert.deepEqual(bad, [], `inline handlers: ${bad.join(', ')}`);
  });

  check('scripts are type="module"', () => {
    const ok = ['module', 'application/ld+json', 'importmap'];
    const bad = tags.filter((t) => t.tag === 'script' && !ok.includes(t.attrs.type)).map((t) => t.attrs.src ?? '(inline)');
    assert.deepEqual(bad, [], `non-module scripts: ${bad.join(', ')}`);
  });
}
