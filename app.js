/* WMA Map — offline field map for Paulding Forest & Sheffield WMAs.
   Map units are the source drawing's units (1 unit = 2 m), y flipped for OpenLayers. */
'use strict';

// ---------- geometry ----------
const W = 11311, H = 15204, LON0 = -85.06, LAT1 = 34.095;
const KX = 111320 * Math.cos(33.96 * Math.PI / 180) / 2, KY = 110574 / 2;
const toMap = (lon, lat) => [(lon - LON0) * KX, H - (LAT1 - lat) * KY];
const toLL = ([x, y]) => [x / KX + LON0, LAT1 - (H - y) / KY];
const EXTENT = [0, 0, W, H];
const MAXZ = 5;
const RES = [16, 8, 4, 2, 1, 0.5];
const SIZES = [1024, 1024, 1024, 1024, 1024, 2048];
const SPAN = 1024; // map units per tile at every level ≥4; derived below for others

function haversine(a, b) { // [lon,lat] → metres
  const R = 6371008, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtDist = (m) => { const ft = m * 3.28084; return ft < 1000 ? Math.round(ft) + ' ft' : (m / 1609.34).toFixed(ft < 52800 ? 2 : 1) + ' mi'; };
const fmtLL = (ll) => ll[1].toFixed(5) + ', ' + ll[0].toFixed(5);
const navUrl = (ll) => 'https://www.google.com/maps/dir/?api=1&destination=' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('wma.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('wma.' + k, JSON.stringify(v)); } catch (e) { toast('Could not save on this device'); } }
};

// ---------- stop the browser from zooming the page ----------
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && !e.target.closest('#sheet')) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });

// ---------- map ----------
const proj = new ol.proj.Projection({ code: 'WMA-PAPER', units: 'pixels', extent: EXTENT });
const grid = new ol.tilegrid.TileGrid({ extent: EXTENT, origin: [0, H], resolutions: RES, tileSizes: SIZES });
const tileSource = new ol.source.TileImage({
  projection: proj, tileGrid: grid, transition: 150,
  tileUrlFunction: (c) => c ? `tiles/${c[0]}/${c[1]}_${c[2]}.webp` : undefined
});
const view = new ol.View({
  projection: proj, center: [W / 2, H / 2], resolution: 16,
  maxResolution: 32, minResolution: 0.06, extent: EXTENT, constrainOnlyCenter: true,
  smoothExtentConstraint: true, smoothResolutionConstraint: true, enableRotation: true
});

const S = ol.style, G = ol.geom;
const trackSrc = new ol.source.Vector(), pinSrc = new ol.source.Vector(), meSrc = new ol.source.Vector();
const PIN_TYPES = {
  stand: { label: 'Stand', color: '#e8590c' },
  truck: { label: 'Truck', color: '#1a73e8' },
  game: { label: 'Game / sign', color: '#8e44ad' },
  home: { label: 'Home', color: '#d62828' },
  pin: { label: 'Pin', color: '#2f5d22' }
};
const pinStyleCache = {};
function pinStyle(f, res) {
  const t = PIN_TYPES[f.get('type')] || PIN_TYPES.pin, name = f.get('name') || '';
  const key = t.color + '|' + name + '|' + (res < 4 ? 1 : 0);
  if (!pinStyleCache[key]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="44" viewBox="0 0 34 44"><path d="M17 43C17 43 3 26 3 16a14 14 0 0 1 28 0c0 10-14 27-14 27z" fill="${t.color}" stroke="#fff" stroke-width="3"/><circle cx="17" cy="16" r="5.5" fill="#fff"/></svg>`;
    pinStyleCache[key] = new S.Style({
      image: new S.Icon({ src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), anchor: [0.5, 1], scale: 0.9 }),
      text: res < 4 && name ? new S.Text({ text: name, offsetY: 14, font: '600 13px system-ui,sans-serif', fill: new S.Fill({ color: '#111' }), stroke: new S.Stroke({ color: '#fff', width: 4 }) }) : undefined
    });
  }
  return pinStyleCache[key];
}
const trackStyle = (f) => [
  new S.Style({ stroke: new S.Stroke({ color: '#fff', width: 7 }) }),
  new S.Style({ stroke: new S.Stroke({ color: f.get('live') ? '#d62828' : '#c2185b', width: 4, lineDash: f.get('live') ? undefined : [10, 6] }) })
];

const map = new ol.Map({
  target: 'map', view, controls: [],
  layers: [
    new ol.layer.Tile({ source: tileSource, preload: 2 }),
    new ol.layer.Vector({ source: trackSrc, style: trackStyle }),
    new ol.layer.Vector({ source: meSrc, updateWhileAnimating: true, updateWhileInteracting: true }),
    new ol.layer.Vector({ source: pinSrc, style: pinStyle, declutter: false })
  ],
  interactions: ol.interaction.defaults.defaults({ pinchRotate: true, doubleClickZoom: true, onFocusOnly: false })
    .extend([new ol.interaction.DragRotateAndZoom()])
});
const ease = ol.easing.easeOut;
const fitAll = (dur = 600) => { view.fit(EXTENT, { padding: [80, 16, 90, 16], duration: dur, easing: ease }); if (dur) view.animate({ rotation: 0, duration: dur }); };

// restore view
const sv = store.get('view', null);
if (sv && sv.c) { view.setCenter(sv.c); view.setResolution(sv.r); view.setRotation(sv.rot || 0); } else fitAll(0);
map.on('moveend', () => store.set('view', { c: view.getCenter(), r: view.getResolution(), rot: view.getRotation() }));

// ---------- UI helpers ----------
let toastT;
function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
const statusline = $('statusline');
function setStatus(msg, warn) { statusline.textContent = msg; statusline.classList.toggle('warn', !!warn); }

let sheetOnClose = null;
function openSheet(html, onClose) { $('sheetbody').innerHTML = html; $('sheet').classList.add('show'); $('scrim').classList.add('show'); $('sheet').scrollTop = 0; sheetOnClose = onClose || null; }
function closeSheet() { $('sheet').classList.remove('show'); $('scrim').classList.remove('show'); const f = sheetOnClose; sheetOnClose = null; if (f) f(); }
$('scrim').addEventListener('click', closeSheet);

// ---------- compass + scale ----------
const compass = $('compass'), needle = compass.querySelector('svg');
compass.onclick = () => view.animate({ rotation: 0, duration: 400, easing: ease });
function updateScale() {
  const mpp = view.getResolution() * 2, maxPx = 110, ft = mpp * 3.28084 * maxPx, nice = [1, 2, 5];
  let label, px;
  const pick = (v) => { let b = Math.pow(10, Math.floor(Math.log10(v))), best = b; for (const n of nice) if (n * b <= v) best = n * b; return best; };
  if (ft < 2640) { const b = pick(ft); px = b / (mpp * 3.28084); label = b + ' ft'; }
  else { const b = pick(ft / 5280); px = b * 1609.34 / mpp; label = b + (b === 1 ? ' mile' : ' miles'); }
  $('scalebar').style.width = Math.round(px) + 'px'; $('scaletxt').textContent = label;
}

// ---------- crosshair ----------
const crossBtn = $('cross-btn');
crossBtn.onclick = () => {
  const on = crossBtn.getAttribute('aria-pressed') !== 'true';
  crossBtn.setAttribute('aria-pressed', String(on)); $('cross').hidden = !on;
  if (on) toast('Tap the crosshair button again to hide it'), updateCross(); else setStatus(defaultStatus());
};
function updateCross() {
  if ($('cross').hidden) return;
  const ll = toLL(view.getCenter());
  let s = fmtLL(ll);
  if (me.ll) s += ' · ' + fmtDist(haversine(me.ll, ll)) + ' from you';
  setStatus(s);
}
statusline.parentElement.addEventListener('click', () => {
  if ($('cross').hidden) return;
  const ll = toLL(view.getCenter());
  openSheet(`<h2>Crosshair</h2><p class="mono">${fmtLL(ll)}</p>
    <div class="row"><a class="btn primary" target="_blank" rel="noopener" href="${navUrl(ll)}">Navigate here</a>
    <button class="btn" id="xpin">Drop pin here</button><button class="btn" id="xcopy">Copy</button></div>`);
  $('xpin').onclick = () => { closeSheet(); newPin(view.getCenter()); };
  $('xcopy').onclick = () => copyText(fmtLL(ll));
});
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (e) { toast(t, 4000); } }

map.on('postrender', () => {
  updateScale();
  const rot = view.getRotation();
  needle.style.transform = `rotate(${rot}rad)`;
  compass.style.opacity = Math.abs(rot) > 0.01 ? 1 : 0.8;
  updateCross();
});

// ---------- my location ----------
const me = { ll: null, acc: null, heading: null, watch: null, mode: 'off' }; // off | on | follow
const meDot = new ol.Feature(), meAcc = new ol.Feature();
meAcc.setStyle(new S.Style({ fill: new S.Fill({ color: 'rgba(26,115,232,.14)' }), stroke: new S.Stroke({ color: 'rgba(26,115,232,.5)', width: 1 }) }));
// Heading cone: a wedge fanning out from the dot in the direction the phone points.
const CONE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
  <defs><radialGradient id="g" cx="80" cy="80" r="76" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#1a73e8" stop-opacity=".75"/><stop offset=".55" stop-color="#1a73e8" stop-opacity=".35"/><stop offset="1" stop-color="#1a73e8" stop-opacity="0"/></radialGradient></defs>
  <path d="M80 80 L${80 - 76 * Math.sin(Math.PI / 7.2)} ${80 - 76 * Math.cos(Math.PI / 7.2)} A76 76 0 0 1 ${80 + 76 * Math.sin(Math.PI / 7.2)} ${80 - 76 * Math.cos(Math.PI / 7.2)} Z" fill="url(#g)"/></svg>`;
const coneImg = new S.Icon({ src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(CONE_SVG), anchor: [0.5, 0.5], rotateWithView: true, scale: 1 });
const coneStyle = new S.Style({ image: coneImg });
const dotStyle = new S.Style({ image: new S.Circle({ radius: 9, fill: new S.Fill({ color: '#1a73e8' }), stroke: new S.Stroke({ color: '#fff', width: 3 }) }) });
function meStyle() {
  if (me.heading == null) return [dotStyle];
  coneImg.setRotation(me.heading * Math.PI / 180);
  return [coneStyle, dotStyle];
}
meDot.setStyle(meStyle);
const locBtn = $('locate');
function setMode(m) { me.mode = m; locBtn.dataset.mode = m; locBtn.setAttribute('aria-label', m === 'off' ? 'Show my location' : m === 'follow' ? 'Following you, tap to stop' : 'Center on me'); }
locBtn.onclick = () => {
  askHeading(); // retry the compass on every tap until it is running
  if (me.mode === 'off') { startLocation(); setMode('follow'); askHeading(); }
  else if (me.mode === 'on') { setMode('follow'); if (me.ll) view.animate({ center: toMap(...me.ll), resolution: Math.min(view.getResolution(), 1.2), duration: 500, easing: ease }); }
  else { stopLocation(); setMode('off'); }
};
map.on('pointerdrag', () => { if (me.mode === 'follow') setMode('on'); });
function startLocation() {
  if (!('geolocation' in navigator)) { toast('This browser has no GPS access'); return; }
  setStatus('Finding you…');
  me.watch = navigator.geolocation.watchPosition(onPos, (err) => {
    const msg = err.code === 1 ? 'Location is blocked. Allow it for this site in your phone settings.' : 'No GPS fix yet. Step into the open and wait a moment.';
    setStatus(msg, true); if (err.code === 1) { stopLocation(); setMode('off'); }
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  acquireWakeLock();
}
function stopLocation() {
  if (me.watch != null) navigator.geolocation.clearWatch(me.watch);
  me.watch = null; me.ll = null; meSrc.clear(); setStatus(defaultStatus());
  if (!rec.on) releaseWakeLock();
}
function onPos(p) {
  const first = !me.ll;
  me.ll = [p.coords.longitude, p.coords.latitude]; me.acc = p.coords.accuracy;
  const c = toMap(...me.ll);
  meDot.setGeometry(new G.Point(c)); meAcc.setGeometry(new G.Circle(c, me.acc / 2));
  if (!meSrc.getFeatures().length) meSrc.addFeatures([meAcc, meDot]);
  const inside = c[0] >= 0 && c[0] <= W && c[1] >= 0 && c[1] <= H;
  if (!inside) setStatus('You are outside this map (' + fmtDist(distToMap(c)) + ' away)', true);
  else if ($('cross').hidden) setStatus('GPS ±' + Math.round(me.acc * 3.28084) + ' ft' + (rec.on ? ' · recording' : ''));
  if (me.mode === 'follow' && inside) view.animate({ center: c, duration: first ? 600 : 300, resolution: first ? Math.min(view.getResolution(), 1.2) : undefined });
  if (rec.on) recordPoint(p);
}
function distToMap(c) { const dx = Math.max(0, -c[0], c[0] - W), dy = Math.max(0, -c[1], c[1] - H); return Math.hypot(dx, dy) * 2; }

// compass heading from the phone's magnetometer
let compassHeading = null, headingAsked = false;
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') { if (e.webkitCompassHeading < 0) return; h = e.webkitCompassHeading; }
  else if (e.absolute && typeof e.alpha === 'number') h = (360 - e.alpha) % 360;
  if (h == null) return;
  const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  const target = (h + so + 360) % 360;
  // smooth out magnetometer jitter, taking the short way around 0/360
  if (compassHeading == null) compassHeading = target;
  else { let d = ((target - compassHeading + 540) % 360) - 180; compassHeading = (compassHeading + d * 0.25 + 360) % 360; }
  me.heading = compassHeading; lastHeadingAt = Date.now();
  if (!headingFrame) headingFrame = requestAnimationFrame(() => { headingFrame = 0; meDot.changed(); });
}
let headingFrame = 0, lastHeadingAt = 0, compassListening = false;
// If the compass goes quiet, drop the cone instead of leaving it frozen.
setInterval(() => { if (me.heading != null && Date.now() - lastHeadingAt > 2500) { me.heading = null; compassHeading = null; meDot.changed(); } }, 1000);
function askHeading() {
  if (compassListening) return; headingAsked = true;
  const DOE = window.DeviceOrientationEvent;
  if (!DOE) return;
  const listen = () => {
    if (compassListening) return; compassListening = true;
    setTimeout(() => { if (!lastHeadingAt) toast('No compass reading from this phone yet. Try waving it in a figure-8.', 4000); }, 4000);
    window.addEventListener('deviceorientationabsolute', onOrient, true); // Android: true compass heading
    window.addEventListener('deviceorientation', onOrient, true);         // iPhone: webkitCompassHeading
  };
  if (typeof DOE.requestPermission === 'function') {
    // iPhone asks the user; some Android builds expose this too and just resolve.
    DOE.requestPermission().then(r => { if (r === 'granted') listen(); else toast('Compass blocked. The dot will still show, without the direction cone.', 3500); }).catch(listen);
  } else listen();
}

// keep the screen awake while locating or recording
let wakeLock = null;
async function acquireWakeLock() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => wakeLock = null); } } catch (e) {} }
function releaseWakeLock() { try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (me.watch != null || rec.on)) acquireWakeLock(); });

// ---------- pins ----------
let pins = store.get('pins', []);
function renderPins() {
  pinSrc.clear();
  pinSrc.addFeatures(pins.map(p => { const f = new ol.Feature({ geometry: new G.Point(toMap(p.lon, p.lat)), name: p.name, type: p.type }); f.setId(p.id); return f; }));
}
renderPins();
function savePins() { store.set('pins', pins); renderPins(); }

function typeButtons(sel) {
  return '<div class="types">' + Object.entries(PIN_TYPES).map(([k, t]) => `<button type="button" data-t="${k}" aria-pressed="${k === sel}"><span class="dot" style="background:${t.color}"></span>${t.label}</button>`).join('') + '</div>';
}
function wireTypes(cb) { document.querySelectorAll('.types button').forEach(b => b.onclick = () => { document.querySelectorAll('.types button').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); cb(b.dataset.t); }); }

function newPin(coord) {
  const ll = toLL(coord); let type = 'stand';
  openSheet(`<h2>New pin</h2><p class="mono note">${fmtLL(ll)}</p>
    <input type="text" id="pname" placeholder="Name (e.g. Ridge stand)" maxlength="40" autocomplete="off">
    ${typeButtons(type)}
    <div class="row"><button class="btn primary" id="psave">Save pin</button><button class="btn" id="pcancel">Cancel</button></div>`);
  wireTypes(t => type = t);
  $('psave').onclick = () => {
    const name = $('pname').value.trim() || PIN_TYPES[type].label;
    pins.push({ id: 'p' + Date.now(), name, type, lon: ll[0], lat: ll[1], t: Date.now() }); savePins(); closeSheet(); toast('Pin saved');
  };
  $('pcancel').onclick = closeSheet;
}
function showPin(id) {
  const p = pins.find(x => x.id === id); if (!p) return;
  const ll = [p.lon, p.lat], t = PIN_TYPES[p.type] || PIN_TYPES.pin;
  const dist = me.ll ? `<p><b>${fmtDist(haversine(me.ll, ll))}</b> from you, bearing ${Math.round(bearing(me.ll, ll))}°</p>` : '';
  openSheet(`<h2><span class="dot" style="display:inline-block;vertical-align:-1px;background:${t.color}"></span> ${esc(p.name)}</h2>
    <p class="mono note">${fmtLL(ll)}</p>${dist}
    <div class="row"><a class="btn primary" target="_blank" rel="noopener" href="${navUrl(ll)}">Navigate</a>
    <button class="btn" id="pcopy">Copy coords</button><button class="btn" id="pedit">Rename</button><button class="btn danger" id="pdel">Delete</button></div>`);
  $('pcopy').onclick = () => copyText(fmtLL(ll));
  $('pdel').onclick = () => { if ($('pdel').dataset.sure) { pins = pins.filter(x => x.id !== id); savePins(); closeSheet(); toast('Pin deleted'); } else { $('pdel').dataset.sure = 1; $('pdel').textContent = 'Tap again to delete'; } };
  $('pedit').onclick = () => {
    let type = p.type;
    $('sheetbody').innerHTML = `<h2>Edit pin</h2><input type="text" id="pname" value="${esc(p.name)}" maxlength="40">${typeButtons(type)}<div class="row"><button class="btn primary" id="psave">Save</button></div>`;
    wireTypes(t => type = t);
    $('psave').onclick = () => { p.name = $('pname').value.trim() || p.name; p.type = type; savePins(); closeSheet(); };
  };
}
function bearing(a, b) { const r = Math.PI / 180, y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r), x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r); return (Math.atan2(y, x) / r + 360) % 360; }

map.on('singleclick', (e) => {
  const f = map.forEachFeatureAtPixel(e.pixel, f => f, { layerFilter: l => l.getSource() === pinSrc, hitTolerance: 8 });
  if (f) showPin(f.getId());
});

// long-press to drop a pin
(() => {
  let timer = null, start = null, pointers = 0;
  const vp = map.getViewport();
  vp.addEventListener('pointerdown', (e) => {
    pointers++; if (pointers > 1) { clearTimeout(timer); return; }
    start = [e.clientX, e.clientY];
    const coord = map.getEventCoordinate(e);
    timer = setTimeout(() => { timer = null; if (navigator.vibrate) navigator.vibrate(30); newPin(coord); }, 550);
  });
  vp.addEventListener('pointermove', (e) => { if (timer && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) { clearTimeout(timer); timer = null; } });
  const up = () => { pointers = Math.max(0, pointers - 1); clearTimeout(timer); timer = null; };
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up); vp.addEventListener('pointerleave', up);
  vp.addEventListener('contextmenu', e => e.preventDefault());
})();

// ---------- tracks ----------
let tracks = store.get('tracks', []);
const rec = { on: false, pts: [], start: 0, dist: 0, feat: null, tick: null };
const recBtn = $('rec');
function renderTracks() {
  trackSrc.clear();
  tracks.filter(t => t.show !== false && t.pts.length > 1).forEach(t => trackSrc.addFeature(new ol.Feature({ geometry: new G.LineString(t.pts.map(p => toMap(p[0], p[1]))) })));
  if (rec.feat) trackSrc.addFeature(rec.feat);
}
renderTracks();
recBtn.onclick = () => {
  if (!rec.on) {
    rec.on = true; rec.pts = []; rec.dist = 0; rec.start = Date.now();
    rec.feat = new ol.Feature({ geometry: new G.LineString([]), live: true }); trackSrc.addFeature(rec.feat);
    recBtn.setAttribute('aria-pressed', 'true'); $('trackbox').hidden = false;
    if (me.mode === 'off') { startLocation(); setMode('follow'); askHeading(); }
    acquireWakeLock();
    rec.tick = setInterval(updateRecBox, 1000); updateRecBox();
    toast('Recording. Keep this screen open.');
    store.set('recDraft', { start: rec.start, pts: [] });
  } else {
    rec.on = false; clearInterval(rec.tick); recBtn.setAttribute('aria-pressed', 'false'); $('trackbox').hidden = true;
    if (rec.pts.length > 1) {
      const d = new Date(rec.start);
      tracks.push({ id: 't' + rec.start, name: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), pts: rec.pts, dist: rec.dist, ms: Date.now() - rec.start, show: true });
      store.set('tracks', tracks); toast('Track saved: ' + fmtDist(rec.dist));
    } else toast('Track too short to save');
    rec.feat = null; store.set('recDraft', null); renderTracks();
    if (me.watch == null) releaseWakeLock();
  }
};
function recordPoint(p) {
  if (p.coords.accuracy > 40) return; // skip poor fixes
  const pt = [+p.coords.longitude.toFixed(6), +p.coords.latitude.toFixed(6)];
  const last = rec.pts[rec.pts.length - 1];
  if (last) { const d = haversine(last, pt); if (d < 4) return; rec.dist += d; }
  rec.pts.push(pt); rec.feat.getGeometry().appendCoordinate(toMap(pt[0], pt[1]));
  if (rec.pts.length % 5 === 0) store.set('recDraft', { start: rec.start, pts: rec.pts, dist: rec.dist });
}
function updateRecBox() {
  const s = Math.floor((Date.now() - rec.start) / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  $('trkdist').textContent = fmtDist(rec.dist);
  $('trktime').textContent = (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
}
// recover a track that was cut off (phone died, app closed)
(() => { const d = store.get('recDraft', null); if (d && d.pts && d.pts.length > 1) { const dt = new Date(d.start); tracks.push({ id: 't' + d.start, name: 'Recovered ' + dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), pts: d.pts, dist: d.dist || 0, ms: 0, show: true }); store.set('tracks', tracks); store.set('recDraft', null); renderTracks(); } })();

// ---------- offline ----------
const TILE_CACHE = 'wma-tiles-v1';
let tileList = null;
async function getTileList() { if (!tileList) tileList = await fetch('tiles.json').then(r => r.json()); return tileList; }
async function offlineCount() {
  if (!('caches' in window)) return null;
  const c = await caches.open(TILE_CACHE); return (await c.keys()).length;
}
async function downloadAll(onProg) {
  const list = await getTileList(), c = await caches.open(TILE_CACHE);
  const have = new Set((await c.keys()).map(r => new URL(r.url).pathname.split('/tiles/')[1]));
  const todo = list.files.filter(f => !have.has(f));
  let done = list.files.length - todo.length, failed = 0;
  onProg(done, list.files.length);
  const worker = async () => { while (todo.length) { const f = todo.shift(); try { const r = await fetch('tiles/' + f, { cache: 'no-cache' }); if (!r.ok) throw 0; await c.put('tiles/' + f, r); } catch (e) { failed++; } done++; onProg(done, list.files.length); } };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) {} }
  return failed;
}

// ---------- menu ----------
$('menu').onclick = async () => {
  const n = await offlineCount().catch(() => null);
  const list = await getTileList().catch(() => null);
  const total = list ? list.files.length : 0, mb = list ? Math.round(list.bytes / 1e6) : 0;
  const ready = n != null && total && n >= total;
  const offlineHtml = n == null ? '<p class="note">This browser cannot store the map for offline use.</p>' :
    ready ? `<p><b>Saved on this phone.</b> The whole map works with no signal.</p><button class="btn" id="dl">Re-check map</button>` :
    `<p>Save the full map (${mb} MB) to this phone so it works with no signal. Do this on Wi-Fi.</p>
     <div class="progress"><div id="dlbar" style="width:${total ? Math.round(n / total * 100) : 0}%"></div></div>
     <p class="note" id="dltxt">${n} of ${total} map pieces saved</p><button class="btn primary block" id="dl">Save map for offline</button>`;
  const pinItems = pins.length ? pins.slice().reverse().map(p => {
    const t = PIN_TYPES[p.type] || PIN_TYPES.pin, d = me.ll ? fmtDist(haversine(me.ll, [p.lon, p.lat])) : '';
    return `<button class="item" data-pin="${p.id}"><span class="dot" style="background:${t.color}"></span><span class="grow"><b>${esc(p.name)}</b><div class="sub">${t.label}${d ? ' · ' + d : ''}</div></span></button>`;
  }).join('') : '<p class="note">No pins yet. Long-press anywhere on the map to drop one.</p>';
  const trackItems = tracks.length ? tracks.slice().reverse().map(t => `<div class="item"><span class="grow"><b>${esc(t.name)}</b><div class="sub">${fmtDist(t.dist)}${t.ms ? ' · ' + Math.round(t.ms / 60000) + ' min' : ''}</div></span>
      <button class="btn" data-tshow="${t.id}">${t.show === false ? 'Show' : 'Hide'}</button><button class="btn" data-tgo="${t.id}">View</button><button class="btn danger" data-tdel="${t.id}">✕</button></div>`).join('') : '<p class="note">No tracks yet. Tap the squiggle button to record where you walk.</p>';
  openSheet(`
    <h2>WMA Map</h2>
    <h3>Offline</h3>${offlineHtml}
    <h3>Pins</h3><div class="list">${pinItems}</div>
    <h3>Tracks</h3><div class="list">${trackItems}</div>
    <h3>Jump to</h3><div class="row"><button class="btn" id="jall">Whole map</button><button class="btn" id="jpf">Paulding Forest</button><button class="btn" id="jsh">Sheffield</button></div>
    <h3>Legend</h3>${legendHtml()}
    <h3>Tips</h3><p class="note">Long-press to drop a pin. Pinch to zoom, twist two fingers to rotate, double-tap to zoom in. The location button cycles: follow me, then off. Tap the compass to point north up.</p>
    <p class="note">Map data: Georgia DNR Wildlife Resources Division WMA layers and Paulding County GIS, November 2026. Property lines cover Paulding County only. This is not a survey; posted signs and purple paint take priority. Your pins and tracks stay on this phone.</p>`);
  const dl = $('dl');
  if (dl) dl.onclick = async () => {
    dl.disabled = true; dl.textContent = 'Saving…';
    const failed = await downloadAll((d, t) => { const b = $('dlbar'), x = $('dltxt'); if (b) b.style.width = Math.round(d / t * 100) + '%'; if (x) x.textContent = d + ' of ' + t + ' map pieces saved'; });
    dl.disabled = false;
    if (!failed && $('dlbar')) $('dlbar').style.width = '100%';
    if (failed) { dl.textContent = 'Try again'; toast(failed + ' pieces failed. Check your connection and try again.', 4000); }
    else { dl.textContent = 'Saved'; toast('Map saved. It now works with no signal.', 3500); }
  };
  document.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => { const p = pins.find(x => x.id === b.dataset.pin); closeSheet(); view.animate({ center: toMap(p.lon, p.lat), resolution: 0.8, duration: 700, easing: ease }); setTimeout(() => showPin(p.id), 750); });
  document.querySelectorAll('[data-tshow]').forEach(b => b.onclick = () => { const t = tracks.find(x => x.id === b.dataset.tshow); t.show = t.show === false; store.set('tracks', tracks); renderTracks(); b.textContent = t.show === false ? 'Show' : 'Hide'; });
  document.querySelectorAll('[data-tgo]').forEach(b => b.onclick = () => { const t = tracks.find(x => x.id === b.dataset.tgo); closeSheet(); const g = new G.LineString(t.pts.map(p => toMap(p[0], p[1]))); view.fit(g, { padding: [90, 70, 90, 30], duration: 700, maxZoom: 5.5 }); if (t.show === false) { t.show = true; store.set('tracks', tracks); renderTracks(); } });
  document.querySelectorAll('[data-tdel]').forEach(b => b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete?'; return; } tracks = tracks.filter(x => x.id !== b.dataset.tdel); store.set('tracks', tracks); renderTracks(); b.closest('.item').remove(); });
  $('jall').onclick = () => { closeSheet(); fitAll(); };
  $('jpf').onclick = () => { closeSheet(); view.fit([1000, 0, 7600, 13300], { duration: 700, padding: [80, 16, 90, 16] }); };
  $('jsh').onclick = () => { closeSheet(); view.fit([6200, 13150, 8050, 14900], { duration: 700, padding: [80, 16, 90, 16] }); };
};
function legendHtml() {
  const r = (sw, t) => `<div class="r"><span class="sw" style="${sw}"></span>${t}</div>`;
  return '<div class="legend">' +
    r('background:rgba(95,154,74,.3)', 'WMA land (public hunting)') +
    r('background:repeating-linear-gradient(45deg,#fbf7ee 0 4px,rgba(192,57,43,.55) 4px 6px);outline:1px solid #c0392b', 'Inside the boundary but NOT WMA') +
    r('background:repeating-linear-gradient(90deg,#e8590c 0 10px,transparent 10px 14px);height:4px', 'WMA boundary') +
    r('border:1px solid #8a8172', 'Property line, with acres') +
    r('background:repeating-linear-gradient(90deg,#7b4b1e 0 8px,transparent 8px 11px);height:4px', 'WMA road, open or seasonal') +
    r('background:repeating-linear-gradient(90deg,#b8865a 0 3px,transparent 3px 7px);height:3px', 'WMA road, no vehicles') +
    r('background:#2e9e44;flex-basis:14px', 'Gate open (as listed by DNR)') +
    r('background:#d62828;flex-basis:14px', 'Gate closed') +
    r('background:#1f5fbf;flex-basis:14px;border-radius:3px', 'WMA parking') +
    r('background:repeating-linear-gradient(90deg,#d62828 0 100%);height:4px', 'Track being recorded') +
    '</div>';
}

function defaultStatus() { return me.ll ? 'GPS ±' + Math.round(me.acc * 3.28084) + ' ft' : 'Long-press the map to drop a pin'; }

// ---------- service worker ----------
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  // When an app update installs, reload once so the new version shows (never mid-recording).
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !rec.on && !window.__reloaded) { window.__reloaded = true; location.reload(); } });
}
offlineCount().then(n => getTileList().then(l => { if (n != null && n < l.files.length && navigator.onLine) setTimeout(() => toast('Open the menu and tap "Save map for offline" before you head out', 4500), 1500); })).catch(() => {});
