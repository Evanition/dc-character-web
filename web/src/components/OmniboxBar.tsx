import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  BarChart3,
  Clock,
  Compass,
  Dices,
  HelpCircle,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { AstrolabeCrest, InstrumentTabs } from './esoteric/Primitives';
import { ALIGNMENT_META, CATEGORY_META, type GraphEdge, type GraphNode } from '../types/graph';
import { runCharacterGrep, runEdgeGrep, type PreSuiteStore } from '../engine/dataStore';

export type ActiveView = 'map' | 'timeline' | 'directory' | 'stats';

interface OmniboxBarProps {
  store: PreSuiteStore;
  activeView: ActiveView;
  onViewChange: (view: ActiveView) => void;
  onSelectNode: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
  onSurpriseMe: () => void;
  searchInputRef: React.RefObject<HTMLInputElement>;
  largeLabels: boolean;
  onToggleLargeLabels: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onOpenShortcuts: () => void;
}

export const OmniboxBar: React.FC<OmniboxBarProps> = ({
  store,
  activeView,
  onViewChange,
  onSelectNode,
  onSelectEdge,
  onSurpriseMe,
  searchInputRef,
  largeLabels,
  onToggleLargeLabels,
  highContrast,
  onToggleHighContrast,
  reducedMotion,
  onToggleReducedMotion,
  onOpenShortcuts,
}) => {
  const [query, setQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'characters' | 'relationships'>('characters');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [a11yOpen, setA11yOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
        setA11yOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const charResults = useMemo(() => {
    if (!query.trim() || searchScope !== 'characters') return null;
    return runCharacterGrep(store, query, 14);
  }, [store, query, searchScope]);

  const edgeResults = useMemo(() => {
    if (!query.trim() || searchScope !== 'relationships') return null;
    return runEdgeGrep(store, query, 16);
  }, [store, query, searchScope]);

  const showDropdown = dropdownOpen && query.trim().length > 0;

  return (
    <header
      ref={wrapRef}
      className="z-30 flex h-14 shrink-0 items-center justify-between gap-2.5 border-b border-[#d4a853]/25 bg-[#0b0a12]/96 px-3 backdrop-blur-md"
    >
      {/* Brand */}
      <button
        type="button"
        onClick={() => onViewChange('map')}
        className="flex shrink-0 items-center gap-2.5 text-left transition hover:opacity-90"
        aria-label="DC Character Web home"
      >
        <AstrolabeCrest size={28} />
        <div className="hidden leading-tight md:block">
          <div className="font-display text-xs font-semibold tracking-[0.14em] text-[#f2ebdc]">
            DC CHARACTER WEB
          </div>
          <div className="font-mono-tech text-[10px] tracking-[0.06em] text-[#bfb49e]">
            {store.characters.length.toLocaleString()} DC Characters
          </div>
        </div>
      </button>

      {/* Search Bar */}
      <div className="relative flex-1 max-w-lg">
        <div className="flex items-center border border-[#d4a853]/30 bg-[#12101c] px-2.5 py-1.5 focus-within:border-[#edd08a]/75">
          <Search className="mr-2 h-4 w-4 shrink-0 text-[#d4a853]" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls="omnibox-results"
            aria-autocomplete="list"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder={
              searchScope === 'characters'
                ? 'Search characters (e.g. Batman, Wonder Woman)…'
                : 'Search connections (e.g. mentor, rival, family)…'
            }
            className="w-full bg-transparent text-xs text-[#f2ebdc] placeholder-[#847a68] focus:outline-none"
            aria-label={searchScope === 'characters' ? 'Search DC characters' : 'Search character connections'}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="ml-1 p-0.5 text-[#847a68] hover:text-[#f2ebdc]"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <div
            className="ml-2 flex shrink-0 items-center border-l border-[#d4a853]/20 pl-2 text-[11px]"
            role="group"
            aria-label="Search type"
          >
            <button
              type="button"
              onClick={() => setSearchScope('characters')}
              aria-pressed={searchScope === 'characters'}
              className={`rounded-[2px] px-1.5 py-0.5 transition ${
                searchScope === 'characters'
                  ? 'bg-[#d4a853]/20 text-[#edd08a]'
                  : 'text-[#847a68] hover:text-[#f2ebdc]'
              }`}
            >
              People
            </button>
            <button
              type="button"
              onClick={() => setSearchScope('relationships')}
              aria-pressed={searchScope === 'relationships'}
              className={`rounded-[2px] px-1.5 py-0.5 transition ${
                searchScope === 'relationships'
                  ? 'bg-[#d4a853]/20 text-[#edd08a]'
                  : 'text-[#847a68] hover:text-[#f2ebdc]'
              }`}
            >
              Links
            </button>
          </div>
        </div>

        {/* Search Results Dropdown */}
        {showDropdown && (
          <div
            id="omnibox-results"
            role="listbox"
            className="cn-plate cn-reticle absolute top-full right-0 left-0 z-50 mt-1 max-h-[420px] overflow-y-auto"
          >
            {searchScope === 'characters' && charResults && (
              <>
                <div
                  className="border-b border-[#d4a853]/18 px-3 py-1.5 text-[11px] text-[#bfb49e]"
                  aria-live="polite"
                >
                  {charResults.totalMatches.toLocaleString()} character
                  {charResults.totalMatches === 1 ? '' : 's'} found
                </div>
                {charResults.nodes.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-[#bfb49e]">
                    No characters matched “{query}”. Try another name or alias.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#d4a853]/10">
                    {charResults.nodes.map((nd) => (
                      <li key={nd.id} role="option" aria-selected={false}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectNode(nd);
                            onViewChange('map');
                            setDropdownOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-[#1b1829]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#f2ebdc]">{nd.name}</div>
                            <div className="truncate text-[11px] text-[#847a68]">
                              {nd.universe || 'DC Multiverse'}
                              {nd.debutYear ? ` · ${nd.debutYear}` : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono-tech text-[11px] text-[#bfb49e]">
                              {nd.degree || 0}
                            </span>
                            <span
                              className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] uppercase ${
                                ALIGNMENT_META[nd.alignment]?.badgeClass || ''
                              }`}
                            >
                              {ALIGNMENT_META[nd.alignment]?.label}
                            </span>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {searchScope === 'relationships' && edgeResults && (
              <>
                <div
                  className="border-b border-[#d4a853]/18 px-3 py-1.5 text-[11px] text-[#bfb49e]"
                  aria-live="polite"
                >
                  {edgeResults.totalMatches.toLocaleString()} connection
                  {edgeResults.totalMatches === 1 ? '' : 's'} found
                </div>
                {edgeResults.edges.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-[#bfb49e]">
                    No connections matched “{query}”.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#d4a853]/10">
                    {edgeResults.edges.map((edge) => {
                      const sid = typeof edge.source === 'string' ? edge.source : edge.source.id;
                      const tid = typeof edge.target === 'string' ? edge.target : edge.target.id;
                      const sName = store.nodeById.get(sid)?.name || sid;
                      const tName = store.nodeById.get(tid)?.name || tid;
                      const meta = CATEGORY_META[edge.category];
                      return (
                        <li key={edge.id} role="option" aria-selected={false}>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectEdge(edge);
                              onViewChange('map');
                              setDropdownOpen(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-[#1b1829]"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs text-[#f2ebdc]">
                                {sName} <span className="text-[#d4a853]">→</span> {tName}
                              </div>
                              <div className="truncate text-[11px] text-[#847a68]">
                                {edge.label} {edge.evidence ? `· ${edge.evidence}` : ''}
                              </div>
                            </div>
                            <span
                              className="shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] uppercase"
                              style={{
                                color: meta?.color,
                                borderColor: meta?.border,
                                backgroundColor: meta?.bg,
                              }}
                            >
                              {meta?.shortLabel}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* View Switcher */}
      <nav aria-label="Primary views" className="hidden sm:block">
        <InstrumentTabs<ActiveView>
          size="sm"
          value={activeView}
          onChange={onViewChange}
          options={[
            { id: 'map', label: 'Map', icon: <Compass className="h-3.5 w-3.5" /> },
            { id: 'timeline', label: 'Timeline', icon: <Clock className="h-3.5 w-3.5" /> },
            { id: 'directory', label: 'Directory', icon: <Table2 className="h-3.5 w-3.5" /> },
            { id: 'stats', label: 'Overview', icon: <BarChart3 className="h-3.5 w-3.5" /> },
          ]}
        />
      </nav>

      {/* Quick Actions */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onSurpriseMe}
          className="flex items-center gap-1.5 rounded-[2px] border border-[#d4a853]/40 bg-[#d4a853]/14 px-2.5 py-1.5 text-xs font-medium text-[#edd08a] transition hover:bg-[#d4a853]/25"
          title="Jump to a random character"
        >
          <Dices className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">Surprise Me</span>
        </button>

        {/* Accessibility Settings */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setA11yOpen((v) => !v)}
            aria-expanded={a11yOpen}
            aria-haspopup="dialog"
            className={`rounded-[2px] border p-1.5 transition ${
              largeLabels || highContrast || reducedMotion
                ? 'border-[#edd08a]/60 bg-[#d4a853]/18 text-[#edd08a]'
                : 'border-[#d4a853]/25 bg-[#12101c] text-[#bfb49e] hover:text-[#f2ebdc]'
            }`}
            aria-label="Accessibility and display settings"
            title="Accessibility & display settings"
          >
            <Accessibility className="h-4 w-4" aria-hidden="true" />
          </button>

          {a11yOpen && (
            <div
              role="dialog"
              aria-label="Accessibility settings"
              className="cn-plate cn-reticle absolute top-full right-0 z-50 mt-1.5 w-60 p-3.5 text-xs"
            >
              <div className="font-display mb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#edd08a]">
                Accessibility
              </div>
              <label className="flex cursor-pointer items-center justify-between py-1.5 text-[#f2ebdc]">
                <span>Larger Map Labels</span>
                <input type="checkbox" checked={largeLabels} onChange={onToggleLargeLabels} />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1.5 text-[#f2ebdc]">
                <span>High Contrast Mode</span>
                <input type="checkbox" checked={highContrast} onChange={onToggleHighContrast} />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1.5 text-[#f2ebdc]">
                <span>Reduce Motion</span>
                <input type="checkbox" checked={reducedMotion} onChange={onToggleReducedMotion} />
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenShortcuts}
          className="rounded-[2px] border border-[#d4a853]/25 bg-[#12101c] p-1.5 text-[#bfb49e] transition hover:text-[#edd08a]"
          aria-label="Keyboard shortcuts and help"
          title="Keyboard shortcuts (?)"
        >
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
