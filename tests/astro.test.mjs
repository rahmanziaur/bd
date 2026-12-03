import { test } from 'node:test';
import assert from 'node:assert/strict';
import { julianDay, gmst, moon, sun, planet, precess, nextPhase, hijriMonth, toHorizontal, moonPhase, KAABA } from '../js/astro.js';
import { bearingDeg } from '../js/geo-util.js';

const jd = (iso) => julianDay(new Date(iso));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);
const toDate = (j) => new Date((j - 2440587.5) * 86400000);
const bstDate = (j) => new Date((j - 2440587.5) * 86400000 + 6 * 3600000).toISOString().slice(0, 10);

test('sidereal time and Sun match Meeus examples', () => {
  near(gmst(2446895.5), 197.693195, 0.001, 'GMST 1987-04-10 0h (Meeus 12.a)');
  const s = sun(2448908.5); // 1992-10-13 0h TD (Meeus 25.a)
  near(s.ra, 198.38083, 0.01, 'Sun RA');
  near(s.dec, -7.78507, 0.01, 'Sun Dec');
  near(s.radius * 2, 0.533, 0.01, 'Sun apparent diameter ≈ 0.53°');
});

test('Moon matches Meeus example 47.a within 0.05°', () => {
  const m = moon(2448724.5); // 1992-04-12 0h TD
  near(m.lon, 133.162655, 0.05, 'Moon longitude');
  near(m.lat, -3.229126, 0.02, 'Moon latitude');
  near(m.distKm, 368409.7, 150, 'Moon distance');
  near(m.radius * 2, 0.5408, 0.002, 'Moon apparent diameter');
});

test('new and full moons within 15 minutes of published times', () => {
  near(nextPhase(jd('2024-07-01T00:00Z'), 0), jd('2024-07-05T22:57Z'), 15 / 1440, 'new moon 2024-07-05 22:57 UTC');
  near(nextPhase(jd('2024-07-10T00:00Z'), 180), jd('2024-07-21T10:17Z'), 15 / 1440, 'full moon 2024-07-21 10:17 UTC');
  near(nextPhase(jd('2025-01-20T00:00Z'), 0), jd('2025-01-29T12:36Z'), 15 / 1440, 'new moon 2025-01-29 12:36 UTC');
  near(nextPhase(jd('2025-03-20T00:00Z'), 0, -1), jd('2025-02-28T00:45Z'), 15 / 1440, 'previous new moon 2025-02-28 00:45 UTC');
  near(moonPhase(jd('2024-07-21T10:17Z')).fraction, 1, 0.01, 'full at full moon');
});

test('planets: Venus and Mercury stay near the Sun; distances sensible', () => {
  for (const iso of ['2024-01-01', '2025-06-01', '2026-11-30']) {
    const j = jd(`${iso}T00:00Z`), s = sun(j);
    for (const [name, max] of [['mercury', 28.5], ['venus', 47.9]]) {
      const p = planet(name, j);
      const sep = Math.acos(Math.sin(s.dec * Math.PI / 180) * Math.sin(p.dec * Math.PI / 180) + Math.cos(s.dec * Math.PI / 180) * Math.cos(p.dec * Math.PI / 180) * Math.cos((s.ra - p.ra) * Math.PI / 180)) * 180 / Math.PI;
      assert.ok(sep <= max, `${name} elongation ${sep} on ${iso}`);
    }
    near(planet('jupiter', j).helioAu, 5.2, 0.3, 'Jupiter–Sun distance');
  }
  // Jupiter at opposition 2023-11-03: opposite the Sun in RA (≈180° apart)
  const j = jd('2023-11-03T05:00Z');
  near(Math.abs(((planet('jupiter', j).ra - sun(j).ra + 540) % 360) - 180), 180, 3, 'Jupiter opposition');
});

test('precession over 26 years is about 0.333° in RA at RA 0, Dec 0 (46.1″ a year)', () => {
  const p = precess(0, 0, jd('2026-01-01T00:00Z'));
  near(p.ra, (46.1 * 26) / 3600, 0.005, 'precessed RA');
});

test('horizontal coordinates: the Sun sets in the west in Dhaka', () => {
  const j = jd('2025-03-20T12:10Z'); // ≈18:10 BST near the equinox
  const s = sun(j), h = toHorizontal(s.ra, s.dec, j, 23.81, 90.41);
  near(h.az, 270, 3, 'Sun azimuth at equinox sunset');
  near(h.alt, 0, 2, 'Sun near the horizon');
});

test('Hijri months match Bangladesh announcements within a day', () => {
  // Bangladesh: Ramadan 1446 began 2 Mar 2025; Shawwal 1446 (Eid ul-Fitr) 31 Mar 2025; Dhu al-Hijjah 1446 began 29 May 2025.
  const cases = [['2025-03-05', 9, 1446, '2025-03-02'], ['2025-04-05', 10, 1446, '2025-03-31'], ['2025-06-01', 12, 1446, '2025-05-29']];
  for (const [day, month, year, start] of cases) {
    const h = hijriMonth(jd(`${day}T06:00Z`));
    assert.equal(h.month, month, `${day}: month`);
    assert.equal(h.year, year, `${day}: year`);
    const diff = Math.abs((new Date(bstDate(h.startJd)) - new Date(start)) / 86400000);
    assert.ok(diff <= 1, `${day}: predicted start ${bstDate(h.startJd)} vs announced ${start}`);
  }
});

test('Qibla from Dhaka is about 277.5° (west, slightly north)', () => {
  near(bearingDeg([90.4125, 23.8103], KAABA), 277.5, 1, 'Qibla bearing');
});
