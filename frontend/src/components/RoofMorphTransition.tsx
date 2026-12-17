import { useEffect, useMemo, useState } from 'react';
import type { ScreenPoint } from './MapViewport';
import type { LngLatTuple } from '../types/gis';
import { openPolygonRing } from '../utils/geodesy';

interface RoofMorphTransitionProps {
  sourceScreenPoints: ScreenPoint[];
  roofPolygon: LngLatTuple[];
  centroidLat: number;
  centroidLng: number;
  onComplete: () => void;
}

function projectToLocalMeters(
  ring: LngLatTuple[],
  centroidLat: number,
  centroidLng: number
): Array<{ x: number; y: number }> {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((centroidLat * Math.PI) / 180);
  return ring.map(([lng, lat]) => ({
    x: (lng - centroidLng) * mPerDegLng,
    y: (lat - centroidLat) * mPerDegLat,
  }));
}

function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * Shared-element polygon morph that lifts the selected 3D building footprint
 * from its exact screen coordinates on the map and morphs it smoothly into
 * the centered 2D CAD rooftop layout position in the Solar Engineering Studio.
 */
export function RoofMorphTransition({
  sourceScreenPoints,
  roofPolygon,
  centroidLat,
  centroidLng,
  onComplete,
}: RoofMorphTransitionProps) {
  const [progress, setProgress] = useState(0);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  // Compute exact target screen coordinates matching the centered focal rooftop canvas
  const { startPts, targetPts } = useMemo(() => {
    const open = openPolygonRing(roofPolygon);
    const local = projectToLocalMeters(open, centroidLat, centroidLng);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of local) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = Math.max(4, maxX - minX);
    const spanY = Math.max(4, maxY - minY);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    // Target area: centered focal rooftop viewport on desktop (right 7/12 pane center)
    const isDesktop = vw >= 1024;
    const paneLeft = isDesktop ? vw * (5 / 12) : 0;
    const paneWidth = isDesktop ? vw * (7 / 12) : vw;
    const paneTop = 90;
    const paneHeight = isDesktop ? vh - 220 : Math.max(260, vh * 0.45);

    const scale = Math.min(
      (paneWidth - 110) / spanX,
      (paneHeight - 90) / spanY
    );
    const cx = paneLeft + paneWidth / 2;
    const cy = paneTop + paneHeight / 2;

    const computedTarget: ScreenPoint[] = local.map((p) => ({
      x: cx + (p.x - midX) * scale,
      y: cy - (p.y - midY) * scale,
    }));

    const validStart =
      sourceScreenPoints.length === computedTarget.length
        ? sourceScreenPoints
        : computedTarget.map((p) => ({
            x: vw * 0.48 + (p.x - cx) * 0.35,
            y: vh * 0.52 + (p.y - cy) * 0.35,
          }));

    return { startPts: validStart, targetPts: computedTarget };
  }, [centroidLat, centroidLng, roofPolygon, sourceScreenPoints, vh, vw]);

  useEffect(() => {
    const durationMs = 580;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const raw = Math.min(1, (now - startTime) / durationMs);
      setProgress(easeOutExpo(raw));
      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        onComplete();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [onComplete]);

  const pointsAttr = targetPts
    .map((tgt, idx) => {
      const src = startPts[idx] ?? tgt;
      const x = src.x + (tgt.x - src.x) * progress;
      const y = src.y + (tgt.y - src.y) * progress;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none"
      style={{
        backgroundColor: `rgba(11, 13, 16, ${Math.min(0.96, progress * 1.15).toFixed(3)})`,
      }}
      aria-hidden="true"
    >
      <svg
        width={vw}
        height={vh}
        viewBox={`0 0 ${vw} ${vh}`}
        className="w-full h-full block"
      >
        <polygon
          points={pointsAttr}
          fill="#F59E0B"
          fillOpacity={0.22 - progress * 0.14}
          stroke="#F59E0B"
          strokeWidth={2.4 - progress * 0.6}
          strokeLinejoin="miter"
        />
      </svg>
    </div>
  );
}
