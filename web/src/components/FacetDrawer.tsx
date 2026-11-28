import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Filter,
  RotateCcw,
  Route,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { FacetOutput } from 'pre-suite/prefacet';
import { WingSpine } from './esoteric/Primitives';
import {
  ALIGNMENT_META,
  CATEGORY_META,
  type GraphNode,
  type RelationCategory,
} from '../types/graph';
import {
  ERA_LABELS,
  findShortestPath,
  hasActiveFacets,
  runCharacterGrep,
  type FacetQueryState,
  type PreSuiteStore,
} from '../engine/dataStore';

interface FacetDrawerProps {
  store: PreSuiteStore;
  open: boolean;
  onToggleOpen: () => void;
  facets: FacetQueryState;
  facetOut: FacetOutput;
  onChangeFacets: (next: FacetQueryState) => void;
  onResetFacets: () => void;
  activeCategories: Set<RelationCategory>;
  onToggleCategory: (cat: RelationCategory) => void;
  onSetPathResult: (res: { nodeIds: string[]; edges: any[] } | null) => void;
  pathResult: { nodeIds: string[]; edges: any[] } | null;
  onSelectNode: (node: GraphNode) => void;
}

const ALL_CATEGORIES: RelationCategory[] = [
  'familial',
  'friendship',
  'romantic',
  'mentorship',
  'rivalry',
  'affiliation',
  'other',
];

function toggleBit(mask: number, bit: number): number {
  return mask ^ (1 << bit);
}

function isBitOn(mask: number, bit: number): boolean {
  return ((mask >>> bit) & 1) !== 0;
}

export const FacetDrawer: React.FC<FacetDrawerProps> = ({
  store,
  open,
  onToggleOpen,
  facets,
  facetOut,
  onChangeFacets,
  onResetFacets,
  activeCategories,
  onToggleCategory,
  onSetPathResult,
  pathResult,
  onSelectNode,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    alignment: true,
    ranges: true,
    clusters: true,
    universes: false,
    eras: false,
    relationships: false,
    pathfinder: false,
  });

  const [pathFromQuery, setPathFromQuery] = useState('');
  const [pathToQuery, setPathToQuery] = useState('');
  const [pathFromNode, setPathFromNode] = useState<GraphNode | null>(null);
  const [pathToNode, setPathToNode] = useState<GraphNode | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);

  const fromSuggestions = useMemo(
    () => (pathFromQuery.trim() && !pathFromNode ? runCharacterGrep(store, pathFromQuery, 5).nodes : []),
    [store, pathFromQuery, pathFromNode]
  );
  const toSuggestions = useMemo(
    () => (pathToQuery.trim() && !pathToNode ? runCharacterGrep(store, pathToQuery, 5).nodes : []),
    [store, pathToQuery, pathToNode]
  );

  const activeCount = useMemo(() => {
    let c = 0;
    if (facets.alignmentMask) c++;
    if (facets.universeMask) c++;
    if (facets.clusterMask) c++;
    if (facets.eraMask) c++;
    if (facets.statusMask) c++;
    if (facets.identityMask) c++;
    if (facets.yearRange) c++;
    if (facets.degreeRange) c++;
    return c;
  }, [facets]);

  if (!open) {
    return (
      <WingSpine
        side="left"
        label="Filters"
        badge={activeCount > 0 ? activeCount : '◆'}
        icon={<Filter className="h-3.5 w-3.5" />}
        onClick={onToggleOpen}
        title="Open Filters (F)"
      />
    );
  }

  const dimOff = store.facetIndex.dimOffsets;
  const counts = facetOut.facetCounts;
  const yearHist = facetOut.histograms[0];
  const maxYearBin = yearHist ? Math.max(1, ...Array.from(yearHist)) : 1;

  const toggleSec = (k: string) => setExpanded((prev) => ({ ...prev, [k]: !prev[k] }));

  const handleFindPath = () => {
    setPathError(null);
    const a = pathFromNode || runCharacterGrep(store, pathFromQuery, 1).nodes[0];
    const b = pathToNode || runCharacterGrep(store, pathToQuery, 1).nodes[0];
    if (!a || !b) {
      setPathError('Pick both a starting and ending character.');
      return;
    }
    const res = findShortestPath(store, a.id, b.id, activeCategories);
    if (!res) {
      setPathError(`No path found between ${a.name} and ${b.name}.`);
      onSetPathResult(null);
    } else {
      onSetPathResult(res);
      onSelectNode(a);
    }
  };

  return (
    <aside
      aria-label="Character filters"
      className="z-20 flex h-full w-72 shrink-0 flex-col border-r border-[#d4a853]/25 bg-[#0b0a12]/96"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#d4a853]/20 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#d4a853]" aria-hidden="true" />
          <h2 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-[#f2ebdc]">
            Filters
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {hasActiveFacets(facets) && (
            <button
              type="button"
              onClick={onResetFacets}
              className="flex items-center gap-1 rounded-[2px] border border-[#d4a853]/30 px-2 py-0.5 text-[11px] text-[#edd08a] hover:bg-[#d4a853]/15"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            className="p-1 text-[#847a68] hover:text-[#f2ebdc]"
            aria-label="Hide filters"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live Match Summary */}
      <div
        aria-live="polite"
        className="border-b border-[#d4a853]/15 bg-[#12101c]/75 px-3 py-1.5 text-[11px] text-[#bfb49e]"
      >
        Showing{' '}
        <strong className="font-mono-tech text-[#edd08a]">{facetOut.total.toLocaleString()}</strong> of{' '}
        {store.characters.length.toLocaleString()} characters
      </div>

      {/* Filter Sections */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {/* 1. Alignment */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('alignment')}
            aria-expanded={expanded.alignment}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Alignment
            </span>
            {expanded.alignment ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.alignment && (
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(['Good', 'Bad', 'Neutral'] as const).map((al, bit) => {
                const active = isBitOn(facets.alignmentMask, bit);
                const cnt = counts[dimOff[0] + bit];
                const meta = ALIGNMENT_META[al];
                return (
                  <button
                    key={al}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeFacets({ ...facets, alignmentMask: toggleBit(facets.alignmentMask, bit) })
                    }
                    className={`flex flex-col items-start rounded-[2px] border px-2 py-1.5 text-left transition ${
                      active
                        ? 'border-[#edd08a]/70 bg-[#d4a853]/18 text-[#f2ebdc]'
                        : 'border-[#d4a853]/15 bg-[#0b0a12] text-[#bfb49e] hover:border-[#d4a853]/40'
                    }`}
                  >
                    <span className="text-[11px] font-medium" style={{ color: meta.color }}>
                      {meta.label}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#bfb49e]">
                      {cnt.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. Debut Year & Popularity */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('ranges')}
            aria-expanded={expanded.ranges}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Debut Year & Connections
            </span>
            {expanded.ranges ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.ranges && (
            <div className="mt-2.5 space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-[#bfb49e]">
                  <span>Debut Year</span>
                  <span className="font-mono-tech text-[#edd08a]">
                    {facets.yearRange ? `${facets.yearRange[0]}–${facets.yearRange[1]}` : '1935–2026'}
                  </span>
                </div>
                {yearHist && (
                  <div
                    className="flex h-10 items-end gap-[2px] border-b border-[#d4a853]/20 pb-0.5"
                    role="group"
                    aria-label="Filter by debut year period"
                  >
                    {Array.from(yearHist).map((val, idx) => {
                      const yr0 = Math.round(1934 + (idx * 92) / yearHist.length);
                      const yr1 = Math.round(1934 + ((idx + 1) * 92) / yearHist.length);
                      const inRange =
                        !facets.yearRange || (yr1 >= facets.yearRange[0] && yr0 <= facets.yearRange[1]);
                      const hPct = Math.max(6, Math.round((val / maxYearBin) * 100));
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            onChangeFacets({
                              ...facets,
                              yearRange:
                                facets.yearRange &&
                                facets.yearRange[0] === yr0 &&
                                facets.yearRange[1] === yr1
                                  ? null
                                  : [yr0, yr1],
                            })
                          }
                          aria-label={`${yr0} to ${yr1}: ${val.toLocaleString()} characters`}
                          title={`${yr0}–${yr1}: ${val.toLocaleString()} characters`}
                          className={`flex-1 transition ${
                            inRange ? 'bg-[#d4a853]/75 hover:bg-[#edd08a]' : 'bg-[#d4a853]/18'
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                      );
                    })}
                  </div>
                )}
                <div className="mt-1.5">
                  <input
                    type="range"
                    min={1935}
                    max={2026}
                    value={facets.yearRange ? facets.yearRange[0] : 1935}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      const hi = facets.yearRange ? Math.max(v, facets.yearRange[1]) : 2026;
                      onChangeFacets({ ...facets, yearRange: v <= 1935 && hi >= 2026 ? null : [v, hi] });
                    }}
                    className="w-full"
                    aria-label="Earliest debut year"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-[#bfb49e]">
                  <span>Minimum Connections</span>
                  <span className="font-mono-tech text-[#edd08a]">
                    {facets.degreeRange ? `${facets.degreeRange[0]}+` : 'Any'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={facets.degreeRange ? facets.degreeRange[0] : 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onChangeFacets({ ...facets, degreeRange: v === 0 ? null : [v, 300] });
                  }}
                  className="w-full"
                  aria-label="Minimum number of connections"
                />
              </div>
            </div>
          )}
        </section>

        {/* 3. Story Groups */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('clusters')}
            aria-expanded={expanded.clusters}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Story Groups
            </span>
            {expanded.clusters ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.clusters && (
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
              {store.clusterLabels.map((label, bit) => {
                const active = isBitOn(facets.clusterMask, bit);
                const cnt = counts[dimOff[2] + bit];
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeFacets({ ...facets, clusterMask: toggleBit(facets.clusterMask, bit) })
                    }
                    className={`flex w-full items-center justify-between rounded-[2px] border px-2 py-1 text-left text-[11px] transition ${
                      active
                        ? 'border-[#edd08a]/65 bg-[#d4a853]/18 text-[#edd08a]'
                        : 'border-transparent text-[#bfb49e] hover:bg-[#1b1829] hover:text-[#f2ebdc]'
                    }`}
                  >
                    <span className="truncate pr-2">{label}</span>
                    <span className="font-mono-tech shrink-0 text-[10px] text-[#847a68]">
                      {cnt.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. Universes */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('universes')}
            aria-expanded={expanded.universes}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Universes
            </span>
            {expanded.universes ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.universes && (
            <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
              {store.universeLabels.map((label, bit) => {
                const active = isBitOn(facets.universeMask, bit);
                const cnt = counts[dimOff[1] + bit];
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeFacets({ ...facets, universeMask: toggleBit(facets.universeMask, bit) })
                    }
                    className={`flex w-full items-center justify-between rounded-[2px] border px-2 py-1 text-left text-[11px] transition ${
                      active
                        ? 'border-[#edd08a]/65 bg-[#d4a853]/18 text-[#edd08a]'
                        : 'border-transparent text-[#bfb49e] hover:bg-[#1b1829] hover:text-[#f2ebdc]'
                    }`}
                  >
                    <span className="truncate pr-2">{label}</span>
                    <span className="font-mono-tech shrink-0 text-[10px] text-[#847a68]">
                      {cnt.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 5. Comic Eras */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('eras')}
            aria-expanded={expanded.eras}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Comic Eras
            </span>
            {expanded.eras ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.eras && (
            <div className="mt-2 space-y-1">
              {ERA_LABELS.map((era, bit) => {
                const active = isBitOn(facets.eraMask, bit);
                const cnt = counts[dimOff[3] + bit];
                return (
                  <button
                    key={era.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeFacets({ ...facets, eraMask: toggleBit(facets.eraMask, bit) })
                    }
                    className={`flex w-full items-center justify-between rounded-[2px] border px-2 py-1 text-left text-[11px] transition ${
                      active
                        ? 'border-[#edd08a]/65 bg-[#d4a853]/18 text-[#edd08a]'
                        : 'border-transparent text-[#bfb49e] hover:bg-[#1b1829] hover:text-[#f2ebdc]'
                    }`}
                  >
                    <span>
                      {era.label} <span className="text-[10px] text-[#847a68]">({era.years})</span>
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#847a68]">
                      {cnt.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 6. Connection Types */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('relationships')}
            aria-expanded={expanded.relationships}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Connection Types
            </span>
            {expanded.relationships ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.relationships && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ALL_CATEGORIES.map((cat) => {
                const meta = CATEGORY_META[cat];
                const on = activeCategories.has(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onToggleCategory(cat)}
                    className={`flex items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] transition ${
                      on ? 'text-[#f2ebdc]' : 'border-[#d4a853]/15 bg-[#0b0a12] text-[#847a68] opacity-60'
                    }`}
                    style={
                      on
                        ? { borderColor: meta.border, backgroundColor: meta.bg }
                        : undefined
                    }
                  >
                    <span style={{ color: meta.color }} aria-hidden="true">
                      {meta.glyph}
                    </span>
                    <span>{meta.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 7. Find Connection Path */}
        <section className="cn-inset-plate p-2.5">
          <button
            type="button"
            onClick={() => toggleSec('pathfinder')}
            aria-expanded={expanded.pathfinder}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
              Find Path Between Two Characters
            </span>
            {expanded.pathfinder ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#847a68]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#847a68]" />
            )}
          </button>
          {expanded.pathfinder && (
            <div className="mt-2 space-y-2">
              <div className="relative">
                <input
                  type="text"
                  value={pathFromNode ? pathFromNode.name : pathFromQuery}
                  onChange={(e) => {
                    setPathFromNode(null);
                    setPathFromQuery(e.target.value);
                  }}
                  placeholder="First character (e.g. Batman)"
                  aria-label="First character"
                  className="w-full border border-[#d4a853]/25 bg-[#0b0a12] px-2 py-1.5 text-[11px] text-[#f2ebdc] placeholder-[#847a68] focus:border-[#edd08a]/70 focus:outline-none"
                />
                {fromSuggestions.length > 0 && (
                  <div className="cn-plate absolute right-0 left-0 z-30 mt-0.5 max-h-32 overflow-y-auto">
                    {fromSuggestions.map((nd) => (
                      <button
                        key={nd.id}
                        type="button"
                        onClick={() => {
                          setPathFromNode(nd);
                          setPathFromQuery(nd.name);
                        }}
                        className="block w-full truncate px-2 py-1 text-left text-[11px] text-[#f2ebdc] hover:bg-[#1b1829]"
                      >
                        {nd.name} <span className="text-[10px] text-[#847a68]">({nd.universe})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <input
                  type="text"
                  value={pathToNode ? pathToNode.name : pathToQuery}
                  onChange={(e) => {
                    setPathToNode(null);
                    setPathToQuery(e.target.value);
                  }}
                  placeholder="Second character (e.g. Darkseid)"
                  aria-label="Second character"
                  className="w-full border border-[#d4a853]/25 bg-[#0b0a12] px-2 py-1.5 text-[11px] text-[#f2ebdc] placeholder-[#847a68] focus:border-[#edd08a]/70 focus:outline-none"
                />
                {toSuggestions.length > 0 && (
                  <div className="cn-plate absolute right-0 left-0 z-30 mt-0.5 max-h-32 overflow-y-auto">
                    {toSuggestions.map((nd) => (
                      <button
                        key={nd.id}
                        type="button"
                        onClick={() => {
                          setPathToNode(nd);
                          setPathToQuery(nd.name);
                        }}
                        className="block w-full truncate px-2 py-1 text-left text-[11px] text-[#f2ebdc] hover:bg-[#1b1829]"
                      >
                        {nd.name} <span className="text-[10px] text-[#847a68]">({nd.universe})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleFindPath}
                  className="flex flex-1 items-center justify-center gap-1 rounded-[2px] border border-[#d4a853]/45 bg-[#d4a853]/18 py-1.5 text-[11px] text-[#edd08a] hover:bg-[#d4a853]/28"
                >
                  <Route className="h-3.5 w-3.5" aria-hidden="true" />
                  Find Path
                </button>
                {pathResult && (
                  <button
                    type="button"
                    onClick={() => onSetPathResult(null)}
                    className="rounded-[2px] border border-[#d4a853]/25 px-2 py-1.5 text-[11px] text-[#bfb49e] hover:text-[#f2ebdc]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {pathError && (
                <div role="alert" className="text-[11px] text-[#f08b8b]">
                  {pathError}
                </div>
              )}

              {pathResult && (
                <div className="space-y-1 border-t border-[#d4a853]/18 pt-2">
                  <div className="font-mono-tech text-[11px] text-[#edd08a]">
                    {pathResult.edges.length} step{pathResult.edges.length === 1 ? '' : 's'} apart:
                  </div>
                  {pathResult.nodeIds.map((nid, idx) => {
                    const nd = store.nodeById.get(nid);
                    if (!nd) return null;
                    return (
                      <button
                        key={nid}
                        type="button"
                        onClick={() => onSelectNode(nd)}
                        className="block w-full truncate text-left text-[11px] text-[#f2ebdc] hover:text-[#edd08a]"
                      >
                        {idx + 1}. {nd.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
