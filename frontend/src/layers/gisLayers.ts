import { AmbientLight, DirectionalLight, LightingEffect } from '@deck.gl/core';
import { IconLayer, PathLayer, PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type {
  BuildingFeature,
  ContourLine,
  LandmarkPin,
  LayerVisibility,
  LngLatTuple,
  RoadSegment,
  SavedRoof,
  WaterPolygon,
} from '../types/gis';
import { closePolygonRing } from '../utils/geodesy';

// Matte neutral studio lighting matching 35mm monochrome wireframe aesthetic
export const ARCHITECTURAL_LIGHTING = new LightingEffect({
  ambientLight: new AmbientLight({
    color: [240, 240, 240],
    intensity: 1.4,
  }),
  keyLight: new DirectionalLight({
    color: [255, 255, 255],
    intensity: 1.5,
    direction: [-1.2, -0.8, -2.2],
  }),
  rimLight: new DirectionalLight({
    color: [255, 107, 43],
    intensity: 0.35,
    direction: [1.5, 1.0, -1.2],
  }),
});

// Minimalist dark viewfinder pin SVG encoded as data URL
const PIN_SVG = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect x="10" y="10" width="44" height="44" fill="#121212" fill-opacity="0.95" stroke="#525252" stroke-width="2.5"/>
  <circle cx="32" cy="32" r="5" fill="#F5F5F5"/>
</svg>
`);

const SAVED_PIN_SVG = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect x="10" y="10" width="44" height="44" fill="#121212" fill-opacity="0.96" stroke="#FF6B2B" stroke-width="3"/>
  <circle cx="32" cy="32" r="6" fill="#FF6B2B"/>
</svg>
`);

export const PIN_ICON_URL = `data:image/svg+xml;utf8,${PIN_SVG}`;
export const SAVED_PIN_ICON_URL = `data:image/svg+xml;utf8,${SAVED_PIN_SVG}`;

// India simplified landmass outline for Preview Mode backdrop
const INDIA_BACKDROP_POLYGON: LngLatTuple[] = [
  [68.1, 23.7], [70.2, 27.9], [74.0, 32.5], [76.8, 35.5], [79.5, 32.7],
  [81.0, 30.2], [85.2, 27.6], [88.9, 27.9], [92.8, 28.8], [97.3, 28.2],
  [95.3, 25.6], [93.2, 22.0], [91.5, 24.5], [88.9, 21.6], [86.8, 20.5],
  [84.9, 19.2], [82.3, 16.9], [80.3, 13.1], [79.8, 10.3], [77.5, 8.1],
  [76.1, 9.9], [74.8, 12.9], [73.3, 16.9], [72.7, 20.4], [70.9, 20.7],
  [68.9, 22.4], [68.1, 23.7],
];

// Full dark architectural veil polygon around India so Google's default dark grey shifts to #0D161F midnight slate
const ARCHITECTURAL_VEIL_BOUNDS: LngLatTuple[] = [
  [60, 4], [105, 4], [105, 40], [60, 40], [60, 4],
];

export interface BuildLayersParams {
  buildings: BuildingFeature[];
  roads: RoadSegment[];
  water: WaterPolygon[];
  contours: ContourLine[];
  visibility: LayerVisibility;
  hoveredBuildingId: string | null;
  selectedBuildingId: string | null;
  cityPins: LandmarkPin[];
  savedRoofs: SavedRoof[];
  zoom: number;
  isDrawingMode: boolean;
  drawVertices: LngLatTuple[];
  cursorCoord: LngLatTuple | null;
  snapKind: 'vertex' | 'edge' | 'none';
  isGoogleMapsMode: boolean;
  onBuildingHover?: (building: BuildingFeature | null, x: number, y: number) => void;
  onBuildingClick?: (building: BuildingFeature) => void;
  onPinClick?: (pin: LandmarkPin | SavedRoof) => void;
}

function getBuildingBaseColor(
  b: BuildingFeature,
  isHovered: boolean,
  isSelected: boolean,
  isSatellite: boolean
): [number, number, number, number] {
  const alpha = isSatellite ? 120 : 242;
  if (isSelected) return [255, 107, 43, isSatellite ? 190 : 245];
  if (isHovered) return [255, 148, 102, isSatellite ? 175 : 230];

  // 35mm matte charcoal architectural massings (#1B1B1B -> #2B2B2B by height)
  const hRatio = Math.min(1, Math.max(0, (b.heightMeters - 5) / 42));
  const v = Math.round(28 + hRatio * 18);
  return [v, v, v, alpha];
}

export function buildGisLayers(params: BuildLayersParams) {
  const {
    buildings,
    roads,
    water,
    contours,
    visibility,
    hoveredBuildingId,
    selectedBuildingId,
    cityPins,
    savedRoofs,
    zoom,
    isDrawingMode,
    drawVertices,
    cursorCoord,
    snapKind,
    isGoogleMapsMode,
    onBuildingHover,
    onBuildingClick,
    onPinClick,
  } = params;

  const layers = [];

  // 1. Matte charcoal veil / landmass backdrop (#121212)
  if (isGoogleMapsMode && !visibility.satellite) {
    layers.push(
      new PolygonLayer({
        id: 'arch-dark-veil',
        data: [{ polygon: ARCHITECTURAL_VEIL_BOUNDS }],
        getPolygon: (d: { polygon: LngLatTuple[] }) => d.polygon,
        getFillColor: [18, 18, 18, 135],
        stroked: false,
        extruded: false,
        pickable: false,
      })
    );
  } else if (!isGoogleMapsMode) {
    layers.push(
      new PolygonLayer({
        id: 'preview-india-landmass',
        data: [{ polygon: INDIA_BACKDROP_POLYGON }],
        getPolygon: (d: { polygon: LngLatTuple[] }) => d.polygon,
        getFillColor: [24, 24, 24, 255],
        getLineColor: [110, 110, 110, 130],
        lineWidthMinPixels: 1.2,
        stroked: true,
        extruded: false,
        pickable: false,
      })
    );
  }

  // 1b. Water bodies in deep matte black (#0A0A0A)
  if (!visibility.satellite && water.length > 0) {
    layers.push(
      new PolygonLayer<WaterPolygon>({
        id: 'water-bodies-navy',
        data: water,
        getPolygon: (d) => d.rings,
        getFillColor: [10, 10, 10, 245],
        getLineColor: [56, 56, 56, 180],
        lineWidthMinPixels: 0.8,
        stroked: true,
        extruded: false,
        pickable: false,
      })
    );
  }

  // 2. Topographic contour lines (neutral charcoal-slate)
  if (visibility.contours && contours.length > 0) {
    layers.push(
      new PathLayer<ContourLine>({
        id: 'topographic-contours',
        data: contours,
        getPath: (d) => d.path,
        getColor: (d) =>
          d.major ? [68, 68, 68, 200] : [42, 42, 42, 160],
        getWidth: (d) => (d.major ? 1.4 : 0.9),
        widthUnits: 'pixels',
        widthMinPixels: 0.7,
        pickable: false,
      })
    );
  }

  // 3. Monochrome street grid lines
  if (visibility.roads && roads.length > 0) {
    const arterialRoads = roads.filter((r) => r.tier !== 'local');
    if (arterialRoads.length > 0) {
      layers.push(
        new PathLayer<RoadSegment>({
          id: 'cyan-roads-glow',
          data: arterialRoads,
          getPath: (d) => d.path,
          getColor: (d) =>
            d.tier === 'primary' ? [255, 255, 255, 32] : [200, 200, 200, 20],
          getWidth: (d) => (d.tier === 'primary' ? 6 : 4),
          widthUnits: 'meters',
          widthMinPixels: 1.8,
          capRounded: false,
          jointRounded: false,
          pickable: false,
        })
      );
    }

    layers.push(
      new PathLayer<RoadSegment>({
        id: 'cyan-roads-core',
        data: roads,
        getPath: (d) => d.path,
        getColor: (d) => {
          if (d.tier === 'primary') return [215, 215, 215, 190];
          if (d.tier === 'secondary') return [150, 150, 150, 145];
          return [90, 90, 90, 95];
        },
        getWidth: (d) => {
          if (d.tier === 'primary') return 2.2;
          if (d.tier === 'secondary') return 1.4;
          return 0.85;
        },
        widthUnits: 'meters',
        widthMinPixels: 0.7,
        capRounded: false,
        jointRounded: false,
        pickable: false,
      })
    );
  }

  // 4. 3D Extruded Wireframe-Edged Building Massings
  if (visibility.buildings && buildings.length > 0) {
    layers.push(
      new PolygonLayer<BuildingFeature>({
        id: 'buildings-3d-massings',
        data: buildings,
        extruded: true,
        wireframe: true,
        stroked: true,
        filled: true,
        pickable: !isDrawingMode,
        autoHighlight: false,
        getPolygon: (d) => d.polygon,
        getElevation: (d) => d.heightMeters,
        getFillColor: (d) =>
          getBuildingBaseColor(
            d,
            d.id === hoveredBuildingId,
            d.id === selectedBuildingId,
            visibility.satellite
          ),
        getLineColor: (d) => {
          if (d.id === selectedBuildingId) return [255, 255, 255, 255];
          if (d.id === hoveredBuildingId) return [255, 107, 43, 255];
          return visibility.satellite
            ? [255, 107, 43, 220]
            : [212, 212, 212, 165];
        },
        lineWidthMinPixels: 1,
        getLineWidth: (d) =>
          d.id === selectedBuildingId || d.id === hoveredBuildingId ? 2.2 : 1,
        material: {
          ambient: 0.55,
          diffuse: 0.65,
          shininess: 12,
          specularColor: [210, 210, 210],
        },
        updateTriggers: {
          getFillColor: [
            hoveredBuildingId,
            selectedBuildingId,
            visibility.satellite,
          ],
          getLineColor: [
            hoveredBuildingId,
            selectedBuildingId,
            visibility.satellite,
          ],
          getLineWidth: [hoveredBuildingId, selectedBuildingId],
        },
        onHover: (info) => {
          if (onBuildingHover) {
            onBuildingHover(
              (info.object as BuildingFeature | undefined) ?? null,
              info.x,
              info.y
            );
          }
        },
        onClick: (info) => {
          if (info.object && onBuildingClick) {
            onBuildingClick(info.object as BuildingFeature);
            return true;
          }
          return false;
        },
      })
    );
  }

  // 5. Saved Roof Highlight Polygons (when user measured custom/adjusted roofs)
  const customSavedRoofs = savedRoofs.filter((r) => r.source === 'manual');
  if (customSavedRoofs.length > 0) {
    layers.push(
      new PolygonLayer<SavedRoof>({
        id: 'saved-manual-roofs',
        data: customSavedRoofs,
        extruded: true,
        stroked: true,
        filled: true,
        pickable: !isDrawingMode,
        getPolygon: (d) => closePolygonRing(d.polygon),
        getElevation: (d) => Math.max(2, d.heightMeters),
        getFillColor: (d) =>
          d.id === selectedBuildingId
            ? [255, 107, 43, 210]
            : [212, 212, 212, 95],
        getLineColor: [255, 107, 43, 245],
        lineWidthMinPixels: 2,
        onClick: (info) => {
          if (info.object && onPinClick) {
            onPinClick(info.object as SavedRoof);
            return true;
          }
          return false;
        },
      })
    );
  }

  // 6. Active Manual Roof Polygon Drawing Tool Layers
  if (isDrawingMode) {
    const previewPolygon =
      drawVertices.length >= 3
        ? [closePolygonRing(drawVertices)]
        : [];

    if (previewPolygon.length > 0) {
      layers.push(
        new PolygonLayer<LngLatTuple[]>({
          id: 'draw-roof-fill',
          data: previewPolygon,
          getPolygon: (d) => d,
          getFillColor: [255, 107, 43, 55],
          getLineColor: [255, 107, 43, 240],
          lineWidthMinPixels: 2,
          stroked: true,
          extruded: false,
          pickable: false,
        })
      );
    }

    const outlinePath: LngLatTuple[] =
      drawVertices.length > 0 && cursorCoord
        ? [...drawVertices, cursorCoord]
        : drawVertices;

    if (outlinePath.length >= 2) {
      layers.push(
        new PathLayer<LngLatTuple[]>({
          id: 'draw-roof-outline',
          data: [outlinePath],
          getPath: (d) => d,
          getColor: [255, 107, 43, 245],
          getWidth: 2.5,
          widthUnits: 'pixels',
          pickable: false,
        })
      );
    }

    if (drawVertices.length > 0) {
      layers.push(
        new ScatterplotLayer<{ pos: LngLatTuple; isFirst: boolean }>({
          id: 'draw-roof-vertices',
          data: drawVertices.map((pos, idx) => ({
            pos,
            isFirst: idx === 0,
          })),
          getPosition: (d) => d.pos,
          getFillColor: (d) =>
            d.isFirst && drawVertices.length >= 3
              ? [255, 107, 43, 255]
              : [245, 245, 245, 255],
          getLineColor: [18, 18, 18, 255],
          stroked: true,
          lineWidthMinPixels: 2,
          getRadius: (d) =>
            d.isFirst && drawVertices.length >= 3 ? 7 : 5,
          radiusUnits: 'pixels',
          pickable: false,
        })
      );
    }

    if (cursorCoord && snapKind !== 'none') {
      layers.push(
        new ScatterplotLayer<LngLatTuple>({
          id: 'draw-snap-indicator',
          data: [cursorCoord],
          getPosition: (d) => d,
          getFillColor: [255, 107, 43, 70],
          getLineColor: [255, 107, 43, 255],
          stroked: true,
          lineWidthMinPixels: 2,
          getRadius: 9,
          radiusUnits: 'pixels',
          pickable: false,
        })
      );
    }
  }

  // 7. Minimalist Floating Dark Circular Map Pins (Cities at country zoom + Saved Roofs)
  if (zoom < 12.5 && cityPins.length > 0) {
    layers.push(
      new IconLayer<LandmarkPin>({
        id: 'india-city-pins',
        data: cityPins,
        pickable: true,
        getIcon: () => ({
          url: PIN_ICON_URL,
          width: 64,
          height: 64,
          anchorY: 32,
        }),
        getPosition: (d) => [d.position.lng, d.position.lat, 40],
        getSize: 36,
        sizeUnits: 'pixels',
        onClick: (info) => {
          if (info.object && onPinClick) {
            onPinClick(info.object as LandmarkPin);
            return true;
          }
          return false;
        },
      }),
      new TextLayer<LandmarkPin>({
        id: 'india-city-labels',
        data: cityPins,
        getPosition: (d) => [d.position.lng, d.position.lat, 40],
        getText: (d) => d.label,
        getColor: [245, 245, 245, 235],
        getSize: 11,
        getPixelOffset: [0, 26],
        fontFamily: 'JetBrains Mono, monospace',
        fontWeight: 600,
        background: true,
        getBackgroundColor: [18, 18, 18, 230],
        backgroundPadding: [6, 3],
        getBorderColor: [64, 64, 64, 200],
        getBorderWidth: 1,
        pickable: false,
      })
    );
  }

  if (savedRoofs.length > 0) {
    layers.push(
      new IconLayer<SavedRoof>({
        id: 'saved-roof-pins',
        data: savedRoofs,
        pickable: !isDrawingMode,
        getIcon: () => ({
          url: SAVED_PIN_ICON_URL,
          width: 64,
          height: 64,
          anchorY: 32,
        }),
        getPosition: (d) => [
          d.centroid.lng,
          d.centroid.lat,
          Math.max(6, d.heightMeters + 4),
        ],
        getSize: 34,
        sizeUnits: 'pixels',
        onClick: (info) => {
          if (info.object && onPinClick) {
            onPinClick(info.object as SavedRoof);
            return true;
          }
          return false;
        },
      })
    );
  }

  return layers;
}
