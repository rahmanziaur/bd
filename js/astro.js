// Pure astronomy for the night-sky view (no DOM). Angles in degrees unless noted.
// Sun and Moon: Meeus, "Astronomical Algorithms" 2nd ed., ch. 25 (low precision) and ch. 47 (main terms).
// Planets: JPL "Approximate Positions of the Planets" (Standish), Keplerian elements valid 1800–2050.
// Accuracy: Moon ≈ 0.05°, Sun ≈ 0.01°, planets ≈ 0.1°: ample for a naked-eye or small-telescope view.

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const sin = (d) => Math.sin(d * D2R), cos = (d) => Math.cos(d * D2R), tan = (d) => Math.tan(d * D2R);
const asin = (x) => Math.asin(Math.max(-1, Math.min(1, x))) * R2D, atan2 = (y, x) => Math.atan2(y, x) * R2D;
export const norm360 = (d) => ((d % 360) + 360) % 360;

export const KAABA = [39.826206, 21.422487]; // lon, lat
export const BST_OFFSET_H = 6; // Bangladesh Standard Time, UTC+6, no daylight saving

/** Julian Day (UT) of a JS Date. */
export const julianDay = (date) => date.getTime() / 86400000 + 2440587.5;
const centuries = (jd) => (jd - 2451545.0) / 36525;

/** Greenwich mean sidereal time (Meeus 12.4). */
export function gmst(jd) {
  const T = centuries(jd);
  return norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000);
}

/** Mean obliquity of the ecliptic (Meeus 22.2). */
const obliquity = (T) => 23.439291 - 0.0130042 * T;

export function eclToEq(lon, lat, eps) {
  return {
    ra: norm360(atan2(sin(lon) * cos(eps) - tan(lat) * sin(eps), cos(lon))),
    dec: asin(sin(lat) * cos(eps) + cos(lat) * sin(eps) * sin(lon)),
  };
}

/** Precess J2000 equatorial coordinates to the equinox of date (Meeus 21.2–21.4). */
export function precess(ra, dec, jd) {
  const T = centuries(jd);
  const zeta = (2306.2181 * T + 0.30188 * T * T) / 3600, z = (2306.2181 * T + 1.09468 * T * T) / 3600, th = (2004.3109 * T - 0.42665 * T * T) / 3600;
  const A = cos(dec) * sin(ra + zeta), B = cos(th) * cos(dec) * cos(ra + zeta) - sin(th) * sin(dec), C = sin(th) * cos(dec) * cos(ra + zeta) + cos(th) * sin(dec);
  return { ra: norm360(atan2(A, B) + z), dec: asin(C) };
}

/** Equatorial (of date) → horizontal for an observer. Azimuth from north through east. */
export function toHorizontal(ra, dec, jd, lat, lon) {
  const H = norm360(gmst(jd) + lon - ra);
  const alt = asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(H));
  const az = norm360(atan2(-sin(H) * cos(dec), cos(lat) * sin(dec) - sin(lat) * cos(dec) * cos(H)));
  return { alt, az };
}

/** Atmospheric refraction to add to a true altitude (Sæmundsson, Meeus 16.4), degrees. */
export const refraction = (alt) => (alt < -1.5 ? 0 : 1.02 / tan(alt + 10.3 / (alt + 5.11)) / 60);

// ---- Sun (Meeus ch. 25, apparent of date) ----
export function sun(jd) {
  const T = centuries(jd);
  const L0 = 280.46646 + 36000.76983 * T, M = 357.52911 + 35999.05029 * T, e = 0.016708634 - 0.000042037 * T;
  const C = (1.914602 - 0.004817 * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
  const R = (1.000001018 * (1 - e * e)) / (1 + e * cos(M + C)); // AU
  const om = 125.04 - 1934.136 * T;
  const lon = norm360(L0 + C - 0.00569 - 0.00478 * sin(om));
  const eps = obliquity(T) + 0.00256 * cos(om);
  return { ...eclToEq(lon, 0, eps), lon, distKm: R * 149597870.7, radius: atan2(696000, R * 149597870.7) };
}

// ---- Moon (Meeus ch. 47, largest terms) ----
// [D, M, M', F, Σl (1e-6 deg), Σr (1e-3 km)]
const MOON_LR = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968], [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149], [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733], [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0], [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210], [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824], [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403], [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056], [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
];
// [D, M, M', F, Σb (1e-6 deg)]
const MOON_B = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324], [2, 0, 1, 1, 4200],
];

/** Geocentric Moon: apparent ecliptic lon/lat of date, RA/Dec, distance (km), angular radius. */
export function moon(jd) {
  const T = centuries(jd);
  const Lp = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T;
  const Mp = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T, E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.29 * T, A3 = 313.45 + 481266.484 * T;
  let sl = 0, sr = 0, sb = 0;
  for (const [d, m, mp, f, l, r] of MOON_LR) {
    const arg = d * D + m * M + mp * Mp + f * F, e = Math.abs(m) === 1 ? E : m ? E * E : 1;
    sl += l * e * sin(arg);
    sr += r * e * cos(arg);
  }
  for (const [d, m, mp, f, b] of MOON_B) sb += b * (Math.abs(m) === 1 ? E : 1) * sin(d * D + m * M + mp * Mp + f * F);
  sl += 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2);
  sb += -2235 * sin(Lp) + 382 * sin(A3) + 175 * sin(A1 - F) + 175 * sin(A1 + F) + 127 * sin(Lp - Mp) - 115 * sin(Lp + Mp);
  const om = 125.04452 - 1934.136261 * T;
  const lon = norm360(Lp + sl / 1e6 - 0.00478 * sin(om)), lat = sb / 1e6, distKm = 385000.56 + sr / 1000;
  return { ...eclToEq(lon, lat, obliquity(T) + 0.00256 * cos(om)), lon, lat, distKm, radius: asin(1737.4 / distKm) };
}

/** Moon phase: illuminated fraction 0..1, elongation, and whether waxing. */
export function moonPhase(jd) {
  const s = sun(jd), m = moon(jd);
  const elong = Math.acos(cos(m.lat) * cos(m.lon - s.lon)) * R2D;
  const i = atan2(s.distKm * sin(elong), m.distKm - s.distKm * cos(elong)); // phase angle (Meeus 48.3)
  return { fraction: (1 + cos(i)) / 2, elongation: elong, waxing: norm360(m.lon - s.lon) < 180, age: norm360(m.lon - s.lon) / 12.19 };
}

/** Time (JD) when the Moon–Sun longitude difference reaches `target` (0 new, 180 full) near jd0. */
export function findPhase(jd0, target) {
  const f = (jd) => ((norm360(moon(jd).lon - sun(jd).lon - target) + 180) % 360) - 180;
  let jd = jd0;
  for (let i = 0; i < 12; i++) jd -= f(jd) / 12.19; // Newton step with the mean synodic rate (deg/day)
  return jd;
}

/** Next (dir = 1) or previous (dir = −1) new or full moon from jd. */
export function nextPhase(jd, target, dir = 1) {
  const now = norm360(moon(jd).lon - sun(jd).lon - target);
  const days = dir > 0 ? (360 - now) / 12.19 : -now / 12.19;
  let t = findPhase(jd + days, target);
  if (dir > 0 && t <= jd) t = findPhase(t + 29.53, target);
  if (dir < 0 && t >= jd) t = findPhase(t - 29.53, target);
  return t;
}

// ---- Planets (JPL approximate Keplerian elements, J2000 ecliptic) ----
// [a, e, I, L, ϖ, Ω] and their rates per century
const ELEMENTS = {
  mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};
// Equatorial radius (km) and typical brightness for drawing
export const PLANETS = {
  mercury: { r: 2440, mag: 0 }, venus: { r: 6052, mag: -4.2 }, mars: { r: 3396, mag: 0.5 }, jupiter: { r: 71492, mag: -2.3 },
  saturn: { r: 60268, mag: 0.6 }, uranus: { r: 25559, mag: 5.7 }, neptune: { r: 24764, mag: 7.8 },
};

function helio(name, T) {
  const [el, rate] = ELEMENTS[name];
  const [a, e, I, L, w, O] = el.map((v, i) => v + rate[i] * T);
  const M = norm360(L - w);
  let E = M + R2D * e * sin(M);
  for (let i = 0; i < 8; i++) E -= (E - R2D * e * sin(E) - M) / (1 - e * cos(E));
  const xp = a * (cos(E) - e), yp = a * Math.sqrt(1 - e * e) * sin(E), om = w - O;
  return [
    (cos(om) * cos(O) - sin(om) * sin(O) * cos(I)) * xp + (-sin(om) * cos(O) - cos(om) * sin(O) * cos(I)) * yp,
    (cos(om) * sin(O) + sin(om) * cos(O) * cos(I)) * xp + (-sin(om) * sin(O) + cos(om) * cos(O) * cos(I)) * yp,
    sin(om) * sin(I) * xp + cos(om) * sin(I) * yp,
  ];
}

/** Geocentric planet: RA/Dec of date, distance (AU), angular radius. */
export function planet(name, jd) {
  const T = centuries(jd);
  const p = helio(name, T), e = helio('earth', T);
  const [x, y, z] = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
  const dist = Math.hypot(x, y, z);
  const eq = eclToEq(atan2(y, x), asin(z / dist), 23.43928); // J2000 ecliptic → equator
  return { ...precess(eq.ra, eq.dec, jd), distAu: dist, radius: atan2(PLANETS[name].r, dist * 149597870.7), helioAu: Math.hypot(...p) };
}

/** Topocentric altitude correction for the Moon's parallax (≈1° at the horizon). */
export const parallax = (alt, distKm) => -asin((6378.14 / distKm) * cos(alt));

// ---- Hijri calendar (approximate, by predicted crescent visibility) ----
// Reference: the conjunction of 2024-07-05 began Muharram 1446.
const REF_NEW_MOON = 2460497.456, SYNODIC = 29.530588853;

/** Local sunset (JD) on the civil date of `jd` at lat/lon, by bisection on the Sun's altitude. */
export function sunsetJd(dateJd, lat, lon) {
  const noon = Math.floor(dateJd + 0.5) - 0.5 + 0.5 - lon / 360; // local solar noon, UT
  const alt = (jd) => { const s = sun(jd); return toHorizontal(s.ra, s.dec, jd, lat, lon).alt + 0.833; };
  let a = noon, b = noon + 0.5;
  for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (alt(m) > 0) a = m; else b = m; }
  return (a + b) / 2;
}

/**
 * Crescent judged visible at sunset if the Moon is at least 5° up, 10° from the Sun and 18 h old —
 * a simple rule in the spirit of Danjon/Yallop that tracks Bangladesh's announced starts within ±1 day.
 */
export function crescentVisible(sunsetJ, conjJd, lat, lon) {
  if (sunsetJ - conjJd < 0.75) return false;
  const m = moon(sunsetJ), s = sun(sunsetJ);
  const h = toHorizontal(m.ra, m.dec, sunsetJ, lat, lon);
  const elong = Math.acos(cos(m.lat) * cos(m.lon - s.lon)) * R2D;
  return h.alt + parallax(h.alt, m.distKm) >= 5 && elong >= 10;
}

/** Hijri month containing jd: { year, month (1–12), startJd (civil midnight BST of day 1), length, newMoon, fullMoon }. */
export function hijriMonth(jd, lat = 23.81, lon = 90.41) {
  const start = (conj) => {
    let day = Math.floor(conj + 0.5 + BST_OFFSET_H / 24) - 0.5 - BST_OFFSET_H / 24; // BST midnight of conjunction day
    for (let i = 0; i < 4; i++, day += 1) if (crescentVisible(sunsetJd(day + BST_OFFSET_H / 24, lat, lon), conj, lat, lon)) return day + 1;
    return day; // never later than 3 evenings after conjunction
  };
  let conj = findPhase(jd - norm360(moon(jd).lon - sun(jd).lon) / 12.19, 0);
  let s0 = start(conj);
  if (jd < s0) { conj = findPhase(conj - SYNODIC, 0); s0 = start(conj); }
  const nextConj = findPhase(conj + SYNODIC, 0), s1 = start(nextConj);
  if (jd >= s1) return hijriMonth(s1 + 0.01, lat, lon);
  const n = Math.round((conj - REF_NEW_MOON) / SYNODIC);
  return {
    year: 1446 + Math.floor(n / 12), month: (((n % 12) + 12) % 12) + 1, startJd: s0, length: Math.round(s1 - s0),
    newMoon: conj, fullMoon: findPhase(conj + SYNODIC / 2, 180), day: Math.floor(jd - s0) + 1,
  };
}

// ---- vectors for the renderer ----
/** Unit vector (east, north, up) for an azimuth/altitude. */
export const azAltToVec = (az, alt) => [cos(alt) * sin(az), cos(alt) * cos(az), sin(alt)];
export const vecToAzAlt = ([x, y, z]) => ({ az: norm360(atan2(x, y)), alt: asin(z) });
/** Angular separation between two az/alt (or ra/dec) pairs. */
export const separation = (a1, b1, a2, b2) => Math.acos(Math.max(-1, Math.min(1, sin(b1) * sin(b2) + cos(b1) * cos(b2) * cos(a1 - a2)))) * R2D;
