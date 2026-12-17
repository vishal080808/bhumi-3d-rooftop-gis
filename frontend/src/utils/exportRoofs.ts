import type { SavedRoof } from '../types/gis';

function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number | undefined): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRoofsAsCsv(roofs: SavedRoof[], filenamePrefix = 'bhumi3d-roofs'): void {
  const headers = [
    'id',
    'label',
    'address',
    'latitude',
    'longitude',
    'area_m2',
    'area_sqft',
    'perimeter_m',
    'perimeter_ft',
    'height_m',
    'floors',
    'source',
    'solar_segments',
    'solar_primary_pitch_deg',
    'solar_primary_azimuth_deg',
    'solar_sunshine_hrs_yr',
    'saved_at',
  ];

  const rows = roofs.map((r) => {
    const primarySeg = r.solarInsights?.roofSegments?.[0];
    return [
      r.id,
      r.label,
      r.address,
      r.centroid.lat.toFixed(6),
      r.centroid.lng.toFixed(6),
      r.areaSqM.toFixed(2),
      r.areaSqFt.toFixed(2),
      r.perimeterM.toFixed(2),
      r.perimeterFt.toFixed(2),
      r.heightMeters.toFixed(1),
      r.floors,
      r.source,
      r.solarInsights?.roofSegments?.length ?? '',
      primarySeg ? primarySeg.pitchDegrees.toFixed(1) : '',
      primarySeg ? primarySeg.azimuthDegrees.toFixed(1) : '',
      r.solarInsights?.maxSunshineHoursPerYear
        ? r.solarInsights.maxSunshineHoursPerYear.toFixed(0)
        : '',
      r.savedAt,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csv = [headers.join(','), ...rows].join('\r\n');
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(csv, `${filenamePrefix}-${stamp}.csv`, 'text/csv;charset=utf-8;');
}

export function exportRoofsAsGeoJson(
  roofs: SavedRoof[],
  filenamePrefix = 'bhumi3d-roofs'
): void {
  const featureCollection = {
    type: 'FeatureCollection',
    features: roofs.map((r) => {
      const ring =
        r.polygon.length > 0 &&
        (r.polygon[0][0] !== r.polygon[r.polygon.length - 1][0] ||
          r.polygon[0][1] !== r.polygon[r.polygon.length - 1][1])
          ? [...r.polygon, r.polygon[0]]
          : r.polygon;

      return {
        type: 'Feature',
        id: r.id,
        properties: {
          label: r.label,
          address: r.address,
          latitude: Number(r.centroid.lat.toFixed(6)),
          longitude: Number(r.centroid.lng.toFixed(6)),
          area_m2: Number(r.areaSqM.toFixed(2)),
          area_sqft: Number(r.areaSqFt.toFixed(2)),
          perimeter_m: Number(r.perimeterM.toFixed(2)),
          perimeter_ft: Number(r.perimeterFt.toFixed(2)),
          height_m: Number(r.heightMeters.toFixed(1)),
          floors: r.floors,
          source: r.source,
          solar_insights: r.solarInsights ?? null,
          saved_at: r.savedAt,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
      };
    }),
  };

  const json = JSON.stringify(featureCollection, null, 2);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(json, `${filenamePrefix}-${stamp}.geojson`, 'application/geo+json;charset=utf-8;');
}
