import React, { useMemo, useState } from 'react';
import { prepareScroll, getVisibleWindow } from 'pre-suite/prescroll';
import type { SortDirection } from 'pre-suite/workerslab';
import { ArrowDown, ArrowUp, BookOpen, Download, Search, X } from 'lucide-react';
import { ALIGNMENT_META, type GraphNode } from '../types/graph';
import {
  isBitSet,
  runCharacterGrepMask,
  sortDirectorySlab,
  type DirectorySortColumn,
  type PreSuiteStore,
} from '../engine/dataStore';

interface DirectoryViewProps {
  store: PreSuiteStore;
  facetMask: Uint32Array | null;
  onSelectNode: (node: GraphNode) => void;
  onOpenDossier: (node: GraphNode) => void;
}

const ROW_H = 44;

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  store,
  facetMask,
  onSelectNode,
  onOpenDossier,
}) => {
  const [sortCol, setSortCol] = useState<DirectorySortColumn>('degree');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [filterText, setFilterText] = useState('');
  const [scrollTop, setScrollTop] = useState(0);

  // 1. Hot Phase: WorkerSlab O(N) Radix Sort across all 33,776 rows
  const sortedOrder = useMemo(() => {
    return sortDirectorySlab(store, sortCol, sortDir);
  }, [store, sortCol, sortDir]);

  // 2. Apply optional bitset-native PreGrep text filter & active PreFacet bitmask (zero Set<number>, no 400-match cap)
  const filteredIndices = useMemo(() => {
    const trimmed = filterText.trim();
    let activeMask: Uint32Array | null = facetMask;
    if (trimmed) {
      const res = runCharacterGrepMask(store, trimmed, facetMask);
      if (res.count === 0) return new Int32Array(0);
      activeMask = res.bitmask;
    }

    if (!activeMask) {
      return sortedOrder;
    }

    const out = new Int32Array(sortedOrder.length);
    let count = 0;
    for (let i = 0; i < sortedOrder.length; i++) {
      const rowIdx = sortedOrder[i];
      if (isBitSet(activeMask, rowIdx)) {
        out[count++] = rowIdx;
      }
    }
    return out.subarray(0, count);
  }, [store, sortedOrder, facetMask, filterText]);

  // 3. PreScroll O(log N) Fenwick Tree virtual scrolling
  const scrollPrep = useMemo(() => {
    const heights = new Float64Array(filteredIndices.length);
    heights.fill(ROW_H);
    return prepareScroll(heights);
  }, [filteredIndices.length]);

  const win = useMemo(() => {
    return getVisibleWindow(scrollPrep, scrollTop, 640, 8);
  }, [scrollPrep, scrollTop]);

  const handleSort = (col: DirectorySortColumn) => {
    if (col === sortCol) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortCol(col);
      setSortDir(col === 'degree' || col === 'debutYear' ? 'desc' : 'asc');
    }
  };

  const handleExportCsv = () => {
    const header = 'Name,Alignment,Universe,Constellation,DebutYear,Connections,WikiURL\n';
    const cap = Math.min(filteredIndices.length, 5000);
    const lines = new Array<string>(cap);
    for (let i = 0; i < cap; i++) {
      const c = store.characters[filteredIndices[i]];
      const esc = (s: string) => `"${(s || '').replace(/"/g, '""')}"`;
      lines[i] = [
        esc(c.name),
        esc(c.alignment),
        esc(c.universe || ''),
        esc(c.clusterName || ''),
        c.debutYear ?? '',
        c.degree || 0,
        esc(c.wikiUrl),
      ].join(',');
    }
    const blob = new Blob([header + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dc_characters_${cap}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const SortIcon = ({ col }: { col: DirectorySortColumn }) =>
    sortCol === col ? (
      sortDir === 'asc' ? (
        <ArrowUp className="inline h-3 w-3 text-[#edd08a]" />
      ) : (
        <ArrowDown className="inline h-3 w-3 text-[#edd08a]" />
      )
    ) : null;

  return (
    <div className="flex h-full flex-col bg-[#050409] p-4">
      <div className="cn-plate cn-reticle flex flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d4a853]/20 px-4 py-3">
          <div>
            <h1 className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-[#f2ebdc]">
              Character Directory
            </h1>
            <p className="text-[11px] text-[#bfb49e]">
              {filteredIndices.length.toLocaleString()} characters · Click any column header to sort
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center border border-[#d4a853]/30 bg-[#12101c] px-2.5 py-1.5">
              <Search className="mr-2 h-3.5 w-3.5 text-[#d4a853]" aria-hidden="true" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by name…"
                aria-label="Filter directory by character name"
                className="w-48 bg-transparent text-xs text-[#f2ebdc] placeholder-[#847a68] focus:outline-none"
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  aria-label="Clear filter"
                  className="text-[#847a68] hover:text-[#f2ebdc]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 rounded-[2px] border border-[#d4a853]/35 bg-[#d4a853]/14 px-2.5 py-1.5 text-xs text-[#edd08a] hover:bg-[#d4a853]/25"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Sticky Column Headers */}
        <div className="grid grid-cols-[2.2fr_0.9fr_1.4fr_1.4fr_0.8fr_0.8fr_88px] items-center gap-2 border-b border-[#d4a853]/20 bg-[#12101c] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#bfb49e]">
          <button type="button" onClick={() => handleSort('name')} className="text-left hover:text-[#edd08a]">
            Character <SortIcon col="name" />
          </button>
          <button type="button" onClick={() => handleSort('alignment')} className="text-left hover:text-[#edd08a]">
            Alignment <SortIcon col="alignment" />
          </button>
          <button type="button" onClick={() => handleSort('universe')} className="text-left hover:text-[#edd08a]">
            Universe <SortIcon col="universe" />
          </button>
          <button type="button" onClick={() => handleSort('cluster')} className="text-left hover:text-[#edd08a]">
            Group <SortIcon col="cluster" />
          </button>
          <button type="button" onClick={() => handleSort('debutYear')} className="text-right hover:text-[#edd08a]">
            Debut <SortIcon col="debutYear" />
          </button>
          <button type="button" onClick={() => handleSort('degree')} className="text-right hover:text-[#edd08a]">
            Connections <SortIcon col="degree" />
          </button>
          <span className="text-right">Bio</span>
        </div>

        {/* PreScroll Virtualized Rows */}
        <div
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 overflow-y-auto"
        >
          <div className="relative w-full" style={{ height: Math.max(ROW_H, scrollPrep.totalHeight) }}>
            {Array.from({ length: Math.max(0, win.endIndex - win.startIndex) }, (_, offset) => {
              const idx = win.startIndex + offset;
              const charIdx = filteredIndices[idx];
              const nd = store.characters[charIdx];
              if (!nd) return null;
              const alMeta = ALIGNMENT_META[nd.alignment];
              return (
                <div
                  key={nd.id}
                  style={{
                    position: 'absolute',
                    top: idx * ROW_H,
                    left: 0,
                    right: 0,
                    height: ROW_H,
                  }}
                  className="grid grid-cols-[2.2fr_0.9fr_1.4fr_1.4fr_0.8fr_0.8fr_88px] items-center gap-2 border-b border-[#d4a853]/10 px-4 text-xs transition hover:bg-[#1b1829]/75"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNode(nd)}
                    className="truncate text-left font-medium text-[#f2ebdc] hover:text-[#edd08a]"
                  >
                    {nd.name}
                  </button>
                  <span>
                    <span
                      className={`inline-block rounded-[2px] border px-1.5 py-0.5 text-[9px] uppercase ${
                        alMeta?.badgeClass || ''
                      }`}
                    >
                      {alMeta?.label}
                    </span>
                  </span>
                  <span className="truncate text-[11px] text-[#bfb49e]">{nd.universe || '—'}</span>
                  <span className="truncate text-[11px] text-[#847a68]">{nd.clusterName || '—'}</span>
                  <span className="font-mono-tech text-right text-[11px] text-[#bfb49e]">
                    {nd.debutYear ?? '—'}
                  </span>
                  <span className="font-mono-tech text-right text-[11px] text-[#edd08a]">
                    {nd.degree || 0}
                  </span>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenDossier(nd)}
                      className="flex items-center gap-1 rounded-[2px] border border-[#d4a853]/30 px-2 py-1 text-[10px] text-[#edd08a] hover:bg-[#d4a853]/20"
                    >
                      <BookOpen className="h-3 w-3" />
                      Bio
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
