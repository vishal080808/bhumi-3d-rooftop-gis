import { useEffect, useMemo, useState } from 'react';
import { Compass, Layers, Maximize2, Satellite } from 'lucide-react';
import type { SolarPanelSpec } from '../data/solarPanels';
import { ViewfinderFrame } from './ViewfinderFrame';
import type {
  BuildingFeature,
  LngLatTuple,
  SolarBuildingInsights,
} from '../types/gis';
import {
  azimuthToCardinal,
  formatAreaM2,
  formatAreaSqFt,
  formatNumber,
  haversineDistanceM,
  m2ToSqFt,
  openPolygonRing,
} from '../utils/geodesy';

interface RooftopVisualPaneProps {
  building: BuildingFeature;
  address: string;
  apiKey: string;
  solarInsights: SolarBuildingInsights | null;
  selectedPanel: SolarPanelSpec;
  panelCount: number;
  maxPanels: number;
  grossAreaSqM: number;
  usableAreaSqM: number;
  usableRoofFactor: number;
}

type VisualMode = 'satellite' | 'cad-2d' | 'cad-3d';

interface MetricPoint {
  x: number;
  y: number;
}

function projectRingToMeters(
  ring: LngLatTuple[],
  centroidLat: number,
  centroidLng: number
): MetricPoint[] {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((centroidLat * Math.PI) / 180);
  return ring.map(([lng, lat]) => ({
    x: (lng - centroidLng) * mPerDegLng,
    y: (lat - centroidLat) * mPerDegLat, // North is +y
  }));
}

function pointInPolygon(x: number, y: number, poly: MetricPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function computeStaticMapZoom(
  ring: LngLatTuple[],
  centroidLat: number
): number {
  if (ring.length < 3) return 19;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const latSpan = Math.max(0.00012, maxLat - minLat);
  const lngSpan = Math.max(0.00012, maxLng - minLng);

  // Fit polygon within ~55% of a 640x480 static map
  const worldPx = 256;
  const cosLat = Math.cos((centroidLat * Math.PI) / 180);
  const zoomLng = Math.log2((360 * (640 * 0.56)) / (lngSpan * worldPx));
  const zoomLat = Math.log2(
    (360 * (480 * 0.56) * cosLat) / (latSpan * worldPx)
  );
  const raw = Math.floor(Math.min(zoomLng, zoomLat));
  return Math.max(17, Math.min(20, raw));
}

export function RooftopVisualPane({
  building,
  address,
  apiKey,
  solarInsights,
  selectedPanel,
  panelCount,
  maxPanels,
  grossAreaSqM,
  usableAreaSqM,
  usableRoofFactor,
}: RooftopVisualPaneProps) {
  const hasKey = apiKey.trim().length > 0;
  const [mode, setMode] = useState<VisualMode>(hasKey ? 'satellite' : 'cad-2d');
  const [satelliteFailed, setSatelliteFailed] = useState(false);

  useEffect(() => {
    setSatelliteFailed(false);
    setMode(apiKey.trim().length > 0 ? 'satellite' : 'cad-2d');
  }, [building.id, apiKey]);

  const openRing = useMemo(
    () => openPolygonRing(building.polygon),
    [building.polygon]
  );

  // Build Google Static Maps URL with polygon overlay
  const staticMapUrl = useMemo(() => {
    if (!hasKey || openRing.length < 3) return null;
    const zoom = computeStaticMapZoom(openRing, building.centroid.lat);
    const closedForStatic = [...openRing, openRing[0]];
    const pathCoords = closedForStatic
      .map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`)
      .join('|');

    const url = new URL('https://maps.googleapis.com/maps/api/staticmap');
    url.searchParams.set(
      'center',
      `${building.centroid.lat.toFixed(6)},${building.centroid.lng.toFixed(6)}`
    );
    url.searchParams.set('zoom', String(zoom));
    url.searchParams.set('size', '640x480');
    url.searchParams.set('scale', '2');
    url.searchParams.set('maptype', 'satellite');
    url.searchParams.set(
      'path',
      `color:0xF59E0BFF|weight:3|fillcolor:0xF59E0B30|${pathCoords}`
    );
    url.searchParams.set('key', apiKey.trim());
    return url.toString();
  }, [apiKey, building.centroid.lat, building.centroid.lng, hasKey, openRing]);

  // Metric CAD geometry + simulated PV module array layout
  const cadData = useMemo(() => {
    const pts = projectRingToMeters(
      openRing,
      building.centroid.lat,
      building.centroid.lng
    );
    if (pts.length < 3) {
      return null;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = Math.max(4, maxX - minX);
    const spanY = Math.max(4, maxY - minY);

    // Inset polygon toward centroid for 15% setback visualization
    const scaleFactor = Math.sqrt(usableRoofFactor);
    const insetPts = pts.map((p) => ({
      x: p.x * scaleFactor,
      y: p.y * scaleFactor,
    }));

    // Edge lengths in meters
    const edges = pts.map((p, idx) => {
      const next = pts[(idx + 1) % pts.length];
      const origA = openRing[idx];
      const origB = openRing[(idx + 1) % openRing.length];
      const lenM = haversineDistanceM(origA, origB);
      return {
        midX: (p.x + next.x) / 2,
        midY: (p.y + next.y) / 2,
        dx: next.x - p.x,
        dy: next.y - p.y,
        lenM,
      };
    });

    // Find longest edge angle to orient solar panel grid along roof architecture
    let longestLen = -1;
    let orientRad = 0;
    for (const e of edges) {
      if (e.lenM > longestLen) {
        longestLen = e.lenM;
        orientRad = Math.atan2(e.dy, e.dx);
      }
    }

    // Generate candidate PV module rectangles inside usable inset polygon
    const cosA = Math.cos(-orientRad);
    const sinA = Math.sin(-orientRad);
    const rotPts = insetPts.map((p) => ({
      x: p.x * cosA - p.y * sinA,
      y: p.x * sinA + p.y * cosA,
    }));
    let rMinX = Infinity;
    let rMaxX = -Infinity;
    let rMinY = Infinity;
    let rMaxY = -Infinity;
    for (const rp of rotPts) {
      if (rp.x < rMinX) rMinX = rp.x;
      if (rp.x > rMaxX) rMaxX = rp.x;
      if (rp.y < rMinY) rMinY = rp.y;
      if (rp.y > rMaxY) rMaxY = rp.y;
    }

    const stepX = selectedPanel.widthM + 0.04;
    const stepY = selectedPanel.lengthM * selectedPanel.spacingFactor;
    const halfW = selectedPanel.widthM / 2;
    const halfL = selectedPanel.lengthM / 2;

    const moduleQuads: MetricPoint[][] = [];
    const revCos = Math.cos(orientRad);
    const revSin = Math.sin(orientRad);
    const maxToRender = Math.min(panelCount, 800);

    for (
      let ry = rMinY + halfL;
      ry <= rMaxY - halfL && moduleQuads.length < maxToRender;
      ry += stepY
    ) {
      for (
        let rx = rMinX + halfW;
        rx <= rMaxX - halfW && moduleQuads.length < maxToRender;
        rx += stepX
      ) {
        const cornersRot = [
          { x: rx - halfW, y: ry - halfL },
          { x: rx + halfW, y: ry - halfL },
          { x: rx + halfW, y: ry + halfL },
          { x: rx - halfW, y: ry + halfL },
        ];
        const allInside = cornersRot.every((c) =>
          pointInPolygon(c.x, c.y, rotPts)
        );
        if (allInside) {
          moduleQuads.push(
            cornersRot.map((c) => ({
              x: c.x * revCos - c.y * revSin,
              y: c.x * revSin + c.y * revCos,
            }))
          );
        }
      }
    }

    return {
      pts,
      insetPts,
      edges,
      minX,
      maxX,
      minY,
      maxY,
      spanX,
      spanY,
      moduleQuads,
    };
  }, [
    building.centroid.lat,
    building.centroid.lng,
    openRing,
    panelCount,
    selectedPanel.lengthM,
    selectedPanel.spacingFactor,
    selectedPanel.widthM,
    usableRoofFactor,
  ]);

  const effectiveMode: VisualMode =
    mode === 'satellite' && (!staticMapUrl || satelliteFailed)
      ? 'cad-2d'
      : mode;

  const dominantSegment = solarInsights?.roofSegments?.[0];

  // SVG viewport transform helpers for 2D & 3D CAD views
  const svgW = 640;
  const svgH = 440;

  const renderCad2D = () => {
    if (!cadData) return null;
    const pad = 52;
    const scale = Math.min(
      (svgW - pad * 2) / cadData.spanX,
      (svgH - pad * 2) / cadData.spanY
    );
    const midX = (cadData.minX + cadData.maxX) / 2;
    const midY = (cadData.minY + cadData.maxY) / 2;

    const toSvg = (p: MetricPoint) => ({
      sx: svgW / 2 + (p.x - midX) * scale,
      sy: svgH / 2 - (p.y - midY) * scale,
    });

    const outerPoly = cadData.pts
      .map((p) => {
        const s = toSvg(p);
        return `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`;
      })
      .join(' ');

    const insetPoly = cadData.insetPts
      .map((p) => {
        const s = toSvg(p);
        return `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`;
      })
      .join(' ');

    // Dynamic metric scale bar (pick clean 5m, 10m, 20m, or 2m)
    const targetBarM =
      cadData.spanX > 45 ? 10 : cadData.spanX > 20 ? 5 : 2;
    const barPx = targetBarM * scale;

    return (
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-full block bg-[#0B0D10]"
        role="img"
        aria-label="2D Architectural Roof Blueprint"
      >
        <defs>
          <pattern
            id="cadGridMinor"
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="#14181F"
              strokeWidth="0.75"
            />
          </pattern>
          <pattern
            id="cadGridMajor"
            width="100"
            height="100"
            patternUnits="userSpaceOnUse"
          >
            <rect width="100" height="100" fill="url(#cadGridMinor)" />
            <path
              d="M 100 0 L 0 0 0 100"
              fill="none"
              stroke="#1E2229"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width={svgW} height={svgH} fill="url(#cadGridMajor)" />

        {/* Gross Roof Footprint Wireframe */}
        <polygon
          points={outerPoly}
          fill="#151920"
          fillOpacity="0.9"
          stroke="#F3F4F6"
          strokeWidth="1.8"
          strokeLinejoin="miter"
        />

        {/* Setback / Usable Zone */}
        <polygon
          points={insetPoly}
          fill="none"
          stroke="#3A414E"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Simulated PV Module Layout with staggered population animation */}
        {cadData.moduleQuads.map((quad, idx) => {
          const qStr = quad
            .map((p) => {
              const s = toSvg(p);
              return `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={`${selectedPanel.id}-${idx}`}
              points={qStr}
              fill="#1E180D"
              fillOpacity="0.92"
              stroke="#F59E0B"
              strokeWidth="0.95"
              className="anim-pv-pop"
              style={{
                animationDelay: `${Math.min(idx * 2.5, 280)}ms`,
              }}
            />
          );
        })}

        {/* Polygon Vertices */}
        {cadData.pts.map((p, idx) => {
          const s = toSvg(p);
          return (
            <rect
              key={idx}
              x={s.sx - 2.5}
              y={s.sy - 2.5}
              width="5"
              height="5"
              fill="#F59E0B"
              stroke="#0B0D10"
              strokeWidth="1"
            />
          );
        })}

        {/* Edge Dimension Labels (edges >= 3m) */}
        {cadData.edges.map((e, idx) => {
          if (e.lenM < 3) return null;
          const s = toSvg({ x: e.midX, y: e.midY });
          return (
            <g key={idx}>
              <rect
                x={s.sx - 18}
                y={s.sy - 8}
                width="36"
                height="15"
                fill="#0B0D10"
                fillOpacity="0.95"
                stroke="#26292E"
                strokeWidth="0.8"
              />
              <text
                x={s.sx}
                y={s.sy + 3}
                textAnchor="middle"
                fill="#F3F4F6"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {e.lenM.toFixed(1)}m
              </text>
            </g>
          );
        })}

        {/* North Arrow */}
        <g transform={`translate(${svgW - 40}, 36)`}>
          <rect
            x="-14"
            y="-14"
            width="28"
            height="28"
            fill="#0B0D10"
            stroke="#26292E"
            strokeWidth="1"
          />
          <polygon points="0,-9 4,5 0,2 -4,5" fill="#F59E0B" />
          <text
            x="0"
            y="-18"
            textAnchor="middle"
            fill="#7D8590"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
          >
            N
          </text>
        </g>

        {/* Scale Bar */}
        <g transform={`translate(24, ${svgH - 24})`}>
          <line
            x1="0"
            y1="0"
            x2={barPx}
            y2="0"
            stroke="#F3F4F6"
            strokeWidth="1.5"
          />
          <line
            x1="0"
            y1="-4"
            x2="0"
            y2="4"
            stroke="#F59E0B"
            strokeWidth="1.5"
          />
          <line
            x1={barPx}
            y1="-4"
            x2={barPx}
            y2="4"
            stroke="#F59E0B"
            strokeWidth="1.5"
          />
          <text
            x={barPx + 8}
            y="3"
            fill="#7D8590"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            {targetBarM} m
          </text>
        </g>

        {/* Legend Strip */}
        <g transform={`translate(${svgW - 220}, ${svgH - 24})`}>
          <rect
            x="0"
            y="-10"
            width="10"
            height="10"
            fill="#1E180D"
            stroke="#F59E0B"
            strokeWidth="1"
          />
          <text
            x="15"
            y="-2"
            fill="#7D8590"
            fontSize="9.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {cadData.moduleQuads.length} drawn · {panelCount}/{maxPanels} panels
          </text>
        </g>
      </svg>
    );
  };

  const renderCad3D = () => {
    if (!cadData) return null;
    const h = Math.max(4, Math.min(45, building.heightMeters));

    const iso = (x: number, y: number, z: number) => ({
      ix: (x - y) * 0.866,
      iy: (x + y) * 0.42 - z,
    });

    const roofIso = cadData.pts.map((p) => iso(p.x, p.y, h));
    const baseIso = cadData.pts.map((p) => iso(p.x, p.y, 0));
    const allIso = [...roofIso, ...baseIso];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of allIso) {
      if (pt.ix < minX) minX = pt.ix;
      if (pt.ix > maxX) maxX = pt.ix;
      if (pt.iy < minY) minY = pt.iy;
      if (pt.iy > maxY) maxY = pt.iy;
    }

    const pad = 48;
    const scale = Math.min(
      (svgW - pad * 2) / Math.max(4, maxX - minX),
      (svgH - pad * 2) / Math.max(4, maxY - minY)
    );
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    const toSvg = (pt: { ix: number; iy: number }) => ({
      sx: svgW / 2 + (pt.ix - midX) * scale,
      sy: svgH / 2 + (pt.iy - midY) * scale,
    });

    const roofSvg = roofIso.map(toSvg);
    const baseSvg = baseIso.map(toSvg);

    const roofPolyStr = roofSvg
      .map((s) => `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`)
      .join(' ');
    const basePolyStr = baseSvg
      .map((s) => `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`)
      .join(' ');

    return (
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-full block bg-[#0B0D10]"
        role="img"
        aria-label="3D Axonometric Building & Roof Massing Blueprint"
      >
        <rect width={svgW} height={svgH} fill="#0B0D10" />

        <polygon
          points={basePolyStr}
          fill="#111418"
          stroke="#26292E"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {roofSvg.map((rPt, idx) => {
          const nextIdx = (idx + 1) % roofSvg.length;
          const rNext = roofSvg[nextIdx];
          const bPt = baseSvg[idx];
          const bNext = baseSvg[nextIdx];
          const wallPts = `${bPt.sx.toFixed(1)},${bPt.sy.toFixed(1)} ${bNext.sx.toFixed(1)},${bNext.sy.toFixed(1)} ${rNext.sx.toFixed(1)},${rNext.sy.toFixed(1)} ${rPt.sx.toFixed(1)},${rPt.sy.toFixed(1)}`;
          return (
            <polygon
              key={idx}
              points={wallPts}
              fill="#1E2229"
              fillOpacity="0.72"
              stroke="#3A414E"
              strokeWidth="1"
            />
          );
        })}

        <polygon
          points={roofPolyStr}
          fill="#111418"
          fillOpacity="0.95"
          stroke="#F3F4F6"
          strokeWidth="1.8"
        />

        {cadData.moduleQuads.map((quad, idx) => {
          const qStr = quad
            .map((p) => {
              const s = toSvg(iso(p.x, p.y, h + 0.3));
              return `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={`${selectedPanel.id}-3d-${idx}`}
              points={qStr}
              fill="#1E180D"
              fillOpacity="0.95"
              stroke="#F59E0B"
              strokeWidth="0.95"
              className="anim-pv-pop"
              style={{
                animationDelay: `${Math.min(idx * 2.5, 280)}ms`,
              }}
            />
          );
        })}

        <text
          x="24"
          y={svgH - 22}
          fill="#7D8590"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          HEIGHT {h.toFixed(1)} m (~{building.floors} FLOORS)
        </text>
      </svg>
    );
  };

  return (
    <section className="flex flex-col h-full bg-[#0B0D10] min-h-0">
      {/* Pane Toolbar */}
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[#26292E] bg-[#111418]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-1.5 h-1.5 bg-[#F59E0B] inline-block" />
          <span className="cad-header text-[10px] text-[#F3F4F6]">
            ROOFTOP LAYOUT
          </span>
          <span className="text-[10px] font-mono-gis px-1.5 py-0.5 border border-[#26292E] bg-[#0B0D10] text-[#7D8590] tabular-nums">
            {effectiveMode === 'satellite'
              ? 'SATELLITE'
              : effectiveMode === 'cad-3d'
                ? '3D MASS'
                : '2D PLAN'}
          </span>
        </div>

        {/* Mode Switcher with sliding precision amber indicator */}
        <div className="relative grid grid-cols-3 border border-[#26292E] bg-[#0B0D10]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-[#F59E0B] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: `translateX(${
                effectiveMode === 'satellite'
                  ? 0
                  : effectiveMode === 'cad-2d'
                    ? 100
                    : 200
              }%)`,
            }}
          />
          <button
            type="button"
            disabled={!staticMapUrl || satelliteFailed}
            onClick={() => setMode('satellite')}
            className={`relative z-10 px-2.5 py-1 text-[11px] font-mono-gis flex items-center justify-center gap-1 cursor-pointer transition-colors duration-200 disabled:opacity-35 disabled:cursor-not-allowed ${
              effectiveMode === 'satellite'
                ? 'text-[#0B0D10] font-bold'
                : 'text-[#7D8590] hover:text-[#F3F4F6]'
            }`}
          >
            <Satellite className="w-3 h-3" />
            <span>Sat</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('cad-2d')}
            className={`relative z-10 px-2.5 py-1 text-[11px] font-mono-gis flex items-center justify-center gap-1 border-l border-[#26292E] cursor-pointer transition-colors duration-200 ${
              effectiveMode === 'cad-2d'
                ? 'text-[#0B0D10] font-bold'
                : 'text-[#7D8590] hover:text-[#F3F4F6]'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
            <span>2D CAD</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('cad-3d')}
            className={`relative z-10 px-2.5 py-1 text-[11px] font-mono-gis flex items-center justify-center gap-1 border-l border-[#26292E] cursor-pointer transition-colors duration-200 ${
              effectiveMode === 'cad-3d'
                ? 'text-[#0B0D10] font-bold'
                : 'text-[#7D8590] hover:text-[#F3F4F6]'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>3D Mass</span>
          </button>
        </div>
      </div>

      {/* Primary Visual Viewport */}
      <div className="relative flex-1 min-h-[280px] bg-[#0B0D10] overflow-hidden">
        <ViewfinderFrame size={14} />
        <span
          key={`cad-scan-${selectedPanel.id}`}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#F59E0B] to-transparent z-30 anim-cad-scan"
        />
        <div key={effectiveMode} className="w-full h-full anim-cad-reveal">
          {effectiveMode === 'satellite' && staticMapUrl ? (
            <div className="relative w-full h-full flex items-center justify-center bg-[#0B0D10]">
              <img
                src={staticMapUrl}
                alt={`Satellite rooftop snapshot at ${building.centroid.lat.toFixed(5)}, ${building.centroid.lng.toFixed(5)}`}
                onError={() => setSatelliteFailed(true)}
                className="w-full h-full object-cover"
              />
              <div className="absolute bottom-3 left-3 px-2 py-1 bg-[#0B0D10] border border-[#26292E] text-[10px] font-mono-gis text-[#F3F4F6] tabular-nums">
                {building.centroid.lat.toFixed(6)}, {building.centroid.lng.toFixed(6)}
              </div>
              <div className="absolute top-3 right-3 w-7 h-7 bg-[#0B0D10] border border-[#26292E] flex items-center justify-center text-[#F59E0B]">
                <Compass className="w-4 h-4" />
              </div>
            </div>
          ) : effectiveMode === 'cad-3d' ? (
            renderCad3D()
          ) : (
            renderCad2D()
          )}
        </div>
      </div>

      {/* Roof Geometry Telemetry Strip */}
      <div className="border-t border-[#26292E] bg-[#111418] p-3.5 space-y-2.5">
        <div className="text-[11px] font-mono-gis text-[#7D8590] leading-snug truncate" title={address}>
          {address}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#26292E] border border-[#26292E]">
          <div className="bg-[#0B0D10] px-2.5 py-2">
            <div className="cad-header text-[9px] text-[#7D8590]">
              GROSS AREA
            </div>
            <div className="text-sm font-semibold font-mono-gis text-[#F3F4F6] tabular-nums mt-0.5">
              {formatAreaM2(grossAreaSqM)}
            </div>
            <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
              {formatAreaSqFt(m2ToSqFt(grossAreaSqM))}
            </div>
          </div>

          <div className="bg-[#0B0D10] px-2.5 py-2">
            <div className="cad-header text-[9px] text-[#7D8590]">
              USABLE ({Math.round(usableRoofFactor * 100)}%)
            </div>
            <div className="text-sm font-semibold font-mono-gis text-[#F59E0B] tabular-nums mt-0.5">
              {formatAreaM2(usableAreaSqM)}
            </div>
            <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
              {Math.round((1 - usableRoofFactor) * 100)}% parapet setback
            </div>
          </div>

          <div className="bg-[#0B0D10] px-2.5 py-2">
            <div className="cad-header text-[9px] text-[#7D8590]">
              PERIMETER
            </div>
            <div className="text-sm font-semibold font-mono-gis text-[#F3F4F6] tabular-nums mt-0.5">
              {formatNumber(building.perimeterM, 1)} m
            </div>
            <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
              {formatNumber(building.heightMeters, 1)} m height (~{building.floors}F)
            </div>
          </div>

          <div className="bg-[#0B0D10] px-2.5 py-2">
            <div className="cad-header text-[9px] text-[#7D8590]">
              ORIENTATION
            </div>
            <div className="text-sm font-semibold font-mono-gis text-[#F3F4F6] tabular-nums mt-0.5">
              {dominantSegment
                ? `${dominantSegment.pitchDegrees.toFixed(1)}°`
                : '15° Tilt'}
            </div>
            <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
              {dominantSegment
                ? `${Math.round(dominantSegment.azimuthDegrees)}° ${azimuthToCardinal(dominantSegment.azimuthDegrees)}`
                : '180° South'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
