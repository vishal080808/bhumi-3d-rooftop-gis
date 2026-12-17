import type {
  LatLng,
  RoofSegmentStat,
  SolarBuildingInsights,
  SolarLookupResult,
} from '../types/gis';
import { m2ToSqFt } from '../utils/geodesy';

interface RawSolarResponse {
  name?: string;
  center?: { latitude: number; longitude: number };
  imageryDate?: { year: number; month: number; day: number };
  imageryQuality?: 'HIGH' | 'MEDIUM' | 'LOW';
  solarPotential?: {
    maxArrayPanelsCount?: number;
    maxSunshineHoursPerYear?: number;
    carbonOffsetFactorKgPerMwh?: number;
    wholeRoofStats?: {
      areaMeters2?: number;
      groundAreaMeters2?: number;
    };
    roofSegmentStats?: Array<{
      pitchDegrees?: number;
      azimuthDegrees?: number;
      stats?: { areaMeters2?: number };
      center?: { latitude: number; longitude: number };
    }>;
    solarPanelConfigs?: Array<{
      panelsCount?: number;
      yearlyEnergyDcKwh?: number;
    }>;
  };
}

const solarCache = new Map<string, SolarLookupResult>();

export async function fetchSolarBuildingInsights(
  location: LatLng,
  apiKey: string
): Promise<SolarLookupResult> {
  if (!apiKey.trim()) {
    return {
      status: 'unavailable',
      message: 'Google Maps API key required for Solar API rooftop telemetry.',
      insights: null,
    };
  }

  const cacheKey = `${location.lat.toFixed(5)},${location.lng.toFixed(5)}`;
  const cached = solarCache.get(cacheKey);
  if (cached) return cached;

  const url = new URL(
    'https://solar.googleapis.com/v1/buildingInsights:findClosest'
  );
  url.searchParams.set('location.latitude', location.lat.toFixed(6));
  url.searchParams.set('location.longitude', location.lng.toFixed(6));
  url.searchParams.set('requiredQuality', 'LOW');
  url.searchParams.set('key', apiKey);

  try {
    const res = await fetch(url.toString());

    if (res.status === 404) {
      const result: SolarLookupResult = {
        status: 'unavailable',
        message:
          'Google Solar API imagery is not available for this exact building yet. Showing geodesic footprint geometry.',
        insights: null,
      };
      solarCache.set(cacheKey, result);
      return result;
    }

    if (res.status === 403 || res.status === 401) {
      const result: SolarLookupResult = {
        status: 'forbidden',
        message:
          'Solar API returned access denied. Enable "Solar API" in Google Cloud Console for your key, or use geodesic + manual polygon mode.',
        insights: null,
      };
      return result;
    }

    if (!res.ok) {
      return {
        status: 'error',
        message: `Solar API returned HTTP ${res.status}. Using geodesic footprint calculation.`,
        insights: null,
      };
    }

    const data = (await res.json()) as RawSolarResponse;
    const sp = data.solarPotential;
    const wholeM2 = sp?.wholeRoofStats?.areaMeters2;

    const roofSegments: RoofSegmentStat[] = (sp?.roofSegmentStats ?? [])
      .map((seg) => ({
        pitchDegrees: seg.pitchDegrees ?? 0,
        azimuthDegrees: seg.azimuthDegrees ?? 0,
        areaMeters2: seg.stats?.areaMeters2 ?? 0,
        center: seg.center
          ? { lat: seg.center.latitude, lng: seg.center.longitude }
          : undefined,
      }))
      .sort((a, b) => b.areaMeters2 - a.areaMeters2);

    const bestConfig =
      sp?.solarPanelConfigs && sp.solarPanelConfigs.length > 0
        ? sp.solarPanelConfigs[sp.solarPanelConfigs.length - 1]
        : undefined;

    const imageryDate = data.imageryDate
      ? `${data.imageryDate.year}-${String(data.imageryDate.month).padStart(2, '0')}-${String(data.imageryDate.day).padStart(2, '0')}`
      : undefined;

    const insights: SolarBuildingInsights = {
      name: data.name,
      center: data.center
        ? { lat: data.center.latitude, lng: data.center.longitude }
        : undefined,
      wholeRoofAreaM2: wholeM2,
      wholeRoofAreaSqFt: wholeM2 !== undefined ? m2ToSqFt(wholeM2) : undefined,
      maxSunshineHoursPerYear: sp?.maxSunshineHoursPerYear,
      maxArrayPanelsCount: sp?.maxArrayPanelsCount,
      yearlyEnergyDcKwh: bestConfig?.yearlyEnergyDcKwh,
      carbonOffsetFactorKgPerMwh: sp?.carbonOffsetFactorKgPerMwh,
      roofSegments,
      imageryDate,
      imageryQuality: data.imageryQuality,
    };

    const result: SolarLookupResult = {
      status: 'ok',
      insights,
    };
    solarCache.set(cacheKey, result);
    return result;
  } catch {
    return {
      status: 'error',
      message:
        'Could not reach Google Solar API. Using geodesic footprint calculation.',
      insights: null,
    };
  }
}
