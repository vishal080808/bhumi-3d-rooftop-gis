import type { LatLng } from '../types/gis';

export interface LocationTariffResult {
  ok: boolean;
  rateInrPerKwh: number;
  state: string;
  city: string;
  utility: string;
  geocoder: 'google' | 'nominatim' | 'fallback';
  source: 'india-energy-atlas' | 'state-baseline-fallback';
  isLive: boolean;
  warning?: string;
}

const CLIENT_STATE_FALLBACKS: Record<string, { rate: number; utility: string }> = {
  'andhra pradesh': { rate: 6.95, utility: 'APSPDCL' },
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
  jharkhand: { rate: 6.3, utility: 'JBVNL' },
  karnataka: { rate: 7.15, utility: 'BESCOM' },
  kerala: { rate: 6.9, utility: 'KSEB' },
  'madhya pradesh': { rate: 6.85, utility: 'MPMKVVCL' },
  maharashtra: { rate: 8.45, utility: 'MSEDCL' },
  odisha: { rate: 6.2, utility: 'TPCODL' },
  punjab: { rate: 6.75, utility: 'PSPCL' },
  rajasthan: { rate: 7.65, utility: 'JVVNL' },
  'tamil nadu': { rate: 6.8, utility: 'TANGEDCO' },
  telangana: { rate: 7.5, utility: 'TGSPDCL' },
  'uttar pradesh': { rate: 7.0, utility: 'UPPCL' },
  uttarakhand: { rate: 5.95, utility: 'UPCL' },
  'west bengal': { rate: 7.9, utility: 'CESC' },
};

async function staticSiteFallbackTariff(
  location: LatLng,
  signal?: AbortSignal
): Promise<LocationTariffResult> {
  let state = 'Karnataka';
  let city = 'Bengaluru';
  let geocoder: 'nominatim' | 'fallback' = 'fallback';

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${location.lat.toFixed(6)}&lon=${location.lng.toFixed(6)}&zoom=10&addressdetails=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const data = (await res.json()) as {
        address?: {
          state?: string;
          city?: string;
          town?: string;
          state_district?: string;
        };
      };
      if (data.address?.state) {
        state = data.address.state;
        city =
          data.address.city ||
          data.address.town ||
          data.address.state_district ||
          state;
        geocoder = 'nominatim';
      }
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
  }

  const key = state
    .toLowerCase()
    .replace(/\bnct of\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const ref = CLIENT_STATE_FALLBACKS[key] ?? {
    rate: 7.5,
    utility: 'SERC Reference',
  };

  return {
    ok: true,
    rateInrPerKwh: ref.rate,
    state,
    city,
    utility: ref.utility,
    geocoder,
    source: 'state-baseline-fallback',
    isLive: false,
    warning:
      'Static deployment active; using location SERC state reference rate.',
  };
}

export async function fetchLocationTariff(
  location: LatLng,
  signal?: AbortSignal
): Promise<LocationTariffResult> {
  const params = new URLSearchParams({
    lat: location.lat.toFixed(6),
    lng: location.lng.toFixed(6),
  });

  try {
    const res = await fetch(`/api/tariff?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as LocationTariffResult;
      if (data.ok && Number.isFinite(data.rateInrPerKwh)) {
        return data;
      }
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
  }

  return staticSiteFallbackTariff(location, signal);
}
