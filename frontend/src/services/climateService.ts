import type { LatLng } from '../types/gis';

export interface HourlyWeatherPoint {
  timeIso: string;
  hourLabel: string;
  irradianceWm2: number;
  cloudCoverPct: number;
  ambientTempC: number;
}

export interface DailyForecastPoint {
  dateIso: string;
  dayLabel: string;
  directSunlightHours: number;
  daylightHours: number;
  ghiKwhPerM2: number;
  maxTempC: number;
  precipProbPct: number;
}

export interface MonthlySunlightPoint {
  month: string;
  directSunHoursPerDay: number;
  cloudFactorPct: number;
}

export interface SiteClimateTelemetry {
  source: 'open-meteo-live' | 'india-climate-baseline';
  ambientTempC: number;
  peakAmbientTempC: number;
  liveIrradianceWm2: number;
  peakDesignIrradianceWm2: number;
  dniWm2: number;
  dailyGhiKwhPerM2: number;
  peakSunHoursPerDay: number;
  avgDirectSunlightHoursPerDay: number;
  seasonalConsistencyPct: number;
  cloudCoverPct: number;
  windSpeedMs: number;
  isDaylightNow: boolean;
  hourlyForecast: HourlyWeatherPoint[];
  sevenDayForecast: DailyForecastPoint[];
  seasonalProfile: MonthlySunlightPoint[];
  fetchedAt: string;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    shortwave_radiation?: number;
    direct_normal_irradiance?: number;
    cloud_cover?: number;
    wind_speed_10m?: number;
    is_day?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    shortwave_radiation?: number[];
    cloud_cover?: number[];
  };
  daily?: {
    time?: string[];
    shortwave_radiation_sum?: number[];
    sunshine_duration?: number[];
    daylight_duration?: number[];
    temperature_2m_max?: number[];
    precipitation_probability_max?: number[];
  };
}

const climateCache = new Map<string, SiteClimateTelemetry>();

const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

// Typical Indian monsoon/clear-sky seasonal multipliers (Jun-Sep monsoon dip)
const INDIA_SEASONAL_WEIGHTS = [
  1.06, 1.12, 1.18, 1.16, 1.08, 0.72,
  0.58, 0.64, 0.82, 0.98, 1.02, 1.04,
];

function buildSeasonalProfile(baseSunHours: number): {
  profile: MonthlySunlightPoint[];
  consistencyPct: number;
} {
  const profile = MONTHS.map((month, idx) => {
    const w = INDIA_SEASONAL_WEIGHTS[idx];
    const hrs = Number(Math.max(2.5, Math.min(10.5, baseSunHours * w)).toFixed(1));
    const cloudFactorPct = Math.round(Math.max(8, Math.min(82, (1.22 - w) * 105)));
    return { month, directSunHoursPerDay: hrs, cloudFactorPct };
  });
  const vals = profile.map((p) => p.directSunHoursPerDay);
  const minH = Math.min(...vals);
  const maxH = Math.max(...vals);
  const consistencyPct = maxH > 0 ? Math.round((minH / maxH) * 100) : 70;
  return { profile, consistencyPct };
}

function buildFallbackHourly(
  peakWm2: number,
  ambientTempC: number,
  cloudPct: number
): HourlyWeatherPoint[] {
  const now = new Date();
  const baseDate = now.toISOString().slice(0, 10);
  return Array.from({ length: 24 }, (_, hr) => {
    // Solar bell curve 06:00 -> 18:00
    const sunProgress = hr >= 6 && hr <= 18 ? Math.sin(((hr - 6) / 12) * Math.PI) : 0;
    const irr = Math.round(peakWm2 * Math.pow(sunProgress, 1.15));
    const temp = Number((ambientTempC - 5 + sunProgress * 7.5).toFixed(1));
    const hourLabel = `${String(hr).padStart(2, '0')}:00`;
    return {
      timeIso: `${baseDate}T${hourLabel}`,
      hourLabel,
      irradianceWm2: irr,
      cloudCoverPct: cloudPct,
      ambientTempC: temp,
    };
  });
}

function buildFallbackSevenDay(
  avgSunHours: number,
  ghi: number,
  maxTempC: number
): DailyForecastPoint[] {
  const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const today = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getTime() + i * 86400000);
    const wave = Math.sin(i * 1.1) * 0.45;
    const sunH = Number(Math.max(2.5, avgSunHours + wave).toFixed(1));
    return {
      dateIso: d.toISOString().slice(0, 10),
      dayLabel: days[d.getDay()],
      directSunlightHours: sunH,
      daylightHours: 12.1,
      ghiKwhPerM2: Number(Math.max(2.5, ghi + wave * 0.35).toFixed(2)),
      maxTempC: Number((maxTempC + wave * 1.2).toFixed(1)),
      precipProbPct: sunH < 5.5 ? 45 : 15,
    };
  });
}

/**
 * Deterministic Indian regional climate baseline based on latitude when offline or unreachable.
 */
export function buildIndiaClimateBaseline(location: LatLng): SiteClimateTelemetry {
  const absLat = Math.abs(location.lat);
  const latFactor = Math.max(0, Math.min(1, (34 - absLat) / 26));
  const dailyGhiKwhPerM2 = Number((4.65 + latFactor * 1.15).toFixed(2));
  const peakAmbientTempC = Number((26 + latFactor * 9).toFixed(1));
  const ambientTempC = Number((peakAmbientTempC - 3.5).toFixed(1));
  const peakDesignIrradianceWm2 = Math.round(790 + latFactor * 120);
  const avgDirectSunlightHoursPerDay = Number((5.4 + latFactor * 2.1).toFixed(1));
  const { profile, consistencyPct } = buildSeasonalProfile(avgDirectSunlightHoursPerDay);

  return {
    source: 'india-climate-baseline',
    ambientTempC,
    peakAmbientTempC,
    liveIrradianceWm2: peakDesignIrradianceWm2,
    peakDesignIrradianceWm2,
    dniWm2: Math.round(peakDesignIrradianceWm2 * 0.82),
    dailyGhiKwhPerM2,
    peakSunHoursPerDay: dailyGhiKwhPerM2,
    avgDirectSunlightHoursPerDay,
    seasonalConsistencyPct: consistencyPct,
    cloudCoverPct: 18,
    windSpeedMs: 2.6,
    isDaylightNow: true,
    hourlyForecast: buildFallbackHourly(peakDesignIrradianceWm2, ambientTempC, 18),
    sevenDayForecast: buildFallbackSevenDay(
      avgDirectSunlightHoursPerDay,
      dailyGhiKwhPerM2,
      peakAmbientTempC
    ),
    seasonalProfile: profile,
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchSiteClimateTelemetry(
  location: LatLng
): Promise<SiteClimateTelemetry> {
  const key = `${location.lat.toFixed(3)},${location.lng.toFixed(3)}`;
  const cached = climateCache.get(key);
  if (cached) return cached;

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', location.lat.toFixed(4));
  url.searchParams.set('longitude', location.lng.toFixed(4));
  url.searchParams.set(
    'current',
    'temperature_2m,shortwave_radiation,direct_normal_irradiance,cloud_cover,wind_speed_10m,is_day'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,shortwave_radiation,cloud_cover'
  );
  url.searchParams.set(
    'daily',
    'shortwave_radiation_sum,sunshine_duration,daylight_duration,temperature_2m_max,precipitation_probability_max'
  );
  url.searchParams.set('wind_speed_unit', 'ms');
  url.searchParams.set('timezone', 'Asia/Kolkata');
  url.searchParams.set('forecast_days', '7');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    window.clearTimeout(timer);

    if (!res.ok) {
      return buildIndiaClimateBaseline(location);
    }

    const data = (await res.json()) as OpenMeteoResponse;
    const cur = data.current;
    const baseline = buildIndiaClimateBaseline(location);

    const ambientTempC =
      typeof cur?.temperature_2m === 'number'
        ? Number(cur.temperature_2m.toFixed(1))
        : baseline.ambientTempC;

    const peakAmbientTempC =
      typeof data.daily?.temperature_2m_max?.[0] === 'number'
        ? Number(data.daily.temperature_2m_max[0].toFixed(1))
        : Math.max(ambientTempC, baseline.peakAmbientTempC);

    const liveIrradianceWm2 =
      typeof cur?.shortwave_radiation === 'number'
        ? Math.round(cur.shortwave_radiation)
        : 0;

    const dailyMj = data.daily?.shortwave_radiation_sum?.[0];
    const dailyGhiKwhPerM2 =
      typeof dailyMj === 'number' && dailyMj > 0
        ? Number((dailyMj / 3.6).toFixed(2))
        : baseline.dailyGhiKwhPerM2;

    const peakDesignIrradianceWm2 = Math.max(
      liveIrradianceWm2,
      Math.min(1000, Math.round(dailyGhiKwhPerM2 * 165))
    );

    // 24-hour forecast (first 24 entries)
    const hourlyTimes = data.hourly?.time ?? [];
    const hourlyIrr = data.hourly?.shortwave_radiation ?? [];
    const hourlyCloud = data.hourly?.cloud_cover ?? [];
    const hourlyTemp = data.hourly?.temperature_2m ?? [];

    const hourlyForecast: HourlyWeatherPoint[] =
      hourlyTimes.length >= 24
        ? hourlyTimes.slice(0, 24).map((t, i) => ({
            timeIso: t,
            hourLabel: t.slice(11, 16) || `${String(i).padStart(2, '0')}:00`,
            irradianceWm2: Math.round(hourlyIrr[i] ?? 0),
            cloudCoverPct: Math.round(hourlyCloud[i] ?? 0),
            ambientTempC: Number((hourlyTemp[i] ?? ambientTempC).toFixed(1)),
          }))
        : baseline.hourlyForecast;

    // 7-day forecast
    const dailyTimes = data.daily?.time ?? [];
    const dailySunSec = data.daily?.sunshine_duration ?? [];
    const dailyDaylightSec = data.daily?.daylight_duration ?? [];
    const dailyRadSum = data.daily?.shortwave_radiation_sum ?? [];
    const dailyMaxT = data.daily?.temperature_2m_max ?? [];
    const dailyPrecip = data.daily?.precipitation_probability_max ?? [];
    const weekdayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

    const sevenDayForecast: DailyForecastPoint[] =
      dailyTimes.length > 0
        ? dailyTimes.slice(0, 7).map((dt, i) => {
            const parsedDate = new Date(`${dt}T12:00:00`);
            const sunH =
              typeof dailySunSec[i] === 'number'
                ? Number((dailySunSec[i] / 3600).toFixed(1))
                : baseline.avgDirectSunlightHoursPerDay;
            const dayH =
              typeof dailyDaylightSec[i] === 'number'
                ? Number((dailyDaylightSec[i] / 3600).toFixed(1))
                : 12.0;
            const rad =
              typeof dailyRadSum[i] === 'number'
                ? Number((dailyRadSum[i] / 3.6).toFixed(2))
                : dailyGhiKwhPerM2;
            return {
              dateIso: dt,
              dayLabel: weekdayNames[parsedDate.getDay()] ?? 'DAY',
              directSunlightHours: sunH,
              daylightHours: dayH,
              ghiKwhPerM2: rad,
              maxTempC: Number((dailyMaxT[i] ?? peakAmbientTempC).toFixed(1)),
              precipProbPct: Math.round(dailyPrecip[i] ?? 15),
            };
          })
        : baseline.sevenDayForecast;

    const avgDirectSunlightHoursPerDay = Number(
      (
        sevenDayForecast.reduce((acc, d) => acc + d.directSunlightHours, 0) /
        Math.max(1, sevenDayForecast.length)
      ).toFixed(1)
    );

    const { profile, consistencyPct } = buildSeasonalProfile(
      avgDirectSunlightHoursPerDay
    );

    const telemetry: SiteClimateTelemetry = {
      source: 'open-meteo-live',
      ambientTempC,
      peakAmbientTempC,
      liveIrradianceWm2,
      peakDesignIrradianceWm2,
      dniWm2:
        typeof cur?.direct_normal_irradiance === 'number'
          ? Math.round(cur.direct_normal_irradiance)
          : baseline.dniWm2,
      dailyGhiKwhPerM2,
      peakSunHoursPerDay: dailyGhiKwhPerM2,
      avgDirectSunlightHoursPerDay,
      seasonalConsistencyPct: consistencyPct,
      cloudCoverPct:
        typeof cur?.cloud_cover === 'number'
          ? Math.round(cur.cloud_cover)
          : baseline.cloudCoverPct,
      windSpeedMs:
        typeof cur?.wind_speed_10m === 'number'
          ? Number(cur.wind_speed_10m.toFixed(1))
          : baseline.windSpeedMs,
      isDaylightNow: cur?.is_day === 1 || liveIrradianceWm2 >= 40,
      hourlyForecast,
      sevenDayForecast,
      seasonalProfile: profile,
      fetchedAt: new Date().toISOString(),
    };

    climateCache.set(key, telemetry);
    return telemetry;
  } catch {
    window.clearTimeout(timer);
    return buildIndiaClimateBaseline(location);
  }
}
