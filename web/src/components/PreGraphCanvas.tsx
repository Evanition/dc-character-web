import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { prepareTransformTree, hitTestPoint, marqueeQuery, type PreparedHitScene } from 'pre-suite/prehit';
import { prepareLabels, createOutputBuffers, placeLabels, type PreparedLabels } from 'pre-suite/prelabel';
import { prepareDAG, createLayoutResult, layoutDAG } from 'pre-suite/predag';
import { preparePath, prepareScene, hitTestScene, getPointAtLength, type PreparedScene } from 'pre-suite/prepath';
import {
  Crosshair,
  GitFork,
  Layers,
  Maximize2,
  Minus,
  Network,
  Palette,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ALIGNMENT_META,
  CATEGORY_META,
  type ClusterSummary,
  type GraphEdge,
  type GraphNode,
  type NodeColorMode,
  type RelationCategory,
} from '../types/graph';
import type { PreSuiteStore } from '../engine/dataStore';

export type CanvasLayoutMode = 'constellation' | 'dag';

export interface PreGraphCanvasHandle {
  focusNode: (nodeId: string, zoomLevel?: number) => void;
  fitView: () => void;
  zoomBy: (factor: number) => void;
}

interface PreGraphCanvasProps {
  store: PreSuiteStore;
  visibleNodes: GraphNode[];
  visibleNodeIds: Set<string>;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onSelectNode: (node: GraphNode | null) => void;
  onHoverNode: (node: GraphNode | null) => void;
  onSelectEdge?: (edge: GraphEdge | null) => void;
  onSelectCluster?: (clusterId: string) => void;
  activeCategories: Set<RelationCategory>;
  colorMode: NodeColorMode;
  onColorModeChange: (mode: NodeColorMode) => void;
  layoutMode: CanvasLayoutMode;
  onLayoutModeChange: (mode: CanvasLayoutMode) => void;
  showAllFocusedLines: boolean;
  onToggleAllFocusedLines: () => void;
  shortestPathIds?: string[] | null;
  shortestPathEdges?: GraphEdge[] | null;
  largeLabels?: boolean;
  reducedMotion?: boolean;
  highContrast?: boolean;
  compact?: boolean;
}

interface CameraState {
  cx: number;
  cy: number;
  zoom: number;
  targetCx: number;
  targetCy: number;
  targetZoom: number;
}

interface FocusedArc {
  edge: GraphEdge;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  color: string;
  sourceColor: string;
  targetColor: string;
  isPath: boolean;
  isBridge: boolean;
  pathD: string;
}

function getNodeRadius(node: GraphNode, isSelected: boolean, isHovered: boolean): number {
  const deg = node.degree || 0;
  let r = 2.4 + Math.min(7.2, Math.sqrt(deg) * 0.62);
  if (isSelected) r += 3.2;
  else if (isHovered) r += 2.0;
  return r;
}

function getNodeFillColor(node: GraphNode, colorMode: NodeColorMode): string {
  if (colorMode === 'alignment') {
    return ALIGNMENT_META[node.alignment]?.color || '#969084';
  }
  return node.clusterColor || ALIGNMENT_META[node.alignment]?.color || '#d4a853';
}

export const PreGraphCanvas = React.forwardRef<PreGraphCanvasHandle, PreGraphCanvasProps>(
  (
    {
      store,
      visibleNodes,
      visibleNodeIds,
      selectedNodeId,
      hoveredNodeId,
      onSelectNode,
      onHoverNode,
      onSelectEdge,
      colorMode,
      onColorModeChange,
      layoutMode,
      onLayoutModeChange,
      showAllFocusedLines,
      onToggleAllFocusedLines,
      activeCategories,
      shortestPathIds,
      shortestPathEdges,
      largeLabels = false,
      reducedMotion = false,
      highContrast = false,
      compact = false,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [viewport, setViewport] = useState({ width: 1200, height: 800 });

    const cameraRef = useRef<CameraState>({
      cx: 0,
      cy: 0,
      zoom: 0.45,
      targetCx: 0,
      targetCy: 0,
      targetZoom: 0.45,
    });

    const dragRef = useRef<{
      active: boolean;
      mode: 'pan' | 'marquee';
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      camStartCx: number;
      camStartCy: number;
      moved: boolean;
    }>({
      active: false,
      mode: 'pan',
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      camStartCx: 0,
      camStartCy: 0,
      moved: false,
    });

    const pointerScreenRef = useRef<{ x: number; y: number; inside: boolean }>({
      x: 0,
      y: 0,
      inside: false,
    });

    const [marqueeBox, setMarqueeBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
    const [marqueeSelectedIds, setMarqueeSelectedIds] = useState<string[]>([]);
    const [hoveredEdge, setHoveredEdge] = useState<GraphEdge | null>(null);
    const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [dagInfo, setDagInfo] = useState<{ layers: number; nodes: number; ms: number } | null>(null);

    const shortestPathNodeSet = useMemo(() => new Set(shortestPathIds || []), [shortestPathIds]);
    const shortestPathEdgeSet = useMemo(
      () => new Set((shortestPathEdges || []).map((e) => e.id)),
      [shortestPathEdges]
    );

    // 1. Compute active node coordinates: either Constellation (2-hop e-means) or PreDAG Sugiyama Hierarchy
    const { renderNodes, posX, posY, nodeIdxById, bounds } = useMemo(() => {
      if (layoutMode === 'dag') {
        const t0 = performance.now();
        // Build a clean subgraph for PreDAG: if a node is selected, take its 1-hop + top 2-hop ego network;
        // otherwise take top 140 highest-degree visible nodes.
        const picked: GraphNode[] = [];
        const pickedSet = new Set<string>();
        const addNode = (nd: GraphNode) => {
          if (!pickedSet.has(nd.id)) {
            pickedSet.add(nd.id);
            picked.push(nd);
          }
        };

        if (selectedNodeId && store.nodeById.has(selectedNodeId)) {
          const root = store.nodeById.get(selectedNodeId)!;
          addNode(root);
          const nbs = store.neighborsById.get(root.id) || [];
          const cap1 = Math.min(nbs.length, showAllFocusedLines ? 80 : 32);
          for (let i = 0; i < cap1; i++) {
            if (activeCategories.has(nbs[i].edge.category)) {
              addNode(nbs[i].node);
            }
          }
          // Add top 2-hop bridges up to 96 nodes
          for (let i = 1; i < picked.length && picked.length < 96; i++) {
            const subNbs = store.neighborsById.get(picked[i].id) || [];
            for (let j = 0; j < Math.min(subNbs.length, 4) && picked.length < 96; j++) {
              if (activeCategories.has(subNbs[j].edge.category)) {
                addNode(subNbs[j].node);
              }
            }
          }
        } else {
          const sorted = [...visibleNodes]
            .sort((a, b) => (b.degree || 0) - (a.degree || 0))
            .slice(0, 120);
          for (let i = 0; i < sorted.length; i++) addNode(sorted[i]);
        }

        const idxMap = new Map<string, number>();
        for (let i = 0; i < picked.length; i++) idxMap.set(picked[i].id, i);

        const dagEdges: [number, number][] = [];
        const seenPair = new Set<string>();
        for (let i = 0; i < picked.length; i++) {
          const nbs = store.neighborsById.get(picked[i].id) || [];
          for (let j = 0; j < nbs.length; j++) {
            if (!activeCategories.has(nbs[j].edge.category)) continue;
            const tIdx = idxMap.get(nbs[j].node.id);
            if (tIdx === undefined || tIdx === i) continue;
            const key = i < tIdx ? `${i}:${tIdx}` : `${tIdx}:${i}`;
            if (seenPair.has(key)) continue;
            seenPair.add(key);
            // Direct edges from higher-degree (or selected root) downward
            if (picked[i].id === selectedNodeId) {
              dagEdges.push([i, tIdx]);
            } else if (picked[tIdx].id === selectedNodeId) {
              dagEdges.push([tIdx, i]);
            } else if ((picked[i].degree || 0) >= (picked[tIdx].degree || 0)) {
              dagEdges.push([i, tIdx]);
            } else {
              dagEdges.push([tIdx, i]);
            }
          }
        }

        const prepDag = prepareDAG(picked.length, dagEdges, { crossingPasses: 4 });
        const layoutOut = createLayoutResult(prepDag);
        const widths = new Float64Array(picked.length).fill(52);
        const heights = new Float64Array(picked.length).fill(28);
        layoutDAG(prepDag, widths, heights, {
          direction: 'TB',
          nodeGap: 36,
          layerGap: 92,
          align: 'barycenter',
        }, layoutOut);

        const ms = performance.now() - t0;
        store.telemetry.lastDagLayoutMs = ms;
        setDagInfo({ layers: prepDag.numLayers, nodes: picked.length, ms });

        const px = new Float32Array(picked.length);
        const py = new Float32Array(picked.length);
        const midX = (layoutOut.minX + layoutOut.maxX) * 0.5;
        const midY = (layoutOut.minY + layoutOut.maxY) * 0.5;
        for (let i = 0; i < picked.length; i++) {
          px[i] = layoutOut.x[i] - midX;
          py[i] = layoutOut.y[i] - midY;
        }
        return {
          renderNodes: picked,
          posX: px,
          posY: py,
          nodeIdxById: idxMap,
          bounds: {
            minX: layoutOut.minX - midX - 80,
            maxX: layoutOut.maxX - midX + 80,
            minY: layoutOut.minY - midY - 80,
            maxY: layoutOut.maxY - midY + 80,
          },
        };
      }

      setDagInfo(null);
      const count = visibleNodes.length;
      const px = new Float32Array(count);
      const py = new Float32Array(count);
      const idxMap = new Map<string, number>();
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < count; i++) {
        const nd = visibleNodes[i];
        const x = nd.x ?? 0;
        const y = nd.y ?? 0;
        px[i] = x;
        py[i] = y;
        idxMap.set(nd.id, i);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }

      if (!Number.isFinite(minX)) {
        minX = -500;
        maxX = 500;
        minY = -500;
        maxY = 500;
      }
      return {
        renderNodes: visibleNodes,
        posX: px,
        posY: py,
        nodeIdxById: idxMap,
        bounds: { minX: minX - 60, maxX: maxX + 60, minY: minY - 60, maxY: maxY + 60 },
      };
    }, [layoutMode, visibleNodes, selectedNodeId, store, activeCategories, showAllFocusedLines]);

    // 2. Cold Phase: PreHit Spatial Transform Tree for zero-alloc hover/click/marquee
    const hitScene: PreparedHitScene = useMemo(() => {
      const inputs = new Array(renderNodes.length);
      for (let i = 0; i < renderNodes.length; i++) {
        const nd = renderNodes[i];
        const r = Math.max(8, getNodeRadius(nd, false, false) * 2.1);
        inputs[i] = {
          x: posX[i] - r,
          y: posY[i] - r,
          width: r * 2,
          height: r * 2,
          id: i,
        };
      }
      return prepareTransformTree(inputs);
    }, [renderNodes, posX, posY]);

    // 3. Cold Phase: PreLabel 64x64 World-Tile Priority CSR for zero-overlap node labels
    const labelIndex: PreparedLabels = useMemo(() => {
      const charPx = largeLabels ? 7.6 : 6.4;
      const boxH = largeLabels ? 20 : 16;
      const items = new Array(renderNodes.length);
      for (let i = 0; i < renderNodes.length; i++) {
        const nd = renderNodes[i];
        const labelLen = Math.min(26, nd.name.length);
        const w = Math.max(46, labelLen * charPx + 14);
        const priority =
          (nd.id === selectedNodeId ? 100000 : 0) +
          (shortestPathNodeSet.has(nd.id) ? 50000 : 0) +
          (nd.degree || 0) * 10 +
          (nd.thumbnail ? 2 : 0);
        items[i] = {
          id: i,
          x: posX[i],
          y: posY[i],
          width: w,
          height: boxH,
          priority,
        };
      }
      return prepareLabels(items, null, {
        gridRes: 64,
        padding: largeLabels ? 5 : 4,
        markerGap: 6,
        maxPlaced: 128,
      });
    }, [renderNodes, posX, posY, selectedNodeId, shortestPathNodeSet, largeLabels]);

    // Separate PreLabel index for the 22 Constellation Cluster Titles so they NEVER overlap!
    const clusterLabelIndex: PreparedLabels = useMemo(() => {
      const items = store.clusters.map((cl, idx) => {
        const shortName = cl.name.length > 30 ? `${cl.name.slice(0, 28)}…` : cl.name;
        return {
          id: idx,
          x: cl.x,
          y: cl.y - cl.r * 0.52,
          width: Math.max(96, shortName.length * (largeLabels ? 7.2 : 6.4) + 18),
          height: largeLabels ? 20 : 17,
          priority: cl.count,
        };
      });
      return prepareLabels(items, null, {
        gridRes: 16,
        padding: 8,
        markerGap: 2,
        maxPlaced: 32,
      });
    }, [store.clusters, largeLabels]);

    const labelBuffersRef = useRef(createOutputBuffers(128));
    const clusterLabelBuffersRef = useRef(createOutputBuffers(32));

    // 4. Compute Focused Relationship Arcs + PrePath Scene for exact Bezier hover hit-testing
    const { focusedArcs, pathScene, preparedPaths, focusedNeighborSet } = useMemo(() => {
      const arcs: FocusedArc[] = [];
      const nbSet = new Set<string>();
      const activeId = hoveredNodeId || selectedNodeId;

      const pushEdge = (edge: GraphEdge, isPath: boolean, isBridge: boolean) => {
        const sid = typeof edge.source === 'string' ? edge.source : edge.source.id;
        const tid = typeof edge.target === 'string' ? edge.target : edge.target.id;
        const sIdx = nodeIdxById.get(sid);
        const tIdx = nodeIdxById.get(tid);
        if (sIdx === undefined || tIdx === undefined) return;
        const sNode = renderNodes[sIdx];
        const tNode = renderNodes[tIdx];

        const x0 = posX[sIdx];
        const y0 = posY[sIdx];
        const x1 = posX[tIdx];
        const y1 = posY[tIdx];
        const dx = x1 - x0;
        const dy = y1 - y0;
        const dist = Math.hypot(dx, dy) || 1;
        // Trim endpoints to node perimeter
        const r0 = getNodeRadius(sNode, sid === selectedNodeId, sid === hoveredNodeId) + 2;
        const r1 = getNodeRadius(tNode, tid === selectedNodeId, tid === hoveredNodeId) + 2;
        const ux = dx / dist;
        const uy = dy / dist;
        const sx = x0 + ux * r0;
        const sy = y0 + uy * r0;
        const tx = x1 - ux * r1;
        const ty = y1 - uy * r1;

        // Gentle deterministic arc curvature
        const curveSign = (sIdx + tIdx) % 2 === 0 ? 1 : -1;
        const bend = Math.min(72, dist * 0.16) * curveSign;
        const mx = (sx + tx) * 0.5 - uy * bend;
        const my = (sy + ty) * 0.5 + ux * bend;

        const catColor = CATEGORY_META[edge.category]?.color || '#d4a853';
        arcs.push({
          edge,
          sx,
          sy,
          cx: mx,
          cy: my,
          tx,
          ty,
          color: isPath ? '#edd08a' : catColor,
          sourceColor: getNodeFillColor(sNode, colorMode),
          targetColor: getNodeFillColor(tNode, colorMode),
          isPath,
          isBridge,
          pathD: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`,
        });
      };

      // Always include shortest path edges if active
      if (shortestPathEdges && shortestPathEdges.length > 0) {
        for (let i = 0; i < shortestPathEdges.length; i++) {
          pushEdge(shortestPathEdges[i], true, false);
        }
      }

      // In PreDAG mode, render all visible DAG edges
      if (layoutMode === 'dag') {
        const seen = new Set<string>(shortestPathEdgeSet);
        for (let i = 0; i < renderNodes.length; i++) {
          const nbs = store.neighborsById.get(renderNodes[i].id) || [];
          for (let j = 0; j < nbs.length; j++) {
            const e = nbs[j].edge;
            if (seen.has(e.id) || !activeCategories.has(e.category)) continue;
            if (!nodeIdxById.has(nbs[j].node.id)) continue;
            seen.add(e.id);
            pushEdge(e, false, false);
          }
        }
      } else if (activeId) {
        const nbs = store.neighborsById.get(activeId) || [];
        const budget = showAllFocusedLines ? 260 : 24;
        let added = 0;
        for (let i = 0; i < nbs.length && added < budget; i++) {
          const nb = nbs[i];
          if (!activeCategories.has(nb.edge.category)) continue;
          if (!nodeIdxById.has(nb.node.id)) continue;
          nbSet.add(nb.node.id);
          if (!shortestPathEdgeSet.has(nb.edge.id)) {
            pushEdge(nb.edge, false, false);
          }
          added++;
        }

        // If hovering a different node while another node is selected, also show selected node's top lines + bridges
        if (hoveredNodeId && selectedNodeId && hoveredNodeId !== selectedNodeId) {
          const selNbs = store.neighborsById.get(selectedNodeId) || [];
          let selAdded = 0;
          for (let i = 0; i < selNbs.length && selAdded < 16; i++) {
            const nb = selNbs[i];
            if (!activeCategories.has(nb.edge.category)) continue;
            if (!nodeIdxById.has(nb.node.id)) continue;
            const isBridge = nb.node.id === hoveredNodeId || nbSet.has(nb.node.id);
            nbSet.add(nb.node.id);
            if (!shortestPathEdgeSet.has(nb.edge.id)) {
              pushEdge(nb.edge, false, isBridge);
            }
            selAdded++;
          }
        }
      }

      // Compile PrePath scene for exact Bezier hover hit-testing (cap to 160 arcs for instant compile)
      const capPaths = Math.min(arcs.length, 160);
      const pPaths = new Array(capPaths);
      for (let i = 0; i < capPaths; i++) {
        pPaths[i] = preparePath(arcs[i].pathD);
      }
      const pScene: PreparedScene | null = capPaths > 0 ? prepareScene(pPaths) : null;

      return {
        focusedArcs: arcs,
        pathScene: pScene,
        preparedPaths: pPaths,
        focusedNeighborSet: nbSet,
      };
    }, [
      hoveredNodeId,
      selectedNodeId,
      nodeIdxById,
      renderNodes,
      posX,
      posY,
      colorMode,
      layoutMode,
      store,
      activeCategories,
      showAllFocusedLines,
      shortestPathEdges,
      shortestPathEdgeSet,
    ]);

    // Fit camera to bounds helper
    const fitCameraToBounds = (instant = false) => {
      const w = viewport.width || 1200;
      const h = viewport.height || 800;
      const bw = Math.max(200, bounds.maxX - bounds.minX);
      const bh = Math.max(200, bounds.maxY - bounds.minY);
      const pad = compact ? 0.84 : 0.88;
      const zoom = Math.min((w * pad) / bw, (h * pad) / bh);
      const cx = (bounds.minX + bounds.maxX) * 0.5;
      const cy = (bounds.minY + bounds.maxY) * 0.5;
      const cam = cameraRef.current;
      cam.targetCx = cx;
      cam.targetCy = cy;
      cam.targetZoom = Math.max(0.08, Math.min(4.5, zoom));
      if (instant || reducedMotion) {
        cam.cx = cam.targetCx;
        cam.cy = cam.targetCy;
        cam.zoom = cam.targetZoom;
      }
    };

    // Fit view on initial mount or layout switch
    const initializedRef = useRef(false);
    useEffect(() => {
      fitCameraToBounds(!initializedRef.current);
      initializedRef.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [layoutMode, bounds.minX, bounds.maxX, viewport.width > 0]);

    useImperativeHandle(ref, () => ({
      focusNode: (nodeId: string, zoomLevel?: number) => {
        const idx = nodeIdxById.get(nodeId);
        if (idx === undefined) return;
        const cam = cameraRef.current;
        cam.targetCx = posX[idx];
        cam.targetCy = posY[idx];
        cam.targetZoom = zoomLevel ?? Math.max(cam.zoom, layoutMode === 'dag' ? 1.15 : 1.55);
        if (reducedMotion) {
          cam.cx = cam.targetCx;
          cam.cy = cam.targetCy;
          cam.zoom = cam.targetZoom;
        }
      },
      fitView: () => fitCameraToBounds(false),
      zoomBy: (factor: number) => {
        const cam = cameraRef.current;
        cam.targetZoom = Math.max(0.06, Math.min(8, cam.targetZoom * factor));
        if (reducedMotion) cam.zoom = cam.targetZoom;
      },
    }));

    // Track container size with ResizeObserver
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && rect.width > 0 && rect.height > 0) {
          setViewport({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // Screen <-> World conversions
    const screenToWorld = (sx: number, sy: number) => {
      const cam = cameraRef.current;
      return {
        x: (sx - viewport.width * 0.5) / cam.zoom + cam.cx,
        y: (sy - viewport.height * 0.5) / cam.zoom + cam.cy,
      };
    };

    // Main 60fps Canvas Render Loop
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      let rafId = 0;
      const marqueeSet = new Set(marqueeSelectedIds);

      const render = (now: number) => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = viewport.width;
        const h = viewport.height;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }

        // Smooth camera interpolation
        const cam = cameraRef.current;
        const lerp = reducedMotion ? 1 : 0.16;
        cam.cx += (cam.targetCx - cam.cx) * lerp;
        cam.cy += (cam.targetCy - cam.cy) * lerp;
        cam.zoom += (cam.targetZoom - cam.zoom) * lerp;

        ctx.save();
        ctx.scale(dpr, dpr);

        // 1. Deep Codex Void Backdrop + subtle radial vignette
        ctx.fillStyle = '#050409';
        ctx.fillRect(0, 0, w, h);

        const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
        bgGrad.addColorStop(0, 'rgba(26, 20, 42, 0.34)');
        bgGrad.addColorStop(0.6, 'rgba(9, 8, 16, 0.12)');
        bgGrad.addColorStop(1, 'rgba(4, 3, 8, 0.72)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Subtle astrolabe celestial rings & Oculus Aeternus ambient easter egg
        if (!compact) {
          ctx.save();
          ctx.translate(w * 0.5, h * 0.5);
          ctx.strokeStyle = 'rgba(212, 168, 83, 0.045)';
          ctx.lineWidth = 1;
          const r1 = Math.min(w, h) * 0.36;
          const r2 = Math.min(w, h) * 0.48;
          ctx.beginPath();
          ctx.arc(0, 0, r1, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([4, 8]);
          ctx.beginPath();
          ctx.arc(0, 0, r2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Subtle Oculus Aeternus blink in upper-right void corner
          if (!reducedMotion) {
            const blinkCycle = (now % 9000) / 9000;
            const lidOpen = blinkCycle > 0.94 ? Math.abs(Math.sin(((blinkCycle - 0.94) / 0.06) * Math.PI)) : 1;
            const ox = w * 0.44;
            const oy = -h * 0.41;
            ctx.save();
            ctx.translate(ox, oy);
            ctx.globalAlpha = 0.16;
            ctx.strokeStyle = '#d4a853';
            ctx.beginPath();
            ctx.moveTo(-14, 0);
            ctx.quadraticCurveTo(0, -8 * lidOpen, 14, 0);
            ctx.quadraticCurveTo(0, 8 * lidOpen, -14, 0);
            ctx.stroke();
            if (lidOpen > 0.25) {
              ctx.fillStyle = '#edd08a';
              ctx.beginPath();
              ctx.arc(0, 0, 2.2 * lidOpen, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          ctx.restore();
        }

        const halfW = w * 0.5;
        const halfH = h * 0.5;
        const zoom = cam.zoom;
        const viewX0 = cam.cx - halfW / zoom;
        const viewX1 = cam.cx + halfW / zoom;
        const viewY0 = cam.cy - halfH / zoom;
        const viewY1 = cam.cy + halfH / zoom;

        // World transform
        ctx.save();
        ctx.translate(halfW, halfH);
        ctx.scale(zoom, zoom);
        ctx.translate(-cam.cx, -cam.cy);

        // 2. Constellation Cluster Nebulae (Map mode only)
        if (layoutMode === 'constellation' && store.clusters.length > 0) {
          for (let i = 0; i < store.clusters.length; i++) {
            const cl: ClusterSummary = store.clusters[i];
            if (
              cl.x + cl.r < viewX0 ||
              cl.x - cl.r > viewX1 ||
              cl.y + cl.r < viewY0 ||
              cl.y - cl.r > viewY1
            ) {
              continue;
            }
            const grad = ctx.createRadialGradient(cl.x, cl.y, cl.r * 0.08, cl.x, cl.y, cl.r);
            grad.addColorStop(0, `${cl.color}18`);
            grad.addColorStop(0.65, `${cl.color}08`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `${cl.color}28`;
            ctx.lineWidth = Math.max(0.7, 1.1 / zoom);
            ctx.setLineDash([6 / zoom, 6 / zoom]);
            ctx.beginPath();
            ctx.arc(cl.x, cl.y, cl.r * 0.92, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // 3. Focused Relationship Arcs (Gradient Curved Filaments + PrePath Chevrons)
        if (focusedArcs.length > 0) {
          for (let i = 0; i < focusedArcs.length; i++) {
            const arc = focusedArcs[i];
            const isEdgeHover = hoveredEdge?.id === arc.edge.id;
            const grad = ctx.createLinearGradient(arc.sx, arc.sy, arc.tx, arc.ty);
            if (arc.isPath || isEdgeHover) {
              grad.addColorStop(0, '#edd08a');
              grad.addColorStop(0.5, '#ffffff');
              grad.addColorStop(1, '#edd08a');
            } else {
              grad.addColorStop(0, arc.color);
              grad.addColorStop(0.5, arc.isBridge ? '#edd08a' : arc.color);
              grad.addColorStop(1, arc.targetColor);
            }

            ctx.strokeStyle = grad;
            ctx.globalAlpha = arc.isPath || isEdgeHover ? 0.95 : arc.isBridge ? 0.85 : 0.68;
            ctx.lineWidth = (arc.isPath || isEdgeHover ? 2.4 : arc.isBridge ? 1.8 : 1.25) / Math.sqrt(zoom);
            ctx.beginPath();
            ctx.moveTo(arc.sx, arc.sy);
            ctx.quadraticCurveTo(arc.cx, arc.cy, arc.tx, arc.ty);
            ctx.stroke();

            // Draw subtle directional chevron at midpoint using PrePath getPointAtLength
            if ((arc.isPath || isEdgeHover || zoom > 0.7) && i < preparedPaths.length) {
              const pp = preparedPaths[i];
              const pt = getPointAtLength(pp, pp.totalLength * 0.56);
              const size = (isEdgeHover || arc.isPath ? 5.2 : 3.8) / Math.sqrt(zoom);
              ctx.save();
              ctx.translate(pt.x, pt.y);
              ctx.rotate(pt.angle);
              ctx.fillStyle = arc.isPath || isEdgeHover ? '#edd08a' : arc.color;
              ctx.beginPath();
              ctx.moveTo(size, 0);
              ctx.lineTo(-size * 0.7, -size * 0.65);
              ctx.lineTo(-size * 0.7, size * 0.65);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }
          ctx.globalAlpha = 1;
        }

        // 4. Nodes (Culled to viewport, with alignment differentiation & focus dimming)
        const hasFocus = Boolean(selectedNodeId || hoveredNodeId || shortestPathNodeSet.size > 0);
        const invZoom = 1 / zoom;
        const margin = 24 * invZoom;

        for (let i = 0; i < renderNodes.length; i++) {
          const x = posX[i];
          const y = posY[i];
          if (x < viewX0 - margin || x > viewX1 + margin || y < viewY0 - margin || y > viewY1 + margin) {
            continue;
          }

          const nd = renderNodes[i];
          const isSel = nd.id === selectedNodeId;
          const isHov = nd.id === hoveredNodeId;
          const isPath = shortestPathNodeSet.has(nd.id);
          const isNb = focusedNeighborSet.has(nd.id);
          const isMarquee = marqueeSet.has(nd.id);

          const r = getNodeRadius(nd, isSel, isHov);
          const fill = getNodeFillColor(nd, colorMode);

          let alpha = 0.88;
          if (hasFocus && !isSel && !isHov && !isPath && !isNb && !isMarquee) {
            alpha = highContrast ? 0.28 : 0.16;
          }
          ctx.globalAlpha = alpha;

          // Glow halo for active/high-degree nodes
          if (isSel || isHov || isPath || isMarquee) {
            ctx.fillStyle = isSel || isPath ? 'rgba(237, 208, 138, 0.28)' : `${fill}44`;
            ctx.beginPath();
            ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
            ctx.fill();
          }

          // Node shape: Organization = diamond, Villain = orb with 4 reticle ticks, Hero/Neutral = orb
          ctx.fillStyle = fill;
          if (nd.nodeType === 'organization') {
            ctx.beginPath();
            ctx.moveTo(x, y - r * 1.25);
            ctx.lineTo(x + r * 1.25, y);
            ctx.lineTo(x, y + r * 1.25);
            ctx.lineTo(x - r * 1.25, y);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();

            if (nd.alignment === 'Bad' && (zoom > 0.45 || isSel || isHov || isNb)) {
              ctx.strokeStyle = '#f08b8b';
              ctx.lineWidth = Math.max(0.6, 0.9 / Math.sqrt(zoom));
              const t0 = r + 1.2;
              const t1 = r + 3.2;
              ctx.beginPath();
              ctx.moveTo(x - t1, y); ctx.lineTo(x - t0, y);
              ctx.moveTo(x + t0, y); ctx.lineTo(x + t1, y);
              ctx.moveTo(x, y - t1); ctx.lineTo(x, y - t0);
              ctx.moveTo(x, y + t0); ctx.lineTo(x, y + t1);
              ctx.stroke();
            }
          }

          if (isSel || isHov || isPath || isMarquee) {
            ctx.strokeStyle = isSel || isPath ? '#edd08a' : '#f2ebdc';
            ctx.lineWidth = Math.max(1.2, 2.0 / Math.sqrt(zoom));
            ctx.beginPath();
            ctx.arc(x, y, r + 1.8, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
        ctx.restore(); // End world transform

        // 5. Screen-Space Cluster Titles via PreLabel (100% zero-overlap!)
        if (layoutMode === 'constellation' && zoom < 1.15 && store.clusters.length > 0) {
          const clBufs = clusterLabelBuffersRef.current;
          const clPlaced = placeLabels(
            clusterLabelIndex,
            viewX0,
            viewY0,
            viewX1,
            viewY1,
            w,
            h,
            24,
            clBufs.outIds,
            clBufs.outScreenXY,
            8
          );
          if (clPlaced > 0) {
            ctx.save();
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.font = `600 ${largeLabels ? 11 : 10}px "Cinzel", Georgia, serif`;
            const boxH = largeLabels ? 20 : 17;
            for (let i = 0; i < clPlaced; i++) {
              const cl = store.clusters[clBufs.outIds[i]];
              if (!cl) continue;
              const lx = clBufs.outScreenXY[i * 2];
              const ly = clBufs.outScreenXY[i * 2 + 1];
              const rawTitle = cl.name.length > 30 ? `${cl.name.slice(0, 28)}…` : cl.name;
              const title = rawTitle.toUpperCase();
              const tw = ctx.measureText(title).width;
              const bw = tw + 14;
              ctx.fillStyle = 'rgba(5, 4, 9, 0.80)';
              ctx.fillRect(lx, ly, bw, boxH);
              ctx.strokeStyle = `${cl.color}66`;
              ctx.lineWidth = 1;
              ctx.strokeRect(lx, ly, bw, boxH);
              ctx.fillStyle = highContrast ? '#f2ebdc' : '#edd08a';
              ctx.fillText(title, lx + 7, ly + boxH * 0.5 + 0.5);
            }
            ctx.restore();
          }
        }

        // 6. Hot Phase: PreLabel Zero-Overlap Priority Labels (8x8 occupancy bitmasks!)
        const tLbl0 = performance.now();
        const maxLabels = compact ? 24 : layoutMode === 'dag' ? 64 : zoom > 1.2 ? 56 : zoom > 0.5 ? 36 : 20;
        const outBufs = labelBuffersRef.current;
        const placed = placeLabels(
          labelIndex,
          viewX0,
          viewY0,
          viewX1,
          viewY1,
          w,
          h,
          maxLabels,
          outBufs.outIds,
          outBufs.outScreenXY
        );
        store.telemetry.lastLabelPlaceMs = performance.now() - tLbl0;

        if (placed > 0) {
          ctx.save();
          const fontSize = largeLabels ? 12 : 10.5;
          ctx.font = `500 ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';

          for (let i = 0; i < placed; i++) {
            const nodeIdx = outBufs.outIds[i];
            const nd = renderNodes[nodeIdx];
            if (!nd) continue;
            // When focused, prioritize showing labels for selected/hovered/path/neighbor nodes
            const isSpecial =
              nd.id === selectedNodeId ||
              nd.id === hoveredNodeId ||
              shortestPathNodeSet.has(nd.id) ||
              focusedNeighborSet.has(nd.id);
            if (hasFocus && !isSpecial && zoom < 1.35) continue;

            const lx = outBufs.outScreenXY[i * 2];
            const ly = outBufs.outScreenXY[i * 2 + 1];
            const label = nd.name.length > 26 ? `${nd.name.slice(0, 24)}…` : nd.name;
            const tw = ctx.measureText(label).width;
            const boxW = tw + 12;
            const boxH = largeLabels ? 20 : 16;

            ctx.fillStyle = isSpecial ? 'rgba(18, 16, 28, 0.94)' : 'rgba(8, 7, 13, 0.84)';
            ctx.fillRect(lx, ly, boxW, boxH);
            ctx.strokeStyle =
              nd.id === selectedNodeId
                ? '#edd08a'
                : isSpecial
                ? 'rgba(212, 168, 83, 0.55)'
                : 'rgba(212, 168, 83, 0.22)';
            ctx.lineWidth = isSpecial ? 1.2 : 0.8;
            ctx.strokeRect(lx, ly, boxW, boxH);

            ctx.fillStyle = nd.id === selectedNodeId ? '#edd08a' : '#f2ebdc';
            ctx.fillText(label, lx + 6, ly + boxH * 0.5 + 0.5);
          }
          ctx.restore();
        }

        ctx.restore();
        rafId = requestAnimationFrame(render);
      };

      rafId = requestAnimationFrame(render);
      return () => cancelAnimationFrame(rafId);
    }, [
      viewport,
      renderNodes,
      posX,
      posY,
      layoutMode,
      store,
      focusedArcs,
      preparedPaths,
      selectedNodeId,
      hoveredNodeId,
      hoveredEdge,
      shortestPathNodeSet,
      focusedNeighborSet,
      marqueeSelectedIds,
      colorMode,
      labelIndex,
      clusterLabelIndex,
      largeLabels,
      reducedMotion,
      highContrast,
      compact,
    ]);

    // Pointer Events: Pan, Wheel Zoom, PreHit Point Pick, PreHit Shift+Drag Marquee, PrePath Arc Hover
    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      e.currentTarget.setPointerCapture(e.pointerId);

      const cam = cameraRef.current;
      dragRef.current = {
        active: true,
        mode: e.shiftKey ? 'marquee' : 'pan',
        startX: sx,
        startY: sy,
        curX: sx,
        curY: sy,
        camStartCx: cam.cx,
        camStartCy: cam.cy,
        moved: false,
      };
      if (e.shiftKey) {
        setMarqueeBox({ x0: sx, y0: sy, x1: sx, y1: sy });
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      pointerScreenRef.current = { x: sx, y: sy, inside: true };
      setTooltipPos({ x: sx, y: sy });

      const drag = dragRef.current;
      if (drag.active) {
        const dx = sx - drag.startX;
        const dy = sy - drag.startY;
        if (Math.hypot(dx, dy) > 4) drag.moved = true;
        drag.curX = sx;
        drag.curY = sy;

        if (drag.mode === 'pan') {
          const cam = cameraRef.current;
          cam.cx = drag.camStartCx - dx / cam.zoom;
          cam.cy = drag.camStartCy - dy / cam.zoom;
          cam.targetCx = cam.cx;
          cam.targetCy = cam.cy;
        } else {
          setMarqueeBox({
            x0: Math.min(drag.startX, sx),
            y0: Math.min(drag.startY, sy),
            x1: Math.max(drag.startX, sx),
            y1: Math.max(drag.startY, sy),
          });
        }
        return;
      }

      // Hot Phase: PreHit O(1) spatial point hit-test
      const world = screenToWorld(sx, sy);
      const tHit0 = performance.now();
      const hitIdx = hitTestPoint(hitScene, world.x, world.y);
      store.telemetry.lastHitTestMs = performance.now() - tHit0;

      if (hitIdx >= 0 && hitIdx < renderNodes.length) {
        const nd = renderNodes[hitIdx];
        if (nd.id !== hoveredNodeId) onHoverNode(nd);
        if (hoveredEdge) setHoveredEdge(null);
      } else {
        if (hoveredNodeId) onHoverNode(null);
        // Check PrePath scene for curved relationship arc hover
        if (pathScene) {
          const tol = Math.max(6, 10 / cameraRef.current.zoom);
          const hit = hitTestScene(pathScene, world.x, world.y, tol);
          if (hit && hit.pathIndex < focusedArcs.length) {
            const edge = focusedArcs[hit.pathIndex].edge;
            if (hoveredEdge?.id !== edge.id) setHoveredEdge(edge);
          } else if (hoveredEdge) {
            setHoveredEdge(null);
          }
        } else if (hoveredEdge) {
          setHoveredEdge(null);
        }
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      if (drag.mode === 'marquee') {
        const w0 = screenToWorld(Math.min(drag.startX, drag.curX), Math.min(drag.startY, drag.curY));
        const w1 = screenToWorld(Math.max(drag.startX, drag.curX), Math.max(drag.startY, drag.curY));
        const hits = marqueeQuery(hitScene, w0.x, w0.y, w1.x, w1.y) as Int32Array;
        const ids: string[] = [];
        for (let i = 0; i < hits.length; i++) {
          const nd = renderNodes[hits[i]];
          if (nd) ids.push(nd.id);
        }
        setMarqueeSelectedIds(ids);
        setMarqueeBox(null);
        return;
      }

      if (!drag.moved) {
        const rect = e.currentTarget.getBoundingClientRect();
        const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const hitIdx = hitTestPoint(hitScene, world.x, world.y);
        if (hitIdx >= 0 && hitIdx < renderNodes.length) {
          onSelectNode(renderNodes[hitIdx]);
        } else if (hoveredEdge && onSelectEdge) {
          onSelectEdge(hoveredEdge);
        } else {
          onSelectNode(null);
        }
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = cameraRef.current;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.max(0.06, Math.min(8, cam.targetZoom * factor));

      // Zoom toward cursor
      const wx = (sx - viewport.width * 0.5) / cam.zoom + cam.cx;
      const wy = (sy - viewport.height * 0.5) / cam.zoom + cam.cy;
      cam.targetZoom = nextZoom;
      cam.targetCx = wx - (sx - viewport.width * 0.5) / nextZoom;
      cam.targetCy = wy - (sy - viewport.height * 0.5) / nextZoom;
      if (reducedMotion) {
        cam.zoom = cam.targetZoom;
        cam.cx = cam.targetCx;
        cam.cy = cam.targetCy;
      }
    };

    const hoveredNode = hoveredNodeId ? store.nodeById.get(hoveredNodeId) || null : null;

    return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-hidden bg-[#050409] select-none"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            pointerScreenRef.current.inside = false;
            onHoverNode(null);
            setHoveredEdge(null);
          }}
          onWheel={handleWheel}
          className={`block h-full w-full ${
            hoveredNode || hoveredEdge ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
          }`}
          aria-label="Interactive DC Character Connection Map"
        />

        {/* Shift+Drag Selection Overlay */}
        {marqueeBox && (
          <div
            className="pointer-events-none absolute border border-[#edd08a] bg-[#d4a853]/15"
            style={{
              left: marqueeBox.x0,
              top: marqueeBox.y0,
              width: Math.max(2, marqueeBox.x1 - marqueeBox.x0),
              height: Math.max(2, marqueeBox.y1 - marqueeBox.y0),
            }}
          />
        )}

        {/* Group Selection Pill */}
        {marqueeSelectedIds.length > 0 && (
          <div className="cn-plate cn-reticle absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 px-3 py-1.5 text-xs">
            <span className="font-mono-tech text-[#edd08a]">
              {marqueeSelectedIds.length.toLocaleString()} characters selected
            </span>
            <button
              type="button"
              onClick={() => {
                const top = marqueeSelectedIds
                  .map((id) => store.nodeById.get(id))
                  .filter(Boolean)
                  .sort((a, b) => (b!.degree || 0) - (a!.degree || 0))[0];
                if (top) onSelectNode(top);
              }}
              className="rounded-[2px] border border-[#d4a853]/45 bg-[#d4a853]/15 px-2 py-0.5 text-[11px] text-[#edd08a] hover:bg-[#d4a853]/25"
            >
              View Most Connected
            </button>
            <button
              type="button"
              onClick={() => setMarqueeSelectedIds([])}
              className="text-[#bfb49e] hover:text-[#f2ebdc]"
              aria-label="Clear selection"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Cursor-Proximate Node or Edge Hover Tooltip */}
        {(hoveredNode || hoveredEdge) && (
          <div
            className="cn-plate cn-reticle pointer-events-none absolute z-30 max-w-[270px] px-3 py-2 shadow-2xl"
            style={{
              left: Math.min(viewport.width - 285, Math.max(12, tooltipPos.x + 16)),
              top: Math.min(viewport.height - 135, Math.max(12, tooltipPos.y + 16)),
            }}
          >
            {hoveredNode ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display truncate text-xs font-semibold text-[#f2ebdc]">
                    {hoveredNode.name}
                  </span>
                  <span
                    className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] uppercase ${
                      ALIGNMENT_META[hoveredNode.alignment]?.badgeClass || ''
                    }`}
                  >
                    {ALIGNMENT_META[hoveredNode.alignment]?.label}
                  </span>
                </div>
                {hoveredNode.realName && hoveredNode.realName !== hoveredNode.name && (
                  <div className="truncate text-[11px] text-[#bfb49e]">{hoveredNode.realName}</div>
                )}
                <div className="font-mono-tech flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#bfb49e]">
                  <span>{hoveredNode.universe || 'DC Multiverse'}</span>
                  {hoveredNode.debutYear && <span>· {hoveredNode.debutYear}</span>}
                  <span className="text-[#edd08a]">· {hoveredNode.degree || 0} connections</span>
                </div>
                {hoveredNode.clusterName && (
                  <div className="truncate text-[10px] text-[#d4a853]/90">
                    Group: {hoveredNode.clusterName}
                  </div>
                )}
              </div>
            ) : hoveredEdge ? (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#f2ebdc]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: CATEGORY_META[hoveredEdge.category]?.color || '#d4a853' }}
                  />
                  <span>{hoveredEdge.label || CATEGORY_META[hoveredEdge.category]?.label}</span>
                </div>
                <div className="font-mono-tech text-[10px] text-[#bfb49e]">
                  {store.nodeById.get(
                    typeof hoveredEdge.source === 'string' ? hoveredEdge.source : hoveredEdge.source.id
                  )?.name || ''}{' '}
                  →{' '}
                  {store.nodeById.get(
                    typeof hoveredEdge.target === 'string' ? hoveredEdge.target : hoveredEdge.target.id
                  )?.name || ''}
                </div>
                {hoveredEdge.evidence && (
                  <div className="line-clamp-2 text-[10px] italic text-[#847a68]">
                    {hoveredEdge.evidence}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* Top-left Tree View badge */}
        {layoutMode === 'dag' && dagInfo && (
          <div className="cn-plate absolute top-3 left-3 z-20 flex items-center gap-2 px-2.5 py-1.5 text-xs">
            <GitFork className="h-3.5 w-3.5 text-[#edd08a]" aria-hidden="true" />
            <span className="font-display text-[#f2ebdc]">Tree View</span>
            <span className="font-mono-tech text-[11px] text-[#bfb49e]">
              {dagInfo.nodes} characters
            </span>
          </div>
        )}

        {/* Bottom-left simple map hint */}
        {!compact && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden items-center gap-2 rounded-[2px] border border-[#d4a853]/18 bg-[#0b0a12]/88 px-2.5 py-1 text-[11px] text-[#bfb49e] sm:flex">
            <Sparkles className="h-3 w-3 text-[#d4a853]" aria-hidden="true" />
            <span>
              <strong className="text-[#f2ebdc]">{renderNodes.length.toLocaleString()}</strong> shown · Drag to move · Scroll to zoom · Click a dot to inspect
            </span>
          </div>
        )}

        {/* Bottom-right Map Controls */}
        <div className="absolute right-3 bottom-3 z-20 flex flex-col items-end gap-1.5">
          {selectedNodeId && (
            <button
              type="button"
              onClick={onToggleAllFocusedLines}
              aria-pressed={showAllFocusedLines}
              className={`cn-plate flex items-center gap-1.5 px-2.5 py-1.5 text-xs transition ${
                showAllFocusedLines
                  ? 'border-[#edd08a]/60 text-[#edd08a]'
                  : 'text-[#bfb49e] hover:text-[#f2ebdc]'
              }`}
              title="Switch between Top 24 connections and All connections"
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAllFocusedLines ? 'All Connections' : 'Top Connections'}</span>
            </button>
          )}

          <div className="cn-plate flex items-center divide-x divide-[#d4a853]/20">
            <button
              type="button"
              onClick={() => onLayoutModeChange(layoutMode === 'constellation' ? 'dag' : 'constellation')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs transition ${
                layoutMode === 'dag' ? 'bg-[#d4a853]/16 text-[#edd08a]' : 'text-[#bfb49e] hover:text-[#f2ebdc]'
              }`}
              title="Switch between Map View and Tree View (H)"
            >
              {layoutMode === 'dag' ? <Layers className="h-3.5 w-3.5" /> : <GitFork className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{layoutMode === 'dag' ? 'Map View' : 'Tree View'}</span>
            </button>

            <button
              type="button"
              onClick={() => onColorModeChange(colorMode === 'cluster' ? 'alignment' : 'cluster')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#bfb49e] transition hover:text-[#f2ebdc]"
              title="Switch dot colors between Story Groups and Hero/Villain Alignment (C)"
            >
              <Palette className="h-3.5 w-3.5 text-[#d4a853]" aria-hidden="true" />
              <span className="hidden sm:inline">{colorMode === 'cluster' ? 'Groups' : 'Alignment'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const cam = cameraRef.current;
                cam.targetZoom = Math.min(8, cam.targetZoom * 1.35);
              }}
              className="p-2 text-[#bfb49e] hover:text-[#edd08a]"
              aria-label="Zoom in"
              title="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const cam = cameraRef.current;
                cam.targetZoom = Math.max(0.06, cam.targetZoom / 1.35);
              }}
              className="p-2 text-[#bfb49e] hover:text-[#edd08a]"
              aria-label="Zoom out"
              title="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitCameraToBounds(false)}
              className="p-2 text-[#bfb49e] hover:text-[#edd08a]"
              aria-label="Reset map view"
              title="Reset map view (R)"
            >
              {selectedNodeId ? <Crosshair className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    );
  }
);

PreGraphCanvas.displayName = 'PreGraphCanvas';
