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
    readonly cellOffsets: Int32Array;
    readonly cellEntries: Int32Array;
    readonly originalIdx: Int32Array;
    readonly buildTimeMs: number;
  }

  export function prepareTransformTree(
    nodes: HitNodeInput[],
    options?: { cellSize?: number; maxGridDim?: number }
  ): PreparedHitScene;

  export function hitTestPoint(scene: PreparedHitScene, x: number, y: number): number;

  export function marqueeQuery(
    scene: PreparedHitScene,
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
    outIndices?: Int32Array
  ): number | Int32Array;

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

  export function prepareLabels(
    items: LabelInput[],
    bounds?: { minX?: number; minY?: number; maxX?: number; maxY?: number } | null,
    options?: {
      gridRes?: number;
      padding?: number;
      markerGap?: number;
      cellSize?: number;
      maxPlaced?: number;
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
    padding?: number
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
    histograms: (Int32Array | null)[];
  }

  export interface PreparedFacets {
    readonly count: number;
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

  export interface PreparedGrep {
    readonly lineCount: number;
    readonly blockCount: number;
    readonly binCount: number;
    readonly lines: string[];
    readonly _defaultOut: SearchOutput;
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
