export interface LatLng {
  lat: number;
  lng: number;
}

export type LngLatTuple = [number, number];

export interface BuildingFeature {
  id: string;
  name?: string;
  polygon: LngLatTuple[];
  centroid: LatLng;
  heightMeters: number;
  floors: number;
  areaSqM: number;
  areaSqFt: number;
  perimeterM: number;
  perimeterFt: number;
  buildingType?: string;
  address?: string;
  source: 'osm' | 'manual' | 'solar';
  tags?: Record<string, string>;
}

export interface RoadSegment {
  id: string;
  path: LngLatTuple[];
  highway: string;
  tier: 'primary' | 'secondary' | 'local';
  name?: string;
}

export interface ContourLine {
  id: string;
  path: LngLatTuple[];
  elevation: number;
  major: boolean;
}

export interface WaterPolygon {
  id: string;
  rings: LngLatTuple[][];
}

export interface RoofSegmentStat {
  pitchDegrees: number;
  azimuthDegrees: number;
  areaMeters2: number;
  center?: LatLng;
}

export interface SolarBuildingInsights {
  name?: string;
  center?: LatLng;
  wholeRoofAreaM2?: number;
  wholeRoofAreaSqFt?: number;
  maxSunshineHoursPerYear?: number;
  maxArrayPanelsCount?: number;
  yearlyEnergyDcKwh?: number;
  carbonOffsetFactorKgPerMwh?: number;
  roofSegments: RoofSegmentStat[];
  imageryDate?: string;
  imageryQuality?: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface SolarLookupResult {
  status: 'ok' | 'unavailable' | 'forbidden' | 'error';
  message?: string;
  insights: SolarBuildingInsights | null;
}

export interface SavedRoof {
  id: string;
  label: string;
  polygon: LngLatTuple[];
  centroid: LatLng;
  areaSqM: number;
  areaSqFt: number;
  perimeterM: number;
  perimeterFt: number;
  heightMeters: number;
  floors: number;
  address: string;
  source: 'footprint' | 'solar' | 'manual';
  solarInsights?: SolarBuildingInsights | null;
  savedAt: string;
}

export interface LandmarkPin {
  id: string;
  label: string;
  subtitle: string;
  position: LatLng;
  kind: 'city' | 'landmark' | 'saved';
}

export interface CityPreset {
  id: string;
  name: string;
  neighborhood: string;
  state: string;
  center: LatLng;
  zoom: number;
  tilt: number;
  heading: number;
}

export interface CameraState {
  center: LatLng;
  zoom: number;
  tilt: number;
  heading: number;
}

export interface LayerVisibility {
  buildings: boolean;
  roads: boolean;
  contours: boolean;
  satellite: boolean;
}

export interface ViewportBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}
