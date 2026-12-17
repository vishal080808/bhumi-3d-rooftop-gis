import type { BuildingFeature, LatLng, LngLatTuple } from '../types/gis';

const EARTH_RADIUS_M = 6378137;
const DEG_TO_RAD = Math.PI / 180;
export const M2_TO_SQFT = 10.7639104167;
export const M_TO_FT = 3.280839895;

export function m2ToSqFt(m2: number): number {
  return m2 * M2_TO_SQFT;
}

export function mToFt(m: number): number {
  return m * M_TO_FT;
}

/**
 * Computes exact spherical geodesic area (m^2) of a geographic polygon using
 * the WGS-84 spherical excess formula (matching Google Maps Geometry Spherical computeArea).
 */
export function computeGeodesicAreaSqM(ring: LngLatTuple[]): number {
  if (ring.length < 3) return 0;

  const closed =
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring
      : [...ring, ring[0]];

  let total = 0;
  for (let i = 0; i < closed.length - 1; i++) {
    const [lng1, lat1] = closed[i];
    const [lng2, lat2] = closed[i + 1];

    const phi1 = lat1 * DEG_TO_RAD;
    const phi2 = lat2 * DEG_TO_RAD;
    const dLambda = (lng2 - lng1) * DEG_TO_RAD;

    total += dLambda * (2 + Math.sin(phi1) + Math.sin(phi2));
  }

  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/**
 * Great-circle Haversine distance in meters between two [lng, lat] points.
 */
export function haversineDistanceM(a: LngLatTuple, b: LngLatTuple): number {
  const lat1 = a[1] * DEG_TO_RAD;
  const lat2 = b[1] * DEG_TO_RAD;
  const dLat = (b[1] - a[1]) * DEG_TO_RAD;
  const dLng = (b[0] - a[0]) * DEG_TO_RAD;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Computes closed polygon perimeter in meters.
 */
export function computePolygonPerimeterM(ring: LngLatTuple[]): number {
  if (ring.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const curr = ring[i];
    const next = ring[(i + 1) % ring.length];
    total += haversineDistanceM(curr, next);
  }
  return total;
}

/**
 * Computes centroid of a polygon ring in LatLng.
 */
export function computePolygonCentroid(ring: LngLatTuple[]): LatLng {
  if (ring.length === 0) return { lat: 21.1458, lng: 79.0882 };
  if (ring.length < 3) {
    const sum = ring.reduce(
      (acc, pt) => [acc[0] + pt[0], acc[1] + pt[1]],
      [0, 0]
    );
    return { lat: sum[1] / ring.length, lng: sum[0] / ring.length };
  }

  let areaAcc = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    const cross = x0 * y1 - x1 * y0;
    areaAcc += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }

  if (Math.abs(areaAcc) < 1e-12) {
    const sum = ring.reduce(
      (acc, pt) => [acc[0] + pt[0], acc[1] + pt[1]],
      [0, 0]
    );
    return { lat: sum[1] / ring.length, lng: sum[0] / ring.length };
  }

  const factor = 1 / (3 * areaAcc);
  return {
    lng: cx * factor,
    lat: cy * factor,
  };
}

/**
 * Ensures ring is closed ([first === last]) for GeoJSON / deck.gl PolygonLayer.
 */
export function closePolygonRing(ring: LngLatTuple[]): LngLatTuple[] {
  if (ring.length < 3) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

/**
 * Strips duplicate closing vertex for editing vertices.
 */
export function openPolygonRing(ring: LngLatTuple[]): LngLatTuple[] {
  if (ring.length < 2) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    return ring.slice(0, -1);
  }
  return ring;
}

/**
 * Snap a [lng, lat] point to nearby building vertices or edges within thresholdMeters.
 */
export function snapToBuildingGeometry(
  point: LngLatTuple,
  buildings: BuildingFeature[],
  thresholdMeters = 2.5
): { snapped: LngLatTuple; snapType: 'vertex' | 'edge' | 'none' } {
  let bestDist = thresholdMeters;
  let bestPoint: LngLatTuple = point;
  let snapType: 'vertex' | 'edge' | 'none' = 'none';

  // Quick degree bounding filter (~111km/deg)
  const degMargin = (thresholdMeters / 111000) * 3;

  for (const b of buildings) {
    if (
      Math.abs(b.centroid.lat - point[1]) > degMargin + 0.002 ||
      Math.abs(b.centroid.lng - point[0]) > degMargin + 0.002
    ) {
      continue;
    }

    const verts = openPolygonRing(b.polygon);
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      const d = haversineDistanceM(point, v);
      if (d < bestDist) {
        bestDist = d;
        bestPoint = v;
        snapType = 'vertex';
      }
    }

    // Edge projection snap if no vertex snap already tighter
    if (snapType !== 'vertex') {
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const bPt = verts[(i + 1) % verts.length];
        const proj = projectPointToSegment(point, a, bPt);
        const d = haversineDistanceM(point, proj);
        if (d < bestDist) {
          bestDist = d;
          bestPoint = proj;
          snapType = 'edge';
        }
      }
    }
  }

  return { snapped: bestPoint, snapType };
}

function projectPointToSegment(
  p: LngLatTuple,
  a: LngLatTuple,
  b: LngLatTuple
): LngLatTuple {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return a;
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq)
  );
  return [a[0] + t * dx, a[1] + t * dy];
}

export function azimuthToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 45) % 8];
}

export function formatNumber(val: number, decimals = 1): string {
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatAreaM2(m2: number): string {
  return `${formatNumber(m2, m2 >= 100 ? 0 : 1)} m²`;
}

export function formatAreaSqFt(sqFt: number): string {
  return `${formatNumber(sqFt, 0)} sq. ft.`;
}

export function parseCoordinateQuery(input: string): LatLng | null {
  const cleaned = input
    .trim()
    .replace(/[°NSWEnswe]/g, ' ')
    .replace(/\s+/g, ' ');
  const match = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}
