import json
from pathlib import Path

data = json.loads((Path(__file__).resolve().parent.parent / "web/public/data/dc_graph.json").read_text(encoding="utf-8"))
print("Top 20 Hubs by degree:")
for n in data["nodes"][:20]:
    print(f"  {n['degree']:3d} | {n['name']} ({n['realName']}) [{n['alignment']}] - {n['wikiTitle']}")

print("\nSample edges for Batman (Bruce Wayne):")
bat_edges = [e for e in data["edges"] if "batman-bruce-wayne" in (e["source"], e["target"])]
print(f"  Total Batman edges: {len(bat_edges)}")
for e in bat_edges[:20]:
    print(f"   {e['source']} --[{e['category']}: {e['label']}]--> {e['target']}")
