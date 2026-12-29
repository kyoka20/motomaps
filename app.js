/* =========================================================
   MotoMaps — Real Photographic Street View Motorcycle Engine
   Powered by KartaView CDN (free, zero-key) + MapLibre Mini-Map
   ========================================================= */

const PRESETS = [
  { name: 'Bandung · Dago', sub: 'Jl. Ir. H. Juanda (Dago), Bandung', lat: -6.8934, lng: 107.6108 },
  { name: 'Singapore · Orchard', sub: 'Orchard Road, Singapore', lat: 1.3048, lng: 103.8318 },
  { name: 'Tokyo · Shibuya', sub: 'Shibuya, Tokyo', lat: 35.6595, lng: 139.7005 },
  { name: 'Paris · Champs-Élysées', sub: 'Avenue des Champs-Élysées, Paris', lat: 48.8708, lng: 2.3045 },
  { name: 'New York · Times Sq', sub: 'Midtown Manhattan, NYC', lat: 40.7580, lng: -73.9855 },
  { name: 'Jakarta · Sudirman', sub: 'Jakarta Pusat', lat: -6.1939, lng: 106.8230 },
  { name: 'London · Westminster', sub: 'Central London, UK', lat: 51.5014, lng: -0.1419 },
  { name: 'Amsterdam · Centraal', sub: 'Amsterdam, Netherlands', lat: 52.3779, lng: 4.8970 }
];

const KV_API = 'https://api.kartaview.org/2.0';
const PM_API = 'https://api.panoramax.xyz/api';
// Storage nodes known to return HTTP 500 on KartaView CDN
const BROKEN_KV_STORAGES = new Set(['storage13', 'storage9']);

const state = {
  mode: 'picker', // 'picker' | 'riding'
  lat: PRESETS[0].lat,
  lng: PRESETS[0].lng,
  bearing: 0,
  speed: 0, // current km/h
  targetSpeed: 60, // user-chosen max/cruise speed km/h
  cruise: true,
  reverseDir: false, // false = +1 along sequence, true = -1
  showCockpit: true,
  audioEnabled: true,
  distanceKm: 0,
  // Street View sequence state
  previewPhoto: null, // nearest photo found in picker
  sequenceId: null,
  photos: [], // array of normalized photo objects in current sequence
  photoIdx: 0,
  frameProgress: 0, // 0..1 interpolation between photos[photoIdx] and next
  panX: 0, // -1..1 user look-around horizontal offset
  lean: 0, // -1..1 motorcycle handlebar lean
  branches: [], // nearby intersecting sequences { label, side, photo, bearing }
  isSwitchingSeq: false,
  // Map learning state
  currentStreet: 'Memuat jalan...',
  currentArea: 'Menentukan wilayah...',
  discoveredStreets: new Map(),
  trail: [],
  lastGeoPos: null,
  lastBranchCheckIdx: -999
};

const keys = { up: false, down: false, left: false, right: false, boost: false };

// Image Preload Cache (URL -> HTMLImageElement)
const imgCache = new Map();
const MAX_CACHE = 45;

function preloadImage(url) {
  if (!url) return null;
  if (imgCache.has(url)) return imgCache.get(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  imgCache.set(url, img);
  if (imgCache.size > MAX_CACHE) {
    const oldestKey = imgCache.keys().next().value;
    imgCache.delete(oldestKey);
  }
  return img;
}

function getPhotoUrl(p) {
  if (!p) return '';
  return p.imageLthUrl || p.imageProcUrl || p.fileurlLTh || p.fileurlProc || '';
}

function normalizeKvPhoto(raw) {
  return {
    provider: 'kartaview',
    id: String(raw.id),
    sequenceId: 'kv:' + String(raw.sequenceId),
    rawSeqId: String(raw.sequenceId),
    sequenceIndex: Number(raw.sequenceIndex || 0),
    storage: String(raw.storage || ''),
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    heading: Number(raw.heading || 0),
    url: getPhotoUrl(raw),
    projection: raw.projection || 'PLANE'
  };
}

function normalizePmFeature(f, idx = 0) {
  const coords = (f.geometry && f.geometry.coordinates) || [0, 0];
  const props = f.properties || {};
  const assets = f.assets || {};
  const url = (assets.sd && assets.sd.href) || (assets.hd && assets.hd.href) || (assets.thumb && assets.thumb.href) || '';
  return {
    provider: 'panoramax',
    id: String(f.id),
    sequenceId: 'pm:' + String(f.collection),
    rawSeqId: String(f.collection),
    sequenceIndex: Number(props['geovisio:rank_in_collection'] || idx),
    lat: Number(coords[1]),
    lng: Number(coords[0]),
    heading: Number(props['view:azimuth'] || 0),
    url,
    projection: props['pers:interior_orientation'] ? 'PLANE' : 'EQUIRECTANGULAR'
  };
}

function probeImageUrl(url, timeoutMs = 4500) {
  return new Promise((resolve) => {
    if (!url) return resolve(false);
    const img = new Image();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) imgCache.set(url, img);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

// =========================================================
// DOM REFERENCES
// =========================================================
const el = {
  pickerMap: document.getElementById('picker-map'),
  pickerUI: document.getElementById('picker-ui'),
  svStage: document.getElementById('sv-stage'),
  svCanvas: document.getElementById('sv-canvas'),
  fxCanvas: document.getElementById('fx-canvas'),
  svLoader: document.getElementById('sv-loader'),
  svLoaderText: document.getElementById('sv-loader-text'),
  cockpit: document.getElementById('cockpit'),
  rideHud: document.getElementById('ride-hud'),
  // Picker
  searchInput: document.getElementById('search-input'),
  searchResults: document.getElementById('search-results'),
  presetsRow: document.getElementById('presets-row'),
  selectedName: document.getElementById('selected-name'),
  selectedCoords: document.getElementById('selected-coords'),
  selectedSvBadge: document.getElementById('selected-sv-badge'),
  svThumbImg: document.getElementById('sv-thumb-img'),
  svThumbStatus: document.getElementById('sv-thumb-status'),
  pickerSpeedSlider: document.getElementById('picker-speed-slider'),
  pickerSpeedVal: document.getElementById('picker-speed-val'),
  btnStart: document.getElementById('btn-start'),
  btnGps: document.getElementById('btn-gps'),
  // Riding HUD
  hudCompass: document.getElementById('hud-compass'),
  hudStreet: document.getElementById('hud-street'),
  hudArea: document.getElementById('hud-area'),
  hudStreetCount: document.getElementById('hud-street-count'),
  hudSpeed: document.getElementById('hud-speed'),
  hudDist: document.getElementById('hud-dist'),
  hudSpeedSlider: document.getElementById('hud-speed-slider'),
  hudMaxSpeedVal: document.getElementById('hud-max-speed-val'),
  turnBar: document.getElementById('turn-bar'),
  infoToast: document.getElementById('info-toast'),
  btnCruise: document.getElementById('btn-cruise'),
  btnReverse: document.getElementById('btn-reverse'),
  btnCockpit: document.getElementById('btn-cockpit'),
  btnNextBranch: document.getElementById('btn-next-branch'),
  btnGsvExternal: document.getElementById('btn-gsv-external'),
  btnAudio: document.getElementById('btn-audio'),
  audioIconOn: document.getElementById('audio-icon-on'),
  audioIconOff: document.getElementById('audio-icon-off'),
  btnChangeStart: document.getElementById('btn-change-start'),
  btnStreetsLog: document.getElementById('btn-streets-log'),
  btnMinimapExpand: document.getElementById('btn-minimap-expand'),
  minimapShell: document.getElementById('minimap-shell'),
  controlsHint: document.getElementById('controls-hint'),
  // Cockpit SVG
  dashSpeed: document.getElementById('dash-speed'),
  dashGear: document.getElementById('dash-gear'),
  dashRpmBar: document.getElementById('dash-rpm-bar'),
  dashLeftInd: document.getElementById('dash-left-ind'),
  dashRightInd: document.getElementById('dash-right-ind'),
  // Touch
  touchControls: document.getElementById('touch-controls'),
  touchLeft: document.getElementById('touch-left'),
  touchRight: document.getElementById('touch-right'),
  touchGas: document.getElementById('touch-gas'),
  touchBrake: document.getElementById('touch-brake'),
  // Modals
  bigmapModal: document.getElementById('bigmap-modal'),
  btnCloseBigmap: document.getElementById('btn-close-bigmap'),
  streetsModal: document.getElementById('streets-modal'),
  streetsList: document.getElementById('streets-list'),
  btnCloseStreets: document.getElementById('btn-close-streets')
};

const svCtx = el.svCanvas.getContext('2d');
const fxCtx = el.fxCanvas.getContext('2d');

function resizeCanvases() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  el.svCanvas.width = Math.floor(window.innerWidth * dpr);
  el.svCanvas.height = Math.floor(window.innerHeight * dpr);
  el.fxCanvas.width = window.innerWidth;
  el.fxCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvases);
resizeCanvases();

// =========================================================
// 1. START PICKER MAP & MINI-MAP (MapLibre GL)
// =========================================================
const pickerMap = new maplibregl.Map({
  container: 'picker-map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [state.lng, state.lat],
  zoom: 15.2,
  pitch: 0,
  attributionControl: { compact: true }
});

pickerMap.on('styleimagemissing', (e) => {
  if (!e.id || pickerMap.hasImage(e.id)) return;
  pickerMap.addImage(e.id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
});

let startMarker = null;
let minimap = null;
let bigmap = null;
let bigmapPlayerMarker = null;

pickerMap.on('load', () => {
  const pin = document.createElement('div');
  pin.className = 'start-pin';
  startMarker = new maplibregl.Marker({ element: pin, draggable: true })
    .setLngLat([state.lng, state.lat])
    .addTo(pickerMap);

  startMarker.on('dragend', () => {
    const ll = startMarker.getLngLat();
    selectStartPoint(ll.lat, ll.lng, null, false);
  });

  // Initial check for default preset
  checkStartStreetView(state.lat, state.lng);
});

pickerMap.on('click', (e) => {
  if (state.mode !== 'picker') return;
  document.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('active'));
  selectStartPoint(e.lngLat.lat, e.lngLat.lng, null, false);
});

function ensureMinimap() {
  if (minimap) {
    minimap.resize();
    return;
  }
  minimap = new maplibregl.Map({
    container: 'minimap',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [state.lng, state.lat],
    zoom: 15.8,
    bearing: state.bearing,
    interactive: false,
    attributionControl: false
  });
  minimap.on('load', () => {
    minimap.addSource('mini-trail', { type: 'geojson', data: makeTrailGeoJSON() });
    minimap.addLayer({
      id: 'mini-trail-line',
      type: 'line',
      source: 'mini-trail',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0284c7', 'line-width': 3.5, 'line-opacity': 0.9 }
    });
  });
}

function makeTrailGeoJSON() {
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: state.trail.length >= 2 ? state.trail : [[state.lng, state.lat], [state.lng, state.lat]]
    }
  };
}

// =========================================================
// 2. DUAL-PROVIDER REAL STREET VIEW ENGINE (PANORAMAX + KARTAVIEW)
// =========================================================
async function searchPanoramaxNearby(lat, lng, limit = 10) {
  for (const delta of [0.0025, 0.009, 0.025]) {
    try {
      const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta).toFixed(5)}`;
      const res = await fetch(`${PM_API}/search?bbox=${bbox}&limit=${limit}`);
      if (!res.ok) continue;
      const json = await res.json();
      const features = (json && json.features) || [];
      if (features.length > 0) {
        return features
          .map((f, i) => normalizePmFeature(f, i))
          .filter((p) => p.url)
          .sort((a, b) => haversineMeters(lat, lng, a.lat, a.lng) - haversineMeters(lat, lng, b.lat, b.lng));
      }
    } catch { /* next radius */ }
  }
  return [];
}

async function searchKartaViewNearby(lat, lng, limit = 15) {
  for (const zoomLevel of [16, 15, 14]) {
    try {
      const url = `${KV_API}/photo/?lat=${lat}&lng=${lng}&zoomLevel=${zoomLevel}&itemsPerPage=${limit}`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      const list = (json && json.result && json.result.data) || [];
      const good = list
        .map(normalizeKvPhoto)
        .filter((p) => p.url && !BROKEN_KV_STORAGES.has(p.storage));
      if (good.length > 0) {
        return good.sort((a, b) => haversineMeters(lat, lng, a.lat, a.lng) - haversineMeters(lat, lng, b.lat, b.lng));
      }
    } catch { /* next zoom */ }
  }
  return [];
}

async function findNearestPhotos(lat, lng, limit = 10, verifyFirst = false) {
  const [pmList, kvList] = await Promise.all([
    searchPanoramaxNearby(lat, lng, limit),
    searchKartaViewNearby(lat, lng, limit)
  ]);

  // Merge and sort by distance to user's target coordinate
  const combined = [...kvList, ...pmList].sort(
    (a, b) => haversineMeters(lat, lng, a.lat, a.lng) - haversineMeters(lat, lng, b.lat, b.lng)
  );

  if (!verifyFirst || combined.length === 0) return combined;

  // Verify that the chosen candidate's image URL genuinely loads (HTTP 200 JPEG)
  const testedSeqs = new Set();
  const verified = [];
  for (const cand of combined) {
    if (testedSeqs.has(cand.sequenceId)) continue;
    testedSeqs.add(cand.sequenceId);
    const ok = await probeImageUrl(cand.url, 4500);
    if (ok) {
      verified.push(cand);
      if (verified.length >= 2) break;
    } else if (cand.provider === 'kartaview' && cand.storage) {
      BROKEN_KV_STORAGES.add(cand.storage);
    }
  }
  return verified;
}

async function loadSequenceAroundPhoto(anchorPhoto) {
  if (anchorPhoto.provider === 'panoramax') {
    try {
      const res = await fetch(`${PM_API}/collections/${anchorPhoto.rawSeqId}/items?limit=150`);
      if (!res.ok) throw new Error('Panoramax collection fetch failed');
      const json = await res.json();
      const features = (json && json.features) || [];
      const photos = features
        .map((f, i) => normalizePmFeature(f, i))
        .filter((p) => p.url && haversineMeters(anchorPhoto.lat, anchorPhoto.lng, p.lat, p.lng) < 25000);
      if (photos.length === 0) return { photos: [anchorPhoto], startIndex: 0 };

      let bestIdx = 0;
      let bestDist = Infinity;
      photos.forEach((p, i) => {
        if (p.id === anchorPhoto.id) { bestIdx = i; bestDist = -1; return; }
        const d = haversineMeters(anchorPhoto.lat, anchorPhoto.lng, p.lat, p.lng);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      });
      return { photos, startIndex: bestIdx };
    } catch {
      return { photos: [anchorPhoto], startIndex: 0 };
    }
  }

  // KartaView sequence
  const seqId = anchorPhoto.rawSeqId;
  const pageSize = 120;
  const targetPage = Math.max(1, Math.floor(anchorPhoto.sequenceIndex / pageSize) + 1);
  try {
    const res = await fetch(`${KV_API}/sequence/${seqId}/photos?itemsPerPage=${pageSize}&page=${targetPage}`);
    if (!res.ok) throw new Error('KartaView sequence fetch failed');
    const json = await res.json();
    const rawList = (json && json.result && json.result.data) || [];
    const photos = rawList
      .map(normalizeKvPhoto)
      .filter((p) => p.url)
      .sort((a, b) => a.sequenceIndex - b.sequenceIndex);

    if (photos.length === 0) return { photos: [anchorPhoto], startIndex: 0 };

    let bestIdx = 0;
    let bestDiff = Infinity;
    photos.forEach((p, i) => {
      const diff = Math.abs(p.sequenceIndex - anchorPhoto.sequenceIndex);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    });
    return { photos, startIndex: bestIdx };
  } catch {
    return { photos: [anchorPhoto], startIndex: 0 };
  }
}

function preloadAhead() {
  if (!state.photos.length) return;
  const step = state.reverseDir ? -1 : 1;
  for (let offset = 0; offset <= 12; offset++) {
    const idx = state.photoIdx + offset * step;
    if (idx >= 0 && idx < state.photos.length) {
      preloadImage(state.photos[idx].url);
    }
  }
}

function computeRoadBearing(idx) {
  const step = state.reverseDir ? -1 : 1;
  const cur = state.photos[idx];
  const nxt = state.photos[idx + step];
  if (cur && nxt) {
    const d = haversineMeters(cur.lat, cur.lng, nxt.lat, nxt.lng);
    if (d > 1.5) return computeBearing(cur.lat, cur.lng, nxt.lat, nxt.lng);
  }
  return cur ? cur.heading || state.bearing : state.bearing;
}

// =========================================================
// 3. START PICKER UI, SEARCH & LIVE PREVIEW
// =========================================================
let previewCheckToken = 0;

function renderPresets() {
  el.presetsRow.innerHTML = '';
  PRESETS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.className = 'preset-chip' + (idx === 0 ? ' active' : '');
    btn.textContent = p.name;
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      selectStartPoint(p.lat, p.lng, p.sub, true);
    });
    el.presetsRow.appendChild(btn);
  });
}

function selectStartPoint(lat, lng, labelOverride, fly = true) {
  state.lat = lat;
  state.lng = lng;
  if (startMarker) startMarker.setLngLat([lng, lat]);
  el.selectedCoords.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  if (labelOverride) {
    el.selectedName.textContent = labelOverride;
    state.currentArea = labelOverride;
  } else {
    el.selectedName.textContent = 'Mencari nama lokasi...';
    reverseGeocode(lat, lng).then((info) => {
      if (info) {
        const display = info.street ? `${info.street} — ${info.area}` : info.area;
        el.selectedName.textContent = display;
        state.currentStreet = info.street || state.currentStreet;
        state.currentArea = info.area;
      }
    });
  }

  if (fly) {
    pickerMap.flyTo({ center: [lng, lat], zoom: 15.6, duration: 800 });
  }
  checkStartStreetView(lat, lng);
}

async function checkStartStreetView(lat, lng) {
  const token = ++previewCheckToken;
  state.previewPhoto = null;
  el.svThumbImg.classList.add('hidden');
  el.svThumbStatus.classList.remove('hidden');
  el.svThumbStatus.textContent = 'Mencari foto...';
  el.selectedSvBadge.className = 'sv-badge checking';
  el.selectedSvBadge.textContent = 'Memeriksa Street View...';
  el.btnStart.disabled = true;

  const list = await findNearestPhotos(lat, lng, 12, true);
  if (token !== previewCheckToken) return;

  if (list.length > 0) {
    state.previewPhoto = list[0];
    el.svThumbImg.src = list[0].url;
    el.svThumbStatus.classList.add('hidden');
    el.svThumbImg.classList.remove('hidden');
    el.selectedSvBadge.className = 'sv-badge ready';
    const srcLabel = list[0].provider === 'panoramax' ? 'Panoramax' : 'KartaView';
    el.selectedSvBadge.textContent = `● Street View Siap (${srcLabel})`;
    el.btnStart.disabled = false;
  } else {
    el.svThumbStatus.textContent = 'Belum ada foto di titik ini';
    el.selectedSvBadge.className = 'sv-badge missing';
    el.selectedSvBadge.textContent = 'Klik kota/jalan lain atau pilih preset';
    el.btnStart.disabled = true;
  }
}

// Search autocomplete (Photon + Nominatim fallback)
let searchDebounce = null;
el.searchInput.addEventListener('input', () => {
  const q = el.searchInput.value.trim();
  clearTimeout(searchDebounce);
  if (q.length < 2) {
    el.searchResults.classList.add('hidden');
    return;
  }
  searchDebounce = setTimeout(() => searchLocation(q), 320);
});

async function searchLocation(query) {
  try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5`);
    if (!res.ok) throw new Error('Photon failed');
    const data = await res.json();
    const items = (data.features || []).map((f) => {
      const p = f.properties || {};
      const title = p.name || p.street || p.city || 'Lokasi';
      const subParts = [p.street, p.district, p.city, p.country].filter(Boolean);
      const uniqueSub = [...new Set(subParts)].filter((s) => s !== title);
      return {
        title,
        sub: uniqueSub.join(', '),
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0]
      };
    });
    renderSearchResults(items);
  } catch {
    el.searchResults.classList.add('hidden');
  }
}

function renderSearchResults(items) {
  if (!items.length) {
    el.searchResults.innerHTML = '<div class="search-item"><div class="search-item-sub">Lokasi tidak ditemukan</div></div>';
    el.searchResults.classList.remove('hidden');
    return;
  }
  el.searchResults.innerHTML = '';
  items.forEach((item) => {
    const div = document.createElement('div');
    div.className = 'search-item';
    div.innerHTML = `<div class="search-item-title">${escapeHtml(item.title)}</div><div class="search-item-sub">${escapeHtml(item.sub)}</div>`;
    div.addEventListener('click', () => {
      el.searchInput.value = item.title;
      el.searchResults.classList.add('hidden');
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('active'));
      selectStartPoint(item.lat, item.lng, item.sub ? `${item.title} — ${item.sub}` : item.title, true);
    });
    el.searchResults.appendChild(div);
  });
  el.searchResults.classList.remove('hidden');
}

el.btnGps.addEventListener('click', () => {
  if (!navigator.geolocation) return;
  el.selectedName.textContent = 'Mencari posisi GPS...';
  navigator.geolocation.getCurrentPosition(
    (pos) => selectStartPoint(pos.coords.latitude, pos.coords.longitude, null, true),
    () => { el.selectedName.textContent = 'Izin GPS ditolak — silakan klik di peta'; }
  );
});

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&zoom=18`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const a = data.address || {};
    const street = a.road || a.pedestrian || a.footway || a.neighbourhood || '';
    const areaParts = [
      a.suburb || a.village || a.city_district,
      a.city || a.town || a.county || a.state,
      a.country
    ].filter(Boolean);
    return {
      street,
      area: [...new Set(areaParts)].slice(0, 3).join(', ') || data.display_name || ''
    };
  } catch {
    return null;
  }
}

// =========================================================
// 4. START RIDING & SWITCHING STREETS
// =========================================================
async function startRide() {
  if (!state.previewPhoto) return;

  state.mode = 'riding';
  state.speed = 0;
  state.cruise = true;
  state.reverseDir = false;
  state.panX = 0;
  state.lean = 0;
  state.distanceKm = 0;
  state.discoveredStreets.clear();
  state.trail = [];
  state.branches = [];

  el.btnCruise.classList.add('active');
  el.btnReverse.classList.remove('active');
  el.hudSpeedSlider.value = state.targetSpeed;
  el.hudMaxSpeedVal.textContent = `${state.targetSpeed} km/h`;
  el.hudStreetCount.textContent = '0';
  el.hudDist.textContent = '0.00 km';

  // Switch views cleanly (hide picker map too so iOS Safari never shows it behind)
  el.pickerUI.classList.add('hidden');
  el.pickerMap.classList.add('hidden');
  el.svStage.classList.remove('hidden');
  el.rideHud.classList.remove('hidden');
  el.cockpit.classList.toggle('hidden', !state.showCockpit);
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
    el.touchControls.classList.remove('hidden');
  }

  ensureMinimap();
  initEngineAudio();

  // Load full street sequence around selected photo
  await activateSequence(state.previewPhoto);

  // Fade hint after 7s
  el.controlsHint.classList.remove('faded');
  clearTimeout(window._hintTimer);
  window._hintTimer = setTimeout(() => el.controlsHint.classList.add('faded'), 7000);

  lastFrameTime = performance.now();
  if (!animFrameId) animFrameId = requestAnimationFrame(gameLoop);
}

async function activateSequence(anchorPhoto, showLoading = true) {
  state.isSwitchingSeq = true;
  if (showLoading) {
    el.svLoaderText.textContent = 'Memuat jalan Street View...';
    el.svLoader.classList.remove('hidden');
  }

  const { photos, startIndex } = await loadSequenceAroundPhoto(anchorPhoto);
  state.sequenceId = anchorPhoto.sequenceId;
  state.photos = photos;
  state.photoIdx = startIndex;
  state.frameProgress = 0;
  state.lastBranchCheckIdx = -999;

  const cur = photos[startIndex];
  if (cur) {
    state.lat = cur.lat;
    state.lng = cur.lng;
    state.bearing = computeRoadBearing(startIndex);
    state.trail.push([cur.lng, cur.lat]);
    updateTrailOnMaps();
    preloadAhead();
    updateLocationInfo(cur.lat, cur.lng, true);
  }

  el.svLoader.classList.add('hidden');
  state.isSwitchingSeq = false;
  checkNearbyBranches();
}

function returnToPicker() {
  state.mode = 'picker';
  state.speed = 0;
  stopEngineAudio();

  el.svStage.classList.add('hidden');
  el.rideHud.classList.add('hidden');
  el.cockpit.classList.add('hidden');
  el.pickerMap.classList.remove('hidden');
  el.pickerUI.classList.remove('hidden');

  pickerMap.resize();
  selectStartPoint(state.lat, state.lng, null, true);
}

// Detect intersecting / nearby crossing Street View sequences so user can turn!
async function checkNearbyBranches() {
  if (state.mode !== 'riding' || !state.photos.length) return;
  const cur = state.photos[state.photoIdx];
  if (!cur) return;

  const nearby = await findNearestPhotos(cur.lat, cur.lng, 12);
  const bySeq = new Map();
  for (const p of nearby) {
    if (p.sequenceId === state.sequenceId) continue;
    const d = haversineMeters(cur.lat, cur.lng, p.lat, p.lng);
    if (d > 90) continue;
    if (!bySeq.has(p.sequenceId) || d < bySeq.get(p.sequenceId).dist) {
      bySeq.set(p.sequenceId, { photo: p, dist: d });
    }
  }

  const branches = [];
  for (const { photo } of bySeq.values()) {
    const b = photo.heading || computeBearing(cur.lat, cur.lng, photo.lat, photo.lng);
    const diff = ((b - state.bearing + 540) % 360) - 180; // -180..180
    let side = 'other';
    let label = '↱ Jalur Lain';
    if (diff < -25 && diff > -150) {
      side = 'left';
      label = '↰ Belok Kiri';
    } else if (diff > 25 && diff < 150) {
      side = 'right';
      label = '↱ Belok Kanan';
    } else {
      side = 'straight';
      label = '↑ Ganti Jalur';
    }
    if (!branches.some((br) => br.side === side)) {
      branches.push({ side, label, photo, bearing: b });
    }
    if (branches.length >= 3) break;
  }

  state.branches = branches;
  renderTurnBar();
}

let lastTurnBarKey = '';
function renderTurnBar() {
  const key = state.branches.map((b) => `${b.side}:${b.photo.sequenceId}`).join('|');
  if (key === lastTurnBarKey) return;
  lastTurnBarKey = key;

  el.turnBar.innerHTML = '';
  if (!state.branches.length) {
    el.turnBar.classList.add('hidden');
    return;
  }
  state.branches.forEach((br) => {
    const btn = document.createElement('button');
    btn.className = 'turn-chip';
    btn.textContent = br.label;
    btn.addEventListener('click', () => switchToBranch(br));
    el.turnBar.appendChild(btn);
  });
  el.turnBar.classList.remove('hidden');
}

async function switchToBranch(branch) {
  if (state.isSwitchingSeq) return;
  showInfoToast(`Berbelok (${branch.label})...`);
  state.reverseDir = false;
  el.btnReverse.classList.remove('active');
  await activateSequence(branch.photo, true);
}

async function continueAtSequenceEnd() {
  if (state.isSwitchingSeq) return;
  const cur = state.photos[state.photoIdx];
  if (!cur) return;

  // Try connecting to the nearest different sequence ahead
  if (state.branches.length > 0) {
    await switchToBranch(state.branches[0]);
    return;
  }

  state.isSwitchingSeq = true;
  el.svLoaderText.textContent = 'Mencari sambungan jalan...';
  el.svLoader.classList.remove('hidden');

  // Project 35m forward to find continuing street sequence
  const R = 6378137;
  const rad = (state.bearing * Math.PI) / 180;
  const nextLat = cur.lat + ((35 * Math.cos(rad)) / R) * (180 / Math.PI);
  const nextLng = cur.lng + ((35 * Math.sin(rad)) / (R * Math.cos((cur.lat * Math.PI) / 180))) * (180 / Math.PI);

  const nearby = await findNearestPhotos(nextLat, nextLng, 8, true);
  const nextSeq = nearby.find((p) => p.sequenceId !== state.sequenceId);

  el.svLoader.classList.add('hidden');
  state.isSwitchingSeq = false;

  if (nextSeq) {
    showInfoToast('Menyambung ke jalan berikutnya...');
    await activateSequence(nextSeq, false);
  } else {
    // Smoothly turn around if dead end
    state.reverseDir = !state.reverseDir;
    el.btnReverse.classList.toggle('active', state.reverseDir);
    showInfoToast('Ujung jalan — motor otomatis putar balik');
    preloadAhead();
  }
}

// =========================================================
// 5. 60 FPS SMOOTH STREET VIEW COMPOSITOR & PHYSICS LOOP
// =========================================================
let animFrameId = null;
let lastFrameTime = 0;

function gameLoop(now) {
  animFrameId = requestAnimationFrame(gameLoop);
  if (state.mode !== 'riding') return;

  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;

  // 1) Motorcycle Speed Physics
  const effectiveMax = keys.boost ? Math.min(state.targetSpeed * 1.4, 300) : state.targetSpeed;
  const gasActive = keys.up || state.cruise || keys.boost;

  if (keys.down) {
    state.cruise = false;
    el.btnCruise.classList.remove('active');
    state.speed = Math.max(0, state.speed - 140 * dt);
  } else if (gasActive && !state.isSwitchingSeq) {
    const accel = keys.boost ? 95 : 55;
    if (state.speed < effectiveMax) {
      state.speed = Math.min(effectiveMax, state.speed + accel * dt);
    } else {
      state.speed = Math.max(effectiveMax, state.speed - 75 * dt);
    }
  } else {
    state.speed = Math.max(0, state.speed - (22 + state.speed * 0.15) * dt);
  }

  // 2) Steering / Panning & Leaning
  let steer = 0;
  if (keys.left) steer -= 1;
  if (keys.right) steer += 1;

  const targetLean = steer * 0.85;
  state.lean += (targetLean - state.lean) * Math.min(1, 10 * dt);

  if (!isDraggingLook) {
    const targetPan = steer * 0.35;
    state.panX += (targetPan - state.panX) * Math.min(1, 7 * dt);
  }

  // 3) Advance smoothly along Real Street View Sequence
  const step = state.reverseDir ? -1 : 1;
  const curPhoto = state.photos[state.photoIdx];
  const nextPhoto = state.photos[state.photoIdx + step];

  if (curPhoto && !state.isSwitchingSeq && state.speed > 0.5) {
    const segDist = nextPhoto
      ? Math.max(6, Math.min(45, haversineMeters(curPhoto.lat, curPhoto.lng, nextPhoto.lat, nextPhoto.lng)))
      : 14;
    const metersMoved = (state.speed / 3.6) * dt;
    state.distanceKm += metersMoved / 1000;
    state.frameProgress += metersMoved / segDist;

    if (state.frameProgress >= 1) {
      const nextIdx = state.photoIdx + step;
      if (nextIdx >= 0 && nextIdx < state.photos.length) {
        state.photoIdx = nextIdx;
        state.frameProgress -= 1;
        if (state.frameProgress > 0.9) state.frameProgress = 0;

        const arrived = state.photos[state.photoIdx];
        state.bearing = computeRoadBearing(state.photoIdx);
        state.trail.push([arrived.lng, arrived.lat]);
        if (state.trail.length > 600) state.trail.shift();
        updateTrailOnMaps();
        preloadAhead();

        // Periodically refresh street name & nearby intersections
        if (Math.abs(state.photoIdx - state.lastBranchCheckIdx) >= 5) {
          state.lastBranchCheckIdx = state.photoIdx;
          checkNearbyBranches();
        }
        updateLocationInfo(arrived.lat, arrived.lng, false);
      } else {
        state.frameProgress = 0;
        continueAtSequenceEnd();
      }
    }
  }

  // Interpolate real GPS coordinates for silky-smooth mini-map tracking
  if (curPhoto) {
    if (nextPhoto) {
      state.lat = curPhoto.lat + (nextPhoto.lat - curPhoto.lat) * state.frameProgress;
      state.lng = curPhoto.lng + (nextPhoto.lng - curPhoto.lng) * state.frameProgress;
    } else {
      state.lat = curPhoto.lat;
      state.lng = curPhoto.lng;
    }
  }

  // 4) Render Real Street View Frame (Optical Forward Zoom + Crossfade)
  renderStreetViewCanvas(curPhoto, nextPhoto, now);
  renderSpeedLinesFX();

  // 5) Sync Mini-Map, Cockpit, Audio & HUD
  if (minimap) {
    minimap.jumpTo({ center: [state.lng, state.lat], bearing: state.bearing });
  }
  updateHudAndCockpit(now);
  updateEngineAudio();
}

function drawCoverImage(img, scale, panOffsetNorm, alpha, tiltRad) {
  if (!img || !img.complete || img.naturalWidth === 0) return;
  const cw = el.svCanvas.width;
  const ch = el.svCanvas.height;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;

  // Base cover fit with slight margin so leaning & panning never show black edges
  const baseScale = Math.max(cw / iw, ch / ih) * 1.12 * scale;
  const drawW = iw * baseScale;
  const drawH = ih * baseScale;
  const maxPanPx = (drawW - cw) * 0.45;
  const offsetX = -panOffsetNorm * maxPanPx;

  svCtx.save();
  svCtx.globalAlpha = alpha;
  svCtx.translate(cw / 2 + offsetX, ch / 2);
  if (tiltRad) svCtx.rotate(tiltRad);
  svCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  svCtx.restore();
}

function renderStreetViewCanvas(curPhoto, nextPhoto, now) {
  const cw = el.svCanvas.width;
  const ch = el.svCanvas.height;
  if (!curPhoto) return;

  const curImg = preloadImage(curPhoto.url);
  const nextImg = nextPhoto ? preloadImage(nextPhoto.url) : null;

  // Subtle road bounce & motorcycle lean tilt
  const tiltRad = (-state.lean * 2.2 * Math.PI) / 180;
  const p = state.frameProgress;

  // Optical forward zoom into current street photo
  const curScale = 1.0 + p * 0.22;

  if (curImg && curImg.complete && curImg.naturalWidth > 0) {
    svCtx.clearRect(0, 0, cw, ch);
    drawCoverImage(curImg, curScale, state.panX, 1, tiltRad);

    // Smooth crossfade into preloaded next photo during last 36% of segment
    const fadeStart = 0.64;
    if (p > fadeStart && nextImg && nextImg.complete && nextImg.naturalWidth > 0) {
      const fadeAlpha = (p - fadeStart) / (1 - fadeStart);
      const nextScale = 1.0 + (p - fadeStart) * 0.06;
      drawCoverImage(nextImg, nextScale, state.panX, fadeAlpha, tiltRad);
    }
  }
}

function renderSpeedLinesFX() {
  const w = el.fxCanvas.width;
  const h = el.fxCanvas.height;
  fxCtx.clearRect(0, 0, w, h);
  if (state.speed < 100) return;

  const intensity = Math.min(1, (state.speed - 100) / 140);
  const cx = w / 2;
  const cy = h * 0.44;
  const count = Math.floor(12 + intensity * 22);

  fxCtx.strokeStyle = `rgba(255, 255, 255, ${(intensity * 0.24).toFixed(3)})`;
  fxCtx.lineWidth = 1.3;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
    const r1 = Math.min(w, h) * (0.28 + Math.random() * 0.16);
    const r2 = r1 + 65 + intensity * 130;
    fxCtx.beginPath();
    fxCtx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    fxCtx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
    fxCtx.stroke();
  }
}

function updateHudAndCockpit(now) {
  const spd = Math.round(state.speed);
  el.hudSpeed.textContent = spd;
  el.hudDist.textContent = `${state.distanceKm.toFixed(2)} km`;
  el.hudCompass.textContent = `${bearingToCardinal(state.bearing)} ${Math.round(state.bearing)}°`;

  // Keep Google Street View external link synced to exact live coordinates
  el.btnGsvExternal.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${state.lat.toFixed(6)},${state.lng.toFixed(6)}&heading=${Math.round(state.bearing)}`;

  if (state.showCockpit) {
    const vibY = state.speed > 2 ? Math.sin(now * 0.045) * Math.min(2.5, state.speed * 0.016) : Math.sin(now * 0.024) * 0.4;
    const rollDeg = state.lean * 8.5;
    const shiftX = -state.lean * 20;
    el.cockpit.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${vibY.toFixed(1)}px, 0) rotate(${rollDeg.toFixed(2)}deg)`;

    el.dashSpeed.textContent = spd;
    const gear = spd === 0 ? 'N' : Math.min(6, Math.max(1, Math.ceil(spd / 38)));
    el.dashGear.textContent = gear;
    const gearMin = gear === 'N' ? 0 : (gear - 1) * 38;
    const rpmFrac = gear === 'N' ? 0.14 : Math.min(1, 0.22 + ((spd - gearMin) / 44) * 0.78);
    el.dashRpmBar.setAttribute('width', Math.round(rpmFrac * 208));

    const blink = Math.floor(now / 260) % 2 === 0;
    el.dashLeftInd.setAttribute('fill', keys.left && blink ? '#38bdf8' : '#1e293b');
    el.dashRightInd.setAttribute('fill', keys.right && blink ? '#38bdf8' : '#1e293b');
  }
}

function updateLocationInfo(lat, lng, force) {
  if (!force && state.lastGeoPos) {
    const moved = haversineMeters(state.lastGeoPos.lat, state.lastGeoPos.lng, lat, lng);
    if (moved < 160) return;
  }
  state.lastGeoPos = { lat, lng };
  reverseGeocode(lat, lng).then((info) => {
    if (!info) return;
    if (info.street) {
      state.currentStreet = info.street;
      el.hudStreet.textContent = info.street;
      recordStreet(info.street);
    }
    if (info.area) {
      state.currentArea = info.area;
      el.hudArea.textContent = info.area;
    }
  });
}

function recordStreet(name) {
  if (!name || state.discoveredStreets.has(name)) return;
  const t = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  state.discoveredStreets.set(name, { time: t });
  el.hudStreetCount.textContent = String(state.discoveredStreets.size);
}

function updateTrailOnMaps() {
  const gj = makeTrailGeoJSON();
  if (minimap && minimap.getSource('mini-trail')) minimap.getSource('mini-trail').setData(gj);
  if (bigmap && bigmap.getSource('big-trail')) bigmap.getSource('big-trail').setData(gj);
}

let toastTimer = null;
function showInfoToast(msg) {
  el.infoToast.textContent = msg;
  el.infoToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.infoToast.classList.add('hidden'), 2800);
}

// =========================================================
// 6. WEB AUDIO MOTORCYCLE ENGINE
// =========================================================
let audioCtx = null;
let osc1 = null;
let osc2 = null;
let engineFilter = null;
let engineGain = null;

function initEngineAudio() {
  if (!state.audioEnabled) return;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      osc1 = audioCtx.createOscillator();
      osc2 = audioCtx.createOscillator();
      engineFilter = audioCtx.createBiquadFilter();
      engineGain = audioCtx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 180;
      engineGain.gain.value = 0.0001;

      osc1.connect(engineFilter);
      osc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(audioCtx.destination);
      osc1.start();
      osc2.start();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* ignore */ }
}

function updateEngineAudio() {
  if (!audioCtx || !engineGain) return;
  if (!state.audioEnabled || state.mode !== 'riding') {
    engineGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
    return;
  }
  const spd = state.speed;
  const gear = spd === 0 ? 1 : Math.min(6, Math.max(1, Math.ceil(spd / 38)));
  const rpmNorm = Math.min(1, Math.max(0, (spd - (gear - 1) * 38) / 44));
  const baseFreq = 46 + rpmNorm * 82 + (keys.boost ? 20 : 0);
  osc1.frequency.setTargetAtTime(baseFreq, audioCtx.currentTime, 0.05);
  osc2.frequency.setTargetAtTime(baseFreq * 1.505, audioCtx.currentTime, 0.05);
  engineFilter.frequency.setTargetAtTime(160 + rpmNorm * 400, audioCtx.currentTime, 0.06);
  engineGain.gain.setTargetAtTime(spd > 1 ? 0.028 + rpmNorm * 0.022 : 0.01, audioCtx.currentTime, 0.08);
}

function stopEngineAudio() {
  if (audioCtx && engineGain) {
    engineGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
  }
}

// =========================================================
// 7. INPUT CONTROLS & MODALS
// =========================================================
window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  if (state.mode !== 'riding') {
    if (e.key === 'Enter' && !el.btnStart.disabled) startRide();
    return;
  }

  switch (e.key.toLowerCase()) {
    case 'w': case 'arrowup': keys.up = true; break;
    case 's': case 'arrowdown': keys.down = true; break;
    case 'a': case 'arrowleft': keys.left = true; break;
    case 'd': case 'arrowright': keys.right = true; break;
    case ' ': e.preventDefault(); keys.boost = true; break;
    case 'c': toggleCruise(); break;
    case 'r': toggleReverse(); break;
    case 'q': case '[': setTargetSpeed(state.targetSpeed - 10); break;
    case 'e': case ']': setTargetSpeed(state.targetSpeed + 10); break;
    case 'k': toggleCockpit(); break;
    case 'tab':
      e.preventDefault();
      if (state.branches.length) switchToBranch(state.branches[0]);
      else showInfoToast('Belum ada persimpangan di titik ini');
      break;
    case 'm': openBigMapModal(); break;
    case 'escape':
      if (!el.bigmapModal.classList.contains('hidden')) closeBigMapModal();
      else if (!el.streetsModal.classList.contains('hidden')) el.streetsModal.classList.add('hidden');
      else returnToPicker();
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.key.toLowerCase()) {
    case 'w': case 'arrowup': keys.up = false; break;
    case 's': case 'arrowdown': keys.down = false; break;
    case 'a': case 'arrowleft': keys.left = false; break;
    case 'd': case 'arrowright': keys.right = false; break;
    case ' ': keys.boost = false; break;
  }
});

// Mouse/Touch Drag Look-Around on Real Street View Canvas
let isDraggingLook = false;
let dragStartX = 0;
let dragStartPan = 0;

el.svStage.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'riding') return;
  isDraggingLook = true;
  dragStartX = e.clientX;
  dragStartPan = state.panX;
});
window.addEventListener('pointermove', (e) => {
  if (!isDraggingLook) return;
  const dx = (e.clientX - dragStartX) / Math.max(300, window.innerWidth * 0.45);
  state.panX = Math.max(-1, Math.min(1, dragStartPan - dx));
});
window.addEventListener('pointerup', () => { isDraggingLook = false; });

// Speed Sliders
function setTargetSpeed(val) {
  state.targetSpeed = Math.max(10, Math.min(240, Math.round(val / 10) * 10));
  el.pickerSpeedSlider.value = state.targetSpeed;
  el.hudSpeedSlider.value = state.targetSpeed;
  el.pickerSpeedVal.textContent = `${state.targetSpeed} km/h`;
  el.hudMaxSpeedVal.textContent = `${state.targetSpeed} km/h`;
}
el.pickerSpeedSlider.addEventListener('input', (e) => setTargetSpeed(Number(e.target.value)));
el.hudSpeedSlider.addEventListener('input', (e) => setTargetSpeed(Number(e.target.value)));

// Buttons
el.btnStart.addEventListener('click', startRide);
el.btnChangeStart.addEventListener('click', returnToPicker);

function toggleCruise() {
  state.cruise = !state.cruise;
  el.btnCruise.classList.toggle('active', state.cruise);
}
el.btnCruise.addEventListener('click', toggleCruise);

function toggleReverse() {
  state.reverseDir = !state.reverseDir;
  el.btnReverse.classList.toggle('active', state.reverseDir);
  state.bearing = computeRoadBearing(state.photoIdx);
  preloadAhead();
  showInfoToast(state.reverseDir ? 'Arah: Putar Balik' : 'Arah: Maju');
}
el.btnReverse.addEventListener('click', toggleReverse);

function toggleCockpit() {
  state.showCockpit = !state.showCockpit;
  el.cockpit.classList.toggle('hidden', !state.showCockpit);
  el.btnCockpit.classList.toggle('active', state.showCockpit);
}
el.btnCockpit.addEventListener('click', toggleCockpit);

el.btnNextBranch.addEventListener('click', () => {
  if (state.branches.length) switchToBranch(state.branches[0]);
  else {
    checkNearbyBranches();
    showInfoToast('Mencari jalan persimpangan terdekat...');
  }
});

el.btnAudio.addEventListener('click', () => {
  state.audioEnabled = !state.audioEnabled;
  el.audioIconOn.classList.toggle('hidden', !state.audioEnabled);
  el.audioIconOff.classList.toggle('hidden', state.audioEnabled);
  if (state.audioEnabled) initEngineAudio();
  else stopEngineAudio();
});

// Touch Controls
function bindTouchHold(button, keyName) {
  const on = (e) => { e.preventDefault(); keys[keyName] = true; button.classList.add('pressed'); };
  const off = (e) => { e.preventDefault(); keys[keyName] = false; button.classList.remove('pressed'); };
  button.addEventListener('touchstart', on, { passive: false });
  button.addEventListener('touchend', off, { passive: false });
  button.addEventListener('touchcancel', off, { passive: false });
  button.addEventListener('mousedown', on);
  button.addEventListener('mouseup', off);
  button.addEventListener('mouseleave', off);
}
bindTouchHold(el.touchLeft, 'left');
bindTouchHold(el.touchRight, 'right');
bindTouchHold(el.touchGas, 'up');
bindTouchHold(el.touchBrake, 'down');

// Expanded Big Map Modal (Click any road to jump directly to its Real Street View!)
el.btnMinimapExpand.addEventListener('click', (e) => { e.stopPropagation(); openBigMapModal(); });
el.minimapShell.addEventListener('click', openBigMapModal);
el.btnCloseBigmap.addEventListener('click', closeBigMapModal);
el.bigmapModal.addEventListener('click', (e) => { if (e.target === el.bigmapModal) closeBigMapModal(); });

function openBigMapModal() {
  el.bigmapModal.classList.remove('hidden');
  if (!bigmap) {
    bigmap = new maplibregl.Map({
      container: 'bigmap-container',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [state.lng, state.lat],
      zoom: 14.8
    });
    bigmap.on('styleimagemissing', (e) => {
      if (!e.id || bigmap.hasImage(e.id)) return;
      bigmap.addImage(e.id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
    });
    bigmap.on('load', () => {
      bigmap.addSource('big-trail', { type: 'geojson', data: makeTrailGeoJSON() });
      bigmap.addLayer({
        id: 'big-trail-line',
        type: 'line',
        source: 'big-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#38bdf8', 'line-width': 4 }
      });
    });

    bigmap.on('click', async (e) => {
      closeBigMapModal();
      el.svLoaderText.textContent = 'Mencari Street View di titik pilihan...';
      el.svLoader.classList.remove('hidden');
      const list = await findNearestPhotos(e.lngLat.lat, e.lngLat.lng, 8, true);
      el.svLoader.classList.add('hidden');
      if (list.length > 0) {
        await activateSequence(list[0], true);
        showInfoToast('Berpindah ke Street View pilihan!');
      } else {
        showInfoToast('Belum ada foto Street View di titik tersebut');
      }
    });

    const pEl = document.createElement('div');
    pEl.className = 'start-pin';
    bigmapPlayerMarker = new maplibregl.Marker({ element: pEl })
      .setLngLat([state.lng, state.lat])
      .addTo(bigmap);
  } else {
    bigmap.resize();
    bigmap.setCenter([state.lng, state.lat]);
    bigmapPlayerMarker.setLngLat([state.lng, state.lat]);
    updateTrailOnMaps();
  }
}

function closeBigMapModal() {
  el.bigmapModal.classList.add('hidden');
}

// Discovered Streets Log Modal
el.btnStreetsLog.addEventListener('click', () => {
  el.streetsList.innerHTML = '';
  if (state.discoveredStreets.size === 0) {
    el.streetsList.innerHTML = '<div style="padding:16px;color:var(--text-secondary);font-size:13px;">Belum ada jalan tercatat. Mulailah berkendara!</div>';
  } else {
    [...state.discoveredStreets.entries()].reverse().forEach(([name, meta]) => {
      const row = document.createElement('div');
      row.className = 'street-log-item';
      row.innerHTML = `<span>${escapeHtml(name)}</span><span>${meta.time}</span>`;
      el.streetsList.appendChild(row);
    });
  }
  el.streetsModal.classList.remove('hidden');
});
el.btnCloseStreets.addEventListener('click', () => el.streetsModal.classList.add('hidden'));
el.streetsModal.addEventListener('click', (e) => { if (e.target === el.streetsModal) el.streetsModal.classList.add('hidden'); });

// =========================================================
// 8. GEOMETRY & HELPERS
// =========================================================
function bearingToCardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeBearing(lat1, lng1, lat2, lng2) {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const lam = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(lam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(lam);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Initialize Presets
renderPresets();
