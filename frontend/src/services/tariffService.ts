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

export async function fetchLocationTariff(
  location: LatLng,
  signal?: AbortSignal
): Promise<LocationTariffResult> {
  const params = new URLSearchParams({
    lat: location.lat.toFixed(6),
    lng: location.lng.toFixed(6),
  });

  const res = await fetch(`/api/tariff?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    throw new Error(`Tariff API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as LocationTariffResult;
  if (!data.ok || !Number.isFinite(data.rateInrPerKwh)) {
    throw new Error('Invalid tariff payload received from backend');
  }

  return data;
}
