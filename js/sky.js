// Entry point for sky.html: the night sky over a place in Bangladesh, drawn on a canvas.
// Stereographic projection centred on the view (as planetariums use): circles stay circles, so the Sun and
// Moon are drawn at their true angular size. All astronomy is in astro.js; data in data/sky/.
import * as A from './astro.js';
import { esc, toast, setupShare, parseHash } from './ui.js';
import { bearingDeg, compass } from './geo-util.js';

const $ = (s) => document.querySelector(s);
const D2R = Math.PI / 180;
const BD = { minLat: 20.5, maxLat: 26.7, minLon: 88, maxLon: 92.7 };
const MODES = { eye: { fov: 90, min: 20, max: 140, limit: 6 }, scope: { fov: 3, min: 0.25, max: 12, limit: 6.5 } };
const SKYQ = { city: 3.8, town: 4.8, village: 6.0 }; // naked-eye limiting magnitude under each sky
const COMPASS_BN = { N: 'উত্তর', E: 'পূর্ব', S: 'দক্ষিণ', W: 'পশ্চিম' };
const STORE = 'bdciv.sky.v1';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const fmtDeg = (d) => `${Math.round(d)}°`;
const pad = (n) => String(n).padStart(2, '0');

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

/** B−V colour index → star colour (approximate black-body tint). */
function starColour(bv) {
  if (bv == null) return '#fff';
  const t = Math.max(-0.4, Math.min(2, bv));
  if (t < 0) return '#bcd2ff';
  if (t < 0.4) return '#e6eeff';
  if (t < 0.8) return '#fff6e0';
  if (t < 1.3) return '#ffd9a0';
  return '#ffb27a';
}

async function main() {
  const [starData, conData, names, cities, prefs] = await Promise.all([
    fetch('data/sky/stars.json').then((r) => r.json()),
    fetch('data/sky/constellations.json').then((r) => r.json()),
    fetch('data/sky/names.json').then((r) => r.json()),
    fetch('data/geo/cities.geojson').then((r) => r.json()).catch(() => ({ features: [] })),
    Promise.resolve(load(STORE, {})),
  ]);
  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#sky-stage');
  const starNames = new Map(starData.names.list.map((n) => [n.hr, n]));
  const body = (k) => names.bodies[k];

  // ---- state ----
  const now = new Date();
  const bstNow = new Date(now.getTime() + A.BST_OFFSET_H * 3600e3);
  const link = parseHash(location.hash);
  const st = {
    lon: link.at?.lon ?? 90.4125, lat: link.at?.lat ?? 23.8103, place: link.at ? null : 'Dhaka',
    date: link.params.d ?? bstNow.toISOString().slice(0, 10),
    minutes: Number(link.params.t ?? 180), // minutes after 18:00 BST
    az: Number(link.params.az ?? 180), alt: Number(link.params.alt ?? 35),
    mode: link.params.m === 'scope' ? 'scope' : 'eye', fov: Number(link.params.fov) || 90,
    sky: prefs.sky ?? 'town', clouds: prefs.clouds ?? true, labels: prefs.labels ?? true,
    playing: false, measure: [], measuring: false, selected: null,
  };
  if (!link.params.t) { // open on the current night when it is night now
    const h = bstNow.getUTCHours() + bstNow.getUTCMinutes() / 60;
    if (h >= 18) st.minutes = Math.round((h - 18) * 60);
    else if (h < 6) { st.minutes = Math.round((h + 6) * 60); st.date = new Date(bstNow.getTime() - 86400e3).toISOString().slice(0, 10); }
  }
  st.fov = Math.max(MODES[st.mode].min, Math.min(MODES[st.mode].max, st.fov));
  const jdNow = () => A.julianDay(new Date(Date.parse(`${st.date}T18:00:00Z`) - A.BST_OFFSET_H * 3600e3 + st.minutes * 60e3));

  // ---- sky model for the current time and place (recomputed only when they change) ----
  let model = null;
  function computeModel() {
    const jd = jdNow();
    const hor = (ra, dec) => {
      const h = A.toHorizontal(ra, dec, jd, st.lat, st.lon);
      return { ...h, alt: h.alt + A.refraction(h.alt) };
    };
    const stars = new Float32Array(starData.stars.length * 4); // x, y, z, apparent alt
    starData.stars.forEach(([ra, dec], i) => {
      const p = A.precess(ra, dec, jd), h = hor(p.ra, p.dec), v = A.azAltToVec(h.az, h.alt);
      stars.set([v[0], v[1], v[2], h.alt], i * 4);
    });
    const lines = conData.constellations.map((c) => ({
      c, lines: c.lines.map((l) => l.map(([ra, dec]) => { const h = hor(ra, dec); return A.azAltToVec(h.az, h.alt); })),
      label: (() => { const h = hor(...c.label); return { v: A.azAltToVec(h.az, h.alt), alt: h.alt }; })(),
    }));
    const s = A.sun(jd), sh = hor(s.ra, s.dec);
    const m = A.moon(jd), mh0 = A.toHorizontal(m.ra, m.dec, jd, st.lat, st.lon);
    const mAlt = mh0.alt + A.parallax(mh0.alt, m.distKm);
    const mh = { az: mh0.az, alt: mAlt + A.refraction(mAlt) };
    const phase = A.moonPhase(jd);
    const north = (ra, dec) => { const h = hor(ra, dec + 0.5); return A.azAltToVec(h.az, h.alt); }; // celestial north, for orientation
    const bodies = [
      { key: 'sun', type: 'Star', ra: s.ra, dec: s.dec, ...sh, v: A.azAltToVec(sh.az, sh.alt), radius: s.radius, mag: -26.7, distKm: s.distKm },
      { key: 'moon', type: 'Moon', ra: m.ra, dec: m.dec, ...mh, v: A.azAltToVec(mh.az, mh.alt), radius: m.radius, mag: -12.7 * phase.fraction, distKm: m.distKm, phase, northV: north(m.ra, m.dec) },
      ...Object.keys(A.PLANETS).map((k) => {
        const p = A.planet(k, jd), h = hor(p.ra, p.dec);
        return { key: k, type: 'Planet', ra: p.ra, dec: p.dec, ...h, v: A.azAltToVec(h.az, h.alt), radius: p.radius, mag: A.PLANETS[k].mag, distAu: p.distAu };
      }),
    ];
    const hijri = A.hijriMonth(jd, st.lat, st.lon);
    model = { jd, stars, lines, bodies, sun: bodies[0], moon: bodies[1], hijri, qibla: bearingDeg([st.lon, st.lat], A.KAABA) };
  }

  // ---- camera ----
  let W = 0, H = 0, dpr = 1, S = 1, cam = null;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }
  function camera() {
    st.alt = Math.max(-40, Math.min(89.5, st.alt));
    const f = A.azAltToVec(st.az, st.alt);
    const r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
    S = (Math.max(W, H) / 2) / (2 * Math.tan((st.fov * D2R) / 4));
    cam = { f, r, u };
  }
  /** Unit vector → screen {x, y, k} (k = local scale), or null when behind the viewer. */
  function proj(v) {
    const c = dot(v, cam.f);
    if (c < -0.6) return null;
    const k = 2 / (1 + c);
    return { x: W / 2 + k * dot(v, cam.r) * S, y: H / 2 - k * dot(v, cam.u) * S, k, c };
  }
  function unproj(x, y) {
    const px = (x - W / 2) / S, py = (H / 2 - y) / S, rho = Math.hypot(px, py);
    if (!rho) return cam.f;
    const c = 2 * Math.atan(rho / 2), s = Math.sin(c) / rho;
    return unit(cam.f.map((f, i) => Math.cos(c) * f + s * (px * cam.r[i] + py * cam.u[i])));
  }
  const onScreen = (p, m = 40) => p && p.x > -m && p.x < W + m && p.y > -m && p.y < H + m;

  // ---- drawing ----
  const silhouette = (az) => { // deterministic village tree line, degrees above the horizon
    const a = az * D2R;
    return Math.max(0, 0.9 + 0.7 * Math.sin(a * 7.3 + 1) + 0.5 * Math.sin(a * 19.1) + 0.6 * Math.max(0, Math.sin(a * 3.1 + 2)) * Math.abs(Math.sin(a * 41)));
  };
  const clouds = Array.from({ length: 16 }, (_, i) => ({
    az: (i * 137.5) % 360, alt: 12 + ((i * 53) % 45), size: 7 + ((i * 29) % 14), puffs: 4 + (i % 4), seed: i,
  }));
  let t0 = performance.now();

  function limitingMag() {
    if (st.mode === 'scope') return MODES.scope.limit;
    let lim = SKYQ[st.sky];
    const sa = model.sun.alt;
    if (sa > -6) lim = Math.min(lim, 0.5); else if (sa > -12) lim = Math.min(lim, 3); else if (sa > -18) lim = Math.min(lim, 5);
    if (model.moon.alt > 0) lim -= 1.2 * model.moon.phase.fraction; // moonlight washes out faint stars
    return lim;
  }

  function skyColour() {
    const sa = model.sun.alt;
    const t = Math.max(0, Math.min(1, (sa + 18) / 18)); // 0 at astronomical night, 1 at sunset
    const top = [3 + 40 * t, 8 + 70 * t, 22 + 120 * t], low = [10 + 120 * t, 18 + 80 * t, 38 + 60 * t];
    const moonGlow = model.moon.alt > 0 ? 10 * model.moon.phase.fraction : 0;
    return { top: `rgb(${top.map((c) => Math.round(c + moonGlow)).join(',')})`, low: `rgb(${low.map((c) => Math.round(c + moonGlow)).join(',')})` };
  }

  function draw(time = performance.now()) {
    if (!model || !W) return;
    camera();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = skyColour(), hz = proj(A.azAltToVec(st.az, 0));
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, sky.top);
    g.addColorStop(Math.max(0.05, Math.min(0.98, (hz?.y ?? H) / H)), sky.low);
    g.addColorStop(1, sky.low);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const lim = limitingMag(), twinkle = !reduced() && st.mode === 'eye', tt = time / 1000;
    // stars, brightest first; faint ones skipped early (sorted by magnitude)
    for (let i = 0; i < starData.stars.length; i++) {
      const mag = starData.stars[i][2];
      if (mag > lim) break;
      const alt = model.stars[i * 4 + 3];
      if (alt < -1) continue;
      const p = proj([model.stars[i * 4], model.stars[i * 4 + 1], model.stars[i * 4 + 2]]);
      if (!onScreen(p, 4)) continue;
      const airmass = 1 / Math.max(0.05, Math.sin((Math.max(alt, 1) + 244 / (165 + 47 * Math.max(alt, 1) ** 1.1)) * D2R));
      const m = mag + 0.25 * (airmass - 1); // extinction near the horizon
      if (m > lim) continue;
      let r = Math.max(0.5, (lim - m) * (st.mode === 'scope' ? 0.55 : 0.42) + 0.4);
      let a = Math.min(1, 0.25 + (lim - m) / 3.5);
      if (twinkle && alt < 50) a *= 0.85 + 0.15 * Math.sin(tt * (3 + (i % 7)) + i);
      ctx.globalAlpha = a;
      ctx.fillStyle = starColour(starData.stars[i][3]);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill();
      if (m < 1.2) { ctx.globalAlpha = a * 0.25; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, 2 * Math.PI); ctx.fill(); }
    }
    ctx.globalAlpha = 1;

    if (st.labels && st.mode === 'eye') drawConstellations();
    for (const b of model.bodies) drawBody(b, lim);
    if (st.labels) drawStarLabels(lim);
    drawMeasure();
    if (st.clouds) drawClouds(tt);
    drawGround();
    if (st.mode === 'scope') drawEyepiece();
    updateCompass();
  }

  function drawConstellations() {
    ctx.save();
    ctx.strokeStyle = 'rgba(150,190,255,.32)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 5]);
    for (const { lines } of model.lines) {
      for (const line of lines) {
        ctx.beginPath();
        let pen = false;
        for (const v of line) {
          const p = v[2] > -0.05 ? proj(v) : null;
          if (!p) { pen = false; continue; }
          if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
          pen = true;
        }
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.font = '11px var(--font, system-ui)';
    ctx.textAlign = 'center';
    for (const { c, label } of model.lines) {
      if (label.alt < 5 || (st.fov > 100 && c.rank > 1)) continue;
      const p = proj(label.v);
      if (!onScreen(p)) continue;
      ctx.fillStyle = 'rgba(160,190,235,.55)';
      ctx.fillText(c.en.toUpperCase(), p.x, p.y);
      if (c.bn) { ctx.font = '11px "Noto Sans Bengali", "Nirmala UI", sans-serif'; ctx.fillText(c.bn, p.x, p.y + 13); ctx.font = '11px system-ui'; }
    }
    ctx.restore();
  }

  function drawStarLabels(lim) {
    const show = st.mode === 'scope' ? 6.5 : st.fov > 100 ? 1.3 : st.fov > 50 ? 2.1 : 3.2;
    ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let i = 0; i < starData.stars.length; i++) {
      const [, , mag, , hr] = starData.stars[i];
      if (mag > Math.min(show, lim)) break;
      const n = starNames.get(hr);
      if (!n || model.stars[i * 4 + 3] < 0) continue;
      const p = proj([model.stars[i * 4], model.stars[i * 4 + 1], model.stars[i * 4 + 2]]);
      if (!onScreen(p, 0)) continue;
      ctx.fillStyle = 'rgba(235,240,255,.8)';
      ctx.fillText(n.en, p.x + 6, p.y - 4);
      if (n.bn) { ctx.fillStyle = 'rgba(240,213,80,.85)'; ctx.font = '12px "Noto Sans Bengali", "Nirmala UI", sans-serif'; ctx.fillText(n.bn, p.x + 6, p.y + 10); ctx.font = '12px system-ui, sans-serif'; }
    }
    ctx.restore();
  }

  /** Screen direction (unit) from point v toward point w, via a tiny step along the great circle. */
  function screenDir(v, w) {
    const t = unit(w.map((x, i) => x - dot(w, v) * v[i]));
    const a = proj(v), b = proj(unit(v.map((x, i) => x + 0.001 * t[i])));
    if (!a || !b) return [1, 0];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  // Approximate near-side maria: [selenographic lat, lon, radius] (degrees). Libration ignored.
  const MARIA = [[33, -16, 17], [28, 17, 10], [8, 31, 11], [17, 59, 7], [-8, 51, 9], [-15, 35, 6], [-21, -17, 10], [18, -57, 22], [-24, -39, 6], [56, 1, 7], [13, 4, 4]];

  function drawBody(b, lim) {
    if (b.alt < -2) return;
    const p = proj(b.v);
    if (!onScreen(p, 200)) return;
    const rTrue = b.radius * D2R * S * p.k; // true angular radius on screen
    const isSunMoon = b.key === 'sun' || b.key === 'moon';
    if (b.type === 'Planet' && b.mag > lim + 1) return;
    ctx.save();
    if (b.key === 'sun') {
      const glow = ctx.createRadialGradient(p.x, p.y, rTrue * 0.5, p.x, p.y, rTrue * 6 + 30);
      glow.addColorStop(0, 'rgba(255,220,140,.9)'); glow.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, rTrue * 6 + 30, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#fff4d6'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(rTrue, 1.5), 0, 2 * Math.PI); ctx.fill();
    } else if (b.key === 'moon') {
      const r = Math.max(rTrue, 1.5);
      const [dx, dy] = screenDir(b.v, model.sun.v); // toward the Sun = bright limb
      const [nx, ny] = screenDir(b.v, b.northV);    // celestial north, for the maria
      const halo = ctx.createRadialGradient(p.x, p.y, r, p.x, p.y, r * 5 + 20);
      halo.addColorStop(0, `rgba(220,230,255,${0.25 * b.phase.fraction})`); halo.addColorStop(1, 'rgba(220,230,255,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(p.x, p.y, r * 5 + 20, 0, 2 * Math.PI); ctx.fill();
      ctx.save(); // moon drawing works in a frame centred on the Moon; restored before the label
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(70,80,95,.55)'; // earthshine
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); ctx.fill();
      // lit part: bright limb toward the Sun, terminator as a half-ellipse
      const f = b.phase.fraction, rx = r * Math.abs(2 * f - 1), sunAng = Math.atan2(dy, dx);
      ctx.rotate(sunAng);
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, -Math.PI / 2, f < 0.5);
      ctx.closePath();
      ctx.fillStyle = '#f2efe4';
      ctx.fill();
      ctx.clip(); // maria only inside the lit part
      ctx.rotate(-sunAng);
      if (r > 6) {
        const up = Math.atan2(ny, nx); // screen angle of lunar north
        ctx.fillStyle = 'rgba(120,120,130,.38)';
        for (const [la, lo, rad] of MARIA) {
          const x = Math.sin(lo * D2R) * Math.cos(la * D2R), y = Math.sin(la * D2R); // orthographic, east = +x
          const ang = up + Math.PI / 2;
          const sx = (x * Math.cos(ang) - y * Math.cos(up)) * r, sy = (x * Math.sin(ang) - y * Math.sin(up)) * r;
          ctx.beginPath(); ctx.arc(sx, sy, (rad / 90) * r, 0, 2 * Math.PI); ctx.fill();
        }
      }
      ctx.restore();
    } else {
      const r = Math.max(rTrue, st.mode === 'scope' ? 1.5 : Math.max(1.2, (2 - b.mag) * 0.8 + 1.6));
      ctx.fillStyle = { mercury: '#d9cbb8', venus: '#fff6d8', mars: '#ff9466', jupiter: '#f3dcb5', saturn: '#f0d79a', uranus: '#bfe9ef', neptune: '#8fb0ff' }[b.key];
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill();
      if (b.key === 'saturn' && rTrue > 3) { ctx.strokeStyle = 'rgba(240,215,154,.8)'; ctx.lineWidth = Math.max(1, rTrue * 0.25); ctx.beginPath(); ctx.ellipse(p.x, p.y, rTrue * 2.2, rTrue * 0.7, -0.4, 0, 2 * Math.PI); ctx.stroke(); }
    }
    if (st.labels && (b.alt > -1)) {
      const n = body(b.key);
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = isSunMoon ? '#fff' : '#ffd98a';
      ctx.textAlign = 'left';
      const off = Math.max(rTrue, 4) + 6;
      ctx.fillText(n.en, p.x + off, p.y - 3);
      if (n.bn) { ctx.font = '12px "Noto Sans Bengali", "Nirmala UI", sans-serif'; ctx.fillStyle = '#f0d550'; ctx.fillText(n.bn, p.x + off, p.y + 11); }
    }
    ctx.restore();
  }

  function drawClouds(tt) {
    const drift = reduced() ? 0 : tt * 0.4; // degrees of azimuth per second
    const moonLit = model.moon.alt > 0 ? 0.35 + 0.5 * model.moon.phase.fraction : 0.2;
    ctx.save();
    for (const c of clouds) {
      for (let k = 0; k < c.puffs; k++) {
        const az = c.az + drift + k * c.size * 0.35, alt = c.alt + Math.sin(c.seed * 3 + k) * c.size * 0.18;
        const p = proj(A.azAltToVec(az, alt));
        if (!onScreen(p, 300)) continue;
        const r = c.size * (0.6 + 0.3 * Math.sin(c.seed + k)) * D2R * S * p.k;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        const shade = Math.round(60 + 90 * moonLit);
        g.addColorStop(0, `rgba(${shade},${shade + 6},${shade + 16},.22)`); g.addColorStop(1, `rgba(${shade},${shade + 6},${shade + 16},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawGround() {
    ctx.save();
    const path = new Path2D();
    const ring = (fn) => { const pts = []; for (let az = 0; az <= 360; az += 2) pts.push(proj(A.azAltToVec(az, fn(az)))); return pts; };
    const top = ring((az) => silhouette(az) * (st.mode === 'scope' ? 0.3 : 1)), mid = ring(() => -25), low = ring(() => -70);
    for (const [a, b] of [[top, mid], [mid, low]]) {
      for (let i = 0; i < a.length - 1; i++) {
        const q = [a[i], a[i + 1], b[i + 1], b[i]];
        if (q.some((p) => !p || p.c < -0.2)) continue;
        path.moveTo(q[0].x, q[0].y); for (const p of q.slice(1)) path.lineTo(p.x, p.y); path.closePath();
      }
    }
    if (st.alt < -10 && st.fov > 60) path.rect(0, H * 0.85, W, H); // looking down: ground fills the bottom
    ctx.fillStyle = model.sun.alt > -6 ? '#0d1a12' : '#050c08';
    ctx.fill(path, 'nonzero');
    // horizon glow line
    ctx.strokeStyle = 'rgba(120,160,140,.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); let pen = false;
    for (const p of top) { if (!p || p.c < -0.2) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
    ctx.stroke();
    // compass points and Qibla on the horizon
    ctx.textAlign = 'center';
    for (const [lab, az] of [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]]) {
      const p = proj(A.azAltToVec(az, -3.5));
      if (!onScreen(p, 0)) continue;
      ctx.font = lab.length === 1 ? '700 15px system-ui' : '600 11px system-ui';
      ctx.fillStyle = lab === 'N' ? '#ff8a8a' : 'rgba(230,235,245,.85)';
      ctx.fillText(lab, p.x, p.y);
      if (COMPASS_BN[lab]) { ctx.font = '11px "Noto Sans Bengali", "Nirmala UI", sans-serif'; ctx.fillStyle = 'rgba(240,213,80,.8)'; ctx.fillText(COMPASS_BN[lab], p.x, p.y + 14); }
    }
    const q = proj(A.azAltToVec(model.qibla, silhouette(model.qibla) + 1.2));
    if (onScreen(q, 0)) {
      ctx.fillStyle = '#111'; ctx.strokeStyle = '#e2b93b'; ctx.lineWidth = 2;
      ctx.fillRect(q.x - 7, q.y - 14, 14, 14); ctx.strokeRect(q.x - 7, q.y - 14, 14, 14);
      ctx.fillStyle = '#e2b93b'; ctx.fillRect(q.x - 7, q.y - 11, 14, 2.5);
      ctx.font = '600 11px system-ui'; ctx.fillStyle = '#3ddc84';
      ctx.fillText(`Qibla ${fmtDeg(model.qibla)}`, q.x, q.y - 20);
      ctx.font = '11px "Noto Sans Bengali", "Nirmala UI", sans-serif'; ctx.fillText('কিবলা', q.x, q.y - 33);
    }
    ctx.restore();
  }

  function drawEyepiece() {
    ctx.save();
    const r = Math.min(W, H) * 0.46;
    ctx.fillStyle = 'rgba(0,0,0,.92)';
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, r, 0, 2 * Math.PI, true); ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(160,180,210,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, r, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(200,210,230,.7)'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(`${st.fov < 1 ? st.fov.toFixed(2) : st.fov.toFixed(1)}° field`, W / 2, H / 2 + r + 16 > H - 100 ? H / 2 - r - 8 : H / 2 + r + 16);
    ctx.restore();
  }

  function drawMeasure() {
    if (st.measure.length < 1) return;
    ctx.save();
    const pts = st.measure.map((o) => proj(o.v));
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    if (pts.length === 2 && pts[0] && pts[1]) { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(pts[1].x, pts[1].y); ctx.stroke(); }
    ctx.setLineDash([]);
    for (const p of pts) if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, 2 * Math.PI); ctx.stroke(); }
    ctx.restore();
  }

  // ---- compass widget ----
  const dial = $('#compass-dial'), qmark = $('#qibla-mark'), headingEl = $('#heading');
  function updateCompass() {
    dial.setAttribute('transform', `rotate(${-st.az})`);
    qmark.setAttribute('transform', `rotate(${model.qibla})`);
    headingEl.textContent = `${compass(st.az)} ${fmtDeg(st.az)}`;
  }

  // ---- render loop: continuous only while something moves ----
  let raf = 0;
  const animating = () => (st.clouds || st.mode === 'eye') && !reduced() || st.playing;
  function loop(t) {
    raf = 0;
    if (st.playing) {
      const dt = Math.min(100, t - t0);
      st.minutes = (st.minutes + dt * 0.02) % 720; // 1 s of real time ≈ 20 min of sky
      $('#time').value = Math.round(st.minutes);
      updateTimeLabel();
      computeModel();
    }
    t0 = t;
    draw(t);
    if (animating() && !document.hidden) raf = requestAnimationFrame(loop);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const refresh = () => { computeModel(); updateLabels(); kick(); };

  // ---- labels in the top bar ----
  function updateTimeLabel() {
    const m = Math.round(st.minutes), h = (18 + Math.floor(m / 60)) % 24;
    $('#time-label').textContent = `${pad(h)}:${pad(m % 60)}`;
  }
  const monthName = (n) => names.months[n - 1];
  function updateLabels() {
    updateTimeLabel();
    $('#place-label').textContent = st.place ?? `${st.lat.toFixed(2)}°N ${st.lon.toFixed(2)}°E`;
    const h = model.hijri, mn = monthName(h.month);
    const dayNum = Math.floor(model.jd - h.startJd) + 1;
    const g = new Date(Date.parse(`${st.date}T00:00Z`));
    $('#date-label').textContent = `${dayNum} ${mn.en} ${h.year} · ${g.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
    canvas.setAttribute('aria-label', `Night sky from ${$('#place-label').textContent}, ${$('#date-label').textContent}, ${$('#time-label').textContent}. Facing ${compass(st.az)}, ${Math.round(st.alt)}° up. Moon ${Math.round(model.moon.phase.fraction * 100)}% lit, ${model.moon.alt > 0 ? 'above' : 'below'} the horizon.`);
  }

  // ---- picking ----
  function objectsVisible() {
    const out = [];
    for (const b of model.bodies) if (b.alt > -1 && !(b.key === 'sun' && b.alt < -1)) out.push({ kind: 'body', key: b.key, v: b.v, alt: b.alt, az: b.az, mag: b.mag, name: body(b.key), b });
    starData.stars.forEach(([, , mag, , hr], i) => {
      const n = starNames.get(hr), alt = model.stars[i * 4 + 3];
      if (n && alt > 0) out.push({ kind: 'star', hr, v: [model.stars[i * 4], model.stars[i * 4 + 1], model.stars[i * 4 + 2]], alt, az: A.vecToAzAlt([model.stars[i * 4], model.stars[i * 4 + 1], model.stars[i * 4 + 2]]).az, mag, name: n });
    });
    return out.filter((o) => o.kind !== 'body' || o.key !== 'neptune' || st.mode === 'scope');
  }
  function pick(x, y) {
    let best = null, bestD = 22;
    for (const o of objectsVisible()) {
      const p = proj(o.v);
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { best = o; bestD = d; }
    }
    if (best) return best;
    // otherwise the nearest catalogue star
    const v = unproj(x, y);
    let bi = -1, bc = Math.cos(1.5 * D2R * (st.fov / 60));
    for (let i = 0; i < starData.stars.length && starData.stars[i][2] <= limitingMag(); i++) {
      const c = model.stars[i * 4] * v[0] + model.stars[i * 4 + 1] * v[1] + model.stars[i * 4 + 2] * v[2];
      if (c > bc) { bc = c; bi = i; }
    }
    if (bi < 0) return null;
    const [, , mag, , hr] = starData.stars[bi], sv = [model.stars[bi * 4], model.stars[bi * 4 + 1], model.stars[bi * 4 + 2]];
    return { kind: 'star', hr, v: sv, alt: model.stars[bi * 4 + 3], az: A.vecToAzAlt(sv).az, mag, name: starNames.get(hr) ?? { en: `HR ${hr}` } };
  }

  // ---- info card ----
  const info = $('#info');
  function showInfo(o) {
    st.selected = o;
    const n = o.name;
    const rows = [['Direction', `${compass(o.az)} · ${fmtDeg(o.az)}`], ['Height', o.alt > 0 ? `${fmtDeg(o.alt)} above horizon` : 'below the horizon']];
    if (o.kind === 'star') rows.push(['Brightness', `magnitude ${o.mag.toFixed(1)}`]);
    if (o.b?.key === 'moon') {
      const ph = o.b.phase;
      rows.push(['Phase', `${Math.round(ph.fraction * 100)}% lit, ${ph.waxing ? 'waxing' : 'waning'}`], ['Size', `${(o.b.radius * 120).toFixed(1)}′ across`], ['Distance', `${Math.round(o.b.distKm).toLocaleString('en-GB')} km`]);
    } else if (o.b?.key === 'sun') rows.push(['Size', `${(o.b.radius * 120).toFixed(1)}′ across`]);
    else if (o.b) rows.push(['Distance', `${o.b.distAu.toFixed(2)} AU`], ['Disc', `${(o.b.radius * 7200).toFixed(1)}″ across`]);
    info.innerHTML = `<h2 id="info-title">${esc(n.en)} ${n.bn ? `<span class="bn" lang="bn">${esc(n.bn)}</span>` : ''}</h2>
      <div class="muted small">${esc(o.kind === 'star' ? 'Star' : o.b.type)}</div>
      <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <div class="btns"><button type="button" class="btn" data-act="centre">Centre</button><button type="button" class="btn" data-act="scope">🔭 Telescope</button><button type="button" class="btn" data-act="close" aria-label="Close">×</button></div>`;
    info.hidden = false;
  }
  info.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act || !st.selected) return;
    if (act === 'close') { info.hidden = true; st.selected = null; return; }
    lookAt(st.selected.az, st.selected.alt);
    if (act === 'scope') setMode('scope', Math.max(0.5, (st.selected.b?.radius ?? 0.1) * 8));
  });

  // ---- direction between two objects ----
  function describePair(a, b) {
    const sep = A.separation(a.az, a.alt, b.az, b.alt);
    const daz = ((b.az - a.az + 540) % 360) - 180, dalt = b.alt - a.alt;
    const side = Math.abs(daz) < 3 ? '' : daz > 0 ? 'to the right' : 'to the left';
    const vert = Math.abs(dalt) < 3 ? '' : dalt > 0 ? 'higher' : 'lower';
    const fists = sep / 10;
    return { sep, fists, text: `${b.name.en} is ${fmtDeg(sep)} from ${a.name.en} — about ${fists < 0.75 ? 'half a fist' : `${Math.round(fists * 2) / 2} fist${fists >= 1.25 ? 's' : ''}`} at arm's length${side || vert ? `, ${[side, vert].filter(Boolean).join(' and ')}` : ''}. Face ${compass(b.az)} to see ${b.name.en}.` };
  }

  // ---- interaction ----
  const pts = new Map();
  let drag = null, pinch = null, moved = false;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { drag = { x: e.clientX, y: e.clientY, az: st.az, alt: st.alt }; moved = false; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: st.fov }; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()];
      setFov(pinch.fov * pinch.d / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
      moved = true;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) { moved = true; canvas.classList.add('dragging'); }
    const degPerPx = st.fov / Math.max(W, H);
    st.az = A.norm360(drag.az - dx * degPerPx);
    st.alt = drag.alt + dy * degPerPx;
    kick();
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size) return;
    canvas.classList.remove('dragging');
    if (!moved && e.type === 'pointerup') {
      const r = canvas.getBoundingClientRect();
      onTap(pick(e.clientX - r.left, e.clientY - r.top));
    }
    drag = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); setFov(st.fov * Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (e) => {
    const step = st.fov / 12;
    const k = { ArrowLeft: () => { st.az = A.norm360(st.az - step); }, ArrowRight: () => { st.az = A.norm360(st.az + step); }, ArrowUp: () => { st.alt += step; }, ArrowDown: () => { st.alt -= step; }, '+': () => setFov(st.fov / 1.3), '=': () => setFov(st.fov / 1.3), '-': () => setFov(st.fov * 1.3) }[e.key];
    if (k) { e.preventDefault(); k(); kick(); }
  });

  function onTap(o) {
    if (quest.onTap && quest.onTap(o)) return;
    if (st.measuring) {
      if (!o) return;
      st.measure = st.measure.length >= 2 ? [o] : [...st.measure, o];
      hint(st.measure.length === 1 ? `From ${o.name.en}… now tap a second object.` : describePair(st.measure[0], st.measure[1]).text);
      kick();
      return;
    }
    if (o) showInfo(o); else { info.hidden = true; st.selected = null; }
  }
  const hintEl = $('#hint');
  let hintTimer = 0;
  function hint(text, ms = 9000) { hintEl.textContent = text; clearTimeout(hintTimer); if (ms) hintTimer = setTimeout(() => { hintEl.textContent = ''; }, ms); }

  function setFov(f) { st.fov = Math.max(MODES[st.mode].min, Math.min(MODES[st.mode].max, f)); kick(); }
  function lookAt(az, alt, animate = true) {
    const from = { az: st.az, alt: st.alt }, dAz = ((az - from.az + 540) % 360) - 180, dAlt = alt - from.alt;
    if (!animate || reduced()) { st.az = A.norm360(az); st.alt = alt; kick(); return; }
    const t0a = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0a) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      st.az = A.norm360(from.az + dAz * e); st.alt = from.alt + dAlt * e;
      draw(t);
      if (k < 1) requestAnimationFrame(step); else kick();
    };
    requestAnimationFrame(step);
  }
  function setMode(mode, fov) {
    st.mode = mode;
    st.fov = Math.max(MODES[mode].min, Math.min(MODES[mode].max, fov ?? MODES[mode].fov));
    for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === mode;
    kick();
  }
  for (const r of document.querySelectorAll('input[name="mode"]')) r.addEventListener('change', () => setMode(r.value));
  $('#zoom-in').onclick = () => setFov(st.fov / 1.4);
  $('#zoom-out').onclick = () => setFov(st.fov * 1.4);
  $('#compass').onclick = () => { lookAt(model.qibla, 8); hint(`Qibla (Kaaba) is ${fmtDeg(model.qibla)} — ${compass(model.qibla)} from here.`); };
  const toggle = (btn, key) => { btn.setAttribute('aria-pressed', String(st[key])); btn.onclick = () => { st[key] = !st[key]; btn.setAttribute('aria-pressed', String(st[key])); save(STORE, { ...load(STORE, {}), [key]: st[key] }); kick(); }; };
  toggle($('#cloud-btn'), 'clouds');
  toggle($('#label-btn'), 'labels');
  $('#measure-btn').onclick = () => {
    st.measuring = !st.measuring; st.measure = [];
    $('#measure-btn').setAttribute('aria-pressed', String(st.measuring));
    canvas.classList.toggle('picking', st.measuring);
    hint(st.measuring ? 'Tap a star or planet, then another, to see the angle and direction between them.' : '', st.measuring ? 0 : 1);
    kick();
  };
  $('#play-btn').onclick = () => {
    st.playing = !st.playing;
    $('#play-btn').setAttribute('aria-pressed', String(st.playing));
    $('#play-btn').textContent = st.playing ? '❚❚' : '▶';
    kick();
  };
  $('#time').value = st.minutes;
  $('#time').addEventListener('input', (e) => { st.minutes = Number(e.target.value); refresh(); });
  $('#full-btn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else stage.requestFullscreen?.().catch(() => toast('Full screen is not available here.'));
  };
  document.addEventListener('fullscreenchange', () => setTimeout(resize, 50));
  const shareUrl = () => `${location.href.split('#')[0]}#at=${st.lon.toFixed(4)},${st.lat.toFixed(4)}&d=${st.date}&t=${Math.round(st.minutes)}&az=${Math.round(st.az)}&alt=${Math.round(st.alt)}&fov=${+st.fov.toFixed(2)}&m=${st.mode}`;
  setupShare($('#share-btn'), shareUrl);

  // ---- sheets ----
  const sheets = ['place-panel', 'date-panel', 'objects-panel', 'quest-panel'].map((id) => $(`#${id}`));
  const openers = { 'place-panel': '#place-btn', 'date-panel': '#date-btn', 'objects-panel': '#objects-btn', 'quest-panel': '#quest-btn' };
  function openSheet(id, html) {
    for (const s of sheets) if (s.id !== id) { s.hidden = true; $(openers[s.id]).setAttribute('aria-expanded', 'false'); }
    const el = $(`#${id}`);
    const close = !el.hidden && !html;
    if (close) { el.hidden = true; $(openers[id]).setAttribute('aria-expanded', 'false'); return null; }
    el.innerHTML = html;
    el.hidden = false;
    $(openers[id]).setAttribute('aria-expanded', 'true');
    el.querySelector('h2')?.setAttribute('tabindex', '-1');
    el.querySelector('h2')?.focus({ preventScroll: true });
    return el;
  }
  const closeBtn = '<button type="button" class="close" data-close aria-label="Close">×</button>';
  for (const s of sheets) s.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) { s.hidden = true; $(openers[s.id]).setAttribute('aria-expanded', 'false'); $(openers[s.id]).focus(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = sheets.find((s) => !s.hidden);
    if (open) { open.hidden = true; $(openers[open.id]).focus(); } else if (!info.hidden) info.hidden = true;
  });

  // place
  const towns = cities.features.map((f) => f.properties && { ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }).filter(Boolean);
  $('#place-btn').onclick = () => {
    const opt = (c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`;
    const el = openSheet('place-panel', `<h2 id="place-title">Where are you? ${closeBtn}</h2>
      <label class="field">Town<select id="town"><option value="">Choose…</option>
        <optgroup label="Divisional cities">${towns.filter((c) => c.kind === 'capital' || c.kind === 'division').map(opt).join('')}</optgroup>
        <optgroup label="District towns">${towns.filter((c) => c.kind === 'district').map(opt).join('')}</optgroup>
        <optgroup label="Upazila towns">${towns.filter((c) => c.kind === 'upazila').sort((a, b) => a.name.localeCompare(b.name)).map(opt).join('')}</optgroup></select></label>
      <div class="row"><label class="field">Latitude °N<input type="number" id="lat" step="0.0001" min="20.5" max="26.7" value="${st.lat.toFixed(4)}"></label>
      <label class="field">Longitude °E<input type="number" id="lon" step="0.0001" min="88" max="92.7" value="${st.lon.toFixed(4)}"></label></div>
      <div class="btns"><button type="button" class="btn alt" id="set-place">Go</button><button type="button" class="btn" id="geo">⌖ My location</button></div>
      <p class="muted-note">Qibla from here: ${fmtDeg(model.qibla)} (${compass(model.qibla)}). Your location is used only in this page.</p>`);
    if (!el) return;
    el.querySelector('#town').onchange = (e) => {
      const c = towns.find((t) => t.id === e.target.value);
      if (c) setPlace(c.lat, c.lon, c.name);
    };
    el.querySelector('#set-place').onclick = () => {
      const la = Number(el.querySelector('#lat').value), lo = Number(el.querySelector('#lon').value);
      if (!(la >= BD.minLat && la <= BD.maxLat && lo >= BD.minLon && lo <= BD.maxLon)) { toast('Please choose a point inside Bangladesh (20.5–26.7°N, 88–92.7°E).'); return; }
      setPlace(la, lo, null);
    };
    el.querySelector('#geo').onclick = () => {
      if (!navigator.geolocation) { toast('Location is not available in this browser.'); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        const { latitude: la, longitude: lo } = p.coords;
        setPlace(la, lo, null);
        if (!(la >= BD.minLat && la <= BD.maxLat && lo >= BD.minLon && lo <= BD.maxLon)) toast('You are outside Bangladesh — showing your sky anyway.');
      }, () => toast('Location permission was not given.'), { timeout: 10000 });
    };
  };
  function setPlace(lat, lon, name) {
    st.lat = lat; st.lon = lon; st.place = name;
    refresh();
    $('#place-panel').hidden = true;
    $('#place-btn').setAttribute('aria-expanded', 'false');
  }

  // date: Hijri month grid with Amavasya / Purnima
  const bstDateOf = (jd) => new Date((jd - 2440587.5) * 86400e3 + A.BST_OFFSET_H * 3600e3).toISOString().slice(0, 10);
  const moonIcon = (f, waxing) => {
    const rx = 6 * Math.abs(2 * f - 1), sweep = waxing ? 1 : 0;
    return `<svg class="moon-ico" viewBox="-7 -7 14 14" aria-hidden="true"><circle r="6" fill="#3a4450"/><path d="M0,-6 A6,6 0 0 ${sweep} 0,6 A${rx},6 0 0 ${f > 0.5 ? sweep : 1 - sweep} 0,-6" fill="#f2efe4"/></svg>`;
  };
  let viewMonth = null;
  function renderMonth(el) {
    const h = viewMonth, mn = monthName(h.month);
    const cur = Math.floor(model.jd - model.hijri.startJd) + 1;
    const newDay = Math.floor(h.newMoon + A.BST_OFFSET_H / 24 + 0.5), fullDay = Math.floor(h.fullMoon + A.BST_OFFSET_H / 24 + 0.5);
    const days = Array.from({ length: h.length }, (_, i) => {
      const jd = h.startJd + i, date = bstDateOf(jd + 0.5), ph = A.moonPhase(jd + 0.5 + 14 / 24 - A.BST_OFFSET_H / 24);
      const dn = Math.floor(jd + 0.5 + A.BST_OFFSET_H / 24 + 0.5);
      const cls = dn === fullDay ? ' full' : dn === newDay ? ' new' : '';
      const isCur = h.startJd === model.hijri.startJd && i + 1 === cur;
      return `<button type="button" class="hday${cls}" data-date="${date}"${isCur ? ' aria-current="date"' : ''} aria-label="${i + 1} ${esc(mn.en)}, ${date}">${moonIcon(ph.fraction, ph.waxing)}<b>${i + 1}</b><small>${date.slice(8)}/${date.slice(5, 7)}</small></button>`;
    }).join('');
    el.querySelector('#month-body').innerHTML = `
      <div class="hijri-head"><button type="button" class="btn" data-m="-1" aria-label="Previous month">‹</button>
        <strong>${esc(mn.en)} ${h.year}${mn.bn ? ` · <span lang="bn">${esc(mn.bn)}</span>` : ''}</strong>
        <button type="button" class="btn" data-m="1" aria-label="Next month">›</button></div>
      <div class="hijri-grid">${days}</div>
      <div class="btns"><button type="button" class="btn big" data-phase="new">● Amavasya <span lang="bn">অমাবস্যা</span></button>
        <button type="button" class="btn big" data-phase="full">○ Purnima <span lang="bn">পূর্ণিমা</span></button></div>
      <label class="field">Or pick a date<input type="date" id="greg" value="${st.date}"></label>
      <p class="muted-note">Hijri dates are predicted from where the new crescent should be visible at sunset here. Bangladesh's
        actual dates follow the National Moon Sighting Committee and can differ by a day.</p>`;
  }
  $('#date-btn').onclick = () => {
    viewMonth = model.hijri;
    const el = openSheet('date-panel', `<h2 id="date-title">Moon month ${closeBtn}</h2><div id="month-body"></div>`);
    if (!el) return;
    renderMonth(el);
    el.onclick = (e) => {
      const m = e.target.closest('[data-m]'), d = e.target.closest('[data-date]'), ph = e.target.closest('[data-phase]');
      if (m) { viewMonth = A.hijriMonth(viewMonth.startJd + (Number(m.dataset.m) > 0 ? viewMonth.length + 1 : -2), st.lat, st.lon); renderMonth(el); }
      if (d) { st.date = d.dataset.date; refresh(); renderMonth(el); }
      if (ph) {
        const jd = ph.dataset.phase === 'new' ? viewMonth.newMoon : viewMonth.fullMoon;
        const local = new Date((jd - 2440587.5) * 86400e3 + A.BST_OFFSET_H * 3600e3);
        const hh = local.getUTCHours();
        st.date = (hh < 12 ? new Date(local.getTime() - 86400e3) : local).toISOString().slice(0, 10); // the night that contains it
        st.minutes = ph.dataset.phase === 'full' ? 180 : 30;
        $('#time').value = st.minutes;
        refresh();
        const target = ph.dataset.phase === 'full' ? model.moon : model.sun;
        lookAt(target.az, Math.max(8, target.alt + 5));
        hint(ph.dataset.phase === 'full'
          ? `Purnima (full moon): ${local.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} BST. The Moon rises as the Sun sets.`
          : `Amavasya (new moon): ${local.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} BST. The Moon is beside the Sun and cannot be seen.`);
        renderMonth(el);
      }
    };
    el.querySelector('#month-body').addEventListener('change', (e) => { if (e.target.id === 'greg' && e.target.value) { st.date = e.target.value; refresh(); viewMonth = model.hijri; renderMonth(el); } });
  };

  // what's up
  $('#objects-btn').onclick = () => {
    const list = objectsVisible().filter((o) => o.alt > 0).sort((a, b) => a.mag - b.mag).slice(0, 24);
    const el = openSheet('objects-panel', `<h2 id="objects-title">In the sky now ${closeBtn}</h2>
      <ul class="obj-list">${list.map((o, i) => `<li><button type="button" data-i="${i}"><span>${esc(o.name.en)}${o.name.bn ? ` <span lang="bn" class="bn">${esc(o.name.bn)}</span>` : ''}</span><span class="dir">${compass(o.az)} ${fmtDeg(o.alt)}↑</span></button></li>`).join('') || '<li class="muted">Nothing bright is up right now.</li>'}</ul>
      <label class="field" style="margin-top:10px">Sky darkness<select id="skyq">
        <option value="city"${st.sky === 'city' ? ' selected' : ''}>City (Dhaka) — few stars</option>
        <option value="town"${st.sky === 'town' ? ' selected' : ''}>Town</option>
        <option value="village"${st.sky === 'village' ? ' selected' : ''}>Village — dark sky</option></select></label>`);
    if (!el) return;
    el.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { const o = list[Number(b.dataset.i)]; el.hidden = true; $('#objects-btn').setAttribute('aria-expanded', 'false'); lookAt(o.az, o.alt); showInfo(o); } };
    el.querySelector('#skyq').onchange = (e) => { st.sky = e.target.value; save(STORE, { ...load(STORE, {}), sky: st.sky }); kick(); };
  };

  // ---- Sky Quest: challenges for children ----
  const quest = { score: load(STORE, {}).score ?? 0, onTap: null };
  const COMPASS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const c8 = (az) => COMPASS8[Math.round(A.norm360(az) / 45) % 8];
  function newQuestion(el) {
    const vis = objectsVisible().filter((o) => o.alt > 12 && o.mag < 2.2 && o.key !== 'sun');
    quest.onTap = null;
    const body = el.querySelector('#quest-body');
    if (vis.length < 2) { body.innerHTML = '<p>Not enough bright stars are up now. Try later in the night (move the time slider).</p>'; return; }
    const kind = Math.floor(Math.random() * 3);
    const pickOne = () => vis[Math.floor(Math.random() * vis.length)];
    const a = pickOne();
    let b = pickOne(); while (b === a) b = pickOne();
    const nm = (o) => `${esc(o.name.en)}${o.name.bn ? ` (<span lang="bn">${esc(o.name.bn)}</span>)` : ''}`;
    const answer = (ok, msg) => {
      quest.score += ok ? 10 : 0;
      save(STORE, { ...load(STORE, {}), score: quest.score });
      body.insertAdjacentHTML('beforeend', `<p class="${ok ? 'quest-ok' : 'quest-no'}">${ok ? '★ Well done!' : 'Not quite.'} ${esc(msg)}</p><div class="btns"><button type="button" class="btn alt" data-next>Next ›</button></div>`);
      el.querySelector('.quest-score').textContent = quest.score;
      body.querySelectorAll('.quest-opts button').forEach((x) => { x.disabled = true; });
    };
    if (kind === 0) {
      body.innerHTML = `<p class="quest-q">Find ${nm(a)} in the sky and tap it!</p><div class="btns"><button type="button" class="btn" data-hint>Show me the way</button></div>`;
      quest.onTap = (o) => {
        if (!o) return true;
        const ok = A.separation(o.az, o.alt, a.az, a.alt) < Math.max(1.5, st.fov / 25);
        quest.onTap = null;
        answer(ok, ok ? `That is ${a.name.en}.` : `That was ${o.name.en}. ${a.name.en} is ${c8(a.az)}, ${fmtDeg(a.alt)} up.`);
        return true;
      };
      body.onclick = (e) => { if (e.target.closest('[data-hint]')) { hint(`${a.name.en}: face ${c8(a.az)} and look ${fmtDeg(a.alt)} up — about ${Math.round(a.alt / 10)} fists above the horizon.`); } };
    } else if (kind === 1) {
      body.innerHTML = `<p class="quest-q">Which way should you face to see ${nm(a)}?</p><div class="quest-opts">${COMPASS8.map((d) => `<button type="button" class="btn" data-ans="${d}">${d}</button>`).join('')}</div>`;
      body.onclick = (e) => { const x = e.target.closest('[data-ans]'); if (x && !x.disabled) answer(x.dataset.ans === c8(a.az), `${a.name.en} is towards ${c8(a.az)} (${fmtDeg(a.az)}).`); };
    } else {
      const d = describePair(a, b), right = Math.max(1, Math.min(6, Math.round(d.fists)));
      const opts = [...new Set([right, right + 1, Math.max(1, right - 1), right + 2])].sort((x, y) => x - y);
      body.innerHTML = `<p class="quest-q">Hold your fist out at arm's length (one fist ≈ 10°). How many fists from ${nm(a)} to ${nm(b)}?</p>
        <div class="quest-opts">${opts.map((n) => `<button type="button" class="btn" data-ans="${n}">${n}</button>`).join('')}</div>`;
      st.measuring = false; st.measure = [a, b]; kick();
      body.onclick = (e) => { const x = e.target.closest('[data-ans]'); if (x && !x.disabled) answer(Math.abs(Number(x.dataset.ans) - d.fists) <= 0.75, d.text); }; // fists are rough: within ¾ counts
    }
  }
  $('#quest-btn').onclick = () => {
    const el = openSheet('quest-panel', `<h2 id="quest-title">★ Sky quest <span>Score <span class="quest-score">${quest.score}</span> ${closeBtn}</span></h2><div id="quest-body"></div>`);
    if (!el) { quest.onTap = null; st.measure = []; kick(); return; }
    newQuestion(el);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-next]')) { st.measure = []; newQuestion(el); } });
  };

  // ---- start ----
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', kick);
  computeModel();
  updateLabels();
  resize();
  kick();
  if (!link.params.az) { // first view: look toward the Moon if it is up, else south
    const m = model.moon;
    if (m.alt > 5) { st.az = m.az; st.alt = Math.min(60, m.alt + 10); }
  }
  kick();
}

main().catch((err) => {
  console.error(err);
  const p = document.createElement('p');
  p.className = 'sky-hint';
  p.textContent = `The sky could not load: ${err.message}`;
  document.querySelector('#sky-stage')?.appendChild(p);
});
