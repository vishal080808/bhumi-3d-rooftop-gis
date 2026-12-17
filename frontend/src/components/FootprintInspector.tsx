import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  PanelsLeftRight,
  PenTool,
  Ruler,
  Sun,
  X,
} from 'lucide-react';
import type {
  BuildingFeature,
  SavedRoof,
  SolarLookupResult,
} from '../types/gis';
import { exportRoofsAsCsv, exportRoofsAsGeoJson } from '../utils/exportRoofs';
import {
  azimuthToCardinal,
  formatAreaM2,
  formatAreaSqFt,
  formatNumber,
} from '../utils/geodesy';

interface FootprintInspectorProps {
  building: BuildingFeature;
  address: string;
  isResolvingAddress: boolean;
  solarResult: SolarLookupResult | null;
  isLoadingSolar: boolean;
  isSaved: boolean;
  onClose: () => void;
  onAdjustPolygon: (building: BuildingFeature) => void;
  onSaveRoof: (building: BuildingFeature, solar: SolarLookupResult | null) => void;
  onOpenStudio: () => void;
}

export function FootprintInspector({
  building,
  address,
  isResolvingAddress,
  solarResult,
  isLoadingSolar,
  isSaved,
  onClose,
  onAdjustPolygon,
  onSaveRoof,
  onOpenStudio,
}: FootprintInspectorProps) {
  const [copiedCoord, setCopiedCoord] = useState(false);

  const solarInsights = solarResult?.insights ?? null;
  const hasSolarArea =
    solarInsights?.wholeRoofAreaM2 !== undefined &&
    solarInsights.wholeRoofAreaM2 > 0;

  const primaryAreaM2 =
    building.source === 'manual'
      ? building.areaSqM
      : hasSolarArea
        ? solarInsights!.wholeRoofAreaM2!
        : building.areaSqM;

  const primaryAreaSqFt =
    building.source === 'manual'
      ? building.areaSqFt
      : hasSolarArea
        ? solarInsights!.wholeRoofAreaSqFt!
        : building.areaSqFt;

  const sourceLabel =
    building.source === 'manual'
      ? 'MANUAL POLYGON'
      : hasSolarArea
        ? 'GOOGLE SOLAR + GEODESIC'
        : 'GEODESIC FOOTPRINT';

  const dominantSegment = solarInsights?.roofSegments?.[0];

  const handleCopyCoords = async () => {
    const text = `${building.centroid.lat.toFixed(6)}, ${building.centroid.lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoord(true);
      window.setTimeout(() => setCopiedCoord(false), 1600);
    } catch {
      // ignore
    }
  };

  const singleRoofPayload: SavedRoof = {
    id: building.id,
    label: building.name || building.buildingType || 'Measured Roof',
    polygon: building.polygon,
    centroid: building.centroid,
    areaSqM: primaryAreaM2,
    areaSqFt: primaryAreaSqFt,
    perimeterM: building.perimeterM,
    perimeterFt: building.perimeterFt,
    heightMeters: building.heightMeters,
    floors: building.floors,
    address,
    source:
      building.source === 'manual'
        ? 'manual'
        : hasSolarArea
          ? 'solar'
          : 'footprint',
    solarInsights,
    savedAt: new Date().toISOString(),
  };

  return (
    <aside className="fixed right-3 top-24 z-30 w-[348px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-8.5rem)] overflow-y-auto gis-scroll cad-panel p-4 text-[#F3F4F6] anim-cad-slide-in">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#26292E]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-gis uppercase tracking-wider text-[#F59E0B] mb-1">
            <span className="w-1.5 h-1.5 bg-[#F59E0B] inline-block" />
            <span>{sourceLabel}</span>
          </div>
          <h2 className="font-display-cad text-sm font-bold text-[#F3F4F6] uppercase tracking-wide truncate">
            {building.name || 'Selected Building Roof'}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer shrink-0"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Address & Exact Coordinates */}
      <div className="mt-2.5 space-y-1.5 text-xs">
        <div className="text-[#9CA3AF] leading-relaxed">
          {isResolvingAddress ? (
            <span className="font-mono-gis text-[#7D8590]">
              Resolving street address...
            </span>
          ) : (
            address
          )}
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="font-mono-gis text-[11px] text-[#F3F4F6] tabular-nums">
            {building.centroid.lat.toFixed(6)}, {building.centroid.lng.toFixed(6)}
          </span>
          <button
            type="button"
            onClick={handleCopyCoords}
            className="text-[10px] font-mono-gis text-[#7D8590] hover:text-[#F59E0B] flex items-center gap-1 cursor-pointer"
          >
            {copiedCoord ? (
              <>
                <Check className="w-3 h-3 text-[#F59E0B]" />
                <span className="text-[#F59E0B]">COPIED</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>COPY</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Primary Total Roof Area */}
      <div className="mt-3 bg-[#0B0D10] border border-[#26292E] p-3">
        <div className="flex items-center justify-between cad-header text-[10px] text-[#7D8590]">
          <span>TOTAL ROOF AREA</span>
          <Ruler className="w-3.5 h-3.5 text-[#F59E0B]" />
        </div>
        <div className="mt-1 flex items-baseline gap-2 flex-wrap">
          <span className="text-2xl font-bold font-mono-gis text-[#F59E0B] tabular-nums">
            {formatAreaM2(primaryAreaM2)}
          </span>
          <span className="text-xs font-semibold font-mono-gis text-[#D1D5DB] tabular-nums">
            ({formatAreaSqFt(primaryAreaSqFt)})
          </span>
        </div>
        {hasSolarArea && building.source !== 'manual' && (
          <div className="mt-1 text-[10px] text-[#7D8590] font-mono-gis tabular-nums">
            Geodesic Footprint: {formatAreaM2(building.areaSqM)}
          </div>
        )}
      </div>

      {/* Dimensions Hairline Grid */}
      <div className="mt-2.5 grid grid-cols-2 gap-px bg-[#26292E] border border-[#26292E]">
        <div className="bg-[#0B0D10] p-2.5">
          <div className="cad-header text-[9px] text-[#7D8590]">PERIMETER</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-gis text-[#F3F4F6] tabular-nums">
            {formatNumber(building.perimeterM, 1)} m
          </div>
          <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
            {formatNumber(building.perimeterFt, 0)} ft
          </div>
        </div>

        <div className="bg-[#0B0D10] p-2.5">
          <div className="cad-header text-[9px] text-[#7D8590]">
            HEIGHT / FLOORS
          </div>
          <div className="mt-0.5 text-xs font-semibold font-mono-gis text-[#F3F4F6] tabular-nums">
            {formatNumber(building.heightMeters, 1)} m
          </div>
          <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
            ~{building.floors} {building.floors === 1 ? 'floor' : 'floors'}
          </div>
        </div>
      </div>

      {/* Solar API Telemetry */}
      <div className="mt-2.5 bg-[#0B0D10] border border-[#26292E] p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 cad-header text-[10px] text-[#F3F4F6]">
            <Sun className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>ROOF PITCH & TELEMETRY</span>
          </div>
          {solarInsights?.imageryQuality && (
            <span className="text-[9px] px-1.5 py-0.5 border border-[#26292E] text-[#F59E0B] font-mono-gis">
              {solarInsights.imageryQuality}
            </span>
          )}
        </div>

        {isLoadingSolar ? (
          <div className="py-1.5 flex items-center gap-2 text-xs font-mono-gis text-[#7D8590]">
            <span className="w-3 h-3 border border-[#F59E0B] border-t-transparent animate-spin" />
            <span>Querying Solar API...</span>
          </div>
        ) : solarInsights ? (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-px bg-[#26292E] border border-[#26292E]">
              <div className="bg-[#111418] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7D8590]">
                  SEGS
                </div>
                <div className="text-xs font-mono-gis font-semibold text-[#F3F4F6] tabular-nums">
                  {solarInsights.roofSegments.length}
                </div>
              </div>
              <div className="bg-[#111418] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7D8590]">
                  PITCH
                </div>
                <div className="text-xs font-mono-gis font-semibold text-[#F59E0B] tabular-nums">
                  {dominantSegment
                    ? `${dominantSegment.pitchDegrees.toFixed(1)}°`
                    : '—'}
                </div>
              </div>
              <div className="bg-[#111418] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7D8590]">
                  AZIMUTH
                </div>
                <div className="text-xs font-mono-gis font-semibold text-[#F3F4F6] tabular-nums">
                  {dominantSegment
                    ? `${Math.round(dominantSegment.azimuthDegrees)}° ${azimuthToCardinal(dominantSegment.azimuthDegrees)}`
                    : '—'}
                </div>
              </div>
            </div>
            {solarInsights.maxSunshineHoursPerYear !== undefined && (
              <div className="flex items-center justify-between text-[11px] font-mono-gis text-[#9CA3AF] tabular-nums">
                <span>Peak Sunshine / yr</span>
                <span className="text-[#F3F4F6]">
                  {formatNumber(solarInsights.maxSunshineHoursPerYear, 0)} hrs
                </span>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] font-mono-gis text-[#7D8590] leading-relaxed">
            {solarResult?.message ||
              'Using exact spherical geodesic polygon & Open-Meteo site telemetry.'}
          </p>
        )}
      </div>

      {/* Primary Action CTA + Secondary CAD Tools */}
      <div className="mt-3 space-y-1.5">
        <button
          type="button"
          onClick={onOpenStudio}
          className="w-full bg-[#F59E0B] hover:bg-[#fbbf24] px-3 py-2.5 text-xs font-mono-gis font-bold text-[#0B0D10] uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <PanelsLeftRight className="w-3.5 h-3.5" />
          <span>[ SOLAR ENGINEERING STUDIO ]</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onAdjustPolygon(building)}
            className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] px-3 py-1.5 text-xs font-mono-gis text-[#F3F4F6] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PenTool className="w-3 h-3 text-[#F59E0B]" />
            <span>Adjust</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveRoof(building, solarResult)}
            className={`px-3 py-1.5 text-xs font-mono-gis font-semibold flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
              isSaved
                ? 'bg-[#0B0D10] border-[#F59E0B] text-[#F59E0B]'
                : 'bg-[#0B0D10] hover:bg-[#191D24] border-[#26292E] text-[#F3F4F6]'
            }`}
          >
            {isSaved ? (
              <>
                <Check className="w-3 h-3" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3 h-3 text-[#F59E0B]" />
                <span>Save Roof</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              exportRoofsAsCsv([singleRoofPayload], 'roof-measurement')
            }
            className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#7D8590] hover:text-[#F3F4F6] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportRoofsAsGeoJson([singleRoofPayload], 'roof-measurement')
            }
            className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#7D8590] hover:text-[#F3F4F6] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>GeoJSON</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
