import React, { useEffect, useRef, useState } from 'react';
import { createQueryOutput, hitTest, queryViewport } from 'pre-suite/pretimeline';
import { Clock, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { ALIGNMENT_META, type GraphNode } from '../types/graph';
import { TIMELINE_LANES, type PreSuiteStore } from '../engine/dataStore';

interface TimelineViewProps {
  store: PreSuiteStore;
  onSelectNode: (node: GraphNode) => void;
  onOpenDossier: (node: GraphNode) => void;
}

const LANE_COLORS = ['#5cc8d7', '#e05a5a', '#e3b254']; // Hero, Villain, Neutral
const HEADER_H = 38;
const LEFT_LABEL_W = 148;

export const TimelineView: React.FC<TimelineViewProps> = ({
  store,
  onSelectNode,
  onOpenDossier,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 1000, height: 560 });
  const [range, setRange] = useState<[number, number]>([1935, 2026]);
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });
  const [stats, setStats] = useState({ visibleSpans: 0, drawnItems: 0, lod: -1, ms: 0 });

  const outRef = useRef(createQueryOutput(8192));
  const dragRef = useRef<{ active: boolean; startX: number; startT0: number; startT1: number }>({
    active: false,
    startX: 0,
    startT0: 1935,
    startT1: 2026,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render PreTimeline viewport whenever range or size changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = size.width;
    const h = size.height;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.scale(dpr, dpr);

    const chartW = Math.max(100, w - LEFT_LABEL_W - 16);
    const chartH = Math.max(120, h - HEADER_H - 12);
    const laneH = chartH / TIMELINE_LANES.length;

    const [t0, t1] = range;
    const span = Math.max(0.5, t1 - t0);
    const pxPerYear = chartW / span;

    // Hot Phase: PreTimeline 6-level LOD mipmap query
    const q0 = performance.now();
    const out = queryViewport(store.timeline, t0, t1, chartW, outRef.current);
    const qMs = performance.now() - q0;
    store.telemetry.lastTimelineQueryMs = qMs;
    setStats({
      visibleSpans: out.visibleSpans,
      drawnItems: out.count,
      lod: out.usedLodLevel,
      ms: qMs,
    });

    // Clear
    ctx.fillStyle = '#050409';
    ctx.fillRect(0, 0, w, h);

    // Draw lane backgrounds & labels
    for (let l = 0; l < TIMELINE_LANES.length; l++) {
      const y = HEADER_H + l * laneH;
      ctx.fillStyle = l % 2 === 0 ? 'rgba(18, 16, 28, 0.55)' : 'rgba(11, 10, 18, 0.55)';
      ctx.fillRect(LEFT_LABEL_W, y, chartW, laneH);
      ctx.strokeStyle = 'rgba(212, 168, 83, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      // Left lane label
      ctx.fillStyle = TIMELINE_LANES[l].color;
      ctx.fillRect(8, y + laneH * 0.5 - 5, 3, 10);
      ctx.fillStyle = '#f2ebdc';
      ctx.font = '500 11px "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(TIMELINE_LANES[l].shortName, 18, y + laneH * 0.5);
    }

    // Draw vertical year gridlines
    const step = span > 50 ? 10 : span > 20 ? 5 : span > 6 ? 2 : 1;
    const firstTick = Math.ceil(t0 / step) * step;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let yr = firstTick; yr <= t1; yr += step) {
      const x = LEFT_LABEL_W + (yr - t0) * pxPerYear;
      ctx.strokeStyle = 'rgba(212, 168, 83, 0.12)';
      ctx.beginPath();
      ctx.moveTo(x, HEADER_H);
      ctx.lineTo(x, HEADER_H + chartH);
      ctx.stroke();
      ctx.fillStyle = '#bfb49e';
      ctx.fillText(String(yr), x, HEADER_H * 0.5);
    }

    // Draw PreTimeline LOD bars / individual character debut spans
    ctx.save();
    ctx.beginPath();
    ctx.rect(LEFT_LABEL_W, HEADER_H, chartW, chartH);
    ctx.clip();

    const barH = Math.max(10, Math.min(24, laneH * 0.52));
    for (let i = 0; i < out.count; i++) {
      const lane = out.lanes[i];
      const s = out.starts[i];
      const e = out.ends[i];
      const cid = out.colorIds[i];
      const kind = out.kinds[i];
      const density = out.densities[i];
      const sid = out.spanIds[i];

      const x0 = LEFT_LABEL_W + (s - t0) * pxPerYear;
      const x1 = LEFT_LABEL_W + (e - t0) * pxPerYear;
      const bw = Math.max(2.5, x1 - x0);
      const y = HEADER_H + lane * laneH + (laneH - barH) * 0.5;

      const baseColor = LANE_COLORS[cid] || '#d4a853';
      ctx.fillStyle = baseColor;
      ctx.globalAlpha = kind === 1 ? Math.min(0.92, 0.35 + Math.log10(density + 1) * 0.32) : 0.88;
      ctx.fillRect(x0, y, bw, barH);

      if (kind === 1 && bw > 22) {
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#050409';
        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(density), x0 + bw * 0.5, y + barH * 0.5 + 0.5);
      } else if (kind === 0 && bw > 54 && sid < store.timelineSpanToNodeIdx.length) {
        const nd = store.characters[store.timelineSpanToNodeIdx[sid]];
        if (nd) {
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = '#050409';
          ctx.font = '600 9.5px "Space Grotesk", sans-serif';
          ctx.textAlign = 'left';
          const lbl = nd.name.length > 18 ? `${nd.name.slice(0, 16)}…` : nd.name;
          ctx.fillText(lbl, x0 + 4, y + barH * 0.5 + 0.5);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }, [size, range, store]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const chartW = Math.max(100, size.width - LEFT_LABEL_W - 16);
    const frac = Math.max(0, Math.min(1, (sx - LEFT_LABEL_W) / chartW));

    const [t0, t1] = range;
    const span = t1 - t0;
    const anchor = t0 + frac * span;
    const factor = e.deltaY < 0 ? 0.78 : 1.28;
    const nextSpan = Math.max(2, Math.min(92, span * factor));
    let n0 = anchor - frac * nextSpan;
    let n1 = n0 + nextSpan;
    if (n0 < 1935) {
      n0 = 1935;
      n1 = Math.min(2026, 1935 + nextSpan);
    }
    if (n1 > 2026) {
      n1 = 2026;
      n0 = Math.max(1935, 2026 - nextSpan);
    }
    setRange([n0, n1]);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, startX: e.clientX, startT0: range[0], startT1: range[1] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setHoverPos({ x: sx, y: sy });

    const chartW = Math.max(100, size.width - LEFT_LABEL_W - 16);
    const chartH = Math.max(120, size.height - HEADER_H - 12);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const span = dragRef.current.startT1 - dragRef.current.startT0;
      const dt = -(dx / chartW) * span;
      let n0 = dragRef.current.startT0 + dt;
      let n1 = dragRef.current.startT1 + dt;
      if (n0 < 1935) {
        n0 = 1935;
        n1 = 1935 + span;
      }
      if (n1 > 2026) {
        n1 = 2026;
        n0 = 2026 - span;
      }
      setRange([n0, n1]);
      return;
    }

    if (sx < LEFT_LABEL_W || sy < HEADER_H) {
      if (hoveredNode) setHoveredNode(null);
      return;
    }

    const t = range[0] + ((sx - LEFT_LABEL_W) / chartW) * (range[1] - range[0]);
    const lane = Math.floor(((sy - HEADER_H) / chartH) * TIMELINE_LANES.length);
    const spanId = hitTest(store.timeline, t, lane);
    if (spanId >= 0 && spanId < store.timelineSpanToNodeIdx.length) {
      const nd = store.characters[store.timelineSpanToNodeIdx[spanId]];
      setHoveredNode(nd || null);
    } else if (hoveredNode) {
      setHoveredNode(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const moved = Math.abs(e.clientX - dragRef.current.startX) > 4;
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!moved && hoveredNode) {
      onSelectNode(hoveredNode);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#050409] p-4">
      <div className="cn-plate cn-reticle flex flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d4a853]/20 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-[#d4a853]" aria-hidden="true" />
            <div>
              <h1 className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-[#f2ebdc]">
                Character Debut Timeline
              </h1>
              <div className="font-mono-tech text-[11px] text-[#bfb49e]">
                {Math.round(range[0])}–{Math.round(range[1])} · {stats.visibleSpans.toLocaleString()} character debuts
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {[
              { label: 'Golden (35–55)', r: [1935, 1956] as [number, number] },
              { label: 'Silver (56–69)', r: [1956, 1970] as [number, number] },
              { label: 'Bronze (70–85)', r: [1970, 1986] as [number, number] },
              { label: 'Modern (86–10)', r: [1986, 2011] as [number, number] },
              { label: 'New 52+ (11–26)', r: [2011, 2026] as [number, number] },
            ].map((era) => (
              <button
                key={era.label}
                type="button"
                onClick={() => setRange(era.r)}
                className="rounded-[2px] border border-[#d4a853]/25 bg-[#12101c] px-2 py-1 text-[#bfb49e] hover:border-[#edd08a]/60 hover:text-[#edd08a]"
              >
                {era.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const mid = (range[0] + range[1]) * 0.5;
                const half = Math.max(1, (range[1] - range[0]) * 0.32);
                setRange([Math.max(1935, mid - half), Math.min(2026, mid + half)]);
              }}
              className="rounded-[2px] border border-[#d4a853]/25 p-1 text-[#bfb49e] hover:text-[#edd08a]"
              title="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const mid = (range[0] + range[1]) * 0.5;
                const half = Math.min(45.5, (range[1] - range[0]) * 0.8);
                setRange([Math.max(1935, mid - half), Math.min(2026, mid + half)]);
              }}
              className="rounded-[2px] border border-[#d4a853]/25 p-1 text-[#bfb49e] hover:text-[#edd08a]"
              title="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRange([1935, 2026])}
              className="rounded-[2px] border border-[#d4a853]/25 p-1 text-[#bfb49e] hover:text-[#edd08a]"
              title="Reset timeline"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Interactive Canvas */}
        <div ref={containerRef} className="relative flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setHoveredNode(null)}
            className={`block h-full w-full ${hoveredNode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
          />

          {hoveredNode && (
            <div
              className="cn-plate cn-reticle pointer-events-none absolute z-30 max-w-[260px] px-3 py-2 text-xs"
              style={{
                left: Math.min(size.width - 275, Math.max(12, hoverPos.x + 14)),
                top: Math.min(size.height - 110, Math.max(12, hoverPos.y + 14)),
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display truncate font-semibold text-[#f2ebdc]">
                  {hoveredNode.name}
                </span>
                <span
                  className={`rounded-[2px] border px-1.5 py-0.5 text-[9px] uppercase ${
                    ALIGNMENT_META[hoveredNode.alignment]?.badgeClass || ''
                  }`}
                >
                  {ALIGNMENT_META[hoveredNode.alignment]?.label}
                </span>
              </div>
              <div className="font-mono-tech mt-1 text-[10px] text-[#bfb49e]">
                Debut: {hoveredNode.debutYear} · {hoveredNode.universe || 'Multiverse'} ·{' '}
                {hoveredNode.degree || 0} links
              </div>
              <div className="mt-1 text-[10px] text-[#d4a853]">Click to inspect on Map</div>
            </div>
          )}
        </div>

        {/* Footer Legend */}
        <div className="flex items-center justify-between border-t border-[#d4a853]/18 bg-[#0b0a12] px-4 py-1.5 text-[10px] text-[#847a68]">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-[#5cc8d7]" /> Hero
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-[#e05a5a]" /> Villain
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-[#e3b254]" /> Neutral
            </span>
          </div>
          <span>Scroll to zoom into individual debuts · Drag to pan · Click a bar to inspect</span>
        </div>
      </div>
    </div>
  );
};
