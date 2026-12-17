import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const STATE_FALLBACK_TARIFFS = {
  'andhra pradesh': { rate: 6.95, utility: 'APSPDCL' },
  'arunachal pradesh': { rate: 4.8, utility: 'DOPAP' },
  assam: { rate: 6.75, utility: 'APDCL' },
  bihar: { rate: 7.42, utility: 'NBPDCL' },
  chandigarh: { rate: 5.25, utility: 'CED' },
  chhattisgarh: { rate: 6.1, utility: 'CSPDCL' },
  delhi: { rate: 6.5, utility: 'BRPL' },
  'nct of delhi': { rate: 6.5, utility: 'BRPL' },
  goa: { rate: 4.95, utility: 'GED' },
  gujarat: { rate: 5.8, utility: 'UGVCL' },
  haryana: { rate: 6.65, utility: 'DHBVN' },
  'himachal pradesh': { rate: 5.15, utility: 'HPSEBL' },
  'jammu and kashmir': { rate: 4.75, utility: 'JPDCL' },
  jharkhand: { rate: 6.3, utility: 'JBVNL' },
  karnataka: { rate: 7.15, utility: 'BESCOM' },
  kerala: { rate: 6.9, utility: 'KSEB' },
  'madhya pradesh': { rate: 6.85, utility: 'MPMKVVCL' },
  maharashtra: { rate: 8.45, utility: 'MSEDCL' },
  manipur: { rate: 6.2, utility: 'MSPDCL' },
  meghalaya: { rate: 6.1, utility: 'MePDCL' },
  mizoram: { rate: 5.75, utility: 'P&ED' },
  nagaland: { rate: 5.85, utility: 'DoPN' },
  odisha: { rate: 6.2, utility: 'TPCODL' },
  puducherry: { rate: 5.4, utility: 'PED' },
  punjab: { rate: 6.75, utility: 'PSPCL' },
  rajasthan: { rate: 7.65, utility: 'JVVNL' },
  sikkim: { rate: 4.9, utility: 'Sikkim Power' },
  'tamil nadu': { rate: 6.8, utility: 'TANGEDCO' },
  telangana: { rate: 7.5, utility: 'TGSPDCL' },
  tripura: { rate: 6.45, utility: 'TSECL' },
  'uttar pradesh': { rate: 7.0, utility: 'UPPCL' },
  uttarakhand: { rate: 5.95, utility: 'UPCL' },
  'west bengal': { rate: 7.9, utility: 'CESC' },
};

const CITY_UTILITY_HINTS = {
  bengaluru: 'bescom',
  bangalore: 'bescom',
  mumbai: 'best',
  pune: 'msedcl',
  nagpur: 'msedcl',
  delhi: 'brpl',
  'new delhi': 'ndmc',
  hyderabad: 'tgspdcl',
  chennai: 'tangedco',
  kolkata: 'cesc',
  jaipur: 'jvvnl',
  ahmedabad: 'torrent-power-ahmedabad',
  surat: 'dgvcl',
  lucknow: 'mvvnl',
  patna: 'nbpdcl',
  bhubaneswar: 'tpcodl',
  kochi: 'kseb',
  thiruvananthapuram: 'kseb',
  chandigarh: 'ced',
};

const responseCache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 15;

export function readDotEnv(cwd = process.cwd()) {
  const vars = {};
  const searchDirs = [
    cwd,
    path.join(cwd, 'env'),
    path.resolve(__dirname, '../env'),
  ];
  for (const dir of searchDirs) {
    for (const file of ['.env', '.env.local']) {
      const full = path.join(dir, file);
      if (!fs.existsSync(full)) continue;
      const raw = fs.readFileSync(full, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let val = trimmed.slice(eq + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        vars[key] = val;
      }
    }
  }
  return vars;
}

function normalizeStateName(rawState) {
  if (!rawState) return '';
  return rawState
    .toLowerCase()
    .replace(/\bnct of\b/g, '')
    .replace(/\bunion territory of\b/g, '')
    .replace(/&/g, 'and')
    .replace(/\s+/g, ' ')
    .trim();
}

function toStateSlug(stateName) {
  return normalizeStateName(stateName)
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-');
}

async function geocodeIndianLocation(lat, lng, googleApiKey) {
  if (googleApiKey && !googleApiKey.startsWith('your_')) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${lat},${lng}`);
      url.searchParams.set('key', googleApiKey);

      const res = await fetch(url.toString());
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'OK' && Array.isArray(data.results) && data.results.length > 0) {
          let state = '';
          let city = '';
          for (const result of data.results) {
            for (const comp of result.address_components ?? []) {
              const types = comp.types ?? [];
              if (!state && types.includes('administrative_area_level_1')) {
                state = comp.long_name;
              }
              if (
                !city &&
                (types.includes('locality') ||
                  types.includes('administrative_area_level_3') ||
                  types.includes('administrative_area_level_2'))
              ) {
                city = comp.long_name;
              }
            }
            if (state && city) break;
          }
          if (state) {
            return { state, city: city || state, geocoder: 'google' };
          }
        }
      }
    } catch {
      // Fall back to Nominatim if Google Geocoding fails or is offline
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&zoom=10&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Bhumi3D-SolarCAD/1.0',
      },
    });
    if (res.ok) {
      const data = await res.json();
      const addr = data.address ?? {};
      const state = addr.state || addr.region || 'Karnataka';
      const city =
        addr.city || addr.town || addr.state_district || addr.county || state;
      return { state, city, geocoder: 'nominatim' };
    }
  } catch {
    // Fall through to safe default
  }

  return { state: 'Karnataka', city: 'Bengaluru', geocoder: 'fallback' };
}

function extractTariffRateFromAtlasPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const priorityKeys = [
    'effective_rate',
    'energy_rate',
    'energy_charge',
    'per_unit_rate',
    'unit_rate',
    'rate_per_kwh',
    'marginal_rate',
    'rate_inr_kwh',
    'tariff',
    'rate',
  ];

  const queue = [payload];
  const visited = new Set();

  while (queue.length > 0) {
    const curr = queue.shift();
    if (!curr || typeof curr !== 'object' || visited.has(curr)) continue;
    visited.add(curr);

    if (Array.isArray(curr)) {
      for (const item of curr) queue.push(item);
      continue;
    }

    for (const key of priorityKeys) {
      const val = curr[key];
      const num = typeof val === 'number' ? val : typeof val === 'string' ? parseFloat(val) : NaN;
      if (Number.isFinite(num) && num >= 1.0 && num <= 25.0) {
        return Number(num.toFixed(2));
      }
    }

    for (const child of Object.values(curr)) {
      if (child && typeof child === 'object') {
        queue.push(child);
      }
    }
  }

  return null;
}

function extractUtilityAndSchedule(cataloguePayload) {
  if (!cataloguePayload || typeof cataloguePayload !== 'object') {
    return { utility: '', schedule: '' };
  }

  const list =
    cataloguePayload.items ||
    cataloguePayload.schedules ||
    cataloguePayload.utilities ||
    cataloguePayload.data ||
    (Array.isArray(cataloguePayload) ? cataloguePayload : []);

  if (!Array.isArray(list) || list.length === 0) {
    return { utility: '', schedule: '' };
  }

  const preferred =
    list.find((item) =>
      String(item?.rate_class || item?.category || '')
        .toLowerCase()
        .includes('residential')
    ) || list[0];

  return {
    utility: String(
      preferred?.utility_slug || preferred?.utility || preferred?.discom || ''
    ),
    schedule: String(
      preferred?.schedule_code || preferred?.schedule || preferred?.code || ''
    ),
  };
}

async function fetchIndiaEnergyAtlasTariff(state, city, atlasApiKey) {
  const stateSlug = toStateSlug(state);
  const cityKey = city.toLowerCase().trim();
  const hintedUtility = CITY_UTILITY_HINTS[cityKey] || '';

  const headers = {
    Accept: 'application/json',
    'X-API-Key': atlasApiKey,
  };

  // Step 1: Resolve utility & schedule via Tariff Catalogue
  let utility = hintedUtility;
  let schedule = '';

  const catalogueUrls = [
    `https://api.energymap.in/developer/v1/tariff/catalogue`,
    `https://energymap.in/developer/v1/tariff/catalogue`,
  ];

  for (const base of catalogueUrls) {
    try {
      const catUrl = new URL(base);
      catUrl.searchParams.set('state', stateSlug);
      if (utility) catUrl.searchParams.set('utility', utility);
      catUrl.searchParams.set('rate_class', 'residential');

      const catRes = await fetch(catUrl.toString(), { headers });
      if (catRes.status === 401 || catRes.status === 403) {
        return {
          ok: false,
          status: catRes.status,
          error: `India Energy Atlas API returned HTTP ${catRes.status} (check ATLAS_API_KEY).`,
        };
      }
      if (catRes.ok) {
        const catJson = await catRes.json();
        const extracted = extractUtilityAndSchedule(catJson);
        if (extracted.utility) utility = extracted.utility;
        if (extracted.schedule) schedule = extracted.schedule;
        const inlineRate = extractTariffRateFromAtlasPayload(catJson);
        if (inlineRate !== null && !schedule) {
          return {
            ok: true,
            rateInrPerKwh: inlineRate,
            utility: utility || hintedUtility || state,
          };
        }
        break;
      }
    } catch {
      // try next base
    }
  }

  // Step 2: Query Current Rate resolver
  const currentUrls = [
    `https://api.energymap.in/developer/v1/tariff/current`,
    `https://energymap.in/developer/v1/tariff/current`,
  ];

  for (const base of currentUrls) {
    try {
      const curUrl = new URL(base);
      curUrl.searchParams.set('state', stateSlug);
      if (utility) curUrl.searchParams.set('utility', utility);
      if (schedule) curUrl.searchParams.set('schedule', schedule);
      curUrl.searchParams.set('rate_class', 'residential');

      const curRes = await fetch(curUrl.toString(), { headers });
      if (curRes.status === 401 || curRes.status === 403) {
        return {
          ok: false,
          status: curRes.status,
          error: `India Energy Atlas API returned HTTP ${curRes.status} (check ATLAS_API_KEY).`,
        };
      }
      if (!curRes.ok) continue;

      const curJson = await curRes.json();
      const rate = extractTariffRateFromAtlasPayload(curJson);
      if (rate !== null) {
        return {
          ok: true,
          rateInrPerKwh: rate,
          utility:
            String(
              curJson?.utility_name ||
                curJson?.utility ||
                utility ||
                hintedUtility ||
                state
            ),
        };
      }
    } catch {
      // try next base
    }
  }

  return {
    ok: false,
    status: 502,
    error: 'Could not resolve a live tariff from India Energy Atlas API for this jurisdiction.',
  };
}

export async function resolveTariffForCoordinates(lat, lng, env = {}) {
  const mergedEnv = { ...readDotEnv(), ...process.env, ...env };
  const atlasApiKey = (mergedEnv.ATLAS_API_KEY || '').trim();
  const googleApiKey = (
    mergedEnv.GOOGLE_MAPS_API_KEY ||
    mergedEnv.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();

  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${atlasApiKey ? 'live' : 'fallback'}`;
  const cached = responseCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.payload;
  }

  const geo = await geocodeIndianLocation(lat, lng, googleApiKey);
  const normState = normalizeStateName(geo.state);
  const stateRef = STATE_FALLBACK_TARIFFS[normState] ?? {
    rate: 7.5,
    utility: 'SERC Reference',
  };

  if (atlasApiKey && atlasApiKey !== 'your_india_energy_atlas_api_key') {
    const atlasRes = await fetchIndiaEnergyAtlasTariff(
      geo.state,
      geo.city,
      atlasApiKey
    );
    if (atlasRes.ok) {
      const payload = {
        ok: true,
        rateInrPerKwh: atlasRes.rateInrPerKwh,
        state: geo.state,
        city: geo.city,
        utility: atlasRes.utility,
        geocoder: geo.geocoder,
        source: 'india-energy-atlas',
        isLive: true,
      };
      responseCache.set(cacheKey, { ts: Date.now(), payload });
      return payload;
    }

    const fallbackPayload = {
      ok: true,
      rateInrPerKwh: stateRef.rate,
      state: geo.state,
      city: geo.city,
      utility: stateRef.utility,
      geocoder: geo.geocoder,
      source: 'state-baseline-fallback',
      isLive: false,
      warning: atlasRes.error,
    };
    return fallbackPayload;
  }

  const payload = {
    ok: true,
    rateInrPerKwh: stateRef.rate,
    state: geo.state,
    city: geo.city,
    utility: stateRef.utility,
    geocoder: geo.geocoder,
    source: 'state-baseline-fallback',
    isLive: false,
    warning:
      'ATLAS_API_KEY is not configured in .env; using location SERC state reference rate.',
  };
  responseCache.set(cacheKey, { ts: Date.now(), payload });
  return payload;
}

export async function handleTariffHttpRequest(req, res, env = {}) {
  try {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    let lat = parseFloat(urlObj.searchParams.get('lat') ?? '');
    let lng = parseFloat(urlObj.searchParams.get('lng') ?? '');

    if (req.method === 'POST' && (Number.isNaN(lat) || Number.isNaN(lng))) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      if (bodyStr) {
        const parsed = JSON.parse(bodyStr);
        lat = Number(parsed.lat);
        lng = Number(parsed.lng);
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: 'Valid lat and lng query parameters are required.',
        })
      );
      return;
    }

    const result = await resolveTariffForCoordinates(lat, lng, env);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : 'Tariff lookup failed.',
      })
    );
  }
}
