# DC Prime Earth — Relational Graph & Hierarchy Atlas

An interactive, searchable relational network and character atlas built from live **DC Comics Database** (`dc.fandom.com`) Prime Earth character pages.

## What's Inside
- **Sprawling Interactive Graph**: Visualizes **3,986 Prime Earth characters**, **312 teams/organizations**, **4,724 direct character-to-character relationships** (Familial, Friendship & Alliance, Romantic, Mentorship & Hierarchy, Rivalry & Antagonism), and **3,711 team affiliation links**.
- **Searchable, Labeled Relationship Arrows**: Every arrow is color-coded and labeled (`mother`, `adopted son`, `arch-nemesis`, `best friend`, `wife`, `mentor`, `clone`, etc.). Search arrows by label, category, or character to highlight matching paths and inspect DC Fandom source context.
- **Dedicated Clickable Character Pages (`#/character/:id`)**: Click any node on the graph to open that character's dossier page with portrait, bio, powers, affiliations, embedded local relationship web, and categorized relationship ledger.
- **Hierarchies & Trends Observatory (`#/trends`)**: Switch between Force Constellation, Top-Down Hierarchy Tree, and Radial Dynasty layouts, trace shortest relationship paths between any two characters, and inspect network centrality, alignment × relationship trends, connected dynasties, and debut era timelines.

## Running the App

```bash
cd web
npm install
npm run dev
```

## Refreshing / Expanding the DC Fandom Index

```bash
python scraper/crawl_prime_earth.py --limit 0
python scraper/build_graph.py
```
