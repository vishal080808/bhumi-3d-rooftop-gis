import { Crosshair, PenTool, X } from 'lucide-react';

interface SupaheroOverlayProps {
  visibleBuildingCount: number;
  onDismiss: () => void;
  onStartDrawing: () => void;
}

export function SupaheroOverlay({
  visibleBuildingCount,
  onDismiss,
  onStartDrawing,
}: SupaheroOverlayProps) {
  return (
    <section
      aria-label="Command Hero"
      className="fixed left-4 bottom-16 z-20 w-[440px] max-w-[calc(100vw-2rem)] bg-[#111418] border border-[#26292E] anim-cad-reveal"
    >
      {/* Top Hairline Status Strip */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#26292E] bg-[#0B0D10]">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 bg-[#F59E0B] inline-block" />
          <span className="cad-header text-[10px] text-[#7D8590]">
            GEOSPATIAL SOLAR CAD // INDIA GRID
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-[#7D8590] hover:text-[#F3F4F6] p-0.5 cursor-pointer"
          aria-label="Dismiss command hero"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Architectural Display Block */}
      <div className="p-4 space-y-3">
        <h1 className="font-display-cad text-2xl sm:text-[26px] font-bold tracking-tight leading-[1.08] text-[#F3F4F6] uppercase">
          SELECT ANY 3D ROOFTOP.
          <span className="block text-[#F59E0B]">COMPUTE PV & RELAY TELEMETRY.</span>
        </h1>

        <p className="font-mono-gis text-[11px] leading-relaxed text-[#7D8590]">
          Search an Indian city or apartment above, hover any extruded 3D block to
          inspect geodesic roof area, or enter the Solar Engineering Studio for
          CAD sizing, sunlight feasibility, and live Smart Grid relay control.
        </p>

        {/* Telemetry Readout Strip */}
        <div className="grid grid-cols-3 gap-px bg-[#26292E] border border-[#26292E] font-mono-gis text-[10px]">
          <div className="bg-[#0B0D10] px-2.5 py-1.5">
            <div className="text-[#7D8590]">VIEWPORT</div>
            <div className="text-[#F3F4F6] font-semibold tabular-nums mt-0.5">
              16.5Z · 52°
            </div>
          </div>
          <div className="bg-[#0B0D10] px-2.5 py-1.5">
            <div className="text-[#7D8590]">EXTRUDED</div>
            <div className="text-[#F59E0B] font-semibold tabular-nums mt-0.5">
              {visibleBuildingCount.toLocaleString('en-IN')} BLDGS
            </div>
          </div>
          <div className="bg-[#0B0D10] px-2.5 py-1.5">
            <div className="text-[#7D8590]">SETBACK</div>
            <div className="text-[#F3F4F6] font-semibold tabular-nums mt-0.5">
              15% PARAPET
            </div>
          </div>
        </div>

        {/* Action Strip */}
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            type="button"
            onClick={onDismiss}
            className="bg-[#F59E0B] hover:bg-[#fbbf24] text-[#0B0D10] px-3 py-2 text-[11px] font-mono-gis font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>PICK 3D ROOF</span>
          </button>
          <button
            type="button"
            onClick={onStartDrawing}
            className="bg-[#0B0D10] hover:bg-[#1A1E24] border border-[#26292E] text-[#F3F4F6] px-3 py-2 text-[11px] font-mono-gis uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PenTool className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>TRACE POLYGON</span>
          </button>
        </div>
      </div>
    </section>
  );
}
