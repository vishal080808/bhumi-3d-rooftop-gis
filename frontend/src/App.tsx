import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiSetupModal } from './components/ApiSetupModal';
import { BottomControlHud } from './components/BottomControlHud';
import { CommandBar } from './components/CommandBar';
import { FootprintInspector } from './components/FootprintInspector';
import { MapViewport, type ScreenPoint } from './components/MapViewport';
import { RoofHoverTooltip } from './components/RoofHoverTooltip';
import { RoofMorphTransition } from './components/RoofMorphTransition';
import { SolarStudioView } from './components/SolarStudioView';
import { SupaheroOverlay } from './components/SupaheroOverlay';
import { INDIA_OVERVIEW_CAMERA } from './data/indiaCities';
import { reverseGeocodeCoordinate } from './services/geocodingService';
import { fetchSolarBuildingInsights } from './services/solarApiService';
import type {
  BuildingFeature,
  CameraState,
  CityPreset,
  LatLng,
  LngLatTuple,
  SavedRoof,
  SolarLookupResult,
} from './types/gis';
import {
  closePolygonRing,
  computeGeodesicAreaSqM,
  computePolygonCentroid,
  computePolygonPerimeterM,
  m2ToSqFt,
  mToFt,
  openPolygonRing,
} from './utils/geodesy';

const SAVED_ROOFS_KEY = 'bhumi3d_saved_roofs_v1';

function loadSavedRoofs(): SavedRoof[] {
  try {
    const raw = localStorage.getItem(SAVED_ROOFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedRoof[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const envApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
  const envMapId =
    (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) ?? '';

  const [apiKey, setApiKey] = useState<string>(envApiKey.trim());
  const [mapId, setMapId] = useState<string>(envMapId.trim());
  const [showSetupModal, setShowSetupModal] = useState<boolean>(false);

  const [camera, setCamera] = useState<CameraState>(INDIA_OVERVIEW_CAMERA);
  const [cameraRevision, setCameraRevision] = useState<number>(0);
  const [activeCityId, setActiveCityId] = useState<string | null>('bengaluru');
  const [visibleBuildingCount, setVisibleBuildingCount] = useState<number>(0);

  const [showHero, setShowHero] = useState<boolean>(true);

  const [hoverState, setHoverState] = useState<{
    building: BuildingFeature | null;
    x: number;
    y: number;
  }>({ building: null, x: 0, y: 0 });
  const [selectedBuilding, setSelectedBuilding] =
    useState<BuildingFeature | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<string>('');
  const [isResolvingAddress, setIsResolvingAddress] = useState<boolean>(false);
  const [solarResult, setSolarResult] = useState<SolarLookupResult | null>(
    null
  );
  const [isLoadingSolar, setIsLoadingSolar] = useState<boolean>(false);
  const [isStudioOpen, setIsStudioOpen] = useState<boolean>(false);
  const [morphSourcePoints, setMorphSourcePoints] = useState<
    ScreenPoint[] | null
  >(null);
  const projectPolygonRef = useRef<
    ((ring: LngLatTuple[]) => ScreenPoint[]) | null
  >(null);

  const [isDrawingMode, setIsDrawingMode] = useState<boolean>(false);
  const [drawVertices, setDrawVertices] = useState<LngLatTuple[]>([]);
  const [savedRoofs, setSavedRoofs] = useState<SavedRoof[]>(loadSavedRoofs);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_ROOFS_KEY, JSON.stringify(savedRoofs));
    } catch {
      // ignore storage quota errors
    }
  }, [savedRoofs]);

  const easeToCamera = useCallback((next: Partial<CameraState>) => {
    setCamera((prev) => ({ ...prev, ...next }));
    setCameraRevision((r) => r + 1);
  }, []);

  const handleCameraChange = useCallback((nextCam: CameraState) => {
    setCamera(nextCam);
  }, []);

  const inspectBuilding = useCallback(
    async (building: BuildingFeature) => {
      setShowHero(false);
      setSelectedBuilding(building);
      setHoverState({ building: null, x: 0, y: 0 });

      if (building.address) {
        setSelectedAddress(building.address);
        setIsResolvingAddress(false);
      } else {
        setIsResolvingAddress(true);
        reverseGeocodeCoordinate(building.centroid, false).then((addr) => {
          setSelectedAddress(addr);
          setIsResolvingAddress(false);
        });
      }

      if (apiKey.trim()) {
        setIsLoadingSolar(true);
        setSolarResult(null);
        const solar = await fetchSolarBuildingInsights(
          building.centroid,
          apiKey
        );
        setSolarResult(solar);
        setIsLoadingSolar(false);
      } else {
        setIsLoadingSolar(false);
        setSolarResult(null);
      }
    },
    [apiKey]
  );

  // Smooth 1800ms wide neighborhood overview transition (zoom: 16.5, pitch: 52, bearing: -24)
  const handleSelectCity = useCallback(
    (city: CityPreset) => {
      setActiveCityId(city.id);
      setSelectedBuilding(null);
      setIsStudioOpen(false);
      easeToCamera({
        center: city.center,
        zoom: 16.5,
        tilt: 52,
        heading: -24,
      });
    },
    [easeToCamera]
  );

  const handleFlyToCoordinate = useCallback(
    (coord: LatLng) => {
      setActiveCityId(null);
      setSelectedBuilding(null);
      setIsStudioOpen(false);
      easeToCamera({
        center: coord,
        zoom: 16.5,
        tilt: 52,
        heading: -24,
      });
    },
    [easeToCamera]
  );

  const handleSelectSavedRoof = useCallback(
    (saved: SavedRoof) => {
      setShowHero(false);
      const b: BuildingFeature = {
        id: saved.id,
        name: saved.label,
        polygon: closePolygonRing(saved.polygon),
        centroid: saved.centroid,
        heightMeters: saved.heightMeters,
        floors: saved.floors,
        areaSqM: saved.areaSqM,
        areaSqFt: saved.areaSqFt,
        perimeterM: saved.perimeterM,
        perimeterFt: saved.perimeterFt,
        address: saved.address,
        source: saved.source === 'manual' ? 'manual' : 'osm',
      };
      setSelectedAddress(saved.address);
      setSolarResult(
        saved.solarInsights
          ? { status: 'ok', insights: saved.solarInsights }
          : null
      );
      setSelectedBuilding(b);
      easeToCamera({
        center: saved.centroid,
        zoom: 16.5,
        tilt: 52,
        heading: -24,
      });
    },
    [easeToCamera]
  );

  const handleAdjustPolygon = useCallback((building: BuildingFeature) => {
    setIsStudioOpen(false);
    setShowHero(false);
    setIsDrawingMode(true);
    setDrawVertices(openPolygonRing(building.polygon));
    setSelectedBuilding(null);
  }, []);

  const handleCompleteDrawing = useCallback(() => {
    if (drawVertices.length < 3) return;
    const closed = closePolygonRing(drawVertices);
    const areaSqM = computeGeodesicAreaSqM(closed);
    const perimeterM = computePolygonPerimeterM(drawVertices);
    const centroid = computePolygonCentroid(drawVertices);

    const customBuilding: BuildingFeature = {
      id: `manual-${Date.now()}`,
      name: 'Custom Traced Roof',
      polygon: closed,
      centroid,
      heightMeters: 10,
      floors: 3,
      areaSqM,
      areaSqFt: m2ToSqFt(areaSqM),
      perimeterM,
      perimeterFt: mToFt(perimeterM),
      source: 'manual',
    };

    setIsDrawingMode(false);
    setDrawVertices([]);
    inspectBuilding(customBuilding);
  }, [drawVertices, inspectBuilding]);

  const handleSaveRoof = useCallback(
    (building: BuildingFeature, solar: SolarLookupResult | null) => {
      const solarArea = solar?.insights?.wholeRoofAreaM2;
      const finalAreaM2 =
        building.source === 'manual'
          ? building.areaSqM
          : solarArea && solarArea > 0
            ? solarArea
            : building.areaSqM;

      const entry: SavedRoof = {
        id: building.id,
        label: building.name || `Roof ${savedRoofs.length + 1}`,
        polygon: building.polygon,
        centroid: building.centroid,
        areaSqM: finalAreaM2,
        areaSqFt: m2ToSqFt(finalAreaM2),
        perimeterM: building.perimeterM,
        perimeterFt: building.perimeterFt,
        heightMeters: building.heightMeters,
        floors: building.floors,
        address:
          selectedAddress ||
          `${building.centroid.lat.toFixed(5)}, ${building.centroid.lng.toFixed(5)}`,
        source:
          building.source === 'manual'
            ? 'manual'
            : solarArea
              ? 'solar'
              : 'footprint',
        solarInsights: solar?.insights ?? null,
        savedAt: new Date().toISOString(),
      };

      setSavedRoofs((prev) => {
        const exists = prev.some((r) => r.id === entry.id);
        if (exists) {
          return prev.map((r) => (r.id === entry.id ? entry : r));
        }
        return [entry, ...prev];
      });
    },
    [savedRoofs.length, selectedAddress]
  );

  const openStudioWithMorph = useCallback(() => {
    if (!selectedBuilding) return;
    if (isStudioOpen) {
      setIsStudioOpen(false);
      return;
    }
    const pts = projectPolygonRef.current
      ? projectPolygonRef.current(selectedBuilding.polygon)
      : [];
    setMorphSourcePoints(pts);
  }, [isStudioOpen, selectedBuilding]);

  const handleMorphComplete = useCallback(() => {
    setMorphSourcePoints(null);
    setIsStudioOpen(true);
  }, []);

  const isSelectedSaved = useMemo(
    () =>
      selectedBuilding !== null &&
      savedRoofs.some((r) => r.id === selectedBuilding.id),
    [savedRoofs, selectedBuilding]
  );

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0B0D10]">
      {/* 100vw x 100vh Full-Bleed MapLibre Monochrome 3D Vector Map */}
      <MapViewport
        camera={camera}
        cameraRevision={cameraRevision}
        selectedBuilding={selectedBuilding}
        savedRoofs={savedRoofs}
        isDrawingMode={isDrawingMode}
        drawVertices={drawVertices}
        projectPolygonRef={projectPolygonRef}
        onCameraChange={handleCameraChange}
        onVisibleBuildingCount={setVisibleBuildingCount}
        onBuildingHover={(building, x, y) => setHoverState({ building, x, y })}
        onBuildingClick={inspectBuilding}
        onDrawClick={(coord) => setDrawVertices((prev) => [...prev, coord])}
      />

      {/* Top Floating Command Bar */}
      <CommandBar
        activeCityId={activeCityId}
        savedRoofs={savedRoofs}
        hasGoogleKey={apiKey.trim().length > 0}
        onResetHero={() => setShowHero((v) => !v)}
        onSelectCity={handleSelectCity}
        onFlyToCoordinate={handleFlyToCoordinate}
        onSelectSavedRoof={handleSelectSavedRoof}
        onDeleteSavedRoof={(id) =>
          setSavedRoofs((prev) => prev.filter((r) => r.id !== id))
        }
        onOpenSetupModal={() => setShowSetupModal(true)}
      />

      {/* Supahero-Style Command Hero Overlay */}
      {showHero && !selectedBuilding && !isDrawingMode && (
        <SupaheroOverlay
          visibleBuildingCount={visibleBuildingCount}
          onDismiss={() => setShowHero(false)}
          onStartDrawing={() => {
            setShowHero(false);
            setIsDrawingMode(true);
            setDrawVertices([]);
          }}
        />
      )}

      {/* Building Hover Tooltip */}
      {!isDrawingMode && !isStudioOpen && (
        <RoofHoverTooltip
          building={hoverState.building}
          x={hoverState.x}
          y={hoverState.y}
        />
      )}

      {/* Docked Right Geodesic Footprint Inspector */}
      {selectedBuilding && !isStudioOpen && morphSourcePoints === null && (
        <FootprintInspector
          key={selectedBuilding.id}
          building={selectedBuilding}
          address={selectedAddress}
          isResolvingAddress={isResolvingAddress}
          solarResult={solarResult}
          isLoadingSolar={isLoadingSolar}
          isSaved={isSelectedSaved}
          onClose={() => {
            setSelectedBuilding(null);
            setIsStudioOpen(false);
          }}
          onAdjustPolygon={handleAdjustPolygon}
          onSaveRoof={handleSaveRoof}
          onOpenStudio={openStudioWithMorph}
        />
      )}

      {/* Animated Roof Polygon Morph Transition (3D Map -> 2D CAD Studio) */}
      {selectedBuilding && morphSourcePoints !== null && (
        <RoofMorphTransition
          sourceScreenPoints={morphSourcePoints}
          roofPolygon={selectedBuilding.polygon}
          centroidLat={selectedBuilding.centroid.lat}
          centroidLng={selectedBuilding.centroid.lng}
          onComplete={handleMorphComplete}
        />
      )}

      {/* View 2: 3-Tab Solar Engineering Studio */}
      {selectedBuilding && isStudioOpen && (
        <SolarStudioView
          building={selectedBuilding}
          address={selectedAddress}
          apiKey={apiKey}
          solarResult={solarResult}
          isSaved={isSelectedSaved}
          onExitStudio={() => setIsStudioOpen(false)}
          onSaveRoof={handleSaveRoof}
        />
      )}

      {/* Bottom Camera & Drawing Control Strip */}
      {!isStudioOpen && morphSourcePoints === null && (
        <BottomControlHud
          camera={camera}
          visibleBuildingCount={visibleBuildingCount}
          isDrawingMode={isDrawingMode}
          drawVertices={drawVertices}
          hasSelectedBuilding={selectedBuilding !== null}
          isStudioOpen={isStudioOpen}
          onToggleStudio={openStudioWithMorph}
          onToggle3D={() =>
            easeToCamera({ tilt: camera.tilt >= 15 ? 0 : 52 })
          }
          onSetTilt={(tilt) => easeToCamera({ tilt })}
          onRotateHeading={(delta) =>
            easeToCamera({ heading: camera.heading + delta })
          }
          onResetNorth={() => easeToCamera({ heading: 0 })}
          onZoomDelta={(delta) =>
            easeToCamera({
              zoom: Math.max(4, Math.min(20, camera.zoom + delta)),
            })
          }
          onToggleDrawingMode={() => {
            setShowHero(false);
            setIsDrawingMode((v) => !v);
            setDrawVertices([]);
          }}
          onUndoVertex={() => setDrawVertices((prev) => prev.slice(0, -1))}
          onClearVertices={() => setDrawVertices([])}
          onCompleteDrawing={handleCompleteDrawing}
        />
      )}

      <ApiSetupModal
        isOpen={showSetupModal}
        currentApiKey={apiKey}
        currentMapId={mapId}
        googleLoadError={null}
        hasGoogleMaps={apiKey.trim().length > 0}
        onApplyKey={(nextKey, nextMapId) => {
          setApiKey(nextKey);
          setMapId(nextMapId);
        }}
        onClose={() => setShowSetupModal(false)}
      />
    </main>
  );
}
