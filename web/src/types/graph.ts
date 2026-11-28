export type RelationCategory =
  | 'familial'
  | 'friendship'
  | 'romantic'
  | 'mentorship'
  | 'rivalry'
  | 'affiliation'
  | 'other';

export type AlignmentType = 'Good' | 'Bad' | 'Neutral' | 'Organization';

export type LayoutMode = 'force' | 'td' | 'radial';

export type ScopeMode = 'hubs' | 'core' | 'all' | 'ego';

export type SparsityLevel = 'balanced' | 'sparse' | 'ultra';

export type NodeColorMode = 'cluster' | 'alignment';

export type ComicEra = 'golden' | 'silver' | 'bronze' | 'modern' | 'new52plus';

export interface FacetOption {
  value: string;
  label: string;
  count: number;
}

export interface GraphFilters {
  universes: Set<string>;
  teams: Set<string>;
  teamMembership: 'all' | 'current' | 'former';
  statuses: Set<string>;
  identities: Set<string>;
  genders: Set<string>;
  maritalStatuses: Set<string>;
  cities: Set<string>;
  creators: Set<string>;
  citizenships: Set<string>;
  races: Set<string>;
  clusters: Set<string>;
  eras: Set<ComicEra>;
  yearMin: number | null;
  yearMax: number | null;
  minDegree: number;
  hasPortraitOnly: boolean;
  includeFilterNeighbors: boolean;
}

export function createDefaultFilters(): GraphFilters {
  return {
    universes: new Set(),
    teams: new Set(),
    teamMembership: 'all',
    statuses: new Set(),
    identities: new Set(),
    genders: new Set(),
    maritalStatuses: new Set(),
    cities: new Set(),
    creators: new Set(),
    citizenships: new Set(),
    races: new Set(),
    clusters: new Set(),
    eras: new Set(),
    yearMin: null,
    yearMax: null,
    minDegree: 0,
    hasPortraitOnly: false,
    includeFilterNeighbors: false,
  };
}

export interface AffiliationRef {
  wikiTitle: string;
  name: string;
  former: boolean;
}

export interface GraphNode {
  id: string;
  wikiTitle: string;
  name: string;
  fullTitle: string;
  realName: string;
  mainAlias: string;
  aliases: string[];
  alignment: AlignmentType;
  nodeType: 'character' | 'organization';
  identity?: string;
  universe?: string;
  status?: string;
  gender?: string;
  race?: string;
  citizenship?: string;
  maritalStatus?: string;
  occupation?: string;
  eyes?: string;
  hair?: string;
  height?: string;
  weight?: string;
  education?: string;
  baseOfOperations?: string[];
  creators?: string[];
  firstAppearance?: string;
  debutYear: number | null;
  quotation?: string;
  speaker?: string;
  quoteSource?: string;
  overview?: string;
  historySummary?: string;
  personality?: string;
  powers?: string;
  abilities?: string;
  weaknesses?: string;
  weapons?: string[];
  equipment?: string[];
  transportation?: string[];
  trivia?: string[];
  notes?: string;
  recommended?: string[];
  thumbnail: string;
  wikiUrl: string;
  affiliations: AffiliationRef[];
  degree?: number;
  memberCount?: number;
  clusterId?: string;
  clusterName?: string;
  clusterColor?: string;
  // Runtime layout properties assigned by force-graph
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  fx?: number;
  fy?: number;
}

export interface GraphEdge {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  category: RelationCategory;
  label: string;
  sourceType: string;
  evidence: string;
  curvature?: number;
}

export interface ClusterSummary {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
  count: number;
  color: string;
}

export interface GraphDataset {
  meta: {
    source: string;
    universe: string;
    characterCount: number;
    organizationCount: number;
    relationshipEdgeCount: number;
    affiliationEdgeCount: number;
    categoryCounts: Record<string, number>;
  };
  nodes: GraphNode[];
  organizations: GraphNode[];
  edges: GraphEdge[];
  affiliationEdges: GraphEdge[];
  clusters?: ClusterSummary[];
}

export const CATEGORY_META: Record<
  RelationCategory,
  { label: string; shortLabel: string; arcaneLabel: string; glyph: string; color: string; bg: string; border: string; description: string }
> = {
  familial: {
    label: 'Family',
    shortLabel: 'Family',
    arcaneLabel: 'Bloodline & House',
    glyph: '△',
    color: '#4ec995',
    bg: 'rgba(78, 201, 149, 0.14)',
    border: 'rgba(78, 201, 149, 0.45)',
    description: 'Parents, children, siblings, cousins, clones & ancestors',
  },
  friendship: {
    label: 'Friends & Allies',
    shortLabel: 'Friends',
    arcaneLabel: 'Oath & Covenant',
    glyph: '☉',
    color: '#5cc8d7',
    bg: 'rgba(92, 200, 215, 0.14)',
    border: 'rgba(92, 200, 215, 0.45)',
    description: 'Friends, trusted allies, colleagues & partners',
  },
  romantic: {
    label: 'Romance',
    shortLabel: 'Romance',
    arcaneLabel: 'Sacred Union',
    glyph: '☽',
    color: '#de6fa1',
    bg: 'rgba(222, 111, 161, 0.14)',
    border: 'rgba(222, 111, 161, 0.45)',
    description: 'Spouses, fiancés, partners, lovers & ex-partners',
  },
  mentorship: {
    label: 'Mentors & Protégés',
    shortLabel: 'Mentors',
    arcaneLabel: 'Lineage & Tutor',
    glyph: '✶',
    color: '#e3b254',
    bg: 'rgba(227, 178, 84, 0.15)',
    border: 'rgba(227, 178, 84, 0.48)',
    description: 'Mentors, sidekicks, protégés, creators & caretakers',
  },
  rivalry: {
    label: 'Rivals & Enemies',
    shortLabel: 'Rivals',
    arcaneLabel: 'Bane & Antagonism',
    glyph: '⚔',
    color: '#e05a5a',
    bg: 'rgba(224, 90, 90, 0.14)',
    border: 'rgba(224, 90, 90, 0.46)',
    description: 'Arch-nemeses, sworn enemies, rivals & antagonists',
  },
  affiliation: {
    label: 'Teams & Groups',
    shortLabel: 'Teams',
    arcaneLabel: 'Conclave & Order',
    glyph: '◈',
    color: '#a780ec',
    bg: 'rgba(167, 128, 236, 0.14)',
    border: 'rgba(167, 128, 236, 0.46)',
    description: 'Memberships in Justice League, Bat-Family, Titans & orgs',
  },
  other: {
    label: 'Other',
    shortLabel: 'Other',
    arcaneLabel: 'Codex Mention',
    glyph: '·',
    color: '#969084',
    bg: 'rgba(150, 144, 132, 0.13)',
    border: 'rgba(150, 144, 132, 0.42)',
    description: 'Other documented wiki relationships',
  },
};

export const ALIGNMENT_META: Record<
  AlignmentType,
  { color: string; glow: string; badgeClass: string; label: string; arcaneLabel: string; glyph: string }
> = {
  Good: {
    color: '#5cc8d7',
    glow: 'rgba(92, 200, 215, 0.36)',
    badgeClass: 'bg-[#5cc8d7]/12 text-[#8ae1ec] border-[#5cc8d7]/40',
    label: 'Hero',
    arcaneLabel: 'Luminant',
    glyph: '☉',
  },
  Bad: {
    color: '#e05a5a',
    glow: 'rgba(224, 90, 90, 0.36)',
    badgeClass: 'bg-[#e05a5a]/12 text-[#f08b8b] border-[#e05a5a]/40',
    label: 'Villain',
    arcaneLabel: 'Umbral',
    glyph: '☾',
  },
  Neutral: {
    color: '#e3b254',
    glow: 'rgba(227, 178, 84, 0.36)',
    badgeClass: 'bg-[#e3b254]/12 text-[#edd08a] border-[#e3b254]/45',
    label: 'Neutral',
    arcaneLabel: 'Equinox',
    glyph: '⚖',
  },
  Organization: {
    color: '#a780ec',
    glow: 'rgba(167, 128, 236, 0.36)',
    badgeClass: 'bg-[#a780ec]/12 text-[#c4a7f5] border-[#a780ec]/45',
    label: 'Team',
    arcaneLabel: 'Conclave',
    glyph: '◈',
  },
};
