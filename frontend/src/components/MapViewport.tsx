import { useEffect, useRef, type MutableRefObject } from 'react';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  Map as MapLibreMap,
  MercatorCoordinate,
  setWorkerUrl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';

setWorkerUrl(maplibreWorkerUrl);
import type {
  BuildingFeature,
  CameraState,
  LatLng,
  LngLatTuple,
  SavedRoof,
  ViewportBounds,
} from '../types/gis';
import {
  closePolygonRing,
  computeGeodesicAreaSqM,
  computePolygonCentroid,
  computePolygonPerimeterM,
  m2ToSqFt,
  mToFt,
  openPolygonRing,
} from '../utils/geodesy';

export interface ScreenPoint {
  x: number;
  y: number;
}

interface MapViewportProps {
  camera: CameraState;
  cameraRevision: number;
  selectedBuilding: BuildingFeature | null;
  savedRoofs: SavedRoof[];
  isDrawingMode: boolean;
  drawVertices: LngLatTuple[];
  projectPolygonRef?: MutableRefObject<
    ((ring: LngLatTuple[]) => ScreenPoint[]) | null
  >;
  onCameraChange: (nextCamera: CameraState, bounds: ViewportBounds) => void;
  onVisibleBuildingCount: (count: number) => void;
  onBuildingHover: (
    building: BuildingFeature | null,
    x: number,
    y: number
  ) => void;
  onBuildingClick: (building: BuildingFeature) => void;
  onDrawClick: (coord: LngLatTuple) => void;
}

const DARK_ARCHITECTURAL_STYLE: StyleSpecification = {
  version: 8,
  name: 'BHUMI-CAD-OBSIDIAN',
  sources: {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#0B0D10',
      },
    },
    {
      id: 'landcover-subtle',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      paint: {
        'fill-color': '#0E1115',
        'fill-opacity': 0.7,
      },
    },
    {
      id: 'park-subtle',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      paint: {
        'fill-color': '#0F1318',
        'fill-opacity': 0.8,
      },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: {
        'fill-color': '#07090C',
      },
    },
    {
      id: 'waterway',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'waterway',
      paint: {
        'line-color': '#12161C',
        'line-width': 1,
      },
    },
    {
      id: 'roads-local',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'unclassified', 'path']]],
      paint: {
        'line-color': '#181C23',
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 17, 2.2],
      },
    },
    {
      id: 'roads-secondary',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
      paint: {
        'line-color': '#232832',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 17, 4.5],
      },
    },
    {
      id: 'roads-primary',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      paint: {
        'line-color': '#2F3643',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 17, 6.5],
      },
    },
    {
      id: 'buildings-hit-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13.0,
      paint: {
        'fill-color': '#1E2229',
        'fill-opacity': 0.12,
      },
    },
    {
      id: 'buildings-footprint-edges',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13.0,
      paint: {
        'line-color': '#3A414E',
        'line-width': 1,
      },
    },
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13.0,
      paint: {
        'fill-extrusion-color': '#1E2229',
        'fill-extrusion-height': [
          'case',
          ['has', 'render_height'],
          ['max', 4, ['to-number', ['get', 'render_height'], 11]],
          11,
        ],
        'fill-extrusion-base': [
          'case',
          ['has', 'render_min_height'],
          ['to-number', ['get', 'render_min_height'], 0],
          0,
        ],
        'fill-extrusion-opacity': 0.94,
      },
    },
  ],
};

function unpackBuildingRings(
  feat: MapGeoJSONFeature
): BuildingFeature[] {
  const geom = feat.geometry;
  const rings: LngLatTuple[][] = [];

  if (geom.type === 'Polygon') {
    const outer = geom.coordinates[0] as LngLatTuple[] | undefined;
    if (outer && outer.length >= 3) rings.push(outer);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      const outer = poly[0] as LngLatTuple[] | undefined;
      if (outer && outer.length >= 3) rings.push(outer);
    }
  }

  const rawHeight = Number(feat.properties?.render_height);
  const heightMeters =
    Number.isFinite(rawHeight) && rawHeight > 0 && rawHeight <= 450
      ? Number(Math.max(4, rawHeight).toFixed(1))
      : 11;
  const floors = Math.max(1, Math.round(heightMeters / 3.25));

  const nameProp =
    typeof feat.properties?.name === 'string' && feat.properties.name.trim()
      ? feat.properties.name.trim()
      : undefined;

  const out: BuildingFeature[] = [];
  for (const outer of rings) {
    const closed = closePolygonRing(outer);
    const areaSqM = computeGeodesicAreaSqM(closed);
    if (areaSqM < 4) continue;

    const perimeterM = computePolygonPerimeterM(outer);
    const centroid: LatLng = computePolygonCentroid(outer);
    const id = `bld-${centroid.lat.toFixed(6)}-${centroid.lng.toFixed(6)}-${Math.round(areaSqM)}`;

    out.push({
      id,
      name: nameProp,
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
  }

  return out;
}

function pointInScreenPolygon(
  px: number,
  py: number,
  poly: Array<{ x: number; y: number }>
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distPointToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

function minDistToPolygonPx(
  px: number,
  py: number,
  poly: Array<{ x: number; y: number }>
): number {
  let bestSq = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dSq = distPointToSegmentSq(px, py, a.x, a.y, b.x, b.y);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

interface Projected3DPoint {
  x: number;
  y: number;
  depth: number;
}

function projectLngLat3D(
  map: MapLibreMap,
  lng: number,
  lat: number,
  altitudeMeters: number
): Projected3DPoint {
  const container = map.getContainer();
  const width = container.clientWidth || 1280;
  const height = container.clientHeight || 720;

  const transformAny = (map as unknown as {
    transform?: {
      mercatorMatrix?: ArrayLike<number>;
      getCameraPosition?: () => unknown;
    };
  }).transform;

  const m = transformAny?.mercatorMatrix;
  if (m && m.length >= 16) {
    const mc = MercatorCoordinate.fromLngLat([lng, lat], altitudeMeters);
    const cx = m[0] * mc.x + m[4] * mc.y + m[8] * mc.z + m[12];
    const cy = m[1] * mc.x + m[5] * mc.y + m[9] * mc.z + m[13];
    const cz = m[2] * mc.x + m[6] * mc.y + m[10] * mc.z + m[14];
    const cw = m[3] * mc.x + m[7] * mc.y + m[11] * mc.z + m[15];

    if (Math.abs(cw) > 1e-6) {
      return {
        x: (cx / cw + 1) * 0.5 * width,
        y: (1 - cy / cw) * 0.5 * height,
        depth: cz / cw,
      };
    }
  }

  const p2d = map.project([lng, lat]);
  return { x: p2d.x, y: p2d.y, depth: 0 };
}

export function MapViewport({
  camera,
  cameraRevision,
  selectedBuilding,
  savedRoofs,
  isDrawingMode,
  drawVertices,
  projectPolygonRef,
  onCameraChange,
  onVisibleBuildingCount,
  onBuildingHover,
  onBuildingClick,
  onDrawClick,
}: MapViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const lastRevisionRef = useRef<number>(cameraRevision);
  const selectedBuildingRef = useRef<BuildingFeature | null>(selectedBuilding);
  selectedBuildingRef.current = selectedBuilding;

  const callbacksRef = useRef({
    onCameraChange,
    onVisibleBuildingCount,
    onBuildingHover,
    onBuildingClick,
    onDrawClick,
  });
  callbacksRef.current = {
    onCameraChange,
    onVisibleBuildingCount,
    onBuildingHover,
    onBuildingClick,
    onDrawClick,
  };

  const isDrawingRef = useRef<boolean>(isDrawingMode);
  isDrawingRef.current = isDrawingMode;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: DARK_ARCHITECTURAL_STYLE,
      center: [camera.center.lng, camera.center.lat],
      zoom: camera.zoom,
      pitch: camera.tilt,
      bearing: camera.heading,
      minZoom: 4,
      maxZoom: 20,
      maxPitch: 70,
      clickTolerance: 12,
    });

    mapRef.current = map;

    if (projectPolygonRef) {
      projectPolygonRef.current = (ring: LngLatTuple[]) => {
        const open = openPolygonRing(ring);
        const h = selectedBuildingRef.current?.heightMeters ?? 11;
        return open.map(([lng, lat]) => {
          const p = projectLngLat3D(map, lng, lat, h);
          return { x: p.x, y: p.y };
        });
      };
    }

    const syncState = () => {
      const c = map.getCenter();
      const b = map.getBounds();
      callbacksRef.current.onCameraChange(
        {
          center: { lat: c.lat, lng: c.lng },
          zoom: map.getZoom(),
          tilt: map.getPitch(),
          heading: map.getBearing(),
        },
        {
          south: b.getSouth(),
          west: b.getWest(),
          north: b.getNorth(),
          east: b.getEast(),
        }
      );

      if (map.getLayer('buildings-3d')) {
        const rendered = map.queryRenderedFeatures(undefined, {
          layers: ['buildings-3d'],
        });
        callbacksRef.current.onVisibleBuildingCount(rendered.length);
      }
    };

    map.on('load', () => {
      // Hover building highlight source & layers
      map.addSource('hover-building', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'hover-building-extrusion',
        type: 'fill-extrusion',
        source: 'hover-building',
        paint: {
          'fill-extrusion-color': '#F59E0B',
          'fill-extrusion-height': ['get', 'heightMeters'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.55,
        },
      });
      map.addLayer({
        id: 'hover-building-outline',
        type: 'line',
        source: 'hover-building',
        paint: {
          'line-color': '#F59E0B',
          'line-width': 2,
        },
      });

      // Selected locked building source & layers
      map.addSource('selected-building', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'selected-building-extrusion',
        type: 'fill-extrusion',
        source: 'selected-building',
        paint: {
          'fill-extrusion-color': '#F59E0B',
          'fill-extrusion-height': ['get', 'heightMeters'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'selected-building-outline',
        type: 'line',
        source: 'selected-building',
        paint: {
          'line-color': '#F3F4F6',
          'line-width': 2.5,
        },
      });

      // Saved roofs pins
      map.addSource('saved-roofs', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'saved-roofs-points',
        type: 'circle',
        source: 'saved-roofs',
        paint: {
          'circle-radius': 5,
          'circle-color': '#F59E0B',
          'circle-stroke-color': '#0B0D10',
          'circle-stroke-width': 2,
        },
      });

      // Manual drawing polygon & vertices
      map.addSource('draw-roof', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'draw-roof-fill',
        type: 'fill',
        source: 'draw-roof',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': '#F59E0B',
          'fill-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'draw-roof-line',
        type: 'line',
        source: 'draw-roof',
        filter: ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'Polygon']],
        paint: {
          'line-color': '#F59E0B',
          'line-width': 2,
        },
      });
      map.addLayer({
        id: 'draw-roof-pts',
        type: 'circle',
        source: 'draw-roof',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 4.5,
          'circle-color': '#F59E0B',
          'circle-stroke-color': '#0B0D10',
          'circle-stroke-width': 1.5,
        },
      });

      syncState();
    });

    map.on('moveend', syncState);
    map.on('idle', syncState);

    const queryBuildingAtPoint = (pt: {
      x: number;
      y: number;
    }): BuildingFeature | null => {
      const candidateLayers = ['buildings-3d', 'buildings-hit-fill'].filter(
        (id) => Boolean(map.getLayer(id))
      );
      if (candidateLayers.length === 0) return null;

      // Gather candidate polygons in a search window around cursor (covering extruded towers whose base lies lower on screen)
      const rawFeatures = map.queryRenderedFeatures(
        [
          [pt.x - 110, pt.y - 90],
          [pt.x + 110, pt.y + 180],
        ],
        { layers: candidateLayers }
      );

      const seen = new Set<string>();
      const candidates: BuildingFeature[] = [];
      for (const feat of rawFeatures) {
        const unpacked = unpackBuildingRings(feat);
        for (const b of unpacked) {
          if (!seen.has(b.id)) {
            seen.add(b.id);
            candidates.push(b);
          }
        }
      }

      if (candidates.length === 0) return null;

      let bestExact: {
        building: BuildingFeature;
        tier: number; // 3 = roof hit, 2 = wall hit, 1 = base hit
        depth: number;
      } | null = null;

      let bestNear: {
        building: BuildingFeature;
        distPx: number;
      } | null = null;

      for (const b of candidates) {
        const open = openPolygonRing(b.polygon);
        if (open.length < 3) continue;

        const basePts = open.map(([lng, lat]) =>
          projectLngLat3D(map, lng, lat, 0)
        );
        const roofPts = open.map(([lng, lat]) =>
          projectLngLat3D(map, lng, lat, b.heightMeters)
        );

        const roofHit = pointInScreenPolygon(pt.x, pt.y, roofPts);
        let wallHit = false;
        if (!roofHit) {
          for (let i = 0; i < open.length; i++) {
            const next = (i + 1) % open.length;
            const quad = [basePts[i], basePts[next], roofPts[next], roofPts[i]];
            if (pointInScreenPolygon(pt.x, pt.y, quad)) {
              wallHit = true;
              break;
            }
          }
        }
        const baseHit =
          !roofHit && !wallHit && pointInScreenPolygon(pt.x, pt.y, basePts);

        if (roofHit || wallHit || baseHit) {
          const tier = roofHit ? 3 : wallHit ? 2 : 1;
          const centroidProj = projectLngLat3D(
            map,
            b.centroid.lng,
            b.centroid.lat,
            roofHit ? b.heightMeters : b.heightMeters * 0.5
          );

          // Front-most depth wins; if depth nearly equal, prefer roof > wall > base
          const isBetter =
            !bestExact ||
            centroidProj.depth < bestExact.depth - 0.00015 ||
            (Math.abs(centroidProj.depth - bestExact.depth) <= 0.00015 &&
              tier > bestExact.tier);

          if (isBetter) {
            bestExact = { building: b, tier, depth: centroidProj.depth };
          }
        } else {
          // Small 6px edge tolerance for tapping right on a wireframe wall outline
          const d = Math.min(
            minDistToPolygonPx(pt.x, pt.y, roofPts),
            minDistToPolygonPx(pt.x, pt.y, basePts)
          );
          if (d <= 6 && (!bestNear || d < bestNear.distPx)) {
            bestNear = { building: b, distPx: d };
          }
        }
      }

      if (bestExact) return bestExact.building;
      if (bestNear) return bestNear.building;
      return null;
    };

    map.on('mousemove', (e: MapMouseEvent) => {
      if (isDrawingRef.current) {
        map.getCanvas().style.cursor = 'crosshair';
        callbacksRef.current.onBuildingHover(null, 0, 0);
        return;
      }

      const hoverSrc = map.getSource('hover-building') as
        | GeoJSONSource
        | undefined;

      const building = queryBuildingAtPoint(e.point);
      if (!building) {
        map.getCanvas().style.cursor = '';
        if (hoverSrc) {
          hoverSrc.setData({ type: 'FeatureCollection', features: [] });
        }
        callbacksRef.current.onBuildingHover(null, 0, 0);
        return;
      }

      map.getCanvas().style.cursor = 'pointer';
      if (hoverSrc) {
        hoverSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { heightMeters: building.heightMeters + 0.3 },
              geometry: {
                type: 'Polygon',
                coordinates: [building.polygon],
              },
            },
          ],
        });
      }
      callbacksRef.current.onBuildingHover(building, e.point.x, e.point.y);
    });

    map.on('click', (e: MapMouseEvent) => {
      if (isDrawingRef.current) {
        callbacksRef.current.onDrawClick([e.lngLat.lng, e.lngLat.lat]);
        return;
      }

      const building = queryBuildingAtPoint(e.point);
      if (building) {
        callbacksRef.current.onBuildingClick(building);
      }
    });

    return () => {
      if (projectPolygonRef) {
        projectPolygonRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Execute smooth eased camera transition (duration: 1800ms) on city/search/control changes
  useEffect(() => {
    if (cameraRevision === lastRevisionRef.current) return;
    lastRevisionRef.current = cameraRevision;
    const map = mapRef.current;
    if (!map) return;

    map.easeTo({
      center: [camera.center.lng, camera.center.lat],
      zoom: camera.zoom,
      pitch: camera.tilt,
      bearing: camera.heading,
      duration: 1800,
      essential: true,
    });
  }, [camera, cameraRevision]);

  // Update locked/selected building highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const src = map.getSource('selected-building') as
      | GeoJSONSource
      | undefined;
    if (!src) return;

    if (!selectedBuilding) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    src.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { heightMeters: selectedBuilding.heightMeters + 0.5 },
          geometry: {
            type: 'Polygon',
            coordinates: [closePolygonRing(selectedBuilding.polygon)],
          },
        },
      ],
    });
  }, [selectedBuilding]);

  // Update saved roof pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const src = map.getSource('saved-roofs') as
      | GeoJSONSource
      | undefined;
    if (!src) return;

    src.setData({
      type: 'FeatureCollection',
      features: savedRoofs.map((r) => ({
        type: 'Feature',
        properties: { label: r.label },
        geometry: {
          type: 'Point',
          coordinates: [r.centroid.lng, r.centroid.lat],
        },
      })),
    });
  }, [savedRoofs]);

  // Update manual drawing polygon & vertices
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const src = map.getSource('draw-roof') as
      | GeoJSONSource
      | undefined;
    if (!src) return;

    const features: GeoJSON.Feature[] = [];
    drawVertices.forEach((pt) => {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: pt },
      });
    });

    if (drawVertices.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: drawVertices },
      });
    }

    if (drawVertices.length >= 3) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [closePolygonRing(drawVertices)],
        },
      });
    }

    src.setData({ type: 'FeatureCollection', features });
  }, [drawVertices]);

  return (
    <div className="relative w-screen h-screen bg-[#0B0D10]">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
