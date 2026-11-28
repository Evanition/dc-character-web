import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { prepareTransformTree, hitTestPoint, marqueeQuery, type PreparedHitScene } from 'pre-suite/prehit';
import { prepareLabels, createOutputBuffers, placeLabels, type PreparedLabels } from 'pre-suite/prelabel';
import { prepareDAG, createLayoutResult, layoutDAG } from 'pre-suite/predag';
import {
  prepareBatch2D,
  renderBatch2D,
  createDirtyLoop,
  type PreparedBatch2D,
  type DirtyLoop,
} from 'pre-suite/prebatch2d';
import {
  createArcBuffer,
  setArc,
  setArcCount,
  evalArc,
  hitTestArcs,
  type ArcBuffer,
  type ArcEvalResult,
  type ArcHitTestResult,
} from 'pre-suite/prearc';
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
import { isBitSet, type PreSuiteStore } from '../engine/dataStore';

export type CanvasLayoutMode = 'constellation' | 'dag';

export interface PreGraphCanvasHandle {
  focusNode: (nodeId: string, zoomLevel?: number) => void;
  fitView: () => void;
  zoomBy: (factor: number) => void;
}

interface PreGraphCanvasProps {
  store: PreSuiteStore;
  /** Optional custom node subset (e.g. ego network in CharacterDossier). Defaults to store.characters. */
  visibleNodes?: GraphNode[];
  /** Kept for backwards compatibility with embedded views. */
  visibleNodeIds?: Set<string>;
  /** Active PreFacet Uint32Array bitmask (null when unfiltered) for zero-rebuild mask-aware queries. */
  facetMask?: Uint32Array | null;
  /** Optional precomputed visible node count for the footer badge. */
  visibleCount?: number;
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
}

interface LayoutGeometry {
  renderNodes: GraphNode[];
  posX: Float32Array;
  posY: Float32Array;
  baseRadii: Float32Array;
  nodeIdxById: Map<string, number>;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  hitScene: PreparedHitScene;
  villainIndices: Int32Array;
  orgIndices: Int32Array;
  nonOrgMask: Uint32Array | null;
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

function buildBatch2D(
  nodes: GraphNode[],
  posX: Float32Array,
  posY: Float32Array,
  baseRadii: Float32Array,
  colorMode: NodeColorMode
): PreparedBatch2D {
  const count = nodes.length;
  const palette: string[] = [];
  const paletteMap = new Map<string, number>();
  const colorIds = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const color = getNodeFillColor(nodes[i], colorMode);
    let cid = paletteMap.get(color);
    if (cid === undefined) {
      cid = palette.length;
      paletteMap.set(color, cid);
      palette.push(color);
    }
    colorIds[i] = cid;
  }

  return prepareBatch2D(posX, posY, baseRadii, colorIds, palette);
}

function buildLabelIndex(
  nodes: GraphNode[],
  posX: Float32Array,
  posY: Float32Array,
  largeLabels: boolean
): PreparedLabels {
  const charPx = largeLabels ? 7.6 : 6.4;
  const boxH = largeLabels ? 20 : 16;
  const items = new Array(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    const labelLen = Math.min(26, nd.name.length);
    const w = Math.max(46, labelLen * charPx + 14);
    const priority = (nd.degree || 0) * 10 + (nd.thumbnail ? 2 : 0);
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
}

function buildHitScene(nodes: GraphNode[], posX: Float32Array, posY: Float32Array, baseRadii: Float32Array): PreparedHitScene {
  const inputs = new Array(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const r = Math.max(8, baseRadii[i] * 2.1);
    inputs[i] = {
      x: posX[i] - r,
      y: posY[i] - r,
      width: r * 2,
      height: r * 2,
      id: i,
    };
  }
  return prepareTransformTree(inputs);
}

function classifySpecialNodes(nodes: GraphNode[]): {
  villainIndices: Int32Array;
  orgIndices: Int32Array;
  nonOrgMask: Uint32Array | null;
} {
  const villains: number[] = [];
  const orgs: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (nd.nodeType === 'organization') {
      orgs.push(i);
    } else if (nd.alignment === 'Bad') {
      villains.push(i);
    }
  }

  let nonOrgMask: Uint32Array | null = null;
  if (orgs.length > 0) {
    const words = (nodes.length + 31) >>> 5;
    nonOrgMask = new Uint32Array(words);
    nonOrgMask.fill(0xffffffff);
    const rem = nodes.length & 31;
    if (rem !== 0) {
      nonOrgMask[words - 1] = (1 << rem) - 1;
    }
    for (let i = 0; i < orgs.length; i++) {
      const idx = orgs[i];
      nonOrgMask[idx >>> 5] &= ~(1 << (idx & 31));
    }
  }

  return {
    villainIndices: Int32Array.from(villains),
    orgIndices: Int32Array.from(orgs),
    nonOrgMask,
  };
}

function countMaskBits(mask: Uint32Array, count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (isBitSet(mask, i)) total++;
  }
  return total;
}

export const PreGraphCanvas = React.forwardRef<PreGraphCanvasHandle, PreGraphCanvasProps>(
  (
    {
      store,
      visibleNodes,
      facetMask = null,
      visibleCount,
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
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const tooltipPosRef = useRef({ x: 0, y: 0 });
    const [viewport, setViewport] = useState({ width: 1200, height: 800 });
    const viewportRef = useRef(viewport);
    viewportRef.current = viewport;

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

    const dirtyLoopRef = useRef<DirtyLoop | null>(null);
    const markDirty = useCallback(() => {
      dirtyLoopRef.current?.markDirty();
    }, []);

    const [marqueeBox, setMarqueeBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
    const [marqueeSelectedIds, setMarqueeSelectedIds] = useState<string[]>([]);
    const [hoveredEdge, setHoveredEdge] = useState<GraphEdge | null>(null);
    const [dagInfo, setDagInfo] = useState<{ layers: number; nodes: number; ms: number } | null>(null);

    const shortestPathNodeSet = useMemo(() => new Set(shortestPathIds || []), [shortestPathIds]);
    const shortestPathEdgeSet = useMemo(
      () => new Set((shortestPathEdges || []).map((e) => e.id)),
      [shortestPathEdges]
    );
    const marqueeSet = useMemo(() => new Set(marqueeSelectedIds), [marqueeSelectedIds]);

    // Source nodes: full store.characters in main map (referentially stable!) or custom egoNodes in CharacterDossier
    const sourceNodes = visibleNodes ?? store.characters;

    // 1. PERSISTENT Cold Phase for Constellation: computed ONCE on graph load!
    //    Never rebuilt on facet filter changes, node clicks, hovers, or path queries.
    const constellationGeo: LayoutGeometry = useMemo(() => {
      const count = sourceNodes.length;
      const px = new Float32Array(count);
      const py = new Float32Array(count);
      const radii = new Float32Array(count);
      const idxMap = new Map<string, number>();
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < count; i++) {
        const nd = sourceNodes[i];
        const x = nd.x ?? 0;
        const y = nd.y ?? 0;
        px[i] = x;
        py[i] = y;
        radii[i] = getNodeRadius(nd, false, false);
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

      const hitScene = buildHitScene(sourceNodes, px, py, radii);
      const { villainIndices, orgIndices, nonOrgMask } = classifySpecialNodes(sourceNodes);

      return {
        renderNodes: sourceNodes,
        posX: px,
        posY: py,
        baseRadii: radii,
        nodeIdxById: idxMap,
        bounds: { minX: minX - 60, maxX: maxX + 60, minY: minY - 60, maxY: maxY + 60 },
        hitScene,
        villainIndices,
        orgIndices,
        nonOrgMask,
      };
    }, [sourceNodes]);

    // Persistent PreBatch2D color-bucketed index for Constellation (rebuilds only on graph load or colorMode toggle)
    const constellationBatch2D: PreparedBatch2D = useMemo(
      () =>
        buildBatch2D(
          constellationGeo.renderNodes,
          constellationGeo.posX,
          constellationGeo.posY,
          constellationGeo.baseRadii,
          colorMode
        ),
      [constellationGeo, colorMode]
    );

    // Persistent PreLabel index for Constellation (built ONCE on graph load; never rebuilt on click/filter!)
    const constellationLabelIndex: PreparedLabels = useMemo(
      () =>
        buildLabelIndex(
          constellationGeo.renderNodes,
          constellationGeo.posX,
          constellationGeo.posY,
          largeLabels
        ),
      [constellationGeo, largeLabels]
    );

    // 2. Dynamic PreDAG Subgraph Layout (only computed when layoutMode === 'dag', <= 120 nodes)
    const dagBundle = useMemo(() => {
      if (layoutMode !== 'dag') return null;

      const t0 = performance.now();
      const picked: GraphNode[] = [];
      const pickedSet = new Set<string>();
      const addNode = (nd: GraphNode) => {
        if (!pickedSet.has(nd.id)) {
          pickedSet.add(nd.id);
          picked.push(nd);
        }
      };

      const isAllowedInDag = (nd: GraphNode) => {
        if (!facetMask) return true;
        const cIdx = store.charIndexById.get(nd.id);
        return cIdx === undefined ? true : isBitSet(facetMask, cIdx);
      };

      if (selectedNodeId && store.nodeById.has(selectedNodeId)) {
        const root = store.nodeById.get(selectedNodeId)!;
        addNode(root);
        const nbs = store.neighborsById.get(root.id) || [];
        const cap1 = Math.min(nbs.length, showAllFocusedLines ? 80 : 32);
        for (let i = 0; i < cap1; i++) {
          if (activeCategories.has(nbs[i].edge.category) && isAllowedInDag(nbs[i].node)) {
            addNode(nbs[i].node);
          }
        }
        // Add top 2-hop bridges up to 96 nodes
        for (let i = 1; i < picked.length && picked.length < 96; i++) {
          const subNbs = store.neighborsById.get(picked[i].id) || [];
          for (let j = 0; j < Math.min(subNbs.length, 4) && picked.length < 96; j++) {
            if (activeCategories.has(subNbs[j].edge.category) && isAllowedInDag(subNbs[j].node)) {
              addNode(subNbs[j].node);
            }
          }
        }
      } else {
        const candidates: GraphNode[] = [];
        for (let i = 0; i < sourceNodes.length; i++) {
          if (!facetMask || isBitSet(facetMask, i)) {
            candidates.push(sourceNodes[i]);
          }
        }
        candidates.sort((a, b) => (b.degree || 0) - (a.degree || 0));
        const limit = Math.min(120, candidates.length);
        for (let i = 0; i < limit; i++) addNode(candidates[i]);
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
      layoutDAG(
        prepDag,
        widths,
        heights,
        {
          direction: 'TB',
          nodeGap: 36,
          layerGap: 92,
          align: 'barycenter',
        },
        layoutOut
      );

      const ms = performance.now() - t0;
      store.telemetry.lastDagLayoutMs = ms;

      const px = new Float32Array(picked.length);
      const py = new Float32Array(picked.length);
      const radii = new Float32Array(picked.length);
      const midX = (layoutOut.minX + layoutOut.maxX) * 0.5;
      const midY = (layoutOut.minY + layoutOut.maxY) * 0.5;
      for (let i = 0; i < picked.length; i++) {
        px[i] = layoutOut.x[i] - midX;
        py[i] = layoutOut.y[i] - midY;
        radii[i] = getNodeRadius(picked[i], false, false);
      }

      const hitScene = buildHitScene(picked, px, py, radii);
      const { villainIndices, orgIndices, nonOrgMask } = classifySpecialNodes(picked);
      const geo: LayoutGeometry = {
        renderNodes: picked,
        posX: px,
        posY: py,
        baseRadii: radii,
        nodeIdxById: idxMap,
        bounds: {
          minX: layoutOut.minX - midX - 80,
          maxX: layoutOut.maxX - midX + 80,
          minY: layoutOut.minY - midY - 80,
          maxY: layoutOut.maxY - midY + 80,
        },
        hitScene,
        villainIndices,
        orgIndices,
        nonOrgMask,
      };

      return {
        geo,
        batch2D: buildBatch2D(picked, px, py, radii, colorMode),
        labelIndex: buildLabelIndex(picked, px, py, largeLabels),
        info: { layers: prepDag.numLayers, nodes: picked.length, ms },
      };
    }, [
      layoutMode,
      sourceNodes,
      facetMask,
      selectedNodeId,
      store,
      activeCategories,
      showAllFocusedLines,
      colorMode,
      largeLabels,
    ]);

    useEffect(() => {
      setDagInfo(dagBundle ? dagBundle.info : null);
    }, [dagBundle]);

    const activeGeo = dagBundle ? dagBundle.geo : constellationGeo;
    const activeBatch2D = dagBundle ? dagBundle.batch2D : constellationBatch2D;
    const activeLabelIndex = dagBundle ? dagBundle.labelIndex : constellationLabelIndex;
    const activeMask = layoutMode === 'dag' ? null : facetMask;

    const { renderNodes, posX, posY, nodeIdxById, bounds, hitScene } = activeGeo;

    // Effective mask for circular PreBatch2D (excludes org diamonds if any exist in the node array)
    const effectiveBatchMask = useMemo(() => {
      const nonOrg = activeGeo.nonOrgMask;
      if (!nonOrg) return activeMask;
      if (!activeMask) return nonOrg;
      const len = Math.min(activeMask.length, nonOrg.length);
      const out = new Uint32Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = activeMask[i] & nonOrg[i];
      }
      return out;
    }, [activeGeo.nonOrgMask, activeMask]);

    // Separate PreLabel index for Story Group titles with generous padding so overview stays calm
    const clusterLabelIndex: PreparedLabels = useMemo(() => {
      const items = store.clusters.map((cl, idx) => {
        const shortName = cl.name.split('(')[0].trim();
        const clipped = shortName.length > 24 ? `${shortName.slice(0, 22)}…` : shortName;
        return {
          id: idx,
          x: cl.x,
          y: cl.y,
          width: Math.max(90, clipped.length * (largeLabels ? 7.4 : 6.6) + 16),
          height: largeLabels ? 22 : 18,
          priority: cl.count,
        };
      });
      return prepareLabels(items, null, {
        gridRes: 16,
        padding: 24,
        markerGap: 0,
        maxPlaced: 12,
      });
    }, [store.clusters, largeLabels]);

    const labelBuffersRef = useRef(createOutputBuffers(128));
    const clusterLabelBuffersRef = useRef(createOutputBuffers(32));

    // Pre-allocated PreArc buffer & zero-alloc query scratch objects
    const arcBufferRef = useRef<ArcBuffer>(createArcBuffer(320));
    const arcEvalOutRef = useRef<ArcEvalResult>({ x: 0, y: 0, tx: 0, ty: 0, angle: 0 });
    const arcHitOutRef = useRef<ArcHitTestResult>({
      index: -1,
      t: 0,
      x: 0,
      y: 0,
      distSq: Infinity,
      dist: Infinity,
      checked: 0,
    });

    // 3. Compute Focused Relationship Arcs using PreArc (analytic quadratic Beziers, zero SVG strings!)
    const { focusedArcs, arcBuffer, focusedNeighborSet } = useMemo(() => {
      const arcs: FocusedArc[] = [];
      const nbSet = new Set<string>();
      const activeId = hoveredNodeId || selectedNodeId;

      const isIdxVisible = (idx: number) => !activeMask || isBitSet(activeMask, idx);

      const pushEdge = (edge: GraphEdge, isPath: boolean, isBridge: boolean) => {
        const sid = typeof edge.source === 'string' ? edge.source : edge.source.id;
        const tid = typeof edge.target === 'string' ? edge.target : edge.target.id;
        const sIdx = nodeIdxById.get(sid);
        const tIdx = nodeIdxById.get(tid);
        if (sIdx === undefined || tIdx === undefined) return;
        if (!isPath && (!isIdxVisible(sIdx) || !isIdxVisible(tIdx))) return;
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
          const nbIdx = nodeIdxById.get(nb.node.id);
          if (nbIdx === undefined || !isIdxVisible(nbIdx)) continue;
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
            const nbIdx = nodeIdxById.get(nb.node.id);
            if (nbIdx === undefined || !isIdxVisible(nbIdx)) continue;
            const isBridge = nb.node.id === hoveredNodeId || nbSet.has(nb.node.id);
            nbSet.add(nb.node.id);
            if (!shortestPathEdgeSet.has(nb.edge.id)) {
              pushEdge(nb.edge, false, isBridge);
            }
            selAdded++;
          }
        }
      }

      // Populate reusable flat Float64Array PreArc buffer (zero string parsing, no 160-arc cap!)
      let buf = arcBufferRef.current;
      if (arcs.length > buf.capacity) {
        buf = createArcBuffer(Math.max(arcs.length, buf.capacity * 2));
        arcBufferRef.current = buf;
      }
      setArcCount(buf, arcs.length);
      for (let i = 0; i < arcs.length; i++) {
        const a = arcs[i];
        setArc(buf, i, a.sx, a.sy, a.cx, a.cy, a.tx, a.ty);
      }

      return {
        focusedArcs: arcs,
        arcBuffer: buf,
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
      activeMask,
    ]);

    // O(1) Priority Overrides for PreLabel (zero index rebuilds on click/hover/path!)
    const labelPriorityOverrides = useMemo(() => {
      const hasAny =
        selectedNodeId !== null ||
        hoveredNodeId !== null ||
        (shortestPathIds !== null && shortestPathIds !== undefined && shortestPathIds.length > 0) ||
        focusedNeighborSet.size > 0;
      if (!hasAny) return null;

      const overrides = new Map<number, number>();
      if (focusedNeighborSet.size > 0) {
        for (const id of focusedNeighborSet) {
          const idx = nodeIdxById.get(id);
          if (idx !== undefined) {
            overrides.set(idx, 200000 + (renderNodes[idx].degree || 0) * 10);
          }
        }
      }
      if (shortestPathIds) {
        for (let i = 0; i < shortestPathIds.length; i++) {
          const idx = nodeIdxById.get(shortestPathIds[i]);
          if (idx !== undefined) overrides.set(idx, 500000);
        }
      }
      if (hoveredNodeId) {
        const idx = nodeIdxById.get(hoveredNodeId);
        if (idx !== undefined) overrides.set(idx, 900000);
      }
      if (selectedNodeId) {
        const idx = nodeIdxById.get(selectedNodeId);
        if (idx !== undefined) overrides.set(idx, 1000000);
      }
      return overrides.size > 0 ? overrides : null;
    }, [selectedNodeId, hoveredNodeId, shortestPathIds, focusedNeighborSet, nodeIdxById, renderNodes]);

    // Highlighted node indices (small set layered on top of PreBatch2D base layer)
    const highlightIndices = useMemo(() => {
      const out: number[] = [];
      const seen = new Set<number>();
      const pushId = (id: string | null | undefined) => {
        if (!id) return;
        const idx = nodeIdxById.get(id);
        if (idx === undefined || seen.has(idx)) return;
        seen.add(idx);
        out.push(idx);
      };

      for (const id of focusedNeighborSet) pushId(id);
      for (let i = 0; i < marqueeSelectedIds.length; i++) pushId(marqueeSelectedIds[i]);
      if (shortestPathIds) {
        for (let i = 0; i < shortestPathIds.length; i++) pushId(shortestPathIds[i]);
      }
      pushId(hoveredNodeId);
      pushId(selectedNodeId);
      return out;
    }, [focusedNeighborSet, marqueeSelectedIds, shortestPathIds, hoveredNodeId, selectedNodeId, nodeIdxById]);

    // Fit camera to bounds helper
    const fitCameraToBounds = useCallback(
      (instant = false) => {
        const w = viewportRef.current.width || 1200;
        const h = viewportRef.current.height || 800;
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
        markDirty();
      },
      [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, compact, reducedMotion, markDirty]
    );

    // Fit view on initial mount or layout switch
    const initializedRef = useRef(false);
    useEffect(() => {
      fitCameraToBounds(!initializedRef.current);
      initializedRef.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [layoutMode, bounds.minX, bounds.maxX, viewport.width > 0]);

    useImperativeHandle(
      ref,
      () => ({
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
          markDirty();
        },
        fitView: () => fitCameraToBounds(false),
        zoomBy: (factor: number) => {
          const cam = cameraRef.current;
          cam.targetZoom = Math.max(0.06, Math.min(8, cam.targetZoom * factor));
          if (reducedMotion) cam.zoom = cam.targetZoom;
          markDirty();
        },
      }),
      [nodeIdxById, posX, posY, layoutMode, reducedMotion, fitCameraToBounds, markDirty]
    );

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
        x: (sx - viewportRef.current.width * 0.5) / cam.zoom + cam.cx,
        y: (sy - viewportRef.current.height * 0.5) / cam.zoom + cam.cy,
      };
    };

    // Latest render state ref for persistent createDirtyLoop (0% idle CPU burn)
    const renderStateRef = useRef({
      viewport,
      activeGeo,
      activeBatch2D,
      activeLabelIndex,
      activeMask,
      effectiveBatchMask,
      layoutMode,
      store,
      focusedArcs,
      arcBuffer,
      selectedNodeId,
      hoveredNodeId,
      hoveredEdge,
      shortestPathNodeSet,
      focusedNeighborSet,
      marqueeSet,
      highlightIndices,
      labelPriorityOverrides,
      colorMode,
      clusterLabelIndex,
      largeLabels,
      reducedMotion,
      highContrast,
      compact,
    });

    renderStateRef.current = {
      viewport,
      activeGeo,
      activeBatch2D,
      activeLabelIndex,
      activeMask,
      effectiveBatchMask,
      layoutMode,
      store,
      focusedArcs,
      arcBuffer,
      selectedNodeId,
      hoveredNodeId,
      hoveredEdge,
      shortestPathNodeSet,
      focusedNeighborSet,
      marqueeSet,
      highlightIndices,
      labelPriorityOverrides,
      colorMode,
      clusterLabelIndex,
      largeLabels,
      reducedMotion,
      highContrast,
      compact,
    };

    // Persistent Idle-Sleep Dirty Loop via PreBatch2D createDirtyLoop()
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const loop = createDirtyLoop(() => {
        const st = renderStateRef.current;
        const {
          viewport: vp,
          activeGeo: geo,
          activeBatch2D: batch,
          activeLabelIndex: lblIdx,
          activeMask: mask,
          effectiveBatchMask: batchMask,
          layoutMode: lMode,
          store: curStore,
          focusedArcs: arcs,
          arcBuffer: aBuf,
          selectedNodeId: selId,
          hoveredNodeId: hovId,
          hoveredEdge: hovEdge,
          shortestPathNodeSet: pathNodes,
          focusedNeighborSet: nbNodes,
          marqueeSet: mSet,
          highlightIndices: hiIndices,
          labelPriorityOverrides: prioOverrides,
          colorMode: cMode,
          clusterLabelIndex: clLblIdx,
          largeLabels: bigLbl,
          reducedMotion: redMotion,
          highContrast: hiContrast,
          compact: isCompact,
        } = st;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = vp.width;
        const h = vp.height;
        if (w <= 0 || h <= 0) return;

        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }

        // Smooth camera interpolation with idle-sleep convergence check
        const cam = cameraRef.current;
        const dCx = cam.targetCx - cam.cx;
        const dCy = cam.targetCy - cam.cy;
        const dZoom = cam.targetZoom - cam.zoom;
        const isAnimating =
          !redMotion && (Math.abs(dCx) > 0.05 || Math.abs(dCy) > 0.05 || Math.abs(dZoom) > 0.0005);

        if (isAnimating) {
          cam.cx += dCx * 0.16;
          cam.cy += dCy * 0.16;
          cam.zoom += dZoom * 0.16;
        } else {
          cam.cx = cam.targetCx;
          cam.cy = cam.targetCy;
          cam.zoom = cam.targetZoom;
        }

        ctx.save();
        ctx.scale(dpr, dpr);

        // 1. Calm Deep Void Backdrop
        ctx.fillStyle = '#050409';
        ctx.fillRect(0, 0, w, h);

        const bgGrad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          40,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.72
        );
        bgGrad.addColorStop(0, 'rgba(22, 18, 36, 0.28)');
        bgGrad.addColorStop(1, 'rgba(4, 3, 8, 0.72)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        const halfW = w * 0.5;
        const halfH = h * 0.5;
        const zoom = cam.zoom;
        const viewX0 = cam.cx - halfW / zoom;
        const viewX1 = cam.cx + halfW / zoom;
        const viewY0 = cam.cy - halfH / zoom;
        const viewY1 = cam.cy + halfH / zoom;
        const hasFocus = Boolean(selId || hovId || pathNodes.size > 0);
        const invZoom = 1 / zoom;
        const margin = 24 * invZoom;

        // 2. Soft Cluster Nebulae & 3. Focused Relationship Arcs (World Space)
        ctx.save();
        ctx.translate(halfW, halfH);
        ctx.scale(zoom, zoom);
        ctx.translate(-cam.cx, -cam.cy);

        if (lMode === 'constellation' && curStore.clusters.length > 0 && !selId) {
          for (let i = 0; i < curStore.clusters.length; i++) {
            const cl: ClusterSummary = curStore.clusters[i];
            if (
              cl.x + cl.r < viewX0 ||
              cl.x - cl.r > viewX1 ||
              cl.y + cl.r < viewY0 ||
              cl.y - cl.r > viewY1
            ) {
              continue;
            }
            const grad = ctx.createRadialGradient(cl.x, cl.y, cl.r * 0.05, cl.x, cl.y, cl.r * 0.9);
            grad.addColorStop(0, `${cl.color}12`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cl.x, cl.y, cl.r * 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Focused Relationship Arcs (Gradient Curved Filaments + PreArc Analytic Chevrons)
        if (arcs.length > 0) {
          const evalOut = arcEvalOutRef.current;
          for (let i = 0; i < arcs.length; i++) {
            const arc = arcs[i];
            const isEdgeHover = hovEdge?.id === arc.edge.id;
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

            // Closed-form directional chevron via PreArc evalArc (zero allocations!)
            if ((arc.isPath || isEdgeHover || zoom > 0.7) && i < aBuf.count) {
              evalArc(aBuf, i, 0.56, evalOut);
              const size = (isEdgeHover || arc.isPath ? 5.2 : 3.8) / Math.sqrt(zoom);
              ctx.save();
              ctx.translate(evalOut.x, evalOut.y);
              ctx.rotate(evalOut.angle);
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
        ctx.restore(); // End pre-node world transform

        // 4A. Bulk Base Nodes via PreBatch2D (Screen Space, color-bucketed ~20-44 draw calls!)
        const baseAlpha = hasFocus ? (hiContrast ? 0.28 : 0.16) : 0.88;
        renderBatch2D(
          ctx,
          batch,
          { x: viewX0, y: viewY0, zoom, width: w, height: h },
          {
            mask: batchMask,
            alpha: baseAlpha,
            lodThreshold: 1.5,
            minRectSize: 1.25,
          }
        );

        // 4B. Batched Villain Reticles (1 draw call), Org Diamonds, and Focused/Highlighted Nodes (World Space)
        const needWorldOverlays =
          (zoom > 0.45 && geo.villainIndices.length > 0) ||
          geo.orgIndices.length > 0 ||
          hiIndices.length > 0;

        if (needWorldOverlays) {
          ctx.save();
          ctx.translate(halfW, halfH);
          ctx.scale(zoom, zoom);
          ctx.translate(-cam.cx, -cam.cy);

          const pxArr = geo.posX;
          const pyArr = geo.posY;
          const rArr = geo.baseRadii;
          const rNodes = geo.renderNodes;

          // Single batched path for all visible villain reticles when zoomed in
          if (zoom > 0.45 && geo.villainIndices.length > 0) {
            const vIdx = geo.villainIndices;
            let drewTick = false;
            ctx.beginPath();
            for (let k = 0; k < vIdx.length; k++) {
              const i = vIdx[k];
              if (mask && !isBitSet(mask, i)) continue;
              const x = pxArr[i];
              const y = pyArr[i];
              if (x < viewX0 - margin || x > viewX1 + margin || y < viewY0 - margin || y > viewY1 + margin) {
                continue;
              }
              const r = rArr[i];
              const t0 = r + 1.2;
              const t1 = r + 3.2;
              ctx.moveTo(x - t1, y);
              ctx.lineTo(x - t0, y);
              ctx.moveTo(x + t0, y);
              ctx.lineTo(x + t1, y);
              ctx.moveTo(x, y - t1);
              ctx.lineTo(x, y - t0);
              ctx.moveTo(x, y + t0);
              ctx.lineTo(x, y + t1);
              drewTick = true;
            }
            if (drewTick) {
              ctx.globalAlpha = baseAlpha;
              ctx.strokeStyle = '#f08b8b';
              ctx.lineWidth = Math.max(0.6, 0.9 / Math.sqrt(zoom));
              ctx.stroke();
            }
          }

          // Base organization diamonds (if any exist in renderNodes)
          if (geo.orgIndices.length > 0) {
            const oIdx = geo.orgIndices;
            ctx.globalAlpha = baseAlpha;
            for (let k = 0; k < oIdx.length; k++) {
              const i = oIdx[k];
              if (mask && !isBitSet(mask, i)) continue;
              const x = pxArr[i];
              const y = pyArr[i];
              if (x < viewX0 - margin || x > viewX1 + margin || y < viewY0 - margin || y > viewY1 + margin) {
                continue;
              }
              const r = rArr[i];
              ctx.fillStyle = getNodeFillColor(rNodes[i], cMode);
              ctx.beginPath();
              ctx.moveTo(x, y - r * 1.25);
              ctx.lineTo(x + r * 1.25, y);
              ctx.lineTo(x, y + r * 1.25);
              ctx.lineTo(x - r * 1.25, y);
              ctx.closePath();
              ctx.fill();
            }
          }

          // Highlighted / Selected / Hovered / Path / Neighbor / Marquee Nodes cleanly layered on top
          if (hiIndices.length > 0) {
            ctx.globalAlpha = 0.88;
            for (let k = 0; k < hiIndices.length; k++) {
              const i = hiIndices[k];
              const nd = rNodes[i];
              if (!nd) continue;
              const isSel = nd.id === selId;
              const isHov = nd.id === hovId;
              const isPath = pathNodes.has(nd.id);
              const isNb = nbNodes.has(nd.id);
              const isMarquee = mSet.has(nd.id);

              if (mask && !isBitSet(mask, i) && !isSel && !isHov && !isPath) continue;

              const x = pxArr[i];
              const y = pyArr[i];
              if (x < viewX0 - margin || x > viewX1 + margin || y < viewY0 - margin || y > viewY1 + margin) {
                continue;
              }

              const r = getNodeRadius(nd, isSel, isHov);
              const fill = getNodeFillColor(nd, cMode);

              // Glow halo for active/path/marquee nodes
              if (isSel || isHov || isPath || isMarquee) {
                ctx.fillStyle = isSel || isPath ? 'rgba(237, 208, 138, 0.28)' : `${fill}44`;
                ctx.beginPath();
                ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
                ctx.fill();
              }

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
                  ctx.moveTo(x - t1, y);
                  ctx.lineTo(x - t0, y);
                  ctx.moveTo(x + t0, y);
                  ctx.lineTo(x + t1, y);
                  ctx.moveTo(x, y - t1);
                  ctx.lineTo(x, y - t0);
                  ctx.moveTo(x, y + t0);
                  ctx.lineTo(x, y + t1);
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
          }

          ctx.globalAlpha = 1;
          ctx.restore();
        }

        // 5. Mutually-exclusive Labels (Mask-Aware Persistent PreLabel + O(1) Priority Overrides)
        const showClusterOverview =
          lMode === 'constellation' && !hasFocus && zoom < 0.72 && curStore.clusters.length > 0;

        if (showClusterOverview) {
          const clBufs = clusterLabelBuffersRef.current;
          const clPlaced = placeLabels(
            clLblIdx,
            viewX0,
            viewY0,
            viewX1,
            viewY1,
            w,
            h,
            9,
            clBufs.outIds,
            clBufs.outScreenXY,
            24
          );
          if (clPlaced > 0) {
            ctx.save();
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.font = `600 ${bigLbl ? 11.5 : 10.5}px "Cinzel", Georgia, serif`;
            ctx.shadowColor = 'rgba(5, 4, 9, 0.95)';
            ctx.shadowBlur = 6;
            const boxH = bigLbl ? 22 : 18;
            for (let i = 0; i < clPlaced; i++) {
              const cl = curStore.clusters[clBufs.outIds[i]];
              if (!cl) continue;
              const lx = clBufs.outScreenXY[i * 2];
              const ly = clBufs.outScreenXY[i * 2 + 1];
              const shortName = cl.name.split('(')[0].trim();
              const title = (shortName.length > 24 ? `${shortName.slice(0, 22)}…` : shortName).toUpperCase();
              ctx.fillStyle = hiContrast ? '#f2ebdc' : '#edd08a';
              ctx.fillText(title, lx + 4, ly + boxH * 0.5);
            }
            ctx.restore();
          }
        } else {
          const tLbl0 = performance.now();
          const maxLabels = isCompact ? 18 : lMode === 'dag' ? 42 : hasFocus ? 28 : zoom > 1.4 ? 32 : 18;
          const outBufs = labelBuffersRef.current;
          const placed = placeLabels(
            lblIdx,
            viewX0,
            viewY0,
            viewX1,
            viewY1,
            w,
            h,
            maxLabels,
            outBufs.outIds,
            outBufs.outScreenXY,
            bigLbl ? 8 : 7,
            mask || prioOverrides ? { mask, priorityOverrides: prioOverrides } : null
          );
          curStore.telemetry.lastLabelPlaceMs = performance.now() - tLbl0;

          if (placed > 0) {
            ctx.save();
            const fontSize = bigLbl ? 12 : 11;
            ctx.font = `500 ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const seenNames = new Set<string>();
            const rNodes = geo.renderNodes;

            for (let i = 0; i < placed; i++) {
              const nodeIdx = outBufs.outIds[i];
              const nd = rNodes[nodeIdx];
              if (!nd) continue;

              const isSpecial =
                nd.id === selId ||
                nd.id === hovId ||
                pathNodes.has(nd.id) ||
                nbNodes.has(nd.id);

              if (hasFocus && !isSpecial) continue;

              const nameKey = nd.name.toLowerCase();
              if (!isSpecial && seenNames.has(nameKey)) continue;
              seenNames.add(nameKey);

              const lx = outBufs.outScreenXY[i * 2];
              const ly = outBufs.outScreenXY[i * 2 + 1];
              const label = nd.name.length > 24 ? `${nd.name.slice(0, 22)}…` : nd.name;
              const tw = ctx.measureText(label).width;
              const boxW = tw + 12;
              const boxH = bigLbl ? 20 : 17;

              ctx.fillStyle = nd.id === selId ? 'rgba(24, 20, 36, 0.96)' : 'rgba(9, 8, 15, 0.86)';
              ctx.fillRect(lx, ly, boxW, boxH);
              ctx.strokeStyle =
                nd.id === selId
                  ? '#edd08a'
                  : isSpecial
                  ? 'rgba(212, 168, 83, 0.45)'
                  : 'rgba(212, 168, 83, 0.2)';
              ctx.lineWidth = nd.id === selId ? 1.2 : 0.8;
              ctx.strokeRect(lx, ly, boxW, boxH);

              ctx.fillStyle = nd.id === selId ? '#edd08a' : '#f2ebdc';
              ctx.fillText(label, lx + 6, ly + boxH * 0.5 + 0.5);
            }
            ctx.restore();
          }
        }

        ctx.restore();

        // Keep waking ONLY while camera is interpolating; otherwise sleep at 0% CPU!
        if (isAnimating) {
          loop.markDirty();
        }
      });

      dirtyLoopRef.current = loop;
      loop.start();

      return () => {
        loop.destroy();
        if (dirtyLoopRef.current === loop) {
          dirtyLoopRef.current = null;
        }
      };
    }, []);

    // Wake idle-sleep render loop whenever any visual state/prop changes
    useEffect(() => {
      markDirty();
    }, [
      viewport,
      activeGeo,
      activeBatch2D,
      activeLabelIndex,
      activeMask,
      effectiveBatchMask,
      layoutMode,
      focusedArcs,
      selectedNodeId,
      hoveredNodeId,
      hoveredEdge,
      shortestPathNodeSet,
      focusedNeighborSet,
      marqueeSet,
      highlightIndices,
      labelPriorityOverrides,
      colorMode,
      clusterLabelIndex,
      largeLabels,
      reducedMotion,
      highContrast,
      compact,
      markDirty,
    ]);

    // Direct DOM ref tooltip positioning (zero React setState on pointermove!)
    const updateTooltipPosition = (sx: number, sy: number) => {
      tooltipPosRef.current.x = sx;
      tooltipPosRef.current.y = sy;
      const el = tooltipRef.current;
      if (el) {
        const tx = Math.min(viewportRef.current.width - 305, Math.max(12, sx + 16));
        const ty = Math.min(viewportRef.current.height - 140, Math.max(12, sy + 16));
        el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }
    };

    // Pointer Events: Pan, Wheel Zoom, Mask-Aware PreHit Point/Marquee, PreArc Bezier Hover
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
      updateTooltipPosition(sx, sy);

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
          markDirty();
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

      // Hot Phase: Mask-Aware PreHit O(1) spatial point hit-test
      const world = screenToWorld(sx, sy);
      const tHit0 = performance.now();
      const hitIdx = hitTestPoint(hitScene, world.x, world.y, activeMask);
      store.telemetry.lastHitTestMs = performance.now() - tHit0;

      if (hitIdx >= 0 && hitIdx < renderNodes.length) {
        const nd = renderNodes[hitIdx];
        if (nd.id !== hoveredNodeId) onHoverNode(nd);
        if (hoveredEdge) setHoveredEdge(null);
      } else {
        if (hoveredNodeId) onHoverNode(null);
        // Check PreArc analytic quadratic Bezier hit-test for curved relationship arcs
        if (arcBuffer.count > 0) {
          const tol = Math.max(6, 10 / cameraRef.current.zoom);
          const hit = hitTestArcs(arcBuffer, world.x, world.y, tol * 2, arcHitOutRef.current);
          if (hit.index >= 0 && hit.index < focusedArcs.length) {
            const edge = focusedArcs[hit.index].edge;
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
        const hits = marqueeQuery(hitScene, w0.x, w0.y, w1.x, w1.y, undefined, activeMask) as Int32Array;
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
        const hitIdx = hitTestPoint(hitScene, world.x, world.y, activeMask);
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
      markDirty();
    };

    const hoveredNode = hoveredNodeId ? store.nodeById.get(hoveredNodeId) || null : null;

    const displayedNodeCount = useMemo(() => {
      if (layoutMode === 'dag') return renderNodes.length;
      if (typeof visibleCount === 'number') return visibleCount;
      if (activeMask) return countMaskBits(activeMask, renderNodes.length);
      return renderNodes.length;
    }, [layoutMode, visibleCount, activeMask, renderNodes.length]);

    const initialTooltipX = Math.min(viewport.width - 305, Math.max(12, tooltipPosRef.current.x + 16));
    const initialTooltipY = Math.min(viewport.height - 140, Math.max(12, tooltipPosRef.current.y + 16));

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

        {/* Cursor-Proximate Node or Edge Hover Tooltip (direct DOM ref transform, zero React re-renders) */}
        {(hoveredNode || hoveredEdge) && (
          <div
            ref={tooltipRef}
            className="cn-plate cn-reticle pointer-events-none absolute top-0 left-0 z-30 max-w-[290px] px-3 py-2.5 shadow-2xl will-change-transform"
            style={{
              transform: `translate3d(${initialTooltipX}px, ${initialTooltipY}px, 0)`,
            }}
          >
            {hoveredNode ? (
              <div className="flex items-start gap-2.5">
                {hoveredNode.thumbnail ? (
                  <img
                    src={hoveredNode.thumbnail}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-[2px] border border-[#d4a853]/35 bg-[#12101c] object-cover object-top"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[2px] border border-[#d4a853]/30 bg-[#12101c] font-display text-base text-[#d4a853]">
                    {hoveredNode.name.charAt(0)}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display truncate text-xs font-semibold text-[#f2ebdc]">
                      {hoveredNode.name}
                    </span>
                    <span
                      className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[9px] uppercase ${
                        ALIGNMENT_META[hoveredNode.alignment]?.badgeClass || ''
                      }`}
                    >
                      {ALIGNMENT_META[hoveredNode.alignment]?.label}
                    </span>
                  </div>
                  {hoveredNode.realName && hoveredNode.realName !== hoveredNode.name && (
                    <div className="truncate text-[11px] text-[#bfb49e]">{hoveredNode.realName}</div>
                  )}
                  <div className="font-mono-tech flex flex-wrap items-center gap-x-1.5 text-[10px] text-[#bfb49e]">
                    <span>{hoveredNode.universe || 'DC Multiverse'}</span>
                    {hoveredNode.debutYear && <span>· {hoveredNode.debutYear}</span>}
                    <span className="text-[#edd08a]">· {hoveredNode.degree || 0} links</span>
                  </div>
                </div>
              </div>
            ) : hoveredEdge ? (
              (() => {
                const sNode = store.nodeById.get(
                  typeof hoveredEdge.source === 'string' ? hoveredEdge.source : hoveredEdge.source.id
                );
                const tNode = store.nodeById.get(
                  typeof hoveredEdge.target === 'string' ? hoveredEdge.target : hoveredEdge.target.id
                );
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#f2ebdc]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_META[hoveredEdge.category]?.color || '#d4a853' }}
                      />
                      <span className="truncate">
                        {hoveredEdge.label || CATEGORY_META[hoveredEdge.category]?.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {sNode?.thumbnail && (
                        <img
                          src={sNode.thumbnail}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 shrink-0 rounded-[2px] border border-[#d4a853]/30 object-cover object-top"
                        />
                      )}
                      <div className="min-w-0 flex-1 truncate text-[11px] text-[#bfb49e]">
                        {sNode?.name || ''} → {tNode?.name || ''}
                      </div>
                      {tNode?.thumbnail && (
                        <img
                          src={tNode.thumbnail}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 shrink-0 rounded-[2px] border border-[#d4a853]/30 object-cover object-top"
                        />
                      )}
                    </div>
                  </div>
                );
              })()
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
              <strong className="text-[#f2ebdc]">{displayedNodeCount.toLocaleString()}</strong> shown · Drag to move · Scroll to zoom · Click a dot to inspect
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
                if (reducedMotion) cam.zoom = cam.targetZoom;
                markDirty();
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
                if (reducedMotion) cam.zoom = cam.targetZoom;
                markDirty();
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
