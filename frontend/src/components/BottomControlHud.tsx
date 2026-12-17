import {
  Box,
  Check,
  Compass,
  Minus,
  PanelsLeftRight,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import type { CameraState, LngLatTuple } from '../types/gis';
import {
  computeGeodesicAreaSqM,
  computePolygonPerimeterM,
  formatAreaM2,
  formatAreaSqFt,
  formatNumber,
  m2ToSqFt,
  mToFt,
} from '../utils/geodesy';

interface BottomControlHudProps {
  camera: CameraState;
  visibleBuildingCount: number;
  isDrawingMode: boolean;
  drawVertices: LngLatTuple[];
  hasSelectedBuilding: boolean;
  isStudioOpen: boolean;
  onToggleStudio: () => void;
  onToggle3D: () => void;
  onSetTilt: (tilt: number) => void;
  onRotateHeading: (deltaDeg: number) => void;
  onResetNorth: () => void;
  onZoomDelta: (delta: number) => void;
  onToggleDrawingMode: () => void;
  onUndoVertex: () => void;
  onClearVertices: () => void;
  onCompleteDrawing: () => void;
}

export function BottomControlHud({
  camera,
  visibleBuildingCount,
  isDrawingMode,
  drawVertices,
  hasSelectedBuilding,
  isStudioOpen,
  onToggleStudio,
  onToggle3D,
  onSetTilt,
  onRotateHeading,
  onResetNorth,
  onZoomDelta,
  onToggleDrawingMode,
  onUndoVertex,
  onClearVertices,
  onCompleteDrawing,
}: BottomControlHudProps) {
  const is3D = camera.tilt >= 15;
  const liveAreaM2 =
    drawVertices.length >= 3 ? computeGeodesicAreaSqM(drawVertices) : 0;
  const livePerimM =
    drawVertices.length >= 2 ? computePolygonPerimeterM(drawVertices) : 0;

  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[96vw] pointer-events-none">
      {/* Manual Roof Polygon Drawing Dock */}
      {isDrawingMode && (
        <div className="pointer-events-auto cad-panel border-[#F59E0B] px-3.5 py-2 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-[#F59E0B] inline-block" />
            <span className="cad-header text-[10px] text-[#F3F4F6]">
              TRACE POLYGON
            </span>
          </div>

          <div className="text-[11px] text-[#D1D5DB] font-mono-gis border-l border-[#26292E] pl-3 tabular-nums">
            {drawVertices.length < 3 ? (
              <span>Click corners on map ({drawVertices.length}/3+ pts)</span>
            ) : (
              <span className="text-[#F59E0B] font-semibold">
                {formatAreaM2(liveAreaM2)} · {formatAreaSqFt(m2ToSqFt(liveAreaM2))} ·{' '}
                {formatNumber(livePerimM, 1)} m ({formatNumber(mToFt(livePerimM), 0)} ft)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={onUndoVertex}
              disabled={drawVertices.length === 0}
              className="px-2 py-1 border border-[#26292E] bg-[#0B0D10] hover:bg-[#191D24] disabled:opacity-35 text-[11px] font-mono-gis text-[#F3F4F6] flex items-center gap-1 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              Undo
            </button>
            <button
              type="button"
              onClick={onClearVertices}
              disabled={drawVertices.length === 0}
              className="px-2 py-1 border border-[#26292E] bg-[#0B0D10] hover:bg-[#191D24] disabled:opacity-35 text-[11px] font-mono-gis text-[#F3F4F6] cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={onCompleteDrawing}
              disabled={drawVertices.length < 3}
              className="px-2.5 py-1 bg-[#F59E0B] hover:bg-[#fbbf24] disabled:opacity-35 text-[#0B0D10] text-[11px] font-mono-gis font-bold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" />
              FINISH
            </button>
            <button
              type="button"
              onClick={onToggleDrawingMode}
              className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
              title="Cancel drawing"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Bottom Telemetry & Camera Strip */}
      <div className="pointer-events-auto cad-panel px-2.5 py-1.5 flex items-center gap-1.5 flex-wrap justify-center">
        <button
          type="button"
          onClick={onToggle3D}
          className={`px-2.5 py-1 text-xs font-mono-gis font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
            is3D
              ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10]'
              : 'bg-[#0B0D10] border-[#26292E] text-[#F3F4F6] hover:border-[#7D8590]'
          }`}
        >
          <Box className="w-3.5 h-3.5" />
          <span className="tabular-nums">
            {is3D ? `3D · ${Math.round(camera.tilt)}°` : '2D PLAN'}
          </span>
        </button>

        <div className="hidden md:flex items-center border border-[#26292E] bg-[#0B0D10]">
          {[0, 52, 62].map((t, i) => (
            <button
              key={t}
              type="button"
              onClick={() => onSetTilt(t)}
              className={`px-2 py-1 text-[10px] font-mono-gis tabular-nums transition-colors cursor-pointer ${
                i > 0 ? 'border-l border-[#26292E]' : ''
              } ${
                Math.abs(camera.tilt - t) < 5
                  ? 'bg-[#1A1E24] text-[#F59E0B]'
                  : 'text-[#7D8590] hover:text-[#F3F4F6]'
              }`}
            >
              {t}°
            </button>
          ))}
        </div>

        <span className="h-4 w-px bg-[#26292E]" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onRotateHeading(-24)}
            className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
            title="Rotate bearing -24°"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onResetNorth}
            className="px-1.5 py-1 text-[10px] font-mono-gis text-[#F3F4F6] hover:text-[#F59E0B] flex items-center gap-1 cursor-pointer tabular-nums"
            title="Reset North"
          >
            <Compass
              className="w-3.5 h-3.5 text-[#F59E0B]"
              style={{ transform: `rotate(${-camera.heading}deg)` }}
            />
            <span>{Math.round(((camera.heading % 360) + 360) % 360)}°</span>
          </button>
          <button
            type="button"
            onClick={() => onRotateHeading(24)}
            className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
            title="Rotate bearing +24°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="h-4 w-px bg-[#26292E]" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onZoomDelta(-1)}
            className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
            title="Zoom out"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono-gis text-[#7D8590] px-1 tabular-nums">
            Z{camera.zoom.toFixed(1)}
          </span>
          <button
            type="button"
            onClick={() => onZoomDelta(1)}
            className="p-1 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
            title="Zoom in"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="h-4 w-px bg-[#26292E]" />

        <button
          type="button"
          onClick={onToggleDrawingMode}
          className={`px-2.5 py-1 text-xs font-mono-gis font-medium flex items-center gap-1.5 transition-colors cursor-pointer border ${
            isDrawingMode
              ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10]'
              : 'bg-[#0B0D10] border-[#26292E] text-[#F3F4F6] hover:border-[#F59E0B]'
          }`}
        >
          <PenTool className="w-3.5 h-3.5 text-current" />
          <span>Draw Roof</span>
        </button>

        {hasSelectedBuilding && (
          <button
            type="button"
            onClick={onToggleStudio}
            className={`px-2.5 py-1 text-xs font-mono-gis font-bold flex items-center gap-1.5 transition-colors cursor-pointer border ${
              isStudioOpen
                ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10]'
                : 'bg-[#0B0D10] text-[#F59E0B] border-[#F59E0B] hover:bg-[#F59E0B]/15'
            }`}
          >
            <PanelsLeftRight className="w-3.5 h-3.5" />
            <span>SOLAR STUDIO</span>
          </button>
        )}

        <div className="hidden lg:flex items-center gap-1.5 pl-2 border-l border-[#26292E] text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
          <span className="w-1.5 h-1.5 bg-[#F59E0B] inline-block" />
          <span>{visibleBuildingCount.toLocaleString('en-IN')} BLDGS</span>
        </div>
      </div>
    </div>
  );
}
