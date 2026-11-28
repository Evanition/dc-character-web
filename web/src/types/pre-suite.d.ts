declare module 'pre-suite/prehit' {
  export interface HitNodeInput {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    scaleX?: number;
    scaleY?: number;
    originX?: number;
    originY?: number;
    parent?: number | string | null;
    id?: string | number;
    zIndex?: number;
  }

  export interface PreparedHitScene {
    readonly count: number;
    readonly validCount: number;
    readonly gridCols: number;
    readonly gridRows: number;
    readonly cellSize: number;
    readonly cellOffsets: Uint32Array;
    readonly cellEntries: Uint32Array;
    readonly originalIdx: Int32Array;
    readonly buildTimeMs: number;
  }

  export function prepareTransformTree(
    nodes: HitNodeInput[],
    options?: { cellSize?: number; maxGridDim?: number }
  ): PreparedHitScene;

  export function hitTestPoint(
    scene: PreparedHitScene,
    x: number,
    y: number,
    mask?: Uint32Array | null
  ): number;

  export function marqueeQuery(
    scene: PreparedHitScene,
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
    outIndices?: Int32Array | Uint32Array,
    mask?: Uint32Array | null
  ): number | Int32Array;

  export function getNodeOBBCorners(
    scene: PreparedHitScene,
    idx: number,
    out8: Float64Array
  ): Float64Array;

  export function getSceneStats(scene: PreparedHitScene): {
    count: number;
    validCount: number;
    gridCols: number;
    gridRows: number;
    numCells: number;
    cellSize: number;
    totalEntries: number;
    avgEntriesPerCell: number;
    buildTimeMs: number;
  };
}

declare module 'pre-suite/prelabel' {
  export interface LabelInput {
    id?: number;
    x: number;
    y: number;
    width: number;
    height: number;
    priority: number;
  }

  export interface PreparedLabels {
    readonly count: number;
    readonly prepareMs: number;
    readonly outIds: Int32Array;
    readonly outScreenXY: Float32Array;
    readonly outAnchors: Uint8Array;
    readonly outMarkerXY: Float32Array;
    lastTested: number;
    lastPlaced: number;
    lastVisibleTiles: number;
    lastStrategy: 'heap' | 'scan';
  }

  export interface LabelOutputBuffers {
    outIds: Int32Array;
    outScreenXY: Float32Array;
  }

  export interface PlaceLabelsOptions {
    mask?: Uint32Array | null;
    priorityOverrides?: Map<number, number> | Float32Array | Int32Array | null;
  }

  export function prepareLabels(
    items: LabelInput[],
    bounds?: { minX?: number; minY?: number; maxX?: number; maxY?: number } | null,
    options?: {
      gridRes?: number;
      padding?: number;
      markerGap?: number;
      cellSize?: number;
      maxPlaced?: number;
      screenW?: number;
      screenH?: number;
    }
  ): PreparedLabels;

  export function createOutputBuffers(maxLabels: number): LabelOutputBuffers;

  export function placeLabels(
    index: PreparedLabels,
    viewX0: number,
    viewY0: number,
    viewX1: number,
    viewY1: number,
    screenW: number,
    screenH: number,
    maxLabels?: number,
    outIds?: Int32Array,
    outScreenXY?: Float32Array,
    padding?: number,
    opts?: PlaceLabelsOptions | null
  ): number;
}

declare module 'pre-suite/prefacet' {
  export interface CategoricalDimSchema {
    field: string;
    name?: string;
    cardinality?: number;
    labels?: string[];
  }

  export interface ContinuousDimSchema {
    field: string;
    name?: string;
    min: number;
    max: number;
    bins?: number;
    blockSize?: number;
  }

  export interface FacetSchema {
    categorical?: CategoricalDimSchema[];
    continuous?: ContinuousDimSchema[];
    topK?: number;
    rangeBlockSize?: number;
  }

  export interface FacetOutput {
    total: number;
    topIds: Int32Array;
    topCount: number;
    facetCounts: Int32Array;
    countsByDim: Int32Array[];
    countsByField: Record<string, Int32Array>;
    histograms: (Int32Array | null)[];
    histogramsByField: Record<string, Int32Array>;
  }

  export interface PreparedFacets {
    readonly n: number;
    readonly words: number;
    readonly numCat: number;
    readonly numCont: number;
    readonly totalDims: number;
    readonly dimOffsets: Int32Array;
    readonly dimCards: Int32Array;
    readonly catDims: Array<{
      field: string;
      name: string;
      cardinality: number;
      labels: string[] | null;
      offset: number;
    }>;
    readonly contDims: Array<{
      field: string;
      name: string;
      min: number;
      max: number;
      bins: number;
      binScale: number;
    }>;
    readonly _prefixMasks: Uint32Array[];
    readonly _defaultOut: FacetOutput;
  }

  export function prepareFacets(
    rows:
      | Record<string, number>[]
      | { length: number; columns: Record<string, ArrayLike<number>> },
    schema: FacetSchema
  ): PreparedFacets;

  export function createFacetOutput(index: PreparedFacets, topK?: number): FacetOutput;

  export function queryFacets(
    index: PreparedFacets,
    filters?: {
      cats?: Int32Array | number[] | Record<string, number>;
      categorical?: Int32Array | number[] | Record<string, number>;
      ranges?: Array<[number, number] | null> | Record<string, [number, number] | null>;
      continuous?: Array<[number, number] | null> | Record<string, [number, number] | null>;
      topK?: number;
    } | null,
    out?: FacetOutput
  ): FacetOutput;
}

declare module 'pre-suite/pregrep' {
  export interface SearchOutput {
    matches: Int32Array;
    minimap: Uint32Array;
    count: number;
    candidateBlocks: number;
    mode: 'empty' | 'trigram' | 'scan';
  }

  export interface MaskSearchResult {
    count: number;
    bitmask: Uint32Array;
  }

  export interface PreparedGrep {
    readonly lineCount: number;
    readonly blockCount: number;
    readonly minimapBins: number;
    readonly lines: string[];
    readonly _defaultOut: SearchOutput;
    readonly _defaultMask: Uint32Array;
  }

  export function prepareGrep(lines: string[] | string): PreparedGrep;

  export function createSearchOutput(lineCount: number, minimapBins?: number): SearchOutput;

  export function searchSubstring(
    index: PreparedGrep,
    query: string,
    out?: SearchOutput
  ): SearchOutput;

  export function searchRegex(
    index: PreparedGrep,
    pattern: RegExp | string,
    out?: SearchOutput
  ): SearchOutput;

  export function searchSubstringToMask(
    index: PreparedGrep,
    query: string,
    outMask?: Uint32Array
  ): MaskSearchResult;

  export function searchRegexToMask(
    index: PreparedGrep,
    pattern: RegExp | string,
    outMask?: Uint32Array
  ): MaskSearchResult;

  export function andBitmasks(
    a: Uint32Array,
    b: Uint32Array,
    out?: Uint32Array
  ): MaskSearchResult;
}

declare module 'pre-suite/pregraph' {
  export interface GraphEdgeColumns {
    sources?: ArrayLike<number>;
    targets?: ArrayLike<number>;
    u?: ArrayLike<number>;
    v?: ArrayLike<number>;
    types?: ArrayLike<number>;
    edgeTypes?: ArrayLike<number>;
    weights?: ArrayLike<number>;
  }

  export interface GraphEdgeObject {
    from?: number;
    to?: number;
    u?: number;
    v?: number;
    source?: number;
    target?: number;
    type?: number;
    weight?: number;
  }

  export type GraphEdgeInput =
    | GraphEdgeColumns
    | Array<[number, number, number?, number?] | GraphEdgeObject>;

  export interface PreparedGraph {
    readonly nodeCount: number;
    readonly edgeCount: number;
    readonly directed: boolean;
    readonly weighted: boolean;
    readonly offsets: Uint32Array;
    readonly targets: Uint32Array;
    readonly edgeTypes: Uint8Array;
    readonly weights: Float32Array | null;
    readonly revOffsets: Uint32Array;
    readonly revTargets: Uint32Array;
    readonly revEdgeTypes: Uint8Array;
    readonly revWeights: Float32Array | null;
    readonly compId: Int32Array;
    readonly componentCount: number;
    readonly componentSizes: Uint32Array;
    readonly pathBuf: Uint32Array;
    readonly egoNodes: Uint32Array;
    readonly egoDepths: Uint16Array;
  }

  export interface ShortestPathResult {
    found: boolean;
    length: number;
    path: Uint32Array;
    visited: number;
    earlyRejected: boolean;
  }

  export interface ShortestPathOptions {
    edgeTypeMask?: number;
    nodeMask?: Uint32Array | null;
    maxHops?: number;
    out?: ShortestPathResult;
  }

  export interface EgoNetResult {
    count: number;
    nodes: Uint32Array;
    depths: Uint16Array;
  }

  export interface EgoNetOptions {
    edgeTypeMask?: number;
    nodeMask?: Uint32Array | null;
    direction?: 'out' | 'in' | 'both';
    maxNodes?: number;
    out?: EgoNetResult;
  }

  export function createNodeMask(nodeCount: number, fillAllowed?: boolean): Uint32Array;

  export function setNodeMaskBit(mask: Uint32Array, nodeId: number, allowed: boolean): void;

  export function prepareGraph(
    nodeCount: number,
    edges: GraphEdgeInput,
    opts?: { directed?: boolean; weighted?: boolean }
  ): PreparedGraph;

  export function areConnected(graph: PreparedGraph, u: number, v: number): boolean;

  export function shortestPath(
    graph: PreparedGraph,
    src: number,
    dst: number,
    opts?: ShortestPathOptions
  ): ShortestPathResult;

  export function extractEgoNet(
    graph: PreparedGraph,
    center: number,
    hops: number,
    opts?: EgoNetOptions
  ): EgoNetResult;
}

declare module 'pre-suite/prearc' {
  export interface ArcBuffer {
    readonly capacity: number;
    count: number;
    readonly x0: Float64Array;
    readonly y0: Float64Array;
    readonly cx: Float64Array;
    readonly cy: Float64Array;
    readonly x1: Float64Array;
    readonly y1: Float64Array;
    readonly ax: Float64Array;
    readonly ay: Float64Array;
    readonly hx: Float64Array;
    readonly hy: Float64Array;
    readonly aa: Float64Array;
    readonly ah: Float64Array;
    readonly hh: Float64Array;
    readonly aabbs: Float64Array;
    readonly byteLength: number;
    readonly buildTimeMs: number;
  }

  export interface ArcAABB {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }

  export interface ArcEvalResult {
    x: number;
    y: number;
    tx: number;
    ty: number;
    angle: number;
  }

  export interface ArcClosestPointResult {
    t: number;
    x: number;
    y: number;
    distSq: number;
    dist: number;
  }

  export interface ArcHitTestResult {
    index: number;
    t: number;
    x: number;
    y: number;
    distSq: number;
    dist: number;
    checked: number;
  }

  export function createArcBuffer(capacity: number): ArcBuffer;

  export function setArc(
    buf: ArcBuffer,
    i: number,
    p0x: number,
    p0y: number,
    pcx: number,
    pcy: number,
    p1x: number,
    p1y: number
  ): ArcBuffer;

  export function setArcCount(buf: ArcBuffer, count: number): ArcBuffer;

  export function prepareArcs(
    x0s: ArrayLike<number>,
    y0s: ArrayLike<number>,
    cxs: ArrayLike<number>,
    cys: ArrayLike<number>,
    x1s: ArrayLike<number>,
    y1s: ArrayLike<number>
  ): ArcBuffer;

  export function getArcAABB(arcs: ArcBuffer, i: number, out?: ArcAABB): ArcAABB;

  export function evalArc(
    arcs: ArcBuffer,
    i: number,
    t: number,
    out?: ArcEvalResult
  ): ArcEvalResult;

  export function getArcLength(arcs: ArcBuffer, i: number): number;

  export function closestPointOnArc(
    arcs: ArcBuffer,
    i: number,
    x: number,
    y: number,
    out?: ArcClosestPointResult
  ): ArcClosestPointResult;

  export function hitTestArcs(
    arcs: ArcBuffer,
    x: number,
    y: number,
    strokeWidth: number,
    out?: ArcHitTestResult
  ): ArcHitTestResult;
}

declare module 'pre-suite/pretimeline' {
  export interface TimelineSpanInput {
    lane: number;
    start: number;
    end: number;
    colorId?: number;
  }

  export interface PreparedTimeline {
    readonly spanCount: number;
    readonly laneCount: number;
    readonly tMin: number;
    readonly tMax: number;
    readonly laneOffsets: Uint32Array;
    readonly starts: Float64Array;
    readonly ends: Float64Array;
    readonly colorIds: Uint8Array;
    readonly spanIds: Uint32Array;
  }

  export interface TimelineQueryOutput {
    capacity: number;
    count: number;
    visibleSpans: number;
    drawnSpans: number;
    drawnBuckets: number;
    usedLodLevel: number;
    lanes: Uint16Array;
    starts: Float64Array;
    ends: Float64Array;
    colorIds: Uint8Array;
    kinds: Uint8Array;
    densities: Uint32Array;
    spanIds: Uint32Array;
  }

  export function prepareTimeline(
    spans: TimelineSpanInput[],
    laneCount: number,
    options?: { baseBuckets?: number; minBuckets?: number }
  ): PreparedTimeline;

  export function createQueryOutput(initialCapacity?: number): TimelineQueryOutput;

  export function queryViewport(
    prep: PreparedTimeline,
    t0: number,
    t1: number,
    viewportWidthPx: number,
    out?: TimelineQueryOutput
  ): TimelineQueryOutput;

  export function hitTest(prep: PreparedTimeline, t: number, lane: number): number;
}
