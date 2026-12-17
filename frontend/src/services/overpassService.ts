import type {
  BuildingFeature,
  LngLatTuple,
  RoadSegment,
  ViewportBounds,
} from '../types/gis';
import {
  closePolygonRing,
  computeGeodesicAreaSqM,
  computePolygonCentroid,
  computePolygonPerimeterM,
  m2ToSqFt,
  mToFt,
} from '../utils/geodesy';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

interface TileCacheEntry {
  buildings: BuildingFeature[];
  roads: RoadSegment[];
  fetchedAt: number;
}

// 0.008 deg tiles (~880m x 880m) keep queries fast & cacheable across India
const TILE_SIZE_DEG = 0.008;
const CACHE_TTL_MS = 1000 * 60 * 15;
const tileCache = new Map<string, TileCacheEntry>();
const inflightTiles = new Map<string, Promise<TileCacheEntry>>();

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
  members?: Array<{
    type: string;
    role: string;
    geometry?: Array<{ lat: number; lon: number }>;
  }>;
}

function deterministicHash(num: number): number {
  const x = Math.sin(num * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function estimateHeightFromTags(
  id: number,
  tags: Record<string, string> | undefined,
  areaSqM: number
): { heightMeters: number; floors: number } {
  if (tags) {
    const rawHeight = tags.height || tags['building:height'];
    if (rawHeight) {
      const parsed = parseFloat(rawHeight.replace(/[^\d.]/g, ''));
      if (!Number.isNaN(parsed) && parsed > 2 && parsed < 400) {
        const floors = Math.max(1, Math.round(parsed / 3.2));
        return { heightMeters: parsed, floors };
      }
    }

    const rawLevels = tags['building:levels'] || tags.levels;
    if (rawLevels) {
      const parsedLevels = parseFloat(rawLevels);
      if (!Number.isNaN(parsedLevels) && parsedLevels > 0 && parsedLevels < 120) {
        const floors = Math.max(1, Math.round(parsedLevels));
        return { heightMeters: Number((floors * 3.3).toFixed(1)), floors };
      }
    }
  }

  const bType = tags?.building ?? 'yes';
  const rand = deterministicHash(id);

  let floors = 2;
  if (bType === 'apartments' || bType === 'residential') {
    floors = areaSqM > 600 ? 5 + Math.floor(rand * 6) : 2 + Math.floor(rand * 3);
  } else if (bType === 'commercial' || bType === 'office' || bType === 'retail') {
    floors = areaSqM > 900 ? 6 + Math.floor(rand * 10) : 3 + Math.floor(rand * 4);
  } else if (bType === 'hotel' || bType === 'hospital') {
    floors = 5 + Math.floor(rand * 8);
  } else if (bType === 'industrial' || bType === 'warehouse') {
    floors = 2 + Math.floor(rand * 2);
  } else if (bType === 'house' || bType === 'detached' || bType === 'hut') {
    floors = 1 + Math.floor(rand * 2);
  } else {
    // Footprint heuristic for untagged urban Indian buildings
    if (areaSqM > 2200) floors = 6 + Math.floor(rand * 8);
    else if (areaSqM > 800) floors = 4 + Math.floor(rand * 4);
    else if (areaSqM > 260) floors = 2 + Math.floor(rand * 3);
    else floors = 1 + Math.floor(rand * 2);
  }

  return {
    heightMeters: Number((floors * 3.25 + rand * 0.9).toFixed(1)),
    floors,
  };
}

function classifyRoadTier(highway: string): 'primary' | 'secondary' | 'local' {
  if (
    highway === 'motorway' ||
    highway === 'trunk' ||
    highway === 'primary' ||
    highway === 'motorway_link' ||
    highway === 'trunk_link' ||
    highway === 'primary_link'
  ) {
    return 'primary';
  }
  if (
    highway === 'secondary' ||
    highway === 'tertiary' ||
    highway === 'secondary_link' ||
    highway === 'tertiary_link'
  ) {
    return 'secondary';
  }
  return 'local';
}

function parseOverpassResponse(elements: OsmElement[]): TileCacheEntry {
  const buildings: BuildingFeature[] = [];
  const roads: RoadSegment[] = [];
  const seenBuildingIds = new Set<string>();

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;

    if (tags.building) {
      let ringCoords: LngLatTuple[] | null = null;

      if (el.type === 'way' && el.geometry && el.geometry.length >= 3) {
        ringCoords = el.geometry.map((pt) => [pt.lon, pt.lat]);
      } else if (el.type === 'relation' && el.members) {
        const outer = el.members.find(
          (m) => m.role === 'outer' && m.geometry && m.geometry.length >= 3
        );
        if (outer?.geometry) {
          ringCoords = outer.geometry.map((pt) => [pt.lon, pt.lat]);
        }
      }

      if (!ringCoords || ringCoords.length < 3) continue;

      const closed = closePolygonRing(ringCoords);
      const areaSqM = computeGeodesicAreaSqM(closed);
      if (areaSqM < 8 || areaSqM > 450000) continue;

      const bId = `osm-${el.type}-${el.id}`;
      if (seenBuildingIds.has(bId)) continue;
      seenBuildingIds.add(bId);

      const perimeterM = computePolygonPerimeterM(ringCoords);
      const centroid = computePolygonCentroid(ringCoords);
      const { heightMeters, floors } = estimateHeightFromTags(el.id, tags, areaSqM);

      const addrParts = [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:suburb'] || tags['addr:neighbourhood'],
        tags['addr:city'],
      ].filter(Boolean);

      buildings.push({
        id: bId,
        name: tags.name || tags['name:en'] || tags.operator || undefined,
        polygon: closed,
        centroid,
        heightMeters,
        floors,
        areaSqM,
        areaSqFt: m2ToSqFt(areaSqM),
        perimeterM,
        perimeterFt: mToFt(perimeterM),
        buildingType: tags.building !== 'yes' ? tags.building : tags.amenity,
        address: addrParts.length > 0 ? addrParts.join(', ') : undefined,
        source: 'osm',
        tags,
      });
    } else if (tags.highway && el.type === 'way' && el.geometry && el.geometry.length >= 2) {
      const hw = tags.highway;
      if (
        hw === 'footway' ||
        hw === 'steps' ||
        hw === 'path' ||
        hw === 'cycleway' ||
        hw === 'pedestrian'
      ) {
        continue;
      }
      roads.push({
        id: `road-${el.id}`,
        path: el.geometry.map((pt) => [pt.lon, pt.lat]),
        highway: hw,
        tier: classifyRoadTier(hw),
        name: tags.name,
      });
    }
  }

  return {
    buildings,
    roads,
    fetchedAt: Date.now(),
  };
}

async function fetchTileFromOverpass(
  south: number,
  west: number,
  north: number,
  east: number,
  signal?: AbortSignal
): Promise<TileCacheEntry> {
  const bbox = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
  const query = `[out:json][timeout:18];(way["building"](${bbox});relation["building"](${bbox});way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|.*_link)$"](${bbox}););out geom;`;

  let lastError: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal,
      });

      if (!res.ok) {
        lastError = new Error(`Overpass HTTP ${res.status}`);
        continue;
      }

      const json = (await res.json()) as { elements?: OsmElement[] };
      return parseOverpassResponse(json.elements ?? []);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw err;
      }
      lastError = err;
    }
  }

  throw lastError ?? new Error('Failed to fetch OSM viewport data');
}

function getTileKeysForBounds(bounds: ViewportBounds): Array<{
  key: string;
  south: number;
  west: number;
  north: number;
  east: number;
}> {
  const minLatIdx = Math.floor(bounds.south / TILE_SIZE_DEG);
  const maxLatIdx = Math.floor(bounds.north / TILE_SIZE_DEG);
  const minLngIdx = Math.floor(bounds.west / TILE_SIZE_DEG);
  const maxLngIdx = Math.floor(bounds.east / TILE_SIZE_DEG);

  const tiles: Array<{
    key: string;
    south: number;
    west: number;
    north: number;
    east: number;
  }> = [];

  for (let latIdx = minLatIdx; latIdx <= maxLatIdx; latIdx++) {
    for (let lngIdx = minLngIdx; lngIdx <= maxLngIdx; lngIdx++) {
      // Cap tiles per viewport to keep Overpass responsive
      if (tiles.length >= 6) break;
      const south = latIdx * TILE_SIZE_DEG;
      const west = lngIdx * TILE_SIZE_DEG;
      tiles.push({
        key: `${latIdx}:${lngIdx}`,
        south,
        west,
        north: south + TILE_SIZE_DEG,
        east: west + TILE_SIZE_DEG,
      });
    }
  }

  return tiles;
}

export interface ViewportOsmResult {
  buildings: BuildingFeature[];
  roads: RoadSegment[];
  fromCacheOnly: boolean;
}

export async function loadViewportOsmData(
  bounds: ViewportBounds,
  signal?: AbortSignal
): Promise<ViewportOsmResult> {
  const tiles = getTileKeysForBounds(bounds);
  const now = Date.now();

  const promises = tiles.map(async (tile) => {
    const cached = tileCache.get(tile.key);
    if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
      return { entry: cached, cached: true };
    }

    const existingInflight = inflightTiles.get(tile.key);
    if (existingInflight) {
      const entry = await existingInflight;
      return { entry, cached: false };
    }

    const fetchPromise = fetchTileFromOverpass(
      tile.south,
      tile.west,
      tile.north,
      tile.east,
      signal
    )
      .then((entry) => {
        tileCache.set(tile.key, entry);
        return entry;
      })
      .finally(() => {
        inflightTiles.delete(tile.key);
      });

    inflightTiles.set(tile.key, fetchPromise);
    const entry = await fetchPromise;
    return { entry, cached: false };
  });

  const settled = await Promise.allSettled(promises);

  const buildingMap = new Map<string, BuildingFeature>();
  const roadMap = new Map<string, RoadSegment>();
  let anyNetworkSuccess = false;
  let allFailed = true;

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      allFailed = false;
      if (!res.value.cached) anyNetworkSuccess = true;
      for (const b of res.value.entry.buildings) {
        buildingMap.set(b.id, b);
      }
      for (const r of res.value.entry.roads) {
        roadMap.set(r.id, r);
      }
    } else if ((res.reason as Error)?.name === 'AbortError') {
      throw res.reason;
    }
  }

  if (allFailed && tiles.length > 0) {
    throw new Error('OSM Overpass temporarily unavailable');
  }

  return {
    buildings: Array.from(buildingMap.values()),
    roads: Array.from(roadMap.values()),
    fromCacheOnly: !anyNetworkSuccess,
  };
}
