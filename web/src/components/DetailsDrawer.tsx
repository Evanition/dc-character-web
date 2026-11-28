import React, { useMemo, useRef, useState } from 'react';
import { prepareScroll, getVisibleWindow } from 'pre-suite/prescroll';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ExternalLink,
  GitFork,
  Link2,
  Network,
  Share2,
  Star,
  User,
  X,
} from 'lucide-react';
import { EmptyOmen, WingSpine } from './esoteric/Primitives';
import {
  ALIGNMENT_META,
  CATEGORY_META,
  type GraphNode,
  type RelationCategory,
} from '../types/graph';
import type { PreSuiteStore } from '../engine/dataStore';

interface DetailsDrawerProps {
  store: PreSuiteStore;
  open: boolean;
  onToggleOpen: () => void;
  selectedNode: GraphNode | null;
  onSelectNode: (node: GraphNode) => void;
  onOpenDossier: (node: GraphNode) => void;
  onFilterByCluster: (clusterId: string) => void;
  onSwitchToDag: () => void;
  showAllFocusedLines: boolean;
  onToggleAllFocusedLines: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  isFavorite: boolean;
  onToggleFavorite: (nodeId: string) => void;
  favorites: GraphNode[];
}

const ROW_HEIGHT = 48;

export const DetailsDrawer: React.FC<DetailsDrawerProps> = ({
  store,
  open,
  onToggleOpen,
  selectedNode,
  onSelectNode,
  onOpenDossier,
  onFilterByCluster,
  onSwitchToDag,
  showAllFocusedLines,
  onToggleAllFocusedLines,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  isFavorite,
  onToggleFavorite,
  favorites,
}) => {
  const [catFilter, setCatFilter] = useState<RelationCategory | 'all'>('all');
  const [copied, setCopied] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const listViewportRef = useRef<HTMLDivElement | null>(null);

  const neighbors = useMemo(() => {
    if (!selectedNode) return [];
    const raw = store.neighborsById.get(selectedNode.id) || [];
    if (catFilter === 'all') return raw;
    return raw.filter((nb) => nb.edge.category === catFilter);
  }, [store, selectedNode, catFilter]);

  const scrollPrep = useMemo(() => {
    const heights = new Float64Array(neighbors.length);
    heights.fill(ROW_HEIGHT);
    return prepareScroll(heights);
  }, [neighbors.length]);

  const win = useMemo(() => {
    return getVisibleWindow(scrollPrep, scrollTop, 360, 4);
  }, [scrollPrep, scrollTop]);

  if (!open) {
    return (
      <WingSpine
        side="right"
        label={selectedNode ? selectedNode.name : 'Character Details'}
        badge={selectedNode ? selectedNode.degree || 0 : '◆'}
        icon={<User className="h-3.5 w-3.5" />}
        onClick={onToggleOpen}
        title="Open Character Details"
      />
    );
  }

  const handleShare = () => {
    if (!selectedNode) return;
    const url = `${window.location.origin}${window.location.pathname}#character/${encodeURIComponent(selectedNode.id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <aside
      aria-label="Character details"
      className="z-20 flex h-full w-80 shrink-0 flex-col border-l border-[#d4a853]/25 bg-[#0b0a12]/96"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#d4a853]/20 px-3 py-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={onGoBack}
            className="rounded-[2px] border border-[#d4a853]/20 p-1 text-[#bfb49e] disabled:opacity-30 hover:text-[#edd08a]"
            title="Previous character (Alt+Left)"
            aria-label="Previous character"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canGoForward}
            onClick={onGoForward}
            className="rounded-[2px] border border-[#d4a853]/20 p-1 text-[#bfb49e] disabled:opacity-30 hover:text-[#edd08a]"
            title="Next character (Alt+Right)"
            aria-label="Next character"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <h2 className="font-display ml-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-[#f2ebdc]">
            Details
          </h2>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          className="p-1 text-[#847a68] hover:text-[#f2ebdc]"
          aria-label="Hide character details"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!selectedNode ? (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <EmptyOmen
            title="Pick a Character"
            subtitle="Click any dot on the map or use the search bar above to view a character's story and connections."
          />

          {favorites.length > 0 && (
            <div className="cn-inset-plate p-3">
              <div className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#edd08a]">
                Saved Characters
              </div>
              <div className="mt-2 space-y-1">
                {favorites.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => onSelectNode(fav)}
                    className="flex w-full items-center justify-between rounded-[2px] px-2 py-1.5 text-left text-xs text-[#f2ebdc] hover:bg-[#1b1829]"
                  >
                    <span className="truncate">{fav.name}</span>
                    <span className="font-mono-tech text-[10px] text-[#847a68]">{fav.degree || 0}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Summary */}
          <div className="border-b border-[#d4a853]/18 p-3.5">
            <div className="flex items-start gap-3">
              {selectedNode.thumbnail ? (
                <img
                  src={selectedNode.thumbnail}
                  alt={selectedNode.name}
                  className="h-14 w-14 shrink-0 rounded-[2px] border border-[#d4a853]/35 object-cover object-top bg-[#12101c]"
                  loading="lazy"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[2px] border border-[#d4a853]/30 bg-[#12101c] font-display text-lg text-[#d4a853]">
                  {selectedNode.name.charAt(0)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-1">
                  <h3 className="font-display text-sm font-semibold leading-snug text-[#f2ebdc]">
                    {selectedNode.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(selectedNode.id)}
                    aria-pressed={isFavorite}
                    aria-label={isFavorite ? 'Remove from saved characters' : 'Save character'}
                    className={`shrink-0 p-1 transition ${
                      isFavorite ? 'text-[#edd08a]' : 'text-[#847a68] hover:text-[#f2ebdc]'
                    }`}
                    title={isFavorite ? 'Remove bookmark' : 'Save character'}
                  >
                    <Star className={`h-4 w-4 ${isFavorite ? 'fill-[#edd08a]' : ''}`} />
                  </button>
                </div>
                {selectedNode.realName && selectedNode.realName !== selectedNode.name && (
                  <div className="truncate text-xs text-[#bfb49e]">{selectedNode.realName}</div>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] uppercase ${
                      ALIGNMENT_META[selectedNode.alignment]?.badgeClass || ''
                    }`}
                  >
                    {ALIGNMENT_META[selectedNode.alignment]?.label}
                  </span>
                  {selectedNode.universe && (
                    <span className="rounded-[2px] border border-[#d4a853]/20 bg-[#12101c] px-1.5 py-0.5 text-[10px] text-[#bfb49e]">
                      {selectedNode.universe}
                    </span>
                  )}
                  {selectedNode.debutYear && (
                    <span className="font-mono-tech text-[11px] text-[#847a68]">
                      {selectedNode.debutYear}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {selectedNode.clusterName && selectedNode.clusterId && (
              <button
                type="button"
                onClick={() => onFilterByCluster(selectedNode.clusterId!)}
                className="mt-2.5 flex w-full items-center justify-between rounded-[2px] border border-[#d4a853]/22 bg-[#12101c] px-2.5 py-1.5 text-[11px] text-[#bfb49e] transition hover:border-[#edd08a]/50 hover:text-[#edd08a]"
                title="Show only characters in this story group"
              >
                <span className="truncate">Group: {selectedNode.clusterName}</span>
                <span className="shrink-0 pl-2 text-[#d4a853]">Filter →</span>
              </button>
            )}

            {/* Quick Actions */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onOpenDossier(selectedNode)}
                className="flex items-center justify-center gap-1.5 rounded-[2px] border border-[#edd08a]/55 bg-[#d4a853]/18 py-1.5 text-xs font-medium text-[#edd08a] transition hover:bg-[#d4a853]/28"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Full Bio
              </button>
              <button
                type="button"
                onClick={onSwitchToDag}
                className="flex items-center justify-center gap-1.5 rounded-[2px] border border-[#d4a853]/28 bg-[#12101c] py-1.5 text-xs text-[#f2ebdc] transition hover:border-[#edd08a]/50"
              >
                <GitFork className="h-3.5 w-3.5 text-[#d4a853]" aria-hidden="true" />
                Tree View
              </button>
              <button
                type="button"
                onClick={onToggleAllFocusedLines}
                aria-pressed={showAllFocusedLines}
                className={`flex items-center justify-center gap-1.5 rounded-[2px] border py-1 text-[11px] transition ${
                  showAllFocusedLines
                    ? 'border-[#edd08a]/55 bg-[#d4a853]/16 text-[#edd08a]'
                    : 'border-[#d4a853]/20 bg-[#12101c] text-[#bfb49e] hover:text-[#f2ebdc]'
                }`}
              >
                <Network className="h-3 w-3" aria-hidden="true" />
                {showAllFocusedLines ? 'All Lines' : 'Top 24 Lines'}
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="flex items-center justify-center gap-1.5 rounded-[2px] border border-[#d4a853]/20 bg-[#12101c] py-1 text-[11px] text-[#bfb49e] transition hover:text-[#f2ebdc]"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                {copied ? 'Copied!' : 'Share Link'}
              </button>
            </div>
          </div>

          {/* Connections List */}
          <div className="flex flex-1 flex-col overflow-hidden p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f2ebdc]">
                  Connections
                </span>
                <span className="font-mono-tech text-[11px] text-[#edd08a]">
                  {neighbors.length}
                </span>
              </div>
              <a
                href={selectedNode.wikiUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[11px] text-[#bfb49e] hover:text-[#edd08a]"
              >
                Wiki <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>

            {/* Category filter pills */}
            <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Filter connections by type">
              <button
                type="button"
                aria-pressed={catFilter === 'all'}
                onClick={() => setCatFilter('all')}
                className={`rounded-[2px] border px-2 py-0.5 text-[10px] uppercase ${
                  catFilter === 'all'
                    ? 'border-[#edd08a]/60 bg-[#d4a853]/20 text-[#edd08a]'
                    : 'border-[#d4a853]/15 text-[#847a68] hover:text-[#f2ebdc]'
                }`}
              >
                All
              </button>
              {(['familial', 'friendship', 'romantic', 'mentorship', 'rivalry'] as RelationCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={catFilter === cat}
                    onClick={() => setCatFilter(cat)}
                    className={`rounded-[2px] border px-2 py-0.5 text-[10px] uppercase ${
                      catFilter === cat
                        ? 'border-[#edd08a]/60 bg-[#d4a853]/20 text-[#edd08a]'
                        : 'border-[#d4a853]/15 text-[#847a68] hover:text-[#f2ebdc]'
                    }`}
                  >
                    {CATEGORY_META[cat].shortLabel}
                  </button>
                )
              )}
            </div>

            {/* Virtualized List */}
            <div
              ref={listViewportRef}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              className="flex-1 overflow-y-auto pr-1"
            >
              {neighbors.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#847a68]">
                  No connections in this category.
                </div>
              ) : (
                <div
                  className="relative w-full"
                  style={{ height: Math.max(ROW_HEIGHT, scrollPrep.totalHeight) }}
                >
                  {Array.from(
                    { length: Math.max(0, win.endIndex - win.startIndex) },
                    (_, offset) => {
                      const idx = win.startIndex + offset;
                      const nb = neighbors[idx];
                      if (!nb) return null;
                      const meta = CATEGORY_META[nb.edge.category];
                      return (
                        <button
                          key={`${nb.edge.id}-${idx}`}
                          type="button"
                          onClick={() => onSelectNode(nb.node)}
                          style={{
                            position: 'absolute',
                            top: idx * ROW_HEIGHT,
                            left: 0,
                            right: 0,
                            height: ROW_HEIGHT - 4,
                          }}
                          className="flex items-center justify-between gap-2 rounded-[2px] border border-[#d4a853]/14 bg-[#12101c]/80 px-2.5 text-left transition hover:border-[#edd08a]/45 hover:bg-[#1b1829]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#f2ebdc]">
                              {nb.node.name}
                            </div>
                            <div className="flex items-center gap-1.5 truncate text-[11px] text-[#847a68]">
                              <span style={{ color: meta?.color }} aria-hidden="true">
                                {meta?.glyph}
                              </span>
                              <span className="truncate">{nb.edge.label || meta?.shortLabel}</span>
                            </div>
                          </div>
                          <Link2 className="h-3.5 w-3.5 shrink-0 text-[#847a68]" aria-hidden="true" />
                        </button>
                      );
                    }
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
