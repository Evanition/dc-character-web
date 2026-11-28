# CODEX NOCTIS // ORDO ASTRALIS
### An Esoteric Astronomical & Alchemical Cartography Design System for the DC Multiverse Relational Atlas

> *"Every soul in the Multiverse occupies a fixed declination upon the brass armillary sphere — bound to bloodline, oath, rivalry, and omen by luminous pigment upon obsidian vellum."*

---

## 1. Aesthetic Philosophy & Worldbuilding

**Codex Noctis (Ordo Astralis)** replaces conventional dark SaaS glassmorphism (`#0f172a` Tailwind rounded cards) with an **Arcane Celestial Observatory & Alchemical Cartography Instrument**.
The interface is architected around three physical metaphors:

1. **Obsidian Vellum & Smoked Slate Ink** — Deep cosmic void substrates (`#050409` → `#0b0a12` → `#13111c`) with subtle astronomical graticule lines and ultra-low opacity meridian rings.
2. **Etched Astrolabe Brass & Corner Reticles** — Crisp structural borders using attenuated electrum gold (`rgba(212, 168, 83, 0.16–0.55)`), architectural `0px–4px` micro-chamfers or rectilinear hairline plates with corner L-brackets (`corner-reticles`), zero bulbous consumer rounding.
3. **Mineral Pigments & Tri-Voice Typography** — Vivid arcane pigments (Malachite, Verdigris, Tyrian Rose, Astrolabe Gold, Cinnabar, Amethyst) reserved strictly for semantic relationships, moral alignments, and active focus states — anchored by monumental engraved capitals (**Cinzel**), literary archival gloss (**Cormorant Garamond**), clean humanist control copy (**Space Grotesk**), and tabular telemetry (**IBM Plex Mono**).

---

## 2. Color Alchemy & Surface Strata

### 2.1 Surface Hierarchy (4 Void Depths)

| Token | Hex / Value | Elevation Role |
| :--- | :--- | :--- |
| `--cn-void-abyss` | `#050409` | Infinite celestial field behind interactive constellation canvas |
| `--cn-folio-obsidian` | `#0b0a12` | Primary codex consoles, navigation masthead, inspector drawers, folios |
| `--cn-plate-basalt` | `#12101c` | Inset plates, cards, accordions, table headers, input wells |
| `--cn-plate-elevated` | `#1a1728` | Hover states, active interactive cells, floating specimen surfaces |
| `--cn-scrim-eclipse` | `rgba(4, 3, 8, 0.84)` | Modal backdrop with heavy astronomical blur |

### 2.2 Hairline Rules & Brass Trim

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--cn-rule-faint` | `rgba(212, 168, 83, 0.14)` | Secondary dividers, accordion ribs, table hairlines |
| `--cn-rule-brass` | `rgba(212, 168, 83, 0.34)` | Primary plate frames, brass reticle ticks, active controls |
| `--cn-rule-bright` | `rgba(232, 198, 124, 0.72)` | Pinned specimen focus, keyboard focus rings, primary emblem |
| `--cn-electrum` | `#d4a853` | Signature brass accent (headings, icons, sigil indicators, crest) |
| `--cn-electrum-bright` | `#edd08a` | Highlighted brass copy, active interactive emphasis |
| `--cn-electrum-wash` | `rgba(212, 168, 83, 0.12)` | Subtle active surface fill for selected modes |

### 2.3 Ink Hierarchy (Contrast Verified ≥ 4.5:1)

| Token | Hex | Contrast on `#0b0a12` | Role |
| :--- | :--- | :--- | :--- |
| `--cn-ink-bone` | `#f2ebdc` | `16.4 : 1` | Primary parchment ivory headlines & labels |
| `--cn-ink-vellum` | `#bfb49e` | `9.6 : 1` | Body prose, table values, secondary descriptions |
| `--cn-ink-ash` | `#847a68` | `4.6 : 1` | Roman numeral indices, metadata keys, subtle captions |
| `--cn-ink-soot` | `#554e43` | Decorative / Disabled | Subtle graticule coordinates & watermark text |

### 2.4 Arcane Mineral Relationship Pigments

| Category | Esoteric Title | Symbol | Color | Tint Fill | Purpose |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `familial` | **Bloodline & House** | `△` | `#4ec995` *(Malachite)* | `rgba(78, 201, 149, 0.13)` | Ancestors, parents, children, twins, clones |
| `friendship` | **Oath & Covenant** | `☉` | `#5cc8d7` *(Celestial Verdigris)* | `rgba(92, 200, 215, 0.13)` | Sworn allies, comrades, confidants |
| `romantic` | **Sacred Union** | `☽` | `#de6fa1` *(Tyrian Rose)* | `rgba(222, 111, 161, 0.13)` | Spouses, lovers, betrothed, paramours |
| `mentorship` | **Lineage & Tutor** | `✶` | `#e3b254` *(Astrolabe Gold)* | `rgba(227, 178, 84, 0.14)` | Mentors, protégés, makers, heralds |
| `rivalry` | **Bane & Antagonism** | `⚔` | `#e05a5a` *(Cinnabar)* | `rgba(224, 90, 90, 0.14)` | Arch-nemeses, sworn foes, adversaries |
| `affiliation` | **Conclave & Order** | `◈` | `#a780ec` *(Amethyst Sigil)* | `rgba(167, 128, 236, 0.14)` | Justice League, Titans, Lantern Corps, teams |
| `other` | **Codex Mention** | `·` | `#969084` *(Pewter Ash)* | `rgba(150, 144, 132, 0.12)` | Co-mentions & auxiliary cross-references |

### 2.5 Moral Alignment Trigram

| Alignment | Codex Designation | Sigil | Color | Glow |
| :--- | :--- | :---: | :--- | :--- |
| `Good` | **Luminant / Paragon** | `☉` | `#5cc8d7` | `rgba(92, 200, 215, 0.36)` |
| `Bad` | **Umbral / Adversary** | `☾` | `#e05a5a` | `rgba(224, 90, 90, 0.36)` |
| `Neutral` | **Equinox / Liminal** | `⚖` | `#e3b254` | `rgba(227, 178, 84, 0.36)` |
| `Organization` | **Conclave / Order** | `◈` | `#a780ec` | `rgba(167, 128, 236, 0.36)` |

---

## 3. Quad-Voice Typography System

Every text element maps cleanly to one of four historical & technical roles:

1. **Engraved Display — `Cinzel` (`600`, `700`)**
   - Used for site masthead (`ORDO ASTRALIS`), H1 Character Folio titles, H1 Observatory Trends headers, section banners, and modal seals.
   - Styling rule: `letter-spacing: 0.06em – 0.14em`, warm bone `#f2ebdc` or burnished brass `#edd08a`.
2. **Literary Archival Gloss — `Cormorant Garamond` (`400i`, `500`, `600i`)**
   - Used for character quotations, flavor subtitles, esoteric chapter epigraphs, and folio colophons.
3. **Cartographic UI Control — `Space Grotesk` (`400`, `500`, `600`, `700`)**
   - Crisp modern geometric sans with distinct ink-traps for dense sidebar facets, buttons, tabs, table body copy, and graph labels (ensures crystal clarity down to `10px`).
4. **Astrolabe Telemetry — `IBM Plex Mono` (`400`, `500`, `600`)**
   - Used for Roman numeral indices (`I · II · III`), degree counts, debut years, shortcuts (`[ / ]`, `[ R ]`, `[ F ]`), search result tallies, and coordinate readouts (`tabular-nums`).

---

## 4. Spatial Geometry, Hairlines & Reticles

- **Border Radius Discipline**:
  - Primary Structural Plates & Modals: **0px–2px sharp corners** with notched **45° chamfer accents** or **corner brass L-reticles** (`1px solid var(--cn-rule-bright)` on top-left & bottom-right corners).
  - Interactive Buttons & Filter Chips: **2px rectilinear micro-radius** with `1px` crisp inner highlight — never `16px+` puffy pill capsules except for circular character portraits and semantic graph discs.
- **Architectural Dividers**:
  - `EngravedDivider` features a `1px` horizontal brass gradient rule flanking a central `5px × 5px` rotated `45°` electrum lozenge (`◆`).
- **Spacing Rhythm**: Tight architectural `4px` base grid (`4 / 8 / 12 / 16 / 24px`) maximizing canvas area (`~72%` viewport clearance) while framing peripheral controls cleanly.

---

## 5. Interactive Celestial Canvas Language (`GraphCanvas`)

1. **Armillary Celestial Graticule (`onRenderFramePre`)**:
   - Canvas background sits on `#050409`. Behind the 33,776-node constellation, subtle world-anchored concentric dashed astrolabe circles (`r = 1200, 2600, 4400, 6500`) and 12-house degree spokes render at `4%–6%` brass opacity — orienting spatial clusters like a star map without competing with nodes.
2. **Character Stars & Conclave Seals**:
   - Leaf/unhovered characters gleam cleanly by cluster hue or alignment pigment.
   - Organizations render as double-ruled concentric rotated diamonds (Conclave Seal).
3. **Obsidian & Electrum Focus Cartouches (`onRenderFramePost`)**:
   - Selected / hovered nodes and neighborhoods render in strict Z-order (`curved cased strands -> perimeter arrowheads -> clamped separated portraits -> outward-fanned name cartouches -> non-overlapping relation tags`).
   - Primary character cartouche uses `#0b0a12` obsidian ground, `#edd08a` electrum border with corner tick caps, and parchment bone typography.
   - Relationship tags use razor-crisp `1.5px` rectilinear plates tinted in their mineral pigment.

---

## 6. Interactive Specimen Library & Primitives

All core patterns live centrally in `web/src/design/tokens.ts` and `web/src/components/esoteric/Primitives.tsx`:
- `CodexPlate` (framed obsidian folio surface with optional brass corner reticles)
- `SigilBadge` (alchemical prefix symbol + monospace / grotesque tag)
- `ArcaneButton` (primary electrum, secondary engraved hairline, subtle ghost)
- `EngravedDivider` (brass lozenge divider)
- `AstrolabeCrest` (custom multi-ring astronomical SVG emblem)
- `SectionIndexHeading` (Roman numeral badge + Cinzel / uppercase tracking header)
- `DesignSystemModal` (live in-app Specimen Codex displaying all swatches, typography specimens, alchemical glyphs, and component states).
