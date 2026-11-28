import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  GitFork,
  Quote,
  Shield,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { EngravedDivider, SectionIndex } from './esoteric/Primitives';
import { PreGraphCanvas, type CanvasLayoutMode } from './PreGraphCanvas';
import {
  ALIGNMENT_META,
  CATEGORY_META,
  type GraphNode,
  type NodeColorMode,
  type RelationCategory,
} from '../types/graph';
import {
  loadCharacterProfile,
  type CharacterProfilePatch,
  type PreSuiteStore,
} from '../engine/dataStore';

interface CharacterDossierProps {
  store: PreSuiteStore;
  node: GraphNode;
  onBack: () => void;
  onSelectCharacter: (node: GraphNode) => void;
  onInspectOnMap: (node: GraphNode) => void;
}

const ALL_CATS = new Set<RelationCategory>([
  'familial',
  'friendship',
  'romantic',
  'mentorship',
  'rivalry',
  'affiliation',
  'other',
]);

export const CharacterDossier: React.FC<CharacterDossierProps> = ({
  store,
  node,
  onBack,
  onSelectCharacter,
  onInspectOnMap,
}) => {
  const [profile, setProfile] = useState<CharacterProfilePatch | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [miniLayout, setMiniLayout] = useState<CanvasLayoutMode>('dag');
  const [miniColor, setMiniColor] = useState<NodeColorMode>('alignment');

  useEffect(() => {
    let alive = true;
    setLoadingProfile(true);
    loadCharacterProfile(node.id).then((patch) => {
      if (!alive) return;
      setProfile(patch);
      setLoadingProfile(false);
    });
    return () => {
      alive = false;
    };
  }, [node.id]);

  const merged = useMemo(() => ({ ...node, ...(profile || {}) }), [node, profile]);
  const neighbors = useMemo(() => store.neighborsById.get(node.id) || [], [store, node.id]);

  const egoNodes = useMemo(() => {
    const arr: GraphNode[] = [node];
    const seen = new Set<string>([node.id]);
    for (let i = 0; i < Math.min(neighbors.length, 28); i++) {
      const nb = neighbors[i].node;
      if (!seen.has(nb.id)) {
        seen.add(nb.id);
        arr.push(nb);
      }
    }
    return arr;
  }, [node, neighbors]);

  const egoNodeIds = useMemo(() => new Set(egoNodes.map((n) => n.id)), [egoNodes]);

  const alMeta = ALIGNMENT_META[merged.alignment];

  return (
    <div className="h-full overflow-y-auto bg-[#050409] p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-[2px] border border-[#d4a853]/30 bg-[#0b0a12] px-3 py-1.5 text-xs text-[#f2ebdc] hover:border-[#edd08a]/65 hover:text-[#edd08a]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Map
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onInspectOnMap(node)}
              className="flex items-center gap-1.5 rounded-[2px] border border-[#d4a853]/35 bg-[#d4a853]/14 px-3 py-1.5 text-xs text-[#edd08a] hover:bg-[#d4a853]/25"
            >
              <GitFork className="h-3.5 w-3.5" />
              Focus on Map
            </button>
            <a
              href={merged.wikiUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-[2px] border border-[#d4a853]/25 bg-[#0b0a12] px-3 py-1.5 text-xs text-[#bfb49e] hover:text-[#edd08a]"
            >
              DC Database <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Hero Dossier Header */}
        <div className="cn-plate cn-reticle grid gap-6 p-5 md:grid-cols-[200px_1fr]">
          <div className="flex flex-col items-center gap-3">
            {merged.thumbnail ? (
              <img
                src={merged.thumbnail}
                alt={merged.name}
                className="h-56 w-44 rounded-[2px] border border-[#d4a853]/40 object-cover object-top bg-[#12101c]"
              />
            ) : (
              <div className="flex h-56 w-44 items-center justify-center rounded-[2px] border border-[#d4a853]/30 bg-[#12101c] font-display text-4xl text-[#d4a853]">
                {merged.name.charAt(0)}
              </div>
            )}
            <span
              className={`rounded-[2px] border px-2.5 py-0.5 text-[10px] uppercase tracking-wider ${
                alMeta?.badgeClass || ''
              }`}
            >
              {alMeta?.glyph} {alMeta?.label}
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-[0.06em] text-[#f2ebdc]">
                {merged.name}
              </h1>
              {merged.realName && merged.realName !== merged.name && (
                <div className="font-editorial text-lg italic text-[#bfb49e]">{merged.realName}</div>
              )}
            </div>

            {merged.quotation && (
              <blockquote className="border-l-2 border-[#d4a853]/65 bg-[#12101c]/70 px-3.5 py-2.5">
                <div className="flex items-start gap-2">
                  <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d4a853]" />
                  <div>
                    <p className="font-editorial text-sm italic text-[#f2ebdc]">“{merged.quotation}”</p>
                    {(merged.speaker || merged.quoteSource) && (
                      <footer className="font-mono-tech mt-1 text-[10px] text-[#847a68]">
                        — {merged.speaker || merged.name}
                        {merged.quoteSource ? ` · ${merged.quoteSource}` : ''}
                      </footer>
                    )}
                  </div>
                </div>
              </blockquote>
            )}

            {/* Key Vitals Grid */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {[
                ['Universe', merged.universe],
                ['Debut Year', merged.debutYear ? String(merged.debutYear) : undefined],
                ['First Appearance', merged.firstAppearance],
                ['Story Group', merged.clusterName],
                ['Identity', merged.identity],
                ['Status', merged.status],
                ['Race / Species', merged.race],
                ['Citizenship', merged.citizenship],
                ['Eyes / Hair', [merged.eyes, merged.hair].filter(Boolean).join(' / ') || undefined],
                ['Height / Weight', [merged.height, merged.weight].filter(Boolean).join(' · ') || undefined],
                ['Occupation', merged.occupation],
                ['Education', merged.education],
              ]
                .filter(([, val]) => Boolean(val))
                .map(([label, val]) => (
                  <div key={label} className="cn-inset-plate px-2.5 py-1.5">
                    <div className="font-mono-tech text-[9px] uppercase tracking-wider text-[#847a68]">
                      {label}
                    </div>
                    <div className="mt-0.5 text-xs text-[#f2ebdc]">{val}</div>
                  </div>
                ))}
            </div>

            {merged.aliases && merged.aliases.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="font-mono-tech text-[10px] uppercase text-[#847a68]">Aliases:</span>
                {merged.aliases.slice(0, 12).map((al) => (
                  <span
                    key={al}
                    className="rounded-[2px] border border-[#d4a853]/20 bg-[#12101c] px-2 py-0.5 text-[10px] text-[#bfb49e]"
                  >
                    {al}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Main Two-Column Content */}
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          {/* Left: Full Wiki Profile Sections */}
          <div className="space-y-4">
            {loadingProfile ? (
              <div className="cn-plate p-6 text-center text-xs text-[#bfb49e]">
                Loading character biography…
              </div>
            ) : (
              <>
                {merged.overview && (
                  <section className="cn-plate p-4">
                    <SectionIndex indexNumeral="I" title="Overview" />
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#f2ebdc]/90">
                      {merged.overview}
                    </p>
                  </section>
                )}

                {merged.historySummary && (
                  <section className="cn-plate p-4">
                    <SectionIndex indexNumeral="II" title="History" />
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#bfb49e]">
                      {merged.historySummary}
                    </p>
                  </section>
                )}

                {merged.personality && (
                  <section className="cn-plate p-4">
                    <SectionIndex indexNumeral="III" title="Personality" />
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#bfb49e]">
                      {merged.personality}
                    </p>
                  </section>
                )}

                {(merged.powers || merged.abilities || merged.weaknesses) && (
                  <section className="cn-plate space-y-3 p-4">
                    <SectionIndex indexNumeral="IV" title="Powers, Abilities & Weaknesses" />
                    {merged.powers && (
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#5cc8d7]">
                          <Sparkles className="h-3.5 w-3.5" /> Powers
                        </div>
                        <p className="whitespace-pre-line text-xs leading-relaxed text-[#bfb49e]">
                          {merged.powers}
                        </p>
                      </div>
                    )}
                    {merged.abilities && (
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#4ec995]">
                          <Shield className="h-3.5 w-3.5" /> Abilities
                        </div>
                        <p className="whitespace-pre-line text-xs leading-relaxed text-[#bfb49e]">
                          {merged.abilities}
                        </p>
                      </div>
                    )}
                    {merged.weaknesses && (
                      <div>
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#e05a5a]">
                          <Swords className="h-3.5 w-3.5" /> Weaknesses
                        </div>
                        <p className="whitespace-pre-line text-xs leading-relaxed text-[#bfb49e]">
                          {merged.weaknesses}
                        </p>
                      </div>
                    )}
                  </section>
                )}

                {((merged.weapons && merged.weapons.length > 0) ||
                  (merged.equipment && merged.equipment.length > 0) ||
                  (merged.transportation && merged.transportation.length > 0)) && (
                  <section className="cn-plate space-y-2.5 p-4">
                    <SectionIndex indexNumeral="V" title="Paraphernalia & Arsenal" />
                    <div className="grid gap-3 sm:grid-cols-3">
                      {merged.weapons && merged.weapons.length > 0 && (
                        <div>
                          <div className="font-mono-tech mb-1 text-[10px] uppercase text-[#d4a853]">Weapons</div>
                          <ul className="space-y-1 text-xs text-[#bfb49e]">
                            {merged.weapons.map((w) => (
                              <li key={w}>· {w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {merged.equipment && merged.equipment.length > 0 && (
                        <div>
                          <div className="font-mono-tech mb-1 text-[10px] uppercase text-[#d4a853]">Equipment</div>
                          <ul className="space-y-1 text-xs text-[#bfb49e]">
                            {merged.equipment.map((eq) => (
                              <li key={eq}>· {eq}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {merged.transportation && merged.transportation.length > 0 && (
                        <div>
                          <div className="font-mono-tech mb-1 text-[10px] uppercase text-[#d4a853]">Transport</div>
                          <ul className="space-y-1 text-xs text-[#bfb49e]">
                            {merged.transportation.map((tr) => (
                              <li key={tr}>· {tr}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {((merged.trivia && merged.trivia.length > 0) ||
                  merged.notes ||
                  (merged.recommended && merged.recommended.length > 0)) && (
                  <section className="cn-plate space-y-3 p-4">
                    <SectionIndex indexNumeral="VI" title="Archival Notes, Trivia & Reading" />
                    {merged.notes && (
                      <p className="text-xs leading-relaxed text-[#bfb49e]">{merged.notes}</p>
                    )}
                    {merged.trivia && merged.trivia.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-[#bfb49e]">
                        {merged.trivia.slice(0, 8).map((t, i) => (
                          <li key={i}>• {t}</li>
                        ))}
                      </ul>
                    )}
                    {merged.recommended && merged.recommended.length > 0 && (
                      <div>
                        <EngravedDivider className="my-2" />
                        <div className="font-mono-tech mb-1 text-[10px] uppercase text-[#edd08a]">
                          Recommended Reading
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {merged.recommended.slice(0, 10).map((r) => (
                            <span
                              key={r}
                              className="rounded-[2px] border border-[#d4a853]/22 bg-[#12101c] px-2 py-0.5 text-[11px] text-[#f2ebdc]"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>

          {/* Right: Embedded PreDAG Ego Network + Connections */}
          <div className="space-y-4">
            <div className="cn-plate cn-reticle overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#d4a853]/20 px-3.5 py-2">
                <SectionIndex indexNumeral="◈" title="Connection Map" />
                <span className="font-mono-tech text-[11px] text-[#bfb49e]">
                  {egoNodes.length} characters
                </span>
              </div>
              <div className="h-[340px] w-full">
                <PreGraphCanvas
                  store={store}
                  visibleNodes={egoNodes}
                  visibleNodeIds={egoNodeIds}
                  selectedNodeId={node.id}
                  hoveredNodeId={null}
                  onSelectNode={(nd) => {
                    if (nd && nd.id !== node.id) onSelectCharacter(nd);
                  }}
                  onHoverNode={() => {}}
                  activeCategories={ALL_CATS}
                  colorMode={miniColor}
                  onColorModeChange={setMiniColor}
                  layoutMode={miniLayout}
                  onLayoutModeChange={setMiniLayout}
                  showAllFocusedLines={false}
                  onToggleAllFocusedLines={() => {}}
                  compact
                />
              </div>
            </div>

            {merged.affiliations && merged.affiliations.length > 0 && (
              <div className="cn-plate p-4">
                <SectionIndex
                  indexNumeral="★"
                  title="Teams & Affiliations"
                  badge={
                    <span className="font-mono-tech text-[10px] text-[#edd08a]">
                      {merged.affiliations.length}
                    </span>
                  }
                />
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {merged.affiliations.slice(0, 18).map((af, idx) => (
                    <span
                      key={`${af.name}-${idx}`}
                      className={`rounded-[2px] border px-2 py-0.5 text-[11px] ${
                        af.former
                          ? 'border-[#d4a853]/18 bg-[#12101c] text-[#847a68]'
                          : 'border-[#a780ec]/45 bg-[#a780ec]/12 text-[#c4a7f5]'
                      }`}
                    >
                      {af.name}
                      {af.former ? ' (former)' : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="cn-plate p-4">
              <SectionIndex
                indexNumeral="✦"
                title="Top Connections"
                badge={
                  <span className="font-mono-tech text-[10px] text-[#edd08a]">
                    {neighbors.length}
                  </span>
                }
              />
              <div className="mt-2.5 max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {neighbors.slice(0, 40).map((nb, idx) => {
                  const meta = CATEGORY_META[nb.edge.category];
                  return (
                    <button
                      key={`${nb.edge.id}-${idx}`}
                      type="button"
                      onClick={() => onSelectCharacter(nb.node)}
                      className="flex w-full items-center justify-between gap-2 rounded-[2px] border border-[#d4a853]/15 bg-[#12101c]/80 px-2.5 py-1.5 text-left transition hover:border-[#edd08a]/50 hover:bg-[#1b1829]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#f2ebdc]">{nb.node.name}</div>
                        <div className="truncate text-[10px] text-[#847a68]">
                          <span style={{ color: meta?.color }}>{meta?.glyph}</span>{' '}
                          {nb.edge.label || meta?.shortLabel}
                        </div>
                      </div>
                      <Users className="h-3 w-3 shrink-0 text-[#847a68]" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
