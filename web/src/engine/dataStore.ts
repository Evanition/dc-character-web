import { prepareFacets, createFacetOutput, queryFacets, type PreparedFacets, type FacetOutput } from 'pre-suite/prefacet';
import {
  prepareGrep,
  createSearchOutput,
  searchSubstring,
  searchRegex,
  searchSubstringToMask,
  searchRegexToMask,
  andBitmasks,
  type PreparedGrep,
  type SearchOutput,
} from 'pre-suite/pregrep';
import {
  prepareGraph,
  areConnected,
  shortestPath,
  type PreparedGraph,
} from 'pre-suite/pregraph';
import { packRows, openSlab, sortSlabByColumn, type SlabReader, type SortDirection } from 'pre-suite/workerslab';
import { prepareTimeline, type PreparedTimeline } from 'pre-suite/pretimeline';
import type {
  AlignmentType,
  ClusterSummary,
  ComicEra,
  GraphDataset,
  GraphEdge,
  GraphNode,
  RelationCategory,
} from '../types/graph';

export interface EngineTelemetry {
  fetchMs: number;
  hydrateMs: number;
  preFacetMs: number;
  preGrepCharMs: number;
  preGrepEdgeMs: number;
  preGraphMs: number;
  workerSlabMs: number;
  preTimelineMs: number;
  totalPrepareMs: number;
  lastFacetQueryMs: number;
  lastGrepQueryMs: number;
  lastPathQueryMs: number;
  lastSlabSortMs: number;
  lastHitTestMs: number;
  lastLabelPlaceMs: number;
  lastDagLayoutMs: number;
  lastTimelineQueryMs: number;
}

export interface TimelineLaneMeta {
  id: number;
  name: string;
  shortName: string;
  color: string;
}

export const TIMELINE_LANES: TimelineLaneMeta[] = [
  { id: 0, name: 'New Earth (Post-Crisis)', shortName: 'New Earth', color: '#5cc8d7' },
  { id: 1, name: 'Prime Earth (New 52 / Rebirth)', shortName: 'Prime Earth', color: '#4ec995' },
  { id: 2, name: 'Earth-One (Silver / Bronze)', shortName: 'Earth-One', color: '#e3b254' },
  { id: 3, name: 'Earth-Two (Golden Age)', shortName: 'Earth-Two', color: '#d4a853' },
  { id: 4, name: 'DCAU & Animated Worlds', shortName: 'Animated', color: '#a780ec' },
  { id: 5, name: 'Arrowverse & Live-Action', shortName: 'Live-Action', color: '#de6fa1' },
  { id: 6, name: 'Elseworlds & Multiverse', shortName: 'Multiverse', color: '#8ab4f8' },
  { id: 7, name: 'Cosmic, Wildstorm & Other', shortName: 'Other Worlds', color: '#969084' },
];

export const ALIGNMENT_LABELS: AlignmentType[] = ['Good', 'Bad', 'Neutral', 'Organization'];
export const ERA_LABELS: { id: ComicEra; label: string; years: string }[] = [
  { id: 'golden', label: 'Golden Age', years: '1935–1955' },
  { id: 'silver', label: 'Silver Age', years: '1956–1969' },
  { id: 'bronze', label: 'Bronze Age', years: '1970–1985' },
  { id: 'modern', label: 'Modern Age', years: '1986–2010' },
  { id: 'new52plus', label: 'New 52 & Beyond', years: '2011–2026' },
];

export const RELATION_CATEGORY_TO_TYPE: Record<RelationCategory, number> = {
  familial: 0,
  friendship: 1,
  romantic: 2,
  mentorship: 3,
  rivalry: 4,
  affiliation: 5,
  other: 6,
};

export const DIRECTORY_SCHEMA = {
  idx: 'u32',
  name: 'string',
  alignment: 'dict',
  universe: 'dict',
  cluster: 'dict',
  debutYear: 'i32',
  degree: 'u32',
} as const;

export type DirectorySchema = typeof DIRECTORY_SCHEMA;
export type DirectorySortColumn = 'name' | 'alignment' | 'universe' | 'cluster' | 'debutYear' | 'degree';

export interface CharacterProfilePatch {
  overview?: string;
  historySummary?: string;
  personality?: string;
  powers?: string;
  abilities?: string;
  weaknesses?: string;
  weapons?: string[];
  equipment?: string[];
  transportation?: string[];
  quotation?: string;
  speaker?: string;
  quoteSource?: string;
  trivia?: string[];
  notes?: string;
  recommended?: string[];
  eyes?: string;
  hair?: string;
  height?: string;
  weight?: string;
  education?: string;
  occupation?: string;
  citizenship?: string;
  maritalStatus?: string;
  race?: string;
  baseOfOperations?: string[];
  creators?: string[];
  firstAppearance?: string;
  affiliations?: Array<{ wikiTitle: string; name: string; former: boolean }>;
}

export interface NeighborEntry {
  node: GraphNode;
  edge: GraphEdge;
  direction: 'out' | 'in';
}

export interface PreSuiteStore {
  dataset: GraphDataset;
  /** All character nodes (0 .. charCount - 1) followed by organizations */
  characters: GraphNode[];
  organizations: GraphNode[];
  allNodes: GraphNode[];
  allEdges: GraphEdge[];
  relEdges: GraphEdge[];
  affilEdges: GraphEdge[];
  clusters: ClusterSummary[];

  /** Fast O(1) lookups */
  nodeById: Map<string, GraphNode>;
  charIndexById: Map<string, number>;
  /** Index into allNodes (0 .. characters.length - 1 matches charIndexById) */
  nodeIndexById: Map<string, number>;
  neighborsById: Map<string, NeighborEntry[]>;

  /** PreFacet compiled index + dimension value lookup tables */
  facetIndex: PreparedFacets;
  facetOut: FacetOutput;
  /** Active PreFacet bitmask (null when no facet filters are active) for direct passthrough to PreHit/PreLabel/PreBatch2D */
  activeFacetMask: Uint32Array | null;
  /** Number of 32-bit words needed to cover characters.length */
  charMaskWords: number;
  universeLabels: string[];
  clusterLabels: string[];
  clusterIds: string[];
  statusLabels: string[];
  identityLabels: string[];

  /** PreGrep compiled trigram indices + reusable bitmask scratch buffers */
  charGrep: PreparedGrep;
  charGrepOut: SearchOutput;
  charGrepMask: Uint32Array;
  combinedMask: Uint32Array;
  edgeGrep: PreparedGrep;
  edgeGrepOut: SearchOutput;

  /** PreGraph compiled flat-CSR graph for O(1) compId early-reject & zero-alloc Bi-BFS */
  graph: PreparedGraph;

  /** WorkerSlab columnar directory for 33,776 characters */
  directorySlab: SlabReader<DirectorySchema>;

  /** PreTimeline compiled 6-level LOD mipmap timeline */
  timeline: PreparedTimeline;
  timelineSpanToNodeIdx: Int32Array;

  /** Live telemetry */
  telemetry: EngineTelemetry;
}

export function getEraIndex(year: number | null): number {
  if (year == null || year < 1930) return -1;
  if (year <= 1955) return 0;
  if (year <= 1969) return 1;
  if (year <= 1985) return 2;
  if (year <= 2010) return 3;
  return 4;
}

export function getTimelineLane(universe?: string): number {
  if (!universe) return 7;
  const u = universe.toLowerCase();
  if (u === 'new earth') return 0;
  if (u === 'prime earth') return 1;
  if (u === 'earth-one') return 2;
  if (u === 'earth-two') return 3;
  if (u.includes('dcau') || u.includes('animated') || u.includes('earth-16') || u.includes('teen titans') || u.includes('harley quinn')) return 4;
  if (u.includes('arrow') || u.includes('earth-1') || u.includes('earth-prime') || u.includes('dc extended') || u.includes('smallville') || u.includes('gotham tv') || u.includes('nolanverse')) return 5;
  if (u.includes('earth-') || u.includes('injustice') || u.includes('flashpoint') || u.includes('kingdom come') || u.includes('dark multiverse') || u.includes('amalgam') || u.includes('tangent')) return 6;
  return 7;
}

export function categoriesToEdgeTypeMask(allowedCategories?: Set<RelationCategory>): number {
  if (!allowedCategories) return -1;
  let mask = 0;
  for (const cat of allowedCategories) {
    const bit = RELATION_CATEGORY_TO_TYPE[cat];
    if (bit !== undefined) mask |= 1 << bit;
  }
  return mask;
}

function hydrateDataset(raw: GraphDataset): GraphDataset {
  const nodes = raw.nodes || [];
  const orgs = raw.organizations || [];
  const edges = raw.edges || [];
  const affilEdges = raw.affiliationEdges || [];

  const degreeMap = new Map<string, number>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const s = typeof e.source === 'string' ? e.source : e.source.id;
    const t = typeof e.target === 'string' ? e.target : e.target.id;
    degreeMap.set(s, (degreeMap.get(s) || 0) + 1);
    degreeMap.set(t, (degreeMap.get(t) || 0) + 1);
    if (!e.evidence) e.evidence = '';
    if (!e.label) e.label = e.category;
  }

  for (let i = 0; i < affilEdges.length; i++) {
    const e = affilEdges[i];
    if (!e.evidence) e.evidence = '';
    if (!e.label) e.label = 'Member';
  }

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.fullTitle) n.fullTitle = n.wikiTitle || n.name;
    if (!n.wikiUrl) n.wikiUrl = `https://dc.fandom.com/wiki/${encodeURIComponent((n.wikiTitle || n.name).replace(/ /g, '_'))}`;
    if (!n.aliases) n.aliases = [];
    if (!n.affiliations) n.affiliations = [];
    if (!n.realName) n.realName = '';
    if (!n.mainAlias) n.mainAlias = '';
    if (!n.thumbnail) n.thumbnail = '';
    n.nodeType = 'character';
    if (n.degree == null) n.degree = degreeMap.get(n.id) || 0;
  }

  for (let i = 0; i < orgs.length; i++) {
    const o = orgs[i];
    if (!o.fullTitle) o.fullTitle = o.wikiTitle || o.name;
    if (!o.wikiUrl) o.wikiUrl = `https://dc.fandom.com/wiki/${encodeURIComponent((o.wikiTitle || o.name).replace(/ /g, '_'))}`;
    if (!o.aliases) o.aliases = [];
    if (!o.affiliations) o.affiliations = [];
    if (!o.realName) o.realName = '';
    if (!o.mainAlias) o.mainAlias = '';
    if (!o.thumbnail) o.thumbnail = '';
    o.nodeType = 'organization';
    o.alignment = 'Organization';
  }

  return raw;
}

export async function loadAndPrepareStore(
  onProgress?: (loadedBytes: number, totalBytes: number, stage: string) => void
): Promise<PreSuiteStore> {
  const tFetch0 = performance.now();
  onProgress?.(0, 0, 'Loading DC characters…');

  const response = await fetch(`${import.meta.env.BASE_URL}data/dc_graph.json`);
  if (!response.ok) {
    throw new Error(`Could not load character data (${response.status})`);
  }

  const totalBytes = Number(response.headers.get('content-length')) || 41_380_000;
  let text: string;

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress?.(loaded, totalBytes, 'Downloading character map…');
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    text = new TextDecoder().decode(merged);
  } else {
    text = await response.text();
  }

  const raw = JSON.parse(text) as GraphDataset;
  const tFetch1 = performance.now();

  onProgress?.(totalBytes, totalBytes, 'Preparing map and search…');
  const tHyd0 = performance.now();
  const dataset = hydrateDataset(raw);
  const characters = dataset.nodes;
  const organizations = dataset.organizations || [];
  const allNodes = [...characters, ...organizations];
  const relEdges = dataset.edges || [];
  const affilEdges = dataset.affiliationEdges || [];
  const allEdges = [...relEdges, ...affilEdges];
  const clusters = dataset.clusters || [];

  const nodeById = new Map<string, GraphNode>();
  const charIndexById = new Map<string, number>();
  const nodeIndexById = new Map<string, number>();
  for (let i = 0; i < characters.length; i++) {
    nodeById.set(characters[i].id, characters[i]);
    charIndexById.set(characters[i].id, i);
    nodeIndexById.set(characters[i].id, i);
  }
  for (let i = 0; i < organizations.length; i++) {
    nodeById.set(organizations[i].id, organizations[i]);
    nodeIndexById.set(organizations[i].id, characters.length + i);
  }

  const neighborsById = new Map<string, NeighborEntry[]>();
  const pushNeighbor = (fromId: string, entry: NeighborEntry) => {
    let arr = neighborsById.get(fromId);
    if (!arr) {
      arr = [];
      neighborsById.set(fromId, arr);
    }
    arr.push(entry);
  };

  for (let i = 0; i < relEdges.length; i++) {
    const e = relEdges[i];
    const sid = typeof e.source === 'string' ? e.source : e.source.id;
    const tid = typeof e.target === 'string' ? e.target : e.target.id;
    const sNode = nodeById.get(sid);
    const tNode = nodeById.get(tid);
    if (!sNode || !tNode) continue;
    pushNeighbor(sid, { node: tNode, edge: e, direction: 'out' });
    pushNeighbor(tid, { node: sNode, edge: e, direction: 'in' });
  }

  // Sort each node's neighbors by partner degree descending for instant ranked display
  neighborsById.forEach((list) => {
    list.sort((a, b) => (b.node.degree || 0) - (a.node.degree || 0));
  });
  const tHyd1 = performance.now();

  // 1. Cold Phase: PreFacet (Zero-alloc Bitset Cross-Filtering + Prefix-XOR Continuous Ranges)
  const tFacet0 = performance.now();
  const n = characters.length;
  const charMaskWords = (n + 31) >>> 5;

  // Build top-15 universes + "Other" (16 values max so bitmask fits cleanly in 32-bit int!)
  const uniCounts = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const u = characters[i].universe || 'Unknown';
    uniCounts.set(u, (uniCounts.get(u) || 0) + 1);
  }
  const topUniverses = Array.from(uniCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([u]) => u);
  const universeLabels = [...topUniverses, 'Other'];
  const universeToCode = new Map<string, number>();
  topUniverses.forEach((u, idx) => universeToCode.set(u, idx));

  // Clusters (22 clusters -> fits in 32-bit bitmask!)
  const sortedClusters = [...clusters].sort((a, b) => b.count - a.count).slice(0, 30);
  const clusterIds = sortedClusters.map((c) => String(c.id));
  const clusterLabels = sortedClusters.map((c) => c.name);
  const clusterToCode = new Map<string, number>();
  const clusterNameToCode = new Map<string, number>();
  sortedClusters.forEach((c, idx) => {
    clusterToCode.set(String(c.id), idx);
    clusterNameToCode.set(c.name, idx);
  });

  // Statuses (top 7 + Other)
  const statusCounts = new Map<string, number>();
  const identityCounts = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const st = characters[i].status || 'Unknown';
    statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
    const id = characters[i].identity || 'Unknown';
    identityCounts.set(id, (identityCounts.get(id) || 0) + 1);
  }
  const statusLabels = Array.from(statusCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([s]) => s);
  const statusToCode = new Map<string, number>();
  statusLabels.forEach((s, idx) => statusToCode.set(s, idx));

  const identityLabels = Array.from(identityCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([s]) => s);
  const identityToCode = new Map<string, number>();
  identityLabels.forEach((s, idx) => identityToCode.set(s, idx));

  const colAlign = new Int32Array(n);
  const colUni = new Int32Array(n);
  const colCluster = new Int32Array(n);
  const colEra = new Int32Array(n);
  const colStatus = new Int32Array(n);
  const colIdentity = new Int32Array(n);
  const colYear = new Float64Array(n);
  const colDegree = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const c = characters[i];
    colAlign[i] = c.alignment === 'Good' ? 0 : c.alignment === 'Bad' ? 1 : c.alignment === 'Neutral' ? 2 : 3;
    const uCode = universeToCode.get(c.universe || 'Unknown');
    colUni[i] = uCode !== undefined ? uCode : 15;
    const clCode =
      (c.clusterName ? clusterNameToCode.get(c.clusterName) : undefined) ??
      (c.clusterId != null ? clusterToCode.get(String(c.clusterId).replace(/-s\d+$/, '')) : undefined);
    colCluster[i] = clCode !== undefined ? clCode : -1;
    colEra[i] = getEraIndex(c.debutYear);
    const stCode = statusToCode.get(c.status || 'Unknown');
    colStatus[i] = stCode !== undefined ? stCode : -1;
    const idCode = identityToCode.get(c.identity || 'Unknown');
    colIdentity[i] = idCode !== undefined ? idCode : -1;
    colYear[i] = c.debutYear != null && c.debutYear >= 1935 && c.debutYear <= 2026 ? c.debutYear : 1934;
    colDegree[i] = Math.min(300, c.degree || 0);
  }

  const facetIndex = prepareFacets(
    {
      length: n,
      columns: {
        alignment: colAlign,
        universe: colUni,
        cluster: colCluster,
        era: colEra,
        status: colStatus,
        identity: colIdentity,
        debutYear: colYear,
        degree: colDegree,
      },
    },
    {
      categorical: [
        { field: 'alignment', name: 'Alignment', cardinality: 3, labels: ['Hero', 'Villain', 'Neutral'] },
        { field: 'universe', name: 'Universe', cardinality: universeLabels.length, labels: universeLabels },
        { field: 'cluster', name: 'Constellation', cardinality: clusterLabels.length, labels: clusterLabels },
        { field: 'era', name: 'Comic Era', cardinality: ERA_LABELS.length, labels: ERA_LABELS.map((e) => e.label) },
        { field: 'status', name: 'Status', cardinality: statusLabels.length, labels: statusLabels },
        { field: 'identity', name: 'Identity', cardinality: identityLabels.length, labels: identityLabels },
      ],
      continuous: [
        { field: 'debutYear', name: 'Debut Year', min: 1934, max: 2026, bins: 19 },
        { field: 'degree', name: 'Connections', min: 0, max: 300, bins: 15 },
      ],
      topK: 200,
    }
  );
  const facetOut = createFacetOutput(facetIndex, 200);
  queryFacets(facetIndex, null, facetOut);
  const tFacet1 = performance.now();

  // 2. Cold Phase: PreGrep for all 33,776 characters (+ reusable bitmask scratch)
  const tGrepChar0 = performance.now();
  const charLines = new Array<string>(n);
  for (let i = 0; i < n; i++) {
    const c = characters[i];
    const aliasStr = c.aliases && c.aliases.length > 0 ? c.aliases.slice(0, 4).join(' ') : '';
    charLines[i] = `${c.name} | ${c.realName} | ${c.mainAlias} | ${aliasStr} | ${c.universe || ''} | ${c.clusterName || ''}`;
  }
  const charGrep = prepareGrep(charLines);
  const charGrepOut = createSearchOutput(charLines.length);
  const charGrepMask = new Uint32Array(charMaskWords);
  const combinedMask = new Uint32Array(charMaskWords);
  const tGrepChar1 = performance.now();

  // 3. Cold Phase: PreGrep for all 53,091 relationship edges
  const tGrepEdge0 = performance.now();
  const edgeLines = new Array<string>(relEdges.length);
  for (let i = 0; i < relEdges.length; i++) {
    const e = relEdges[i];
    const sid = typeof e.source === 'string' ? e.source : e.source.id;
    const tid = typeof e.target === 'string' ? e.target : e.target.id;
    const sName = nodeById.get(sid)?.name || sid;
    const tName = nodeById.get(tid)?.name || tid;
    edgeLines[i] = `${sName} -> ${tName} | ${e.label} | ${e.category} | ${e.evidence || ''}`;
  }
  const edgeGrep = prepareGrep(edgeLines);
  const edgeGrepOut = createSearchOutput(edgeLines.length);
  const tGrepEdge1 = performance.now();

  // 4. Cold Phase: PreGraph flat-CSR graph (O(1) compId early-reject + Bi-BFS)
  const tGraph0 = performance.now();
  const edgeSources = new Uint32Array(relEdges.length);
  const edgeTargets = new Uint32Array(relEdges.length);
  const edgeTypes = new Uint8Array(relEdges.length);
  let validRelEdges = 0;
  for (let i = 0; i < relEdges.length; i++) {
    const e = relEdges[i];
    const sid = typeof e.source === 'string' ? e.source : e.source.id;
    const tid = typeof e.target === 'string' ? e.target : e.target.id;
    const u = nodeIndexById.get(sid);
    const v = nodeIndexById.get(tid);
    if (u === undefined || v === undefined) continue;
    edgeSources[validRelEdges] = u;
    edgeTargets[validRelEdges] = v;
    edgeTypes[validRelEdges] = RELATION_CATEGORY_TO_TYPE[e.category] ?? 6;
    validRelEdges++;
  }
  const graph = prepareGraph(
    allNodes.length,
    {
      sources: edgeSources.subarray(0, validRelEdges),
      targets: edgeTargets.subarray(0, validRelEdges),
      types: edgeTypes.subarray(0, validRelEdges),
    },
    { directed: false }
  );
  const tGraph1 = performance.now();

  // 5. Cold Phase: WorkerSlab columnar directory
  const tSlab0 = performance.now();
  const slabRows = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = characters[i];
    slabRows[i] = {
      idx: i,
      name: c.name,
      alignment: c.alignment === 'Good' ? 'Hero' : c.alignment === 'Bad' ? 'Villain' : 'Neutral',
      universe: c.universe || 'Unknown',
      cluster: c.clusterName || 'Unclustered',
      debutYear: c.debutYear ?? 0,
      degree: c.degree || 0,
    };
  }
  const packed = packRows(DIRECTORY_SCHEMA, slabRows);
  const directorySlab = openSlab(packed.descriptor);
  const tSlab1 = performance.now();

  // 6. Cold Phase: PreTimeline (6-level LOD mipmap across 8 DC continuity lanes)
  const tTime0 = performance.now();
  const spans: Array<{ lane: number; start: number; end: number; colorId: number }> = [];
  const spanNodeIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = characters[i];
    if (c.debutYear == null || c.debutYear < 1935 || c.debutYear > 2026) continue;
    const lane = getTimelineLane(c.universe);
    const colorId = c.alignment === 'Good' ? 0 : c.alignment === 'Bad' ? 1 : 2;
    // Give higher-degree icons a slightly wider presence span so iconic eras stand out when zoomed in
    const spanLen = Math.min(2.4, 0.35 + Math.log1p(c.degree || 0) * 0.32);
    spans.push({
      lane,
      start: c.debutYear,
      end: Math.min(2026.9, c.debutYear + spanLen),
      colorId,
    });
    spanNodeIndices.push(i);
  }
  const timeline = prepareTimeline(spans, TIMELINE_LANES.length, { baseBuckets: 512 });
  const timelineSpanToNodeIdx = Int32Array.from(spanNodeIndices);
  const tTime1 = performance.now();

  const totalPrepareMs =
    (tFacet1 - tFacet0) +
    (tGrepChar1 - tGrepChar0) +
    (tGrepEdge1 - tGrepEdge0) +
    (tGraph1 - tGraph0) +
    (tSlab1 - tSlab0) +
    (tTime1 - tTime0);

  return {
    dataset,
    characters,
    organizations,
    allNodes,
    allEdges,
    relEdges,
    affilEdges,
    clusters,
    nodeById,
    charIndexById,
    nodeIndexById,
    neighborsById,
    facetIndex,
    facetOut,
    activeFacetMask: null,
    charMaskWords,
    universeLabels,
    clusterLabels,
    clusterIds,
    statusLabels,
    identityLabels,
    charGrep,
    charGrepOut,
    charGrepMask,
    combinedMask,
    edgeGrep,
    edgeGrepOut,
    graph,
    directorySlab,
    timeline,
    timelineSpanToNodeIdx,
    telemetry: {
      fetchMs: tFetch1 - tFetch0,
      hydrateMs: tHyd1 - tHyd0,
      preFacetMs: tFacet1 - tFacet0,
      preGrepCharMs: tGrepChar1 - tGrepChar0,
      preGrepEdgeMs: tGrepEdge1 - tGrepEdge0,
      preGraphMs: tGraph1 - tGraph0,
      workerSlabMs: tSlab1 - tSlab0,
      preTimelineMs: tTime1 - tTime0,
      totalPrepareMs,
      lastFacetQueryMs: 0,
      lastGrepQueryMs: 0,
      lastPathQueryMs: 0,
      lastSlabSortMs: 0,
      lastHitTestMs: 0,
      lastLabelPlaceMs: 0,
      lastDagLayoutMs: 0,
      lastTimelineQueryMs: 0,
    },
  };
}

/** Hot Phase: Run PreFacet cross-filter and return the matched final bitmask Uint32Array */
export interface FacetQueryState {
  alignmentMask: number;
  universeMask: number;
  clusterMask: number;
  eraMask: number;
  statusMask: number;
  identityMask: number;
  yearRange: [number, number] | null;
  degreeRange: [number, number] | null;
}

export interface FacetQueryResult {
  out: FacetOutput;
  /** Raw final bitmask from PreFacet (always populated). */
  finalMask: Uint32Array;
  /** Active bitmask for direct passthrough to PreHit / PreLabel / PreBatch2D, or null when unfiltered. */
  facetMask: Uint32Array | null;
  /** True when at least one facet filter is active. */
  isFiltered: boolean;
}

export function createEmptyFacetQuery(): FacetQueryState {
  return {
    alignmentMask: 0,
    universeMask: 0,
    clusterMask: 0,
    eraMask: 0,
    statusMask: 0,
    identityMask: 0,
    yearRange: null,
    degreeRange: null,
  };
}

export function hasActiveFacets(q: FacetQueryState): boolean {
  return (
    q.alignmentMask !== 0 ||
    q.universeMask !== 0 ||
    q.clusterMask !== 0 ||
    q.eraMask !== 0 ||
    q.statusMask !== 0 ||
    q.identityMask !== 0 ||
    q.yearRange !== null ||
    q.degreeRange !== null
  );
}

export function runFacetQuery(
  store: PreSuiteStore,
  q: FacetQueryState
): FacetQueryResult {
  const t0 = performance.now();
  const out = queryFacets(
    store.facetIndex,
    {
      cats: [
        q.alignmentMask,
        q.universeMask,
        q.clusterMask,
        q.eraMask,
        q.statusMask,
        q.identityMask,
      ],
      ranges: [q.yearRange, q.degreeRange],
    },
    store.facetOut
  );
  store.telemetry.lastFacetQueryMs = performance.now() - t0;
  const finalMask = store.facetIndex._prefixMasks[store.facetIndex.totalDims - 1];
  const isFiltered = hasActiveFacets(q);
  const facetMask = isFiltered ? finalMask : null;
  store.activeFacetMask = facetMask;
  return { out, finalMask, facetMask, isFiltered };
}

/** Convenience accessor for the active PreFacet bitmask (null when unfiltered). */
export function getActiveFacetMask(store: PreSuiteStore): Uint32Array | null {
  return store.activeFacetMask;
}

export function isBitSet(mask: Uint32Array, idx: number): boolean {
  return ((mask[idx >>> 5] >>> (idx & 31)) & 1) !== 0;
}

export interface CharacterMaskSearchResult {
  bitmask: Uint32Array;
  count: number;
  elapsedMs: number;
}

/**
 * Hot Phase: Zero-allocation bitset-native PreGrep character search.
 * Writes ALL matching character indices directly into a reusable Uint32Array bitmask
 * (no 400-match cap, zero Set<number> churn) and optionally intersects with `facetMask`
 * via `andBitmasks`.
 */
export function runCharacterGrepMask(
  store: PreSuiteStore,
  query: string,
  facetMask?: Uint32Array | null,
  outMask?: Uint32Array
): CharacterMaskSearchResult {
  const trimmed = query.trim();
  const targetMask = outMask || store.charGrepMask;
  if (!trimmed) {
    targetMask.fill(0);
    return { bitmask: targetMask, count: 0, elapsedMs: 0 };
  }

  const t0 = performance.now();
  let grepRes: { count: number; bitmask: Uint32Array };
  if (trimmed.length >= 2 && trimmed.startsWith('/') && trimmed.endsWith('/')) {
    const inner = trimmed.slice(1, -1);
    try {
      grepRes = searchRegexToMask(store.charGrep, new RegExp(inner, 'i'), targetMask);
    } catch {
      grepRes = searchSubstringToMask(store.charGrep, trimmed, targetMask);
    }
  } else {
    grepRes = searchSubstringToMask(store.charGrep, trimmed, targetMask);
  }

  let finalRes = grepRes;
  if (facetMask) {
    const combinedDst = outMask || store.combinedMask;
    finalRes = andBitmasks(grepRes.bitmask, facetMask, combinedDst);
  }

  const elapsedMs = performance.now() - t0;
  store.telemetry.lastGrepQueryMs = elapsedMs;
  return {
    bitmask: finalRes.bitmask,
    count: finalRes.count,
    elapsedMs,
  };
}

/** Hot Phase: PreGrep character search (supports /regex/ syntax or fast trigram substring, scores ALL matches) */
export function runCharacterGrep(
  store: PreSuiteStore,
  query: string,
  limit = 24
): { nodes: GraphNode[]; totalMatches: number; mode: string; elapsedMs: number } {
  const trimmed = query.trim();
  if (!trimmed) return { nodes: [], totalMatches: 0, mode: 'empty', elapsedMs: 0 };

  const t0 = performance.now();
  let out: SearchOutput;
  if (trimmed.length >= 2 && trimmed.startsWith('/') && trimmed.endsWith('/')) {
    const inner = trimmed.slice(1, -1);
    try {
      out = searchRegex(store.charGrep, new RegExp(inner, 'i'), store.charGrepOut);
    } catch {
      out = searchSubstring(store.charGrep, trimmed, store.charGrepOut);
    }
  } else {
    out = searchSubstring(store.charGrep, trimmed, store.charGrepOut);
  }
  const elapsedMs = performance.now() - t0;
  store.telemetry.lastGrepQueryMs = elapsedMs;

  const qLower = trimmed.toLowerCase();
  const count = out.count;
  const matches = out.matches;
  const effectiveLimit = Math.min(count, Math.max(0, limit));
  if (effectiveLimit === 0) {
    return { nodes: [], totalMatches: count, mode: out.mode, elapsedMs };
  }

  // Fast bounded top-K insertion when limit is small (scores ALL `count` matches without 400-match cap)
  if (effectiveLimit <= 64) {
    const topNodes: GraphNode[] = [];
    const topScores: number[] = [];
    let minScore = -Infinity;

    for (let i = 0; i < count; i++) {
      const node = store.characters[matches[i]];
      const nameLower = node.name.toLowerCase();
      let score = (node.degree || 0) * 1.2;
      if (nameLower === qLower) score += 2000;
      else if (nameLower.startsWith(qLower)) score += 900;
      else if (nameLower.includes(qLower)) score += 350;

      if (topNodes.length < effectiveLimit || score > minScore) {
        let pos = topScores.length;
        if (pos === effectiveLimit) pos--;
        while (pos > 0 && topScores[pos - 1] < score) {
          topScores[pos] = topScores[pos - 1];
          topNodes[pos] = topNodes[pos - 1];
          pos--;
        }
        topScores[pos] = score;
        topNodes[pos] = node;
        if (topScores.length === effectiveLimit) {
          minScore = topScores[effectiveLimit - 1];
        }
      }
    }

    return {
      nodes: topNodes,
      totalMatches: count,
      mode: out.mode,
      elapsedMs,
    };
  }

  // Full ranking across all `count` matches
  const scored = new Array<{ node: GraphNode; score: number }>(count);
  for (let i = 0; i < count; i++) {
    const node = store.characters[matches[i]];
    const nameLower = node.name.toLowerCase();
    let score = (node.degree || 0) * 1.2;
    if (nameLower === qLower) score += 2000;
    else if (nameLower.startsWith(qLower)) score += 900;
    else if (nameLower.includes(qLower)) score += 350;
    scored[i] = { node, score };
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    nodes: scored.slice(0, effectiveLimit).map((s) => s.node),
    totalMatches: count,
    mode: out.mode,
    elapsedMs,
  };
}

/** Hot Phase: PreGrep relationship search */
export function runEdgeGrep(
  store: PreSuiteStore,
  query: string,
  limit = 40
): { edges: GraphEdge[]; totalMatches: number; mode: string; elapsedMs: number } {
  const trimmed = query.trim();
  if (!trimmed) return { edges: [], totalMatches: 0, mode: 'empty', elapsedMs: 0 };

  const t0 = performance.now();
  let out: SearchOutput;
  if (trimmed.length >= 2 && trimmed.startsWith('/') && trimmed.endsWith('/')) {
    const inner = trimmed.slice(1, -1);
    try {
      out = searchRegex(store.edgeGrep, new RegExp(inner, 'i'), store.edgeGrepOut);
    } catch {
      out = searchSubstring(store.edgeGrep, trimmed, store.edgeGrepOut);
    }
  } else {
    out = searchSubstring(store.edgeGrep, trimmed, store.edgeGrepOut);
  }
  const elapsedMs = performance.now() - t0;
  store.telemetry.lastGrepQueryMs = elapsedMs;

  const res: GraphEdge[] = [];
  const lim = Math.min(out.count, limit);
  for (let i = 0; i < lim; i++) {
    res.push(store.relEdges[out.matches[i]]);
  }
  return { edges: res, totalMatches: out.count, mode: out.mode, elapsedMs };
}

/** Hot Phase: WorkerSlab O(N) Radix / Columnar Sort */
export function sortDirectorySlab(
  store: PreSuiteStore,
  column: DirectorySortColumn,
  direction: SortDirection
): Uint32Array {
  const t0 = performance.now();
  const order = sortSlabByColumn(store.directorySlab, column, direction);
  store.telemetry.lastSlabSortMs = performance.now() - t0;
  return order;
}

/** O(1) connected-component check via PreGraph compId */
export function areNodesConnected(store: PreSuiteStore, startId: string, endId: string): boolean {
  const u = store.nodeIndexById.get(startId);
  const v = store.nodeIndexById.get(endId);
  if (u === undefined || v === undefined) return false;
  return areConnected(store.graph, u, v);
}

/**
 * Shortest path (Six Degrees) via PreGraph flat-CSR Bidirectional BFS
 * with O(1) `compId` early-reject and optional category & node-bitmask filters.
 */
export function findShortestPath(
  store: PreSuiteStore,
  startId: string,
  endId: string,
  allowedCategories?: Set<RelationCategory>,
  nodeMask?: Uint32Array | null
): { nodeIds: string[]; edges: GraphEdge[] } | null {
  if (startId === endId) return { nodeIds: [startId], edges: [] };

  const src = store.nodeIndexById.get(startId);
  const dst = store.nodeIndexById.get(endId);
  if (src === undefined || dst === undefined) return null;

  const t0 = performance.now();
  // O(1) connected-component early-reject guard
  if (!areConnected(store.graph, src, dst)) {
    store.telemetry.lastPathQueryMs = performance.now() - t0;
    return null;
  }

  const edgeTypeMask = categoriesToEdgeTypeMask(allowedCategories);
  if (edgeTypeMask === 0) {
    store.telemetry.lastPathQueryMs = performance.now() - t0;
    return null;
  }

  const res = shortestPath(store.graph, src, dst, {
    edgeTypeMask,
    nodeMask: nodeMask ?? null,
  });
  store.telemetry.lastPathQueryMs = performance.now() - t0;

  if (!res.found || res.length === 0) return null;

  const pathLen = res.length;
  const nodeIds = new Array<string>(pathLen);
  for (let i = 0; i < pathLen; i++) {
    nodeIds[i] = store.allNodes[res.path[i]].id;
  }

  const edges = new Array<GraphEdge>(Math.max(0, pathLen - 1));
  for (let i = 0; i < pathLen - 1; i++) {
    const uId = nodeIds[i];
    const vId = nodeIds[i + 1];
    const neighbors = store.neighborsById.get(uId);
    let matchedEdge: GraphEdge | null = null;
    if (neighbors) {
      for (let j = 0; j < neighbors.length; j++) {
        const nb = neighbors[j];
        if (nb.node.id !== vId) continue;
        if (allowedCategories && !allowedCategories.has(nb.edge.category)) continue;
        matchedEdge = nb.edge;
        break;
      }
    }
    if (!matchedEdge) return null;
    edges[i] = matchedEdge;
  }

  return { nodeIds, edges };
}

/** Uniform unbiased random picker using Web Crypto API */
export function pickUniformRandomNode(nodes: GraphNode[], excludeId?: string | null): GraphNode | null {
  if (nodes.length === 0) return null;
  if (nodes.length === 1) return nodes[0];
  const buf = new Uint32Array(1);
  for (let attempt = 0; attempt < 6; attempt++) {
    crypto.getRandomValues(buf);
    const idx = buf[0] % nodes.length;
    if (nodes[idx].id !== excludeId) return nodes[idx];
  }
  return nodes[0];
}

/** Lazy-loaded full dossier cache from dc_profiles.json */
let profilesPromise: Promise<Record<string, CharacterProfilePatch>> | null = null;
let profilesCache: Record<string, CharacterProfilePatch> | null = null;

export async function loadCharacterProfile(id: string): Promise<CharacterProfilePatch | null> {
  if (profilesCache) return profilesCache[id] ?? null;
  if (!profilesPromise) {
    profilesPromise = fetch(`${import.meta.env.BASE_URL}data/dc_profiles.json`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => {
        profilesCache = data as Record<string, CharacterProfilePatch>;
        return profilesCache;
      })
      .catch(() => {
        profilesCache = {};
        return profilesCache;
      });
  }
  const map = await profilesPromise;
  return map[id] ?? null;
}
