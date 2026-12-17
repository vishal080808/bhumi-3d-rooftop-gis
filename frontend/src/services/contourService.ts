import type { ContourLine, LngLatTuple, ViewportBounds } from '../types/gis';

// Terrarium DEM elevation tiles (free, CORS-enabled, 30m India DEM)
const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const CONTOUR_CACHE = new Map<string, ContourLine[]>();
const INFLIGHT_CONTOURS = new Map<string, Promise<ContourLine[]>>();

function lngToTileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * Math.pow(2, z));
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, z)
  );
}

function tileXToLng(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function decodeTerrariumElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Generates marching-squares iso-contour segments from a sampled elevation grid.
 */
function extractContoursFromGrid(
  grid: Float32Array,
  size: number,
  tileX: number,
  tileY: number,
  zoom: number,
  intervalMeters: number
): ContourLine[] {
  let minElev = Infinity;
  let maxElev = -Infinity;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    if (v < minElev) minElev = v;
    if (v > maxElev) maxElev = v;
  }

  if (!Number.isFinite(minElev) || maxElev - minElev < intervalMeters * 0.6) {
    return [];
  }

  const startLevel = Math.ceil(minElev / intervalMeters) * intervalMeters;
  const endLevel = Math.floor(maxElev / intervalMeters) * intervalMeters;

  const lines: ContourLine[] = [];
  const stepMax = 10; // cap levels per tile for crisp aesthetics
  const actualInterval =
    (endLevel - startLevel) / intervalMeters > stepMax
      ? intervalMeters * 2
      : intervalMeters;

  for (
    let level = startLevel;
    level <= endLevel;
    level += actualInterval
  ) {
    const major = Math.round(level) % (actualInterval * 4) === 0;

    for (let row = 0; row < size - 1; row++) {
      for (let col = 0; col < size - 1; col++) {
        const tl = grid[row * size + col];
        const tr = grid[row * size + (col + 1)];
        const br = grid[(row + 1) * size + (col + 1)];
        const bl = grid[(row + 1) * size + col];

        let mask = 0;
        if (tl >= level) mask |= 8;
        if (tr >= level) mask |= 4;
        if (br >= level) mask |= 2;
        if (bl >= level) mask |= 1;

        if (mask === 0 || mask === 15) continue;

        const interp = (a: number, b: number): number => {
          const denom = b - a;
          if (Math.abs(denom) < 1e-6) return 0.5;
          return Math.max(0, Math.min(1, (level - a) / denom));
        };

        const top: [number, number] = [col + interp(tl, tr), row];
        const right: [number, number] = [col + 1, row + interp(tr, br)];
        const bottom: [number, number] = [col + interp(bl, br), row + 1];
        const left: [number, number] = [col, row + interp(tl, bl)];

        const segments: Array<[[number, number], [number, number]]> = [];
        switch (mask) {
          case 1:
          case 14:
            segments.push([left, bottom]);
            break;
          case 2:
          case 13:
            segments.push([bottom, right]);
            break;
          case 3:
          case 12:
            segments.push([left, right]);
            break;
          case 4:
          case 11:
            segments.push([top, right]);
            break;
          case 5:
            segments.push([left, top], [bottom, right]);
            break;
          case 6:
          case 9:
            segments.push([top, bottom]);
            break;
          case 7:
          case 8:
            segments.push([left, top]);
            break;
          case 10:
            segments.push([left, bottom], [top, right]);
            break;
        }

        for (let s = 0; s < segments.length; s++) {
          const [p1, p2] = segments[s];
          const toLngLat = ([gx, gy]: [number, number]): LngLatTuple => {
            const fracX = tileX + gx / (size - 1);
            const fracY = tileY + gy / (size - 1);
            return [tileXToLng(fracX, zoom), tileYToLat(fracY, zoom)];
          };

          lines.push({
            id: `c-${zoom}-${tileX}-${tileY}-${level}-${row}-${col}-${s}`,
            path: [toLngLat(p1), toLngLat(p2)],
            elevation: level,
            major,
          });
        }
      }
    }
  }

  return lines;
}

async function fetchContourTile(
  z: number,
  x: number,
  y: number
): Promise<ContourLine[]> {
  const key = `${z}/${x}/${y}`;
  const cached = CONTOUR_CACHE.get(key);
  if (cached) return cached;

  const inflight = INFLIGHT_CONTOURS.get(key);
  if (inflight) return inflight;

  const promise = new Promise<ContourLine[]>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const sampleSize = 40;
        const canvas = document.createElement('canvas');
        canvas.width = sampleSize;
        canvas.height = sampleSize;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve([]);
          return;
        }
        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);
        const grid = new Float32Array(sampleSize * sampleSize);

        for (let i = 0; i < sampleSize * sampleSize; i++) {
          const r = data[i * 4];
          const g = data[i * 4 + 1];
          const b = data[i * 4 + 2];
          grid[i] = decodeTerrariumElevation(r, g, b);
        }

        const interval = z >= 13 ? 8 : z >= 10 ? 40 : 180;
        const contours = extractContoursFromGrid(
          grid,
          sampleSize,
          x,
          y,
          z,
          interval
        );
        CONTOUR_CACHE.set(key, contours);
        resolve(contours);
      } catch {
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = `${TERRARIUM_URL}/${z}/${x}/${y}.png`;
  }).finally(() => {
    INFLIGHT_CONTOURS.delete(key);
  });

  INFLIGHT_CONTOURS.set(key, promise);
  return promise;
}

export async function loadViewportContours(
  bounds: ViewportBounds,
  mapZoom: number
): Promise<ContourLine[]> {
  // Use zoom 12 or 13 DEM tiles for crisp architectural topographic contour lines
  const demZoom = mapZoom >= 14 ? 13 : mapZoom >= 9 ? 11 : 7;

  const minX = lngToTileX(bounds.west, demZoom);
  const maxX = lngToTileX(bounds.east, demZoom);
  const minY = latToTileY(bounds.north, demZoom);
  const maxY = latToTileY(bounds.south, demZoom);

  const requests: Array<Promise<ContourLine[]>> = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (requests.length >= 6) break;
      requests.push(fetchContourTile(demZoom, x, y));
    }
  }

  const results = await Promise.all(requests);
  return results.flat();
}
