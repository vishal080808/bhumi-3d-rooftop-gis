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

interface RoofInspectorCardProps {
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

export function RoofInspectorCard({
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
}: RoofInspectorCardProps) {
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
      ? 'Manual Precision Polygon'
      : hasSolarArea
        ? 'Google Solar API + Footprint'
        : 'Geodesic Footprint';

  const dominantSegment = solarInsights?.roofSegments?.[0];

  const handleCopyCoords = async () => {
    const text = `${building.centroid.lat.toFixed(6)}, ${building.centroid.lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoord(true);
      window.setTimeout(() => setCopiedCoord(false), 1600);
    } catch {
      // ignore clipboard errors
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
    <aside className="fixed right-4 top-24 z-30 w-[340px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-9.5rem)] overflow-y-auto gis-scroll gis-panel-elevated p-4 text-[#F5F5F5] anim-35mm-reveal">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#2A2A2A]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-gis uppercase tracking-wider text-[#FF6B2B] mb-1">
            <span className="w-1.5 h-1.5 bg-[#FF6B2B] inline-block" />
            <span>{sourceLabel}</span>
          </div>
          <h2 className="text-sm font-bold text-white leading-snug truncate">
            {building.name ||
              (building.buildingType
                ? `${building.buildingType.charAt(0).toUpperCase()}${building.buildingType.slice(1)} Building`
                : 'Selected Building Roof')}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[#7A7A7A] hover:text-white cursor-pointer shrink-0"
          aria-label="Close roof inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Address & Exact Coordinates */}
      <div className="mt-2.5 space-y-1 text-xs">
        <div className="text-[#A3A3A3] leading-relaxed">
          {isResolvingAddress ? (
            <span className="text-[#7A7A7A]">Resolving street address…</span>
          ) : (
            address
          )}
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="font-mono-gis text-[11px] text-[#F5F5F5] tabular-nums">
            {building.centroid.lat.toFixed(6)}, {building.centroid.lng.toFixed(6)}
          </span>
          <button
            type="button"
            onClick={handleCopyCoords}
            className="text-[10px] font-mono-gis text-[#7A7A7A] hover:text-[#FF6B2B] flex items-center gap-1 cursor-pointer"
          >
            {copiedCoord ? (
              <>
                <Check className="w-3 h-3 text-[#FF6B2B]" />
                <span className="text-[#FF6B2B]">COPIED</span>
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
      <div className="mt-3 bg-[#121212] border border-[#2A2A2A] p-3">
        <div className="flex items-center justify-between text-[10px] font-mono-gis uppercase tracking-wider text-[#7A7A7A]">
          <span>Total Roof Area</span>
          <Ruler className="w-3.5 h-3.5 text-[#FF6B2B]" />
        </div>
        <div className="mt-1 flex items-baseline gap-2 flex-wrap">
          <span className="text-2xl font-bold font-mono-gis text-[#FF6B2B] tabular-nums">
            {formatAreaM2(primaryAreaM2)}
          </span>
          <span className="text-sm font-semibold font-mono-gis text-[#D4D4D4] tabular-nums">
            ({formatAreaSqFt(primaryAreaSqFt)})
          </span>
        </div>
        {hasSolarArea && building.source !== 'manual' && (
          <div className="mt-1 text-[10px] text-[#7A7A7A] font-mono-gis tabular-nums">
            Footprint: {formatAreaM2(building.areaSqM)} ·{' '}
            {formatAreaSqFt(building.areaSqFt)}
          </div>
        )}
      </div>

      {/* Dimensions Hairline Grid */}
      <div className="mt-2.5 grid grid-cols-2 gap-px bg-[#2A2A2A] border border-[#2A2A2A]">
        <div className="bg-[#121212] p-2.5">
          <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7A7A7A]">
            Perimeter
          </div>
          <div className="mt-0.5 text-xs font-semibold font-mono-gis text-[#F5F5F5] tabular-nums">
            {formatNumber(building.perimeterM, 1)} m
          </div>
          <div className="text-[10px] font-mono-gis text-[#7A7A7A] tabular-nums">
            {formatNumber(building.perimeterFt, 0)} ft
          </div>
        </div>

        <div className="bg-[#121212] p-2.5">
          <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7A7A7A]">
            Height / Floors
          </div>
          <div className="mt-0.5 text-xs font-semibold font-mono-gis text-[#F5F5F5] tabular-nums">
            {formatNumber(building.heightMeters, 1)} m
          </div>
          <div className="text-[10px] font-mono-gis text-[#7A7A7A] tabular-nums">
            ~{building.floors} {building.floors === 1 ? 'floor' : 'floors'}
          </div>
        </div>
      </div>

      {/* Google Solar API Section */}
      <div className="mt-2.5 bg-[#121212] border border-[#2A2A2A] p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-gis uppercase tracking-wider text-[#F5F5F5]">
            <Sun className="w-3.5 h-3.5 text-[#FF6B2B]" />
            <span>Roof Pitch & Telemetry</span>
          </div>
          {solarInsights?.imageryQuality && (
            <span className="text-[9px] px-1.5 py-0.5 border border-[#2A2A2A] text-[#FF6B2B] font-mono-gis">
              {solarInsights.imageryQuality}
            </span>
          )}
        </div>

        {isLoadingSolar ? (
          <div className="py-2 flex items-center gap-2 text-xs font-mono-gis text-[#7A7A7A]">
            <span className="w-3 h-3 border border-[#FF6B2B] border-t-transparent animate-spin" />
            <span>Querying Solar API…</span>
          </div>
        ) : solarInsights ? (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-px bg-[#2A2A2A] border border-[#2A2A2A] text-left">
              <div className="bg-[#141414] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7A7A7A] uppercase">Segs</div>
                <div className="text-xs font-mono-gis font-semibold text-white tabular-nums">
                  {solarInsights.roofSegments.length}
                </div>
              </div>
              <div className="bg-[#141414] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7A7A7A] uppercase">Pitch</div>
                <div className="text-xs font-mono-gis font-semibold text-[#FF6B2B] tabular-nums">
                  {dominantSegment ? `${dominantSegment.pitchDegrees.toFixed(1)}°` : '—'}
                </div>
              </div>
              <div className="bg-[#141414] p-1.5">
                <div className="text-[9px] font-mono-gis text-[#7A7A7A] uppercase">Azimuth</div>
                <div className="text-xs font-mono-gis font-semibold text-[#F5F5F5] tabular-nums">
                  {dominantSegment
                    ? `${Math.round(dominantSegment.azimuthDegrees)}° ${azimuthToCardinal(dominantSegment.azimuthDegrees)}`
                    : '—'}
                </div>
              </div>
            </div>

            {solarInsights.maxSunshineHoursPerYear !== undefined && (
              <div className="flex items-center justify-between text-[11px] font-mono-gis text-[#A3A3A3] pt-1 border-t border-[#242424] tabular-nums">
                <span>Peak Sunshine / yr</span>
                <span className="font-semibold text-[#F5F5F5]">
                  {formatNumber(solarInsights.maxSunshineHoursPerYear, 0)} hrs
                </span>
              </div>
            )}

            {solarInsights.yearlyEnergyDcKwh !== undefined && (
              <div className="flex items-center justify-between text-[11px] font-mono-gis text-[#A3A3A3] tabular-nums">
                <span>
                  PV Output ({solarInsights.maxArrayPanelsCount ?? '?'} panels)
                </span>
                <span className="font-semibold text-[#FF6B2B]">
                  {formatNumber(solarInsights.yearlyEnergyDcKwh, 0)} kWh/yr
                </span>
              </div>
            )}

            {solarInsights.roofSegments.length > 1 && (
              <div className="space-y-1 pt-1 border-t border-[#242424] max-h-24 overflow-y-auto gis-scroll pr-1">
                {solarInsights.roofSegments.slice(0, 5).map((seg, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-[10px] font-mono-gis text-[#7A7A7A] tabular-nums"
                  >
                    <span>0{idx + 1}.</span>
                    <span>
                      {seg.pitchDegrees.toFixed(0)}° · {Math.round(seg.azimuthDegrees)}°{' '}
                      {azimuthToCardinal(seg.azimuthDegrees)}
                    </span>
                    <span className="text-[#D4D4D4]">{formatAreaM2(seg.areaMeters2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] font-mono-gis text-[#7A7A7A] leading-relaxed">
            {solarResult?.message ||
              'Solar API data unavailable. Using spherical geodesic footprint.'}
          </p>
        )}
      </div>

      {/* Action Buttons */}
      <div className="mt-3 space-y-1.5">
        <button
          type="button"
          onClick={onOpenStudio}
          className="w-full bg-[#FF6B2B] hover:bg-[#ff7f47] px-3 py-2 text-xs font-mono-gis font-semibold text-[#121212] uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <PanelsLeftRight className="w-3.5 h-3.5" />
          <span>Solar Engineering Studio</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onAdjustPolygon(building)}
            className="bg-[#121212] hover:bg-[#1E1E1E] border border-[#2A2A2A] px-3 py-1.5 text-xs font-mono-gis text-[#F5F5F5] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PenTool className="w-3 h-3 text-[#FF6B2B]" />
            <span>Adjust</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveRoof(building, solarResult)}
            className={`px-3 py-1.5 text-xs font-mono-gis font-semibold flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
              isSaved
                ? 'bg-[#121212] border-[#FF6B2B] text-[#FF6B2B]'
                : 'bg-[#1A1A1A] hover:bg-[#222222] border-[#383838] text-[#F5F5F5]'
            }`}
          >
            {isSaved ? (
              <>
                <Check className="w-3 h-3" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3 h-3" />
                <span>Save Roof</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => exportRoofsAsCsv([singleRoofPayload], 'roof-measurement')}
            className="bg-[#121212] hover:bg-[#1E1E1E] border border-[#2A2A2A] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#A3A3A3] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportRoofsAsGeoJson([singleRoofPayload], 'roof-measurement')
            }
            className="bg-[#121212] hover:bg-[#1E1E1E] border border-[#2A2A2A] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#A3A3A3] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>GeoJSON</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
