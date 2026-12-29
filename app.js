/* =========================================================
   MotoMaps — 3D Street-Level Motorcycle & Map Learning Game
   ========================================================= */

const PRESETS = [
  { name: 'Jakarta · Monas', sub: 'Jl. M.H. Thamrin, Jakarta Pusat', lat: -6.1754, lng: 106.8272, bearing: 180 },
  { name: 'Yogyakarta · Malioboro', sub: 'Jl. Malioboro, Yogyakarta', lat: -7.7926, lng: 110.3658, bearing: 180 },
  { name: 'Bandung · Braga', sub: 'Jl. Braga, Bandung', lat: -6.9175, lng: 107.6094, bearing: 355 },
  { name: 'Bali · Kuta', sub: 'Jl. Pantai Kuta, Badung', lat: -8.7184, lng: 115.1686, bearing: 345 },
  { name: 'Surabaya · Tunjungan', sub: 'Jl. Tunjungan, Surabaya', lat: -7.2584, lng: 112.7392, bearing: 165 },
  { name: 'Tokyo · Shibuya', sub: 'Shibuya Crossing, Tokyo', lat: 35.6595, lng: 139.7005, bearing: 30 },
  { name: 'Paris · Champs-Élysées', sub: 'Avenue des Champs-Élysées', lat: 48.8708, lng: 2.3045, bearing: 295 },
  { name: 'New York · Times Sq', sub: 'Broadway & 7th Ave, NYC', lat: 40.7580, lng: -73.9855, bearing: 20 }
];

const SKY_THEMES = [
  {
    id: 'day',
    label: 'Siang',
    sky: {
      'sky-color': '#38bdf8',
      'sky-horizon-blend': 0.55,
      'horizon-color': '#e0f2fe',
      'horizon-fog-blend': 0.75,
      'fog-color': '#dbeafe',
      'fog-ground-blend': 0.45
    },
    buildingColors: ['#e2e8f0', '#cbd5e1', '#94a3b8']
  },
  {
    id: 'sunset',
    label: 'Senja',
    sky: {
      'sky-color': '#1e1b4b',
      'sky-horizon-blend': 0.6,
      'horizon-color': '#fb923c',
      'horizon-fog-blend': 0.8,
      'fog-color': '#fed7aa',
      'fog-ground-blend': 0.45
    },
    buildingColors: ['#cbd5e1', '#94a3b8', '#64748b']
  },
  {
    id: 'night',
    label: 'Malam',
    sky: {
      'sky-color': '#020617',
      'sky-horizon-blend': 0.5,
      'horizon-color': '#1e293b',
      'horizon-fog-blend': 0.7,
      'fog-color': '#0f172a',
      'fog-ground-blend': 0.55
    },
    buildingColors: ['#334155', '#1e293b', '#0f172a']
  }
];

const state = {
  mode: 'picker', // 'picker' | 'riding'
  lat: PRESETS[0].lat,
  lng: PRESETS[0].lng,
  bearing: PRESETS[0].bearing,
  lookOffset: 0,
  speed: 0, // km/h
  maxSpeed: 90, // km/h
  lean: 0, // -1..1
  cruise: false,
  boost: false,
  cameraMode: 'pov', // 'pov' | 'chase'
  satellite: false,
  skyIndex: 0,
  audioEnabled: true,
  distanceKm: 0,
  currentStreet: 'Jl. M.H. Thamrin',
  currentArea: 'Jakarta Pusat, Indonesia',
  discoveredStreets: new Map(), // name -> { time, lat, lng }
  seenPois: new Set(),
  trail: [],
  target: null, // { lat, lng, name }
  lastGeoPos: null,
  lastStreetQueryTime: 0,
  lastTrailPushTime: 0
};

const keys = {
  up: false,
  down: false,
  left: false,
  right: false,
  boost: false
};

// DOM References
const el = {
  pickerUI: document.getElementById('picker-ui'),
  rideHud: document.getElementById('ride-hud'),
  cockpit: document.getElementById('cockpit'),
  fxCanvas: document.getElementById('fx-canvas'),
  searchInput: document.getElementById('search-input'),
  searchResults: document.getElementById('search-results'),
  presetsRow: document.getElementById('presets-row'),
  selectedName: document.getElementById('selected-name'),
  selectedCoords: document.getElementById('selected-coords'),
  pickerSpeedSlider: document.getElementById('picker-speed-slider'),
  pickerSpeedVal: document.getElementById('picker-speed-val'),
  btnStart: document.getElementById('btn-start'),
  btnGps: document.getElementById('btn-gps'),
  // HUD
  hudCompass: document.getElementById('hud-compass'),
  hudStreet: document.getElementById('hud-street'),
  hudArea: document.getElementById('hud-area'),
  hudStreetCount: document.getElementById('hud-street-count'),
  hudSpeed: document.getElementById('hud-speed'),
  hudDist: document.getElementById('hud-dist'),
  hudSpeedSlider: document.getElementById('hud-speed-slider'),
  hudMaxSpeedVal: document.getElementById('hud-max-speed-val'),
  btnCruise: document.getElementById('btn-cruise'),
  btnBoost: document.getElementById('btn-boost'),
  btnCamera: document.getElementById('btn-camera'),
  btnLayer: document.getElementById('btn-layer'),
  btnTime: document.getElementById('btn-time'),
  btnStreetView: document.getElementById('btn-streetview'),
  btnAudio: document.getElementById('btn-audio'),
  audioIconOn: document.getElementById('audio-icon-on'),
  audioIconOff: document.getElementById('audio-icon-off'),
  btnChangeStart: document.getElementById('btn-change-start'),
  btnStreetsLog: document.getElementById('btn-streets-log'),
  btnMinimapExpand: document.getElementById('btn-minimap-expand'),
  controlsHint: document.getElementById('controls-hint'),
  poiToast: document.getElementById('poi-toast'),
  targetChip: document.getElementById('target-chip'),
  targetArrow: document.getElementById('target-arrow'),
  targetLabel: document.getElementById('target-label'),
  targetDist: document.getElementById('target-dist'),
  btnClearTarget: document.getElementById('btn-clear-target'),
  // Cockpit SVG elements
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
  btnCloseStreets: document.getElementById('btn-close-streets'),
  svModal: document.getElementById('sv-modal'),
  svCaption: document.getElementById('sv-caption'),
  svBody: document.getElementById('sv-body'),
  svGoogleLink: document.getElementById('sv-google-link'),
  btnCloseSv: document.getElementById('btn-close-sv')
};

// =========================================================
// 1. MAP INITIALIZATION (MapLibre GL JS v5 + OpenFreeMap)
// =========================================================
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [state.lng, state.lat],
  zoom: 15.2,
  pitch: 42,
  bearing: 0,
  maxPitch: 85,
  antialias: true,
  attributionControl: { compact: true }
});

// Prevent noisy console warnings for optional OSM POI sprite icons
map.on('styleimagemissing', (e) => {
  if (!e.id || map.hasImage(e.id)) return;
  map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
});

let startMarker = null;
let targetMarkerMain = null;
let minimap = null;
let bigmap = null;
let bigmapPlayerMarker = null;
let bigmapTargetMarker = null;

map.on('load', () => {
  enhance3DMapLayers();
  applySkyTheme();
  initStartMarker();
  initMinimap();
});

function enhance3DMapLayers() {
  const style = map.getStyle();
  if (!style || !style.layers) return;

  // Find first symbol layer so satellite sits below labels/roads and 3D buildings sit below labels
  let firstSymbolId = null;
  let firstRoadId = null;
  for (const layer of style.layers) {
    if (!firstRoadId && (layer.id.includes('road') || layer.id.includes('highway'))) {
      firstRoadId = layer.id;
    }
    if (!firstSymbolId && layer.type === 'symbol' && layer.layout && layer.layout['text-field']) {
      firstSymbolId = layer.id;
    }
  }

  // Add Esri World Imagery Satellite source (toggled on/off with 1 click)
  if (!map.getSource('esri-satellite')) {
    map.addSource('esri-satellite', {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Esri World Imagery'
    });
    map.addLayer(
      {
        id: 'satellite-layer',
        type: 'raster',
        source: 'esri-satellite',
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.94 }
      },
      firstRoadId || firstSymbolId
    );
  }

  // Ensure crisp 3D buildings extrusion
  const has3dBuilding = style.layers.some(
    (l) => l.type === 'fill-extrusion' && l.id.includes('building')
  );
  if (!has3dBuilding) {
    const vectorSource = Object.keys(style.sources).find(
      (k) => style.sources[k].type === 'vector'
    );
    if (vectorSource) {
      map.addLayer(
        {
          id: 'motomaps-3d-buildings',
          source: vectorSource,
          'source-layer': 'building',
          type: 'fill-extrusion',
          minzoom: 13.5,
          paint: {
            'fill-extrusion-color': [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'render_height'], 10],
              0, '#e2e8f0',
              30, '#cbd5e1',
              120, '#94a3b8'
            ],
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 9],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.92
          }
        },
        firstSymbolId
      );
    }
  }

  // Player trail source on main map (visible in Chase mode)
  if (!map.getSource('ride-trail')) {
    map.addSource('ride-trail', {
      type: 'geojson',
      data: makeTrailGeoJSON()
    });
    map.addLayer(
      {
        id: 'ride-trail-line',
        type: 'line',
        source: 'ride-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': 4,
          'line-opacity': 0.65
        }
      },
      firstSymbolId
    );
  }
}

function applySkyTheme() {
  const theme = SKY_THEMES[state.skyIndex];
  if (typeof map.setSky === 'function') {
    map.setSky(theme.sky);
  }
  if (map.getLayer('motomaps-3d-buildings')) {
    const [c0, c1, c2] = theme.buildingColors;
    map.setPaintProperty('motomaps-3d-buildings', 'fill-extrusion-color', [
      'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 10],
      0, c0, 30, c1, 120, c2
    ]);
  }
  el.btnTime.title = `Suasana: ${theme.label} (N)`;
}

function initStartMarker() {
  const pin = document.createElement('div');
  pin.className = 'start-pin';
  startMarker = new maplibregl.Marker({ element: pin, draggable: true })
    .setLngLat([state.lng, state.lat])
    .addTo(map);

  startMarker.on('dragend', () => {
    const ll = startMarker.getLngLat();
    selectStartPoint(ll.lat, ll.lng, null, false);
  });
}

// Click on map while in Picker mode moves the start pin
map.on('click', (e) => {
  if (state.mode !== 'picker') return;
  selectStartPoint(e.lngLat.lat, e.lngLat.lng, null, false);
});

function initMinimap() {
  minimap = new maplibregl.Map({
    container: 'minimap',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [state.lng, state.lat],
    zoom: 15.2,
    bearing: state.bearing,
    interactive: false,
    attributionControl: false
  });
  minimap.on('load', () => {
    minimap.addSource('mini-trail', {
      type: 'geojson',
      data: makeTrailGeoJSON()
    });
    minimap.addLayer({
      id: 'mini-trail-line',
      type: 'line',
      source: 'mini-trail',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0284c7', 'line-width': 3.5, 'line-opacity': 0.85 }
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
// 2. START PICKER, SEARCH & PRESETS
// =========================================================
function renderPresets() {
  el.presetsRow.innerHTML = '';
  PRESETS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.className = 'preset-chip' + (idx === 0 ? ' active' : '');
    btn.textContent = p.name;
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.bearing = p.bearing;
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
    map.flyTo({ center: [lng, lat], zoom: 15.6, pitch: 42, bearing: 0, duration: 900 });
  }
}

// Instant Search (Photon + Nominatim fallback)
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
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5`
    );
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
    // Nominatim fallback
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5`
      );
      const data = await res.json();
      const items = data.map((d) => ({
        title: d.display_name.split(',')[0],
        sub: d.display_name.split(',').slice(1, 4).join(',').trim(),
        lat: parseFloat(d.lat),
        lng: parseFloat(d.lon)
      }));
      renderSearchResults(items);
    } catch {
      el.searchResults.classList.add('hidden');
    }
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
    (pos) => {
      selectStartPoint(pos.coords.latitude, pos.coords.longitude, null, true);
    },
    () => {
      el.selectedName.textContent = 'Izin GPS ditolak — silakan klik di peta';
    }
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
// 3. MODE TRANSITIONS (PICKER <-> 3D STREET VIEW RIDING)
// =========================================================
function startRide() {
  state.mode = 'riding';
  state.speed = 0;
  state.lean = 0;
  state.lookOffset = 0;
  state.distanceKm = 0;
  state.trail = [[state.lng, state.lat]];
  state.discoveredStreets.clear();
  state.seenPois.clear();
  state.lastGeoPos = { lat: state.lat, lng: state.lng };

  if (startMarker) startMarker.getElement().style.display = 'none';

  // Sync speed sliders
  el.hudSpeedSlider.value = state.maxSpeed;
  el.hudMaxSpeedVal.textContent = `${state.maxSpeed} km/h`;
  el.hudStreetCount.textContent = '0';
  el.hudDist.textContent = '0.00 km';

  // UI transitions
  el.pickerUI.classList.add('hidden');
  el.rideHud.classList.remove('hidden');
  el.cockpit.classList.toggle('hidden', state.cameraMode !== 'pov');

  // Show touch controls on touch devices
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
    el.touchControls.classList.remove('hidden');
  }

  // Disable default map drag/zoom so riding controls feel tight & 60fps
  map.dragPan.disable();
  map.scrollZoom.disable();
  map.doubleClickZoom.disable();
  map.touchZoomRotate.disable();
  map.keyboard.disable();

  // Swoop camera smoothly down into street-level 3D POV
  const camCfg = getCameraConfig();
  map.flyTo({
    center: [state.lng, state.lat],
    zoom: camCfg.zoom,
    pitch: camCfg.pitch,
    bearing: state.bearing,
    duration: 1100,
    essential: true
  });

  // Fetch initial area context
  reverseGeocode(state.lat, state.lng).then((info) => {
    if (info) {
      if (info.street) {
        state.currentStreet = info.street;
        recordStreet(info.street);
      }
      state.currentArea = info.area;
      el.hudStreet.textContent = state.currentStreet;
      el.hudArea.textContent = state.currentArea;
    }
  });

  // Auto-fade keyboard hint after 7 seconds
  el.controlsHint.classList.remove('faded');
  clearTimeout(window._hintTimer);
  window._hintTimer = setTimeout(() => {
    el.controlsHint.classList.add('faded');
  }, 7000);

  // Start Web Audio motorcycle synth
  initEngineAudio();

  // Start 60 FPS loop
  lastFrameTime = performance.now();
  if (!animFrameId) {
    animFrameId = requestAnimationFrame(gameLoop);
  }
}

function returnToPicker() {
  state.mode = 'picker';
  state.speed = 0;
  state.cruise = false;
  el.btnCruise.classList.remove('active');
  stopEngineAudio();

  el.rideHud.classList.add('hidden');
  el.cockpit.classList.add('hidden');
  el.pickerUI.classList.remove('hidden');
  clearFxCanvas();

  if (startMarker) {
    startMarker.setLngLat([state.lng, state.lat]);
    startMarker.getElement().style.display = 'block';
  }

  // Re-enable map browsing
  map.dragPan.enable();
  map.scrollZoom.enable();
  map.doubleClickZoom.enable();
  map.touchZoomRotate.enable();
  map.keyboard.enable();

  map.flyTo({
    center: [state.lng, state.lat],
    zoom: 15.2,
    pitch: 42,
    bearing: 0,
    duration: 850
  });
  el.selectedCoords.textContent = `${state.lat.toFixed(5)}, ${state.lng.toFixed(5)}`;
  el.selectedName.textContent = state.currentStreet
    ? `${state.currentStreet} — ${state.currentArea}`
    : state.currentArea;
}

function getCameraConfig() {
  if (state.cameraMode === 'pov') {
    return { zoom: 19.35, pitch: 80 };
  }
  return { zoom: 17.9, pitch: 68 };
}

// =========================================================
// 4. 60 FPS MOTORCYCLE PHYSICS & RENDER LOOP
// =========================================================
let animFrameId = null;
let lastFrameTime = 0;

function gameLoop(now) {
  animFrameId = requestAnimationFrame(gameLoop);
  if (state.mode !== 'riding') return;

  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;

  // 1) Throttle / Cruise / Braking
  const effectiveMax = (keys.boost || state.boost)
    ? Math.min(state.maxSpeed * 1.35, 360)
    : state.maxSpeed;

  const gasActive = keys.up || state.cruise || keys.boost || state.boost;
  const brakeActive = keys.down;

  if (brakeActive) {
    state.cruise = false;
    el.btnCruise.classList.remove('active');
    state.speed = Math.max(0, state.speed - 140 * dt);
  } else if (gasActive) {
    const accel = (keys.boost || state.boost) ? 95 : 58;
    if (state.speed < effectiveMax) {
      state.speed = Math.min(effectiveMax, state.speed + accel * dt);
    } else {
      // Smoothly settle down if user lowered the max speed slider
      state.speed = Math.max(effectiveMax, state.speed - 65 * dt);
    }
  } else {
    // Natural engine braking / coasting
    state.speed = Math.max(0, state.speed - (18 + state.speed * 0.12) * dt);
  }

  // 2) Steering & Leaning
  let steerInput = 0;
  if (keys.left) steerInput -= 1;
  if (keys.right) steerInput += 1;

  // Smooth lean interpolation
  const targetLean = steerInput * Math.min(1, 0.35 + state.speed / 120);
  state.lean += (targetLean - state.lean) * Math.min(1, 10 * dt);

  // Turn rate: agile at low speeds, stable at high speeds (also allow turning in place slowly)
  const turnSpeed = state.speed > 5
    ? 52 + Math.max(0, 42 - state.speed * 0.18)
    : 75;
  state.bearing = (state.bearing + steerInput * turnSpeed * dt + 360) % 360;

  // Smoothly return look-around offset when not dragging
  if (!isLookingAround && Math.abs(state.lookOffset) > 0.1) {
    state.lookOffset *= Math.pow(0.05, dt);
    if (Math.abs(state.lookOffset) < 0.2) state.lookOffset = 0;
  }

  // 3) Advance Real-World GPS Coordinates (true-to-scale Earth meters)
  if (state.speed > 0.2) {
    const meters = (state.speed / 3.6) * dt;
    state.distanceKm += meters / 1000;

    const R = 6378137;
    const rad = (state.bearing * Math.PI) / 180;
    const latRad = (state.lat * Math.PI) / 180;

    const dLat = (meters * Math.cos(rad)) / R;
    const dLng = (meters * Math.sin(rad)) / (R * Math.cos(latRad));

    state.lat += (dLat * 180) / Math.PI;
    state.lng += (dLng * 180) / Math.PI;
  }

  // 4) Sync 3D Camera (direct jumpTo for true 60 FPS, zero animation queue lag)
  const camCfg = getCameraConfig();
  // Slight dynamic zoom-out at very high speed for dramatic sense of speed
  const speedZoomOffset = Math.min(0.42, (state.speed / 300) * 0.42);
  map.jumpTo({
    center: [state.lng, state.lat],
    bearing: (state.bearing + state.lookOffset + 360) % 360,
    pitch: camCfg.pitch,
    zoom: camCfg.zoom - speedZoomOffset
  });

  // Sync Mini-Map
  if (minimap) {
    minimap.jumpTo({
      center: [state.lng, state.lat],
      bearing: state.bearing
    });
  }

  // 5) Cockpit Animation, Digital Dash, Speed FX & Audio
  updateCockpitAndDash(now);
  updateSpeedLinesFX();
  updateEngineAudio();

  // 6) HUD Readouts & Throttled Map Learning Queries
  updateHudReadouts(now);
}

function updateCockpitAndDash(now) {
  const spd = Math.round(state.speed);
  el.hudSpeed.textContent = spd;
  el.hudDist.textContent = `${state.distanceKm.toFixed(2)} km`;

  // Compass
  el.hudCompass.textContent = `${bearingToCardinal(state.bearing)} ${Math.round(state.bearing)}°`;

  // Cockpit lean + subtle engine/road vibration
  if (state.cameraMode === 'pov') {
    const vibY = state.speed > 2 ? Math.sin(now * 0.045) * Math.min(2.6, state.speed * 0.015) : Math.sin(now * 0.025) * 0.4;
    const rollDeg = state.lean * 9.5;
    const shiftX = -state.lean * 22;
    el.cockpit.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${vibY.toFixed(1)}px, 0) rotate(${rollDeg.toFixed(2)}deg)`;

    // Digital TFT Dash inside handlebars
    el.dashSpeed.textContent = spd;
    const gear = spd === 0 ? 'N' : Math.min(6, Math.max(1, Math.ceil(spd / 42)));
    el.dashGear.textContent = gear;
    const gearMin = gear === 'N' ? 0 : (gear - 1) * 42;
    const rpmFrac = gear === 'N' ? 0.14 : Math.min(1, 0.22 + ((spd - gearMin) / 48) * 0.78);
    el.dashRpmBar.setAttribute('width', Math.round(rpmFrac * 208));

    // Turn indicators
    const blink = Math.floor(now / 260) % 2 === 0;
    el.dashLeftInd.setAttribute('fill', keys.left && blink ? '#38bdf8' : '#1e293b');
    el.dashRightInd.setAttribute('fill', keys.right && blink ? '#38bdf8' : '#1e293b');
  }
}

function updateHudReadouts(now) {
  // Update target bearing & distance if set
  if (state.target) {
    const dMeters = haversineMeters(state.lat, state.lng, state.target.lat, state.target.lng);
    const targetBearing = computeBearing(state.lat, state.lng, state.target.lat, state.target.lng);
    const relAngle = (targetBearing - state.bearing + 360) % 360;
    el.targetArrow.style.transform = `rotate(${relAngle}deg)`;
    el.targetDist.textContent = dMeters >= 1000 ? `${(dMeters / 1000).toFixed(2)} km` : `${Math.round(dMeters)} m`;

    if (dMeters < 45) {
      showPoiToast(`Tiba di tujuan: ${state.target.name || 'Titik Tujuan'}!`);
      clearTarget();
    }
  }

  // Push trail point every 600ms if moving
  if (now - state.lastTrailPushTime > 600 && state.speed > 3) {
    state.lastTrailPushTime = now;
    state.trail.push([state.lng, state.lat]);
    if (state.trail.length > 800) state.trail.shift();
    const gj = makeTrailGeoJSON();
    if (map.getSource('ride-trail')) map.getSource('ride-trail').setData(gj);
    if (minimap && minimap.getSource('mini-trail')) minimap.getSource('mini-trail').setData(gj);
  }

  // Zero-latency street name & landmark detection from loaded vector tiles (every 260ms)
  if (now - state.lastStreetQueryTime > 260) {
    state.lastStreetQueryTime = now;
    detectStreetAndLandmarksFromTiles();
  }

  // Reverse geocode area name only when moved > 350m
  if (state.lastGeoPos) {
    const moved = haversineMeters(state.lastGeoPos.lat, state.lastGeoPos.lng, state.lat, state.lng);
    if (moved > 350) {
      state.lastGeoPos = { lat: state.lat, lng: state.lng };
      reverseGeocode(state.lat, state.lng).then((info) => {
        if (info && info.area) {
          state.currentArea = info.area;
          el.hudArea.textContent = info.area;
          if (info.street && el.hudStreet.textContent === 'Memuat jalan...') {
            state.currentStreet = info.street;
            el.hudStreet.textContent = info.street;
            recordStreet(info.street);
          }
        }
      });
    }
  }
}

function detectStreetAndLandmarksFromTiles() {
  try {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Query a box right in front of the motorcycle
    const roadBox = [
      [w * 0.35, h * 0.52],
      [w * 0.65, h * 0.85]
    ];
    const features = map.queryRenderedFeatures(roadBox);

    // 1) Find road name
    for (const f of features) {
      const sl = f.sourceLayer || '';
      const name = f.properties && (f.properties.name || f.properties['name:latin'] || f.properties.ref);
      if (name && (sl.includes('transportation') || sl.includes('road') || (f.layer && f.layer.id.includes('road')))) {
        if (name !== state.currentStreet) {
          state.currentStreet = name;
          el.hudStreet.textContent = name;
          recordStreet(name);
        }
        break;
      }
    }

    // 2) Detect nearby POIs / Landmarks for map learning
    const poiBox = [
      [w * 0.18, h * 0.35],
      [w * 0.82, h * 0.72]
    ];
    const poiFeatures = map.queryRenderedFeatures(poiBox);
    for (const f of poiFeatures) {
      const sl = f.sourceLayer || '';
      const name = f.properties && (f.properties.name || f.properties['name:latin']);
      if (name && sl === 'poi' && !state.seenPois.has(name)) {
        state.seenPois.add(name);
        showPoiToast(`Melewati: ${name}`);
        break;
      }
    }
  } catch {
    // Ignore transient tile query errors
  }
}

function recordStreet(name) {
  if (!name || state.discoveredStreets.has(name)) return;
  const nowStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  state.discoveredStreets.set(name, { time: nowStr, lat: state.lat, lng: state.lng });
  el.hudStreetCount.textContent = String(state.discoveredStreets.size);
}

let poiTimer = null;
function showPoiToast(text) {
  el.poiToast.textContent = text;
  el.poiToast.classList.remove('hidden');
  clearTimeout(poiTimer);
  poiTimer = setTimeout(() => {
    el.poiToast.classList.add('hidden');
  }, 3200);
}

// =========================================================
// 5. SPEED LINES VFX CANVAS
// =========================================================
const fxCtx = el.fxCanvas.getContext('2d');
function resizeFxCanvas() {
  el.fxCanvas.width = window.innerWidth;
  el.fxCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeFxCanvas);
resizeFxCanvas();

function clearFxCanvas() {
  fxCtx.clearRect(0, 0, el.fxCanvas.width, el.fxCanvas.height);
}

function updateSpeedLinesFX() {
  const w = el.fxCanvas.width;
  const h = el.fxCanvas.height;
  fxCtx.clearRect(0, 0, w, h);

  if (state.speed < 110) return;

  const intensity = Math.min(1, (state.speed - 110) / 160);
  const cx = w / 2;
  const cy = h * 0.42;
  const count = Math.floor(14 + intensity * 24);

  fxCtx.strokeStyle = `rgba(224, 242, 254, ${(intensity * 0.28).toFixed(3)})`;
  fxCtx.lineWidth = 1.4;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.18;
    const r1 = Math.min(w, h) * (0.28 + Math.random() * 0.16);
    const r2 = r1 + 60 + intensity * 140;
    fxCtx.beginPath();
    fxCtx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    fxCtx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
    fxCtx.stroke();
  }
}

// =========================================================
// 6. WEB AUDIO SYNTHESIZED MOTORCYCLE ENGINE
// =========================================================
let audioCtx = null;
let osc1 = null;
let osc2 = null;
let engineGain = null;
let engineFilter = null;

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
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  } catch {
    // Ignore autoplay errors
  }
}

function updateEngineAudio() {
  if (!audioCtx || !engineGain) return;
  if (!state.audioEnabled || state.mode !== 'riding') {
    engineGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
    return;
  }
  const spd = state.speed;
  const gear = spd === 0 ? 1 : Math.min(6, Math.max(1, Math.ceil(spd / 42)));
  const gearMin = (gear - 1) * 42;
  const rpmNorm = Math.min(1, (spd - gearMin) / 48);

  const baseFreq = 46 + rpmNorm * 88 + (keys.boost || state.boost ? 22 : 0);
  osc1.frequency.setTargetAtTime(baseFreq, audioCtx.currentTime, 0.05);
  osc2.frequency.setTargetAtTime(baseFreq * 1.505, audioCtx.currentTime, 0.05);
  engineFilter.frequency.setTargetAtTime(160 + rpmNorm * 420, audioCtx.currentTime, 0.06);

  const vol = spd > 1 ? 0.032 + rpmNorm * 0.025 : 0.012;
  engineGain.gain.setTargetAtTime(vol, audioCtx.currentTime, 0.08);
}

function stopEngineAudio() {
  if (audioCtx && engineGain) {
    engineGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
  }
}

// =========================================================
// 7. INPUT CONTROLS (KEYBOARD, MOUSE LOOK, TOUCH, BUTTONS)
// =========================================================
window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

  if (state.mode !== 'riding') {
    if (e.key === 'Enter') startRide();
    return;
  }

  switch (e.key.toLowerCase()) {
    case 'w':
    case 'arrowup':
      keys.up = true;
      break;
    case 's':
    case 'arrowdown':
      keys.down = true;
      break;
    case 'a':
    case 'arrowleft':
      keys.left = true;
      break;
    case 'd':
    case 'arrowright':
      keys.right = true;
      break;
    case ' ':
      e.preventDefault();
      keys.boost = true;
      el.btnBoost.classList.add('active');
      break;
    case 'c':
      toggleCruise();
      break;
    case 'q':
    case '[':
      adjustMaxSpeed(-10);
      break;
    case 'e':
    case ']':
      adjustMaxSpeed(10);
      break;
    case 'k':
      toggleCameraMode();
      break;
    case 't':
      toggleSatellite();
      break;
    case 'n':
      cycleSkyTheme();
      break;
    case 'v':
      openStreetViewModal();
      break;
    case 'm':
      openBigMapModal();
      break;
    case 'escape':
      if (!el.bigmapModal.classList.contains('hidden')) closeBigMapModal();
      else if (!el.streetsModal.classList.contains('hidden')) el.streetsModal.classList.add('hidden');
      else if (!el.svModal.classList.contains('hidden')) el.svModal.classList.add('hidden');
      else returnToPicker();
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.key.toLowerCase()) {
    case 'w':
    case 'arrowup':
      keys.up = false;
      break;
    case 's':
    case 'arrowdown':
      keys.down = false;
      break;
    case 'a':
    case 'arrowleft':
      keys.left = false;
      break;
    case 'd':
    case 'arrowright':
      keys.right = false;
      break;
    case ' ':
      keys.boost = false;
      if (!state.boost) el.btnBoost.classList.remove('active');
      break;
  }
});

// Mouse Look-Around while Riding (drag left/right to peek at intersections)
let isLookingAround = false;
let lookStartX = 0;
const mapEl = document.getElementById('map');

mapEl.addEventListener('mousedown', (e) => {
  if (state.mode !== 'riding') return;
  isLookingAround = true;
  lookStartX = e.clientX;
});
window.addEventListener('mousemove', (e) => {
  if (!isLookingAround || state.mode !== 'riding') return;
  const dx = e.clientX - lookStartX;
  state.lookOffset = Math.max(-70, Math.min(70, dx * 0.25));
});
window.addEventListener('mouseup', () => {
  isLookingAround = false;
});

// Speed Sliders
function setMaxSpeed(val) {
  state.maxSpeed = Math.max(20, Math.min(300, Math.round(val / 10) * 10));
  el.pickerSpeedSlider.value = state.maxSpeed;
  el.hudSpeedSlider.value = state.maxSpeed;
  el.pickerSpeedVal.textContent = `${state.maxSpeed} km/h`;
  el.hudMaxSpeedVal.textContent = `${state.maxSpeed} km/h`;
}

function adjustMaxSpeed(delta) {
  setMaxSpeed(state.maxSpeed + delta);
}

el.pickerSpeedSlider.addEventListener('input', (e) => setMaxSpeed(Number(e.target.value)));
el.hudSpeedSlider.addEventListener('input', (e) => setMaxSpeed(Number(e.target.value)));

// Action Buttons
el.btnStart.addEventListener('click', startRide);
el.btnChangeStart.addEventListener('click', returnToPicker);

function toggleCruise() {
  state.cruise = !state.cruise;
  el.btnCruise.classList.toggle('active', state.cruise);
}
el.btnCruise.addEventListener('click', toggleCruise);

el.btnBoost.addEventListener('click', () => {
  state.boost = !state.boost;
  el.btnBoost.classList.toggle('active', state.boost);
});

function toggleCameraMode() {
  state.cameraMode = state.cameraMode === 'pov' ? 'chase' : 'pov';
  el.cockpit.classList.toggle('hidden', state.cameraMode !== 'pov');
  el.btnCamera.classList.toggle('active', state.cameraMode === 'chase');
  showPoiToast(state.cameraMode === 'pov' ? 'Kamera: POV Motor' : 'Kamera: Chase View');
}
el.btnCamera.addEventListener('click', toggleCameraMode);

function toggleSatellite() {
  state.satellite = !state.satellite;
  if (map.getLayer('satellite-layer')) {
    map.setLayoutProperty('satellite-layer', 'visibility', state.satellite ? 'visible' : 'none');
  }
  if (map.getLayer('motomaps-3d-buildings')) {
    map.setPaintProperty('motomaps-3d-buildings', 'fill-extrusion-opacity', state.satellite ? 0.55 : 0.92);
  }
  el.btnLayer.classList.toggle('active', state.satellite);
  showPoiToast(state.satellite ? 'Mode: 3D Satelit' : 'Mode: 3D Vector Street');
}
el.btnLayer.addEventListener('click', toggleSatellite);

function cycleSkyTheme() {
  state.skyIndex = (state.skyIndex + 1) % SKY_THEMES.length;
  applySkyTheme();
  showPoiToast(`Suasana: ${SKY_THEMES[state.skyIndex].label}`);
}
el.btnTime.addEventListener('click', cycleSkyTheme);

el.btnAudio.addEventListener('click', () => {
  state.audioEnabled = !state.audioEnabled;
  el.audioIconOn.classList.toggle('hidden', !state.audioEnabled);
  el.audioIconOff.classList.toggle('hidden', state.audioEnabled);
  if (state.audioEnabled) initEngineAudio();
  else stopEngineAudio();
});

// Touch Controls
function bindTouchHold(button, keyName) {
  const on = (e) => {
    e.preventDefault();
    keys[keyName] = true;
    button.classList.add('pressed');
  };
  const off = (e) => {
    e.preventDefault();
    keys[keyName] = false;
    button.classList.remove('pressed');
  };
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

// =========================================================
// 8. MAP LEARNING MODALS (BIG MAP, STREETS LOG, STREET VIEW)
// =========================================================
el.btnMinimapExpand.addEventListener('click', openBigMapModal);
el.btnCloseBigmap.addEventListener('click', closeBigMapModal);
el.bigmapModal.addEventListener('click', (e) => {
  if (e.target === el.bigmapModal) closeBigMapModal();
});

function openBigMapModal() {
  el.bigmapModal.classList.remove('hidden');
  if (!bigmap) {
    bigmap = new maplibregl.Map({
      container: 'bigmap-container',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [state.lng, state.lat],
      zoom: 14.5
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

    // Left click = Set Destination Target
    bigmap.on('click', (e) => {
      setTarget(e.lngLat.lat, e.lngLat.lng);
      closeBigMapModal();
    });
    // Right click = Instant Teleport
    bigmap.on('contextmenu', (e) => {
      state.lat = e.lngLat.lat;
      state.lng = e.lngLat.lng;
      state.trail.push([state.lng, state.lat]);
      closeBigMapModal();
      showPoiToast('Berpindah ke titik pilihan!');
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
    if (bigmap.getSource('big-trail')) {
      bigmap.getSource('big-trail').setData(makeTrailGeoJSON());
    }
  }
}

function closeBigMapModal() {
  el.bigmapModal.classList.add('hidden');
}

function setTarget(lat, lng) {
  state.target = { lat, lng, name: 'Titik Tujuan' };
  el.targetLabel.textContent = 'Menuju Tujuan';
  el.targetChip.classList.remove('hidden');

  if (targetMarkerMain) targetMarkerMain.remove();
  const tEl = document.createElement('div');
  tEl.className = 'target-pin';
  targetMarkerMain = new maplibregl.Marker({ element: tEl }).setLngLat([lng, lat]).addTo(map);

  if (bigmap) {
    if (bigmapTargetMarker) bigmapTargetMarker.remove();
    const tEl2 = document.createElement('div');
    tEl2.className = 'target-pin';
    bigmapTargetMarker = new maplibregl.Marker({ element: tEl2 }).setLngLat([lng, lat]).addTo(bigmap);
  }

  reverseGeocode(lat, lng).then((info) => {
    if (info && state.target) {
      state.target.name = info.street || info.area || 'Titik Tujuan';
      el.targetLabel.textContent = state.target.name;
    }
  });
}

function clearTarget() {
  state.target = null;
  el.targetChip.classList.add('hidden');
  if (targetMarkerMain) {
    targetMarkerMain.remove();
    targetMarkerMain = null;
  }
  if (bigmapTargetMarker) {
    bigmapTargetMarker.remove();
    bigmapTargetMarker = null;
  }
}
el.btnClearTarget.addEventListener('click', clearTarget);

// Discovered Streets Modal
el.btnStreetsLog.addEventListener('click', () => {
  el.streetsList.innerHTML = '';
  if (state.discoveredStreets.size === 0) {
    el.streetsList.innerHTML = '<div class="sv-loading">Belum ada jalan tercatat. Mulailah berkendara!</div>';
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
el.streetsModal.addEventListener('click', (e) => {
  if (e.target === el.streetsModal) el.streetsModal.classList.add('hidden');
});

// Real Street View Photo Peek Modal (KartaView API + Google Street View direct link)
el.btnStreetView.addEventListener('click', openStreetViewModal);
el.btnCloseSv.addEventListener('click', () => el.svModal.classList.add('hidden'));
el.svModal.addEventListener('click', (e) => {
  if (e.target === el.svModal) el.svModal.classList.add('hidden');
});

async function openStreetViewModal() {
  const lat = state.lat.toFixed(6);
  const lng = state.lng.toFixed(6);
  const heading = Math.round(state.bearing);

  el.svCaption.textContent = `${state.currentStreet} · ${lat}, ${lng}`;
  el.svGoogleLink.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}&heading=${heading}`;
  el.svBody.innerHTML = '<div class="sv-loading">Mencari foto street-level terdekat...</div>';
  el.svModal.classList.remove('hidden');

  try {
    const res = await fetch(
      `https://api.openstreetcam.org/2.0/photo/?lat=${lat}&lng=${lng}&radius=250&itemsPerPage=1`
    );
    if (!res.ok) throw new Error('KartaView error');
    const json = await res.json();
    const photo = json && json.result && json.result.data && json.result.data[0];
    if (photo && (photo.fileurlLTh || photo.fileurlProc || photo.fileurlTh)) {
      const imgUrl = photo.fileurlLTh || photo.fileurlProc || photo.fileurlTh;
      el.svBody.innerHTML = `<img src="${imgUrl}" alt="Foto Street View terdekat" />`;
    } else {
      el.svBody.innerHTML =
        '<div class="sv-loading">Belum ada foto KartaView di radius 250 m titik ini.<br/>Klik tombol <b>Buka di Google Street View ↗</b> di bawah untuk melihat panorama 360° aslinya.</div>';
    }
  } catch {
    el.svBody.innerHTML =
      '<div class="sv-loading">Foto KartaView sedang tidak tersedia di titik ini.<br/>Klik <b>Buka di Google Street View ↗</b> untuk melihat panorama Google Street View persis di posisi motormu.</div>';
  }
}

// =========================================================
// 9. GEOMETRY & HELPER UTILITIES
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

// Initialize UI
renderPresets();
