import React, { useMemo } from 'react';
import { Calendar, Layers, Network, Sparkles } from 'lucide-react';
import { ALIGNMENT_META, CATEGORY_META, type GraphNode, type RelationCategory } from '../types/graph';
import type { PreSuiteStore } from '../engine/dataStore';

interface AnalyticsViewProps {
  store: PreSuiteStore;
  onSelectNode: (node: GraphNode) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ store, onSelectNode }) => {
  const { topHubs, alignmentCounts, categoryCounts, topClusters } = useMemo(() => {
    const hubs = [...store.characters]
      .sort((a, b) => (b.degree || 0) - (a.degree || 0))
      .slice(0, 12);

    const al: Record<string, number> = { Good: 0, Bad: 0, Neutral: 0 };
    for (let i = 0; i < store.characters.length; i++) {
      const a = store.characters[i].alignment;
      if (al[a] !== undefined) al[a]++;
    }

    const cats: Record<string, number> = {};
    for (let i = 0; i < store.relEdges.length; i++) {
      const c = store.relEdges[i].category;
      cats[c] = (cats[c] || 0) + 1;
    }

    const cl = [...store.clusters].sort((a, b) => b.count - a.count).slice(0, 12);
    return { topHubs: hubs, alignmentCounts: al, categoryCounts: cats, topClusters: cl };
  }, [store]);

  return (
    <div className="h-full overflow-y-auto bg-[#050409] p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Characters', value: store.characters.length.toLocaleString(), icon: <Sparkles className="h-4 w-4 text-[#edd08a]" aria-hidden="true" /> },
            { label: 'Connections', value: store.relEdges.length.toLocaleString(), icon: <Network className="h-4 w-4 text-[#5cc8d7]" aria-hidden="true" /> },
            { label: 'Story Groups', value: String(store.clusters.length), icon: <Layers className="h-4 w-4 text-[#4ec995]" aria-hidden="true" /> },
            { label: 'Years Covered', value: '1935–2026', icon: <Calendar className="h-4 w-4 text-[#a780ec]" aria-hidden="true" /> },
          ].map((kpi) => (
            <div key={kpi.label} className="cn-plate cn-reticle p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#bfb49e]">
                  {kpi.label}
                </span>
                {kpi.icon}
              </div>
              <div className="font-display mt-2 text-2xl font-semibold text-[#f2ebdc]">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>

        {/* Two-column Overview */}
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Most Connected */}
          <section className="cn-plate p-4">
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-[#edd08a]">
              Most Connected DC Characters
            </h2>
            <div className="mt-3 space-y-2.5">
              {topHubs.map((nd, idx) => {
                const maxDeg = topHubs[0]?.degree || 1;
                const pct = Math.round(((nd.degree || 0) / maxDeg) * 100);
                return (
                  <button
                    key={nd.id}
                    type="button"
                    onClick={() => onSelectNode(nd)}
                    className="group block w-full text-left"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#f2ebdc] group-hover:text-[#edd08a]">
                        <span className="font-mono-tech mr-2 text-[11px] text-[#847a68]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {nd.name}
                      </span>
                      <span className="font-mono-tech text-[11px] text-[#edd08a]">
                        {nd.degree} connections
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full bg-[#12101c]">
                      <div
                        className="h-full bg-gradient-to-r from-[#d4a853] to-[#5cc8d7]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Alignments & Connection Types */}
          <div className="space-y-4">
            <section className="cn-plate p-4">
              <h2 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-[#edd08a]">
                Heroes, Villains & Neutral
              </h2>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(['Good', 'Bad', 'Neutral'] as const).map((al) => {
                  const meta = ALIGNMENT_META[al];
                  const cnt = alignmentCounts[al] || 0;
                  const pct = ((cnt / store.characters.length) * 100).toFixed(1);
                  return (
                    <div key={al} className="cn-inset-plate p-3">
                      <div className="text-xs font-medium" style={{ color: meta.color }}>
                        {meta.label}
                      </div>
                      <div className="font-mono-tech mt-1 text-lg text-[#f2ebdc]">
                        {cnt.toLocaleString()}
                      </div>
                      <div className="font-mono-tech text-[11px] text-[#bfb49e]">{pct}%</div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="cn-plate p-4">
              <h2 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-[#edd08a]">
                Connection Types
              </h2>
              <div className="mt-3 space-y-2">
                {(Object.keys(categoryCounts) as RelationCategory[])
                  .sort((a, b) => (categoryCounts[b] || 0) - (categoryCounts[a] || 0))
                  .map((cat) => {
                    const meta = CATEGORY_META[cat];
                    const cnt = categoryCounts[cat] || 0;
                    const pct = Math.round((cnt / store.relEdges.length) * 100);
                    return (
                      <div key={cat}>
                        <div className="flex justify-between text-xs">
                          <span className="text-[#f2ebdc]">
                            <span style={{ color: meta?.color }} aria-hidden="true">
                              {meta?.glyph}
                            </span>{' '}
                            {meta?.label}
                          </span>
                          <span className="font-mono-tech text-[11px] text-[#bfb49e]">
                            {cnt.toLocaleString()} ({pct}%)
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 bg-[#12101c]">
                          <div
                            className="h-full"
                            style={{ width: `${Math.max(2, pct)}%`, backgroundColor: meta?.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          </div>
        </div>

        {/* Largest Story Groups */}
        <section className="cn-plate p-4">
          <h2 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-[#edd08a]">
            Largest Story Groups
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {topClusters.map((cl) => (
              <div key={cl.id} className="cn-inset-plate flex items-center justify-between px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: cl.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-xs text-[#f2ebdc]">{cl.name}</span>
                </div>
                <span className="font-mono-tech ml-2 shrink-0 text-[11px] text-[#edd08a]">
                  {cl.count.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
