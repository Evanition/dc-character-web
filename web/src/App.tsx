import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AstrolabeCrest } from './components/esoteric/Primitives';
import { OmniboxBar, type ActiveView } from './components/OmniboxBar';
import { FacetDrawer } from './components/FacetDrawer';
import { DetailsDrawer } from './components/DetailsDrawer';
import {
  PreGraphCanvas,
  type CanvasLayoutMode,
  type PreGraphCanvasHandle,
} from './components/PreGraphCanvas';
import {
  createEmptyFacetQuery,
  hasActiveFacets,
  isBitSet,
  loadAndPrepareStore,
  pickUniformRandomNode,
  runFacetQuery,
  type FacetQueryState,
  type PreSuiteStore,
} from './engine/dataStore';
import type {
  GraphEdge,
  GraphNode,
  NodeColorMode,
  RelationCategory,
} from './types/graph';

const DirectoryView = lazy(() =>
  import('./components/DirectoryView').then((m) => ({ default: m.DirectoryView }))
);
const TimelineView = lazy(() =>
  import('./components/TimelineView').then((m) => ({ default: m.TimelineView }))
);
const CharacterDossier = lazy(() =>
  import('./components/CharacterDossier').then((m) => ({ default: m.CharacterDossier }))
);
const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);

const DEFAULT_CATEGORIES: RelationCategory[] = [
  'familial',
  'friendship',
  'romantic',
  'mentorship',
  'rivalry',
  'affiliation',
  'other',
];

export default function App() {
  const [store, setStore] = useState<PreSuiteStore | null>(null);
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 0, stage: 'Initializing…' });
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>('map');
  const [dossierNodeId, setDossierNodeId] = useState<string | null>(null);

  const [facets, setFacets] = useState<FacetQueryState>(createEmptyFacetQuery);
  const [activeCategories, setActiveCategories] = useState<Set<RelationCategory>>(
    () => new Set(DEFAULT_CATEGORIES)
  );
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<NodeColorMode>('cluster');
  const [layoutMode, setLayoutMode] = useState<CanvasLayoutMode>('constellation');
  const [showAllFocusedLines, setShowAllFocusedLines] = useState(false);
  const [pathResult, setPathResult] = useState<{ nodeIds: string[]; edges: GraphEdge[] } | null>(null);

  // Navigation history & favorites
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('dc-web-favorites');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Accessibility & UI modals
  const [largeLabels, setLargeLabels] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const canvasRef = useRef<PreGraphCanvasHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Sync accessibility attributes on document root
  useEffect(() => {
    document.documentElement.dataset.highContrast = String(highContrast);
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
  }, [highContrast, reducedMotion]);

  // Persist favorites
  useEffect(() => {
    try {
      localStorage.setItem('dc-web-favorites', JSON.stringify(favoriteIds));
    } catch {
      // ignore
    }
  }, [favoriteIds]);

  // Load dataset & compile all pre-suite indices
  useEffect(() => {
    let alive = true;
    loadAndPrepareStore((loaded, total, stage) => {
      if (alive) setLoadProgress({ loaded, total, stage });
    })
      .then((prepared) => {
        if (!alive) return;
        setStore(prepared);
        // Check initial hash route (#character/<id>)
        const hash = window.location.hash;
        if (hash.startsWith('#character/')) {
          const id = decodeURIComponent(hash.slice('#character/'.length));
          if (prepared.nodeById.has(id)) {
            setSelectedNodeId(id);
            setDossierNodeId(id);
          }
        }
      })
      .catch((err) => {
        if (alive) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  // Listen to browser hash navigation
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#character/')) {
        const id = decodeURIComponent(hash.slice('#character/'.length));
        setDossierNodeId(id);
        setSelectedNodeId(id);
      } else {
        setDossierNodeId(null);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Hot Phase: Run PreFacet cross-filtering
  const facetQueryResult = useMemo(() => {
    if (!store) return null;
    return runFacetQuery(store, facets);
  }, [store, facets]);

  // Compute visible nodes from PreFacet bitmask
  const { visibleNodes, visibleNodeIds } = useMemo(() => {
    if (!store || !facetQueryResult) {
      return { visibleNodes: [] as GraphNode[], visibleNodeIds: new Set<string>() };
    }
    const filtering = hasActiveFacets(facets);
    if (!filtering) {
      const ids = new Set<string>();
      for (let i = 0; i < store.characters.length; i++) ids.add(store.characters[i].id);
      return { visibleNodes: store.characters, visibleNodeIds: ids };
    }

    const mask = facetQueryResult.finalMask;
    const arr: GraphNode[] = [];
    const ids = new Set<string>();
    for (let i = 0; i < store.characters.length; i++) {
      if (isBitSet(mask, i)) {
        arr.push(store.characters[i]);
        ids.add(store.characters[i].id);
      }
    }
    return { visibleNodes: arr, visibleNodeIds: ids };
  }, [store, facetQueryResult, facets]);

  const selectNode = useCallback(
    (node: GraphNode | null, pushHistory = true) => {
      if (!node) {
        setSelectedNodeId(null);
        return;
      }
      setSelectedNodeId(node.id);
      setRightOpen(true);
      setDossierNodeId(null);
      if (window.location.hash.startsWith('#character/')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      if (pushHistory) {
        setHistory((prev) => {
          const next = prev.slice(0, historyIdx + 1);
          if (next[next.length - 1] !== node.id) next.push(node.id);
          setHistoryIdx(next.length - 1);
          return next;
        });
      }
      setTimeout(() => {
        canvasRef.current?.focusNode(node.id);
      }, 30);
    },
    [historyIdx]
  );

  const openDossier = useCallback((node: GraphNode) => {
    setSelectedNodeId(node.id);
    setDossierNodeId(node.id);
    window.location.hash = `character/${encodeURIComponent(node.id)}`;
  }, []);

  const handleSurpriseMe = useCallback(() => {
    const pool = visibleNodes.length > 0 ? visibleNodes : store?.characters || [];
    const pick = pickUniformRandomNode(pool, selectedNodeId);
    if (pick) {
      setActiveView('map');
      selectNode(pick);
    }
  }, [visibleNodes, store, selectedNodeId, selectNode]);

  const handleFilterByCluster = useCallback(
    (clusterId: string) => {
      if (!store) return;
      const macroId = String(clusterId).replace(/-s\d+$/, '');
      const bit = store.clusterIds.indexOf(macroId);
      if (bit < 0) return;
      setFacets((prev) => ({ ...prev, clusterMask: 1 << bit }));
      setActiveView('map');
    },
    [store]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (dossierNodeId) {
          setDossierNodeId(null);
          window.history.replaceState(null, '', window.location.pathname);
        } else if (selectedNodeId) {
          setSelectedNodeId(null);
        }
        return;
      }

      if (typing) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        setShortcutsOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        setLeftOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'c') {
        setColorMode((m) => (m === 'cluster' ? 'alignment' : 'cluster'));
      } else if (e.key.toLowerCase() === 'h') {
        setLayoutMode((m) => (m === 'constellation' ? 'dag' : 'constellation'));
      } else if (e.key.toLowerCase() === 'r') {
        canvasRef.current?.fitView();
      } else if (e.altKey && e.key === 'ArrowLeft' && historyIdx > 0 && store) {
        const nextIdx = historyIdx - 1;
        const nd = store.nodeById.get(history[nextIdx]);
        if (nd) {
          setHistoryIdx(nextIdx);
          selectNode(nd, false);
        }
      } else if (e.altKey && e.key === 'ArrowRight' && historyIdx < history.length - 1 && store) {
        const nextIdx = historyIdx + 1;
        const nd = store.nodeById.get(history[nextIdx]);
        if (nd) {
          setHistoryIdx(nextIdx);
          selectNode(nd, false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOpen, dossierNodeId, selectedNodeId, history, historyIdx, store, selectNode]);

  // Loading Screen
  if (!store) {
    const pct =
      loadProgress.total > 0
        ? Math.min(100, Math.round((loadProgress.loaded / loadProgress.total) * 100))
        : 0;
    const loadedMb = (loadProgress.loaded / (1024 * 1024)).toFixed(1);
    const totalMb = (loadProgress.total / (1024 * 1024)).toFixed(1);

    return (
      <div className="cn-graticule flex h-screen w-screen flex-col items-center justify-center bg-[#050409] p-6 text-center">
        <AstrolabeCrest size={56} spinning />
        <h1 className="font-display mt-5 text-lg font-semibold uppercase tracking-[0.22em] text-[#f2ebdc]">
          DC Character Web
        </h1>
        <p className="mt-1 text-xs text-[#bfb49e]">
          Interactive DC Multiverse Character Explorer
        </p>
        {loadError ? (
          <div className="mt-4 max-w-md border border-[#e05a5a]/50 bg-[#e05a5a]/10 px-4 py-3 text-xs text-[#f08b8b]">
            {loadError}
          </div>
        ) : (
          <div className="mt-5 w-72 space-y-2">
            <div className="h-1.5 w-full overflow-hidden bg-[#12101c]">
              <div
                className="h-full bg-gradient-to-r from-[#d4a853] to-[#5cc8d7] transition-all duration-150"
                style={{ width: `${Math.max(6, pct)}%` }}
              />
            </div>
            <div className="font-mono-tech flex justify-between text-[10px] text-[#847a68]">
              <span>{loadProgress.stage}</span>
              <span>
                {loadProgress.total > 0 ? `${loadedMb} / ${totalMb} MB (${pct}%)` : ''}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }

  const selectedNode = selectedNodeId ? store.nodeById.get(selectedNodeId) || null : null;
  const dossierNode = dossierNodeId ? store.nodeById.get(dossierNodeId) || null : null;
  const favorites = favoriteIds
    .map((id) => store.nodeById.get(id))
    .filter((n): n is GraphNode => Boolean(n));

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#050409] text-[#f2ebdc]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-[2px] focus:border focus:border-[#edd08a] focus:bg-[#0b0a12] focus:px-3 focus:py-1.5 focus:text-xs focus:text-[#edd08a]"
      >
        Skip to main content
      </a>
      <OmniboxBar
        store={store}
        activeView={activeView}
        onViewChange={(v) => {
          setActiveView(v);
          setDossierNodeId(null);
        }}
        onSelectNode={(nd) => selectNode(nd)}
        onSelectEdge={(edge) => {
          const sid = typeof edge.source === 'string' ? edge.source : edge.source.id;
          const nd = store.nodeById.get(sid);
          if (nd) selectNode(nd);
        }}
        onSurpriseMe={handleSurpriseMe}
        searchInputRef={searchInputRef}
        largeLabels={largeLabels}
        onToggleLargeLabels={() => setLargeLabels((v) => !v)}
        highContrast={highContrast}
        onToggleHighContrast={() => setHighContrast((v) => !v)}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={() => setReducedMotion((v) => !v)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Main Workspace */}
      <main id="main-content" tabIndex={-1} className="relative flex flex-1 overflow-hidden">
        {dossierNode ? (
          <div className="h-full w-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-[#847a68]">
                  Loading Character Dossier…
                </div>
              }
            >
              <CharacterDossier
                store={store}
                node={dossierNode}
                onBack={() => {
                  setDossierNodeId(null);
                  window.history.replaceState(null, '', window.location.pathname);
                }}
                onSelectCharacter={(nd) => openDossier(nd)}
                onInspectOnMap={(nd) => {
                  setDossierNodeId(null);
                  setActiveView('map');
                  selectNode(nd);
                }}
              />
            </Suspense>
          </div>
        ) : activeView === 'map' ? (
          <>
            <FacetDrawer
              store={store}
              open={leftOpen}
              onToggleOpen={() => setLeftOpen((v) => !v)}
              facets={facets}
              facetOut={facetQueryResult!.out}
              onChangeFacets={setFacets}
              onResetFacets={() => setFacets(createEmptyFacetQuery())}
              activeCategories={activeCategories}
              onToggleCategory={(cat) => {
                setActiveCategories((prev) => {
                  const next = new Set(prev);
                  if (next.has(cat)) next.delete(cat);
                  else next.add(cat);
                  return next;
                });
              }}
              onSetPathResult={setPathResult}
              pathResult={pathResult}
              onSelectNode={(nd) => selectNode(nd)}
            />

            <div className="relative flex-1 overflow-hidden">
              <PreGraphCanvas
                ref={canvasRef}
                store={store}
                visibleNodes={visibleNodes}
                visibleNodeIds={visibleNodeIds}
                selectedNodeId={selectedNodeId}
                hoveredNodeId={hoveredNodeId}
                onSelectNode={(nd) => selectNode(nd)}
                onHoverNode={(nd) => setHoveredNodeId(nd?.id || null)}
                activeCategories={activeCategories}
                colorMode={colorMode}
                onColorModeChange={setColorMode}
                layoutMode={layoutMode}
                onLayoutModeChange={setLayoutMode}
                showAllFocusedLines={showAllFocusedLines}
                onToggleAllFocusedLines={() => setShowAllFocusedLines((v) => !v)}
                shortestPathIds={pathResult?.nodeIds || null}
                shortestPathEdges={pathResult?.edges || null}
                largeLabels={largeLabels}
                reducedMotion={reducedMotion}
                highContrast={highContrast}
              />
            </div>

            <DetailsDrawer
              store={store}
              open={rightOpen}
              onToggleOpen={() => setRightOpen((v) => !v)}
              selectedNode={selectedNode}
              onSelectNode={(nd) => selectNode(nd)}
              onOpenDossier={openDossier}
              onFilterByCluster={handleFilterByCluster}
              onSwitchToDag={() => setLayoutMode('dag')}
              showAllFocusedLines={showAllFocusedLines}
              onToggleAllFocusedLines={() => setShowAllFocusedLines((v) => !v)}
              canGoBack={historyIdx > 0}
              canGoForward={historyIdx < history.length - 1}
              onGoBack={() => {
                if (historyIdx > 0) {
                  const nextIdx = historyIdx - 1;
                  const nd = store.nodeById.get(history[nextIdx]);
                  if (nd) {
                    setHistoryIdx(nextIdx);
                    selectNode(nd, false);
                  }
                }
              }}
              onGoForward={() => {
                if (historyIdx < history.length - 1) {
                  const nextIdx = historyIdx + 1;
                  const nd = store.nodeById.get(history[nextIdx]);
                  if (nd) {
                    setHistoryIdx(nextIdx);
                    selectNode(nd, false);
                  }
                }
              }}
              isFavorite={selectedNode ? favoriteIds.includes(selectedNode.id) : false}
              onToggleFavorite={(id) =>
                setFavoriteIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 24)
                )
              }
              favorites={favorites}
            />
          </>
        ) : activeView === 'timeline' ? (
          <div className="h-full w-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-[#bfb49e]">
                  Loading Timeline…
                </div>
              }
            >
              <TimelineView
                store={store}
                onSelectNode={(nd) => {
                  setActiveView('map');
                  selectNode(nd);
                }}
                onOpenDossier={openDossier}
              />
            </Suspense>
          </div>
        ) : activeView === 'directory' ? (
          <div className="h-full w-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-[#bfb49e]">
                  Loading Directory…
                </div>
              }
            >
              <DirectoryView
                store={store}
                facetMask={hasActiveFacets(facets) ? facetQueryResult!.finalMask : null}
                onSelectNode={(nd) => {
                  setActiveView('map');
                  selectNode(nd);
                }}
                onOpenDossier={openDossier}
              />
            </Suspense>
          </div>
        ) : (
          <div className="h-full w-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-[#bfb49e]">
                  Loading Overview…
                </div>
              }
            >
              <AnalyticsView
                store={store}
                onSelectNode={(nd) => {
                  setActiveView('map');
                  selectNode(nd);
                }}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="cn-plate cn-reticle w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-[#edd08a]">
                Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="text-[#847a68] hover:text-[#f2ebdc]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {[
                ['/ or Ctrl+K', 'Search characters or connections'],
                ['H', 'Switch between Map View and Tree View'],
                ['F', 'Show or hide the Filters panel'],
                ['C', 'Switch dot colors (Groups / Alignment)'],
                ['R', 'Reset map zoom and position'],
                ['Alt + ← / →', 'Go back or forward in character history'],
                ['Esc', 'Clear selection or close dialog'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between border-b border-[#d4a853]/12 pb-1.5">
                  <kbd className="font-mono-tech rounded-[2px] border border-[#d4a853]/30 bg-[#12101c] px-1.5 py-0.5 text-[10px] text-[#edd08a]">
                    {k}
                  </kbd>
                  <span className="text-[#bfb49e]">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
