import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type {
  BuildingFeature,
  LngLatTuple,
  RoadSegment,
  ViewportBounds,
  WaterPolygon,
} from '../types/gis';
import {
  closePolygonRing,
  computeGeodesicAreaSqM,
  computePolygonCentroid,
  computePolygonPerimeterM,
  m2ToSqFt,
  mToFt,
} from '../utils/geodesy';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const FALLBACK_TILE_TEMPLATE =
  'https://tiles.openfreemap.org/planet/20261214_190122_pt/{z}/{x}/{y}.pbf';

let cachedTileTemplate: string | null = null;
let templatePromise: Promise<string> | null = null;

interface DecodedTileData {
  buildings: BuildingFeature[];
  roads: RoadSegment[];
  water: WaterPolygon[];
}

const tileCache = new Map<string, DecodedTileData>();
const inflightTiles = new Map<string, Promise<DecodedTileData>>();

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

async function getTileUrlTemplate(signal?: AbortSignal): Promise<string> {
  if (cachedTileTemplate) return cachedTileTemplate;
  if (templatePromise) return templatePromise;

  templatePromise = fetch(TILEJSON_URL, { signal })
    .then(async (res) => {
      if (!res.ok) return FALLBACK_TILE_TEMPLATE;
      const json = (await res.json()) as { tiles?: string[] };
      const tmpl = json.tiles?.[0] || FALLBACK_TILE_TEMPLATE;
      cachedTileTemplate = tmpl;
      return tmpl;
    })
    .catch(() => FALLBACK_TILE_TEMPLATE)
    .finally(() => {
      templatePromise = null;
    });

  return templatePromise;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function estimateHeightAndFloors(
  renderHeight: unknown,
  areaSqM: number,
  seed: number
): { heightMeters: number; floors: number } {
  const parsed = typeof renderHeight === 'number' ? renderHeight : Number(renderHeight);
  if (Number.isFinite(parsed) && parsed >= 3 && parsed <= 450) {
    return {
      heightMeters: Number(parsed.toFixed(1)),
      floors: Math.max(1, Math.round(parsed / 3.25)),
    };
  }

  const rand = deterministicHash(seed);
  let floors = 2;
  if (areaSqM > 2200) floors = 6 + Math.floor(rand * 8);
  else if (areaSqM > 800) floors = 4 + Math.floor(rand * 4);
  else if (areaSqM > 260) floors = 2 + Math.floor(rand * 3);
  else floors = 1 + Math.floor(rand * 2);

  return {
    heightMeters: Number((floors * 3.25 + rand * 0.9).toFixed(1)),
    floors,
  };
}

function classifyRoadClass(cls: string): 'primary' | 'secondary' | 'local' | null {
  if (cls === 'motorway' || cls === 'trunk' || cls === 'primary') {
    return 'primary';
  }
  if (cls === 'secondary' || cls === 'tertiary') {
    return 'secondary';
  }
  if (cls === 'minor' || cls === 'service' || cls === 'unclassified') {
    return 'local';
  }
  return null;
}

function decodePbfTile(
  buffer: ArrayBuffer,
  z: number,
  x: number,
  y: number
): DecodedTileData {
  const vt = new VectorTile(new PbfReader(new Uint8Array(buffer)));
  const buildings: BuildingFeature[] = [];
  const roads: RoadSegment[] = [];
  const water: WaterPolygon[] = [];

  // 1. Water bodies (#081018 dark navy)
  const waterLayer = vt.layers.water;
  if (waterLayer) {
    for (let i = 0; i < waterLayer.length; i++) {
      const feat = waterLayer.feature(i);
      const geom = feat.toGeoJSON(x, y, z);
      if (geom.geometry.type === 'Polygon') {
        water.push({
          id: `w-${z}-${x}-${y}-${i}`,
          rings: geom.geometry.coordinates as LngLatTuple[][],
        });
      } else if (geom.geometry.type === 'MultiPolygon') {
        (geom.geometry.coordinates as LngLatTuple[][][]).forEach((poly, pIdx) => {
          water.push({
            id: `w-${z}-${x}-${y}-${i}-${pIdx}`,
            rings: poly,
          });
        });
      }
    }
  }

  // 2. Transportation street grid (glowing cyan / ice-blue)
  const roadLayer = vt.layers.transportation;
  if (roadLayer) {
    for (let i = 0; i < roadLayer.length; i++) {
      const feat = roadLayer.feature(i);
      const cls = String(feat.properties.class ?? '');
      const tier = classifyRoadClass(cls);
      if (!tier) continue;

      const geom = feat.toGeoJSON(x, y, z);
      if (geom.geometry.type === 'LineString') {
        const coords = geom.geometry.coordinates as LngLatTuple[];
        if (coords.length >= 2) {
          roads.push({
            id: `r-${z}-${x}-${y}-${i}`,
            path: coords,
            highway: cls,
            tier,
          });
        }
      } else if (geom.geometry.type === 'MultiLineString') {
        (geom.geometry.coordinates as LngLatTuple[][]).forEach((line, lIdx) => {
          if (line.length >= 2) {
            roads.push({
              id: `r-${z}-${x}-${y}-${i}-${lIdx}`,
              path: line,
              highway: cls,
              tier,
            });
          }
        });
      }
    }
  }

  // 3. 3D Building footprints (warm coral/sandy-peach massings)
  const buildingLayer = vt.layers.building;
  if (buildingLayer && z >= 13) {
    for (let i = 0; i < buildingLayer.length; i++) {
      const feat = buildingLayer.feature(i);
      if (feat.properties.hide_3d) continue;

      const geom = feat.toGeoJSON(x, y, z);
      const polys: LngLatTuple[][][] =
        geom.geometry.type === 'Polygon'
          ? [geom.geometry.coordinates as LngLatTuple[][]]
          : geom.geometry.type === 'MultiPolygon'
            ? (geom.geometry.coordinates as LngLatTuple[][][])
            : [];

      polys.forEach((poly, pIdx) => {
        const outer = poly[0];
        if (!outer || outer.length < 3) return;

        const closed = closePolygonRing(outer);
        const areaSqM = computeGeodesicAreaSqM(closed);
        if (areaSqM < 10 || areaSqM > 450000) return;

        const perimeterM = computePolygonPerimeterM(outer);
        const centroid = computePolygonCentroid(outer);
        const seed = i * 31 + pIdx * 7 + x + y;
        const { heightMeters, floors } = estimateHeightAndFloors(
          feat.properties.render_height,
          areaSqM,
          seed
        );

        buildings.push({
          id: `osm-vt-${z}-${x}-${y}-${i}-${pIdx}`,
          polygon: closed,
          centroid,
          heightMeters,
          floors,
          areaSqM,
          areaSqFt: m2ToSqFt(areaSqM),
          perimeterM,
          perimeterFt: mToFt(perimeterM),
          source: 'osm',
        });
      });
    }
  }

  return { buildings, roads, water };
}

async function fetchVectorTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<DecodedTileData> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;

  const inflight = inflightTiles.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    const template = await getTileUrlTemplate(signal);
    const url = template
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));

    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`Vector tile HTTP ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    const decoded = decodePbfTile(buf, z, x, y);
    tileCache.set(key, decoded);
    return decoded;
  })().finally(() => {
    inflightTiles.delete(key);
  });

  inflightTiles.set(key, promise);
  return promise;
}

export async function loadViewportVectorTiles(
  bounds: ViewportBounds,
  mapZoom: number,
  signal?: AbortSignal
): Promise<DecodedTileData> {
  // OpenFreeMap max zoom is 14 (contains full building footprints + local streets + water)
  const tileZoom = mapZoom >= 13.5 ? 14 : mapZoom >= 10 ? 11 : 7;

  const minX = lngToTileX(bounds.west, tileZoom);
  const maxX = lngToTileX(bounds.east, tileZoom);
  const minY = latToTileY(bounds.north, tileZoom);
  const maxY = latToTileY(bounds.south, tileZoom);

  // Center-prioritized tile selection capped at 9 tiles for instant viewport loading
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const coords: Array<{ x: number; y: number; dist: number }> = [];

  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      coords.push({
        x,
        y,
        dist: Math.hypot(x - centerX, y - centerY),
      });
    }
  }
  coords.sort((a, b) => a.dist - b.dist);
  const selected = coords.slice(0, 9);

  const settled = await Promise.allSettled(
    selected.map((c) => fetchVectorTile(tileZoom, c.x, c.y, signal))
  );

  const buildings: BuildingFeature[] = [];
  const roads: RoadSegment[] = [];
  const water: WaterPolygon[] = [];
  let anySuccess = false;

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      anySuccess = true;
      buildings.push(...res.value.buildings);
      roads.push(...res.value.roads);
      water.push(...res.value.water);
    } else if ((res.reason as Error)?.name === 'AbortError') {
      throw res.reason;
    }
  }

  if (!anySuccess && selected.length > 0) {
    throw new Error('Unable to load vector tiles for this viewport');
  }

  return { buildings, roads, water };
}
